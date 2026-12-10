-- Integration test 80: Bank Statements, Reconciliation, and Cash/Bank Ledger RPC (Migration 61)
begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_cashier_id uuid := gen_random_uuid();
  v_company_id uuid;
  v_branch_id uuid;
  v_cash_acc uuid;
  v_bank_coa uuid;
  v_bank_id uuid;
  v_bank_acc_id uuid;
  v_je_id uuid;
  v_gl_line_id uuid;
  v_stmt_res jsonb;
  v_stmt_id uuid;
  v_recon_res jsonb;
  v_ledger_res jsonb;
  v_caught boolean;
begin
  insert into auth.users (id, email) values
    (v_owner_id, 'owner-test80@example.com'),
    (v_cashier_id, 'cashier-test80@example.com');

  v_company_id := public.provision_first_company_owner(v_owner_id, 'TST80', 'Recon Test Co', 'Owner 80', 'owner80');
  select id into v_branch_id from public.branches where company_id = v_company_id and code = 'HO';
  select id into v_cash_acc from public.chart_of_accounts where company_id = v_company_id and account_code = '1000';
  select id into v_bank_coa from public.chart_of_accounts where company_id = v_company_id and account_code = '1300';

  insert into public.banks (company_id, bank_code, name, is_active)
  values (v_company_id, 'B80', 'Test Recon Bank', true) returning id into v_bank_id;
  insert into public.bank_accounts (company_id, branch_id, bank_id, account_name, account_number, account_kind, ledger_account_id, is_default, is_active)
  values (v_company_id, v_branch_id, v_bank_id, 'Recon Checking', '800-900-100', 'current', v_bank_coa, true, true)
  returning id into v_bank_acc_id;

  insert into public.profiles (id, company_id, staff_code, full_name, username, status, default_branch_id)
  values (v_cashier_id, v_company_id, 'CSH-80', 'Cashier 80', 'cashier80', 'active', v_branch_id);
  insert into public.user_roles (user_id, role_id, company_id)
  values (v_cashier_id, (select id from public.roles where company_id = v_company_id and code = 'CASHIER'), v_company_id);
  insert into public.user_branch_access (user_id, branch_id, company_id, can_view, can_transact)
  values (v_cashier_id, v_branch_id, v_company_id, true, true);

  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  -- Post a Rs. 10,000 bank deposit journal
  insert into public.journal_entries (company_id, branch_id, entry_number, entry_date, reference_type, description, status, total_debit, total_credit, posted_at, posted_by, created_by)
  values (v_company_id, v_branch_id, public.next_document_number(v_company_id, v_branch_id, 'journal'), (now() at time zone 'Asia/Colombo')::date, 'journal', 'Bank deposit 10k', 'posted', 10000, 10000, now(), v_owner_id, v_owner_id)
  returning id into v_je_id;

  insert into public.journal_entry_lines (company_id, journal_entry_id, account_id, debit, credit, description)
  values (v_company_id, v_je_id, v_bank_coa, 10000, 0, 'Deposit to bank')
  returning id into v_gl_line_id;

  insert into public.journal_entry_lines (company_id, journal_entry_id, account_id, debit, credit, description)
  values (v_company_id, v_je_id, v_cash_acc, 0, 10000, 'Cash deposited');

  -- get_cash_bank_ledger works via both COA id and bank_accounts id
  v_ledger_res := public.get_cash_bank_ledger(v_branch_id, v_bank_acc_id, '2000-01-01', (now() at time zone 'Asia/Colombo')::date);
  if (v_ledger_res->>'closing_balance')::numeric <> 10000 then
    raise exception 'Expected closing_balance 10000, got %', v_ledger_res->>'closing_balance';
  end if;

  -- Create & reconcile statement
  v_stmt_res := public.create_bank_statement(v_bank_acc_id, (now() at time zone 'Asia/Colombo')::date, 0, 10000);
  v_stmt_id := (v_stmt_res->>'id')::uuid;
  v_recon_res := public.reconcile_bank_statement(
    v_stmt_id,
    jsonb_build_array(jsonb_build_object('general_ledger_entry_id', v_gl_line_id, 'is_cleared', true))
  );
  if (v_recon_res->>'cleared_balance')::numeric <> 10000 or (v_recon_res->>'variance')::numeric <> 0 then
    raise exception 'Expected cleared_balance 10000 variance 0, got %', v_recon_res;
  end if;

  -- Cashier denied
  perform set_config('request.jwt.claim.sub', v_cashier_id::text, true);
  v_caught := false;
  begin
    perform public.create_bank_statement(v_bank_acc_id, (now() at time zone 'Asia/Colombo')::date, 0, 10000);
  exception when others then v_caught := true;
  end;
  if not v_caught then raise exception 'Cashier must not create bank statements'; end if;

  set local role authenticated;
  v_caught := false;
  begin
    insert into public.bank_statements (company_id, bank_account_id, statement_date, opening_balance, closing_balance)
    values (v_company_id, v_bank_acc_id, (now() at time zone 'Asia/Colombo')::date, 0, 0);
  exception when insufficient_privilege then v_caught := true;
  end;
  if not v_caught then raise exception 'authenticated must not directly insert bank_statements'; end if;
end $$;

rollback;
