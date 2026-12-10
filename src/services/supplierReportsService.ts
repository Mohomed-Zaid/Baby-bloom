import { requireSupabase } from './client'
import { isBackendOffline } from '../lib/supabase'
import { MOCK_VENDORS } from './mockData'
import {
  listSupplierBalances,
  getSupplierAgingBreakdown,
  listSupplierPayments,
  type SupplierAgingRow,
} from './purchasing'
import { fetchPurchaseReportData } from './purchaseReportsService'
import type { PurchasePayment, PurchaseReturnRow, SupplierBalance } from '../types/purchasing'

export type SupplierHealthFilter = 'all' | 'active_vendors' | 'has_payable' | 'overdue' | 'dormant'

export interface SupplierReportFilters {
  dateFrom: string
  dateTo: string
  branchId?: string
  health?: SupplierHealthFilter
}

interface VendorDirectoryEntry {
  id: string
  vendor_code: string
  name: string
  phone?: string | null
  email?: string | null
  contact_person?: string | null
  credit_days?: number | null
  status?: string | null
  is_active?: boolean
}

export interface SupplierAnalyticsRow {
  vendorId: string
  vendorCode: string
  vendorName: string
  contactPerson: string
  phone: string
  email: string
  paymentTermsDays: number
  isActive: boolean
  periodPos: number
  periodUnits: number
  periodGrossSpend: number
  periodReturns: number
  periodNetSpend: number
  periodPaid: number
  periodPayable: number
  avgPoValue: number
  lastPurchaseDate: string
  sharePct: number
  openingBalance: number
  supplierAdvance: number
  totalOutstanding: number
  overdueAmount: number
  bucket0_30: number
  bucket31_60: number
  bucket61_90: number
  bucket90Plus: number
  oldestBillDays: number
  openBillCount: number
  tier: 'Strategic' | 'Core' | 'Occasional' | 'Inactive'
}

export interface SupplierAgingChartPoint {
  bucket: string
  amount: number
}

export interface PaymentMethodSummary {
  method: string
  label: string
  count: number
  amount: number
}

export interface SupplierReportKpis {
  totalRegisteredSuppliers: number
  activePeriodSuppliers: number
  periodGrossSpend: number
  periodReturnsTotal: number
  periodNetSpend: number
  periodPaidTotal: number
  settlementRatePct: number
  averagePoValue: number
  totalPayablesOutstanding: number
  totalOverduePayables: number
  totalSupplierAdvances: number
  aging0_30: number
  aging31_60: number
  aging61_90: number
  aging90Plus: number
  periodPaymentsCount: number
  periodPaymentsAmount: number
}

export interface SupplierReportDataset {
  kpis: SupplierReportKpis
  suppliers: SupplierAnalyticsRow[]
  agingRows: SupplierAnalyticsRow[]
  agingChart: SupplierAgingChartPoint[]
  payments: PurchasePayment[]
  paymentMethodMix: PaymentMethodSummary[]
  returns: PurchaseReturnRow[]
}

const METHOD_LABELS: Record<string, string> = {
  cash: 'Cash',
  bank: 'Bank Transfer',
  cheque: 'Cheque',
  card: 'Corporate Card',
  online: 'Online / EFT',
  supplier_advance: 'Advance Offset',
}

async function fetchVendorMasterDirectory(): Promise<VendorDirectoryEntry[]> {
  if (!isBackendOffline()) {
    const { data, error } = await requireSupabase()
      .from('vendors')
      .select('id, vendor_code, name, phone, email, contact_person, credit_days, status')
      .order('name')
      .limit(1000)
    if (error) {
      console.error('Failed to fetch vendor directory:', error)
      throw error
    }
    return ((data || []) as Array<{
      id: string
      vendor_code: string
      name: string
      phone?: string | null
      email?: string | null
      contact_person?: string | null
      credit_days?: number | null
      status?: string | null
    }>).map((v) => ({
      ...v,
      credit_days: v.credit_days ?? 0,
      is_active: v.status === 'active',
    }))
  }
  return MOCK_VENDORS.map((v) => ({
    id: v.id,
    vendor_code: v.vendor_code,
    name: v.name,
    phone: v.phone,
    email: v.email,
    contact_person: 'Procurement Desk',
    credit_days: 30,
    status: v.is_active ? 'active' : 'inactive',
    is_active: v.is_active,
  }))
}

