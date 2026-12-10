import { requireSupabase } from './client'
import { currentCompanyId, listLookup } from './masterData'
import { isBackendOffline } from '../lib/supabase'
import { findAccount } from '../lib/coaLookup'
import {
  getStoredDebitCreditNotes,
  saveStoredDebitCreditNotes,
  getStoredJournalEntries,
  saveStoredJournalEntries,
} from './accountingService'
import { getStoredChartAccountsList, saveStoredChartAccountsList } from './chartOfAccounts'
import { getStoredGlEntries, saveStoredGlEntries } from './generalLedger'
import { logSystemAction } from './auditService'
import {
  listCustomerBalances,
  getStoredArAdjustments,
  saveStoredArAdjustments,
} from './sales'
import { listSupplierBalances } from './purchasing'
import { useBranchStore } from '../stores/branchStore'
import { useAuthStore } from '../stores/authStore'
import { z } from 'zod'

type AdjustmentTableClient = {
  from: (table: string) => {
    select: (cols?: string) => AdjustmentQuery
    insert: (vals: unknown) => AdjustmentQuery
    update: (vals: unknown) => AdjustmentQuery
  }
  rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>
  auth: ReturnType<typeof requireSupabase>['auth']
}
type AdjustmentQuery = {
  select: (cols?: string) => AdjustmentQuery
  eq: (col: string, val: unknown) => AdjustmentQuery
  in: (col: string, vals: unknown[]) => AdjustmentQuery
  gte: (col: string, val: unknown) => AdjustmentQuery
  lte: (col: string, val: unknown) => AdjustmentQuery
  order: (col: string, opts?: { ascending?: boolean }) => AdjustmentQuery
  single: () => Promise<{ data: Record<string, unknown> | null; error: { message: string } | null }>
  maybeSingle: () => Promise<{ data: Record<string, unknown> | null; error: { message: string } | null }>
  then: <TResult1 = { data: Record<string, unknown>[] | null; error: { message: string } | null }, TResult2 = never>(
    onfulfilled?: ((value: { data: Record<string, unknown>[] | null; error: { message: string } | null }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ) => Promise<TResult1 | TResult2>
}

const db = () => requireSupabase() as unknown as AdjustmentTableClient

interface LedgerAmountRow {
  debit_amount: number | null
  credit_amount: number | null
}

interface PartyMapEntry {
  id: string
  name: string
  customer_code?: string
  vendor_code?: string
  phone?: string
}

interface CoaNoteAccount {
  id: string
  account_code: string
  account_name: string
  account_type?: string
  normal_balance?: string
  is_control_account?: boolean
}

type StoredNoteRow = Record<string, unknown> & {
  id: string
  company_id: string
  branch_id: string
  note_number: string
  note_type: 'credit_note' | 'debit_note'
  entity_type: 'customer' | 'vendor'
  entity_id: string
  note_date: string
  amount: number
  reason: string
  status: NoteStatus
  journal_entry_id: string | null
  created_at: string
  created_by?: string | null
  posted_at?: string | null
  posted_by?: string | null
  entity_name?: string
  branch_name?: string
}

const isUuid = (str: string | null | undefined): boolean =>
  typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str)

function toValidUuid(val: string): string {
  if (isUuid(val)) return val
  let hash = 0
  for (let i = 0; i < val.length; i++) {
    hash = (hash << 5) - hash + val.charCodeAt(i)
    hash |= 0
  }
  const hex = Math.abs(hash).toString(16).padStart(8, '0')
  return `00000000-0000-4000-8000-${hex.padStart(12, '0')}`
}

export type NoteType = 'debit_note' | 'credit_note'
export type EntityType = 'customer' | 'vendor'
export type NoteStatus = 'draft' | 'posted' | 'cancelled'

export interface AdjustmentNote {
  id: string
  company_id: string
  branch_id: string
  note_number: string
  note_type: NoteType
  entity_type: EntityType
  entity_id: string
  note_date: string
  amount: number
  reason: string
  status: NoteStatus
  journal_entry_id: string | null
  created_at: string
  created_by?: string | null
  posted_at?: string | null
  posted_by?: string | null
  // Enriched fields
  entity_name?: string
  entity_code?: string
  entity_phone?: string
  entity_balance?: number
  branch_name?: string
}

export interface AdjustmentNoteFilterParams {
  noteType?: NoteType | 'all'
  entityType?: EntityType | 'all'
  status?: NoteStatus | 'all'
  branchId?: string | 'all'
  search?: string
  dateFrom?: string
  dateTo?: string
}

export const CreateAdjustmentNoteSchema = z.object({
  branch_id: z.string().min(1, 'Please select a valid branch'),
  note_type: z.enum(['debit_note', 'credit_note']),
  entity_type: z.enum(['customer', 'vendor']),
  entity_id: z.string().min(1, 'Please select a customer or supplier'),
  note_date: z.string().min(1, 'Date is required'),
  amount: z.number().positive('Amount must be greater than zero'),
  reason: z.string().min(2, 'Please provide a reason for adjustment'),
  auto_post: z.boolean().optional(),
})

export type CreateAdjustmentNoteInput = z.infer<typeof CreateAdjustmentNoteSchema>

// ── 1. Fetch Next Sequence Number ───────────────────────────────────────────
export async function getNextAdjustmentNoteNumber(
  companyId: string,
  branchId: string,
  noteType: NoteType
): Promise<string> {
  const supabase = db()
  const sequenceType = noteType === 'credit_note' ? 'credit_note' : 'debit_note'
  const fallbackPrefix = noteType === 'credit_note' ? 'CN-' : 'DN-'

  if (isUuid(companyId) && isUuid(branchId) && !isBackendOffline()) {
    try {
      const { data, error } = await supabase.rpc('next_document_number', {
        p_company_id: companyId,
        p_branch_id: branchId,
        p_sequence_type: sequenceType,
      })
      if (!error && data) return String(data)
    } catch {
      // fallback if sequence RPC fails
    }
  }

  const randomSuffix = Math.floor(100000 + Math.random() * 900000)
  return `${fallbackPrefix}${randomSuffix}`
}

// ── 2. Fetch Entity Outstanding Balance ──────────────────────────────────────
export async function fetchPartyOutstandingBalance(
  entityType: EntityType,
  entityId: string
): Promise<number> {
  if (!entityId) return 0
  const supabase = db()
  const companyId = await currentCompanyId()

  if (isUuid(companyId) && isUuid(entityId) && !isBackendOffline()) {
    try {
      if (entityType === 'customer') {
        const { data, error } = await supabase
          .from('customer_ledger_entries')
          .select('debit_amount, credit_amount')
          .eq('company_id', companyId)
          .eq('customer_id', entityId)

        if (!error && data && data.length > 0) {
          return (data as unknown as LedgerAmountRow[]).reduce(
            (sum, r) => sum + (Number(r.debit_amount) || 0) - (Number(r.credit_amount) || 0),
            0
          )
        }
      } else {
        const { data, error } = await supabase
          .from('vendor_ledger_entries')
          .select('debit_amount, credit_amount')
          .eq('company_id', companyId)
          .eq('vendor_id', entityId)

        if (!error && data && data.length > 0) {
          return (data as unknown as LedgerAmountRow[]).reduce(
            (sum, r) => sum + (Number(r.credit_amount) || 0) - (Number(r.debit_amount) || 0),
            0
          )
        }
      }
    } catch (err) {
      console.error('Failed to fetch entity ledger balance from Supabase:', err)
    }
  }

  try {
    if (entityType === 'customer') {
      const balances = await listCustomerBalances()
      const match = balances.find((c) => c.customer_id === entityId)
      return Number(match?.total_outstanding || 0)
    } else {
      const balances = await listSupplierBalances()
      const match = balances.find((v) => v.vendor_id === entityId)
      return Number(match?.total_outstanding || 0)
    }
  } catch {
    return 0
  }
}

// ── 3. Fetch Adjustment Notes List ───────────────────────────────────────────
export async function fetchAdjustmentNotes(
  params: AdjustmentNoteFilterParams = {}
): Promise<AdjustmentNote[]> {
  const supabase = db()
  const localStored = getStoredDebitCreditNotes()
  let notes: StoredNoteRow[] = []

  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId()
      const session = (await supabase.auth.getSession()).data.session

      if (session) {
        let query = supabase
          .from('debit_credit_notes')
          .select('*')
          .order('note_date', { ascending: false })
          .order('created_at', { ascending: false })

        if (isUuid(companyId)) {
          query = query.eq('company_id', companyId)
        }
        if (params.noteType && params.noteType !== 'all') {
          query = query.eq('note_type', params.noteType)
        }
        if (params.entityType && params.entityType !== 'all') {
          query = query.eq('entity_type', params.entityType)
        }
        if (params.status && params.status !== 'all') {
          query = query.eq('status', params.status)
        }
        if (params.branchId && params.branchId !== 'all' && isUuid(params.branchId)) {
          query = query.eq('branch_id', params.branchId)
        }
        if (params.dateFrom) {
          query = query.gte('note_date', params.dateFrom)
        }
        if (params.dateTo) {
          query = query.lte('note_date', params.dateTo)
        }

        const { data: rawNotes, error } = await query
        if (!error && rawNotes && rawNotes.length > 0) {
          notes = rawNotes as unknown as StoredNoteRow[]
        }
      }
    } catch (err) {
      console.error('Failed to fetch adjustment notes from Supabase:', err)
    }
  }

  // Merge remote + local unsynced notes so local drafts/posts are never hidden
  const remoteIds = new Set(notes.map((n) => n.id))
  const localFiltered = (localStored as unknown as StoredNoteRow[]).filter((n) => !remoteIds.has(n.id))
  notes = [...notes, ...localFiltered]

  if (params.noteType && params.noteType !== 'all') notes = notes.filter((n) => n.note_type === params.noteType)
  if (params.entityType && params.entityType !== 'all') notes = notes.filter((n) => n.entity_type === params.entityType)
  if (params.status && params.status !== 'all') notes = notes.filter((n) => n.status === params.status)
  if (params.branchId && params.branchId !== 'all') notes = notes.filter((n) => n.branch_id === params.branchId)
  if (params.dateFrom) notes = notes.filter((n) => n.note_date >= params.dateFrom!)
  if (params.dateTo) notes = notes.filter((n) => n.note_date <= params.dateTo!)

  if (notes.length === 0) return []

  // Resolve entity & branch names from local lookups first, then Supabase
  const [localCustomers, localVendors] = await Promise.all([
    listLookup('customers').catch(() => []),
    listLookup('vendors').catch(() => []),
  ])
  const localBranches = await listLookup('branches', 'name').catch(() => [])

  const customerMap = new Map<string, PartyMapEntry>(
    localCustomers.map((c) => {
      const rec = c as unknown as { value?: string; id?: string; label?: string; name?: string; code?: string; phone?: string }
      const id = rec.value || rec.id || ''
      return [id, { id, name: rec.label || rec.name || '', customer_code: rec.code || '', phone: rec.phone || '' }]
    })
  )
  const vendorMap = new Map<string, PartyMapEntry>(
    localVendors.map((v) => {
      const rec = v as unknown as { value?: string; id?: string; label?: string; name?: string; code?: string; phone?: string }
      const id = rec.value || rec.id || ''
      return [id, { id, name: rec.label || rec.name || '', vendor_code: rec.code || '', phone: rec.phone || '' }]
    })
  )
  const branchMap = new Map<string, string>(localBranches.map((b) => [b.value, b.label]))

  const customerIds = Array.from(new Set(notes.filter((n) => n.entity_type === 'customer').map((n) => n.entity_id))).filter(isUuid)
  const vendorIds = Array.from(new Set(notes.filter((n) => n.entity_type === 'vendor').map((n) => n.entity_id))).filter(isUuid)
  const branchIds = Array.from(new Set(notes.map((n) => n.branch_id))).filter(isUuid)

  if (!isBackendOffline()) {
    const [customersRes, vendorsRes, branchesRes] = await Promise.all([
      customerIds.length > 0
        ? supabase.from('customers').select('id, name, customer_code, phone').in('id', customerIds)
        : Promise.resolve({ data: [], error: null }),
      vendorIds.length > 0
        ? supabase.from('vendors').select('id, name, vendor_code, phone').in('id', vendorIds)
        : Promise.resolve({ data: [], error: null }),
      branchIds.length > 0
        ? supabase.from('branches').select('id, name').in('id', branchIds)
        : Promise.resolve({ data: [], error: null }),
    ])
    if (customersRes.error) {
      console.error('Failed to load adjustment note customers:', customersRes.error)
      throw customersRes.error
    }
    if (vendorsRes.error) {
      console.error('Failed to load adjustment note vendors:', vendorsRes.error)
      throw vendorsRes.error
    }
    if (branchesRes.error) {
      console.error('Failed to load adjustment note branches:', branchesRes.error)
      throw branchesRes.error
    }

    ;((customersRes.data || []) as unknown as PartyMapEntry[]).forEach((c) => customerMap.set(c.id, c))
    ;((vendorsRes.data || []) as unknown as PartyMapEntry[]).forEach((v) => vendorMap.set(v.id, v))
    ;((branchesRes.data || []) as unknown as Array<{ id: string; name: string }>).forEach((b) => branchMap.set(b.id, b.name))
  }

  const enriched: AdjustmentNote[] = notes.map((row) => {
    let entityName = row.entity_name || (row.entity_type === 'customer' ? 'Customer Account' : 'Supplier Account')
    let entityCode = ''
    let entityPhone = ''

    if (row.entity_type === 'customer') {
      const c = customerMap.get(row.entity_id)
      if (c) {
        entityName = c.name
        entityCode = c.customer_code || ''
        entityPhone = c.phone || ''
      }
    } else {
      const v = vendorMap.get(row.entity_id)
      if (v) {
        entityName = v.name
        entityCode = v.vendor_code || ''
        entityPhone = v.phone || ''
      }
    }

    return {
      id: row.id,
      company_id: row.company_id,
      branch_id: row.branch_id,
      note_number: row.note_number,
      note_type: row.note_type,
      entity_type: row.entity_type,
      entity_id: row.entity_id,
      note_date: row.note_date,
      amount: Number(row.amount) || 0,
      reason: row.reason,
      status: row.status,
      journal_entry_id: row.journal_entry_id,
      created_at: row.created_at,
      created_by: row.created_by,
      posted_at: row.posted_at,
      posted_by: row.posted_by,
      entity_name: entityName,
      entity_code: entityCode,
      entity_phone: entityPhone,
      branch_name: branchMap.get(row.branch_id) || 'Primary Colombo Branch',
    }
  })

  if (params.search && params.search.trim()) {
    const q = params.search.toLowerCase().trim()
    return enriched.filter(
      (n) =>
        n.note_number.toLowerCase().includes(q) ||
        n.reason.toLowerCase().includes(q) ||
        (n.entity_name && n.entity_name.toLowerCase().includes(q)) ||
        (n.entity_code && n.entity_code.toLowerCase().includes(q))
    )
  }

  return enriched
}

