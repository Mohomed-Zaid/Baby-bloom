-- Migration 58: Customer Orders, Tier Pricing, Credit Status, Stock Reservations, and Delivery Posting
-- Safe to re-run (idempotent).

-- ============================================================================
-- 1. Tables: customer_orders & customer_order_items
-- ============================================================================
create table if not exists public.customer_orders (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  branch_id uuid not null,
  warehouse_id uuid not null,
  stock_location_id uuid not null,
  order_number text not null check (btrim(order_number) <> ''),
  customer_id uuid not null,
  order_date date not null default ((now() at time zone 'Asia/Colombo')::date),
  expected_delivery_date date,
  order_status text not null default 'pending' check (order_status in ('pending', 'confirmed', 'processing', 'dispatched', 'delivered', 'cancelled')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'partially_paid', 'paid')),
  delivery_type text not null default 'courier' check (delivery_type in ('store_pickup', 'courier', 'internal_delivery')),
  courier_name text,
  tracking_number text,
  delivery_address text,
  contact_phone text,
  pricing_tier text not null default 'retail' check (pricing_tier in ('retail', 'wholesale', 'tier_1', 'tier_2', 'special')),
  subtotal numeric(18,2) not null default 0 check (subtotal >= 0),
  discount_total numeric(18,2) not null default 0 check (discount_total >= 0),
  tax_total numeric(18,2) not null default 0 check (tax_total >= 0),
  grand_total numeric(18,2) not null default 0 check (grand_total >= 0),
  advance_paid numeric(18,2) not null default 0 check (advance_paid >= 0),
  balance_amount numeric(18,2) not null default 0 check (balance_amount >= 0),
  assigned_rep_id uuid references public.profiles(id) on delete set null,
  sales_invoice_id uuid references public.sales_invoices(id) on delete set null,
  notes text,
  dispatched_at timestamptz,
  dispatched_by uuid references auth.users(id) on delete set null,
  delivered_at timestamptz,
  delivered_by uuid references auth.users(id) on delete set null,
  cancelled_at timestamptz,
  cancelled_by uuid references auth.users(id) on delete set null,
  cancellation_reason text,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, branch_id, order_number),
  constraint customer_orders_branch_fk foreign key (company_id, branch_id) references public.branches(company_id, id) on delete restrict,
  constraint customer_orders_warehouse_fk foreign key (company_id, branch_id, warehouse_id) references public.warehouses(company_id, branch_id, id) on delete restrict,
  constraint customer_orders_location_fk foreign key (company_id, stock_location_id) references public.stock_locations(company_id, id) on delete restrict,
  constraint customer_orders_customer_fk foreign key (company_id, customer_id) references public.customers(company_id, id) on delete restrict
);

create index if not exists customer_orders_lookup_idx
  on public.customer_orders (company_id, order_status, order_date desc, created_at desc);

create table if not exists public.customer_order_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  order_id uuid not null,
  product_variant_id uuid not null,
  ordered_quantity numeric(18,4) not null check (ordered_quantity > 0),
  allocated_quantity numeric(18,4) not null default 0 check (allocated_quantity >= 0),
  delivered_quantity numeric(18,4) not null default 0 check (delivered_quantity >= 0),
  unit_price numeric(18,4) not null check (unit_price >= 0),
  discount_amount numeric(18,2) not null default 0 check (discount_amount >= 0),
  tax_amount numeric(18,2) not null default 0 check (tax_amount >= 0),
  line_total numeric(18,2) not null default 0 check (line_total >= 0),
  remarks text,
  created_at timestamptz not null default now(),
  unique (company_id, id),
  constraint customer_order_items_order_fk foreign key (company_id, order_id) references public.customer_orders(company_id, id) on delete cascade,
  constraint customer_order_items_variant_fk foreign key (company_id, product_variant_id) references public.product_variants(company_id, id) on delete restrict
);

create unique index if not exists customer_order_items_uidx
  on public.customer_order_items (order_id, product_variant_id);

-- ============================================================================
-- 2. RLS & Privileges
-- ============================================================================
alter table public.customer_orders enable row level security;
alter table public.customer_order_items enable row level security;

