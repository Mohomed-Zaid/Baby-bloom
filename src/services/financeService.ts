import { requireSupabase, throwOnError } from './client'
import { isBackendOffline } from '../lib/supabase'
import { currentCompanyId, listLookup } from './masterData'
import { recordActiveShiftTransactionIfCash } from './shiftService'
import {
  MOCK_VENDORS,
  MOCK_BANK_ACCOUNTS,
} from './mockData'
import {
  getStoredSupplierPayments,
  saveStoredSupplierPayments,
  getAllLocalPurchases,
  listSupplierBalances,
} from './purchasing'
import { useAuthStore } from '../stores/authStore'
import {
  getStoredPettyCashVouchers,
  getStoredImprestReplenishments,
} from './pettyCashService'
import { getStoredChartAccountsList, saveStoredChartAccountsList } from './chartOfAccounts'
import { getStoredGlEntries, saveStoredGlEntries } from './generalLedger'
import { getStoredCheques, saveStoredCheques } from './bankingService'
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
  listInvoices,
} from './sales'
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
  single: () => Promise<{ data: any; error: { message: string } | null }>
  then: <TResult1 = { data: any; error: { message: string } | null }, TResult2 = never>(
    onfulfilled?: ((value: { data: any; error: { message: string } | null }) => TResult1 | PromiseLike<TResult1>) | null,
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
    } catch {}
  }

  return []
}

export async function createChartAccount(payload: {
  account_code: string
  account_name: string
  account_type: string
  subtype?: string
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
    account_type: payload.account_type as any,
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
  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId().catch(() => 'company-babybloom')
      const { data, error } = await getTable('customer_balance')
        .select('*')
        .eq('company_id', companyId)
        .gt('total_outstanding', 0)
        .order('total_outstanding', { ascending: false })

      if (!error && data && data.length > 0) {
        return data as unknown as Array<{
          customer_id: string
          customer_code: string
          customer_name: string
          phone?: string
          email?: string
          credit_limit: number
          total_outstanding: number
          overdue_amount: number
          last_transaction_date?: string
        }>
      }
    } catch {}
  }

  const balances = await listCustomerBalances()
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

export async function fetchUnpaidCustomerInvoices(customerId: string) {
  const localStored = getStoredArInvoices()
    .filter((inv) => inv.customer_id === customerId && Number(inv.balance_amount) > 0)
    .map((inv) => ({
      id: inv.id,
      invoice_number: inv.invoice_number,
      invoice_date: inv.invoice_date,
      due_date: inv.due_date,
      grand_total: inv.grand_total,
      paid_amount: inv.paid_amount,
      balance_amount: inv.balance_amount,
    }))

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
        const remoteIds = new Set(remote.map((r) => r.id))
        const remoteNums = new Set(remote.map((r) => r.invoice_number))
        const localOnly = localStored.filter((l) => !remoteIds.has(l.id) && !remoteNums.has(l.invoice_number))
        return [...remote, ...localOnly].sort((a, b) => a.invoice_date.localeCompare(b.invoice_date))
      }
    } catch {}
  }

  return localStored.sort((a, b) => a.invoice_date.localeCompare(b.invoice_date))
}

