import { requireSupabase } from './client'
import { isBackendOffline } from '../lib/supabase'
import { currentCompanyId } from './masterData'
import { findAccount } from '../lib/coaLookup'
import { getStoredChartAccountsList } from './chartOfAccounts'
import { getStoredInvoices, getStoredCustomerReceipts } from './sales'
import { getAllLocalPurchases, getStoredSupplierPayments } from './purchasing'
import { getStoredPettyCashVouchers, getStoredImprestReplenishments } from './pettyCashService'
import type { ChartOfAccount } from '../types/domain'

export interface GeneralLedgerFilterParams {
  accountId?: string | 'all'
  branchId?: string | 'all'
  dateFrom?: string
  dateTo?: string
  entryType?: string | 'all'
  search?: string
  limit?: number
  offset?: number
}

export interface GeneralLedgerLine {
  id: string
  entry_date: string
  entry_type: string
  reference_type: string
  reference_id: string
  reference_number: string
  account_id: string
  account_code?: string
  account_name?: string
  account_type?: string
  normal_balance?: 'debit' | 'credit'
  branch_id?: string
  branch_name?: string
  debit: number
  credit: number
  running_balance: number
  narration: string
  created_at: string
}

export interface GeneralLedgerReport {
  account_id: string
  account_code: string
  account_name: string
  account_type: string
  normal_balance: 'debit' | 'credit'
  date_from: string
  date_to: string
  opening_balance: number
  total_debit: number
  total_credit: number
  net_movement: number
  closing_balance: number
  lines: GeneralLedgerLine[]
}

export interface AccountLedgerSummaryItem {
  id: string
  account_code: string
  account_name: string
  account_type: string
  normal_balance: 'debit' | 'credit'
  opening_balance: number
  total_debit: number
  total_credit: number
  net_movement: number
  closing_balance: number
  transaction_count: number
}

const GL_STORAGE_KEY = 'bb_general_ledger_entries_v1'

// ── Realistic Seed General Ledger Double-Entry Dataset ────────────────────────
export interface StoredGlEntry {
  id: string
  entry_date: string
  entry_type: string
  reference_type: string
  reference_id: string
  reference_number: string
  account_id: string
  account_code: string
  account_name: string
  account_type: string
  normal_balance: 'debit' | 'credit'
  branch_id: string
  branch_name: string
  debit: number
  credit: number
  narration: string
  created_at: string
}

