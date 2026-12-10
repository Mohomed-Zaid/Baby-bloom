-- Integration test 30: Verify key reporting views query cleanly as an authenticated user.
begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_company_id uuid;
  v_cnt integer;
begin
  insert into auth.users (id, email) values (v_owner_id, 'owner-test30@example.com');
  v_company_id := public.provision_first_company_owner(
    v_owner_id,
    'TST30',
    'Test Views Co',
    'Owner 30',
    'owner30'
  );

  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;

  select count(*) into v_cnt from public.general_ledger_entries where company_id = v_company_id;
  select count(*) into v_cnt from public.sales_return_item_details where company_id = v_company_id;
  select count(*) into v_cnt from public.customer_refund_history where company_id = v_company_id;
  select count(*) into v_cnt from public.v_in_transit_stock where company_id = v_company_id;
end $$;

rollback;