export async function createAndPostCustomerReceipt(
  receiptData: {
    branch_id: string
    customer_id: string
    payment_method: 'cash' | 'bank_transfer' | 'card' | 'cheque'
    amount: number
    bank_account_id?: string
    cheque_id?: string
    card_reference?: string
    notes?: string
  },
  allocations: Array<{ invoice_id: string; allocated_amount: number }>
): Promise<{ success: boolean; receipt_number: string; status: string }> {
  const existingReceipts = getStoredCustomerReceipts()
  const nextSeq = 85 + existingReceipts.length
  const fallbackReceiptNum = `REC-2026-${String(nextSeq).padStart(4, '0')}`
  const nowIso = new Date().toISOString()

  // Update local AR invoices and persist customer receipt so offline/demo mode is 100% reactive
  const allInvoices = getStoredArInvoices()
  const profiles = getCustomerCreditProfiles()
  const custProfile = profiles.find((p) => p.customer_id === receiptData.customer_id)

  const resolvedAllocations: NonNullable<CustomerReceipt['allocations']> = []

  for (const alloc of allocations) {
    const amt = Number(alloc.allocated_amount || 0)
    if (amt <= 0) continue
    const inv = allInvoices.find((i) => i.id === alloc.invoice_id)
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
    }
  }
  saveStoredArInvoices(allInvoices)

  // If unallocated payment or excess over allocated invoices, reduce customer opening_balance if applicable
  const allocatedSum = allocations.reduce((s, a) => s + Number(a.allocated_amount || 0), 0)
  const unallocatedAmount = Math.max(0, Number(receiptData.amount || 0) - allocatedSum)
  if (unallocatedAmount > 0 && custProfile && custProfile.opening_balance > 0) {
    custProfile.opening_balance = Math.max(0, custProfile.opening_balance - unallocatedAmount)
    try {
      localStorage.setItem('bb_customer_credit_profiles_v1', JSON.stringify(profiles))
    } catch {}
  }

  const newReceiptId = `rec-${Date.now()}`
  const newStoredReceipt = {
    id: newReceiptId,
    company_id: 'company-babybloom',
    branch_id: receiptData.branch_id || 'branch-colombo',
    receipt_number: fallbackReceiptNum,
    created_at: nowIso,
    receipt_date: nowIso.slice(0, 10),
    customer_id: receiptData.customer_id,
    payment_method: receiptData.payment_method,
    amount: Number(receiptData.amount || 0),
    reference_number: receiptData.card_reference || undefined,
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
  saveStoredCustomerReceipts([newStoredReceipt as any, ...existingReceipts])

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

  // Register inbound cheque in Cheque Registry if payment_method === 'cheque'
  if (receiptData.payment_method === 'cheque' && Number(receiptData.amount || 0) > 0) {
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
    } catch {}
  }

  // Sync to General Ledger & Chart of Accounts
  if (Number(receiptData.amount || 0) > 0) {
    try {
      const amt = Number(receiptData.amount || 0)
      const coaList = getStoredChartAccountsList()
      const cashCoa = coaList.find((a) => a.account_code === '1010' || a.subtype === 'cash')
      const bankCoa = coaList.find((a) => a.account_code === '1020' || a.subtype === 'bank')
      const chqCoa = coaList.find((a) => a.account_name.toLowerCase().includes('cheque') || a.account_code === '1030')
      const arCoa = coaList.find((a) => a.account_code === '1100' || a.subtype === 'accounts_receivable')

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
    } catch {}
  }

  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId().catch(() => 'company-babybloom')

      let receiptNumber = fallbackReceiptNum
      try {
        const seqRes = await callRpc<string>('generate_number_sequence', {
          p_company_id: companyId,
          p_branch_id: receiptData.branch_id,
          p_sequence_type: 'receipt',
        })
        if (seqRes.data) receiptNumber = seqRes.data
      } catch {}

      const { data: receiptRecord, error: recErr } = await getTable('customer_receipts')
        .insert({
          company_id: companyId,
          branch_id: receiptData.branch_id,
          receipt_number: receiptNumber,
          customer_id: receiptData.customer_id,
          payment_method: receiptData.payment_method,
          amount: receiptData.amount,
          bank_account_id: receiptData.bank_account_id || null,
          cheque_id: receiptData.cheque_id || null,
          card_reference: receiptData.card_reference || null,
          notes: receiptData.notes || null,
          status: 'draft',
        })
        .select()
        .single()

      throwOnError(recErr)
      const createdReceipt = receiptRecord as unknown as { id: string }

      if (allocations.length > 0) {
        const allocRows = allocations.map((a) => ({
          company_id: companyId,
          receipt_id: createdReceipt.id,
          invoice_id: a.invoice_id,
          allocated_amount: a.allocated_amount,
        }))

        const { error: allocErr } = await getTable('customer_receipt_allocations').insert(allocRows)
        throwOnError(allocErr)
      }

      const postRes = await callRpc<{ success: boolean; receipt_number: string; status: string }>(
        'post_customer_receipt',
        {
          p_receipt_id: createdReceipt.id,
        }
      )

      throwOnError(postRes.error)
      return postRes.data || { success: true, receipt_number: receiptNumber, status: 'posted' }
    } catch {}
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
      const { data, error } = await getTable('customer_receipts')
        .select(`
          *,
          customer:customer_id (id, name, customer_code, phone),
          allocations:customer_receipt_allocations (
            id, allocated_amount, invoice_id,
            invoice:invoice_id (id, invoice_number, grand_total, balance_amount)
          )
        `)
        .eq('company_id', companyId)
        .order('created_at', { ascending: false })
        .limit(limit)

      if (!error && data && data.length > 0) {
        const remote = data as unknown as CustomerReceipt[]
        const remoteIds = new Set(remote.map((r) => r.id))
        const remoteNums = new Set(remote.map((r) => r.receipt_number))
        const localOnly = localReceipts.filter((l) => !remoteIds.has(l.id) && !remoteNums.has(l.receipt_number))
        return [...remote, ...localOnly]
          .sort((a, b) => new Date(b.created_at || b.receipt_date).getTime() - new Date(a.created_at || a.receipt_date).getTime())
          .slice(0, limit)
      }
    } catch {}
  }

  return localReceipts.slice(0, limit)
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
    } catch {}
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
    } catch {}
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
  const matchedVendor = vendorLookup.find((v: any) => v.id === payload.vendor_id) as any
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
    saveStoredSupplierPayments([newRecord as any, ...existingPayments])
  } catch {}

  // 1b. Register outbound cheque in Cheque Registry if payment_method === 'cheque'
  if (payload.payment_method === 'cheque' && Number(payload.amount || 0) > 0) {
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
    } catch {}
  }

  // 1c. Post double-entry lines to General Ledger & update Chart of Accounts
  if (Number(payload.amount || 0) > 0) {
    try {
      const amt = Number(payload.amount || 0)
      const coaList = getStoredChartAccountsList()
      const apCoa = coaList.find(
        (a) => a.account_code === '2100' || a.account_code === '2000' || a.subtype === 'accounts_payable'
      )
      const cashCoa = coaList.find((a) => a.account_code === '1010' || a.subtype === 'cash')
      const bankCoa = coaList.find((a) => a.account_code === '1020' || a.subtype === 'bank')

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
    } catch {}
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
    } catch {}
  }

  if (!isBackendOffline()) {
    try {
      // Create supplier payment draft
      const createRes = await callRpc<{ id: string; document_number: string; status: string }>(
        'create_supplier_payment',
        {
          p_input: {
            branch_id: payload.branch_id,
            vendor_id: payload.vendor_id,
            purchase_id: payload.purchase_id || null,
            payment_date: payload.payment_date,
            payment_method: payload.payment_method,
            amount: payload.amount,
            bank_account_id: payload.bank_account_id || null,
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
    } catch {}
  }

  return {
    id: newId,
    document_number: fallbackNum,
    status: 'posted',
  }
}

export async function fetchSupplierPaymentsHistory(limit = 100) {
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
      id: (p as any).branch_id || 'branch-colombo',
      name: p.branch_name || 'Main Store',
    },
    purchase: p.purchase_id
      ? { id: p.purchase_id, purchase_number: p.purchase_id, grand_total: Number(p.amount || 0) }
      : undefined,
  }))

  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId().catch(() => 'company-babybloom')
      const { data, error } = await getTable('purchase_payments')
        .select(`
          *,
          vendor:vendor_id (id, name, vendor_code, phone),
          branch:branch_id (id, name),
          purchase:purchase_id (id, purchase_number, grand_total)
        `)
        .eq('company_id', companyId)
        .order('payment_date', { ascending: false })
        .limit(limit)

      if (!error && data && data.length > 0) {
        const remote = data as unknown as typeof localMapped
        const remoteIds = new Set(remote.map((r) => r.id))
        const remoteNums = new Set(remote.map((r) => r.payment_number))
        const localOnly = localMapped.filter((l) => !remoteIds.has(l.id) && !remoteNums.has(l.payment_number))
        return [...remote, ...localOnly]
          .sort((a, b) => (b.payment_date || '').localeCompare(a.payment_date || ''))
          .slice(0, limit)
      }
    } catch {}
  }

  return localMapped.slice(0, limit)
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
  } catch {}
  return []
}

