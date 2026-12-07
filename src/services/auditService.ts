import dayjs from 'dayjs'
import { requireSupabase } from './client'
import { currentCompanyId } from './masterData'
import { isBackendOffline } from '../lib/supabase'
import { formatBusinessDate } from '../lib/dates'
import { useAuthStore } from '../stores/authStore'
import { useBranchStore } from '../stores/branchStore'
import { getStoredInvoices, getStoredCustomerReceipts } from './sales'
import { getAllLocalPurchases, getStoredSupplierPayments } from './purchasing'
import type { SystemAuditLogEntry, AuditFilterState, AuditSeverity, AuditEventType } from '../types/audit'

export interface RawDbAuditLogRow {
  id: string
  company_id: string
  branch_id: string | null
  user_id: string | null
  action: string
  module: string
  table_name: string
  record_id: string | null
  old_values: Record<string, unknown> | null
  new_values: Record<string, unknown> | null
  reason: string | null
  ip_address: string | null
  user_agent: string | null
  created_at: string
}

export interface StaffIdentity {
  id: string
  full_name: string
  email: string
}

export interface AuditSyncDiagnostics {
  mode: 'synced' | 'offline' | 'rpc_missing' | 'rls_denied' | 'error'
  remoteCount: number
  detail?: string
}

let lastSyncDiagnostics: AuditSyncDiagnostics = {
  mode: isBackendOffline() ? 'offline' : 'synced',
  remoteCount: 0,
}

export function getAuditSyncDiagnostics(): AuditSyncDiagnostics {
  return lastSyncDiagnostics
}

type RpcResult<T = unknown> = { data: T; error: { message: string; code?: string } | null }

const callRpc = <T = unknown>(name: string, args?: Record<string, unknown>) =>
  (requireSupabase().rpc as unknown as (
    functionName: string,
    parameters?: Record<string, unknown>
  ) => Promise<RpcResult<T>>)(name, args)

interface DynamicQueryResult<T = Record<string, unknown>> {
  data: T[] | null
  error: { message: string; code?: string } | null
}

interface DynamicTableBuilder {
  select: (columns: string) => DynamicFilterBuilder
}

interface DynamicFilterBuilder extends PromiseLike<DynamicQueryResult> {
  eq: (column: string, value: unknown) => DynamicFilterBuilder
  gte: (column: string, value: string) => DynamicFilterBuilder
  lte: (column: string, value: string) => DynamicFilterBuilder
  order: (column: string, opts?: { ascending?: boolean }) => DynamicFilterBuilder
  limit: (count: number) => DynamicFilterBuilder
}

const getTable = (tableName: string): DynamicTableBuilder =>
  (requireSupabase().from as unknown as (tbl: string) => DynamicTableBuilder)(tableName)

const LOCAL_AUDIT_STORAGE_KEY = 'bb_system_audit_logs_v1'

const VALID_SEVERITIES = new Set<AuditSeverity>(['info', 'warning', 'critical', 'medium', 'high'])
const VALID_EVENT_TYPES = new Set<AuditEventType>([
  'login',
  'session_open',
  'session_close',
  'shift_open',
  'shift_close',
  'invoice_void',
  'price_override',
  'manual_journal',
  'cheque_bounce',
  'stock_reversal',
  'cash_movement',
  'petty_cash_post',
  'user_privilege_change',
  'permission_change',
  'other',
])

function isUuid(v?: string | null): boolean {
  return !!v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
}

function getLocalAuditLogs(): SystemAuditLogEntry[] {
  try {
    const raw = localStorage.getItem(LOCAL_AUDIT_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed as SystemAuditLogEntry[]
    }
  } catch {
    /* ignore malformed local audit cache */
  }
  return []
}

function appendLocalAuditLog(entry: SystemAuditLogEntry): void {
  try {
    const list = getLocalAuditLogs()
    list.unshift(entry)
    localStorage.setItem(LOCAL_AUDIT_STORAGE_KEY, JSON.stringify(list.slice(0, 500)))
  } catch {
    /* ignore localStorage quota errors */
  }
}

function tryParseReasonMetadata(reason: string | null | undefined): Record<string, unknown> | null {
  if (!reason) return null
  const trimmed = reason.trim()
  if (!trimmed) return null
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>
      }
    } catch {
      /* treat plain text if JSON parse fails */
    }
  }
  return { reason: trimmed }
}

function humanizeIdentifier(value: string): string {
  return value
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
}

function pickDocRef(
  newVals: Record<string, unknown> | null,
  oldVals: Record<string, unknown> | null,
  recordId: string | null
): string {
  const keys = [
    'invoice_number',
    'return_number',
    'purchase_number',
    'payment_number',
    'receipt_number',
    'document_number',
    'journal_number',
    'entry_number',
    'cheque_number',
    'voucher_number',
    'sku',
    'code',
    'name',
    'full_name',
    'title',
  ]
  for (const key of keys) {
    const v = newVals?.[key] ?? oldVals?.[key]
    if (typeof v === 'string' && v.trim()) return v.trim()
  }
  return recordId ? `#${recordId.slice(0, 8)}` : ''
}

