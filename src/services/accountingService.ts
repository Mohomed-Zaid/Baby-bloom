import { requireSupabase } from './client'
import { isBackendOffline } from '../lib/supabase'
import { currentCompanyId } from './masterData'
import { getStoredChartAccountsList, saveStoredChartAccountsList } from './chartOfAccounts'
import { getStoredGlEntries, saveStoredGlEntries } from './generalLedger'
import { logSystemAction } from './auditService'
import { useBranchStore } from '../stores/branchStore'
import { useAuthStore } from '../stores/authStore'
import type {
  JournalEntry,
  DebitCreditNote,
  TrialBalanceItem,
  DayBookItem,
  ProfitLossItem,
  ExpenseSummaryItem,
} from '../types/admin'
import { JournalEntrySchema, DebitCreditNoteSchema } from '../types/admin'
import { z } from 'zod'

type RpcResult = { data: unknown; error: { message: string } | null }
const callRpc = (name: string, args?: Record<string, unknown>) =>
  (requireSupabase().rpc as unknown as (functionName: string, parameters?: Record<string, unknown>) => Promise<RpcResult>)(name, args)

const getTable = (tableName: string) => requireSupabase().from(tableName as 'customers')

const isUuid = (str: string | null | undefined): boolean =>
  Boolean(str && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str))

export function toValidUuid(id: string | null | undefined): string {
  if (!id) return '00000000-0000-4000-8000-000000000000'
  if (isUuid(id)) return id
  let hash = 0
  for (let i = 0; i < id.length; i++) {
    hash = ((hash << 5) - hash) + id.charCodeAt(i)
    hash |= 0
  }
  const hex = Math.abs(hash).toString(16).padStart(8, '0')
  return `${hex}-0000-4000-8000-000000000000`
}

// ── Default Mock Seeds & Local Storage Persistence ────────────────────────────

export const DEFAULT_MOCK_JOURNALS: JournalEntry[] = [
  {
    id: 'je-1',
    company_id: 'company-babybloom',
    branch_id: 'branch-colombo',
    entry_number: 'JV-2026-0001',
    entry_date: '2026-10-10',
    description: 'Initial Cashier Float Allocation',
    reference_type: 'manual',
    reference_id: null,
    total_debit: 25000,
    total_credit: 25000,
    status: 'posted',
    created_at: '2026-10-10T08:00:00Z',
    created_by: null,
    posted_at: '2026-10-10T08:05:00Z',
    posted_by: null,
    lines: [
      {
        account_id: 'coa-1010',
        account_code: '1010',
        account_name: 'Petty Cash',
        debit: 25000,
        credit: 0,
        description: 'Till Float Main Register',
      },
      {
        account_id: 'coa-1020',
        account_code: '1020',
        account_name: 'Commercial Bank A/C',
        debit: 0,
        credit: 25000,
        description: 'Bank withdrawal for petty float',
      },
    ],
  },
  {
    id: 'je-2',
    company_id: 'company-babybloom',
    branch_id: 'branch-colombo',
    entry_number: 'JV-2026-0002',
    entry_date: '2026-10-12',
    description: 'Monthly Store Utility Provision',
    reference_type: 'manual',
    reference_id: null,
    total_debit: 14500,
    total_credit: 14500,
    status: 'draft',
    created_at: '2026-10-12T09:30:00Z',
    created_by: null,
    posted_at: null,
    posted_by: null,
    lines: [
      {
        account_id: 'coa-6020',
        account_code: '6020',
        account_name: 'Electricity & Water',
        debit: 14500,
        credit: 0,
        description: 'Store electricity accrual',
      },
      {
        account_id: 'coa-2000',
        account_code: '2000',
        account_name: 'Accounts Payable',
        debit: 0,
        credit: 14500,
        description: 'CEB utility bill payable',
      },
    ],
  },
]

