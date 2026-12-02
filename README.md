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
├── supabase/               # Ordered PostgreSQL migrations & views (1..48)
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

Run the SQL scripts inside `supabase/` in numerical order (`1_extensions_and_enums.sql` through `48_fix_security_and_rls_grants.sql`) in your Supabase SQL Editor to provision tables, enums, permissions, RLS policies, financial/inventory views, and posting procedures.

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

---

## Financial & Inventory Accounting Conventions

- **Inventory Costing:** Inventory valuations and Profit & Loss COGS use purchase cost recorded in `stock_movements` rather than retail selling prices. Where historical stock movements do not exist prior to a selected reporting period, reports surface a valuation limitation notice rather than estimating figures.
- **Capital vs. Revenue:** Owner capital / initial business investment entries are excluded from Sales Revenue and Operating Profit calculations.
- **Offline / Fallback Support:** Reporting and ledger services transparently integrate live Supabase records when connected and fall back gracefully during local development.