export function mapAuditLogRowToEntry(
  row: RawDbAuditLogRow,
  profileMap: Map<string, StaffIdentity>,
  branchMap: Map<string, string>
): SystemAuditLogEntry {
  const reasonMeta = tryParseReasonMetadata(row.reason)
  const actionRaw = String(reasonMeta?.action || row.action || 'other')
  const actionLower = actionRaw.toLowerCase()
  const tableLower = String(row.table_name || '').toLowerCase()
  const oldVals = row.old_values ?? null
  const newVals = row.new_values ?? null

  const metaEventType =
    typeof reasonMeta?.event_type === 'string' && VALID_EVENT_TYPES.has(reasonMeta.event_type as AuditEventType)
      ? (reasonMeta.event_type as AuditEventType)
      : null
  const metaSeverity =
    typeof reasonMeta?.severity === 'string' && VALID_SEVERITIES.has(reasonMeta.severity as AuditSeverity)
      ? (reasonMeta.severity as AuditSeverity)
      : null

  let eventType: AuditEventType = metaEventType ?? 'other'
  let severity: AuditSeverity = metaSeverity ?? 'info'
  let metaAction = actionRaw
  let title = typeof reasonMeta?.title === 'string' && reasonMeta.title ? reasonMeta.title : ''

  const docRef = pickDocRef(newVals, oldVals, row.record_id)
  const opLabel =
    actionLower === 'insert'
      ? 'Created'
      : actionLower === 'update'
        ? 'Updated'
        : actionLower === 'delete'
          ? 'Deleted'
          : humanizeIdentifier(actionRaw)

  if (actionLower === 'login' || eventType === 'login') {
    eventType = 'login'
    metaAction = 'login'
    severity = metaSeverity ?? 'info'
    if (!title) title = 'User Signed In'
  } else if (actionLower === 'logout' || (eventType === 'session_close' && metaAction === 'logout')) {
    eventType = 'session_close'
    metaAction = 'logout'
    severity = metaSeverity ?? 'info'
    if (!title) title = 'User Signed Out'
  } else if (tableLower === 'sales_invoices') {
    const newStatus = String(newVals?.status || '').toLowerCase()
    const isVoid = newStatus === 'cancelled' || newStatus === 'reversed' || actionLower === 'delete'
    if (!metaEventType) eventType = isVoid ? 'invoice_void' : 'other'
    if (!metaSeverity) severity = isVoid ? 'critical' : 'info'
    if (!reasonMeta?.action) metaAction = isVoid ? 'invoice_void' : 'pos_invoice_posted'
    if (!title) {
      const amountSuffix =
        typeof newVals?.grand_total === 'number' ? ` (Rs. ${Number(newVals.grand_total).toFixed(2)})` : ''
      title = isVoid
        ? `Sales Invoice ${humanizeIdentifier(newStatus || 'Deleted')}: ${docRef}`.trim()
        : `Sales Invoice ${opLabel}: ${docRef}${amountSuffix}`.trim()
    }
  } else if (tableLower === 'sales_returns') {
    if (!metaEventType) eventType = 'stock_reversal'
    if (!metaSeverity) severity = 'warning'
    if (!reasonMeta?.action) metaAction = 'sales_return_posted'
    if (!title) title = `Sales Return ${opLabel}: ${docRef}`.trim()
  } else if (tableLower === 'invoice_payments' || tableLower === 'customer_receipts') {
    if (!metaSeverity) severity = actionLower === 'delete' ? 'warning' : 'info'
    if (!reasonMeta?.action) metaAction = 'customer_receipt_posted'
    if (!title) title = `Customer Receipt ${opLabel}: ${docRef}`.trim()
  } else if (tableLower === 'purchases') {
    const newStatus = String(newVals?.status || '').toLowerCase()
    const isRev = newStatus === 'cancelled' || newStatus === 'reversed' || actionLower === 'delete'
    if (!metaEventType) eventType = isRev ? 'stock_reversal' : 'other'
    if (!metaSeverity) severity = isRev ? 'high' : 'info'
    if (!reasonMeta?.action) metaAction = isRev ? 'purchase_reversed' : 'purchase_grn_posted'
    if (!title) title = `Purchase GRN ${opLabel}: ${docRef}`.trim()
  } else if (tableLower === 'purchase_returns') {
    if (!metaEventType) eventType = 'stock_reversal'
    if (!metaSeverity) severity = 'warning'
    if (!reasonMeta?.action) metaAction = 'purchase_return_posted'
    if (!title) title = `Purchase Return ${opLabel}: ${docRef}`.trim()
  } else if (tableLower === 'purchase_payments' || tableLower === 'supplier_payments') {
    if (!metaSeverity) severity = actionLower === 'delete' ? 'warning' : 'info'
    if (!reasonMeta?.action) metaAction = 'vendor_payment_posted'
    if (!title) title = `Supplier Payment ${opLabel}: ${docRef}`.trim()
  } else if (tableLower === 'inventory_documents' || tableLower === 'stock_movements') {
    const moveType = String(newVals?.movement_type || newVals?.document_type || '').toLowerCase()
    const isRev = moveType.includes('reversal') || moveType.includes('damage') || moveType.includes('write')
    if (!metaEventType) eventType = isRev ? 'stock_reversal' : 'other'
    if (!metaSeverity) severity = isRev ? 'warning' : 'info'
    if (!reasonMeta?.action) metaAction = 'stock_adjustment'
    if (!title) title = `Stock ${humanizeIdentifier(tableLower === 'stock_movements' ? 'Movement' : 'Document')} ${opLabel}: ${docRef}`.trim()
  } else if (tableLower === 'cash_register_sessions' || tableLower === 'cash_movements') {
    const status = String(newVals?.status || '').toLowerCase()
    if (!metaEventType) {
      eventType =
        tableLower === 'cash_movements'
          ? 'cash_movement'
          : status === 'closed'
            ? 'shift_close'
            : 'shift_open'
    }
    if (!title) title = `${humanizeIdentifier(tableLower)} ${opLabel}: ${docRef}`.trim()
  } else if (tableLower === 'petty_cash_vouchers' || tableLower === 'petty_cash') {
    if (!metaEventType) eventType = 'petty_cash_post'
    if (!title) title = `Petty Cash ${opLabel}: ${docRef}`.trim()
  } else if (tableLower === 'journal_entries' || tableLower === 'debit_credit_notes') {
    if (!metaEventType) eventType = 'manual_journal'
    if (!reasonMeta?.action) metaAction = 'journal_entry_posted'
    if (!title) title = `${humanizeIdentifier(tableLower)} ${opLabel}: ${docRef}`.trim()
  } else if (tableLower === 'cheques') {
    const status = String(newVals?.status || '').toLowerCase()
    const isBounce = status.includes('bounce') || status.includes('return')
    if (!metaEventType) eventType = isBounce ? 'cheque_bounce' : 'other'
    if (!metaSeverity) severity = isBounce ? 'warning' : 'info'
    if (!title) title = `Cheque ${opLabel}: ${docRef}`.trim()
  } else if (
    tableLower === 'user_roles' ||
    tableLower === 'user_permissions' ||
    tableLower === 'role_permissions' ||
    tableLower === 'profiles' ||
    tableLower === 'staff_profiles'
  ) {
    if (!metaEventType) {
      eventType = tableLower === 'role_permissions' ? 'permission_change' : 'user_privilege_change'
    }
    if (!metaSeverity) severity = 'critical'
    if (!title) title = `Security / ${humanizeIdentifier(tableLower)} ${opLabel}: ${docRef}`.trim()
  } else if (!title) {
    if (!metaSeverity && actionLower === 'delete') severity = 'warning'
    title = `${humanizeIdentifier(row.table_name || row.module || 'system')} ${opLabel}${docRef ? `: ${docRef}` : ''}`.trim()
  }

  const resolvedUser = row.user_id ? profileMap.get(row.user_id) : undefined
  const metaName =
    (typeof reasonMeta?.full_name === 'string' && reasonMeta.full_name) ||
    (typeof reasonMeta?.staff_name === 'string' && reasonMeta.staff_name) ||
    undefined
  const metaEmail = typeof reasonMeta?.email === 'string' && reasonMeta.email ? reasonMeta.email : undefined

  const userName =
    resolvedUser?.full_name ||
    metaName ||
    metaEmail ||
    (row.user_id ? `Staff (${row.user_id.slice(0, 8)})` : 'System / Automated Trigger')
  const userEmail = resolvedUser?.email || metaEmail || undefined

  const branchName =
    (row.branch_id && branchMap.get(row.branch_id)) ||
    (typeof reasonMeta?.branch_name === 'string' ? reasonMeta.branch_name : undefined) ||
    (row.branch_id ? undefined : 'Global')

  const mergedMetadata: Record<string, unknown> = {
    ...(reasonMeta || {}),
    action: metaAction,
    title,
    db_action: row.action,
    module: row.module,
    ...(row.user_agent ? { user_agent: row.user_agent } : {}),
  }

  return {
    id: row.id,
    company_id: row.company_id,
    branch_id: row.branch_id,
    user_id: row.user_id,
    event_type: eventType,
    severity,
    target_table: row.table_name || null,
    target_id: row.record_id || null,
    ip_address: row.ip_address || null,
    old_values: oldVals,
    new_values: newVals,
    metadata: mergedMetadata,
    created_at: row.created_at,
    user_name: userName,
    user_email: userEmail,
    branch_name: branchName,
  }
}

