/**
 * Cashier Role Access Policy (derived directly from NEW BABY BLOOM - CASHIER USER specification).
 *
 * Rules:
 * - Dashboard: Enabled (`dashboard.view`) — Cashier lands on `/dashboard` after shift check.
 * - Master Data: Remove Staff, Warehouse, Stock Location, Bank, Bank Branch, Bank Account,
 *   Chart of Accounts (`/chart-of-accounts`), Account Mapping, Number Sequences.
 *   Keep: Customers, Vendors, Products, Product Barcodes, Categories, Brands.
 * - Create New: Entire section removed.
 * - Invoice: Remove Sales Invoices & Billing Register,
 *   Process Sales Return, Sales Returns & Credit Notes Register, Customer Refunds.
 *   Keep: New Invoice, New Customer Order, Customer Orders, Shift & Cash Drawer.
 * - Inventory: Entire section removed (routes `/inventory/*`, `/purchases`, `/purchase-returns`).
 * - Finance: Keep exact 19 PDF modules (Customer Balances, Supplier Balances, Supplier Payments,
 *   Petty Cash & Imprest, General Ledger, Adjustment Notes, Cheque Administration,
 *   Customer Receivables & Receipts, Vendor Payables (AP), Direct Income & Expenses,
 *   Direct Expenses, Cash Book, Bank Book, Bank Reconciliation, Chart of Accounts,
 *   User Privilege Matrix, Staff Directory, Counter & Shift Admin, Security Audit Trail).
 * - Reports: Keep exact 5 PDF reports (Finance Reports, Accounting Reports, Inventory Reports,
 *   Profit & Loss Report, Audit Reports).
 * - Communication: Keep all SMS modules.
 * - Extras: Keep all Extras modules.
 */

const CASHIER_ALLOWED_MASTER_DATA_PATHS = new Set<string>([
  '/customers',
  '/vendors',
  '/products',
  '/product-barcodes',
  '/categories',
  '/brands',
])

const CASHIER_ALLOWED_INVOICE_PATHS = new Set<string>([
  '/sales/pos',
  '/sales/new-order',
  '/sales/orders',
  '/pos/shift',
])

const CASHIER_ALLOWED_FINANCE_PATHS = new Set<string>([
  '/customers/balances',
  '/suppliers/balances',
  '/supplier-payments',
  '/finance/petty-cash',
  '/finance/general-ledger',
  '/finance/adjustment-notes',
  '/banking/cheques',
  '/finance/receivables',
  '/finance/payables',
  '/finance/income',
  '/finance/expenses',
  '/finance/cash-book',
  '/finance/bank-book',
  '/finance/bank-reconciliation',
  '/finance/chart-of-accounts',
  '/admin/security',
  '/admin/staff',
  '/admin/counters',
  '/admin/audit-trail',
])

const CASHIER_ALLOWED_REPORT_TITLES = new Set<string>([
  'Finance Reports',
  'Accounting Reports',
  'Inventory Reports',
  'Profit & Loss Report',
  'Audit Reports',
])

const CASHIER_ALLOWED_EXTRAS_PATHS = new Set<string>([
  '/extras/price-check',
  '/extras/shortcut-keys',
  '/extras/barcode-labels',
  '/admin/audit-trail',
  '/extras/backup-and-restore',
  '/extras/system-settings',
])

const CASHIER_ALLOWED_COMMUNICATION_PREFIXES = ['/communication']

/**
 * Explicit route allowlist for `role === 'cashier'`.
 * Any protected app route not matching these allowed paths/prefixes is restricted.
 */