export const DEFAULT_GL_ENTRIES: StoredGlEntry[] = [
  // 1. Sales & Revenue Transactions
  {
    id: 'gl-001',
    entry_date: '2026-10-02',
    entry_type: 'sales',
    reference_type: 'sales_invoice',
    reference_id: 'inv-001',
    reference_number: 'INV-2026-0104',
    account_id: 'coa-1000',
    account_code: '1000',
    account_name: 'Cash in Hand (POS Terminal 1)',
    account_type: 'asset',
    normal_balance: 'debit',
    branch_id: 'b1111111-1111-1111-1111-111111111111',
    branch_name: 'Main Flagship Store - Colombo 03',
    debit: 48500,
    credit: 0,
    narration: 'Cash Sales - Flagship POS Shift counter collection #SH-1029',
    created_at: '2026-10-02T10:30:00Z',
  },
  {
    id: 'gl-002',
    entry_date: '2026-10-02',
    entry_type: 'sales',
    reference_type: 'sales_invoice',
    reference_id: 'inv-001',
    reference_number: 'INV-2026-0104',
    account_id: 'coa-4000',
    account_code: '4000',
    account_name: 'Sales Revenue - Retail Infant Wear & Gear',
    account_type: 'revenue',
    normal_balance: 'credit',
    branch_id: 'b1111111-1111-1111-1111-111111111111',
    branch_name: 'Main Flagship Store - Colombo 03',
    debit: 0,
    credit: 48500,
    narration: 'Cash Sales Revenue - Shift counter collection #SH-1029',
    created_at: '2026-10-02T10:30:00Z',
  },

  // 2. B2B Corporate Hospital Supply
  {
    id: 'gl-003',
    entry_date: '2026-10-05',
    entry_type: 'sales',
    reference_type: 'sales_invoice',
    reference_id: 'inv-002',
    reference_number: 'INV-2026-0108',
    account_id: 'coa-1200',
    account_code: '1200',
    account_name: 'Accounts Receivable (Trade Debtors)',
    account_type: 'asset',
    normal_balance: 'debit',
    branch_id: 'b1111111-1111-1111-1111-111111111111',
    branch_name: 'Main Flagship Store - Colombo 03',
    debit: 125000,
    credit: 0,
    narration: 'Credit Invoice - Asiri Central Hospital Maternity Wing bulk supply',
    created_at: '2026-10-05T14:15:00Z',
  },
  {
    id: 'gl-004',
    entry_date: '2026-10-05',
    entry_type: 'sales',
    reference_type: 'sales_invoice',
    reference_id: 'inv-002',
    reference_number: 'INV-2026-0108',
    account_id: 'coa-4010',
    account_code: '4010',
    account_name: 'Wholesale & Institutional Sales Revenue',
    account_type: 'revenue',
    normal_balance: 'credit',
    branch_id: 'b1111111-1111-1111-1111-111111111111',
    branch_name: 'Main Flagship Store - Colombo 03',
    debit: 0,
    credit: 125000,
    narration: 'Institutional Sales - Asiri Central Hospital Maternity Wing',
    created_at: '2026-10-05T14:15:00Z',
  },

  // 3. Inventory Purchasing from Brand Distro
  {
    id: 'gl-005',
    entry_date: '2026-10-08',
    entry_type: 'purchases',
    reference_type: 'purchase',
    reference_id: 'pur-001',
    reference_number: 'PUR-2026-0081',
    account_id: 'coa-1300',
    account_code: '1300',
    account_name: 'Merchandise Inventory (Goods Received)',
    account_type: 'asset',
    normal_balance: 'debit',
    branch_id: 'b1111111-1111-1111-1111-111111111111',
    branch_name: 'Main Flagship Store - Colombo 03',
    debit: 184500,
    credit: 0,
    narration: 'GRN Posting: Chicco Lanka Distro - 40 units stroller sets & baby carriers',
    created_at: '2026-10-08T11:00:00Z',
  },
  {
    id: 'gl-006',
    entry_date: '2026-10-08',
    entry_type: 'purchases',
    reference_type: 'purchase',
    reference_id: 'pur-001',
    reference_number: 'PUR-2026-0081',
    account_id: 'coa-2000',
    account_code: '2000',
    account_name: 'Accounts Payable (Trade Creditors)',
    account_type: 'liability',
    normal_balance: 'credit',
    branch_id: 'b1111111-1111-1111-1111-111111111111',
    branch_name: 'Main Flagship Store - Colombo 03',
    debit: 0,
    credit: 184500,
    narration: 'Supplier Credit Invoice: Chicco Lanka Distro #CH-99214',
    created_at: '2026-10-08T11:00:00Z',
  },

  // 4. Customer Cheque Receipt & Clearing
  {
    id: 'gl-007',
    entry_date: '2026-10-12',
    entry_type: 'customer_payment',
    reference_type: 'customer_receipt',
    reference_id: 'rec-001',
    reference_number: 'CR-2026-0031',
    account_id: 'coa-1020',
    account_code: '1020',
    account_name: 'Commercial Bank - Corporate A/C 1000294821',
    account_type: 'asset',
    normal_balance: 'debit',
    branch_id: 'b1111111-1111-1111-1111-111111111111',
    branch_name: 'Main Flagship Store - Colombo 03',
    debit: 85000,
    credit: 0,
    narration: 'Receipt Voucher: Asiri Central Hospital part settlement cheque CHQ-552109',
    created_at: '2026-10-12T15:20:00Z',
  },
  {
    id: 'gl-008',
    entry_date: '2026-10-12',
    entry_type: 'customer_payment',
    reference_type: 'customer_receipt',
    reference_id: 'rec-001',
    reference_number: 'CR-2026-0031',
    account_id: 'coa-1200',
    account_code: '1200',
    account_name: 'Accounts Receivable (Trade Debtors)',
    account_type: 'asset',
    normal_balance: 'debit',
    branch_id: 'b1111111-1111-1111-1111-111111111111',
    branch_name: 'Main Flagship Store - Colombo 03',
    debit: 0,
    credit: 85000,
    narration: 'Receipt Voucher: Asiri Central Hospital partial invoice settlement',
    created_at: '2026-10-12T15:20:00Z',
  },

  // 5. Supplier Payment Disbursement
  {
    id: 'gl-009',
    entry_date: '2026-10-16',
    entry_type: 'vendor_payment',
    reference_type: 'supplier_payment',
    reference_id: 'sp-001',
    reference_number: 'SP-2026-0011',
    account_id: 'coa-2000',
    account_code: '2000',
    account_name: 'Accounts Payable (Trade Creditors)',
    account_type: 'liability',
    normal_balance: 'credit',
    branch_id: 'b1111111-1111-1111-1111-111111111111',
    branch_name: 'Main Flagship Store - Colombo 03',
    debit: 100000,
    credit: 0,
    narration: 'Disbursement to Chicco Lanka Distro via Corporate Online Bank Transfer',
    created_at: '2026-10-16T11:45:00Z',
  },
  {
    id: 'gl-010',
    entry_date: '2026-10-16',
    entry_type: 'vendor_payment',
    reference_type: 'supplier_payment',
    reference_id: 'sp-001',
    reference_number: 'SP-2026-0011',
    account_id: 'coa-1020',
    account_code: '1020',
    account_name: 'Commercial Bank - Corporate A/C 1000294821',
    account_type: 'asset',
    normal_balance: 'debit',
    branch_id: 'b1111111-1111-1111-1111-111111111111',
    branch_name: 'Main Flagship Store - Colombo 03',
    debit: 0,
    credit: 100000,
    narration: 'Bank Transfer disbursement to Chicco Lanka Distro ref #FT-88129',
    created_at: '2026-10-16T11:45:00Z',
  },

  // 6. Petty Cash Float Replenishment
  {
    id: 'gl-011',
    entry_date: '2026-10-22',
    entry_type: 'petty_cash',
    reference_type: 'petty_cash',
    reference_id: 'rep-002',
    reference_number: 'REP-2026-0041',
    account_id: 'coa-1010',
    account_code: '1010',
    account_name: 'Petty Cash Imprest Float',
    account_type: 'asset',
    normal_balance: 'debit',
    branch_id: 'b1111111-1111-1111-1111-111111111111',
    branch_name: 'Main Flagship Store - Colombo 03',
    debit: 25000,
    credit: 0,
    narration: 'Mid-month imprest float top-up from Commercial Bank Corporate A/C',
    created_at: '2026-10-22T14:15:00Z',
  },
  {
    id: 'gl-012',
    entry_date: '2026-10-22',
    entry_type: 'petty_cash',
    reference_type: 'petty_cash',
    reference_id: 'rep-002',
    reference_number: 'REP-2026-0041',
    account_id: 'coa-1020',
    account_code: '1020',
    account_name: 'Commercial Bank - Corporate A/C 1000294821',
    account_type: 'asset',
    normal_balance: 'debit',
    branch_id: 'b1111111-1111-1111-1111-111111111111',
    branch_name: 'Main Flagship Store - Colombo 03',
    debit: 0,
    credit: 25000,
    narration: 'Bank withdrawal for petty cash drawer replenishment ref #FT-991204',
    created_at: '2026-10-22T14:15:00Z',
  },

  // 7. Petty Cash Expense Postings
  {
    id: 'gl-013',
    entry_date: '2026-10-24',
    entry_type: 'petty_cash',
    reference_type: 'petty_cash',
    reference_id: 'pcv-001',
    reference_number: 'PCV-2026-0082',
    account_id: 'coa-6110',
    account_code: '6110',
    account_name: 'Staff Welfare & Pantry Refreshments',
    account_type: 'expense',
    normal_balance: 'debit',
    branch_id: 'b1111111-1111-1111-1111-111111111111',
    branch_name: 'Main Flagship Store - Colombo 03',
    debit: 2850,
    credit: 0,
    narration: 'Petty Cash: Keells Super - Staff tea, coffee, milk & biscuits',
    created_at: '2026-10-24T11:45:00Z',
  },
  {
    id: 'gl-014',
    entry_date: '2026-10-24',
    entry_type: 'petty_cash',
    reference_type: 'petty_cash',
    reference_id: 'pcv-001',
    reference_number: 'PCV-2026-0082',
    account_id: 'coa-1010',
    account_code: '1010',
    account_name: 'Petty Cash Imprest Float',
    account_type: 'asset',
    normal_balance: 'debit',
    branch_id: 'b1111111-1111-1111-1111-111111111111',
    branch_name: 'Main Flagship Store - Colombo 03',
    debit: 0,
    credit: 2850,
    narration: 'Petty Cash Disbursement: Voucher #PCV-2026-0082',
    created_at: '2026-10-24T11:45:00Z',
  },

  // 8. Monthly Showroom Lease Rental
  {
    id: 'gl-015',
    entry_date: '2026-10-25',
    entry_type: 'expense',
    reference_type: 'income_expense',
    reference_id: 'exp-001',
    reference_number: 'EXP-2026-0044',
    account_id: 'coa-6010',
    account_code: '6010',
    account_name: 'Store Rent & Property Lease',
    account_type: 'expense',
    normal_balance: 'debit',
    branch_id: 'b1111111-1111-1111-1111-111111111111',
    branch_name: 'Main Flagship Store - Colombo 03',
    debit: 150000,
    credit: 0,
    narration: 'Monthly Flagship Showroom rental payment for Galle Road premises',
    created_at: '2026-10-25T09:00:00Z',
  },
  {
    id: 'gl-016',
    entry_date: '2026-10-25',
    entry_type: 'expense',
    reference_type: 'income_expense',
    reference_id: 'exp-001',
    reference_number: 'EXP-2026-0044',
    account_id: 'coa-1020',
    account_code: '1020',
    account_name: 'Commercial Bank - Corporate A/C 1000294821',
    account_type: 'asset',
    normal_balance: 'debit',
    branch_id: 'b1111111-1111-1111-1111-111111111111',
    branch_name: 'Main Flagship Store - Colombo 03',
    debit: 0,
    credit: 150000,
    narration: 'Standing Order Transfer - Landlord Property Lease settlement',
    created_at: '2026-10-25T09:00:00Z',
  },

  // 9. Staff Salaries & Payroll Journal Voucher
  {
    id: 'gl-017',
    entry_date: '2026-10-28',
    entry_type: 'journal',
    reference_type: 'manual_journal',
    reference_id: 'jv-001',
    reference_number: 'JV-2026-0008',
    account_id: 'coa-6020',
    account_code: '6020',
    account_name: 'Salaries & Staff Allowances',
    account_type: 'expense',
    normal_balance: 'debit',
    branch_id: 'b1111111-1111-1111-1111-111111111111',
    branch_name: 'Main Flagship Store - Colombo 03',
    debit: 220000,
    credit: 0,
    narration: 'Monthly payroll journal: Executive & retail sales team salaries',
    created_at: '2026-10-28T16:00:00Z',
  },
  {
    id: 'gl-018',
    entry_date: '2026-10-28',
    entry_type: 'journal',
    reference_type: 'manual_journal',
    reference_id: 'jv-001',
    reference_number: 'JV-2026-0008',
    account_id: 'coa-1020',
    account_code: '1020',
    account_name: 'Commercial Bank - Corporate A/C 1000294821',
    account_type: 'asset',
    normal_balance: 'debit',
    branch_id: 'b1111111-1111-1111-1111-111111111111',
    branch_name: 'Main Flagship Store - Colombo 03',
    debit: 0,
    credit: 220000,
    narration: 'Direct payroll salary disbursement from Commercial Bank Corporate A/C',
    created_at: '2026-10-28T16:00:00Z',
  },

  // 10. CEB Electricity Utility Bill
  {
    id: 'gl-019',
    entry_date: '2026-10-30',
    entry_type: 'expense',
    reference_type: 'income_expense',
    reference_id: 'exp-002',
    reference_number: 'EXP-2026-0049',
    account_id: 'coa-6030',
    account_code: '6030',
    account_name: 'Electricity & Utilities Expense',
    account_type: 'expense',
    normal_balance: 'debit',
    branch_id: 'b1111111-1111-1111-1111-111111111111',
    branch_name: 'Main Flagship Store - Colombo 03',
    debit: 42500,
    credit: 0,
    narration: 'Ceylon Electricity Board commercial air conditioning & lighting bill #CEB-8812',
    created_at: '2026-10-30T10:15:00Z',
  },
  {
    id: 'gl-020',
    entry_date: '2026-10-30',
    entry_type: 'expense',
    reference_type: 'income_expense',
    reference_id: 'exp-002',
    reference_number: 'EXP-2026-0049',
    account_id: 'coa-1020',
    account_code: '1020',
    account_name: 'Commercial Bank - Corporate A/C 1000294821',
    account_type: 'asset',
    normal_balance: 'debit',
    branch_id: 'b1111111-1111-1111-1111-111111111111',
    branch_name: 'Main Flagship Store - Colombo 03',
    debit: 0,
    credit: 42500,
    narration: 'Online bill settlement for CEB electricity account #1002941',
    created_at: '2026-10-30T10:15:00Z',
  },
]

