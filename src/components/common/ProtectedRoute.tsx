import { type ReactNode } from 'react'
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { ShieldAlert } from 'lucide-react'
import { branding } from '../../config/branding'
import { isRouteAllowedForCashier } from '../../config/cashierAccess'
import { moduleRoutes, navigation } from '../../config/navigation'
import { permissions } from '../../config/permissions'
import { useAuthStore } from '../../stores/authStore'

interface ProtectedRouteProps {
  children?: ReactNode
}

const ROUTE_PERMISSION_RULES: ReadonlyArray<readonly [string, string]> = [
  // Sales, POS, Shifts & Customer Billing
  ['/sales/new-create', permissions.salesCreate],
  ['/sales/held', permissions.salesCreate],
  ['/sales/pos', permissions.salesCreate],
  ['/sales/invoices', permissions.salesView],
  ['/sales/new-return', permissions.salesReturnsCreate],
  ['/sales/returns', permissions.salesReturnsView],
  ['/sales/refunds', permissions.salesReturnsView],
  ['/invoice/refunds', permissions.salesReturnsView],
  ['/sales/new-order', permissions.ordersCreate],
  ['/sales/orders', permissions.ordersView],
  ['/sales/order-delivery', permissions.ordersView],
  ['/order-delivery', permissions.ordersView],
  ['/inventory/customer-orders', permissions.ordersView],
  ['/inventory/order-delivery', permissions.ordersView],
  ['/pos/shift', permissions.shiftsView],
  ['/invoice/shift-and-cash-drawer', permissions.shiftsView],
  ['/customers/balances', permissions.customerStatementsView],
  ['/customers/statement', permissions.customerStatementsView],
  ['/finance/customer-balances', permissions.customerStatementsView],
  ['/customers', permissions.customersView],
  ['/finance/receivables', permissions.receivablesView],
  ['/finance/receive-payments', permissions.receivablesReceive],

  // Products & Read-Only Stock Lookup
  ['/products', permissions.productsView],
  ['/product-details', permissions.productsView],
  ['/product-barcodes', permissions.productsView],
  ['/categories', permissions.productsView],
  ['/brands', permissions.productsView],
  ['/extras/price-check', permissions.productsView],
  ['/extras/barcode-labels', permissions.productsView],
  ['/inventory/generate-barcode', permissions.productsView],
  ['/inventory/products', permissions.productsView],
  ['/inventory/product-details', permissions.productsView],
  ['/inventory/current-stock', permissions.inventoryView],
  ['/current-stock', permissions.inventoryView],
  ['/inventory/low-stock', permissions.inventoryView],
  ['/inventory/stock-movement', permissions.inventoryView],

  // Restricted Inventory Operations
  ['/inventory/opening-stock', permissions.inventoryOpening],
  ['/opening-stock', permissions.inventoryOpening],
  ['/inventory/stock-transfer', permissions.inventoryTransfer],
  ['/stock-transfer', permissions.inventoryTransfer],
  ['/inter-location-movement', permissions.inventoryTransfer],
  ['/inventory/transfers', permissions.transfersReceive],
  ['/in-transit', permissions.transfersReceive],
  ['/inventory/stock-adjustment', permissions.inventoryAdjustment],
  ['/stock-adjustment', permissions.inventoryAdjustment],
  ['/count-reconciliation', permissions.inventoryAdjustment],
  ['/inventory/damaged', permissions.inventoryDamage],
  ['/damaged-stock', permissions.inventoryDamage],
  ['/defective-stock', permissions.inventoryDamage],
  ['/inventory/stock-write-off', permissions.inventoryWriteOff],
  ['/inventory/stock-writeoff', permissions.inventoryWriteOff],
  ['/stock-write-off', permissions.inventoryWriteOff],
  ['/inventory/write-off', permissions.inventoryWriteOff],
  ['/inventory/valuation', permissions.inventoryViewCost],
  ['/warehouses', permissions.inventoryManage],
  ['/stock-locations', permissions.inventoryManage],
  ['/stock-location-details', permissions.inventoryManage],
  ['/inventory/stock-location', permissions.inventoryManage],

  // Purchasing & Suppliers
  ['/purchases', permissions.purchasesView],
  ['/purchase-returns', permissions.purchaseReturnsView],
  ['/vendors', permissions.vendorsView],
  ['/suppliers', permissions.vendorStatementsView],
  ['/supplier-payments', permissions.supplierPaymentsCreate],

  // Finance, Accounting & Reports
  ['/finance/petty-cash', permissions.pettyCashView],
  ['/finance/payables', permissions.payablesView],
  ['/finance/supplier-balances', permissions.vendorStatementsView],
  ['/finance/supplier-statement', permissions.vendorStatementsView],
  ['/finance/income', permissions.incomeExpenseView],
  ['/finance/expenses', permissions.incomeExpenseView],
  ['/finance/cash-book', permissions.cashBankBookView],
  ['/finance/bank-book', permissions.cashBankBookView],
  ['/finance/bank-reconciliation', permissions.bankReconView],
  ['/finance/reports', permissions.reportsView],
  ['/finance/day-book-balance', permissions.reportsView],
  ['/reports', permissions.reportsView],
  ['/sales/reports', permissions.reportsView],
  ['/sales-reports', permissions.reportsView],
  ['/purchases/reports', permissions.reportsView],
  ['/purchase-reports', permissions.reportsView],
  ['/inventory/reports', permissions.reportsView],
  ['/inventory-reports', permissions.reportsView],
  ['/customers/reports', permissions.reportsView],
  ['/customer-reports', permissions.reportsView],
  ['/suppliers/reports', permissions.reportsView],
  ['/vendors/reports', permissions.reportsView],
  ['/supplier-reports', permissions.reportsView],
  ['/staff/reports', permissions.reportsView],
  ['/staff-reports', permissions.reportsView],
  ['/audit/reports', permissions.reportsView],
  ['/audit-reports', permissions.reportsView],
  ['/finance/general-ledger', permissions.accountingView],
  ['/general-ledger', permissions.accountingView],
  ['/finance/journals', permissions.accountingView],
  ['/finance/journal-entry', permissions.accountingView],
  ['/finance/adjustment-notes', permissions.accountingView],
  ['/adjustment-notes', permissions.accountingView],
  ['/finance/credit-and-debit-note', permissions.accountingView],
  ['/finance/chart-of-accounts', permissions.accountingView],
  ['/chart-of-accounts', permissions.accountingView],
  ['/account-mappings', permissions.accountingView],
  ['/banking', permissions.bankingView],
  ['/banks', permissions.bankingView],
  ['/bank-branches', permissions.bankingView],
  ['/bank-accounts', permissions.bankingView],
  ['/finance/cheque-administration', permissions.bankingView],

  // Audit, Administration, System Settings & Communications
  ['/admin/audit-trail', permissions.auditView],
  ['/extras/activity-log', permissions.auditView],
  ['/extras/security-audit-trail', permissions.auditView],
  ['/admin', permissions.settingsManage],
  ['/staff', permissions.staffManage],
  ['/number-sequences', permissions.settingsView],
  ['/extras/backup-and-restore', permissions.settingsManage],
  ['/extras/system-settings', permissions.settingsManage],
  ['/extras/shortcut-keys', permissions.settingsManage],
  ['/extras/price-change', permissions.settingsManage],
  ['/create', permissions.settingsManage],
  ['/communication', permissions.communicationManage],
]