export const DEFAULT_MOCK_NOTES: DebitCreditNote[] = [
  {
    id: 'dcn-1',
    company_id: 'company-babybloom',
    branch_id: 'branch-colombo',
    note_number: 'DN-2026-0001',
    note_type: 'debit_note',
    entity_type: 'vendor',
    entity_id: 'vend-1',
    entity_name: 'BabyCare Lanka (Pvt) Ltd',
    note_date: '2026-10-11',
    amount: 18500,
    reason: 'Price variance adjustment on PO-0081',
    status: 'posted',
    journal_entry_id: null,
    created_at: '2026-10-11T10:00:00Z',
  },
  {
    id: 'dcn-2',
    company_id: 'company-babybloom',
    branch_id: 'branch-colombo',
    note_number: 'CN-2026-0001',
    note_type: 'credit_note',
    entity_type: 'customer',
    entity_id: 'cust-1',
    entity_name: 'Amara Fernando',
    note_date: '2026-10-13',
    amount: 3200,
    reason: 'Store credit allowance for minor box damage',
    status: 'posted',
    journal_entry_id: null,
    created_at: '2026-10-13T14:20:00Z',
  },
]

const STORAGE_KEY_JOURNALS = 'bb_journal_entries_list'
const STORAGE_KEY_NOTES = 'bb_debit_credit_notes_list'

export function getStoredJournalEntries(): JournalEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_JOURNALS)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed as JournalEntry[]
    }
  } catch (err) {
    console.warn('Could not read journal entries from localStorage:', err)
  }
  return []
}

export function saveStoredJournalEntries(list: JournalEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_JOURNALS, JSON.stringify(list))
  } catch (err) {
    console.warn('Could not save journal entries to localStorage:', err)
  }
}

export function getStoredDebitCreditNotes(): DebitCreditNote[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_NOTES)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed as DebitCreditNote[]
    }
  } catch (err) {
    console.warn('Could not read debit/credit notes from localStorage:', err)
  }
  return []
}

export function saveStoredDebitCreditNotes(list: DebitCreditNote[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_NOTES, JSON.stringify(list))
  } catch (err) {
    console.warn('Could not save debit/credit notes to localStorage:', err)
  }
}

// --- Journal Entries & Lines ---

export async function fetchJournalEntries(branchId?: string): Promise<JournalEntry[]> {
  if (!isBackendOffline()) {
    const companyId = await currentCompanyId()
    if (!isUuid(companyId)) return []

    let jeQuery = getTable('journal_entries')
      .select('*')
      .eq('company_id', companyId)
      .order('entry_date', { ascending: false })
      .order('created_at', { ascending: false })

    if (branchId && isUuid(branchId)) jeQuery = jeQuery.eq('branch_id', branchId)

    const [{ data: jeRows, error: jeErr }, { data: coaRows, error: coaErr }] = await Promise.all([
      jeQuery,
      getTable('chart_of_accounts')
        .select('id, account_code, account_name')
        .eq('company_id', companyId),
    ])

    if (jeErr) {
      console.error('fetchJournalEntries failed:', jeErr)
      throw new Error(jeErr.message)
    }
    if (coaErr) {
      console.error('fetchJournalEntries chart_of_accounts lookup failed:', coaErr)
    }

    const entries = (jeRows ?? []) as unknown as JournalEntry[]
    if (entries.length === 0) return []

    const entryIds = entries.map((e) => e.id)
    const { data: lineRows, error: lineErr } = await getTable('journal_entry_lines')
      .select('*')
      .eq('company_id', companyId)
      .in('journal_entry_id', entryIds)
      .order('created_at', { ascending: true })

    if (lineErr) {
      console.error('fetchJournalEntries lines lookup failed:', lineErr)
      throw new Error(lineErr.message)
    }

    const coaMap = new Map(
      ((coaRows ?? []) as unknown as Array<{ id: string; account_code: string; account_name: string }>).map((a) => [
        a.id,
        a,
      ])
    )
    const linesByEntry = new Map<string, NonNullable<JournalEntry['lines']>>()

    for (const raw of (lineRows ?? []) as unknown as Array<{
      journal_entry_id: string
      account_id: string
      debit: number
      credit: number
      description: string | null
      partner_type?: string | null
      partner_id?: string | null
    }>) {
      const acc = coaMap.get(raw.account_id)
      const list = linesByEntry.get(raw.journal_entry_id) ?? []
      list.push({
        account_id: raw.account_id,
        debit: Number(raw.debit) || 0,
        credit: Number(raw.credit) || 0,
        description: raw.description,
        account_code: acc?.account_code,
        account_name: acc?.account_name,
      })
      linesByEntry.set(raw.journal_entry_id, list)
    }

    return entries.map((entry) => ({
      ...entry,
      total_debit: Number(entry.total_debit) || 0,
      total_credit: Number(entry.total_credit) || 0,
      lines: linesByEntry.get(entry.id) ?? [],
    }))
  }

  const local = getStoredJournalEntries()
  return branchId ? local.filter((j) => j.branch_id === branchId) : local
}

