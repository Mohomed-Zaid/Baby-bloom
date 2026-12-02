import dayjs from 'dayjs'
import { requireSupabase } from './client'
import { isBackendOffline } from '../lib/supabase'
import { BUSINESS_TIMEZONE, colomboNow } from '../lib/dates'
import { currentCompanyId } from './masterData'
import { listInvoices, listSalesReturns, listCustomerRefunds } from './sales'
import { listPurchases, listReturns } from './purchasing'
import { listCurrentStock } from './inventory'
import { fetchChartOfAccounts, fetchIncomeExpenseEntries } from './financeService'
import { getStoredChartAccountsList } from './chartOfAccounts'
import { fetchPettyCashVouchers } from './pettyCashService'
import { fetchJournalEntries, fetchDebitCreditNotes } from './accountingService'
import type { CurrentStockRow } from '../types/inventory'
import type { DebitCreditNote, JournalEntry } from '../types/admin'
import type { IncomeAndExpenseEntry } from '../types/finance'
import type { PettyCashVoucher } from '../types/pettyCash'
import type { PurchaseReturnRow, PurchaseRow } from '../types/purchasing'
import type { CustomerRefundRow, SalesInvoiceRow, SalesReturnRow } from '../types/sales'
import type {
  AnnualProfitLossData,
  AnnualProfitLossTotals,
  ExpenseSourceItem,
  InventoryCogsBreakdown,
  MonthlyProfitLossData,
  OperatingExpenseBreakdown,
  OperatingExpenseCategoryKey,
  OtherIncomeExpenseItem,
  StockValuationStatus,
} from '../types/profitLoss'

export const BABY_BLOOM_BUSINESS_NAME = 'Baby Bloom Business Suite'

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const

export const OPERATING_EXPENSE_CATEGORY_META: Array<{
  key: OperatingExpenseCategoryKey
  label: string
}> = [
  { key: 'rent', label: 'Rent' },
  { key: 'electricity', label: 'Electricity' },
  { key: 'water', label: 'Water' },
  { key: 'staffSalaries', label: 'Staff Salaries' },
  { key: 'delivery', label: 'Delivery Expenses' },
  { key: 'marketing', label: 'Marketing & Advertising' },
  { key: 'packaging', label: 'Packaging Expenses' },
  { key: 'bankCharges', label: 'Bank Charges' },
  { key: 'maintenance', label: 'Maintenance' },
  { key: 'otherOperating', label: 'Other Operating Expenses' },
]

export interface RawStockMovementCostRow {
  id?: string
  movement_date: string
  movement_type: string
  branch_id?: string | null
  quantity_in?: number | null
  quantity_out?: number | null
  unit_cost?: number | null
  total_cost?: number | null
  reference_type?: string | null
  reference_id?: string | null
}

export interface ProfitLossChartAccountRef {
  id: string
  account_code: string
  account_name: string
  account_type: string
}

export interface ProfitLossEngineInput {
  year: number
  branchId: string
  branchName: string
  backendOnline: boolean
  invoices: SalesInvoiceRow[]
  salesReturns: SalesReturnRow[]
  refunds: CustomerRefundRow[]
  purchases: PurchaseRow[]
  purchaseReturns: PurchaseReturnRow[]
  stockMovements: RawStockMovementCostRow[]
  currentSnapshotCostValue: number
  chartAccounts: ProfitLossChartAccountRef[]
  incomeExpenseEntries: IncomeAndExpenseEntry[]
  pettyCashVouchers: PettyCashVoucher[]
  journalEntries: JournalEntry[]
  debitCreditNotes: DebitCreditNote[]
}

export function safeMarginPct(numerator: number, netSalesRevenue: number): number {
  if (!Number.isFinite(netSalesRevenue) || netSalesRevenue <= 0) return 0
  return (numerator / netSalesRevenue) * 100
}

export function emptyOperatingExpenseBreakdown(): OperatingExpenseBreakdown {
  return {
    rent: 0,
    electricity: 0,
    water: 0,
    staffSalaries: 0,
    delivery: 0,
    marketing: 0,
    packaging: 0,
    bankCharges: 0,
    maintenance: 0,
    otherOperating: 0,
  }
}

function toNum(v: unknown): number {
  const n = Number(v ?? 0)
  return Number.isFinite(n) ? n : 0
}

function roundMoney(v: number): number {
  return Math.round(v * 100) / 100
}

function toColomboDateStr(raw?: string | null): string {
  if (!raw) return ''
  const trimmed = raw.trim()
  if (!trimmed) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed
  if (/^\d{4}-\d{2}-\d{2}[T ]/.test(trimmed)) {
    const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(trimmed)
    const d = hasZone ? dayjs(trimmed).tz(BUSINESS_TIMEZONE) : dayjs.utc(trimmed).tz(BUSINESS_TIMEZONE)
    if (d.isValid()) return d.format('YYYY-MM-DD')
  }
  return trimmed.slice(0, 10)
}

function isInactiveOrReversedDoc(status?: string | null, reversalOfId?: string | null): boolean {
  if (reversalOfId) return true
  const s = (status || '').toLowerCase()
  return (
    s === 'draft' ||
    s === 'cancelled' ||
    s === 'void' ||
    s === 'rejected' ||
    s === 'reversed'
  )
}

function isPostedFinanceDoc(status?: string | null): boolean {
  const s = (status || '').toLowerCase()
  return s === 'posted'
}

