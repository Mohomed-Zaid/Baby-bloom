import React, { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  Shield,
  ShieldCheck,
  ShieldAlert,
  AlertOctagon,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Info,
  RefreshCw,
  Search,
  X,
  Eye,
  FileCode,
  Download,
  User,
  Activity,
  Key,
  Copy,
  Check,
  Terminal,
  LogIn,
  LogOut,
  Receipt,
  CreditCard,
  Package,
  Barcode as BarcodeIcon,
  Printer,
  Sparkles,
  Database,
} from 'lucide-react'
import { fetchAuditTrail, fetchStaffLookup, getAuditSyncDiagnostics } from '../services/auditService'
import { formatBusinessDate, colomboNow } from '../lib/dates'
import type { SystemAuditLogEntry, AuditSeverity, AuditFilterState } from '../types/audit'

// ── Top Governance & Administration Sub-Navigation Hub (10 Modules) ───────────
const SUB_MODULES = [
  { label: 'Staff Details & Directory', path: '/admin/staff' },
  { label: 'User Privilege Matrix', path: '/admin/security' },
  { label: 'Security Audit Trail', path: '/admin/audit-trail', active: true },
  { label: 'Branch & Shift Admin', path: '/admin/counters' },
  { label: 'Chart of Accounts', path: '/chart-of-accounts' },
  { label: 'General Ledger', path: '/finance/general-ledger' },
  { label: 'Journal Entries', path: '/finance/journals' },
  { label: 'Cash Book (GL 1010)', path: '/finance/cash-book' },
  { label: 'Bank Book (GL 1020)', path: '/finance/bank-book' },
  { label: 'Bank Reconciliation', path: '/finance/bank-reconciliation' },
]

