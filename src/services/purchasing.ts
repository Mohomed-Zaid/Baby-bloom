import { requireSupabase } from './client'
import { isBackendOffline } from '../lib/supabase'
import { MOCK_PRODUCTS, MOCK_VENDORS, MOCK_BRANCHES, MOCK_WAREHOUSES, MOCK_LOCATIONS } from './mockData'
import { getStoredProductsList } from './products'
import { getStockBalanceOverrides, saveStockBalanceOverride } from './inventory'
import type { PurchaseActionResult,PurchaseItemRow,PurchasePayment,PurchaseProduct,PurchaseReturnRow,PurchaseReturnItemDetail,ListReturnsOptions,PurchaseRow,ReturnEligibility,SupplierBalance,SupplierStatement } from '../types/purchasing'

type Page<T>={rows:T[];count:number};type RpcResult={data:unknown;error:{message:string}|null}
const rpc=async(name:string,args:Record<string,unknown>):Promise<RpcResult>=>{
  if (isBackendOffline()) return { data: null, error: { message: 'Offline mode' } }
  return (requireSupabase().rpc as unknown as (n:string,a:Record<string,unknown>)=>Promise<RpcResult>)(name,args)
}
const safe=(value:string)=>value.replaceAll(',',' ').replaceAll('%','\\%')
const isUuid = (str: string | null | undefined): boolean =>
  typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str)

export function mapStoredProductToPurchaseProducts(
  stored: ReturnType<typeof getStoredProductsList>,
  overrides: ReturnType<typeof getStockBalanceOverrides>
): PurchaseProduct[] {
  const results: PurchaseProduct[] = []
  for (const sp of stored) {
    if (sp.product_status && sp.product_status.toLowerCase() !== 'active') continue
    const variants = Array.isArray(sp.variants) && sp.variants.length > 0 ? sp.variants : [null]
    for (const v of variants) {
      if (v && v.is_active === false) continue
      const varId = v?.id || `var-${sp.id}`
      const ov = overrides[varId]
      const onHand = ov?.available_quantity !== undefined ? ov.available_quantity : 0
      const unitCost =
        ov?.weighted_average_cost !== undefined
          ? ov.weighted_average_cost
          : Number(v?.purchase_price ?? v?.average_cost ?? 0)
      const retailPrice =
        ov?.retail_price !== undefined ? ov.retail_price : Number(v?.retail_price ?? 0)
      const wholesalePrice = Number(v?.wholesale_price ?? Math.round(retailPrice * 0.88))
      const rawUnit = (v?.attributes as { unit1?: { unit?: string } } | undefined)?.unit1?.unit
      results.push({
        company_id: 'company-babybloom',
        product_variant_id: varId,
        product_id: sp.id,
        product_code: sp.product_code || `PRD-${sp.id}`,
        product_name: sp.name || 'Custom Product',
        variant_name: v?.colour || 'Default',
        sku: v?.sku || sp.product_code || `SKU-${sp.id}`,
        barcode: v?.barcode || null,
        base_unit_id: sp.base_unit_id || 'unit-pcs',
        unit_name: rawUnit || 'PCS',
        preferred_vendor_id: sp.preferred_vendor_id || null,
        preferred_vendor_name: null,
        reorder_level: ov?.reorder_level !== undefined ? ov.reorder_level : Number(sp.reorder_level ?? 0),
        retail_price: retailPrice,
        wholesale_price: wholesalePrice,
        last_purchase_cost: unitCost,
        available_quantity: onHand,
        company_available_quantity: onHand,
      })
    }
  }
  return results
}

export async function listPurchaseProducts(search='', locationId?: string):Promise<PurchaseProduct[]>{
  const trimmed = search.trim()
  const supabase = requireSupabase()
  const s = safe(trimmed)

  let products: PurchaseProduct[] = []

  // 1. Try purchase_product_search view first (only when backend is online & authenticated)
  if (!isBackendOffline()) {
    try {
      let q = supabase.from('purchase_product_search').select('*').order('product_name').limit(500)
      if (trimmed) {
        const { data: pbMatches } = await supabase
          .from('product_barcodes')
          .select('product_variant_id')
          .ilike('barcode', `%${s}%`)
          .limit(50)

        const extraVariantIds = ((pbMatches ?? []) as Array<{ product_variant_id: string }>).map(m => m.product_variant_id)
        let orClause = `product_code.ilike.%${s}%,product_name.ilike.%${s}%,sku.ilike.%${s}%,barcode.ilike.%${s}%`
        if (extraVariantIds.length > 0) {
          orClause += `,product_variant_id.in.(${extraVariantIds.join(',')})`
        }
        q = q.or(orClause)
      }
      const { data, error } = await q
      if (!error && data && data.length > 0) {
        products = data as unknown as PurchaseProduct[]
      } else if (!error && data) {
        products = []
      }
    } catch {
      // view might be missing from schema cache, fall back
    }
  }

  // 2. Fallback to pos_product_search if purchase_product_search didn't yield
  if (products.length === 0 && !isBackendOffline()) {
    try {
      let q2 = supabase.from('pos_product_search').select('*').order('product_name').limit(500)
      if (trimmed) {
        const { data: pbMatches } = await supabase
          .from('product_barcodes')
          .select('product_variant_id')
          .ilike('barcode', `%${s}%`)
          .limit(50)

        const extraVariantIds = ((pbMatches ?? []) as Array<{ product_variant_id: string }>).map(m => m.product_variant_id)
        let orClause = `product_code.ilike.%${s}%,product_name.ilike.%${s}%,sku.ilike.%${s}%,barcode.ilike.%${s}%`
        if (extraVariantIds.length > 0) {
          orClause += `,product_variant_id.in.(${extraVariantIds.join(',')})`
        }
        q2 = q2.or(orClause)
      }
      const { data: posData, error: posErr } = await q2
      if (!posErr && posData && posData.length > 0) {
        products = ((posData as unknown as Array<PurchaseProduct & { selling_price?: number; cost_price?: number; last_cost?: number }>) ?? []).map(p => ({
          company_id: p.company_id || '',
          product_variant_id: p.product_variant_id,
          product_id: p.product_id,
          product_code: p.product_code,
          product_name: p.product_name,
          variant_name: p.variant_name,
          sku: p.sku,
          barcode: p.barcode,
          base_unit_id: p.base_unit_id,
          unit_name: p.unit_name || 'PCS',
          preferred_vendor_id: null,
          preferred_vendor_name: null,
          reorder_level: 0,
          retail_price: Number(p.retail_price ?? 0),
          wholesale_price: Number(p.wholesale_price ?? 0),
          last_purchase_cost: Number(p.last_cost ?? 0),
          available_quantity: Number(p.available_quantity ?? 0),
          company_available_quantity: Number(p.available_quantity ?? 0),
        })) as unknown as PurchaseProduct[]
      }
    } catch {
      // continue to fallback 3
    }
  }

  // 3. Always supplement from direct product_variants query so newly added products
  //    (including any without a matching units join in purchase_product_search) are never dropped
  if (!isBackendOffline()) {
    try {
      const q3 = supabase
        .from('product_variants')
        .select(`
          id,
          sku,
          barcode,
          variant_name,
          retail_price,
          wholesale_price,
          purchase_price,
          average_cost,
          is_active,
          products:products (
            id,
            product_code,
            name,
            base_unit_id,
            product_status,
            preferred_vendor_id,
            reorder_level,
            deleted_at
          )
        `)
        .is('deleted_at', null)
        .eq('is_active', true)
        .order('created_at', { ascending: false })
        .limit(500)

      const { data: pvData, error: pvErr } = await q3
      if (!pvErr && Array.isArray(pvData) && pvData.length > 0) {
        const existingVariantIds = new Set(products.map(p => p.product_variant_id))
        const existingByVariant = new Map(products.map(p => [p.product_variant_id, p]))
        const extraRows: PurchaseProduct[] = []

        for (const r of pvData as unknown as Array<{
          id: string
          variant_name?: string
          sku?: string
          barcode?: string | null
          retail_price?: number | null
          wholesale_price?: number | null
          purchase_price?: number | null
          average_cost?: number | null
          products?: {
            id?: string
            product_code?: string
            name?: string
            base_unit_id?: string
            preferred_vendor_id?: string | null
            reorder_level?: number | null
            product_status?: string | null
            deleted_at?: string | null
          } | null
        }>) {
          const prod = r.products
          if (!prod || prod.deleted_at || (prod.product_status && prod.product_status !== 'active')) {
            continue
          }
          // Backfill last_purchase_cost if purchase_product_search returned null (no prior GRN yet)
          const existing = existingByVariant.get(r.id)
          if (existing) {
            if ((!existing.last_purchase_cost || existing.last_purchase_cost <= 0) && Number(r.purchase_price || r.average_cost || 0) > 0) {
              existing.last_purchase_cost = Number(r.purchase_price || r.average_cost || 0)
            }
            if (!existing.barcode && r.barcode) {
              existing.barcode = r.barcode
            }
            continue
          }
          if (existingVariantIds.has(r.id)) continue
          existingVariantIds.add(r.id)
          extraRows.push({
            company_id: '',
            product_variant_id: r.id,
            product_id: prod.id || '',
            product_code: prod.product_code || '-',
            product_name: prod.name || 'Unnamed',
            variant_name: r.variant_name || 'Default',
            sku: r.sku || '-',
            barcode: r.barcode || null,
            base_unit_id: prod.base_unit_id || '',
            unit_name: 'PCS',
            preferred_vendor_id: prod.preferred_vendor_id || null,
            preferred_vendor_name: null,
            reorder_level: Number(prod.reorder_level ?? 0),
            retail_price: Number(r.retail_price ?? 0),
            wholesale_price: Number(r.wholesale_price ?? 0),
            last_purchase_cost: Number(r.purchase_price ?? r.average_cost ?? 0),
            available_quantity: 0,
            company_available_quantity: 0,
          })
        }

        if (extraRows.length > 0) {
          products = [...extraRows, ...products]
        }
      }
    } catch {
      // ignore fallback errors cleanly
    }
  }

  // 4. Enrich DB products with barcodes from product_barcodes table (primary + secondary barcodes)
  if (products.length > 0 && !isBackendOffline()) {
    try {
      const varIds = products.map(p => p.product_variant_id).filter(isUuid)
      if (varIds.length > 0) {
        const { data: bcRows } = await supabase
          .from('product_barcodes')
          .select('product_variant_id, barcode, is_primary, created_at')
          .in('product_variant_id', varIds)
          .order('is_primary', { ascending: false })
          .order('created_at', { ascending: false })

        if (Array.isArray(bcRows) && bcRows.length > 0) {
          const barcodesByVariant = new Map<string, string[]>()
          for (const br of bcRows as Array<{ product_variant_id?: string; barcode?: string | null }>) {
            const vid = br.product_variant_id
            const bc = (br.barcode || '').trim()
            if (!vid || !bc) continue
            const list = barcodesByVariant.get(vid) || []
            if (!list.includes(bc)) list.push(bc)
            barcodesByVariant.set(vid, list)
          }

          products = products.map((p) => {
            const linked = barcodesByVariant.get(p.product_variant_id)
            if (!linked || linked.length === 0) return p
            const primary = p.barcode || linked[0] || null
            const extras = linked.filter((b) => b !== primary)
            return {
              ...p,
              barcode: primary,
              extra_barcodes: extras.length > 0 ? extras : undefined,
            }
          })
        }
      }
    } catch {
      // non-fatal barcode enrichment
    }
  }

  // 5. Always merge locally created / unsynced products from ProductsPage (bb_products_list)
  const overrides = getStockBalanceOverrides()
  const storedLocalProducts = mapStoredProductToPurchaseProducts(getStoredProductsList(), overrides)

  if (products.length > 0) {
    const existingProductIds = new Set(products.map(p => p.product_id))
    const existingVariantIds = new Set(products.map(p => p.product_variant_id))
    const existingSkus = new Set(products.map(p => (p.sku || '').toLowerCase()).filter(Boolean))

    // Only prepend custom/newly created local products that are not already in the DB result set
    const unsyncedLocal = storedLocalProducts.filter(
      (lp) =>
        lp.product_id.startsWith('prod-') &&
        !existingProductIds.has(lp.product_id) &&
        !existingVariantIds.has(lp.product_variant_id) &&
        !existingSkus.has((lp.sku || '').toLowerCase())
    )
    if (unsyncedLocal.length > 0) {
      products = [...unsyncedLocal, ...products]
    }
  } else if (Array.isArray(MOCK_PRODUCTS) && MOCK_PRODUCTS.length > 0) {
    // Offline or empty database fallback
    const baseProducts: PurchaseProduct[] = MOCK_PRODUCTS.map((p) => {
      const ov = overrides[p.id]
      const onHand = ov?.available_quantity !== undefined ? ov.available_quantity : Number(p.available_quantity ?? 25)
      const unitCost = ov?.weighted_average_cost !== undefined ? ov.weighted_average_cost : Number(p.cost_price ?? (p.retail_price ? p.retail_price * 0.72 : 1000))
      const retailPrice = ov?.retail_price !== undefined ? ov.retail_price : Number(p.retail_price ?? 1500)
      return {
        company_id: 'company-babybloom',
        product_variant_id: p.id,
        product_id: p.product_id || p.id,
        product_code: p.sku ? p.sku.split('-').slice(0, 2).join('-') : p.id,
        product_name: p.product_name || (p as { name?: string }).name || 'Product Item',
        variant_name: p.variant_name || 'Standard Pack',
        sku: p.sku || `SKU-${p.id}`,
        barcode: p.barcode || null,
        base_unit_id: 'unit-pcs',
        unit_name: 'Pcs',
        preferred_vendor_id: 'vend-softlogic',
        preferred_vendor_name: 'Softlogic Baby Essentials Ltd',
        reorder_level: ov?.reorder_level !== undefined ? ov.reorder_level : 10,
        retail_price: retailPrice,
        wholesale_price: Math.round(retailPrice * 0.88),
        last_purchase_cost: unitCost,
        available_quantity: onHand,
        company_available_quantity: onHand,
      }
    })

    const dedupedLocal = storedLocalProducts.filter(
      (lp) => !baseProducts.some((bp) => bp.product_id === lp.product_id || bp.sku === lp.sku)
    )
    products = [...dedupedLocal, ...baseProducts]
  }

  // Apply search filter across all merged rows (DB + product_barcodes + local)
  if (trimmed) {
    const qLower = trimmed.toLowerCase()
    products = products.filter(p =>
      (p.product_name || '').toLowerCase().includes(qLower) ||
      (p.variant_name || '').toLowerCase().includes(qLower) ||
      (p.product_code || '').toLowerCase().includes(qLower) ||
      (p.sku || '').toLowerCase().includes(qLower) ||
      (p.barcode && p.barcode.toLowerCase().includes(qLower)) ||
      (Array.isArray(p.extra_barcodes) && p.extra_barcodes.some(bc => bc.toLowerCase().includes(qLower)))
    )
  }

  // If locationId provided, query location-specific stock from current_stock
  if (locationId && products.length > 0 && !isBackendOffline()) {
    try {
      const variantIds = products.map(p => p.product_variant_id)
      const { data: stockData } = await supabase
        .from('current_stock')
        .select('product_variant_id, available_quantity')
        .eq('stock_location_id', locationId)
        .in('product_variant_id', variantIds)

      const stockMap = new Map(((stockData ?? []) as Array<{ product_variant_id: string; available_quantity: number }>).map(s => [s.product_variant_id, Number(s.available_quantity ?? 0)]))
      return products.map(p => ({
        ...p,
        company_available_quantity: Number(p.available_quantity ?? p.company_available_quantity ?? 0),
        available_quantity: stockMap.get(p.product_variant_id) ?? 0,
      }))
    } catch {
      // fall back to unmodified products
    }
  }

  return products.map(p => ({
    ...p,
    company_available_quantity: Number(p.available_quantity ?? p.company_available_quantity ?? 0),
    available_quantity: Number(p.available_quantity ?? 0),
  }))
}

