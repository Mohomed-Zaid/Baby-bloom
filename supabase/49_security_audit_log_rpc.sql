-- Migration 49: Security Audit Trail RPC & Cross-User Visibility
-- Keeps public.audit_logs tamper-evident (no direct authenticated INSERT/UPDATE/DELETE)
-- while allowing authenticated staff sessions to log login/logout and client operational
-- actions into public.audit_logs via a SECURITY DEFINER RPC, and allowing authorized
-- admins/auditors to inspect all staff members' logins, logouts, and database work.

create or replace function public.record_client_audit_event(
  p_branch_id uuid default null,
  p_action text default 'OTHER',
  p_module text default 'client',
  p_table_name text default 'client_action',
  p_record_id uuid default null,
  p_old_values jsonb default null,
  p_new_values jsonb default null,
  p_reason text default null,
  p_user_agent text default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_company_id uuid;
  v_branch_id uuid := null;
  v_audit_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication required to record audit event' using errcode = '42501';
  end if;

  select p.company_id
    into v_company_id
  from public.profiles p
  where p.id = v_user_id
    and p.status = 'active'::public.user_status
  limit 1;

  if v_company_id is null then
    raise exception 'Active company profile required to record audit event' using errcode = '42501';
  end if;

  if p_branch_id is not null then
    select b.id
      into v_branch_id
    from public.branches b
    where b.id = p_branch_id
      and b.company_id = v_company_id
      and b.deleted_at is null
    limit 1;
  end if;

  insert into public.audit_logs (
    company_id,
    branch_id,
    user_id,
    action,
    module,
    table_name,
    record_id,
    old_values,
    new_values,
    reason,
    user_agent
  ) values (
    v_company_id,
    v_branch_id,
    v_user_id,
    coalesce(nullif(btrim(p_action), ''), 'OTHER'),
    coalesce(nullif(btrim(p_module), ''), 'client'),
    coalesce(nullif(btrim(p_table_name), ''), 'client_action'),
    p_record_id,
    p_old_values,
    p_new_values,
    p_reason,
    p_user_agent
  )
  returning id into v_audit_id;

  return v_audit_id;
end;
$$;

revoke all on function public.record_client_audit_event(
  uuid, text, text, text, uuid, jsonb, jsonb, text, text
) from public, anon;

grant execute on function public.record_client_audit_event(
  uuid, text, text, text, uuid, jsonb, jsonb, text, text
) to authenticated, service_role;

-- Ensure OWNER and ADMIN roles have audit.view enabled in role_permissions
insert into public.permissions (permission_key, module, name, description)
values (
  'audit.view',
  'audit',
  'View',
  'Allows view operations in audit'
)
on conflict (permission_key) do nothing;

insert into public.role_permissions (role_id, permission_id, company_id, is_allowed)
select r.id, perm.id, r.company_id, true
from public.roles r
cross join public.permissions perm
where r.code in ('OWNER', 'ADMIN')
  and perm.permission_key = 'audit.view'
on conflict (role_id, permission_id) do update
  set is_allowed = excluded.is_allowed;

-- Allow company admins/owners (across all company branches) and users with audit.view
-- (including granular overrides) to read public.audit_logs across all company staff.
drop policy if exists audit_read_authorised on public.audit_logs;
create policy audit_read_authorised on public.audit_logs
  for select to authenticated
  using (
    company_id = public.current_user_company_id()
    and (
      public.current_user_is_admin()
      or (
        (branch_id is null or public.user_has_branch_access(branch_id))
        and (
          public.user_has_permission('audit.view')
          or public.user_has_granular_permission(auth.uid(), 'audit.view')
        )
      )
    )
  );

-- Allow auditors with audit.view (in addition to admins) to resolve actor names/emails
drop policy if exists profiles_read_self_or_admin on public.profiles;
create policy profiles_read_self_or_admin on public.profiles
  for select to authenticated
  using (
    id = auth.uid()
    or (
      company_id = public.current_user_company_id()
      and (
        public.current_user_is_admin()
        or public.user_has_permission('audit.view')
        or public.user_has_granular_permission(auth.uid(), 'audit.view')
      )
    )
  );
