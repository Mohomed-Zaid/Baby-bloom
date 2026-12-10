-- Migration 52: Complete Remaining Backend Gaps
-- Adds missing projections, tables, RLS policies, and RPCs referenced by frontend services:
-- 1. public.general_ledger_entries (view over posted journal_entries + journal_entry_lines)
-- 2. public.sales_return_item_details (view over sales_return_items)
-- 3. public.customer_refunds + public.customer_refund_history
-- 4. public.branch_transfer_shipments + public.branch_transfer_shipment_items
--    + create_branch_transfer_shipment / confirm_branch_transfer_receipt RPCs
-- 5. public.replenish_petty_cash RPC

-- ============================================================================
-- 1. General Ledger Entries View (src/services/generalLedger.ts)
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
    when je.reference_type in ('sales_invoice', 'sales_return', 'invoice_payment', 'customer_receipt') then 'sales'
    when je.reference_type in ('purchase', 'purchase_return', 'purchase_payment', 'supplier_payment') then 'purchases'
    when je.reference_type in ('inventory_document', 'stock_transfer', 'stock_adjustment') then 'inventory'
    when je.reference_type in ('petty_cash', 'income_expense', 'cheque') then 'cash_bank'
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
-- 2. Sales Return Item Details View (src/services/sales.ts)
-- ============================================================================
create or replace view public.sales_return_item_details
with (security_invoker = false, security_barrier = true) as
select
  i.id,
  i.company_id,
  i.sales_return_id,
  i.original_invoice_item_id,
  i.product_variant_id,
  i.quantity,
  i.unit_price,
  case when public.user_has_permission('sales.view_cost') then i.cost_price else 0::numeric(18,4) end as cost_price,
  i.discount_amount,
  i.tax_amount,
  i.line_total,
  i.batch_reference,
  i.reason,
  i.condition,
  case
    when i.condition in ('damaged', 'expired') then 'damaged'
    else 'good'
  end as restock_condition,
  i.reason as remarks,
  i.created_at,
  p.product_code,
  p.name as product_name,
  v.variant_name,
  v.sku,
  coalesce(v.barcode, pb.barcode) as barcode
from public.sales_return_items i
join public.sales_returns sr on sr.id = i.sales_return_id
join public.product_variants v on v.id = i.product_variant_id
join public.products p on p.id = v.product_id
left join lateral (
  select z.barcode
  from public.product_barcodes z
  where z.product_variant_id = v.id
  order by z.is_primary desc, z.created_at asc
  limit 1
) pb on true
where i.company_id = public.current_user_company_id()
  and public.user_has_branch_access(sr.branch_id)
  and public.user_has_permission('sales_returns.view');

revoke all on public.sales_return_item_details from public, anon;
grant select on public.sales_return_item_details to authenticated;

-- ============================================================================
-- 3. Customer Refunds Table & History View (src/services/sales.ts)
-- ============================================================================
create table if not exists public.customer_refunds (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  branch_id uuid not null references public.branches(id) on delete restrict,
  sales_return_id uuid not null,
  customer_id uuid not null,
  refund_date date not null default (now() at time zone 'Asia/Colombo')::date,
  payment_method text not null default 'cash' check (payment_method in ('cash', 'bank_transfer', 'card')),
  amount numeric(18,2) not null check (amount > 0),
  bank_account_id uuid references public.bank_accounts(id) on delete set null,
  reference_number text,
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  constraint customer_refunds_branch_fk foreign key (company_id, branch_id) references public.branches(company_id, id) on delete restrict,
  constraint customer_refunds_return_fk foreign key (company_id, sales_return_id) references public.sales_returns(company_id, id) on delete cascade,
  constraint customer_refunds_customer_fk foreign key (company_id, customer_id) references public.customers(company_id, id) on delete restrict
);

create index if not exists customer_refunds_company_date_idx
  on public.customer_refunds(company_id, refund_date desc, created_at desc);

alter table public.customer_refunds enable row level security;

drop policy if exists customer_refunds_read on public.customer_refunds;
create policy customer_refunds_read on public.customer_refunds
  for select to authenticated
  using (
    company_id = public.current_user_company_id()
    and public.user_has_branch_access(branch_id)
    and public.user_has_permission('sales_returns.view')
  );

drop policy if exists customer_refunds_insert on public.customer_refunds;
create policy customer_refunds_insert on public.customer_refunds
  for insert to authenticated
  with check (
    company_id = public.current_user_company_id()
    and public.user_can_transact_in_branch(branch_id)
    and public.user_has_permission('sales_returns.create')
  );

