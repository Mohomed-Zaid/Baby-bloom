import dayjs from 'dayjs'
import { requireSupabase } from './client'
import { isBackendOffline } from '../lib/supabase'
import {
  listPurchases,
  listReturns,
  listSupplierBalances,
  getAllLocalPurchases,
} from './purchasing'
import { getStoredProductsList } from './products'
import { MOCK_BRANDS, MOCK_CATEGORIES, MOCK_PRODUCTS } from './mockData'
import { colomboNow } from '../lib/dates'
import type {
  PurchaseItemRow,
  PurchasePayment,
  PurchaseReturnRow,
  PurchaseRow,
  SupplierBalance,
} from '../types/purchasing'

export type PurchaseReportTypeFilter = 'all' | 'cash' | 'credit' | 'mixed'
export type PurchaseReportStatusFilter = 'active' | 'paid' | 'partial' | 'unpaid' | 'pending' | 'cancelled'

export interface PurchaseReportFilters {
  dateFrom: string
  dateTo: string
  branchId?: string
  vendorId?: string
  purchaseType?: PurchaseReportTypeFilter
  status?: PurchaseReportStatusFilter
}

export interface PurchaseReportRow {
  id: string
  purchaseNumber: string
  vendorInvoiceNumber: string
  date: string
  dueDate: string
  isOverdue: boolean
  vendorId: string
  vendorName: string
  vendorCode: string
  branchId: string
  branchName: string
  warehouseId: string
  warehouseName: string
  purchaseType: string
  status: string
  paymentStatus: string
  itemCount: number
  unitsReceived: number
  freeUnits: number
  subtotal: number
  discountTotal: number
  taxTotal: number
  shippingCost: number
  otherCost: number
  landedExtras: number
  grandTotal: number
  paidAmount: number
  balanceAmount: number
  cashAmount: number
  bankAmount: number
  chequeAmount: number
  cardAmount: number
  onlineAmount: number
  advanceAmount: number
  createdUser: string
  items: PurchaseItemRow[]
  payments: PurchasePayment[]
}

export interface PurchaseTrendPoint {
  date: string
  label: string
  grossPurchases: number
  returns: number
  netPurchases: number
  paid: number
  credit: number
  landedExtras: number
  bills: number
  units: number
}

export interface ProductPurchaseSummary {
  key: string
  sku: string
  productName: string
  variantName: string
  categoryName: string
  brandName: string
  qtyPurchased: number
  freeQty: number
  totalSpend: number
  avgUnitCost: number
  minUnitCost: number
  maxUnitCost: number
  lastUnitCost: number
  lastPurchaseDate: string
  poCount: number
  supplierCount: number
  sharePct: number
}

export interface GroupPurchaseSummary {
  name: string
  skuCount: number
  qtyPurchased: number
  freeQty: number
  totalSpend: number
  sharePct: number
}

export interface VendorPurchaseSummary {
  vendorId: string
  vendorName: string
  vendorCode: string
  poCount: number
  unitsReceived: number
  grossSpend: number
  returnsTotal: number
  netSpend: number
  totalPaid: number
  periodPayable: number
  liveTotalOutstanding: number
  liveOverdueAmount: number
  avgPoValue: number
  lastPurchaseDate: string
  sharePct: number
}

export interface LocationPurchaseSummary {
  id: string
  name: string
  poCount: number
  unitsReceived: number
  grossSpend: number
  returnsTotal: number
  netSpend: number
  paid: number
  payable: number
  landedExtras: number
  sharePct: number
}

export interface PurchaseReportKpis {
  grossPurchases: number
  purchaseReturnsTotal: number
  netPurchases: number
  totalDiscounts: number
  totalTax: number
  totalShipping: number
  totalOtherCost: number
  totalLandedExtras: number
  totalPaid: number
  outstandingPayable: number
  overduePayable: number
  settlementRatePct: number
  purchaseCount: number
  pendingCount: number
  returnCount: number
  totalUnitsReceived: number
  freeUnitsReceived: number
  averagePoValue: number
  cancelledCount: number
  cancelledAmount: number
  returnRatePct: number
  cashTotal: number
  bankTotal: number
  cardTotal: number
  chequeTotal: number
  onlineTotal: number
  advanceTotal: number
  creditTotal: number
}