async function fetchCompanyIdentityMaps(companyId: string): Promise<{
  profileMap: Map<string, StaffIdentity>
  branchMap: Map<string, string>
}> {
  const profileMap = new Map<string, StaffIdentity>()
  const branchMap = new Map<string, string>()

  if (isBackendOffline() || !isUuid(companyId)) {
    return { profileMap, branchMap }
  }

  const [profilesRes, staffRes, branchesRes] = await Promise.allSettled([
    getTable('profiles').select('id, full_name, username').eq('company_id', companyId).limit(500),
    getTable('staff_profiles')
      .select('id, user_id, first_name, last_name, email, staff_code')
      .eq('company_id', companyId)
      .limit(500),
    getTable('branches').select('id, name').eq('company_id', companyId).limit(200),
  ])

  if (profilesRes.status === 'fulfilled' && !profilesRes.value.error && profilesRes.value.data) {
    for (const row of profilesRes.value.data) {
      const id = String(row.id || '')
      if (!id) continue
      const username = String(row.username || '').trim()
      const fullName = String(row.full_name || '').trim() || username || `User (${id.slice(0, 8)})`
      profileMap.set(id, { id, full_name: fullName, email: username.includes('@') ? username : '' })
    }
  }

  if (staffRes.status === 'fulfilled' && !staffRes.value.error && staffRes.value.data) {
    for (const row of staffRes.value.data) {
      const uid = String(row.user_id || '')
      if (!uid) continue
      const fullName = [row.first_name, row.last_name].filter(Boolean).join(' ').trim()
      const email = String(row.email || '')
      const existing = profileMap.get(uid)
      if (!existing) {
        profileMap.set(uid, {
          id: uid,
          full_name: fullName || email || `Staff (${uid.slice(0, 8)})`,
          email,
        })
      } else if (!existing.full_name && fullName) {
        existing.full_name = fullName
      }
    }
  }

  if (branchesRes.status === 'fulfilled' && !branchesRes.value.error && branchesRes.value.data) {
    for (const row of branchesRes.value.data) {
      const id = String(row.id || '')
      const name = String(row.name || '')
      if (id && name) branchMap.set(id, name)
    }
  }

  return { profileMap, branchMap }
}