// ── 4. Create Adjustment Note ────────────────────────────────────────────────
export async function createAdjustmentNote(
  input: CreateAdjustmentNoteInput
): Promise<AdjustmentNote> {
  const supabase = db()
  const companyId = await currentCompanyId()
  const validated = CreateAdjustmentNoteSchema.parse(input)

  const noteNumber = await getNextAdjustmentNoteNumber(
    companyId,
    validated.branch_id,
    validated.note_type
  )

  let currentUserId: string | null = useAuthStore.getState().user?.id || null
  if (!currentUserId && !isBackendOffline()) {
    try {
      const { data: userRes } = await supabase.auth.getUser()
      currentUserId = userRes?.user?.id || null
    } catch (err) {
      console.error('Failed to resolve current auth user for adjustment note:', err)
    }
  }

  const [lookupList] = await Promise.all([
    listLookup(validated.entity_type === 'customer' ? 'customers' : 'vendors').catch(() => []),
  ])
  const matchedParty = lookupList.find((p) => {
    const rec = p as unknown as { value?: string; id?: string }
    return (rec.value || rec.id) === validated.entity_id
  }) as unknown as { label?: string; name?: string } | undefined
  const branchState = useBranchStore.getState()
  const matchedBranchName = branchState.branchId === validated.branch_id ? branchState.branchName : null

  const initialStatus: NoteStatus = validated.auto_post ? 'posted' : 'draft'

  const createdNote: AdjustmentNote = {
    id: `note-${Date.now()}`,
    company_id: companyId,
    branch_id: validated.branch_id,
    note_number: noteNumber,
    note_type: validated.note_type,
    entity_type: validated.entity_type,
    entity_id: validated.entity_id,
    note_date: validated.note_date,
    amount: validated.amount,
    reason: validated.reason,
    status: initialStatus,
    journal_entry_id: null,
    created_at: new Date().toISOString(),
    created_by: currentUserId,
    posted_at: validated.auto_post ? new Date().toISOString() : null,
    posted_by: validated.auto_post ? currentUserId : null,
    entity_name: matchedParty?.label || matchedParty?.name,
    branch_name: matchedBranchName || 'Main Store',
  }

  const existingNotes = getStoredDebitCreditNotes()
  saveStoredDebitCreditNotes([createdNote as unknown as (typeof existingNotes)[number], ...existingNotes])

  if (!isBackendOffline() && isUuid(companyId)) {
    try {
      const { data, error } = await supabase
        .from('debit_credit_notes')
        .insert({
          company_id: toValidUuid(companyId),
          branch_id: toValidUuid(validated.branch_id),
          note_number: noteNumber,
          note_type: validated.note_type,
          entity_type: validated.entity_type,
          entity_id: toValidUuid(validated.entity_id),
          note_date: validated.note_date,
          amount: validated.amount,
          reason: validated.reason,
          status: initialStatus,
          created_by: currentUserId,
          posted_at: validated.auto_post ? new Date().toISOString() : null,
          posted_by: validated.auto_post ? currentUserId : null,
        })
        .select()
        .single()

      if (!error && data) {
        createdNote.id = String(data.id)
        saveStoredDebitCreditNotes([createdNote as unknown as (typeof existingNotes)[number], ...existingNotes])
      }
    } catch {
      // optimistic fallback kept
    }
  }

  await logSystemAction({
    branchId: createdNote.branch_id,
    eventType: 'other',
    severity: 'info',
    targetTable: 'debit_credit_notes',
    targetId: createdNote.id,
    action: 'adjustment_note_created',
    title: `Created ${createdNote.note_type === 'credit_note' ? 'Credit Note' : 'Debit Note'} ${createdNote.note_number} (${initialStatus})`,
    details: {
      note_number: createdNote.note_number,
      note_type: createdNote.note_type,
      entity_type: createdNote.entity_type,
      entity_name: createdNote.entity_name,
      amount: createdNote.amount,
    },
  })

  if (validated.auto_post) {
    try {
      await syncPostedNoteEffects(createdNote as unknown as StoredNoteRow)
    } catch (e) {
      console.warn('Note posted but journal/GL sync deferred:', e)
    }
  }

  return createdNote
}