const CASHIER_ALLOWED_ROUTE_PATHS: readonly string[] = [
  // Dashboard
  '/dashboard',

  // Master Data (remaining after MASTER DATA - REMOVE)
  '/customers',
  '/vendors',
  '/products',
  '/product-details',
  '/product-barcodes',
  '/categories',
  '/brands',

  // Invoice (remaining + Shift & Cash Drawer)
  '/sales/pos',
  '/sales/new-create',
  '/sales/held',
  '/sales/new-order',
  '/sales/orders',
  '/sales/order-delivery',
  '/order-delivery',
  '/pos/shift',
  '/invoice/shift-and-cash-drawer',

  // Finance (19 modules from PDF)
  '/customers/balances',
  '/finance/customer-balances',
  '/suppliers/balances',
  '/finance/supplier-balances',
  '/supplier-payments',
  '/finance/petty-cash',
  '/finance/general-ledger',
  '/general-ledger',
  '/finance/adjustment-notes',
  '/adjustment-notes',
  '/finance/credit-and-debit-note',
  '/banking/cheques',
  '/finance/cheque-administration',
  '/finance/receivables',
  '/finance/payables',
  '/finance/income',
  '/finance/expenses',
  '/finance/cash-book',
  '/finance/bank-book',
  '/finance/bank-reconciliation',
  '/finance/chart-of-accounts',
  '/admin/security',
  '/admin/staff',
  '/admin/counters',
  '/admin/audit-trail',

  // Reports (5 reports from PDF)
  '/finance/reports',
  '/reports/inventory-reports',
  '/inventory/reports',
  '/inventory-reports',
  '/reports/profit-reports',
  '/reports/profit-loss',
  '/reports/audit-reports',
  '/audit/reports',
  '/audit-reports',

  // Communication
  '/communication',

  // Extras
  '/extras/price-check',
  '/extras/shortcut-keys',
  '/extras/barcode-labels',
  '/extras/activity-log',
  '/extras/security-audit-trail',
  '/extras/backup-and-restore',
  '/extras/system-settings',
]

export function isNavigationSectionVisibleForCashier(sectionTitle: string): boolean {
  switch (sectionTitle) {
    case 'Create New':
    case 'Inventory':
      return false
    case 'Dashboard':
    case 'Master Data':
    case 'Invoice':
    case 'Finance':
    case 'Reports':
    case 'Communication':
    case 'Extras':
    case 'Logout':
      return true
    default:
      return false
  }
}

export function isNavigationItemAllowedForCashier(
  sectionTitle: string,
  itemTitle: string,
  itemPath?: string
): boolean {
  if (!isNavigationSectionVisibleForCashier(sectionTitle)) {
    return false
  }
  const path = itemPath ?? ''

  switch (sectionTitle) {
    case 'Dashboard':
      return true
    case 'Master Data':
      return CASHIER_ALLOWED_MASTER_DATA_PATHS.has(path)
    case 'Invoice':
      return CASHIER_ALLOWED_INVOICE_PATHS.has(path)
    case 'Finance':
      return CASHIER_ALLOWED_FINANCE_PATHS.has(path)
    case 'Reports':
      return CASHIER_ALLOWED_REPORT_TITLES.has(itemTitle)
    case 'Communication':
      return CASHIER_ALLOWED_COMMUNICATION_PREFIXES.some((prefix) => path.startsWith(prefix))
    case 'Extras':
      return CASHIER_ALLOWED_EXTRAS_PATHS.has(path)
    case 'Logout':
      return true
    default:
      return false
  }
}

const CASHIER_EXPLICIT_BLOCKED_PATHS: readonly string[] = [
  '/customers/statement',
  '/customers/reports',
  '/suppliers/statement',
  '/suppliers/reports',
  '/vendors/reports',
  '/finance/journals',
  '/finance/journal-entry',
  '/finance/receive-payments',
]

export function isRouteAllowedForCashier(pathname: string): boolean {
  const normalized = pathname.toLowerCase().replace(/\/+$/, '') || '/'
  if (normalized === '/' || normalized === '/dashboard' || normalized === '/login') {
    return true
  }

  if (
    CASHIER_EXPLICIT_BLOCKED_PATHS.some(
      (blocked) => normalized === blocked || normalized.startsWith(`${blocked}/`)
    )
  ) {
    return false
  }

  return CASHIER_ALLOWED_ROUTE_PATHS.some(
    (allowed) => normalized === allowed || normalized.startsWith(`${allowed}/`)
  )
}
