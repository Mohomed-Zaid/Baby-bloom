import dayjs from 'dayjs'
import { requireSupabase } from './client'
import { isBackendOffline } from '../lib/supabase'
import {
  listCurrentStock,
  listStockMovements,
  listStockAdjustmentDocuments,
  listStockTransferDocuments,
  type StockAdjustmentDocumentWithItems,
  type StockTransferDocumentWithItems,
} from './inventory'
import { fetchSalesReportData } from './salesReportsService'
import { getStoredProductsList } from './products'
import { getStoredWarehousesList } from './warehouses'
import { MOCK_BRANDS, MOCK_CATEGORIES, MOCK_PRODUCTS, MOCK_WAREHOUSES } from './mockData'
import type { CurrentStockRow, StockMovementRow } from '../types/inventory'

export type InventoryHealthFilter = 'all' | 'healthy' | 'low' | 'out_of_stock' | 'slow_moving'
export type AbcClass = 'A' | 'B' | 'C'

export interface InventoryReportFilters {
  dateFrom: string
  dateTo: string
  branchId?: string
  warehouseId?: string
  categoryName?: string
  health?: InventoryHealthFilter
}

export interface InventoryValuationRow {
  key: string
  productVariantId: string
  productId: string
  productCode: string
  sku: string
  barcode: string
  productName: string
  variantName: string
  categoryName: string
  brandName: string
  branchId: string
  branchName: string
  warehouseId: string
  warehouseName: string
  locationName: string
  qtyOnHand: number
  reservedQty: number
  availableQty: number
  reorderLevel: number
  minimumStock: number
  shortageQty: number
  unitCost: number
  retailPrice: number
  wholesalePrice: number
  costValue: number
  retailValue: number
  potentialMargin: number
  marginPct: number
  periodSoldQty: number
  periodSoldRevenue: number
  dailyRunRate: number
  daysOfCover: number | null
  abcClass: AbcClass
  healthStatus: 'healthy' | 'low' | 'out_of_stock'
  sharePct: number
  estReorderCost: number
}

export interface InventoryGroupSummary {
  name: string
  skuCount: number
  unitsOnHand: number
  costValue: number
  retailValue: number
  potentialMargin: number
  marginPct: number
  lowStockCount: number
  outOfStockCount: number
  sharePct: number
}

export interface InventoryLocationSummary {
  id: string
  name: string
  skuCount: number
  unitsOnHand: number
  reservedUnits: number
  costValue: number
  retailValue: number
  lowStockCount: number
  outOfStockCount: number
  sharePct: number
}

export interface MovementTypeSummary {
  movementType: string
  label: string
  entries: number
  qtyIn: number
  qtyOut: number
  totalCost: number
}

export interface InventoryReportKpis {
  totalSkus: number
  totalRows: number
  totalUnitsOnHand: number
  totalReservedUnits: number
  totalAvailableUnits: number
  totalCostValue: number
  totalRetailValue: number
  potentialGrossProfit: number
  potentialMarginPct: number
  lowStockSkus: number
  outOfStockSkus: number
  estimatedReorderSpend: number
  slowMovingSkus: number
  slowMovingValue: number
  periodUnitsIn: number
  periodUnitsOut: number
  periodSoldUnits: number
  damagedAndWriteOffCost: number
  classACount: number
  classAValue: number
  classBCount: number
  classBValue: number
  classCCount: number
  classCValue: number
}

export interface InventoryReportDataset {
  kpis: InventoryReportKpis
  stockRows: InventoryValuationRow[]
  lowAndOutRows: InventoryValuationRow[]
  slowMovingRows: InventoryValuationRow[]
  categoryBreakdown: InventoryGroupSummary[]
  brandBreakdown: InventoryGroupSummary[]
  branchBreakdown: InventoryLocationSummary[]
  warehouseBreakdown: InventoryLocationSummary[]
  movements: StockMovementRow[]
  movementSummary: MovementTypeSummary[]
  adjustmentsAndDamage: StockAdjustmentDocumentWithItems[]
  transfers: StockTransferDocumentWithItems[]
  availableCategories: string[]
  availableWarehouses: Array<{ id: string; name: string }>
}