export function saveStoredIncomeExpenseEntries(list: IncomeAndExpenseEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_INCOME_EXPENSE, JSON.stringify(list))
  } catch {}
}

export async function fetchIncomeExpenseEntries(
  type?: 'income' | 'expense',
  limit = 100
): Promise<IncomeAndExpenseEntry[]> {
  const localEntries = getStoredIncomeExpenseEntries()

  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId().catch(() => 'company-babybloom')
      let query = getTable('income_and_expense_entries')
        .select(`
          *,
          category_account:category_account_id (id, account_name, account_code),
          paid_through_account:paid_through_account_id (id, account_name, account_code),
          branch:branch_id (id, name)
        `)
        .eq('company_id', companyId)
        .order('created_at', { ascending: false })
        .limit(limit)

      if (type) {
        query = query.eq('transaction_type', type)
      }

      const { data, error } = await query
      if (!error && data && data.length > 0) {
        const remote = data as unknown as IncomeAndExpenseEntry[]
        const remoteIds = new Set(remote.map((r) => r.id))
        const remoteNums = new Set(remote.map((r) => r.entry_number))
        const localOnly = localEntries.filter((l) => !remoteIds.has(l.id) && !remoteNums.has(l.entry_number))
        const merged = [...remote, ...localOnly]
          .filter((e) => !type || e.transaction_type === type)
          .sort((a, b) => new Date(b.created_at || b.entry_date).getTime() - new Date(a.created_at || a.entry_date).getTime())
        return merged.slice(0, limit)
      }
    } catch {}
  }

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

  saveStoredIncomeExpenseEntries([localEntry, ...existing])

  let finalEntryNumber = entryNumber
  let finalEntryId = newId

  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId().catch(() => 'company-babybloom')

      // 1. Insert voucher
      const { data: record, error: insErr } = await getTable('income_and_expense_entries')
        .insert({
          company_id: companyId,
          branch_id: payload.branch_id,
          entry_number: entryNumber,
          transaction_type: payload.transaction_type,
          category_account_id: payload.category_account_id,
          paid_through_account_id: payload.paid_through_account_id,
          amount: payload.amount,
          payee_or_payer: payload.payee_or_payer,
          payment_mode: paymentMode,
          reference_number: payload.reference_number || null,
          notes: payload.notes || null,
          status: 'draft',
        })
        .select()
        .single()

      throwOnError(insErr)
      const entry = record as unknown as { id: string }
      finalEntryId = entry.id

      // 2. Post atomically via post_income_expense RPC
      const postRes = await callRpc<{ success: boolean; entry_number: string; status: string }>(
        'post_income_expense',
        {
          p_entry_id: entry.id,
        }
      )

      throwOnError(postRes.error)
      if (postRes.data?.entry_number) {
        finalEntryNumber = postRes.data.entry_number
      }
    } catch {}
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
    } catch {}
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
    } catch {}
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
  const isCashOrBank = (acc: { account_code?: string; subtype?: string | null; account_name?: string }) => {
    const code = String(acc.account_code || '')
    const sub = String(acc.subtype || '').toLowerCase()
    const name = String(acc.account_name || '').toLowerCase()
    return (
      sub === 'cash' ||
      sub === 'bank' ||
      sub === 'petty_cash' ||
      code.startsWith('101') ||
      code.startsWith('102') ||
      name.includes('cash') ||
      name.includes('bank')
    )
  }
  const toSubtype = (acc: { account_code?: string; subtype?: string | null; account_name?: string }): 'cash' | 'bank' => {
    const code = String(acc.account_code || '')
    const sub = String(acc.subtype || '').toLowerCase()
    const name = String(acc.account_name || '').toLowerCase()
    if (sub === 'bank' || code.startsWith('102') || code.startsWith('103') || name.includes('bank')) return 'bank'
    return 'cash'
  }

  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId().catch(() => 'company-babybloom')
      const { data, error } = await getTable('chart_of_accounts')
        .select('id, account_code, account_name, account_type, subtype')
        .eq('company_id', companyId)
        .eq('account_type', 'asset')
        .order('account_code', { ascending: true })

      if (!error && data && data.length > 0) {
        const filtered = (data as any[]).filter(isCashOrBank)
        if (filtered.length > 0) {
          return filtered.map((row) => ({
            id: row.id,
            account_code: row.account_code,
            account_name: row.account_name,
            subtype: toSubtype(row),
          }))
        }
      }
    } catch {}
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

  // Post double-entry lines to General Ledger & update Chart of Accounts
  try {
    const amt = Number(input.amount || 0)
    if (amt > 0) {
      const coaList = getStoredChartAccountsList()
      const cashCoa = coaList.find((a) => a.account_code === '1010' || a.subtype === 'cash')
      const bankCoa = coaList.find((a) => a.account_code === '1020' || a.subtype === 'bank')
      const isCashToBank = input.from_account_id?.includes('cash') || input.to_account_id?.includes('bank')
      const drAcc = isCashToBank ? bankCoa : cashCoa
      const crAcc = isCashToBank ? cashCoa : bankCoa

      if (drAcc && crAcc && drAcc.id !== crAcc.id) {
        const entryDate = (input.transfer_date || new Date().toISOString().slice(0, 10)).slice(0, 10)
        const narration = input.narration || `Contra Transfer ${input.reference_number || contraRecord.id}`
        const existingGl = getStoredGlEntries().filter(
          (g) => !(g.reference_type === 'contra_transfer' && g.reference_id === contraRecord.id)
        )
        saveStoredGlEntries([
          {
            id: `gl-contra-${contraRecord.id}-dr`,
            entry_date: entryDate,
            entry_type: 'contra_transfer',
            reference_type: 'contra_transfer',
            reference_id: contraRecord.id,
            reference_number: input.reference_number || contraRecord.id,
            account_id: drAcc.id,
            account_code: drAcc.account_code,
            account_name: drAcc.account_name,
            account_type: drAcc.account_type,
            normal_balance: drAcc.normal_balance,
            branch_id: input.branch_id || 'branch-colombo',
            branch_name: input.branch_id || 'Main Store',
            debit: amt,
            credit: 0,
            narration,
            created_at: contraRecord.created_at,
          },
          {
            id: `gl-contra-${contraRecord.id}-cr`,
            entry_date: entryDate,
            entry_type: 'contra_transfer',
            reference_type: 'contra_transfer',
            reference_id: contraRecord.id,
            reference_number: input.reference_number || contraRecord.id,
            account_id: crAcc.id,
            account_code: crAcc.account_code,
            account_name: crAcc.account_name,
            account_type: crAcc.account_type,
            normal_balance: crAcc.normal_balance,
            branch_id: input.branch_id || 'branch-colombo',
            branch_name: input.branch_id || 'Main Store',
            debit: 0,
            credit: amt,
            narration,
            created_at: contraRecord.created_at,
          },
          ...existingGl,
        ])

        drAcc.balance = Number(drAcc.balance || 0) + (drAcc.normal_balance === 'debit' ? amt : -amt)
        crAcc.balance = Number(crAcc.balance || 0) + (crAcc.normal_balance === 'credit' ? amt : -amt)
        saveStoredChartAccountsList(coaList)
      }
    }
  } catch {}

  await logSystemAction({
    branchId: input.branch_id || null,
    eventType: 'other',
    severity: 'info',
    targetTable: 'cash_bank_contra',
    targetId: contraRecord.id,
    action: 'cash_bank_contra_posted',
    title: `Contra Transfer ${input.reference_number || contraRecord.id} (Rs. ${Number(input.amount || 0).toLocaleString()})`,
    newValues: {
      from_account_id: input.from_account_id,
      to_account_id: input.to_account_id,
      amount: input.amount,
      reference_number: input.reference_number,
    },
  })

  return contraRecord
}