export async function createJournalEntry(payload: z.infer<typeof JournalEntrySchema>): Promise<JournalEntry> {
  const valid = JournalEntrySchema.parse(payload)

  const totalDebit = valid.lines.reduce((sum, l) => sum + (Number(l.debit) || 0), 0)
  const totalCredit = valid.lines.reduce((sum, l) => sum + (Number(l.credit) || 0), 0)

  if (Math.abs(totalDebit - totalCredit) > 0.001) {
    throw new Error(`Unbalanced entry! Total Debits (${totalDebit.toFixed(2)}) must equal Total Credits (${totalCredit.toFixed(2)})`)
  }

  const companyId = await currentCompanyId()
  const entryDate = (valid.entry_date && valid.entry_date.trim() ? valid.entry_date.trim() : new Date().toISOString().split('T')[0]) as string
  const year = new Date().getFullYear()

  if (!isBackendOffline()) {
    if (!isUuid(companyId)) throw new Error('Company context is not loaded.')
    if (!isUuid(valid.branch_id)) throw new Error('Please select a valid branch for this journal entry.')
    for (const l of valid.lines) {
      if (!isUuid(l.account_id)) {
        throw new Error('Every journal line must have a valid Chart of Accounts selection.')
      }
    }

    // Generate next unique JV-YYYY-NNNN number from Supabase
    const prefix = `JV-${year}-`
    const { data: existingNums } = await getTable('journal_entries')
      .select('entry_number')
      .eq('company_id', companyId)
      .ilike('entry_number', `${prefix}%`)
      .order('entry_number', { ascending: false })
      .limit(50)

    let maxSeq = 0
    for (const row of (existingNums ?? []) as unknown as Array<{ entry_number?: string }>) {
      const m = (row.entry_number || '').match(/(\d+)$/)
      if (m) {
        const n = parseInt(m[1]!, 10)
        if (n > maxSeq) maxSeq = n
      }
    }
    const entryNumber = `${prefix}${String(maxSeq + 1).padStart(4, '0')}`
    const actorId = useAuthStore.getState().user?.id

    const { data: je, error: jeErr } = await getTable('journal_entries')
      .insert({
        company_id: companyId,
        branch_id: valid.branch_id,
        entry_number: entryNumber,
        entry_date: entryDate,
        description: valid.description,
        reference_type: valid.reference_type || 'manual',
        total_debit: totalDebit,
        total_credit: totalCredit,
        status: 'draft',
        created_by: isUuid(actorId) ? actorId : null,
      } as unknown as never)
      .select('*')
      .single()

    if (jeErr || !je) {
      console.error('createJournalEntry header insert failed:', jeErr)
      throw new Error(jeErr?.message || 'Failed to create journal entry header.')
    }

    const dbHeader = je as unknown as JournalEntry
    const linesToInsert = valid.lines.map((l) => ({
      journal_entry_id: dbHeader.id,
      company_id: companyId,
      account_id: l.account_id,
      description: l.description || valid.description,
      debit: Number(l.debit) || 0,
      credit: Number(l.credit) || 0,
      partner_type: l.partner_type || 'none',
      partner_id: l.partner_id && isUuid(l.partner_id) ? l.partner_id : null,
    }))

    const { error: linesErr } = await getTable('journal_entry_lines').insert(linesToInsert as unknown as never)
    if (linesErr) {
      console.error('createJournalEntry lines insert failed:', linesErr)
      // Clean up orphan draft header if line insertion failed
      await getTable('journal_entries').delete().eq('id', dbHeader.id)
      throw new Error(linesErr.message)
    }

    await logSystemAction({
      branchId: dbHeader.branch_id,
      eventType: 'other',
      severity: 'info',
      targetTable: 'journal_entries',
      targetId: dbHeader.id,
      action: 'journal_entry_created',
      title: `Created Journal Voucher ${dbHeader.entry_number} (Draft)`,
      details: {
        entry_number: dbHeader.entry_number,
        description: dbHeader.description,
        total_debit: dbHeader.total_debit,
        total_credit: dbHeader.total_credit,
        line_count: linesToInsert.length,
      },
    })

    return {
      ...dbHeader,
      lines: valid.lines.map((l) => ({
        account_id: l.account_id,
        debit: Number(l.debit) || 0,
        credit: Number(l.credit) || 0,
        description: l.description || valid.description,
      })),
    }
  }

  // Offline / demo mode only
  const localList = getStoredJournalEntries()
  const entryNumber = `JV-${year}-${String(localList.length + 1).padStart(4, '0')}`
  const coaList = getStoredChartAccountsList()
  const coaMap = new Map(coaList.map((a) => [a.id, a]))
  const mappedLines = valid.lines.map((l) => {
    const acc = coaMap.get(l.account_id)
    return {
      account_id: l.account_id,
      account_code: acc?.account_code || 'ACC',
      account_name: acc?.account_name || 'Account',
      debit: Number(l.debit) || 0,
      credit: Number(l.credit) || 0,
      description: l.description || valid.description,
      partner_type: l.partner_type || 'none',
      partner_id: l.partner_id || null,
    }
  })

  const newEntry: JournalEntry = {
    id: `je-${Date.now()}`,
    company_id: companyId,
    branch_id: valid.branch_id,
    entry_number: entryNumber,
    entry_date: entryDate,
    description: valid.description,
    reference_type: valid.reference_type || 'manual',
    reference_id: null,
    total_debit: totalDebit,
    total_credit: totalCredit,
    status: 'draft' as const,
    created_at: new Date().toISOString(),
    created_by: useAuthStore.getState().user?.id || null,
    posted_at: null,
    posted_by: null,
    lines: mappedLines,
  }

  localList.unshift(newEntry)
  saveStoredJournalEntries(localList)
  return newEntry
}

