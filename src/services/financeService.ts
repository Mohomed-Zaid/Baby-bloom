import { requireSupabase, throwOnError } from './client'
import { isBackendOffline } from '../lib/supabase'
import { findAccount } from '../lib/coaLookup'
import { currentCompanyId, listLookup } from './masterData'
import { createJournalEntry, postJournalEntryService } from './accountingService'
import { recordActiveShiftTransactionIfCash } from './shiftService'
import {
  MOCK_VENDORS,
  MOCK_BANK_ACCOUNTS,
} from './mockData'
import {
  getStoredSupplierPayments,
  saveStoredSupplierPayments,
  getAllLocalPurchases,
  getAllLocalReturns,
  listSupplierBalances,
  listSupplierPayments,
} from './purchasing'
import type { PurchaseItemRow, PurchasePayment } from '../types/purchasing'
import { useAuthStore } from '../stores/authStore'
import {
  getStoredPettyCashVouchers,
  getStoredImprestReplenishments,
} from './pettyCashService'
import { getStoredChartAccountsList, saveStoredChartAccountsList } from './chartOfAccounts'
import { getStoredGlEntries, saveStoredGlEntries } from './generalLedger'
import { getStoredCheques, saveStoredCheques, fetchCheques } from './bankingService'
import { logSystemAction } from './auditService'
import { useBranchStore } from '../stores/branchStore'
import {
  listCustomerBalances,
  getStoredArInvoices,
  saveStoredArInvoices,
  getStoredCustomerReceipts,
  saveStoredCustomerReceipts,
  getCustomerCreditProfiles,
  getStoredInvoices,
  saveStoredInvoices,
  listInvoices,
  getStoredReturns,
  getStoredArAdjustments,
} from './sales'
import type { SalesInvoiceItemRow } from '../types/sales'
import type {
  ChartOfAccount,
  CustomerReceipt,
  IncomeAndExpenseEntry,
  BankStatement,
  CashBankLedgerTransaction,
  GeneralLedgerEntry,
  CashBankLedgerReport,
} from '../types/finance'

type RpcResult<T = unknown> = { data: T; error: { message: string } | null }
const callRpc = <T = unknown>(name: string, args?: Record<string, unknown>) =>
  (requireSupabase().rpc as unknown as (functionName: string, parameters?: Record<string, unknown>) => Promise<RpcResult<T>>)(name, args)

interface DynamicQueryBuilder {
  select: (columns?: string) => DynamicQueryBuilder
  insert: (values: unknown) => DynamicQueryBuilder
  update: (values: unknown) => DynamicQueryBuilder
  delete: () => DynamicQueryBuilder
  eq: (column: string, value: unknown) => DynamicQueryBuilder
  gt: (column: string, value: unknown) => DynamicQueryBuilder
  gte: (column: string, value: unknown) => DynamicQueryBuilder
  lt: (column: string, value: unknown) => DynamicQueryBuilder
  lte: (column: string, value: unknown) => DynamicQueryBuilder
  in: (column: string, values: unknown[]) => DynamicQueryBuilder
  order: (column: string, options?: { ascending?: boolean }) => DynamicQueryBuilder
  limit: (count: number) => DynamicQueryBuilder
  single: () => Promise<{ data: Record<string, unknown> | null; error: { message: string } | null }>
  then: <TResult1 = { data: Record<string, unknown>[] | null; error: { message: string } | null }, TResult2 = never>(
    onfulfilled?: ((value: { data: Record<string, unknown>[] | null; error: { message: string } | null }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ) => Promise<TResult1 | TResult2>
}

const getTable = (tableName: string) =>
  (requireSupabase().from as unknown as (name: string) => DynamicQueryBuilder)(tableName)


// ============================================================================
// 1. Chart of Accounts Tree & Creation
// ============================================================================

export async function fetchChartOfAccounts(buildTree = true): Promise<ChartOfAccount[]> {
  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId()
      const { data, error } = await getTable('chart_of_accounts')
        .select('*')
        .eq('company_id', companyId)
        .order('account_code', { ascending: true })

      if (!error && data) {
        const accounts = (data || []) as unknown as ChartOfAccount[]
        if (!buildTree) return accounts

        const accountMap = new Map<string, ChartOfAccount>()
        accounts.forEach((acc) => accountMap.set(acc.id, { ...acc, children: [] }))

        const rootAccounts: ChartOfAccount[] = []
        accountMap.forEach((acc) => {
          if (acc.parent_account_id && accountMap.has(acc.parent_account_id)) {
            accountMap.get(acc.parent_account_id)?.children?.push(acc)
          } else {
            rootAccounts.push(acc)
          }
        })

        return rootAccounts
      }
    } catch (err) {
      console.error('fetchChartOfAccounts failed:', err)
    }
  }

  return []
}

export async function createChartAccount(payload: {
  account_code: string
  account_name: string
  account_type: string
  normal_balance: 'debit' | 'credit'
  parent_account_id?: string | null
  is_control_account?: boolean
  allow_manual_entries?: boolean
}): Promise<ChartOfAccount> {
  if (!isBackendOffline()) {
    const companyId = await currentCompanyId()
    const { data, error } = await getTable('chart_of_accounts')
      .insert({
        company_id: companyId,
        account_code: payload.account_code,
        account_name: payload.account_name,
        account_type: payload.account_type,
        normal_balance: payload.normal_balance,
        parent_account_id: payload.parent_account_id || null,
        is_control_account: payload.is_control_account ?? false,
        allow_manual_entries: payload.allow_manual_entries ?? true,
      })
      .select()
      .single()

    throwOnError(error)
    return data as unknown as ChartOfAccount
  }

  return {
    id: `coa-${Date.now()}`,
    company_id: 'company-babybloom',
    account_code: payload.account_code,
    account_name: payload.account_name,
    account_type: payload.account_type as ChartOfAccount['account_type'],
    normal_balance: payload.normal_balance,
    parent_account_id: payload.parent_account_id || null,
    is_control_account: payload.is_control_account ?? false,
    allow_manual_entries: payload.allow_manual_entries ?? true,
    is_active: true,
    created_at: new Date().toISOString(),
  } as unknown as ChartOfAccount
}

// ============================================================================
// 2. Customer Receivables & Payment Receipt Allocation
// ============================================================================

export async function fetchCustomerReceivablesSummary() {
  const balances = await listCustomerBalances()
  if (balances.length > 0) {
    return balances
      .filter((c) => c.customer_id !== 'cust-walkin' && Number(c.total_outstanding || 0) > 0)
      .sort((a, b) => Number(b.total_outstanding || 0) - Number(a.total_outstanding || 0))
      .map((c) => ({
        customer_id: c.customer_id,
        customer_code: c.customer_code,
        customer_name: c.customer_name,
        phone: c.phone ?? undefined,
        email: c.email ?? undefined,
        credit_limit: c.credit_limit,
        total_outstanding: c.total_outstanding,
        overdue_amount: c.overdue_amount,
        last_transaction_date: c.last_transaction_date ?? undefined,
      }))
  }

  return []
}

export async function fetchUnpaidCustomerInvoices(customerId: string) {
  const arList = getStoredArInvoices().filter((inv) => inv.customer_id === customerId)
  const posList = getStoredInvoices()
    .filter((s) => s.header.customer_id === customerId && s.header.status === 'posted')
    .map((s) => ({
      id: s.header.id,
      invoice_number: s.header.invoice_number,
      invoice_date: (s.header.invoice_date || '').slice(0, 10),
      due_date: (s.header.due_date || s.header.invoice_date || '').slice(0, 10),
      grand_total: Number(s.header.grand_total || 0),
      paid_amount: Number(s.header.paid_amount || 0),
      balance_amount: Number(s.header.balance_amount || 0),
    }))

  const localMap = new Map<
    string,
    {
      id: string
      invoice_number: string
      invoice_date: string
      due_date: string
      grand_total: number
      paid_amount: number
      balance_amount: number
    }
  >()
  for (const inv of posList) {
    localMap.set(inv.id, { ...inv })
  }
  for (const ar of arList) {
    const existing = localMap.get(ar.id) || Array.from(localMap.values()).find((x) => x.invoice_number === ar.invoice_number)
    if (existing) {
      existing.paid_amount = Math.max(existing.paid_amount, Number(ar.paid_amount || 0))
      existing.balance_amount = Math.min(existing.balance_amount, Number(ar.balance_amount ?? existing.balance_amount))
    } else {
      localMap.set(ar.id, {
        id: ar.id,
        invoice_number: ar.invoice_number,
        invoice_date: ar.invoice_date,
        due_date: ar.due_date,
        grand_total: Number(ar.grand_total || 0),
        paid_amount: Number(ar.paid_amount || 0),
        balance_amount: Number(ar.balance_amount || 0),
      })
    }
  }

  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId().catch(() => 'company-babybloom')
      const { data, error } = await getTable('sales_invoices')
        .select('id, invoice_number, invoice_date, due_date, grand_total, paid_amount, balance_amount, status')
        .eq('company_id', companyId)
        .eq('customer_id', customerId)
        .eq('status', 'posted')
        .gt('balance_amount', 0)
        .order('invoice_date', { ascending: true })

      if (!error && data && data.length > 0) {
        const remote = data as unknown as Array<{
          id: string
          invoice_number: string
          invoice_date: string
          due_date: string
          grand_total: number
          paid_amount: number
          balance_amount: number
        }>
        const merged = remote
          .map((r) => {
            const loc = localMap.get(r.id) || Array.from(localMap.values()).find((x) => x.invoice_number === r.invoice_number)
            if (loc) {
              const paid = Math.max(Number(r.paid_amount || 0), loc.paid_amount)
              const balance = Math.min(Number(r.balance_amount || 0), loc.balance_amount)
              return { ...r, paid_amount: paid, balance_amount: balance }
            }
            return r
          })
          .filter((r) => Number(r.balance_amount || 0) > 0.005)

        const remoteIds = new Set(remote.map((r) => r.id))
        const remoteNums = new Set(remote.map((r) => r.invoice_number))
        const localOnly = Array.from(localMap.values()).filter(
          (l) => !remoteIds.has(l.id) && !remoteNums.has(l.invoice_number) && Number(l.balance_amount || 0) > 0.005
        )
        return [...merged, ...localOnly].sort((a, b) => a.invoice_date.localeCompare(b.invoice_date))
      }
    } catch (err) {
      console.error('fetchUnpaidCustomerInvoices failed:', err)
    }
  }

  return Array.from(localMap.values())
    .filter((inv) => Number(inv.balance_amount || 0) > 0.005)
    .sort((a, b) => a.invoice_date.localeCompare(b.invoice_date))
}

