-- Integration test 70: Direct Income & Expense Entries (Migration 60)
begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_cashier_id uuid := gen_random_uuid();
  v_company_id uuid;
  v_branch_id uuid;
  v_cash_acc uuid;
  v_exp_acc uuid;
  v_res jsonb;
  v_entry_id uuid;
  v_je_id uuid;
  v_debit numeric;
  v_credit numeric;
  v_caught boolean;
begin
  insert into auth.users (id, email) values
    (v_owner_id, 'owner-test70@example.com'),
    (v_cashier_id, 'cashier-test70@example.com');

  v_company_id := public.provision_first_company_owner(v_owner_id, 'TST70', 'IE Test Co', 'Owner 70', 'owner70');
  select id into v_branch_id from public.branches where company_id = v_company_id and code = 'HO';
  select id into v_cash_acc from public.chart_of_accounts where company_id = v_company_id and account_code = '1000';
  select id into v_exp_acc from public.chart_of_accounts where company_id = v_company_id and account_code = '6000';

  insert into public.profiles (id, company_id, staff_code, full_name, username, status, default_branch_id)
  values (v_cashier_id, v_company_id, 'CSH-70', 'Cashier 70', 'cashier70', 'active', v_branch_id);
  insert into public.user_roles (user_id, role_id, company_id)
  values (v_cashier_id, (select id from public.roles where company_id = v_company_id and code = 'CASHIER'), v_company_id);
  insert into public.user_branch_access (user_id, branch_id, company_id, can_view, can_transact)
  values (v_cashier_id, v_branch_id, v_company_id, true, true);

  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  -- Create & post expense entry
  v_res := public.create_income_expense_entry(jsonb_build_object(
    'branch_id', v_branch_id, 'transaction_type', 'expense',
    'category_account_id', v_exp_acc, 'paid_through_account_id', v_cash_acc,
    'amount', 2400, 'payee_or_payer', 'City Electricity', 'payment_mode', 'cash'
  ));
  v_entry_id := (v_res->>'id')::uuid;
  v_res := public.post_income_expense(v_entry_id);
  v_je_id := (v_res->>'journal_entry_id')::uuid;

  select sum(debit), sum(credit) into v_debit, v_credit from public.journal_entry_lines where journal_entry_id = v_je_id;
  if v_debit <> 2400 or v_credit <> 2400 then
    raise exception 'Expected balanced 2400/2400 journal, got % / %', v_debit, v_credit;
  end if;

  -- Same category & payment account rejected
  v_caught := false;
  begin
    perform public.create_income_expense_entry(jsonb_build_object(
      'branch_id', v_branch_id, 'transaction_type', 'expense',
      'category_account_id', v_cash_acc, 'paid_through_account_id', v_cash_acc,
      'amount', 100, 'payee_or_payer', 'Self', 'payment_mode', 'cash'
    ));
  exception when others then v_caught := true;
  end;
  if not v_caught then raise exception 'Same category/paid-through account must fail'; end if;

  -- Cashier denied
  perform set_config('request.jwt.claim.sub', v_cashier_id::text, true);
  v_caught := false;
  begin
    perform public.create_income_expense_entry(jsonb_build_object(
      'branch_id', v_branch_id, 'transaction_type', 'expense',
      'category_account_id', v_exp_acc, 'paid_through_account_id', v_cash_acc,
      'amount', 100, 'payee_or_payer', 'Cashier', 'payment_mode', 'cash'
    ));
  exception when others then v_caught := true;
  end;
  if not v_caught then raise exception 'Cashier must not create income/expense entries'; end if;

  set local role authenticated;
  v_caught := false;
  begin
    insert into public.income_and_expense_entries (company_id, branch_id, entry_number, transaction_type, category_account_id, paid_through_account_id, amount, payee_or_payer)
    values (v_company_id, v_branch_id, 'IE-DIR', 'expense', v_exp_acc, v_cash_acc, 100, 'Bypass');
  exception when insufficient_privilege then v_caught := true;
  end;
  if not v_caught then raise exception 'authenticated must not directly insert income_and_expense_entries'; end if;
end $$;

rollback;
