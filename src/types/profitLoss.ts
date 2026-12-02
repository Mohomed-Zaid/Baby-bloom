export type OperatingExpenseCategoryKey =
  | 'rent'
  | 'electricity'
  | 'water'
  | 'staffSalaries'
  | 'delivery'
  | 'marketing'
  | 'packaging'
  | 'bankCharges'
  | 'maintenance'
  | 'otherOperating'

export interface OperatingExpenseBreakdown {
  rent: number
  electricity: number
  water: number
  staffSalaries: number
  delivery: number
  marketing: number
  packaging: number
  bankCharges: number
  maintenance: number
  otherOperating: number
}

export interface ExpenseSourceItem {
  id: string
  date: string
  source: 'income_expense' | 'petty_cash' | 'journal_entry'
  accountCode: string
  accountName: string
  description: string
  categoryKey: OperatingExpenseCategoryKey
  categoryLabel: string
  amount: number
  branchId: string
  referenceNumber: string
}

export interface OtherIncomeExpenseItem {
  id: string
  date: string
  kind: 'other_income' | 'other_expense'
  source: 'income_expense' | 'journal_entry' | 'debit_credit_note'
  accountCode: string
  accountName: string
  description: string
  amount: number
  branchId: string
  referenceNumber: string
}

export interface StockValuationStatus {
  isComplete: boolean
  hasLiveMovements: boolean
  hasPrePeriodMovements: boolean
  hasPeriodMovements: boolean
  openingSource: 'stock_movements' | 'unavailable'
  closingSource: 'stock_movements' | 'unavailable'
  currentSnapshotCostValue: number
  limitationNotices: string[]
}

export interface InventoryCogsBreakdown {
  openingInventory: number
  grossPurchases: number
  purchaseReturns: number
  supplierPurchaseAdjustments: number
  netInventoryPurchases: number
  closingInventory: number
  internalTransfersInCost: number
  internalTransfersOutCost: number
  netInternalTransfersCost: number
  stockAdjustmentsNetCost: number
  damagedStockCost: number
  writeOffCost: number
  cogs: number
}

export interface MonthlyProfitLossData {
  year: number
  month: number // 1..12
  monthLabel: string
  periodStart: string
  periodEnd: string
  // A. Revenue
  grossSalesRevenue: number
  salesReturnsTotal: number
  standaloneRefundsTotal: number
  customerCreditNotesTotal: number
  totalSalesDeductions: number
  netSalesRevenue: number
  // B. Inventory & COGS
  inventory: InventoryCogsBreakdown
  stockStatus: StockValuationStatus
  // C. Gross Profit
  grossProfit: number
  grossProfitMarginPct: number
  // D. Operating Expenses
  operatingExpenses: OperatingExpenseBreakdown
  totalOperatingExpenses: number
  // E. Operating Profit
  operatingProfit: number
  operatingProfitMarginPct: number
  // F. Other Income & Expenses
  otherIncome: number
  otherExpenses: number
  netOtherIncomeExpense: number
  // G. Net Profit
  netProfit: number
  netProfitMarginPct: number
  isLoss: boolean
  // Traceability & counts
  invoiceCount: number
  salesReturnCount: number
  refundCount: number
  purchaseCount: number
  purchaseReturnCount: number
  expenseItems: ExpenseSourceItem[]
  otherItems: OtherIncomeExpenseItem[]
}

export interface AnnualProfitLossTotals {
  grossSalesRevenue: number
  totalSalesDeductions: number
  netSales: number
  openingStock: number
  grossPurchases: number
  purchaseReturns: number
  netPurchases: number
  closingStock: number
  netInternalTransfersCost: number
  damagedAndWriteOffCost: number
  stockAdjustmentsNetCost: number
  cogs: number
  grossProfit: number
  grossProfitMarginPct: number
  operatingExpenseBreakdown: OperatingExpenseBreakdown
  operatingExpenses: number
  operatingProfit: number
  operatingProfitMarginPct: number
  otherIncome: number
  otherExpenses: number
  netOtherIncomeExpense: number
  netProfit: number
  netProfitMarginPct: number
  isLoss: boolean
}

export interface AnnualProfitLossData {
  year: number
  branchId: string
  branchName: string
  generatedAtColombo: string
  months: MonthlyProfitLossData[]
  totals: AnnualProfitLossTotals
  auditMeta: {
    backendOnline: boolean
    invoiceCount: number
    excludedReversalInvoices: number
    salesReturnCount: number
    refundCount: number
    purchaseCount: number
    excludedReversalPurchases: number
    purchaseReturnCount: number
    movementCount: number
    internalTransferDocsCount: number
    expenseRecordCount: number
    pettyCashVoucherCount: number
    manualJournalCount: number
    debitCreditNoteCount: number
    currentSnapshotCostValue: number
  }
}