export async function postJournalEntryService(journalEntryId: string, userId: string): Promise<void> {
  if (!isBackendOffline()) {
    if (!isUuid(journalEntryId)) {
      throw new Error('Invalid journal entry ID.')
    }
    const actorId = isUuid(userId) ? userId : (useAuthStore.getState().user?.id || '')
    const { error } = await callRpc('post_journal_entry', {
      p_journal_entry_id: journalEntryId,
      p_user_id: isUuid(actorId) ? actorId : '00000000-0000-0000-0000-000000000000',
    })
    if (error) {
      console.error('post_journal_entry RPC failed:', error)
      throw new Error(error.message)
    }
    return
  }

  // Offline / demo mode only
  const localList = getStoredJournalEntries()
  const entryIdx = localList.findIndex((j) => j.id === journalEntryId)
  if (entryIdx >= 0) {
    const je = localList[entryIdx]!
    if (je.status === 'posted') return

    const actorId = isUuid(userId) ? userId : (useAuthStore.getState().user?.id || null)
    je.status = 'posted'
    je.posted_at = new Date().toISOString()
    je.posted_by = actorId
    saveStoredJournalEntries(localList)

    try {
      const coaList = getStoredChartAccountsList()
      const coaMap = new Map(coaList.map((a) => [a.id, a]))
      const branchState = useBranchStore.getState()
      const branchName =
        (branchState.branchId === je.branch_id ? branchState.branchName : null) || 'Main Store'

      const existingGl = getStoredGlEntries().filter(
        (g) => !(g.reference_type === 'journal_entry' && g.reference_id === je.id)
      )
      const newGlRows = (je.lines || []).map((l, idx) => {
        const acc = coaMap.get(l.account_id)
        const debit = Number(l.debit) || 0
        const credit = Number(l.credit) || 0

        if (acc) {
          const delta = acc.normal_balance === 'debit' ? debit - credit : credit - debit
          acc.balance = Number(acc.balance || 0) + delta
        }

        return {
          id: `gl-je-${je.id}-${idx}`,
          entry_date: je.entry_date,
          entry_type: 'journal',
          reference_type: 'journal_entry',
          reference_id: je.id,
          reference_number: je.entry_number,
          account_id: l.account_id,
          account_code: acc?.account_code || l.account_code || 'JV',
          account_name: acc?.account_name || l.account_name || 'General Journal Account',
          account_type: acc?.account_type || 'asset',
          normal_balance: (acc?.normal_balance || 'debit') as 'debit' | 'credit',
          branch_id: je.branch_id,
          branch_name: branchName,
          debit,
          credit,
          narration: l.description || je.description,
          created_at: new Date().toISOString(),
        }
      })

      saveStoredGlEntries([...newGlRows, ...existingGl])
      if (coaList.length > 0) {
        saveStoredChartAccountsList(coaList)
      }
    } catch (err) {
      console.warn('Failed to sync journal to GL/COA:', err)
    }
  }
}