// ── 5. Post Adjustment Note ──────────────────────────────────────────────────
export async function postAdjustmentNote(noteId: string): Promise<void> {
  const localList = getStoredDebitCreditNotes()
  const existingIndex = localList.findIndex((n) => n.id === noteId)
  const actorId = useAuthStore.getState().user?.id || null
  let targetNote: StoredNoteRow | null = existingIndex !== -1 ? (localList[existingIndex] as unknown as StoredNoteRow) : null

  if (targetNote && targetNote.status === 'posted') {
    return
  }

  if (existingIndex !== -1 && targetNote) {
    const updated = {
      ...targetNote,
      status: 'posted' as const,
      posted_at: new Date().toISOString(),
      posted_by: actorId,
    }
    localList[existingIndex] = updated
    saveStoredDebitCreditNotes(localList)
    targetNote = updated
  }

  if (!isBackendOffline() && isUuid(noteId)) {
    try {
      const supabase = db()
      const { data: userRes } = await supabase.auth.getUser()
      const currentUserId = userRes?.user?.id || actorId

      const { data: note } = await supabase
        .from('debit_credit_notes')
        .select('*')
        .eq('id', noteId)
        .maybeSingle()

      if (note && note.status === 'draft') {
        await supabase
          .from('debit_credit_notes')
          .update({
            status: 'posted',
            posted_at: new Date().toISOString(),
            posted_by: currentUserId,
          })
          .eq('id', noteId)

        targetNote = { ...(note as unknown as StoredNoteRow), status: 'posted', posted_at: new Date().toISOString(), posted_by: currentUserId }
      }
    } catch {
      // optimistic state is persisted
    }
  }

  if (targetNote) {
    try {
      await syncPostedNoteEffects(targetNote)
    } catch (e) {
      console.warn('Failed to sync posted adjustment note:', e)
    }
  }
}

