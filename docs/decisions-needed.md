# Decisions Needed

## 1. Petty Cash Imprest Limit Enforcement (Migration 59)
- **Context**: `src/services/pettyCashService.ts` computes an imprest float balance (`totalReplenished - totalPostedDisbursed`) and stores an `imprest_limit` (default `50000`) in `localStorage`, while `PettyCashPage.tsx` displays low-float warnings.
- **Current Implementation in Migration 59**: `post_petty_cash_voucher` checks the actual General Ledger balance of the resolved Petty Cash account (`1010` / fallback `1000`) and **rejects** posting if `voucher.amount > available_petty_cash_gl_balance` (preventing negative petty cash).
- **Decision Needed**: Should we also add a database-persisted `petty_cash_imprest_settings` table per company/branch to enforce a hard upper `imprest_limit` on `replenish_petty_cash` and `minimum_threshold` alerts, or is GL balance >= voucher amount sufficient?

## 2. Chart of Accounts Divergence (from Phase 6 / `docs/chart-of-accounts.md`)
- **Context**: `provision_first_company_owner` (Migration 12) seeds a 15-account COA (`1300 Bank`, `3000 Retained Earnings`, no `1010 Petty Cash` or `1050 Cheques`), whereas Migration 46 seeds `1010 Petty Cash`, `1020`/`1030` Banks, `1050 Cheques`, `3000 Owner's Capital`, `3100 Retained Earnings`.
- **Mitigation**: All new posting RPCs in Migrations 57–61 use `public.resolve_account(company_id, codes, name_patterns)` from Migration 56 instead of hardcoded codes.
- **Decision Needed**: Approve a future migration unifying `provision_first_company_owner` to seed the canonical Migration 46 COA + `account_mappings`.
