-- Integration test 20: Petty cash replenishment via COA id and bank_accounts id, balanced journal, GL entry_type, and permission/validation checks.
begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_cashier_id uuid := gen_random_uuid();
  v_company_id uuid;
  v_branch_id uuid;
  v_petty_coa_id uuid;
  v_bank_coa_id uuid;
  v_bank_id uuid;
  v_bank_account_id uuid;
  v_res jsonb;
  v_je_id uuid;
  v_debit numeric;
  v_credit numeric;
  v_gl_count integer;
  v_caught boolean;
  v_cashier_role_id uuid;
begin
  insert into auth.users (id, email) values
    (v_owner_id, 'owner-test20@example.com'),
    (v_cashier_id, 'cashier-test20@example.com');

  v_company_id := public.provision_first_company_owner(
    v_owner_id,
    'TST20',
    'Test Petty Cash Co',
    'Owner 20',
    'owner20'
  );

  select id into v_branch_id from public.branches where company_id = v_company_id and code = 'HO';
  select id into v_bank_coa_id from public.chart_of_accounts where company_id = v_company_id and account_code = '1300';

  -- Ensure 1010 Petty Cash account exists for this company
  insert into public.chart_of_accounts (
    company_id, account_code, account_name, account_type, normal_balance,
    is_control_account, is_system_account, allow_manual_entries
  ) values (
    v_company_id, '1010', 'Petty Cash', 'asset', 'debit', false, true, true
  ) returning id into v_petty_coa_id;

  -- Create same-company bank + bank_account linked to v_bank_coa_id
  insert into public.banks (company_id, bank_code, name, is_active)
  values (v_company_id, 'B20', 'Test Bank', true)
  returning id into v_bank_id;

  insert into public.bank_accounts (
    company_id, branch_id, bank_id, account_name, account_number, account_kind, ledger_account_id, is_default, is_active
  ) values (
    v_company_id, v_branch_id, v_bank_id, 'Main Bank A/C', '100-200-300', 'current', v_bank_coa_id, true, true
  ) returning id into v_bank_account_id;

  -- Create Cashier without petty_cash.post / petty_cash.create
  select id into v_cashier_role_id from public.roles where company_id = v_company_id and code = 'CASHIER';
  insert into public.profiles (id, company_id, staff_code, full_name, username, status, default_branch_id)
  values (v_cashier_id, v_company_id, 'CSH-20', 'Cashier 20', 'cashier20', 'active', v_branch_id);
  insert into public.user_roles (user_id, role_id, company_id) values (v_cashier_id, v_cashier_role_id, v_company_id);
  insert into public.user_branch_access (user_id, branch_id, company_id, can_view, can_transact)
  values (v_cashier_id, v_branch_id, v_company_id, true, true);

  -- 1. Cashier without petty_cash.post/create must be rejected
  perform set_config('request.jwt.claim.sub', v_cashier_id::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  v_caught := false;
  begin
    perform public.replenish_petty_cash(v_branch_id, v_bank_coa_id, 5000, 'PC-DENIED');
  exception when others then v_caught := true;
  end;
  if not v_caught then raise exception 'Expected cashier without petty_cash permission to be rejected'; end if;

  -- 2. Act as Owner: replenish from Chart of Accounts ID
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);
  v_res := public.replenish_petty_cash(v_branch_id, v_bank_coa_id, 5000, 'PC-COA-1');
  v_je_id := (v_res->>'journal_entry_id')::uuid;

  select sum(debit), sum(credit) into v_debit, v_credit
  from public.journal_entry_lines where journal_entry_id = v_je_id;
  if v_debit <> 5000 or v_credit <> 5000 then
    raise exception 'Expected balanced 5000/5000 journal entry, got debit=% credit=%', v_debit, v_credit;
  end if;

  select count(*) into v_gl_count
  from public.general_ledger_entries
  where reference_number = (v_res->>'entry_number') and entry_type = 'petty_cash';
  if v_gl_count <> 2 then
    raise exception 'Expected 2 general_ledger_entries rows with entry_type=petty_cash, got %', v_gl_count;
  end if;

  -- 3. Replenish from bank_accounts.id
  v_res := public.replenish_petty_cash(v_branch_id, v_bank_account_id, 2500, 'PC-BANK-1');
  v_je_id := (v_res->>'journal_entry_id')::uuid;
  select sum(debit), sum(credit) into v_debit, v_credit
  from public.journal_entry_lines where journal_entry_id = v_je_id;
  if v_debit <> 2500 or v_credit <> 2500 then
    raise exception 'Expected balanced 2500/2500 journal entry from bank_account, got debit=% credit=%', v_debit, v_credit;
  end if;

  -- 4. Unresolvable source rejected
  v_caught := false;
  begin
    perform public.replenish_petty_cash(v_branch_id, gen_random_uuid(), 1000, 'PC-BADSRC');
  exception when others then v_caught := true;
  end;
  if not v_caught then raise exception 'Expected unresolvable source account to be rejected'; end if;

  -- 5. Zero amount rejected
  v_caught := false;
  begin
    perform public.replenish_petty_cash(v_branch_id, v_bank_coa_id, 0, 'PC-ZERO');
  exception when others then v_caught := true;
  end;
  if not v_caught then raise exception 'Expected zero amount to be rejected'; end if;

  -- 6. Same-account source rejected
  v_caught := false;
  begin
    perform public.replenish_petty_cash(v_branch_id, v_petty_coa_id, 1000, 'PC-SAME');
  exception when others then v_caught := true;
  end;
  if not v_caught then raise exception 'Expected same-account source to be rejected'; end if;
end $$;

rollback;
