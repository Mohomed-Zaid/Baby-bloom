-- Integration test 10: Branch transfer stock reservations, receipt posting, discrepancy resolution, cancellation, and RLS/permissions.
begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_unpriv_id uuid := gen_random_uuid();
  v_dest_only_id uuid := gen_random_uuid();
  v_dest_only_owner_id uuid := gen_random_uuid();
  v_company_id uuid;
  v_src_branch uuid;
  v_src_wh uuid;
  v_src_loc uuid;
  v_dst_branch uuid;
  v_dst_wh uuid;
  v_dst_loc uuid;
  v_cat_id uuid;
  v_unit_id uuid;
  v_product_id uuid;
  v_variant_id uuid;
  v_foreign_variant_id uuid := gen_random_uuid();
  v_open_doc_id uuid;
  v_open_num text;
  v_res jsonb;
  v_ship_id uuid;
  v_ship2_id uuid;
  v_ship3_id uuid;
  v_on_hand numeric;
  v_available numeric;
  v_dst_on_hand numeric;
  v_doc_id uuid;
  v_mov_count integer;
  v_res_status text;
  v_res_qty numeric;
  v_caught boolean;
  v_cashier_role_id uuid;
begin
  -- 1. Provision owner + company via provision_first_company_owner
  insert into auth.users (id, email) values
    (v_owner_id, 'owner-test10@example.com'),
    (v_unpriv_id, 'unpriv-test10@example.com'),
    (v_dest_only_id, 'destonly-test10@example.com'),
    (v_dest_only_owner_id, 'destowner-test10@example.com');

  v_company_id := public.provision_first_company_owner(
    v_owner_id,
    'TST10',
    'Test Transfer Co',
    'Test Owner',
    'owner10'
  );

  select id into v_src_branch from public.branches where company_id = v_company_id and code = 'HO';
  select id into v_src_wh from public.warehouses where company_id = v_company_id and branch_id = v_src_branch;
  select id into v_src_loc from public.stock_locations where company_id = v_company_id and branch_id = v_src_branch;

  -- Create second branch + warehouse + stock location + number sequences
  insert into public.branches (company_id, code, name, invoice_prefix, is_head_office, is_active)
  values (v_company_id, 'BR2', 'Branch Two', 'B2-', false, true)
  returning id into v_dst_branch;

  insert into public.warehouses (company_id, branch_id, code, name, is_default, is_active)
  values (v_company_id, v_dst_branch, 'MAIN2', 'Branch Two Warehouse', true, true)
  returning id into v_dst_wh;

  insert into public.stock_locations (company_id, branch_id, warehouse_id, code, name, is_active)
  values (v_company_id, v_dst_branch, v_dst_wh, 'DEFAULT', 'Branch Two Default', true)
  returning id into v_dst_loc;

  insert into public.number_sequences (company_id, branch_id, sequence_type, prefix, next_number, padding_length)
  select v_company_id, v_dst_branch, sequence_kind, 'B2-', 1, 6
  from unnest(enum_range(null::public.sequence_type)) as sequence_kind;

  -- Give owner access to destination branch as well
  insert into public.user_branch_access (user_id, branch_id, company_id, can_view, can_transact)
  values (v_owner_id, v_dst_branch, v_company_id, true, true);

  -- Create unprivileged user (CASHIER role, no transfers.receive / inventory.create_transfer)
  select id into v_cashier_role_id from public.roles where company_id = v_company_id and code = 'CASHIER';
  insert into public.profiles (id, company_id, staff_code, full_name, username, status, default_branch_id)
  values
    (v_unpriv_id, v_company_id, 'UNP-10', 'Unprivileged User', 'unpriv10', 'active', v_src_branch),
    (v_dest_only_id, v_company_id, 'DST-10', 'Source-Only Denied User', 'destonly10', 'active', v_src_branch),
    (v_dest_only_owner_id, v_company_id, 'DSO-10', 'Destination-Only Owner', 'destowner10', 'active', v_dst_branch);

  insert into public.user_roles (user_id, role_id, company_id) values
    (v_unpriv_id, v_cashier_role_id, v_company_id),
    (v_dest_only_id, (select id from public.roles where company_id = v_company_id and code = 'OWNER'), v_company_id),
    (v_dest_only_owner_id, (select id from public.roles where company_id = v_company_id and code = 'OWNER'), v_company_id);

  insert into public.user_branch_access (user_id, branch_id, company_id, can_view, can_transact) values
    (v_unpriv_id, v_src_branch, v_company_id, true, true),
    (v_unpriv_id, v_dst_branch, v_company_id, true, true),
    (v_dest_only_id, v_src_branch, v_company_id, true, true), -- NO access to v_dst_branch
    (v_dest_only_owner_id, v_dst_branch, v_company_id, true, true); -- NO access to v_src_branch

  -- Seed product + variant + opening stock (20 units @ Rs. 500)
  insert into public.categories (company_id, code, name, is_active)
  values (v_company_id, 'CAT10', 'Test Category', true)
  returning id into v_cat_id;

  insert into public.units (company_id, code, name, symbol, decimal_places, is_active)
  values (v_company_id, 'PCS', 'Pieces', 'pcs', 0, true)
  returning id into v_unit_id;

  insert into public.products (company_id, product_code, name, category_id, base_unit_id, product_status, allow_negative_stock)
  values (v_company_id, 'PRD-10', 'Baby Bottle', v_cat_id, v_unit_id, 'active', false)
  returning id into v_product_id;

  insert into public.product_variants (company_id, product_id, sku, variant_name, purchase_price, retail_price, minimum_price, is_default, is_active)
  values (v_company_id, v_product_id, 'SKU-10', 'Standard', 500, 800, 700, true, true)
  returning id into v_variant_id;

  -- Act as Owner to post opening stock
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  v_open_num := public.next_document_number(v_company_id, v_src_branch, 'stock_adjustment');
  insert into public.inventory_documents (
    company_id, branch_id, document_number, document_type, document_date, status, warehouse_id, created_by
  ) values (
    v_company_id, v_src_branch, v_open_num, 'opening_stock', (now() at time zone 'Asia/Colombo')::date, 'draft', v_src_wh, v_owner_id
  ) returning id into v_open_doc_id;

  insert into public.inventory_document_items (
    company_id, inventory_document_id, product_variant_id, source_location_id, quantity, unit_cost, created_by
  ) values (
    v_company_id, v_open_doc_id, v_variant_id, v_src_loc, 20, 500, v_owner_id
  );

  perform public.submit_inventory_document(v_open_doc_id);
  perform public.approve_inventory_document(v_open_doc_id);
  perform public.post_opening_stock(v_open_doc_id);

  -- Check dispatch above available (25 > 20) is rejected
  v_caught := false;
  begin
    perform public.create_branch_transfer_shipment(jsonb_build_object(
      'source_branch_id', v_src_branch,
      'source_warehouse_id', v_src_wh,
      'source_location_id', v_src_loc,
      'destination_branch_id', v_dst_branch,
      'destination_warehouse_id', v_dst_wh,
      'destination_location_id', v_dst_loc,
      'items', jsonb_build_array(jsonb_build_object('product_variant_id', v_variant_id, 'quantity', 25))
    ));
  exception when others then
    v_caught := true;
  end;
  if not v_caught then
    raise exception 'Expected dispatch above available stock to be rejected';
  end if;

  -- Dispatch 8 units: available_quantity drops to 12, quantity_on_hand stays 20
  v_res := public.create_branch_transfer_shipment(jsonb_build_object(
    'source_branch_id', v_src_branch,
    'source_warehouse_id', v_src_wh,
    'source_location_id', v_src_loc,
    'destination_branch_id', v_dst_branch,
    'destination_warehouse_id', v_dst_wh,
    'destination_location_id', v_dst_loc,
    'items', jsonb_build_array(jsonb_build_object('product_variant_id', v_variant_id, 'quantity', 8))
  ));
  v_ship_id := (v_res->>'shipment_id')::uuid;

  select quantity, available into v_on_hand, v_available
  from public.inventory_stock_state(v_company_id, v_src_loc, v_variant_id);
  if v_on_hand <> 20 or v_available <> 12 then
    raise exception 'Expected on_hand=20 and available=12 after dispatch, got on_hand=%, available=%', v_on_hand, v_available;
  end if;

  -- Reject empty receipt payload
  v_caught := false;
  begin
    perform public.confirm_branch_transfer_receipt(v_ship_id, '[]'::jsonb);
  exception when others then v_caught := true;
  end;
  if not v_caught then raise exception 'Expected empty receipt payload to be rejected'; end if;

  -- Reject foreign variant
  v_caught := false;
  begin
    perform public.confirm_branch_transfer_receipt(v_ship_id, jsonb_build_array(
      jsonb_build_object('product_variant_id', v_foreign_variant_id, 'received_quantity', 8)
    ));
  exception when others then v_caught := true;
  end;
  if not v_caught then raise exception 'Expected foreign variant to be rejected'; end if;

  -- Reject user without transfers.receive permission
  perform set_config('request.jwt.claim.sub', v_unpriv_id::text, true);
  v_caught := false;
  begin
    perform public.confirm_branch_transfer_receipt(v_ship_id, jsonb_build_array(
      jsonb_build_object('product_variant_id', v_variant_id, 'received_quantity', 8)
    ));
  exception when others then v_caught := true;
  end;
  if not v_caught then raise exception 'Expected unprivileged user receipt to be rejected'; end if;

  -- Reject user without destination branch access
  perform set_config('request.jwt.claim.sub', v_dest_only_id::text, true);
  v_caught := false;
  begin
    perform public.confirm_branch_transfer_receipt(v_ship_id, jsonb_build_array(
      jsonb_build_object('product_variant_id', v_variant_id, 'received_quantity', 8)
    ));
  exception when others then v_caught := true;
  end;
  if not v_caught then raise exception 'Expected user without destination branch access to be rejected'; end if;

  -- Full receipt as Owner
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);
  v_res := public.confirm_branch_transfer_receipt(v_ship_id, jsonb_build_array(
    jsonb_build_object('product_variant_id', v_variant_id, 'received_quantity', 8)
  ));
  v_doc_id := (v_res->>'inventory_document_id')::uuid;
  if v_doc_id is null then
    raise exception 'Expected inventory_document_id to be set on full receipt';
  end if;

  select status into v_res_status from public.stock_reservations
  where source_type = 'branch_transfer_shipment' and source_id = v_ship_id and product_variant_id = v_variant_id;
  if v_res_status <> 'released' then
    raise exception 'Expected reservation to be released, got %', v_res_status;
  end if;

  select quantity into v_on_hand from public.inventory_stock_state(v_company_id, v_src_loc, v_variant_id);
  select quantity into v_dst_on_hand from public.inventory_stock_state(v_company_id, v_dst_loc, v_variant_id);
  if v_on_hand <> 12 or v_dst_on_hand <> 8 then
    raise exception 'Expected source=12 and dest=8 after full receipt, got source=%, dest=%', v_on_hand, v_dst_on_hand;
  end if;

  select count(*) into v_mov_count from public.stock_movements
  where reference_id = v_doc_id and movement_type in ('transfer_out', 'transfer_in');
  if v_mov_count <> 2 then
    raise exception 'Expected 2 stock movements (transfer_out + transfer_in), got %', v_mov_count;
  end if;

  -- Re-receiving must be rejected
  v_caught := false;
  begin
    perform public.confirm_branch_transfer_receipt(v_ship_id, jsonb_build_array(
      jsonb_build_object('product_variant_id', v_variant_id, 'received_quantity', 8)
    ));
  exception when others then v_caught := true;
  end;
  if not v_caught then raise exception 'Expected re-receiving to be rejected'; end if;

  -- Cancel after receipt must be rejected
  v_caught := false;
  begin
    perform public.cancel_branch_transfer_shipment(v_ship_id, 'too late');
  exception when others then v_caught := true;
  end;
  if not v_caught then raise exception 'Expected cancel after receipt to be rejected'; end if;

  -- Short receipt + resolve write_off
  v_res := public.create_branch_transfer_shipment(jsonb_build_object(
    'source_branch_id', v_src_branch,
    'source_warehouse_id', v_src_wh,
    'source_location_id', v_src_loc,
    'destination_branch_id', v_dst_branch,
    'destination_warehouse_id', v_dst_wh,
    'destination_location_id', v_dst_loc,
    'items', jsonb_build_array(jsonb_build_object('product_variant_id', v_variant_id, 'quantity', 5))
  ));
  v_ship2_id := (v_res->>'shipment_id')::uuid;

  v_res := public.confirm_branch_transfer_receipt(v_ship2_id, jsonb_build_array(
    jsonb_build_object('product_variant_id', v_variant_id, 'received_quantity', 3, 'discrepancy_reason', '2 damaged')
  ));
  if (v_res->>'status') <> 'discrepancy_reported' then
    raise exception 'Expected discrepancy_reported status, got %', v_res->>'status';
  end if;

  select status, quantity into v_res_status, v_res_qty from public.stock_reservations
  where source_type = 'branch_transfer_shipment' and source_id = v_ship2_id and product_variant_id = v_variant_id;
  if v_res_status <> 'active' or v_res_qty <> 2 then
    raise exception 'Expected active shortfall reservation of 2, got status=% qty=%', v_res_status, v_res_qty;
  end if;

  perform public.resolve_branch_transfer_discrepancy(v_ship2_id, v_variant_id, 'write_off', 'Damaged in transit');
  select status into v_res_status from public.stock_reservations
  where source_type = 'branch_transfer_shipment' and source_id = v_ship2_id and product_variant_id = v_variant_id;
  if v_res_status <> 'released' then
    raise exception 'Expected reservation released after write_off, got %', v_res_status;
  end if;

  -- Cancel in-transit shipment releases reservation
  v_res := public.create_branch_transfer_shipment(jsonb_build_object(
    'source_branch_id', v_src_branch,
    'source_warehouse_id', v_src_wh,
    'source_location_id', v_src_loc,
    'destination_branch_id', v_dst_branch,
    'destination_warehouse_id', v_dst_wh,
    'destination_location_id', v_dst_loc,
    'items', jsonb_build_array(jsonb_build_object('product_variant_id', v_variant_id, 'quantity', 2))
  ));
  v_ship3_id := (v_res->>'shipment_id')::uuid;

  -- Destination-only user with full OWNER role cannot receive if lacking source-branch transact access; clear error & no state change
  perform set_config('request.jwt.claim.sub', v_dest_only_owner_id::text, true);
  v_caught := false;
  begin
    perform public.confirm_branch_transfer_receipt(
      v_ship3_id,
      jsonb_build_array(jsonb_build_object('product_variant_id', v_variant_id, 'received_quantity', 2))
    );
  exception when others then
    if sqlerrm not ilike '%transact access to the source branch%' then
      raise exception 'Expected clear source-branch access error, got: %', sqlerrm;
    end if;
    v_caught := true;
  end;
  if not v_caught then
    raise exception 'Expected destination-only owner without source-branch access to be rejected';
  end if;

  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);
  if (select status from public.branch_transfer_shipments where id = v_ship3_id) <> 'in_transit' then
    raise exception 'Shipment must remain in_transit after destination-only rejection';
  end if;
  select status, quantity into v_res_status, v_res_qty
  from public.stock_reservations
  where source_type = 'branch_transfer_shipment' and source_id = v_ship3_id and product_variant_id = v_variant_id;
  if v_res_status <> 'active' or v_res_qty <> 2 then
    raise exception 'Reservation must stay active at qty 2 after destination-only rejection, got % / %', v_res_status, v_res_qty;
  end if;

  perform public.cancel_branch_transfer_shipment(v_ship3_id, 'Vehicle breakdown');
  select status into v_res_status from public.stock_reservations
  where source_type = 'branch_transfer_shipment' and source_id = v_ship3_id and product_variant_id = v_variant_id;
  if v_res_status <> 'released' then
    raise exception 'Expected reservation released on cancel, got %', v_res_status;
  end if;

  -- Verify authenticated cannot directly insert into shipments/items/reservations
  set local role authenticated;
  v_caught := false;
  begin
    insert into public.stock_reservations (
      company_id, branch_id, warehouse_id, stock_location_id, product_variant_id, source_type, source_id, quantity
    ) values (v_company_id, v_src_branch, v_src_wh, v_src_loc, v_variant_id, 'manual', gen_random_uuid(), 1);
  exception when insufficient_privilege then v_caught := true;
  end;
  if not v_caught then raise exception 'authenticated must not be able to insert into stock_reservations'; end if;

  v_caught := false;
  begin
    insert into public.branch_transfer_shipments (
      company_id, source_branch_id, source_warehouse_id, source_location_id,
      destination_branch_id, destination_warehouse_id, destination_location_id, transfer_number
    ) values (v_company_id, v_src_branch, v_src_wh, v_src_loc, v_dst_branch, v_dst_wh, v_dst_loc, 'DIRECT-1');
  exception when insufficient_privilege then v_caught := true;
  end;
  if not v_caught then raise exception 'authenticated must not be able to insert into branch_transfer_shipments'; end if;

  v_caught := false;
  begin
    insert into public.branch_transfer_shipment_items (
      company_id, shipment_id, product_variant_id, dispatched_quantity
    ) values (v_company_id, v_ship_id, v_variant_id, 1);
  exception when insufficient_privilege then v_caught := true;
  end;
  if not v_caught then raise exception 'authenticated must not be able to insert into branch_transfer_shipment_items'; end if;
end $$;

rollback;