export async function createAndPostCustomerReceipt(
  receiptData: {
    branch_id: string
    customer_id: string
    payment_method: 'cash' | 'bank_transfer' | 'card' | 'cheque'
    amount: number
    receipt_date?: string
    bank_account_id?: string
    cheque_id?: string
    skip_cheque_auto_register?: boolean
    card_reference?: string
    notes?: string
  },
  allocations: Array<{ invoice_id: string; allocated_amount: number }>
): Promise<{ success: boolean; receipt_number: string; status: string }> {
  const existingReceipts = getStoredCustomerReceipts()
  const nextSeq = 85 + existingReceipts.length
  const fallbackReceiptNum = `REC-2026-${String(nextSeq).padStart(4, '0')}`
  const nowIso = new Date().toISOString()
  const receiptDateStr = receiptData.receipt_date || nowIso.slice(0, 10)

  // Update local AR invoices and POS invoices so offline, pending-cheque, & optimistic updates stay accurate
  const allInvoices = getStoredArInvoices()
  const posInvoices = getStoredInvoices()
  let posModified = false
  const profiles = getCustomerCreditProfiles()
  const custProfile = profiles.find((p) => p.customer_id === receiptData.customer_id)

  const resolvedAllocations: NonNullable<CustomerReceipt['allocations']> = []

  for (const alloc of allocations) {
    const amt = Number(alloc.allocated_amount || 0)
    if (amt <= 0) continue

    const posMatch = posInvoices.find((p) => p.header.id === alloc.invoice_id)
    if (posMatch) {
      posMatch.header.paid_amount = Number(posMatch.header.paid_amount || 0) + amt
      posMatch.header.balance_amount = Math.max(0, Number(posMatch.header.balance_amount || 0) - amt)
      posMatch.header.payment_status =
        posMatch.header.balance_amount <= 0.01 ? 'paid' : 'partial'
      posModified = true
    }

    let inv = allInvoices.find((i) => i.id === alloc.invoice_id)
    if (!inv && posMatch) {
      inv = {
        id: posMatch.header.id,
        customer_id: receiptData.customer_id,
        customer_code: posMatch.header.customer_code || custProfile?.customer_code || 'CUST',
        customer_name: posMatch.header.customer_name || custProfile?.customer_name || 'Customer',
        invoice_number: posMatch.header.invoice_number,
        invoice_date: (posMatch.header.invoice_date || receiptDateStr).slice(0, 10),
        due_date: (posMatch.header.due_date || posMatch.header.invoice_date || receiptDateStr).slice(0, 10),
        branch_id: receiptData.branch_id || posMatch.header.branch_id,
        branch_name: posMatch.header.branch_name || 'Main Store',
        grand_total: Number(posMatch.header.grand_total || 0),
        paid_amount: Number(posMatch.header.paid_amount || 0),
        balance_amount: Number(posMatch.header.balance_amount || 0),
        notes: posMatch.header.notes || '',
        status: 'posted',
      }
      allInvoices.push(inv)
    }

    if (inv) {
      inv.paid_amount = Number(inv.paid_amount || 0) + amt
      inv.balance_amount = Math.max(0, Number(inv.balance_amount || 0) - amt)
      resolvedAllocations.push({
        id: `alloc-${Date.now()}-${inv.id}`,
        allocated_amount: amt,
        invoice_id: inv.id,
        invoice: {
          id: inv.id,
          invoice_number: inv.invoice_number,
          invoice_date: inv.invoice_date,
          grand_total: inv.grand_total,
          paid_amount: inv.paid_amount,
          balance_amount: inv.balance_amount,
        },
      })
    } else {
      // Remote Supabase invoice without a local copy yet — still record allocation reference on receipt
      resolvedAllocations.push({
        id: `alloc-${Date.now()}-${alloc.invoice_id}`,
        allocated_amount: amt,
        invoice_id: alloc.invoice_id,
      })
    }
  }
  saveStoredArInvoices(allInvoices)
  if (posModified) {
    saveStoredInvoices(posInvoices)
  }

  // If unallocated payment or excess over allocated invoices, reduce customer opening_balance if applicable
  const allocatedSum = allocations.reduce((s, a) => s + Number(a.allocated_amount || 0), 0)
  const unallocatedAmount = Math.max(0, Number(receiptData.amount || 0) - allocatedSum)
  if (unallocatedAmount > 0 && custProfile && custProfile.opening_balance > 0) {
    custProfile.opening_balance = Math.max(0, custProfile.opening_balance - unallocatedAmount)
    try {
      localStorage.setItem('bb_customer_credit_profiles_v1', JSON.stringify(profiles))
    } catch (err) {
      console.warn('Could not persist customer credit profiles:', err)
    }
  }

  const newReceiptId = `rec-${Date.now()}`
  const newStoredReceipt = {
    id: newReceiptId,
    company_id: 'company-babybloom',
    branch_id: receiptData.branch_id || 'branch-colombo',
    receipt_number: fallbackReceiptNum,
    created_at: nowIso,
    receipt_date: receiptDateStr,
    customer_id: receiptData.customer_id,
    payment_method: receiptData.payment_method,
    amount: Number(receiptData.amount || 0),
    card_reference: receiptData.card_reference || undefined,
    cheque_id: receiptData.cheque_id || undefined,
    notes: receiptData.notes || undefined,
    status: 'posted' as const,
    customer: {
      id: receiptData.customer_id,
      name: custProfile?.customer_name || 'Customer',
      customer_code: custProfile?.customer_code || 'CUST',
      phone: custProfile?.phone,
    },
    allocations: resolvedAllocations,
  }
  saveStoredCustomerReceipts([newStoredReceipt as unknown as (typeof existingReceipts)[number], ...existingReceipts])

  if (receiptData.payment_method === 'cash' && receiptData.amount > 0) {
    try {
      await recordActiveShiftTransactionIfCash({
        branch_id: receiptData.branch_id,
        transaction_type: 'customer_payment',
        direction: 'in',
        amount: receiptData.amount,
        reason: `Customer Payment - ${fallbackReceiptNum}`,
        reference_type: 'customer_receipt',
        reference_id: newReceiptId,
        notes: receiptData.notes || `Receipt ${fallbackReceiptNum}`,
        payment_method: 'cash',
      })
    } catch {
      // Non-blocking shift recording
    }
  }

  // Register inbound cheque in Cheque Registry if payment_method === 'cheque' and caller didn't pre-create it
  if (
    receiptData.payment_method === 'cheque' &&
    Number(receiptData.amount || 0) > 0 &&
    !receiptData.skip_cheque_auto_register
  ) {
    try {
      const chequeNumber = (receiptData.cheque_id || receiptData.card_reference || `CHQ-${Date.now().toString().slice(-6)}`).trim()
      const existingCheques = getStoredCheques()
      if (!existingCheques.some((c) => c.cheque_number === chequeNumber && c.reference_id === receiptData.customer_id)) {
        saveStoredCheques([
          {
            id: `chq-rec-${Date.now()}`,
            company_id: 'company-babybloom',
            branch_id: receiptData.branch_id || 'branch-colombo',
            direction: 'inbound',
            bank_account_id: receiptData.bank_account_id || null,
            cheque_book_id: null,
            cheque_number: chequeNumber,
            payee_payor_name: custProfile?.customer_name || 'Customer',
            bank_name: null,
            amount: Number(receiptData.amount || 0),
            issue_date: nowIso.slice(0, 10),
            due_date: nowIso.slice(0, 10),
            status: 'in_hand',
            deposit_date: null,
            clear_date: null,
            return_reason: null,
            reference_type: 'customer_payment',
            reference_id: receiptData.customer_id,
            notes: receiptData.notes || `Receipt ${fallbackReceiptNum}`,
            created_at: nowIso,
            created_by: null,
          },
          ...existingCheques,
        ])
      }
    } catch (err) {
      console.warn('Could not auto-register customer cheque in local storage:', err)
    }
  }

  // Sync to General Ledger & Chart of Accounts
  if (Number(receiptData.amount || 0) > 0) {
    try {
      const amt = Number(receiptData.amount || 0)
      const coaList = getStoredChartAccountsList()
      const cashCoa = findAccount(coaList, { codes: ['1010', '1000'], nameIncludes: ['cash'], accountTypes: ['asset'] })
      const bankCoa = findAccount(coaList, { codes: ['1020', '1300'], nameIncludes: ['bank'], accountTypes: ['asset'] })
      const chqCoa = findAccount(coaList, { codes: ['1030', '1050'], nameIncludes: ['cheque'], accountTypes: ['asset'] })
      const arCoa = findAccount(coaList, { codes: ['1100'], nameIncludes: ['receivable'], accountTypes: ['asset'] })

      const drAcc =
        receiptData.payment_method === 'cash'
          ? cashCoa
          : receiptData.payment_method === 'cheque'
          ? (chqCoa || bankCoa || cashCoa)
          : (bankCoa || cashCoa)
      const crAcc = arCoa

      if (drAcc && crAcc && drAcc.id !== crAcc.id) {
        const branchState = useBranchStore.getState()
        const branchName =
          (branchState.branchId === receiptData.branch_id ? branchState.branchName : null) || 'Main Store'
        const narration = `Customer Receipt ${fallbackReceiptNum} (${custProfile?.customer_name || 'Customer'}) via ${receiptData.payment_method}`
        const existingGl = getStoredGlEntries().filter(
          (g) => !(g.reference_type === 'customer_receipt' && g.reference_id === newReceiptId)
        )
        saveStoredGlEntries([
          {
            id: `gl-rec-${newReceiptId}-dr`,
            entry_date: nowIso.slice(0, 10),
            entry_type: 'customer_receipt',
            reference_type: 'customer_receipt',
            reference_id: newReceiptId,
            reference_number: fallbackReceiptNum,
            account_id: drAcc.id,
            account_code: drAcc.account_code,
            account_name: drAcc.account_name,
            account_type: drAcc.account_type,
            normal_balance: drAcc.normal_balance,
            branch_id: receiptData.branch_id || 'branch-colombo',
            branch_name: branchName,
            debit: amt,
            credit: 0,
            narration,
            created_at: nowIso,
          },
          {
            id: `gl-rec-${newReceiptId}-cr`,
            entry_date: nowIso.slice(0, 10),
            entry_type: 'customer_receipt',
            reference_type: 'customer_receipt',
            reference_id: newReceiptId,
            reference_number: fallbackReceiptNum,
            account_id: crAcc.id,
            account_code: crAcc.account_code,
            account_name: crAcc.account_name,
            account_type: crAcc.account_type,
            normal_balance: crAcc.normal_balance,
            branch_id: receiptData.branch_id || 'branch-colombo',
            branch_name: branchName,
            debit: 0,
            credit: amt,
            narration,
            created_at: nowIso,
          },
          ...existingGl,
        ])

        drAcc.balance = Number(drAcc.balance || 0) + (drAcc.normal_balance === 'debit' ? amt : -amt)
        crAcc.balance = Number(crAcc.balance || 0) + (crAcc.normal_balance === 'credit' ? amt : -amt)
        saveStoredChartAccountsList(coaList)
      }
    } catch (err) {
      console.warn('Could not sync customer receipt GL lines locally:', err)
    }
  }

  if (!isBackendOffline()) {
    try {
      const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      const companyId = await currentCompanyId().catch(() => 'company-babybloom')

      if (
        uuidRe.test(companyId) &&
        uuidRe.test(receiptData.branch_id) &&
        uuidRe.test(receiptData.customer_id)
      ) {
        // Resolve an active branch bank account for card / bank_transfer (required by invoice_payments constraint)
        let resolvedBankId =
          receiptData.bank_account_id && uuidRe.test(receiptData.bank_account_id)
            ? receiptData.bank_account_id
            : null
        if (
          !resolvedBankId &&
          (receiptData.payment_method === 'card' || receiptData.payment_method === 'bank_transfer')
        ) {
          const { data: bankRows } = await getTable('bank_accounts')
            .select('id')
            .eq('company_id', companyId)
            .eq('branch_id', receiptData.branch_id)
            .eq('is_active', true)
            .limit(1)
          resolvedBankId = (bankRows as unknown as Array<{ id?: string }> | null)?.[0]?.id || null
          if (!resolvedBankId) {
            const { data: anyBankRows } = await getTable('bank_accounts')
              .select('id')
              .eq('company_id', companyId)
              .eq('is_active', true)
              .limit(1)
            resolvedBankId = (anyBankRows as unknown as Array<{ id?: string }> | null)?.[0]?.id || null
          }
        }

        const targets =
          allocations.filter((a) => Number(a.allocated_amount || 0) > 0 && uuidRe.test(a.invoice_id)).length > 0
            ? allocations.filter((a) => Number(a.allocated_amount || 0) > 0 && uuidRe.test(a.invoice_id))
            : []

        let lastDocNo = fallbackReceiptNum
        for (const t of targets) {
          const { data: createdPay, error: createErr } = await callRpc<{
            id: string
            document_number: string
            status: string
          }>('create_customer_payment', {
            p_input: {
              branch_id: receiptData.branch_id,
              invoice_id: t.invoice_id,
              customer_id: receiptData.customer_id,
              payment_date: receiptDateStr,
              payment_method: receiptData.payment_method,
              amount: Number(t.allocated_amount),
              bank_account_id: resolvedBankId,
              card_reference: receiptData.card_reference || null,
              cheque_number:
                receiptData.payment_method === 'cheque'
                  ? receiptData.card_reference || receiptData.cheque_id || fallbackReceiptNum
                  : null,
              cheque_date: receiptData.payment_method === 'cheque' ? receiptDateStr : null,
              notes: receiptData.notes || null,
            },
          })

          if (!createErr && createdPay?.id) {
            lastDocNo = createdPay.document_number || lastDocNo
            if (receiptData.payment_method !== 'cheque') {
              await callRpc('post_customer_payment', {
                p_payment_id: createdPay.id,
              }).catch(() => {})
            }
          }
        }

        if (targets.length > 0) {
          return {
            success: true,
            receipt_number: lastDocNo,
            status: 'posted',
          }
        }
      }
    } catch (err) {
      console.error('createAndPostCustomerReceipt remote sync failed:', err)
    }
  }

  return {
    success: true,
    receipt_number: fallbackReceiptNum,
    status: 'posted',
  }
}

export async function fetchCustomerReceipts(limit = 100): Promise<CustomerReceipt[]> {
  const localReceipts = getStoredCustomerReceipts() as unknown as CustomerReceipt[]
  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId().catch(() => 'company-babybloom')
      const { data, error } = await getTable('invoice_payment_history')
        .select('*')
        .eq('company_id', companyId)
        .order('created_at', { ascending: false })
        .limit(limit)

      if (!error && data && data.length > 0) {
        const remote = (data as unknown as Array<{
          id: string
          company_id: string
          branch_id: string
          invoice_id: string | null
          customer_id: string
          payment_number: string
          payment_date: string
          payment_method: 'cash' | 'bank_transfer' | 'card' | 'cheque'
          amount: number
          bank_account_id: string | null
          card_reference: string | null
          cheque_number: string | null
          notes: string | null
          status: 'draft' | 'posted' | 'reversed'
          posted_at: string | null
          created_at: string
          customer_name: string
          customer_code: string
          invoice_number: string | null
        }>).map((row) => ({
          id: row.id,
          company_id: row.company_id,
          branch_id: row.branch_id,
          receipt_number: row.payment_number,
          receipt_date: row.payment_date,
          customer_id: row.customer_id,
          payment_method: row.payment_method,
          amount: Number(row.amount || 0),
          bank_account_id: row.bank_account_id,
          card_reference: row.cheque_number || row.card_reference,
          notes: row.notes,
          status: row.status,
          posted_at: row.posted_at,
          created_at: row.created_at,
          customer: {
            id: row.customer_id,
            name: row.customer_name,
            customer_code: row.customer_code,
          },
          allocations: row.invoice_id
            ? [
                {
                  id: `alloc-${row.id}`,
                  receipt_id: row.id,
                  invoice_id: row.invoice_id,
                  allocated_amount: Number(row.amount || 0),
                  invoice: row.invoice_number
                    ? {
                        id: row.invoice_id,
                        invoice_number: row.invoice_number,
                        invoice_date: row.payment_date,
                        grand_total: Number(row.amount || 0),
                        paid_amount: Number(row.amount || 0),
                        balance_amount: 0,
                      }
                    : undefined,
                },
              ]
            : [],
        })) as CustomerReceipt[]

        const remoteIds = new Set(remote.map((r) => r.id))
        const remoteNums = new Set(remote.map((r) => r.receipt_number))
        const localOnly = localReceipts.filter((l) => !remoteIds.has(l.id) && !remoteNums.has(l.receipt_number))
        return [...remote, ...localOnly]
          .sort(
            (a, b) =>
              new Date(b.created_at || b.receipt_date).getTime() -
              new Date(a.created_at || a.receipt_date).getTime()
          )
          .slice(0, limit)
      }
    } catch (err) {
      console.error('fetchCustomerReceipts failed:', err)
    }
  }

  return localReceipts.slice(0, limit)
}

export interface CustomerAccountInvoicePayment {
  id: string
  receiptNumber: string
  paidAt: string
  method: string
  amount: number
  reference: string | null
  bankName: string | null
  notes: string | null
  status: string
}

export interface CustomerAccountInvoiceRow {
  id: string
  invoiceNumber: string
  invoiceDate: string
  dueDate: string | null
  invoiceType: string
  grandTotal: number
  returnedAmount: number
  paidAmount: number
  balanceAmount: number
  daysOutstanding: number
  agingBucket: 'Current' | '31-60' | '61-90' | '91-120' | 'Over 120'
  status: 'paid' | 'partial' | 'unpaid'
  payments: CustomerAccountInvoicePayment[]
  items: SalesInvoiceItemRow[]
}

export type CustomerInboundCheque = Awaited<ReturnType<typeof fetchCheques>>[number]

export interface CustomerAccountDetailDataset {
  customerId: string
  customerCode: string
  customerName: string
  phone: string
  email: string
  customerType: string
  creditStatus: 'active' | 'watch' | 'hold'
  creditLimit: number
  creditDays: number
  openingBalance: number
  customerCredit: number
  totalInvoiced: number
  totalReturned: number
  totalPaid: number
  totalOutstanding: number
  availableCredit: number
  outstandingInvoiceCount: number
  latestInvoiceDays: number | null
  aging: {
    total: number
    current: number
    bucket31_60: number
    bucket61_90: number
    bucket91_120: number
    over120: number
  }
  invoices: CustomerAccountInvoiceRow[]
  receipts: CustomerReceipt[]
  chequesInHand: CustomerInboundCheque[]
  returnedOrHandedOverCheques: CustomerInboundCheque[]
  adjustments: Array<{
    id: string
    date: string
    type: string
    direction: 'debit' | 'credit'
    reference: string
    amount: number
    notes: string
  }>
}

function resolveAgingBucket(days: number): CustomerAccountInvoiceRow['agingBucket'] {
  if (days <= 30) return 'Current'
  if (days <= 60) return '31-60'
  if (days <= 90) return '61-90'
  if (days <= 120) return '91-120'
  return 'Over 120'
}

