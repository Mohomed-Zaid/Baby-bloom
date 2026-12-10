-- Integration test 40: POS Register Sessions & Cash Movements (Migration 57)
begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_cashier_id uuid := gen_random_uuid();
  v_other_id uuid := gen_random_uuid();
  v_company_id uuid;
  v_other_company_id uuid;
  v_branch_id uuid;
  v_branch2_id uuid;
  v_res jsonb;
  v_session_id uuid;
  v_je_id uuid;
  v_debit numeric;
  v_credit numeric;
  v_caught boolean;
begin
  insert into auth.users (id, email) values
    (v_owner_id, 'owner-test40@example.com'),
    (v_cashier_id, 'cashier-test40@example.com'),
    (v_other_id, 'other-test40@example.com');

  v_company_id := public.provision_first_company_owner(v_owner_id, 'TST40', 'POS Test Co', 'Owner 40', 'owner40');
  v_other_company_id := public.provision_first_company_owner(v_other_id, 'OTH40', 'Other POS Co', 'Other 40', 'other40');

  select id into v_branch_id from public.branches where company_id = v_company_id and code = 'HO';
  insert into public.branches (company_id, code, name, invoice_prefix, is_head_office, is_active)
  values (v_company_id, 'BR2', 'Second Branch', 'B2-', false, true)
  returning id into v_branch2_id;

  -- Create CASHIER user with branch 1 access only (cashier role has shifts.view/manage/close? Let's test permission & branch isolation)
  insert into public.profiles (id, company_id, staff_code, full_name, username, status, default_branch_id)
  values (v_cashier_id, v_company_id, 'CSH-40', 'Cashier 40', 'cashier40', 'active', v_branch_id);
  insert into public.user_roles (user_id, role_id, company_id)
  values (v_cashier_id, (select id from public.roles where company_id = v_company_id and code = 'STOCK_KEEPER'), v_company_id);
  insert into public.user_branch_access (user_id, branch_id, company_id, can_view, can_transact)
  values (v_cashier_id, v_branch_id, v_company_id, true, true);

  -- 1. Stock keeper without shifts.manage / sales.create rejected
  perform set_config('request.jwt.claim.sub', v_cashier_id::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  v_caught := false;
  begin
    perform public.open_pos_session(v_branch_id, 5000, 'POS-01');
  exception when others then v_caught := true;
  end;
  if not v_caught then raise exception 'Expected user without shifts.manage to be rejected'; end if;

  -- 2. Act as Owner: open session with Rs. 5000 float
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);
  v_res := public.open_pos_session(v_branch_id, 5000, 'POS-01');
  v_session_id := (v_res->>'session_id')::uuid;
  if v_session_id is null then raise exception 'Expected session_id'; end if;

  -- Duplicate open session on same terminal rejected
  v_caught := false;
  begin
    perform public.open_pos_session(v_branch_id, 1000, 'pos-01');
  exception when others then v_caught := true;
  end;
  if not v_caught then raise exception 'Expected duplicate open session on same terminal to fail'; end if;

  -- 3. Record standalone drop_to_safe movement (posts balanced journal)
  v_res := public.record_shift_cash_transaction(v_session_id, 'drop_to_safe', 'out', 1500, 'Safe drop #1');
  v_je_id := (v_res->>'journal_entry_id')::uuid;
  if v_je_id is null then raise exception 'Expected journal_entry_id on standalone safe drop'; end if;

  select sum(debit), sum(credit) into v_debit, v_credit
  from public.journal_entry_lines where journal_entry_id = v_je_id;
  if v_debit <> 1500 or v_credit <> 1500 then
    raise exception 'Expected balanced 1500/1500 journal, got % / %', v_debit, v_credit;
  end if;

  -- Zero/negative amount rejected
  v_caught := false;
  begin
    perform public.record_shift_cash_transaction(v_session_id, 'cash_in', 'in', 0, 'Bad zero');
  exception when others then v_caught := true;
  end;
  if not v_caught then raise exception 'Expected zero amount to be rejected'; end if;

  -- 4. Close session: expected = 5000 - 1500 = 3500; counted = 3450 -> variance = -50
  v_res := public.close_pos_session(v_session_id, 3450, 'Short by 50');
  if (v_res->'z_report'->>'expected_cash')::numeric <> 3500 or (v_res->'z_report'->>'variance')::numeric <> -50 then
    raise exception 'Unexpected Z-report expected/variance: %', v_res->'z_report';
  end if;

  -- Other company cannot read session
  perform set_config('request.jwt.claim.sub', v_other_id::text, true);
  if exists (select 1 from public.pos_register_sessions where id = v_session_id) then
    raise exception 'Other company must not see POS session';
  end if;

  -- Direct writes rejected for authenticated
  set local role authenticated;
  v_caught := false;
  begin
    insert into public.pos_register_sessions (company_id, branch_id, cashier_id, terminal_name)
    values (v_other_company_id, v_branch_id, v_other_id, 'HACK-01');
  exception when insufficient_privilege then v_caught := true;
  end;
  if not v_caught then raise exception 'authenticated must not directly insert pos_register_sessions'; end if;
end $$;

rollback;
