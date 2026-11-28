import { requireSupabase } from './client'
import { currentCompanyId } from './masterData'
import { isBackendOffline } from '../lib/supabase'
import { useAuthStore } from '../stores/authStore'
import { useBranchStore } from '../stores/branchStore'
import { getStoredInvoices, getStoredCustomerReceipts } from './sales'
import { getAllLocalPurchases, getStoredSupplierPayments } from './purchasing'
import type { SystemAuditLogEntry, AuditFilterState, AuditSeverity, AuditEventType } from '../types/audit'

type RpcResult<T = unknown> = { data: T; error: { message: string } | null }
const callRpc = <T = unknown>(name: string, args?: Record<string, unknown>) =>
  (requireSupabase().rpc as unknown as (functionName: string, parameters?: Record<string, unknown>) => Promise<RpcResult<T>>)(name, args)

const getTable = (tableName: string) => (requireSupabase().from as unknown as (tbl: string) => any)(tableName)

const LOCAL_AUDIT_STORAGE_KEY = 'bb_system_audit_logs_v1'

function getLocalAuditLogs(): SystemAuditLogEntry[] {
  try {
    const raw = localStorage.getItem(LOCAL_AUDIT_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed as SystemAuditLogEntry[]
    }
  } catch {}
  return []
}

function appendLocalAuditLog(entry: SystemAuditLogEntry): void {
  try {
    const list = getLocalAuditLogs()
    list.unshift(entry)
    localStorage.setItem(LOCAL_AUDIT_STORAGE_KEY, JSON.stringify(list.slice(0, 500)))
  } catch {}
}

function buildOperationalActivityLogs(): SystemAuditLogEntry[] {
  const activeUser = useAuthStore.getState().user
  const defaultUser = activeUser?.displayName || 'babybloom'
  const defaultEmail = activeUser?.email || 'babybloom@gmail.com'
  const logs: SystemAuditLogEntry[] = []

  // 1. Sales Invoices (Posted / Cancelled / Reversed)
  try {
    for (const s of getStoredInvoices()) {
      const inv = s.header
      const isVoid = inv.status === 'cancelled' || inv.status === 'reversed'
      const ts = inv.cancelled_at || inv.posted_at || inv.created_at
      if (!ts) continue
      logs.push({
        id: `op-inv-${inv.id}`,
        company_id: inv.company_id || 'company-babybloom',
        branch_id: inv.branch_id || null,
        user_id: inv.created_by || activeUser?.id || null,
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
        user_name: inv.created_user || defaultUser,
        user_email: defaultEmail,
      })
    }
  } catch {}

  // 2. Purchases / GRNs (only real user-created purchases, id starting with 'pur-')
  try {
    for (const p of getAllLocalPurchases()) {
      const hdr = p.header
      if (!hdr.id.startsWith('pur-')) continue
      const ts = hdr.posted_at || hdr.created_at
      if (!ts) continue
      const isRev = hdr.status === 'cancelled' || hdr.status === 'reversed'
      logs.push({
        id: `op-pur-${hdr.id}`,
        company_id: hdr.company_id || 'company-babybloom',
        branch_id: hdr.branch_id || null,
        user_id: activeUser?.id || null,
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
        user_name: hdr.created_user || defaultUser,
        user_email: defaultEmail,
      })
    }
  } catch {}

  // 3. Customer Payment Receipts
  try {
    for (const rec of getStoredCustomerReceipts()) {
      if (rec.id.startsWith('rec-ar-')) continue // skip seeded defaults
      const ts = rec.created_at || rec.receipt_date
      if (!ts) continue
      logs.push({
        id: `op-rec-${rec.id}`,
        company_id: 'company-babybloom',
        branch_id: rec.branch_id || null,
        user_id: activeUser?.id || null,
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
        user_name: defaultUser,
        user_email: defaultEmail,
      })
    }
  } catch {}

  // 4. Supplier Payments
  try {
    for (const sp of getStoredSupplierPayments()) {
      if (sp.id.startsWith('sp-def-')) continue
      const ts = sp.payment_date
      if (!ts) continue
      logs.push({
        id: `op-sp-${sp.id}`,
        company_id: 'company-babybloom',
        branch_id: sp.branch_id || null,
        user_id: activeUser?.id || null,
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
        user_name: sp.created_user || defaultUser,
        user_email: defaultEmail,
      })
    }
  } catch {}

  return logs
}