export function classifyExpenseAccountOrDescription(
  accountCode: string,
  accountName: string,
  description: string
):
  | { kind: 'exclude_non_pnl' }
  | { kind: 'other_expense' }
  | { kind: 'operating'; categoryKey: OperatingExpenseCategoryKey } {
  const code = (accountCode || '').trim()
  const combined = `${accountCode} ${accountName} ${description}`.toLowerCase()
  const descLower = (description || '').toLowerCase()
  const acctLower = (accountName || '').toLowerCase()

  // Strictly exclude owner capital/drawings, COGS accounts (computed via inventory formula),
  // AR/AP settlements, and internal transfers.
  if (
    combined.includes('owner capital') ||
    combined.includes("owner's capital") ||
    combined.includes('owner drawing') ||
    combined.includes('drawings') ||
    combined.includes('retained earnings') ||
    combined.includes('contra transfer') ||
    combined.includes('imprest replenishment') ||
    combined.includes('supplier payment') ||
    combined.includes('customer receipt') ||
    combined.includes('accounts payable') ||
    combined.includes('accounts receivable') ||
    code.startsWith('1') ||
    code.startsWith('2') ||
    code.startsWith('3') ||
    code.startsWith('5')
  ) {
    return { kind: 'exclude_non_pnl' }
  }

  // Separate non-operating expenses from operating expenses
  if (
    code.startsWith('7') ||
    code.startsWith('8') ||
    code.startsWith('9') ||
    combined.includes('loan interest') ||
    combined.includes('interest expense') ||
    combined.includes('finance cost') ||
    combined.includes('income tax') ||
    combined.includes('corporate tax') ||
    combined.includes('penalty') ||
    combined.includes('fine ') ||
    combined.includes('loss on disposal') ||
    combined.includes('other non-operating') ||
    combined.includes('non operating') ||
    combined.includes('non-operating')
  ) {
    return { kind: 'other_expense' }
  }

  // Operating expense category classification (Chart of Accounts + line description)
  if (code === '6000' || combined.includes('rent') || combined.includes('lease') || combined.includes('premises')) {
    return { kind: 'operating', categoryKey: 'rent' }
  }
  if (
    descLower.includes('water') ||
    descLower.includes('nwsdb') ||
    (acctLower.includes('water') && !acctLower.includes('electricity'))
  ) {
    return { kind: 'operating', categoryKey: 'water' }
  }
  if (
    code === '6020' ||
    combined.includes('electric') ||
    combined.includes('ceb') ||
    combined.includes('leco') ||
    combined.includes('power bill') ||
    combined.includes('utility')
  ) {
    return { kind: 'operating', categoryKey: 'electricity' }
  }
  if (
    code === '6010' ||
    combined.includes('salary') ||
    combined.includes('salaries') ||
    combined.includes('wage') ||
    combined.includes('payroll') ||
    combined.includes('epf') ||
    combined.includes('etf') ||
    combined.includes('staff allowance')
  ) {
    return { kind: 'operating', categoryKey: 'staffSalaries' }
  }
  if (
    combined.includes('delivery') ||
    combined.includes('courier') ||
    combined.includes('freight') ||
    combined.includes('transport') ||
    combined.includes('shipping') ||
    combined.includes('dispatch') ||
    combined.includes('fuel')
  ) {
    return { kind: 'operating', categoryKey: 'delivery' }
  }
  if (
    combined.includes('marketing') ||
    combined.includes('advertis') ||
    combined.includes('promo') ||
    combined.includes('social media') ||
    combined.includes('facebook') ||
    combined.includes('instagram') ||
    combined.includes('banner')
  ) {
    return { kind: 'operating', categoryKey: 'marketing' }
  }
  if (
    combined.includes('packag') ||
    combined.includes('polybag') ||
    combined.includes('carrier bag') ||
    combined.includes('carton') ||
    combined.includes('wrapping') ||
    combined.includes('gift wrap') ||
    combined.includes('sticker') ||
    combined.includes('label')
  ) {
    return { kind: 'operating', categoryKey: 'packaging' }
  }
  if (
    code === '6030' ||
    combined.includes('bank charge') ||
    combined.includes('bank fee') ||
    combined.includes('card machine') ||
    combined.includes('merchant fee') ||
    combined.includes('commission') ||
    combined.includes('cheque fee')
  ) {
    return { kind: 'operating', categoryKey: 'bankCharges' }
  }
  if (
    combined.includes('mainten') ||
    combined.includes('repair') ||
    combined.includes('clean') ||
    combined.includes('servicing') ||
    combined.includes('upkeep') ||
    combined.includes('aircon')
  ) {
    return { kind: 'operating', categoryKey: 'maintenance' }
  }

  return { kind: 'operating', categoryKey: 'otherOperating' }
}

function classifyIncomeSource(accountCode: string, accountName: string, description: string): 'trade_sales_skip' | 'exclude_non_pnl' | 'other_income' {
  const code = (accountCode || '').trim()
  const combined = `${accountCode} ${accountName} ${description}`.toLowerCase()

  if (
    combined.includes('owner capital') ||
    combined.includes("owner's capital") ||
    combined.includes('capital introduced') ||
    combined.includes('equity') ||
    combined.includes('loan proceed') ||
    combined.includes('customer receipt') ||
    combined.includes('customer advance') ||
    combined.includes('contra transfer') ||
    code.startsWith('1') ||
    code.startsWith('2') ||
    code.startsWith('3')
  ) {
    return 'exclude_non_pnl'
  }

  // Trade sales revenue is computed directly from posted sales invoices/returns to avoid double-counting
  if (
    code === '4000' ||
    code === '4010' ||
    code === '4100' ||
    combined.includes('retail sales') ||
    combined.includes('wholesale sales') ||
    combined.includes('sales revenue') ||
    combined.includes('pos sale')
  ) {
    return 'trade_sales_skip'
  }

  return 'other_income'
}