// --- Debit / Credit Notes ---

export async function fetchDebitCreditNotes(branchId?: string): Promise<DebitCreditNote[]> {
  if (!isBackendOffline()) {
    const companyId = await currentCompanyId()
    if (!isUuid(companyId)) return []

    let query = getTable('debit_credit_notes')
      .select('*')
      .eq('company_id', companyId)
      .order('note_date', { ascending: false })

    if (branchId && isUuid(branchId)) query = query.eq('branch_id', branchId)

    const { data, error } = await query
    if (error) {
      console.error('fetchDebitCreditNotes failed:', error)
      throw new Error(error.message)
    }
    return (data ?? []) as unknown as DebitCreditNote[]
  }

  let local = getStoredDebitCreditNotes()
  if (branchId) local = local.filter((n) => n.branch_id === branchId)
  return local
}

export async function createDebitCreditNote(payload: z.infer<typeof DebitCreditNoteSchema>): Promise<DebitCreditNote> {
  const valid = DebitCreditNoteSchema.parse(payload)
  const companyId = await currentCompanyId()
  const prefix = valid.note_type === 'debit_note' ? 'DN' : 'CN'
  const year = new Date().getFullYear()
  const noteDate = (valid.note_date && valid.note_date.trim() ? valid.note_date.trim() : new Date().toISOString().split('T')[0]) as string

  if (!isBackendOffline()) {
    if (!isUuid(companyId)) throw new Error('Company context is not loaded.')
    if (!isUuid(valid.branch_id)) throw new Error('Please select a valid branch.')
    if (!isUuid(valid.entity_id)) throw new Error('Please select a valid customer or vendor.')

    const numPrefix = `${prefix}-${year}-`
    const { data: existingNums } = await getTable('debit_credit_notes')
      .select('note_number')
      .eq('company_id', companyId)
      .ilike('note_number', `${numPrefix}%`)
      .order('note_number', { ascending: false })
      .limit(50)

    let maxSeq = 0
    for (const row of (existingNums ?? []) as unknown as Array<{ note_number?: string }>) {
      const m = (row.note_number || '').match(/(\d+)$/)
      if (m) {
        const n = parseInt(m[1]!, 10)
        if (n > maxSeq) maxSeq = n
      }
    }
    const noteNumber = `${numPrefix}${String(maxSeq + 1).padStart(4, '0')}`
    const actorId = useAuthStore.getState().user?.id

    const { data, error } = await getTable('debit_credit_notes')
      .insert({
        company_id: companyId,
        branch_id: valid.branch_id,
        note_number: noteNumber,
        note_type: valid.note_type,
        entity_type: valid.entity_type,
        entity_id: valid.entity_id,
        note_date: noteDate,
        amount: valid.amount,
        reason: valid.reason,
        status: 'draft',
        created_by: isUuid(actorId) ? actorId : null,
      } as unknown as never)
      .select('*')
      .single()

    if (error || !data) {
      console.error('createDebitCreditNote failed:', error)
      throw new Error(error?.message || 'Failed to create debit/credit note.')
    }
    return data as unknown as DebitCreditNote
  }

  const localList = getStoredDebitCreditNotes()
  const noteNumber = `${prefix}-${year}-${String(localList.length + 1).padStart(4, '0')}`
  const newNote: DebitCreditNote = {
    id: `dcn-${Date.now()}`,
    company_id: companyId,
    branch_id: valid.branch_id,
    note_number: noteNumber,
    note_type: valid.note_type,
    entity_type: valid.entity_type,
    entity_id: valid.entity_id,
    note_date: noteDate,
    amount: valid.amount,
    reason: valid.reason,
    status: 'draft',
    journal_entry_id: null,
    created_at: new Date().toISOString(),
  }

  localList.unshift(newNote)
  saveStoredDebitCreditNotes(localList)
  return newNote
}