/**
 * Fallback reader when audit_logs is empty or blocked by older RLS policies:
 * reads genuine remote sales_invoices and purchases using ONLY their recorded actor UUIDs,
 * never attributing another user's document to the currently signed-in viewer.
 */
async function fetchRemoteOperationalFallback(
  companyId: string,
  profileMap: Map<string, StaffIdentity>,
  branchMap: Map<string, string>,
  seenEntityKeys: Set<string>
): Promise<SystemAuditLogEntry[]> {
  if (isBackendOffline() || !isUuid(companyId)) return []
  const fallbackLogs: SystemAuditLogEntry[] = []

  const [invRes, purRes] = await Promise.allSettled([
    getTable('sales_invoices')
      .select('id, company_id, branch_id, invoice_number, status, grand_total, created_by, posted_by, created_at, posted_at')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false })
      .limit(80),
    getTable('purchases')
      .select('id, company_id, branch_id, purchase_number, status, grand_total, created_by, posted_by, created_at, posted_at')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false })
      .limit(80),
  ])

  if (invRes.status === 'fulfilled' && !invRes.value.error && invRes.value.data) {
    for (const inv of invRes.value.data) {
      const id = String(inv.id || '')
      if (!id || seenEntityKeys.has(`sales_invoices:${id}`)) continue
      const actorId = (inv.posted_by as string | null) || (inv.created_by as string | null) || null
      const status = String(inv.status || '').toLowerCase()
      const isVoid = status === 'cancelled' || status === 'reversed'
      const invNo = String(inv.invoice_number || id.slice(0, 8))
      const resolvedActor = actorId ? profileMap.get(actorId) : undefined
      const branchId = (inv.branch_id as string | null) || null
      fallbackLogs.push({
        id: `remote-inv-${id}`,
        company_id: companyId,
        branch_id: branchId,
        user_id: actorId,
        event_type: isVoid ? 'invoice_void' : 'other',
        severity: isVoid ? 'critical' : 'info',
        target_table: 'sales_invoices',
        target_id: id,
        ip_address: null,
        old_values: null,
        new_values: {
          invoice_number: invNo,
          status: inv.status,
          grand_total: inv.grand_total,
        },
        metadata: {
          action: isVoid ? 'invoice_void' : 'pos_invoice_posted',
          title: `Sales Invoice ${humanizeIdentifier(status || 'posted')}: ${invNo}`,
          invoice_number: invNo,
        },
        created_at: String(inv.posted_at || inv.created_at || new Date().toISOString()),
        user_name: resolvedActor?.full_name || (actorId ? `Staff (${actorId.slice(0, 8)})` : 'Unknown Staff'),
        user_email: resolvedActor?.email,
        branch_name: (branchId && branchMap.get(branchId)) || 'Global',
      })
    }
  }

  if (purRes.status === 'fulfilled' && !purRes.value.error && purRes.value.data) {
    for (const pur of purRes.value.data) {
      const id = String(pur.id || '')
      if (!id || seenEntityKeys.has(`purchases:${id}`)) continue
      const actorId = (pur.posted_by as string | null) || (pur.created_by as string | null) || null
      const status = String(pur.status || '').toLowerCase()
      const isRev = status === 'cancelled' || status === 'reversed'
      const purNo = String(pur.purchase_number || id.slice(0, 8))
      const resolvedActor = actorId ? profileMap.get(actorId) : undefined
      const branchId = (pur.branch_id as string | null) || null
      fallbackLogs.push({
        id: `remote-pur-${id}`,
        company_id: companyId,
        branch_id: branchId,
        user_id: actorId,
        event_type: isRev ? 'stock_reversal' : 'other',
        severity: isRev ? 'high' : 'info',
        target_table: 'purchases',
        target_id: id,
        ip_address: null,
        old_values: null,
        new_values: {
          purchase_number: purNo,
          status: pur.status,
          grand_total: pur.grand_total,
        },
        metadata: {
          action: isRev ? 'purchase_reversed' : 'purchase_grn_posted',
          title: `Purchase GRN ${humanizeIdentifier(status || 'posted')}: ${purNo}`,
          purchase_number: purNo,
        },
        created_at: String(pur.posted_at || pur.created_at || new Date().toISOString()),
        user_name: resolvedActor?.full_name || (actorId ? `Staff (${actorId.slice(0, 8)})` : 'Unknown Staff'),
        user_email: resolvedActor?.email,
        branch_name: (branchId && branchMap.get(branchId)) || 'Global',
      })
    }
  }

  return fallbackLogs
}

