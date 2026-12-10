import { requireSupabase } from './client'
import { isBackendOffline } from '../lib/supabase'
import { currentCompanyId } from './masterData'
import { recordActiveShiftTransactionIfCash } from './shiftService'
import { logSystemAction } from './auditService'
import { useAuthStore } from '../stores/authStore'
import { useBranchStore } from '../stores/branchStore'
import type {
  PettyCashVoucher,
  PettyCashSummary,
  ImprestSettings,
  ImprestReplenishment,
  PettyCashDenominationCount,
} from '../types/pettyCash'
import { PettyCashVoucherSchema, ReplenishPettyCashSchema } from '../types/pettyCash'
import { z } from 'zod'

const VOUCHERS_STORAGE_KEY = 'bb_petty_cash_vouchers_v2'
const REPLENISH_STORAGE_KEY = 'bb_imprest_replenishments_v2'
const SETTINGS_STORAGE_KEY = 'bb_imprest_settings_v2'
const COUNTS_STORAGE_KEY = 'bb_petty_cash_counts_v2'

const isUuid = (v?: string | null) =>
  !!v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)

const activeUserName = () => useAuthStore.getState().user?.displayName || 'babybloom'
const activeBranchName = () => useBranchStore.getState().branchName || 'Main Flagship Store - Colombo 03'

const DEFAULT_SETTINGS: ImprestSettings = {
  branch_id: '',
  branch_name: 'Main Flagship Store - Colombo 03',
  imprest_limit: 50000,
  minimum_threshold: 15000,
  custodian_name: 'babybloom',
  bank_source_account_id: '',
  bank_source_account_name: 'Main Operating Bank A/C',
  updated_at: new Date().toISOString(),
}

// ── Local Storage Helpers ─────────────────────────────────────────────────────

export function getStoredPettyCashVouchers(): PettyCashVoucher[] {
  try {
    const raw = localStorage.getItem(VOUCHERS_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function saveStoredPettyCashVouchers(vouchers: PettyCashVoucher[]): void {
  try {
    localStorage.setItem(VOUCHERS_STORAGE_KEY, JSON.stringify(vouchers))
  } catch (err) {
    console.error('Failed to save petty cash vouchers:', err)
  }
}

export function getStoredImprestReplenishments(): ImprestReplenishment[] {
  try {
    const raw = localStorage.getItem(REPLENISH_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function saveStoredImprestReplenishments(replenishments: ImprestReplenishment[]): void {
  try {
    localStorage.setItem(REPLENISH_STORAGE_KEY, JSON.stringify(replenishments))
  } catch (err) {
    console.error('Failed to save replenishments:', err)
  }
}

export function getStoredImprestSettings(): ImprestSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY)
    if (!raw) {
      const initial: ImprestSettings = {
        ...DEFAULT_SETTINGS,
        branch_id: useBranchStore.getState().branchId || '',
        branch_name: activeBranchName(),
        custodian_name: activeUserName(),
      }
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(initial))
      return initial
    }
    return JSON.parse(raw)
  } catch {
    return DEFAULT_SETTINGS
  }
}

export function saveStoredImprestSettings(settings: ImprestSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings))
  } catch (err) {
    console.error('Failed to save imprest settings:', err)
  }
}

