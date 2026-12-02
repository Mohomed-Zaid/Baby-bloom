import dayjs from 'dayjs'
import { fetchAuditTrail } from './auditService'
import { listInvoices } from './sales'
import { listPurchases } from './purchasing'
import { fetchShiftHistory } from './shiftService'
import { listStockAdjustmentDocuments } from './inventory'
import type { SystemAuditLogEntry } from '../types/audit'

export interface AuditReportFilters {
  dateFrom: string
  dateTo: string
  branchId?: string
  eventType?: string
  severity?: string
}

export interface AuditDailyPoint {
  date: string
  label: string
  total: number
  critical: number
  warning: number
  info: number
}

export interface AuditGroupCount {
  key: string
  label: string
  count: number
  criticalCount: number
  warningCount: number
  sharePct: number
}

export interface AuditUserSummary {
  userKey: string
  userName: string
  userEmail: string
  totalEvents: number
  criticalEvents: number
  warningEvents: number
  loginCount: number
  privilegeChanges: number
  lastActivityAt: string
}

export interface ComplianceExceptionRow {
  id: string
  date: string
  category: 'Voided Sale' | 'Voided Purchase' | 'Cash Variance' | 'Stock Shrinkage' | 'Privilege Change'
  reference: string
  actor: string
  branchName: string
  description: string
  financialImpact: number
  severity: 'critical' | 'warning' | 'info'
}

export interface AuditReportKpis {
  totalEvents: number
  criticalEvents: number
  warningEvents: number
  infoEvents: number
  uniqueUsersActive: number
  loginEventsCount: number
  privilegeChangesCount: number
  voidedInvoicesCount: number
  voidedInvoicesAmount: number
  voidedPurchasesCount: number
  cashVarianceShiftsCount: number
  netCashVariance: number
  shrinkageDocsCount: number
  shrinkageCost: number
}

export interface AuditReportDataset {
  kpis: AuditReportKpis
  events: SystemAuditLogEntry[]
  dailyTrend: AuditDailyPoint[]
  severityBreakdown: AuditGroupCount[]
  eventTypeBreakdown: AuditGroupCount[]
  userActivity: AuditUserSummary[]
  exceptions: ComplianceExceptionRow[]
  availableEventTypes: string[]
}

function extractTitle(ev: SystemAuditLogEntry): string {
  if (typeof ev.metadata?.title === 'string' && ev.metadata.title) return ev.metadata.title
  if (typeof ev.new_values?.title === 'string' && ev.new_values.title) return ev.new_values.title
  if (typeof ev.new_values?.reason === 'string' && ev.new_values.reason) return ev.new_values.reason
  return ev.target_table ? `${ev.event_type} on ${ev.target_table}` : ev.event_type
}

