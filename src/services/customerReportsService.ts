import { requireSupabase } from './client'
import { isBackendOffline } from '../lib/supabase'
import { MOCK_CUSTOMERS } from './mockData'
import {
  listCustomerBalances,
  getCustomerAgingBreakdown,
  type CustomerAgingRow,
} from './sales'
import { fetchSalesReportData } from './salesReportsService'
import { fetchCustomerReceipts } from './financeService'
import { fetchCustomerOrders } from './orderService'
import type { Customer } from '../types/domain'
import type { CustomerReceipt } from '../types/finance'
import type { CustomerOrder } from '../types/orders'
import type { CustomerBalance } from '../types/sales'

export type CustomerReportTypeFilter = 'all' | 'retail' | 'wholesale' | 'vip' | 'credit'
export type CustomerReportHealthFilter =
  | 'all'
  | 'active_buyers'
  | 'has_balance'
  | 'overdue'
  | 'near_limit'
  | 'inactive'

export interface CustomerReportFilters {
  dateFrom: string
  dateTo: string
  branchId?: string
  customerType?: CustomerReportTypeFilter
  health?: CustomerReportHealthFilter
}

export interface CustomerDirectoryAnalyticsRow {
  customerId: string
  customerCode: string
  customerName: string
  phone: string
  email: string
  area: string
  customerType: string
  isActive: boolean
  periodInvoices: number
  periodUnits: number
  periodBilled: number
  periodPaid: number
  periodCredit: number
  periodDiscounts: number
  avgOrderValue: number
  lastPurchaseDate: string
  sharePct: number
  creditLimit: number
  creditDays: number
  creditStatus: string
  totalOutstanding: number
  overdueAmount: number
  creditUtilizationPct: number
  bucket0_30: number
  bucket31_60: number
  bucket61_90: number
  bucket90Plus: number
  oldestInvoiceDays: number
  openInvoiceCount: number
  segment: 'VIP' | 'Repeat' | 'Regular' | 'Dormant'
}

export interface CustomerGroupSummary {
  name: string
  customerCount: number
  activeBuyers: number
  periodBilled: number
  totalOutstanding: number
  overdueAmount: number
  sharePct: number
}

export interface AgingBucketChartPoint {
  bucket: string
  amount: number
}

export interface CustomerReportKpis {
  totalRegisteredCustomers: number
  activePeriodBuyers: number
  repeatBuyers: number
  periodTotalBilled: number
  periodTotalCollected: number
  periodAverageOrderValue: number
  totalReceivablesOutstanding: number
  totalOverdueReceivables: number
  collectionRatePct: number
  aging0_30: number
  aging31_60: number
  aging61_90: number
  aging90Plus: number
  periodReceiptsTotal: number
  periodReceiptsCount: number
  openOrdersCount: number
  openOrdersValue: number
  customersNearOrOverLimit: number
}

export interface CustomerReportDataset {
  kpis: CustomerReportKpis
  customers: CustomerDirectoryAnalyticsRow[]
  agingRows: CustomerDirectoryAnalyticsRow[]
  agingChart: AgingBucketChartPoint[]
  typeBreakdown: CustomerGroupSummary[]
  areaBreakdown: CustomerGroupSummary[]
  receipts: CustomerReceipt[]
  orders: CustomerOrder[]
}

interface CustomerDirectoryEntry {
  id: string
  customer_code: string
  name: string
  phone?: string | null
  email?: string | null
  area?: string | null
  customer_type?: string | null
  credit_limit?: number | null
  credit_days?: number | null
  is_active?: boolean
}

async function fetchCustomerMasterDirectory(): Promise<CustomerDirectoryEntry[]> {
  if (!isBackendOffline()) {
    try {
      const { data, error } = await requireSupabase()
        .from('customers')
        .select('*')
        .order('name')
        .limit(1000)
      if (!error && data && data.length > 0) {
        return data as unknown as Customer[]
      }
    } catch {
      // Fallback to mock directory
    }
  }
  return MOCK_CUSTOMERS.map((m) => ({
    id: m.id,
    customer_code: m.customer_code,
    name: m.name,
    phone: m.phone,
    email: m.email,
    area: m.address || 'Main Store Area',
    customer_type: m.credit_limit > 0 ? 'wholesale' : 'retail',
    credit_limit: m.credit_limit,
    credit_days: m.credit_limit > 0 ? 30 : 0,
    is_active: m.is_active,
  }))
}