create or replace view public.customer_refund_history
with (security_invoker = false, security_barrier = true) as
select
  rf.id,
  rf.company_id,
  rf.branch_id,
  rf.sales_return_id,
  rf.customer_id,
  rf.refund_date,
  rf.payment_method,
  rf.amount,
  rf.bank_account_id,
  rf.reference_number,
  rf.notes,
  rf.created_at,
  c.customer_code,
  c.name as customer_name,
  b.name as branch_name,
  sr.return_number,
  ba.account_name as bank_account_name,
  pr.full_name as created_user
from public.customer_refunds rf
join public.customers c on c.id = rf.customer_id
join public.branches b on b.id = rf.branch_id
join public.sales_returns sr on sr.id = rf.sales_return_id
left join public.bank_accounts ba on ba.id = rf.bank_account_id
left join public.profiles pr on pr.id = rf.created_by
where rf.company_id = public.current_user_company_id()
  and public.user_has_branch_access(rf.branch_id)
  and public.user_has_permission('sales_returns.view');

revoke all on public.customer_refund_history from public, anon;
grant select on public.customer_refund_history to authenticated;

-- ============================================================================
-- 4. Inter-Branch Transfer Shipments & Items (src/services/transferService.ts)
-- ============================================================================
create table if not exists public.branch_transfer_shipments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  source_branch_id uuid not null references public.branches(id) on delete restrict,
  source_warehouse_id uuid not null references public.warehouses(id) on delete restrict,
  source_location_id uuid not null references public.stock_locations(id) on delete restrict,
  destination_branch_id uuid not null references public.branches(id) on delete restrict,
  destination_warehouse_id uuid not null references public.warehouses(id) on delete restrict,
  destination_location_id uuid not null references public.stock_locations(id) on delete restrict,
  transfer_number text not null check (btrim(transfer_number) <> ''),
  status text not null default 'in_transit' check (status in ('in_transit', 'received_fully', 'discrepancy_reported', 'cancelled')),
  dispatched_at timestamptz not null default now(),
  dispatched_by uuid references auth.users(id) on delete set null,
  received_at timestamptz,
  received_by uuid references auth.users(id) on delete set null,
  carrier_name text,
  tracking_number text,
  notes text,
  inventory_document_id uuid references public.inventory_documents(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, transfer_number)
);

create table if not exists public.branch_transfer_shipment_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  shipment_id uuid not null references public.branch_transfer_shipments(id) on delete cascade,
  product_variant_id uuid not null references public.product_variants(id) on delete restrict,
  dispatched_quantity numeric(18,4) not null check (dispatched_quantity > 0),
  received_quantity numeric(18,4) not null default 0 check (received_quantity >= 0),
  unit_cost numeric(18,4) not null default 0 check (unit_cost >= 0),
  discrepancy_quantity numeric(18,4) not null default 0,
  discrepancy_reason text,
  created_at timestamptz not null default now()
);

create index if not exists branch_transfer_shipments_company_idx
  on public.branch_transfer_shipments(company_id, created_at desc);
create index if not exists branch_transfer_shipment_items_shipment_idx
  on public.branch_transfer_shipment_items(shipment_id);

alter table public.branch_transfer_shipments enable row level security;
alter table public.branch_transfer_shipment_items enable row level security;

drop policy if exists branch_transfer_shipments_read on public.branch_transfer_shipments;
create policy branch_transfer_shipments_read on public.branch_transfer_shipments
  for select to authenticated
  using (
    company_id = public.current_user_company_id()
    and (public.user_has_branch_access(source_branch_id) or public.user_has_branch_access(destination_branch_id))
    and (public.user_has_permission('transfers.receive') or public.user_has_permission('inventory.create_transfer') or public.user_has_permission('inventory.view'))
  );

drop policy if exists branch_transfer_shipments_write on public.branch_transfer_shipments;
create policy branch_transfer_shipments_write on public.branch_transfer_shipments
  for all to authenticated
  using (company_id = public.current_user_company_id())
  with check (company_id = public.current_user_company_id());

drop policy if exists branch_transfer_shipment_items_read on public.branch_transfer_shipment_items;
create policy branch_transfer_shipment_items_read on public.branch_transfer_shipment_items
  for select to authenticated
  using (company_id = public.current_user_company_id());

drop policy if exists branch_transfer_shipment_items_write on public.branch_transfer_shipment_items;
create policy branch_transfer_shipment_items_write on public.branch_transfer_shipment_items
  for all to authenticated
  using (company_id = public.current_user_company_id())
  with check (company_id = public.current_user_company_id());

