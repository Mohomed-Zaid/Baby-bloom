-- Migration 57: POS Register Sessions & Cash Movements + Auto-seed branch number sequences
-- Safe to re-run (idempotent).

-- ============================================================================
-- 0. Ensure newly created branches automatically receive all sequence_type rows
-- ============================================================================
create or replace function public.seed_branch_number_sequences()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prefix text;
begin
  v_prefix := coalesce(nullif(btrim(new.invoice_prefix), ''), upper(left(new.code, 3)) || '-');
  insert into public.number_sequences (company_id, branch_id, sequence_type, prefix, next_number, padding_length)
  select new.company_id, new.id, s_type, v_prefix, 1, 6
  from unnest(enum_range(null::public.sequence_type)) as s_type
  on conflict (company_id, branch_id, sequence_type) do nothing;
  return new;
end;
$$;

drop trigger if exists trg_branches_seed_number_sequences on public.branches;
create trigger trg_branches_seed_number_sequences
after insert on public.branches
for each row execute function public.seed_branch_number_sequences();

-- ============================================================================
-- 1. Tables: pos_register_sessions & pos_register_cash_movements
-- ============================================================================
create table if not exists public.pos_register_sessions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  branch_id uuid not null,
  cashier_id uuid not null references public.profiles(id) on delete restrict,
  terminal_name text not null check (btrim(terminal_name) <> ''),
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  opening_cash_float numeric(18,2) not null default 0 check (opening_cash_float >= 0),
  closing_cash_counted numeric(18,2) check (closing_cash_counted is null or closing_cash_counted >= 0),
  expected_cash_balance numeric(18,2),
  cash_difference numeric(18,2),
  total_sales_cash numeric(18,2) not null default 0,
  total_sales_card numeric(18,2) not null default 0,
  total_sales_credit numeric(18,2) not null default 0,
  total_sales_cheque numeric(18,2) not null default 0,
  total_customer_payments_cash numeric(18,2) not null default 0,
  total_expenses_cash numeric(18,2) not null default 0,
  total_refunds_cash numeric(18,2) not null default 0,
  total_cash_deposits numeric(18,2) not null default 0,
  total_cash_in numeric(18,2) not null default 0,
  total_cash_out numeric(18,2) not null default 0,
  status text not null default 'open' check (status in ('open', 'closed', 'audited', 'auto_closed')),
  closing_type text default 'manual' check (closing_type in ('manual', 'auto')),
  closed_by uuid references public.profiles(id) on delete set null,
  auto_journal_id uuid references public.journal_entries(id) on delete set null,
  notes text,
  closing_note text,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  constraint pos_register_sessions_branch_fk foreign key (company_id, branch_id)
    references public.branches(company_id, id) on delete restrict
);

create unique index if not exists pos_register_sessions_one_open_uidx
  on public.pos_register_sessions (company_id, branch_id, lower(terminal_name))
  where status = 'open';

create index if not exists pos_register_sessions_branch_idx
  on public.pos_register_sessions (company_id, branch_id, opened_at desc);

