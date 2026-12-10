-- Migration 59: Petty Cash Vouchers (draft -> approved -> posted)
-- Safe to re-run (idempotent).

-- ============================================================================
-- 1. Table: petty_cash_vouchers
-- ============================================================================
create table if not exists public.petty_cash_vouchers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  branch_id uuid not null,
  voucher_number text not null check (btrim(voucher_number) <> ''),
  voucher_date date not null default ((now() at time zone 'Asia/Colombo')::date),
  expense_account_id uuid not null,
  payee text not null check (btrim(payee) <> ''),
  amount numeric(18,2) not null check (amount > 0),
  description text not null check (btrim(description) <> ''),
  receipt_number text,
  receipt_attachment_url text,
  status text not null default 'draft' check (status in ('draft', 'approved', 'posted', 'rejected')),
  journal_entry_id uuid references public.journal_entries(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  posted_by uuid references auth.users(id) on delete set null,
  posted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, branch_id, voucher_number),
  constraint pcv_branch_fk foreign key (company_id, branch_id) references public.branches(company_id, id) on delete restrict,
  constraint pcv_expense_acc_fk foreign key (company_id, expense_account_id) references public.chart_of_accounts(company_id, id) on delete restrict
);

create index if not exists petty_cash_vouchers_lookup_idx
  on public.petty_cash_vouchers (company_id, branch_id, voucher_date desc, created_at desc);

-- ============================================================================
-- 2. RLS & Privileges
-- ============================================================================
alter table public.petty_cash_vouchers enable row level security;

drop policy if exists petty_cash_vouchers_select on public.petty_cash_vouchers;
create policy petty_cash_vouchers_select on public.petty_cash_vouchers
  for select to authenticated
  using (
    company_id = public.current_user_company_id()
    and public.user_has_branch_access(branch_id)
    and public.user_has_permission('petty_cash.view')
  );

revoke all on table public.petty_cash_vouchers from public, anon;
grant select on table public.petty_cash_vouchers to authenticated;