interface ProductCatalogMeta {
  categoryName: string
  brandName: string
}

const MOVEMENT_LABELS: Record<string, string> = {
  opening_stock: 'Opening Stock',
  transfer_in: 'Transfer In',
  transfer_out: 'Transfer Out',
  adjustment_in: 'Adjustment In (+)',
  adjustment_out: 'Adjustment Out (-)',
  damaged: 'Damaged Stock',
  write_off: 'Stock Write-Off',
  stock_count_in: 'Stock Count In (+)',
  stock_count_out: 'Stock Count Out (-)',
  reversal_in: 'Reversal In',
  reversal_out: 'Reversal Out',
}

async function buildCatalogLookup(): Promise<{
  byProductId: Map<string, ProductCatalogMeta>
  byProductCode: Map<string, ProductCatalogMeta>
  bySku: Map<string, ProductCatalogMeta>
}> {
  const byProductId = new Map<string, ProductCatalogMeta>()
  const byProductCode = new Map<string, ProductCatalogMeta>()
  const bySku = new Map<string, ProductCatalogMeta>()

  const catNameById = new Map(MOCK_CATEGORIES.map((c) => [c.id, c.name]))
  const brandNameById = new Map(MOCK_BRANDS.map((b) => [b.id, b.name]))

  for (const mp of MOCK_PRODUCTS) {
    const meta: ProductCatalogMeta = {
      categoryName: mp.category_name || 'General Baby Care',
      brandName: mp.brand_name || 'Baby Bloom',
    }
    byProductId.set(mp.product_id, meta)
    if (mp.sku) bySku.set(mp.sku.trim().toUpperCase(), meta)
  }

  for (const sp of getStoredProductsList()) {
    const meta: ProductCatalogMeta = {
      categoryName: sp.category?.name || catNameById.get(sp.category_id) || 'Uncategorized',
      brandName: (sp.brand_id ? brandNameById.get(sp.brand_id) : undefined) || 'Baby Bloom',
    }
    byProductId.set(sp.id, meta)
    if (sp.product_code) byProductCode.set(sp.product_code.trim().toUpperCase(), meta)
    for (const v of sp.variants || []) {
      if (v.sku) bySku.set(v.sku.trim().toUpperCase(), meta)
    }
  }

  if (!isBackendOffline()) {
    try {
      const client = requireSupabase()
      const { data } = await client
        .from('products')
        .select('id, product_code, category:categories(name), brand:brands(name)')
        .limit(1000)

      if (data && Array.isArray(data)) {
        for (const row of data as Array<{
          id: string
          product_code?: string | null
          category?: { name?: string | null } | null
          brand?: { name?: string | null } | null
        }>) {
          const meta: ProductCatalogMeta = {
            categoryName: row.category?.name || 'Uncategorized',
            brandName: row.brand?.name || 'Baby Bloom',
          }
          byProductId.set(row.id, meta)
          if (row.product_code) byProductCode.set(row.product_code.trim().toUpperCase(), meta)
        }
      }
    } catch {
      // Fallback safely to local/mock catalog
    }
  }

  return { byProductId, byProductCode, bySku }
}

export async function listWarehousesLookup(branchId?: string): Promise<Array<{ id: string; name: string }>> {
  if (!isBackendOffline()) {
    try {
      let q = requireSupabase()
        .from('warehouses')
        .select('id, name, branch_id')
        .eq('is_active', true)
        .order('name')
      if (branchId && branchId !== 'all') q = q.eq('branch_id', branchId)
      const { data, error } = await q
      if (!error && data && data.length > 0) {
        return (data as Array<{ id: string; name: string }>).map((w) => ({ id: w.id, name: w.name }))
      }
    } catch {
      // fall through
    }
  }

  const stored = getStoredWarehousesList().filter((w) => w.is_active !== false)
  const source = stored.length > 0 ? stored : MOCK_WAREHOUSES
  const scoped = branchId && branchId !== 'all' ? source.filter((w) => w.branch_id === branchId) : source
  return (scoped.length > 0 ? scoped : source).map((w) => ({ id: w.id, name: w.name }))
}

