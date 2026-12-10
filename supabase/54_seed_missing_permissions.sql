-- Migration 54: Seed missing finance & banking permissions, grant to existing roles,
-- and update provision_cashier_user so cashiers do not receive finance permissions.

-- 1. Insert missing permission keys into public.permissions
insert into public.permissions (permission_key, module, name, description)
values
  ('petty_cash.view', 'finance', 'View Petty Cash', 'Allows viewing petty cash funds, balances, and vouchers'),
  ('petty_cash.create', 'finance', 'Create Petty Cash Vouchers', 'Allows creating petty cash expense and replenishment requests'),
  ('petty_cash.approve', 'finance', 'Approve Petty Cash Vouchers', 'Allows approving submitted petty cash requests'),
  ('petty_cash.post', 'finance', 'Post Petty Cash Vouchers', 'Allows posting petty cash vouchers and replenishments to the ledger'),
  ('bank_recon.view', 'banking', 'View Bank Reconciliation', 'Allows viewing bank reconciliation statements and matched items'),
  ('bank_recon.reconcile', 'banking', 'Reconcile Bank Statements', 'Allows matching and finalizing bank reconciliation entries'),
  ('cash_bank_book.view', 'banking', 'View Cash & Bank Book', 'Allows viewing cash and bank book ledgers and balances'),
  ('income_expense.view', 'finance', 'View Direct Income & Expenses', 'Allows viewing direct income and operating expense vouchers'),
  ('income_expense.create', 'finance', 'Post Direct Income & Expenses', 'Allows creating and posting direct income and expense vouchers'),
  ('payables.settle', 'finance', 'Settle Supplier Payables', 'Allows settling supplier payables and vendor balances')
on conflict (permission_key) do update
  set module = excluded.module,
      name = excluded.name,
      description = excluded.description;

-- 2. Grant (or explicitly deny) these permissions across existing companies' roles
insert into public.role_permissions (role_id, permission_id, company_id, is_allowed)
select
  r.id,
  p.id,
  r.company_id,
  case
    when r.code in ('OWNER', 'ADMIN', 'ACCOUNTANT') then true
    when r.code = 'MANAGER' and p.permission_key like '%.view' then true
    else false
  end as is_allowed
from public.roles r
cross join public.permissions p
where r.code in ('OWNER', 'ADMIN', 'ACCOUNTANT', 'MANAGER', 'CASHIER', 'STOCK_KEEPER')
  and p.permission_key in (
    'petty_cash.view',
    'petty_cash.create',
    'petty_cash.approve',
    'petty_cash.post',
    'bank_recon.view',
    'bank_recon.reconcile',
    'cash_bank_book.view',
    'income_expense.view',
    'income_expense.create',
    'payables.settle'
  )
on conflict (role_id, permission_id) do update
  set is_allowed = excluded.is_allowed;

-- 3. Update provision_cashier_user (from migration 51) so newly provisioned cashiers
--    receive only the migration-50 cashier allowlist (no finance/petty-cash/bank-recon permissions).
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

  -- 2. Resolve the primary Admin/Owner company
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

  -- 8. Apply exact migration-50 CASHIER permission allowlist (excludes finance/petty-cash/bank-recon)
  with allowed_cashier_keys(permission_key) as (
    values
      ('dashboard.view'),
      ('customers.view'),
      ('customers.create'),
      ('customers.update'),
      ('vendors.view'),
      ('vendors.create'),
      ('vendors.update'),
      ('products.view'),
      ('inventory.view'),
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
      ('shifts.view'),
      ('shifts.manage'),
      ('shifts.close'),
      ('customer_statements.view'),
      ('vendor_statements.view'),
      ('accounting.view'),
      ('accounting.update'),
      ('receivables.receive'),
      ('customer_payments.create'),
      ('customer_payments.post'),
      ('reports.view')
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