export async function fetchCustomerAccountDetail(
  customerId: string
): Promise<CustomerAccountDetailDataset> {
  const [balancesList, allReceipts, allInboundCheques] = await Promise.all([
    listCustomerBalances().catch(() => []),
    fetchCustomerReceipts(250).catch(() => []),
    fetchCheques({ direction: 'inbound' }).catch(() => []),
  ])

  const balanceRow = balancesList.find((b) => b.customer_id === customerId)
  const profiles = getCustomerCreditProfiles()
  const profile = profiles.find((p) => p.customer_id === customerId)

  // Gather all customer invoices (paid, partial, and unpaid)
  const localAr = getStoredArInvoices().filter((inv) => inv.customer_id === customerId)
  const localPos = getStoredInvoices().filter(
    (s) => s.header.customer_id === customerId && s.header.status === 'posted'
  )

  type MergedInv = {
    id: string
    invoiceNumber: string
    invoiceDate: string
    dueDate: string | null
    invoiceType: string
    grandTotal: number
    paidAmount: number
    balanceAmount: number
    items: SalesInvoiceItemRow[]
    directPayments: CustomerAccountInvoicePayment[]
  }

  const invMap = new Map<string, MergedInv>()

  for (const s of localPos) {
    const h = s.header
    invMap.set(h.id, {
      id: h.id,
      invoiceNumber: h.invoice_number,
      invoiceDate: (h.invoice_date || '').slice(0, 10),
      dueDate: h.due_date ? String(h.due_date).slice(0, 10) : null,
      invoiceType: h.invoice_type || 'credit',
      grandTotal: Number(h.grand_total || 0),
      paidAmount: Number(h.paid_amount || 0),
      balanceAmount: Number(h.balance_amount || 0),
      items: s.items || [],
      directPayments: (s.payments || [])
        .filter((p) => Number(p.amount || 0) > 0 && p.status !== 'reversed')
        .map((p) => ({
          id: p.id,
          receiptNumber: p.payment_number || h.invoice_number,
          paidAt: (p.payment_date || h.invoice_date || '').slice(0, 10),
          method: p.payment_method,
          amount: Number(p.amount || 0),
          reference: p.cheque_number || p.card_reference || null,
          bankName: p.bank_account_name || null,
          notes: p.notes || null,
          status: p.status || 'posted',
        })),
    })
  }

  for (const ar of localAr) {
    const existing =
      invMap.get(ar.id) ||
      Array.from(invMap.values()).find((x) => x.invoiceNumber === ar.invoice_number)
    if (existing) {
      existing.paidAmount = Math.max(existing.paidAmount, Number(ar.paid_amount || 0))
      existing.balanceAmount = Number(ar.balance_amount ?? existing.balanceAmount)
    } else {
      invMap.set(ar.id, {
        id: ar.id,
        invoiceNumber: ar.invoice_number,
        invoiceDate: (ar.invoice_date || '').slice(0, 10),
        dueDate: ar.due_date ? String(ar.due_date).slice(0, 10) : null,
        invoiceType: 'credit',
        grandTotal: Number(ar.grand_total || 0),
        paidAmount: Number(ar.paid_amount || 0),
        balanceAmount: Number(ar.balance_amount || 0),
        items: [],
        directPayments: [],
      })
    }
  }

  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId().catch(() => 'company-babybloom')
      const { data, error } = await getTable('sales_invoices')
        .select('id, invoice_number, invoice_date, due_date, grand_total, paid_amount, balance_amount, invoice_type, status')
        .eq('company_id', companyId)
        .eq('customer_id', customerId)
        .eq('status', 'posted')
        .order('invoice_date', { ascending: false })

      if (!error && data && data.length > 0) {
        const remote = data as unknown as Array<{
          id: string
          invoice_number: string
          invoice_date: string
          due_date?: string | null
          grand_total: number
          paid_amount: number
          balance_amount: number
          invoice_type?: string | null
        }>
        for (const r of remote) {
          const existing =
            invMap.get(r.id) ||
            Array.from(invMap.values()).find((x) => x.invoiceNumber === r.invoice_number)
          if (existing) {
            existing.grandTotal = Number(r.grand_total || existing.grandTotal)
            existing.paidAmount = Number(r.paid_amount ?? existing.paidAmount)
            existing.balanceAmount = Number(r.balance_amount ?? existing.balanceAmount)
            existing.invoiceType = r.invoice_type || existing.invoiceType
          } else {
            invMap.set(r.id, {
              id: r.id,
              invoiceNumber: r.invoice_number,
              invoiceDate: (r.invoice_date || '').slice(0, 10),
              dueDate: r.due_date ? String(r.due_date).slice(0, 10) : null,
              invoiceType: r.invoice_type || 'credit',
              grandTotal: Number(r.grand_total || 0),
              paidAmount: Number(r.paid_amount || 0),
              balanceAmount: Number(r.balance_amount || 0),
              items: [],
              directPayments: [],
            })
          }
        }
      }
    } catch (err) {
      console.error('fetchCustomerAccountDetail invoices query failed:', err)
    }
  }

  // Receipts belonging to this customer
  const customerReceipts = allReceipts
    .filter((r) => r.customer_id === customerId && r.status !== 'reversed')
    .sort(
      (a, b) =>
        new Date(b.receipt_date || b.created_at).getTime() -
        new Date(a.receipt_date || a.created_at).getTime()
    )

  // Map inbound cheques to reference -> bank name lookup
  const customerCheques = allInboundCheques.filter(
    (c) =>
      c.reference_id === customerId ||
      (balanceRow?.customer_name &&
        c.payee_payor_name?.toLowerCase().trim() === balanceRow.customer_name.toLowerCase().trim())
  )
  const chequeByNo = new Map(
    customerCheques.map((c) => [String(c.cheque_number || '').trim(), c])
  )

  // Map receipt allocations by invoice id & invoice number
  const paymentsByInvoiceId = new Map<string, CustomerAccountInvoicePayment[]>()
  for (const rec of customerReceipts) {
    for (const alloc of rec.allocations || []) {
      const targetId = alloc.invoice_id
      const chqMatch = rec.card_reference ? chequeByNo.get(String(rec.card_reference).trim()) : undefined
      const item: CustomerAccountInvoicePayment = {
        id: `${rec.id}-${targetId}`,
        receiptNumber: rec.receipt_number,
        paidAt: (rec.receipt_date || rec.created_at || '').slice(0, 10),
        method: rec.payment_method,
        amount: Number(alloc.allocated_amount || rec.amount || 0),
        reference: rec.card_reference || chqMatch?.cheque_number || null,
        bankName: chqMatch?.bank_name || null,
        notes: rec.notes || null,
        status: rec.status || 'posted',
      }
      const list = paymentsByInvoiceId.get(targetId) || []
      list.push(item)
      paymentsByInvoiceId.set(targetId, list)
    }
  }

  // Returns & Ledger Adjustments for this customer
  const returnsForCustomer = getStoredReturns().filter(
    (r) => r.header.customer_id === customerId && r.header.status === 'posted'
  )
  const returnSumByInvoice = new Map<string, number>()
  for (const ret of returnsForCustomer) {
    const invKey = ret.header.sales_invoice_id || ret.header.invoice_id
    if (invKey) {
      returnSumByInvoice.set(
        invKey,
        (returnSumByInvoice.get(invKey) || 0) + Number(ret.header.grand_total || 0)
      )
    }
  }

  const arAdjustments = getStoredArAdjustments().filter((a) => a.customer_id === customerId)
  const nowMs = Date.now()

  const invoiceRows: CustomerAccountInvoiceRow[] = Array.from(invMap.values())
    .map((inv) => {
      const invDateMs = inv.invoiceDate ? new Date(inv.invoiceDate).getTime() : nowMs
      const daysOutstanding = Math.max(0, Math.floor((nowMs - invDateMs) / 86_400_000))
      const agingBucket = resolveAgingBucket(daysOutstanding)
      const retAmt = returnSumByInvoice.get(inv.id) || 0

      // Combine receipt allocations + direct invoice payments without duplicating same date/amount/method
      const receiptPays = paymentsByInvoiceId.get(inv.id) || []
      const combinedPayments = [...receiptPays]
      for (const dp of inv.directPayments) {
        const alreadyInReceipts = receiptPays.some(
          (rp) =>
            Math.abs(rp.amount - dp.amount) < 0.01 &&
            rp.method === dp.method &&
            rp.paidAt === dp.paidAt
        )
        if (!alreadyInReceipts) {
          combinedPayments.push(dp)
        }
      }
      combinedPayments.sort(
        (a, b) => new Date(b.paidAt || 0).getTime() - new Date(a.paidAt || 0).getTime()
      )

      const balance = Math.max(0, Number(inv.balanceAmount || 0))
      const paid = Math.max(0, Number(inv.paidAmount || 0))
      const status: 'paid' | 'partial' | 'unpaid' =
        balance <= 0.01 ? 'paid' : paid > 0.01 ? 'partial' : 'unpaid'

      return {
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        invoiceDate: inv.invoiceDate,
        dueDate: inv.dueDate,
        invoiceType: inv.invoiceType,
        grandTotal: inv.grandTotal,
        returnedAmount: retAmt,
        paidAmount: paid,
        balanceAmount: balance,
        daysOutstanding,
        agingBucket,
        status,
        payments: combinedPayments,
        items: inv.items,
      }
    })
    .sort((a, b) => (b.invoiceDate || '').localeCompare(a.invoiceDate || ''))

  // Aging totals across open invoice balances
  const aging = { total: 0, current: 0, bucket31_60: 0, bucket61_90: 0, bucket91_120: 0, over120: 0 }
  for (const inv of invoiceRows) {
    if (inv.balanceAmount <= 0) continue
    aging.total += inv.balanceAmount
    if (inv.agingBucket === 'Current') aging.current += inv.balanceAmount
    else if (inv.agingBucket === '31-60') aging.bucket31_60 += inv.balanceAmount
    else if (inv.agingBucket === '61-90') aging.bucket61_90 += inv.balanceAmount
    else if (inv.agingBucket === '91-120') aging.bucket91_120 += inv.balanceAmount
    else aging.over120 += inv.balanceAmount
  }

  const outstandingInvoices = invoiceRows.filter((i) => i.balanceAmount > 0.01)
  const latestInvoiceDays =
    outstandingInvoices.length > 0
      ? Math.min(...outstandingInvoices.map((i) => i.daysOutstanding))
      : null

  const totalInvoiced =
    invoiceRows.length > 0
      ? invoiceRows.reduce((s, i) => s + i.grandTotal, 0)
      : Number(balanceRow?.invoice_balance || 0)
  const totalReturned =
    returnsForCustomer.reduce((s, r) => s + Number(r.header.grand_total || 0), 0) +
    Number(balanceRow?.return_balance || 0)
  const totalPaid = Math.max(
    invoiceRows.reduce((s, i) => s + i.paidAmount, 0),
    Number(balanceRow?.payment_balance || 0)
  )
  const totalOutstanding =
    balanceRow !== undefined
      ? Number(balanceRow.total_outstanding || 0)
      : Math.max(0, Number(profile?.opening_balance || 0) + aging.total)

  // Customer advance credit (if negative opening balance or unallocated overpayments)
  const creditLimit = Number(profile?.credit_limit ?? balanceRow?.credit_limit ?? 0)
  const availableCredit = creditLimit > 0 ? creditLimit - totalOutstanding : 0
  const unallocatedReceiptSum = customerReceipts
    .filter((r) => !(r.allocations && r.allocations.length > 0))
    .reduce((s, r) => s + Number(r.amount || 0), 0)
  const openingAdv = Number(profile?.opening_balance || 0) < 0 ? Math.abs(Number(profile?.opening_balance || 0)) : 0
  const customerCredit = Math.max(0, openingAdv || (totalOutstanding === 0 ? unallocatedReceiptSum : 0))

  const adjustments = [
    ...returnsForCustomer.map((ret) => ({
      id: `ret-${ret.header.id}`,
      date: ret.header.return_date,
      type: 'Sales Return',
      direction: 'credit' as const,
      reference: ret.header.return_number,
      amount: Number(ret.header.grand_total || 0),
      notes: ret.header.reason || ret.header.notes || 'Customer return',
    })),
    ...arAdjustments.map((adj) => ({
      id: adj.id,
      date: adj.entry_date,
      type:
        adj.entry_type === 'cheque_return'
          ? 'Dishonoured Cheque'
          : adj.entry_type === 'return'
            ? 'Return Credit Note'
            : adj.entry_type === 'debit_note'
              ? 'Debit Note'
              : 'Ledger Adjustment',
      direction: adj.direction,
      reference: adj.reference_number || adj.entry_type.toUpperCase(),
      amount: Number(adj.amount || 0),
      notes: adj.notes || 'Manual subledger adjustment',
    })),
  ].sort((a, b) => (b.date || '').localeCompare(a.date || ''))

  return {
    customerId,
    customerCode: balanceRow?.customer_code || profile?.customer_code || 'CUST',
    customerName: balanceRow?.customer_name || profile?.customer_name || 'Customer',
    phone: balanceRow?.phone || profile?.phone || '—',
    email: balanceRow?.email || profile?.email || '—',
    customerType: profile?.customer_type || 'retail',
    creditStatus: profile?.credit_status || 'active',
    creditLimit,
    creditDays: Number(profile?.credit_days ?? 30),
    openingBalance: Number(profile?.opening_balance ?? 0),
    customerCredit,
    totalInvoiced,
    totalReturned,
    totalPaid,
    totalOutstanding,
    availableCredit,
    outstandingInvoiceCount: outstandingInvoices.length,
    latestInvoiceDays,
    aging: {
      total: aging.total > 0 ? aging.total : totalOutstanding,
      current: aging.current,
      bucket31_60: aging.bucket31_60,
      bucket61_90: aging.bucket61_90,
      bucket91_120: aging.bucket91_120,
      over120: aging.over120,
    },
    invoices: invoiceRows,
    receipts: customerReceipts,
    chequesInHand: customerCheques.filter((c) => c.status === 'in_hand' || c.status === 'deposited'),
    returnedOrHandedOverCheques: customerCheques.filter(
      (c) => c.status === 'returned' || c.status === 'cancelled'
    ),
    adjustments,
  }
}

// ============================================================================
// 3. Vendor Payables & Settlement Subledger
// ============================================================================

export async function fetchVendorPayablesSummary() {
  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId().catch(() => 'company-babybloom')
      const { data, error } = await getTable('supplier_balance')
        .select('*')
        .eq('company_id', companyId)
        .gt('total_outstanding', 0)
        .order('total_outstanding', { ascending: false })

      if (!error && data && data.length > 0) {
        return data as unknown as Array<{
          vendor_id: string
          vendor_code: string
          vendor_name: string
          phone?: string
          total_outstanding: number
          overdue_amount: number
          next_due_date?: string
          last_transaction_date?: string
        }>
      }
    } catch (err) {
      console.error('fetchSupplierBalancesLookup failed:', err)
    }
  }

  const balances = await listSupplierBalances()
  return balances
    .filter((v) => Number(v.total_outstanding || 0) > 0)
    .sort((a, b) => Number(b.total_outstanding || 0) - Number(a.total_outstanding || 0))
    .map((v) => ({
      vendor_id: v.vendor_id,
      vendor_code: v.vendor_code,
      vendor_name: v.vendor_name,
      phone: v.phone ?? undefined,
      total_outstanding: v.total_outstanding,
      overdue_amount: v.overdue_amount,
      next_due_date: v.next_due_date ?? undefined,
      last_transaction_date: v.last_transaction_date ?? undefined,
    }))
}