export async function fetchInventoryReportData(
  filters: InventoryReportFilters
): Promise<InventoryReportDataset> {
  const branchParam = filters.branchId && filters.branchId !== 'all' ? filters.branchId : undefined
  const warehouseParam = filters.warehouseId && filters.warehouseId !== 'all' ? filters.warehouseId : undefined

  const [
    stockRes,
    movementsRes,
    adjustmentsRes,
    transfersRes,
    salesData,
    catalogLookup,
    warehousesList,
  ] = await Promise.all([
    listCurrentStock({
      page: 1,
      pageSize: 2000,
      branchId: branchParam,
      warehouseId: warehouseParam,
    }).catch(() => ({ rows: [] as CurrentStockRow[], count: 0 })),
    listStockMovements({
      page: 1,
      pageSize: 1000,
      branchId: branchParam,
      warehouseId: warehouseParam,
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
    }).catch(() => ({ rows: [] as StockMovementRow[], count: 0 })),
    listStockAdjustmentDocuments({
      page: 1,
      pageSize: 200,
      branchId: branchParam,
      warehouseId: warehouseParam,
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
    }).catch(() => ({ rows: [] as StockAdjustmentDocumentWithItems[], count: 0 })),
    listStockTransferDocuments({
      page: 1,
      pageSize: 200,
      sourceBranchId: branchParam,
      sourceWarehouseId: warehouseParam,
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
    }).catch(() => ({ rows: [] as StockTransferDocumentWithItems[], count: 0 })),
    fetchSalesReportData({
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
      branchId: filters.branchId,
    }).catch(() => null),
    buildCatalogLookup(),
    listWarehousesLookup(filters.branchId),
  ])

  const periodDays = Math.max(
    1,
    dayjs(filters.dateTo).isValid() && dayjs(filters.dateFrom).isValid()
      ? dayjs(filters.dateTo).diff(dayjs(filters.dateFrom), 'day') + 1
      : 30
  )

  // Map period sales velocity by product_variant_id / sku
  const salesBySkuOrVar = new Map<string, { qty: number; revenue: number }>()
  for (const prod of salesData?.productSales ?? []) {
    salesBySkuOrVar.set(prod.key, { qty: prod.qtySold, revenue: prod.netRevenue })
    if (prod.sku) {
      salesBySkuOrVar.set(prod.sku.trim().toUpperCase(), { qty: prod.qtySold, revenue: prod.netRevenue })
    }
  }

  const rawRows = stockRes.rows || []

  // First pass: construct base valuation rows (before category/health filter so category dropdown stays populated)
  const allBaseRows: InventoryValuationRow[] = rawRows.map((row) => {
    const meta =
      catalogLookup.byProductId.get(row.product_id) ||
      (row.sku ? catalogLookup.bySku.get(row.sku.trim().toUpperCase()) : undefined) ||
      (row.product_code ? catalogLookup.byProductCode.get(row.product_code.trim().toUpperCase()) : undefined)

    const categoryName = row.category_name || meta?.categoryName || 'Uncategorized'
    const brandName = row.brand_name || meta?.brandName || 'Baby Bloom'

    const qtyOnHand = Number(row.quantity_on_hand || 0)
    const reservedQty = Number(row.reserved_quantity || 0)
    const availableQty = Number(row.available_quantity ?? Math.max(0, qtyOnHand - reservedQty))
    const reorderLevel = Number(row.reorder_level || 10)
    const minimumStock = Number(row.minimum_stock || 0)
    const unitCost = Number(row.weighted_average_cost ?? row.last_inbound_cost ?? 0)
    const retailPrice = Number(row.retail_price || 0)
    const wholesalePrice = Number(row.wholesale_price || 0)

    const costValue =
      row.inventory_value != null && Number(row.inventory_value) >= 0
        ? Number(row.inventory_value)
        : qtyOnHand * unitCost
    const retailValue = qtyOnHand * retailPrice
    const potentialMargin = retailValue - costValue
    const marginPct = retailValue > 0 ? (potentialMargin / retailValue) * 100 : 0

    const shortageQty = Math.max(0, reorderLevel - availableQty)
    const estReorderCost = shortageQty * unitCost

    const saleMetric =
      salesBySkuOrVar.get(row.product_variant_id) ||
      (row.sku ? salesBySkuOrVar.get(row.sku.trim().toUpperCase()) : undefined)
    const periodSoldQty = Number(saleMetric?.qty || 0)
    const periodSoldRevenue = Number(saleMetric?.revenue || 0)
    const dailyRunRate = periodSoldQty / periodDays
    const daysOfCover = dailyRunRate > 0 ? Math.round(availableQty / dailyRunRate) : null

    const healthStatus: 'healthy' | 'low' | 'out_of_stock' =
      availableQty <= 0 ? 'out_of_stock' : row.low_stock || availableQty <= reorderLevel ? 'low' : 'healthy'

    return {
      key: `${row.product_variant_id}-${row.warehouse_id || 'wh'}-${row.stock_location_id || 'loc'}`,
      productVariantId: row.product_variant_id,
      productId: row.product_id,
      productCode: row.product_code || 'ITEM',
      sku: row.sku || row.product_code || 'SKU',
      barcode: row.barcode || '—',
      productName: row.product_name || 'Baby Bloom Item',
      variantName: row.variant_name || 'Standard',
      categoryName,
      brandName,
      branchId: row.branch_id || 'main',
      branchName: row.branch_name || 'Main Branch',
      warehouseId: row.warehouse_id || 'wh-main',
      warehouseName: row.warehouse_name || 'Central Warehouse',
      locationName: row.location_name || 'Main Rack',
      qtyOnHand,
      reservedQty,
      availableQty,
      reorderLevel,
      minimumStock,
      shortageQty,
      unitCost,
      retailPrice,
      wholesalePrice,
      costValue,
      retailValue,
      potentialMargin,
      marginPct,
      periodSoldQty,
      periodSoldRevenue,
      dailyRunRate,
      daysOfCover,
      abcClass: 'C',
      healthStatus,
      sharePct: 0,
      estReorderCost,
    }
  })

  const availableCategories = Array.from(new Set(allBaseRows.map((r) => r.categoryName))).sort()

  // Apply category & health filters
  let filteredRows = allBaseRows
  if (filters.categoryName && filters.categoryName !== 'all') {
    filteredRows = filteredRows.filter((r) => r.categoryName === filters.categoryName)
  }
  if (filters.health && filters.health !== 'all') {
    if (filters.health === 'slow_moving') {
      filteredRows = filteredRows.filter((r) => r.qtyOnHand > 0 && r.periodSoldQty === 0)
    } else {
      filteredRows = filteredRows.filter((r) => r.healthStatus === filters.health)
    }
  }

  // Sort descending by costValue for ABC classification & share %
  const sortedByValue = [...filteredRows].sort((a, b) => b.costValue - a.costValue)
  const totalCostValue = sortedByValue.reduce((acc, r) => acc + r.costValue, 0)

  let cumulativeVal = 0
  let classACount = 0
  let classAValue = 0
  let classBCount = 0
  let classBValue = 0
  let classCCount = 0
  let classCValue = 0

  const stockRows: InventoryValuationRow[] = sortedByValue.map((row) => {
    const sharePct = totalCostValue > 0 ? (row.costValue / totalCostValue) * 100 : 0
    const prevCumPct = totalCostValue > 0 ? (cumulativeVal / totalCostValue) * 100 : 0
    cumulativeVal += row.costValue

    let abcClass: AbcClass = 'C'
    if (row.costValue > 0 && prevCumPct < 80) {
      abcClass = 'A'
      classACount += 1
      classAValue += row.costValue
    } else if (row.costValue > 0 && prevCumPct < 95) {
      abcClass = 'B'
      classBCount += 1
      classBValue += row.costValue
    } else {
      abcClass = 'C'
      classCCount += 1
      classCValue += row.costValue
    }

    return {
      ...row,
      abcClass,
      sharePct,
    }
  })

  const lowAndOutRows = stockRows
    .filter((r) => r.healthStatus === 'low' || r.healthStatus === 'out_of_stock')
    .sort((a, b) => b.shortageQty - a.shortageQty || a.availableQty - b.availableQty)

  const slowMovingRows = stockRows
    .filter((r) => r.qtyOnHand > 0 && r.periodSoldQty === 0)
    .sort((a, b) => b.costValue - a.costValue)

  // Group breakdown builder (Category & Brand)
  const buildGroupSummary = (
    pickName: (r: InventoryValuationRow) => string
  ): InventoryGroupSummary[] => {
    const map = new Map<
      string,
      {
        skuIds: Set<string>
        unitsOnHand: number
        costValue: number
        retailValue: number
        lowStockCount: number
        outOfStockCount: number
      }
    >()

    for (const r of stockRows) {
      const name = pickName(r)
      const entry = map.get(name) ?? {
        skuIds: new Set<string>(),
        unitsOnHand: 0,
        costValue: 0,
        retailValue: 0,
        lowStockCount: 0,
        outOfStockCount: 0,
      }
      entry.skuIds.add(r.productVariantId)
      entry.unitsOnHand += r.qtyOnHand
      entry.costValue += r.costValue
      entry.retailValue += r.retailValue
      if (r.healthStatus === 'low') entry.lowStockCount += 1
      if (r.healthStatus === 'out_of_stock') entry.outOfStockCount += 1
      map.set(name, entry)
    }

    return Array.from(map.entries())
      .map(([name, val]) => {
        const margin = val.retailValue - val.costValue
        return {
          name,
          skuCount: val.skuIds.size,
          unitsOnHand: val.unitsOnHand,
          costValue: val.costValue,
          retailValue: val.retailValue,
          potentialMargin: margin,
          marginPct: val.retailValue > 0 ? (margin / val.retailValue) * 100 : 0,
          lowStockCount: val.lowStockCount,
          outOfStockCount: val.outOfStockCount,
          sharePct: totalCostValue > 0 ? (val.costValue / totalCostValue) * 100 : 0,
        }
      })
      .sort((a, b) => b.costValue - a.costValue)
  }

  const categoryBreakdown = buildGroupSummary((r) => r.categoryName)
  const brandBreakdown = buildGroupSummary((r) => r.brandName)

  const buildLocationSummary = (
    pickLoc: (r: InventoryValuationRow) => { id: string; name: string }
  ): InventoryLocationSummary[] => {
    const map = new Map<
      string,
      {
        id: string
        name: string
        skuIds: Set<string>
        unitsOnHand: number
        reservedUnits: number
        costValue: number
        retailValue: number
        lowStockCount: number
        outOfStockCount: number
      }
    >()

    for (const r of stockRows) {
      const { id, name } = pickLoc(r)
      const entry = map.get(id) ?? {
        id,
        name,
        skuIds: new Set<string>(),
        unitsOnHand: 0,
        reservedUnits: 0,
        costValue: 0,
        retailValue: 0,
        lowStockCount: 0,
        outOfStockCount: 0,
      }
      entry.skuIds.add(r.productVariantId)
      entry.unitsOnHand += r.qtyOnHand
      entry.reservedUnits += r.reservedQty
      entry.costValue += r.costValue
      entry.retailValue += r.retailValue
      if (r.healthStatus === 'low') entry.lowStockCount += 1
      if (r.healthStatus === 'out_of_stock') entry.outOfStockCount += 1
      map.set(id, entry)
    }

    return Array.from(map.values())
      .map((val) => ({
        id: val.id,
        name: val.name,
        skuCount: val.skuIds.size,
        unitsOnHand: val.unitsOnHand,
        reservedUnits: val.reservedUnits,
        costValue: val.costValue,
        retailValue: val.retailValue,
        lowStockCount: val.lowStockCount,
        outOfStockCount: val.outOfStockCount,
        sharePct: totalCostValue > 0 ? (val.costValue / totalCostValue) * 100 : 0,
      }))
      .sort((a, b) => b.costValue - a.costValue)
  }

  const branchBreakdown = buildLocationSummary((r) => ({ id: r.branchId, name: r.branchName }))
  const warehouseBreakdown = buildLocationSummary((r) => ({ id: r.warehouseId, name: r.warehouseName }))

  // Movements & adjustments summaries
  const movements = movementsRes.rows || []
  const movSummaryMap = new Map<string, MovementTypeSummary>()
  for (const m of movements) {
    const t = m.movement_type || 'adjustment_in'
    const existing = movSummaryMap.get(t) ?? {
      movementType: t,
      label: MOVEMENT_LABELS[t] || t.replaceAll('_', ' '),
      entries: 0,
      qtyIn: 0,
      qtyOut: 0,
      totalCost: 0,
    }
    existing.entries += 1
    existing.qtyIn += Number(m.quantity_in || 0)
    existing.qtyOut += Number(m.quantity_out || 0)
    existing.totalCost += Number(m.total_cost || 0)
    movSummaryMap.set(t, existing)
  }
  const movementSummary = Array.from(movSummaryMap.values()).sort((a, b) => b.totalCost - a.totalCost)

  const adjustmentsAndDamage = (adjustmentsRes.rows || []).filter(
    (doc) => doc.status !== 'cancelled' && doc.status !== 'rejected'
  )
  const transfers = (transfersRes.rows || []).filter(
    (doc) => doc.status !== 'cancelled' && doc.status !== 'rejected'
  )

  const damagedAndWriteOffCost = adjustmentsAndDamage
    .filter((d) => d.document_type === 'damaged_stock' || d.document_type === 'stock_write_off')
    .reduce((acc, d) => acc + Number(d.total_cost || 0), 0)

  // KPIs
  const uniqueSkus = new Set(stockRows.map((r) => r.productVariantId)).size
  const totalUnitsOnHand = stockRows.reduce((acc, r) => acc + r.qtyOnHand, 0)
  const totalReservedUnits = stockRows.reduce((acc, r) => acc + r.reservedQty, 0)
  const totalAvailableUnits = stockRows.reduce((acc, r) => acc + r.availableQty, 0)
  const totalRetailValue = stockRows.reduce((acc, r) => acc + r.retailValue, 0)
  const potentialGrossProfit = totalRetailValue - totalCostValue
  const potentialMarginPct = totalRetailValue > 0 ? (potentialGrossProfit / totalRetailValue) * 100 : 0
  const lowStockSkus = stockRows.filter((r) => r.healthStatus === 'low').length
  const outOfStockSkus = stockRows.filter((r) => r.healthStatus === 'out_of_stock').length
  const estimatedReorderSpend = lowAndOutRows.reduce((acc, r) => acc + r.estReorderCost, 0)
  const slowMovingSkus = slowMovingRows.length
  const slowMovingValue = slowMovingRows.reduce((acc, r) => acc + r.costValue, 0)
  const periodUnitsIn = movements.reduce((acc, m) => acc + Number(m.quantity_in || 0), 0)
  const periodUnitsOut = movements.reduce((acc, m) => acc + Number(m.quantity_out || 0), 0)
  const periodSoldUnits = salesData?.kpis.totalUnitsSold ?? 0

  const kpis: InventoryReportKpis = {
    totalSkus: uniqueSkus,
    totalRows: stockRows.length,
    totalUnitsOnHand,
    totalReservedUnits,
    totalAvailableUnits,
    totalCostValue,
    totalRetailValue,
    potentialGrossProfit,
    potentialMarginPct,
    lowStockSkus,
    outOfStockSkus,
    estimatedReorderSpend,
    slowMovingSkus,
    slowMovingValue,
    periodUnitsIn,
    periodUnitsOut,
    periodSoldUnits,
    damagedAndWriteOffCost,
    classACount,
    classAValue,
    classBCount,
    classBValue,
    classCCount,
    classCValue,
  }

  return {
    kpis,
    stockRows,
    lowAndOutRows,
    slowMovingRows,
    categoryBreakdown,
    brandBreakdown,
    branchBreakdown,
    warehouseBreakdown,
    movements,
    movementSummary,
    adjustmentsAndDamage,
    transfers,
    availableCategories,
    availableWarehouses: warehousesList,
  }
}