export async function fetchCustomerReportData(
  filters: CustomerReportFilters
): Promise<CustomerReportDataset> {
  const branchParam = filters.branchId && filters.branchId !== 'all' ? filters.branchId : undefined

  const [masterCustomers, balances, agingList, salesData, allReceipts, allOrders] = await Promise.all([
    fetchCustomerMasterDirectory().catch((): CustomerDirectoryEntry[] => []),
    listCustomerBalances('').catch(() => [] as CustomerBalance[]),
    getCustomerAgingBreakdown('').catch(() => [] as CustomerAgingRow[]),
    fetchSalesReportData({
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
      branchId: branchParam,
    }).catch(() => null),
    fetchCustomerReceipts(300).catch(() => [] as CustomerReceipt[]),
    fetchCustomerOrders({
      branch_id: branchParam || '',
      date_from: filters.dateFrom,
      date_to: filters.dateTo,
    }).catch(() => [] as CustomerOrder[]),
  ])

  const balanceById = new Map<string, CustomerBalance>()
  for (const b of balances) {
    balanceById.set(b.customer_id, b)
  }

  const agingById = new Map<string, CustomerAgingRow>()
  for (const a of agingList) {
    agingById.set(a.customer_id, a)
  }

  const periodSalesById = new Map<
    string,
    {
      customerName: string
      customerCode: string
      customerPhone: string
      invoices: number
      units: number
      billed: number
      paid: number
      credit: number
      discounts: number
      avgOrderValue: number
      lastDate: string
    }
  >()
  for (const cs of salesData?.customerSales ?? []) {
    periodSalesById.set(cs.customerId, {
      customerName: cs.customerName,
      customerCode: cs.customerCode,
      customerPhone: cs.customerPhone,
      invoices: cs.invoiceCount,
      units: cs.unitsSold,
      billed: cs.totalBilled,
      paid: cs.totalPaid,
      credit: cs.outstandingBalance,
      discounts: cs.totalDiscount,
      avgOrderValue: cs.avgOrderValue,
      lastDate: cs.lastPurchaseDate,
    })
  }

  // Unified customer IDs across master, balances, aging, and period sales
  const masterById = new Map<string, CustomerDirectoryEntry>()
  for (const c of masterCustomers) {
    masterById.set(c.id, c)
  }

  const allCustomerIds = new Set<string>([
    ...masterById.keys(),
    ...balanceById.keys(),
    ...agingById.keys(),
    ...periodSalesById.keys(),
  ])

  const periodTotalBilledAll = salesData?.kpis.grossSales ?? 0

  const mergedRows: CustomerDirectoryAnalyticsRow[] = Array.from(allCustomerIds).map((id) => {
    const master = masterById.get(id)
    const bal = balanceById.get(id)
    const aging = agingById.get(id)
    const pSale = periodSalesById.get(id)

    const customerName =
      master?.name || bal?.customer_name || aging?.customer_name || pSale?.customerName || 'Walk-In Customer'
    const customerCode =
      master?.customer_code || bal?.customer_code || aging?.customer_code || pSale?.customerCode || 'CUST'
    const phone = master?.phone || bal?.phone || aging?.phone || pSale?.customerPhone || '—'
    const email = master?.email || bal?.email || '—'
    const area = master?.area || 'General / Retail'
    const customerType = master?.customer_type || bal?.customer_type || aging?.customer_type || 'retail'
    const isActive = master?.is_active !== false

    const periodInvoices = pSale?.invoices ?? 0
    const periodUnits = pSale?.units ?? 0
    const periodBilled = pSale?.billed ?? 0
    const periodPaid = pSale?.paid ?? 0
    const periodCredit = pSale?.credit ?? 0
    const periodDiscounts = pSale?.discounts ?? 0
    const avgOrderValue = pSale?.avgOrderValue ?? 0
    const lastPurchaseDate = pSale?.lastDate || bal?.last_transaction_date || '—'
    const sharePct = periodTotalBilledAll > 0 ? (periodBilled / periodTotalBilledAll) * 100 : 0

    const creditLimit = Number(aging?.credit_limit ?? bal?.credit_limit ?? master?.credit_limit ?? 0)
    const creditDays = Number(aging?.credit_days ?? master?.credit_days ?? 0)
    const creditStatus = aging?.credit_status || 'good'
    const totalOutstanding = Number(aging?.total_outstanding ?? bal?.total_outstanding ?? 0)
    const overdueAmount = Number(aging?.overdue_amount ?? bal?.overdue_amount ?? 0)
    const creditUtilizationPct = creditLimit > 0 ? Math.min(200, (totalOutstanding / creditLimit) * 100) : 0

    const bucket0_30 = Number(aging?.bucket_0_30 ?? 0)
    const bucket31_60 = Number(aging?.bucket_31_60 ?? 0)
    const bucket61_90 = Number(aging?.bucket_61_90 ?? 0)
    const bucket90Plus = Number(aging?.bucket_90_plus ?? 0)
    const oldestInvoiceDays = Number(aging?.oldest_invoice_days ?? 0)
    const openInvoiceCount = Number(aging?.open_invoice_count ?? 0)

    const segment: 'VIP' | 'Repeat' | 'Regular' | 'Dormant' =
      customerType.toLowerCase() === 'vip' || periodBilled >= 50000
        ? 'VIP'
        : periodInvoices >= 2
        ? 'Repeat'
        : periodInvoices === 1
        ? 'Regular'
        : 'Dormant'

    return {
      customerId: id,
      customerCode,
      customerName,
      phone,
      email,
      area,
      customerType,
      isActive,
      periodInvoices,
      periodUnits,
      periodBilled,
      periodPaid,
      periodCredit,
      periodDiscounts,
      avgOrderValue,
      lastPurchaseDate,
      sharePct,
      creditLimit,
      creditDays,
      creditStatus,
      totalOutstanding,
      overdueAmount,
      creditUtilizationPct,
      bucket0_30,
      bucket31_60,
      bucket61_90,
      bucket90Plus,
      oldestInvoiceDays,
      openInvoiceCount,
      segment,
    }
  })

  // Apply customer type and health filters
  let filteredCustomers = mergedRows
  if (filters.customerType && filters.customerType !== 'all') {
    const targetType = filters.customerType.toLowerCase()
    filteredCustomers = filteredCustomers.filter((c) => {
      if (targetType === 'credit') return c.creditLimit > 0 || c.totalOutstanding > 0
      return c.customerType.toLowerCase() === targetType
    })
  }
  if (filters.health && filters.health !== 'all') {
    filteredCustomers = filteredCustomers.filter((c) => {
      if (filters.health === 'active_buyers') return c.periodInvoices > 0
      if (filters.health === 'has_balance') return c.totalOutstanding > 0.01
      if (filters.health === 'overdue') return c.overdueAmount > 0.01
      if (filters.health === 'near_limit') return c.creditLimit > 0 && c.creditUtilizationPct >= 80
      if (filters.health === 'inactive') return c.periodInvoices === 0
      return true
    })
  }

  filteredCustomers.sort(
    (a, b) => b.periodBilled - a.periodBilled || b.totalOutstanding - a.totalOutstanding
  )

  const agingRows = filteredCustomers
    .filter((c) => c.totalOutstanding > 0.01 || c.openInvoiceCount > 0)
    .sort((a, b) => b.totalOutstanding - a.totalOutstanding)

  // Period receipts filtered by date and branch
  const receipts = allReceipts.filter((r) => {
    if (r.status === 'reversed') return false
    const d = (r.receipt_date || '').slice(0, 10)
    if (filters.dateFrom && d < filters.dateFrom) return false
    if (filters.dateTo && d > filters.dateTo) return false
    if (branchParam && r.branch_id && r.branch_id !== branchParam) return false
    return true
  })

  // Period customer orders
  const orders = allOrders.filter((o) => {
    const d = (o.order_date || '').slice(0, 10)
    if (filters.dateFrom && d < filters.dateFrom) return false
    if (filters.dateTo && d > filters.dateTo) return false
    if (branchParam && o.branch_id && o.branch_id !== branchParam) return false
    return true
  })

  // Group breakdown builder (Type & Area)
  const buildGroupSummary = (
    pickName: (c: CustomerDirectoryAnalyticsRow) => string
  ): CustomerGroupSummary[] => {
    const map = new Map<string, CustomerGroupSummary>()
    for (const c of filteredCustomers) {
      const key = pickName(c) || 'General'
      const entry = map.get(key) ?? {
        name: key,
        customerCount: 0,
        activeBuyers: 0,
        periodBilled: 0,
        totalOutstanding: 0,
        overdueAmount: 0,
        sharePct: 0,
      }
      entry.customerCount += 1
      if (c.periodInvoices > 0) entry.activeBuyers += 1
      entry.periodBilled += c.periodBilled
      entry.totalOutstanding += c.totalOutstanding
      entry.overdueAmount += c.overdueAmount
      map.set(key, entry)
    }
    const denom = filteredCustomers.reduce((acc, c) => acc + c.periodBilled, 0)
    return Array.from(map.values())
      .map((g) => ({
        ...g,
        sharePct: denom > 0 ? (g.periodBilled / denom) * 100 : 0,
      }))
      .sort((a, b) => b.periodBilled - a.periodBilled || b.customerCount - a.customerCount)
  }

  const typeBreakdown = buildGroupSummary((c) => c.customerType.toUpperCase())
  const areaBreakdown = buildGroupSummary((c) => c.area)

  // KPI summary
  const periodTotalBilled = filteredCustomers.reduce((acc, c) => acc + c.periodBilled, 0)
  const periodTotalCollected = filteredCustomers.reduce((acc, c) => acc + c.periodPaid, 0)
  const totalPeriodOrdersCount = filteredCustomers.reduce((acc, c) => acc + c.periodInvoices, 0)
  const activePeriodBuyers = filteredCustomers.filter((c) => c.periodInvoices > 0).length
  const repeatBuyers = filteredCustomers.filter((c) => c.periodInvoices >= 2).length
  const totalReceivablesOutstanding = filteredCustomers.reduce((acc, c) => acc + c.totalOutstanding, 0)
  const totalOverdueReceivables = filteredCustomers.reduce((acc, c) => acc + c.overdueAmount, 0)
  const aging0_30 = filteredCustomers.reduce((acc, c) => acc + c.bucket0_30, 0)
  const aging31_60 = filteredCustomers.reduce((acc, c) => acc + c.bucket31_60, 0)
  const aging61_90 = filteredCustomers.reduce((acc, c) => acc + c.bucket61_90, 0)
  const aging90Plus = filteredCustomers.reduce((acc, c) => acc + c.bucket90Plus, 0)
  const customersNearOrOverLimit = filteredCustomers.filter(
    (c) => c.creditLimit > 0 && c.creditUtilizationPct >= 80
  ).length

  const periodReceiptsTotal = receipts.reduce((acc, r) => acc + Number(r.amount || 0), 0)
  const openOrders = orders.filter((o) => o.order_status !== 'delivered' && o.order_status !== 'cancelled')
  const openOrdersValue = openOrders.reduce((acc, o) => acc + Number(o.grand_total || 0), 0)

  const agingChart: AgingBucketChartPoint[] = [
    { bucket: '0–30 Days', amount: aging0_30 },
    { bucket: '31–60 Days', amount: aging31_60 },
    { bucket: '61–90 Days', amount: aging61_90 },
    { bucket: '90+ Days', amount: aging90Plus },
  ]

  const kpis: CustomerReportKpis = {
    totalRegisteredCustomers: filteredCustomers.length,
    activePeriodBuyers,
    repeatBuyers,
    periodTotalBilled,
    periodTotalCollected,
    periodAverageOrderValue: totalPeriodOrdersCount > 0 ? periodTotalBilled / totalPeriodOrdersCount : 0,
    totalReceivablesOutstanding,
    totalOverdueReceivables,
    collectionRatePct:
      periodTotalBilled > 0 ? Math.min(100, (periodTotalCollected / periodTotalBilled) * 100) : 0,
    aging0_30,
    aging31_60,
    aging61_90,
    aging90Plus,
    periodReceiptsTotal,
    periodReceiptsCount: receipts.length,
    openOrdersCount: openOrders.length,
    openOrdersValue,
    customersNearOrOverLimit,
  }

  return {
    kpis,
    customers: filteredCustomers,
    agingRows,
    agingChart,
    typeBreakdown,
    areaBreakdown,
    receipts,
    orders,
  }
}