export interface PurchaseReportDataset {
  kpis: PurchaseReportKpis
  purchases: PurchaseReportRow[]
  returns: PurchaseReturnRow[]
  dailyTrend: PurchaseTrendPoint[]
  productPurchases: ProductPurchaseSummary[]
  categoryPurchases: GroupPurchaseSummary[]
  brandPurchases: GroupPurchaseSummary[]
  vendorPurchases: VendorPurchaseSummary[]
  branchPurchases: LocationPurchaseSummary[]
  warehousePurchases: LocationPurchaseSummary[]
}

interface ProductMeta {
  productId: string
  categoryName: string
  brandName: string
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size))
  }
  return chunks
}

async function buildProductMetaLookup(): Promise<{
  byVariantId: Map<string, ProductMeta>
  bySku: Map<string, ProductMeta>
  byProductCode: Map<string, ProductMeta>
  byName: Map<string, ProductMeta>
}> {
  const byVariantId = new Map<string, ProductMeta>()
  const bySku = new Map<string, ProductMeta>()
  const byProductCode = new Map<string, ProductMeta>()
  const byName = new Map<string, ProductMeta>()

  const catNameById = new Map(MOCK_CATEGORIES.map((c) => [c.id, c.name]))
  const brandNameById = new Map(MOCK_BRANDS.map((b) => [b.id, b.name]))

  for (const mp of MOCK_PRODUCTS) {
    const meta: ProductMeta = {
      productId: mp.product_id,
      categoryName: mp.category_name || 'General Baby Care',
      brandName: mp.brand_name || 'Baby Bloom',
    }
    byVariantId.set(mp.id, meta)
    if (mp.sku) bySku.set(mp.sku.trim().toUpperCase(), meta)
    if (mp.product_name) byName.set(mp.product_name.trim().toLowerCase(), meta)
  }

  for (const sp of getStoredProductsList()) {
    const catName = sp.category?.name || catNameById.get(sp.category_id) || 'Uncategorized'
    const brandName = (sp.brand_id ? brandNameById.get(sp.brand_id) : undefined) || 'Baby Bloom'
    const baseMeta: ProductMeta = {
      productId: sp.id,
      categoryName: catName,
      brandName,
    }
    if (sp.product_code) byProductCode.set(sp.product_code.trim().toUpperCase(), baseMeta)
    if (sp.name) byName.set(sp.name.trim().toLowerCase(), baseMeta)
    for (const v of sp.variants || []) {
      byVariantId.set(v.id, baseMeta)
      if (v.sku) bySku.set(v.sku.trim().toUpperCase(), baseMeta)
    }
  }

  if (!isBackendOffline()) {
    try {
      const client = requireSupabase()
      const { data: prodRows } = await client
        .from('products')
        .select('id, product_code, name, category:categories(name), brand:brands(name)')
        .limit(1000)

      if (prodRows && Array.isArray(prodRows)) {
        for (const raw of prodRows as Array<{
          id: string
          product_code?: string | null
          name?: string | null
          category?: { name?: string | null } | null
          brand?: { name?: string | null } | null
        }>) {
          const meta: ProductMeta = {
            productId: raw.id,
            categoryName: raw.category?.name || 'Uncategorized',
            brandName: raw.brand?.name || 'Baby Bloom',
          }
          if (raw.product_code) byProductCode.set(raw.product_code.trim().toUpperCase(), meta)
          if (raw.name) byName.set(raw.name.trim().toLowerCase(), meta)
        }
      }

      const { data: varRows } = await client
        .from('product_variants')
        .select('id, product_id, sku')
        .limit(2000)

      if (varRows && Array.isArray(varRows)) {
        const prodMetaById = new Map<string, ProductMeta>()
        for (const m of byProductCode.values()) prodMetaById.set(m.productId, m)
        for (const m of byName.values()) {
          if (!prodMetaById.has(m.productId)) prodMetaById.set(m.productId, m)
        }
        for (const rawV of varRows as Array<{ id: string; product_id?: string | null; sku?: string | null }>) {
          const parentMeta = rawV.product_id ? prodMetaById.get(rawV.product_id) : undefined
          if (parentMeta) {
            byVariantId.set(rawV.id, parentMeta)
            if (rawV.sku) bySku.set(rawV.sku.trim().toUpperCase(), parentMeta)
          }
        }
      }
    } catch {
      // Fallback to local/mock product lookup cleanly
    }
  }

  return { byVariantId, bySku, byProductCode, byName }
}

