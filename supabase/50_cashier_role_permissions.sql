-- Migration 50: Sync CASHIER Role Permissions with Baby Bloom Cashier Specification
-- Aligns database role_permissions for all CASHIER roles across companies with
-- src/services/adminService.ts (CASHIER_PERMISSION_KEYS) and src/config/cashierAccess.ts.
--
-- Allowed Cashier modules (all PDF-listed items are REMOVED):
-- - Dashboard
-- - Master Data: Customers, Vendors, Products, Product Barcodes, Categories, Brands
-- - Invoice: New Invoice, New Customer Order, Customer Orders, Shift & Cash Drawer
-- - Finance: Customer Statement, Supplier Statement, Journal Entry, Receive Payment
-- - Reports: Day Book Balance, Sales, Purchase, Customer, Supplier, Staff Reports
-- - Removed sections: Create New, Inventory, Communication, Extras

-- 1. Ensure all Cashier-required permission keys exist in public.permissions
insert into public.permissions (permission_key, module, name, description)
values
  ('dashboard.view', 'admin', 'View Analytics Dashboard', 'Access Dashboard workspace'),
  ('customers.view', 'orders', 'View Customers', 'Browse customer directory and credit profiles'),
  ('customers.create', 'orders', 'Create Customers', 'Register new retail and credit customers'),
  ('customers.update', 'orders', 'Update Customers', 'Edit customer credit limits, contact info and status'),
  ('vendors.view', 'purchases', 'View Suppliers', 'Access supplier directory and contact details'),
  ('vendors.create', 'purchases', 'Create Suppliers', 'Register new product vendors and distributors'),
  ('vendors.update', 'purchases', 'Update Suppliers', 'Edit supplier payment terms and bank details'),
  ('products.view', 'inventory', 'View Product Master', 'Browse SKU catalog, barcodes and pricing'),
  ('inventory.view', 'inventory', 'View Stock & Products', 'Read stock availability for POS checks'),
  ('purchases.view', 'purchases', 'View Purchases & GRN', 'Read purchase data for Purchase Reports'),
  ('sales.view', 'sales', 'View Sales Invoices & POS', 'Access POS billing lookups and Sales Reports'),
  ('sales.create', 'sales', 'Create POS Invoices', 'Create and ring up sales transactions on POS terminals'),
  ('sales.update_draft', 'sales', 'Update Draft Invoices', 'Modify held bills and unposted sales drafts'),
  ('sales.post', 'sales', 'Post Final Invoices', 'Commit POS sales transactions'),
  ('sales.cancel', 'sales', 'Void / Cancel Invoices', 'Void open or draft POS bills before completion'),
  ('sales.print', 'sales', 'Print Official Receipts', 'Print POS receipts and dockets'),
  ('orders.view', 'orders', 'View Customer Orders', 'Review customer orders'),
  ('orders.create', 'orders', 'Create Customer Orders', 'Book customer advance orders'),
  ('orders.dispatch', 'orders', 'Dispatch Orders', 'Mark orders dispatched'),
  ('orders.deliver', 'orders', 'Deliver & Complete Orders', 'Confirm order delivery'),
  ('shifts.view', 'shifts', 'View Shift & Register Status', 'Access Shift & Cash Drawer'),
  ('shifts.manage', 'shifts', 'Manage POS Counters', 'Open and manage active cashier shift'),
  ('shifts.close', 'shifts', 'Close POS Shift & Cash Drop', 'Close POS shifts and print Z-Report'),
  ('customer_statements.view', 'orders', 'View Customer Statements', 'Access Customer Statement'),
  ('vendor_statements.view', 'purchases', 'View Vendor Statements', 'Access Supplier Statement'),
  ('accounting.view', 'finance', 'View Journal Entries', 'Access Journal Entry'),
  ('accounting.update', 'finance', 'Post Journal Entries', 'Create and post Journal Entries'),
  ('receivables.receive', 'finance', 'Receive Customer Payments', 'Access Receive Payment'),
  ('customer_payments.create', 'sales', 'Create Customer Payments', 'Record customer payment receipts'),
  ('customer_payments.post', 'sales', 'Post Customer Payments', 'Post customer payment receipts'),
  ('reports.view', 'admin', 'Generate Management Reports', 'Access Day Book Balance, Sales, Purchase, Customer, Supplier & Staff Reports')
on conflict (permission_key) do nothing;

-- 2. Apply exact permission allowlist to CASHIER roles across all companies
with allowed_cashier_keys(permission_key) as (
  values
    ('dashboard.view'),
    ('customers.view'),
    ('customers.create'),
    ('customers.update'),
    ('vendors.view'),
    ('vendors.create'),
    ('vendors.update'),
    ('products.view'),
    ('inventory.view'),
    ('purchases.view'),
    ('sales.view'),
    ('sales.create'),
    ('sales.update_draft'),
    ('sales.post'),
    ('sales.cancel'),
    ('sales.print'),
    ('orders.view'),
    ('orders.create'),
    ('orders.dispatch'),
    ('orders.deliver'),
    ('shifts.view'),
    ('shifts.manage'),
    ('shifts.close'),
    ('customer_statements.view'),
    ('vendor_statements.view'),
    ('accounting.view'),
    ('accounting.update'),
    ('receivables.receive'),
    ('customer_payments.create'),
    ('customer_payments.post'),
    ('reports.view')
)
insert into public.role_permissions (role_id, permission_id, company_id, is_allowed)
select
  r.id,
  p.id,
  r.company_id,
  exists (select 1 from allowed_cashier_keys ak where ak.permission_key = p.permission_key)
from public.roles r
cross join public.permissions p
where r.code = 'CASHIER'
on conflict (role_id, permission_id) do update
  set is_allowed = excluded.is_allowed;