function buildOperationalActivityLogs(seenEntityKeys: Set<string>): SystemAuditLogEntry[] {
  const activeUser = useAuthStore.getState().user
  const logs: SystemAuditLogEntry[] = []

  // 1. Local Sales Invoices (only when not already represented in Supabase audit_logs)
  try {
    for (const s of getStoredInvoices()) {
      const inv = s.header
      if (seenEntityKeys.has(`sales_invoices:${inv.id}`)) continue
      const isVoid = inv.status === 'cancelled' || inv.status === 'reversed'
      const ts = inv.cancelled_at || inv.posted_at || inv.created_at
      if (!ts) continue
      const actorId = inv.created_by || null
      const matchesViewer = !!actorId && actorId === activeUser?.id
      logs.push({
        id: `op-inv-${inv.id}`,
        company_id: inv.company_id || 'company-babybloom',
        branch_id: inv.branch_id || null,
        user_id: actorId,
        event_type: isVoid ? 'invoice_void' : 'other',
        severity: isVoid ? 'high' : 'info',
        target_table: 'sales_invoices',
        target_id: inv.id,
        old_values: null,
        new_values: {
          invoice_number: inv.invoice_number,
          customer: inv.customer_name,
          grand_total: inv.grand_total,
          paid_amount: inv.paid_amount,
          balance_amount: inv.balance_amount,
          status: inv.status,
        },
        metadata: {
          action: isVoid ? 'invoice_void' : 'pos_invoice_posted',
          title: isVoid
            ? `Invoice ${inv.status === 'reversed' ? 'Reversed' : 'Cancelled'}: ${inv.invoice_number}`
            : `POS Invoice Posted: ${inv.invoice_number} (Rs. ${Number(inv.grand_total || 0).toFixed(2)})`,
          invoice_number: inv.invoice_number,
          customer_name: inv.customer_name,
          invoice_type: inv.invoice_type,
        },
        ip_address: null,
        created_at: ts,
        branch_name: inv.branch_name || 'Main Flagship Store - Colombo 03',
        user_name: inv.created_user || (matchesViewer ? activeUser?.displayName : undefined) || 'Local POS Cache',
        user_email: matchesViewer ? activeUser?.email : undefined,
      })
    }
  } catch {
    /* ignore */
  }

  // 2. Local Purchases / GRNs (only real user-created purchases, id starting with 'pur-')
  try {
    for (const p of getAllLocalPurchases()) {
      const hdr = p.header
      if (!hdr.id.startsWith('pur-')) continue
      if (seenEntityKeys.has(`purchases:${hdr.id}`)) continue
      const ts = hdr.posted_at || hdr.created_at
      if (!ts) continue
      const isRev = hdr.status === 'cancelled' || hdr.status === 'reversed'
      logs.push({
        id: `op-pur-${hdr.id}`,
        company_id: hdr.company_id || 'company-babybloom',
        branch_id: hdr.branch_id || null,
        user_id: null,
        event_type: isRev ? 'stock_reversal' : 'other',
        severity: isRev ? 'high' : 'info',
        target_table: 'purchases',
        target_id: hdr.id,
        old_values: null,
        new_values: {
          purchase_number: hdr.purchase_number,
          vendor: hdr.vendor_name,
          grand_total: hdr.grand_total,
          balance_amount: hdr.balance_amount,
          status: hdr.status,
        },
        metadata: {
          action: isRev ? 'purchase_reversed' : 'purchase_grn_posted',
          title: `Purchase GRN ${hdr.status.toUpperCase()}: ${hdr.purchase_number} (${hdr.vendor_name})`,
          purchase_number: hdr.purchase_number,
        },
        ip_address: null,
        created_at: ts,
        branch_name: hdr.branch_name || 'Main Flagship Store - Colombo 03',
        user_name: hdr.created_user || 'Local Cache Entry',
        user_email: undefined,
      })
    }
  } catch {
    /* ignore */
  }

  // 3. Local Customer Payment Receipts
  try {
    for (const rec of getStoredCustomerReceipts()) {
      if (rec.id.startsWith('rec-ar-')) continue
      if (seenEntityKeys.has(`invoice_payments:${rec.id}`) || seenEntityKeys.has(`customer_receipts:${rec.id}`)) {
        continue
      }
      const ts = rec.created_at || rec.receipt_date
      if (!ts) continue
      logs.push({
        id: `op-rec-${rec.id}`,
        company_id: 'company-babybloom',
        branch_id: rec.branch_id || null,
        user_id: null,
        event_type: 'other',
        severity: 'info',
        target_table: 'customer_receipts',
        target_id: rec.id,
        old_values: null,
        new_values: {
          receipt_number: rec.receipt_number,
          amount: rec.amount,
          payment_method: rec.payment_method,
        },
        metadata: {
          action: 'customer_receipt_posted',
          title: `Customer Receipt Posted: ${rec.receipt_number} (Rs. ${Number(rec.amount || 0).toFixed(2)})`,
          receipt_number: rec.receipt_number,
        },
        ip_address: null,
        created_at: ts.includes('T') ? ts : `${ts}T12:00:00Z`,
        branch_name: 'Main Flagship Store - Colombo 03',
        user_name: 'Local Cache Entry',
        user_email: undefined,
      })
    }
  } catch {
    /* ignore */
  }

  // 4. Local Supplier Payments
  try {
    for (const sp of getStoredSupplierPayments()) {
      if (sp.id.startsWith('sp-def-')) continue
      if (seenEntityKeys.has(`purchase_payments:${sp.id}`) || seenEntityKeys.has(`supplier_payments:${sp.id}`)) {
        continue
      }
      const ts = sp.payment_date
      if (!ts) continue
      logs.push({
        id: `op-sp-${sp.id}`,
        company_id: 'company-babybloom',
        branch_id: sp.branch_id || null,
        user_id: null,
        event_type: 'other',
        severity: 'info',
        target_table: 'supplier_payments',
        target_id: sp.id,
        old_values: null,
        new_values: {
          payment_number: sp.payment_number,
          vendor: sp.vendor_name,
          amount: sp.amount,
          payment_method: sp.payment_method,
        },
        metadata: {
          action: 'vendor_payment_posted',
          title: `Supplier Payment Posted: ${sp.payment_number} (${sp.vendor_name})`,
          payment_number: sp.payment_number,
        },
        ip_address: null,
        created_at: ts.includes('T') ? ts : `${ts}T12:00:00Z`,
        branch_name: sp.branch_name || 'Main Flagship Store - Colombo 03',
        user_name: sp.created_user || 'Local Cache Entry',
        user_email: undefined,
      })
    }
  } catch {
    /* ignore */
  }

  return logs
}

