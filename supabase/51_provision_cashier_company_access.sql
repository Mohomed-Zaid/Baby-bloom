-- Migration 51: Provision Cashier Accounts (casher@gmail.com / cashier@gmail.com)
-- into the Admin's Active Company, Cashier Role, and All Company Branches
-- so Cashiers share and see all Admin company data (Vendors, Customers, Products, Reports, Finance).

insert into public.permissions (permission_key, module, name, description)
values
  ('dashboard.view', 'admin', 'View Analytics Dashboard', 'Access Dashboard workspace'),
  ('admin.users', 'admin', 'Manage Staff Users', 'Manage staff users'),
  ('admin.privileges', 'admin', 'Manage Privileges', 'Manage user privilege matrix'),
  ('admin.counters', 'admin', 'Manage Registers & Counters', 'Manage POS registers and counters'),
  ('admin.register_sessions', 'admin', 'Manage Register Shifts', 'Manage register shift sessions'),
  ('banking.cheque_books', 'banking', 'Manage Cheque Books', 'Manage cheque book registries'),
  ('banking.cards', 'banking', 'Manage Bank Cards', 'Manage bank card records'),
  ('accounting.debit_credit_notes', 'accounting', 'Manage Adjustment Notes', 'Issue adjustment notes'),
  ('accounting.reports', 'accounting', 'View Financial Reports', 'View financial reports'),
  ('vendors.view', 'purchases', 'View Suppliers', 'Access supplier directory and contact details'),
  ('vendors.create', 'purchases', 'Create Suppliers', 'Register new product vendors and distributors'),
  ('vendors.update', 'purchases', 'Update Suppliers', 'Edit supplier payment terms and bank details'),
  ('customers.view', 'orders', 'View Customers', 'Browse customer directory and credit profiles'),
  ('customers.create', 'orders', 'Create Customers', 'Register new retail and credit customers'),
  ('customers.update', 'orders', 'Update Customers', 'Edit customer credit limits, contact info and status'),
  ('products.view', 'inventory', 'View Product Master', 'Browse SKU catalog, barcodes and pricing'),
  ('inventory.view', 'inventory', 'View Stock & Products', 'Read stock availability for POS and reports'),
  ('inventory.view_cost', 'inventory', 'View Inventory Valuation Cost', 'Read valuation data for Inventory & P&L reports'),
  ('purchases.view', 'purchases', 'View Purchases & GRN', 'Read purchase data for Financial & P&L reports'),
  ('audit.view', 'admin', 'View Security Audit Trail', 'Inspect Security Audit Trail'),
  ('reports.view', 'admin', 'Generate Management Reports', 'Access reports'),
  ('sms.update', 'admin', 'Manage SMS & Communications', 'Access Communication SMS modules')
on conflict (permission_key) do nothing;

