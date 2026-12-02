import dayjs from 'dayjs'
import { requireSupabase } from './client'
import { isBackendOffline } from '../lib/supabase'
import { listInvoices, listSalesReturns, getStoredInvoices } from './sales'
import { getStoredProductsList } from './products'
import { MOCK_BRANDS, MOCK_CATEGORIES, MOCK_PRODUCTS } from './mockData'
import { fetchStaffLookup } from './auditService'
import { BUSINESS_TIMEZONE } from '../lib/dates'
import type { InvoicePaymentRow, SalesInvoiceItemRow, SalesReturnRow } from '../types/sales'

export type SalesReportPaymentFilter = 'all' | 'cash' | 'card' | 'cheque' | 'bank_transfer' | 'credit'
export type SalesReportStatusFilter = 'active' | 'paid' | 'partial' | 'unpaid' | 'cancelled'

export interface SalesReportFilters {
  dateFrom: string
  dateTo: string
  branchId?: string
  paymentMethod?: SalesReportPaymentFilter
  status?: SalesReportStatusFilter
}

export interface SalesReportInvoiceRow {
  id: string
  invoiceNumber: string
  date: string
  time: string
  hour: number | null
  customerId: string
  customerName: string
  customerCode: string
  customerPhone: string
  branchId: string
  branchName: string
  cashierName: string
  salesRepName: string
  status: string
  paymentStatus: string
  itemCount: number
  unitsSold: number
  subtotal: number
  discountTotal: number
  taxTotal: number
  grandTotal: number
  cashAmount: number
  cardAmount: number
  chequeAmount: number
  bankAmount: number
  receivedAmount: number
  creditAmount: number
  cogs: number
  grossProfit: number
  marginPct: number
  items: SalesInvoiceItemRow[]
  payments: InvoicePaymentRow[]
}

export interface SalesTrendPoint {
  date: string
  label: string
  grossSales: number
  returns: number
  netSales: number
  cogs: number
  grossProfit: number
  invoices: number
  units: number
  cash: number
  card: number
  cheque: number
  bank: number
  credit: number
}

export interface HourlySalesPoint {
  hour: number
  label: string
  sales: number
  invoices: number
}

export interface ProductSalesSummary {
  key: string
  productId: string
  sku: string
  productName: string
  variantName: string
  categoryName: string
  brandName: string
  qtySold: number
  grossRevenue: number
  discountTotal: number
  netRevenue: number
  cogs: number
  grossProfit: number
  marginPct: number
  invoiceCount: number
  sharePct: number
}

export interface GroupSalesSummary {
  name: string
  skuCount: number
  qtySold: number
  revenue: number
  cogs: number
  profit: number
  marginPct: number
  sharePct: number
}

export interface CustomerSalesSummary {
  customerId: string
  customerName: string
  customerCode: string
  customerPhone: string
  invoiceCount: number
  unitsSold: number
  totalBilled: number
  totalPaid: number
  outstandingBalance: number
  totalDiscount: number
  avgOrderValue: number
  lastPurchaseDate: string
  sharePct: number
}

export interface StaffSalesSummary {
  name: string
  roleLabel: string
  invoiceCount: number
  unitsSold: number
  grossSales: number
  discounts: number
  netCollected: number
  creditIssued: number
  avgBillValue: number
  sharePct: number
}

export interface BranchSalesSummary {
  branchId: string
  branchName: string
  invoiceCount: number
  unitsSold: number
  grossSales: number
  returnsTotal: number
  netSales: number
  collected: number
  credit: number
  grossProfit: number
  marginPct: number
  sharePct: number
}

export interface SalesReportKpis {
  grossSales: number
  totalDiscounts: number
  salesReturnsTotal: number
  netSales: number
  totalTax: number
  totalCollected: number
  outstandingCredit: number
  collectionRatePct: number
  estimatedCogs: number
  grossProfit: number
  grossMarginPct: number
  invoiceCount: number
  returnCount: number
  totalUnitsSold: number
  averageBillValue: number
  cancelledCount: number
  cancelledAmount: number
  cashTotal: number
  cardTotal: number
  chequeTotal: number
  bankTotal: number
  creditTotal: number
  returnRatePct: number
}