export async function fetchPurchaseReportData(filters: PurchaseReportFilters): Promise<PurchaseReportDataset> {
  const branchParam = filters.branchId && filters.branchId !== 'all' ? filters.branchId : undefined
  const vendorParam = filters.vendorId && filters.vendorId !== 'all' ? filters.vendorId : undefined
  const todayColomboStr = colomboNow().format('YYYY-MM-DD')

  const [purchasesRes, returnsRes, supplierBalances, productLookup] = await Promise.all([
    listPurchases({
      page: 1,
      pageSize: 1000,
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
      branchId: branchParam,
      vendorId: vendorParam,
    }).catch(() => ({ rows: [] as PurchaseRow[], count: 0 })),
    listReturns({
      page: 1,
      pageSize: 500,
      branchId: branchParam,
      vendorId: vendorParam,
    }).catch(() => ({ rows: [] as PurchaseReturnRow[], count: 0 })),
    listSupplierBalances('').catch(() => [] as SupplierBalance[]),
    buildProductMetaLookup(),
  ])

  const liveBalanceByVendor = new Map<string, SupplierBalance>()
  for (const sb of supplierBalances) {
    liveBalanceByVendor.set(sb.vendor_id, sb)
  }

  const allFetchedPurchases = purchasesRes.rows || []
  const cancelledRaw = allFetchedPurchases.filter(
    (p) => p.status === 'cancelled' || p.status === 'reversed'
  )
  const pendingRaw = allFetchedPurchases.filter(
    (p) => p.status === 'draft' || p.status === 'submitted' || p.status === 'approved'
  )
  const postedRaw = allFetchedPurchases.filter((p) => p.status === 'posted')

  let scopedPurchases: PurchaseRow[]
  if (filters.status === 'cancelled') {
    scopedPurchases = cancelledRaw
  } else if (filters.status === 'pending') {
    scopedPurchases = pendingRaw
  } else {
    scopedPurchases = postedRaw
  }

  if (filters.purchaseType && filters.purchaseType !== 'all') {
    scopedPurchases = scopedPurchases.filter((p) => p.purchase_type === filters.purchaseType)
  }

  // Seed items and payments from local storage purchases first
  const itemsMap = new Map<string, PurchaseItemRow[]>()
  const paymentsMap = new Map<string, PurchasePayment[]>()
  for (const local of getAllLocalPurchases()) {
    if (local.items?.length) itemsMap.set(local.header.id, local.items)
    if (local.payments?.length) paymentsMap.set(local.header.id, local.payments)
  }

  // Enrich items and payments from Supabase in chunks of 200
  const purchaseIds = scopedPurchases.map((p) => p.id).filter(Boolean)
  if (!isBackendOffline() && purchaseIds.length > 0) {
    const client = requireSupabase()
    for (const chunk of chunkArray(purchaseIds, 200)) {
      try {
        const { data: itemDetails, error: itemErr } = await client
          .from('purchase_item_details')
          .select('*')
          .in('purchase_id', chunk)

        let resolvedItems = itemDetails as unknown as PurchaseItemRow[] | null
        if (itemErr) {
          const { data: baseItems } = await client
            .from('purchase_items')
            .select('*')
            .in('purchase_id', chunk)
          resolvedItems = baseItems as unknown as PurchaseItemRow[] | null
        }

        if (resolvedItems && resolvedItems.length > 0) {
          const grouped = new Map<string, PurchaseItemRow[]>()
          for (const row of resolvedItems) {
            if (!row.purchase_id) continue
            const arr = grouped.get(row.purchase_id) ?? []
            arr.push(row)
            grouped.set(row.purchase_id, arr)
          }
          for (const [pId, rows] of grouped.entries()) {
            itemsMap.set(pId, rows)
          }
        }
      } catch {
        // Keep cached local items
      }

      try {
        const { data: remotePayments, error: payErr } = await client
          .from('purchase_payment_history')
          .select('*')
          .in('purchase_id', chunk)

        if (!payErr && remotePayments) {
          for (const pm of remotePayments as unknown as PurchasePayment[]) {
            if (!pm.purchase_id || pm.status === 'reversed') continue
            const existing = paymentsMap.get(pm.purchase_id) ?? []
            if (!existing.some((x) => x.id === pm.id)) {
              paymentsMap.set(pm.purchase_id, [...existing, pm])
            }
          }
        }
      } catch {
        // Keep cached local payments
      }
    }
  }

  // Normalize purchase rows
  let builtPurchases: PurchaseReportRow[] = scopedPurchases.map((p) => {
    const pItems = itemsMap.get(p.id) ?? []
    const pPayments = paymentsMap.get(p.id) ?? []

    let cashAmount = 0
    let bankAmount = 0
    let chequeAmount = 0
    let cardAmount = 0
    let onlineAmount = 0
    let advanceAmount = 0

    if (pPayments.length > 0) {
      for (const pm of pPayments) {
        if (pm.status === 'reversed') continue
        const amt = Number(pm.amount || 0)
        if (pm.payment_method === 'cash') cashAmount += amt
        else if (pm.payment_method === 'bank') bankAmount += amt
        else if (pm.payment_method === 'cheque') chequeAmount += amt
        else if (pm.payment_method === 'card') cardAmount += amt
        else if (pm.payment_method === 'online') onlineAmount += amt
        else if (pm.payment_method === 'supplier_advance') advanceAmount += amt
      }
    } else {
      const paidAmt = Number(p.paid_amount || 0)
      if (paidAmt > 0 && p.purchase_type === 'cash') {
        cashAmount = paidAmt
      } else if (paidAmt > 0) {
        bankAmount = paidAmt
      }
    }

    const grandTotal = Number(p.grand_total || 0)
    const subtotal = Number(p.subtotal ?? grandTotal)
    const discountTotal = Number(p.item_discount_total || 0) + Number(p.bill_discount_amount || 0)
    const taxTotal = Number(p.tax_total || 0)
    const shippingCost = Number(p.shipping_cost || 0)
    const otherCost = Number(p.other_cost || 0)
    const landedExtras = shippingCost + otherCost
    const paymentSum = cashAmount + bankAmount + chequeAmount + cardAmount + onlineAmount + advanceAmount
    const paidAmount = paymentSum > 0 ? paymentSum : Number(p.paid_amount || 0)
    const balanceAmount = Number(p.balance_amount ?? Math.max(0, grandTotal - paidAmount))
    const resolvedPaymentStatus =
      p.payment_status ||
      (balanceAmount <= 0.01 ? 'paid' : paidAmount > 0 ? 'partial' : 'unpaid')

    let unitsReceived = 0
    let freeUnits = 0
    for (const item of pItems) {
      unitsReceived += Number(item.quantity || 0)
      freeUnits += Number(item.free_quantity || 0)
    }

    const dateStr = (p.purchase_date || filters.dateFrom).slice(0, 10)
    const dueStr = (p.due_date || '').slice(0, 10)
    const isOverdue =
      p.status === 'posted' &&
      balanceAmount > 0.01 &&
      dueStr !== '' &&
      dueStr < todayColomboStr

    return {
      id: p.id,
      purchaseNumber: p.purchase_number,
      vendorInvoiceNumber: p.vendor_invoice_number || '—',
      date: dateStr,
      dueDate: dueStr || '—',
      isOverdue,
      vendorId: p.vendor_id,
      vendorName: p.vendor_name || 'Unknown Supplier',
      vendorCode: p.vendor_code || 'VEND',
      branchId: p.branch_id || 'main',
      branchName: p.branch_name || 'Main Branch',
      warehouseId: p.warehouse_id || 'wh-main',
      warehouseName: p.warehouse_name || 'Central Warehouse',
      purchaseType: p.purchase_type || 'credit',
      status: p.status,
      paymentStatus: resolvedPaymentStatus,
      itemCount: pItems.length,
      unitsReceived,
      freeUnits,
      subtotal,
      discountTotal,
      taxTotal,
      shippingCost,
      otherCost,
      landedExtras,
      grandTotal,
      paidAmount,
      balanceAmount,
      cashAmount,
      bankAmount,
      chequeAmount,
      cardAmount,
      onlineAmount,
      advanceAmount,
      createdUser: p.created_user || 'Procurement Team',
      items: pItems,
      payments: pPayments,
    }
  })

  if (filters.status === 'paid' || filters.status === 'partial' || filters.status === 'unpaid') {
    builtPurchases = builtPurchases.filter((row) => row.paymentStatus === filters.status)
  }

  // Filter purchase returns by date range & non-void status
  const activeReturns: PurchaseReturnRow[] = (returnsRes.rows || []).filter((ret) => {
    if (ret.status === 'draft' || ret.status === 'cancelled' || ret.status === 'reversed') return false
    const rDate = (ret.return_date || '').slice(0, 10)
    if (filters.dateFrom && rDate < filters.dateFrom) return false
    if (filters.dateTo && rDate > filters.dateTo) return false
    return true
  })

  // KPI calculations
  const grossPurchases = builtPurchases.reduce((acc, r) => acc + r.grandTotal, 0)
  const totalDiscounts = builtPurchases.reduce((acc, r) => acc + r.discountTotal, 0)
  const totalTax = builtPurchases.reduce((acc, r) => acc + r.taxTotal, 0)
  const totalShipping = builtPurchases.reduce((acc, r) => acc + r.shippingCost, 0)
  const totalOtherCost = builtPurchases.reduce((acc, r) => acc + r.otherCost, 0)
  const totalLandedExtras = totalShipping + totalOtherCost
  const cashTotal = builtPurchases.reduce((acc, r) => acc + r.cashAmount, 0)
  const bankTotal = builtPurchases.reduce((acc, r) => acc + r.bankAmount, 0)
  const cardTotal = builtPurchases.reduce((acc, r) => acc + r.cardAmount, 0)
  const chequeTotal = builtPurchases.reduce((acc, r) => acc + r.chequeAmount, 0)
  const onlineTotal = builtPurchases.reduce((acc, r) => acc + r.onlineAmount, 0)
  const advanceTotal = builtPurchases.reduce((acc, r) => acc + r.advanceAmount, 0)
  const totalPaid = builtPurchases.reduce((acc, r) => acc + r.paidAmount, 0)
  const outstandingPayable = builtPurchases.reduce((acc, r) => acc + r.balanceAmount, 0)
  const overduePayable = builtPurchases.filter((r) => r.isOverdue).reduce((acc, r) => acc + r.balanceAmount, 0)
  const totalUnitsReceived = builtPurchases.reduce((acc, r) => acc + r.unitsReceived, 0)
  const freeUnitsReceived = builtPurchases.reduce((acc, r) => acc + r.freeUnits, 0)

  const purchaseReturnsTotal =
    filters.status === 'cancelled' || filters.status === 'pending'
      ? 0
      : activeReturns.reduce((acc, r) => acc + Number(r.grand_total || 0), 0)

  const netPurchases = grossPurchases - purchaseReturnsTotal
  const settlementRatePct = grossPurchases > 0 ? Math.min(100, (totalPaid / grossPurchases) * 100) : 0
  const purchaseCount = builtPurchases.length
  const averagePoValue = purchaseCount > 0 ? grossPurchases / purchaseCount : 0
  const returnRatePct = grossPurchases > 0 ? (purchaseReturnsTotal / grossPurchases) * 100 : 0
  const cancelledCount = cancelledRaw.length
  const cancelledAmount = cancelledRaw.reduce((acc, p) => acc + Number(p.grand_total || 0), 0)

  const kpis: PurchaseReportKpis = {
    grossPurchases,
    purchaseReturnsTotal,
    netPurchases,
    totalDiscounts,
    totalTax,
    totalShipping,
    totalOtherCost,
    totalLandedExtras,
    totalPaid,
    outstandingPayable,
    overduePayable,
    settlementRatePct,
    purchaseCount,
    pendingCount: pendingRaw.length,
    returnCount: activeReturns.length,
    totalUnitsReceived,
    freeUnitsReceived,
    averagePoValue,
    cancelledCount,
    cancelledAmount,
    returnRatePct,
    cashTotal,
    bankTotal,
    cardTotal,
    chequeTotal,
    onlineTotal,
    advanceTotal,
    creditTotal: outstandingPayable,
  }

  // Daily trend
  const trendMap = new Map<string, PurchaseTrendPoint>()
  const startDay = dayjs(filters.dateFrom)
  const endDay = dayjs(filters.dateTo)
  if (startDay.isValid() && endDay.isValid()) {
    const diffDays = endDay.diff(startDay, 'day')
    if (diffDays >= 0 && diffDays <= 62) {
      for (let d = 0; d <= diffDays; d++) {
        const cur = startDay.add(d, 'day')
        const dateKey = cur.format('YYYY-MM-DD')
        trendMap.set(dateKey, {
          date: dateKey,
          label: cur.format('DD MMM'),
          grossPurchases: 0,
          returns: 0,
          netPurchases: 0,
          paid: 0,
          credit: 0,
          landedExtras: 0,
          bills: 0,
          units: 0,
        })
      }
    }
  }

  const ensureTrendBucket = (dateStr: string): PurchaseTrendPoint => {
    const key = dateStr.slice(0, 10)
    const existing = trendMap.get(key)
    if (existing) return existing
    const parsed = dayjs(key)
    const bucket: PurchaseTrendPoint = {
      date: key,
      label: parsed.isValid() ? parsed.format('DD MMM') : key,
      grossPurchases: 0,
      returns: 0,
      netPurchases: 0,
      paid: 0,
      credit: 0,
      landedExtras: 0,
      bills: 0,
      units: 0,
    }
    trendMap.set(key, bucket)
    return bucket
  }

  for (const po of builtPurchases) {
    const bucket = ensureTrendBucket(po.date)
    bucket.grossPurchases += po.grandTotal
    bucket.paid += po.paidAmount
    bucket.credit += po.balanceAmount
    bucket.landedExtras += po.landedExtras
    bucket.bills += 1
    bucket.units += po.unitsReceived
  }
  for (const ret of activeReturns) {
    const bucket = ensureTrendBucket((ret.return_date || filters.dateFrom).slice(0, 10))
    bucket.returns += Number(ret.grand_total || 0)
  }

  const dailyTrend = Array.from(trendMap.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((pt) => ({
      ...pt,
      netPurchases: pt.grossPurchases - pt.returns,
    }))

  // Product / Item Cost, Category & Brand Aggregations
  const prodMap = new Map<
    string,
    ProductPurchaseSummary & { poIds: Set<string>; vendorIds: Set<string> }
  >()
  const catMap = new Map<
    string,
    { skuKeys: Set<string>; qtyPurchased: number; freeQty: number; totalSpend: number }
  >()
  const brandMap = new Map<
    string,
    { skuKeys: Set<string>; qtyPurchased: number; freeQty: number; totalSpend: number }
  >()

  let totalItemSpend = 0

  for (const po of builtPurchases) {
    for (const item of po.items) {
      const qty = Number(item.quantity || 0)
      const freeQty = Number(item.free_quantity || 0)
      const effectiveCost = Number(item.final_unit_cost ?? item.unit_cost ?? 0)
      const spend = Number(
        item.line_total ?? Math.max(0, qty * Number(item.unit_cost || 0) - Number(item.discount_amount || 0))
      )

      const meta =
        productLookup.byVariantId.get(item.product_variant_id) ||
        (item.sku ? productLookup.bySku.get(item.sku.trim().toUpperCase()) : undefined) ||
        (item.product_code ? productLookup.byProductCode.get(item.product_code.trim().toUpperCase()) : undefined) ||
        (item.product_name ? productLookup.byName.get(item.product_name.trim().toLowerCase()) : undefined)

      const categoryName = meta?.categoryName || 'Uncategorized'
      const brandName = meta?.brandName || 'Baby Bloom'
      const skuKey = item.product_variant_id || item.sku || item.product_code || item.product_name

      totalItemSpend += spend

      const existingProd = prodMap.get(skuKey)
      if (existingProd) {
        existingProd.qtyPurchased += qty
        existingProd.freeQty += freeQty
        existingProd.totalSpend += spend
        if (effectiveCost > 0) {
          existingProd.minUnitCost =
            existingProd.minUnitCost > 0 ? Math.min(existingProd.minUnitCost, effectiveCost) : effectiveCost
          existingProd.maxUnitCost = Math.max(existingProd.maxUnitCost, effectiveCost)
        }
        if (po.date >= existingProd.lastPurchaseDate) {
          existingProd.lastPurchaseDate = po.date
          if (effectiveCost > 0) existingProd.lastUnitCost = effectiveCost
        }
        existingProd.poIds.add(po.id)
        if (po.vendorId) existingProd.vendorIds.add(po.vendorId)
      } else {
        prodMap.set(skuKey, {
          key: skuKey,
          sku: item.sku || item.product_code || 'SKU',
          productName: item.product_name || 'Baby Bloom Item',
          variantName: item.variant_name || 'Standard',
          categoryName,
          brandName,
          qtyPurchased: qty,
          freeQty,
          totalSpend: spend,
          avgUnitCost: effectiveCost,
          minUnitCost: effectiveCost,
          maxUnitCost: effectiveCost,
          lastUnitCost: effectiveCost,
          lastPurchaseDate: po.date,
          poCount: 1,
          supplierCount: po.vendorId ? 1 : 0,
          sharePct: 0,
          poIds: new Set([po.id]),
          vendorIds: new Set(po.vendorId ? [po.vendorId] : []),
        })
      }

      const catEntry = catMap.get(categoryName) ?? {
        skuKeys: new Set<string>(),
        qtyPurchased: 0,
        freeQty: 0,
        totalSpend: 0,
      }
      catEntry.skuKeys.add(skuKey)
      catEntry.qtyPurchased += qty
      catEntry.freeQty += freeQty
      catEntry.totalSpend += spend
      catMap.set(categoryName, catEntry)

      const brandEntry = brandMap.get(brandName) ?? {
        skuKeys: new Set<string>(),
        qtyPurchased: 0,
        freeQty: 0,
        totalSpend: 0,
      }
      brandEntry.skuKeys.add(skuKey)
      brandEntry.qtyPurchased += qty
      brandEntry.freeQty += freeQty
      brandEntry.totalSpend += spend
      brandMap.set(brandName, brandEntry)
    }
  }

  const spendDenom = totalItemSpend > 0 ? totalItemSpend : grossPurchases

  const productPurchases: ProductPurchaseSummary[] = Array.from(prodMap.values())
    .map((p) => ({
      key: p.key,
      sku: p.sku,
      productName: p.productName,
      variantName: p.variantName,
      categoryName: p.categoryName,
      brandName: p.brandName,
      qtyPurchased: p.qtyPurchased,
      freeQty: p.freeQty,
      totalSpend: p.totalSpend,
      avgUnitCost: p.qtyPurchased > 0 ? p.totalSpend / p.qtyPurchased : p.lastUnitCost,
      minUnitCost: p.minUnitCost,
      maxUnitCost: p.maxUnitCost,
      lastUnitCost: p.lastUnitCost,
      lastPurchaseDate: p.lastPurchaseDate,
      poCount: p.poIds.size,
      supplierCount: p.vendorIds.size,
      sharePct: spendDenom > 0 ? (p.totalSpend / spendDenom) * 100 : 0,
    }))
    .sort((a, b) => b.totalSpend - a.totalSpend)

  const mapGroupSummary = (
    source: Map<string, { skuKeys: Set<string>; qtyPurchased: number; freeQty: number; totalSpend: number }>
  ): GroupPurchaseSummary[] =>
    Array.from(source.entries())
      .map(([name, val]) => ({
        name,
        skuCount: val.skuKeys.size,
        qtyPurchased: val.qtyPurchased,
        freeQty: val.freeQty,
        totalSpend: val.totalSpend,
        sharePct: spendDenom > 0 ? (val.totalSpend / spendDenom) * 100 : 0,
      }))
      .sort((a, b) => b.totalSpend - a.totalSpend)

  const categoryPurchases = mapGroupSummary(catMap)
  const brandPurchases = mapGroupSummary(brandMap)

  // Vendor Analytics
  const vendorMap = new Map<string, VendorPurchaseSummary>()
  for (const po of builtPurchases) {
    const key = po.vendorId || po.vendorName
    const existing = vendorMap.get(key)
    const liveBal = liveBalanceByVendor.get(po.vendorId)
    if (existing) {
      existing.poCount += 1
      existing.unitsReceived += po.unitsReceived
      existing.grossSpend += po.grandTotal
      existing.totalPaid += po.paidAmount
      existing.periodPayable += po.balanceAmount
      if (po.date > existing.lastPurchaseDate) existing.lastPurchaseDate = po.date
    } else {
      vendorMap.set(key, {
        vendorId: po.vendorId,
        vendorName: po.vendorName,
        vendorCode: po.vendorCode,
        poCount: 1,
        unitsReceived: po.unitsReceived,
        grossSpend: po.grandTotal,
        returnsTotal: 0,
        netSpend: po.grandTotal,
        totalPaid: po.paidAmount,
        periodPayable: po.balanceAmount,
        liveTotalOutstanding: Number(liveBal?.total_outstanding ?? po.balanceAmount),
        liveOverdueAmount: Number(liveBal?.overdue_amount ?? (po.isOverdue ? po.balanceAmount : 0)),
        avgPoValue: po.grandTotal,
        lastPurchaseDate: po.date,
        sharePct: 0,
      })
    }
  }
  for (const ret of activeReturns) {
    const key = ret.vendor_id || ret.vendor_name
    const existing = vendorMap.get(key)
    if (existing) {
      existing.returnsTotal += Number(ret.grand_total || 0)
    }
  }
  const vendorPurchases: VendorPurchaseSummary[] = Array.from(vendorMap.values())
    .map((v) => {
      const net = v.grossSpend - v.returnsTotal
      return {
        ...v,
        netSpend: net,
        avgPoValue: v.poCount > 0 ? v.grossSpend / v.poCount : 0,
        sharePct: grossPurchases > 0 ? (v.grossSpend / grossPurchases) * 100 : 0,
      }
    })
    .sort((a, b) => b.grossSpend - a.grossSpend)

  // Branch & Warehouse Analytics
  const aggregateLocation = (
    byKey: (po: PurchaseReportRow) => { id: string; name: string },
    byReturnKey: (ret: PurchaseReturnRow) => string
  ): LocationPurchaseSummary[] => {
    const locMap = new Map<string, LocationPurchaseSummary>()
    for (const po of builtPurchases) {
      const { id, name } = byKey(po)
      const existing = locMap.get(id)
      if (existing) {
        existing.poCount += 1
        existing.unitsReceived += po.unitsReceived
        existing.grossSpend += po.grandTotal
        existing.paid += po.paidAmount
        existing.payable += po.balanceAmount
        existing.landedExtras += po.landedExtras
      } else {
        locMap.set(id, {
          id,
          name,
          poCount: 1,
          unitsReceived: po.unitsReceived,
          grossSpend: po.grandTotal,
          returnsTotal: 0,
          netSpend: po.grandTotal,
          paid: po.paidAmount,
          payable: po.balanceAmount,
          landedExtras: po.landedExtras,
          sharePct: 0,
        })
      }
    }
    for (const ret of activeReturns) {
      const id = byReturnKey(ret)
      const existing = locMap.get(id)
      if (existing) {
        existing.returnsTotal += Number(ret.grand_total || 0)
      }
    }
    return Array.from(locMap.values())
      .map((loc) => {
        const net = loc.grossSpend - loc.returnsTotal
        return {
          ...loc,
          netSpend: net,
          sharePct: grossPurchases > 0 ? (loc.grossSpend / grossPurchases) * 100 : 0,
        }
      })
      .sort((a, b) => b.grossSpend - a.grossSpend)
  }

  const branchPurchases = aggregateLocation(
    (po) => ({ id: po.branchId, name: po.branchName }),
    (ret) => ret.branch_id || ret.branch_name || 'main'
  )

  const warehousePurchases = aggregateLocation(
    (po) => ({ id: po.warehouseId, name: po.warehouseName }),
    (ret) => ret.warehouse_id || ret.warehouse_name || 'wh-main'
  )

  return {
    kpis,
    purchases: builtPurchases.sort((a, b) => b.date.localeCompare(a.date)),
    returns: activeReturns,
    dailyTrend,
    productPurchases,
    categoryPurchases,
    brandPurchases,
    vendorPurchases,
    branchPurchases,
    warehousePurchases,
  }
}
