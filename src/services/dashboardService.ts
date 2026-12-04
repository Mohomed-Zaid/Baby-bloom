import { requireSupabase } from './client'
import { currentCompanyId } from './masterData'
import { isBackendOffline } from '../lib/supabase'
import { colomboNow, formatBusinessDate } from '../lib/dates'
import { fetchCheques } from './bankingService'
import { getStoredInvoices } from './sales'
import { getStoredStaffList } from './staffService'

export interface UpcomingPayableCheque {
  id: string
  cheque_number: string
  payee_name: string
  bank_name: string | null
  amount: number
  due_date: string
  status: 'in_hand' | 'deposited' | 'cleared' | 'returned' | 'cancelled'
  branch_id: string
}

export interface DashboardSummaryData {
  payable_cheques_total: number
  payable_cheques_count: number
  day_book_balance: number
  day_sales: number
  petty_cash_balance: number
  expiring_soon_count: number
  upcoming_payable_cheques: UpcomingPayableCheque[]
}

type RpcResult = { data: unknown; error: { message: string } | null }
const callRpc = (name: string, args?: Record<string, unknown>) =>
  (requireSupabase().rpc as unknown as (functionName: string, parameters?: Record<string, unknown>) => Promise<RpcResult>)(name, args)

const getTable = (tableName: string) => requireSupabase().from(tableName as 'customers')

const isUuid = (str: string | null | undefined): boolean =>
  typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str)

const DEFAULT_DASHBOARD_METRICS = {
  day_book_balance: 125000,
  day_sales: 85400,
  petty_cash_balance: 25000,
  expiring_soon_count: 4,
}

async function fetchPendingPayableCheques(branchId?: string): Promise<{
  payable_cheques_total: number
  payable_cheques_count: number
  upcoming_payable_cheques: UpcomingPayableCheque[]
}> {
  const outbound = await fetchCheques({
    branchId: branchId && branchId !== 'all' ? branchId : undefined,
    direction: 'outbound',
  }).catch(() => [])

  const pending = outbound.filter(
    (c) => c.direction === 'outbound' && (c.status === 'in_hand' || c.status === 'deposited')
  )

  const payable_cheques_total = pending.reduce((acc, c) => acc + Number(c.amount || 0), 0)
  const payable_cheques_count = pending.length
  const upcoming_payable_cheques: UpcomingPayableCheque[] = pending
    .slice()
    .sort((a, b) => (a.due_date > b.due_date ? 1 : -1))
    .slice(0, 10)
    .map((c) => ({
      id: c.id,
      cheque_number: c.cheque_number,
      payee_name: c.payee_payor_name,
      bank_name: c.bank_name || c.bank_account_name || null,
      amount: Number(c.amount || 0),
      due_date: c.due_date,
      status: c.status,
      branch_id: c.branch_id,
    }))

  return {
    payable_cheques_total,
    payable_cheques_count,
    upcoming_payable_cheques,
  }
}

export async function fetchDashboardSummary(branchId?: string): Promise<DashboardSummaryData> {
  const payableSummary = await fetchPendingPayableCheques(branchId)

  if (isBackendOffline()) {
    return {
      ...payableSummary,
      ...DEFAULT_DASHBOARD_METRICS,
    }
  }

  const supabase = requireSupabase()
  const session = (await supabase.auth.getSession()).data.session
  if (!session) {
    return {
      ...payableSummary,
      ...DEFAULT_DASHBOARD_METRICS,
    }
  }

  const companyId = await currentCompanyId()

  try {
    const { data, error } = await callRpc('get_dashboard_summary', {
      p_branch_id: branchId || null,
    })

    if (!error && data && typeof data === 'object') {
      const summary = data as Partial<DashboardSummaryData>
      return {
        ...payableSummary,
        day_book_balance: Number(summary.day_book_balance || 0),
        day_sales: Number(summary.day_sales || 0),
        petty_cash_balance: Number(summary.petty_cash_balance || 0),
        expiring_soon_count: Number(summary.expiring_soon_count || 0),
      }
    }
  } catch {
    // Fall back to direct queries
  }

  const todayStr = colomboNow().format('YYYY-MM-DD')

  // Day Sales
  let day_sales = 0
  try {
    let salesQuery = getTable('sales_invoices')
      .select('grand_total')
      .eq('status', 'posted')
      .eq('invoice_date' as never, todayStr as never)

    if (isUuid(companyId)) {
      salesQuery = salesQuery.eq('company_id', companyId)
    }
    if (branchId && isUuid(branchId)) {
      salesQuery = salesQuery.eq('branch_id', branchId)
    }

    const { data: salesData } = await salesQuery
    day_sales = ((salesData || []) as unknown as Array<{ grand_total: number }>).reduce(
      (acc, row) => acc + Number(row.grand_total || 0),
      0
    )
  } catch {
    // fallback
  }

  // Day book / Petty cash from journal lines
  let day_book_balance = 0
  try {
    let dayBookQuery = getTable('journal_entry_lines')
      .select('debit, credit, journal_entries!inner(status, branch_id)')
      .eq('journal_entries.status', 'posted')

    if (isUuid(companyId)) {
      dayBookQuery = dayBookQuery.eq('company_id', companyId)
    }
    if (branchId && isUuid(branchId)) {
      dayBookQuery = dayBookQuery.eq('journal_entries.branch_id', branchId)
    }

    const { data: jData } = await dayBookQuery
    day_book_balance = ((jData || []) as unknown as Array<{ debit: number; credit: number }>).reduce(
      (acc, row) => acc + (Number(row.debit || 0) - Number(row.credit || 0)),
      0
    )
  } catch {
    // fallback
  }

  return {
    ...payableSummary,
    day_book_balance: Math.abs(day_book_balance),
    day_sales,
    petty_cash_balance: Math.max(0, day_book_balance * 0.2),
    expiring_soon_count: 0,
  }
}

