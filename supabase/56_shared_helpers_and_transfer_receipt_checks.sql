-- Migration 56: Shared COA resolution helper and explicit transfer-receipt pre-checks
-- Safe to re-run (idempotent via CREATE OR REPLACE).

-- ============================================================================
-- 1. Shared helper: public.resolve_account(p_company_id, p_codes, p_name_patterns)
-- ============================================================================
create or replace function public.resolve_account(
  p_company_id uuid,
  p_codes text[],
  p_name_patterns text[] default '{}'
)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_code text;
  v_pattern text;
  v_account_id uuid;
begin
  if p_company_id is null then
    raise exception 'Company ID is required to resolve an account';
  end if;

  -- First pass: exact account_code match in caller-specified priority order
  if p_codes is not null then
    foreach v_code in array p_codes loop
      select id
        into v_account_id
      from public.chart_of_accounts
      where company_id = p_company_id
        and deleted_at is null
        and is_active = true
        and account_code = v_code
      limit 1;

      if v_account_id is not null then
        return v_account_id;
      end if;
    end loop;
  end if;

  -- Second pass: account_name ILIKE pattern match in caller-specified order
  if p_name_patterns is not null then
    foreach v_pattern in array p_name_patterns loop
      select id
        into v_account_id
      from public.chart_of_accounts
      where company_id = p_company_id
        and deleted_at is null
        and is_active = true
        and account_name ilike v_pattern
      order by account_code asc
      limit 1;

      if v_account_id is not null then
        return v_account_id;
      end if;
    end loop;
  end if;

  raise exception 'Could not resolve chart of accounts entry for company % (tried codes: [%], name patterns: [%])',
    p_company_id,
    coalesce(array_to_string(p_codes, ', '), 'none'),
    coalesce(array_to_string(p_name_patterns, ', '), 'none');
end;
$$;

revoke all on function public.resolve_account(uuid, text[], text[]) from public, anon;
grant execute on function public.resolve_account(uuid, text[], text[]) to authenticated;

-- ============================================================================
-- 2. confirm_branch_transfer_receipt: explicit pre-checks BEFORE any writes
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
  v_src_branch_name text;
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

  -- Explicit pre-checks for the downstream stock_transfer workflow BEFORE any writes
  select name into v_src_branch_name
  from public.branches
  where id = v_shipment.source_branch_id;

  if not public.user_can_transact_in_branch(v_shipment.source_branch_id)
     or not public.user_can_transact_in_branch(v_shipment.destination_branch_id)
     or not public.user_has_permission('inventory.create_transfer')
     or not public.user_has_permission('inventory.submit')
     or not public.user_has_permission('inventory.approve')
     or not public.user_has_permission('inventory.post') then
    raise exception 'Receiving this transfer requires transact access to the source branch (%) and destination branch, plus inventory.create_transfer, inventory.submit, inventory.approve, and inventory.post permissions. Ask an administrator to grant them or have a user with access receive it.',
      coalesce(v_src_branch_name, v_shipment.source_branch_id::text)
      using errcode = '42501';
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

revoke all on function public.confirm_branch_transfer_receipt(uuid, jsonb) from public, anon;
grant execute on function public.confirm_branch_transfer_receipt(uuid, jsonb) to authenticated;
