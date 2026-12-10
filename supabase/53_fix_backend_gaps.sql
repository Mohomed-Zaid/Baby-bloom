-- Migration 53: Fix Backend Gaps & Hardening Issues from Migration 52
-- Idempotent migration: safe to re-run.
-- Note: Stock movement integration for in-transit branch transfers (Phase 2E) is intentionally
-- deferred pending design decision on how inventory_documents / stock_movements represent in-transit stock.

-- ============================================================================
-- A. Seed missing 'transfers.receive' permission & grant to transfer roles
-- ============================================================================
insert into public.permissions (permission_key, module, name, description)
values (
  'transfers.receive',
  'inventory',
  'Receive In-Transit Transfers',
  'Acknowledge and receive incoming inter-branch stock transfers'
)
on conflict (permission_key) do update
  set module = excluded.module,
      name = excluded.name,
      description = excluded.description;

insert into public.role_permissions (role_id, permission_id, company_id, is_allowed)
select distinct
  rp.role_id,
  p_target.id,
  rp.company_id,
  true
from public.role_permissions rp
join public.permissions p_src
  on p_src.id = rp.permission_id
  and p_src.permission_key = 'inventory.create_transfer'
join public.permissions p_target
  on p_target.permission_key = 'transfers.receive'
where rp.is_allowed = true
on conflict (role_id, permission_id) do update
  set is_allowed = true;