export interface SalesReportDataset {
  kpis: SalesReportKpis
  invoices: SalesReportInvoiceRow[]
  returns: SalesReturnRow[]
  dailyTrend: SalesTrendPoint[]
  hourlyBreakdown: HourlySalesPoint[]
  productSales: ProductSalesSummary[]
  categorySales: GroupSalesSummary[]
  brandSales: GroupSalesSummary[]
  customerSales: CustomerSalesSummary[]
  staffSales: StaffSalesSummary[]
  branchSales: BranchSalesSummary[]
}

interface ProductMeta {
  productId: string
  categoryName: string
  brandName: string
  fallbackCost: number
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size))
  }
  return chunks
}

function parseColomboTimestamp(rawTs?: string | null): { time: string; hour: number | null } {
  if (!rawTs) return { time: '—', hour: null }
  const trimmed = rawTs.trim()
  if (!trimmed) return { time: '—', hour: null }
  const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(trimmed)
  const parsed = hasZone ? dayjs(trimmed).tz(BUSINESS_TIMEZONE) : dayjs.utc(trimmed).tz(BUSINESS_TIMEZONE)
  if (!parsed.isValid()) return { time: '—', hour: null }
  return {
    time: parsed.format('h:mm A'),
    hour: parsed.hour(),
  }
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
      fallbackCost: Number(mp.cost_price || 0),
    }
    byVariantId.set(mp.id, meta)
    if (mp.sku) bySku.set(mp.sku.trim().toUpperCase(), meta)
    if (mp.product_name) byName.set(mp.product_name.trim().toLowerCase(), meta)
  }

  for (const sp of getStoredProductsList()) {
    const catName = sp.category?.name || catNameById.get(sp.category_id) || 'Uncategorized'
    const brandName = (sp.brand_id ? brandNameById.get(sp.brand_id) : undefined) || 'Baby Bloom'
    const firstVarCost = Number(sp.variants?.[0]?.average_cost || sp.variants?.[0]?.purchase_price || 0)
    const baseMeta: ProductMeta = {
      productId: sp.id,
      categoryName: catName,
      brandName,
      fallbackCost: firstVarCost,
    }
    if (sp.product_code) byProductCode.set(sp.product_code.trim().toUpperCase(), baseMeta)
    if (sp.name) byName.set(sp.name.trim().toLowerCase(), baseMeta)

    for (const v of sp.variants || []) {
      const varMeta: ProductMeta = {
        productId: sp.id,
        categoryName: catName,
        brandName,
        fallbackCost: Number(v.average_cost || v.purchase_price || firstVarCost || 0),
      }
      byVariantId.set(v.id, varMeta)
      if (v.sku) bySku.set(v.sku.trim().toUpperCase(), varMeta)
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
          const catName = raw.category?.name || 'Uncategorized'
          const brandName = raw.brand?.name || 'Baby Bloom'
          const prevByCode = raw.product_code ? byProductCode.get(raw.product_code.trim().toUpperCase()) : undefined
          const prevByName = raw.name ? byName.get(raw.name.trim().toLowerCase()) : undefined
          const meta: ProductMeta = {
            productId: raw.id,
            categoryName: catName,
            brandName,
            fallbackCost: prevByCode?.fallbackCost || prevByName?.fallbackCost || 0,
          }
          if (raw.product_code) byProductCode.set(raw.product_code.trim().toUpperCase(), meta)
          if (raw.name) byName.set(raw.name.trim().toLowerCase(), meta)
        }
      }

      const { data: varRows } = await client
        .from('product_variants')
        .select('id, product_id, sku, average_cost, purchase_price')
        .limit(2000)

      if (varRows && Array.isArray(varRows)) {
        const prodMetaById = new Map<string, ProductMeta>()
        for (const m of byProductCode.values()) {
          prodMetaById.set(m.productId, m)
        }
        for (const m of byName.values()) {
          if (!prodMetaById.has(m.productId)) prodMetaById.set(m.productId, m)
        }
        for (const rawV of varRows as Array<{
          id: string
          product_id?: string | null
          sku?: string | null
          average_cost?: number | null
          purchase_price?: number | null
        }>) {
          const parentMeta = rawV.product_id ? prodMetaById.get(rawV.product_id) : undefined
          const existingMeta = byVariantId.get(rawV.id)
          const cost = Number(rawV.average_cost || rawV.purchase_price || existingMeta?.fallbackCost || parentMeta?.fallbackCost || 0)
          const merged: ProductMeta = {
            productId: rawV.product_id || existingMeta?.productId || rawV.id,
            categoryName: parentMeta?.categoryName || existingMeta?.categoryName || 'Uncategorized',
            brandName: parentMeta?.brandName || existingMeta?.brandName || 'Baby Bloom',
            fallbackCost: cost,
          }
          byVariantId.set(rawV.id, merged)
          if (rawV.sku) bySku.set(rawV.sku.trim().toUpperCase(), merged)
        }
      }
    } catch {
      // Keep local / mock lookup gracefully if offline or view restricted
    }
  }

  return { byVariantId, bySku, byProductCode, byName }
}

