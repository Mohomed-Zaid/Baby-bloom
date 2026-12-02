import { listStaff } from './staffService'
import { fetchShiftHistory } from './shiftService'
import { fetchAuditTrail } from './auditService'
import { fetchSalesReportData } from './salesReportsService'
import { listInvoices } from './sales'
import type { PosRegisterSession } from '../types/shift'
import type { StaffProfile } from '../types/staff'
import type { SystemAuditLogEntry } from '../types/audit'

export type StaffRoleFilter = 'all' | 'management' | 'cashier' | 'sales_rep' | 'inactive'

export interface StaffReportFilters {
  dateFrom: string
  dateTo: string
  branchId?: string
  roleFilter?: StaffRoleFilter
}

export interface StaffPerformanceRow {
  key: string
  staffId: string
  userId: string
  staffCode: string
  fullName: string
  designation: string
  roleLevel: string
  departmentName: string
  branchName: string
  email: string
  mobileNumber: string
  isActive: boolean
  commissionRate: number
  periodBills: number
  periodUnits: number
  periodSalesTotal: number
  periodGrossProfit: number
  periodCollected: number
  periodCreditIssued: number
  periodDiscounts: number
  avgBillValue: number
  estimatedCommission: number
  voidCount: number
  shiftCount: number
  shiftCashSales: number
  shiftCardSales: number
  totalCashVariance: number
  auditEventCount: number
  salesSharePct: number
}

export interface DepartmentSummary {
  name: string
  headcount: number
  activeCount: number
  totalBills: number
  totalSales: number
  totalCommission: number
  totalDiscounts: number
  shiftCount: number
  sharePct: number
}

export interface StaffShiftAuditRow {
  id: string
  openedDate: string
  terminalName: string
  branchName: string
  cashierName: string
  status: string
  openingFloat: number
  cashSales: number
  cardSales: number
  creditSales: number
  expectedCash: number
  countedCash: number
  variance: number
}

export interface StaffReportKpis {
  totalStaff: number
  activeStaff: number
  billingStaffCount: number
  totalStaffSales: number
  totalDiscountsGranted: number
  totalEstimatedCommission: number
  totalVoidedBills: number
  totalShiftsOperated: number
  openShiftsCount: number
  netCashVariance: number
  absoluteCashVariance: number
  totalStaffAuditEvents: number
}

export interface StaffReportDataset {
  kpis: StaffReportKpis
  staffRows: StaffPerformanceRow[]
  departmentBreakdown: DepartmentSummary[]
  shiftRows: StaffShiftAuditRow[]
  recentActivity: SystemAuditLogEntry[]
}

function classifyRole(profile: StaffProfile): 'management' | 'cashier' | 'sales_rep' {
  const txt = `${profile.role_level || ''} ${profile.designation || ''} ${profile.department_name || ''}`.toLowerCase()
  if (txt.includes('cashier')) return 'cashier'
  if (txt.includes('sales') || txt.includes('rep')) return 'sales_rep'
  return 'management'
}