export function getStoredGlEntries(): StoredGlEntry[] {
  try {
    const raw = localStorage.getItem(GL_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch (err) {
    console.error('Failed to read stored GL entries:', err)
    return []
  }
}

function resolveCoa(
  accounts: ChartOfAccount[],
  preferredCodes: string[],
  fallbackType: ChartOfAccount['account_type'],
  fallbackName: string,
  nameIncludes: string[] = []
): { id: string; code: string; name: string; type: string; normal: 'debit' | 'credit' } {
  const found = findAccount(accounts, {
    codes: preferredCodes,
    nameIncludes,
    accountTypes: [fallbackType],
  })
  if (found) {
    return {
      id: found.id,
      code: found.account_code || preferredCodes[0] || '0000',
      name: found.account_name || fallbackName,
      type: found.account_type,
      normal:
        (found.normal_balance as 'debit' | 'credit') ||
        (fallbackType === 'asset' || fallbackType === 'expense' || fallbackType === 'cost_of_sales' ? 'debit' : 'credit'),
    }
  }
  const byType = accounts.find((a) => a.account_type === fallbackType)
  if (byType) {
    return {
      id: byType.id,
      code: byType.account_code || preferredCodes[0] || '0000',
      name: byType.account_name || fallbackName,
      type: byType.account_type,
      normal: (byType.normal_balance as 'debit' | 'credit') || 'debit',
    }
  }
  return {
    id: `coa-${preferredCodes[0] || fallbackType}`,
    code: preferredCodes[0] || '0000',
    name: fallbackName,
    type: fallbackType,
    normal: fallbackType === 'asset' || fallbackType === 'expense' || fallbackType === 'cost_of_sales' ? 'debit' : 'credit',
  }
}

function buildLiveDoubleEntryGlLines(accounts: ChartOfAccount[]): StoredGlEntry[] {
  const lines: StoredGlEntry[] = [...getStoredGlEntries()]
  const seen = new Set(lines.map((l) => l.id))

  const cashAcc = resolveCoa(accounts, ['1000', '1010'], 'asset', 'Cash in Hand')
  const pettyAcc = resolveCoa(accounts, ['1015', '1010', '1000'], 'asset', 'Petty Cash')
  const bankAcc = resolveCoa(accounts, ['1020', '1025'], 'asset', 'Operating Bank Account')
  const arAcc = resolveCoa(accounts, ['1200', '1100'], 'asset', 'Accounts Receivable')
  const invAcc = resolveCoa(accounts, ['1300', '1200'], 'asset', 'Inventory Asset')
  const apAcc = resolveCoa(accounts, ['2000'], 'liability', 'Accounts Payable')
  const revAcc = resolveCoa(accounts, ['4000'], 'income', 'Sales Revenue')
  const incAcc = resolveCoa(accounts, ['4100', '4000'], 'income', 'Other Income')
  const expAcc = resolveCoa(accounts, ['6000', '6100'], 'expense', 'Operating Expenses')

  const pushLine = (entry: StoredGlEntry) => {
    if (!seen.has(entry.id)) {
      seen.add(entry.id)
      lines.push(entry)
    }
  }

  // 1. Posted Sales Invoices (Dr Cash/Bank & AR, Cr Sales Revenue)
  try {
    for (const s of getStoredInvoices()) {
      const inv = s.header
      if (inv.status !== 'posted') continue
      const dt = (inv.invoice_date || '').slice(0, 10)
      const ts = inv.posted_at || inv.created_at || `${dt}T12:00:00Z`
      const bId = inv.branch_id || 'branch-colombo'
      const bName = inv.branch_name || 'Main Flagship Store - Colombo 03'
      const paid = Number(inv.paid_amount || 0)
      const bal = Number(inv.balance_amount || 0)
      const total = Number(inv.grand_total || 0)
      const isBank = String(inv.invoice_type || '').toLowerCase().includes('card') || String(inv.invoice_type || '').toLowerCase().includes('bank')
      const payAcc = isBank ? bankAcc : cashAcc

      if (paid > 0) {
        pushLine({
          id: `gl-inv-dr-pay-${inv.id}`,
          entry_date: dt,
          entry_type: 'sales',
          reference_type: 'sales_invoice',
          reference_id: inv.id,
          reference_number: inv.invoice_number,
          account_id: payAcc.id,
          account_code: payAcc.code,
          account_name: payAcc.name,
          account_type: payAcc.type,
          normal_balance: payAcc.normal,
          branch_id: bId,
          branch_name: bName,
          debit: paid,
          credit: 0,
          narration: `POS Sale Receipt (${inv.customer_name || 'Walk-In'}) — ${inv.invoice_number}`,
          created_at: ts,
        })
      }
      if (bal > 0) {
        pushLine({
          id: `gl-inv-dr-ar-${inv.id}`,
          entry_date: dt,
          entry_type: 'sales',
          reference_type: 'sales_invoice',
          reference_id: inv.id,
          reference_number: inv.invoice_number,
          account_id: arAcc.id,
          account_code: arAcc.code,
          account_name: arAcc.name,
          account_type: arAcc.type,
          normal_balance: arAcc.normal,
          branch_id: bId,
          branch_name: bName,
          debit: bal,
          credit: 0,
          narration: `Credit Receivable (${inv.customer_name || 'Customer'}) — ${inv.invoice_number}`,
          created_at: ts,
        })
      }
      if (total > 0) {
        pushLine({
          id: `gl-inv-cr-rev-${inv.id}`,
          entry_date: dt,
          entry_type: 'sales',
          reference_type: 'sales_invoice',
          reference_id: inv.id,
          reference_number: inv.invoice_number,
          account_id: revAcc.id,
          account_code: revAcc.code,
          account_name: revAcc.name,
          account_type: revAcc.type,
          normal_balance: revAcc.normal,
          branch_id: bId,
          branch_name: bName,
          debit: 0,
          credit: total,
          narration: `Sales Revenue (${inv.customer_name || 'Customer'}) — ${inv.invoice_number}`,
          created_at: ts,
        })
      }
    }
  } catch (err) {
    console.warn('Could not build GL lines from invoices:', err)
  }

  // 2. Posted Purchases / GRNs (Dr Inventory Asset, Cr Cash & Accounts Payable)
  try {
    for (const p of getAllLocalPurchases()) {
      const hdr = p.header
      if (!hdr.id.startsWith('pur-') || hdr.status !== 'posted') continue
      const dt = (hdr.purchase_date || '').slice(0, 10)
      const ts = hdr.posted_at || hdr.created_at || `${dt}T12:00:00Z`
      const bId = hdr.branch_id || 'branch-colombo'
      const bName = hdr.branch_name || 'Main Flagship Store - Colombo 03'
      const total = Number(hdr.grand_total || 0)
      const paid = Number(hdr.paid_amount || 0)
      const bal = Number(hdr.balance_amount || 0)

      if (total > 0) {
        pushLine({
          id: `gl-pur-dr-inv-${hdr.id}`,
          entry_date: dt,
          entry_type: 'purchases',
          reference_type: 'purchase',
          reference_id: hdr.id,
          reference_number: hdr.purchase_number,
          account_id: invAcc.id,
          account_code: invAcc.code,
          account_name: invAcc.name,
          account_type: invAcc.type,
          normal_balance: invAcc.normal,
          branch_id: bId,
          branch_name: bName,
          debit: total,
          credit: 0,
          narration: `Inventory Purchase GRN (${hdr.vendor_name}) — ${hdr.purchase_number}`,
          created_at: ts,
        })
      }
      if (paid > 0) {
        pushLine({
          id: `gl-pur-cr-cash-${hdr.id}`,
          entry_date: dt,
          entry_type: 'purchases',
          reference_type: 'purchase',
          reference_id: hdr.id,
          reference_number: hdr.purchase_number,
          account_id: cashAcc.id,
          account_code: cashAcc.code,
          account_name: cashAcc.name,
          account_type: cashAcc.type,
          normal_balance: cashAcc.normal,
          branch_id: bId,
          branch_name: bName,
          debit: 0,
          credit: paid,
          narration: `GRN Payment (${hdr.vendor_name}) — ${hdr.purchase_number}`,
          created_at: ts,
        })
      }
      if (bal > 0) {
        pushLine({
          id: `gl-pur-cr-ap-${hdr.id}`,
          entry_date: dt,
          entry_type: 'purchases',
          reference_type: 'purchase',
          reference_id: hdr.id,
          reference_number: hdr.purchase_number,
          account_id: apAcc.id,
          account_code: apAcc.code,
          account_name: apAcc.name,
          account_type: apAcc.type,
          normal_balance: apAcc.normal,
          branch_id: bId,
          branch_name: bName,
          debit: 0,
          credit: bal,
          narration: `Accounts Payable (${hdr.vendor_name}) — ${hdr.purchase_number}`,
          created_at: ts,
        })
      }
    }
  } catch (err) {
    console.warn('Could not build GL lines from purchases:', err)
  }

  // 3. Customer Receipts (Dr Cash/Bank, Cr Accounts Receivable)
  try {
    for (const rec of getStoredCustomerReceipts()) {
      if (rec.id.startsWith('rec-ar-') || rec.status !== 'posted') continue
      const dt = (rec.receipt_date || rec.created_at || '').slice(0, 10)
      const ts = rec.created_at || `${dt}T12:00:00Z`
      const amt = Number(rec.amount || 0)
      if (amt <= 0) continue
      const isCash = rec.payment_method === 'cash'
      const payAcc = isCash ? cashAcc : bankAcc
      pushLine({
        id: `gl-rec-dr-${rec.id}`,
        entry_date: dt,
        entry_type: 'customer_payment',
        reference_type: 'customer_receipt',
        reference_id: rec.id,
        reference_number: rec.receipt_number,
        account_id: payAcc.id,
        account_code: payAcc.code,
        account_name: payAcc.name,
        account_type: payAcc.type,
        normal_balance: payAcc.normal,
        branch_id: rec.branch_id || 'branch-colombo',
        branch_name: 'Main Flagship Store - Colombo 03',
        debit: amt,
        credit: 0,
        narration: rec.notes || `Customer Receipt — ${rec.receipt_number}`,
        created_at: ts,
      })
      pushLine({
        id: `gl-rec-cr-${rec.id}`,
        entry_date: dt,
        entry_type: 'customer_payment',
        reference_type: 'customer_receipt',
        reference_id: rec.id,
        reference_number: rec.receipt_number,
        account_id: arAcc.id,
        account_code: arAcc.code,
        account_name: arAcc.name,
        account_type: arAcc.type,
        normal_balance: arAcc.normal,
        branch_id: rec.branch_id || 'branch-colombo',
        branch_name: 'Main Flagship Store - Colombo 03',
        debit: 0,
        credit: amt,
        narration: `AR Settlement — ${rec.receipt_number}`,
        created_at: ts,
      })
    }
  } catch (err) {
    console.warn('Could not build GL lines from customer receipts:', err)
  }

  // 4. Supplier Payments (Dr Accounts Payable, Cr Cash/Bank)
  try {
    for (const sp of getStoredSupplierPayments()) {
      if (sp.id.startsWith('sp-def-') || sp.status !== 'posted') continue
      const dt = (sp.payment_date || '').slice(0, 10)
      const ts = `${dt}T12:00:00Z`
      const amt = Number(sp.amount || 0)
      if (amt <= 0) continue
      const isCash = sp.payment_method === 'cash'
      const payAcc = isCash ? cashAcc : bankAcc
      pushLine({
        id: `gl-sp-dr-${sp.id}`,
        entry_date: dt,
        entry_type: 'payment',
        reference_type: 'supplier_payment',
        reference_id: sp.id,
        reference_number: sp.payment_number,
        account_id: apAcc.id,
        account_code: apAcc.code,
        account_name: apAcc.name,
        account_type: apAcc.type,
        normal_balance: apAcc.normal,
        branch_id: sp.branch_id || 'branch-colombo',
        branch_name: sp.branch_name || 'Main Flagship Store - Colombo 03',
        debit: amt,
        credit: 0,
        narration: `Supplier Payment (${sp.vendor_name || 'Vendor'}) — ${sp.payment_number}`,
        created_at: ts,
      })
      pushLine({
        id: `gl-sp-cr-${sp.id}`,
        entry_date: dt,
        entry_type: 'payment',
        reference_type: 'supplier_payment',
        reference_id: sp.id,
        reference_number: sp.payment_number,
        account_id: payAcc.id,
        account_code: payAcc.code,
        account_name: payAcc.name,
        account_type: payAcc.type,
        normal_balance: payAcc.normal,
        branch_id: sp.branch_id || 'branch-colombo',
        branch_name: sp.branch_name || 'Main Flagship Store - Colombo 03',
        debit: 0,
        credit: amt,
        narration: `Supplier Payment Settlement — ${sp.payment_number}`,
        created_at: ts,
      })
    }
  } catch (err) {
    console.warn('Could not build GL lines from supplier payments:', err)
  }

  // 5. Posted Petty Cash Vouchers & Imprest Replenishments
  try {
    for (const pcv of getStoredPettyCashVouchers()) {
      if (pcv.status !== 'posted') continue
      const dt = (pcv.voucher_date || '').slice(0, 10)
      const ts = pcv.posted_at || pcv.created_at || `${dt}T12:00:00Z`
      const amt = Number(pcv.amount || 0)
      if (amt <= 0) continue
      pushLine({
        id: `gl-pcv-dr-${pcv.id}`,
        entry_date: dt,
        entry_type: 'petty_cash',
        reference_type: 'petty_cash_voucher',
        reference_id: pcv.id,
        reference_number: pcv.voucher_number,
        account_id: expAcc.id,
        account_code: pcv.expense_account_code || expAcc.code,
        account_name: pcv.expense_account_name || expAcc.name,
        account_type: expAcc.type,
        normal_balance: expAcc.normal,
        branch_id: pcv.branch_id || 'branch-colombo',
        branch_name: pcv.branch_name || 'Main Flagship Store - Colombo 03',
        debit: amt,
        credit: 0,
        narration: `Petty Cash (${pcv.payee}) — ${pcv.description}`,
        created_at: ts,
      })
      pushLine({
        id: `gl-pcv-cr-${pcv.id}`,
        entry_date: dt,
        entry_type: 'petty_cash',
        reference_type: 'petty_cash_voucher',
        reference_id: pcv.id,
        reference_number: pcv.voucher_number,
        account_id: pettyAcc.id,
        account_code: pettyAcc.code,
        account_name: pettyAcc.name,
        account_type: pettyAcc.type,
        normal_balance: pettyAcc.normal,
        branch_id: pcv.branch_id || 'branch-colombo',
        branch_name: pcv.branch_name || 'Main Flagship Store - Colombo 03',
        debit: 0,
        credit: amt,
        narration: `Petty Cash Disbursement — ${pcv.voucher_number}`,
        created_at: ts,
      })
    }

    for (const rep of getStoredImprestReplenishments()) {
      if (rep.status !== 'posted') continue
      const dt = (rep.replenishment_date || '').slice(0, 10)
      const ts = rep.created_at || `${dt}T12:00:00Z`
      const amt = Number(rep.amount || 0)
      if (amt <= 0) continue
      pushLine({
        id: `gl-rep-dr-${rep.id}`,
        entry_date: dt,
        entry_type: 'petty_cash',
        reference_type: 'imprest_replenishment',
        reference_id: rep.id,
        reference_number: rep.replenishment_number,
        account_id: pettyAcc.id,
        account_code: pettyAcc.code,
        account_name: pettyAcc.name,
        account_type: pettyAcc.type,
        normal_balance: pettyAcc.normal,
        branch_id: rep.branch_id || 'branch-colombo',
        branch_name: rep.branch_name || 'Main Flagship Store - Colombo 03',
        debit: amt,
        credit: 0,
        narration: `Imprest Float Replenishment — ${rep.replenishment_number}`,
        created_at: ts,
      })
      pushLine({
        id: `gl-rep-cr-${rep.id}`,
        entry_date: dt,
        entry_type: 'petty_cash',
        reference_type: 'imprest_replenishment',
        reference_id: rep.id,
        reference_number: rep.replenishment_number,
        account_id: bankAcc.id,
        account_code: bankAcc.code,
        account_name: bankAcc.name,
        account_type: bankAcc.type,
        normal_balance: bankAcc.normal,
        branch_id: rep.branch_id || 'branch-colombo',
        branch_name: rep.branch_name || 'Main Flagship Store - Colombo 03',
        debit: 0,
        credit: amt,
        narration: `Imprest Transfer from Bank — ${rep.replenishment_number}`,
        created_at: ts,
      })
    }
  } catch (err) {
    console.warn('Could not build GL lines from petty cash:', err)
  }

  // 6. Direct Income & Expenses (localStorage vouchers)
  try {
    const rawDirect = localStorage.getItem('bb_direct_income_expense_vouchers')
    if (rawDirect) {
      const parsed = JSON.parse(rawDirect)
      if (Array.isArray(parsed)) {
        parsed.forEach((v: {
          id?: string
          entry_date?: string
          date?: string
          amount?: number
          voucher_type?: string
          type?: string
          payment_method?: string
          voucher_number?: string
          branch_id?: string
          branch_name?: string
          description?: string
          category?: string
          created_at?: string
        }, idx: number) => {
          const dt = (v.entry_date || v.date || new Date().toISOString()).slice(0, 10)
          const amt = Number(v.amount || 0)
          if (amt <= 0) return
          const isInc = v.voucher_type === 'income' || v.type === 'income'
          const isBank = String(v.payment_method || '').includes('bank')
          const payAcc = isBank ? bankAcc : cashAcc
          const targetAcc = isInc ? incAcc : expAcc
          const ref = v.voucher_number || `VOUCH-${1000 + idx}`
          pushLine({
            id: `gl-ie-1-${v.id || idx}`,
            entry_date: dt,
            entry_type: isInc ? 'income' : 'expense',
            reference_type: 'voucher',
            reference_id: String(v.id || idx),
            reference_number: ref,
            account_id: isInc ? payAcc.id : targetAcc.id,
            account_code: isInc ? payAcc.code : targetAcc.code,
            account_name: isInc ? payAcc.name : targetAcc.name,
            account_type: isInc ? payAcc.type : targetAcc.type,
            normal_balance: isInc ? payAcc.normal : targetAcc.normal,
            branch_id: v.branch_id || 'branch-colombo',
            branch_name: v.branch_name || 'Main Flagship Store - Colombo 03',
            debit: amt,
            credit: 0,
            narration: v.description || v.category || ref,
            created_at: v.created_at || `${dt}T12:00:00Z`,
          })
          pushLine({
            id: `gl-ie-2-${v.id || idx}`,
            entry_date: dt,
            entry_type: isInc ? 'income' : 'expense',
            reference_type: 'voucher',
            reference_id: String(v.id || idx),
            reference_number: ref,
            account_id: isInc ? targetAcc.id : payAcc.id,
            account_code: isInc ? targetAcc.code : payAcc.code,
            account_name: isInc ? targetAcc.name : payAcc.name,
            account_type: isInc ? targetAcc.type : payAcc.type,
            normal_balance: isInc ? targetAcc.normal : payAcc.normal,
            branch_id: v.branch_id || 'branch-colombo',
            branch_name: v.branch_name || 'Main Flagship Store - Colombo 03',
            debit: 0,
            credit: amt,
            narration: v.description || v.category || ref,
            created_at: v.created_at || `${dt}T12:00:00Z`,
          })
        })
      }
    }
  } catch (err) {
    console.warn('Could not build GL lines from direct vouchers:', err)
  }

  return lines
}

export function saveStoredGlEntries(entries: StoredGlEntry[]): void {
  try {
    localStorage.setItem(GL_STORAGE_KEY, JSON.stringify(entries))
  } catch (err) {
    console.error('Failed to save GL entries:', err)
  }
}

// ── 1. Fetch Chart of Accounts for Ledger Selector ───────────────────────────
export async function fetchAccountsForLedger(): Promise<ChartOfAccount[]> {
  const localList = getStoredChartAccountsList()
  if (isBackendOffline()) {
    return localList as unknown as ChartOfAccount[]
  }

  try {
    const supabase = requireSupabase()
    const companyId = await currentCompanyId()

    const { data, error } = await supabase
      .from('chart_of_accounts')
      .select('id, company_id, account_code, account_name, account_type, normal_balance, is_control_account, is_active, created_at, updated_at')
      .eq('company_id', companyId)
      .eq('is_active', true)
      .order('account_code', { ascending: true })

    if (error) {
      console.error('Failed to fetch chart_of_accounts for general ledger:', error)
      throw error
    }

    return (data || []) as ChartOfAccount[]
  } catch (err) {
    console.error('fetchAccountsForLedger error:', err)
    throw err
  }
}

// ── 2. Fetch Core General Ledger Report ───────────────────────────────────────
export async function fetchGeneralLedgerReport(
  params: GeneralLedgerFilterParams
): Promise<GeneralLedgerReport> {
  const dateFrom = params.dateFrom || new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10)
  const dateTo = params.dateTo || new Date().toISOString().slice(0, 10)

  // Fetch accounts lookup
  const accounts = await fetchAccountsForLedger()
  const accountMap = new Map<string, ChartOfAccount>()
  accounts.forEach((a) => accountMap.set(a.id, a))

  const isSingleAccount = params.accountId && params.accountId !== 'all'
  const selectedAccount = isSingleAccount ? accountMap.get(params.accountId as string) : null

  // Offline / Demo fallback handling
  if (isBackendOffline()) {
    return computeReportFromStored(params, selectedAccount, accountMap, dateFrom, dateTo)
  }

  try {
    const supabase = requireSupabase()
    const companyId = await currentCompanyId()

    // Fetch branches lookup
    const { data: branchRows } = await supabase
      .from('branches')
      .select('id, name')
      .eq('company_id', companyId)
    const branchMap = new Map<string, string>()
    ;(branchRows || []).forEach((b: { id: string; name: string }) => branchMap.set(b.id, b.name))

    // 1. Calculate Opening Balance prior to dateFrom
    let openingBalance = 0
    if (isSingleAccount && selectedAccount) {
      let openingQuery = supabase
        .from('general_ledger_entries')
        .select('debit_amount, credit_amount')
        .eq('company_id', companyId)
        .eq('account_id', selectedAccount.id)
        .lt('entry_date', dateFrom)

      if (params.branchId && params.branchId !== 'all') {
        openingQuery = openingQuery.eq('branch_id', params.branchId)
      }

      const { data: openingData, error: openingErr } = await openingQuery
      if (!openingErr && openingData) {
        const typedOpening = openingData as unknown as Array<{ debit_amount?: number | null; credit_amount?: number | null }>
        const sumDebit = typedOpening.reduce((acc, row) => acc + (Number(row.debit_amount) || 0), 0)
        const sumCredit = typedOpening.reduce((acc, row) => acc + (Number(row.credit_amount) || 0), 0)
        openingBalance = selectedAccount.normal_balance === 'debit'
          ? sumDebit - sumCredit
          : sumCredit - sumDebit
      }
    }

    // 2. Fetch Period Transactions from general_ledger_entries
    let glQuery = supabase
      .from('general_ledger_entries')
      .select('*')
      .eq('company_id', companyId)
      .gte('entry_date', dateFrom)
      .lte('entry_date', dateTo)
      .order('entry_date', { ascending: true })
      .order('created_at', { ascending: true })

    if (isSingleAccount && params.accountId) {
      glQuery = glQuery.eq('account_id', params.accountId)
    }
    if (params.branchId && params.branchId !== 'all') {
      glQuery = glQuery.eq('branch_id', params.branchId)
    }
    if (params.entryType && params.entryType !== 'all') {
      glQuery = glQuery.eq('entry_type', params.entryType)
    }

    const { data: glEntries, error: glErr } = await glQuery
    if (glErr) {
      console.error('Failed to fetch general_ledger_entries:', glErr)
      throw glErr
    }

    // Build merged lines
    const mergedLines: GeneralLedgerLine[] = ((glEntries || []) as unknown as Array<{
      id: string
      entry_date: string
      entry_type: string
      reference_type: string
      reference_id: string
      reference_number?: string | null
      account_id: string
      branch_id: string
      debit_amount?: number | null
      credit_amount?: number | null
      narration?: string | null
      created_at: string
      created_by?: string | null
    }>).map((row) => {
      const acc = accountMap.get(row.account_id)
      return {
        id: row.id,
        entry_date: row.entry_date,
        entry_type: row.entry_type,
        reference_type: row.reference_type,
        reference_id: row.reference_id,
        reference_number: row.reference_number || 'GL-TX',
        account_id: row.account_id,
        account_code: acc?.account_code || '---',
        account_name: acc?.account_name || 'General Account',
        account_type: acc?.account_type || 'asset',
        normal_balance: acc?.normal_balance || 'debit',
        branch_id: row.branch_id,
        branch_name: branchMap.get(row.branch_id) || 'Main Flagship Store - Colombo 03',
        debit: Number(row.debit_amount) || 0,
        credit: Number(row.credit_amount) || 0,
        running_balance: 0,
        narration: row.narration || '',
        created_at: row.created_at,
      }
    })

    return finalizeReport(mergedLines, openingBalance, selectedAccount, dateFrom, dateTo, params.search)
  } catch (err) {
    console.error('fetchGeneralLedgerReport error:', err)
    throw err
  }
}

function computeReportFromStored(
  params: GeneralLedgerFilterParams,
  selectedAccount: ChartOfAccount | null | undefined,
  accountMap: Map<string, ChartOfAccount>,
  dateFrom: string,
  dateTo: string
): GeneralLedgerReport {
  const stored = buildLiveDoubleEntryGlLines(Array.from(accountMap.values()))

  // Opening balance calculation from stored entries prior to dateFrom
  let openingBalance = 0
  if (selectedAccount) {
    const priorEntries = stored.filter(
      (e) => (e.account_id === selectedAccount.id || e.account_code === selectedAccount.account_code) && e.entry_date < dateFrom
    )
    const priorDebits = priorEntries.reduce((s, e) => s + Number(e.debit || 0), 0)
    const priorCredits = priorEntries.reduce((s, e) => s + Number(e.credit || 0), 0)

    openingBalance = selectedAccount.normal_balance === 'debit'
      ? priorDebits - priorCredits
      : priorCredits - priorDebits
  }

  // Filter stored by account, branch, entry type, and date range
  const periodEntries = stored.filter((e) => {
    if (selectedAccount && e.account_id !== selectedAccount.id && e.account_code !== selectedAccount.account_code) {
      return false
    }
    if (params.branchId && params.branchId !== 'all' && e.branch_id !== params.branchId) {
      return false
    }
    if (params.entryType && params.entryType !== 'all' && e.entry_type !== params.entryType) {
      return false
    }
    return e.entry_date >= dateFrom && e.entry_date <= dateTo
  })

  const mergedLines: GeneralLedgerLine[] = periodEntries.map((row) => ({
    id: row.id,
    entry_date: row.entry_date,
    entry_type: row.entry_type,
    reference_type: row.reference_type,
    reference_id: row.reference_id,
    reference_number: row.reference_number,
    account_id: row.account_id,
    account_code: row.account_code,
    account_name: row.account_name,
    account_type: row.account_type,
    normal_balance: row.normal_balance,
    branch_id: row.branch_id,
    branch_name: row.branch_name,
    debit: Number(row.debit || 0),
    credit: Number(row.credit || 0),
    running_balance: 0,
    narration: row.narration,
    created_at: row.created_at,
  }))

  return finalizeReport(mergedLines, openingBalance, selectedAccount, dateFrom, dateTo, params.search)
}

function finalizeReport(
  lines: GeneralLedgerLine[],
  openingBalance: number,
  selectedAccount: ChartOfAccount | null | undefined,
  dateFrom: string,
  dateTo: string,
  search?: string
): GeneralLedgerReport {
  // Sort chronologically
  lines.sort((a, b) => {
    const d = a.entry_date.localeCompare(b.entry_date)
    if (d !== 0) return d
    return a.created_at.localeCompare(b.created_at)
  })

  // Filter by search text
  let filtered = lines
  if (search && search.trim()) {
    const q = search.toLowerCase().trim()
    filtered = lines.filter(
      (l) =>
        l.reference_number.toLowerCase().includes(q) ||
        l.narration.toLowerCase().includes(q) ||
        (l.account_code && l.account_code.toLowerCase().includes(q)) ||
        (l.account_name && l.account_name.toLowerCase().includes(q)) ||
        (l.branch_name && l.branch_name.toLowerCase().includes(q))
    )
  }

  let running = openingBalance
  let totalDebit = 0
  let totalCredit = 0

  const linesWithBalance = filtered.map((line) => {
    totalDebit += line.debit
    totalCredit += line.credit

    const isDebitNormal = line.normal_balance === 'debit'
    const delta = isDebitNormal ? line.debit - line.credit : line.credit - line.debit
    running += delta

    return {
      ...line,
      running_balance: running,
    }
  })

  const netMovement = selectedAccount?.normal_balance === 'credit'
    ? totalCredit - totalDebit
    : totalDebit - totalCredit

  const closingBalance = openingBalance + netMovement

  return {
    account_id: selectedAccount?.id || 'all',
    account_code: selectedAccount?.account_code || 'ALL',
    account_name: selectedAccount?.account_name || 'General Ledger (Consolidated All Accounts)',
    account_type: selectedAccount?.account_type || 'consolidated',
    normal_balance: selectedAccount?.normal_balance || 'debit',
    date_from: dateFrom,
    date_to: dateTo,
    opening_balance: openingBalance,
    total_debit: totalDebit,
    total_credit: totalCredit,
    net_movement: netMovement,
    closing_balance: closingBalance,
    lines: linesWithBalance,
  }
}

// ── 3. Fetch Overview Summary by Account ──────────────────────────────────────
export async function fetchLedgerSummaryByAccount(
  dateFrom: string,
  dateTo: string
): Promise<AccountLedgerSummaryItem[]> {
  const accounts = await fetchAccountsForLedger()
  const stored = buildLiveDoubleEntryGlLines(accounts)

  const accountStats: Record<string, {
    openingDebit: number
    openingCredit: number
    periodDebit: number
    periodCredit: number
    txCount: number
  }> = {}

  accounts.forEach((a) => {
    accountStats[a.id] = {
      openingDebit: 0,
      openingCredit: 0,
      periodDebit: 0,
      periodCredit: 0,
      txCount: 0,
    }
  })

  stored.forEach((row) => {
    // Match either by account_id or account_code
    const acc = accounts.find((a) => a.id === row.account_id || a.account_code === row.account_code)
    if (!acc) return

    const stat = accountStats[acc.id]
    if (!stat) return

    const debit = Number(row.debit) || 0
    const credit = Number(row.credit) || 0

    if (row.entry_date < dateFrom) {
      stat.openingDebit += debit
      stat.openingCredit += credit
    } else if (row.entry_date <= dateTo) {
      stat.periodDebit += debit
      stat.periodCredit += credit
      stat.txCount += 1
    }
  })

  return accounts.map((acc) => {
    const s = accountStats[acc.id] || {
      openingDebit: 0,
      openingCredit: 0,
      periodDebit: 0,
      periodCredit: 0,
      txCount: 0,
    }

    const isDebitNormal = acc.normal_balance === 'debit'
    const opening = isDebitNormal
      ? s.openingDebit - s.openingCredit
      : s.openingCredit - s.openingDebit

    const net = isDebitNormal
      ? s.periodDebit - s.periodCredit
      : s.periodCredit - s.periodDebit

    const closing = opening + net

    return {
      id: acc.id,
      account_code: acc.account_code || '',
      account_name: acc.account_name || '',
      account_type: acc.account_type,
      normal_balance: acc.normal_balance as 'debit' | 'credit',
      opening_balance: opening,
      total_debit: s.periodDebit,
      total_credit: s.periodCredit,
      net_movement: net,
      closing_balance: closing,
      transaction_count: s.txCount,
    }
  })
}

// ── 4. CSV Exporter ──────────────────────────────────────────────────────────
export function exportLedgerToCsv(report: GeneralLedgerReport): void {
  const headers = [
    'Date',
    'Reference #',
    'Entry Type',
    'Account Code',
    'Account Name',
    'Branch',
    'Narration / Description',
    'Debit (LKR)',
    'Credit (LKR)',
    'Running Balance (LKR)',
  ]

  const rows = report.lines.map((l) => [
    `"${l.entry_date}"`,
    `"${l.reference_number}"`,
    `"${l.entry_type}"`,
    `"${l.account_code || ''}"`,
    `"${l.account_name || ''}"`,
    `"${l.branch_name || ''}"`,
    `"${(l.narration || '').replace(/"/g, '""')}"`,
    l.debit.toFixed(2),
    l.credit.toFixed(2),
    l.running_balance.toFixed(2),
  ])

  const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.setAttribute('href', url)
  link.setAttribute(
    'download',
    `General_Ledger_${report.account_code}_${report.date_from}_to_${report.date_to}.csv`
  )
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
}