function signedStockMovementCost(row: RawStockMovementCostRow): number {
  const qtyIn = toNum(row.quantity_in)
  const qtyOut = toNum(row.quantity_out)
  const unitCost = Math.abs(toNum(row.unit_cost))
  const rawTotal = Math.abs(toNum(row.total_cost))

  if (qtyIn > 0 && qtyOut <= 0) {
    return rawTotal > 0 ? rawTotal : qtyIn * unitCost
  }
  if (qtyOut > 0 && qtyIn <= 0) {
    return -(rawTotal > 0 ? rawTotal : qtyOut * unitCost)
  }
  if (qtyIn !== 0 || qtyOut !== 0) {
    const netQty = qtyIn - qtyOut
    if (rawTotal > 0) return netQty >= 0 ? rawTotal : -rawTotal
    return netQty * unitCost
  }
  return 0
}

function unsignedStockMovementCost(row: RawStockMovementCostRow): number {
  return Math.abs(signedStockMovementCost(row))
}

function getCategoryLabel(key: OperatingExpenseCategoryKey): string {
  return OPERATING_EXPENSE_CATEGORY_META.find((m) => m.key === key)?.label ?? 'Other Operating Expenses'
}

function isSubledgerLinkedJournal(je: JournalEntry): boolean {
  const refType = (je.reference_type || '').toLowerCase()
  return (
    refType === 'sales_invoice' ||
    refType === 'sales_return' ||
    refType === 'invoice_payment' ||
    refType === 'customer_receipt' ||
    refType === 'purchase' ||
    refType === 'purchase_return' ||
    refType === 'purchase_payment' ||
    refType === 'supplier_payment' ||
    refType === 'income_expense' ||
    refType === 'petty_cash' ||
    refType === 'debit_credit_note' ||
    refType === 'pos_shift'
  )
}