export async function fetchUnpaidVendorPurchases(vendorId: string) {
  const directPayments = getStoredSupplierPayments().filter((p) => p.status === 'posted')
  const localUnpaid = getAllLocalPurchases()
    .filter((p) => p.header.vendor_id === vendorId && p.header.status === 'posted')
    .map((p) => {
      const extraPaid = directPayments
        .filter((pay) => pay.purchase_id === p.header.id)
        .reduce((s, pay) => s + Number(pay.amount || 0), 0)
      const balance = Math.max(0, Number(p.header.balance_amount || 0) - extraPaid)
      return {
        id: p.header.id,
        purchase_number: p.header.purchase_number,
        purchase_date: p.header.purchase_date,
        grand_total: Number(p.header.grand_total || 0),
        balance_amount: balance,
      }
    })
    .filter((p) => p.balance_amount > 0)

  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId().catch(() => 'company-babybloom')
      const { data, error } = await getTable('purchases')
        .select('id, purchase_number, purchase_date, grand_total, balance_amount, status')
        .eq('company_id', companyId)
        .eq('vendor_id', vendorId)
        .eq('status', 'posted')
        .gt('balance_amount', 0)
        .order('purchase_date', { ascending: true })

      if (!error && data && data.length > 0) {
        const remote = data as unknown as Array<{
          id: string
          purchase_number: string
          purchase_date: string
          grand_total: number
          balance_amount: number
        }>
        const remoteIds = new Set(remote.map((r) => r.id))
        const remoteNums = new Set(remote.map((r) => r.purchase_number))
        const localOnly = localUnpaid.filter((l) => !remoteIds.has(l.id) && !remoteNums.has(l.purchase_number))
        return [...remote, ...localOnly].sort((a, b) => a.purchase_date.localeCompare(b.purchase_date))
      }
    } catch (err) {
      console.error('fetchUnpaidVendorBills failed:', err)
    }
  }

  return localUnpaid.sort((a, b) => a.purchase_date.localeCompare(b.purchase_date))
}

export async function createAndPostSupplierPayment(payload: {
  branch_id: string
  vendor_id: string
  purchase_id?: string
  payment_date: string
  payment_method: 'cash' | 'bank' | 'card' | 'cheque' | 'online'
  amount: number
  bank_account_id?: string
  cheque_id?: string
  reference_number?: string
  notes?: string
}) {
  const existingPayments = getStoredSupplierPayments()
  const fallbackNum = `SP-${new Date().getFullYear()}-${String(existingPayments.length + 1).padStart(4, '0')}`
  const newId = `sp-${Date.now()}`
  const paymentDateStr = payload.payment_date || new Date().toISOString().slice(0, 10)

  const vendorLookup = await listLookup('vendors').catch(() => [])
  const matchedVendor = vendorLookup.find((v) => {
    const rec = v as unknown as { id?: string; value?: string }
    return (rec.id || rec.value) === payload.vendor_id
  }) as unknown as { label?: string; name?: string; code?: string } | undefined
  const fallbackVendor = MOCK_VENDORS.find((v) => v.id === payload.vendor_id)
  const resolvedVendorName = matchedVendor?.label || matchedVendor?.name || fallbackVendor?.name || 'Supplier'
  const resolvedVendorCode = matchedVendor?.code || fallbackVendor?.vendor_code || 'VEND'
  const branchState = useBranchStore.getState()
  const branchName =
    (branchState.branchId === payload.branch_id ? branchState.branchName : null) || 'Main Store'
  const actorName = useAuthStore.getState().user?.displayName || useAuthStore.getState().user?.email || 'Administrator'

  // 1. Record in local persistent storage so offline & demo modes update immediately
  try {
    const newRecord = {
      id: newId,
      payment_number: fallbackNum,
      payment_date: paymentDateStr,
      payment_method: payload.payment_method,
      amount: Number(payload.amount || 0),
      status: 'posted' as const,
      reference_number: payload.reference_number || undefined,
      notes: payload.notes || undefined,
      vendor_id: payload.vendor_id,
      vendor_name: resolvedVendorName,
      vendor_code: resolvedVendorCode,
      branch_id: payload.branch_id,
      branch_name: branchName,
      purchase_id: payload.purchase_id || undefined,
      bank_account_id: payload.bank_account_id || undefined,
      clearing_status: 'cleared' as const,
      created_user: actorName,
      created_at: new Date().toISOString(),
    }
    saveStoredSupplierPayments([newRecord as unknown as (typeof existingPayments)[number], ...existingPayments])
  } catch (err) {
    console.warn('Could not store supplier payment locally:', err)
  }

  // 1b. Register outbound cheque in Cheque Registry if payment_method === 'cheque' and caller didn't pre-create it
  if (payload.payment_method === 'cheque' && Number(payload.amount || 0) > 0 && !payload.cheque_id) {
    try {
      const chequeNumber = (payload.reference_number || payload.cheque_id || `CHQ-${Date.now().toString().slice(-6)}`).trim()
      const existingCheques = getStoredCheques()
      if (!existingCheques.some((c) => c.cheque_number === chequeNumber && c.reference_id === newId)) {
        saveStoredCheques([
          {
            id: `chq-sp-${Date.now()}`,
            company_id: 'company-babybloom',
            branch_id: payload.branch_id || 'branch-colombo',
            direction: 'outbound',
            bank_account_id: payload.bank_account_id || null,
            cheque_book_id: null,
            cheque_number: chequeNumber,
            payee_payor_name: resolvedVendorName,
            bank_name: null,
            amount: Number(payload.amount || 0),
            issue_date: paymentDateStr,
            due_date: paymentDateStr,
            status: 'in_hand',
            deposit_date: null,
            clear_date: null,
            return_reason: null,
            reference_type: 'vendor_payment',
            reference_id: newId,
            notes: payload.notes || `Supplier Payment ${fallbackNum}`,
            created_at: new Date().toISOString(),
            created_by: useAuthStore.getState().user?.id || null,
          },
          ...existingCheques,
        ])
      }
    } catch (err) {
      console.warn('Could not register outbound supplier cheque locally:', err)
    }
  }

  // 1c. Post double-entry lines to General Ledger & update Chart of Accounts
  if (Number(payload.amount || 0) > 0) {
    try {
      const amt = Number(payload.amount || 0)
      const coaList = getStoredChartAccountsList()
      const apCoa = findAccount(coaList, { codes: ['2100', '2000'], nameIncludes: ['payable'], accountTypes: ['liability'] })
      const cashCoa = findAccount(coaList, { codes: ['1010', '1000'], nameIncludes: ['cash'], accountTypes: ['asset'] })
      const bankCoa = findAccount(coaList, { codes: ['1020', '1300'], nameIncludes: ['bank'], accountTypes: ['asset'] })

      const drAcc = apCoa
      const crAcc = payload.payment_method === 'cash' ? cashCoa : (bankCoa || cashCoa)

      if (drAcc && crAcc && drAcc.id !== crAcc.id) {
        const narration = `Supplier Payment ${fallbackNum} (${resolvedVendorName}) via ${payload.payment_method}`
        const existingGl = getStoredGlEntries().filter(
          (g) => !(g.reference_type === 'supplier_payment' && g.reference_id === newId)
        )
        saveStoredGlEntries([
          {
            id: `gl-sp-${newId}-dr`,
            entry_date: paymentDateStr,
            entry_type: 'supplier_payment',
            reference_type: 'supplier_payment',
            reference_id: newId,
            reference_number: fallbackNum,
            account_id: drAcc.id,
            account_code: drAcc.account_code,
            account_name: drAcc.account_name,
            account_type: drAcc.account_type,
            normal_balance: drAcc.normal_balance,
            branch_id: payload.branch_id || 'branch-colombo',
            branch_name: branchName,
            debit: amt,
            credit: 0,
            narration,
            created_at: new Date().toISOString(),
          },
          {
            id: `gl-sp-${newId}-cr`,
            entry_date: paymentDateStr,
            entry_type: 'supplier_payment',
            reference_type: 'supplier_payment',
            reference_id: newId,
            reference_number: fallbackNum,
            account_id: crAcc.id,
            account_code: crAcc.account_code,
            account_name: crAcc.account_name,
            account_type: crAcc.account_type,
            normal_balance: crAcc.normal_balance,
            branch_id: payload.branch_id || 'branch-colombo',
            branch_name: branchName,
            debit: 0,
            credit: amt,
            narration,
            created_at: new Date().toISOString(),
          },
          ...existingGl,
        ])

        drAcc.balance = Number(drAcc.balance || 0) + (drAcc.normal_balance === 'debit' ? amt : -amt)
        crAcc.balance = Number(crAcc.balance || 0) + (crAcc.normal_balance === 'credit' ? amt : -amt)
        saveStoredChartAccountsList(coaList)
      }
    } catch (err) {
      console.warn('Could not sync customer receipt GL lines locally:', err)
    }
  }

  // 2. If cash payment, record in active POS shift float
  if (payload.payment_method === 'cash' && payload.amount > 0) {
    try {
      await recordActiveShiftTransactionIfCash({
        branch_id: payload.branch_id,
        transaction_type: 'cash_out',
        direction: 'out',
        amount: payload.amount,
        reason: `Supplier Payment - ${fallbackNum}`,
        reference_type: 'supplier_payment',
        reference_id: newId,
        notes: payload.notes || `Supplier Payment ${fallbackNum}`,
        payment_method: 'cash',
      })
    } catch (err) {
      console.warn('Could not record cash supplier payment in active shift:', err)
    }
  }

  if (!isBackendOffline()) {
    try {
      const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      const companyId = await currentCompanyId().catch(() => '')
      let resolvedBankId =
        payload.bank_account_id && uuidRe.test(payload.bank_account_id)
          ? payload.bank_account_id
          : null

      if (
        !resolvedBankId &&
        ['bank', 'card', 'online'].includes(payload.payment_method) &&
        uuidRe.test(companyId)
      ) {
        const { data: bankRows } = await getTable('bank_accounts')
          .select('id')
          .eq('company_id', companyId)
          .eq('is_active', true)
          .limit(1)
        resolvedBankId = (bankRows as unknown as Array<{ id?: string }> | null)?.[0]?.id || null
      }

      const supabaseMethod = !payload.purchase_id && payload.payment_method !== 'cheque'
        ? 'supplier_advance'
        : payload.payment_method

      // Create supplier payment draft
      const createRes = await callRpc<{ id: string; document_number: string; status: string }>(
        'create_supplier_payment',
        {
          p_input: {
            branch_id: payload.branch_id,
            vendor_id: payload.vendor_id,
            purchase_id: payload.purchase_id || null,
            payment_date: payload.payment_date,
            payment_method: supabaseMethod,
            amount: payload.amount,
            bank_account_id: resolvedBankId,
            cheque_id: payload.cheque_id || null,
            reference_number: payload.reference_number || null,
            notes: payload.notes || null,
          },
        }
      )
      throwOnError(createRes.error)

      const paymentId = createRes.data?.id
      if (paymentId) {
        const postRes = await callRpc<{ id: string; document_number: string; status: string }>(
          'post_supplier_payment',
          {
            p_payment_id: paymentId,
          }
        )
        throwOnError(postRes.error)
        return postRes.data
      }
    } catch (err) {
      console.error('createAndPostSupplierPayment remote RPC failed:', err)
    }
  }

  return {
    id: newId,
    document_number: fallbackNum,
    status: 'posted',
  }
}