create table if not exists public.pos_register_cash_movements (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null,
  company_id uuid not null references public.companies(id) on delete restrict,
  branch_id uuid not null,
  movement_type text not null check (movement_type in (
    'cash_in', 'cash_out', 'drop_to_safe', 'float_adjustment',
    'deposit', 'sale', 'customer_payment', 'refund', 'expense'
  )),
  transaction_type text not null,
  direction text not null check (direction in ('in', 'out')),
  amount numeric(18,2) not null check (amount > 0),
  reason text not null check (btrim(reason) <> ''),
  reference_type text,
  reference_id text,
  payment_method text default 'cash',
  notes text,
  journal_entry_id uuid references public.journal_entries(id) on delete set null,
  authorized_by_id uuid references public.profiles(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (company_id, id),
  constraint pos_reg_mv_session_fk foreign key (company_id, session_id)
    references public.pos_register_sessions(company_id, id) on delete cascade,
  constraint pos_reg_mv_branch_fk foreign key (company_id, branch_id)
    references public.branches(company_id, id) on delete restrict
);

create unique index if not exists pos_reg_mv_ref_uidx
  on public.pos_register_cash_movements (session_id, reference_type, reference_id)
  where reference_type is not null and reference_id is not null;

-- ============================================================================
-- 2. RLS & Privileges (read via RLS, write ONLY via SECURITY DEFINER RPCs)
-- ============================================================================
alter table public.pos_register_sessions enable row level security;
alter table public.pos_register_cash_movements enable row level security;

drop policy if exists pos_register_sessions_select on public.pos_register_sessions;
create policy pos_register_sessions_select on public.pos_register_sessions
  for select to authenticated
  using (
    company_id = public.current_user_company_id()
    and public.user_has_branch_access(branch_id)
    and public.user_has_permission('shifts.view')
  );

drop policy if exists pos_register_cash_movements_select on public.pos_register_cash_movements;
create policy pos_register_cash_movements_select on public.pos_register_cash_movements
  for select to authenticated
  using (
    company_id = public.current_user_company_id()
    and public.user_has_branch_access(branch_id)
    and public.user_has_permission('shifts.view')
  );

revoke all on table public.pos_register_sessions from public, anon;
grant select on table public.pos_register_sessions to authenticated;

revoke all on table public.pos_register_cash_movements from public, anon;
grant select on table public.pos_register_cash_movements to authenticated;

-- ============================================================================
-- 3. RPC: open_pos_session
-- ============================================================================
create or replace function public.open_pos_session(
  p_branch_id uuid,
  p_opening_float numeric,
  p_terminal_name text default 'POS-01',
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid := public.current_user_company_id();
  v_user_id uuid := auth.uid();
  v_terminal text := coalesce(nullif(btrim(p_terminal_name), ''), 'POS-01');
  v_float numeric(18,2) := coalesce(p_opening_float, 0);
  v_session_id uuid;
  v_opened_at timestamptz;
begin
  if v_user_id is null or v_company_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not (public.user_has_permission('shifts.manage') or public.user_has_permission('sales.create')) then
    raise exception 'shifts.manage permission required to open a POS session' using errcode = '42501';
  end if;
  if p_branch_id is null or not public.user_can_transact_in_branch(p_branch_id) then
    raise exception 'Not authorised to open a session in this branch' using errcode = '42501';
  end if;
  if not exists (select 1 from public.branches where id = p_branch_id and company_id = v_company_id and is_active = true) then
    raise exception 'Active branch not found for company';
  end if;
  if v_float < 0 then
    raise exception 'Opening cash float cannot be negative';
  end if;

  if exists (
    select 1 from public.pos_register_sessions
    where company_id = v_company_id
      and branch_id = p_branch_id
      and lower(terminal_name) = lower(v_terminal)
      and status = 'open'
  ) then
    raise exception 'An active shift is already open for terminal % in this branch', v_terminal;
  end if;

  insert into public.pos_register_sessions (
    company_id, branch_id, cashier_id, terminal_name, opening_cash_float,
    status, closing_type, notes, created_by
  ) values (
    v_company_id, p_branch_id, v_user_id, v_terminal, v_float,
    'open', 'manual', nullif(btrim(p_notes), ''), v_user_id
  )
  returning id, opened_at into v_session_id, v_opened_at;

  if v_float > 0 then
    insert into public.pos_register_cash_movements (
      session_id, company_id, branch_id, movement_type, transaction_type,
      direction, amount, reason, payment_method, authorized_by_id, created_by
    ) values (
      v_session_id, v_company_id, p_branch_id, 'float_adjustment', 'float_adjustment',
      'in', v_float, 'Opening Cash Float', 'cash', v_user_id, v_user_id
    );
  end if;

  insert into public.audit_logs (
    company_id, branch_id, user_id, action, module, table_name, record_id, new_values
  ) values (
    v_company_id, p_branch_id, v_user_id, 'OPEN_POS_SESSION', 'pos', 'pos_register_sessions',
    v_session_id, jsonb_build_object('terminal_name', v_terminal, 'opening_cash_float', v_float)
  );

  return jsonb_build_object(
    'session_id', v_session_id,
    'terminal_name', v_terminal,
    'opened_at', v_opened_at,
    'opening_cash_float', v_float
  );
end;
$$;

revoke all on function public.open_pos_session(uuid, numeric, text, text) from public, anon;
grant execute on function public.open_pos_session(uuid, numeric, text, text) to authenticated;

-- ============================================================================
-- 4. RPC: record_shift_cash_transaction
-- ============================================================================
create or replace function public.record_shift_cash_transaction(
  p_session_id uuid,
  p_transaction_type text,
  p_direction text,
  p_amount numeric,
  p_reason text,
  p_reference_type text default null,
  p_reference_id text default null,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid := public.current_user_company_id();
  v_user_id uuid := auth.uid();
  v_session public.pos_register_sessions%rowtype;
  v_dir text := lower(btrim(coalesce(p_direction, '')));
  v_tx_type text := lower(btrim(coalesce(p_transaction_type, '')));
  v_mv_type text;
  v_amount numeric(18,2) := round(coalesce(p_amount, 0), 2);
  v_ref_type text := nullif(btrim(coalesce(p_reference_type, '')), '');
  v_ref_id text := nullif(btrim(coalesce(p_reference_id, '')), '');
  v_existing_id uuid;
  v_mv_id uuid;
  v_je_id uuid;
  v_entry_number text;
  v_cash_acc uuid;
  v_contra_acc uuid;
  v_today date := (now() at time zone 'Asia/Colombo')::date;
begin
  if v_user_id is null or v_company_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not (public.user_has_permission('shifts.manage') or public.user_has_permission('sales.create') or public.user_has_permission('petty_cash.post') or public.user_has_permission('income_expense.create')) then
    raise exception 'Insufficient permission to record shift cash movement' using errcode = '42501';
  end if;
  if v_dir not in ('in', 'out') then
    raise exception 'Direction must be in or out';
  end if;
  if v_amount <= 0 then
    raise exception 'Amount must be greater than zero';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'Reason is required';
  end if;

  select * into v_session
  from public.pos_register_sessions
  where id = p_session_id and company_id = v_company_id
  for update;

  if not found then
    raise exception 'POS register session not found';
  end if;
  if v_session.status <> 'open' then
    raise exception 'Cannot record cash transaction on a closed POS session';
  end if;
  if not public.user_can_transact_in_branch(v_session.branch_id) then
    raise exception 'Not authorised to transact in session branch' using errcode = '42501';
  end if;

  if v_ref_type is not null and v_ref_id is not null then
    select id into v_existing_id
    from public.pos_register_cash_movements
    where session_id = p_session_id
      and reference_type = v_ref_type
      and reference_id = v_ref_id
    limit 1;

    if v_existing_id is not null then
      return jsonb_build_object(
        'success', true,
        'movement_id', v_existing_id,
        'already_recorded', true
      );
    end if;
  end if;

  v_mv_type := case
    when v_tx_type in ('cash_in', 'cash_out', 'drop_to_safe', 'float_adjustment', 'deposit', 'sale', 'customer_payment', 'refund', 'expense') then v_tx_type
    when v_dir = 'in' then 'cash_in'
    else 'cash_out'
  end;

  -- Post a balanced GL journal ONLY for standalone drawer movements (not already journaled by sales/petty_cash/income_expense)
  if v_ref_type is null and v_mv_type in ('cash_in', 'cash_out', 'drop_to_safe', 'deposit', 'expense') then
    v_cash_acc := public.resolve_account(v_company_id, array['1000', '1010'], array['%cash in hand%', '%cash%']);
    if v_mv_type in ('drop_to_safe', 'deposit') then
      v_contra_acc := public.resolve_account(v_company_id, array['1020', '1300', '1010'], array['%commercial bank%', '%bank%']);
    elsif v_mv_type = 'expense' or v_dir = 'out' then
      v_contra_acc := public.resolve_account(v_company_id, array['6000', '6010'], array['%expense%', '%sundry%']);
    else
      v_contra_acc := public.resolve_account(v_company_id, array['4000', '4200', '3000'], array['%sales%', '%income%']);
    end if;

    v_entry_number := public.next_document_number(v_company_id, v_session.branch_id, 'journal');
    insert into public.journal_entries (
      company_id, branch_id, entry_number, entry_date, reference_type, reference_id,
      description, status, total_debit, total_credit, posted_at, posted_by, created_by
    ) values (
      v_company_id, v_session.branch_id, v_entry_number, v_today, 'pos_register_movement', p_session_id,
      'POS Drawer ' || v_mv_type || ': ' || btrim(p_reason), 'posted', v_amount, v_amount, now(), v_user_id, v_user_id
    ) returning id into v_je_id;

    if v_dir = 'in' then
      insert into public.journal_entry_lines (company_id, journal_entry_id, account_id, debit, credit, description) values
        (v_company_id, v_je_id, v_cash_acc, v_amount, 0, btrim(p_reason)),
        (v_company_id, v_je_id, v_contra_acc, 0, v_amount, btrim(p_reason));
    else
      insert into public.journal_entry_lines (company_id, journal_entry_id, account_id, debit, credit, description) values
        (v_company_id, v_je_id, v_contra_acc, v_amount, 0, btrim(p_reason)),
        (v_company_id, v_je_id, v_cash_acc, 0, v_amount, btrim(p_reason));
    end if;
  end if;

  insert into public.pos_register_cash_movements (
    session_id, company_id, branch_id, movement_type, transaction_type, direction,
    amount, reason, reference_type, reference_id, notes, journal_entry_id,
    authorized_by_id, created_by
  ) values (
    p_session_id, v_company_id, v_session.branch_id, v_mv_type, coalesce(nullif(v_tx_type, ''), v_mv_type), v_dir,
    v_amount, btrim(p_reason), v_ref_type, v_ref_id, nullif(btrim(coalesce(p_notes, '')), ''), v_je_id,
    v_user_id, v_user_id
  ) returning id into v_mv_id;

  -- Update session summary counters
  update public.pos_register_sessions
  set
    total_sales_cash = total_sales_cash + case when v_mv_type = 'sale' then v_amount else 0 end,
    total_customer_payments_cash = total_customer_payments_cash + case when v_mv_type = 'customer_payment' then v_amount else 0 end,
    total_refunds_cash = total_refunds_cash + case when v_mv_type = 'refund' then v_amount else 0 end,
    total_expenses_cash = total_expenses_cash + case when v_mv_type = 'expense' then v_amount else 0 end,
    total_cash_deposits = total_cash_deposits + case when v_mv_type in ('drop_to_safe', 'deposit') then v_amount else 0 end,
    total_cash_in = total_cash_in + case when v_mv_type in ('cash_in', 'float_adjustment') and v_dir = 'in' then v_amount else 0 end,
    total_cash_out = total_cash_out + case when v_mv_type = 'cash_out' and v_dir = 'out' then v_amount else 0 end,
    updated_at = now()
  where id = p_session_id;

  insert into public.audit_logs (
    company_id, branch_id, user_id, action, module, table_name, record_id, new_values
  ) values (
    v_company_id, v_session.branch_id, v_user_id, 'POS_CASH_MOVEMENT', 'pos', 'pos_register_cash_movements',
    v_mv_id, jsonb_build_object('session_id', p_session_id, 'movement_type', v_mv_type, 'direction', v_dir, 'amount', v_amount, 'journal_entry_id', v_je_id)
  );

  return jsonb_build_object(
    'success', true,
    'movement_id', v_mv_id,
    'journal_entry_id', v_je_id,
    'already_recorded', false
  );
end;
$$;

revoke all on function public.record_shift_cash_transaction(uuid, text, text, numeric, text, text, text, text) from public, anon;
grant execute on function public.record_shift_cash_transaction(uuid, text, text, numeric, text, text, text, text) to authenticated;

-- ============================================================================
-- 5. RPC: close_pos_session
-- ============================================================================
create or replace function public.close_pos_session(
  p_session_id uuid,
  p_counted_cash numeric,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid := public.current_user_company_id();
  v_user_id uuid := auth.uid();
  v_session public.pos_register_sessions%rowtype;
  v_counted numeric(18,2) := round(coalesce(p_counted_cash, 0), 2);
  v_cash_sales numeric(18,2) := 0;
  v_cust_payments numeric(18,2) := 0;
  v_cash_in numeric(18,2) := 0;
  v_cash_out numeric(18,2) := 0;
  v_expenses numeric(18,2) := 0;
  v_refunds numeric(18,2) := 0;
  v_deposits numeric(18,2) := 0;
  v_expected numeric(18,2);
  v_variance numeric(18,2);
  v_closed_at timestamptz := now();
  v_branch_name text;
  v_cashier_name text;
begin
  if v_user_id is null or v_company_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not (public.user_has_permission('shifts.close') or public.user_has_permission('shifts.manage')) then
    raise exception 'shifts.close permission required' using errcode = '42501';
  end if;
  if v_counted < 0 then
    raise exception 'Counted cash cannot be negative';
  end if;

  select * into v_session
  from public.pos_register_sessions
  where id = p_session_id and company_id = v_company_id
  for update;

  if not found then
    raise exception 'POS register session not found';
  end if;
  if v_session.status <> 'open' then
    raise exception 'POS register session is already closed';
  end if;
  if not public.user_can_transact_in_branch(v_session.branch_id) then
    raise exception 'Not authorised to close session in this branch' using errcode = '42501';
  end if;

  select
    coalesce(sum(case when movement_type = 'sale' and direction = 'in' then amount else 0 end), 0),
    coalesce(sum(case when movement_type = 'customer_payment' and direction = 'in' then amount else 0 end), 0),
    coalesce(sum(case when movement_type = 'cash_in' and direction = 'in' then amount else 0 end), 0),
    coalesce(sum(case when movement_type = 'cash_out' and direction = 'out' then amount else 0 end), 0),
    coalesce(sum(case when movement_type = 'expense' and direction = 'out' then amount else 0 end), 0),
    coalesce(sum(case when movement_type = 'refund' and direction = 'out' then amount else 0 end), 0),
    coalesce(sum(case when movement_type in ('drop_to_safe', 'deposit') and direction = 'out' then amount else 0 end), 0)
  into v_cash_sales, v_cust_payments, v_cash_in, v_cash_out, v_expenses, v_refunds, v_deposits
  from public.pos_register_cash_movements
  where session_id = p_session_id;

  v_expected := round(
    v_session.opening_cash_float + v_cash_sales + v_cust_payments + v_cash_in - v_cash_out - v_expenses - v_refunds - v_deposits,
    2
  );
  v_variance := round(v_counted - v_expected, 2);

  update public.pos_register_sessions
  set
    closed_at = v_closed_at,
    closed_by = v_user_id,
    closing_type = 'manual',
    closing_cash_counted = v_counted,
    expected_cash_balance = v_expected,
    cash_difference = v_variance,
    total_sales_cash = v_cash_sales,
    total_customer_payments_cash = v_cust_payments,
    total_cash_in = v_cash_in,
    total_cash_out = v_cash_out,
    total_expenses_cash = v_expenses,
    total_refunds_cash = v_refunds,
    total_cash_deposits = v_deposits,
    status = 'closed',
    closing_note = nullif(btrim(coalesce(p_notes, '')), ''),
    updated_at = v_closed_at
  where id = p_session_id;

  select name into v_branch_name from public.branches where id = v_session.branch_id;
  select full_name into v_cashier_name from public.profiles where id = v_session.cashier_id;

  insert into public.audit_logs (
    company_id, branch_id, user_id, action, module, table_name, record_id, new_values
  ) values (
    v_company_id, v_session.branch_id, v_user_id, 'CLOSE_POS_SESSION', 'pos', 'pos_register_sessions',
    p_session_id, jsonb_build_object('expected_cash', v_expected, 'counted_cash', v_counted, 'variance', v_variance)
  );

  return jsonb_build_object(
    'success', true,
    'z_report', jsonb_build_object(
      'session_id', p_session_id,
      'branch_name', coalesce(v_branch_name, 'Main Store'),
      'cashier_name', coalesce(v_cashier_name, 'Cashier'),
      'terminal_name', v_session.terminal_name,
      'opened_at', v_session.opened_at,
      'closed_at', v_closed_at,
      'opening_float', v_session.opening_cash_float,
      'cash_sales', v_cash_sales,
      'customer_payments_cash', v_cust_payments,
      'cash_in', v_cash_in,
      'cash_out', v_cash_out,
      'expenses_cash', v_expenses,
      'refunds_cash', v_refunds,
      'deposits', v_deposits,
      'expected_cash', v_expected,
      'counted_cash', v_counted,
      'variance', v_variance,
      'card_sales', v_session.total_sales_card,
      'credit_sales', v_session.total_sales_credit,
      'cheque_sales', v_session.total_sales_cheque,
      'total_gross_sales', v_cash_sales + v_session.total_sales_card + v_session.total_sales_credit + v_session.total_sales_cheque,
      'closing_note', nullif(btrim(coalesce(p_notes, '')), '')
    )
  );
end;
$$;

revoke all on function public.close_pos_session(uuid, numeric, text) from public, anon;
grant execute on function public.close_pos_session(uuid, numeric, text) to authenticated;