export function calculateAnnualProfitLoss(input: ProfitLossEngineInput): AnnualProfitLossData {
  const { year, branchId, branchName, backendOnline } = input
  const branchScope = branchId && branchId !== 'all' ? branchId : null
  const yearStart = `${year}-01-01`
  const yearEnd = `${year}-12-31`

  const coaById = new Map<string, ProfitLossChartAccountRef>()
  const coaByCode = new Map<string, ProfitLossChartAccountRef>()
  for (const acc of input.chartAccounts) {
    coaById.set(acc.id, acc)
    if (acc.account_code) coaByCode.set(acc.account_code.trim(), acc)
  }

  // Filter out drafts, cancelled, void, rejected, reversed originals, and reversal mirror rows
  let excludedReversalInvoices = 0
  const validInvoices = input.invoices.filter((inv) => {
    if (isInactiveOrReversedDoc(inv.status, inv.reversal_of_id)) {
      if ((inv.status || '').toLowerCase() === 'reversed' || inv.reversal_of_id) {
        excludedReversalInvoices++
      }
      return false
    }
    const d = toColomboDateStr(inv.invoice_date)
    if (d < yearStart || d > yearEnd) return false
    if (branchScope && inv.branch_id !== branchScope) return false
    return true
  })

  const validSalesReturns = input.salesReturns.filter((ret) => {
    if (isInactiveOrReversedDoc(ret.status, ret.reversal_of_id)) return false
    const d = toColomboDateStr(ret.return_date)
    if (d < yearStart || d > yearEnd) return false
    if (branchScope && ret.branch_id !== branchScope) return false
    return true
  })

  const allKnownSalesReturnIds = new Set(input.salesReturns.map((r) => r.id))
  const validStandaloneRefunds = input.refunds.filter((ref) => {
    if (ref.sales_return_id && allKnownSalesReturnIds.has(ref.sales_return_id)) {
      // Already accounted for (or intentionally excluded if cancelled/reversed) via sales_returns — do not double-count!
      return false
    }
    const d = toColomboDateStr(ref.refund_date)
    if (d < yearStart || d > yearEnd) return false
    if (branchScope && ref.branch_id !== branchScope) return false
    return true
  })

  let excludedReversalPurchases = 0
  const validPurchases = input.purchases.filter((pur) => {
    if (isInactiveOrReversedDoc(pur.status, pur.reversal_of_id)) {
      if ((pur.status || '').toLowerCase() === 'reversed' || pur.reversal_of_id) {
        excludedReversalPurchases++
      }
      return false
    }
    const d = toColomboDateStr(pur.purchase_date)
    if (d < yearStart || d > yearEnd) return false
    if (branchScope && pur.branch_id !== branchScope) return false
    return true
  })

  const validPurchaseReturns = input.purchaseReturns.filter((ret) => {
    if (isInactiveOrReversedDoc(ret.status, ret.reversal_of_id)) return false
    const d = toColomboDateStr(ret.return_date)
    if (d < yearStart || d > yearEnd) return false
    if (branchScope && ret.branch_id !== branchScope) return false
    return true
  })

  const scopedMovements = input.stockMovements
    .filter((m) => {
      const md = toColomboDateStr(m.movement_date)
      if (!md || md > yearEnd) return false
      if (branchScope && m.branch_id && m.branch_id !== branchScope) return false
      return true
    })
    .sort((a, b) => toColomboDateStr(a.movement_date).localeCompare(toColomboDateStr(b.movement_date)))

  const validIncomeExpenses = input.incomeExpenseEntries.filter((entry) => {
    if (!isPostedFinanceDoc(entry.status)) return false
    const d = toColomboDateStr(entry.entry_date)
    if (d < yearStart || d > yearEnd) return false
    if (branchScope && entry.branch_id !== branchScope) return false
    return true
  })

  const ieNumbers = new Set(
    validIncomeExpenses.map((e) => (e.entry_number || '').trim().toUpperCase()).filter(Boolean)
  )

  const validVouchers = input.pettyCashVouchers.filter((v) => {
    if (!isPostedFinanceDoc(v.status)) return false
    const d = toColomboDateStr(v.voucher_date)
    if (d < yearStart || d > yearEnd) return false
    if (branchScope && v.branch_id !== branchScope) return false
    if (v.voucher_number && ieNumbers.has(v.voucher_number.trim().toUpperCase())) return false
    return true
  })

  const validManualJournals = input.journalEntries.filter((je) => {
    if (!isPostedFinanceDoc(je.status)) return false
    if (isSubledgerLinkedJournal(je)) return false
    const d = toColomboDateStr(je.entry_date)
    if (d < yearStart || d > yearEnd) return false
    if (branchScope && je.branch_id !== branchScope) return false
    return true
  })

  const validNotes = input.debitCreditNotes.filter((note) => {
    if (!isPostedFinanceDoc(note.status)) return false
    const d = toColomboDateStr(note.note_date)
    if (d < yearStart || d > yearEnd) return false
    if (branchScope && note.branch_id !== branchScope) return false
    return true
  })

  const internalTransferDocsSet = new Set<string>()
  for (const mov of scopedMovements) {
    const mt = (mov.movement_type || '').toLowerCase()
    if ((mt === 'transfer_in' || mt === 'transfer_out') && mov.reference_id) {
      internalTransferDocsSet.add(mov.reference_id)
    }
  }

  const months: MonthlyProfitLossData[] = []

  for (let m = 1; m <= 12; m++) {
    const monthStr = String(m).padStart(2, '0')
    const periodStart = `${year}-${monthStr}-01`
    const periodEnd = dayjs(periodStart).endOf('month').format('YYYY-MM-DD')

    // ── A. Revenue ──────────────────────────────────────────────────────────
    const monthInvoices = validInvoices.filter((inv) => {
      const d = toColomboDateStr(inv.invoice_date)
      return d >= periodStart && d <= periodEnd
    })
    const grossSalesRevenue = roundMoney(
      monthInvoices.reduce(
        (sum, inv) => sum + Math.max(0, toNum(inv.grand_total) - toNum(inv.tax_total)),
        0
      )
    )

    const monthSalesReturns = validSalesReturns.filter((ret) => {
      const d = toColomboDateStr(ret.return_date)
      return d >= periodStart && d <= periodEnd
    })
    const salesReturnsTotal = roundMoney(
      monthSalesReturns.reduce(
        (sum, ret) => sum + Math.max(0, toNum(ret.grand_total) - toNum(ret.tax_total)),
        0
      )
    )

    const monthRefunds = validStandaloneRefunds.filter((ref) => {
      const d = toColomboDateStr(ref.refund_date)
      return d >= periodStart && d <= periodEnd
    })
    const standaloneRefundsTotal = roundMoney(
      monthRefunds.reduce((sum, ref) => sum + Math.max(0, toNum(ref.amount)), 0)
    )

    const monthNotes = validNotes.filter((n) => {
      const d = toColomboDateStr(n.note_date)
      return d >= periodStart && d <= periodEnd
    })

    const customerCreditNotesTotal = roundMoney(
      monthNotes
        .filter((n) => n.entity_type === 'customer' && n.note_type === 'credit_note')
        .reduce((sum, n) => sum + Math.max(0, toNum(n.amount)), 0)
    )

    const totalSalesDeductions = roundMoney(
      salesReturnsTotal + standaloneRefundsTotal + customerCreditNotesTotal
    )
    const netSalesRevenue = roundMoney(grossSalesRevenue - totalSalesDeductions)

    // ── B. Inventory & COGS ─────────────────────────────────────────────────
    const monthPurchases = validPurchases.filter((p) => {
      const d = toColomboDateStr(p.purchase_date)
      return d >= periodStart && d <= periodEnd
    })
    const grossPurchases = roundMoney(
      monthPurchases.reduce(
        (sum, p) => sum + Math.max(0, toNum(p.grand_total) - toNum(p.tax_total)),
        0
      )
    )

    const monthPurchaseReturns = validPurchaseReturns.filter((r) => {
      const d = toColomboDateStr(r.return_date)
      return d >= periodStart && d <= periodEnd
    })
    const purchaseReturns = roundMoney(
      monthPurchaseReturns.reduce(
        (sum, r) => sum + Math.max(0, toNum(r.grand_total) - toNum(r.tax_total)),
        0
      )
    )

    // Vendor debit note reduces supplier payable/cost; vendor credit note increases cost
    const vendorDebitNotes = monthNotes
      .filter((n) => n.entity_type === 'vendor' && n.note_type === 'debit_note')
      .reduce((sum, n) => sum + Math.max(0, toNum(n.amount)), 0)
    const vendorCreditNotes = monthNotes
      .filter((n) => n.entity_type === 'vendor' && n.note_type === 'credit_note')
      .reduce((sum, n) => sum + Math.max(0, toNum(n.amount)), 0)
    const supplierPurchaseAdjustments = roundMoney(vendorCreditNotes - vendorDebitNotes)

    const netInventoryPurchases = roundMoney(
      grossPurchases - purchaseReturns + supplierPurchaseAdjustments
    )

    // Historical Stock Valuation strictly from purchase-cost stock_movements
    let openingRaw = 0
    let periodDelta = 0
    let prePeriodMovementsCount = 0
    let periodMovementsCount = 0
    let transfersInCost = 0
    let transfersOutCost = 0
    let adjInCost = 0
    let adjOutCost = 0
    let damagedCost = 0
    let writeOffCost = 0

    for (const mov of scopedMovements) {
      const md = toColomboDateStr(mov.movement_date)
      const signed = signedStockMovementCost(mov)
      if (md < periodStart) {
        openingRaw += signed
        prePeriodMovementsCount++
      } else if (md <= periodEnd) {
        periodDelta += signed
        periodMovementsCount++

        const mt = (mov.movement_type || '').toLowerCase()
        const absCost = unsignedStockMovementCost(mov)
        if (mt === 'transfer_in') transfersInCost += absCost
        else if (mt === 'transfer_out') transfersOutCost += absCost
        else if (mt === 'adjustment_in' || mt === 'stock_count_in') adjInCost += absCost
        else if (mt === 'adjustment_out' || mt === 'stock_count_out') adjOutCost += absCost
        else if (mt === 'damaged') damagedCost += absCost
        else if (mt === 'write_off') writeOffCost += absCost
      }
    }

    const openingInventory = Math.max(0, roundMoney(openingRaw))
    const closingInventory = Math.max(0, roundMoney(openingRaw + periodDelta))

    const internalTransfersInCost = roundMoney(transfersInCost)
    const internalTransfersOutCost = roundMoney(transfersOutCost)
    // Company-wide consolidated transfers net to 0; branch-scoped net transfers adjust stock available without being booked as purchases or expenses
    const netInternalTransfersCost = branchScope
      ? roundMoney(internalTransfersInCost - internalTransfersOutCost)
      : 0

    const stockAdjustmentsNetCost = roundMoney(adjInCost - adjOutCost)
    const damagedStockCost = roundMoney(damagedCost)
    const writeOffCostRounded = roundMoney(writeOffCost)

    // COGS = Opening + Net Purchases (+ branch net transfers when scoped to a branch) - Closing
    const cogs = roundMoney(
      openingInventory + netInventoryPurchases + netInternalTransfersCost - closingInventory
    )

    const limitationNotices: string[] = []
    if (!backendOnline) {
      limitationNotices.push(
        'Offline / local mode active: Supabase historical stock_movements are unavailable, so historical stock valuation cannot be verified from the database.'
      )
    } else if (prePeriodMovementsCount === 0 && periodMovementsCount === 0) {
      limitationNotices.push(
        `No stock movements are recorded up to ${periodEnd}. Historical Opening and Closing Stock values show LKR 0.00 and are not inferred backwards from current stock snapshot.`
      )
    } else if (prePeriodMovementsCount === 0 && (netInventoryPurchases > 0 || netSalesRevenue > 0)) {
      limitationNotices.push(
        `No stock movements exist prior to ${periodStart}; Opening Inventory begins at LKR 0.00. Ensure opening stock balances were posted on or before this period.`
      )
    }
    if (openingRaw < 0 || openingRaw + periodDelta < 0) {
      limitationNotices.push(
        'Negative cumulative stock movement cost detected before clamping — verify backdated stock movements or missing purchase unit costs.'
      )
    }

    const hasLiveMovements = backendOnline && scopedMovements.length > 0
    const stockStatus: StockValuationStatus = {
      isComplete:
        backendOnline &&
        prePeriodMovementsCount > 0 &&
        openingRaw >= 0 &&
        openingRaw + periodDelta >= 0,
      hasLiveMovements,
      hasPrePeriodMovements: prePeriodMovementsCount > 0,
      hasPeriodMovements: periodMovementsCount > 0,
      openingSource: prePeriodMovementsCount > 0 && backendOnline ? 'stock_movements' : 'unavailable',
      closingSource:
        (prePeriodMovementsCount > 0 || periodMovementsCount > 0) && backendOnline
          ? 'stock_movements'
          : 'unavailable',
      currentSnapshotCostValue: roundMoney(input.currentSnapshotCostValue),
      limitationNotices,
    }

    const inventory: InventoryCogsBreakdown = {
      openingInventory,
      grossPurchases,
      purchaseReturns,
      supplierPurchaseAdjustments,
      netInventoryPurchases,
      closingInventory,
      internalTransfersInCost,
      internalTransfersOutCost,
      netInternalTransfersCost,
      stockAdjustmentsNetCost,
      damagedStockCost,
      writeOffCost: writeOffCostRounded,
      cogs,
    }

    // ── C. Gross Profit ─────────────────────────────────────────────────────
    const grossProfit = roundMoney(netSalesRevenue - cogs)
    const grossProfitMarginPct = safeMarginPct(grossProfit, netSalesRevenue)

    // ── D & F. Operating Expenses & Other Income/Expenses ───────────────────
    const operatingExpenses = emptyOperatingExpenseBreakdown()
    const expenseItems: ExpenseSourceItem[] = []
    const otherItems: OtherIncomeExpenseItem[] = []
    let otherIncome = 0
    let otherExpenses = 0

    // 1. Direct Income & Expense Entries
    for (const ie of validIncomeExpenses) {
      const d = toColomboDateStr(ie.entry_date)
      if (d < periodStart || d > periodEnd) continue
      const coa = coaById.get(ie.category_account_id)
      const accCode = ie.category_account?.account_code || coa?.account_code || ''
      const accName = ie.category_account?.account_name || coa?.account_name || 'Expense Account'
      const desc = ie.notes || ie.payee_or_payer || accName
      const amt = roundMoney(toNum(ie.amount))
      if (amt <= 0) continue

      if (ie.transaction_type === 'expense') {
        const cls = classifyExpenseAccountOrDescription(accCode, accName, desc)
        if (cls.kind === 'exclude_non_pnl') continue
        if (cls.kind === 'other_expense') {
          otherExpenses = roundMoney(otherExpenses + amt)
          otherItems.push({
            id: ie.id,
            date: d,
            kind: 'other_expense',
            source: 'income_expense',
            accountCode: accCode,
            accountName: accName,
            description: desc,
            amount: amt,
            branchId: ie.branch_id,
            referenceNumber: ie.entry_number,
          })
        } else {
          operatingExpenses[cls.categoryKey] = roundMoney(
            operatingExpenses[cls.categoryKey] + amt
          )
          expenseItems.push({
            id: ie.id,
            date: d,
            source: 'income_expense',
            accountCode: accCode,
            accountName: accName,
            description: desc,
            categoryKey: cls.categoryKey,
            categoryLabel: getCategoryLabel(cls.categoryKey),
            amount: amt,
            branchId: ie.branch_id,
            referenceNumber: ie.entry_number,
          })
        }
      } else if (ie.transaction_type === 'income') {
        const incCls = classifyIncomeSource(accCode, accName, desc)
        if (incCls !== 'other_income') continue
        otherIncome = roundMoney(otherIncome + amt)
        otherItems.push({
          id: ie.id,
          date: d,
          kind: 'other_income',
          source: 'income_expense',
          accountCode: accCode,
          accountName: accName,
          description: desc,
          amount: amt,
          branchId: ie.branch_id,
          referenceNumber: ie.entry_number,
        })
      }
    }

    // 2. Posted Petty Cash Vouchers
    for (const v of validVouchers) {
      const d = toColomboDateStr(v.voucher_date)
      if (d < periodStart || d > periodEnd) continue
      const coa = coaById.get(v.expense_account_id)
      const accCode = v.expense_account_code || coa?.account_code || ''
      const accName = v.expense_account_name || v.category || coa?.account_name || 'Petty Cash Expense'
      const desc = v.description || v.payee || accName
      const amt = roundMoney(toNum(v.amount))
      if (amt <= 0) continue

      const cls = classifyExpenseAccountOrDescription(accCode, accName, desc)
      if (cls.kind === 'exclude_non_pnl') continue
      if (cls.kind === 'other_expense') {
        otherExpenses = roundMoney(otherExpenses + amt)
        otherItems.push({
          id: v.id,
          date: d,
          kind: 'other_expense',
          source: 'income_expense',
          accountCode: accCode,
          accountName: accName,
          description: desc,
          amount: amt,
          branchId: v.branch_id,
          referenceNumber: v.voucher_number,
        })
      } else {
        operatingExpenses[cls.categoryKey] = roundMoney(
          operatingExpenses[cls.categoryKey] + amt
        )
        expenseItems.push({
          id: v.id,
          date: d,
          source: 'petty_cash',
          accountCode: accCode,
          accountName: accName,
          description: desc,
          categoryKey: cls.categoryKey,
          categoryLabel: getCategoryLabel(cls.categoryKey),
          amount: amt,
          branchId: v.branch_id,
          referenceNumber: v.voucher_number,
        })
      }
    }

    // 3. Posted Manual Journal Entries (strictly avoiding subledger double-counting)
    for (const je of validManualJournals) {
      const d = toColomboDateStr(je.entry_date)
      if (d < periodStart || d > periodEnd) continue
      const lines = je.lines ?? []
      for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
        const line = lines[lineIdx]
        if (!line) continue
        const coa = coaById.get(line.account_id) ?? coaByCode.get((line.account_code || '').trim())
        const accCode = line.account_code || coa?.account_code || ''
        const accName = line.account_name || coa?.account_name || 'Journal Account'
        const accType = coa?.account_type
        const desc = line.description || je.description || accName

        const netDebit = roundMoney(toNum(line.debit) - toNum(line.credit))
        const netCredit = roundMoney(toNum(line.credit) - toNum(line.debit))

        if (accType === 'expense' || (codeStartsWith(accCode, '6', '7', '8', '9') && accType !== 'income')) {
          if (netDebit === 0) continue
          const cls = classifyExpenseAccountOrDescription(accCode, accName, desc)
          if (cls.kind === 'exclude_non_pnl') continue
          if (cls.kind === 'other_expense') {
            otherExpenses = roundMoney(otherExpenses + netDebit)
            otherItems.push({
              id: `${je.id}-${lineIdx}`,
              date: d,
              kind: 'other_expense',
              source: 'journal_entry',
              accountCode: accCode,
              accountName: accName,
              description: desc,
              amount: netDebit,
              branchId: je.branch_id,
              referenceNumber: je.entry_number,
            })
          } else {
            operatingExpenses[cls.categoryKey] = roundMoney(
              operatingExpenses[cls.categoryKey] + netDebit
            )
            expenseItems.push({
              id: `${je.id}-${lineIdx}`,
              date: d,
              source: 'journal_entry',
              accountCode: accCode,
              accountName: accName,
              description: desc,
              categoryKey: cls.categoryKey,
              categoryLabel: getCategoryLabel(cls.categoryKey),
              amount: netDebit,
              branchId: je.branch_id,
              referenceNumber: je.entry_number,
            })
          }
        } else if (accType === 'income' || codeStartsWith(accCode, '4')) {
          if (netCredit <= 0) continue
          const incCls = classifyIncomeSource(accCode, accName, desc)
          if (incCls !== 'other_income') continue
          otherIncome = roundMoney(otherIncome + netCredit)
          otherItems.push({
            id: `${je.id}-${lineIdx}`,
            date: d,
            kind: 'other_income',
            source: 'journal_entry',
            accountCode: accCode,
            accountName: accName,
            description: desc,
            amount: netCredit,
            branchId: je.branch_id,
            referenceNumber: je.entry_number,
          })
        }
      }
    }

    // 4. Customer Debit Notes (fee / surcharge -> non-operating income)
    for (const note of monthNotes) {
      if (note.entity_type === 'customer' && note.note_type === 'debit_note') {
        const amt = roundMoney(toNum(note.amount))
        if (amt <= 0) continue
        otherIncome = roundMoney(otherIncome + amt)
        otherItems.push({
          id: note.id,
          date: toColomboDateStr(note.note_date),
          kind: 'other_income',
          source: 'debit_credit_note',
          accountCode: '4900',
          accountName: 'Customer Debit Note Adjustment',
          description: note.reason || note.note_number,
          amount: amt,
          branchId: note.branch_id,
          referenceNumber: note.note_number,
        })
      }
    }

    const totalOperatingExpenses = roundMoney(
      Object.values(operatingExpenses).reduce((sum, v) => sum + v, 0)
    )

    // ── E. Operating Profit ─────────────────────────────────────────────────
    const operatingProfit = roundMoney(grossProfit - totalOperatingExpenses)
    const operatingProfitMarginPct = safeMarginPct(operatingProfit, netSalesRevenue)

    // ── G. Net Profit ───────────────────────────────────────────────────────
    const netOtherIncomeExpense = roundMoney(otherIncome - otherExpenses)
    const netProfit = roundMoney(operatingProfit + netOtherIncomeExpense)
    const netProfitMarginPct = safeMarginPct(netProfit, netSalesRevenue)

    months.push({
      year,
      month: m,
      monthLabel: MONTH_NAMES[m - 1] ?? `Month ${m}`,
      periodStart,
      periodEnd,
      grossSalesRevenue,
      salesReturnsTotal,
      standaloneRefundsTotal,
      customerCreditNotesTotal,
      totalSalesDeductions,
      netSalesRevenue,
      inventory,
      stockStatus,
      grossProfit,
      grossProfitMarginPct,
      operatingExpenses,
      totalOperatingExpenses,
      operatingProfit,
      operatingProfitMarginPct,
      otherIncome,
      otherExpenses,
      netOtherIncomeExpense,
      netProfit,
      netProfitMarginPct,
      isLoss: netProfit < 0,
      invoiceCount: monthInvoices.length,
      salesReturnCount: monthSalesReturns.length,
      refundCount: monthRefunds.length,
      purchaseCount: monthPurchases.length,
      purchaseReturnCount: monthPurchaseReturns.length,
      expenseItems,
      otherItems,
    })
  }

  // Annual Aggregation (strictly calculated from annual totals — NOT averaging monthly %)
  const annualNetSales = roundMoney(months.reduce((s, r) => s + r.netSalesRevenue, 0))
  const annualCogs = roundMoney(months.reduce((s, r) => s + r.inventory.cogs, 0))
  const annualGrossProfit = roundMoney(annualNetSales - annualCogs)

  const annualOpBreakdown = emptyOperatingExpenseBreakdown()
  for (const r of months) {
    for (const meta of OPERATING_EXPENSE_CATEGORY_META) {
      annualOpBreakdown[meta.key] = roundMoney(
        annualOpBreakdown[meta.key] + r.operatingExpenses[meta.key]
      )
    }
  }
  const annualOperatingExpenses = roundMoney(
    months.reduce((s, r) => s + r.totalOperatingExpenses, 0)
  )
  const annualOperatingProfit = roundMoney(annualGrossProfit - annualOperatingExpenses)
  const annualOtherIncome = roundMoney(months.reduce((s, r) => s + r.otherIncome, 0))
  const annualOtherExpenses = roundMoney(months.reduce((s, r) => s + r.otherExpenses, 0))
  const annualNetOther = roundMoney(annualOtherIncome - annualOtherExpenses)
  const annualNetProfit = roundMoney(annualOperatingProfit + annualNetOther)

  const totals: AnnualProfitLossTotals = {
    grossSalesRevenue: roundMoney(months.reduce((s, r) => s + r.grossSalesRevenue, 0)),
    totalSalesDeductions: roundMoney(months.reduce((s, r) => s + r.totalSalesDeductions, 0)),
    netSales: annualNetSales,
    openingStock: months[0]?.inventory.openingInventory ?? 0,
    grossPurchases: roundMoney(months.reduce((s, r) => s + r.inventory.grossPurchases, 0)),
    purchaseReturns: roundMoney(months.reduce((s, r) => s + r.inventory.purchaseReturns, 0)),
    netPurchases: roundMoney(months.reduce((s, r) => s + r.inventory.netInventoryPurchases, 0)),
    closingStock: months[11]?.inventory.closingInventory ?? 0,
    netInternalTransfersCost: roundMoney(
      months.reduce((s, r) => s + r.inventory.netInternalTransfersCost, 0)
    ),
    damagedAndWriteOffCost: roundMoney(
      months.reduce((s, r) => s + r.inventory.damagedStockCost + r.inventory.writeOffCost, 0)
    ),
    stockAdjustmentsNetCost: roundMoney(
      months.reduce((s, r) => s + r.inventory.stockAdjustmentsNetCost, 0)
    ),
    cogs: annualCogs,
    grossProfit: annualGrossProfit,
    grossProfitMarginPct: safeMarginPct(annualGrossProfit, annualNetSales),
    operatingExpenseBreakdown: annualOpBreakdown,
    operatingExpenses: annualOperatingExpenses,
    operatingProfit: annualOperatingProfit,
    operatingProfitMarginPct: safeMarginPct(annualOperatingProfit, annualNetSales),
    otherIncome: annualOtherIncome,
    otherExpenses: annualOtherExpenses,
    netOtherIncomeExpense: annualNetOther,
    netProfit: annualNetProfit,
    netProfitMarginPct: safeMarginPct(annualNetProfit, annualNetSales),
    isLoss: annualNetProfit < 0,
  }

  return {
    year,
    branchId,
    branchName,
    generatedAtColombo: colomboNow().format('YYYY-MM-DD HH:mm:ss'),
    months,
    totals,
    auditMeta: {
      backendOnline,
      invoiceCount: validInvoices.length,
      excludedReversalInvoices,
      salesReturnCount: validSalesReturns.length,
      refundCount: validStandaloneRefunds.length,
      purchaseCount: validPurchases.length,
      excludedReversalPurchases,
      purchaseReturnCount: validPurchaseReturns.length,
      movementCount: scopedMovements.length,
      internalTransferDocsCount: internalTransferDocsSet.size,
      expenseRecordCount: validIncomeExpenses.length,
      pettyCashVoucherCount: validVouchers.length,
      manualJournalCount: validManualJournals.length,
      debitCreditNoteCount: validNotes.length,
      currentSnapshotCostValue: roundMoney(input.currentSnapshotCostValue),
    },
  }
}