create or replace function public.create_branch_transfer_shipment(p_shipment jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid := public.current_user_company_id();
  v_shipment_id uuid;
  v_transfer_num text;
  v_item jsonb;
  v_variant_id uuid;
  v_qty numeric(18,4);
  v_unit_cost numeric(18,4);
begin
  if auth.uid() is null or v_company_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not (public.user_has_permission('inventory.create_transfer') or public.user_has_permission('transfers.receive')) then
    raise exception 'Transfer permission required' using errcode = '42501';
  end if;

  v_transfer_num := coalesce(
    nullif(btrim(p_shipment->>'transfer_number'), ''),
    'TRF-SHP-' || to_char(now() at time zone 'Asia/Colombo', 'YYYYMMDDHH24MISS')
  );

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
    (p_shipment->>'source_branch_id')::uuid,
    (p_shipment->>'source_warehouse_id')::uuid,
    (p_shipment->>'source_location_id')::uuid,
    (p_shipment->>'destination_branch_id')::uuid,
    (p_shipment->>'destination_warehouse_id')::uuid,
    (p_shipment->>'destination_location_id')::uuid,
    v_transfer_num,
    'in_transit',
    now(),
    auth.uid(),
    coalesce(nullif(btrim(p_shipment->>'carrier_name'), ''), 'Internal Fleet'),
    nullif(btrim(p_shipment->>'tracking_number'), ''),
    nullif(btrim(p_shipment->>'notes'), '')
  )
  returning id into v_shipment_id;

  for v_item in select value from jsonb_array_elements(coalesce(p_shipment->'items', '[]'::jsonb)) loop
    v_variant_id := (v_item->>'product_variant_id')::uuid;
    v_qty := coalesce((v_item->>'quantity')::numeric, 0);
    if v_qty <= 0 then
      continue;
    end if;

    select coalesce(nullif(pv.average_cost, 0), pv.purchase_price, 0)
    into v_unit_cost
    from public.product_variants pv
    where pv.id = v_variant_id and pv.company_id = v_company_id;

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
  end loop;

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

  for v_item in select value from jsonb_array_elements(coalesce(p_received_items, '[]'::jsonb)) loop
    v_variant_id := (v_item->>'product_variant_id')::uuid;
    v_received := coalesce((v_item->>'received_quantity')::numeric, 0);

    select dispatched_quantity into v_dispatched
    from public.branch_transfer_shipment_items
    where shipment_id = p_shipment_id and product_variant_id = v_variant_id
    limit 1;

    v_discrepancy := coalesce(v_dispatched, v_received) - v_received;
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
-- 5. Petty Cash Replenishment RPC (src/services/pettyCashService.ts)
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
  if p_amount is null or p_amount <= 0 then
    raise exception 'Replenishment amount must be greater than zero';
  end if;

  -- Locate Petty Cash account (or fallback to Cash in Hand)
  select id into v_petty_account_id
  from public.chart_of_accounts
  where company_id = v_company_id
    and deleted_at is null
    and (account_code = '1010' or account_name ilike '%petty%')
  order by case when account_code = '1010' then 0 else 1 end
  limit 1;

  if v_petty_account_id is null then
    select id into v_petty_account_id
    from public.chart_of_accounts
    where company_id = v_company_id and deleted_at is null and account_code = '1000'
    limit 1;
  end if;

  -- Resolve source Chart of Accounts ID (supports either COA id or bank_accounts id)
  select id into v_source_coa_id
  from public.chart_of_accounts
  where company_id = v_company_id and deleted_at is null and id = p_source_account_id
  limit 1;

  if v_source_coa_id is null then
    select account_id into v_source_coa_id
    from public.bank_accounts
    where company_id = v_company_id and id = p_source_account_id
    limit 1;
  end if;

  if v_source_coa_id is null then
    select id into v_source_coa_id
    from public.chart_of_accounts
    where company_id = v_company_id and deleted_at is null and account_code in ('1020', '1000')
    order by account_code asc
    limit 1;
  end if;

  if v_petty_account_id is not null and v_source_coa_id is not null and v_petty_account_id <> v_source_coa_id then
    v_entry_number := 'PCR-' || to_char(now() at time zone 'Asia/Colombo', 'YYYYMMDDHH24MISS');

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
  end if;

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
    jsonb_build_object('amount', p_amount, 'reference', p_reference, 'source_account_id', p_source_account_id)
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
