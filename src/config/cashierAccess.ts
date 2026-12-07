/**
 * Cashier Role Access Policy (derived directly from NEW BABY BLOOM - CASHIER USER specification).
 *
 * The PDF lists modules/items to REMOVE from Cashier (i.e. NOT given to Cashier);
 * all other modules/items in those sections ARE granted to Cashier:
 *
 * - Dashboard: Enabled (`dashboard.view`) — Cashier lands on `/dashboard` after shift check.
 * - Master Data:
 *   Removed (9): Staff, Warehouse, Stock Location, Bank, Bank Branch, Bank Account,
 *                Chart of Accounts (`/chart-of-accounts`), Account Mapping, Number Sequences.
 *   Allowed (6): Customers, Vendors, Products, Product Barcodes, Categories, Brands.
 * - Create New: Entire section removed.
 * - Invoice:
 *   Removed (4): Sales Invoices & Billing Register, Process Sales Return,
 *                Sales Returns & Credit Notes Register, Customer Refunds & Disbursements.
 *   Allowed (4): New Invoice, New Customer Order, Customer Orders,
 *                plus Shift & Cash Drawer (kept per explicit Cashier open/close shift workflow).
 * - Inventory: Entire section removed.
 * - Finance:
 *   Removed (19): Customer Balances, Supplier Balances, Supplier Payments, Petty Cash & Imprest,
 *                 General Ledger, Adjustment Notes, Cheque Administration,
 *                 Customer Receivables & Receipts, Vendor Payables (AP),
 *                 Direct Income & Expenses, Direct Expenses, Cash Book, Bank Book,
 *                 Bank Reconciliation, Chart of Accounts, User Privilege Matrix,
 *                 Staff Directory, Counter & Shift Admin, Security Audit Trail.
 *   Allowed (4): Customer Statement, Supplier Statement, Journal Entry, Receive Payment.
 * - Reports:
 *   Removed (5): Finance Reports, Accounting Reports, Inventory Reports,
 *                Profit & Loss Report, Audit Reports.
 *   Allowed (6): Day Book Balance Report, Sales Reports, Purchase Reports,
 *                Customer Reports, Supplier Reports, Staff Reports.
 * - Communication: Entire section removed.
 * - Extras: Entire section removed.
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
  '/customers/statement',
  '/suppliers/statement',
  '/finance/journals',
  '/finance/receive-payments',
])

const CASHIER_ALLOWED_REPORT_TITLES = new Set<string>([
  'Day Book Balance Report',
  'Sales Reports',
  'Purchase Reports',
  'Customer Reports',
  'Supplier Reports',
  'Staff Reports',
])

/**
 * Explicit route allowlist for `role === 'cashier'`.
 * Any protected app route not matching these allowed paths/prefixes is restricted.
 */
const CASHIER_ALLOWED_ROUTE_PATHS: readonly string[] = [
  // Dashboard
  '/dashboard',

  // Master Data (6 remaining after MASTER DATA - REMOVE)
  '/customers',
  '/vendors',
  '/products',
  '/product-details',
  '/product-barcodes',
  '/categories',
  '/brands',

  // Invoice (remaining + Shift & Cash Drawer for shift close workflow)
  '/sales/pos',
  '/sales/new-create',
  '/sales/held',
  '/sales/new-order',
  '/sales/orders',
  '/sales/order-delivery',
  '/order-delivery',
  '/pos/shift',
  '/invoice/shift-and-cash-drawer',

  // Finance (4 remaining after FINANCE removals)
  '/customers/statement',
  '/suppliers/statement',
  '/finance/supplier-statement',
  '/finance/journals',
  '/finance/journal-entry',
  '/finance/receive-payments',
  '/receive-payments',

  // Reports (6 remaining after REPORT removals)
  '/reports/day-book-balance',
  '/finance/day-book-balance',
  '/day-book-balance',
  '/reports/sales-reports',
  '/reports/sales',
  '/sales/reports',
  '/sales-reports',
  '/reports/purchase-reports',
  '/reports/purchases',
  '/purchases/reports',
  '/purchase-reports',
  '/reports/customer-reports',
  '/reports/customers',
  '/customers/reports',
  '/customer-reports',
  '/reports/supplier-reports',
  '/reports/suppliers',
  '/suppliers/reports',
  '/vendors/reports',
  '/supplier-reports',
  '/reports/staff-reports',
  '/reports/staff',
  '/staff/reports',
  '/staff-reports',
]

export function isNavigationSectionVisibleForCashier(sectionTitle: string): boolean {
  switch (sectionTitle) {
    case 'Create New':
    case 'Inventory':
    case 'Communication':
    case 'Extras':
      return false
    case 'Dashboard':
    case 'Master Data':
    case 'Invoice':
    case 'Finance':
    case 'Reports':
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
    case 'Logout':
      return true
    default:
      return false
  }
}

const CASHIER_EXPLICIT_BLOCKED_PATHS: readonly string[] = [
  // Blocked sub-paths under allowed prefixes (`/customers`, `/suppliers`, etc.)
  '/customers/balances',
  '/customers/receivables',
  '/customers/receipts',
  '/customers/payment-receipts',
  '/suppliers/balances',
  '/suppliers/payables',

  // Removed Finance modules
  '/finance/customer-balances',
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
  '/finance/customer-receivables',
  '/finance/payment-receipts',
  '/finance/payables',
  '/finance/vendor-payables',
  '/finance/supplier-payables',
  '/finance/income',
  '/finance/expenses',
  '/finance/direct-income-expenses',
  '/finance/direct-income',
  '/finance/direct-expenses',
  '/finance/cash-book',
  '/finance/bank-book',
  '/finance/bank-reconciliation',
  '/finance/chart-of-accounts',
  '/admin/security',
  '/admin/staff',
  '/admin/counters',
  '/admin/audit-trail',

  // Removed Reports
  '/finance/reports',
  '/reports/finance-reports',
  '/reports/accounting-reports',
  '/reports/inventory-reports',
  '/reports/inventory',
  '/inventory/reports',
  '/inventory-reports',
  '/reports/profit-reports',
  '/reports/profit-loss',
  '/reports/audit-reports',
  '/reports/audit',
  '/audit/reports',
  '/audit-reports',

  // Removed sections
  '/communication',
  '/extras',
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
