-- Migration 55: Branch Transfer Stock Integration (Option C: Reserve at Dispatch, Post at Receipt)
-- Idempotent migration: safe to re-run.

-- ============================================================================
-- C. Schema extensions for discrepancy resolution and shipment cancellation
-- ============================================================================
alter table public.branch_transfer_shipment_items
  add column if not exists discrepancy_resolution text,
  add column if not exists discrepancy_resolved_at timestamptz,
  add column if not exists discrepancy_resolved_by uuid references auth.users(id) on delete set null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'branch_transfer_shipment_items_resolution_check'
      and conrelid = 'public.branch_transfer_shipment_items'::regclass
  ) then
    alter table public.branch_transfer_shipment_items
      add constraint branch_transfer_shipment_items_resolution_check
      check (discrepancy_resolution is null or discrepancy_resolution in ('write_off', 'return_to_source'));
  end if;
end $$;

alter table public.branch_transfer_shipments
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by uuid references auth.users(id) on delete set null,
  add column if not exists cancel_reason text;

-- ============================================================================
-- F. Tighten RLS and direct table grants (all writes go through SECURITY DEFINER RPCs)
-- ============================================================================
drop policy if exists branch_transfer_shipments_write on public.branch_transfer_shipments;
drop policy if exists branch_transfer_shipment_items_write on public.branch_transfer_shipment_items;

revoke insert, update, delete on public.branch_transfer_shipments from public, anon, authenticated;
revoke insert, update, delete on public.branch_transfer_shipment_items from public, anon, authenticated;
revoke insert, update, delete on public.stock_reservations from public, anon, authenticated;

grant select on public.branch_transfer_shipments, public.branch_transfer_shipment_items, public.stock_reservations to authenticated;