export async function fetchStaffReportData(
  filters: StaffReportFilters
): Promise<StaffReportDataset> {
  const branchParam = filters.branchId && filters.branchId !== 'all' ? filters.branchId : undefined

  const [staffProfiles, salesData, cancelledRes, shiftsRaw, auditEvents] = await Promise.all([
    listStaff({ status: 'all', branchId: branchParam }).catch(() => [] as StaffProfile[]),
    fetchSalesReportData({
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
      branchId: branchParam,
    }).catch(() => null),
    listInvoices({
      page: 1,
      pageSize: 500,
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
      branchId: branchParam,
      status: 'cancelled',
    }).catch(() => ({ rows: [], count: 0 })),
    fetchShiftHistory(branchParam, 200).catch(() => [] as PosRegisterSession[]),
    fetchAuditTrail(
      {
        date_from: filters.dateFrom,
        date_to: filters.dateTo,
      },
      400
    )
      .then((evs) =>
        branchParam ? evs.filter((e) => !e.branch_id || e.branch_id === branchParam) : evs
      )
      .catch(() => [] as SystemAuditLogEntry[]),
  ])

  // Build lookup matchers from staff profiles
  const staffByUserId = new Map<string, StaffProfile>()
  const staffById = new Map<string, StaffProfile>()
  const staffByName = new Map<string, StaffProfile>()
  const staffByEmail = new Map<string, StaffProfile>()

  for (const s of staffProfiles) {
    staffById.set(s.id, s)
    if (s.user_id) staffByUserId.set(s.user_id, s)
    const fullName = (s.full_name || `${s.first_name} ${s.last_name || ''}`.trim()).toLowerCase()
    if (fullName) staffByName.set(fullName, s)
    if (s.email) staffByEmail.set(s.email.trim().toLowerCase(), s)
  }

  // Mutable accumulator keyed by staffId or synthetic label
  interface StaffAcc {
    key: string
    staffId: string
    userId: string
    staffCode: string
    fullName: string
    designation: string
    roleLevel: string
    departmentName: string
    branchName: string
    email: string
    mobileNumber: string
    isActive: boolean
    commissionRate: number
    roleBucket: 'management' | 'cashier' | 'sales_rep'
    periodBills: number
    periodUnits: number
    periodSalesTotal: number
    periodGrossProfit: number
    periodCollected: number
    periodCreditIssued: number
    periodDiscounts: number
    voidCount: number
    shiftCount: number
    shiftCashSales: number
    shiftCardSales: number
    totalCashVariance: number
    auditEventCount: number
  }

  const accMap = new Map<string, StaffAcc>()

  for (const s of staffProfiles) {
    const fullName = s.full_name || `${s.first_name}${s.last_name ? ' ' + s.last_name : ''}`.trim()
    accMap.set(s.id, {
      key: s.id,
      staffId: s.id,
      userId: s.user_id || s.id,
      staffCode: s.staff_code || 'STF',
      fullName,
      designation: s.designation || 'Staff',
      roleLevel: s.role_level || 'Staff',
      departmentName: s.department_name || 'Store Operations',
      branchName: s.branch_name || 'Main Branch',
      email: s.email || '—',
      mobileNumber: s.mobile_number || '—',
      isActive: s.is_active !== false,
      commissionRate: Number(s.commission_rate || 0),
      roleBucket: classifyRole(s),
      periodBills: 0,
      periodUnits: 0,
      periodSalesTotal: 0,
      periodGrossProfit: 0,
      periodCollected: 0,
      periodCreditIssued: 0,
      periodDiscounts: 0,
      voidCount: 0,
      shiftCount: 0,
      shiftCashSales: 0,
      shiftCardSales: 0,
      totalCashVariance: 0,
      auditEventCount: 0,
    })
  }

  const resolveOrCreateAcc = (
    hintUserId?: string | null,
    hintName?: string | null,
    fallbackBranch?: string | null
  ): StaffAcc => {
    const byUid = hintUserId ? staffByUserId.get(hintUserId) || staffById.get(hintUserId) : undefined
    if (byUid && accMap.has(byUid.id)) return accMap.get(byUid.id)!

    const cleanName = (hintName || '').trim()
    const cleanLower = cleanName.toLowerCase()
    if (cleanLower) {
      for (const s of staffProfiles) {
        const sName = (s.full_name || `${s.first_name} ${s.last_name || ''}`.trim()).toLowerCase()
        if (sName === cleanLower || cleanLower.includes(sName) || (s.email && cleanLower.includes(s.email.toLowerCase()))) {
          return accMap.get(s.id)!
        }
      }
    }

    const syntheticKey = `ext:${cleanLower || hintUserId || 'cashier'}`
    const existing = accMap.get(syntheticKey)
    if (existing) return existing

    const label = cleanName || 'POS Cashier'
    const isCashier = label.toLowerCase().includes('cashier')
    const created: StaffAcc = {
      key: syntheticKey,
      staffId: hintUserId || syntheticKey,
      userId: hintUserId || syntheticKey,
      staffCode: isCashier ? 'CSH' : 'USR',
      fullName: label,
      designation: isCashier ? 'Cashier Counter' : 'System User',
      roleLevel: isCashier ? 'Cashier' : 'Staff',
      departmentName: isCashier ? 'Cashier Counter' : 'Sales Operations',
      branchName: fallbackBranch || 'Main Branch',
      email: '—',
      mobileNumber: '—',
      isActive: true,
      commissionRate: isCashier ? 1.0 : 0,
      roleBucket: isCashier ? 'cashier' : 'management',
      periodBills: 0,
      periodUnits: 0,
      periodSalesTotal: 0,
      periodGrossProfit: 0,
      periodCollected: 0,
      periodCreditIssued: 0,
      periodDiscounts: 0,
      voidCount: 0,
      shiftCount: 0,
      shiftCashSales: 0,
      shiftCardSales: 0,
      totalCashVariance: 0,
      auditEventCount: 0,
    }
    accMap.set(syntheticKey, created)
    return created
  }

  // Attribute active sales invoices
  for (const inv of salesData?.invoices ?? []) {
    const acc = resolveOrCreateAcc(null, inv.cashierName || inv.salesRepName, inv.branchName)
    acc.periodBills += 1
    acc.periodUnits += inv.unitsSold
    acc.periodSalesTotal += inv.grandTotal
    acc.periodGrossProfit += inv.grossProfit
    acc.periodCollected += inv.receivedAmount
    acc.periodCreditIssued += inv.creditAmount
    acc.periodDiscounts += inv.discountTotal
  }

  // Attribute cancelled/voided invoices
  for (const cinv of cancelledRes.rows || []) {
    const acc = resolveOrCreateAcc(
      cinv.cashier_id || cinv.created_by,
      cinv.created_user,
      cinv.branch_name
    )
    acc.voidCount += 1
  }

  // Filter shifts to period and attribute
  const periodShifts = shiftsRaw.filter((sh) => {
    const d = (sh.opened_at || '').slice(0, 10)
    if (filters.dateFrom && d < filters.dateFrom) return false
    if (filters.dateTo && d > filters.dateTo) return false
    return true
  })

  const shiftRows: StaffShiftAuditRow[] = periodShifts.map((sh) => {
    const acc = resolveOrCreateAcc(sh.cashier_id, sh.cashier_name, sh.branch_name)
    acc.shiftCount += 1
    acc.shiftCashSales += Number(sh.total_sales_cash || 0)
    acc.shiftCardSales += Number(sh.total_sales_card || 0)
    const variance = Number(sh.cash_difference ?? 0)
    acc.totalCashVariance += variance

    return {
      id: sh.id,
      openedDate: (sh.opened_at || '').slice(0, 10),
      terminalName: sh.terminal_name || 'POS Counter',
      branchName: sh.branch_name || acc.branchName,
      cashierName: acc.fullName,
      status: sh.status,
      openingFloat: Number(sh.opening_cash_float || 0),
      cashSales: Number(sh.total_sales_cash || 0),
      cardSales: Number(sh.total_sales_card || 0),
      creditSales: Number(sh.total_sales_credit || 0),
      expectedCash: Number(sh.expected_cash_balance ?? 0),
      countedCash: Number(sh.closing_cash_counted ?? 0),
      variance,
    }
  })

  // Attribute audit events
  for (const ev of auditEvents) {
    const acc = resolveOrCreateAcc(ev.user_id, ev.user_name || ev.user_email, ev.branch_name)
    acc.auditEventCount += 1
  }

  // Apply role filter
  let filteredAccs = Array.from(accMap.values())
  if (filters.roleFilter && filters.roleFilter !== 'all') {
    if (filters.roleFilter === 'inactive') {
      filteredAccs = filteredAccs.filter((a) => !a.isActive)
    } else {
      filteredAccs = filteredAccs.filter((a) => a.roleBucket === filters.roleFilter)
    }
  }

  const totalStaffSales = filteredAccs.reduce((sum, a) => sum + a.periodSalesTotal, 0)

  const staffRows: StaffPerformanceRow[] = filteredAccs
    .map((a) => ({
      key: a.key,
      staffId: a.staffId,
      userId: a.userId,
      staffCode: a.staffCode,
      fullName: a.fullName,
      designation: a.designation,
      roleLevel: a.roleLevel,
      departmentName: a.departmentName,
      branchName: a.branchName,
      email: a.email,
      mobileNumber: a.mobileNumber,
      isActive: a.isActive,
      commissionRate: a.commissionRate,
      periodBills: a.periodBills,
      periodUnits: a.periodUnits,
      periodSalesTotal: a.periodSalesTotal,
      periodGrossProfit: a.periodGrossProfit,
      periodCollected: a.periodCollected,
      periodCreditIssued: a.periodCreditIssued,
      periodDiscounts: a.periodDiscounts,
      avgBillValue: a.periodBills > 0 ? a.periodSalesTotal / a.periodBills : 0,
      estimatedCommission: (a.periodSalesTotal * a.commissionRate) / 100,
      voidCount: a.voidCount,
      shiftCount: a.shiftCount,
      shiftCashSales: a.shiftCashSales,
      shiftCardSales: a.shiftCardSales,
      totalCashVariance: a.totalCashVariance,
      auditEventCount: a.auditEventCount,
      salesSharePct: totalStaffSales > 0 ? (a.periodSalesTotal / totalStaffSales) * 100 : 0,
    }))
    .sort((a, b) => b.periodSalesTotal - a.periodSalesTotal || b.shiftCount - a.shiftCount)

  // Department Breakdown
  const deptMap = new Map<string, DepartmentSummary>()
  for (const r of staffRows) {
    const dept = r.departmentName || 'General'
    const entry = deptMap.get(dept) ?? {
      name: dept,
      headcount: 0,
      activeCount: 0,
      totalBills: 0,
      totalSales: 0,
      totalCommission: 0,
      totalDiscounts: 0,
      shiftCount: 0,
      sharePct: 0,
    }
    entry.headcount += 1
    if (r.isActive) entry.activeCount += 1
    entry.totalBills += r.periodBills
    entry.totalSales += r.periodSalesTotal
    entry.totalCommission += r.estimatedCommission
    entry.totalDiscounts += r.periodDiscounts
    entry.shiftCount += r.shiftCount
    deptMap.set(dept, entry)
  }
  const departmentBreakdown: DepartmentSummary[] = Array.from(deptMap.values())
    .map((d) => ({
      ...d,
      sharePct: totalStaffSales > 0 ? (d.totalSales / totalStaffSales) * 100 : 0,
    }))
    .sort((a, b) => b.totalSales - a.totalSales || b.headcount - a.headcount)

  // KPIs
  const kpis: StaffReportKpis = {
    totalStaff: staffRows.length,
    activeStaff: staffRows.filter((s) => s.isActive).length,
    billingStaffCount: staffRows.filter((s) => s.periodBills > 0).length,
    totalStaffSales,
    totalDiscountsGranted: staffRows.reduce((sum, s) => sum + s.periodDiscounts, 0),
    totalEstimatedCommission: staffRows.reduce((sum, s) => sum + s.estimatedCommission, 0),
    totalVoidedBills: staffRows.reduce((sum, s) => sum + s.voidCount, 0),
    totalShiftsOperated: shiftRows.length,
    openShiftsCount: shiftRows.filter((sh) => sh.status === 'open').length,
    netCashVariance: shiftRows.reduce((sum, sh) => sum + sh.variance, 0),
    absoluteCashVariance: shiftRows.reduce((sum, sh) => sum + Math.abs(sh.variance), 0),
    totalStaffAuditEvents: auditEvents.length,
  }

  return {
    kpis,
    staffRows,
    departmentBreakdown,
    shiftRows,
    recentActivity: auditEvents.slice(0, 120),
  }
}