function codeStartsWith(code: string, ...prefixes: string[]): boolean {
  const c = (code || '').trim()
  return prefixes.some((p) => c.startsWith(p))
}

async function fetchStockMovementsUpTo(
  maxDate: string,
  branchId?: string
): Promise<{ rows: RawStockMovementCostRow[]; fromLiveDb: boolean }> {
  if (!isBackendOffline()) {
    try {
      const client = requireSupabase()
      const companyId = await currentCompanyId().catch(() => '')
      const collected: RawStockMovementCostRow[] = []
      const pageSize = 1000
      let offset = 0
      const maxPages = 20

      for (let page = 0; page < maxPages; page++) {
        let q = client
          .from('stock_movements')
          .select(
            'id, movement_date, movement_type, branch_id, quantity_in, quantity_out, unit_cost, total_cost, reference_type, reference_id'
          )
          .lte('movement_date', maxDate)
          .order('movement_date', { ascending: true })
          .range(offset, offset + pageSize - 1)

        if (companyId && /^[0-9a-f-]{36}$/i.test(companyId)) {
          q = q.eq('company_id', companyId)
        }
        if (branchId && branchId !== 'all') {
          q = q.eq('branch_id', branchId)
        }

        const { data, error } = await q
        if (error) {
          return { rows: collected, fromLiveDb: collected.length > 0 }
        }
        const batch = (data ?? []) as RawStockMovementCostRow[]
        collected.push(...batch)
        if (batch.length < pageSize) {
          return { rows: collected, fromLiveDb: true }
        }
        offset += pageSize
      }

      return { rows: collected, fromLiveDb: true }
    } catch {
      // Fall through cleanly
    }
  }

  return { rows: [], fromLiveDb: false }
}