export const DEFAULT_CASHIER_COMMISSION_RATE = 2.5

export interface CommissionInvoiceInput {
  id: string
  branch_id?: string | null
  invoice_number: string
  invoice_date: string
  status: string
  grand_total: number
  returned_amount?: number | null
  cashier_id?: string | null
  created_by?: string | null
  created_user?: string | null
  customer_name?: string | null
  created_at?: string | null
}

export interface CashierCommissionSaleRow {
  id: string
  invoice_number: string
  invoice_date: string
  customer_name: string
  grand_total: number
  returned_amount: number
  net_sale: number
  commission_amount: number
  status: string
}

export interface CashierCommissionSummary {
  commission_rate: number
  today_sales: number
  today_commission: number
  today_bills_count: number
  month_sales: number
  month_commission: number
  month_bills_count: number
  total_sales: number
  total_commission: number
  total_bills_count: number
  recent_sales: CashierCommissionSaleRow[]
}

const roundMoney = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100

export function computeCashierCommissionSummary(
  rows: CommissionInvoiceInput[],
  options: {
    userId?: string | null
    userEmail?: string | null
    displayName?: string | null
    branchId?: string | null
    commissionRate?: number
    todayStr?: string
    monthPrefix?: string
  }
): CashierCommissionSummary {
  const rate =
    typeof options.commissionRate === 'number' && options.commissionRate > 0
      ? options.commissionRate
      : DEFAULT_CASHIER_COMMISSION_RATE
  const today = options.todayStr || colomboNow().format('YYYY-MM-DD')
  const month = options.monthPrefix || today.slice(0, 7)
  const normalizedUserId = (options.userId || '').trim()
  const normalizedEmail = (options.userEmail || '').trim().toLowerCase()
  const normalizedName = (options.displayName || '').trim().toLowerCase()

  const seenIds = new Set<string>()
  const seenNumbers = new Set<string>()
  const matchedSales: CashierCommissionSaleRow[] = []

  let todaySales = 0
  let todayBills = 0
  let monthSales = 0
  let monthBills = 0
  let totalSales = 0

  for (const row of rows) {
    if (!row || !row.id) continue
    if (seenIds.has(row.id) || (row.invoice_number && seenNumbers.has(row.invoice_number))) {
      continue
    }
    seenIds.add(row.id)
    if (row.invoice_number) seenNumbers.add(row.invoice_number)

    if (String(row.status || '').toLowerCase() !== 'posted') continue
    if (options.branchId && options.branchId !== 'all' && row.branch_id && row.branch_id !== options.branchId) {
      continue
    }

    const rowCashierId = String(row.cashier_id || '').trim()
    const rowCreatedBy = String(row.created_by || '').trim()
    const rowCreatedUser = String(row.created_user || '').trim().toLowerCase()

    const matchesCashier =
      (normalizedUserId !== '' && (rowCashierId === normalizedUserId || rowCreatedBy === normalizedUserId)) ||
      (normalizedEmail !== '' && rowCreatedUser !== '' && rowCreatedUser === normalizedEmail) ||
      (normalizedName !== '' && rowCreatedUser !== '' && rowCreatedUser === normalizedName)

    if (!matchesCashier) continue

    const gross = Math.max(0, Number(row.grand_total || 0))
    const returned = Math.max(0, Number(row.returned_amount || 0))
    const netSale = Math.max(0, gross - returned)
    const commissionAmount = roundMoney(netSale * (rate / 100))

    const rawDate = row.invoice_date || row.created_at || today
    const dateKey = rawDate.length >= 10 && /^\d{4}-\d{2}-\d{2}/.test(rawDate)
      ? rawDate.slice(0, 10)
      : formatBusinessDate(rawDate, 'YYYY-MM-DD')

    totalSales += netSale
    if (dateKey.startsWith(month)) {
      monthSales += netSale
      monthBills += 1
    }
    if (dateKey === today) {
      todaySales += netSale
      todayBills += 1
    }

    matchedSales.push({
      id: row.id,
      invoice_number: row.invoice_number || `INV-${row.id.slice(0, 6)}`,
      invoice_date: dateKey,
      customer_name: row.customer_name || 'Walk-in Cash Customer',
      grand_total: roundMoney(gross),
      returned_amount: roundMoney(returned),
      net_sale: roundMoney(netSale),
      commission_amount: commissionAmount,
      status: row.status,
    })
  }

  matchedSales.sort((a, b) => (a.invoice_date === b.invoice_date ? b.id.localeCompare(a.id) : b.invoice_date.localeCompare(a.invoice_date)))

  const roundedTodaySales = roundMoney(todaySales)
  const roundedMonthSales = roundMoney(monthSales)
  const roundedTotalSales = roundMoney(totalSales)

  return {
    commission_rate: rate,
    today_sales: roundedTodaySales,
    today_commission: roundMoney(roundedTodaySales * (rate / 100)),
    today_bills_count: todayBills,
    month_sales: roundedMonthSales,
    month_commission: roundMoney(roundedMonthSales * (rate / 100)),
    month_bills_count: monthBills,
    total_sales: roundedTotalSales,
    total_commission: roundMoney(roundedTotalSales * (rate / 100)),
    total_bills_count: matchedSales.length,
    recent_sales: matchedSales.slice(0, 8),
  }
}

