-- Integration test 60: Petty Cash Vouchers workflow & GL posting (Migration 59)
begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_cashier_id uuid := gen_random_uuid();
  v_company_id uuid;
  v_branch_id uuid;
  v_petty_acc uuid;
  v_bank_acc uuid;
  v_exp_acc uuid;
  v_res jsonb;
  v_voucher_id uuid;
  v_je_id uuid;
  v_debit numeric;
  v_credit numeric;
  v_caught boolean;
begin
  insert into auth.users (id, email) values
    (v_owner_id, 'owner-test60@example.com'),
    (v_cashier_id, 'cashier-test60@example.com');

  v_company_id := public.provision_first_company_owner(v_owner_id, 'TST60', 'PCV Test Co', 'Owner 60', 'owner60');
  select id into v_branch_id from public.branches where company_id = v_company_id and code = 'HO';
  select id into v_bank_acc from public.chart_of_accounts where company_id = v_company_id and account_code = '1300';
  select id into v_exp_acc from public.chart_of_accounts where company_id = v_company_id and account_code = '6000';

  insert into public.chart_of_accounts (company_id, account_code, account_name, account_type, normal_balance, is_control_account, is_system_account, allow_manual_entries)
  values (v_company_id, '1010', 'Petty Cash', 'asset', 'debit', false, true, true)
  returning id into v_petty_acc;

  insert into public.profiles (id, company_id, staff_code, full_name, username, status, default_branch_id)
  values (v_cashier_id, v_company_id, 'CSH-60', 'Cashier 60', 'cashier60', 'active', v_branch_id);
  insert into public.user_roles (user_id, role_id, company_id)
  values (v_cashier_id, (select id from public.roles where company_id = v_company_id and code = 'CASHIER'), v_company_id);
  insert into public.user_branch_access (user_id, branch_id, company_id, can_view, can_transact)
  values (v_cashier_id, v_branch_id, v_company_id, true, true);

  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  -- Create draft voucher for Rs. 1500
  v_res := public.create_petty_cash_voucher(jsonb_build_object(
    'branch_id', v_branch_id, 'expense_account_id', v_exp_acc,
    'payee', 'Office Runner', 'amount', 1500, 'description', 'Courier stamps'
  ));
  v_voucher_id := (v_res->>'id')::uuid;

  -- Posting draft before approval rejected
  v_caught := false;
  begin
    perform public.post_petty_cash_voucher(v_voucher_id);
  exception when others then v_caught := true;
  end;
  if not v_caught then raise exception 'Expected unapproved draft voucher to be rejected'; end if;

  -- Approve voucher, then attempt post with zero petty cash balance -> rejected
  perform public.approve_petty_cash_voucher(v_voucher_id);
  v_caught := false;
  begin
    perform public.post_petty_cash_voucher(v_voucher_id);
  exception when others then v_caught := true;
  end;
  if not v_caught then raise exception 'Expected posting beyond petty cash balance to be rejected'; end if;

  -- Replenish 5000, then post voucher -> succeeds with balanced journal
  perform public.replenish_petty_cash(v_branch_id, v_bank_acc, 5000, 'PC-FUND-60');
  v_res := public.post_petty_cash_voucher(v_voucher_id);
  v_je_id := (v_res->>'journal_entry_id')::uuid;

  select sum(debit), sum(credit) into v_debit, v_credit from public.journal_entry_lines where journal_entry_id = v_je_id;
  if v_debit <> 1500 or v_credit <> 1500 then
    raise exception 'Expected balanced 1500/1500 journal, got % / %', v_debit, v_credit;
  end if;

  -- Cashier denied
  perform set_config('request.jwt.claim.sub', v_cashier_id::text, true);
  v_caught := false;
  begin
    perform public.create_petty_cash_voucher(jsonb_build_object(
      'branch_id', v_branch_id, 'expense_account_id', v_exp_acc, 'payee', 'X', 'amount', 100, 'description', 'Y'
    ));
  exception when others then v_caught := true;
  end;
  if not v_caught then raise exception 'Cashier must not create petty cash vouchers'; end if;

  set local role authenticated;
  v_caught := false;
  begin
    insert into public.petty_cash_vouchers (company_id, branch_id, voucher_number, expense_account_id, payee, amount, description)
    values (v_company_id, v_branch_id, 'PCV-DIR', v_exp_acc, 'Direct', 100, 'Bypass');
  exception when insufficient_privilege then v_caught := true;
  end;
  if not v_caught then raise exception 'authenticated must not directly insert petty_cash_vouchers'; end if;
end $$;

rollback;
