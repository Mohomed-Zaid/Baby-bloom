-- Migration 63: Fix current_stock view permissions & enable realtime on stock_reservations
--
-- Root cause:
--   16_inventory_views.sql defined public.current_stock with (security_invoker = true)
--   while joining public.product_variants. Direct SELECT on public.product_variants was
--   revoked from authenticated to protect cost columns, causing HTTP 403 / 42501
--   ("permission denied for table product_variants") when reading current_stock,
--   branch_stock_summary, company_stock_summary, or low_stock_products.
--
-- Fix:
--   Recreate public.current_stock as a security-definer projection (security_invoker = false)
--   with explicit tenant, branch, and permission predicates while keeping cost masking intact.

create or replace view public.current_stock as
with movement_totals as (
  select
    m.company_id,
    m.branch_id,
    m.warehouse_id,
    m.stock_location_id,
    m.product_id,
    m.product_variant_id,
    sum(m.quantity_in)::numeric(18, 4) as quantity_in,
    sum(m.quantity_out)::numeric(18, 4) as quantity_out,
    sum(m.quantity_in - m.quantity_out)::numeric(18, 4) as quantity_on_hand,
    sum(case when m.quantity_in > 0 then m.total_cost else -m.total_cost end)::numeric(18, 2) as carrying_value
  from public.stock_movements m
  where m.company_id = public.current_user_company_id()
    and public.user_has_branch_access(m.branch_id)
  group by 1, 2, 3, 4, 5, 6
),
reservations as (
  select
    company_id,
    stock_location_id,
    product_variant_id,
    sum(quantity)::numeric(18, 4) as reserved_quantity
  from public.stock_reservations
  where company_id = public.current_user_company_id()
    and status = 'active'
    and (expires_at is null or expires_at > now())
  group by 1, 2, 3
)
select
  x.company_id,
  x.branch_id,
  x.warehouse_id,
  x.stock_location_id,
  x.product_id,
  x.product_variant_id,
  br.name as branch_name,
  w.name as warehouse_name,
  l.name as location_name,
  p.product_code,
  p.name as product_name,
  p.product_status,
  p.category_id,
  c.name as category_name,
  p.brand_id,
  b.name as brand_name,
  p.minimum_stock,
  p.reorder_level,
  p.preferred_vendor_id,
  pv.name as preferred_vendor_name,
  v.variant_name,
  v.sku,
  coalesce(v.barcode, pb.barcode) as barcode,
  v.retail_price,
  v.wholesale_price,
  u.decimal_places,
  x.quantity_in,
  x.quantity_out,
  x.quantity_on_hand,
  coalesce(r.reserved_quantity, 0)::numeric(18, 4) as reserved_quantity,
  (x.quantity_on_hand - coalesce(r.reserved_quantity, 0))::numeric(18, 4) as available_quantity,
  case
    when public.user_has_permission('inventory.view_cost')
      or public.user_has_permission('products.view_cost')
    then case
      when x.quantity_on_hand = 0 then 0
      else round(x.carrying_value / x.quantity_on_hand, 4)
    end
  end as weighted_average_cost,
  case
    when public.user_has_permission('inventory.view_cost')
      or public.user_has_permission('products.view_cost')
    then x.carrying_value
  end as inventory_value,
  case
    when public.user_has_permission('inventory.view_cost')
      or public.user_has_permission('products.view_cost')
    then lm.unit_cost
  end as last_inbound_cost,
  ((x.quantity_on_hand - coalesce(r.reserved_quantity, 0)) <= p.reorder_level) as low_stock
from movement_totals x
join public.products p on p.id = x.product_id
join public.product_variants v on v.id = x.product_variant_id
join public.units u on u.id = p.base_unit_id
join public.branches br on br.id = x.branch_id
join public.warehouses w on w.id = x.warehouse_id
join public.stock_locations l on l.id = x.stock_location_id
left join public.categories c on c.id = p.category_id
left join public.brands b on b.id = p.brand_id
left join public.vendors pv on pv.id = p.preferred_vendor_id
left join lateral (
  select barcode
  from public.product_barcodes z
  where z.product_variant_id = v.id
  order by z.is_primary desc, z.created_at
  limit 1
) pb on true
left join lateral (
  select unit_cost
  from public.stock_movements z
  where z.company_id = x.company_id
    and z.stock_location_id = x.stock_location_id
    and z.product_variant_id = x.product_variant_id
    and z.quantity_in > 0
  order by z.movement_date desc, z.created_at desc, z.id desc
  limit 1
) lm on true
left join reservations r
  on r.company_id = x.company_id
  and r.stock_location_id = x.stock_location_id
  and r.product_variant_id = x.product_variant_id
where x.company_id = public.current_user_company_id()
  and public.user_has_branch_access(x.branch_id)
  and (
    public.user_has_permission('inventory.view')
    or public.user_has_permission('products.view')
    or public.user_has_permission('purchases.view')
    or public.user_has_permission('sales.view')
  );

alter view public.current_stock set (security_invoker = false);

grant select on public.current_stock, public.branch_stock_summary, public.company_stock_summary, public.low_stock_products to authenticated;
revoke all on public.current_stock, public.branch_stock_summary, public.company_stock_summary, public.low_stock_products from anon;

comment on view public.current_stock is
  'Security-definer stock projection with explicit tenant, branch, and permission predicates; safe when product_variants SELECT is revoked.';

-- Enable Supabase Realtime for stock_movements and stock_reservations (idempotent).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'stock_movements'
    ) then
      alter publication supabase_realtime add table public.stock_movements;
    end if;

    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'stock_reservations'
    ) then
      alter publication supabase_realtime add table public.stock_reservations;
    end if;
  end if;
end $$;