// --- Financial Reports ---

export async function fetchTrialBalance(): Promise<TrialBalanceItem[]> {
  try {
    const companyId = await currentCompanyId()
    const { data, error } = await getTable('v_trial_balance')
      .select('*')
      .eq('company_id', companyId)
      .order('account_code', { ascending: true })
    if (!error && data) return data as unknown as TrialBalanceItem[]
  } catch (err) {
    console.error('fetchTrialBalance failed:', err)
  }

  const coa = getStoredChartAccountsList()
  return coa.map((a) => ({
    account_id: a.id,
    account_code: a.account_code,
    account_name: a.account_name,
    account_type: a.account_type,
    normal_balance: a.normal_balance,
    total_debit: a.normal_balance === 'debit' ? (a.balance || 0) : 0,
    total_credit: a.normal_balance === 'credit' ? (a.balance || 0) : 0,
    net_balance: a.balance || 0,
  }))
}

export async function fetchDayBook(branchId?: string): Promise<DayBookItem[]> {
  try {
    const companyId = await currentCompanyId()
    let query = getTable('v_day_book')
      .select('*')
      .order('entry_date', { ascending: false })
      .order('created_at', { ascending: false })

    if (isUuid(companyId)) query = query.eq('company_id', companyId)
    if (branchId && isUuid(branchId)) query = query.eq('branch_id', branchId)

    const { data, error } = await query
    if (!error && data) return data as unknown as DayBookItem[]
  } catch (err) {
    console.error('fetchDayBook failed:', err)
  }

  return []
}

export async function fetchProfitLoss(): Promise<ProfitLossItem[]> {
  try {
    const companyId = await currentCompanyId()
    const { data, error } = await getTable('v_profit_loss')
      .select('*')
      .order('account_code', { ascending: true })
    if (isUuid(companyId)) {
      // view filter if applicable
    }
    if (!error && data) return data as unknown as ProfitLossItem[]
  } catch (err) {
    console.error('fetchProfitLoss failed:', err)
  }

  return []
}

export async function fetchExpenseSummary(branchId?: string): Promise<ExpenseSummaryItem[]> {
  try {
    const companyId = await currentCompanyId()
    let query = getTable('v_expense_summary')
      .select('*')
      .order('total_expense', { ascending: false })

    if (isUuid(companyId)) query = query.eq('company_id', companyId)
    if (branchId && isUuid(branchId)) query = query.eq('branch_id', branchId)

    const { data, error } = await query
    if (!error && data) return data as unknown as ExpenseSummaryItem[]
  } catch (err) {
    console.error('fetchExpenseSummary failed:', err)
  }

  return []
}
