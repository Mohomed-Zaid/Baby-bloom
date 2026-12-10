# Baby Bloom Business Suite

Retail, wholesale, inventory, POS, and financial accounting web application built for **Baby Bloom** using React, TypeScript, Vite, Tailwind CSS, and Supabase.

---

## Tech Stack

- **Frontend:** React 19, TypeScript 6, Vite 8, React Router v7
- **Styling & Charts:** Tailwind CSS v4, Lucide Icons, Recharts
- **State & Forms:** Zustand, TanStack React Query, React Hook Form + Zod
- **Backend & Database:** Supabase (PostgreSQL, Row-Level Security, Views & Stored Procedures)
- **Exports & Reporting:** SheetJS (`xlsx`), `jsPDF` + `jspdf-autotable`, Print A4 stylesheets
- **Date & Timezone Handling:** `dayjs` (Sri Lanka / `Asia/Colombo`)

---

## Key Modules

- **Master Data:** Branches, Warehouses, Stock Locations, Categories, Brands, Products & Variants (with Barcode Generator), Customers, Vendors, Bank Accounts, Staff, Number Sequences.
- **Purchasing & Supplier Payables:** Purchase Entry, Purchase History, Purchase Returns, Vendor Payables, Supplier Accounts & Credit Settlement (Cash, Sri Lankan Cheque with 13-digit `XXXXXX-XXXX-XXX` validation & auto bank lookup, Bank Transfer, and Other methods).
- **Inventory Management:** Opening Stock, Current Stock Valuation (purchase cost), Stock Movements ledger (`stock_movements`), Stock Adjustments, Stock Transfers, In-Transit Transfers, Damaged Stock, Stock Write-Off.
- **Sales, POS & Customer Receivables:** POS Billing, POS Invoices, Sales Invoices, Customer Orders & Delivery, Sales Returns, Refunds, Counter Registers & Shifts, Price Check, Customer Balances & Receivables (with view-ledger drilldown and cheque/bank settlement).
- **Finance & Accounting:** Chart of Accounts, Journal Entries, General Ledger, Direct Income & Expense Entries, Cash & Bank Book, Banking & Reconciliation, Cheque Registry, Petty Cash & Imprest, Debit/Credit Adjustment Notes.
- **Reports & Analytics:**
  - **Profit & Loss Report** (`/reports/profit-reports`, `/reports/profit-loss`) — Database-connected Monthly & Annual Jan–Dec P&L statements, purchase-cost COGS valuation via `stock_movements`, COA expense classification, non-operating separation, Recharts analytics, and Excel/PDF/Print exports.
  - **Financial Reports** (Trial Balance, Day Book Audit, Profit & Loss, Expense Summary) & **Day Book Balance Report**.
  - **Sales, Purchase, Inventory, Customer, Supplier, Staff & Audit Reports** with Excel, CSV, PDF, and Print support.
- **Administration:** Role & Security Matrix, System Settings, Audit Trail, Backup & Restore, Shortcut Keys.

---

## Project Structure

```text
baby-bloom/
├── public/                 # Static assets
├── scripts/                # UI & ledger verification scripts
├── src/
│   ├── app/                # Router setup and root app wiring
│   ├── components/         # Shared UI, guards, modals, layout
│   ├── config/             # Navigation menu and permission keys
│   ├── lib/                # Supabase client, date/timezone helpers, bank lookups
│   ├── pages/              # Route page components
│   ├── services/           # Supabase queries, local fallbacks, report engines
│   ├── stores/             # Auth, branch, and client state stores
│   └── types/              # Domain TypeScript types & Zod schemas
├── supabase/               # Ordered PostgreSQL migrations & views (1..61) + SQL tests
├── .env.example            # Environment variable template
├── package.json
└── vite.config.ts
```

---