export async function fetchSupplierReportData(
  filters: SupplierReportFilters
): Promise<SupplierReportDataset> {
  const branchParam = filters.branchId && filters.branchId !== 'all' ? filters.branchId : undefined

  const [masterVendors, balances, agingList, purchaseData, allPayments] = await Promise.all([
    fetchVendorMasterDirectory().catch((): VendorDirectoryEntry[] => []),
    listSupplierBalances('').catch(() => [] as SupplierBalance[]),
    getSupplierAgingBreakdown('').catch(() => [] as SupplierAgingRow[]),
    fetchPurchaseReportData({
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
      branchId: branchParam,
    }).catch(() => null),
    listSupplierPayments().catch(() => [] as PurchasePayment[]),
  ])

  const masterById = new Map<string, VendorDirectoryEntry>()
  for (const v of masterVendors) masterById.set(v.id, v)

  const balanceById = new Map<string, SupplierBalance>()
  for (const b of balances) balanceById.set(b.vendor_id, b)

  const agingById = new Map<string, SupplierAgingRow>()
  for (const a of agingList) agingById.set(a.vendor_id, a)

  const periodPurchaseById = new Map<
    string,
    {
      vendorName: string
      vendorCode: string
      poCount: number
      units: number
      grossSpend: number
      returns: number
      netSpend: number
      paid: number
      payable: number
      avgPo: number
      lastDate: string
    }
  >()
  for (const vp of purchaseData?.vendorPurchases ?? []) {
    periodPurchaseById.set(vp.vendorId, {
      vendorName: vp.vendorName,
      vendorCode: vp.vendorCode,
      poCount: vp.poCount,
      units: vp.unitsReceived,
      grossSpend: vp.grossSpend,
      returns: vp.returnsTotal,
      netSpend: vp.netSpend,
      paid: vp.totalPaid,
      payable: vp.periodPayable,
      avgPo: vp.avgPoValue,
      lastDate: vp.lastPurchaseDate,
    })
  }

  const allVendorIds = new Set<string>([
    ...masterById.keys(),
    ...balanceById.keys(),
    ...agingById.keys(),
    ...periodPurchaseById.keys(),
  ])

  const totalPeriodGrossAll = purchaseData?.kpis.grossPurchases ?? 0

  const mergedRows: SupplierAnalyticsRow[] = Array.from(allVendorIds).map((id) => {
    const master = masterById.get(id)
    const bal = balanceById.get(id)
    const aging = agingById.get(id)
    const pp = periodPurchaseById.get(id)

    const vendorName =
      master?.name || bal?.vendor_name || aging?.vendor_name || pp?.vendorName || 'Supplier'
    const vendorCode =
      master?.vendor_code || bal?.vendor_code || aging?.vendor_code || pp?.vendorCode || 'VEND'
    const phone = master?.phone || bal?.phone || aging?.phone || '—'
    const email = master?.email || bal?.email || aging?.email || '—'
    const contactPerson = master?.contact_person || 'Account Manager'
    const paymentTermsDays = Number(master?.credit_days ?? 0)
    const isActive = master?.is_active !== false

    const periodPos = pp?.poCount ?? 0
    const periodUnits = pp?.units ?? 0
    const periodGrossSpend = pp?.grossSpend ?? 0
    const periodReturns = pp?.returns ?? 0
    const periodNetSpend = pp?.netSpend ?? 0
    const periodPaid = pp?.paid ?? 0
    const periodPayable = pp?.payable ?? 0
    const avgPoValue = pp?.avgPo ?? 0
    const lastPurchaseDate = pp?.lastDate || bal?.last_transaction_date || '—'
    const sharePct = totalPeriodGrossAll > 0 ? (periodGrossSpend / totalPeriodGrossAll) * 100 : 0

    const openingBalance = Number(bal?.opening_balance ?? 0)
    const supplierAdvance = Number(bal?.supplier_advance ?? 0)
    const totalOutstanding = Number(aging?.total_outstanding ?? bal?.total_outstanding ?? 0)
    const overdueAmount = Number(aging?.overdue_amount ?? bal?.overdue_amount ?? 0)
    const bucket0_30 = Number(aging?.bucket_0_30 ?? 0)
    const bucket31_60 = Number(aging?.bucket_31_60 ?? 0)
    const bucket61_90 = Number(aging?.bucket_61_90 ?? 0)
    const bucket90Plus = Number(aging?.bucket_90_plus ?? 0)
    const oldestBillDays = Number(aging?.oldest_bill_days ?? 0)
    const openBillCount = Number(aging?.open_bill_count ?? 0)

    const tier: 'Strategic' | 'Core' | 'Occasional' | 'Inactive' =
      sharePct >= 20 || periodGrossSpend >= 150000
        ? 'Strategic'
        : periodPos >= 2
        ? 'Core'
        : periodPos === 1
        ? 'Occasional'
        : 'Inactive'

    return {
      vendorId: id,
      vendorCode,
      vendorName,
      contactPerson,
      phone,
      email,
      paymentTermsDays,
      isActive,
      periodPos,
      periodUnits,
      periodGrossSpend,
      periodReturns,
      periodNetSpend,
      periodPaid,
      periodPayable,
      avgPoValue,
      lastPurchaseDate,
      sharePct,
      openingBalance,
      supplierAdvance,
      totalOutstanding,
      overdueAmount,
      bucket0_30,
      bucket31_60,
      bucket61_90,
      bucket90Plus,
      oldestBillDays,
      openBillCount,
      tier,
    }
  })

  // Apply health filter
  let filteredSuppliers = mergedRows
  if (filters.health && filters.health !== 'all') {
    filteredSuppliers = filteredSuppliers.filter((s) => {
      if (filters.health === 'active_vendors') return s.periodPos > 0
      if (filters.health === 'has_payable') return s.totalOutstanding > 0.01
      if (filters.health === 'overdue') return s.overdueAmount > 0.01
      if (filters.health === 'dormant') return s.periodPos === 0
      return true
    })
  }

  filteredSuppliers.sort(
    (a, b) => b.periodGrossSpend - a.periodGrossSpend || b.totalOutstanding - a.totalOutstanding
  )

  const agingRows = filteredSuppliers
    .filter((s) => s.totalOutstanding > 0.01 || s.openBillCount > 0)
    .sort((a, b) => b.totalOutstanding - a.totalOutstanding)

  // Period supplier payments filtered by date range & branch
  const payments = allPayments.filter((p) => {
    if (p.status === 'reversed') return false
    const d = (p.payment_date || '').slice(0, 10)
    if (filters.dateFrom && d < filters.dateFrom) return false
    if (filters.dateTo && d > filters.dateTo) return false
    if (branchParam && p.branch_id && p.branch_id !== branchParam) return false
    return true
  })

  const mixMap = new Map<string, PaymentMethodSummary>()
  for (const pm of payments) {
    const key = pm.payment_method || 'bank'
    const entry = mixMap.get(key) ?? {
      method: key,
      label: METHOD_LABELS[key] || key.replaceAll('_', ' '),
      count: 0,
      amount: 0,
    }
    entry.count += 1
    entry.amount += Number(pm.amount || 0)
    mixMap.set(key, entry)
  }
  const paymentMethodMix = Array.from(mixMap.values()).sort((a, b) => b.amount - a.amount)

  // KPIs
  const periodGrossSpend = filteredSuppliers.reduce((acc, s) => acc + s.periodGrossSpend, 0)
  const periodReturnsTotal = filteredSuppliers.reduce((acc, s) => acc + s.periodReturns, 0)
  const periodNetSpend = filteredSuppliers.reduce((acc, s) => acc + s.periodNetSpend, 0)
  const periodPaidTotal = filteredSuppliers.reduce((acc, s) => acc + s.periodPaid, 0)
  const totalPos = filteredSuppliers.reduce((acc, s) => acc + s.periodPos, 0)
  const activePeriodSuppliers = filteredSuppliers.filter((s) => s.periodPos > 0).length
  const totalPayablesOutstanding = filteredSuppliers.reduce((acc, s) => acc + s.totalOutstanding, 0)
  const totalOverduePayables = filteredSuppliers.reduce((acc, s) => acc + s.overdueAmount, 0)
  const totalSupplierAdvances = filteredSuppliers.reduce((acc, s) => acc + s.supplierAdvance, 0)
  const aging0_30 = filteredSuppliers.reduce((acc, s) => acc + s.bucket0_30, 0)
  const aging31_60 = filteredSuppliers.reduce((acc, s) => acc + s.bucket31_60, 0)
  const aging61_90 = filteredSuppliers.reduce((acc, s) => acc + s.bucket61_90, 0)
  const aging90Plus = filteredSuppliers.reduce((acc, s) => acc + s.bucket90Plus, 0)
  const periodPaymentsAmount = payments.reduce((acc, p) => acc + Number(p.amount || 0), 0)

  const agingChart: SupplierAgingChartPoint[] = [
    { bucket: '0–30 Days', amount: aging0_30 },
    { bucket: '31–60 Days', amount: aging31_60 },
    { bucket: '61–90 Days', amount: aging61_90 },
    { bucket: '90+ Days', amount: aging90Plus },
  ]

  const kpis: SupplierReportKpis = {
    totalRegisteredSuppliers: filteredSuppliers.length,
    activePeriodSuppliers,
    periodGrossSpend,
    periodReturnsTotal,
    periodNetSpend,
    periodPaidTotal,
    settlementRatePct:
      periodGrossSpend > 0 ? Math.min(100, (periodPaidTotal / periodGrossSpend) * 100) : 0,
    averagePoValue: totalPos > 0 ? periodGrossSpend / totalPos : 0,
    totalPayablesOutstanding,
    totalOverduePayables,
    totalSupplierAdvances,
    aging0_30,
    aging31_60,
    aging61_90,
    aging90Plus,
    periodPaymentsCount: payments.length,
    periodPaymentsAmount,
  }

  return {
    kpis,
    suppliers: filteredSuppliers,
    agingRows,
    agingChart,
    payments,
    paymentMethodMix,
    returns: purchaseData?.returns ?? [],
  }
}