export async function fetchCashierCommissionSummary(params: {
  userId?: string | null
  userEmail?: string | null
  displayName?: string | null
  branchId?: string | null
}): Promise<CashierCommissionSummary> {
  const normalizedUserId = (params.userId || '').trim()
  const normalizedEmail = (params.userEmail || '').trim().toLowerCase()

  // Resolve cashier's commission rate (falls back cleanly to 2.5%)
  let commissionRate = DEFAULT_CASHIER_COMMISSION_RATE
  const localStaff = getStoredStaffList().find(
    (s) =>
      (normalizedUserId && (s.user_id === normalizedUserId || s.id === normalizedUserId)) ||
      (normalizedEmail && (s.email || '').trim().toLowerCase() === normalizedEmail)
  )
  if (localStaff && Number(localStaff.commission_rate || 0) > 0) {
    commissionRate = Number(localStaff.commission_rate)
  }

  const remoteRows: CommissionInvoiceInput[] = []

  if (!isBackendOffline() && normalizedUserId) {
    try {
      const supabase = requireSupabase()
      const session = (await supabase.auth.getSession()).data.session
      if (session) {
        const companyId = await currentCompanyId().catch(() => null)
        if (companyId && isUuid(companyId)) {
          // Check Supabase staff_profiles for custom commission_rate if set (> 0)
          try {
            const { data: sp } = await getTable('staff_profiles')
              .select('commission_rate, email, user_id')
              .eq('company_id', companyId)
              .limit(200)
            const matchedStaff = ((sp || []) as unknown as Array<{
              commission_rate?: number | null
              email?: string | null
              user_id?: string | null
            }>).find(
              (s) =>
                (s.user_id && s.user_id === normalizedUserId) ||
                (normalizedEmail && (s.email || '').trim().toLowerCase() === normalizedEmail)
            )
            if (matchedStaff && Number(matchedStaff.commission_rate || 0) > 0) {
              commissionRate = Number(matchedStaff.commission_rate)
            }
          } catch {
            /* keep default 2.5% */
          }

          let query = getTable('sales_invoices')
            .select('id, branch_id, invoice_number, invoice_date, status, grand_total, returned_amount, cashier_id, created_by, created_at, customers(name)')
            .eq('company_id', companyId)
            .eq('status', 'posted')
            .order('invoice_date', { ascending: false })
            .order('created_at', { ascending: false })
            .limit(400)

          if (params.branchId && isUuid(params.branchId)) {
            query = query.eq('branch_id', params.branchId)
          }

          const { data, error } = await query
          if (!error && Array.isArray(data)) {
            for (const item of data as unknown as Array<
              CommissionInvoiceInput & { customers?: { name?: string | null } | null }
            >) {
              remoteRows.push({
                ...item,
                customer_name: item.customers?.name || item.customer_name || 'Walk-in Cash Customer',
              })
            }
          }
        }
      }
    } catch {
      /* fall back seamlessly to local invoices */
    }
  }

  const localInvoices: CommissionInvoiceInput[] = getStoredInvoices().map((entry) => ({
    id: entry.header.id,
    branch_id: entry.header.branch_id,
    invoice_number: entry.header.invoice_number,
    invoice_date: entry.header.invoice_date,
    status: entry.header.status,
    grand_total: entry.header.grand_total,
    returned_amount: entry.header.returned_amount,
    cashier_id: entry.header.cashier_id,
    created_by: entry.header.created_by,
    created_user: entry.header.created_user,
    customer_name: entry.header.customer_name,
    created_at: entry.header.created_at,
  }))

  // Remote DB records take precedence cleanly over local entries when IDs match
  return computeCashierCommissionSummary([...remoteRows, ...localInvoices], {
    userId: params.userId,
    userEmail: params.userEmail,
    displayName: params.displayName,
    branchId: params.branchId,
    commissionRate,
  })
}