## Getting Started

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env.local` and fill in your Supabase project credentials:

```env
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your-publishable-or-anon-key
```

> **Note:** Never place a Supabase `service_role` or secret key in any `VITE_*` client variable.

### 3. Set Up the Supabase Database

Run the SQL scripts inside `supabase/` in numerical order (`1_extensions_and_enums.sql` through `61_bank_reconciliation.sql`) in your Supabase SQL Editor to provision tables, enums, permissions, RLS policies, financial/inventory views, and posting procedures (`54_seed_missing_permissions.sql` seeds missing finance/banking permissions; `55`–`56` integrate branch transfer stock & receipt access checks; `57`–`61` implement POS register sessions, customer orders, petty cash vouchers, income/expense entries, and bank reconciliation).

### 4. Start Development Server

```bash
npm run dev
```

---

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Vite development server |
| `npm run build` | Run TypeScript type-checking (`tsc -b`) and production bundle build (`vite build`) |
| `npm run lint` | Run ESLint across the repository |
| `npm run preview` | Preview the production build locally (`dist/`) |
| `npm run verify:ui` | Run UI verification script (`scripts/verify-ui.mjs`) |
| `npm run verify:ledger` | Run ledger cycle check (`scripts/verify-ledger-cycle.ts`) |
| `npm run verify:permissions` | Verify every permission key in `src/config/permissions.ts`, `adminService.ts`, and SQL `user_has_permission()` is seeded in `supabase/*.sql` |
| `npm run verify:schema` | Verify table, view, RPC, and column references in `src/` against `supabase/*.sql` |
| `npm run test:db` | Run migrations `1..61`, idempotency re-apply check (`55+`), and `supabase/tests/*_test_*.sql` against a throwaway Postgres 16 DB (`psql` or `USE_DOCKER=1` with `postgres:16`) |

### Running Database Integration Tests (`test:db`)

- **Local Postgres 16:** Ensure `createdb`, `dropdb`, and `psql` are in `PATH` (configured via `PGHOST`/`PGPORT`/`PGUSER`/`PGPASSWORD`) and run `npm run test:db`.
- **Docker `postgres:16`:** With Docker running, run `USE_DOCKER=1 npm run test:db` (or run `npm run test:db` when `psql` is absent and `docker` is in `PATH`).

---

## Branch Transfer Lifecycle (Migrations 55–56)

1. **Dispatch (`create_branch_transfer_shipment`):** Locks source `(location, variant)` stock, validates `available` quantity against company/product negative-stock policy, creates the `in_transit` shipment, and inserts active `stock_reservations` rows (`source_type = 'branch_transfer_shipment'`). `quantity_on_hand` stays unchanged while `available_quantity` decreases.
2. **Receipt (`confirm_branch_transfer_receipt`):** Releases reservations for matched items (or reduces reservation quantity to any shortfall), creates a `stock_transfer` document in `inventory_documents` for `received_quantity > 0`, and pushes it through `submit_inventory_document`, `approve_inventory_document`, and `post_stock_transfer` (moving stock from source to destination and linking `shipment.inventory_document_id`).
   - **Access Requirement:** Because receiving posts a `stock_transfer` document across both branches, the receiving user must have transact access to **both** the source and destination branches plus `inventory.create_transfer`, `inventory.submit`, `inventory.approve`, and `inventory.post` permissions (enforced with an explicit pre-check in Migration 56).
3. **Discrepancy Resolution (`resolve_branch_transfer_discrepancy`):** For `discrepancy_reported` shipments, either writes off the shortfall at the source location (`write_off` via `stock_write_off`) and releases the reservation, or marks it `return_to_source` and releases the reservation.
4. **Cancellation (`cancel_branch_transfer_shipment`):** Allowed only while `in_transit`; marks the shipment `cancelled` and releases all active reservations.
5. **Reporting (`public.v_in_transit_stock`):** Lists active `in_transit` quantities and unresolved shortfalls with cost-permission masking.

## Backend Modules Added in Migrations 57–61

- **POS Register Sessions (`57_pos_register_sessions.sql`):** `pos_register_sessions`, `pos_register_cash_movements`, `open_pos_session`, `record_shift_cash_transaction`, `close_pos_session` (plus automatic branch `number_sequences` seeding trigger).
- **Customer Orders (`58_customer_orders.sql`):** `customer_orders`, `customer_order_items`, `create_customer_order` (reserves stock), `dispatch_customer_order`, `deliver_customer_order` (releases reservation and posts via `post_sales_invoice`), `cancel_customer_order`, `get_customer_credit_status`, `get_customer_tier_price`.
- **Petty Cash Vouchers (`59_petty_cash_vouchers.sql`):** `petty_cash_vouchers` (`draft -> approved -> posted`), `create_petty_cash_voucher`, `approve_petty_cash_voucher`, `post_petty_cash_voucher` (validates available GL balance and posts balanced journals).
- **Income & Expense Entries (`60_income_expense.sql`):** `income_and_expense_entries`, `create_income_expense_entry`, `post_income_expense` (posts balanced `income_expense` journals).
- **Bank Reconciliation & Cash/Bank Ledger (`61_bank_reconciliation.sql`):** `bank_statements`, `bank_statement_lines`, `create_bank_statement`, `reconcile_bank_statement`, `get_cash_bank_ledger`.

---

## Financial & Inventory Accounting Conventions

- **Inventory Costing:** Inventory valuations and Profit & Loss COGS use purchase cost recorded in `stock_movements` rather than retail selling prices. Where historical stock movements do not exist prior to a selected reporting period, reports surface a valuation limitation notice rather than estimating figures.
- **Capital vs. Revenue:** Owner capital / initial business investment entries are excluded from Sales Revenue and Operating Profit calculations.
- **Offline / Fallback Support:** Reporting and ledger services transparently integrate live Supabase records when connected and fall back gracefully during local development.
