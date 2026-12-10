-- Utility Script: Clear ALL transactional & demo data in Supabase
-- Preserves: auth.users, companies, branches, warehouses, stock_locations,
--            profiles, staff_profiles, roles, permissions, user_roles,
--            role_permissions, user_permissions, user_branch_access,
--            business_settings, chart_of_accounts, account_mappings,
--            banks, bank_branches, bank_accounts, pos_registers,
--            customers, vendors, categories, brands, units, products,
--            product_variants, product_barcodes, product_unit_conversions,
--            barcode_label_templates, pos_shortcut_keys.
--
-- Safe to run even if some newer migrations (57-61) have not been applied yet.

begin;

do $$
declare
  v_tables text[] := array[
    -- Bank reconciliation & finance
    'bank_statement_lines',
    'bank_statements',
    'income_and_expense_entries',
    'petty_cash_vouchers',
    'debit_credit_notes',
    'journal_entry_lines',
    'journal_entries',
    'cheques',
    'bank_cards',
    'cheque_books',
    -- POS sessions & shifts
    'pos_register_cash_movements',
    'pos_register_sessions',
    'pos_shifts',
    -- Sales, returns, refunds & customer orders
    'customer_refunds',
    'sales_return_items',
    'sales_returns',
    'invoice_payments',
    'customer_ledger_entries',
    'sales_invoice_items',
    'sales_invoices',
    'customer_order_items',
    'customer_orders',
    -- Purchasing & vendor ledger
    'purchase_return_items',
    'purchase_returns',
    'purchase_payments',
    'vendor_ledger_entries',
    'purchase_items',
    'purchases',
    -- Inventory, stock movements & branch transfers
    'branch_transfer_shipment_items',
    'branch_transfer_shipments',
    'stock_reservations',
    'inventory_cost_layers',
    'stock_movements',
    'inventory_document_items',
    'inventory_documents',
    -- Audit trail
    'audit_logs'
  ];
  v_existing text[] := '{}';
  v_t text;
begin
  foreach v_t in array v_tables loop
    if to_regclass('public.' || v_t) is not null then
      v_existing := array_append(v_existing, 'public.' || quote_ident(v_t));
    end if;
  end loop;

  if array_length(v_existing, 1) > 0 then
    execute 'truncate table ' || array_to_string(v_existing, ', ') || ' cascade';
  end if;
end $$;

-- Reset document numbering sequences and free POS registers
update public.number_sequences
set next_number = 1, last_reset_date = null;

update public.pos_registers
set current_cashier_id = null;

commit;
