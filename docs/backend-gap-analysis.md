# Backend Gap Analysis & Data Migration Notes

This document maps every frontend-referenced table and RPC previously missing from `supabase/*.sql` against existing database objects by **purpose**, records the architectural decision (`(a) point frontend to existing object` vs `(b) create new object`), defines the exact data contract, and lists browser `localStorage` keys that previously held unshared local data.

---

## 1. Gap Analysis & Decisions

### A. POS Register Sessions (`shiftService.ts`)
- **Missing Objects**: `pos_register_sessions`, `pos_register_cash_movements`, `open_pos_session`, `record_shift_cash_transaction`, `close_pos_session`
- **Existing Equivalent**: `public.pos_registers`, `public.pos_shifts` (Migration 38), `public.close_pos_shift` (Migration 43).
- **Differences**:
  - `pos_shifts` is register-based (`register_id`, `opening_balance`, `closing_balance_expected`, `closing_balance_actual`, `cash_sales`, `card_sales`, `cheque_sales`) and is used by `adminService.ts`.
  - `shiftService.ts` / `PosShiftPage.tsx` expect `terminal_name`, `opening_cash_float`, `closing_cash_counted`, `expected_cash_balance`, `cash_difference`, `closing_type`, `closed_by`, breakdown totals (`total_sales_credit`, `total_customer_payments_cash`, `total_expenses_cash`, `total_refunds_cash`, `total_cash_deposits`, `total_cash_in`, `total_cash_out`), and a cash drawer movement table (`pos_register_cash_movements`) with idempotent `reference_type`/`reference_id` deduplication plus a `ZReportData` return payload from `close_pos_session`.
- **Decision**: **(b) Create `public.pos_register_sessions`, `public.pos_register_cash_movements`, and the 3 RPCs (`open_pos_session`, `record_shift_cash_transaction`, `close_pos_session`) in Migration 57.**
  - Keeps `pos_shifts` intact for `adminService.ts`, enforces one open session per `(company_id, branch_id, terminal_name)`, prevents direct client writes via RLS/revokes, and posts balanced `journal_entries` when cash-drawer movements affect accounts (e.g. `drop_to_safe`/`deposit`, `cash_in`, `cash_out`, `expense`).

### B. Customer Orders (`orderService.ts`)
- **Missing Objects**: `customer_orders`, `customer_order_items`, `create_customer_order`, `dispatch_customer_order`, `deliver_customer_order`, `cancel_customer_order`, `get_customer_credit_status`, `get_customer_tier_price`
- **Existing Equivalents**: `public.sales_invoices` / `public.sales_invoice_items` (Migration 30), `public.post_sales_invoice` (Migration 33), `public.stock_reservations` (Migration 15), `public.customer_balance` view (Migration 32), `public.product_variants` (`retail_price`, `wholesale_price`, `special_price`), `public.sequence_type` (`'sales_order'`).
- **Decision**: **(b) Create `public.customer_orders` and `public.customer_order_items` + the 6 RPCs in Migration 58**, reusing existing `stock_reservations` (`source_type = 'customer_order'`) and `sales_invoices` / `post_sales_invoice` on delivery:
  - `create_customer_order(p_order jsonb)`: uses `next_document_number(..., 'sales_order')`, validates branch/warehouse/location/customer/variants, reserves stock in `stock_reservations` (`source_type = 'customer_order'`).
  - `dispatch_customer_order(p_order_id uuid, p_tracking_data jsonb)`: transitions `pending`/`confirmed`/`processing` -> `dispatched`, records courier/tracking.
  - `deliver_customer_order(p_order_id uuid, p_payment_data jsonb)`: releases `customer_order` stock reservations, creates and posts a `sales_invoices` record using `post_sales_invoice`, and sets `order_status = 'delivered'` and `sales_invoice_id`.
  - `cancel_customer_order(p_order_id uuid, p_reason text)`: releases active `stock_reservations` and sets `order_status = 'cancelled'`.
  - `get_customer_credit_status(p_customer_id uuid)` and `get_customer_tier_price(p_customer_id uuid, p_product_variant_id uuid)` query real `customers`, `customer_balance`, `customer_orders`, and `product_variants`.