export function filterAuditEntries(
  entries: SystemAuditLogEntry[],
  filters?: Partial<AuditFilterState>,
  limit = 250
): SystemAuditLogEntry[] {
  let result = [...entries].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  )

  if (filters?.event_type === 'logout') {
    result = result.filter((item) => (item.metadata as Record<string, unknown> | null)?.action === 'logout')
  } else if (filters?.event_type === 'customer_payment') {
    result = result.filter(
      (item) => (item.metadata as Record<string, unknown> | null)?.action === 'customer_receipt_posted'
    )
  } else if (filters?.event_type === 'vendor_payment') {
    result = result.filter(
      (item) => (item.metadata as Record<string, unknown> | null)?.action === 'vendor_payment_posted'
    )
  } else if (filters?.event_type === 'stock_adjustment') {
    result = result.filter((item) =>
      String((item.metadata as Record<string, unknown> | null)?.action || '').includes('stock_adjustment')
    )
  } else if (filters?.event_type === 'barcode') {
    result = result.filter((item) =>
      String((item.metadata as Record<string, unknown> | null)?.action || '').includes('barcode')
    )
  } else if (filters?.event_type && filters.event_type !== 'all') {
    result = result.filter((item) => item.event_type === filters.event_type)
  }

  if (filters?.severity && filters.severity !== 'all') {
    result = result.filter((item) => item.severity === filters.severity)
  }

  if (filters?.user_id && filters.user_id !== 'all') {
    result = result.filter((item) => item.user_id === filters.user_id)
  }

  if (filters?.date_from) {
    result = result.filter((item) => formatBusinessDate(item.created_at, 'YYYY-MM-DD') >= filters.date_from!)
  }

  if (filters?.date_to) {
    result = result.filter((item) => formatBusinessDate(item.created_at, 'YYYY-MM-DD') <= filters.date_to!)
  }

  if (filters?.search) {
    const s = filters.search.toLowerCase()
    result = result.filter(
      (item) =>
        item.event_type.toLowerCase().includes(s) ||
        (item.target_table && item.target_table.toLowerCase().includes(s)) ||
        (item.user_name && item.user_name.toLowerCase().includes(s)) ||
        (item.user_email && item.user_email.toLowerCase().includes(s)) ||
        (item.branch_name && item.branch_name.toLowerCase().includes(s)) ||
        (item.metadata && JSON.stringify(item.metadata).toLowerCase().includes(s)) ||
        (item.new_values && JSON.stringify(item.new_values).toLowerCase().includes(s))
    )
  }

  return result.slice(0, limit)
}