const SORTED_MODULE_ROUTES = [...moduleRoutes].sort((a, b) => b.path.length - a.path.length)
const SORTED_EXPLICIT_RULES = [...ROUTE_PERMISSION_RULES].sort((a, b) => b[0].length - a[0].length)

function getRequiredPermissionForPath(pathname: string): string | null {
  const normalized = pathname.toLowerCase()

  for (const [prefix, perm] of SORTED_EXPLICIT_RULES) {
    if (normalized === prefix || normalized.startsWith(`${prefix}/`) || normalized.startsWith(`${prefix}-`)) {
      return perm
    }
  }

  for (const item of navigation) {
    if (item.path && item.permission) {
      const p = item.path.toLowerCase()
      if (normalized === p || normalized.startsWith(`${p}/`)) {
        return item.permission
      }
    }
  }

  for (const route of SORTED_MODULE_ROUTES) {
    if (route.permission) {
      const p = route.path.toLowerCase()
      if (normalized === p || normalized.startsWith(`${p}/`)) {
        return route.permission
      }
    }
  }

  return null
}

export function ProtectedRoute({ children }: ProtectedRouteProps) {
  const isInitialized = useAuthStore((state) => state.isInitialized)
  const user = useAuthStore((state) => state.user)
  const location = useLocation()
  const navigate = useNavigate()

  if (!isInitialized) {
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: '100vh',
          backgroundColor: '#0d1512',
          color: '#e6f3ed',
          gap: '16px',
        }}
      >
        <img
          src={branding.logoPath}
          alt={branding.name}
          style={{ width: '56px', height: '56px', borderRadius: '12px' }}
        />
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <div
            style={{
              width: '18px',
              height: '18px',
              border: '2px solid rgba(16, 185, 129, 0.2)',
              borderTopColor: '#10b981',
              borderRadius: '50%',
              animation: 'spin 0.8s linear infinite',
            }}
          />
          <span style={{ fontSize: '14px', color: '#9abfad' }}>Verifying authentication...</span>
        </div>
      </div>
    )
  }

  if (!user) {
    // Guest or unauthenticated users cannot access protected routes
    return <Navigate to="/login" state={{ from: location }} replace />
  }

  const isPrivilegedAdmin =
    user.email?.toLowerCase() === 'admin@babybloom.lk' || user.role === 'admin'

  if (!isPrivilegedAdmin) {
    const userPerms = user.permissions || []

    if (
      (location.pathname === '/' || location.pathname === '/dashboard') &&
      !userPerms.includes(permissions.dashboardView)
    ) {
      return <Navigate to="/sales/pos" replace />
    }

    const isBlockedByCashierRole =
      user.role === 'cashier' && !isRouteAllowedForCashier(location.pathname)
    const requiredPermission = getRequiredPermissionForPath(location.pathname)
    if (isBlockedByCashierRole || (requiredPermission && !userPerms.includes(requiredPermission))) {
      const landingRoute = userPerms.includes(permissions.dashboardView) ? '/dashboard' : '/sales/pos'
      const restrictionDetail = isBlockedByCashierRole
        ? 'cashier role restriction'
        : requiredPermission || 'restricted module'
      return (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: '70vh',
            padding: '24px',
          }}
        >
          <div
            style={{
              maxWidth: '460px',
              width: '100%',
              padding: '28px',
              borderRadius: '16px',
              border: '1px solid rgba(239, 68, 68, 0.28)',
              background: 'rgba(20, 29, 25, 0.94)',
              color: '#e6f3ed',
              textAlign: 'center',
              boxShadow: '0 16px 40px rgba(0, 0, 0, 0.35)',
            }}
          >
            <div
              style={{
                width: '52px',
                height: '52px',
                borderRadius: '14px',
                background: 'rgba(239, 68, 68, 0.14)',
                color: '#f87171',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: '16px',
              }}
            >
              <ShieldAlert size={26} />
            </div>
            <h2 style={{ margin: '0 0 8px', fontSize: '20px', fontWeight: 700 }}>Access Restricted</h2>
            <p style={{ margin: '0 0 14px', fontSize: '14px', color: '#9abfad', lineHeight: 1.5 }}>
              Signed in as <strong>{user.email}</strong> ({user.role === 'cashier' ? 'Cashier' : user.role || 'Staff'}).
              Your account does not have permission to access <code>{location.pathname}</code>.
            </p>
            <p style={{ margin: '0 0 20px', fontSize: '12px', color: '#7fa893' }}>
              Required privilege: <code>{restrictionDetail}</code>
            </p>
            <button
              type="button"
              onClick={() => navigate(landingRoute, { replace: true })}
              style={{
                padding: '10px 18px',
                borderRadius: '10px',
                border: 'none',
                background: '#10b981',
                color: '#062118',
                fontWeight: 700,
                fontSize: '14px',
                cursor: 'pointer',
              }}
            >
              {landingRoute === '/sales/pos' ? 'Go to POS Terminal' : 'Go to Dashboard'}
            </button>
          </div>
        </div>
      )
    }
  }

  return <>{children ?? <Outlet />}</>
}