create or replace function public.provision_cashier_user(p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_company_id uuid;
  v_branch_id uuid;
  v_cashier_role_id uuid;
  v_clean_email text;
  v_name text;
begin
  v_clean_email := lower(btrim(p_email));
  if v_clean_email = '' then
    return;
  end if;
  v_name := initcap(split_part(v_clean_email, '@', 1));

  -- 1. Locate auth user
  select u.id
    into v_user_id
  from auth.users u
  where lower(btrim(u.email)) = v_clean_email
  limit 1;

  if v_user_id is null then
    return;
  end if;

  -- 2. Resolve the primary Admin/Owner company (so Cashier shares the Admin's live data)
  select p.company_id
    into v_company_id
  from public.profiles p
  join auth.users u on u.id = p.id
  join public.companies c on c.id = p.company_id and c.is_active = true
  where lower(btrim(u.email)) in ('babybloom@gmail.com', 'admin@babybloom.lk', 'zaidn2848@gmail.com')
  order by c.created_at asc
  limit 1;

  if v_company_id is null then
    select p.company_id
      into v_company_id
    from public.profiles p
    join public.user_roles ur on ur.user_id = p.id and ur.company_id = p.company_id
    join public.roles r on r.id = ur.role_id and r.code in ('OWNER', 'ADMIN') and r.is_active = true
    join public.companies c on c.id = p.company_id and c.is_active = true
    order by c.created_at asc
    limit 1;
  end if;

  if v_company_id is null then
    select c.id
      into v_company_id
    from public.companies c
    where c.is_active = true
    order by c.created_at asc
    limit 1;
  end if;

  if v_company_id is null then
    return;
  end if;

  -- 3. Resolve head-office / default branch in Admin's company
  select b.id
    into v_branch_id
  from public.branches b
  where b.company_id = v_company_id
    and b.deleted_at is null
    and b.is_active = true
  order by b.is_head_office desc, b.created_at asc
  limit 1;

  if v_branch_id is null then
    insert into public.branches (company_id, code, name, is_head_office, is_active)
    values (v_company_id, 'HO', 'Head Office', true, true)
    returning id into v_branch_id;
  end if;

  -- 4. Find or create CASHIER role in Admin's company
  select r.id
    into v_cashier_role_id
  from public.roles r
  where r.company_id = v_company_id
    and r.code = 'CASHIER'
    and r.is_active = true
  limit 1;

  if v_cashier_role_id is null then
    insert into public.roles (company_id, code, name, description, is_system_role, is_active)
    values (v_company_id, 'CASHIER', 'Cashier', 'Point-of-sale and Cashier operations', true, true)
    returning id into v_cashier_role_id;
  end if;

  -- 5. Upsert Cashier profile linked to Admin's company and branch
  insert into public.profiles (
    id,
    company_id,
    staff_code,
    full_name,
    username,
    status,
    default_branch_id
  ) values (
    v_user_id,
    v_company_id,
    'CSH-' || substring(replace(v_user_id::text, '-', ''), 1, 6),
    v_name,
    lower(split_part(v_clean_email, '@', 1)) || '-' || substring(replace(v_user_id::text, '-', ''), 1, 4),
    'active',
    v_branch_id
  )
  on conflict (id) do update set
    company_id = v_company_id,
    status = 'active',
    default_branch_id = v_branch_id;

  -- 6. Replace wrong-company roles & assign CASHIER role in Admin's company
  delete from public.user_roles
  where user_id = v_user_id
    and company_id <> v_company_id;

  insert into public.user_roles (user_id, role_id, company_id)
  values (v_user_id, v_cashier_role_id, v_company_id)
  on conflict (user_id, role_id) do update set
    company_id = v_company_id;

  -- 7. Grant branch access across ALL active branches in Admin's company
  delete from public.user_branch_access
  where user_id = v_user_id
    and company_id <> v_company_id;

  insert into public.user_branch_access (user_id, branch_id, company_id, can_view, can_transact)
  select v_user_id, b.id, v_company_id, true, true
  from public.branches b
  where b.company_id = v_company_id
    and b.deleted_at is null
    and b.is_active = true
  on conflict (user_id, branch_id) do update set
    company_id = v_company_id,
    can_view = true,
    can_transact = true;

  -- 8. Grant full CASHIER permissions so Postgres RLS lets Cashier read & work on Admin data
  with allowed_cashier_keys(permission_key) as (
    values
      ('dashboard.view'),
      ('admin.users'),
      ('admin.privileges'),
      ('admin.counters'),
      ('admin.register_sessions'),
      ('banking.cheque_books'),
      ('banking.cards'),
      ('accounting.debit_credit_notes'),
      ('accounting.reports'),
      ('customers.view'),
      ('customers.create'),
      ('customers.update'),
      ('vendors.view'),
      ('vendors.create'),
      ('vendors.update'),
      ('products.view'),
      ('inventory.view'),
      ('inventory.view_cost'),
      ('purchases.view'),
      ('sales.view'),
      ('sales.create'),
      ('sales.update_draft'),
      ('sales.post'),
      ('sales.cancel'),
      ('sales.print'),
      ('orders.view'),
      ('orders.create'),
      ('orders.dispatch'),
      ('orders.deliver'),
      ('customer_statements.view'),
      ('vendor_statements.view'),
      ('supplier_payments.create'),
      ('supplier_payments.post'),
      ('petty_cash.view'),
      ('petty_cash.create'),
      ('petty_cash.approve'),
      ('petty_cash.post'),
      ('accounting.view'),
      ('accounting.update'),
      ('banking.view'),
      ('banking.update'),
      ('receivables.view'),
      ('receivables.receive'),
      ('customer_payments.create'),
      ('customer_payments.post'),
      ('payables.view'),
      ('payables.settle'),
      ('income_expense.view'),
      ('income_expense.create'),
      ('cash_bank_book.view'),
      ('bank_recon.view'),
      ('bank_recon.reconcile'),
      ('shifts.view'),
      ('shifts.manage'),
      ('shifts.close'),
      ('settings.view'),
      ('settings.update'),
      ('audit.view'),
      ('reports.view'),
      ('sms.update')
  )
  insert into public.role_permissions (role_id, permission_id, company_id, is_allowed)
  select
    v_cashier_role_id,
    p.id,
    v_company_id,
    exists (select 1 from allowed_cashier_keys ak where ak.permission_key = p.permission_key)
  from public.permissions p
  on conflict (role_id, permission_id) do update
    set is_allowed = excluded.is_allowed;
end;
$$;

-- Self-healing RPC invoked on Cashier login/hydration so unprovisioned cashiers sync automatically
create or replace function public.ensure_current_cashier_provisioned()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_uid uuid;
  v_already_ok boolean := false;
begin
  v_uid := auth.uid();
  if v_uid is null then
    return;
  end if;

  select lower(btrim(email)) into v_email
  from auth.users
  where id = v_uid
  limit 1;

  if v_email is not null and (v_email like 'casher@%' or v_email like 'cashier@%') then
    select exists (
      select 1
      from public.profiles p
      join public.user_roles ur on ur.user_id = p.id and ur.company_id = p.company_id
      join public.roles r on r.id = ur.role_id and r.code = 'CASHIER'
      join public.user_branch_access uba on uba.user_id = p.id and uba.company_id = p.company_id
      where p.id = v_uid
        and p.status = 'active'::public.user_status
    ) into v_already_ok;

    if not v_already_ok then
      perform public.provision_cashier_user(v_email);
    end if;
  end if;
end;
$$;

revoke all on function public.ensure_current_cashier_provisioned() from public, anon;
grant execute on function public.ensure_current_cashier_provisioned() to authenticated, service_role;

-- Trigger on auth.users so future casher@/cashier@ signups auto-join the Admin's company
create or replace function public.handle_cashier_auth_user_signup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if lower(btrim(new.email)) like 'casher@%' or lower(btrim(new.email)) like 'cashier@%' then
    perform public.provision_cashier_user(new.email);
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_cashier on auth.users;
create trigger on_auth_user_created_cashier
  after insert or update of email on auth.users
  for each row
  execute function public.handle_cashier_auth_user_signup();

-- Provision any existing cashier accounts in auth.users right away
select public.provision_cashier_user('casher@gmail.com');
select public.provision_cashier_user('cashier@gmail.com');
