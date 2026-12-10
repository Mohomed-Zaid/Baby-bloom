# Chart of Accounts Divergence Report

> **Status**: Report only (no chart modifications applied).

## 1. The Two Charts

| Code | Migration 12 (`provision_first_company_owner`) | Migration 46 (`46_seed_data.sql` Demo Seed) |
| :--- | :--- | :--- |
| `1000` | Cash in Hand (`asset`) | Cash in Hand (`asset`) |
| `1010` | *(Missing)* | Petty Cash (`asset`) |
| `1020` | *(Missing)* | Commercial Bank A/C (`asset`, control) |
| `1030` | *(Missing)* | Hatton National Bank A/C (`asset`, control) |
| `1050` | *(Missing)* | Inward Cheques in Hand (`asset`) |
| `1100` | Accounts Receivable (`asset`, control) | Accounts Receivable (`asset`, control) |
| `1200` | Inventory (`asset`, control) | Inventory Asset (`asset`, control) |
| `1300` | Bank (`asset`, control) | *(Missing — `1020`/`1030` used instead)* |
| `2000` | Accounts Payable (`liability`, control) | Accounts Payable (`liability`, control) |
| `2050` | *(Missing)* | Post-Dated Cheques Payable (`liability`) |
| `2100` | Customer Advances (`liability`, control) | Customer Advances (`liability`, control) |
| `2200` | Supplier Advances (`asset`, control) | Supplier Advances (`asset`, control) |
| `3000` | Retained Earnings (`equity`, control) | Owner's Capital (`equity`) |
| `3100` | *(Missing)* | Retained Earnings (`equity`, control) |
| `4000` | Sales Revenue (`income`) | Retail Sales (`income`) |
| `4010` / `4020` | *(Missing)* | Wholesale Sales / Delivery Income (`income`) |
| `4100` | Sales Returns (`income`) | Sales Returns (`income`) |
| `4200` | Discounts Received (`income`) | Discounts Received (`income`) |
| `5000` | Cost of Goods Sold (`cost_of_sales`) | Cost of Goods Sold (`cost_of_sales`) |
| `5100` | Purchase Returns (`cost_of_sales`) | Purchase Returns (`cost_of_sales`) |
| `6000` | Expenses (`expense`) | Rent Expense (`expense`) |
| `6010`–`6030` | *(Missing)* | Staff Salaries / Electricity & Water / Card Machine Commission (`expense`) |
| `6100` | Discounts Allowed (`expense`) | Discounts Allowed (`expense`) |

---

## 2. Places That Depend on Specific Codes

1. **SQL Migration 45 (`supabase/45_phase9_dashboard_and_pos_extras.sql`)**:
   - `get_dashboard_summary` (lines 146, 158) queries `1000`, `1010`, `1020`, `1050` and matches `account_name ilike '%petty%'` or `account_code = '1010'`.
2. **SQL Migration 52 / 53 (`replenish_petty_cash`)**:
   - Looks up `1010` (or `account_name ilike '%petty%'`) and falls back to `1000` (Cash in Hand) if `1010` does not exist.
3. **Frontend Services via `src/lib/coaLookup.ts`**:
   - `src/services/bankingService.ts`: looks up `['1020', '1300']` (Bank), `['1030', '1050', '1010']` (Cheques in Hand), `['1100']` (AR), `['2100', '2000']` (AP).
   - `src/services/financeService.ts`: looks up `['1010', '1000']` (Cash), `['1020', '1300']` (Bank), `['1030', '1050']` (Cheques), `['1100']` (AR), `['2100', '2000']` (AP), plus `fetchCashAndBankAccounts()` checks `101*`, `102*`, `1000`, `1300`.
   - `src/services/adjustmentNotes.ts`: looks up `['1100']` (AR), `['2000']` (AP), `['4100']` (Sales Returns), `['5100']` (Purchase Returns).
   - `src/services/generalLedger.ts`: looks up `['1000', '1010']` (Cash), `['1015', '1010', '1000']` (Petty Cash), `['1020', '1025']` (Bank), `['1200', '1100']` (AR), `['1300', '1200']` (Inventory), `['2000']` (AP), `['4000']`, `['4100', '4000']`, `['6000', '6100']`.

---

## 3. What Breaks for a Company Provisioned via Migration 12

1. **Petty Cash Imprest Separation**: Migration 12 has no `1010` Petty Cash account. `replenish_petty_cash` falls back to `1000` (Cash in Hand), mixing petty cash imprest with main register cash — or fails if the caller passes `1000` as the source (`Petty cash account and source funding account cannot be the same account`). `get_dashboard_summary` reports `petty_cash_balance = 0`.
2. **Cheque Clearing & Dishonor Tracking**: Migration 12 has no `1050` (Inward Cheques in Hand) or `2050` (Post-Dated Cheques Payable). Local/fallback GL posting in `bankingService.ts` and `financeService.ts` falls back to `1010` or `1100`.
3. **Bank Code Mismatch (`1300` vs `1020`)**:
   - `generalLedger.ts` (`buildLiveDoubleEntryGlLines`) maps `bankAcc` using `['1020', '1025']` and `invAcc` using `['1300', '1200']`. On a Migration 12 company where `1300` is **Bank**, `invAcc` resolves `1300` (Bank!) as Inventory Asset, and `bankAcc` falls back to any `'asset'` (or synthetic `coa-1020`)!
   - `generalLedger.ts` also maps `arAcc` with `['1200', '1100']`, which resolves `1200` (Inventory) as Accounts Receivable on both charts!
4. **Equity Code Mismatch (`3000` vs `3100`)**: Migration 12 uses `3000` for `Retained Earnings`, while Migration 46 uses `3000` for `Owner's Capital` and `3100` for `Retained Earnings`.

---

## 4. Recommended Fix (Awaiting User Decision)

1. **Unify `provision_first_company_owner` (in a new migration)** to seed the canonical Migration 46 Chart of Accounts (`1000`, `1010`, `1020`, `1050`, `1100`, `1200`, `2000`, `2050`, `2100`, `2200`, `3000`, `3100`, `4000`, `4100`, `4200`, `5000`, `5100`, `6000`, `6100`) and `account_mappings` (`bank -> 1020`, `retained_earnings -> 3100`), OR add a `petty_cash` / `cheques_in_hand` key to `public.account_mappings` so SQL & frontend resolve accounts by `account_mappings.mapping_key` rather than hardcoded codes.
2. **Fix `generalLedger.ts` fallback code order** (`arAcc`: `['1100']`, `invAcc`: `['1200']`, `bankAcc`: `['1020', '1300']`) once approved.