export async function fetchSupplierPaymentsHistory(limit = 100) {
  if (!isBackendOffline()) {
    const companyId = await currentCompanyId()
    const [
      { data: payRows, error: payErr },
      { data: vendRows },
      { data: brRows },
      { data: purRows },
    ] = await Promise.all([
      getTable('purchase_payments')
        .select('*')
        .eq('company_id', companyId)
        .order('payment_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(limit),
      getTable('vendors').select('id, name, vendor_code, phone').eq('company_id', companyId),
      getTable('branches').select('id, name').eq('company_id', companyId),
      getTable('purchase_history').select('id, purchase_number, grand_total').eq('company_id', companyId),
    ])

    if (payErr) {
      console.error('fetchSupplierPaymentsHistory failed:', payErr)
      throw new Error(payErr.message)
    }

    const vendMap = new Map(
      ((vendRows ?? []) as unknown as Array<{ id: string; name: string; vendor_code: string; phone?: string | null }>).map(
        (v) => [v.id, v]
      )
    )
    const brMap = new Map(
      ((brRows ?? []) as unknown as Array<{ id: string; name: string }>).map((b) => [b.id, b])
    )
    const purMap = new Map(
      ((purRows ?? []) as unknown as Array<{ id: string; purchase_number: string; grand_total: number }>).map(
        (p) => [p.id, p]
      )
    )

    return ((payRows ?? []) as unknown as Array<{
      id: string
      payment_number: string
      payment_date: string
      payment_method: string
      amount: number
      status: string
      reference_number: string | null
      notes: string | null
      vendor_id: string
      branch_id: string
      purchase_id: string | null
    }>).map((p) => {
      const v = vendMap.get(p.vendor_id)
      const b = brMap.get(p.branch_id)
      const pur = p.purchase_id ? purMap.get(p.purchase_id) : undefined
      return {
        id: p.id,
        payment_number: p.payment_number,
        payment_date: p.payment_date,
        payment_method: p.payment_method,
        amount: Number(p.amount || 0),
        status: p.status,
        reference_number: p.reference_number,
        notes: p.notes,
        vendor: {
          id: p.vendor_id,
          name: v?.name || 'Supplier',
          vendor_code: v?.vendor_code || 'VEND',
        },
        branch: {
          id: p.branch_id,
          name: b?.name || 'Main Store',
        },
        purchase: pur
          ? { id: pur.id, purchase_number: pur.purchase_number, grand_total: Number(pur.grand_total || 0) }
          : undefined,
      }
    })
  }

  const localMapped = getStoredSupplierPayments().map((p) => ({
    id: p.id,
    payment_number: p.payment_number,
    payment_date: p.payment_date,
    payment_method: p.payment_method,
    amount: Number(p.amount || 0),
    status: p.status,
    reference_number: p.reference_number,
    notes: p.notes,
    vendor: {
      id: p.vendor_id,
      name: p.vendor_name || 'Supplier',
      vendor_code: p.vendor_code || 'VEND',
    },
    branch: {
      id: (p as { branch_id?: string }).branch_id || 'branch-colombo',
      name: p.branch_name || 'Main Store',
    },
    purchase: p.purchase_id
      ? { id: p.purchase_id, purchase_number: p.purchase_id, grand_total: Number(p.amount || 0) }
      : undefined,
  }))
  return localMapped.slice(0, limit)
}

export interface SupplierAccountPurchasePayment {
  id: string
  paymentNumber: string
  paidAt: string
  method: string
  amount: number
  reference: string | null
  bankName: string | null
  notes: string | null
  status: string
}

export interface SupplierAccountPurchaseRow {
  id: string
  purchaseNumber: string
  vendorInvoiceNumber: string | null
  purchaseDate: string
  dueDate: string | null
  paymentType: string
  grandTotal: number
  returnedAmount: number
  paidAmount: number
  balanceAmount: number
  daysOutstanding: number
  agingBucket: 'Current' | '31-60' | '61-90' | '91-120' | 'Over 120'
  status: 'paid' | 'partial' | 'unpaid' | 'reversed'
  payments: SupplierAccountPurchasePayment[]
  items: PurchaseItemRow[]
}

export interface SupplierAccountDetailDataset {
  vendorId: string
  vendorCode: string
  vendorName: string
  phone: string
  email: string
  openingBalance: number
  supplierAdvance: number
  totalPurchased: number
  totalReturned: number
  totalPaid: number
  totalOutstanding: number
  overdueAmount: number
  outstandingBillCount: number
  latestBillDays: number | null
  aging: {
    total: number
    current: number
    bucket31_60: number
    bucket61_90: number
    bucket91_120: number
    over120: number
  }
  purchases: SupplierAccountPurchaseRow[]
  payments: PurchasePayment[]
  outboundCheques: CustomerInboundCheque[]
  adjustments: Array<{
    id: string
    date: string
    type: string
    direction: 'debit' | 'credit'
    reference: string
    amount: number
    notes: string
  }>
}

export async function fetchSupplierAccountDetail(
  vendorId: string
): Promise<SupplierAccountDetailDataset> {
  const [balancesList, allPayments, allOutboundCheques] = await Promise.all([
    listSupplierBalances().catch(() => []),
    listSupplierPayments().catch(() => []),
    fetchCheques({ direction: 'outbound' }).catch(() => []),
  ])

  const balanceRow = balancesList.find((v) => v.vendor_id === vendorId)
  const localPurchases = getAllLocalPurchases().filter((p) => p.header.vendor_id === vendorId)

  type MergedPur = {
    id: string
    purchaseNumber: string
    vendorInvoiceNumber: string | null
    purchaseDate: string
    dueDate: string | null
    paymentType: string
    statusStr: string
    grandTotal: number
    returnedAmount: number
    paidAmount: number
    balanceAmount: number
    items: PurchaseItemRow[]
    directPayments: SupplierAccountPurchasePayment[]
  }

  const purMap = new Map<string, MergedPur>()
  for (const p of localPurchases) {
    const h = p.header
    purMap.set(h.id, {
      id: h.id,
      purchaseNumber: h.purchase_number,
      vendorInvoiceNumber: h.vendor_invoice_number || h.internal_reference || null,
      purchaseDate: (h.purchase_date || '').slice(0, 10),
      dueDate: h.due_date ? String(h.due_date).slice(0, 10) : null,
      paymentType: h.purchase_type || 'credit',
      statusStr: h.status || 'posted',
      grandTotal: Number(h.grand_total || 0),
      returnedAmount: Number(h.returned_amount || 0),
      paidAmount: Number(h.paid_amount || 0),
      balanceAmount: Number(h.balance_amount || 0),
      items: p.items || [],
      directPayments: (p.payments || [])
        .filter((pay) => Number(pay.amount || 0) > 0 && pay.status !== 'reversed')
        .map((pay) => ({
          id: pay.id,
          paymentNumber: pay.payment_number || h.purchase_number,
          paidAt: (pay.payment_date || h.purchase_date || '').slice(0, 10),
          method: pay.payment_method,
          amount: Number(pay.amount || 0),
          reference: pay.reference_number || null,
          bankName: pay.bank_account_name || null,
          notes: pay.notes || null,
          status: pay.status || 'posted',
        })),
    })
  }

  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId().catch(() => 'company-babybloom')
      const { data, error } = await getTable('purchase_history')
        .select('*')
        .eq('company_id', companyId)
        .eq('vendor_id', vendorId)
        .in('status', ['posted', 'reversed'])
        .order('purchase_date', { ascending: false })

      if (!error && data && data.length > 0) {
        const remote = data as unknown as Array<{
          id: string
          purchase_number: string
          vendor_invoice_number?: string | null
          purchase_date: string
          due_date?: string | null
          purchase_type?: string | null
          status?: string
          grand_total: number
          returned_amount?: number
          paid_amount: number
          balance_amount: number
        }>
        for (const r of remote) {
          const existing =
            purMap.get(r.id) ||
            Array.from(purMap.values()).find((x) => x.purchaseNumber === r.purchase_number)
          if (existing) {
            existing.grandTotal = Number(r.grand_total ?? existing.grandTotal)
            existing.paidAmount = Math.max(existing.paidAmount, Number(r.paid_amount || 0))
            existing.balanceAmount = Math.min(existing.balanceAmount, Number(r.balance_amount ?? existing.balanceAmount))
            existing.returnedAmount = Math.max(existing.returnedAmount, Number(r.returned_amount || 0))
            existing.statusStr = r.status || existing.statusStr
          } else {
            purMap.set(r.id, {
              id: r.id,
              purchaseNumber: r.purchase_number,
              vendorInvoiceNumber: r.vendor_invoice_number || null,
              purchaseDate: (r.purchase_date || '').slice(0, 10),
              dueDate: r.due_date ? String(r.due_date).slice(0, 10) : null,
              paymentType: r.purchase_type || 'credit',
              statusStr: r.status || 'posted',
              grandTotal: Number(r.grand_total || 0),
              returnedAmount: Number(r.returned_amount || 0),
              paidAmount: Number(r.paid_amount || 0),
              balanceAmount: Number(r.balance_amount || 0),
              items: [],
              directPayments: [],
            })
          }
        }
      }
    } catch (err) {
      console.error('fetchVendorAccountDetail purchases query failed:', err)
    }
  }

  const vendorPayments = allPayments
    .filter((p) => p.vendor_id === vendorId && p.status !== 'reversed')
    .sort(
      (a, b) =>
        new Date(b.payment_date || b.created_at || 0).getTime() -
        new Date(a.payment_date || a.created_at || 0).getTime()
    )

  const vendorCheques = allOutboundCheques.filter(
    (c) =>
      c.reference_id === vendorId ||
      (balanceRow?.vendor_name &&
        c.payee_payor_name?.toLowerCase().trim() === balanceRow.vendor_name.toLowerCase().trim())
  )
  const chequeByNo = new Map(vendorCheques.map((c) => [String(c.cheque_number || '').trim(), c]))

  // Match payments linked directly to a purchase OR fallback FIFO across open bills for on-account supplier payments
  const paymentsByPurchaseId = new Map<string, SupplierAccountPurchasePayment[]>()
  const unlinkedPayments: PurchasePayment[] = []

  for (const pay of vendorPayments) {
    const chqMatch = pay.reference_number ? chequeByNo.get(String(pay.reference_number).trim()) : undefined
    const mapped: SupplierAccountPurchasePayment = {
      id: pay.id,
      paymentNumber: pay.payment_number,
      paidAt: (pay.payment_date || pay.created_at || '').slice(0, 10),
      method: pay.payment_method,
      amount: Number(pay.amount || 0),
      reference: pay.reference_number || null,
      bankName: chqMatch?.bank_name || pay.bank_account_name || null,
      notes: pay.notes || null,
      status: pay.status || 'posted',
    }
    if (pay.purchase_id) {
      const list = paymentsByPurchaseId.get(pay.purchase_id) || []
      list.push(mapped)
      paymentsByPurchaseId.set(pay.purchase_id, list)
    } else {
      unlinkedPayments.push(pay)
    }
  }

  // Apply direct bill payments first, and allocate unlinked payments FIFO so bill balances & payment details stay accurate
  const sortedAsc = Array.from(purMap.values())
    .filter((p) => p.statusStr !== 'draft' && p.statusStr !== 'cancelled')
    .sort((a, b) => (a.purchaseDate || '').localeCompare(b.purchaseDate || ''))

  for (const pur of sortedAsc) {
    const linked = paymentsByPurchaseId.get(pur.id) || []
    for (const lp of linked) {
      const alreadyInDirect = pur.directPayments.some(
        (dp) =>
          Math.abs(dp.amount - lp.amount) < 0.01 &&
          dp.method === lp.method &&
          dp.paidAt === lp.paidAt
      )
      if (!alreadyInDirect) {
        pur.paidAmount = Math.min(pur.grandTotal, pur.paidAmount + lp.amount)
        pur.balanceAmount = Math.max(0, pur.grandTotal - pur.returnedAmount - pur.paidAmount)
      }
    }
  }

  // Allocate general on-account payments FIFO so paid/balance & payment details reflect on bills
  for (const pay of unlinkedPayments) {
    let rem = Number(pay.amount || 0)
    const chqMatch = pay.reference_number ? chequeByNo.get(String(pay.reference_number).trim()) : undefined
    for (const pur of sortedAsc) {
      if (rem <= 0.005 || pur.balanceAmount <= 0.005) continue
      const alloc = Math.min(rem, pur.balanceAmount)
      pur.paidAmount = Math.round((pur.paidAmount + alloc) * 100) / 100
      pur.balanceAmount = Math.max(0, Math.round((pur.balanceAmount - alloc) * 100) / 100)
      rem = Math.round((rem - alloc) * 100) / 100

      const list = paymentsByPurchaseId.get(pur.id) || []
      list.push({
        id: `${pay.id}-${pur.id}`,
        paymentNumber: pay.payment_number,
        paidAt: (pay.payment_date || pay.created_at || '').slice(0, 10),
        method: pay.payment_method,
        amount: alloc,
        reference: pay.reference_number || null,
        bankName: chqMatch?.bank_name || pay.bank_account_name || null,
        notes: pay.notes || null,
        status: pay.status || 'posted',
      })
      paymentsByPurchaseId.set(pur.id, list)
    }
  }

  const returnsForVendor = getAllLocalReturns().filter(
    (r) => r.header.vendor_id === vendorId && r.header.status === 'posted'
  )
  const nowMs = Date.now()

  const purchaseRows: SupplierAccountPurchaseRow[] = Array.from(purMap.values())
    .filter((p) => p.statusStr !== 'draft' && p.statusStr !== 'cancelled')
    .map((p) => {
      const pDateMs = p.purchaseDate ? new Date(p.purchaseDate).getTime() : nowMs
      const daysOutstanding = Math.max(0, Math.floor((nowMs - pDateMs) / 86_400_000))
      const agingBucket = resolveAgingBucket(daysOutstanding)

      const linkedPays = paymentsByPurchaseId.get(p.id) || []
      const combinedPayments = [...linkedPays]
      for (const dp of p.directPayments) {
        const dup = linkedPays.some(
          (lp) =>
            Math.abs(lp.amount - dp.amount) < 0.01 &&
            lp.method === dp.method &&
            lp.paidAt === dp.paidAt
        )
        if (!dup) combinedPayments.push(dp)
      }
      combinedPayments.sort(
        (a, b) => new Date(b.paidAt || 0).getTime() - new Date(a.paidAt || 0).getTime()
      )

      const balance = Math.max(0, Number(p.balanceAmount || 0))
      const paid = Math.max(0, Number(p.paidAmount || 0))
      const status: SupplierAccountPurchaseRow['status'] =
        p.statusStr === 'reversed'
          ? 'reversed'
          : balance <= 0.01
            ? 'paid'
            : paid > 0.01
              ? 'partial'
              : 'unpaid'

      return {
        id: p.id,
        purchaseNumber: p.purchaseNumber,
        vendorInvoiceNumber: p.vendorInvoiceNumber,
        purchaseDate: p.purchaseDate,
        dueDate: p.dueDate,
        paymentType: p.paymentType,
        grandTotal: p.grandTotal,
        returnedAmount: p.returnedAmount,
        paidAmount: paid,
        balanceAmount: balance,
        daysOutstanding,
        agingBucket,
        status,
        payments: combinedPayments,
        items: p.items,
      }
    })
    .sort((a, b) => (b.purchaseDate || '').localeCompare(a.purchaseDate || ''))

  const aging = { total: 0, current: 0, bucket31_60: 0, bucket61_90: 0, bucket91_120: 0, over120: 0 }
  for (const pur of purchaseRows) {
    if (pur.status === 'reversed' || pur.balanceAmount <= 0) continue
    aging.total += pur.balanceAmount
    if (pur.agingBucket === 'Current') aging.current += pur.balanceAmount
    else if (pur.agingBucket === '31-60') aging.bucket31_60 += pur.balanceAmount
    else if (pur.agingBucket === '61-90') aging.bucket61_90 += pur.balanceAmount
    else if (pur.agingBucket === '91-120') aging.bucket91_120 += pur.balanceAmount
    else aging.over120 += pur.balanceAmount
  }

  const openBills = purchaseRows.filter((p) => p.status !== 'reversed' && p.balanceAmount > 0.01)
  const latestBillDays =
    openBills.length > 0 ? Math.min(...openBills.map((b) => b.daysOutstanding)) : null

  const totalPurchased =
    purchaseRows.length > 0
      ? purchaseRows.reduce((s, p) => s + p.grandTotal, 0)
      : Number(balanceRow?.purchase_balance || 0)
  const totalReturned = Math.max(
    returnsForVendor.reduce((s, r) => s + Number(r.header.balance_adjustment || r.header.grand_total || 0), 0),
    Number(balanceRow?.purchase_return_balance || 0)
  )
  const totalPaid = Math.max(
    purchaseRows.reduce((s, p) => s + p.paidAmount, 0),
    Number(balanceRow?.payment_balance || 0)
  )
  const rawOutstanding =
    balanceRow !== undefined
      ? Number(balanceRow.total_outstanding || 0)
      : aging.total
  const totalOutstanding = Math.max(0, rawOutstanding)
  const supplierAdvance =
    balanceRow?.supplier_advance !== undefined && Number(balanceRow.supplier_advance) > 0
      ? Number(balanceRow.supplier_advance)
      : rawOutstanding < 0
        ? Math.abs(rawOutstanding)
        : 0

  let vendorNotes: Array<{
    id: string
    date: string
    type: string
    direction: 'debit' | 'credit'
    reference: string
    amount: number
    notes: string
  }> = []
  try {
    const rawNotes = localStorage.getItem('bb_debit_credit_notes_list')
    if (rawNotes) {
      const parsed = JSON.parse(rawNotes) as Array<{
        id: string
        entity_type: string
        entity_id: string
        note_type: string
        note_number?: string
        note_date?: string
        status: string
        amount: number
        reason?: string
      }>
      vendorNotes = parsed
        .filter((n) => n.entity_type === 'vendor' && n.entity_id === vendorId && n.status === 'posted')
        .map((n) => ({
          id: n.id,
          date: n.note_date || '',
          type: n.note_type === 'debit_note' ? 'Debit Note' : 'Credit Note',
          direction: n.note_type === 'debit_note' ? ('debit' as const) : ('credit' as const),
          reference: n.note_number || n.note_type.toUpperCase(),
          amount: Number(n.amount || 0),
          notes: n.reason || 'Supplier ledger note',
        }))
    }
  } catch (err) {
    console.warn('Could not read vendor adjustment notes from localStorage:', err)
  }

  const adjustments = [
    ...returnsForVendor.map((ret) => ({
      id: `pret-${ret.header.id}`,
      date: ret.header.return_date,
      type: 'Purchase Return',
      direction: 'debit' as const,
      reference: ret.header.return_number,
      amount: Number(ret.header.grand_total || 0),
      notes: ret.header.reason || ret.header.notes || 'Supplier return',
    })),
    ...vendorNotes,
  ].sort((a, b) => (b.date || '').localeCompare(a.date || ''))

  return {
    vendorId,
    vendorCode: balanceRow?.vendor_code || 'VEND',
    vendorName: balanceRow?.vendor_name || 'Supplier',
    phone: balanceRow?.phone || '—',
    email: balanceRow?.email || '—',
    openingBalance: Number(balanceRow?.opening_balance || 0),
    supplierAdvance,
    totalPurchased,
    totalReturned,
    totalPaid,
    totalOutstanding,
    overdueAmount: Number(balanceRow?.overdue_amount || 0),
    outstandingBillCount: openBills.length,
    latestBillDays,
    aging: {
      total: aging.total > 0 ? aging.total : totalOutstanding,
      current: aging.current,
      bucket31_60: aging.bucket31_60,
      bucket61_90: aging.bucket61_90,
      bucket91_120: aging.bucket91_120,
      over120: aging.over120,
    },
    purchases: purchaseRows,
    payments: vendorPayments,
    outboundCheques: vendorCheques,
    adjustments,
  }
}


// ============================================================================
// 4. Direct Incomes & Expenses
// ============================================================================

const STORAGE_KEY_INCOME_EXPENSE = 'bb_income_expense_entries_v1'

export function getStoredIncomeExpenseEntries(): IncomeAndExpenseEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_INCOME_EXPENSE)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed as IncomeAndExpenseEntry[]
    }
  } catch (err) {
    console.warn('Could not read income/expense entries from localStorage:', err)
  }
  return []
}