### C. Petty Cash Vouchers (`pettyCashService.ts`)
- **Missing Objects**: `petty_cash_vouchers`, `post_petty_cash_voucher` (plus `create_petty_cash_voucher`, `approve_petty_cash_voucher` for RPC-only writes).
- **Existing Equivalents**: `public.replenish_petty_cash` (Migrations 52/53) handles imprest funding; `public.journal_entries` stores journals, but no voucher table exists for petty cash disbursements (`draft -> approved -> posted`).
- **Decision**: **(b) Create `public.petty_cash_vouchers`, `create_petty_cash_voucher`, `approve_petty_cash_voucher`, and `post_petty_cash_voucher` in Migration 59.**
  - Uses `next_document_number` with `'petty_cash'` (`ALTER TYPE public.sequence_type ADD VALUE IF NOT EXISTS 'petty_cash'`).
  - `post_petty_cash_voucher` resolves the petty cash account via `public.resolve_account(v_company_id, array['1010', '1000'], array['%petty cash%', '%cash in hand%'])`, verifies available petty cash GL balance >= voucher amount, and posts balanced `journal_entries` (`Dr expense_account_id / Cr petty_cash_account_id`, `reference_type = 'petty_cash'`).

### D. Income & Expense Entries (`financeService.ts`)
- **Missing Objects**: `income_and_expense_entries`, `post_income_expense` (plus `create_and_post_income_expense` / `create_income_expense_entry`).
- **Existing Equivalents**: `public.journal_entries` & `public.v_expense_summary` (Migration 42), `public.post_journal_entry` (Migration 43). No dedicated subledger table exists for direct income/expense vouchers.
- **Decision**: **(b) Create `public.income_and_expense_entries`, `create_income_expense_entry`, and `post_income_expense(p_entry_id uuid)` in Migration 60.**
  - Uses `next_document_number` with `'income_expense'`, posts balanced `journal_entries` (`reference_type = 'income_expense'`) for `income` (`Dr paid_through / Cr category`) and `expense` (`Dr category / Cr paid_through`).

### E. Bank Reconciliation & Cash/Bank Ledger (`financeService.ts`)
- **Missing Objects**: `bank_statements`, `bank_statement_lines`, `reconcile_bank_statement`, `get_cash_bank_ledger`
- **Existing Equivalents**: `public.bank_accounts` (`ledger_account_id`), `public.v_day_book` (Migration 42), `public.general_ledger_entries` (Migrations 52/53). No statement reconciliation tables or running-balance RPC exist.
- **Decision**: **(b) Create `public.bank_statements`, `public.bank_statement_lines`, `create_bank_statement`, `reconcile_bank_statement`, and `get_cash_bank_ledger` in Migration 61.**
  - `get_cash_bank_ledger` computes opening balance prior to `p_date_from`, returns posted `general_ledger_entries` for `p_account_id` (or `bank_accounts.ledger_account_id`) with running balance, inflows, outflows, and closing balance.
  - `reconcile_bank_statement` marks matched `journal_entry_lines` / `bank_statement_lines`, calculates `cleared_balance` and `variance`, updates `bank_statements.status = 'reconciled'`, and writes an `audit_logs` entry.

---

## 2. Browser `localStorage` Keys Previously Used

> **Operational Notice:** Any records previously created while these modules fell back to browser `localStorage` exist **only** in the individual user's browser and are not shared across devices or included in server reports. Export or re-enter any historical local records manually when switching to live Supabase persistence.

| Module | `localStorage` Key(s) | Guarded Behavior After Migration |
| :--- | :--- | :--- |
| POS Register Sessions (`shiftService.ts`) | `bb_pos_register_sessions`, `bb_pos_register_movements`, `bb_pos_shifts` | Demo fallback ONLY when `isBackendOffline()` is `true`; online errors surface to UI |
| Customer Orders (`orderService.ts`) | `bb_customer_orders_v1`, `bb_custom_order_customers_v1` | Demo fallback ONLY when `isBackendOffline()` is `true`; online errors surface to UI |
| Petty Cash (`pettyCashService.ts`) | `bb_petty_cash_vouchers_v2`, `bb_imprest_replenishments_v2`, `bb_imprest_settings_v2`, `bb_petty_cash_counts_v2` | Demo fallback ONLY when `isBackendOffline()` is `true`; online errors surface to UI |
| Income & Expense (`financeService.ts`) | `bb_income_expense_entries_v1` | Demo fallback ONLY when `isBackendOffline()` is `true`; online errors surface to UI |
| Bank Reconciliation (`financeService.ts`) | `bb_bank_statements`, `bb_bank_reconciled_<statementId>` | Demo fallback ONLY when `isBackendOffline()` is `true`; online errors surface to UI |