// ── 6. Cancel Adjustment Note ────────────────────────────────────────────────
export async function cancelAdjustmentNote(
  noteId: string,
  cancellationReason: string
): Promise<void> {
  const localList = getStoredDebitCreditNotes()
  const existingIndex = localList.findIndex((n) => n.id === noteId)
  let cancelledNote: StoredNoteRow | null = null
  if (existingIndex !== -1 && localList[existingIndex]) {
    const existing = localList[existingIndex]!
    cancelledNote = {
      ...existing,
      status: 'cancelled',
      reason: `${existing.reason} [CANCELLED: ${cancellationReason}]`,
    }
    localList[existingIndex] = cancelledNote
    saveStoredDebitCreditNotes(localList)
  }

  if (!isBackendOffline() && isUuid(noteId)) {
    try {
      const supabase = db()
      const { data: note } = await supabase
        .from('debit_credit_notes')
        .select('*')
        .eq('id', noteId)
        .maybeSingle()

      if (note && note.status !== 'cancelled') {
        const updatedReason = `${note.reason} [CANCELLED: ${cancellationReason}]`
        await supabase
          .from('debit_credit_notes')
          .update({
            status: 'cancelled',
            reason: updatedReason,
          })
          .eq('id', noteId)
        cancelledNote = { ...(note as unknown as StoredNoteRow), status: 'cancelled', reason: updatedReason }
      }
    } catch {
      // optimistic state is persisted
    }
  }

  if (cancelledNote) {
    await logSystemAction({
      branchId: cancelledNote.branch_id,
      eventType: 'other',
      severity: 'warning',
      targetTable: 'debit_credit_notes',
      targetId: cancelledNote.id,
      action: 'adjustment_note_cancelled',
      title: `Cancelled Adjustment Note ${cancelledNote.note_number}`,
      details: {
        note_number: cancelledNote.note_number,
        cancellation_reason: cancellationReason,
      },
    })
  }
}

