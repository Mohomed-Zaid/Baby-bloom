-- Migration 64: Ensure OWNER & ADMIN roles have all permissions (including shifts.* and orders.*)
--
-- Root cause:
--   50_cashier_role_permissions.sql inserted shifts.view, shifts.manage, shifts.close,
--   orders.view, orders.create, orders.dispatch, orders.deliver, dashboard.view,
--   sales.print, and reports.view, but only granted them to CASHIER roles.
--   As a result, OWNER and ADMIN users lacked shifts.view / shifts.manage / shifts.close:
--   open_pos_session succeeded via sales.create, but pos_register_sessions RLS hid the
--   opened shift because user_has_permission('shifts.view') returned false.

-- 1. Grant every permission in public.permissions to OWNER and ADMIN roles
insert into public.role_permissions (role_id, permission_id, company_id, is_allowed)
select
  r.id,
  p.id,
  r.company_id,
  true
from public.roles r
cross join public.permissions p
where r.code in ('OWNER', 'ADMIN')
on conflict (role_id, permission_id) do update
  set is_allowed = true;

-- 2. Grant shift, order, and reporting permissions to MANAGER roles
insert into public.role_permissions (role_id, permission_id, company_id, is_allowed)
select
  r.id,
  p.id,
  r.company_id,
  true
from public.roles r
join public.permissions p
  on p.permission_key in (
    'dashboard.view',
    'shifts.view',
    'shifts.manage',
    'shifts.close',
    'orders.view',
    'orders.create',
    'orders.dispatch',
    'orders.deliver',
    'sales.print',
    'reports.view'
  )
where r.code = 'MANAGER'
on conflict (role_id, permission_id) do update
  set is_allowed = true;

-- 3. Align pos_register_sessions & pos_register_cash_movements SELECT policies
--    so users who can open/transact shifts (shifts.view, shifts.manage, or sales.create) can also read them
drop policy if exists pos_register_sessions_select on public.pos_register_sessions;
create policy pos_register_sessions_select on public.pos_register_sessions
  for select to authenticated
  using (
    company_id = public.current_user_company_id()
    and public.user_has_branch_access(branch_id)
    and (
      public.user_has_permission('shifts.view')
      or public.user_has_permission('shifts.manage')
      or public.user_has_permission('sales.create')
    )
  );

drop policy if exists pos_register_cash_movements_select on public.pos_register_cash_movements;
create policy pos_register_cash_movements_select on public.pos_register_cash_movements
  for select to authenticated
  using (
    company_id = public.current_user_company_id()
    and public.user_has_branch_access(branch_id)
    and (
      public.user_has_permission('shifts.view')
      or public.user_has_permission('shifts.manage')
      or public.user_has_permission('sales.create')
    )
  );