export async function fetchAuditTrail(filters?: Partial<AuditFilterState>, limit = 250): Promise<SystemAuditLogEntry[]> {
  let remoteRows: SystemAuditLogEntry[] = []

  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId().catch(() => 'company-babybloom')
      let query = getTable('system_audit_trail')
        .select('*, branches(name), profiles(full_name, email)')
        .eq('company_id', companyId)
        .order('created_at', { ascending: false })
        .limit(limit)

      const isSpecialFilter = ['logout', 'customer_payment', 'vendor_payment', 'stock_adjustment', 'barcode'].includes(filters?.event_type || '')

      if (filters?.event_type && filters.event_type !== 'all' && !isSpecialFilter) {
        query = query.eq('event_type', filters.event_type)
      } else if (filters?.event_type === 'logout') {
        query = query.eq('event_type', 'session_close')
      }

      if (filters?.severity && filters.severity !== 'all') {
        query = query.eq('severity', filters.severity)
      }

      if (filters?.user_id && filters.user_id !== 'all') {
        query = query.eq('user_id', filters.user_id)
      }

      if (filters?.date_from) {
        query = query.gte('created_at', `${filters.date_from}T00:00:00`)
      }

      if (filters?.date_to) {
        query = query.lte('created_at', `${filters.date_to}T23:59:59`)
      }

      const { data, error } = await query
      if (!error && data && data.length > 0) {
        const rows = data as unknown as Array<
          SystemAuditLogEntry & {
            branches?: { name?: string }
            profiles?: { full_name?: string; email?: string }
          }
        >

        remoteRows = rows.map((r) => ({
          ...r,
          branch_name: r.branches?.name,
          user_name: r.profiles?.full_name || (r.metadata as Record<string, unknown> | null)?.full_name as string | undefined,
          user_email: r.profiles?.email || (r.metadata as Record<string, unknown> | null)?.email as string | undefined,
        }))
      }
    } catch {}
  }

  // Merge Supabase audit logs + locally persisted audit logs + live operational activity
  const mergedMap = new Map<string, SystemAuditLogEntry>()
  for (const r of [...remoteRows, ...getLocalAuditLogs(), ...buildOperationalActivityLogs()]) {
    if (!mergedMap.has(r.id)) {
      mergedMap.set(r.id, r)
    }
  }

  let result = Array.from(mergedMap.values()).sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  )

  if (filters?.event_type === 'logout') {
    result = result.filter((item) => (item.metadata as Record<string, unknown> | null)?.action === 'logout')
  } else if (filters?.event_type === 'customer_payment') {
    result = result.filter((item) => (item.metadata as Record<string, unknown> | null)?.action === 'customer_receipt_posted')
  } else if (filters?.event_type === 'vendor_payment') {
    result = result.filter((item) => (item.metadata as Record<string, unknown> | null)?.action === 'vendor_payment_posted')
  } else if (filters?.event_type === 'stock_adjustment') {
    result = result.filter((item) => String((item.metadata as Record<string, unknown> | null)?.action || '').includes('stock_adjustment'))
  } else if (filters?.event_type === 'barcode') {
    result = result.filter((item) => String((item.metadata as Record<string, unknown> | null)?.action || '').includes('barcode'))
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
    result = result.filter((item) => (item.created_at || '').slice(0, 10) >= filters.date_from!)
  }

  if (filters?.date_to) {
    result = result.filter((item) => (item.created_at || '').slice(0, 10) <= filters.date_to!)
  }

  if (filters?.search) {
    const s = filters.search.toLowerCase()
    result = result.filter(
      (item) =>
        item.event_type.toLowerCase().includes(s) ||
        (item.target_table && item.target_table.toLowerCase().includes(s)) ||
        (item.user_name && item.user_name.toLowerCase().includes(s)) ||
        (item.user_email && item.user_email.toLowerCase().includes(s)) ||
        (item.metadata && JSON.stringify(item.metadata).toLowerCase().includes(s)) ||
        (item.new_values && JSON.stringify(item.new_values).toLowerCase().includes(s))
    )
  }

  return result.slice(0, limit)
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

  // Always persist locally first so no real audit event is ever lost
  appendLocalAuditLog({
    id: localId,
    company_id: 'company-babybloom',
    branch_id: branchId || branchState.branchId || null,
    user_id: activeUser?.id || null,
    event_type: eventType,
    severity,
    target_table: targetTable || null,
    target_id: targetId || null,
    old_values: oldValues || null,
    new_values: newValues || null,
    metadata: metadata || null,
    ip_address: null,
    created_at: nowIso,
    branch_name: branchState.branchName || 'Main Flagship Store - Colombo 03',
    user_name: (metadata?.full_name as string) || (metadata?.staff_name as string) || activeUser?.displayName || 'babybloom',
    user_email: (metadata?.email as string) || activeUser?.email || 'babybloom@gmail.com',
  })

  if (isBackendOffline()) return localId

  try {
    const isUuid = (v?: string | null) =>
      !!v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
    const safeBranchId = isUuid(branchId) ? branchId : null

    const res = await callRpc<string>('log_system_audit_event', {
      p_branch_id: safeBranchId,
      p_event_type: eventType,
      p_severity: severity,
      p_target_table: targetTable || null,
      p_target_id: targetId || null,
      p_old_values: oldValues ? JSON.stringify(oldValues) : null,
      p_new_values: newValues ? JSON.stringify(newValues) : null,
      p_metadata: metadata ? JSON.stringify(metadata) : null,
    })
    if (!res.error && res.data) {
      return res.data
    }

    // Direct table fallback insert
    const companyId = await currentCompanyId().catch(() => null)
    if (!companyId || !isUuid(companyId)) return localId

    const { data: userAuth } = await requireSupabase().auth.getUser()
    const { data: inserted, error: insertErr } = await getTable('system_audit_trail')
      .insert({
        company_id: companyId,
        branch_id: safeBranchId,
        user_id: userAuth?.user?.id || null,
        event_type: eventType,
        severity,
        target_table: targetTable || null,
        target_id: targetId || null,
        old_values: oldValues || null,
        new_values: newValues || null,
        metadata: metadata || null,
      } as unknown as Record<string, unknown>)
      .select('id')
      .maybeSingle()

    if (insertErr) {
      return localId
    }
    return (inserted as { id: string } | null)?.id || localId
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
      { email: params.email, full_name: params.fullName || undefined },
      {
        action: 'login',
        title: 'User Signed In',
        email: params.email,
        full_name: params.fullName,
        role: params.role,
        user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
        screen: typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : '',
        device_type: typeof navigator !== 'undefined' && /Mobi|Android/i.test(navigator.userAgent) ? 'mobile' : 'desktop',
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
  reason?: string
}): Promise<void> {
  try {
    await logAuditEvent(
      params.branchId || null,
      'session_close',
      'info',
      'auth.users',
      params.userId || undefined,
      null,
      null,
      {
        action: 'logout',
        title: 'User Signed Out',
        staff_name: params.staffName,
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
      const companyId = await currentCompanyId().catch(() => 'company-babybloom')
      const { data, error } = await getTable('profiles')
        .select('id, full_name, email')
        .eq('company_id', companyId)
        .order('full_name', { ascending: true })
      if (!error && data && data.length > 0) {
        const list = data as Array<{ id: string; full_name: string | null; email: string | null }>
        return list.map((p) => ({
          value: p.id,
          label: p.full_name || p.email || p.id,
        }))
      }
    } catch {}
  }

  const activeUser = useAuthStore.getState().user
  if (activeUser) {
    return [{ value: activeUser.id, label: `${activeUser.displayName} (${activeUser.email})` }]
  }
  return [{ value: 'babybloom', label: 'babybloom (babybloom@gmail.com)' }]
}