-- ============================================================================
-- 3. RPCs: create_petty_cash_voucher, approve_petty_cash_voucher, post_petty_cash_voucher
-- ============================================================================
create or replace function public.create_petty_cash_voucher(p_voucher jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid := public.current_user_company_id();
  v_user_id uuid := auth.uid();
  v_branch_id uuid := nullif(btrim(p_voucher->>'branch_id'), '')::uuid;
  v_exp_acc_id uuid := nullif(btrim(p_voucher->>'expense_account_id'), '')::uuid;
  v_voucher_date date := coalesce(nullif(btrim(p_voucher->>'voucher_date'), '')::date, (now() at time zone 'Asia/Colombo')::date);
  v_payee text := nullif(btrim(p_voucher->>'payee'), '');
  v_amount numeric(18,2) := round(coalesce((p_voucher->>'amount')::numeric, 0), 2);
  v_desc text := nullif(btrim(p_voucher->>'description'), '');
  v_receipt_num text := nullif(btrim(p_voucher->>'receipt_number'), '');
  v_receipt_url text := nullif(btrim(p_voucher->>'receipt_attachment_url'), '');
  v_voucher_num text;
  v_voucher_id uuid;
begin
  if v_user_id is null or v_company_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not public.user_has_permission('petty_cash.create') then
    raise exception 'petty_cash.create permission required' using errcode = '42501';
  end if;
  if v_branch_id is null or not public.user_can_transact_in_branch(v_branch_id) then
    raise exception 'Not authorised to create petty cash vouchers in this branch' using errcode = '42501';
  end if;
  if not exists (select 1 from public.branches where id = v_branch_id and company_id = v_company_id and is_active = true) then
    raise exception 'Active branch not found for company';
  end if;
  if v_exp_acc_id is null or not exists (
    select 1 from public.chart_of_accounts where id = v_exp_acc_id and company_id = v_company_id and deleted_at is null and is_active = true
  ) then
    raise exception 'Valid active expense account is required';
  end if;
  if v_payee is null then raise exception 'Payee is required'; end if;
  if v_desc is null then raise exception 'Description is required'; end if;
  if v_amount <= 0 then raise exception 'Voucher amount must be greater than zero'; end if;

  v_voucher_num := 'PCV-' || public.next_document_number(v_company_id, v_branch_id, 'payment');

  insert into public.petty_cash_vouchers (
    company_id, branch_id, voucher_number, voucher_date, expense_account_id,
    payee, amount, description, receipt_number, receipt_attachment_url, status, created_by
  ) values (
    v_company_id, v_branch_id, v_voucher_num, v_voucher_date, v_exp_acc_id,
    v_payee, v_amount, v_desc, v_receipt_num, v_receipt_url, 'draft', v_user_id
  ) returning id into v_voucher_id;

  insert into public.audit_logs (
    company_id, branch_id, user_id, action, module, table_name, record_id, new_values
  ) values (
    v_company_id, v_branch_id, v_user_id, 'CREATE_PETTY_CASH_VOUCHER', 'finance', 'petty_cash_vouchers',
    v_voucher_id, jsonb_build_object('voucher_number', v_voucher_num, 'amount', v_amount, 'payee', v_payee)
  );

  return jsonb_build_object(
    'id', v_voucher_id,
    'voucher_number', v_voucher_num,
    'status', 'draft',
    'amount', v_amount
  );
end;
$$;

revoke all on function public.create_petty_cash_voucher(jsonb) from public, anon;
grant execute on function public.create_petty_cash_voucher(jsonb) to authenticated;

create or replace function public.approve_petty_cash_voucher(p_voucher_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid := public.current_user_company_id();
  v_user_id uuid := auth.uid();
  v_voucher public.petty_cash_vouchers%rowtype;
begin
  if v_user_id is null or v_company_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not public.user_has_permission('petty_cash.approve') then
    raise exception 'petty_cash.approve permission required' using errcode = '42501';
  end if;

  select * into v_voucher
  from public.petty_cash_vouchers
  where id = p_voucher_id and company_id = v_company_id
  for update;

  if not found then
    raise exception 'Petty cash voucher not found';
  end if;
  if not public.user_can_transact_in_branch(v_voucher.branch_id) then
    raise exception 'Not authorised to approve petty cash vouchers in this branch' using errcode = '42501';
  end if;
  if v_voucher.status <> 'draft' then
    raise exception 'Only draft vouchers can be approved (current status: %)', v_voucher.status;
  end if;

  update public.petty_cash_vouchers
  set status = 'approved', approved_by = v_user_id, approved_at = now(), updated_at = now()
  where id = p_voucher_id;

  insert into public.audit_logs (
    company_id, branch_id, user_id, action, module, table_name, record_id
  ) values (
    v_company_id, v_voucher.branch_id, v_user_id, 'APPROVE_PETTY_CASH_VOUCHER', 'finance', 'petty_cash_vouchers', p_voucher_id
  );

  return jsonb_build_object('success', true, 'voucher_id', p_voucher_id, 'status', 'approved');
end;
$$;

revoke all on function public.approve_petty_cash_voucher(uuid) from public, anon;
grant execute on function public.approve_petty_cash_voucher(uuid) to authenticated;

create or replace function public.post_petty_cash_voucher(p_voucher_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid := public.current_user_company_id();
  v_user_id uuid := auth.uid();
  v_voucher public.petty_cash_vouchers%rowtype;
  v_petty_acc_id uuid;
  v_petty_balance numeric(18,2) := 0;
  v_entry_number text;
  v_je_id uuid;
begin
  if v_user_id is null or v_company_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not public.user_has_permission('petty_cash.post') then
    raise exception 'petty_cash.post permission required' using errcode = '42501';
  end if;

  select * into v_voucher
  from public.petty_cash_vouchers
  where id = p_voucher_id and company_id = v_company_id
  for update;

  if not found then
    raise exception 'Petty cash voucher not found';
  end if;
  if not public.user_can_transact_in_branch(v_voucher.branch_id) then
    raise exception 'Not authorised to post petty cash vouchers in this branch' using errcode = '42501';
  end if;
  if v_voucher.status <> 'approved' then
    raise exception 'Petty cash voucher % must be approved before posting (current status: %)', v_voucher.voucher_number, v_voucher.status;
  end if;

  v_petty_acc_id := public.resolve_account(
    v_company_id,
    array['1010', '1000'],
    array['%petty cash%', '%cash in hand%']
  );

  if v_petty_acc_id = v_voucher.expense_account_id then
    raise exception 'Expense account and petty cash account cannot be the same';
  end if;

  select coalesce(sum(jel.debit - jel.credit), 0)
    into v_petty_balance
  from public.journal_entry_lines jel
  join public.journal_entries je on je.id = jel.journal_entry_id
  where je.company_id = v_company_id
    and je.status = 'posted'
    and jel.account_id = v_petty_acc_id;

  if v_voucher.amount > v_petty_balance then
    raise exception 'Insufficient petty cash balance (available: %, requested: %). Replenish petty cash before posting.',
      v_petty_balance, v_voucher.amount;
  end if;

  v_entry_number := public.next_document_number(v_company_id, v_voucher.branch_id, 'journal');

  insert into public.journal_entries (
    company_id, branch_id, entry_number, entry_date, reference_type, reference_id,
    description, status, total_debit, total_credit, posted_at, posted_by, created_by
  ) values (
    v_company_id, v_voucher.branch_id, v_entry_number, v_voucher.voucher_date, 'petty_cash', p_voucher_id,
    'Petty Cash Voucher ' || v_voucher.voucher_number || ' - ' || v_voucher.payee || ': ' || v_voucher.description,
    'posted', v_voucher.amount, v_voucher.amount, now(), v_user_id, v_user_id
  ) returning id into v_je_id;

  insert into public.journal_entry_lines (company_id, journal_entry_id, account_id, debit, credit, description) values
    (v_company_id, v_je_id, v_voucher.expense_account_id, v_voucher.amount, 0, v_voucher.description),
    (v_company_id, v_je_id, v_petty_acc_id, 0, v_voucher.amount, 'Petty cash disbursement - ' || v_voucher.payee);

  update public.petty_cash_vouchers
  set
    status = 'posted',
    journal_entry_id = v_je_id,
    posted_by = v_user_id,
    posted_at = now(),
    updated_at = now()
  where id = p_voucher_id;

  insert into public.audit_logs (
    company_id, branch_id, user_id, action, module, table_name, record_id, new_values
  ) values (
    v_company_id, v_voucher.branch_id, v_user_id, 'POST_PETTY_CASH_VOUCHER', 'finance', 'petty_cash_vouchers',
    p_voucher_id, jsonb_build_object('voucher_number', v_voucher.voucher_number, 'journal_entry_id', v_je_id, 'amount', v_voucher.amount)
  );

  return jsonb_build_object(
    'success', true,
    'voucher_id', p_voucher_id,
    'voucher_number', v_voucher.voucher_number,
    'journal_entry_id', v_je_id,
    'amount', v_voucher.amount,
    'status', 'posted'
  );
end;
$$;

revoke all on function public.post_petty_cash_voucher(uuid) from public, anon;
grant execute on function public.post_petty_cash_voucher(uuid) to authenticated;
