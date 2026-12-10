-- Integration test 50: Customer Orders, Reservations, Tier Pricing, Credit Status, Delivery & Cancel (Migration 58)
begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_other_id uuid := gen_random_uuid();
  v_company_id uuid;
  v_branch_id uuid;
  v_wh_id uuid;
  v_loc_id uuid;
  v_cust_id uuid;
  v_cat_id uuid;
  v_unit_id uuid;
  v_prod_id uuid;
  v_var_id uuid;
  v_open_doc_id uuid;
  v_res jsonb;
  v_order1_id uuid;
  v_order2_id uuid;
  v_avail numeric;
  v_on_hand numeric;
  v_tier_price numeric;
  v_caught boolean;
begin
  insert into auth.users (id, email) values
    (v_owner_id, 'owner-test50@example.com'),
    (v_other_id, 'other-test50@example.com');

  v_company_id := public.provision_first_company_owner(v_owner_id, 'TST50', 'Order Test Co', 'Owner 50', 'owner50');
  perform public.provision_first_company_owner(v_other_id, 'OTH50', 'Other Order Co', 'Other 50', 'other50');

  select id into v_branch_id from public.branches where company_id = v_company_id and code = 'HO';
  select id into v_wh_id from public.warehouses where company_id = v_company_id and branch_id = v_branch_id;
  select id into v_loc_id from public.stock_locations where company_id = v_company_id and branch_id = v_branch_id;

  insert into public.customers (company_id, customer_code, name, customer_type, credit_limit, credit_days, status)
  values (v_company_id, 'WHL-01', 'Wholesale Buyer', 'wholesale', 25000, 30, 'active')
  returning id into v_cust_id;

  insert into public.categories (company_id, code, name, is_active) values (v_company_id, 'CAT50', 'Gear', true) returning id into v_cat_id;
  insert into public.units (company_id, code, name, symbol, decimal_places, is_active) values (v_company_id, 'PCS50', 'Pieces', 'pcs', 0, true) returning id into v_unit_id;
  insert into public.products (company_id, product_code, name, category_id, base_unit_id, product_status, allow_negative_stock)
  values (v_company_id, 'PRD50', 'Stroller', v_cat_id, v_unit_id, 'active', false) returning id into v_prod_id;
  insert into public.product_variants (company_id, product_id, sku, variant_name, purchase_price, retail_price, wholesale_price, minimum_price, is_default, is_active)
  values (v_company_id, v_prod_id, 'SKU-50', 'Standard', 1000, 2000, 1750, 1500, true, true) returning id into v_var_id;

  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  -- Post opening stock of 10 units
  insert into public.inventory_documents (company_id, branch_id, document_number, document_type, document_date, status, warehouse_id, created_by)
  values (v_company_id, v_branch_id, public.next_document_number(v_company_id, v_branch_id, 'stock_adjustment'), 'opening_stock', (now() at time zone 'Asia/Colombo')::date, 'draft', v_wh_id, v_owner_id)
  returning id into v_open_doc_id;
  insert into public.inventory_document_items (company_id, inventory_document_id, product_variant_id, destination_location_id, quantity, unit_cost, created_by)
  values (v_company_id, v_open_doc_id, v_var_id, v_loc_id, 10, 1000, v_owner_id);
  perform public.submit_inventory_document(v_open_doc_id);
  perform public.approve_inventory_document(v_open_doc_id);
  perform public.post_opening_stock(v_open_doc_id);

  -- Tier price returns wholesale_price (1750)
  v_tier_price := public.get_customer_tier_price(v_cust_id, v_var_id);
  if v_tier_price <> 1750 then raise exception 'Expected wholesale tier price 1750, got %', v_tier_price; end if;

  -- Create order 1 for 3 units -> reserves 3 units (available becomes 7, on-hand remains 10)
  v_res := public.create_customer_order(jsonb_build_object(
    'branch_id', v_branch_id, 'warehouse_id', v_wh_id, 'stock_location_id', v_loc_id,
    'customer_id', v_cust_id, 'pricing_tier', 'wholesale', 'delivery_type', 'courier', 'advance_paid', 1000,
    'items', jsonb_build_array(jsonb_build_object('product_variant_id', v_var_id, 'ordered_quantity', 3, 'unit_price', 1750))
  ));
  v_order1_id := (v_res->>'order_id')::uuid;

  select quantity, available into v_on_hand, v_avail from public.inventory_stock_state(v_company_id, v_loc_id, v_var_id);
  if v_on_hand <> 10 or v_avail <> 7 then
    raise exception 'Expected on_hand=10 available=7 after order create, got % / %', v_on_hand, v_avail;
  end if;

  -- Credit status reflects open order balance (5250 - 1000 = 4250)
  v_res := public.get_customer_credit_status(v_cust_id);
  if (v_res->>'total_outstanding')::numeric <> 4250 then
    raise exception 'Expected total_outstanding 4250, got %', v_res->>'total_outstanding';
  end if;

  -- Dispatch and Deliver order 1 -> releases reservation, posts sales_invoice, deducts on-hand to 7
  perform public.dispatch_customer_order(v_order1_id, jsonb_build_object('courier_name', 'Pronto', 'tracking_number', 'TRK-50'));
  v_res := public.deliver_customer_order(v_order1_id, jsonb_build_object('amount', 4250, 'payment_method', 'cash'));
  if (v_res->>'invoice_id')::uuid is null or (v_res->>'order_status') <> 'delivered' then
    raise exception 'Expected delivered order with invoice_id, got %', v_res;
  end if;

  select quantity, available into v_on_hand, v_avail from public.inventory_stock_state(v_company_id, v_loc_id, v_var_id);
  if v_on_hand <> 7 or v_avail <> 7 then
    raise exception 'Expected on_hand=7 available=7 after delivery, got % / %', v_on_hand, v_avail;
  end if;

  -- Order 2: create for 2 units then cancel -> reservation released
  v_res := public.create_customer_order(jsonb_build_object(
    'branch_id', v_branch_id, 'warehouse_id', v_wh_id, 'stock_location_id', v_loc_id,
    'customer_id', v_cust_id, 'delivery_type', 'store_pickup',
    'items', jsonb_build_array(jsonb_build_object('product_variant_id', v_var_id, 'ordered_quantity', 2, 'unit_price', 1750))
  ));
  v_order2_id := (v_res->>'order_id')::uuid;
  perform public.cancel_customer_order(v_order2_id, 'Customer changed mind');

  select quantity, available into v_on_hand, v_avail from public.inventory_stock_state(v_company_id, v_loc_id, v_var_id);
  if v_on_hand <> 7 or v_avail <> 7 then
    raise exception 'Expected available restored to 7 after cancel, got %', v_avail;
  end if;

  -- Direct insert blocked
  set local role authenticated;
  v_caught := false;
  begin
    insert into public.customer_orders (company_id, branch_id, warehouse_id, stock_location_id, order_number, customer_id)
    values (v_company_id, v_branch_id, v_wh_id, v_loc_id, 'ORD-DIRECT', v_cust_id);
  exception when insufficient_privilege then v_caught := true;
  end;
  if not v_caught then raise exception 'authenticated must not directly insert customer_orders'; end if;
end $$;

rollback;
