# Remaining ESLint Errors (Deferred)

ESLint errors were reduced from **672** down to **57** (target: `< 100`), with **0 errors** in all 8 heaviest files:
- `src/services/sales.ts`
- `src/services/financeService.ts`
- `src/pages/PosShiftPage.tsx`
- `src/services/purchasing.ts`
- `src/services/adjustmentNotes.ts`
- `src/services/inventory.ts`
- `src/pages/CustomerBalancesPage.tsx`
- `src/pages/PurchaseEntryPage.tsx`

The remaining 57 errors are non-blocking lint items (unused icon/type imports, `localStorage` fallback `catch {}` blocks, synchronous `setState` in initialization `useEffect`s, and minor `any` casts in secondary pages/services):

| File:Line | Rule | Reason |
|---|---|---|
| `src/components/common/BarcodeScannerModal.tsx:267` | `react-hooks/set-state-in-effect` | Scanner reset `setState` inside `useEffect` |
| `src/pages/BankReconciliationPage.tsx:24` | `@typescript-eslint/no-unused-vars` | Unused `ShieldCheck` icon import |
| `src/pages/BankReconciliationPage.tsx:38` | `@typescript-eslint/no-unused-vars` | Unused `GeneralLedgerEntry` type import |
| `src/pages/BankReconciliationPage.tsx:835` | `@typescript-eslint/no-explicit-any` | Event/row `as any` cast in reconciliation UI |
| `src/pages/BankingPage.tsx:95` | `react-hooks/set-state-in-effect` | Initial branch/tab `setState` inside `useEffect` |
| `src/pages/CashBankBookPage.tsx:19` | `@typescript-eslint/no-unused-vars` | Unused `AlertCircle` icon import |
| `src/pages/CashBankBookPage.tsx:107` | `react-hooks/set-state-in-effect` | Initial account/filter `setState` inside `useEffect` |
| `src/pages/CashBankBookPage.tsx:186` | `@typescript-eslint/no-explicit-any` | Entry/row `as any` cast in cash book UI |
| `src/pages/ChartOfAccountsPage.tsx:196` | `@typescript-eslint/no-unused-vars` | Unused `_toggleStatusMutation` mutation hook |
| `src/pages/ChartOfAccountsPage.tsx:206` | `@typescript-eslint/no-unused-vars` | Unused `_deleteAccountMutation` mutation hook |
| `src/pages/CustomerOrdersPage.tsx:33` | `@typescript-eslint/no-unused-vars` | Unused `UserPlus` icon import |
| `src/pages/CustomerOrdersPage.tsx:86` | `react-hooks/set-state-in-effect` | Sync `setState` inside `useEffect` |
| `src/pages/CustomerOrdersPage.tsx:313` | `react-hooks/purity` | Impure `Date.now()` / date call during render |
| `src/pages/CustomerReceivablesPage.tsx:22` | `@typescript-eslint/no-unused-vars` | Unused `Landmark` icon import |
| `src/pages/CustomerReceivablesPage.tsx:28` | `@typescript-eslint/no-unused-vars` | Unused `FileText` icon import |
| `src/pages/DirectIncomeExpensePage.tsx:25` | `@typescript-eslint/no-unused-vars` | Unused `Layers` icon import |
| `src/pages/InTransitTransfersPage.tsx:152` | `react-hooks/set-state-in-effect` | Initial branch `setState` inside `useEffect` |
| `src/pages/InTransitTransfersPage.tsx:160` | `react-hooks/set-state-in-effect` | Initial warehouse `setState` inside `useEffect` |
| `src/pages/InTransitTransfersPage.tsx:173` | `react-hooks/set-state-in-effect` | Initial location `setState` inside `useEffect` |
| `src/pages/JournalEntriesPage.tsx:20` | `@typescript-eslint/no-unused-vars` | Unused `Calendar` icon import |
| `src/pages/JournalEntriesPage.tsx:26` | `@typescript-eslint/no-unused-vars` | Unused `User` icon import |
| `src/pages/JournalEntriesPage.tsx:27` | `@typescript-eslint/no-unused-vars` | Unused `Truck` icon import |
| `src/pages/NewCustomerOrderPage.tsx:25` | `@typescript-eslint/no-unused-vars` | Unused `Sparkles` icon import |
| `src/pages/OrderDeliveryPage.tsx:14` | `@typescript-eslint/no-unused-vars` | Unused `Phone` icon import |
| `src/pages/OrderDeliveryPage.tsx:316` | `@typescript-eslint/no-unused-vars` | Unused `handleOpenPayment` handler |
| `src/pages/ProductsPage.tsx:348` | `@typescript-eslint/no-explicit-any` | Product/variant `as any` cast in table/form |
| `src/pages/PurchaseHistoryPage.tsx:454` | `no-empty` | Empty `catch {}` fallback block |
| `src/pages/PurchaseHistoryPage.tsx:470` | `no-empty` | Empty `catch {}` fallback block |
| `src/pages/PurchaseHistoryPage.tsx:1210` | `no-empty` | Empty `catch {}` fallback block |
| `src/pages/PurchaseHistoryPage.tsx:1225` | `no-empty` | Empty `catch {}` fallback block |
| `src/pages/PurchaseReturnsPage.tsx:29` | `@typescript-eslint/no-unused-vars` | Unused `BadgeDollarSign` icon import |
| `src/pages/PurchaseReturnsPage.tsx:1578` | `@typescript-eslint/no-explicit-any` | Return item `as any` cast |
| `src/pages/SalesInvoicesPage.tsx:122` | `@typescript-eslint/no-explicit-any` | Invoice row/filter `as any` cast |
| `src/pages/SalesInvoicesPage.tsx:123` | `@typescript-eslint/no-explicit-any` | Invoice row/filter `as any` cast |
| `src/pages/SalesInvoicesPage.tsx:126` | `@typescript-eslint/no-explicit-any` | Invoice row/filter `as any` cast |
| `src/pages/StockLocationsPage.tsx:216` | `react-hooks/set-state-in-effect` | Initial warehouse/branch `setState` in `useEffect` |
| `src/pages/StockWriteOffPage.tsx:169` | `react-hooks/set-state-in-effect` | Initial branch `setState` in `useEffect` |
| `src/pages/StockWriteOffPage.tsx:176` | `react-hooks/set-state-in-effect` | Initial warehouse `setState` in `useEffect` |
| `src/pages/StockWriteOffPage.tsx:231` | `react-hooks/set-state-in-effect` | Initial variant cost `setState` in `useEffect` |
| `src/pages/VendorPayablesPage.tsx:19` | `@typescript-eslint/no-unused-vars` | Unused `Users` icon import |
| `src/pages/VendorPayablesPage.tsx:22` | `@typescript-eslint/no-unused-vars` | Unused `Landmark` icon import |
| `src/pages/VendorPayablesPage.tsx:25` | `@typescript-eslint/no-unused-vars` | Unused `Coins` icon import |
| `src/pages/VendorPayablesPage.tsx:28` | `@typescript-eslint/no-unused-vars` | Unused `FileText` icon import |
| `src/services/brands.ts:62` | `@typescript-eslint/no-explicit-any` | Brand row `as any` cast |
| `src/services/categories.ts:45` | `no-empty` | `localStorage` fallback `catch {}` block |
| `src/services/categories.ts:67` | `no-empty` | `localStorage` fallback `catch {}` block |
| `src/services/categories.ts:357` | `no-empty` | Fallback `catch {}` block |
| `src/services/inventoryReportsService.ts:440` | `no-useless-assignment` | Unused initial assignment to `abcClass` |
| `src/services/orderService.ts:554` | `@typescript-eslint/no-explicit-any` | Order payload/row `as any` cast |
| `src/services/orderService.ts:1499` | `@typescript-eslint/no-explicit-any` | Order payload/row `as any` cast |
| `src/services/productBarcodes.ts:106` | `@typescript-eslint/no-explicit-any` | Barcode query/row `as any` cast |
| `src/services/productBarcodes.ts:168` | `@typescript-eslint/no-explicit-any` | Barcode query/row `as any` cast |
| `src/services/products.ts:51` | `no-empty` | `localStorage` fallback `catch {}` block |
| `src/services/products.ts:109` | `no-empty` | `localStorage` fallback `catch {}` block |
| `src/services/products.ts:461` | `no-empty` | Fallback `catch {}` block |
| `src/services/staffService.ts:132` | `no-empty` | `localStorage` fallback `catch {}` block |
| `src/services/staffService.ts:139` | `no-empty` | `localStorage` fallback `catch {}` block |