-- ============================================================================
-- B. Fix public.replenish_petty_cash
-- ============================================================================
create or replace function public.replenish_petty_cash(
  p_branch_id uuid,
  p_source_account_id uuid,
  p_amount numeric,
  p_reference text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid := public.current_user_company_id();
  v_petty_account_id uuid;
  v_source_coa_id uuid;
  v_entry_id uuid;
  v_entry_number text;
  v_today date := (now() at time zone 'Asia/Colombo')::date;
begin
  if auth.uid() is null or v_company_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not (public.user_has_permission('petty_cash.post') or public.user_has_permission('petty_cash.create')) then
    raise exception 'Petty cash replenishment permission required' using errcode = '42501';
  end if;
  if p_branch_id is null or not public.user_can_transact_in_branch(p_branch_id) then
    raise exception 'Branch transaction access denied for petty cash replenishment' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Replenishment amount must be greater than zero';
  end if;

  -- Locate Petty Cash account (or Cash in Hand 1000)
  select id into v_petty_account_id
  from public.chart_of_accounts
  where company_id = v_company_id
    and deleted_at is null
    and is_active = true
    and (account_code = '1010' or account_name ilike '%petty%')
  order by case when account_code = '1010' then 0 else 1 end
  limit 1;

  if v_petty_account_id is null then
    select id into v_petty_account_id
    from public.chart_of_accounts
    where company_id = v_company_id
      and deleted_at is null
      and is_active = true
      and account_code = '1000'
    limit 1;
  end if;

  if v_petty_account_id is null then
    raise exception 'Petty cash ledger account (1010 / 1000) not configured for company';
  end if;

  -- Resolve source Chart of Accounts ID (supports either COA id or bank_accounts.id -> ledger_account_id)
  if p_source_account_id is not null then
    select id into v_source_coa_id
    from public.chart_of_accounts
    where company_id = v_company_id
      and deleted_at is null
      and is_active = true
      and id = p_source_account_id
    limit 1;

    if v_source_coa_id is null then
      select ledger_account_id into v_source_coa_id
      from public.bank_accounts
      where company_id = v_company_id
        and deleted_at is null
        and id = p_source_account_id
      limit 1;
    end if;
  end if;

  if v_source_coa_id is null then
    raise exception 'Source bank or ledger account (%) could not be resolved', p_source_account_id;
  end if;

  if v_petty_account_id = v_source_coa_id then
    raise exception 'Petty cash account and source funding account cannot be the same account';
  end if;

  v_entry_number := public.next_document_number(v_company_id, p_branch_id, 'journal');

  insert into public.journal_entries (
    company_id,
    branch_id,
    entry_number,
    entry_date,
    description,
    reference_type,
    total_debit,
    total_credit,
    status,
    created_by,
    posted_at,
    posted_by
  ) values (
    v_company_id,
    p_branch_id,
    v_entry_number,
    v_today,
    coalesce('Petty Cash Replenishment (' || nullif(btrim(p_reference), '') || ')', 'Petty Cash Imprest Replenishment'),
    'petty_cash',
    round(p_amount, 2),
    round(p_amount, 2),
    'posted',
    auth.uid(),
    now(),
    auth.uid()
  )
  returning id into v_entry_id;

  insert into public.journal_entry_lines (
    journal_entry_id, company_id, account_id, description, debit, credit, partner_type
  ) values
    (v_entry_id, v_company_id, v_petty_account_id, 'Imprest float replenishment received', round(p_amount, 2), 0, 'none'),
    (v_entry_id, v_company_id, v_source_coa_id, 'Transfer to petty cash imprest float', 0, round(p_amount, 2), 'none');

  insert into public.audit_logs (
    company_id, branch_id, user_id, action, module, table_name, record_id, new_values
  ) values (
    v_company_id,
    p_branch_id,
    auth.uid(),
    'REPLENISH',
    'petty_cash',
    'journal_entries',
    v_entry_id,
    jsonb_build_object('amount', p_amount, 'reference', p_reference, 'source_account_id', p_source_account_id, 'entry_number', v_entry_number)
  );

  return jsonb_build_object(
    'success', true,
    'journal_entry_id', v_entry_id,
    'entry_number', v_entry_number,
    'amount', p_amount
  );
end;
$$;

revoke all on function public.replenish_petty_cash(uuid, uuid, numeric, text) from public, anon;
grant execute on function public.replenish_petty_cash(uuid, uuid, numeric, text) to authenticated;

-- ============================================================================
-- C & D. Fix create_branch_transfer_shipment & confirm_branch_transfer_receipt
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

  -- Verify source warehouse & location belong to company and source branch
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

  -- Verify destination warehouse & location belong to company and destination branch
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

    select coalesce(nullif(pv.average_cost, 0), pv.purchase_price, 0)
    into v_unit_cost
    from public.product_variants pv
    where pv.id = v_variant_id and pv.company_id = v_company_id and pv.deleted_at is null;

    if not found then
      raise exception 'Product variant % does not belong to active company', v_variant_id;
    end if;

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
      coalesce(v_unit_cost, 0)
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
  v_final_status text;
  v_expected_count integer := 0;
  v_matched_count integer := 0;
  v_seen_variants uuid[] := '{}';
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

    v_matched_count := v_matched_count + 1;
    v_discrepancy := v_dispatched - v_received;
    if v_discrepancy <> 0 then
      v_has_discrepancy := true;
    end if;

    update public.branch_transfer_shipment_items
    set
      received_quantity = v_received,
      discrepancy_quantity = v_discrepancy,
      discrepancy_reason = nullif(btrim(v_item->>'discrepancy_reason'), '')
    where shipment_id = p_shipment_id and product_variant_id = v_variant_id;
  end loop;

  if v_matched_count <> v_expected_count then
    raise exception 'All % shipment items must be accounted for in receipt payload (received %)', v_expected_count, v_matched_count;
  end if;

  v_final_status := case when v_has_discrepancy then 'discrepancy_reported' else 'received_fully' end;

  update public.branch_transfer_shipments
  set
    status = v_final_status,
    received_at = now(),
    received_by = auth.uid(),
    updated_at = now()
  where id = p_shipment_id;

  return jsonb_build_object(
    'success', true,
    'shipment_id', p_shipment_id,
    'status', v_final_status,
    'has_discrepancy', v_has_discrepancy
  );
end;
$$;

revoke all on function public.create_branch_transfer_shipment(jsonb), public.confirm_branch_transfer_receipt(uuid, jsonb) from public, anon;
grant execute on function public.create_branch_transfer_shipment(jsonb), public.confirm_branch_transfer_receipt(uuid, jsonb) to authenticated;

-- ============================================================================
-- F. Tighten RLS on branch_transfer_shipments & branch_transfer_shipment_items
-- ============================================================================
drop policy if exists branch_transfer_shipments_write on public.branch_transfer_shipments;
drop policy if exists branch_transfer_shipment_items_write on public.branch_transfer_shipment_items;
drop policy if exists branch_transfer_shipment_items_read on public.branch_transfer_shipment_items;

create policy branch_transfer_shipment_items_read on public.branch_transfer_shipment_items
  for select to authenticated
  using (
    company_id = public.current_user_company_id()
    and exists (
      select 1
      from public.branch_transfer_shipments s
      where s.id = branch_transfer_shipment_items.shipment_id
        and s.company_id = public.current_user_company_id()
        and (public.user_has_branch_access(s.source_branch_id) or public.user_has_branch_access(s.destination_branch_id))
        and (
          public.user_has_permission('transfers.receive')
          or public.user_has_permission('inventory.create_transfer')
          or public.user_has_permission('inventory.view')
        )
    )
  );

revoke insert, update, delete on public.branch_transfer_shipments, public.branch_transfer_shipment_items from authenticated;
grant select on public.branch_transfer_shipments, public.branch_transfer_shipment_items to authenticated;

-- ============================================================================
-- G. Reconcile general_ledger_entries entry_type mapping with UI & posting RPCs
-- ============================================================================
create or replace view public.general_ledger_entries
with (security_invoker = false, security_barrier = true) as
select
  jel.id,
  je.company_id,
  je.branch_id,
  jel.account_id,
  je.entry_date,
  case
    when je.reference_type in ('sales_invoice', 'sales_return') then 'sales'
    when je.reference_type in ('purchase', 'purchase_return') then 'purchases'
    when je.reference_type in ('invoice_payment', 'customer_receipt') then 'customer_payment'
    when je.reference_type in ('purchase_payment', 'supplier_payment') then 'vendor_payment'
    when je.reference_type = 'petty_cash' then 'petty_cash'
    when je.reference_type = 'income_expense' then 'expense'
    when je.reference_type in ('inventory_document', 'stock_transfer', 'stock_adjustment') then 'inventory'
    else 'journal'
  end as entry_type,
  coalesce(je.reference_type, 'manual_journal') as reference_type,
  je.reference_id,
  je.entry_number as reference_number,
  jel.debit as debit_amount,
  jel.credit as credit_amount,
  coalesce(nullif(btrim(jel.description), ''), je.description) as narration,
  jel.created_at
from public.journal_entry_lines jel
join public.journal_entries je on je.id = jel.journal_entry_id
where je.status = 'posted'
  and je.company_id = public.current_user_company_id()
  and public.user_has_branch_access(je.branch_id)
  and public.user_has_permission('accounting.view');

revoke all on public.general_ledger_entries from public, anon;
grant select on public.general_ledger_entries to authenticated;

-- ============================================================================
-- H. Align customer_refunds.payment_method constraint
-- ============================================================================
alter table public.customer_refunds
  drop constraint if exists customer_refunds_payment_method_check;

alter table public.customer_refunds
  add constraint customer_refunds_payment_method_check
  check (payment_method in ('cash', 'bank_transfer', 'card', 'cheque'));