async function fetchAllPaged<T>(
  fetcher: (page: number, pageSize: number) => Promise<{ rows: T[]; count: number }>,
  pageSize = 1000,
  maxPages = 10
): Promise<T[]> {
  const all: T[] = []
  for (let page = 1; page <= maxPages; page++) {
    const res = await fetcher(page, pageSize).catch(() => ({ rows: [] as T[], count: 0 }))
    const rows = res.rows || []
    all.push(...rows)
    if (rows.length < pageSize || all.length >= (res.count || 0)) break
  }
  return all
}

export async function fetchProfitLossReport(
  year: number,
  branchId = 'all',
  branchName = 'All Authorized Branches'
): Promise<AnnualProfitLossData> {
  const branchParam = branchId && branchId !== 'all' ? branchId : undefined
  const yearStart = `${year}-01-01`
  const yearEnd = `${year}-12-31`
  const backendOnline = !isBackendOffline()

  const [
    invoiceRows,
    salesReturnRows,
    refundRows,
    purchaseRows,
    purchaseReturnRows,
    movementsRes,
    currentStockRes,
    chartAccounts,
    incomeExpenseAll,
    pettyCashVouchers,
    journalEntries,
    debitCreditNotes,
  ] = await Promise.all([
    fetchAllPaged((page, pageSize) =>
      listInvoices({
        page,
        pageSize,
        branchId: branchParam,
        dateFrom: yearStart,
        dateTo: yearEnd,
      })
    ),
    fetchAllPaged((page, pageSize) =>
      listSalesReturns({
        page,
        pageSize,
        branchId: branchParam,
        dateFrom: yearStart,
        dateTo: yearEnd,
      })
    ),
    fetchAllPaged((page, pageSize) =>
      listCustomerRefunds({
        page,
        pageSize,
        branchId: branchParam,
        dateFrom: yearStart,
        dateTo: yearEnd,
      })
    ),
    fetchAllPaged((page, pageSize) =>
      listPurchases({
        page,
        pageSize,
        branchId: branchParam,
        dateFrom: yearStart,
        dateTo: yearEnd,
      })
    ),
    fetchAllPaged((page, pageSize) =>
      listReturns({
        page,
        pageSize,
        branchId: branchParam,
      })
    ),
    fetchStockMovementsUpTo(yearEnd, branchParam),
    listCurrentStock({
      page: 1,
      pageSize: 3000,
      branchId: branchParam,
    }).catch(() => ({ rows: [] as CurrentStockRow[], count: 0 })),
    fetchChartOfAccounts(false).catch(() => getStoredChartAccountsList()),
    fetchIncomeExpenseEntries(undefined, 3000).catch(() => [] as IncomeAndExpenseEntry[]),
    fetchPettyCashVouchers(branchParam).catch(() => [] as PettyCashVoucher[]),
    fetchJournalEntries(branchParam).catch(() => [] as JournalEntry[]),
    fetchDebitCreditNotes(branchParam).catch(() => [] as DebitCreditNote[]),
  ])

  const currentSnapshotCostValue = (currentStockRes.rows || []).reduce((sum, row) => {
    const qty = toNum(row.quantity_on_hand)
    const unitCost = toNum(row.weighted_average_cost || row.last_inbound_cost)
    const invVal = toNum(row.inventory_value)
    return sum + (invVal > 0 ? invVal : qty * unitCost)
  }, 0)

  return calculateAnnualProfitLoss({
    year,
    branchId: branchId || 'all',
    branchName,
    backendOnline: backendOnline && movementsRes.fromLiveDb,
    invoices: invoiceRows,
    salesReturns: salesReturnRows,
    refunds: refundRows,
    purchases: purchaseRows,
    purchaseReturns: purchaseReturnRows,
    stockMovements: movementsRes.rows || [],
    currentSnapshotCostValue,
    chartAccounts: chartAccounts || [],
    incomeExpenseEntries: incomeExpenseAll || [],
    pettyCashVouchers: pettyCashVouchers || [],
    journalEntries: journalEntries || [],
    debitCreditNotes: debitCreditNotes || [],
  })
}