export const AuditTrailPage: React.FC = () => {
  const navigate = useNavigate()

  // ── Tab Management ──────────────────────────────────────────────────────────
  const [activeTab, setActiveTab] = useState<
    'all' | 'auth' | 'overrides' | 'operations' | 'pos_shift' | 'critical'
  >('all')

  // ── Filters State ───────────────────────────────────────────────────────────
  const [filters, setFilters] = useState<AuditFilterState>({
    search: '',
    event_type: 'all',
    severity: 'all',
    user_id: 'all',
    date_from: '',
    date_to: '',
  })

  // ── Modal & UI States ───────────────────────────────────────────────────────
  const [selectedEntry, setSelectedEntry] = useState<SystemAuditLogEntry | null>(null)
  const [showDiffModal, setShowDiffModal] = useState(false)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [autoRefresh, setAutoRefresh] = useState(true)

  // ── Toast Notification ──────────────────────────────────────────────────────
  const [toast, setToast] = useState<{ message: string; isError?: boolean } | null>(null)
  const notify = (message: string, isError = false) => {
    setToast({ message, isError })
    setTimeout(() => setToast(null), 3500)
  }

  // ── Queries ─────────────────────────────────────────────────────────────────
  const users = useQuery({
    queryKey: ['lookup', 'profiles'],
    queryFn: () => fetchStaffLookup(),
    staleTime: 0,
    refetchOnMount: 'always',
  })

  const {
    data: auditLogs = [],
    isLoading,
    refetch,
    isRefetching,
  } = useQuery({
    queryKey: ['audit-trail', filters],
    queryFn: () => fetchAuditTrail(filters, 250),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchInterval: autoRefresh ? 15000 : false,
  })

  const handleResetFilters = () => {
    setFilters({
      search: '',
      event_type: 'all',
      severity: 'all',
      user_id: 'all',
      date_from: '',
      date_to: '',
    })
    notify('Audit filters reset')
  }

  // ── Tab-Filtered Logs ───────────────────────────────────────────────────────
  const displayedLogs = useMemo(() => {
    if (!auditLogs) return []
    if (activeTab === 'auth') {
      return auditLogs.filter((l) => {
        const act = (l.metadata as Record<string, unknown> | null)?.action
        return (
          l.event_type === 'login' ||
          act === 'login' ||
          act === 'logout' ||
          (l.event_type === 'session_close' && act === 'logout')
        )
      })
    }
    if (activeTab === 'overrides') {
      return auditLogs.filter((l) => {
        const act = String((l.metadata as Record<string, unknown> | null)?.action || '')
        return (
          l.event_type === 'invoice_void' ||
          l.event_type === 'price_override' ||
          l.event_type === 'cheque_bounce' ||
          l.event_type === 'manual_journal' ||
          l.event_type === 'user_privilege_change' ||
          l.event_type === 'permission_change' ||
          act.includes('journal') ||
          act.includes('adjustment_note') ||
          act.includes('privilege')
        )
      })
    }
    if (activeTab === 'operations') {
      return auditLogs.filter((l) => {
        const act = String((l.metadata as Record<string, unknown> | null)?.action || '')
        return (
          l.event_type === 'stock_reversal' ||
          act.includes('stock_adjustment') ||
          act.includes('receipt') ||
          act.includes('payment') ||
          act.includes('barcode') ||
          act.includes('invoice') ||
          act.includes('cheque') ||
          act.includes('bank') ||
          act.includes('staff') ||
          act.includes('voucher') ||
          act.includes('expense') ||
          act.includes('income') ||
          act.includes('contra') ||
          act.includes('register')
        )
      })
    }
    if (activeTab === 'pos_shift') {
      const shiftEvents = [
        'session_open',
        'session_close',
        'shift_open',
        'shift_close',
        'cash_movement',
        'petty_cash_post',
      ]
      return auditLogs.filter((l) => {
        const act = (l.metadata as Record<string, unknown> | null)?.action
        if (act === 'logout') return false
        return shiftEvents.includes(l.event_type)
      })
    }
    if (activeTab === 'critical') {
      return auditLogs.filter((l) => l.severity === 'critical' || l.severity === 'warning')
    }
    return auditLogs
  }, [auditLogs, activeTab])

  // ── Executive KPI Metrics ───────────────────────────────────────────────────
  const metrics = useMemo(() => {
    const list = auditLogs || []
    let criticalCount = 0
    let warningCount = 0
    const uniqueActors = new Set<string>()
    const uniqueEntities = new Set<string>()

    for (const log of list) {
      if (log.severity === 'critical') criticalCount++
      if (log.severity === 'warning') warningCount++
      if (log.user_name) uniqueActors.add(log.user_name)
      else if (log.user_id) uniqueActors.add(log.user_id)
      if (log.target_table) uniqueEntities.add(log.target_table)
    }

    return {
      totalEvents: list.length,
      criticalCount,
      warningCount,
      activeActors: uniqueActors.size,
      targetEntities: uniqueEntities.size,
    }
  }, [auditLogs])

  // ── Copy to Clipboard Helper ────────────────────────────────────────────────
  const copyToClipboard = (text: string, key: string) => {
    navigator.clipboard.writeText(text)
    setCopiedKey(key)
    setTimeout(() => setCopiedKey(null), 2000)
    notify('JSON copied to clipboard')
  }

  // ── CSV Export for Auditing ─────────────────────────────────────────────────
  const handleExportCsv = () => {
    if (!displayedLogs || displayedLogs.length === 0) {
      notify('No audit logs to export', true)
      return
    }

    const headers = [
      'Timestamp',
      'Severity',
      'Event Type',
      'Action Title',
      'Actor Name',
      'Actor Email',
      'Target Table',
      'Target ID',
      'Branch Outlet',
      'IP Address',
      'Recorded Payload',
    ]

    const rows = displayedLogs.map((log) => [
      `"${log.created_at}"`,
      log.severity.toUpperCase(),
      log.event_type,
      `"${String((log.metadata as Record<string, unknown> | null)?.title ?? '').replace(/"/g, '""')}"`,
      `"${log.user_name || 'System / Automated'}"`,
      `"${log.user_email || ''}"`,
      `"${log.target_table || ''}"`,
      `"${log.target_id || ''}"`,
      `"${log.branch_name || 'Global'}"`,
      `"${log.ip_address || ''}"`,
      `"${JSON.stringify(log.new_values || log.metadata || {}).replace(/"/g, '""')}"`,
    ])

    const csvContent =
      'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const encodedUri = encodeURI(csvContent)
    const link = document.createElement('a')
    link.setAttribute('href', encodedUri)
    link.setAttribute('download', `Security_Audit_Trail_${colomboNow().format('YYYYMMDD_HHmm')}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    notify('Security audit trail exported to CSV')
  }

  // ── Print Trigger ───────────────────────────────────────────────────────────
  const handlePrint = () => {
    window.print()
  }

  // ── Badges ──────────────────────────────────────────────────────────────────
  const getSeverityBadge = (sev: AuditSeverity) => {
    switch (sev) {
      case 'critical':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-500/15 text-rose-300 border border-rose-500/30 shadow-xs">
            <AlertOctagon size={12} className="animate-pulse text-rose-400" /> CRITICAL
          </span>
        )
      case 'warning':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
            <AlertTriangle size={12} className="text-amber-400" /> WARNING
          </span>
        )
      case 'info':
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
            <Info size={12} className="text-emerald-400" /> INFO
          </span>
        )
    }
  }

  const getEventBadge = (eventType: string, metadata?: Record<string, unknown> | null) => {
    const action = String(metadata?.action || '')

    if (eventType === 'login' || action === 'login') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[11px] font-semibold border bg-emerald-950/80 text-emerald-300 border-emerald-600/60 shadow-xs">
          <LogIn size={11} className="text-emerald-400" />
          USER LOGIN
        </span>
      )
    }

    if (action === 'logout' || (eventType === 'session_close' && action === 'logout')) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[11px] font-semibold border bg-sky-950/80 text-sky-300 border-sky-600/60 shadow-xs">
          <LogOut size={11} className="text-sky-400" />
          USER LOGOUT
        </span>
      )
    }

    if (action === 'customer_receipt_posted' || action.includes('customer_receipt')) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[11px] font-semibold border bg-teal-950/80 text-teal-300 border-teal-600/60 shadow-xs">
          <Receipt size={11} className="text-teal-400" />
          CUSTOMER RECEIPT
        </span>
      )
    }

    if (
      action === 'vendor_payment_posted' ||
      action.includes('supplier_payment') ||
      action.includes('vendor_payment')
    ) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[11px] font-semibold border bg-amber-950/80 text-amber-300 border-amber-600/60 shadow-xs">
          <CreditCard size={11} className="text-amber-400" />
          SUPPLIER PAYMENT
        </span>
      )
    }

    if (action.includes('stock_adjustment') || eventType === 'stock_reversal') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[11px] font-semibold border bg-indigo-950/80 text-indigo-300 border-indigo-600/60 shadow-xs">
          <Package size={11} className="text-indigo-400" />
          {eventType === 'stock_reversal' ? 'STOCK REVERSAL' : 'STOCK ADJUSTMENT'}
        </span>
      )
    }

    if (action.includes('barcode')) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[11px] font-semibold border bg-purple-950/80 text-purple-300 border-purple-600/60 shadow-xs">
          <BarcodeIcon size={11} className="text-purple-400" />
          BARCODE PRINT
        </span>
      )
    }

    let colorClass = 'bg-[#0a2f2b] text-[#38d4c5] border-[#164e48]'
    let Icon = Shield

    if (eventType.includes('void') || eventType.includes('bounce') || eventType.includes('reversal')) {
      colorClass = 'bg-rose-950/70 text-rose-300 border-rose-800/60'
      Icon = AlertTriangle
    } else if (eventType.includes('privilege') || eventType.includes('security')) {
      colorClass = 'bg-purple-950/70 text-purple-300 border-purple-800/60'
      Icon = Key
    } else if (eventType.includes('price') || eventType.includes('override')) {
      colorClass = 'bg-amber-950/70 text-amber-300 border-amber-800/60'
      Icon = AlertOctagon
    } else if (eventType.includes('session') || eventType.includes('shift') || eventType.includes('cash')) {
      colorClass = 'bg-cyan-950/70 text-cyan-300 border-cyan-800/60'
      Icon = Activity
    }

    return (
      <span
        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-[11px] font-semibold border ${colorClass}`}
      >
        <Icon size={11} />
        {eventType.replace(/_/g, ' ').toUpperCase()}
      </span>
    )
  }

  return (
    <div
      className="min-h-screen text-[#e2f1ef] p-6 space-y-6"
      style={{
        background: 'radial-gradient(circle at 50% 20%, #0e3b37 0%, #082321 55%, #031413 100%)',
      }}
    >
      {/* ── TOAST NOTIFICATION ──────────────────────────────────────────────── */}
      {toast && (
        <div
          className={`fixed top-4 right-4 z-50 px-4 py-3 rounded-xl border shadow-xl flex items-center gap-3 transition-all duration-300 ${
            toast.isError
              ? 'bg-[#1e0a0f] border-[#5e1624] text-[#f43f5e]'
              : 'bg-[#062320] border-[#164e48] text-[#38d4c5]'
          }`}
        >
          {toast.isError ? (
            <AlertCircle className="w-5 h-5 shrink-0" />
          ) : (
            <CheckCircle2 className="w-5 h-5 shrink-0 text-[#38d4c5]" />
          )}
          <span className="text-sm font-medium">{toast.message}</span>
        </div>
      )}

      {/* ── TOP GOVERNANCE SUB-NAVIGATION HUB (10 MODULES) ──────────────────── */}
      <div className="no-print bg-[#061e1c]/90 border border-[#164e48] rounded-xl p-2.5 backdrop-blur-md shadow-md">
        <div className="flex items-center justify-between gap-3 overflow-x-auto scrollbar-thin scrollbar-thumb-[#164e48]">
          <div className="flex items-center gap-1.5 shrink-0">
            <Sparkles className="w-4 h-4 text-[#38d4c5] ml-2" />
            <span className="text-xs uppercase tracking-wider font-bold text-[#7aa5a0] mr-2">
              Governance & Admin Hub
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {SUB_MODULES.map((mod) => (
              <button
                key={mod.path}
                onClick={() => navigate(mod.path)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all flex items-center gap-1.5 ${
                  mod.active
                    ? 'bg-[#12423c] text-[#38d4c5] border border-[#38d4c5]/40 shadow-sm shadow-[#38d4c5]/20'
                    : 'text-[#a0c4c0] hover:text-white hover:bg-[#0a2e2a] border border-transparent'
                }`}
              >
                {mod.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ── TOP HEADER ──────────────────────────────────────────────────────── */}
      <div className="no-print flex flex-col md:flex-row items-start md:items-center justify-between gap-4 border-b border-[#164e48] pb-6">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-[#0a2f2b] border border-[#164e48] rounded-xl text-[#38d4c5] shadow-inner">
            <ShieldAlert className="w-8 h-8" />
          </div>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold tracking-tight text-white">
                Security Audit Trail &amp; Activity Log
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#113e3a] text-[#38d4c5] border border-[#164e48]">
                Immutable Security Subledger
              </span>
            </div>
            <p className="text-sm text-[#7aa5a0] mt-0.5">
              Tamper-evident audit log recording sensitive user events, cash drawer shifts, privilege escalations, financial overrides, and operational transactions
            </p>
          </div>
        </div>

        {/* Global Action Buttons */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Auto-sync live status toggle */}
          <button
            onClick={() => {
              setAutoRefresh(!autoRefresh)
              notify(autoRefresh ? 'Live auto-sync paused' : 'Live auto-sync active (15s)')
            }}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-all ${
              autoRefresh
                ? 'bg-emerald-950/40 text-emerald-300 border-emerald-500/40 shadow-sm shadow-emerald-500/10'
                : 'bg-[#0c2e2a] text-[#7aa5a0] border-[#164e48]'
            }`}
            title="Toggle 15s auto-refresh"
          >
            <span
              className={`w-2 h-2 rounded-full ${
                autoRefresh ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'
              }`}
            />
            {autoRefresh ? 'Auto-Sync ON' : 'Auto-Sync OFF'}
          </button>

          <button
            onClick={() => refetch()}
            disabled={isRefetching}
            className="flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium rounded-lg bg-[#0c2e2a] hover:bg-[#12423c] border border-[#164e48] text-[#a0c4c0] transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${isRefetching ? 'animate-spin text-[#38d4c5]' : ''}`} />
            Refresh
          </button>

          <button
            onClick={handleExportCsv}
            disabled={!displayedLogs || displayedLogs.length === 0}
            className="flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold rounded-lg bg-[#0c2e2a] hover:bg-[#12423c] border border-[#164e48] text-[#a0c4c0] transition-colors disabled:opacity-40"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>

          <button
            onClick={handlePrint}
            disabled={!displayedLogs || displayedLogs.length === 0}
            className="flex items-center gap-1.5 px-4 py-2 text-sm font-bold rounded-lg bg-[#38d4c5] hover:bg-[#2bc4b5] text-[#031413] transition-all shadow-md shadow-[#38d4c5]/20 disabled:opacity-40"
          >
            <Printer className="w-4 h-4" />
            Print Report
          </button>
        </div>
      </div>

      {/* ── CENTRAL SUPABASE SYNC DIAGNOSTIC BANNER ───────────────────────────── */}
      {(() => {
        const syncDiag = getAuditSyncDiagnostics()
        if (syncDiag.mode === 'synced') return null
        return (
          <div className="no-print rounded-xl border border-amber-500/40 bg-amber-950/30 px-4 py-3 text-xs text-amber-200 flex items-start gap-3">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold text-amber-300">
                {syncDiag.mode === 'rpc_missing'
                  ? 'Cross-User Login/Logout RPC Migration Required:'
                  : syncDiag.mode === 'rls_denied'
                    ? 'Audit Read Permission Notice:'
                    : syncDiag.mode === 'offline'
                      ? 'Offline Local Audit Mode:'
                      : 'Supabase Audit Sync Notice:'}
              </span>{' '}
              {syncDiag.detail ||
                (syncDiag.mode === 'offline'
                  ? 'Backend is offline; displaying local browser activity only.'
                  : 'Apply supabase/49_security_audit_log_rpc.sql in Supabase SQL Editor to enable full cross-device staff login/logout & activity visibility.')}
            </div>
          </div>
        )
      })()}

      {/* ── KPI METRICS CARDS (5 EXECUTIVE TILES) ───────────────────────────── */}
      <div className="no-print grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {/* 1. Total Events */}
        <div className="bg-[#061e1c]/80 border border-[#164e48] rounded-xl p-4 shadow-sm backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-wider font-semibold text-[#7aa5a0]">
              Total Audit Events
            </span>
            <div className="p-2 rounded-lg bg-[#0a2f2b] text-[#38d4c5]">
              <Activity className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <span className="text-2xl font-mono font-bold text-white tracking-tight">
              {isLoading ? '...' : metrics.totalEvents}
            </span>
          </div>
          <div className="text-xs text-[#7aa5a0] mt-1.5">
            Indexed in current filter scope
          </div>
        </div>

        {/* 2. Critical Security Alerts */}
        <div className="bg-[#061e1c]/80 border border-[#164e48] rounded-xl p-4 shadow-sm backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-wider font-semibold text-rose-300">
              Critical Alerts
            </span>
            <div className="p-2 rounded-lg bg-rose-500/10 text-rose-400">
              <AlertOctagon className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <span className="text-2xl font-mono font-bold text-rose-400 tracking-tight">
              {isLoading ? '...' : metrics.criticalCount}
            </span>
          </div>
          <div className="text-xs text-rose-300/80 mt-1.5 flex items-center gap-1">
            <AlertTriangle className="w-3 h-3 text-rose-400" />
            Requires oversight review
          </div>
        </div>

        {/* 3. Warning Events */}
        <div className="bg-[#061e1c]/80 border border-[#164e48] rounded-xl p-4 shadow-sm backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-wider font-semibold text-amber-300">
              Warning Events
            </span>
            <div className="p-2 rounded-lg bg-amber-500/10 text-amber-400">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <span className="text-2xl font-mono font-bold text-amber-300 tracking-tight">
              {isLoading ? '...' : metrics.warningCount}
            </span>
          </div>
          <div className="text-xs text-amber-300/80 mt-1.5">
            Discrepancies &amp; safe drops
          </div>
        </div>

        {/* 4. Active Actors */}
        <div className="bg-[#061e1c]/80 border border-[#164e48] rounded-xl p-4 shadow-sm backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-wider font-semibold text-[#7aa5a0]">
              Active Actors
            </span>
            <div className="p-2 rounded-lg bg-[#0a2f2b] text-[#38d4c5]">
              <User className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <span className="text-2xl font-mono font-bold text-white tracking-tight">
              {isLoading ? '...' : metrics.activeActors}
            </span>
          </div>
          <div className="text-xs text-[#7aa5a0] mt-1.5">
            Staff users &amp; automated jobs
          </div>
        </div>

        {/* 5. Target Entities */}
        <div className="bg-[#061e1c]/80 border border-[#164e48] rounded-xl p-4 shadow-sm backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-wider font-semibold text-[#7aa5a0]">
              Entities Audited
            </span>
            <div className="p-2 rounded-lg bg-[#0a2f2b] text-[#38d4c5]">
              <Database className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <span className="text-2xl font-mono font-bold text-[#38d4c5] tracking-tight">
              {isLoading ? '...' : metrics.targetEntities}
            </span>
          </div>
          <div className="text-xs text-[#7aa5a0] mt-1.5">
            Distinct database tables impacted
          </div>
        </div>
      </div>

      {/* ── TABS NAVIGATION (CATEGORIZED AUDIT STREAMS) ───────────────────────── */}
      <div className="no-print flex items-center justify-between border-b border-[#164e48] pb-1 overflow-x-auto">
        <div className="flex items-center gap-2">
          {/* Tab 1: All Events */}
          <button
            onClick={() => setActiveTab('all')}
            className={`px-4 py-2.5 text-sm font-semibold rounded-t-lg flex items-center gap-2 border-b-2 transition-all whitespace-nowrap ${
              activeTab === 'all'
                ? 'border-[#38d4c5] text-[#38d4c5] bg-[#0c2e2a]/50'
                : 'border-transparent text-[#7aa5a0] hover:text-white'
            }`}
          >
            <Shield className="w-4 h-4" />
            All Events
            <span className="px-2 py-0.5 text-xs rounded-full bg-[#113e3a] text-[#38d4c5] font-mono">
              {auditLogs.length}
            </span>
          </button>

          {/* Tab 2: Logins & Sessions */}
          <button
            onClick={() => setActiveTab('auth')}
            className={`px-4 py-2.5 text-sm font-semibold rounded-t-lg flex items-center gap-2 border-b-2 transition-all whitespace-nowrap ${
              activeTab === 'auth'
                ? 'border-[#38d4c5] text-[#38d4c5] bg-[#0c2e2a]/50'
                : 'border-transparent text-[#7aa5a0] hover:text-white'
            }`}
          >
            <LogIn className="w-4 h-4 text-emerald-400" />
            Logins &amp; Sessions
          </button>

          {/* Tab 3: Financial Overrides & Voids */}
          <button
            onClick={() => setActiveTab('overrides')}
            className={`px-4 py-2.5 text-sm font-semibold rounded-t-lg flex items-center gap-2 border-b-2 transition-all whitespace-nowrap ${
              activeTab === 'overrides'
                ? 'border-[#38d4c5] text-[#38d4c5] bg-[#0c2e2a]/50'
                : 'border-transparent text-[#7aa5a0] hover:text-white'
            }`}
          >
            <AlertOctagon className="w-4 h-4 text-amber-400" />
            Overrides &amp; Voids
          </button>

          {/* Tab 4: Stock & Operational Payments */}
          <button
            onClick={() => setActiveTab('operations')}
            className={`px-4 py-2.5 text-sm font-semibold rounded-t-lg flex items-center gap-2 border-b-2 transition-all whitespace-nowrap ${
              activeTab === 'operations'
                ? 'border-[#38d4c5] text-[#38d4c5] bg-[#0c2e2a]/50'
                : 'border-transparent text-[#7aa5a0] hover:text-white'
            }`}
          >
            <Package className="w-4 h-4 text-indigo-400" />
            Stock &amp; Payments
          </button>

          {/* Tab 5: Cash Shifts & POS Drawers */}
          <button
            onClick={() => setActiveTab('pos_shift')}
            className={`px-4 py-2.5 text-sm font-semibold rounded-t-lg flex items-center gap-2 border-b-2 transition-all whitespace-nowrap ${
              activeTab === 'pos_shift'
                ? 'border-[#38d4c5] text-[#38d4c5] bg-[#0c2e2a]/50'
                : 'border-transparent text-[#7aa5a0] hover:text-white'
            }`}
          >
            <Activity className="w-4 h-4 text-cyan-400" />
            Cash Shifts &amp; POS
          </button>

          {/* Tab 6: Critical & Warnings */}
          <button
            onClick={() => setActiveTab('critical')}
            className={`px-4 py-2.5 text-sm font-semibold rounded-t-lg flex items-center gap-2 border-b-2 transition-all whitespace-nowrap ${
              activeTab === 'critical'
                ? 'border-rose-500 text-rose-300 bg-rose-950/20'
                : 'border-transparent text-rose-400/70 hover:text-rose-300'
            }`}
          >
            <AlertTriangle className="w-4 h-4 text-rose-400" />
            Critical &amp; Warnings
            <span className="px-2 py-0.5 text-xs rounded-full bg-rose-950/60 border border-rose-800/40 text-rose-300 font-mono">
              {metrics.criticalCount + metrics.warningCount}
            </span>
          </button>
        </div>
      </div>

      {/* ── ADVANCED FILTER CONTROLS ─────────────────────────────────────────── */}
      <div className="no-print bg-[#061e1c]/80 border border-[#164e48] rounded-xl p-4 shadow-sm backdrop-blur-md space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
          {/* Search Query */}
          <div className="lg:col-span-2">
            <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
              Search Audit Trail
            </label>
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#7aa5a0]" />
              <input
                type="text"
                className="w-full pl-9 pr-8 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-xs text-white placeholder-[#7aa5a0] focus:outline-none focus:ring-1 focus:ring-[#38d4c5]"
                placeholder="Search actor, action title, entity, IP, payload..."
                value={filters.search}
                onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
              />
              {filters.search && (
                <button
                  onClick={() => setFilters((f) => ({ ...f, search: '' }))}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#7aa5a0] hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Event Type */}
          <div>
            <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">Event Type</label>
            <select
              className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#38d4c5]"
              value={filters.event_type}
              onChange={(e) => setFilters((f) => ({ ...f, event_type: e.target.value }))}
            >
              <option value="all">All Event Types</option>
              <option value="login">User Login</option>
              <option value="logout">User Logout</option>
              <option value="session_open">Shift Session Open</option>
              <option value="session_close">Shift Close (Z-Report)</option>
              <option value="customer_payment">Customer Receipt</option>
              <option value="vendor_payment">Supplier Payment</option>
              <option value="stock_adjustment">Stock Adjustment</option>
              <option value="barcode">Barcode Printed</option>
              <option value="cash_movement">Cash In / Safe Drop</option>
              <option value="petty_cash_post">Petty Cash Post</option>
              <option value="manual_journal">Manual Journal</option>
              <option value="user_privilege_change">Privilege Escalation</option>
              <option value="invoice_void">Invoice Void</option>
              <option value="price_override">Price Override</option>
              <option value="cheque_bounce">Cheque Bounce</option>
              <option value="stock_reversal">Stock Reversal</option>
            </select>
          </div>

          {/* Severity */}
          <div>
            <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">Severity</label>
            <select
              className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#38d4c5]"
              value={filters.severity}
              onChange={(e) => setFilters((f) => ({ ...f, severity: e.target.value }))}
            >
              <option value="all">All Severities</option>
              <option value="info">Info</option>
              <option value="warning">Warning</option>
              <option value="critical">Critical</option>
            </select>
          </div>

          {/* Actor / Staff */}
          <div>
            <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">Staff / Actor</label>
            <select
              className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#38d4c5]"
              value={filters.user_id}
              onChange={(e) => setFilters((f) => ({ ...f, user_id: e.target.value }))}
            >
              <option value="all">All Staff Actors</option>
              {users.data?.map((u) => (
                <option key={u.value} value={u.value}>
                  {u.label}
                </option>
              ))}
            </select>
          </div>

          {/* Reset Filters */}
          <div>
            <button
              type="button"
              className="w-full px-3 py-2 border border-[#164e48] rounded-lg text-xs font-semibold text-[#7aa5a0] bg-[#0c2e2a] hover:bg-[#12423c] hover:text-white transition flex items-center justify-center gap-1.5"
              onClick={handleResetFilters}
            >
              <X className="w-3.5 h-3.5" />
              Reset Filters
            </button>
          </div>
        </div>

        {/* Date Range Sub-row with Presets */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-[#164e48]/60 text-xs text-[#a0c4c0]">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <span className="text-[#7aa5a0]">From:</span>
              <input
                type="date"
                value={filters.date_from}
                onChange={(e) => setFilters((f) => ({ ...f, date_from: e.target.value }))}
                className="px-2.5 py-1 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#38d4c5]"
              />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[#7aa5a0]">To:</span>
              <input
                type="date"
                value={filters.date_to}
                onChange={(e) => setFilters((f) => ({ ...f, date_to: e.target.value }))}
                className="px-2.5 py-1 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#38d4c5]"
              />
            </div>

            {/* Quick Date Presets */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const today = colomboNow().format('YYYY-MM-DD')
                  setFilters((f) => ({ ...f, date_from: today, date_to: today }))
                }}
                className="px-2 py-0.5 bg-[#0c2e2a] hover:bg-[#12423c] rounded text-[11px] text-[#38d4c5] border border-[#164e48]"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => {
                  setFilters((f) => ({
                    ...f,
                    date_from: colomboNow().subtract(7, 'day').format('YYYY-MM-DD'),
                    date_to: colomboNow().format('YYYY-MM-DD'),
                  }))
                }}
                className="px-2 py-0.5 bg-[#0c2e2a] hover:bg-[#12423c] rounded text-[11px] text-[#38d4c5] border border-[#164e48]"
              >
                Last 7 Days
              </button>
              <button
                type="button"
                onClick={() => {
                  setFilters((f) => ({
                    ...f,
                    date_from: colomboNow().subtract(30, 'day').format('YYYY-MM-DD'),
                    date_to: colomboNow().format('YYYY-MM-DD'),
                  }))
                }}
                className="px-2 py-0.5 bg-[#0c2e2a] hover:bg-[#12423c] rounded text-[11px] text-[#38d4c5] border border-[#164e48]"
              >
                Last 30 Days
              </button>
            </div>
          </div>

          <div className="text-[#7aa5a0]">
            Showing <strong className="text-white font-mono">{displayedLogs.length}</strong> of{' '}
            <strong className="text-white font-mono">{auditLogs.length}</strong> records
          </div>
        </div>
      </div>

      {/* ── AUDIT LOGS TABLE REGISTER ────────────────────────────────────────── */}
      <div className="no-print bg-[#061e1c]/80 border border-[#164e48] rounded-xl shadow-sm overflow-hidden backdrop-blur-md">
        {isLoading ? (
          <div className="p-16 text-center text-[#7aa5a0]">
            <RefreshCw className="w-8 h-8 animate-spin mx-auto mb-2 text-[#38d4c5]" />
            <p className="text-sm font-medium">Querying immutable security audit log...</p>
          </div>
        ) : displayedLogs.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="bg-[#082824] border-b border-[#164e48] text-[#7aa5a0] text-xs font-semibold uppercase tracking-wider">
                  <th className="py-3.5 px-4">Timestamp</th>
                  <th className="py-3.5 px-4">Severity</th>
                  <th className="py-3.5 px-4">Event Classification</th>
                  <th className="py-3.5 px-4">Actor / Staff</th>
                  <th className="py-3.5 px-4">Action &amp; Target Entity</th>
                  <th className="py-3.5 px-4">Branch Scope</th>
                  <th className="py-3.5 px-4">Origin IP</th>
                  <th className="py-3.5 px-4 text-center">Payload Diff</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#164e48]/50 text-[#e2f1ef]">
                {displayedLogs.map((entry) => (
                  <tr key={entry.id} className="hover:bg-[#0a2e2a]/50 transition-colors group">
                    {/* Timestamp */}
                    <td className="py-3 px-4 text-xs font-mono text-[#38d4c5] whitespace-nowrap">
                      <div>{formatBusinessDate(entry.created_at)}</div>
                      <div className="text-[11px] text-[#7aa5a0] font-mono">
                        {new Date(entry.created_at).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </div>
                    </td>

                    {/* Severity */}
                    <td className="py-3 px-4 whitespace-nowrap">
                      {getSeverityBadge(entry.severity)}
                    </td>

                    {/* Event Type */}
                    <td className="py-3 px-4 whitespace-nowrap">
                      {getEventBadge(entry.event_type, entry.metadata)}
                    </td>

                    {/* Actor */}
                    <td className="py-3 px-4">
                      <div className="font-semibold text-white group-hover:text-[#38d4c5] transition">
                        {entry.user_name || 'System / Automated'}
                      </div>
                      {entry.user_email && (
                        <div className="text-[11px] text-[#7aa5a0] truncate max-w-[170px]">
                          {entry.user_email}
                        </div>
                      )}
                    </td>

                    {/* Action & Target Entity */}
                    <td className="py-3 px-4">
                      {entry.metadata && (entry.metadata as Record<string, unknown>).title ? (
                        <div>
                          <div className="font-medium text-xs text-white group-hover:text-[#38d4c5] transition">
                            {String((entry.metadata as Record<string, unknown>).title)}
                          </div>
                          <div className="text-[11px] text-[#7aa5a0] font-mono flex items-center gap-1 mt-0.5">
                            {entry.target_table && <span>{entry.target_table}</span>}
                            {entry.target_id && <span>#{entry.target_id.slice(0, 8)}</span>}
                          </div>
                        </div>
                      ) : entry.target_table ? (
                        <span className="font-mono text-xs bg-[#0c2e2a] border border-[#164e48] text-[#a0c4c0] px-2 py-0.5 rounded">
                          {entry.target_table}
                          {entry.target_id ? ` (#${entry.target_id.slice(0, 8)})` : ''}
                        </span>
                      ) : (
                        <span className="text-[#164e48]">—</span>
                      )}
                    </td>

                    {/* Branch */}
                    <td className="py-3 px-4 text-xs text-[#a0c4c0] whitespace-nowrap">
                      {entry.branch_name || 'Global / All'}
                    </td>

                    {/* IP Address */}
                    <td className="py-3 px-4 font-mono text-xs text-[#7aa5a0] whitespace-nowrap">
                      {entry.ip_address || '127.0.0.1'}
                    </td>

                    {/* Inspect Diff */}
                    <td className="py-3 px-4 text-center whitespace-nowrap">
                      <button
                        type="button"
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold bg-[#0c2e2a] hover:bg-[#12423c] text-[#38d4c5] border border-[#164e48] hover:border-[#38d4c5]/50 transition-colors"
                        onClick={() => {
                          setSelectedEntry(entry)
                          setShowDiffModal(true)
                        }}
                      >
                        <Eye size={13} /> Inspect Diff
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-16 text-center text-[#7aa5a0]">
            <ShieldCheck size={48} className="mx-auto text-[#164e48] mb-3" />
            <h3 className="text-base font-semibold text-white">No security audit records found</h3>
            <p className="text-xs text-[#7aa5a0] mt-1">
              No events match the active filter criteria or selected date window.
            </p>
          </div>
        )}
      </div>

      {/* ═══════════════════════════════════════════════════════════════════
          MODAL: JSON DIFF & SECURITY PAYLOAD INSPECTOR
          ═══════════════════════════════════════════════════════════════════ */}
      {showDiffModal && selectedEntry && (
        <div className="no-print fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#082321] border border-[#164e48] rounded-2xl max-w-4xl w-full p-6 shadow-2xl space-y-5 text-white my-8 max-h-[90vh] flex flex-col">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-[#164e48] pb-4">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-[#0a2f2b] border border-[#164e48] rounded-xl text-[#38d4c5]">
                  <FileCode size={22} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-lg font-bold text-white">Security Record Inspector</h3>
                    {getSeverityBadge(selectedEntry.severity)}
                  </div>
                  <p className="text-xs text-[#7aa5a0] mt-0.5">
                    Event:{' '}
                    <span className="font-semibold text-[#38d4c5] uppercase">
                      {selectedEntry.event_type.replace(/_/g, ' ')}
                    </span>{' '}
                    • Log ID: <span className="font-mono text-white">{selectedEntry.id}</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="p-1.5 rounded-lg text-[#7aa5a0] hover:text-white hover:bg-[#0c2e2a] transition"
                onClick={() => setShowDiffModal(false)}
              >
                <X size={18} />
              </button>
            </div>

            {/* Event Metadata Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#061e1c] border border-[#164e48] p-3.5 rounded-xl text-xs">
              <div>
                <div className="text-[#7aa5a0] mb-0.5">Actor / User:</div>
                <div className="font-semibold text-white">{selectedEntry.user_name || 'System / Service'}</div>
                {selectedEntry.user_email && (
                  <div className="text-[11px] text-[#7aa5a0] truncate">{selectedEntry.user_email}</div>
                )}
              </div>
              <div>
                <div className="text-[#7aa5a0] mb-0.5">Target Table:</div>
                <div className="font-mono font-semibold text-[#38d4c5]">
                  {selectedEntry.target_table || 'None'}
                </div>
                {selectedEntry.target_id && (
                  <div className="text-[11px] font-mono text-[#7aa5a0] truncate">
                    ID: {selectedEntry.target_id}
                  </div>
                )}
              </div>
              <div>
                <div className="text-[#7aa5a0] mb-0.5">Branch / Scope:</div>
                <div className="font-semibold text-white">{selectedEntry.branch_name || 'Global'}</div>
                <div className="text-[11px] font-mono text-[#7aa5a0]">
                  IP: {selectedEntry.ip_address || '127.0.0.1'}
                </div>
              </div>
              <div>
                <div className="text-[#7aa5a0] mb-0.5">Timestamp:</div>
                <div className="font-mono text-white">
                  {new Date(selectedEntry.created_at).toLocaleString()}
                </div>
              </div>
            </div>

            {/* Side-by-Side Diff */}
            <div className="flex-1 overflow-y-auto space-y-4 pr-1">
              <div
                className={`grid gap-4 ${
                  selectedEntry.old_values ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'
                }`}
              >
                {selectedEntry.old_values && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold text-rose-400 uppercase tracking-wide flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-rose-500" />
                        Previous State (old_values)
                      </h4>
                      <button
                        onClick={() =>
                          copyToClipboard(JSON.stringify(selectedEntry.old_values, null, 2), 'old')
                        }
                        className="p-1 text-[#38d4c5] hover:text-white rounded text-[11px] flex items-center gap-1"
                      >
                        {copiedKey === 'old' ? (
                          <Check size={12} className="text-emerald-400" />
                        ) : (
                          <Copy size={12} />
                        )}
                        Copy
                      </button>
                    </div>
                    <pre className="bg-[#031413] text-rose-300 p-3.5 rounded-xl font-mono text-xs overflow-x-auto max-h-72 border border-rose-900/40">
                      {JSON.stringify(selectedEntry.old_values, null, 2)}
                    </pre>
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-emerald-400 uppercase tracking-wide flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-500" />
                      {selectedEntry.old_values ? 'New State (new_values)' : 'Recorded Payload & Changes'}
                    </h4>
                    <button
                      onClick={() =>
                        copyToClipboard(JSON.stringify(selectedEntry.new_values || {}, null, 2), 'new')
                      }
                      className="p-1 text-[#38d4c5] hover:text-white rounded text-[11px] flex items-center gap-1"
                    >
                      {copiedKey === 'new' ? (
                        <Check size={12} className="text-emerald-400" />
                      ) : (
                        <Copy size={12} />
                      )}
                      Copy
                    </button>
                  </div>
                  <pre className="bg-[#031413] text-emerald-300 p-3.5 rounded-xl font-mono text-xs overflow-x-auto max-h-72 border border-emerald-900/40">
                    {JSON.stringify(selectedEntry.new_values || {}, null, 2)}
                  </pre>
                </div>
              </div>

              {/* Context Metadata JSON */}
              {selectedEntry.metadata && Object.keys(selectedEntry.metadata).length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-[#38d4c5] uppercase tracking-wide flex items-center gap-1.5">
                      <Terminal size={13} />
                      Context Metadata
                    </h4>
                    <button
                      onClick={() =>
                        copyToClipboard(JSON.stringify(selectedEntry.metadata, null, 2), 'meta')
                      }
                      className="p-1 text-[#38d4c5] hover:text-white rounded text-[11px] flex items-center gap-1"
                    >
                      {copiedKey === 'meta' ? (
                        <Check size={12} className="text-emerald-400" />
                      ) : (
                        <Copy size={12} />
                      )}
                      Copy
                    </button>
                  </div>
                  <pre className="bg-[#031413] text-cyan-300 p-3.5 rounded-xl font-mono text-xs overflow-x-auto max-h-48 border border-[#164e48]">
                    {JSON.stringify(selectedEntry.metadata, null, 2)}
                  </pre>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-between pt-4 border-t border-[#164e48]">
              <button
                type="button"
                onClick={() => copyToClipboard(JSON.stringify(selectedEntry, null, 2), 'all')}
                className="px-3.5 py-1.5 bg-[#0c2e2a] border border-[#164e48] hover:bg-[#12423c] text-[#38d4c5] rounded-xl text-xs font-semibold flex items-center gap-1.5 transition"
              >
                {copiedKey === 'all' ? (
                  <Check size={13} className="text-emerald-400" />
                ) : (
                  <Copy size={13} />
                )}
                Copy Full Audit Record (JSON)
              </button>

              <button
                type="button"
                className="px-5 py-2 bg-[#38d4c5] hover:bg-[#2bc4b5] text-[#031413] rounded-xl text-xs font-bold shadow transition"
                onClick={() => setShowDiffModal(false)}
              >
                Close Inspector
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════
          A4 PRINTABLE AUDIT REPORT TEMPLATE
          ═══════════════════════════════════════════════════════════════════ */}
      <div id="security-audit-trail-printable" className="hidden">
        <div className="p-8 font-sans text-black bg-white">
          <div className="border-b-2 border-black pb-4 mb-6 flex justify-between items-start">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">BABY BLOOM RETAIL PRIVATE LIMITED</h1>
              <h2 className="text-base font-semibold text-gray-700 mt-1">
                Security Audit Trail &amp; Compliance Activity Log
              </h2>
              <p className="text-xs text-gray-500 mt-0.5">
                Internal Security Governance, Operational Transactions &amp; Compliance Verification
              </p>
            </div>
            <div className="text-right text-xs">
              <div>Printed: {new Date().toLocaleString()}</div>
              <div>Scope: {activeTab.toUpperCase()} ({displayedLogs.length} events)</div>
              <div>Critical Incidents: {metrics.criticalCount}</div>
            </div>
          </div>

          <table className="w-full text-left text-xs border border-gray-300 border-collapse mb-8">
            <thead>
              <tr className="bg-gray-100 border-b border-gray-300">
                <th className="p-2 font-bold border-r border-gray-300">Timestamp</th>
                <th className="p-2 font-bold border-r border-gray-300">Severity</th>
                <th className="p-2 font-bold border-r border-gray-300">Event Type</th>
                <th className="p-2 font-bold border-r border-gray-300">Actor / Staff</th>
                <th className="p-2 font-bold border-r border-gray-300">Action / Title</th>
                <th className="p-2 font-bold border-r border-gray-300">Target Table &amp; ID</th>
                <th className="p-2 font-bold border-r border-gray-300">Branch</th>
                <th className="p-2 font-bold">IP Address</th>
              </tr>
            </thead>
            <tbody>
              {displayedLogs.map((log) => (
                <tr key={log.id} className="border-b border-gray-200">
                  <td className="p-2 font-mono text-[10px] border-r border-gray-200 whitespace-nowrap">
                    {formatBusinessDate(log.created_at)} {new Date(log.created_at).toLocaleTimeString()}
                  </td>
                  <td className="p-2 font-bold border-r border-gray-200 uppercase text-[10px]">
                    {log.severity}
                  </td>
                  <td className="p-2 font-mono text-[10px] border-r border-gray-200">
                    {log.event_type}
                  </td>
                  <td className="p-2 border-r border-gray-200 font-semibold">
                    {log.user_name || 'System'}
                  </td>
                  <td className="p-2 border-r border-gray-200">
                    {String((log.metadata as Record<string, unknown> | null)?.title ?? log.event_type)}
                  </td>
                  <td className="p-2 font-mono text-[10px] border-r border-gray-200">
                    {log.target_table || '—'} {log.target_id ? `(#${log.target_id.slice(0, 8)})` : ''}
                  </td>
                  <td className="p-2 border-r border-gray-200">{log.branch_name || 'Global'}</td>
                  <td className="p-2 font-mono text-[10px]">{log.ip_address || '127.0.0.1'}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="grid grid-cols-3 gap-6 pt-12 text-center text-xs">
            <div>
              <div className="border-b border-black w-40 mx-auto mb-1"></div>
              <div>Prepared By: Internal Auditor</div>
            </div>
            <div>
              <div className="border-b border-black w-40 mx-auto mb-1"></div>
              <div>Verified By: IT Security Officer</div>
            </div>
            <div>
              <div className="border-b border-black w-40 mx-auto mb-1"></div>
              <div>Approved By: Managing Director</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default AuditTrailPage