drop policy if exists customer_orders_select on public.customer_orders;
create policy customer_orders_select on public.customer_orders
  for select to authenticated
  using (
    company_id = public.current_user_company_id()
    and public.user_has_branch_access(branch_id)
    and (public.user_has_permission('orders.view') or public.user_has_permission('sales.view'))
  );

drop policy if exists customer_order_items_select on public.customer_order_items;
create policy customer_order_items_select on public.customer_order_items
  for select to authenticated
  using (
    exists (
      select 1 from public.customer_orders o
      where o.id = customer_order_items.order_id
        and o.company_id = public.current_user_company_id()
        and public.user_has_branch_access(o.branch_id)
        and (public.user_has_permission('orders.view') or public.user_has_permission('sales.view'))
    )
  );

revoke all on table public.customer_orders from public, anon;
grant select on table public.customer_orders to authenticated;

revoke all on table public.customer_order_items from public, anon;
grant select on table public.customer_order_items to authenticated;

-- ============================================================================
-- 3. RPCs: get_customer_credit_status & get_customer_tier_price
-- ============================================================================
create or replace function public.get_customer_credit_status(p_customer_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_company_id uuid := public.current_user_company_id();
  v_cust public.customers%rowtype;
  v_ledger_outstanding numeric(18,2) := 0;
  v_overdue numeric(18,2) := 0;
  v_open_orders numeric(18,2) := 0;
  v_total_outstanding numeric(18,2);
  v_available numeric(18,2);
  v_today date := (now() at time zone 'Asia/Colombo')::date;
begin
  if auth.uid() is null or v_company_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not (public.user_has_permission('orders.view') or public.user_has_permission('sales.view') or public.user_has_permission('customers.view')) then
    raise exception 'Permission required to view customer credit status' using errcode = '42501';
  end if;

  select * into v_cust
  from public.customers
  where id = p_customer_id and company_id = v_company_id;

  if not found then
    raise exception 'Customer not found';
  end if;

  select coalesce(sum(balance_amount), 0),
         coalesce(sum(case when due_date < v_today then balance_amount else 0 end), 0)
    into v_ledger_outstanding, v_overdue
  from public.sales_invoices
  where company_id = v_company_id
    and customer_id = p_customer_id
    and status = 'posted'
    and balance_amount > 0;

  select coalesce(sum(balance_amount), 0)
    into v_open_orders
  from public.customer_orders
  where company_id = v_company_id
    and customer_id = p_customer_id
    and order_status not in ('delivered', 'cancelled');

  v_total_outstanding := round(v_ledger_outstanding + v_open_orders, 2);
  v_available := greatest(0, round(coalesce(v_cust.credit_limit, 0) - v_total_outstanding, 2));

  return jsonb_build_object(
    'customer_id', v_cust.id,
    'customer_code', v_cust.customer_code,
    'name', v_cust.name,
    'credit_limit', coalesce(v_cust.credit_limit, 0),
    'credit_days', coalesce(v_cust.credit_days, 0),
    'pricing_tier', case when v_cust.customer_type = 'wholesale' then 'wholesale' else 'retail' end,
    'is_credit_blocked', (v_cust.status <> 'active'),
    'total_outstanding', v_total_outstanding,
    'overdue_amount', v_overdue,
    'available_credit', v_available,
    'is_over_limit', (coalesce(v_cust.credit_limit, 0) > 0 and v_total_outstanding > v_cust.credit_limit)
  );
end;
$$;

revoke all on function public.get_customer_credit_status(uuid) from public, anon;
grant execute on function public.get_customer_credit_status(uuid) to authenticated;

create or replace function public.get_customer_tier_price(
  p_customer_id uuid,
  p_product_variant_id uuid
)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_company_id uuid := public.current_user_company_id();
  v_ctype public.customer_type;
  v_v public.product_variants%rowtype;
begin
  if auth.uid() is null or v_company_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into v_v
  from public.product_variants
  where id = p_product_variant_id and company_id = v_company_id and deleted_at is null;

  if not found then
    raise exception 'Product variant not found';
  end if;

  if p_customer_id is not null then
    select customer_type into v_ctype
    from public.customers
    where id = p_customer_id and company_id = v_company_id;
  end if;

  if v_ctype = 'wholesale' and coalesce(v_v.wholesale_price, 0) > 0 then
    return v_v.wholesale_price;
  end if;
  return coalesce(v_v.retail_price, 0);
end;
$$;

revoke all on function public.get_customer_tier_price(uuid, uuid) from public, anon;
grant execute on function public.get_customer_tier_price(uuid, uuid) to authenticated;

-- ============================================================================
-- 4. RPC: create_customer_order
-- ============================================================================
create or replace function public.create_customer_order(p_order jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid := public.current_user_company_id();
  v_user_id uuid := auth.uid();
  v_branch_id uuid := nullif(btrim(p_order->>'branch_id'), '')::uuid;
  v_wh_id uuid := nullif(btrim(p_order->>'warehouse_id'), '')::uuid;
  v_loc_id uuid := nullif(btrim(p_order->>'stock_location_id'), '')::uuid;
  v_cust_id uuid := nullif(btrim(p_order->>'customer_id'), '')::uuid;
  v_delivery_type text := case
    when p_order->>'delivery_type' = 'pickup' then 'store_pickup'
    when p_order->>'delivery_type' = 'direct' then 'internal_delivery'
    when p_order->>'delivery_type' in ('store_pickup', 'courier', 'internal_delivery') then p_order->>'delivery_type'
    else 'courier'
  end;
  v_pricing_tier text := coalesce(nullif(btrim(p_order->>'pricing_tier'), ''), 'retail');
  v_order_date date := coalesce(nullif(btrim(p_order->>'order_date'), '')::date, (now() at time zone 'Asia/Colombo')::date);
  v_expected_date date := nullif(btrim(p_order->>'expected_delivery_date'), '')::date;
  v_advance numeric(18,2) := round(coalesce((p_order->>'advance_paid')::numeric, 0), 2);
  v_items jsonb := p_order->'items';
  v_item jsonb;
  v_variant_id uuid;
  v_qty numeric(18,4);
  v_price numeric(18,4);
  v_disc numeric(18,2);
  v_tax numeric(18,2);
  v_line_total numeric(18,2);
  v_subtotal numeric(18,2) := 0;
  v_discount_total numeric(18,2) := 0;
  v_tax_total numeric(18,2) := 0;
  v_grand_total numeric(18,2);
  v_balance numeric(18,2);
  v_pay_status text;
  v_order_id uuid;
  v_order_num text;
  v_stock_state record;
  v_allow_company_neg boolean := false;
  v_product_neg boolean := false;
  v_seen uuid[] := '{}';
begin
  if v_user_id is null or v_company_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not public.user_has_permission('orders.create') then
    raise exception 'orders.create permission required' using errcode = '42501';
  end if;
  if v_branch_id is null or not public.user_can_transact_in_branch(v_branch_id) then
    raise exception 'Not authorised to create orders in this branch' using errcode = '42501';
  end if;
  if not exists (select 1 from public.warehouses where id = v_wh_id and branch_id = v_branch_id and company_id = v_company_id and is_active = true) then
    raise exception 'Valid warehouse in branch is required';
  end if;
  if not exists (select 1 from public.stock_locations where id = v_loc_id and warehouse_id = v_wh_id and branch_id = v_branch_id and company_id = v_company_id and is_active = true) then
    raise exception 'Valid stock location in warehouse is required';
  end if;
  if not exists (select 1 from public.customers where id = v_cust_id and company_id = v_company_id) then
    raise exception 'Valid customer is required';
  end if;
  if v_items is null or jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then
    raise exception 'At least one order item is required';
  end if;

  select coalesce((setting_value->>'allow_negative_stock')::boolean, false)
    into v_allow_company_neg
  from public.business_settings
  where company_id = v_company_id and setting_key = 'inventory_policy';

  v_order_num := public.next_document_number(v_company_id, v_branch_id, 'sales_order');

  insert into public.customer_orders (
    company_id, branch_id, warehouse_id, stock_location_id, order_number, customer_id,
    order_date, expected_delivery_date, order_status, payment_status, delivery_type,
    delivery_address, contact_phone, pricing_tier, advance_paid, notes, created_by
  ) values (
    v_company_id, v_branch_id, v_wh_id, v_loc_id, v_order_num, v_cust_id,
    v_order_date, v_expected_date, 'confirmed', 'unpaid', v_delivery_type,
    nullif(btrim(p_order->>'delivery_address'), ''), nullif(btrim(p_order->>'contact_phone'), ''),
    v_pricing_tier, v_advance, nullif(btrim(p_order->>'notes'), ''), v_user_id
  ) returning id into v_order_id;

  for v_item in select value from jsonb_array_elements(v_items) loop
    v_variant_id := nullif(btrim(v_item->>'product_variant_id'), '')::uuid;
    v_qty := coalesce((v_item->>'ordered_quantity')::numeric, (v_item->>'quantity')::numeric);
    v_price := coalesce((v_item->>'unit_price')::numeric, 0);
    v_disc := round(coalesce((v_item->>'discount_amount')::numeric, 0), 2);
    v_tax := round(coalesce((v_item->>'tax_amount')::numeric, 0), 2);

    if v_variant_id is null or v_qty is null or v_qty <= 0 then
      raise exception 'Each order item requires product_variant_id and positive quantity';
    end if;
    if v_variant_id = any(v_seen) then
      raise exception 'Duplicate product_variant_id % in order', v_variant_id;
    end if;
    v_seen := array_append(v_seen, v_variant_id);

    select p.allow_negative_stock into v_product_neg
    from public.product_variants pv
    join public.products p on p.id = pv.product_id
    where pv.id = v_variant_id and pv.company_id = v_company_id and pv.deleted_at is null;

    if not found then
      raise exception 'Product variant % not found for company', v_variant_id;
    end if;

    perform pg_advisory_xact_lock(hashtextextended(v_loc_id::text || v_variant_id::text, 0));
    select * into v_stock_state from public.inventory_stock_state(v_company_id, v_loc_id, v_variant_id);
    if v_qty > v_stock_state.available and not (coalesce(v_allow_company_neg, false) and coalesce(v_product_neg, false)) then
      raise exception 'Insufficient available stock for variant %: available %, ordered %', v_variant_id, v_stock_state.available, v_qty;
    end if;

    v_line_total := greatest(0, round(v_qty * v_price - v_disc + v_tax, 2));
    v_subtotal := v_subtotal + round(v_qty * v_price, 2);
    v_discount_total := v_discount_total + v_disc;
    v_tax_total := v_tax_total + v_tax;

    insert into public.customer_order_items (
      company_id, order_id, product_variant_id, ordered_quantity, allocated_quantity,
      unit_price, discount_amount, tax_amount, line_total, remarks
    ) values (
      v_company_id, v_order_id, v_variant_id, v_qty, v_qty,
      v_price, v_disc, v_tax, v_line_total, nullif(btrim(v_item->>'remarks'), '')
    );

    insert into public.stock_reservations (
      company_id, branch_id, warehouse_id, stock_location_id, product_variant_id,
      source_type, source_id, quantity, status, expires_at, created_by
    ) values (
      v_company_id, v_branch_id, v_wh_id, v_loc_id, v_variant_id,
      'customer_order', v_order_id, v_qty, 'active', null, v_user_id
    );
  end loop;

  v_grand_total := greatest(0, round(v_subtotal - v_discount_total + v_tax_total, 2));
  v_balance := greatest(0, round(v_grand_total - v_advance, 2));
  v_pay_status := case
    when v_balance <= 0 and v_grand_total > 0 then 'paid'
    when v_advance > 0 then 'partially_paid'
    else 'unpaid'
  end;

  update public.customer_orders
  set
    subtotal = v_subtotal,
    discount_total = v_discount_total,
    tax_total = v_tax_total,
    grand_total = v_grand_total,
    balance_amount = v_balance,
    payment_status = v_pay_status,
    updated_at = now()
  where id = v_order_id;

  insert into public.audit_logs (
    company_id, branch_id, user_id, action, module, table_name, record_id, new_values
  ) values (
    v_company_id, v_branch_id, v_user_id, 'CREATE_CUSTOMER_ORDER', 'orders', 'customer_orders',
    v_order_id, jsonb_build_object('order_number', v_order_num, 'grand_total', v_grand_total, 'advance_paid', v_advance)
  );

  return jsonb_build_object(
    'success', true,
    'order_id', v_order_id,
    'order_number', v_order_num,
    'order_status', 'confirmed',
    'grand_total', v_grand_total,
    'advance_paid', v_advance,
    'balance_amount', v_balance
  );
end;
$$;

revoke all on function public.create_customer_order(jsonb) from public, anon;
grant execute on function public.create_customer_order(jsonb) to authenticated;

-- ============================================================================
-- 5. RPC: dispatch_customer_order
-- ============================================================================
create or replace function public.dispatch_customer_order(
  p_order_id uuid,
  p_tracking_data jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid := public.current_user_company_id();
  v_user_id uuid := auth.uid();
  v_order public.customer_orders%rowtype;
  v_courier text := nullif(btrim(p_tracking_data->>'courier_name'), '');
  v_tracking text := nullif(btrim(p_tracking_data->>'tracking_number'), '');
  v_notes text := nullif(btrim(p_tracking_data->>'dispatch_notes'), '');
begin
  if v_user_id is null or v_company_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not public.user_has_permission('orders.dispatch') then
    raise exception 'orders.dispatch permission required' using errcode = '42501';
  end if;

  select * into v_order
  from public.customer_orders
  where id = p_order_id and company_id = v_company_id
  for update;

  if not found then
    raise exception 'Customer order not found';
  end if;
  if not public.user_can_transact_in_branch(v_order.branch_id) then
    raise exception 'Not authorised to dispatch orders in this branch' using errcode = '42501';
  end if;
  if v_order.order_status not in ('pending', 'confirmed', 'processing') then
    raise exception 'Order % cannot be dispatched from status %', v_order.order_number, v_order.order_status;
  end if;

  update public.customer_orders
  set
    order_status = 'dispatched',
    courier_name = coalesce(v_courier, courier_name),
    tracking_number = coalesce(v_tracking, tracking_number),
    dispatched_at = now(),
    dispatched_by = v_user_id,
    notes = case when v_notes is not null then coalesce(notes || ' | ', '') || 'Dispatch: ' || v_notes else notes end,
    updated_at = now()
  where id = p_order_id;

  insert into public.audit_logs (
    company_id, branch_id, user_id, action, module, table_name, record_id, new_values
  ) values (
    v_company_id, v_order.branch_id, v_user_id, 'DISPATCH_CUSTOMER_ORDER', 'orders', 'customer_orders',
    p_order_id, jsonb_build_object('courier_name', v_courier, 'tracking_number', v_tracking)
  );

  return jsonb_build_object(
    'success', true,
    'order_id', p_order_id,
    'order_status', 'dispatched'
  );
end;
$$;

revoke all on function public.dispatch_customer_order(uuid, jsonb) from public, anon;
grant execute on function public.dispatch_customer_order(uuid, jsonb) to authenticated;

-- ============================================================================
-- 6. RPC: cancel_customer_order
-- ============================================================================
create or replace function public.cancel_customer_order(
  p_order_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid := public.current_user_company_id();
  v_user_id uuid := auth.uid();
  v_order public.customer_orders%rowtype;
begin
  if v_user_id is null or v_company_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not (public.user_has_permission('orders.create') or public.user_has_permission('orders.dispatch')) then
    raise exception 'Order management permission required' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'Cancellation reason is required';
  end if;

  select * into v_order
  from public.customer_orders
  where id = p_order_id and company_id = v_company_id
  for update;

  if not found then
    raise exception 'Customer order not found';
  end if;
  if not public.user_can_transact_in_branch(v_order.branch_id) then
    raise exception 'Not authorised to cancel orders in this branch' using errcode = '42501';
  end if;
  if v_order.order_status in ('delivered', 'cancelled') then
    raise exception 'Order % cannot be cancelled from status %', v_order.order_number, v_order.order_status;
  end if;

  update public.stock_reservations
  set status = 'released', released_at = now(), released_by = v_user_id
  where company_id = v_company_id
    and source_type = 'customer_order'
    and source_id = p_order_id
    and status = 'active';

  update public.customer_orders
  set
    order_status = 'cancelled',
    cancellation_reason = btrim(p_reason),
    cancelled_at = now(),
    cancelled_by = v_user_id,
    updated_at = now()
  where id = p_order_id;

  insert into public.audit_logs (
    company_id, branch_id, user_id, action, module, table_name, record_id, reason
  ) values (
    v_company_id, v_order.branch_id, v_user_id, 'CANCEL_CUSTOMER_ORDER', 'orders', 'customer_orders',
    p_order_id, btrim(p_reason)
  );

  return jsonb_build_object(
    'success', true,
    'order_id', p_order_id,
    'order_status', 'cancelled'
  );
end;
$$;

revoke all on function public.cancel_customer_order(uuid, text) from public, anon;
grant execute on function public.cancel_customer_order(uuid, text) to authenticated;

-- ============================================================================
-- 7. RPC: deliver_customer_order (releases reservation & posts sales invoice via post_sales_invoice)
-- ============================================================================
create or replace function public.deliver_customer_order(
  p_order_id uuid,
  p_payment_data jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid := public.current_user_company_id();
  v_user_id uuid := auth.uid();
  v_order public.customer_orders%rowtype;
  v_today date := (now() at time zone 'Asia/Colombo')::date;
  v_pay_amt numeric(18,2) := round(coalesce((p_payment_data->>'amount')::numeric, 0), 2);
  v_pay_method_raw text := lower(btrim(coalesce(p_payment_data->>'payment_method', 'cash')));
  v_pay_method public.customer_payment_method;
  v_bank_id uuid := nullif(btrim(p_payment_data->>'bank_account_id'), '')::uuid;
  v_pay_ref text := nullif(btrim(p_payment_data->>'payment_reference'), '');
  v_total_paid numeric(18,2);
  v_balance numeric(18,2);
  v_pay_status text;
  v_inv_id uuid;
  v_inv_num text;
  v_pay_num text;
  v_inv_type public.sales_invoice_type;
begin
  if v_user_id is null or v_company_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not public.user_has_permission('orders.deliver') then
    raise exception 'orders.deliver permission required' using errcode = '42501';
  end if;
  if not (public.user_has_permission('sales.create') and public.user_has_permission('sales.post')) then
    raise exception 'sales.create and sales.post permissions are required to invoice delivered orders' using errcode = '42501';
  end if;

  select * into v_order
  from public.customer_orders
  where id = p_order_id and company_id = v_company_id
  for update;

  if not found then
    raise exception 'Customer order not found';
  end if;
  if not public.user_can_transact_in_branch(v_order.branch_id) then
    raise exception 'Not authorised to deliver orders in this branch' using errcode = '42501';
  end if;
  if v_order.order_status in ('delivered', 'cancelled') then
    raise exception 'Order % cannot be delivered from status %', v_order.order_number, v_order.order_status;
  end if;
  if v_pay_amt < 0 then
    raise exception 'Payment amount cannot be negative';
  end if;

  -- Release order stock reservations before post_sales_invoice deducts stock
  update public.stock_reservations
  set status = 'released', released_at = now(), released_by = v_user_id
  where company_id = v_company_id
    and source_type = 'customer_order'
    and source_id = p_order_id
    and status = 'active';

  v_total_paid := least(v_order.grand_total, round(v_order.advance_paid + v_pay_amt, 2));
  v_balance := greatest(0, round(v_order.grand_total - v_total_paid, 2));
  v_pay_status := case
    when v_balance <= 0 and v_order.grand_total > 0 then 'paid'
    when v_total_paid > 0 then 'partially_paid'
    else 'unpaid'
  end;

  v_inv_type := case when v_balance <= 0 then 'cash' else 'credit' end;
  v_inv_num := public.next_document_number(v_company_id, v_order.branch_id, 'invoice');

  insert into public.sales_invoices (
    company_id, branch_id, warehouse_id, stock_location_id, invoice_number, customer_id,
    invoice_date, due_date, invoice_type, status, subtotal, item_discount_total,
    tax_total, grand_total, paid_amount, balance_amount, payment_status,
    source_order_id, notes, created_by
  ) values (
    v_company_id, v_order.branch_id, v_order.warehouse_id, v_order.stock_location_id, v_inv_num, v_order.customer_id,
    v_today, v_today, v_inv_type, 'draft', v_order.subtotal, v_order.discount_total,
    v_order.tax_total, v_order.grand_total, 0, v_order.grand_total, 'unpaid'::public.sales_payment_status,
    p_order_id, 'Delivered from Order ' || v_order.order_number, v_user_id
  ) returning id into v_inv_id;

  insert into public.sales_invoice_items (
    company_id, invoice_id, product_variant_id, quantity, unit_price,
    discount_type, discount_value, discount_amount, tax_amount, line_subtotal, line_total, remarks, created_by
  )
  select
    v_company_id, v_inv_id, i.product_variant_id, i.ordered_quantity, i.unit_price,
    'fixed_amount'::public.sales_discount_type, i.discount_amount, i.discount_amount, i.tax_amount,
    round(i.ordered_quantity * i.unit_price, 2), i.line_total, i.remarks, v_user_id
  from public.customer_order_items i
  where i.order_id = p_order_id;

  if v_total_paid > 0 then
    v_pay_method := case
      when v_pay_method_raw in ('cash', 'card', 'bank_transfer', 'cheque', 'customer_credit') then v_pay_method_raw::public.customer_payment_method
      else 'cash'::public.customer_payment_method
    end;

    if v_pay_method in ('card', 'bank_transfer') and v_bank_id is null then
      select id into v_bank_id
      from public.bank_accounts
      where company_id = v_company_id and is_active = true and deleted_at is null
      order by is_default desc, created_at asc
      limit 1;
      if v_bank_id is null then
        raise exception 'An active bank account is required for % payments', v_pay_method;
      end if;
    end if;

    v_pay_num := public.next_document_number(v_company_id, v_order.branch_id, 'receipt');
    insert into public.invoice_payments (
      company_id, branch_id, invoice_id, customer_id, payment_number, payment_date,
      payment_method, amount, bank_account_id, card_reference, notes, status, created_by
    ) values (
      v_company_id, v_order.branch_id, v_inv_id, v_order.customer_id, v_pay_num, v_today,
      v_pay_method, v_total_paid, v_bank_id, v_pay_ref, 'Payment on order delivery ' || v_order.order_number, 'draft', v_user_id
    );
  end if;

  perform public.post_sales_invoice(v_inv_id);

  update public.customer_order_items
  set delivered_quantity = ordered_quantity
  where order_id = p_order_id;

  update public.customer_orders
  set
    order_status = 'delivered',
    payment_status = v_pay_status,
    advance_paid = v_total_paid,
    balance_amount = v_balance,
    sales_invoice_id = v_inv_id,
    delivered_at = now(),
    delivered_by = v_user_id,
    updated_at = now()
  where id = p_order_id;

  insert into public.audit_logs (
    company_id, branch_id, user_id, action, module, table_name, record_id, new_values
  ) values (
    v_company_id, v_order.branch_id, v_user_id, 'DELIVER_CUSTOMER_ORDER', 'orders', 'customer_orders',
    p_order_id, jsonb_build_object('sales_invoice_id', v_inv_id, 'invoice_number', v_inv_num, 'paid_amount', v_total_paid)
  );

  return jsonb_build_object(
    'success', true,
    'order_id', p_order_id,
    'order_status', 'delivered',
    'invoice_id', v_inv_id,
    'invoice_number', v_inv_num,
    'paid_amount', v_total_paid,
    'balance_amount', v_balance
  );
end;
$$;

revoke all on function public.deliver_customer_order(uuid, jsonb) from public, anon;
grant execute on function public.deliver_customer_order(uuid, jsonb) to authenticated;
