-- Migration 60: Direct Income & Expense Entries
-- Safe to re-run (idempotent).

-- ============================================================================
-- 1. Table: income_and_expense_entries
-- ============================================================================
create table if not exists public.income_and_expense_entries (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  branch_id uuid not null,
  entry_number text not null check (btrim(entry_number) <> ''),
  transaction_type text not null check (transaction_type in ('income', 'expense')),
  entry_date date not null default ((now() at time zone 'Asia/Colombo')::date),
  category_account_id uuid not null,
  paid_through_account_id uuid not null,
  amount numeric(18,2) not null check (amount > 0),
  payee_or_payer text not null check (btrim(payee_or_payer) <> ''),
  payment_mode text not null default 'cash' check (payment_mode in ('cash', 'bank_transfer', 'cheque', 'card')),
  reference_number text,
  notes text,
  status text not null default 'draft' check (status in ('draft', 'posted')),
  journal_entry_id uuid references public.journal_entries(id) on delete set null,
  posted_by uuid references auth.users(id) on delete set null,
  posted_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, branch_id, entry_number),
  constraint ie_branch_fk foreign key (company_id, branch_id) references public.branches(company_id, id) on delete restrict,
  constraint ie_cat_acc_fk foreign key (company_id, category_account_id) references public.chart_of_accounts(company_id, id) on delete restrict,
  constraint ie_paid_acc_fk foreign key (company_id, paid_through_account_id) references public.chart_of_accounts(company_id, id) on delete restrict
);

create index if not exists income_and_expense_entries_lookup_idx
  on public.income_and_expense_entries (company_id, branch_id, entry_date desc, created_at desc);

-- ============================================================================
-- 2. RLS & Privileges
-- ============================================================================
alter table public.income_and_expense_entries enable row level security;

drop policy if exists income_and_expense_entries_select on public.income_and_expense_entries;
create policy income_and_expense_entries_select on public.income_and_expense_entries
  for select to authenticated
  using (
    company_id = public.current_user_company_id()
    and public.user_has_branch_access(branch_id)
    and public.user_has_permission('income_expense.view')
  );

revoke all on table public.income_and_expense_entries from public, anon;
grant select on table public.income_and_expense_entries to authenticated;