// In-memory mock purchases dataset for rich UI Demo Mode
export const MOCK_PURCHASES_DATA: Array<{
  header: PurchaseRow
  items: PurchaseItemRow[]
  payments: PurchasePayment[]
}> = [
  {
    header: {
      id: 'pur-101',
      company_id: 'company-babybloom',
      branch_id: 'branch-colombo',
      warehouse_id: 'wh-colombo-main',
      stock_location_id: 'loc-floor-col',
      purchase_number: 'PO-2026-0048',
      vendor_invoice_number: 'INV-SL-8921',
      vendor_id: 'vend-softlogic',
      purchase_date: new Date(Date.now() - 2 * 86400 * 1000).toISOString().split('T')[0] ?? '',
      due_date: new Date(Date.now() + 28 * 86400 * 1000).toISOString().split('T')[0] ?? '',
      purchase_type: 'credit',
      status: 'posted',
      subtotal: 245000,
      item_discount_total: 0,
      bill_discount_type: 'none',
      bill_discount_value: 0,
      bill_discount_amount: 0,
      tax_total: 0,
      shipping_cost: 0,
      other_cost: 0,
      grand_total: 245000,
      paid_amount: 0,
      balance_amount: 245000,
      payment_status: 'unpaid',
      returned_amount: 0,
      notes: 'Consignment shipment of feeding accessories and travel strollers.',
      internal_reference: 'REQ-COL-091',
      reversal_of_id: null,
      created_at: new Date(Date.now() - 2 * 86400 * 1000).toISOString(),
      posted_at: new Date(Date.now() - 2 * 86400 * 1000).toISOString(),
      vendor_code: 'VEND-001',
      vendor_name: 'Softlogic Baby Essentials Ltd',
      branch_name: 'Main Flagship Store - Colombo 03',
      warehouse_name: 'Colombo Central Warehouse',
      location_name: 'Ground Floor Racks A & B',
      created_user: 'Zaid (System Administrator)',
    },
    items: [
      {
        id: 'pi-101-1',
        purchase_id: 'pur-101',
        product_variant_id: 'pv-001',
        unit_id: 'unit-pcs',
        quantity: 50,
        free_quantity: 5,
        unit_cost: 2400,
        discount_type: 'none',
        discount_value: 0,
        discount_amount: 0,
        tax_rate: 0,
        tax_amount: 0,
        line_subtotal: 120000,
        line_total: 120000,
        allocated_bill_discount: 0,
        allocated_extra_cost: 0,
        final_unit_cost: 2181.82,
        batch_reference: 'AVT-BTL-2026-B1',
        manufacture_date: '2026-01-15',
        expiry_date: '2029-01-15',
        warranty_days: 365,
        remarks: 'Batch inspected - seals intact',
        product_code: 'AVT-BTL',
        product_name: 'Philips Avent Natural Baby Bottle 260ml',
        variant_name: 'Single Pack / Clear Glass',
        sku: 'AVT-BTL-260-GLS',
        barcode: '88510001',
        unit_name: 'Pieces',
        unit_symbol: 'Pcs',
      },
      {
        id: 'pi-101-2',
        purchase_id: 'pur-101',
        product_variant_id: 'pv-005',
        unit_id: 'unit-pcs',
        quantity: 2,
        free_quantity: 0,
        unit_cost: 62500,
        discount_type: 'none',
        discount_value: 0,
        discount_amount: 0,
        tax_rate: 0,
        tax_amount: 0,
        line_subtotal: 125000,
        line_total: 125000,
        allocated_bill_discount: 0,
        allocated_extra_cost: 0,
        final_unit_cost: 62500,
        batch_reference: 'CHI-TRV-2026-A',
        manufacture_date: '2025-11-20',
        expiry_date: null,
        warranty_days: 730,
        remarks: 'Titanium Black Edition',
        product_code: 'CHI-STR',
        product_name: 'Chicco Bravo Trio Travel System Stroller',
        variant_name: 'Black Titanium Edition with Infant Car Seat',
        sku: 'CHI-STR-TRV-BLK',
        barcode: '88510005',
        unit_name: 'Pieces',
        unit_symbol: 'Pcs',
      },
    ],
    payments: [],
  },
  {
    header: {
      id: 'pur-102',
      company_id: 'company-babybloom',
      branch_id: 'branch-colombo',
      warehouse_id: 'wh-colombo-main',
      stock_location_id: 'loc-floor-col',
      purchase_number: 'PO-2026-0047',
      vendor_invoice_number: 'KC-SL-4412',
      vendor_id: 'vend-kidscorner',
      purchase_date: new Date(Date.now() - 5 * 86400 * 1000).toISOString().split('T')[0] ?? '',
      due_date: new Date(Date.now() + 15 * 86400 * 1000).toISOString().split('T')[0] ?? '',
      purchase_type: 'mixed',
      status: 'posted',
      subtotal: 380000,
      item_discount_total: 0,
      bill_discount_type: 'none',
      bill_discount_value: 0,
      bill_discount_amount: 0,
      tax_total: 0,
      shipping_cost: 0,
      other_cost: 0,
      grand_total: 380000,
      paid_amount: 268000,
      balance_amount: 112000,
      payment_status: 'partial',
      returned_amount: 0,
      notes: 'Pampers diaper boxes and Dr Browns bottles replenishment.',
      internal_reference: 'REQ-COL-088',
      reversal_of_id: null,
      created_at: new Date(Date.now() - 5 * 86400 * 1000).toISOString(),
      posted_at: new Date(Date.now() - 5 * 86400 * 1000).toISOString(),
      vendor_code: 'VEND-002',
      vendor_name: 'Kids Corner Imports Sri Lanka',
      branch_name: 'Main Flagship Store - Colombo 03',
      warehouse_name: 'Colombo Central Warehouse',
      location_name: 'Ground Floor Racks A & B',
      created_user: 'Zaid (System Administrator)',
    },
    items: [
      {
        id: 'pi-102-1',
        purchase_id: 'pur-102',
        product_variant_id: 'pv-004',
        unit_id: 'unit-box',
        quantity: 50,
        free_quantity: 2,
        unit_cost: 5200,
        discount_type: 'none',
        discount_value: 0,
        discount_amount: 0,
        tax_rate: 0,
        tax_amount: 0,
        line_subtotal: 260000,
        line_total: 260000,
        allocated_bill_discount: 0,
        allocated_extra_cost: 0,
        final_unit_cost: 5000,
        batch_reference: 'PAM-2026-X1',
        manufacture_date: '2026-02-01',
        expiry_date: '2028-02-01',
        warranty_days: null,
        remarks: 'Jumbo Box / 56 Diapers',
        product_code: 'PAM-PNT',
        product_name: 'Pampers Premium Care Pants Size 3',
        variant_name: 'Jumbo Box / 56 Diapers',
        sku: 'PAM-PNT-SZ3-56',
        barcode: '88510004',
        unit_name: 'Boxes',
        unit_symbol: 'Box',
      },
      {
        id: 'pi-102-2',
        purchase_id: 'pur-102',
        product_variant_id: 'pv-002',
        unit_id: 'unit-pcs',
        quantity: 40,
        free_quantity: 4,
        unit_cost: 3000,
        discount_type: 'none',
        discount_value: 0,
        discount_amount: 0,
        tax_rate: 0,
        tax_amount: 0,
        line_subtotal: 120000,
        line_total: 120000,
        allocated_bill_discount: 0,
        allocated_extra_cost: 0,
        final_unit_cost: 2727.27,
        batch_reference: 'DRB-2026-03',
        manufacture_date: '2026-01-10',
        expiry_date: '2029-01-10',
        warranty_days: 180,
        remarks: 'Anti-colic vent system',
        product_code: 'DRB-BTL',
        product_name: "Dr. Brown's Options+ Anti-Colic Bottle 270ml",
        variant_name: 'Pack of 2 / Pink Edition',
        sku: 'DRB-BTL-270-PNK',
        barcode: '88510002',
        unit_name: 'Pieces',
        unit_symbol: 'Pcs',
      },
    ],
    payments: [
      {
        id: 'pay-102-1',
        purchase_id: 'pur-102',
        vendor_id: 'vend-kidscorner',
        payment_number: 'SP-2026-0008',
        payment_date: new Date(Date.now() - 4 * 86400 * 1000).toISOString().split('T')[0] ?? '',
        payment_method: 'bank',
        amount: 268000,
        bank_account_id: 'bank-comb-main',
        cheque_id: null,
        reference_number: 'TXN-COMBANK-98102',
        notes: 'Advance transfer 70%',
        status: 'posted',
        clearing_status: 'cleared',
        vendor_code: 'VEND-002',
        vendor_name: 'Kids Corner Imports Sri Lanka',
        branch_name: 'Main Flagship Store - Colombo 03',
        purchase_number: 'PO-2026-0047',
        bank_account_name: 'Commercial Bank Operating A/C',
      },
    ],
  },
  {
    header: {
      id: 'pur-103',
      company_id: 'company-babybloom',
      branch_id: 'branch-kandy',
      warehouse_id: 'wh-kandy-store',
      stock_location_id: 'loc-floor-col',
      purchase_number: 'PO-2026-0046',
      vendor_invoice_number: 'SIN-2026-092',
      vendor_id: 'vend-singer',
      purchase_date: new Date(Date.now() - 8 * 86400 * 1000).toISOString().split('T')[0] ?? '',
      due_date: new Date(Date.now() + 12 * 86400 * 1000).toISOString().split('T')[0] ?? '',
      purchase_type: 'credit',
      status: 'posted',
      subtotal: 157000,
      item_discount_total: 0,
      bill_discount_type: 'none',
      bill_discount_value: 0,
      bill_discount_amount: 0,
      tax_total: 0,
      shipping_cost: 0,
      other_cost: 0,
      grand_total: 157000,
      paid_amount: 78500,
      balance_amount: 78500,
      payment_status: 'partial',
      returned_amount: 0,
      notes: 'Baby gym mats and bamboo swaddles shipment for Kandy outlet.',
      internal_reference: 'REQ-KDY-014',
      reversal_of_id: null,
      created_at: new Date(Date.now() - 8 * 86400 * 1000).toISOString(),
      posted_at: new Date(Date.now() - 8 * 86400 * 1000).toISOString(),
      vendor_code: 'VEND-003',
      vendor_name: 'Singer Sri Lanka Baby Care Dept',
      branch_name: 'Kandy City Centre Branch',
      warehouse_name: 'Kandy Retail Storage',
      location_name: 'Main Storage Shelf',
      created_user: 'Zaid (System Administrator)',
    },
    items: [
      {
        id: 'pi-103-1',
        purchase_id: 'pur-103',
        product_variant_id: 'pv-006',
        unit_id: 'unit-pcs',
        quantity: 15,
        free_quantity: 1,
        unit_cost: 9800,
        discount_type: 'none',
        discount_value: 0,
        discount_amount: 0,
        tax_rate: 0,
        tax_amount: 0,
        line_subtotal: 147000,
        line_total: 147000,
        allocated_bill_discount: 0,
        allocated_extra_cost: 0,
        final_unit_cost: 9187.5,
        batch_reference: 'FP-GYM-2026',
        manufacture_date: '2025-10-01',
        expiry_date: null,
        warranty_days: 365,
        remarks: 'Deluxe Multi-Color Activity Mat',
        product_code: 'FP-GYM',
        product_name: 'Fisher-Price Kick & Play Piano Gym',
        variant_name: 'Deluxe Multi-Color Activity Mat',
        sku: 'FP-GYM-KCK-DLX',
        barcode: '88510006',
        unit_name: 'Pieces',
        unit_symbol: 'Pcs',
      },
      {
        id: 'pi-103-2',
        purchase_id: 'pur-103',
        product_variant_id: 'pv-008',
        unit_id: 'unit-pcs',
        quantity: 5,
        free_quantity: 0,
        unit_cost: 2000,
        discount_type: 'none',
        discount_value: 0,
        discount_amount: 0,
        tax_rate: 0,
        tax_amount: 0,
        line_subtotal: 10000,
        line_total: 10000,
        allocated_bill_discount: 0,
        allocated_extra_cost: 0,
        final_unit_cost: 2000,
        batch_reference: 'BB-SWD-2026',
        manufacture_date: '2026-01-01',
        expiry_date: null,
        warranty_days: null,
        remarks: 'Pack of 2 / Cloud White',
        product_code: 'BB-SWD',
        product_name: 'Baby-Bloom Thermal Bamboo Swaddle Wrap',
        variant_name: 'Pack of 2 / Cloud White',
        sku: 'BB-SWD-BAM-02',
        barcode: '88510008',
        unit_name: 'Pieces',
        unit_symbol: 'Pcs',
      },
    ],
    payments: [
      {
        id: 'pay-103-1',
        purchase_id: 'pur-103',
        vendor_id: 'vend-singer',
        payment_number: 'SP-2026-0007',
        payment_date: new Date(Date.now() - 7 * 86400 * 1000).toISOString().split('T')[0] ?? '',
        payment_method: 'cheque',
        amount: 78500,
        bank_account_id: 'bank-comb-main',
        cheque_id: 'chq-89102',
        reference_number: 'CHQ-COMB-771923',
        notes: '50% settlement cheque',
        status: 'posted',
        clearing_status: 'cleared',
        vendor_code: 'VEND-003',
        vendor_name: 'Singer Sri Lanka Baby Care Dept',
        branch_name: 'Kandy City Centre Branch',
        purchase_number: 'PO-2026-0046',
        bank_account_name: 'Commercial Bank Operating A/C',
      },
    ],
  },
  {
    header: {
      id: 'pur-104',
      company_id: 'company-babybloom',
      branch_id: 'branch-colombo',
      warehouse_id: 'wh-colombo-main',
      stock_location_id: 'loc-floor-col',
      purchase_number: 'PO-2026-0045',
      vendor_invoice_number: 'CPN-8812',
      vendor_id: 'vend-colomboplastic',
      purchase_date: new Date(Date.now() - 12 * 86400 * 1000).toISOString().split('T')[0] ?? '',
      due_date: new Date(Date.now() - 2 * 86400 * 1000).toISOString().split('T')[0] ?? '',
      purchase_type: 'cash',
      status: 'posted',
      subtotal: 95000,
      item_discount_total: 0,
      bill_discount_type: 'none',
      bill_discount_value: 0,
      bill_discount_amount: 0,
      tax_total: 0,
      shipping_cost: 0,
      other_cost: 0,
      grand_total: 95000,
      paid_amount: 95000,
      balance_amount: 0,
      payment_status: 'paid',
      returned_amount: 0,
      notes: 'Direct cash purchase of solid pine convertible cribs.',
      internal_reference: 'REQ-COL-079',
      reversal_of_id: null,
      created_at: new Date(Date.now() - 12 * 86400 * 1000).toISOString(),
      posted_at: new Date(Date.now() - 12 * 86400 * 1000).toISOString(),
      vendor_code: 'VEND-004',
      vendor_name: 'Colombo Plastic & Nursery Goods',
      branch_name: 'Main Flagship Store - Colombo 03',
      warehouse_name: 'Colombo Central Warehouse',
      location_name: 'Ground Floor Racks A & B',
      created_user: 'Zaid (System Administrator)',
    },
    items: [
      {
        id: 'pi-104-1',
        purchase_id: 'pur-104',
        product_variant_id: 'pv-007',
        unit_id: 'unit-pcs',
        quantity: 2,
        free_quantity: 0,
        unit_cost: 46000,
        discount_type: 'none',
        discount_value: 0,
        discount_amount: 0,
        tax_rate: 0,
        tax_amount: 0,
        line_subtotal: 92000,
        line_total: 92000,
        allocated_bill_discount: 0,
        allocated_extra_cost: 0,
        final_unit_cost: 46000,
        batch_reference: 'MC-CRB-2026',
        manufacture_date: '2025-12-01',
        expiry_date: null,
        warranty_days: 1095,
        remarks: 'Natural Oak / Teething Rails',
        product_code: 'MC-CRB',
        product_name: 'Mothercare Solid Pine Wood Convertible Crib',
        variant_name: 'Natural Oak / With Teething Rails',
        sku: 'MC-CRB-OAK-STD',
        barcode: '88510007',
        unit_name: 'Pieces',
        unit_symbol: 'Pcs',
      },
      {
        id: 'pi-104-2',
        purchase_id: 'pur-104',
        product_variant_id: 'pv-003',
        unit_id: 'unit-pcs',
        quantity: 2,
        free_quantity: 0,
        unit_cost: 1500,
        discount_type: 'none',
        discount_value: 0,
        discount_amount: 0,
        tax_rate: 0,
        tax_amount: 0,
        line_subtotal: 3000,
        line_total: 3000,
        allocated_bill_discount: 0,
        allocated_extra_cost: 0,
        final_unit_cost: 1500,
        batch_reference: 'DRB-PAC-2026',
        manufacture_date: '2026-01-01',
        expiry_date: '2029-01-01',
        warranty_days: null,
        remarks: 'Sample units',
        product_code: 'DRB-PAC',
        product_name: "Dr. Brown's Advantage Pacifier Stage 1",
        variant_name: 'Pack of 2 / Pastel Blue',
        sku: 'DRB-PAC-S1-BLU',
        barcode: '88510003',
        unit_name: 'Pieces',
        unit_symbol: 'Pcs',
      },
    ],
    payments: [
      {
        id: 'pay-104-1',
        purchase_id: 'pur-104',
        vendor_id: 'vend-colomboplastic',
        payment_number: 'SP-2026-0005',
        payment_date: new Date(Date.now() - 12 * 86400 * 1000).toISOString().split('T')[0] ?? '',
        payment_method: 'cash',
        amount: 95000,
        bank_account_id: null,
        cheque_id: null,
        reference_number: 'CASH-REC-019',
        notes: 'Full payment on delivery',
        status: 'posted',
        clearing_status: 'cleared',
        vendor_code: 'VEND-004',
        vendor_name: 'Colombo Plastic & Nursery Goods',
        branch_name: 'Main Flagship Store - Colombo 03',
        purchase_number: 'PO-2026-0045',
        bank_account_name: null,
      },
    ],
  },
  {
    header: {
      id: 'pur-105',
      company_id: 'company-babybloom',
      branch_id: 'branch-colombo',
      warehouse_id: 'wh-colombo-main',
      stock_location_id: 'loc-floor-col',
      purchase_number: 'PO-2026-0049',
      vendor_invoice_number: 'INV-SL-9011',
      vendor_id: 'vend-softlogic',
      purchase_date: new Date(Date.now() - 1 * 86400 * 1000).toISOString().split('T')[0] ?? '',
      due_date: new Date(Date.now() + 29 * 86400 * 1000).toISOString().split('T')[0] ?? '',
      purchase_type: 'credit',
      status: 'submitted',
      subtotal: 182500,
      item_discount_total: 0,
      bill_discount_type: 'none',
      bill_discount_value: 0,
      bill_discount_amount: 0,
      tax_total: 0,
      shipping_cost: 0,
      other_cost: 0,
      grand_total: 182500,
      paid_amount: 0,
      balance_amount: 182500,
      payment_status: 'unpaid',
      returned_amount: 0,
      notes: 'Pending manager verification and physical barcoding inspection.',
      internal_reference: 'REQ-COL-094',
      reversal_of_id: null,
      created_at: new Date(Date.now() - 1 * 86400 * 1000).toISOString(),
      posted_at: null,
      vendor_code: 'VEND-001',
      vendor_name: 'Softlogic Baby Essentials Ltd',
      branch_name: 'Main Flagship Store - Colombo 03',
      warehouse_name: 'Colombo Central Warehouse',
      location_name: 'Ground Floor Racks A & B',
      created_user: 'Zaid (System Administrator)',
    },
    items: [
      {
        id: 'pi-105-1',
        purchase_id: 'pur-105',
        product_variant_id: 'pv-001',
        unit_id: 'unit-pcs',
        quantity: 50,
        free_quantity: 5,
        unit_cost: 2200,
        discount_type: 'none',
        discount_value: 0,
        discount_amount: 0,
        tax_rate: 0,
        tax_amount: 0,
        line_subtotal: 110000,
        line_total: 110000,
        allocated_bill_discount: 0,
        allocated_extra_cost: 0,
        final_unit_cost: 2000,
        batch_reference: 'AVT-BTL-2026-C1',
        manufacture_date: '2026-02-01',
        expiry_date: '2029-02-01',
        warranty_days: 365,
        remarks: 'Promotional bundle discount applied',
        product_code: 'AVT-BTL',
        product_name: 'Philips Avent Natural Baby Bottle 260ml',
        variant_name: 'Single Pack / Clear Glass',
        sku: 'AVT-BTL-260-GLS',
        barcode: '88510001',
        unit_name: 'Pieces',
        unit_symbol: 'Pcs',
      },
      {
        id: 'pi-105-2',
        purchase_id: 'pur-105',
        product_variant_id: 'pv-005',
        unit_id: 'unit-pcs',
        quantity: 1,
        free_quantity: 0,
        unit_cost: 72500,
        discount_type: 'none',
        discount_value: 0,
        discount_amount: 0,
        tax_rate: 0,
        tax_amount: 0,
        line_subtotal: 72500,
        line_total: 72500,
        allocated_bill_discount: 0,
        allocated_extra_cost: 0,
        final_unit_cost: 72500,
        batch_reference: 'CHI-TRV-2026-B',
        manufacture_date: '2026-01-10',
        expiry_date: null,
        warranty_days: 730,
        remarks: 'Display demo model replacement',
        product_code: 'CHI-STR',
        product_name: 'Chicco Bravo Trio Travel System Stroller',
        variant_name: 'Black Titanium Edition with Infant Car Seat',
        sku: 'CHI-STR-TRV-BLK',
        barcode: '88510005',
        unit_name: 'Pieces',
        unit_symbol: 'Pcs',
      },
    ],
    payments: [],
  },
  {
    header: {
      id: 'pur-106',
      company_id: 'company-babybloom',
      branch_id: 'branch-galle',
      warehouse_id: 'wh-colombo-main',
      stock_location_id: 'loc-floor-col',
      purchase_number: 'PO-2026-0050',
      vendor_invoice_number: 'KC-SL-4500',
      vendor_id: 'vend-kidscorner',
      purchase_date: new Date().toISOString().split('T')[0] ?? '',
      due_date: new Date(Date.now() + 14 * 86400 * 1000).toISOString().split('T')[0] ?? '',
      purchase_type: 'credit',
      status: 'draft',
      subtotal: 64000,
      item_discount_total: 0,
      bill_discount_type: 'none',
      bill_discount_value: 0,
      bill_discount_amount: 0,
      tax_total: 0,
      shipping_cost: 0,
      other_cost: 0,
      grand_total: 64000,
      paid_amount: 0,
      balance_amount: 64000,
      payment_status: 'unpaid',
      returned_amount: 0,
      notes: 'New purchase draft prepared by warehouse clerk.',
      internal_reference: 'REQ-GAL-005',
      reversal_of_id: null,
      created_at: new Date().toISOString(),
      posted_at: null,
      vendor_code: 'VEND-002',
      vendor_name: 'Kids Corner Imports Sri Lanka',
      branch_name: 'Galle Fort Outlet',
      warehouse_name: 'Galle Storage Floor',
      location_name: 'Bay 01 Storage',
      created_user: 'Zaid (System Administrator)',
    },
    items: [
      {
        id: 'pi-106-1',
        purchase_id: 'pur-106',
        product_variant_id: 'pv-008',
        unit_id: 'unit-pcs',
        quantity: 20,
        free_quantity: 2,
        unit_cost: 2900,
        discount_type: 'none',
        discount_value: 0,
        discount_amount: 0,
        tax_rate: 0,
        tax_amount: 0,
        line_subtotal: 58000,
        line_total: 58000,
        allocated_bill_discount: 0,
        allocated_extra_cost: 0,
        final_unit_cost: 2636.36,
        batch_reference: 'BB-SWD-2026-02',
        manufacture_date: '2026-02-01',
        expiry_date: null,
        warranty_days: null,
        remarks: 'Bamboo Swaddles cloud white',
        product_code: 'BB-SWD',
        product_name: 'Baby-Bloom Thermal Bamboo Swaddle Wrap',
        variant_name: 'Pack of 2 / Cloud White',
        sku: 'BB-SWD-BAM-02',
        barcode: '88510008',
        unit_name: 'Pieces',
        unit_symbol: 'Pcs',
      },
      {
        id: 'pi-106-2',
        purchase_id: 'pur-106',
        product_variant_id: 'pv-003',
        unit_id: 'unit-pcs',
        quantity: 4,
        free_quantity: 0,
        unit_cost: 1500,
        discount_type: 'none',
        discount_value: 0,
        discount_amount: 0,
        tax_rate: 0,
        tax_amount: 0,
        line_subtotal: 6000,
        line_total: 6000,
        allocated_bill_discount: 0,
        allocated_extra_cost: 0,
        final_unit_cost: 1500,
        batch_reference: 'DRB-PAC-2026-B',
        manufacture_date: '2026-01-15',
        expiry_date: '2029-01-15',
        warranty_days: null,
        remarks: 'Pacifiers Stage 1 blue',
        product_code: 'DRB-PAC',
        product_name: "Dr. Brown's Advantage Pacifier Stage 1",
        variant_name: 'Pack of 2 / Pastel Blue',
        sku: 'DRB-PAC-S1-BLU',
        barcode: '88510003',
        unit_name: 'Pieces',
        unit_symbol: 'Pcs',
      },
    ],
    payments: [],
  },
]