-- ============================================================================
-- A. create_branch_transfer_shipment: lock source stock, validate available, reserve stock
-- ============================================================================
create or replace function public.create_branch_transfer_shipment(p_shipment jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid := public.current_user_company_id();
  v_src_branch uuid := nullif(btrim(p_shipment->>'source_branch_id'), '')::uuid;
  v_src_wh uuid := nullif(btrim(p_shipment->>'source_warehouse_id'), '')::uuid;
  v_src_loc uuid := nullif(btrim(p_shipment->>'source_location_id'), '')::uuid;
  v_dst_branch uuid := nullif(btrim(p_shipment->>'destination_branch_id'), '')::uuid;
  v_dst_wh uuid := nullif(btrim(p_shipment->>'destination_warehouse_id'), '')::uuid;
  v_dst_loc uuid := nullif(btrim(p_shipment->>'destination_location_id'), '')::uuid;
  v_items jsonb := p_shipment->'items';
  v_shipment_id uuid;
  v_transfer_num text;
  v_item jsonb;
  v_variant_id uuid;
  v_qty numeric(18,4);
  v_unit_cost numeric(18,4);
  v_item_count integer := 0;
  v_seen_variants uuid[] := '{}';
  v_allow_company_negative boolean := false;
  v_product_negative boolean := false;
  v_override boolean := coalesce((p_shipment->>'negative_stock_override')::boolean, false);
  v_reason text := nullif(btrim(p_shipment->>'reason'), '');
  v_stock_state record;
begin
  if auth.uid() is null or v_company_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not (public.user_has_permission('inventory.create_transfer') or public.user_has_permission('transfers.receive')) then
    raise exception 'Transfer permission required' using errcode = '42501';
  end if;
  if v_src_branch is null or v_dst_branch is null then
    raise exception 'Source branch and destination branch are required';
  end if;
  if v_src_branch = v_dst_branch then
    raise exception 'Source branch and destination branch must be different';
  end if;
  if not public.user_can_transact_in_branch(v_src_branch) then
    raise exception 'Not authorised to dispatch from source branch' using errcode = '42501';
  end if;
  if not public.user_has_branch_access(v_dst_branch) then
    raise exception 'Not authorised to access destination branch' using errcode = '42501';
  end if;
  if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then
    raise exception 'At least one transfer item is required';
  end if;

  if not exists (
    select 1 from public.warehouses w
    where w.id = v_src_wh and w.company_id = v_company_id and w.branch_id = v_src_branch and w.deleted_at is null
  ) then
    raise exception 'Invalid source warehouse for source branch';
  end if;
  if not exists (
    select 1 from public.stock_locations sl
    where sl.id = v_src_loc and sl.company_id = v_company_id and sl.branch_id = v_src_branch and sl.warehouse_id = v_src_wh and sl.deleted_at is null
  ) then
    raise exception 'Invalid source stock location for source warehouse/branch';
  end if;

  if not exists (
    select 1 from public.warehouses w
    where w.id = v_dst_wh and w.company_id = v_company_id and w.branch_id = v_dst_branch and w.deleted_at is null
  ) then
    raise exception 'Invalid destination warehouse for destination branch';
  end if;
  if not exists (
    select 1 from public.stock_locations sl
    where sl.id = v_dst_loc and sl.company_id = v_company_id and sl.branch_id = v_dst_branch and sl.warehouse_id = v_dst_wh and sl.deleted_at is null
  ) then
    raise exception 'Invalid destination stock location for destination warehouse/branch';
  end if;

  select coalesce((setting_value->>'allow_negative_stock')::boolean, false)
    into v_allow_company_negative
  from public.business_settings
  where company_id = v_company_id and setting_key = 'inventory_policy';

  v_transfer_num := public.next_document_number(v_company_id, v_src_branch, 'stock_transfer');

  insert into public.branch_transfer_shipments (
    company_id,
    source_branch_id,
    source_warehouse_id,
    source_location_id,
    destination_branch_id,
    destination_warehouse_id,
    destination_location_id,
    transfer_number,
    status,
    dispatched_at,
    dispatched_by,
    carrier_name,
    tracking_number,
    notes
  ) values (
    v_company_id,
    v_src_branch,
    v_src_wh,
    v_src_loc,
    v_dst_branch,
    v_dst_wh,
    v_dst_loc,
    v_transfer_num,
    'in_transit',
    now(),
    auth.uid(),
    coalesce(nullif(btrim(p_shipment->>'carrier_name'), ''), 'Internal Fleet'),
    nullif(btrim(p_shipment->>'tracking_number'), ''),
    nullif(btrim(p_shipment->>'notes'), '')
  )
  returning id into v_shipment_id;

  for v_item in select value from jsonb_array_elements(v_items) loop
    v_variant_id := nullif(btrim(v_item->>'product_variant_id'), '')::uuid;
    v_qty := coalesce((v_item->>'quantity')::numeric, 0);

    if v_variant_id is null then
      raise exception 'Each transfer item must specify product_variant_id';
    end if;
    if v_qty <= 0 then
      raise exception 'Transfer item quantity must be greater than zero (variant %)', v_variant_id;
    end if;
    if v_variant_id = any(v_seen_variants) then
      raise exception 'Duplicate product_variant_id % in transfer shipment', v_variant_id;
    end if;
    v_seen_variants := array_append(v_seen_variants, v_variant_id);

    select p.allow_negative_stock
      into v_product_negative
    from public.product_variants pv
    join public.products p on p.id = pv.product_id
    where pv.id = v_variant_id
      and pv.company_id = v_company_id
      and pv.deleted_at is null;

    if not found then
      raise exception 'Product variant % does not belong to active company', v_variant_id;
    end if;

    perform pg_advisory_xact_lock(hashtextextended(v_src_loc::text || v_variant_id::text, 0));

    select * into v_stock_state
    from public.inventory_stock_state(v_company_id, v_src_loc, v_variant_id);

    if v_qty > v_stock_state.available and not (
      coalesce(v_allow_company_negative, false)
      and coalesce(v_product_negative, false)
      and v_override
      and v_reason is not null
      and public.user_has_permission('inventory.negative_stock_override')
    ) then
      raise exception 'Insufficient available stock for variant %: available %, requested %',
        v_variant_id, v_stock_state.available, v_qty;
    end if;

    v_unit_cost := coalesce(v_stock_state.average_cost, 0);

    insert into public.branch_transfer_shipment_items (
      company_id,
      shipment_id,
      product_variant_id,
      dispatched_quantity,
      received_quantity,
      unit_cost
    ) values (
      v_company_id,
      v_shipment_id,
      v_variant_id,
      v_qty,
      0,
      v_unit_cost
    );

    insert into public.stock_reservations (
      company_id,
      branch_id,
      warehouse_id,
      stock_location_id,
      product_variant_id,
      source_type,
      source_id,
      quantity,
      status,
      expires_at,
      created_by
    ) values (
      v_company_id,
      v_src_branch,
      v_src_wh,
      v_src_loc,
      v_variant_id,
      'branch_transfer_shipment',
      v_shipment_id,
      v_qty,
      'active',
      null,
      auth.uid()
    );

    v_item_count := v_item_count + 1;
  end loop;

  if v_item_count = 0 then
    raise exception 'At least one transfer item is required';
  end if;

  return jsonb_build_object(
    'success', true,
    'shipment_id', v_shipment_id,
    'transfer_number', v_transfer_num,
    'status', 'in_transit'
  );
end;
$$;

-- ============================================================================
-- B. confirm_branch_transfer_receipt: release/adjust reservations, post stock_transfer via existing workflow
-- ============================================================================
create or replace function public.confirm_branch_transfer_receipt(
  p_shipment_id uuid,
  p_received_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid := public.current_user_company_id();
  v_shipment public.branch_transfer_shipments%rowtype;
  v_item jsonb;
  v_variant_id uuid;
  v_dispatched numeric(18,4);
  v_received numeric(18,4);
  v_discrepancy numeric(18,4);
  v_has_discrepancy boolean := false;
  v_has_positive_receipt boolean := false;
  v_final_status text;
  v_expected_count integer := 0;
  v_matched_count integer := 0;
  v_seen_variants uuid[] := '{}';
  v_doc_id uuid;
  v_doc_number text;
  v_today date := (now() at time zone 'Asia/Colombo')::date;
begin
  if auth.uid() is null or v_company_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not public.user_has_permission('transfers.receive') then
    raise exception 'transfers.receive permission required' using errcode = '42501';
  end if;

  select * into v_shipment
  from public.branch_transfer_shipments
  where id = p_shipment_id and company_id = v_company_id
  for update;

  if not found then
    raise exception 'Branch transfer shipment not found';
  end if;
  if v_shipment.status <> 'in_transit' then
    raise exception 'Shipment % cannot be received because status is %', v_shipment.transfer_number, v_shipment.status;
  end if;
  if not public.user_has_branch_access(v_shipment.destination_branch_id) then
    raise exception 'Not authorised to receive transfer at destination branch' using errcode = '42501';
  end if;
  if jsonb_typeof(p_received_items) <> 'array' or jsonb_array_length(p_received_items) = 0 then
    raise exception 'Received items payload is required';
  end if;

  select count(*) into v_expected_count
  from public.branch_transfer_shipment_items
  where shipment_id = p_shipment_id;

  for v_item in select value from jsonb_array_elements(p_received_items) loop
    v_variant_id := nullif(btrim(v_item->>'product_variant_id'), '')::uuid;
    v_received := (v_item->>'received_quantity')::numeric;

    if v_variant_id is null then
      raise exception 'Each received item must specify product_variant_id';
    end if;
    if v_received is null or v_received < 0 then
      raise exception 'Received quantity must be zero or greater (variant %)', v_variant_id;
    end if;
    if v_variant_id = any(v_seen_variants) then
      raise exception 'Duplicate product_variant_id % in receipt payload', v_variant_id;
    end if;
    v_seen_variants := array_append(v_seen_variants, v_variant_id);

    select dispatched_quantity into v_dispatched
    from public.branch_transfer_shipment_items
    where shipment_id = p_shipment_id and product_variant_id = v_variant_id
    for update;

    if not found then
      raise exception 'Variant % does not belong to shipment %', v_variant_id, v_shipment.transfer_number;
    end if;
    if v_received > v_dispatched then
      raise exception 'Received quantity (%) cannot exceed dispatched quantity (%) for variant %',
        v_received, v_dispatched, v_variant_id;
    end if;

    v_matched_count := v_matched_count + 1;
    v_discrepancy := v_dispatched - v_received;
    if v_discrepancy <> 0 then
      v_has_discrepancy := true;
    end if;
    if v_received > 0 then
      v_has_positive_receipt := true;
    end if;

    update public.branch_transfer_shipment_items
    set
      received_quantity = v_received,
      discrepancy_quantity = v_discrepancy,
      discrepancy_reason = nullif(btrim(v_item->>'discrepancy_reason'), '')
    where shipment_id = p_shipment_id and product_variant_id = v_variant_id;

    -- Update reservation before posting transfer so received quantity becomes available to post_stock_transfer
    if v_received = v_dispatched then
      update public.stock_reservations
      set
        status = 'released',
        released_at = now(),
        released_by = auth.uid()
      where company_id = v_company_id
        and source_type = 'branch_transfer_shipment'
        and source_id = p_shipment_id
        and product_variant_id = v_variant_id
        and stock_location_id = v_shipment.source_location_id
        and status = 'active';
    elsif v_received > 0 then
      update public.stock_reservations
      set quantity = v_discrepancy
      where company_id = v_company_id
        and source_type = 'branch_transfer_shipment'
        and source_id = p_shipment_id
        and product_variant_id = v_variant_id
        and stock_location_id = v_shipment.source_location_id
        and status = 'active';
    end if;
  end loop;

  if v_matched_count <> v_expected_count then
    raise exception 'All % shipment items must be accounted for in receipt payload (received %)', v_expected_count, v_matched_count;
  end if;

  if v_has_positive_receipt then
    v_doc_number := public.next_document_number(v_company_id, v_shipment.source_branch_id, 'stock_transfer');

    insert into public.inventory_documents (
      company_id,
      branch_id,
      document_number,
      document_type,
      document_date,
      status,
      warehouse_id,
      destination_branch_id,
      destination_warehouse_id,
      reason,
      notes,
      source_document_type,
      source_document_id,
      created_by
    ) values (
      v_company_id,
      v_shipment.source_branch_id,
      v_doc_number,
      'stock_transfer',
      v_today,
      'draft',
      v_shipment.source_warehouse_id,
      v_shipment.destination_branch_id,
      v_shipment.destination_warehouse_id,
      'Branch transfer receipt ' || v_shipment.transfer_number,
      v_shipment.notes,
      'branch_transfer_shipment',
      p_shipment_id,
      auth.uid()
    )
    returning id into v_doc_id;

    insert into public.inventory_document_items (
      company_id,
      inventory_document_id,
      product_variant_id,
      source_location_id,
      destination_location_id,
      quantity,
      unit_cost,
      created_by
    )
    select
      v_company_id,
      v_doc_id,
      i.product_variant_id,
      v_shipment.source_location_id,
      v_shipment.destination_location_id,
      i.received_quantity,
      i.unit_cost,
      auth.uid()
    from public.branch_transfer_shipment_items i
    where i.shipment_id = p_shipment_id
      and i.received_quantity > 0;

    perform public.submit_inventory_document(v_doc_id);
    perform public.approve_inventory_document(v_doc_id);
    perform public.post_stock_transfer(v_doc_id);
  end if;

  v_final_status := case when v_has_discrepancy then 'discrepancy_reported' else 'received_fully' end;

  update public.branch_transfer_shipments
  set
    status = v_final_status,
    received_at = now(),
    received_by = auth.uid(),
    inventory_document_id = coalesce(v_doc_id, inventory_document_id),
    updated_at = now()
  where id = p_shipment_id;

  return jsonb_build_object(
    'success', true,
    'shipment_id', p_shipment_id,
    'status', v_final_status,
    'has_discrepancy', v_has_discrepancy,
    'inventory_document_id', v_doc_id
  );
end;
$$;

-- ============================================================================
-- D. resolve_branch_transfer_discrepancy
-- ============================================================================
create or replace function public.resolve_branch_transfer_discrepancy(
  p_shipment_id uuid,
  p_product_variant_id uuid,
  p_resolution text,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid := public.current_user_company_id();
  v_shipment public.branch_transfer_shipments%rowtype;
  v_item public.branch_transfer_shipment_items%rowtype;
  v_doc_id uuid;
  v_doc_number text;
  v_today date := (now() at time zone 'Asia/Colombo')::date;
begin
  if auth.uid() is null or v_company_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_resolution not in ('write_off', 'return_to_source') then
    raise exception 'Resolution must be write_off or return_to_source';
  end if;
  if not public.user_has_permission('inventory.post') then
    raise exception 'inventory.post permission required' using errcode = '42501';
  end if;

  select * into v_shipment
  from public.branch_transfer_shipments
  where id = p_shipment_id and company_id = v_company_id
  for update;

  if not found then
    raise exception 'Branch transfer shipment not found';
  end if;
  if v_shipment.status <> 'discrepancy_reported' then
    raise exception 'Shipment % is not in discrepancy_reported status', v_shipment.transfer_number;
  end if;
  if not public.user_can_transact_in_branch(v_shipment.source_branch_id) then
    raise exception 'Not authorised to resolve discrepancy at source branch' using errcode = '42501';
  end if;

  select * into v_item
  from public.branch_transfer_shipment_items
  where shipment_id = p_shipment_id and product_variant_id = p_product_variant_id
  for update;

  if not found then
    raise exception 'Shipment item not found for variant %', p_product_variant_id;
  end if;
  if v_item.discrepancy_resolution is not null then
    raise exception 'Discrepancy for variant % is already resolved (%)', p_product_variant_id, v_item.discrepancy_resolution;
  end if;
  if v_item.discrepancy_quantity <= 0 then
    raise exception 'Variant % has no unresolved shortfall to resolve', p_product_variant_id;
  end if;

  -- Release the active shortfall reservation first so write_off can consume the stock cleanly
  update public.stock_reservations
  set
    status = 'released',
    released_at = now(),
    released_by = auth.uid()
  where company_id = v_company_id
    and source_type = 'branch_transfer_shipment'
    and source_id = p_shipment_id
    and product_variant_id = p_product_variant_id
    and stock_location_id = v_shipment.source_location_id
    and status = 'active';

  if p_resolution = 'write_off' then
    v_doc_number := public.next_document_number(v_company_id, v_shipment.source_branch_id, 'stock_adjustment');

    insert into public.inventory_documents (
      company_id,
      branch_id,
      document_number,
      document_type,
      document_date,
      status,
      warehouse_id,
      reason,
      notes,
      source_document_type,
      source_document_id,
      created_by
    ) values (
      v_company_id,
      v_shipment.source_branch_id,
      v_doc_number,
      'stock_write_off',
      v_today,
      'draft',
      v_shipment.source_warehouse_id,
      coalesce(nullif(btrim(p_notes), ''), 'Branch transfer shortfall write-off ' || v_shipment.transfer_number),
      nullif(btrim(p_notes), ''),
      'branch_transfer_shipment',
      p_shipment_id,
      auth.uid()
    )
    returning id into v_doc_id;

    insert into public.inventory_document_items (
      company_id,
      inventory_document_id,
      product_variant_id,
      source_location_id,
      quantity,
      unit_cost,
      remarks,
      created_by
    ) values (
      v_company_id,
      v_doc_id,
      p_product_variant_id,
      v_shipment.source_location_id,
      v_item.discrepancy_quantity,
      v_item.unit_cost,
      nullif(btrim(p_notes), ''),
      auth.uid()
    );

    perform public.submit_inventory_document(v_doc_id);
    perform public.approve_inventory_document(v_doc_id);
    perform public.post_stock_write_off(v_doc_id);
  end if;

  update public.branch_transfer_shipment_items
  set
    discrepancy_resolution = p_resolution,
    discrepancy_resolved_at = now(),
    discrepancy_resolved_by = auth.uid(),
    discrepancy_reason = coalesce(
      nullif(btrim(p_notes), ''),
      discrepancy_reason
    )
  where id = v_item.id;

  return jsonb_build_object(
    'success', true,
    'shipment_id', p_shipment_id,
    'product_variant_id', p_product_variant_id,
    'resolution', p_resolution,
    'inventory_document_id', v_doc_id
  );
end;
$$;

-- ============================================================================
-- E. cancel_branch_transfer_shipment
-- ============================================================================
create or replace function public.cancel_branch_transfer_shipment(
  p_shipment_id uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid := public.current_user_company_id();
  v_shipment public.branch_transfer_shipments%rowtype;
begin
  if auth.uid() is null or v_company_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not public.user_has_permission('inventory.create_transfer') then
    raise exception 'inventory.create_transfer permission required' using errcode = '42501';
  end if;

  select * into v_shipment
  from public.branch_transfer_shipments
  where id = p_shipment_id and company_id = v_company_id
  for update;

  if not found then
    raise exception 'Branch transfer shipment not found';
  end if;
  if v_shipment.status <> 'in_transit' then
    raise exception 'Only in_transit shipments can be cancelled (current status: %)', v_shipment.status;
  end if;
  if not public.user_can_transact_in_branch(v_shipment.source_branch_id) then
    raise exception 'Not authorised to cancel transfer from source branch' using errcode = '42501';
  end if;

  update public.stock_reservations
  set
    status = 'released',
    released_at = now(),
    released_by = auth.uid()
  where company_id = v_company_id
    and source_type = 'branch_transfer_shipment'
    and source_id = p_shipment_id
    and status = 'active';

  update public.branch_transfer_shipments
  set
    status = 'cancelled',
    cancelled_at = now(),
    cancelled_by = auth.uid(),
    cancel_reason = nullif(btrim(p_reason), ''),
    updated_at = now()
  where id = p_shipment_id;

  return jsonb_build_object(
    'success', true,
    'shipment_id', p_shipment_id,
    'status', 'cancelled'
  );
end;
$$;

revoke all on function
  public.create_branch_transfer_shipment(jsonb),
  public.confirm_branch_transfer_receipt(uuid, jsonb),
  public.resolve_branch_transfer_discrepancy(uuid, uuid, text, text),
  public.cancel_branch_transfer_shipment(uuid, text)
from public, anon;

grant execute on function
  public.create_branch_transfer_shipment(jsonb),
  public.confirm_branch_transfer_receipt(uuid, jsonb),
  public.resolve_branch_transfer_discrepancy(uuid, uuid, text, text),
  public.cancel_branch_transfer_shipment(uuid, text)
to authenticated;

-- ============================================================================
-- G. Reporting view: public.v_in_transit_stock
-- ============================================================================
create or replace view public.v_in_transit_stock with (security_invoker = true) as
select
  s.id as shipment_id,
  s.company_id,
  s.transfer_number,
  s.status as shipment_status,
  s.dispatched_at,
  s.source_branch_id,
  sb.name as source_branch_name,
  s.source_warehouse_id,
  s.source_location_id,
  s.destination_branch_id,
  db.name as destination_branch_name,
  s.destination_warehouse_id,
  s.destination_location_id,
  p.id as product_id,
  i.product_variant_id,
  p.product_code,
  p.name as product_name,
  pv.variant_name,
  pv.sku,
  i.dispatched_quantity,
  i.received_quantity,
  case
    when s.status = 'in_transit' then i.dispatched_quantity
    when s.status = 'discrepancy_reported' and i.discrepancy_resolution is null then i.discrepancy_quantity
    else 0::numeric(18,4)
  end as in_transit_quantity,
  case
    when public.user_has_permission('inventory.view_cost') or public.user_has_permission('products.view_cost')
    then i.unit_cost
  end as unit_cost,
  case
    when public.user_has_permission('inventory.view_cost') or public.user_has_permission('products.view_cost')
    then round(
      (case
        when s.status = 'in_transit' then i.dispatched_quantity
        when s.status = 'discrepancy_reported' and i.discrepancy_resolution is null then i.discrepancy_quantity
        else 0::numeric(18,4)
      end) * i.unit_cost,
      2
    )
  end as total_value
from public.branch_transfer_shipments s
join public.branch_transfer_shipment_items i on i.shipment_id = s.id
join public.branches sb on sb.id = s.source_branch_id
join public.branches db on db.id = s.destination_branch_id
join public.product_variants pv on pv.id = i.product_variant_id
join public.products p on p.id = pv.product_id
where s.status = 'in_transit'
   or (s.status = 'discrepancy_reported' and i.discrepancy_quantity > 0 and i.discrepancy_resolution is null);

grant select on public.v_in_transit_stock to authenticated;
revoke all on public.v_in_transit_stock from anon;
