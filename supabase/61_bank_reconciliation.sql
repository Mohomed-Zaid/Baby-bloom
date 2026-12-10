-- Migration 61: Bank Statements, Reconciliation, and Cash/Bank Ledger RPC
-- Safe to re-run (idempotent).

-- ============================================================================
-- 1. Tables: bank_statements & bank_statement_lines
-- ============================================================================
create table if not exists public.bank_statements (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  bank_account_id uuid not null,
  statement_date date not null,
  opening_balance numeric(18,2) not null default 0,
  closing_balance numeric(18,2) not null default 0,
  cleared_balance numeric(18,2),
  variance numeric(18,2),
  status text not null default 'open' check (status in ('open', 'reconciled')),
  reconciled_at timestamptz,
  reconciled_by uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  constraint bs_bank_acc_fk foreign key (company_id, bank_account_id)
    references public.bank_accounts(company_id, id) on delete restrict
);

create index if not exists bank_statements_lookup_idx
  on public.bank_statements (company_id, bank_account_id, statement_date desc);

create table if not exists public.bank_statement_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  statement_id uuid not null,
  general_ledger_entry_id uuid not null references public.journal_entry_lines(id) on delete restrict,
  is_cleared boolean not null default true,
  cleared_date date,
  notes text,
  created_at timestamptz not null default now(),
  unique (company_id, id),
  unique (statement_id, general_ledger_entry_id),
  constraint bsl_statement_fk foreign key (company_id, statement_id)
    references public.bank_statements(company_id, id) on delete cascade
);

-- ============================================================================
-- 2. RLS & Privileges
-- ============================================================================
alter table public.bank_statements enable row level security;
alter table public.bank_statement_lines enable row level security;

drop policy if exists bank_statements_select on public.bank_statements;
create policy bank_statements_select on public.bank_statements
  for select to authenticated
  using (
    company_id = public.current_user_company_id()
    and (public.user_has_permission('bank_recon.view') or public.user_has_permission('accounting.view'))
  );

drop policy if exists bank_statement_lines_select on public.bank_statement_lines;
create policy bank_statement_lines_select on public.bank_statement_lines
  for select to authenticated
  using (
    company_id = public.current_user_company_id()
    and (public.user_has_permission('bank_recon.view') or public.user_has_permission('accounting.view'))
  );

revoke all on table public.bank_statements from public, anon;
grant select on table public.bank_statements to authenticated;

revoke all on table public.bank_statement_lines from public, anon;
grant select on table public.bank_statement_lines to authenticated;

-- ============================================================================
-- 3. RPCs: create_bank_statement, reconcile_bank_statement, get_cash_bank_ledger
-- ============================================================================
create or replace function public.create_bank_statement(
  p_bank_account_id uuid,
  p_statement_date date,
  p_opening_balance numeric,
  p_closing_balance numeric
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid := public.current_user_company_id();
  v_user_id uuid := auth.uid();
  v_stmt_id uuid;
begin
  if v_user_id is null or v_company_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not public.user_has_permission('bank_recon.reconcile') then
    raise exception 'bank_recon.reconcile permission required' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.bank_accounts where id = p_bank_account_id and company_id = v_company_id and deleted_at is null
  ) then
    raise exception 'Bank account not found for company';
  end if;
  if p_statement_date is null then
    raise exception 'Statement date is required';
  end if;

  insert into public.bank_statements (
    company_id, bank_account_id, statement_date, opening_balance, closing_balance, status, created_by
  ) values (
    v_company_id, p_bank_account_id, p_statement_date, coalesce(p_opening_balance, 0), coalesce(p_closing_balance, 0), 'open', v_user_id
  ) returning id into v_stmt_id;

  return jsonb_build_object(
    'id', v_stmt_id,
    'company_id', v_company_id,
    'bank_account_id', p_bank_account_id,
    'statement_date', p_statement_date,
    'opening_balance', coalesce(p_opening_balance, 0),
    'closing_balance', coalesce(p_closing_balance, 0),
    'status', 'open'
  );
end;
$$;

revoke all on function public.create_bank_statement(uuid, date, numeric, numeric) from public, anon;
grant execute on function public.create_bank_statement(uuid, date, numeric, numeric) to authenticated;