export async function fetchAuditTrail(
  filters?: Partial<AuditFilterState>,
  limit = 250
): Promise<SystemAuditLogEntry[]> {
  let remoteRows: SystemAuditLogEntry[] = []
  let remoteOperationalFallback: SystemAuditLogEntry[] = []
  const seenEntityKeys = new Set<string>()

  if (isBackendOffline()) {
    lastSyncDiagnostics = { mode: 'offline', remoteCount: 0 }
  } else {
    try {
      const companyId = await currentCompanyId().catch(() => null)
      if (!companyId || !isUuid(companyId)) {
        lastSyncDiagnostics = {
          mode: 'error',
          remoteCount: 0,
          detail: 'Active Supabase company session not resolved.',
        }
      } else {
        const [{ profileMap, branchMap }, auditQueryRes] = await Promise.all([
          fetchCompanyIdentityMaps(companyId),
          (() => {
            const fetchLimit = Math.max(limit * 3, 500)
            let query = getTable('audit_logs')
              .select(
                'id, company_id, branch_id, user_id, action, module, table_name, record_id, old_values, new_values, reason, ip_address, user_agent, created_at'
              )
              .eq('company_id', companyId)
              .order('created_at', { ascending: false })
              .limit(fetchLimit)

            if (filters?.user_id && filters.user_id !== 'all') {
              query = query.eq('user_id', filters.user_id)
            }
            // Widen UTC date bounds by +-1 day so Asia/Colombo midnight edges remain included
            if (filters?.date_from) {
              const prevDay = dayjs(filters.date_from).subtract(1, 'day').format('YYYY-MM-DD')
              query = query.gte('created_at', `${prevDay}T00:00:00Z`)
            }
            if (filters?.date_to) {
              const nextDay = dayjs(filters.date_to).add(1, 'day').format('YYYY-MM-DD')
              query = query.lte('created_at', `${nextDay}T23:59:59Z`)
            }

            return query
          })(),
        ])

        if (auditQueryRes.error) {
          const msg = auditQueryRes.error.message || 'Unable to query public.audit_logs'
          const isRlsOrPerm =
            msg.toLowerCase().includes('permission') ||
            msg.toLowerCase().includes('row-level security') ||
            auditQueryRes.error.code === '42501'
          lastSyncDiagnostics = {
            mode: isRlsOrPerm ? 'rls_denied' : 'error',
            remoteCount: 0,
            detail: msg,
          }
          remoteOperationalFallback = await fetchRemoteOperationalFallback(
            companyId,
            profileMap,
            branchMap,
            seenEntityKeys
          )
        } else {
          const rows = (auditQueryRes.data || []) as unknown as RawDbAuditLogRow[]
          remoteRows = rows.map((row) => mapAuditLogRowToEntry(row, profileMap, branchMap))

          for (const entry of remoteRows) {
            if (entry.target_table && entry.target_id) {
              seenEntityKeys.add(`${entry.target_table}:${entry.target_id}`)
            }
          }

          // Check whether client audit RPC has logged anything yet or preserve rpc_missing flag if set by write path
          if (lastSyncDiagnostics.mode !== 'rpc_missing') {
            lastSyncDiagnostics = {
              mode: 'synced',
              remoteCount: remoteRows.length,
            }
          } else {
            lastSyncDiagnostics = {
              ...lastSyncDiagnostics,
              remoteCount: remoteRows.length,
            }
          }

          if (remoteRows.length === 0) {
            remoteOperationalFallback = await fetchRemoteOperationalFallback(
              companyId,
              profileMap,
              branchMap,
              seenEntityKeys
            )
          }
        }
      }
    } catch (err) {
      lastSyncDiagnostics = {
        mode: 'error',
        remoteCount: 0,
        detail: err instanceof Error ? err.message : String(err),
      }
    }
  }

  // Merge remote Supabase audit_logs + remote operational fallback + current browser cache
  const mergedMap = new Map<string, SystemAuditLogEntry>()
  const localCacheLogs = getLocalAuditLogs()

  for (const r of remoteRows) {
    if (!mergedMap.has(r.id)) mergedMap.set(r.id, r)
  }
  for (const r of remoteOperationalFallback) {
    if (!mergedMap.has(r.id)) mergedMap.set(r.id, r)
  }

  // Collect remote timestamps + entity IDs so local entries that were already synced to Supabase don't appear twice
  const syncedRemoteIds = new Set(remoteRows.map((r) => r.id))
  for (const r of localCacheLogs) {
    const syncId = (r.metadata as Record<string, unknown> | null)?._remote_audit_id
    if (typeof syncId === 'string' && syncedRemoteIds.has(syncId)) continue
    if (!mergedMap.has(r.id)) mergedMap.set(r.id, r)
  }
  for (const r of buildOperationalActivityLogs(seenEntityKeys)) {
    if (!mergedMap.has(r.id)) mergedMap.set(r.id, r)
  }

  return filterAuditEntries(Array.from(mergedMap.values()), filters, limit)
}