export async function fetchAuditReportData(
  filters: AuditReportFilters
): Promise<AuditReportDataset> {
  const branchParam = filters.branchId && filters.branchId !== 'all' ? filters.branchId : undefined

  const [rawEvents, cancelledSalesRes, cancelledPurchasesRes, shiftsRaw, adjustmentsRes] =
    await Promise.all([
      fetchAuditTrail(
        {
          date_from: filters.dateFrom,
          date_to: filters.dateTo,
          event_type: filters.eventType && filters.eventType !== 'all' ? filters.eventType : undefined,
          severity: filters.severity && filters.severity !== 'all' ? filters.severity : undefined,
        },
        500
      ).catch(() => [] as SystemAuditLogEntry[]),
      listInvoices({
        page: 1,
        pageSize: 500,
        dateFrom: filters.dateFrom,
        dateTo: filters.dateTo,
        branchId: branchParam,
        status: 'cancelled',
      }).catch(() => ({ rows: [], count: 0 })),
      listPurchases({
        page: 1,
        pageSize: 500,
        dateFrom: filters.dateFrom,
        dateTo: filters.dateTo,
        branchId: branchParam,
        status: 'cancelled',
      }).catch(() => ({ rows: [], count: 0 })),
      fetchShiftHistory(branchParam, 200).catch(() => []),
      listStockAdjustmentDocuments({
        page: 1,
        pageSize: 300,
        branchId: branchParam,
        dateFrom: filters.dateFrom,
        dateTo: filters.dateTo,
      }).catch(() => ({ rows: [], count: 0 })),
    ])

  const events = branchParam
    ? rawEvents.filter((e) => !e.branch_id || e.branch_id === branchParam)
    : rawEvents

  const availableEventTypes = Array.from(new Set(events.map((e) => e.event_type))).sort()

  // Severity counts
  let criticalEvents = 0
  let warningEvents = 0
  let infoEvents = 0

  const sevMap = new Map<string, AuditGroupCount>()
  const typeMap = new Map<string, AuditGroupCount>()
  const userMap = new Map<string, AuditUserSummary>()
  const trendMap = new Map<string, AuditDailyPoint>()

  const startDay = dayjs(filters.dateFrom)
  const endDay = dayjs(filters.dateTo)
  if (startDay.isValid() && endDay.isValid()) {
    const diff = endDay.diff(startDay, 'day')
    if (diff >= 0 && diff <= 62) {
      for (let d = 0; d <= diff; d++) {
        const cur = startDay.add(d, 'day')
        const k = cur.format('YYYY-MM-DD')
        trendMap.set(k, {
          date: k,
          label: cur.format('DD MMM'),
          total: 0,
          critical: 0,
          warning: 0,
          info: 0,
        })
      }
    }
  }

  let loginEventsCount = 0
  let privilegeChangesCount = 0

  for (const ev of events) {
    const sev = String(ev.severity || 'info').toLowerCase()
    const isCrit = sev === 'critical' || sev === 'high'
    const isWarn = sev === 'warning' || sev === 'medium'
    if (isCrit) criticalEvents += 1
    else if (isWarn) warningEvents += 1
    else infoEvents += 1

    if (ev.event_type === 'login' || ev.event_type === 'session_open') loginEventsCount += 1
    if (ev.event_type === 'permission_change' || ev.event_type === 'user_privilege_change') {
      privilegeChangesCount += 1
    }

    // Severity group
    const sEntry = sevMap.get(sev) ?? {
      key: sev,
      label: sev.toUpperCase(),
      count: 0,
      criticalCount: 0,
      warningCount: 0,
      sharePct: 0,
    }
    sEntry.count += 1
    if (isCrit) sEntry.criticalCount += 1
    if (isWarn) sEntry.warningCount += 1
    sevMap.set(sev, sEntry)

    // Event Type group
    const tKey = ev.event_type || 'other'
    const tEntry = typeMap.get(tKey) ?? {
      key: tKey,
      label: tKey.replaceAll('_', ' ').toUpperCase(),
      count: 0,
      criticalCount: 0,
      warningCount: 0,
      sharePct: 0,
    }
    tEntry.count += 1
    if (isCrit) tEntry.criticalCount += 1
    if (isWarn) tEntry.warningCount += 1
    typeMap.set(tKey, tEntry)

    // User Activity
    const uKey = ev.user_id || ev.user_email || ev.user_name || 'system'
    const uEntry = userMap.get(uKey) ?? {
      userKey: uKey,
      userName: ev.user_name || ev.user_email || 'System / Auto',
      userEmail: ev.user_email || '—',
      totalEvents: 0,
      criticalEvents: 0,
      warningEvents: 0,
      loginCount: 0,
      privilegeChanges: 0,
      lastActivityAt: ev.created_at,
    }
    uEntry.totalEvents += 1
    if (isCrit) uEntry.criticalEvents += 1
    if (isWarn) uEntry.warningEvents += 1
    if (ev.event_type === 'login' || ev.event_type === 'session_open') uEntry.loginCount += 1
    if (ev.event_type === 'permission_change' || ev.event_type === 'user_privilege_change') {
      uEntry.privilegeChanges += 1
    }
    if (ev.created_at > uEntry.lastActivityAt) uEntry.lastActivityAt = ev.created_at
    userMap.set(uKey, uEntry)

    // Daily Trend
    const dKey = (ev.created_at || filters.dateFrom).slice(0, 10)
    const parsedD = dayjs(dKey)
    const pt = trendMap.get(dKey) ?? {
      date: dKey,
      label: parsedD.isValid() ? parsedD.format('DD MMM') : dKey,
      total: 0,
      critical: 0,
      warning: 0,
      info: 0,
    }
    pt.total += 1
    if (isCrit) pt.critical += 1
    else if (isWarn) pt.warning += 1
    else pt.info += 1
    trendMap.set(dKey, pt)
  }

  const totalEvCount = events.length
  const addShares = (list: AuditGroupCount[]): AuditGroupCount[] =>
    list
      .map((item) => ({
        ...item,
        sharePct: totalEvCount > 0 ? (item.count / totalEvCount) * 100 : 0,
      }))
      .sort((a, b) => b.count - a.count)

  // Exceptions Register (Financial & Operational Risks)
  const exceptions: ComplianceExceptionRow[] = []

  const voidedInvoices = cancelledSalesRes.rows || []
  for (const inv of voidedInvoices) {
    exceptions.push({
      id: `exc-sinv-${inv.id}`,
      date: (inv.invoice_date || '').slice(0, 10),
      category: 'Voided Sale',
      reference: inv.invoice_number,
      actor: inv.created_user || 'Cashier',
      branchName: inv.branch_name || 'Main Branch',
      description: `Voided bill for ${inv.customer_name || 'Customer'}`,
      financialImpact: Number(inv.grand_total || 0),
      severity: Number(inv.grand_total || 0) >= 25000 ? 'critical' : 'warning',
    })
  }

  const voidedPurchases = cancelledPurchasesRes.rows || []
  for (const po of voidedPurchases) {
    exceptions.push({
      id: `exc-pur-${po.id}`,
      date: (po.purchase_date || '').slice(0, 10),
      category: 'Voided Purchase',
      reference: po.purchase_number,
      actor: po.created_user || 'Procurement',
      branchName: po.branch_name || 'Main Branch',
      description: `Cancelled GRN for ${po.vendor_name || 'Supplier'}`,
      financialImpact: Number(po.grand_total || 0),
      severity: 'warning',
    })
  }

  const periodShifts = shiftsRaw.filter((sh) => {
    const d = (sh.opened_at || '').slice(0, 10)
    if (filters.dateFrom && d < filters.dateFrom) return false
    if (filters.dateTo && d > filters.dateTo) return false
    return sh.status === 'closed' && Math.abs(Number(sh.cash_difference ?? 0)) > 0.01
  })
  for (const sh of periodShifts) {
    const diff = Number(sh.cash_difference ?? 0)
    exceptions.push({
      id: `exc-shf-${sh.id}`,
      date: (sh.opened_at || '').slice(0, 10),
      category: 'Cash Variance',
      reference: sh.terminal_name || 'POS Counter',
      actor: sh.cashier_name || 'Cashier',
      branchName: sh.branch_name || 'Main Branch',
      description: `Drawer variance (Expected ${Number(sh.expected_cash_balance || 0).toFixed(2)}, Counted ${Number(sh.closing_cash_counted || 0).toFixed(2)})`,
      financialImpact: diff,
      severity: Math.abs(diff) >= 1000 ? 'critical' : 'warning',
    })
  }

  const shrinkageDocs = (adjustmentsRes.rows || []).filter(
    (d) =>
      d.status !== 'cancelled' &&
      d.status !== 'rejected' &&
      (d.document_type === 'damaged_stock' || d.document_type === 'stock_write_off')
  )
  for (const sd of shrinkageDocs) {
    exceptions.push({
      id: `exc-stk-${sd.id}`,
      date: (sd.document_date || '').slice(0, 10),
      category: 'Stock Shrinkage',
      reference: sd.document_number,
      actor: 'Warehouse / Inventory',
      branchName: sd.branch_name || 'Main Branch',
      description: `${sd.document_type.replaceAll('_', ' ')}: ${sd.reason || sd.notes || 'Loss recorded'}`,
      financialImpact: Number(sd.total_cost || 0),
      severity: Number(sd.total_cost || 0) >= 10000 ? 'critical' : 'warning',
    })
  }

  for (const ev of events) {
    if (ev.event_type === 'permission_change' || ev.event_type === 'user_privilege_change') {
      exceptions.push({
        id: `exc-prv-${ev.id}`,
        date: ev.created_at.slice(0, 10),
        category: 'Privilege Change',
        reference: ev.target_id || ev.id.slice(0, 8),
        actor: ev.user_name || ev.user_email || 'Admin',
        branchName: ev.branch_name || 'System Global',
        description: extractTitle(ev),
        financialImpact: 0,
        severity: 'warning',
      })
    }
  }

  exceptions.sort((a, b) => b.date.localeCompare(a.date))

  const kpis: AuditReportKpis = {
    totalEvents: events.length,
    criticalEvents,
    warningEvents,
    infoEvents,
    uniqueUsersActive: userMap.size,
    loginEventsCount,
    privilegeChangesCount,
    voidedInvoicesCount: voidedInvoices.length,
    voidedInvoicesAmount: voidedInvoices.reduce((s, r) => s + Number(r.grand_total || 0), 0),
    voidedPurchasesCount: voidedPurchases.length,
    cashVarianceShiftsCount: periodShifts.length,
    netCashVariance: periodShifts.reduce((s, r) => s + Number(r.cash_difference ?? 0), 0),
    shrinkageDocsCount: shrinkageDocs.length,
    shrinkageCost: shrinkageDocs.reduce((s, r) => s + Number(r.total_cost || 0), 0),
  }

  return {
    kpis,
    events,
    dailyTrend: Array.from(trendMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
    severityBreakdown: addShares(Array.from(sevMap.values())),
    eventTypeBreakdown: addShares(Array.from(typeMap.values())),
    userActivity: Array.from(userMap.values()).sort((a, b) => b.totalEvents - a.totalEvents),
    exceptions,
    availableEventTypes,
  }
}