export function getStoredPettyCashCounts(): PettyCashDenominationCount[] {
  try {
    const raw = localStorage.getItem(COUNTS_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function saveStoredPettyCashCounts(counts: PettyCashDenominationCount[]): void {
  try {
    localStorage.setItem(COUNTS_STORAGE_KEY, JSON.stringify(counts))
  } catch (err) {
    console.error('Failed to save counts:', err)
  }
}

// ── Service API Functions ─────────────────────────────────────────────────────

type RpcResult<T = unknown> = { data: T; error: { message: string } | null }
const callRpc = <T = unknown>(name: string, args?: Record<string, unknown>) =>
  (requireSupabase().rpc as unknown as (functionName: string, parameters?: Record<string, unknown>) => Promise<RpcResult<T>>)(name, args)

const getTable = (tableName: string) => requireSupabase().from(tableName as 'customers')

export async function fetchPettyCashVouchers(branchId?: string): Promise<PettyCashVoucher[]> {
  const localList = getStoredPettyCashVouchers()
  let remoteList: PettyCashVoucher[] = []

  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId()
      if (isUuid(companyId)) {
        let query = getTable('petty_cash_vouchers')
          .select('*, branches(name), chart_of_accounts(account_name, account_code)')
          .eq('company_id', companyId)
          .order('voucher_date', { ascending: false })
          .order('created_at', { ascending: false })

        if (branchId && isUuid(branchId)) query = query.eq('branch_id', branchId)

        const { data, error } = await query
        if (!error && data) {
          const rows = data as unknown as Array<
            PettyCashVoucher & {
              branches?: { name?: string }
              chart_of_accounts?: { account_name?: string; account_code?: string }
            }
          >

          remoteList = rows.map((r) => ({
            ...r,
            branch_name: r.branches?.name || activeBranchName(),
            expense_account_name: r.chart_of_accounts?.account_name,
            expense_account_code: r.chart_of_accounts?.account_code,
          }))
        }
      }
    } catch (err) {
      console.error('Failed to fetch petty cash vouchers:', err)
      throw err
    }
  }

  // Merge remote + local vouchers (deduplicated by id or voucher_number)
  const seenIds = new Set(remoteList.map((r) => r.id))
  const seenNums = new Set(remoteList.map((r) => r.voucher_number))
  const merged = [
    ...remoteList,
    ...localList.filter((l) => !seenIds.has(l.id) && !seenNums.has(l.voucher_number)),
  ].sort((a, b) => (b.voucher_date || '').localeCompare(a.voucher_date || '') || (b.created_at || '').localeCompare(a.created_at || ''))

  return branchId && isUuid(branchId)
    ? merged.filter((v) => !v.branch_id || !isUuid(v.branch_id) || v.branch_id === branchId)
    : merged
}

export async function createPettyCashVoucher(
  payload: z.infer<typeof PettyCashVoucherSchema>
): Promise<PettyCashVoucher> {
  const valid = PettyCashVoucherSchema.parse(payload)
  const existing = getStoredPettyCashVouchers()
  const seq = existing.length + 1
  const voucherNum = `PCV-${new Date().getFullYear()}-${String(seq).padStart(4, '0')}`
  const newId = `pcv-${Date.now()}`
  const user = activeUserName()
  const branchName = activeBranchName()

  const newVoucher: PettyCashVoucher = {
    id: newId,
    company_id: 'company-babybloom',
    branch_id: valid.branch_id,
    voucher_number: voucherNum,
    voucher_date: valid.voucher_date,
    expense_account_id: valid.expense_account_id,
    category: valid.category || 'General Expenses',
    payee: valid.payee,
    amount: Number(valid.amount),
    description: valid.description,
    receipt_number: valid.receipt_number || undefined,
    receipt_attachment_url: valid.receipt_attachment_url || null,
    status: 'draft',
    journal_entry_id: null,
    created_by: useAuthStore.getState().user?.id || user,
    approved_by: null,
    approved_at: null,
    posted_at: null,
    posted_by: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    branch_name: branchName,
    expense_account_name: valid.category || 'General Operations',
    expense_account_code: 'EXP-6000',
    creator_name: user,
  }

  if (!isBackendOffline()) {
    const res = await callRpc<{ id: string; voucher_number: string; status: string; amount: number }>(
      'create_petty_cash_voucher',
      {
        p_voucher: {
          branch_id: valid.branch_id,
          voucher_date: valid.voucher_date,
          expense_account_id: valid.expense_account_id,
          payee: valid.payee,
          amount: valid.amount,
          description: valid.description,
          receipt_number: valid.receipt_number || null,
          receipt_attachment_url: valid.receipt_attachment_url || null,
        },
      }
    )
    if (res.error) {
      console.error('Failed to create petty cash voucher:', res.error)
      throw new Error(res.error.message)
    }
    if (res.data) {
      newVoucher.id = res.data.id
      newVoucher.voucher_number = res.data.voucher_number
      void logSystemAction({
        branchId: valid.branch_id,
        eventType: 'other',
        severity: 'info',
        targetTable: 'petty_cash_vouchers',
        targetId: newVoucher.id,
        action: 'petty_cash_created',
        title: `Petty Cash Draft Created: ${newVoucher.voucher_number} (Rs. ${Number(valid.amount).toFixed(2)})`,
        details: { payee: valid.payee, category: valid.category, voucher_number: newVoucher.voucher_number },
      })
      return newVoucher
    }
  }

  saveStoredPettyCashVouchers([newVoucher, ...existing])

  void logSystemAction({
    branchId: valid.branch_id,
    eventType: 'other',
    severity: 'info',
    targetTable: 'petty_cash_vouchers',
    targetId: newVoucher.id,
    action: 'petty_cash_created',
    title: `Petty Cash Draft Created: ${voucherNum} (Rs. ${Number(valid.amount).toFixed(2)})`,
    details: { payee: valid.payee, category: valid.category, voucher_number: voucherNum },
  })

  return newVoucher
}

export async function approvePettyCashVoucher(voucherId: string): Promise<void> {
  const user = activeUserName()
  const existing = getStoredPettyCashVouchers()
  const idx = existing.findIndex((v) => v.id === voucherId)
  const voucherNum = idx !== -1 ? existing[idx]?.voucher_number : voucherId

  if (!isBackendOffline()) {
    const res = await callRpc<{ success: boolean }>('approve_petty_cash_voucher', {
      p_voucher_id: voucherId,
    })
    if (res.error) {
      console.error('Failed to approve petty cash voucher:', res.error)
      throw new Error(res.error.message)
    }
    void logSystemAction({
      eventType: 'other',
      severity: 'info',
      targetTable: 'petty_cash_vouchers',
      targetId: voucherId,
      action: 'petty_cash_approved',
      title: `Petty Cash Voucher Approved: ${voucherNum}`,
    })
    return
  }

  if (idx !== -1 && existing[idx]) {
    existing[idx] = {
      ...existing[idx]!,
      status: 'approved',
      approved_by: useAuthStore.getState().user?.id || user,
      approver_name: user,
      approved_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }
    saveStoredPettyCashVouchers(existing)
  }

  void logSystemAction({
    eventType: 'other',
    severity: 'info',
    targetTable: 'petty_cash_vouchers',
    targetId: voucherId,
    action: 'petty_cash_approved',
    title: `Petty Cash Voucher Approved: ${voucherNum}`,
  })
}

export async function postPettyCashVoucher(
  voucherId: string
): Promise<{ success: boolean; voucher_id: string; voucher_number: string; journal_entry_id: string; amount: number; status: string }> {
  if (!isBackendOffline()) {
    const res = await callRpc<{ success: boolean; voucher_id: string; voucher_number: string; journal_entry_id: string; amount: number; status: string }>(
      'post_petty_cash_voucher',
      { p_voucher_id: voucherId }
    )
    if (res.error || !res.data) {
      console.error('Failed to post petty cash voucher:', res.error)
      throw new Error(res.error?.message || 'Failed to post petty cash voucher')
    }
    void logSystemAction({
      eventType: 'other',
      severity: 'medium',
      targetTable: 'petty_cash_vouchers',
      targetId: voucherId,
      action: 'petty_cash_posted',
      title: `Petty Cash Disbursed & Posted: ${res.data.voucher_number} (Rs. ${Number(res.data.amount).toFixed(2)})`,
    })
    return res.data
  }

  const user = activeUserName()
  const existing = getStoredPettyCashVouchers()
  const idx = existing.findIndex((v) => v.id === voucherId)
  let voucher = existing[idx]

  if (idx !== -1 && voucher) {
    const journalId = `je-pcv-${Date.now().toString().slice(-6)}`
    voucher = {
      ...voucher,
      status: 'posted',
      posted_at: new Date().toISOString(),
      posted_by: useAuthStore.getState().user?.id || user,
      approver_name: voucher.approver_name || user,
      journal_entry_id: journalId,
      updated_at: new Date().toISOString(),
    }
    existing[idx] = voucher
    saveStoredPettyCashVouchers(existing)

    recordActiveShiftTransactionIfCash({
      payment_method: 'cash',
      amount: voucher.amount,
      reason: `Petty Cash - ${voucher.voucher_number}`,
      reference_type: 'petty_cash',
      reference_id: voucher.id,
      notes: `Petty Cash Voucher Disbursement: ${voucher.payee} - ${voucher.description}`,
      transaction_type: 'cash_out',
      direction: 'out',
    })
  }

  void logSystemAction({
    branchId: voucher?.branch_id,
    eventType: 'other',
    severity: 'medium',
    targetTable: 'petty_cash_vouchers',
    targetId: voucherId,
    action: 'petty_cash_posted',
    title: `Petty Cash Disbursed & Posted: ${voucher?.voucher_number || voucherId} (Rs. ${Number(voucher?.amount || 0).toFixed(2)})`,
    details: { payee: voucher?.payee, amount: voucher?.amount },
  })

  return {
    success: true,
    voucher_id: voucherId,
    voucher_number: voucher?.voucher_number || 'PCV-UNKNOWN',
    journal_entry_id: voucher?.journal_entry_id || 'JE-LOCAL',
    amount: voucher?.amount || 0,
    status: 'posted',
  }
}

export async function replenishPettyCashService(
  payload: z.infer<typeof ReplenishPettyCashSchema>
): Promise<ImprestReplenishment> {
  const valid = ReplenishPettyCashSchema.parse(payload)
  const existingReps = getStoredImprestReplenishments()
  const repSeq = existingReps.length + 1
  const repNumber = `REP-${new Date().getFullYear()}-${String(repSeq).padStart(4, '0')}`
  const user = activeUserName()
  const settings = getStoredImprestSettings()

  const newRep: ImprestReplenishment = {
    id: `rep-${Date.now()}`,
    replenishment_number: repNumber,
    replenishment_date: new Date().toISOString().slice(0, 10),
    branch_id: valid.branch_id,
    branch_name: activeBranchName(),
    amount: Number(valid.amount),
    source_account_id: valid.source_account_id,
    source_account_name: settings.bank_source_account_name || 'Operating Bank Account',
    reference_number: valid.reference || undefined,
    notes: valid.notes || 'Imprest float replenishment',
    status: 'posted',
    created_by: user,
    created_at: new Date().toISOString(),
  }

  if (!isBackendOffline()) {
    if (!isUuid(valid.branch_id) || !isUuid(valid.source_account_id)) {
      throw new Error('Valid branch and source funding account are required to replenish petty cash')
    }
    const { error: rpcErr } = await requireSupabase().rpc('replenish_petty_cash' as never, {
      p_branch_id: valid.branch_id,
      p_source_account_id: valid.source_account_id,
      p_amount: valid.amount,
      p_reference: valid.reference || null,
    } as never)
    if (rpcErr) {
      console.error('replenish_petty_cash RPC failed:', rpcErr)
      throw new Error(rpcErr.message || 'Failed to replenish petty cash')
    }
  }

  saveStoredImprestReplenishments([newRep, ...existingReps])

  void logSystemAction({
    branchId: valid.branch_id,
    eventType: 'other',
    severity: 'medium',
    targetTable: 'imprest_replenishments',
    targetId: newRep.id,
    action: 'imprest_replenished',
    title: `Imprest Float Replenished: ${repNumber} (+Rs. ${Number(valid.amount).toFixed(2)})`,
    details: { amount: valid.amount, reference: valid.reference },
  })

  return newRep
}

export async function fetchPettyCashSummary(branchId?: string): Promise<PettyCashSummary> {
  const settings = getStoredImprestSettings()
  const replenishments = getStoredImprestReplenishments()
  const vouchers = await fetchPettyCashVouchers(branchId)

  const filteredReplenishments =
    branchId && isUuid(branchId)
      ? replenishments.filter((r) => !r.branch_id || !isUuid(r.branch_id) || r.branch_id === branchId)
      : replenishments

  const totalReplenished = filteredReplenishments.reduce((acc, r) => acc + (r.status === 'posted' ? Number(r.amount) : 0), 0)
  const totalPostedDisbursed = vouchers.reduce((acc, v) => acc + (v.status === 'posted' ? Number(v.amount) : 0), 0)

  const liveBalance = Math.max(0, totalReplenished - totalPostedDisbursed)

  const currentMonth = new Date().toISOString().slice(0, 7)
  const monthDisbursed = vouchers
    .filter((v) => v.status === 'posted' && v.voucher_date.startsWith(currentMonth))
    .reduce((sum, v) => sum + Number(v.amount), 0)

  const pendingApproval = vouchers.filter((v) => v.status === 'draft' || v.status === 'approved')
  const pendingAmount = pendingApproval.reduce((sum, v) => sum + Number(v.amount), 0)
  const postedCount = vouchers.filter((v) => v.status === 'posted').length
  const reimbursedCount = vouchers.filter((v) => v.status === 'reimbursed').length

  const imprestLimit = settings.imprest_limit || 50000
  const utilizedAmount = Math.max(0, imprestLimit - liveBalance)
  const utilizedPercent = imprestLimit > 0 ? Math.min(100, (utilizedAmount / imprestLimit) * 100) : 0
  const isLowFloat = liveBalance <= settings.minimum_threshold

  return {
    current_balance: liveBalance,
    imprest_limit: imprestLimit,
    utilized_amount: utilizedAmount,
    utilized_percent: Math.round(utilizedPercent * 10) / 10,
    total_disbursed_month: monthDisbursed,
    pending_approval_count: pendingApproval.length,
    pending_approval_amount: pendingAmount,
    posted_vouchers_count: postedCount,
    reimbursed_count: reimbursedCount,
    custodian_name: settings.custodian_name,
    is_low_float: isLowFloat,
  }
}

export function fetchImprestReplenishments(branchId?: string): ImprestReplenishment[] {
  const reps = getStoredImprestReplenishments()
  return branchId && isUuid(branchId)
    ? reps.filter((r) => !r.branch_id || !isUuid(r.branch_id) || r.branch_id === branchId)
    : reps
}

export function fetchImprestSettings(branchId?: string): ImprestSettings {
  const settings = getStoredImprestSettings()
  if (branchId && isUuid(branchId) && !settings.branch_id) {
    return { ...settings, branch_id: branchId }
  }
  return settings
}

export function updateImprestSettings(settings: ImprestSettings): void {
  saveStoredImprestSettings(settings)
}

export function recordCashCountAudit(count: Omit<PettyCashDenominationCount, 'id' | 'created_at'>): PettyCashDenominationCount {
  const existing = getStoredPettyCashCounts()
  const newCount: PettyCashDenominationCount = {
    ...count,
    id: `count-${Date.now()}`,
    created_at: new Date().toISOString(),
  }
  saveStoredPettyCashCounts([newCount, ...existing])
  void logSystemAction({
    branchId: count.branch_id,
    eventType: 'other',
    severity: Math.abs(count.variance) > 0.01 ? 'high' : 'info',
    targetTable: 'petty_cash_counts',
    targetId: newCount.id,
    action: 'petty_cash_count_audited',
    title: `Petty Cash Physical Count Saved (Physical: Rs. ${Number(count.total_physical_cash).toFixed(2)}, Variance: Rs. ${Number(count.variance).toFixed(2)})`,
  })
  return newCount
}

export function fetchCashCountAudits(): PettyCashDenominationCount[] {
  return getStoredPettyCashCounts()
}