export async function fetchSalesReportData(filters: SalesReportFilters): Promise<SalesReportDataset> {
  const branchParam = filters.branchId && filters.branchId !== 'all' ? filters.branchId : undefined

  const [invoicesRes, returnsRes, staffList, productLookup] = await Promise.all([
    listInvoices({
      page: 1,
      pageSize: 1000,
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
      branchId: branchParam,
    }).catch(() => ({ rows: [], count: 0 })),
    listSalesReturns({
      page: 1,
      pageSize: 500,
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
      branchId: branchParam,
    }).catch(() => ({ rows: [], count: 0 })),
    fetchStaffLookup().catch(() => []),
    buildProductMetaLookup(),
  ])

  const staffNameMap = new Map<string, string>()
  for (const s of staffList) {
    staffNameMap.set(s.value, s.label)
  }

  const allFetchedInvoices = invoicesRes.rows || []
  const cancelledInvoicesRaw = allFetchedInvoices.filter(
    (inv) => inv.status === 'cancelled' || inv.status === 'reversed'
  )
  const nonDraftInvoices = allFetchedInvoices.filter(
    (inv) => inv.status !== 'draft' && inv.status !== 'held'
  )
  const scopedInvoices =
    filters.status === 'cancelled'
      ? cancelledInvoicesRaw
      : nonDraftInvoices.filter((inv) => inv.status !== 'cancelled' && inv.status !== 'reversed')

  // Seed items and payments from local stored invoices first
  const itemsMap = new Map<string, SalesInvoiceItemRow[]>()
  const paymentsMap = new Map<string, InvoicePaymentRow[]>()
  for (const stored of getStoredInvoices()) {
    if (stored.items?.length) {
      itemsMap.set(stored.header.id, stored.items)
    }
    if (stored.payments?.length) {
      paymentsMap.set(stored.header.id, stored.payments)
    }
  }

  // Enrich from Supabase in batches if online
  const invoiceIds = scopedInvoices.map((inv) => inv.id).filter(Boolean)
  if (!isBackendOffline() && invoiceIds.length > 0) {
    const client = requireSupabase()
    const idChunks = chunkArray(invoiceIds, 200)
    for (const chunk of idChunks) {
      try {
        const { data: itemDetails, error: itemErr } = await client
          .from('sales_invoice_item_details')
          .select('*')
          .in('invoice_id', chunk)

        let resolvedItems = itemDetails as unknown as SalesInvoiceItemRow[] | null
        if (itemErr) {
          const { data: baseItems } = await client
            .from('sales_invoice_items')
            .select('*')
            .in('invoice_id', chunk)
          resolvedItems = baseItems as unknown as SalesInvoiceItemRow[] | null
        }

        if (resolvedItems && resolvedItems.length > 0) {
          const grouped = new Map<string, SalesInvoiceItemRow[]>()
          for (const row of resolvedItems) {
            if (!row.invoice_id) continue
            const arr = grouped.get(row.invoice_id) ?? []
            arr.push(row)
            grouped.set(row.invoice_id, arr)
          }
          for (const [invId, rows] of grouped.entries()) {
            itemsMap.set(invId, rows)
          }
        }
      } catch {
        // Retain local items if query fails
      }

      try {
        const { data: remotePayments, error: payErr } = await client
          .from('invoice_payment_history')
          .select('*')
          .in('invoice_id', chunk)
        if (!payErr && remotePayments) {
          for (const pm of remotePayments as unknown as InvoicePaymentRow[]) {
            if (!pm.invoice_id || pm.status === 'cancelled' || pm.status === 'reversed') continue
            const existing = paymentsMap.get(pm.invoice_id) ?? []
            if (!existing.some((x) => x.id === pm.id)) {
              paymentsMap.set(pm.invoice_id, [...existing, pm])
            }
          }
        }
      } catch {
        // Retain local payments if query fails
      }
    }
  }

  // Normalize invoice rows
  let builtInvoices: SalesReportInvoiceRow[] = scopedInvoices.map((inv) => {
    const invItems = itemsMap.get(inv.id) ?? []
    const invPayments = paymentsMap.get(inv.id) ?? []

    let cashAmount = 0
    let cardAmount = 0
    let chequeAmount = 0
    let bankAmount = 0

    if (invPayments.length > 0) {
      for (const pm of invPayments) {
        const amt = Number(pm.amount || 0)
        if (pm.payment_method === 'cash') cashAmount += amt
        else if (pm.payment_method === 'card') cardAmount += amt
        else if (pm.payment_method === 'cheque') chequeAmount += amt
        else if (pm.payment_method === 'bank_transfer') bankAmount += amt
      }
    } else {
      const paidAmt = Number(inv.paid_amount || 0)
      const invType = String(inv.invoice_type || '').toLowerCase()
      if (paidAmt > 0) {
        if (invType.includes('card')) cardAmount = paidAmt
        else if (invType.includes('cheque')) chequeAmount = paidAmt
        else if (invType.includes('bank')) bankAmount = paidAmt
        else cashAmount = paidAmt
      }
    }

    const grandTotal = Number(inv.grand_total || 0)
    const subtotal = Number(inv.subtotal ?? grandTotal)
    const discountTotal = Number(inv.item_discount_total || 0) + Number(inv.bill_discount_amount || 0)
    const taxTotal = Number(inv.tax_total || 0)
    const paymentSum = cashAmount + cardAmount + chequeAmount + bankAmount
    const receivedAmount = paymentSum > 0 ? paymentSum : Number(inv.paid_amount || 0)
    const creditAmount = Number(inv.balance_amount ?? Math.max(0, grandTotal - receivedAmount))

    let unitsSold = 0
    let cogs = 0
    for (const item of invItems) {
      const qty = Number(item.quantity || 0)
      unitsSold += qty
      const meta =
        productLookup.byVariantId.get(item.product_variant_id) ||
        (item.sku ? productLookup.bySku.get(item.sku.trim().toUpperCase()) : undefined) ||
        (item.product_code ? productLookup.byProductCode.get(item.product_code.trim().toUpperCase()) : undefined) ||
        (item.product_name ? productLookup.byName.get(item.product_name.trim().toLowerCase()) : undefined)
      const unitCost =
        item.cost_price != null && Number(item.cost_price) > 0
          ? Number(item.cost_price)
          : Number(meta?.fallbackCost || 0)
      cogs += unitCost * qty
    }

    // If an invoice has no detailed line rows loaded, estimate units = 1 & COGS ~ 0 unless line cost exists
    if (invItems.length === 0) {
      unitsSold = 0
      cogs = 0
    }

    const grossProfit = grandTotal - taxTotal - cogs
    const marginPct = grandTotal > 0 ? (grossProfit / grandTotal) * 100 : 0

    const { time, hour } = parseColomboTimestamp(inv.posted_at || inv.created_at)
    const cashierName =
      (inv.cashier_id && staffNameMap.get(inv.cashier_id)) ||
      (inv.created_by && staffNameMap.get(inv.created_by)) ||
      inv.created_user ||
      'Main Cashier'
    const salesRepName =
      (inv.rep_id && staffNameMap.get(inv.rep_id)) ||
      cashierName

    return {
      id: inv.id,
      invoiceNumber: inv.invoice_number,
      date: (inv.invoice_date || filters.dateFrom).slice(0, 10),
      time,
      hour,
      customerId: inv.customer_id || 'walk-in',
      customerName: inv.customer_name || 'Walk-In Customer',
      customerCode: inv.customer_code || 'WALK-IN',
      customerPhone: inv.customer_phone || '—',
      branchId: inv.branch_id || 'main',
      branchName: inv.branch_name || 'Main Branch',
      cashierName,
      salesRepName,
      status: inv.status,
      paymentStatus: inv.payment_status || (creditAmount <= 0.01 ? 'paid' : receivedAmount > 0 ? 'partial' : 'unpaid'),
      itemCount: invItems.length,
      unitsSold,
      subtotal,
      discountTotal,
      taxTotal,
      grandTotal,
      cashAmount,
      cardAmount,
      chequeAmount,
      bankAmount,
      receivedAmount,
      creditAmount,
      cogs,
      grossProfit,
      marginPct,
      items: invItems,
      payments: invPayments,
    }
  })

  // Apply payment status filter (paid / partial / unpaid) when requested
  if (filters.status && filters.status !== 'active' && filters.status !== 'cancelled') {
    builtInvoices = builtInvoices.filter((row) => row.paymentStatus === filters.status)
  }

  // Apply payment method filter
  if (filters.paymentMethod && filters.paymentMethod !== 'all') {
    builtInvoices = builtInvoices.filter((row) => {
      if (filters.paymentMethod === 'cash') return row.cashAmount > 0
      if (filters.paymentMethod === 'card') return row.cardAmount > 0
      if (filters.paymentMethod === 'cheque') return row.chequeAmount > 0
      if (filters.paymentMethod === 'bank_transfer') return row.bankAmount > 0
      if (filters.paymentMethod === 'credit') return row.creditAmount > 0.01
      return true
    })
  }

  // Filter valid returns (exclude cancelled/reversed/draft)
  const activeReturns: SalesReturnRow[] = (returnsRes.rows || []).filter(
    (ret) => ret.status !== 'cancelled' && ret.status !== 'reversed' && ret.status !== 'draft'
  )

  // KPI calculations
  const grossSales = builtInvoices.reduce((acc, r) => acc + r.grandTotal, 0)
  const totalDiscounts = builtInvoices.reduce((acc, r) => acc + r.discountTotal, 0)
  const totalTax = builtInvoices.reduce((acc, r) => acc + r.taxTotal, 0)
  const cashTotal = builtInvoices.reduce((acc, r) => acc + r.cashAmount, 0)
  const cardTotal = builtInvoices.reduce((acc, r) => acc + r.cardAmount, 0)
  const chequeTotal = builtInvoices.reduce((acc, r) => acc + r.chequeAmount, 0)
  const bankTotal = builtInvoices.reduce((acc, r) => acc + r.bankAmount, 0)
  const totalCollected = builtInvoices.reduce((acc, r) => acc + r.receivedAmount, 0)
  const outstandingCredit = builtInvoices.reduce((acc, r) => acc + r.creditAmount, 0)
  const estimatedCogs = builtInvoices.reduce((acc, r) => acc + r.cogs, 0)
  const totalUnitsSold = builtInvoices.reduce((acc, r) => acc + r.unitsSold, 0)

  const salesReturnsTotal =
    filters.status === 'cancelled'
      ? 0
      : activeReturns.reduce((acc, r) => acc + Number(r.grand_total || 0), 0)

  const netSales = grossSales - salesReturnsTotal
  const grossProfit = netSales - totalTax - estimatedCogs
  const grossMarginPct = netSales > 0 ? (grossProfit / netSales) * 100 : 0
  const collectionRatePct = grossSales > 0 ? Math.min(100, (totalCollected / grossSales) * 100) : 0
  const invoiceCount = builtInvoices.length
  const averageBillValue = invoiceCount > 0 ? grossSales / invoiceCount : 0
  const returnRatePct = grossSales > 0 ? (salesReturnsTotal / grossSales) * 100 : 0
  const cancelledCount = cancelledInvoicesRaw.length
  const cancelledAmount = cancelledInvoicesRaw.reduce((acc, inv) => acc + Number(inv.grand_total || 0), 0)

  const kpis: SalesReportKpis = {
    grossSales,
    totalDiscounts,
    salesReturnsTotal,
    netSales,
    totalTax,
    totalCollected,
    outstandingCredit,
    collectionRatePct,
    estimatedCogs,
    grossProfit,
    grossMarginPct,
    invoiceCount,
    returnCount: activeReturns.length,
    totalUnitsSold,
    averageBillValue,
    cancelledCount,
    cancelledAmount,
    cashTotal,
    cardTotal,
    chequeTotal,
    bankTotal,
    creditTotal: outstandingCredit,
    returnRatePct,
  }

  // Daily trend aggregation
  const trendMap = new Map<string, SalesTrendPoint>()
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
          grossSales: 0,
          returns: 0,
          netSales: 0,
          cogs: 0,
          grossProfit: 0,
          invoices: 0,
          units: 0,
          cash: 0,
          card: 0,
          cheque: 0,
          bank: 0,
          credit: 0,
        })
      }
    }
  }

  const ensureTrendBucket = (dateStr: string): SalesTrendPoint => {
    const key = dateStr.slice(0, 10)
    const existing = trendMap.get(key)
    if (existing) return existing
    const parsed = dayjs(key)
    const bucket: SalesTrendPoint = {
      date: key,
      label: parsed.isValid() ? parsed.format('DD MMM') : key,
      grossSales: 0,
      returns: 0,
      netSales: 0,
      cogs: 0,
      grossProfit: 0,
      invoices: 0,
      units: 0,
      cash: 0,
      card: 0,
      cheque: 0,
      bank: 0,
      credit: 0,
    }
    trendMap.set(key, bucket)
    return bucket
  }

  for (const inv of builtInvoices) {
    const bucket = ensureTrendBucket(inv.date)
    bucket.grossSales += inv.grandTotal
    bucket.cogs += inv.cogs
    bucket.invoices += 1
    bucket.units += inv.unitsSold
    bucket.cash += inv.cashAmount
    bucket.card += inv.cardAmount
    bucket.cheque += inv.chequeAmount
    bucket.bank += inv.bankAmount
    bucket.credit += inv.creditAmount
  }

  for (const ret of activeReturns) {
    const bucket = ensureTrendBucket((ret.return_date || filters.dateFrom).slice(0, 10))
    bucket.returns += Number(ret.grand_total || 0)
  }

  const dailyTrend = Array.from(trendMap.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((pt) => {
      const net = pt.grossSales - pt.returns
      return {
        ...pt,
        netSales: net,
        grossProfit: net - pt.cogs,
      }
    })

  // Hourly breakdown (08:00 to 21:00 plus any active off-hours)
  const hourlyMap = new Map<number, HourlySalesPoint>()
  for (let h = 8; h <= 21; h++) {
    const h12 = h === 12 ? '12 PM' : h > 12 ? `${h - 12} PM` : `${h} AM`
    hourlyMap.set(h, { hour: h, label: h12, sales: 0, invoices: 0 })
  }
  for (const inv of builtInvoices) {
    if (inv.hour === null) continue
    const existing = hourlyMap.get(inv.hour)
    if (existing) {
      existing.sales += inv.grandTotal
      existing.invoices += 1
    } else {
      const h = inv.hour
      const h12 = h === 0 ? '12 AM' : h === 12 ? '12 PM' : h > 12 ? `${h - 12} PM` : `${h} AM`
      hourlyMap.set(h, { hour: h, label: h12, sales: inv.grandTotal, invoices: 1 })
    }
  }
  const hourlyBreakdown = Array.from(hourlyMap.values()).sort((a, b) => a.hour - b.hour)

  // Product / SKU, Category, Brand aggregations
  const prodAggMap = new Map<
    string,
    ProductSalesSummary & { invoiceIds: Set<string> }
  >()
  const catAggMap = new Map<
    string,
    { skuKeys: Set<string>; qtySold: number; revenue: number; cogs: number }
  >()
  const brandAggMap = new Map<
    string,
    { skuKeys: Set<string>; qtySold: number; revenue: number; cogs: number }
  >()

  let totalProductRevenue = 0

  for (const inv of builtInvoices) {
    for (const item of inv.items) {
      const qty = Number(item.quantity || 0)
      const unitPrice = Number(item.unit_price || 0)
      const disc = Number(item.discount_amount || 0)
      const netLine = Number(item.line_total ?? Math.max(0, qty * unitPrice - disc))
      const grossLine = Number(item.line_subtotal ?? qty * unitPrice)

      const meta =
        productLookup.byVariantId.get(item.product_variant_id) ||
        (item.sku ? productLookup.bySku.get(item.sku.trim().toUpperCase()) : undefined) ||
        (item.product_code ? productLookup.byProductCode.get(item.product_code.trim().toUpperCase()) : undefined) ||
        (item.product_name ? productLookup.byName.get(item.product_name.trim().toLowerCase()) : undefined)

      const categoryName = meta?.categoryName || 'Uncategorized'
      const brandName = meta?.brandName || 'Baby Bloom'
      const unitCost =
        item.cost_price != null && Number(item.cost_price) > 0
          ? Number(item.cost_price)
          : Number(meta?.fallbackCost || 0)
      const lineCogs = unitCost * qty
      const skuKey = item.product_variant_id || item.sku || item.product_code || item.product_name

      totalProductRevenue += netLine

      const existingProd = prodAggMap.get(skuKey)
      if (existingProd) {
        existingProd.qtySold += qty
        existingProd.grossRevenue += grossLine
        existingProd.discountTotal += disc
        existingProd.netRevenue += netLine
        existingProd.cogs += lineCogs
        existingProd.invoiceIds.add(inv.id)
      } else {
        prodAggMap.set(skuKey, {
          key: skuKey,
          productId: meta?.productId || item.product_variant_id,
          sku: item.sku || item.product_code || 'SKU',
          productName: item.product_name || 'Baby Bloom Item',
          variantName: item.variant_name || 'Standard',
          categoryName,
          brandName,
          qtySold: qty,
          grossRevenue: grossLine,
          discountTotal: disc,
          netRevenue: netLine,
          cogs: lineCogs,
          grossProfit: 0,
          marginPct: 0,
          invoiceCount: 1,
          sharePct: 0,
          invoiceIds: new Set([inv.id]),
        })
      }

      const catEntry = catAggMap.get(categoryName) ?? {
        skuKeys: new Set<string>(),
        qtySold: 0,
        revenue: 0,
        cogs: 0,
      }
      catEntry.skuKeys.add(skuKey)
      catEntry.qtySold += qty
      catEntry.revenue += netLine
      catEntry.cogs += lineCogs
      catAggMap.set(categoryName, catEntry)

      const brandEntry = brandAggMap.get(brandName) ?? {
        skuKeys: new Set<string>(),
        qtySold: 0,
        revenue: 0,
        cogs: 0,
      }
      brandEntry.skuKeys.add(skuKey)
      brandEntry.qtySold += qty
      brandEntry.revenue += netLine
      brandEntry.cogs += lineCogs
      brandAggMap.set(brandName, brandEntry)
    }
  }

  const denomProductRev = totalProductRevenue > 0 ? totalProductRevenue : grossSales

  const productSales: ProductSalesSummary[] = Array.from(prodAggMap.values())
    .map((p) => {
      const profit = p.netRevenue - p.cogs
      return {
        key: p.key,
        productId: p.productId,
        sku: p.sku,
        productName: p.productName,
        variantName: p.variantName,
        categoryName: p.categoryName,
        brandName: p.brandName,
        qtySold: p.qtySold,
        grossRevenue: p.grossRevenue,
        discountTotal: p.discountTotal,
        netRevenue: p.netRevenue,
        cogs: p.cogs,
        grossProfit: profit,
        marginPct: p.netRevenue > 0 ? (profit / p.netRevenue) * 100 : 0,
        invoiceCount: p.invoiceIds.size,
        sharePct: denomProductRev > 0 ? (p.netRevenue / denomProductRev) * 100 : 0,
      }
    })
    .sort((a, b) => b.netRevenue - a.netRevenue)

  const mapGroupSummary = (
    source: Map<string, { skuKeys: Set<string>; qtySold: number; revenue: number; cogs: number }>
  ): GroupSalesSummary[] =>
    Array.from(source.entries())
      .map(([name, val]) => {
        const profit = val.revenue - val.cogs
        return {
          name,
          skuCount: val.skuKeys.size,
          qtySold: val.qtySold,
          revenue: val.revenue,
          cogs: val.cogs,
          profit,
          marginPct: val.revenue > 0 ? (profit / val.revenue) * 100 : 0,
          sharePct: denomProductRev > 0 ? (val.revenue / denomProductRev) * 100 : 0,
        }
      })
      .sort((a, b) => b.revenue - a.revenue)

  const categorySales = mapGroupSummary(catAggMap)
  const brandSales = mapGroupSummary(brandAggMap)

  // Customer Analytics
  const custMap = new Map<string, CustomerSalesSummary>()
  for (const inv of builtInvoices) {
    const key = inv.customerId || inv.customerName
    const existing = custMap.get(key)
    if (existing) {
      existing.invoiceCount += 1
      existing.unitsSold += inv.unitsSold
      existing.totalBilled += inv.grandTotal
      existing.totalPaid += inv.receivedAmount
      existing.outstandingBalance += inv.creditAmount
      existing.totalDiscount += inv.discountTotal
      if (inv.date > existing.lastPurchaseDate) {
        existing.lastPurchaseDate = inv.date
      }
    } else {
      custMap.set(key, {
        customerId: inv.customerId,
        customerName: inv.customerName,
        customerCode: inv.customerCode,
        customerPhone: inv.customerPhone,
        invoiceCount: 1,
        unitsSold: inv.unitsSold,
        totalBilled: inv.grandTotal,
        totalPaid: inv.receivedAmount,
        outstandingBalance: inv.creditAmount,
        totalDiscount: inv.discountTotal,
        avgOrderValue: inv.grandTotal,
        lastPurchaseDate: inv.date,
        sharePct: 0,
      })
    }
  }
  const customerSales: CustomerSalesSummary[] = Array.from(custMap.values())
    .map((c) => ({
      ...c,
      avgOrderValue: c.invoiceCount > 0 ? c.totalBilled / c.invoiceCount : 0,
      sharePct: grossSales > 0 ? (c.totalBilled / grossSales) * 100 : 0,
    }))
    .sort((a, b) => b.totalBilled - a.totalBilled)

  // Staff / Cashier Analytics
  const staffAggMap = new Map<string, StaffSalesSummary>()
  for (const inv of builtInvoices) {
    const staffKey = inv.cashierName || 'Main Cashier'
    const existing = staffAggMap.get(staffKey)
    if (existing) {
      existing.invoiceCount += 1
      existing.unitsSold += inv.unitsSold
      existing.grossSales += inv.grandTotal
      existing.discounts += inv.discountTotal
      existing.netCollected += inv.receivedAmount
      existing.creditIssued += inv.creditAmount
    } else {
      staffAggMap.set(staffKey, {
        name: staffKey,
        roleLabel: inv.salesRepName !== staffKey ? `Rep: ${inv.salesRepName}` : 'Cashier / Biller',
        invoiceCount: 1,
        unitsSold: inv.unitsSold,
        grossSales: inv.grandTotal,
        discounts: inv.discountTotal,
        netCollected: inv.receivedAmount,
        creditIssued: inv.creditAmount,
        avgBillValue: inv.grandTotal,
        sharePct: 0,
      })
    }
  }
  const staffSales: StaffSalesSummary[] = Array.from(staffAggMap.values())
    .map((s) => ({
      ...s,
      avgBillValue: s.invoiceCount > 0 ? s.grossSales / s.invoiceCount : 0,
      sharePct: grossSales > 0 ? (s.grossSales / grossSales) * 100 : 0,
    }))
    .sort((a, b) => b.grossSales - a.grossSales)

  // Branch Comparison Analytics
  const branchAggMap = new Map<string, BranchSalesSummary>()
  for (const inv of builtInvoices) {
    const bKey = inv.branchId || inv.branchName
    const existing = branchAggMap.get(bKey)
    if (existing) {
      existing.invoiceCount += 1
      existing.unitsSold += inv.unitsSold
      existing.grossSales += inv.grandTotal
      existing.collected += inv.receivedAmount
      existing.credit += inv.creditAmount
      existing.grossProfit += inv.grossProfit
    } else {
      branchAggMap.set(bKey, {
        branchId: inv.branchId,
        branchName: inv.branchName,
        invoiceCount: 1,
        unitsSold: inv.unitsSold,
        grossSales: inv.grandTotal,
        returnsTotal: 0,
        netSales: inv.grandTotal,
        collected: inv.receivedAmount,
        credit: inv.creditAmount,
        grossProfit: inv.grossProfit,
        marginPct: 0,
        sharePct: 0,
      })
    }
  }
  for (const ret of activeReturns) {
    const bKey = ret.branch_id || ret.branch_name || 'main'
    const existing = branchAggMap.get(bKey)
    if (existing) {
      existing.returnsTotal += Number(ret.grand_total || 0)
    }
  }
  const branchSales: BranchSalesSummary[] = Array.from(branchAggMap.values())
    .map((b) => {
      const net = b.grossSales - b.returnsTotal
      const profit = b.grossProfit - b.returnsTotal
      return {
        ...b,
        netSales: net,
        grossProfit: profit,
        marginPct: net > 0 ? (profit / net) * 100 : 0,
        sharePct: netSales > 0 ? (net / netSales) * 100 : 0,
      }
    })
    .sort((a, b) => b.netSales - a.netSales)

  return {
    kpis,
    invoices: builtInvoices.sort((a, b) => b.date.localeCompare(a.date)),
    returns: activeReturns,
    dailyTrend,
    hourlyBreakdown,
    productSales,
    categorySales,
    brandSales,
    customerSales,
    staffSales,
    branchSales,
  }
}