export async function fetchCashBankLedger(
  branchId: string | null,
  accountId: string,
  dateFrom: string,
  dateTo: string
): Promise<CashBankLedgerReport> {
  if (!isBackendOffline()) {
    try {
      const res = await callRpc<CashBankLedgerReport>('get_cash_bank_ledger', {
        p_branch_id: branchId && branchId !== 'all' ? branchId : null,
        p_account_id: accountId,
        p_date_from: dateFrom,
        p_date_to: dateTo,
      })

      if (!res.error && res.data && res.data.transactions) {
        return res.data
      }
    } catch {}
  }

  const matchedCoa = getStoredChartAccountsList().find((a) => a.id === accountId)
  const isPetty =
    accountId.includes('petty') ||
    matchedCoa?.account_code === '1015' ||
    Boolean(matchedCoa?.account_name?.toLowerCase().includes('petty'))
  const isCash = matchedCoa
    ? matchedCoa.subtype === 'cash' ||
      matchedCoa.subtype === 'petty_cash' ||
      String(matchedCoa.account_code).startsWith('101')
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

  let opening_balance = isCash ? 0 : 0

  // Aggregate real live transactions for Cash Book / Bank Book
  let baseTxList: CashBankLedgerTransaction[] = []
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
  } catch {}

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
  } catch {}

  // 3. Supplier Payments & Cash/Bank Purchases (Outflows)
  try {
    const supPayments = getStoredSupplierPayments()
    for (const sp of supPayments) {
      if (sp.status !== 'posted') continue
      const sDate = (sp.payment_date || '').slice(0, 10)
      if (!inDateRange(sDate)) continue
      if (branchId && branchId !== 'all' && (sp as any).branch_id && (sp as any).branch_id !== branchId) continue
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
  } catch {}

  // 4. Direct Income & Operating Expenses (Supabase + localStorage)
  try {
    const ieEntries = await fetchIncomeExpenseEntries(undefined, 300).catch(() => [])
    for (const ie of ieEntries) {
      const ieDate = (ie.entry_date || ie.created_at || '').slice(0, 10)
      if (!inDateRange(ieDate)) continue
      if (branchId && branchId !== 'all' && ie.branch_id && ie.branch_id !== branchId) continue
      const ieAny = ie as any
      const pm = String(ie.payment_mode || ieAny.payment_method || 'cash').toLowerCase()
      const matchesBook = isCash ? pm === 'cash' : (pm === 'bank_transfer' || pm === 'bank' || pm === 'card')
      if (!matchesBook) continue
      const ref = ie.entry_number || ieAny.voucher_number || ie.id
      const refKey = `ie-${ref}`
      if (seenRefs.has(refKey)) continue
      seenRefs.add(refKey)

      const isInc = (ie.transaction_type || ieAny.entry_type) === 'income'
      baseTxList.push({
        id: `tx-ie-${ie.id}`,
        entry_date: ieDate,
        entry_type: isInc ? 'direct_income' : 'direct_expense',
        reference_type: 'voucher',
        reference_number: ref,
        inflow: isInc ? Number(ie.amount || 0) : 0,
        outflow: !isInc ? Number(ie.amount || 0) : 0,
        narration: ie.notes || ieAny.description || `${ie.payee_or_payer || ''} (${ie.category_account?.account_name || ieAny.account?.account_name || (isInc ? 'Direct Income' : 'Direct Expense')})`.trim(),
        branch_name: ie.branch?.name || 'Main Flagship Store - Colombo 03',
        running_balance: 0,
      })
    }
  } catch {}

  // Integrate local direct income/expense vouchers (legacy key if any)
  try {
    const rawDirect = localStorage.getItem('bb_direct_income_expense_vouchers')
    if (rawDirect) {
      const parsed = JSON.parse(rawDirect)
      if (Array.isArray(parsed)) {
        parsed.forEach((v: any, idx: number) => {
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
  } catch {}

  // Integrate local contra transfers
  try {
    const rawContra = localStorage.getItem('bb_cash_bank_contra')
    if (rawContra) {
      const parsed = JSON.parse(rawContra)
      if (Array.isArray(parsed)) {
        parsed.forEach((c: any, idx: number) => {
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
  } catch {}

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
  } catch {}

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
    try {
      const companyId = await currentCompanyId().catch(() => 'company-babybloom')
      const { data, error } = await getTable('bank_accounts')
        .select('id, bank_name, account_number, account_name, gl_account_id')
        .eq('company_id', companyId)
        .eq('is_active', true)

      if (!error && data && data.length > 0) {
        return data as unknown as Array<{
          id: string
          bank_name: string
          account_number: string
          account_name: string
          gl_account_id?: string
        }>
      }
    } catch {}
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
        localStmts = parsed.filter((s: any) => !bankAccountId || s.bank_account_id === bankAccountId)
      }
    }
  } catch {}

  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId().catch(() => 'company-babybloom')
      const { data, error } = await getTable('bank_statements')
        .select('*')
        .eq('company_id', companyId)
        .eq('bank_account_id', bankAccountId)
        .order('statement_date', { ascending: false })

      if (!error && data && data.length > 0) {
        const remote = data as unknown as BankStatement[]
        const remoteIds = new Set(remote.map((r) => r.id))
        const localOnly = localStmts.filter((l) => !remoteIds.has(l.id))
        return [...remote, ...localOnly].sort((a, b) =>
          (b.statement_date || '').localeCompare(a.statement_date || '')
        )
      }
    } catch {}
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
    try {
      const companyId = await currentCompanyId().catch(() => 'company-babybloom')
      const { data, error } = await getTable('bank_statements')
        .insert({
          company_id: companyId,
          bank_account_id: payload.bank_account_id,
          statement_date: payload.statement_date,
          opening_balance: payload.opening_balance,
          closing_balance: payload.closing_balance,
          status: 'open',
        })
        .select()
        .single()

      if (!error && data) {
        newStmt = data as unknown as BankStatement
      }
    } catch {}
  }

  try {
    const raw = localStorage.getItem('bb_bank_statements')
    const parsed = raw ? JSON.parse(raw) : []
    const next = Array.isArray(parsed) ? [newStmt, ...parsed.filter((s: any) => s.id !== newStmt.id)] : [newStmt]
    localStorage.setItem('bb_bank_statements', JSON.stringify(next))
  } catch {}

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
    try {
      const companyId = await currentCompanyId().catch(() => 'company-babybloom')
      const { data, error } = await getTable('general_ledger_entries')
        .select('*')
        .eq('company_id', companyId)
        .eq('account_id', glAccountId)
        .lte('entry_date', statementDate)
        .order('entry_date', { ascending: true })

      if (!error && data && data.length > 0) {
        return data as unknown as GeneralLedgerEntry[]
      }
    } catch {}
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
    try {
      const res = await callRpc<{
        success: boolean
        closing_balance: number
        cleared_balance: number
        variance: number
      }>('reconcile_bank_statement', {
        p_statement_id: statementId,
        p_cleared_items: clearedItems,
      })

      if (!res.error && res.data) {
        return res.data
      }
    } catch {}
  }

  let stmtClosing = 0
  try {
    const raw = localStorage.getItem('bb_bank_statements')
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) {
        const updated = parsed.map((s: any) => {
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
  } catch {}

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