const CUSTOM_PURCHASES_KEY = 'bb_custom_purchases_v1'

function loadPersistedPurchases(): Array<{
  header: PurchaseRow
  items: PurchaseItemRow[]
  payments: PurchasePayment[]
}> {
  try {
    const raw = localStorage.getItem(CUSTOM_PURCHASES_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function savePersistedPurchases(list: Array<{
  header: PurchaseRow
  items: PurchaseItemRow[]
  payments: PurchasePayment[]
}>) {
  try {
    localStorage.setItem(CUSTOM_PURCHASES_KEY, JSON.stringify(list))
  } catch (err) {
    console.warn('Could not save persisted purchases to localStorage:', err)
  }
}

export function getAllLocalPurchases(): Array<{
  header: PurchaseRow
  items: PurchaseItemRow[]
  payments: PurchasePayment[]
}> {
  const persisted = loadPersistedPurchases()
  const persistedIds = new Set(persisted.map(p => p.header.id))
  const defaults = MOCK_PURCHASES_DATA.filter(p => !persistedIds.has(p.header.id))
  return [...persisted, ...defaults]
}

export async function createPurchaseDraft(header:Record<string,unknown>,items:Record<string,unknown>[],payments:Record<string,unknown>[]){
  if (!isBackendOffline()) {
    let normalizedItems = items
    if (items.some((item) => !isUuid(item.unit_id as string | undefined))) {
      const sb = requireSupabase()
      let { data: unitRow } = await sb
        .from('units')
        .select('id')
        .eq('is_active', true)
        .limit(1)
        .maybeSingle()
      if (!unitRow) {
        const fallbackUnit = await sb.from('units').select('id').limit(1).maybeSingle()
        unitRow = fallbackUnit.data
      }
      const fallbackUnitId = (unitRow as { id?: string } | null)?.id
      if (fallbackUnitId) {
        normalizedItems = items.map((item) =>
          isUuid(item.unit_id as string | undefined) ? item : { ...item, unit_id: fallbackUnitId }
        )
      }
    }
    const { data, error } = await rpc('create_purchase_draft', {
      p_header: header,
      p_items: normalizedItems,
      p_payments: payments,
    })
    if (error || !data) {
      console.error('create_purchase_draft RPC failed:', error)
      throw new Error(error?.message || 'Failed to create purchase draft in database')
    }
    return data as PurchaseActionResult
  }

  const newId = `pur-${Date.now()}`
  const docNum = (header.purchase_number as string) || `PO-2026-${Math.floor(1000 + Math.random() * 9000)}`
  const vendorId = (header.vendor_id as string) || 'vend-softlogic'
  let vendor = MOCK_VENDORS.find(v => v.id === vendorId)
  if (!vendor && vendorId && !isBackendOffline()) {
    const [{ data: vData, error: vErr }, { data: balData }] = await Promise.all([
      requireSupabase()
        .from('vendors')
        .select('id, vendor_code, name, phone, email, opening_balance, status')
        .eq('id', vendorId)
        .maybeSingle(),
      requireSupabase()
        .from('supplier_balance')
        .select('total_outstanding')
        .eq('vendor_id', vendorId)
        .maybeSingle(),
    ])
    if (vErr) {
      console.error('Failed to fetch vendor details:', vErr)
      throw vErr
    }
    if (vData) {
      const vd = vData as unknown as {
        id: string
        vendor_code?: string
        name?: string
        phone?: string
        email?: string
        opening_balance?: number
        status?: string
      }
      const derivedBal = (balData as { total_outstanding?: number } | null)?.total_outstanding
      vendor = {
        id: vd.id,
        vendor_code: vd.vendor_code || 'VEND',
        name: vd.name || (header.vendor_name as string) || 'Supplier',
        phone: vd.phone || '',
        email: vd.email || '',
        current_balance: Number(derivedBal ?? vd.opening_balance ?? 0),
        is_active: vd.status ? vd.status === 'active' : true,
      }
    }
  }
  if (!vendor) {
    vendor = {
      id: vendorId,
      name: (header.vendor_name as string) || 'Supplier',
      vendor_code: (header.vendor_code as string) || 'VEND',
      phone: '',
      email: '',
      current_balance: 0,
      is_active: true,
    }
  }
  const branchId = (header.branch_id as string) || 'branch-colombo'
  const branch = MOCK_BRANCHES.find(b => b.id === branchId) ?? MOCK_BRANCHES[0] ?? { id: branchId, name: 'Main Flagship Store - Colombo 03' }
  const warehouseId = (header.warehouse_id as string) || 'wh-colombo-main'
  const warehouse = MOCK_WAREHOUSES.find(w => w.id === warehouseId) ?? MOCK_WAREHOUSES[0] ?? { id: warehouseId, name: 'Colombo Central Warehouse' }
  const locationId = (header.stock_location_id as string) || 'loc-floor-col'
  const location = MOCK_LOCATIONS.find(l => l.id === locationId) ?? MOCK_LOCATIONS[0] ?? { id: locationId, name: 'Ground Floor Racks A & B' }

  let subtotal = 0
  let itemDiscountTotal = 0

  const mappedItems: PurchaseItemRow[] = items.map((it, idx) => {
    const qty = Number(it.quantity || 1)
    const freeQty = Number(it.free_quantity || 0)
    const unitCost = Number(it.unit_cost || 0)
    const gross = qty * unitCost
    const discType = ((it.discount_type as string) || 'none') as 'none' | 'percentage' | 'fixed'
    const discVal = Number(it.discount_value || 0)
    const discAmt = discType === 'percentage' ? (gross * discVal) / 100 : discType === 'fixed' ? discVal : 0
    const lineSub = Math.max(0, gross - discAmt)
    const taxRate = Number(it.tax_rate || 0)
    const taxAmt = (lineSub * taxRate) / 100
    const lineTotal = lineSub + taxAmt

    subtotal += gross
    itemDiscountTotal += discAmt

    const mockProd = MOCK_PRODUCTS.find(mp => mp.id === it.product_variant_id)
    const totalUnits = qty + freeQty
    const finalUnitCost = totalUnits > 0 ? lineTotal / totalUnits : unitCost

    return {
      id: `pi-${Date.now()}-${idx}`,
      purchase_id: newId,
      product_variant_id: (it.product_variant_id as string) || 'pv-001',
      unit_id: (it.unit_id as string) || 'unit-pcs',
      quantity: qty,
      free_quantity: freeQty,
      unit_cost: unitCost,
      discount_type: discType,
      discount_value: discVal,
      discount_amount: discAmt,
      tax_rate: taxRate,
      tax_amount: taxAmt,
      line_subtotal: lineSub,
      line_total: lineTotal,
      allocated_bill_discount: 0,
      allocated_extra_cost: 0,
      final_unit_cost: Number(finalUnitCost.toFixed(2)),
      batch_reference: (it.batch_reference as string) || null,
      manufacture_date: (it.manufacture_date as string) || null,
      expiry_date: (it.expiry_date as string) || null,
      warranty_days: it.warranty_days ? Number(it.warranty_days) : null,
      remarks: (it.remarks as string) || null,
      product_code: (it.product_code as string) || (mockProd?.sku ? mockProd.sku.split('-').slice(0, 2).join('-') : 'PROD'),
      product_name: (it.product_name as string) || mockProd?.product_name || 'Product Item',
      variant_name: (it.variant_name as string) || mockProd?.variant_name || 'Standard Pack',
      sku: (it.sku as string) || mockProd?.sku || 'SKU-001',
      barcode: (it.barcode as string) || mockProd?.barcode || null,
      unit_name: 'Pieces',
      unit_symbol: 'Pcs',
    }
  })

  const billDiscType = ((header.bill_discount_type as string) || 'none') as 'none' | 'percentage' | 'fixed'
  const billDiscVal = Number(header.bill_discount_value || 0)
  const netAfterItemDisc = Math.max(0, subtotal - itemDiscountTotal)
  const billDiscAmt = billDiscType === 'percentage'
    ? (netAfterItemDisc * billDiscVal) / 100
    : billDiscType === 'fixed'
      ? billDiscVal
      : 0

  const shippingCost = Number(header.shipping_cost || 0)
  const otherCost = Number(header.other_cost || 0)
  const taxTotal = mappedItems.reduce((s, i) => s + (i.tax_amount ?? 0), 0)
  const grandTotal = Math.max(0, netAfterItemDisc - billDiscAmt + taxTotal + shippingCost + otherCost)

  const mappedPayments: PurchasePayment[] = (payments || []).map((pm, idx) => ({
    id: `pay-${Date.now()}-${idx}`,
    purchase_id: newId,
    vendor_id: vendor.id,
    payment_number: `SP-2026-${Math.floor(1000 + Math.random() * 9000)}`,
    payment_date: (pm.payment_date as string) || (header.purchase_date as string) || (new Date().toISOString().split('T')[0] ?? ''),
    payment_method: ((pm.payment_method as string) || 'cash') as PurchasePayment['payment_method'],
    amount: Number(pm.amount || 0),
    bank_account_id: (pm.bank_account_id as string) || null,
    cheque_id: (pm.cheque_id as string) || null,
    reference_number: (pm.reference_number as string) || `REF-${Date.now().toString().slice(-5)}`,
    notes: (pm.notes as string) || 'Initial settlement on GRN',
    status: 'posted' as const,
    clearing_status: 'cleared' as const,
    vendor_code: vendor.vendor_code,
    vendor_name: vendor.name,
    branch_name: branch.name,
    purchase_number: docNum,
    bank_account_name: (pm.bank_account_name as string) || null,
  })).filter(pm => pm.amount > 0)

  const purchaseType = ((header.purchase_type as string) || 'credit') as 'cash' | 'credit' | 'mixed'
  const explicitPaid = mappedPayments.reduce((s, p) => s + p.amount, 0)
  const paidAmount = explicitPaid > 0
    ? explicitPaid
    : purchaseType === 'cash'
      ? grandTotal
      : Number(header.paid_amount || 0)
  const balanceAmount = Math.max(0, grandTotal - paidAmount)
  const paymentStatus = balanceAmount <= 0.01 ? 'paid' : paidAmount > 0 ? 'partial' : 'unpaid'

  const newPurchase = {
    header: {
      id: newId,
      company_id: 'company-babybloom',
      branch_id: branch.id,
      warehouse_id: warehouse.id,
      stock_location_id: location.id,
      purchase_number: docNum,
      vendor_invoice_number: (header.vendor_invoice_number as string) || `INV-${Date.now().toString().slice(-4)}`,
      vendor_id: vendor.id,
      purchase_date: (header.purchase_date as string) || (new Date().toISOString().split('T')[0] ?? ''),
      due_date: (header.due_date as string) || (new Date(Date.now() + 30 * 86400 * 1000).toISOString().split('T')[0] ?? ''),
      purchase_type: purchaseType,
      status: 'draft' as const,
      subtotal,
      item_discount_total: itemDiscountTotal,
      bill_discount_type: billDiscType,
      bill_discount_value: billDiscVal,
      bill_discount_amount: billDiscAmt,
      tax_total: taxTotal,
      shipping_cost: shippingCost,
      other_cost: otherCost,
      grand_total: grandTotal,
      paid_amount: paidAmount,
      balance_amount: balanceAmount,
      payment_status: paymentStatus,
      returned_amount: 0,
      notes: (header.notes as string) || 'Goods Received Note (GRN) posted from Purchase Entry Terminal',
      internal_reference: (header.internal_reference as string) || null,
      reversal_of_id: null,
      created_at: new Date().toISOString(),
      posted_at: null,
      vendor_code: vendor.vendor_code,
      vendor_name: vendor.name,
      branch_name: branch.name,
      warehouse_name: warehouse.name,
      location_name: location.name,
      created_user: 'Zaid (System Administrator)',
    },
    items: mappedItems,
    payments: mappedPayments,
  }

  MOCK_PURCHASES_DATA.unshift(newPurchase)
  const persisted = loadPersistedPurchases()
  persisted.unshift(newPurchase)
  savePersistedPurchases(persisted)

  return { id: newId, document_number: docNum, status: 'draft' as const, grand_total: grandTotal }
}

export async function createAndPostPurchase(header:Record<string,unknown>,items:Record<string,unknown>[],payments:Record<string,unknown>[]){
  const draft = await createPurchaseDraft(header, items, payments);
  let currentStatus = draft.status;
  let activeStep = 'submit';
  try {
    const subRes = await purchaseAction('submit', draft.id);
    currentStatus = subRes.status;
    activeStep = 'approve';
    const appRes = await purchaseAction('approve', draft.id);
    currentStatus = appRes.status;
    activeStep = 'post';
    const postRes = await purchaseAction('post', draft.id);
    return { ...draft, ...postRes, status: 'posted' as const, autoPosted: true };
  } catch (err) {
    console.error(`createAndPostPurchase failed at ${activeStep} for ${draft.document_number}:`, err);
    if (!isBackendOffline()) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`Purchase ${draft.document_number} saved as ${currentStatus}, but ${activeStep} failed: ${msg}`, { cause: err });
    }
    return { ...draft, status: currentStatus, autoPosted: false, error: err };
  }
}

export async function listPurchases(filters:{page?:number;pageSize?:number;search?:string;status?:string;vendorId?:string;branchId?:string;purchaseType?:string;paymentStatus?:string;dateFrom?:string;dateTo?:string}={}):Promise<Page<PurchaseRow>>{
  const page=filters.page??1,size=filters.pageSize??20;

  if (!isBackendOffline()) {
    try {
      const client=requireSupabase();
      let q=client.from('purchase_history').select('*',{count:'exact'}).order('purchase_date',{ascending:false}).order('created_at',{ascending:false}).range((page-1)*size,page*size-1);
      if(filters.search)q=q.or(`purchase_number.ilike.%${safe(filters.search)}%,vendor_invoice_number.ilike.%${safe(filters.search)}%,vendor_name.ilike.%${safe(filters.search)}%`);
      if(filters.status)q=q.eq('status',filters.status);
      if(filters.vendorId)q=q.eq('vendor_id',filters.vendorId);
      if(filters.branchId)q=q.eq('branch_id',filters.branchId);
      if(filters.purchaseType)q=q.eq('purchase_type',filters.purchaseType);
      if(filters.paymentStatus)q=q.eq('payment_status',filters.paymentStatus);
      if(filters.dateFrom)q=q.gte('purchase_date',filters.dateFrom);
      if(filters.dateTo)q=q.lte('purchase_date',filters.dateTo);

      const {data,error,count}=await q;
      if (!error && data) {
        return { rows: data as unknown as PurchaseRow[], count: count ?? 0 };
      }
      if (error) {
        console.error('listPurchases failed:', error)
        throw new Error(error.message)
      }
    } catch (err) {
      console.error('listPurchases failed:', err)
      throw err
    }
  }

  // Resilient fallback to persisted + MOCK_PURCHASES_DATA
  let list = getAllLocalPurchases().map(p => p.header)

  if (filters.search) {
    const s = filters.search.toLowerCase()
    list = list.filter(p =>
      p.purchase_number.toLowerCase().includes(s) ||
      (p.vendor_invoice_number && p.vendor_invoice_number.toLowerCase().includes(s)) ||
      p.vendor_name.toLowerCase().includes(s)
    )
  }
  if (filters.status && filters.status !== 'all') {
    list = list.filter(p => p.status === filters.status)
  }
  if (filters.vendorId && filters.vendorId !== 'all') {
    list = list.filter(p => p.vendor_id === filters.vendorId)
  }
  if (filters.branchId && filters.branchId !== 'all') {
    list = list.filter(p => p.branch_id === filters.branchId)
  }
  if (filters.purchaseType && filters.purchaseType !== 'all') {
    list = list.filter(p => p.purchase_type === filters.purchaseType)
  }
  if (filters.paymentStatus && filters.paymentStatus !== 'all') {
    list = list.filter(p => p.payment_status === filters.paymentStatus)
  }

  const from = (page - 1) * size
  const paginated = list.slice(from, from + size)
  return { rows: paginated, count: list.length }
}

export async function getPurchase(id:string){
  if (!isBackendOffline()) {
    try {
      const client=requireSupabase();

      let headerData: PurchaseRow | null = null;
      let itemsData: PurchaseItemRow[] = [];
      let paymentsData: PurchasePayment[] = [];

      const headerRes = await (client.from('purchase_history' as 'customers').select('*').eq('id',id).single() as unknown as Promise<{ data: PurchaseRow | null; error: { message: string } | null }>);
      if (!headerRes.error && headerRes.data) {
        headerData = headerRes.data;
        const itemsRes = await (client.from('purchase_item_details' as 'customers').select('*').eq('purchase_id',id).order('created_at') as unknown as Promise<{ data: PurchaseItemRow[] | null; error: { message: string } | null }>);
        if (!itemsRes.error && itemsRes.data) itemsData = itemsRes.data;
        const paymentsRes = await (client.from('purchase_payment_history' as 'customers').select('*').eq('purchase_id',id).order('payment_date') as unknown as Promise<{ data: PurchasePayment[] | null; error: { message: string } | null }>);
        if (!paymentsRes.error && paymentsRes.data) paymentsData = paymentsRes.data;

        return { header: headerData, items: itemsData, payments: paymentsData };
      }
    } catch (err) {
      console.error('getPurchaseDetail failed:', err)
    }
  }

  const all = getAllLocalPurchases()
  const match = all.find(p => p.header.id === id) ?? all[0]
  if (!match) {
    throw new Error(`Purchase record not found: ${id}`)
  }
  return {
    header: match.header,
    items: match.items,
    payments: match.payments,
  }
}

export async function purchaseAction(
  action: 'submit' | 'approve' | 'post' | 'cancel' | 'reverse',
  id: string,
  reason = ''
): Promise<PurchaseActionResult> {
  const names = {
    submit: 'submit_purchase',
    approve: 'approve_purchase',
    post: 'post_purchase',
    cancel: 'cancel_purchase',
    reverse: 'reverse_purchase',
  }
  const args = action === 'cancel' || action === 'reverse'
    ? { p_purchase_id: id, p_reason: reason }
    : { p_purchase_id: id }

  if (!isBackendOffline()) {
    const { data, error } = await rpc(names[action], args)
    if (error || !data) {
      console.error(`${names[action]} RPC failed:`, error)
      throw new Error(error?.message || `Failed to ${action} purchase`)
    }
    return data as PurchaseActionResult
  }

  const all = getAllLocalPurchases()
  const target = all.find(p => p.header.id === id)
  const inMemTarget = MOCK_PURCHASES_DATA.find(p => p.header.id === id)
  const statusMap: Record<string, PurchaseRow['status']> = {
    submit: 'submitted',
    approve: 'approved',
    post: 'posted',
    cancel: 'cancelled',
    reverse: 'reversed',
  }
  const newStatus = statusMap[action] || 'posted'
  const postedAt = action === 'post' ? new Date().toISOString() : target?.header.posted_at ?? null

  if (target) {
    target.header.status = newStatus
    target.header.posted_at = postedAt
  }
  if (inMemTarget) {
    inMemTarget.header.status = newStatus
    inMemTarget.header.posted_at = postedAt
  }

  // Persist updated status to localStorage
  const persisted = loadPersistedPurchases()
  const pIdx = persisted.findIndex(p => p.header.id === id)
  if (pIdx >= 0 && persisted[pIdx]) {
    persisted[pIdx].header.status = newStatus
    persisted[pIdx].header.posted_at = postedAt
    savePersistedPurchases(persisted)
  }

  // When posting a purchase, increment local stock balance overrides so CurrentStockPage reflects received stock immediately
  if (action === 'post' && target) {
    const overrides = getStockBalanceOverrides()
    for (const item of target.items) {
      const varId = item.product_variant_id
      const existingOv = overrides[varId]
      const mockProd = MOCK_PRODUCTS.find(mp => mp.id === varId)
      const currentOnHand = existingOv?.quantity_on_hand !== undefined
        ? existingOv.quantity_on_hand
        : Number(mockProd?.available_quantity ?? 20)
      const addedQty = Number(item.quantity || 0) + Number(item.free_quantity || 0)
      const newOnHand = currentOnHand + addedQty
      const reserved = existingOv?.reserved_quantity ?? 0
      const unitCost = (item.final_unit_cost && item.final_unit_cost > 0) ? item.final_unit_cost : Number(item.unit_cost || mockProd?.cost_price || 1000)
      saveStockBalanceOverride({
        key: varId,
        quantity_on_hand: newOnHand,
        reserved_quantity: reserved,
        available_quantity: Math.max(0, newOnHand - reserved),
        weighted_average_cost: unitCost,
        retail_price: existingOv?.retail_price ?? Number(mockProd?.retail_price ?? unitCost * 1.35),
        reorder_level: existingOv?.reorder_level ?? 10,
        minimum_stock: existingOv?.minimum_stock ?? 5,
        updated_at: new Date().toISOString(),
        last_reason: `Purchase GRN ${target.header.purchase_number}`,
      })
    }
  }

  return {
    id,
    document_number: target?.header.purchase_number || `PO-${id}`,
    status: newStatus,
    grand_total: target?.header.grand_total || 0,
  }
}
const CUSTOM_PURCHASE_RETURNS_KEY = 'bb_purchase_returns_v1'

export const MOCK_PURCHASE_RETURNS_DATA: Array<{
  header: PurchaseReturnRow
  items: PurchaseReturnItemDetail[]
}> = [
  {
    header: {
      id: 'pret-201',
      branch_id: 'branch-colombo',
      warehouse_id: 'wh-colombo-main',
      stock_location_id: 'loc-floor-col',
      return_number: 'PRN-2026-0018',
      purchase_id: 'pur-101',
      vendor_id: 'vend-softlogic',
      return_date: new Date(Date.now() - 1 * 86400 * 1000).toISOString().split('T')[0] ?? '',
      status: 'posted',
      subtotal: 13200,
      discount_total: 0,
      tax_total: 0,
      grand_total: 13200,
      settlement_type: 'reduce_payable',
      refund_amount: 0,
      balance_adjustment: 13200,
      reason: 'Defective / Damaged Goods',
      notes: '6 outer glass bottles had cracked silicone collars upon unpacking batch AVT-2026-01.',
      reversal_of_id: null,
      vendor_code: 'VEND-001',
      vendor_name: 'Softlogic Baby Essentials Ltd',
      branch_name: 'Main Flagship Store - Colombo 03',
      warehouse_name: 'Colombo Central Warehouse',
      location_name: 'Ground Floor Racks A & B',
      purchase_number: 'PO-2026-0048',
    },
    items: [
      {
        id: 'pri-201-1',
        company_id: 'company-babybloom',
        purchase_return_id: 'pret-201',
        original_purchase_item_id: 'pi-101-1',
        product_variant_id: 'pv-001',
        quantity: 6,
        unit_cost: 2200,
        discount_amount: 0,
        tax_amount: 0,
        line_total: 13200,
        batch_reference: 'AVT-2026-01',
        reason: 'Cracked outer collar on arrival',
        condition: 'damaged',
        product_code: 'AVT-BTL',
        product_name: 'Philips Avent Natural Baby Bottle 260ml',
        variant_name: 'Single Pack / Clear Glass',
        sku: 'AVT-BTL-260-GLS',
        barcode: '88510001',
      },
    ],
  },
  {
    header: {
      id: 'pret-202',
      branch_id: 'branch-colombo',
      warehouse_id: 'wh-colombo-main',
      stock_location_id: 'loc-floor-col',
      return_number: 'PRN-2026-0017',
      purchase_id: 'pur-102',
      vendor_id: 'vend-kidscorner',
      return_date: new Date(Date.now() - 3 * 86400 * 1000).toISOString().split('T')[0] ?? '',
      status: 'posted',
      subtotal: 24500,
      discount_total: 0,
      tax_total: 0,
      grand_total: 24500,
      settlement_type: 'supplier_credit',
      refund_amount: 0,
      balance_adjustment: 24500,
      reason: 'Excess Stock Return',
      notes: 'Supplier issued official Credit Note CN-KC-882 for excess pink bottle packs.',
      reversal_of_id: null,
      vendor_code: 'VEND-002',
      vendor_name: 'Kids Corner Imports Sri Lanka',
      branch_name: 'Main Flagship Store - Colombo 03',
      warehouse_name: 'Colombo Central Warehouse',
      location_name: 'Ground Floor Racks A & B',
      purchase_number: 'PO-2026-0047',
    },
    items: [
      {
        id: 'pri-202-1',
        company_id: 'company-babybloom',
        purchase_return_id: 'pret-202',
        original_purchase_item_id: 'pi-102-2',
        product_variant_id: 'pv-002',
        quantity: 5,
        unit_cost: 3000,
        discount_amount: 0,
        tax_amount: 0,
        line_total: 15000,
        batch_reference: 'DRB-2026-03',
        reason: 'Excess seasonal allocation returned in sealed master carton',
        condition: 'good',
        product_code: 'DRB-BTL',
        product_name: "Dr. Brown's Options+ Anti-Colic Bottle 270ml",
        variant_name: 'Pack of 2 / Pink Edition',
        sku: 'DRB-BTL-270-PNK',
        barcode: '88510002',
      },
      {
        id: 'pri-202-2',
        company_id: 'company-babybloom',
        purchase_return_id: 'pret-202',
        original_purchase_item_id: 'pi-102-1',
        product_variant_id: 'pv-004',
        quantity: 2,
        unit_cost: 4750,
        discount_amount: 0,
        tax_amount: 0,
        line_total: 9500,
        batch_reference: 'PG-SKN-2026',
        reason: 'Outer box dented in transit',
        condition: 'damaged',
        product_code: 'PG-SKN',
        product_name: 'Pigeon Newborn Pure Skincare Gift Set',
        variant_name: '4-Piece Hypoallergenic Kit',
        sku: 'PG-SKN-GFT-04',
        barcode: '88510004',
      },
    ],
  },
  {
    header: {
      id: 'pret-203',
      branch_id: 'branch-kandy',
      warehouse_id: 'wh-kandy-store',
      stock_location_id: 'loc-floor-col',
      return_number: 'PRN-2026-0016',
      purchase_id: 'pur-103',
      vendor_id: 'vend-singer',
      return_date: new Date(Date.now() - 5 * 86400 * 1000).toISOString().split('T')[0] ?? '',
      status: 'approved',
      subtotal: 9800,
      discount_total: 0,
      tax_total: 0,
      grand_total: 9800,
      settlement_type: 'reduce_payable',
      refund_amount: 0,
      balance_adjustment: 9800,
      reason: 'Quality / Specification Reject',
      notes: '1 Piano Gym musical module non-responsive during Kandy QA inspection.',
      reversal_of_id: null,
      vendor_code: 'VEND-003',
      vendor_name: 'Singer Sri Lanka Baby Care Dept',
      branch_name: 'Kandy City Centre Branch',
      warehouse_name: 'Kandy Retail Storage',
      location_name: 'Main Storage Shelf',
      purchase_number: 'PO-2026-0046',
    },
    items: [
      {
        id: 'pri-203-1',
        company_id: 'company-babybloom',
        purchase_return_id: 'pret-203',
        original_purchase_item_id: 'pi-103-1',
        product_variant_id: 'pv-006',
        quantity: 1,
        unit_cost: 9800,
        discount_amount: 0,
        tax_amount: 0,
        line_total: 9800,
        batch_reference: 'FP-GYM-2026',
        reason: 'Sound board defect',
        condition: 'damaged',
        product_code: 'FP-GYM',
        product_name: 'Fisher-Price Kick & Play Piano Gym',
        variant_name: 'Deluxe Multi-Color Activity Mat',
        sku: 'FP-GYM-KCK-DLX',
        barcode: '88510006',
      },
    ],
  },
  {
    header: {
      id: 'pret-204',
      branch_id: 'branch-colombo',
      warehouse_id: 'wh-colombo-main',
      stock_location_id: 'loc-floor-col',
      return_number: 'PRN-2026-0015',
      purchase_id: 'pur-104',
      vendor_id: 'vend-colomboplastic',
      return_date: new Date(Date.now() - 9 * 86400 * 1000).toISOString().split('T')[0] ?? '',
      status: 'posted',
      subtotal: 3000,
      discount_total: 0,
      tax_total: 0,
      grand_total: 3000,
      settlement_type: 'supplier_refund',
      refund_amount: 3000,
      balance_adjustment: 0,
      reason: 'Short Delivery / Wrong Item',
      notes: 'Cash refund collected from supplier delivery rep for wrong stage pacifier pack.',
      reversal_of_id: null,
      vendor_code: 'VEND-004',
      vendor_name: 'Colombo Plastic & Nursery Goods',
      branch_name: 'Main Flagship Store - Colombo 03',
      warehouse_name: 'Colombo Central Warehouse',
      location_name: 'Ground Floor Racks A & B',
      purchase_number: 'PO-2026-0045',
    },
    items: [
      {
        id: 'pri-204-1',
        company_id: 'company-babybloom',
        purchase_return_id: 'pret-204',
        original_purchase_item_id: 'pi-104-2',
        product_variant_id: 'pv-003',
        quantity: 2,
        unit_cost: 1500,
        discount_amount: 0,
        tax_amount: 0,
        line_total: 3000,
        batch_reference: 'DRB-PAC-2026',
        reason: 'Wrong stage delivered (Stage 2 instead of Stage 1)',
        condition: 'good',
        product_code: 'DRB-PAC',
        product_name: "Dr. Brown's Advantage Pacifier Stage 1",
        variant_name: 'Pack of 2 / Pastel Blue',
        sku: 'DRB-PAC-S1-BLU',
        barcode: '88510003',
      },
    ],
  },
  {
    header: {
      id: 'pret-205',
      branch_id: 'branch-colombo',
      warehouse_id: 'wh-colombo-main',
      stock_location_id: 'loc-floor-col',
      return_number: 'PRN-2026-0019',
      purchase_id: null,
      vendor_id: 'vend-softlogic',
      return_date: new Date().toISOString().split('T')[0] ?? '',
      status: 'submitted',
      subtotal: 6000,
      discount_total: 0,
      tax_total: 0,
      grand_total: 6000,
      settlement_type: 'supplier_credit',
      refund_amount: 0,
      balance_adjustment: 6000,
      reason: 'Expired / Near Expiry',
      notes: 'Standalone batch return of near-expiry skincare lotions for supplier replacement credit.',
      reversal_of_id: null,
      vendor_code: 'VEND-001',
      vendor_name: 'Softlogic Baby Essentials Ltd',
      branch_name: 'Main Flagship Store - Colombo 03',
      warehouse_name: 'Colombo Central Warehouse',
      location_name: 'Ground Floor Racks A & B',
      purchase_number: null,
    },
    items: [
      {
        id: 'pri-205-1',
        company_id: 'company-babybloom',
        purchase_return_id: 'pret-205',
        original_purchase_item_id: null,
        product_variant_id: 'pv-008',
        quantity: 3,
        unit_cost: 2000,
        discount_amount: 0,
        tax_amount: 0,
        line_total: 6000,
        batch_reference: 'BB-SWD-2025-Q4',
        reason: 'Shelf-life rotation agreement',
        condition: 'expired',
        product_code: 'BB-SWD',
        product_name: 'Baby-Bloom Thermal Bamboo Swaddle Wrap',
        variant_name: 'Pack of 2 / Cloud White',
        sku: 'BB-SWD-BAM-02',
        barcode: '88510008',
      },
    ],
  },
]

function loadPersistedReturns(): Array<{
  header: PurchaseReturnRow
  items: PurchaseReturnItemDetail[]
}> {
  try {
    const raw = localStorage.getItem(CUSTOM_PURCHASE_RETURNS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function savePersistedReturns(
  list: Array<{
    header: PurchaseReturnRow
    items: PurchaseReturnItemDetail[]
  }>
) {
  try {
    localStorage.setItem(CUSTOM_PURCHASE_RETURNS_KEY, JSON.stringify(list))
  } catch (err) {
    console.warn('Could not save persisted purchase returns to localStorage:', err)
  }
}

export function getAllLocalReturns(): Array<{
  header: PurchaseReturnRow
  items: PurchaseReturnItemDetail[]
}> {
  const persisted = loadPersistedReturns()
  const persistedIds = new Set(persisted.map((r) => r.header.id))
  const defaults = MOCK_PURCHASE_RETURNS_DATA.filter((r) => !persistedIds.has(r.header.id))
  return [...persisted, ...defaults]
}

export async function createReturnDraft(header:Record<string,unknown>,items:Record<string,unknown>[]){
  if (!isBackendOffline()) {
    const { data, error } = await rpc('create_purchase_return_draft', { p_header: header, p_items: items })
    if (error || !data) {
      console.error('create_purchase_return_draft RPC failed:', error)
      throw new Error(error?.message || 'Failed to create purchase return draft')
    }
    return data as PurchaseActionResult
  }

  const newId = `pret-${Date.now()}`
  const docNum = `PRN-2026-${Math.floor(1000 + Math.random() * 9000)}`
  const vendorId = (header.vendor_id as string) || 'vend-softlogic'
  const vendor = MOCK_VENDORS.find(v => v.id === vendorId) ?? MOCK_VENDORS[0] ?? { id: vendorId, name: 'Supplier', vendor_code: 'VEND' }
  const branchId = (header.branch_id as string) || 'branch-colombo'
  const branch = MOCK_BRANCHES.find(b => b.id === branchId) ?? MOCK_BRANCHES[0] ?? { id: branchId, name: 'Main Flagship Store - Colombo 03' }
  const warehouseId = (header.warehouse_id as string) || 'wh-colombo-main'
  const warehouse = MOCK_WAREHOUSES.find(w => w.id === warehouseId) ?? MOCK_WAREHOUSES[0] ?? { id: warehouseId, name: 'Colombo Central Warehouse' }
  const locationId = (header.stock_location_id as string) || 'loc-floor-col'
  const location = MOCK_LOCATIONS.find(l => l.id === locationId) ?? MOCK_LOCATIONS[0] ?? { id: locationId, name: 'Ground Floor Racks A & B' }

  const purchaseId = (header.purchase_id as string) || null
  const linkedPurchase = purchaseId ? getAllLocalPurchases().find(p => p.header.id === purchaseId) : null

  const mappedItems: PurchaseReturnItemDetail[] = items.map((it, idx) => {
    const qty = Number(it.quantity || 1)
    const unitCost = Number(it.unit_cost || 0)
    const discAmt = Number(it.discount_amount || 0)
    const taxAmt = Number(it.tax_amount || 0)
    const lineTotal = Math.max(0, qty * unitCost - discAmt + taxAmt)
    const mockProd = MOCK_PRODUCTS.find(mp => mp.id === it.product_variant_id)
    const linkedItem = linkedPurchase?.items.find(li => li.id === it.original_purchase_item_id || li.product_variant_id === it.product_variant_id)

    return {
      id: `pri-${Date.now()}-${idx}`,
      company_id: 'company-babybloom',
      purchase_return_id: newId,
      original_purchase_item_id: (it.original_purchase_item_id as string) || null,
      product_variant_id: (it.product_variant_id as string) || 'pv-001',
      quantity: qty,
      unit_cost: unitCost,
      discount_amount: discAmt,
      tax_amount: taxAmt,
      line_total: lineTotal,
      batch_reference: (it.batch_reference as string) || linkedItem?.batch_reference || null,
      reason: (it.reason as string) || (header.reason as string) || 'Defective / Damaged Goods',
      condition: (it.condition as string) || 'good',
      created_at: new Date().toISOString(),
      product_code: (it.product_code as string) || linkedItem?.product_code || (mockProd?.sku ? mockProd.sku.split('-').slice(0, 2).join('-') : 'PRD'),
      product_name: (it.product_name as string) || linkedItem?.product_name || mockProd?.product_name || 'Product Item',
      variant_name: (it.variant_name as string) || linkedItem?.variant_name || mockProd?.variant_name || 'Standard Pack',
      sku: (it.sku as string) || linkedItem?.sku || mockProd?.sku || 'SKU-001',
      barcode: (it.barcode as string) || linkedItem?.barcode || mockProd?.barcode || null,
    }
  })

  const subtotal = mappedItems.reduce((s, i) => s + Number(i.line_total || 0), 0)
  const settlementType = ((header.settlement_type as string) || 'reduce_payable') as 'reduce_payable' | 'supplier_credit' | 'supplier_refund'

  const newReturn: { header: PurchaseReturnRow; items: PurchaseReturnItemDetail[] } = {
    header: {
      id: newId,
      branch_id: branch.id,
      warehouse_id: warehouse.id,
      stock_location_id: location.id,
      return_number: docNum,
      purchase_id: purchaseId,
      vendor_id: vendor.id,
      return_date: (header.return_date as string) || (new Date().toISOString().split('T')[0] ?? ''),
      status: 'draft',
      subtotal,
      discount_total: 0,
      tax_total: 0,
      grand_total: subtotal,
      settlement_type: settlementType,
      refund_amount: settlementType === 'supplier_refund' ? subtotal : 0,
      balance_adjustment: settlementType !== 'supplier_refund' ? subtotal : 0,
      reason: (header.reason as string) || 'Defective / Damaged Goods',
      notes: (header.notes as string) || null,
      reversal_of_id: null,
      vendor_code: vendor.vendor_code,
      vendor_name: vendor.name,
      branch_name: branch.name,
      warehouse_name: warehouse.name,
      location_name: location.name,
      purchase_number: linkedPurchase?.header.purchase_number || null,
    },
    items: mappedItems,
  }

  MOCK_PURCHASE_RETURNS_DATA.unshift(newReturn)
  const persisted = loadPersistedReturns()
  persisted.unshift(newReturn)
  savePersistedReturns(persisted)

  return { id: newId, document_number: docNum, status: 'draft' as const, grand_total: subtotal }
}

export async function listReturns(options?: ListReturnsOptions | number, pageSizeParam = 20): Promise<Page<PurchaseReturnRow>> {
  let page = 1
  let pageSize = pageSizeParam
  let search = ''
  let status = ''
  let branchId = ''
  let vendorId = ''

  if (typeof options === 'number') {
    page = options
  } else if (options && typeof options === 'object') {
    page = options.page ?? 1
    pageSize = options.pageSize ?? 20
    search = options.search?.trim() ?? ''
    status = options.status ?? ''
    branchId = options.branchId ?? ''
    vendorId = options.vendorId ?? ''
  }

  if (!isBackendOffline()) {
    try {
      let q = requireSupabase()
        .from('purchase_return_history')
        .select('*', { count: 'exact' })
        .order('return_date', { ascending: false })
        .order('created_at', { ascending: false })

      if (status && status !== 'all') {
        q = q.eq('status', status)
      }
      if (branchId) {
        q = q.eq('branch_id', branchId)
      }
      if (vendorId) {
        q = q.eq('vendor_id', vendorId)
      }
      if (search) {
        const s = safe(search)
        q = q.or(`return_number.ilike.%${s}%,purchase_number.ilike.%${s}%,vendor_name.ilike.%${s}%,vendor_code.ilike.%${s}%`)
      }

      const from = (page - 1) * pageSize
      const { data, error, count } = await q.range(from, from + pageSize - 1)
      if (!error && data) {
        return { rows: data as unknown as PurchaseReturnRow[], count: count ?? 0 }
      }
      if (error) {
        console.error('listPurchaseReturns failed:', error)
        throw new Error(error.message)
      }
    } catch (err) {
      console.error('listPurchaseReturns failed:', err)
      throw err
    }
  }

  let list = getAllLocalReturns().map(r => r.header)
  if (status && status !== 'all') {
    list = list.filter(r => r.status === status)
  }
  if (branchId && branchId !== 'all') {
    list = list.filter(r => r.branch_id === branchId)
  }
  if (vendorId && vendorId !== 'all') {
    list = list.filter(r => r.vendor_id === vendorId)
  }
  if (search) {
    const s = search.toLowerCase()
    list = list.filter(r =>
      r.return_number.toLowerCase().includes(s) ||
      (r.purchase_number && r.purchase_number.toLowerCase().includes(s)) ||
      r.vendor_name.toLowerCase().includes(s) ||
      r.vendor_code.toLowerCase().includes(s) ||
      (r.reason && r.reason.toLowerCase().includes(s))
    )
  }

  const from = (page - 1) * pageSize
  return {
    rows: list.slice(from, from + pageSize),
    count: list.length,
  }
}

export async function fetchPurchaseReturnDetails(returnId: string): Promise<{
  header: PurchaseReturnRow
  items: PurchaseReturnItemDetail[]
}> {
  if (!isBackendOffline() && isUuid(returnId)) {
    try {
      const [headerRes, itemsRes] = await Promise.all([
        requireSupabase().from('purchase_return_history' as 'customers').select('*').eq('id', returnId).single() as unknown as Promise<{ data: PurchaseReturnRow | null; error: { message: string } | null }>,
        requireSupabase().from('purchase_return_item_details' as 'customers').select('*').eq('purchase_return_id', returnId).order('id') as unknown as Promise<{ data: PurchaseReturnItemDetail[] | null; error: { message: string } | null }>
      ])
      if (!headerRes.error && headerRes.data) {
        return {
          header: headerRes.data,
          items: itemsRes.data ?? [],
        }
      }
    } catch (err) {
      console.error('fetchPurchaseReturnDetails failed:', err)
    }
  }

  const all = getAllLocalReturns()
  const match = all.find(r => r.header.id === returnId) ?? all[0]
  if (!match) throw new Error(`Purchase return not found: ${returnId}`)
  return {
    header: match.header,
    items: match.items,
  }
}

export async function createAndPostPurchaseReturn(
  header: Record<string, unknown>,
  items: Record<string, unknown>[]
): Promise<PurchaseActionResult> {
  const draft = await createReturnDraft(header, items)
  if (!draft?.id) throw new Error('Failed to create purchase return draft.')
  await returnAction('submit', draft.id)
  await returnAction('approve', draft.id)
  return returnAction('post', draft.id)
}

export async function returnEligibility(purchaseId: string): Promise<ReturnEligibility[]> {
  const getMockEligibility = (): ReturnEligibility[] => {
    const allPurchases = getAllLocalPurchases()
    const mock = allPurchases.find((p) => p.header.id === purchaseId)
    if (!mock) return []

    // Calculate already-returned quantities across non-reversed returns for this purchase
    const activeReturns = getAllLocalReturns().filter(
      (r) => r.header.purchase_id === purchaseId && r.header.status !== 'reversed' && r.header.status !== 'cancelled'
    )
    const returnedByItemId = new Map<string, number>()
    for (const ret of activeReturns) {
      for (const ri of ret.items) {
        const key = ri.original_purchase_item_id || ri.product_variant_id
        returnedByItemId.set(key, (returnedByItemId.get(key) || 0) + Number(ri.quantity || 0))
      }
    }

    return mock.items
      .map((item) => {
        const alreadyRet =
          returnedByItemId.get(item.id) ?? returnedByItemId.get(item.product_variant_id) ?? 0
        const eligibleQty = Math.max(0, Number(item.quantity || 0) - alreadyRet)
        return {
          original_purchase_item_id: item.id,
          purchase_id: purchaseId,
          product_variant_id: item.product_variant_id,
          purchased_quantity: item.quantity,
          returned_quantity: alreadyRet,
          eligible_quantity: eligibleQty,
          historical_unit_cost: item.final_unit_cost ?? item.unit_cost ?? 0,
          batch_reference: item.batch_reference || null,
          product_code: item.product_code || 'PRD-001',
          product_name: item.product_name || 'Product Item',
          variant_name: item.variant_name || 'Standard',
          sku: item.sku || item.product_code || 'SKU-001',
          barcode: item.barcode || null,
        }
      })
      .filter((x) => x.eligible_quantity > 0)
  }

  if (!isUuid(purchaseId)) {
    return getMockEligibility()
  }

  try {
    const { data, error } = await requireSupabase()
      .from('purchase_return_eligibility')
      .select('*')
      .eq('purchase_id', purchaseId)
      .gt('eligible_quantity', 0)
      .order('product_name')

    if (error || !data || data.length === 0) {
      return getMockEligibility()
    }
    return (data ?? []) as unknown as ReturnEligibility[]
  } catch {
    return getMockEligibility()
  }
}

export async function returnAction(
  action: 'submit' | 'approve' | 'post' | 'reverse',
  id: string,
  reason = ''
): Promise<PurchaseActionResult> {
  const names = {
    submit: 'submit_purchase_return',
    approve: 'approve_purchase_return',
    post: 'post_purchase_return',
    reverse: 'reverse_purchase_return',
  }
  const args = action === 'reverse' ? { p_return_id: id, p_reason: reason } : { p_return_id: id }

  if (!isBackendOffline()) {
    const { data, error } = await rpc(names[action], args)
    if (error || !data) {
      console.error(`${names[action]} RPC failed:`, error)
      throw new Error(error?.message || `Failed to ${action} purchase`)
    }
    return data as PurchaseActionResult
  }

  const statusMap: Record<string, PurchaseRow['status']> = {
    submit: 'submitted',
    approve: 'approved',
    post: 'posted',
    reverse: 'reversed',
  }
  const newStatus = statusMap[action] || 'posted'

  const all = getAllLocalReturns()
  const target = all.find((r) => r.header.id === id)
  const inMem = MOCK_PURCHASE_RETURNS_DATA.find((r) => r.header.id === id)

  if (target) {
    target.header.status = newStatus
    if (action === 'reverse' && reason) {
      target.header.notes = `${target.header.notes ? target.header.notes + ' | ' : ''}Reversed: ${reason}`
    }
  }
  if (inMem) {
    inMem.header.status = newStatus
  }

  const persisted = loadPersistedReturns()
  const pIdx = persisted.findIndex((r) => r.header.id === id)
  if (pIdx >= 0 && persisted[pIdx]) {
    persisted[pIdx].header.status = newStatus
    if (action === 'reverse' && reason) {
      persisted[pIdx].header.notes = target?.header.notes || reason
    }
    savePersistedReturns(persisted)
  } else if (target) {
    persisted.unshift(target)
    savePersistedReturns(persisted)
  }

  // Synchronize inventory stock overrides & linked purchase returned_amount on POST or REVERSE
  if ((action === 'post' || action === 'reverse') && target) {
    const overrides = getStockBalanceOverrides()
    const direction = action === 'post' ? -1 : 1
    for (const item of target.items) {
      const varId = item.product_variant_id
      const existingOv = overrides[varId]
      const mockProd = MOCK_PRODUCTS.find((mp) => mp.id === varId)
      const currentOnHand =
        existingOv?.quantity_on_hand !== undefined
          ? existingOv.quantity_on_hand
          : Number(mockProd?.available_quantity ?? 20)
      const newOnHand = Math.max(0, currentOnHand + direction * Number(item.quantity || 0))
      const reserved = existingOv?.reserved_quantity ?? 0
      saveStockBalanceOverride({
        key: varId,
        quantity_on_hand: newOnHand,
        reserved_quantity: reserved,
        available_quantity: Math.max(0, newOnHand - reserved),
        weighted_average_cost: existingOv?.weighted_average_cost ?? Number(item.unit_cost || mockProd?.cost_price || 1000),
        retail_price: existingOv?.retail_price ?? Number(mockProd?.retail_price || 1500),
        reorder_level: existingOv?.reorder_level ?? 10,
        minimum_stock: existingOv?.minimum_stock ?? 5,
        updated_at: new Date().toISOString(),
        last_reason: `Purchase Return ${target.header.return_number} (${action})`,
      })
    }

    if (target.header.purchase_id) {
      const returnTotal = Number(target.header.grand_total || 0)
      const linkedInMem = MOCK_PURCHASES_DATA.find((p) => p.header.id === target.header.purchase_id)
      if (linkedInMem) {
        linkedInMem.header.returned_amount = Math.max(
          0,
          Number(linkedInMem.header.returned_amount || 0) + (action === 'post' ? returnTotal : -returnTotal)
        )
      }
      const persistedPurchases = loadPersistedPurchases()
      const lpIdx = persistedPurchases.findIndex((p) => p.header.id === target.header.purchase_id)
      if (lpIdx >= 0 && persistedPurchases[lpIdx]) {
        persistedPurchases[lpIdx].header.returned_amount = Math.max(
          0,
          Number(persistedPurchases[lpIdx].header.returned_amount || 0) +
            (action === 'post' ? returnTotal : -returnTotal)
        )
        savePersistedPurchases(persistedPurchases)
      }
    }
  }

  return {
    id,
    document_number: target?.header.return_number || `PRN-${id}`,
    status: newStatus,
    grand_total: Number(target?.header.grand_total || 0),
  }
}

// ─── Supplier Aging Breakdown ────────────────────────────────────────────────

export interface SupplierAgingRow {
  vendor_id: string
  vendor_code: string
  vendor_name: string
  phone: string | null
  email: string | null
  bucket_0_30: number
  bucket_31_60: number
  bucket_61_90: number
  bucket_90_plus: number
  unapplied_returns: number
  total_outstanding: number
  overdue_amount: number
  oldest_bill_days: number
  open_bill_count: number
}

export async function getSupplierAgingBreakdown(search = ''): Promise<SupplierAgingRow[]> {
  const allBalances = await listSupplierBalances(search)
  const allPurchases = getAllLocalPurchases().filter(p => p.header.status === 'posted')
  const allReturns = getAllLocalReturns().filter(r => r.header.status === 'posted')
  const nowMs = Date.now()
  const todayStr = new Date().toISOString().slice(0, 10)

  let rows: SupplierAgingRow[] = allBalances.map(v => {
    const vPurchases = allPurchases.filter(p => p.header.vendor_id === v.vendor_id && Number(p.header.balance_amount || 0) > 0)
    const vReturns = allReturns.filter(r => r.header.vendor_id === v.vendor_id)
    const returnTotal = vReturns.reduce((s, r) => s + Number(r.header.balance_adjustment || 0), 0)

    let b0_30 = v.opening_balance > 0 ? v.opening_balance : 0
    let b31_60 = 0
    let b61_90 = 0
    let b90_plus = 0
    let overdue = 0
    let oldestDays = 0

    for (const pur of vPurchases) {
      const purMs = new Date(pur.header.purchase_date).getTime()
      const ageDays = Math.max(0, Math.floor((nowMs - purMs) / (86400 * 1000)))
      if (ageDays > oldestDays) oldestDays = ageDays
      const bal = Number(pur.header.balance_amount || 0)

      if (ageDays <= 30) b0_30 += bal
      else if (ageDays <= 60) b31_60 += bal
      else if (ageDays <= 90) b61_90 += bal
      else b90_plus += bal

      if (pur.header.due_date && pur.header.due_date < todayStr) {
        overdue += bal
      }
    }

    const grossOpen = b0_30 + b31_60 + b61_90 + b90_plus
    const netOutstanding = Math.max(0, grossOpen - returnTotal)

    return {
      vendor_id: v.vendor_id,
      vendor_code: v.vendor_code,
      vendor_name: v.vendor_name,
      phone: v.phone,
      email: v.email,
      bucket_0_30: b0_30,
      bucket_31_60: b31_60,
      bucket_61_90: b61_90,
      bucket_90_plus: b90_plus,
      unapplied_returns: returnTotal,
      total_outstanding: netOutstanding,
      overdue_amount: Math.min(netOutstanding, overdue || v.overdue_amount),
      oldest_bill_days: oldestDays || (v.total_outstanding > 0 ? 35 : 0),
      open_bill_count: vPurchases.length,
    }
  })

  if (search.trim()) {
    const q = search.trim().toLowerCase()
    rows = rows.filter(r => r.vendor_name.toLowerCase().includes(q) || r.vendor_code.toLowerCase().includes(q))
  }

  return rows.sort((a, b) => b.total_outstanding - a.total_outstanding)
}

const CUSTOM_SUPPLIER_PAYMENTS_KEY = 'bb_supplier_payments_v1'

export function getStoredSupplierPayments(): PurchasePayment[] {
  try {
    const raw = localStorage.getItem(CUSTOM_SUPPLIER_PAYMENTS_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length > 0) return parsed
    }
  } catch (err) {
    console.warn('Could not read stored supplier payments from localStorage:', err)
  }

  const defaultPayments: PurchasePayment[] = [
    {
      id: 'sp-mock-01',
      payment_number: 'SP-2026-0012',
      payment_date: new Date(Date.now() - 24 * 3600 * 1000).toISOString().split('T')[0] || '',
      payment_method: 'bank',
      amount: 125000,
      status: 'posted',
      reference_number: 'TXN-COMBANK-98102',
      notes: 'Settlement for Avent Bottles consignment',
      vendor_id: 'vend-avent',
      vendor_name: 'Philips Avent Sri Lanka (Pvt) Ltd',
      vendor_code: 'VEND-001',
      branch_id: 'branch-colombo',
      branch_name: 'Main Flagship Store - Colombo 03',
      purchase_id: 'pur-01',
      purchase_number: 'PO-2026-0048',
      bank_account_name: 'Commercial Bank Operating A/C 8001928374',
      clearing_status: 'cleared',
      created_user: 'Zaid (System Administrator)',
      created_at: new Date(Date.now() - 24 * 3600 * 1000).toISOString(),
    },
    {
      id: 'sp-mock-02',
      payment_number: 'SP-2026-0011',
      payment_date: new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString().split('T')[0] || '',
      payment_method: 'cheque',
      amount: 85000,
      status: 'posted',
      reference_number: 'CHQ-890123',
      notes: 'Advance for Pampers shipment',
      vendor_id: 'vend-pampers',
      vendor_name: 'P&G Distribution Lanka',
      vendor_code: 'VEND-002',
      branch_id: 'branch-colombo',
      branch_name: 'Main Flagship Store - Colombo 03',
      purchase_id: 'pur-02',
      purchase_number: 'PO-2026-0045',
      bank_account_name: 'Commercial Bank Operating A/C 8001928374',
      clearing_status: 'cleared',
      created_user: 'Zaid (System Administrator)',
      created_at: new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString(),
    },
  ]

  try {
    localStorage.setItem(CUSTOM_SUPPLIER_PAYMENTS_KEY, JSON.stringify(defaultPayments))
  } catch (err) {
    console.warn('Could not initialize default supplier payments in localStorage:', err)
  }
  return defaultPayments
}

export function saveStoredSupplierPayments(payments: PurchasePayment[]) {
  try {
    localStorage.setItem(CUSTOM_SUPPLIER_PAYMENTS_KEY, JSON.stringify(payments))
  } catch (err) {
    console.warn('Could not save supplier payments to localStorage:', err)
  }
}

export async function listSupplierBalances(search=''):Promise<SupplierBalance[]>{
  if (!isBackendOffline()) {
    let q=requireSupabase().from('supplier_balance').select('*').order('vendor_name');
    if(search)q=q.or(`vendor_code.ilike.%${safe(search)}%,vendor_name.ilike.%${safe(search)}%`);
    const{data,error}=await q;
    if (error) {
      console.error('listSupplierBalances failed:', error)
      throw new Error(error.message)
    }
    return (data ?? []) as unknown as SupplierBalance[]
  }
  const remoteRows: SupplierBalance[] = []

  const allPurchases = getAllLocalPurchases()
  const allReturns = getAllLocalReturns()
  const storedPayments = getStoredSupplierPayments().filter(p => p.status === 'posted')

  // Build complete vendor directory (MOCK_VENDORS + Supabase vendors + any vendors in local posted purchases)
  const vendorPool = new Map<string, { id: string; vendor_code: string; name: string; phone: string | null; email: string | null; current_balance: number }>()
  for (const v of MOCK_VENDORS) {
    vendorPool.set(v.id, {
      id: v.id,
      vendor_code: v.vendor_code,
      name: v.name,
      phone: v.phone || null,
      email: v.email || null,
      current_balance: Number(v.current_balance || 0),
    })
  }
  if (!isBackendOffline()) {
    const [{ data: vList, error: vErr }, { data: balRows }] = await Promise.all([
      requireSupabase()
        .from('vendors')
        .select('id, vendor_code, name, phone, email, opening_balance, status')
        .eq('status', 'active'),
      requireSupabase()
        .from('supplier_balance')
        .select('vendor_id, opening_balance, total_outstanding'),
    ])
    if (vErr) {
      console.error('Failed to fetch active vendors:', vErr)
      throw vErr
    }
    const balByVendor = new Map<string, number>()
    for (const br of (balRows || []) as Array<{ vendor_id?: string; opening_balance?: number; total_outstanding?: number }>) {
      if (br.vendor_id) {
        balByVendor.set(br.vendor_id, Number(br.opening_balance ?? 0))
      }
    }
    if (vList) {
      for (const v of vList as unknown as Array<{
        id: string
        vendor_code?: string
        name?: string
        phone?: string | null
        email?: string | null
        opening_balance?: number
      }>) {
        if (!vendorPool.has(v.id)) {
          vendorPool.set(v.id, {
            id: v.id,
            vendor_code: v.vendor_code || 'VEND',
            name: v.name || 'Supplier',
            phone: v.phone || null,
            email: v.email || null,
            current_balance: Number(balByVendor.get(v.id) ?? v.opening_balance ?? 0),
          })
        }
      }
    }
  }
  for (const p of allPurchases) {
    if (p.header.vendor_id && !vendorPool.has(p.header.vendor_id)) {
      vendorPool.set(p.header.vendor_id, {
        id: p.header.vendor_id,
        vendor_code: p.header.vendor_code || 'VEND',
        name: p.header.vendor_name || 'Supplier',
        phone: null,
        email: null,
        current_balance: 0,
      })
    }
  }

  let postedVendorNotes: Array<{ entity_type: string; entity_id: string; note_type: string; status: string; amount: number }> = []
  try {
    const rawNotes = localStorage.getItem('bb_debit_credit_notes_list')
    if (rawNotes) {
      const parsed = JSON.parse(rawNotes)
      if (Array.isArray(parsed)) postedVendorNotes = parsed
    }
  } catch (err) {
    console.warn('Could not read debit/credit notes from localStorage:', err)
  }

  let rows: SupplierBalance[] = Array.from(vendorPool.values()).map(v => {
    const vPurchases = allPurchases.filter(p => p.header.vendor_id === v.id && p.header.status === 'posted')
    const vReturns = allReturns.filter(r => r.header.vendor_id === v.id && r.header.status === 'posted')
    const vPayments = storedPayments.filter(p => p.vendor_id === v.id)
    const vNotes = postedVendorNotes.filter(n => n.entity_type === 'vendor' && n.entity_id === v.id && n.status === 'posted')
    const vendorDebitNotes = vNotes.filter(n => n.note_type === 'debit_note').reduce((s, n) => s + Number(n.amount || 0), 0)
    const vendorCreditNotes = vNotes.filter(n => n.note_type === 'credit_note').reduce((s, n) => s + Number(n.amount || 0), 0)

    const purchaseTotal = vPurchases.reduce((s, p) => s + Number(p.header.grand_total || 0), 0)
    const paidViaPurchases = vPurchases.reduce((s, p) => s + Number(p.header.paid_amount || 0), 0)
    const paidDirect = vPayments.reduce((s, p) => s + Number(p.amount || 0), 0)
    const paidTotal = paidViaPurchases + paidDirect
    const returnTotal = vReturns.reduce((s, r) => s + Number(r.header.balance_adjustment || 0), 0)
    const openingBal = Number(v.current_balance || 0)
    const rawOutstanding = openingBal + purchaseTotal + vendorCreditNotes - paidTotal - returnTotal - vendorDebitNotes
    const outstanding = Math.max(0, rawOutstanding)
    const advance = rawOutstanding < 0 ? Math.abs(rawOutstanding) : 0

    const dueDates = vPurchases
      .filter(p => Number(p.header.balance_amount || 0) > 0 && p.header.due_date)
      .map(p => p.header.due_date)
      .sort()
    const todayStr = new Date().toISOString().slice(0, 10)
    const overdueAmt = vPurchases
      .filter(p => Number(p.header.balance_amount || 0) > 0 && p.header.due_date && p.header.due_date < todayStr)
      .reduce((s, p) => s + Number(p.header.balance_amount || 0), 0)
    const allDates = [
      ...vPurchases.map(p => p.header.purchase_date),
      ...vPayments.map(p => p.payment_date),
      ...vReturns.map(r => r.header.return_date),
    ].filter(Boolean).sort()

    return {
      vendor_id: v.id,
      vendor_code: v.vendor_code,
      vendor_name: v.name,
      phone: v.phone || null,
      email: v.email || null,
      opening_balance: openingBal,
      purchase_balance: purchaseTotal,
      purchase_return_balance: returnTotal,
      payment_balance: paidTotal,
      cheque_return_balance: 0,
      supplier_advance: advance,
      total_outstanding: rawOutstanding,
      overdue_amount: Math.min(outstanding, overdueAmt),
      next_due_date: dueDates[0] ?? null,
      last_transaction_date: allDates[allDates.length - 1] ?? todayStr,
    }
  })

  if (remoteRows.length > 0) {
    const localMap = new Map(rows.map(r => [r.vendor_id, r]))
    const merged = remoteRows.map(rr => {
      const lr = localMap.get(rr.vendor_id)
      if (!lr) return rr
      const extraLocalPaid = Math.max(0, Number(lr.payment_balance || 0) - Number(rr.payment_balance || 0))
      if (lr.purchase_balance > rr.purchase_balance && lr.total_outstanding > rr.total_outstanding) {
        return {
          ...rr,
          purchase_balance: lr.purchase_balance,
          payment_balance: Math.max(Number(rr.payment_balance || 0), Number(lr.payment_balance || 0)),
          total_outstanding: lr.total_outstanding,
          overdue_amount: lr.overdue_amount,
          next_due_date: lr.next_due_date || rr.next_due_date,
          last_transaction_date: lr.last_transaction_date || rr.last_transaction_date,
        }
      }
      if (extraLocalPaid > 0.005) {
        return {
          ...rr,
          payment_balance: Number(lr.payment_balance || 0),
          total_outstanding: Math.max(0, Number(rr.total_outstanding || 0) - extraLocalPaid),
          overdue_amount: Math.max(0, Number(rr.overdue_amount || 0) - extraLocalPaid),
          last_transaction_date: lr.last_transaction_date || rr.last_transaction_date,
        }
      }
      return rr
    })
    const seen = new Set(remoteRows.map(rr => rr.vendor_id))
    for (const lr of rows) {
      if (!seen.has(lr.vendor_id) && (lr.total_outstanding > 0 || lr.purchase_balance > 0)) {
        merged.push(lr)
      }
    }
    rows = merged
  }

  if (search.trim()) {
    const q = search.trim().toLowerCase()
    rows = rows.filter(r => r.vendor_name.toLowerCase().includes(q) || r.vendor_code.toLowerCase().includes(q))
  }
  return rows
}

export async function listSupplierStatement(vendorId:string,dateFrom?:string,dateTo?:string,branchId?:string,entryType?:string,outstandingOnly=false):Promise<SupplierStatement[]>{
  const remoteStmt: SupplierStatement[] = []
  if (!isBackendOffline()) {
    try {
      let q=requireSupabase().from('supplier_statement').select('*').eq('vendor_id',vendorId).order('entry_date').order('created_at').order('id');
      if(dateFrom)q=q.gte('entry_date',dateFrom);
      if(dateTo)q=q.lte('entry_date',dateTo);
      if(branchId)q=q.eq('branch_id',branchId);
      if(entryType)q=q.eq('entry_type',entryType);
      if(outstandingOnly)q=q.gt('running_balance',0);
      const{data,error}=await q;
      if (error) {
        console.error('listSupplierStatement failed:', error)
        throw new Error(error.message)
      }
      return (data ?? []) as unknown as SupplierStatement[]
    } catch (err) {
      console.error('listSupplierStatement failed:', err)
      throw err
    }
  }

  const allPurchases = getAllLocalPurchases().filter(p => p.header.vendor_id === vendorId && p.header.status === 'posted')
  if (remoteStmt.length > 0) {
    const seenRefs = new Set(remoteStmt.map(s => s.reference_number))
    const extraPurchases = allPurchases.filter(p => !seenRefs.has(p.header.purchase_number))
    if (extraPurchases.length === 0) return remoteStmt

    let running = remoteStmt[remoteStmt.length - 1]?.running_balance ?? 0
    const extraRows: SupplierStatement[] = extraPurchases.map(p => {
      const creditAmt = Number(p.header.grand_total || 0)
      const debitAmt = Number(p.header.paid_amount || 0)
      running += creditAmt - debitAmt
      return {
        id: `stmt-p-${p.header.id}`,
        vendor_id: vendorId,
        entry_date: p.header.purchase_date,
        entry_type: 'purchase',
        reference_type: 'purchase',
        reference_id: p.header.id,
        reference_number: p.header.purchase_number,
        debit_amount: debitAmt,
        credit_amount: creditAmt,
        due_date: p.header.due_date,
        notes: p.header.notes || 'Goods Received & Purchase Bill Posted',
        branch_name: p.header.branch_name,
        created_user: p.header.created_user,
        overdue: false,
        running_balance: running,
      }
    })
    return [...remoteStmt, ...extraRows]
  }
  const allReturns = getAllLocalReturns().filter(r => r.header.vendor_id === vendorId && r.header.status === 'posted')
  const storedPayments = getStoredSupplierPayments().filter(p => p.vendor_id === vendorId && p.status === 'posted')
  const vendor = MOCK_VENDORS.find(v => v.id === vendorId)

  interface RawStatementItem {
    id: string
    vendor_id: string
    entry_date: string
    entry_type: 'purchase' | 'payment' | 'purchase_return' | 'opening_balance' | 'supplier_advance' | 'reversal'
    reference_type: string
    reference_id: string
    reference_number: string
    debit_amount: number
    credit_amount: number
    due_date?: string | null
    notes?: string | null
    branch_name?: string | null
    created_user?: string | null
    overdue: boolean
    sortKey: string
  }

  const rawItems: RawStatementItem[] = []

  // 1. Opening Balance
  if (vendor && Number(vendor.current_balance || 0) > 0) {
    const openDate = new Date(Date.now() - 90 * 86400 * 1000).toISOString().slice(0, 10)
    rawItems.push({
      id: `stmt-open-${vendorId}`,
      vendor_id: vendorId,
      entry_date: openDate,
      entry_type: 'opening_balance',
      reference_type: 'opening_balance',
      reference_id: `open-${vendorId}`,
      reference_number: 'OPEN-BAL-2026',
      debit_amount: 0,
      credit_amount: Number(vendor.current_balance || 0),
      due_date: null,
      notes: 'Brought forward opening payables balance',
      branch_name: 'Main Flagship Store - Colombo 03',
      created_user: 'System Ledger',
      overdue: false,
      sortKey: `${openDate}-00`,
    })
  }

  // 2. Purchases (Bills) -> Credit (+) Payable, plus any immediate GRN payment -> Debit (-)
  for (const p of allPurchases) {
    const amt = Number(p.header.grand_total || 0)
    rawItems.push({
      id: `stmt-p-${p.header.id}`,
      vendor_id: vendorId,
      entry_date: p.header.purchase_date,
      entry_type: 'purchase',
      reference_type: 'purchase',
      reference_id: p.header.id,
      reference_number: p.header.purchase_number,
      debit_amount: 0,
      credit_amount: amt,
      due_date: p.header.due_date,
      notes: p.header.notes || 'Goods Received & Purchase Bill Posted',
      branch_name: p.header.branch_name,
      created_user: p.header.created_user,
      overdue: !!(p.header.due_date && p.header.due_date < new Date().toISOString().slice(0, 10) && Number(p.header.balance_amount || 0) > 0),
      sortKey: `${p.header.purchase_date}-10-${p.header.id}`,
    })
    const immediatePaid = Number(p.header.paid_amount || 0)
    if (immediatePaid > 0 && !storedPayments.some(sp => sp.purchase_id === p.header.id)) {
      rawItems.push({
        id: `stmt-ppay-${p.header.id}`,
        vendor_id: vendorId,
        entry_date: p.header.purchase_date,
        entry_type: 'payment',
        reference_type: 'purchase_payment',
        reference_id: p.header.id,
        reference_number: `PAY-${p.header.purchase_number}`,
        debit_amount: immediatePaid,
        credit_amount: 0,
        due_date: null,
        notes: `Settlement at GRN for ${p.header.purchase_number}`,
        branch_name: p.header.branch_name,
        created_user: p.header.created_user,
        overdue: false,
        sortKey: `${p.header.purchase_date}-15-${p.header.id}`,
      })
    }
  }

  // 3. Purchase Returns / Supplier Credit Notes -> Debit (-) Payable
  for (const r of allReturns) {
    const amt = Number(r.header.grand_total || 0)
    rawItems.push({
      id: `stmt-r-${r.header.id}`,
      vendor_id: vendorId,
      entry_date: r.header.return_date,
      entry_type: 'purchase_return',
      reference_type: 'purchase_return',
      reference_id: r.header.id,
      reference_number: r.header.return_number,
      debit_amount: amt,
      credit_amount: 0,
      due_date: null,
      notes: r.header.reason || 'Supplier Return Credit Note',
      branch_name: r.header.branch_name,
      created_user: 'Zaid (System Administrator)',
      overdue: false,
      sortKey: `${r.header.return_date}-20-${r.header.id}`,
    })
  }

  // 4. Payments Settled -> Debit (-) Payable
  for (const sp of storedPayments) {
    const amt = Number(sp.amount || 0)
    rawItems.push({
      id: `stmt-pay-${sp.id}`,
      vendor_id: vendorId,
      entry_date: sp.payment_date,
      entry_type: 'payment',
      reference_type: 'purchase_payment',
      reference_id: sp.id,
      reference_number: sp.payment_number,
      debit_amount: amt,
      credit_amount: 0,
      due_date: null,
      notes: sp.notes || `Supplier Settlement (${sp.payment_method.toUpperCase()}${sp.reference_number ? ` Ref: ${sp.reference_number}` : ''})`,
      branch_name: sp.branch_name || 'Main Flagship Store - Colombo 03',
      created_user: sp.created_user || 'Zaid (System Administrator)',
      overdue: false,
      sortKey: `${sp.payment_date}-30-${sp.id}`,
    })
  }

  // Sort chronologically
  rawItems.sort((a, b) => a.sortKey.localeCompare(b.sortKey))

  let running = 0
  let statementRows: SupplierStatement[] = rawItems.map((entry) => {
    const ext = entry as typeof entry & {
      vendor_id?: string
      reference_type?: string
      reference_id?: string
      overdue?: boolean
      branch_id?: string
      due_date?: string | null
      notes?: string | null
      branch_name?: string
      created_user?: string | null
    }
    running += ext.credit_amount - ext.debit_amount
    return {
      id: ext.id,
      vendor_id: ext.vendor_id || vendorId,
      entry_date: ext.entry_date,
      entry_type: ext.entry_type,
      reference_type: ext.reference_type || 'purchase',
      reference_id: ext.reference_id || ext.id,
      reference_number: ext.reference_number,
      debit_amount: ext.debit_amount,
      credit_amount: ext.credit_amount,
      overdue: ext.overdue ?? false,
      branch_id: ext.branch_id || '',
      due_date: ext.due_date ?? null,
      notes: ext.notes ?? null,
      branch_name: ext.branch_name || 'Main Store',
      created_user: ext.created_user ?? null,
      running_balance: running,
    }
  })

  if (dateFrom) statementRows = statementRows.filter(s => s.entry_date >= dateFrom)
  if (dateTo) statementRows = statementRows.filter(s => s.entry_date <= dateTo)
  if (entryType) statementRows = statementRows.filter(s => s.entry_type === entryType)
  if (outstandingOnly) statementRows = statementRows.filter(s => s.running_balance > 0)

  return statementRows
}

export async function listSupplierPayments():Promise<PurchasePayment[]>{
  if (!isBackendOffline()) {
    try {
      const{data,error}=await requireSupabase().from('purchase_payment_history').select('*').order('payment_date',{ascending:false}).limit(100);
      if (error) {
        console.error('listSupplierPayments failed:', error)
        throw new Error(error.message)
      }
      return (data ?? []) as unknown as PurchasePayment[]
    } catch (err) {
      console.error('listSupplierPayments failed:', err)
      throw err
    }
  }
  const purchasePayments = getAllLocalPurchases().flatMap(p => p.payments)
  const stored = getStoredSupplierPayments()
  const combined = [...stored]
  for (const pp of purchasePayments) {
    if (!combined.some(c => c.id === pp.id || c.payment_number === pp.payment_number)) {
      combined.push(pp)
    }
  }
  return combined.sort((a, b) => (b.payment_date || '').localeCompare(a.payment_date || ''))
}

export async function createSupplierPayment(input:Record<string,unknown>){
  if (!isBackendOffline()) {
    const { data, error } = await rpc('create_supplier_payment', { p_input: input })
    if (error || !data) {
      console.error('create_supplier_payment RPC failed:', error)
      throw new Error(error?.message || 'Failed to create supplier payment')
    }
    return data as PurchaseActionResult
  }

  const newId = `sp-${Date.now()}`
  const docNum = `SP-2026-${Math.floor(1000 + Math.random() * 9000)}`
  const vendorId = input.vendor_id as string
  const vendor = MOCK_VENDORS.find(v => v.id === vendorId)
  const branchId = (input.branch_id as string) || 'branch-colombo'
  const branch = MOCK_BRANCHES.find(b => b.id === branchId)

  const newPayment: PurchasePayment = {
    id: newId,
    payment_number: docNum,
    payment_date: (input.payment_date as string) || new Date().toISOString().slice(0, 10),
    payment_method: (input.payment_method as PurchasePayment['payment_method']) || 'cash',
    amount: Number(input.amount || 0),
    status: 'posted',
    reference_number: (input.reference_number as string) || null,
    notes: (input.notes as string) || null,
    vendor_id: vendorId,
    vendor_name: vendor?.name || 'Supplier',
    vendor_code: vendor?.vendor_code || 'VEND',
    branch_id: branchId,
    branch_name: branch?.name || 'Main Flagship Store - Colombo 03',
    purchase_id: (input.purchase_id as string) || null,
    bank_account_id: (input.bank_account_id as string) || null,
    clearing_status: 'cleared',
    created_user: 'Zaid (System Administrator)',
    created_at: new Date().toISOString(),
  }

  const existing = getStoredSupplierPayments()
  saveStoredSupplierPayments([newPayment, ...existing])

  return {
    id: newId,
    document_number: docNum,
    status: 'posted' as const,
    grand_total: Number(input.amount || 0),
  }
}

export async function paymentAction(action:'post'|'reverse',id:string,reason=''){
  if (!isBackendOffline()) {
    const { data, error } = await rpc(
      action === 'post' ? 'post_supplier_payment' : 'reverse_supplier_payment',
      action === 'post' ? { p_payment_id: id } : { p_payment_id: id, p_reason: reason }
    )
    if (error || !data) {
      console.error(`Supplier payment ${action} RPC failed:`, error)
      throw new Error(error?.message || `Failed to ${action} supplier payment`)
    }
    return data as PurchaseActionResult
  }

  const existing = getStoredSupplierPayments()
  const found = existing.find(p => p.id === id)
  if (found) {
    found.status = action === 'post' ? 'posted' : 'reversed'
    if (action === 'reverse') {
      found.notes = reason ? `Reversed: ${reason}` : 'Reversed'
    }
    saveStoredSupplierPayments(existing)
  }

  return {
    id,
    document_number: found?.payment_number || `SP-${id}`,
    status: action === 'post' ? ('posted' as const) : ('reversed' as const),
  }
}