export function saveStoredIncomeExpenseEntries(list: IncomeAndExpenseEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_INCOME_EXPENSE, JSON.stringify(list))
  } catch (err) {
    console.warn('Could not save income/expense entries to localStorage:', err)
  }
}

export async function fetchIncomeExpenseEntries(
  type?: 'income' | 'expense',
  limit = 100
): Promise<IncomeAndExpenseEntry[]> {
  if (!isBackendOffline()) {
    const companyId = await currentCompanyId()
    let query = getTable('income_and_expense_entries')
      .select('*')
      .eq('company_id', companyId)
      .order('entry_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(limit)

    if (type) {
      query = query.eq('transaction_type', type)
    }

    const [{ data: rows, error }, { data: coaRows }, { data: brRows }] = await Promise.all([
      query,
      getTable('chart_of_accounts').select('id, account_name, account_code').eq('company_id', companyId),
      getTable('branches').select('id, name').eq('company_id', companyId),
    ])

    if (error) {
      console.error('fetchIncomeExpenseEntries failed:', error)
      throw new Error(error.message)
    }

    const coaMap = new Map(
      ((coaRows ?? []) as unknown as Array<{ id: string; account_name: string; account_code: string }>).map(
        (a) => [a.id, a]
      )
    )
    const brMap = new Map(
      ((brRows ?? []) as unknown as Array<{ id: string; name: string }>).map((b) => [b.id, b])
    )

    return ((rows ?? []) as unknown as IncomeAndExpenseEntry[]).map((row) => {
      const catAcc = coaMap.get(row.category_account_id)
      const paidAcc = coaMap.get(row.paid_through_account_id)
      const br = brMap.get(row.branch_id)
      return {
        ...row,
        amount: Number(row.amount || 0),
        category_account: catAcc
          ? { id: catAcc.id, account_name: catAcc.account_name, account_code: catAcc.account_code }
          : undefined,
        paid_through_account: paidAcc
          ? { id: paidAcc.id, account_name: paidAcc.account_name, account_code: paidAcc.account_code }
          : undefined,
        branch: br ? { id: br.id, name: br.name } : undefined,
      }
    })
  }

  const localEntries = getStoredIncomeExpenseEntries()
  return localEntries
    .filter((e) => !type || e.transaction_type === type)
    .sort((a, b) => new Date(b.created_at || b.entry_date).getTime() - new Date(a.created_at || a.entry_date).getTime())
    .slice(0, limit)
}

export async function createAndPostIncomeExpense(payload: {
  branch_id: string
  transaction_type: 'income' | 'expense'
  category_account_id: string
  paid_through_account_id: string
  amount: number
  payee_or_payer: string
  payment_mode?: 'cash' | 'bank_transfer' | 'cheque' | 'card'
  reference_number?: string
  notes?: string
}): Promise<{ success: boolean; entry_number: string; status: string }> {
  const existing = getStoredIncomeExpenseEntries()
  const prefix = payload.transaction_type === 'expense' ? 'EXP-' : 'INC-'
  const entryNumber = `${prefix}${new Date().getFullYear()}-${String(existing.length + 1).padStart(4, '0')}`
  const nowIso = new Date().toISOString()
  const entryDate = nowIso.slice(0, 10)
  const paymentMode = payload.payment_mode || 'cash'
  const newId = `ie-${Date.now()}`

  const coaList = getStoredChartAccountsList()
  const catAcc = coaList.find((a) => a.id === payload.category_account_id)
  const paidAcc = coaList.find((a) => a.id === payload.paid_through_account_id)
  const branchState = useBranchStore.getState()
  const branchName =
    (branchState.branchId === payload.branch_id ? branchState.branchName : null) || 'Main Store'

  const localEntry: IncomeAndExpenseEntry = {
    id: newId,
    company_id: 'company-babybloom',
    branch_id: payload.branch_id,
    entry_number: entryNumber,
    transaction_type: payload.transaction_type,
    entry_date: entryDate,
    amount: Number(payload.amount || 0),
    payee_or_payer: payload.payee_or_payer,
    payment_mode: paymentMode,
    reference_number: payload.reference_number || undefined,
    status: 'posted',
    notes: payload.notes || undefined,
    category_account_id: payload.category_account_id,
    paid_through_account_id: payload.paid_through_account_id,
    created_at: nowIso,
    category_account: catAcc
      ? { id: catAcc.id, account_name: catAcc.account_name, account_code: catAcc.account_code }
      : undefined,
    paid_through_account: paidAcc
      ? { id: paidAcc.id, account_name: paidAcc.account_name, account_code: paidAcc.account_code }
      : undefined,
    branch: { id: payload.branch_id, name: branchName },
  }

  let finalEntryNumber = entryNumber
  let finalEntryId = newId

  if (!isBackendOffline()) {
    const createRes = await callRpc<{ id: string; entry_number: string }>('create_income_expense_entry', {
      p_entry: {
        branch_id: payload.branch_id,
        transaction_type: payload.transaction_type,
        entry_date: entryDate,
        category_account_id: payload.category_account_id,
        paid_through_account_id: payload.paid_through_account_id,
        amount: payload.amount,
        payee_or_payer: payload.payee_or_payer,
        payment_mode: paymentMode,
        reference_number: payload.reference_number || null,
        notes: payload.notes || null,
      },
    })
    if (createRes.error || !createRes.data) {
      console.error('create_income_expense_entry failed:', createRes.error)
      throw new Error(createRes.error?.message || 'Failed to create income/expense entry')
    }

    finalEntryId = createRes.data.id

    const postRes = await callRpc<{ success: boolean; entry_number: string; status: string }>(
      'post_income_expense',
      { p_entry_id: finalEntryId }
    )
    if (postRes.error) {
      console.error('post_income_expense failed:', postRes.error)
      throw new Error(postRes.error.message)
    }
    if (postRes.data?.entry_number) {
      finalEntryNumber = postRes.data.entry_number
    }
  } else {
    saveStoredIncomeExpenseEntries([localEntry, ...existing])
  }

  // 3. If paid using CASH, record against currently active shift
  if (paymentMode === 'cash' && payload.amount > 0) {
    try {
      if (payload.transaction_type === 'expense') {
        await recordActiveShiftTransactionIfCash({
          branch_id: payload.branch_id,
          transaction_type: 'expense',
          direction: 'out',
          amount: payload.amount,
          reason: `Cash Expense - ${finalEntryNumber} (${payload.payee_or_payer})`,
          reference_type: 'expense',
          reference_id: finalEntryId,
          notes: payload.notes || `Paid to ${payload.payee_or_payer}`,
          payment_method: 'cash',
        })
      } else if (payload.transaction_type === 'income') {
        await recordActiveShiftTransactionIfCash({
          branch_id: payload.branch_id,
          transaction_type: 'cash_in',
          direction: 'in',
          amount: payload.amount,
          reason: `Cash Income - ${finalEntryNumber} (${payload.payee_or_payer})`,
          reference_type: 'expense',
          reference_id: finalEntryId,
          notes: payload.notes || `Received from ${payload.payee_or_payer}`,
          payment_method: 'cash',
        })
      }
    } catch {
      // Non-blocking shift recording
    }
  }

  // 4. Register cheque in Cheque Registry if payment_mode === 'cheque'
  if (paymentMode === 'cheque' && Number(payload.amount || 0) > 0) {
    try {
      const chequeNumber = (payload.reference_number || `CHQ-${Date.now().toString().slice(-6)}`).trim()
      const existingCheques = getStoredCheques()
      if (!existingCheques.some((c) => c.cheque_number === chequeNumber && c.reference_id === newId)) {
        saveStoredCheques([
          {
            id: `chq-ie-${Date.now()}`,
            company_id: 'company-babybloom',
            branch_id: payload.branch_id || 'branch-colombo',
            direction: payload.transaction_type === 'income' ? 'inbound' : 'outbound',
            bank_account_id: null,
            cheque_book_id: null,
            cheque_number: chequeNumber,
            payee_payor_name: payload.payee_or_payer,
            bank_name: null,
            amount: Number(payload.amount || 0),
            issue_date: entryDate,
            due_date: entryDate,
            status: 'in_hand',
            deposit_date: null,
            clear_date: null,
            return_reason: null,
            reference_type: 'direct',
            reference_id: newId,
            notes: payload.notes || `${payload.transaction_type === 'income' ? 'Income' : 'Expense'} ${finalEntryNumber}`,
            created_at: nowIso,
            created_by: useAuthStore.getState().user?.id || null,
          },
          ...existingCheques,
        ])
      }
    } catch (err) {
      console.warn('Could not register income/expense cheque locally:', err)
    }
  }

  // 5. Post double-entry lines to General Ledger & update Chart of Accounts
  if (catAcc && paidAcc && catAcc.id !== paidAcc.id && Number(payload.amount || 0) > 0) {
    try {
      const amt = Number(payload.amount || 0)
      const drAcc = payload.transaction_type === 'expense' ? catAcc : paidAcc
      const crAcc = payload.transaction_type === 'expense' ? paidAcc : catAcc
      const narration = `${payload.transaction_type === 'expense' ? 'Direct Expense' : 'Direct Income'} ${finalEntryNumber}: ${payload.payee_or_payer}${payload.notes ? ' — ' + payload.notes : ''}`

      const existingGl = getStoredGlEntries().filter(
        (g) => !(g.reference_type === 'income_expense' && g.reference_id === newId)
      )
      saveStoredGlEntries([
        {
          id: `gl-ie-${newId}-dr`,
          entry_date: entryDate,
          entry_type: payload.transaction_type === 'expense' ? 'direct_expense' : 'direct_income',
          reference_type: 'income_expense',
          reference_id: newId,
          reference_number: finalEntryNumber,
          account_id: drAcc.id,
          account_code: drAcc.account_code,
          account_name: drAcc.account_name,
          account_type: drAcc.account_type,
          normal_balance: drAcc.normal_balance,
          branch_id: payload.branch_id || 'branch-colombo',
          branch_name: branchName,
          debit: amt,
          credit: 0,
          narration,
          created_at: nowIso,
        },
        {
          id: `gl-ie-${newId}-cr`,
          entry_date: entryDate,
          entry_type: payload.transaction_type === 'expense' ? 'direct_expense' : 'direct_income',
          reference_type: 'income_expense',
          reference_id: newId,
          reference_number: finalEntryNumber,
          account_id: crAcc.id,
          account_code: crAcc.account_code,
          account_name: crAcc.account_name,
          account_type: crAcc.account_type,
          normal_balance: crAcc.normal_balance,
          branch_id: payload.branch_id || 'branch-colombo',
          branch_name: branchName,
          debit: 0,
          credit: amt,
          narration,
          created_at: nowIso,
        },
        ...existingGl,
      ])

      drAcc.balance = Number(drAcc.balance || 0) + (drAcc.normal_balance === 'debit' ? amt : -amt)
      crAcc.balance = Number(crAcc.balance || 0) + (crAcc.normal_balance === 'credit' ? amt : -amt)
      saveStoredChartAccountsList(coaList)
    } catch (err) {
      console.warn('Could not sync income/expense GL lines locally:', err)
    }
  }

  // 6. Audit Trail
  await logSystemAction({
    branchId: payload.branch_id,
    eventType: 'other',
    severity: 'info',
    targetTable: 'income_and_expense_entries',
    targetId: newId,
    action: payload.transaction_type === 'expense' ? 'direct_expense_posted' : 'direct_income_posted',
    title: `Posted ${payload.transaction_type === 'expense' ? 'Expense' : 'Income'} Voucher ${finalEntryNumber} (${payload.payee_or_payer})`,
    newValues: {
      entry_number: finalEntryNumber,
      transaction_type: payload.transaction_type,
      amount: payload.amount,
      payment_mode: paymentMode,
      payee_or_payer: payload.payee_or_payer,
    },
  })

  return {
    success: true,
    entry_number: finalEntryNumber,
    status: 'posted',
  }
}

// ============================================================================
// 5. Cash Book & Bank Book
// ============================================================================

export async function fetchCashAndBankAccounts() {
  const isCashOrBank = (acc: { account_code?: string; account_name?: string }) => {
    const code = String(acc.account_code || '')
    const name = String(acc.account_name || '').toLowerCase()
    return (
      code.startsWith('101') ||
      code.startsWith('102') ||
      code === '1000' ||
      code === '1300' ||
      name.includes('cash') ||
      name.includes('bank')
    )
  }
  const toSubtype = (acc: { account_code?: string; account_name?: string }): 'cash' | 'bank' => {
    const code = String(acc.account_code || '')
    const name = String(acc.account_name || '').toLowerCase()
    if (code.startsWith('102') || code.startsWith('103') || code === '1300' || name.includes('bank')) return 'bank'
    return 'cash'
  }

  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId().catch(() => 'company-babybloom')
      const { data, error } = await getTable('chart_of_accounts')
        .select('id, account_code, account_name, account_type')
        .eq('company_id', companyId)
        .eq('account_type', 'asset')
        .order('account_code', { ascending: true })

      if (error) {
        console.error('Failed to fetch cash/bank accounts from chart_of_accounts:', error)
        throw error
      }
      if (data && data.length > 0) {
        const filtered = (data as Array<{ id: string; account_code: string; account_name: string; account_type: string }>).filter(isCashOrBank)
        return filtered.map((row) => ({
          id: row.id,
          account_code: row.account_code,
          account_name: row.account_name,
          subtype: toSubtype(row),
        }))
      }
      return []
    } catch (err) {
      console.error('fetchCashAndBankAccounts failed:', err)
      throw err
    }
  }

  const localCoa = getStoredChartAccountsList().filter((a) => a.account_type === 'asset' && isCashOrBank(a))
  if (localCoa.length > 0) {
    return localCoa
      .sort((a, b) => String(a.account_code).localeCompare(String(b.account_code)))
      .map((a) => ({
        id: a.id,
        account_code: a.account_code,
        account_name: a.account_name,
        subtype: toSubtype(a),
      }))
  }

  return [
    { id: 'acc-cash-colombo', account_code: '1010', account_name: 'Cash Register Float - Colombo', subtype: 'cash' as const },
    { id: 'acc-petty-colombo', account_code: '1015', account_name: 'Petty Cash - Main Office', subtype: 'cash' as const },
    { id: 'acc-combank-main', account_code: '1020', account_name: 'Commercial Bank Operating A/C 8001928374', subtype: 'bank' as const },
    { id: 'acc-hnb-collections', account_code: '1025', account_name: 'HNB Card & Online Collections A/C', subtype: 'bank' as const },
  ]
}

export interface CashBankContraInput {
  transfer_date: string
  direction: 'cash_to_bank' | 'bank_to_cash'
  from_account_id: string
  to_account_id: string
  amount: number
  reference_number: string
  branch_id?: string
  branch_name?: string
  narration: string
}

