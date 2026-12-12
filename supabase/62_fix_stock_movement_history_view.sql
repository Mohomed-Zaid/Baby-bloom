-- Migration 62: Fix stock_movement_history view permissions & enable realtime on stock_movements
--
-- Root cause:
--   32_sales_views.sql defined public.stock_movement_history with (security_invoker = true)
--   while left-joining public.purchases, public.purchase_returns, public.sales_invoices,
--   and public.sales_returns. Direct SELECT on those base tables was revoked from
--   authenticated in 28_purchase_hardening.sql and 36_sales_hardening.sql, causing
--   HTTP 403 / 42501 ("permission denied for table purchases") for all authenticated users.
--
-- Fix:
--   Recreate public.stock_movement_history as a security-definer projection (matching
--   purchase_history and sales_invoice_history) with explicit tenant, branch, and
--   inventory.view permission predicates, plus cost-column masking.

drop view if exists public.stock_movement_history;

create view public.stock_movement_history as
select
  m.id,
  m.company_id,
  m.branch_id,
  m.warehouse_id,
  m.stock_location_id,
  m.product_id,
  m.product_variant_id,
  m.movement_date,
  m.movement_type,
  m.quantity_in,
  m.quantity_out,
  case
    when public.user_has_permission('inventory.view_cost')
      or public.user_has_permission('products.view_cost')
      or public.user_has_permission('purchases.view_cost')
      or public.user_has_permission('sales.view_cost')
    then m.unit_cost
  end as unit_cost,
  case
    when public.user_has_permission('inventory.view_cost')
      or public.user_has_permission('products.view_cost')
      or public.user_has_permission('purchases.view_cost')
      or public.user_has_permission('sales.view_cost')
    then m.total_cost
  end as total_cost,
  m.reference_type,
  m.reference_id,
  m.reference_number,
  m.source_movement_id,
  m.reversal_movement_id,
  m.product_code,
  m.product_name,
  m.variant_name,
  m.sku,
  m.barcode,
  m.created_at,
  m.created_by,
  coalesce(
    d.document_type::text,
    case
      when m.reference_type = 'purchase' then 'purchase'
      when m.reference_type = 'purchase_return' then 'purchase_return'
      when m.reference_type = 'sales_invoice' then 'sale'
      when m.reference_type = 'sales_return' then 'sales_return'
    end
  ) as document_type,
  coalesce(
    d.status::text,
    pu.status::text,
    rt.status::text,
    si.status::text,
    sr.status::text
  ) as document_status,
  br.name as branch_name,
  w.name as warehouse_name,
  l.name as location_name,
  pr.full_name as created_user,
  sum(m.quantity_in - m.quantity_out) over (
    partition by m.company_id, m.stock_location_id, m.product_variant_id
    order by m.movement_date, m.created_at, m.id
    rows unbounded preceding
  )::numeric(18, 4) as running_quantity
from public.stock_movements m
left join public.inventory_documents d
  on d.id = m.reference_id and m.reference_type = 'inventory_document'
left join public.purchases pu
  on pu.id = m.reference_id and m.reference_type = 'purchase'
left join public.purchase_returns rt
  on rt.id = m.reference_id and m.reference_type = 'purchase_return'
left join public.sales_invoices si
  on si.id = m.reference_id and m.reference_type = 'sales_invoice'
left join public.sales_returns sr
  on sr.id = m.reference_id and m.reference_type = 'sales_return'
join public.branches br on br.id = m.branch_id
join public.warehouses w on w.id = m.warehouse_id
join public.stock_locations l on l.id = m.stock_location_id
left join public.profiles pr on pr.id = m.created_by
where m.company_id = public.current_user_company_id()
  and public.user_has_branch_access(m.branch_id)
  and public.user_has_permission('inventory.view');

grant select on public.stock_movement_history to authenticated;
revoke all on public.stock_movement_history from anon;

comment on view public.stock_movement_history is
  'Security-definer stock movement projection with explicit tenant, branch, and inventory.view predicates; safe when base purchase/sales table SELECT is revoked.';

-- Enable Supabase Realtime for stock_movements if the publication exists (idempotent).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1
       from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'stock_movements'
     )
  then
    alter publication supabase_realtime add table public.stock_movements;
  end if;
end $$;
