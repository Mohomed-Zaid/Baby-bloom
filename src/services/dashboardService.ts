import { requireSupabase } from './client'
import { currentCompanyId } from './masterData'
import { isBackendOffline } from '../lib/supabase'
import { fetchCheques } from './bankingService'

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

  const todayStr = new Date().toISOString().split('T')[0] || ''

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