export async function recordCashBankContraTransfer(input: CashBankContraInput) {
  const amt = Number(input.amount || 0)
  if (amt <= 0) {
    throw new Error('Contra transfer amount must be greater than zero.')
  }

  const entryDate = (input.transfer_date || new Date().toISOString().slice(0, 10)).slice(0, 10)
  const narration = input.narration || `Contra Transfer ${input.reference_number || ''}`.trim()

  if (!isBackendOffline()) {
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    if (!uuidRe.test(input.from_account_id) || !uuidRe.test(input.to_account_id)) {
      throw new Error('Valid Cash and Bank Chart of Accounts are required for a contra transfer.')
    }
    if (input.from_account_id === input.to_account_id) {
      throw new Error('Source and destination accounts cannot be the same.')
    }

    let resolvedBranchId = input.branch_id && uuidRe.test(input.branch_id)
      ? input.branch_id
      : useBranchStore.getState().branchId || ''

    if (!uuidRe.test(resolvedBranchId)) {
      const companyId = await currentCompanyId()
      const { data: brData } = await getTable('branches')
        .select('id')
        .eq('company_id', companyId)
        .eq('is_active', true)
        .order('is_head_office', { ascending: false })
        .limit(1)
      resolvedBranchId = ((brData as Array<{ id?: string }> | null)?.[0]?.id) || ''
    }

    if (!uuidRe.test(resolvedBranchId)) {
      throw new Error('No active branch found for contra transfer.')
    }

    const je = await createJournalEntry({
      branch_id: resolvedBranchId,
      entry_date: entryDate,
      reference_type: 'contra_transfer',
      description: input.reference_number ? `${narration} (${input.reference_number})` : narration,
      lines: [
        {
          account_id: input.to_account_id,
          description: narration,
          debit: amt,
          credit: 0,
        },
        {
          account_id: input.from_account_id,
          description: narration,
          debit: 0,
          credit: amt,
        },
      ],
    })

    const actorId = useAuthStore.getState().user?.id || '00000000-0000-0000-0000-000000000000'
    await postJournalEntryService(je.id, actorId)

    return {
      id: je.id,
      ...input,
      branch_id: resolvedBranchId,
      reference_number: je.entry_number,
      created_at: je.created_at,
    }
  }

  // Offline / demo mode fallback
  const contraRecord = {
    id: `contra-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    ...input,
    created_at: new Date().toISOString(),
  }

  try {
    const existingStr = localStorage.getItem('bb_cash_bank_contra')
    const existing = existingStr ? JSON.parse(existingStr) : []
    existing.unshift(contraRecord)
    localStorage.setItem('bb_cash_bank_contra', JSON.stringify(existing))
  } catch (e) {
    console.warn('Could not persist contra transfer in localStorage', e)
  }

  return contraRecord
}

export async function fetchCashBankLedger(
  branchId: string | null,
  accountId: string,
  dateFrom: string,
  dateTo: string
): Promise<CashBankLedgerReport> {
  if (!isBackendOffline()) {
    const res = await callRpc<CashBankLedgerReport>('get_cash_bank_ledger', {
      p_branch_id: branchId && branchId !== 'all' ? branchId : null,
      p_account_id: accountId,
      p_date_from: dateFrom,
      p_date_to: dateTo,
    })

    if (res.error || !res.data) {
      console.error('fetchCashBankLedger remote RPC failed:', res.error)
      throw new Error(res.error?.message || 'Failed to load cash/bank ledger')
    }
    return res.data
  }

  const matchedCoa = getStoredChartAccountsList().find((a) => a.id === accountId)
  const isPetty =
    accountId.includes('petty') ||
    matchedCoa?.account_code === '1015' ||
    Boolean(matchedCoa?.account_name?.toLowerCase().includes('petty'))
  const isCash = matchedCoa
    ? String(matchedCoa.account_code).startsWith('101') ||
      matchedCoa.account_code === '1000' ||
      Boolean(matchedCoa.account_name?.toLowerCase().includes('cash'))
    : accountId.includes('cash') ||
      accountId.includes('petty') ||
      accountId === 'acc-cash-colombo' ||
      accountId === 'acc-petty-colombo'

  const account_code =
    matchedCoa?.account_code ||
    (isPetty ? '1015' : isCash ? '1010' : accountId === 'acc-hnb-collections' ? '1025' : '1020')
  const account_name =
    matchedCoa?.account_name ||
    (isPetty
      ? 'Petty Cash - Main Office'
      : isCash
      ? 'Cash Register Float - Colombo'
      : accountId === 'acc-hnb-collections'
      ? 'HNB Card & Online Collections A/C'
      : 'Commercial Bank Operating A/C 8001928374')
  const subtype = isCash ? 'cash' : 'bank'

  const opening_balance = isCash ? 0 : 0

  // Aggregate real live transactions for Cash Book / Bank Book
  const baseTxList: CashBankLedgerTransaction[] = []
  const seenRefs = new Set<string>()
  const inDateRange = (d?: string | null) => {
    const clean = (d || '').slice(0, 10)
    if (!clean) return false
    if (dateFrom && clean < dateFrom) return false
    if (dateTo && clean > dateTo) return false
    return true
  }

  // 1. Live Sales Invoices (Cash sales -> Cash Book, Card/Bank sales -> Bank Book)
  try {
    const storedInvs = getStoredInvoices()
    const storedMap = new Map(storedInvs.map(s => [s.header.id, s]))
    const invPage = await listInvoices({
      page: 1,
      pageSize: 400,
      dateFrom,
      dateTo,
      branchId: branchId && branchId !== 'all' ? branchId : undefined,
    }).catch(() => ({ rows: storedInvs.map(s => s.header), count: storedInvs.length }))

    for (const inv of invPage.rows || []) {
      if (inv.status === 'cancelled' || inv.status === 'draft' || inv.status === 'held') continue
      const invDate = (inv.invoice_date || '').slice(0, 10)
      if (!inDateRange(invDate)) continue
      if (branchId && branchId !== 'all' && inv.branch_id && inv.branch_id !== branchId) continue

      const storedRec = storedMap.get(inv.id)
      const payments = storedRec?.payments ?? []
      let cashAmt = 0
      let bankAmt = 0
      if (payments.length > 0) {
        for (const pm of payments) {
          if (pm.payment_method === 'cash') cashAmt += Number(pm.amount || 0)
          else if (pm.payment_method === 'card' || pm.payment_method === 'bank_transfer') bankAmt += Number(pm.amount || 0)
        }
      } else {
        const paid = Number(inv.paid_amount ?? 0)
        const invType = String(inv.invoice_type || 'cash').toLowerCase()
        if (paid > 0) {
          if (invType.includes('card') || invType.includes('bank')) bankAmt = paid
          else if (!invType.includes('credit')) cashAmt = paid
        }
      }

      const amt = isCash ? cashAmt : bankAmt
      if (amt > 0) {
        const refKey = `inv-${inv.invoice_number}-${isCash ? 'cash' : 'bank'}`
        if (!seenRefs.has(refKey)) {
          seenRefs.add(refKey)
          baseTxList.push({
            id: `tx-inv-${inv.id}`,
            entry_date: invDate,
            entry_type: isCash ? 'pos_cash_sales' : 'card_settlement',
            reference_type: 'invoice',
            reference_number: inv.invoice_number,
            inflow: amt,
            outflow: 0,
            narration: `${isCash ? 'POS Cash Sale' : 'POS Card/Bank Sale'} — ${inv.customer_name || 'Walk-In Customer'}`,
            branch_name: inv.branch_name || 'Main Flagship Store - Colombo 03',
            running_balance: 0,
          })
        }
      }
    }
  } catch (err) {
    console.warn('Could not aggregate POS invoices for cash/bank ledger:', err)
  }

  // 2. Customer Payment Receipts (Cash / Bank Transfer settlements)
  try {
    const receipts = getStoredCustomerReceipts()
    for (const rec of receipts) {
      if (rec.status !== 'posted') continue
      const rDate = (rec.receipt_date || rec.created_at || '').slice(0, 10)
      if (!inDateRange(rDate)) continue
      if (branchId && branchId !== 'all' && rec.branch_id && rec.branch_id !== branchId) continue
      const pm = String(rec.payment_method || '').toLowerCase()
      const matchesBook = isCash ? pm === 'cash' : (pm === 'bank_transfer' || pm === 'card')
      if (!matchesBook) continue
      const refKey = `rec-${rec.receipt_number || rec.id}`
      if (seenRefs.has(refKey)) continue
      seenRefs.add(refKey)

      baseTxList.push({
        id: `tx-rec-${rec.id}`,
        entry_date: rDate,
        entry_type: 'customer_receipt',
        reference_type: 'receipt',
        reference_number: rec.receipt_number,
        inflow: Number(rec.amount || 0),
        outflow: 0,
        narration: rec.notes || `Customer Settlement (${rec.payment_method.replace('_', ' ').toUpperCase()})`,
        branch_name: rec.branch_id === 'branch-kandy' ? 'Kandy City Centre Branch' : 'Main Flagship Store - Colombo 03',
        running_balance: 0,
      })
    }
  } catch (err) {
    console.warn('Could not aggregate customer receipts for cash/bank ledger:', err)
  }

  // 3. Supplier Payments & Cash/Bank Purchases (Outflows)
  try {
    const supPayments = getStoredSupplierPayments()
    for (const sp of supPayments) {
      if (sp.status !== 'posted') continue
      const sDate = (sp.payment_date || '').slice(0, 10)
      if (!inDateRange(sDate)) continue
      if (branchId && branchId !== 'all' && (sp as { branch_id?: string }).branch_id && (sp as { branch_id?: string }).branch_id !== branchId) continue
      const pm = String(sp.payment_method || '').toLowerCase()
      const matchesBook = isCash ? pm === 'cash' : (pm === 'bank_transfer' || pm === 'bank' || pm === 'card' || pm === 'online')
      if (!matchesBook) continue
      const refKey = `sp-${sp.payment_number || sp.id}`
      if (seenRefs.has(refKey)) continue
      seenRefs.add(refKey)

      baseTxList.push({
        id: `tx-sp-${sp.id}`,
        entry_date: sDate,
        entry_type: 'supplier_payment',
        reference_type: 'payment',
        reference_number: sp.payment_number,
        inflow: 0,
        outflow: Number(sp.amount || 0),
        narration: sp.notes || `Supplier Payment — ${sp.vendor_name || 'Vendor'}`,
        branch_name: sp.branch_name || 'Main Flagship Store - Colombo 03',
        running_balance: 0,
      })
    }

    for (const pur of getAllLocalPurchases()) {
      if (pur.header.status !== 'posted') continue
      const pDate = (pur.header.purchase_date || '').slice(0, 10)
      if (!inDateRange(pDate)) continue
      if (branchId && branchId !== 'all' && pur.header.branch_id && pur.header.branch_id !== branchId) continue
      const paidAmt = Number(pur.header.paid_amount || 0)
      if (paidAmt <= 0) continue
      const pm = String(pur.payments?.[0]?.payment_method || 'cash').toLowerCase()
      const matchesBook = isCash ? pm === 'cash' : (pm === 'bank_transfer' || pm === 'bank' || pm === 'card')
      if (!matchesBook) continue
      const refKey = `pur-${pur.header.purchase_number}`
      if (seenRefs.has(refKey)) continue
      seenRefs.add(refKey)

      baseTxList.push({
        id: `tx-pur-${pur.header.id}`,
        entry_date: pDate,
        entry_type: 'supplier_payment',
        reference_type: 'purchase',
        reference_number: pur.header.purchase_number,
        inflow: 0,
        outflow: paidAmt,
        narration: `GRN Payment (${pur.header.vendor_name || 'Supplier'}) — ${pur.header.purchase_number}`,
        branch_name: pur.header.branch_name || 'Main Flagship Store - Colombo 03',
        running_balance: 0,
      })
    }
  } catch (err) {
    console.warn('Could not aggregate supplier payments for cash/bank ledger:', err)
  }

  // 4. Direct Income & Operating Expenses (Supabase + localStorage)
  try {
    const ieEntries = await fetchIncomeExpenseEntries(undefined, 300).catch(() => [])
    for (const ie of ieEntries) {
      const ieDate = (ie.entry_date || ie.created_at || '').slice(0, 10)
      if (!inDateRange(ieDate)) continue
      if (branchId && branchId !== 'all' && ie.branch_id && ie.branch_id !== branchId) continue
      const ieExtra = ie as unknown as {
        payment_method?: string
        voucher_number?: string
        entry_type?: string
        description?: string
        account?: { account_name?: string }
      }
      const pm = String(ie.payment_mode || ieExtra.payment_method || 'cash').toLowerCase()
      const matchesBook = isCash ? pm === 'cash' : (pm === 'bank_transfer' || pm === 'bank' || pm === 'card')
      if (!matchesBook) continue
      const ref = ie.entry_number || ieExtra.voucher_number || ie.id
      const refKey = `ie-${ref}`
      if (seenRefs.has(refKey)) continue
      seenRefs.add(refKey)

      const isInc = (ie.transaction_type || ieExtra.entry_type) === 'income'
      baseTxList.push({
        id: `tx-ie-${ie.id}`,
        entry_date: ieDate,
        entry_type: isInc ? 'direct_income' : 'direct_expense',
        reference_type: 'voucher',
        reference_number: ref,
        inflow: isInc ? Number(ie.amount || 0) : 0,
        outflow: !isInc ? Number(ie.amount || 0) : 0,
        narration: ie.notes || ieExtra.description || `${ie.payee_or_payer || ''} (${ie.category_account?.account_name || ieExtra.account?.account_name || (isInc ? 'Direct Income' : 'Direct Expense')})`.trim(),
        branch_name: ie.branch?.name || 'Main Flagship Store - Colombo 03',
        running_balance: 0,
      })
    }
  } catch (err) {
    console.warn('Could not aggregate income/expense entries for cash/bank ledger:', err)
  }

  // Integrate local direct income/expense vouchers (legacy key if any)
  try {
    const rawDirect = localStorage.getItem('bb_direct_income_expense_vouchers')
    if (rawDirect) {
      const parsed = JSON.parse(rawDirect)
      if (Array.isArray(parsed)) {
        parsed.forEach((v: {
          id?: string
          entry_date?: string
          date?: string
          payment_method?: string
          paid_through_account?: string
          voucher_number?: string
          voucher_type?: string
          type?: string
          amount?: number
          description?: string
          category?: string
          branch_name?: string
        }, idx: number) => {
          const vDate = (v.entry_date || v.date || dateTo).slice(0, 10)
          if (!inDateRange(vDate)) return
          const isVoucherCash = v.payment_method === 'cash' || v.paid_through_account?.toLowerCase().includes('cash')
          const isVoucherBank = v.payment_method === 'bank_transfer' || v.paid_through_account?.toLowerCase().includes('bank')

          if ((isCash && isVoucherCash) || (!isCash && isVoucherBank)) {
            const ref = v.voucher_number || `VOUCH-${1000 + idx}`
            const refKey = `ie-${ref}`
            if (seenRefs.has(refKey)) return
            seenRefs.add(refKey)
            const isInc = v.voucher_type === 'income' || v.type === 'income'
            baseTxList.push({
              id: `direct-tx-${v.id || idx}`,
              entry_date: vDate,
              entry_type: isInc ? 'direct_income' : 'direct_expense',
              reference_type: 'voucher',
              reference_number: ref,
              inflow: isInc ? Number(v.amount || 0) : 0,
              outflow: !isInc ? Number(v.amount || 0) : 0,
              narration: v.description || v.category || (isInc ? 'Direct Sundry Income' : 'Direct Operating Expense'),
              branch_name: v.branch_name || 'Main Flagship Store - Colombo 03',
              running_balance: 0,
            })
          }
        })
      }
    }
  } catch (err) {
    console.warn('Could not aggregate legacy direct vouchers for cash/bank ledger:', err)
  }

  // Integrate local contra transfers
  try {
    const rawContra = localStorage.getItem('bb_cash_bank_contra')
    if (rawContra) {
      const parsed = JSON.parse(rawContra)
      if (Array.isArray(parsed)) {
        parsed.forEach((c: {
          id?: string
          transfer_date?: string
          direction?: string
          reference_number?: string
          amount?: number
          narration?: string
          branch_name?: string
        }, idx: number) => {
          const cDate = (c.transfer_date || dateTo).slice(0, 10)
          if (!inDateRange(cDate)) return
          const isCashToBank = c.direction === 'cash_to_bank'
          if (isCash) {
            baseTxList.push({
              id: `contra-${c.id || idx}`,
              entry_date: cDate,
              entry_type: 'contra_transfer',
              reference_type: 'contra',
              reference_number: c.reference_number || `CONTRA-${idx + 1}`,
              inflow: isCashToBank ? 0 : Number(c.amount || 0),
              outflow: isCashToBank ? Number(c.amount || 0) : 0,
              narration: c.narration || (isCashToBank ? 'Cash Deposited to Bank' : 'Cash Withdrawn from Bank'),
              branch_name: c.branch_name || 'Main Flagship Store - Colombo 03',
              running_balance: 0,
            })
          } else {
            baseTxList.push({
              id: `contra-${c.id || idx}`,
              entry_date: cDate,
              entry_type: 'contra_transfer',
              reference_type: 'contra',
              reference_number: c.reference_number || `CONTRA-${idx + 1}`,
              inflow: isCashToBank ? Number(c.amount || 0) : 0,
              outflow: isCashToBank ? 0 : Number(c.amount || 0),
              narration: c.narration || (isCashToBank ? 'Cash Deposit Received from Cash Drawer' : 'Cash Withdrawal to Cash Drawer'),
            branch_name: c.branch_name || 'Main Flagship Store - Colombo 03',
            running_balance: 0,
          })
          }
        })
      }
    }
  } catch (err) {
    console.warn('Could not aggregate contra transfers for cash/bank ledger:', err)
  }

  // 5. Petty Cash Vouchers & Imprest Replenishments
  try {
    if (isCash) {
      for (const pcv of getStoredPettyCashVouchers()) {
        if (pcv.status !== 'posted') continue
        const pDate = (pcv.voucher_date || '').slice(0, 10)
        if (!inDateRange(pDate)) continue
        const refKey = `pcv-${pcv.voucher_number}`
        if (seenRefs.has(refKey)) continue
        seenRefs.add(refKey)
        baseTxList.push({
          id: `tx-pcv-${pcv.id}`,
          entry_date: pDate,
          entry_type: 'petty_cash',
          reference_type: 'voucher',
          reference_number: pcv.voucher_number,
          inflow: 0,
          outflow: Number(pcv.amount || 0),
          narration: `Petty Cash (${pcv.payee}) — ${pcv.description}`,
          branch_name: pcv.branch_name || 'Main Flagship Store - Colombo 03',
          running_balance: 0,
        })
      }
    }
    for (const rep of getStoredImprestReplenishments()) {
      if (rep.status !== 'posted') continue
      const rDate = (rep.replenishment_date || '').slice(0, 10)
      if (!inDateRange(rDate)) continue
      const refKey = `rep-${rep.replenishment_number}`
      if (seenRefs.has(refKey)) continue
      seenRefs.add(refKey)
      baseTxList.push({
        id: `tx-rep-${rep.id}`,
        entry_date: rDate,
        entry_type: 'contra_transfer',
        reference_type: 'replenishment',
        reference_number: rep.replenishment_number,
        inflow: isCash ? Number(rep.amount || 0) : 0,
        outflow: isCash ? 0 : Number(rep.amount || 0),
        narration: `Imprest Replenishment — ${rep.notes || rep.source_account_name || 'Bank Float'}`,
        branch_name: rep.branch_name || 'Main Flagship Store - Colombo 03',
        running_balance: 0,
      })
    }

    // 6. Cleared Cheques -> Bank Book Inflows (inbound) & Outflows (outbound)
    if (!isCash) {
      for (const chq of getStoredCheques()) {
        if (chq.status !== 'cleared') continue
        const cDate = (chq.clear_date || chq.deposit_date || chq.issue_date || '').slice(0, 10)
        if (!inDateRange(cDate)) continue
        if (branchId && branchId !== 'all' && chq.branch_id && chq.branch_id !== branchId) continue
        const refKey = `chq-${chq.cheque_number || chq.id}`
        if (seenRefs.has(refKey)) continue
        seenRefs.add(refKey)

        const isInbound = chq.direction === 'inbound'
        baseTxList.push({
          id: `tx-chq-${chq.id}`,
          entry_date: cDate,
          entry_type: 'cheque_clear',
          reference_type: 'cheque',
          reference_number: chq.cheque_number,
          inflow: isInbound ? Number(chq.amount || 0) : 0,
          outflow: !isInbound ? Number(chq.amount || 0) : 0,
          narration: `Cleared ${isInbound ? 'Inbound' : 'Outbound'} Cheque — ${chq.payee_payor_name}`,
          branch_name: chq.branch_id === 'branch-kandy' ? 'Kandy City Centre Branch' : 'Main Flagship Store - Colombo 03',
          running_balance: 0,
        })
      }
    }
  } catch (err) {
    console.warn('Could not aggregate petty cash or cleared cheques for cash/bank ledger:', err)
  }

  // Sort chronologically
  baseTxList.sort((a, b) => new Date(a.entry_date).getTime() - new Date(b.entry_date).getTime())

  // Calculate running balances and totals
  let curRunning = opening_balance
  let total_inflow = 0
  let total_outflow = 0

  const computedTransactions = baseTxList.map((tx) => {
    const inf = Number(tx.inflow) || 0
    const outf = Number(tx.outflow) || 0
    total_inflow += inf
    total_outflow += outf
    curRunning = curRunning + inf - outf
    return {
      ...tx,
      running_balance: curRunning,
    }
  })

  return {
    account_id: accountId,
    account_code,
    account_name,
    subtype,
    opening_balance,
    total_inflow,
    total_outflow,
    closing_balance: curRunning,
    transactions: computedTransactions,
  }
}

// ============================================================================
// 6. Bank Reconciliation Engine
// ============================================================================

export async function fetchBankAccountsLookup() {
  if (!isBackendOffline()) {
    const companyId = await currentCompanyId()
    const [{ data, error }, { data: bankRows }] = await Promise.all([
      getTable('bank_accounts')
        .select('id, account_number, account_name, ledger_account_id, bank_id, deleted_at')
        .eq('company_id', companyId)
        .eq('is_active', true),
      getTable('banks').select('id, name').eq('company_id', companyId),
    ])

    if (error) {
      console.error('Failed to fetch bank accounts:', error)
      throw new Error(error.message)
    }

    const bankMap = new Map(
      ((bankRows ?? []) as unknown as Array<{ id: string; name: string }>).map((b) => [b.id, b.name])
    )

    return ((data ?? []) as unknown as Array<{
      id: string
      account_number: string
      account_name: string
      ledger_account_id?: string | null
      bank_id?: string | null
      deleted_at?: string | null
    }>)
      .filter((row) => !row.deleted_at)
      .map((row) => ({
      id: row.id,
      bank_name: (row.bank_id ? bankMap.get(row.bank_id) : undefined) || row.account_name,
      account_number: row.account_number,
      account_name: row.account_name,
      gl_account_id: row.ledger_account_id ?? undefined,
    }))
  }

  const coaBanks = (await fetchCashAndBankAccounts()).filter((a) => a.subtype === 'bank')
  if (coaBanks.length > 0) {
    return coaBanks.map((b) => ({
      id: b.id,
      bank_name: b.account_name,
      account_number: b.account_code,
      account_name: b.account_name,
      gl_account_id: b.id,
    }))
  }

  return MOCK_BANK_ACCOUNTS.map((b) => ({
    id: b.id,
    bank_name: b.bank_name,
    account_number: b.account_number,
    account_name: b.account_name,
    gl_account_id: b.id,
  }))
}

export async function fetchBankStatements(bankAccountId: string): Promise<BankStatement[]> {
  let localStmts: BankStatement[] = []
  try {
    const raw = localStorage.getItem('bb_bank_statements')
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) {
        localStmts = parsed.filter((s: BankStatement) => !bankAccountId || s.bank_account_id === bankAccountId)
      }
    }
  } catch (err) {
    console.warn('Could not read bank statements from localStorage:', err)
  }

  if (!isBackendOffline()) {
    const companyId = await currentCompanyId()
    const { data, error } = await getTable('bank_statements')
      .select('*')
      .eq('company_id', companyId)
      .eq('bank_account_id', bankAccountId)
      .order('statement_date', { ascending: false })

    if (error) {
      console.error('fetchBankStatements failed:', error)
      throw new Error(error.message)
    }
    return (data ?? []) as unknown as BankStatement[]
  }

  return localStmts.sort((a, b) => (b.statement_date || '').localeCompare(a.statement_date || ''))
}

export async function createBankStatement(payload: {
  bank_account_id: string
  statement_date: string
  opening_balance: number
  closing_balance: number
}): Promise<BankStatement> {
  let newStmt: BankStatement = {
    id: `stmt-${Date.now()}`,
    company_id: 'company-babybloom',
    bank_account_id: payload.bank_account_id,
    statement_date: payload.statement_date,
    opening_balance: payload.opening_balance,
    closing_balance: payload.closing_balance,
    status: 'open',
    created_at: new Date().toISOString(),
  }

  if (!isBackendOffline()) {
    const res = await callRpc<BankStatement>('create_bank_statement', {
      p_bank_account_id: payload.bank_account_id,
      p_statement_date: payload.statement_date,
      p_opening_balance: payload.opening_balance,
      p_closing_balance: payload.closing_balance,
    })

    if (res.error || !res.data) {
      console.error('createBankStatement RPC failed:', res.error)
      throw new Error(res.error?.message || 'Failed to create bank statement')
    }
    newStmt = res.data
  } else {
    try {
      const raw = localStorage.getItem('bb_bank_statements')
      const parsed = raw ? JSON.parse(raw) : []
      const next = Array.isArray(parsed) ? [newStmt, ...parsed.filter((s: BankStatement) => s.id !== newStmt.id)] : [newStmt]
      localStorage.setItem('bb_bank_statements', JSON.stringify(next))
    } catch (err) {
      console.warn('Could not save bank statement locally:', err)
    }
  }

  await logSystemAction({
    eventType: 'other',
    severity: 'info',
    targetTable: 'bank_statements',
    targetId: newStmt.id,
    action: 'bank_statement_created',
    title: `Created Bank Statement for ${payload.statement_date} (Closing: Rs. ${Number(payload.closing_balance).toLocaleString()})`,
    newValues: {
      bank_account_id: payload.bank_account_id,
      statement_date: payload.statement_date,
      opening_balance: payload.opening_balance,
      closing_balance: payload.closing_balance,
    },
  })

  return newStmt
}

export async function fetchUnreconciledGLTransactions(
  glAccountId: string,
  statementDate: string
): Promise<GeneralLedgerEntry[]> {
  if (!isBackendOffline()) {
    const companyId = await currentCompanyId()
    const { data, error } = await getTable('general_ledger_entries')
      .select('*')
      .eq('company_id', companyId)
      .eq('account_id', glAccountId)
      .lte('entry_date', statementDate)
      .order('entry_date', { ascending: true })

    if (error) {
      console.error('fetchUnreconciledGLTransactions failed:', error)
      throw new Error(error.message)
    }
    return (data ?? []) as unknown as GeneralLedgerEntry[]
  }

  // Pull real live Bank Book transactions up to statementDate
  const bankReport = await fetchCashBankLedger(null, glAccountId, '2000-01-01', statementDate)
  const fromBankBook: GeneralLedgerEntry[] = (bankReport.transactions || []).map((tx) => ({
    id: tx.id,
    company_id: 'company-babybloom',
    branch_id: 'branch-colombo',
    entry_date: tx.entry_date,
    entry_type: tx.entry_type,
    reference_type: tx.reference_type,
    reference_id: tx.id,
    reference_number: tx.reference_number,
    account_id: glAccountId,
    debit_amount: Number(tx.inflow || 0),
    credit_amount: Number(tx.outflow || 0),
    narration: tx.narration,
    created_at: tx.entry_date,
  }))

  // Also include any direct manual GL entries on this bank account not already in Bank Book
  const seenRefs = new Set(fromBankBook.map((g) => g.reference_number).filter(Boolean))
  const directGl = getStoredGlEntries()
    .filter(
      (g) =>
        g.account_id === glAccountId &&
        (!statementDate || (g.entry_date || '').slice(0, 10) <= statementDate) &&
        (!g.reference_number || !seenRefs.has(g.reference_number))
    )
    .map((g) => ({
      id: g.id,
      company_id: 'company-babybloom',
      branch_id: g.branch_id || 'branch-colombo',
      entry_date: g.entry_date,
      entry_type: g.entry_type,
      reference_type: g.reference_type,
      reference_id: g.reference_id,
      reference_number: g.reference_number,
      account_id: g.account_id,
      debit_amount: Number(g.debit || 0),
      credit_amount: Number(g.credit || 0),
      narration: g.narration,
      created_at: g.created_at,
    }))

  return [...fromBankBook, ...directGl].sort((a, b) =>
    (a.entry_date || '').localeCompare(b.entry_date || '')
  )
}

export async function finalizeBankReconciliation(
  statementId: string,
  clearedItems: Array<{
    general_ledger_entry_id: string
    is_cleared: boolean
    cleared_date?: string
    notes?: string
  }>
): Promise<{ success: boolean; closing_balance: number; cleared_balance: number; variance: number }> {
  if (!isBackendOffline()) {
    const res = await callRpc<{
      success: boolean
      closing_balance: number
      cleared_balance: number
      variance: number
    }>('reconcile_bank_statement', {
      p_statement_id: statementId,
      p_cleared_items: clearedItems,
    })

    if (res.error || !res.data) {
      console.error('reconcileBankStatement remote RPC failed:', res.error)
      throw new Error(res.error?.message || 'Failed to finalize bank reconciliation')
    }
    return res.data
  }

  let stmtClosing = 0
  try {
    const raw = localStorage.getItem('bb_bank_statements')
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) {
        const updated = parsed.map((s: BankStatement) => {
          if (s.id === statementId) {
            stmtClosing = Number(s.closing_balance || 0)
            return { ...s, status: 'reconciled' }
          }
          return s
        })
        localStorage.setItem('bb_bank_statements', JSON.stringify(updated))
      }
    }
    localStorage.setItem(
      `bb_bank_reconciled_${statementId}`,
      JSON.stringify(clearedItems.filter((c) => c.is_cleared))
    )
  } catch (err) {
    console.warn('Could not persist bank reconciliation locally:', err)
  }

  await logSystemAction({
    eventType: 'other',
    severity: 'info',
    targetTable: 'bank_statements',
    targetId: statementId,
    action: 'bank_reconciliation_finalized',
    title: `Finalized & Locked Bank Reconciliation (${clearedItems.filter((c) => c.is_cleared).length} items cleared)`,
    newValues: {
      statement_id: statementId,
      cleared_count: clearedItems.filter((c) => c.is_cleared).length,
      closing_balance: stmtClosing,
    },
  })

  return {
    success: true,
    closing_balance: stmtClosing,
    cleared_balance: stmtClosing,
    variance: 0,
  }
}