// ── 7. Sync posted note to Journal Entries, GL, COA, Party Ledger & Audit ───
async function syncPostedNoteEffects(note: StoredNoteRow): Promise<void> {
  const supabase = db()
  const companyId = await currentCompanyId()
  const coaList = getStoredChartAccountsList()
  let accounts: CoaNoteAccount[] = [...(coaList as unknown as CoaNoteAccount[])]

  if (accounts.length === 0 && isUuid(companyId) && !isBackendOffline()) {
    const { data: coaAccounts, error: coaErr } = await supabase
      .from('chart_of_accounts')
      .select('id, account_code, account_name, account_type, normal_balance, is_control_account')
      .eq('company_id', companyId)
      .eq('is_active', true)
    if (coaErr) {
      console.error('Failed to fetch chart_of_accounts for adjustment note sync:', coaErr)
      throw coaErr
    }
    if (coaAccounts) accounts = coaAccounts as unknown as CoaNoteAccount[]
  }

  const arAccount = findAccount(accounts, {
    codes: ['1100'],
    nameIncludes: ['receivable'],
    controlAccount: true,
  }) ?? findAccount(accounts, { codes: ['1100'], nameIncludes: ['receivable'] })
  const apAccount = findAccount(accounts, {
    codes: ['2000'],
    nameIncludes: ['payable'],
    controlAccount: true,
  }) ?? findAccount(accounts, { codes: ['2000'], nameIncludes: ['payable'] })
  const salesAdjAccount = findAccount(accounts, {
    codes: ['4100'],
    nameIncludes: ['sales return'],
    accountTypes: ['income', 'expense'],
  })
  const purchaseAdjAccount = findAccount(accounts, {
    codes: ['5100'],
    nameIncludes: ['purchase return'],
    accountTypes: ['cost_of_sales', 'expense'],
  })

  let debitAcc: CoaNoteAccount | undefined
  let creditAcc: CoaNoteAccount | undefined

  if (note.entity_type === 'customer') {
    if (note.note_type === 'credit_note') {
      debitAcc = salesAdjAccount || accounts[0]
      creditAcc = arAccount || accounts[1]
    } else {
      debitAcc = arAccount || accounts[0]
      creditAcc = salesAdjAccount || accounts[1]
    }
  } else {
    if (note.note_type === 'debit_note') {
      debitAcc = apAccount || accounts[0]
      creditAcc = purchaseAdjAccount || accounts[1]
    } else {
      debitAcc = purchaseAdjAccount || accounts[0]
      creditAcc = apAccount || accounts[1]
    }
  }

  const amount = Number(note.amount) || 0
  const userId = useAuthStore.getState().user?.id || null
  const jeNumber = `JV-${note.note_number}`
  const description = `${note.note_type === 'credit_note' ? 'Credit Note' : 'Debit Note'} ${note.note_number}: ${note.reason}`
  const branchState = useBranchStore.getState()
  const branchName =
    (branchState.branchId === note.branch_id ? branchState.branchName : null) ||
    note.branch_name ||
    'Main Store'

  let linkedJeId = `je-note-${note.id}`

  // 1) Create & persist posted Journal Entry locally (and Supabase if online)
  if (debitAcc && creditAcc && debitAcc.id !== creditAcc.id) {
    if (!isBackendOffline() && isUuid(companyId)) {
      try {
        const { data: je, error: jeErr } = await supabase
          .from('journal_entries')
          .insert({
            company_id: companyId,
            branch_id: toValidUuid(note.branch_id),
            entry_number: jeNumber,
            entry_date: note.note_date,
            description,
            reference_type: 'debit_credit_note',
            reference_id: isUuid(note.id) ? note.id : null,
            total_debit: amount,
            total_credit: amount,
            status: 'posted',
            created_by: userId,
            posted_at: new Date().toISOString(),
            posted_by: userId,
          })
          .select()
          .single()

        if (!jeErr && je) {
          linkedJeId = String(je.id)
          await supabase.from('journal_entry_lines').insert([
            {
              journal_entry_id: String(je.id),
              company_id: companyId,
              account_id: debitAcc.id,
              description,
              debit: amount,
              credit: 0,
              partner_type: note.entity_type,
              partner_id: isUuid(note.entity_id) ? note.entity_id : null,
            },
            {
              journal_entry_id: je.id,
              company_id: companyId,
              account_id: creditAcc.id,
              description,
              debit: 0,
              credit: amount,
              partner_type: note.entity_type,
              partner_id: isUuid(note.entity_id) ? note.entity_id : null,
            },
          ])

          if (isUuid(note.id)) {
            await supabase
              .from('debit_credit_notes')
              .update({ journal_entry_id: je.id })
              .eq('id', note.id)
          }
        }
      } catch (jeErr) {
        console.error('Failed to sync adjustment note journal entry to Supabase:', jeErr)
      }
    }

    // Save local Journal Entry
    const existingJournals = getStoredJournalEntries().filter(
      (j) => !(j.reference_type === 'debit_credit_note' && j.reference_id === note.id)
    )
    saveStoredJournalEntries([
      {
        id: linkedJeId,
        company_id: companyId,
        branch_id: note.branch_id,
        entry_number: jeNumber,
        entry_date: note.note_date,
        description,
        reference_type: 'debit_credit_note',
        reference_id: note.id,
        total_debit: amount,
        total_credit: amount,
        status: 'posted',
        created_at: new Date().toISOString(),
        created_by: userId,
        posted_at: new Date().toISOString(),
        posted_by: userId,
        lines: [
          {
            account_id: debitAcc.id,
            account_code: debitAcc.account_code,
            account_name: debitAcc.account_name,
            debit: amount,
            credit: 0,
            description,
            partner_type: note.entity_type,
            partner_id: note.entity_id,
          },
          {
            account_id: creditAcc.id,
            account_code: creditAcc.account_code,
            account_name: creditAcc.account_name,
            debit: 0,
            credit: amount,
            description,
            partner_type: note.entity_type,
            partner_id: note.entity_id,
          },
        ],
      },
      ...existingJournals,
    ])

    // 2) Sync to General Ledger
    const existingGl = getStoredGlEntries().filter(
      (g) => !(g.reference_type === 'debit_credit_note' && g.reference_id === note.id)
    )
    saveStoredGlEntries([
      {
        id: `gl-note-${note.id}-dr`,
        entry_date: note.note_date,
        entry_type: 'adjustment_note',
        reference_type: 'debit_credit_note',
        reference_id: note.id,
        reference_number: note.note_number,
        account_id: debitAcc.id,
        account_code: debitAcc.account_code || 'ADJ',
        account_name: debitAcc.account_name || 'Adjustment Account',
        account_type: debitAcc.account_type || 'asset',
        normal_balance: (debitAcc.normal_balance || 'debit') as 'debit' | 'credit',
        branch_id: note.branch_id,
        branch_name: branchName,
        debit: amount,
        credit: 0,
        narration: description,
        created_at: new Date().toISOString(),
      },
      {
        id: `gl-note-${note.id}-cr`,
        entry_date: note.note_date,
        entry_type: 'adjustment_note',
        reference_type: 'debit_credit_note',
        reference_id: note.id,
        reference_number: note.note_number,
        account_id: creditAcc.id,
        account_code: creditAcc.account_code || 'ADJ',
        account_name: creditAcc.account_name || 'Adjustment Account',
        account_type: creditAcc.account_type || 'asset',
        normal_balance: (creditAcc.normal_balance || 'credit') as 'debit' | 'credit',
        branch_id: note.branch_id,
        branch_name: branchName,
        debit: 0,
        credit: amount,
        narration: description,
        created_at: new Date().toISOString(),
      },
      ...existingGl,
    ])

    // 3) Update Chart of Accounts balances
    if (coaList.length > 0) {
      const drCoa = coaList.find((a) => a.id === debitAcc.id)
      if (drCoa) {
        drCoa.balance = Number(drCoa.balance || 0) + (drCoa.normal_balance === 'debit' ? amount : -amount)
      }
      const crCoa = coaList.find((a) => a.id === creditAcc.id)
      if (crCoa) {
        crCoa.balance = Number(crCoa.balance || 0) + (crCoa.normal_balance === 'credit' ? amount : -amount)
      }
      saveStoredChartAccountsList(coaList)
    }
  }

  // 4) Sync Customer AR Ledger Adjustments if Customer Note
  if (note.entity_type === 'customer') {
    const existingAdj = getStoredArAdjustments().filter(
      (a) => a.reference_number !== note.note_number
    )
    saveStoredArAdjustments([
      {
        id: `adj-note-${note.id}`,
        customer_id: note.entity_id,
        entry_date: note.note_date,
        entry_type: note.note_type === 'credit_note' ? 'credit_note' : 'debit_note',
        reference_number: note.note_number,
        direction: note.note_type === 'credit_note' ? 'credit' : 'debit',
        amount,
        notes: note.reason,
        branch_name: branchName,
        created_user: useAuthStore.getState().user?.displayName || 'Administrator',
        created_at: new Date().toISOString(),
      },
      ...existingAdj,
    ])
  }

  // 5) Update local note with journal_entry_id
  const notesList = getStoredDebitCreditNotes()
  const nIdx = notesList.findIndex((n) => n.id === note.id)
  if (nIdx >= 0 && notesList[nIdx]) {
    notesList[nIdx] = { ...notesList[nIdx]!, journal_entry_id: linkedJeId }
    saveStoredDebitCreditNotes(notesList)
  }

  // 6) Audit Trail
  await logSystemAction({
    branchId: note.branch_id,
    eventType: 'other',
    severity: 'info',
    targetTable: 'debit_credit_notes',
    targetId: note.id,
    action: 'adjustment_note_posted',
    title: `Posted ${note.note_type === 'credit_note' ? 'Credit Note' : 'Debit Note'} ${note.note_number} to GL & Party Ledger`,
    newValues: {
      note_number: note.note_number,
      note_type: note.note_type,
      entity_type: note.entity_type,
      entity_id: note.entity_id,
      amount,
      journal_entry_id: linkedJeId,
    },
  })
}