-- ============================================================================
-- 3. RPCs: create_income_expense_entry & post_income_expense
-- ============================================================================
create or replace function public.create_income_expense_entry(p_entry jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid := public.current_user_company_id();
  v_user_id uuid := auth.uid();
  v_branch_id uuid := nullif(btrim(p_entry->>'branch_id'), '')::uuid;
  v_tx_type text := lower(btrim(coalesce(p_entry->>'transaction_type', '')));
  v_cat_acc uuid := nullif(btrim(p_entry->>'category_account_id'), '')::uuid;
  v_paid_acc uuid := nullif(btrim(p_entry->>'paid_through_account_id'), '')::uuid;
  v_entry_date date := coalesce(nullif(btrim(p_entry->>'entry_date'), '')::date, (now() at time zone 'Asia/Colombo')::date);
  v_amount numeric(18,2) := round(coalesce((p_entry->>'amount')::numeric, 0), 2);
  v_payee text := nullif(btrim(p_entry->>'payee_or_payer'), '');
  v_mode text := lower(btrim(coalesce(p_entry->>'payment_mode', 'cash')));
  v_ref text := nullif(btrim(p_entry->>'reference_number'), '');
  v_notes text := nullif(btrim(p_entry->>'notes'), '');
  v_entry_num text;
  v_entry_id uuid;
begin
  if v_user_id is null or v_company_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not public.user_has_permission('income_expense.create') then
    raise exception 'income_expense.create permission required' using errcode = '42501';
  end if;
  if v_branch_id is null or not public.user_can_transact_in_branch(v_branch_id) then
    raise exception 'Not authorised to create income/expense entries in this branch' using errcode = '42501';
  end if;
  if v_tx_type not in ('income', 'expense') then
    raise exception 'transaction_type must be income or expense';
  end if;
  if v_mode not in ('cash', 'bank_transfer', 'cheque', 'card') then
    raise exception 'Invalid payment_mode: %', v_mode;
  end if;
  if v_amount <= 0 then
    raise exception 'Amount must be greater than zero';
  end if;
  if v_payee is null then
    raise exception 'Payee or payer is required';
  end if;
  if v_cat_acc is null or not exists (
    select 1 from public.chart_of_accounts where id = v_cat_acc and company_id = v_company_id and deleted_at is null and is_active = true
  ) then
    raise exception 'Valid active category account is required';
  end if;
  if v_paid_acc is null or not exists (
    select 1 from public.chart_of_accounts where id = v_paid_acc and company_id = v_company_id and deleted_at is null and is_active = true
  ) then
    raise exception 'Valid active payment account is required';
  end if;
  if v_cat_acc = v_paid_acc then
    raise exception 'Category account and paid-through account cannot be the same';
  end if;

  v_entry_num := 'IE-' || public.next_document_number(v_company_id, v_branch_id, 'journal');

  insert into public.income_and_expense_entries (
    company_id, branch_id, entry_number, transaction_type, entry_date,
    category_account_id, paid_through_account_id, amount, payee_or_payer,
    payment_mode, reference_number, notes, status, created_by
  ) values (
    v_company_id, v_branch_id, v_entry_num, v_tx_type, v_entry_date,
    v_cat_acc, v_paid_acc, v_amount, v_payee,
    v_mode, v_ref, v_notes, 'draft', v_user_id
  ) returning id into v_entry_id;

  return jsonb_build_object(
    'id', v_entry_id,
    'entry_number', v_entry_num,
    'status', 'draft'
  );
end;
$$;

revoke all on function public.create_income_expense_entry(jsonb) from public, anon;
grant execute on function public.create_income_expense_entry(jsonb) to authenticated;

create or replace function public.post_income_expense(p_entry_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid := public.current_user_company_id();
  v_user_id uuid := auth.uid();
  v_entry public.income_and_expense_entries%rowtype;
  v_je_num text;
  v_je_id uuid;
  v_narration text;
begin
  if v_user_id is null or v_company_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not public.user_has_permission('income_expense.create') then
    raise exception 'income_expense.create permission required' using errcode = '42501';
  end if;

  select * into v_entry
  from public.income_and_expense_entries
  where id = p_entry_id and company_id = v_company_id
  for update;

  if not found then
    raise exception 'Income/expense entry not found';
  end if;
  if not public.user_can_transact_in_branch(v_entry.branch_id) then
    raise exception 'Not authorised to post income/expense entries in this branch' using errcode = '42501';
  end if;
  if v_entry.status = 'posted' then
    raise exception 'Income/expense entry % is already posted', v_entry.entry_number;
  end if;
  if v_entry.category_account_id = v_entry.paid_through_account_id then
    raise exception 'Category account and paid-through account cannot be the same';
  end if;

  v_je_num := public.next_document_number(v_company_id, v_entry.branch_id, 'journal');
  v_narration := initcap(v_entry.transaction_type) || ' ' || v_entry.entry_number || ' (' || v_entry.payee_or_payer || ')' ||
                 coalesce(' - ' || nullif(btrim(v_entry.notes), ''), '');

  insert into public.journal_entries (
    company_id, branch_id, entry_number, entry_date, reference_type, reference_id,
    description, status, total_debit, total_credit, posted_at, posted_by, created_by
  ) values (
    v_company_id, v_entry.branch_id, v_je_num, v_entry.entry_date, 'income_expense', p_entry_id,
    v_narration, 'posted', v_entry.amount, v_entry.amount, now(), v_user_id, v_user_id
  ) returning id into v_je_id;

  if v_entry.transaction_type = 'expense' then
    insert into public.journal_entry_lines (company_id, journal_entry_id, account_id, debit, credit, description) values
      (v_company_id, v_je_id, v_entry.category_account_id, v_entry.amount, 0, v_narration),
      (v_company_id, v_je_id, v_entry.paid_through_account_id, 0, v_entry.amount, v_narration);
  else
    insert into public.journal_entry_lines (company_id, journal_entry_id, account_id, debit, credit, description) values
      (v_company_id, v_je_id, v_entry.paid_through_account_id, v_entry.amount, 0, v_narration),
      (v_company_id, v_je_id, v_entry.category_account_id, 0, v_entry.amount, v_narration);
  end if;

  update public.income_and_expense_entries
  set
    status = 'posted',
    journal_entry_id = v_je_id,
    posted_by = v_user_id,
    posted_at = now(),
    updated_at = now()
  where id = p_entry_id;

  insert into public.audit_logs (
    company_id, branch_id, user_id, action, module, table_name, record_id, new_values
  ) values (
    v_company_id, v_entry.branch_id, v_user_id, 'POST_INCOME_EXPENSE', 'finance', 'income_and_expense_entries',
    p_entry_id, jsonb_build_object('entry_number', v_entry.entry_number, 'transaction_type', v_entry.transaction_type, 'amount', v_entry.amount, 'journal_entry_id', v_je_id)
  );

  return jsonb_build_object(
    'success', true,
    'entry_id', p_entry_id,
    'entry_number', v_entry.entry_number,
    'journal_entry_id', v_je_id,
    'status', 'posted'
  );
end;
$$;

revoke all on function public.post_income_expense(uuid) from public, anon;
grant execute on function public.post_income_expense(uuid) to authenticated;