export async function logAuditEvent(
  branchId: string | null,
  eventType: AuditEventType,
  severity: AuditSeverity = 'info',
  targetTable?: string,
  targetId?: string,
  oldValues?: Record<string, unknown> | null,
  newValues?: Record<string, unknown> | null,
  metadata?: Record<string, unknown> | null
): Promise<string | null> {
  const activeUser = useAuthStore.getState().user
  const branchState = useBranchStore.getState()
  const nowIso = new Date().toISOString()
  const localId = `audit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  const resolvedBranchId = branchId || branchState.branchId || null

  const enrichedMetadata: Record<string, unknown> = {
    ...(metadata || {}),
    event_type: eventType,
    severity,
  }

  const localEntry: SystemAuditLogEntry = {
    id: localId,
    company_id: 'company-babybloom',
    branch_id: resolvedBranchId,
    user_id: activeUser?.id || null,
    event_type: eventType,
    severity,
    target_table: targetTable || null,
    target_id: targetId || null,
    old_values: oldValues || null,
    new_values: newValues || null,
    metadata: enrichedMetadata,
    ip_address: null,
    created_at: nowIso,
    branch_name: branchState.branchName || 'Main Flagship Store - Colombo 03',
    user_name:
      (metadata?.full_name as string) ||
      (metadata?.staff_name as string) ||
      activeUser?.displayName ||
      activeUser?.email ||
      'System',
    user_email: (metadata?.email as string) || activeUser?.email || undefined,
  }

  // Persist locally first so offline / immediate UI actions are never lost
  appendLocalAuditLog(localEntry)

  if (isBackendOffline()) return localId

  try {
    const safeBranchId = isUuid(resolvedBranchId) ? resolvedBranchId : null
    const safeTargetId = isUuid(targetId) ? targetId : null
    const actionName = String(metadata?.action || eventType || 'other')
    const moduleName =
      eventType === 'login' || (eventType === 'session_close' && actionName === 'logout')
        ? 'auth'
        : targetTable || 'client'
    const userAgent =
      typeof metadata?.user_agent === 'string' && metadata.user_agent
        ? metadata.user_agent
        : typeof navigator !== 'undefined'
          ? navigator.userAgent
          : null

    const res = await callRpc<string>('record_client_audit_event', {
      p_branch_id: safeBranchId,
      p_action: actionName,
      p_module: moduleName,
      p_table_name: targetTable || 'client_action',
      p_record_id: safeTargetId,
      p_old_values: oldValues || null,
      p_new_values: newValues || null,
      p_reason: JSON.stringify(enrichedMetadata),
      p_user_agent: userAgent,
    })

    if (!res.error && res.data) {
      // Tag the cached local entry with the remote UUID so fetchAuditTrail won't display duplicates
      try {
        const list = getLocalAuditLogs()
        const idx = list.findIndex((item) => item.id === localId)
        if (idx >= 0 && list[idx]) {
          list[idx] = {
            ...list[idx],
            metadata: {
              ...(list[idx].metadata || {}),
              _remote_audit_id: res.data,
            },
          }
          localStorage.setItem(LOCAL_AUDIT_STORAGE_KEY, JSON.stringify(list))
        }
      } catch {
        /* ignore */
      }
      return res.data
    }

    if (res.error?.message?.toLowerCase().includes('record_client_audit_event')) {
      lastSyncDiagnostics = {
        ...lastSyncDiagnostics,
        mode: 'rpc_missing',
        detail:
          'Supabase RPC record_client_audit_event is not deployed yet. Run supabase/49_security_audit_log_rpc.sql in the Supabase SQL Editor to sync client login/logout & UI actions across users.',
      }
    }
    return localId
  } catch {
    return localId
  }
}

export async function logLoginEvent(params: {
  branchId?: string | null
  userId: string
  email: string
  fullName?: string | null
  role?: string | null
}): Promise<void> {
  try {
    await logAuditEvent(
      params.branchId || null,
      'login',
      'info',
      'auth.users',
      params.userId,
      null,
      { email: params.email, full_name: params.fullName || undefined, role: params.role || undefined },
      {
        action: 'login',
        title: 'User Signed In',
        email: params.email,
        full_name: params.fullName,
        role: params.role,
        user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
        screen: typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : '',
        device_type:
          typeof navigator !== 'undefined' && /Mobi|Android/i.test(navigator.userAgent) ? 'mobile' : 'desktop',
        timestamp: new Date().toISOString(),
      }
    )
  } catch (err) {
    console.warn('Failed to log login audit event:', err)
  }
}

export async function logLogoutEvent(params: {
  branchId?: string | null
  userId?: string | null
  staffName?: string | null
  email?: string | null
  reason?: string
}): Promise<void> {
  try {
    const activeUser = useAuthStore.getState().user
    const resolvedEmail = params.email || activeUser?.email || undefined
    const resolvedName = params.staffName || activeUser?.displayName || undefined
    await logAuditEvent(
      params.branchId || null,
      'session_close',
      'info',
      'auth.users',
      params.userId || activeUser?.id || undefined,
      null,
      { email: resolvedEmail, staff_name: resolvedName, reason: params.reason || 'Manual user sign-out' },
      {
        action: 'logout',
        title: 'User Signed Out',
        staff_name: resolvedName,
        email: resolvedEmail,
        reason: params.reason || 'Manual user sign-out',
        user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
        timestamp: new Date().toISOString(),
      }
    )
  } catch (err) {
    console.warn('Failed to log logout audit event:', err)
  }
}

export async function logSystemAction(params: {
  branchId?: string | null
  eventType?: AuditEventType
  severity?: AuditSeverity
  targetTable?: string
  targetId?: string
  action: string
  title: string
  details?: Record<string, unknown>
  oldValues?: Record<string, unknown>
  newValues?: Record<string, unknown>
}): Promise<void> {
  try {
    await logAuditEvent(
      params.branchId || null,
      params.eventType || 'other',
      params.severity || 'info',
      params.targetTable,
      params.targetId,
      params.oldValues || null,
      params.newValues || null,
      {
        action: params.action,
        title: params.title,
        ...(params.details || {}),
        timestamp: new Date().toISOString(),
      }
    )
  } catch (err) {
    console.warn(`Failed to log system action [${params.action}]:`, err)
  }
}

export async function fetchStaffLookup(): Promise<Array<{ value: string; label: string }>> {
  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId().catch(() => null)
      if (companyId && isUuid(companyId)) {
        const { profileMap } = await fetchCompanyIdentityMaps(companyId)
        if (profileMap.size > 0) {
          return Array.from(profileMap.values())
            .sort((a, b) => a.full_name.localeCompare(b.full_name))
            .map((p) => ({
              value: p.id,
              label: p.email ? `${p.full_name} (${p.email})` : p.full_name,
            }))
        }
      }
    } catch {
      /* ignore and fall back to active session user */
    }
  }
  const activeUser = useAuthStore.getState().user
  if (activeUser) {
    return [{ value: activeUser.id, label: `${activeUser.displayName} (${activeUser.email})` }]
  }
  return []
}