create or replace function public.reconcile_bank_statement(
  p_statement_id uuid,
  p_cleared_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid := public.current_user_company_id();
  v_user_id uuid := auth.uid();
  v_stmt public.bank_statements%rowtype;
  v_ledger_acc_id uuid;
  v_item jsonb;
  v_gl_id uuid;
  v_is_cleared boolean;
  v_net_cleared numeric(18,2) := 0;
  v_line_net numeric(18,2);
  v_cleared_balance numeric(18,2);
  v_variance numeric(18,2);
begin
  if v_user_id is null or v_company_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not public.user_has_permission('bank_recon.reconcile') then
    raise exception 'bank_recon.reconcile permission required' using errcode = '42501';
  end if;

  select * into v_stmt
  from public.bank_statements
  where id = p_statement_id and company_id = v_company_id
  for update;

  if not found then
    raise exception 'Bank statement not found';
  end if;
  if v_stmt.status = 'reconciled' then
    raise exception 'Bank statement is already reconciled';
  end if;

  select ledger_account_id into v_ledger_acc_id
  from public.bank_accounts
  where id = v_stmt.bank_account_id and company_id = v_company_id;

  if v_ledger_acc_id is null then
    raise exception 'Bank account % does not have a linked ledger_account_id', v_stmt.bank_account_id;
  end if;

  delete from public.bank_statement_lines where statement_id = p_statement_id;

  if p_cleared_items is not null and jsonb_typeof(p_cleared_items) = 'array' then
    for v_item in select value from jsonb_array_elements(p_cleared_items) loop
      v_gl_id := nullif(btrim(v_item->>'general_ledger_entry_id'), '')::uuid;
      v_is_cleared := coalesce((v_item->>'is_cleared')::boolean, false);
      if v_gl_id is null then
        raise exception 'Each reconciliation item requires general_ledger_entry_id';
      end if;

      select (jel.debit - jel.credit) into v_line_net
      from public.journal_entry_lines jel
      join public.journal_entries je on je.id = jel.journal_entry_id
      where jel.id = v_gl_id
        and je.company_id = v_company_id
        and je.status = 'posted'
        and jel.account_id = v_ledger_acc_id;

      if not found then
        raise exception 'GL line % does not belong to bank ledger account %', v_gl_id, v_ledger_acc_id;
      end if;

      insert into public.bank_statement_lines (
        company_id, statement_id, general_ledger_entry_id, is_cleared, cleared_date, notes
      ) values (
        v_company_id, p_statement_id, v_gl_id, v_is_cleared,
        nullif(btrim(v_item->>'cleared_date'), '')::date,
        nullif(btrim(v_item->>'notes'), '')
      );

      if v_is_cleared then
        v_net_cleared := v_net_cleared + v_line_net;
      end if;
    end loop;
  end if;

  v_cleared_balance := round(v_stmt.opening_balance + v_net_cleared, 2);
  v_variance := round(v_stmt.closing_balance - v_cleared_balance, 2);

  update public.bank_statements
  set
    cleared_balance = v_cleared_balance,
    variance = v_variance,
    status = 'reconciled',
    reconciled_at = now(),
    reconciled_by = v_user_id,
    updated_at = now()
  where id = p_statement_id;

  insert into public.audit_logs (
    company_id, user_id, action, module, table_name, record_id, new_values
  ) values (
    v_company_id, v_user_id, 'RECONCILE_BANK_STATEMENT', 'finance', 'bank_statements',
    p_statement_id, jsonb_build_object('closing_balance', v_stmt.closing_balance, 'cleared_balance', v_cleared_balance, 'variance', v_variance)
  );

  return jsonb_build_object(
    'success', true,
    'closing_balance', v_stmt.closing_balance,
    'cleared_balance', v_cleared_balance,
    'variance', v_variance
  );
end;
$$;

revoke all on function public.reconcile_bank_statement(uuid, jsonb) from public, anon;
grant execute on function public.reconcile_bank_statement(uuid, jsonb) to authenticated;

create or replace function public.get_cash_bank_ledger(
  p_branch_id uuid default null,
  p_account_id uuid default null,
  p_date_from date default '2000-01-01',
  p_date_to date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_company_id uuid := public.current_user_company_id();
  v_user_id uuid := auth.uid();
  v_coa_id uuid := p_account_id;
  v_acc_code text;
  v_acc_name text;
  v_date_from date := coalesce(p_date_from, '2000-01-01'::date);
  v_date_to date := coalesce(p_date_to, (now() at time zone 'Asia/Colombo')::date);
  v_opening numeric(18,2) := 0;
  v_total_in numeric(18,2) := 0;
  v_total_out numeric(18,2) := 0;
  v_txs jsonb := '[]'::jsonb;
begin
  if v_user_id is null or v_company_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not (public.user_has_permission('cash_bank_book.view') or public.user_has_permission('bank_recon.view') or public.user_has_permission('accounting.view')) then
    raise exception 'Permission required to view cash/bank ledger' using errcode = '42501';
  end if;
  if p_branch_id is not null and not public.user_has_branch_access(p_branch_id) then
    raise exception 'Branch access denied' using errcode = '42501';
  end if;

  if v_coa_id is null then
    raise exception 'Account ID is required';
  end if;

  -- Allow passing either chart_of_accounts.id or bank_accounts.id
  if not exists (select 1 from public.chart_of_accounts where id = v_coa_id and company_id = v_company_id and deleted_at is null) then
    select ledger_account_id into v_coa_id
    from public.bank_accounts
    where id = p_account_id and company_id = v_company_id and deleted_at is null;
  end if;

  select account_code, account_name into v_acc_code, v_acc_name
  from public.chart_of_accounts
  where id = v_coa_id and company_id = v_company_id and deleted_at is null;

  if v_acc_code is null then
    raise exception 'Cash or bank ledger account not found for company';
  end if;

  select coalesce(sum(jel.debit - jel.credit), 0)
    into v_opening
  from public.journal_entry_lines jel
  join public.journal_entries je on je.id = jel.journal_entry_id
  where je.company_id = v_company_id
    and je.status = 'posted'
    and jel.account_id = v_coa_id
    and je.entry_date < v_date_from
    and (p_branch_id is null or je.branch_id = p_branch_id)
    and public.user_has_branch_access(je.branch_id);

  with ordered_lines as (
    select
      jel.id,
      je.entry_date,
      je.entry_number as reference_number,
      coalesce(je.reference_type, 'journal') as reference_type,
      case
        when je.reference_type = 'petty_cash' then 'petty_cash'
        when je.reference_type = 'income_expense' then 'expense'
        else coalesce(je.reference_type, 'journal')
      end as entry_type,
      coalesce(nullif(btrim(jel.description), ''), je.description, 'Ledger entry') as narration,
      jel.debit as inflow,
      jel.credit as outflow,
      v_opening + sum(jel.debit - jel.credit) over (order by je.entry_date asc, je.created_at asc, jel.id asc) as balance
    from public.journal_entry_lines jel
    join public.journal_entries je on je.id = jel.journal_entry_id
    where je.company_id = v_company_id
      and je.status = 'posted'
      and jel.account_id = v_coa_id
      and je.entry_date >= v_date_from
      and je.entry_date <= v_date_to
      and (p_branch_id is null or je.branch_id = p_branch_id)
      and public.user_has_branch_access(je.branch_id)
  )
  select
    coalesce(sum(inflow), 0),
    coalesce(sum(outflow), 0),
    coalesce(jsonb_agg(jsonb_build_object(
      'id', id,
      'entry_date', entry_date,
      'reference_number', reference_number,
      'reference_type', reference_type,
      'entry_type', entry_type,
      'narration', narration,
      'inflow', inflow,
      'outflow', outflow,
      'balance', balance
    ) order by entry_date asc, id asc), '[]'::jsonb)
  into v_total_in, v_total_out, v_txs
  from ordered_lines;

  return jsonb_build_object(
    'account_id', v_coa_id,
    'account_code', v_acc_code,
    'account_name', v_acc_name,
    'opening_balance', v_opening,
    'total_inflow', v_total_in,
    'total_outflow', v_total_out,
    'closing_balance', round(v_opening + v_total_in - v_total_out, 2),
    'transactions', v_txs
  );
end;
$$;

revoke all on function public.get_cash_bank_ledger(uuid, uuid, date, date) from public, anon;
grant execute on function public.get_cash_bank_ledger(uuid, uuid, date, date) to authenticated;
