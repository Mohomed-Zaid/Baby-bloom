import React, { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import * as XLSX from 'xlsx'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import {
  BarChart,
  Bar,
  PieChart as RechartsPieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts'
import {
  ShieldCheck,
  Calendar,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  RefreshCw,
  Search,
  AlertTriangle,
  Lock,
  Activity,
  Users,
  FileWarning,
  X,
  ExternalLink,
  Wallet,
} from 'lucide-react'
import { fetchAuditReportData } from '../services/auditReportsService'
import { fetchBranchesLookup } from '../services/orderService'
import { colomboNow } from '../lib/dates'
import type { SystemAuditLogEntry } from '../types/audit'

type AuditTab = 'overview' | 'exceptions' | 'security' | 'users' | 'ledger'
type DatePreset = 'today' | 'week' | 'month' | 'last_month' | 'quarter' | 'year'

const fmtAmount = (val: number) =>
  Number(val || 0).toLocaleString('en-LK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })

const fmtRs = (val: number) => `Rs. ${fmtAmount(val)}`

const fmtPct = (val: number) => `${Number(val || 0).toFixed(1)}%`

const EVENT_COLORS = ['#10b981', '#06b6d4', '#f59e0b', '#8b5cf6', '#f43f5e', '#3b82f6']

function getEventSummary(ev: SystemAuditLogEntry): string {
  if (typeof ev.metadata?.title === 'string' && ev.metadata.title) return ev.metadata.title
  if (typeof ev.new_values?.title === 'string' && ev.new_values.title) return ev.new_values.title
  if (typeof ev.new_values?.reason === 'string' && ev.new_values.reason) return ev.new_values.reason
  return ev.target_table ? `${ev.event_type} (${ev.target_table})` : ev.event_type
}

export const AuditReportsPage: React.FC = () => {
  const now = colomboNow()
  const todayStr = now.format('YYYY-MM-DD')
  const monthStartStr = now.startOf('month').format('YYYY-MM-DD')

  const [dateFrom, setDateFrom] = useState<string>(monthStartStr)
  const [dateTo, setDateTo] = useState<string>(todayStr)
  const [activePreset, setActivePreset] = useState<DatePreset | null>('month')
  const [branchFilter, setBranchFilter] = useState<string>('all')
  const [eventTypeFilter, setEventTypeFilter] = useState<string>('all')
  const [severityFilter, setSeverityFilter] = useState<string>('all')
  const [searchTerm, setSearchTerm] = useState<string>('')
  const [activeTab, setActiveTab] = useState<AuditTab>('overview')
  const [selectedEvent, setSelectedEvent] = useState<SystemAuditLogEntry | null>(null)

  const { data: branches = [] } = useQuery({
    queryKey: ['audit-reports-branches'],
    queryFn: fetchBranchesLookup,
  })

  const selectedBranchName = useMemo(() => {
    if (branchFilter === 'all') return 'All Branches (Consolidated)'
    const found = (branches as Array<{ id: string; name: string }>).find((b) => b.id === branchFilter)
    return found?.name || branchFilter
  }, [branchFilter, branches])

  const reportQuery = useQuery({
    queryKey: ['audit-reports-dataset', dateFrom, dateTo, branchFilter, eventTypeFilter, severityFilter],
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: () =>
      fetchAuditReportData({
        dateFrom,
        dateTo,
        branchId: branchFilter,
        eventType: eventTypeFilter,
        severity: severityFilter,
      }),
  })

  const applyPreset = (preset: DatePreset) => {
    const ref = colomboNow()
    setActivePreset(preset)
    if (preset === 'today') {
      const s = ref.format('YYYY-MM-DD')
      setDateFrom(s)
      setDateTo(s)
    } else if (preset === 'week') {
      setDateFrom(ref.subtract(6, 'day').format('YYYY-MM-DD'))
      setDateTo(ref.format('YYYY-MM-DD'))
    } else if (preset === 'month') {
      setDateFrom(ref.startOf('month').format('YYYY-MM-DD'))
      setDateTo(ref.format('YYYY-MM-DD'))
    } else if (preset === 'last_month') {
      const prev = ref.subtract(1, 'month')
      setDateFrom(prev.startOf('month').format('YYYY-MM-DD'))
      setDateTo(prev.endOf('month').format('YYYY-MM-DD'))
    } else if (preset === 'quarter') {
      setDateFrom(ref.subtract(89, 'day').format('YYYY-MM-DD'))
      setDateTo(ref.format('YYYY-MM-DD'))
    } else if (preset === 'year') {
      setDateFrom(ref.startOf('year').format('YYYY-MM-DD'))
      setDateTo(ref.format('YYYY-MM-DD'))
    }
  }

  const dataset = reportQuery.data
  const q = searchTerm.trim().toLowerCase()

  const filteredEvents = useMemo(() => {
    const list = dataset?.events ?? []
    if (!q) return list
    return list.filter(
      (ev) =>
        (ev.user_name || '').toLowerCase().includes(q) ||
        (ev.user_email || '').toLowerCase().includes(q) ||
        (ev.event_type || '').toLowerCase().includes(q) ||
        (ev.target_table || '').toLowerCase().includes(q) ||
        getEventSummary(ev).toLowerCase().includes(q)
    )
  }, [dataset?.events, q])

  const filteredExceptions = useMemo(() => {
    const list = dataset?.exceptions ?? []
    if (!q) return list
    return list.filter(
      (ex) =>
        ex.reference.toLowerCase().includes(q) ||
        ex.category.toLowerCase().includes(q) ||
        ex.actor.toLowerCase().includes(q) ||
        ex.description.toLowerCase().includes(q) ||
        ex.branchName.toLowerCase().includes(q)
    )
  }, [dataset?.exceptions, q])

  const securityEvents = useMemo(() => {
    return filteredEvents.filter((ev) =>
      ['login', 'session_open', 'session_close', 'permission_change', 'user_privilege_change'].includes(
        ev.event_type
      )
    )
  }, [filteredEvents])

  const filteredUsers = useMemo(() => {
    const list = dataset?.userActivity ?? []
    if (!q) return list
    return list.filter(
      (u) =>
        u.userName.toLowerCase().includes(q) ||
        u.userEmail.toLowerCase().includes(q)
    )
  }, [dataset?.userActivity, q])

  const kpis = dataset?.kpis

  // ── Exports ─────────────────────────────────────────────────────────────────
  const handleExportExcel = () => {
    if (!dataset) return
    const wb = XLSX.utils.book_new()

    const summaryRows = [
      { Metric: 'Audit Period', Value: `${dateFrom} to ${dateTo}` },
      { Metric: 'Branch Scope', Value: selectedBranchName },
      { Metric: 'Total Audited Events', Value: dataset.kpis.totalEvents },
      { Metric: 'Critical / High Severity', Value: dataset.kpis.criticalEvents },
      { Metric: 'Warning / Medium Severity', Value: dataset.kpis.warningEvents },
      { Metric: 'Informational Events', Value: dataset.kpis.infoEvents },
      { Metric: 'Active Users Audited', Value: dataset.kpis.uniqueUsersActive },
      { Metric: 'Login & Session Events', Value: dataset.kpis.loginEventsCount },
      { Metric: 'Privilege & Role Changes', Value: dataset.kpis.privilegeChangesCount },
      { Metric: 'Voided Sales Bills', Value: dataset.kpis.voidedInvoicesCount },
      { Metric: 'Voided Sales Exposure', Value: dataset.kpis.voidedInvoicesAmount },
      { Metric: 'Cancelled Purchases', Value: dataset.kpis.voidedPurchasesCount },
      { Metric: 'Cash Variance Shifts', Value: dataset.kpis.cashVarianceShiftsCount },
      { Metric: 'Net Shift Cash Variance', Value: dataset.kpis.netCashVariance },
      { Metric: 'Stock Shrinkage Docs', Value: dataset.kpis.shrinkageDocsCount },
      { Metric: 'Stock Shrinkage Cost', Value: dataset.kpis.shrinkageCost },
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Summary')

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        filteredExceptions.map((ex) => ({
          Date: ex.date,
          Category: ex.category,
          Reference: ex.reference,
          Actor: ex.actor,
          Branch: ex.branchName,
          Description: ex.description,
          FinancialImpact: ex.financialImpact,
          Severity: ex.severity,
        }))
      ),
      'Exceptions & Risk'
    )

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        filteredUsers.map((u) => ({
          UserName: u.userName,
          Email: u.userEmail,
          TotalEvents: u.totalEvents,
          Critical: u.criticalEvents,
          Warnings: u.warningEvents,
          Logins: u.loginCount,
          PrivilegeChanges: u.privilegeChanges,
          LastActivity: u.lastActivityAt,
        }))
      ),
      'User Activity'
    )

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        filteredEvents.slice(0, 500).map((ev) => ({
          Timestamp: ev.created_at,
          User: ev.user_name || ev.user_email || 'System',
          EventType: ev.event_type,
          Severity: ev.severity,
          TargetTable: ev.target_table || '—',
          Branch: ev.branch_name || 'Global',
          Summary: getEventSummary(ev),
        }))
      ),
      'Audit Ledger'
    )

    XLSX.writeFile(wb, `baby-bloom-audit-report_${dateFrom}_to_${dateTo}.xlsx`)
  }

  const handleExportCsv = () => {
    if (!dataset) return
    let headers: string[]
    let rows: string[][]

    if (activeTab === 'exceptions') {
      headers = ['Date', 'Category', 'Reference', 'Actor', 'Branch', 'Description', 'Financial Impact', 'Severity']
      rows = filteredExceptions.map((ex) => [
        ex.date,
        `"${ex.category}"`,
        `"${ex.reference.replace(/"/g, '""')}"`,
        `"${ex.actor.replace(/"/g, '""')}"`,
        `"${ex.branchName.replace(/"/g, '""')}"`,
        `"${ex.description.replace(/"/g, '""')}"`,
        ex.financialImpact.toFixed(2),
        ex.severity,
      ])
    } else if (activeTab === 'users') {
      headers = ['User', 'Email', 'Total Events', 'Critical', 'Warnings', 'Logins', 'Privilege Changes', 'Last Activity']
      rows = filteredUsers.map((u) => [
        `"${u.userName.replace(/"/g, '""')}"`,
        `"${u.userEmail}"`,
        String(u.totalEvents),
        String(u.criticalEvents),
        String(u.warningEvents),
        String(u.loginCount),
        String(u.privilegeChanges),
        u.lastActivityAt,
      ])
    } else {
      headers = ['Timestamp', 'User', 'Event Type', 'Severity', 'Target', 'Branch', 'Summary']
      rows = filteredEvents.map((ev) => [
        ev.created_at,
        `"${(ev.user_name || ev.user_email || 'System').replace(/"/g, '""')}"`,
        ev.event_type,
        ev.severity,
        `"${ev.target_table || '—'}"`,
        `"${(ev.branch_name || 'Global').replace(/"/g, '""')}"`,
        `"${getEventSummary(ev).replace(/"/g, '""')}"`,
      ])
    }

    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `audit-report-${activeTab}_${dateFrom}_to_${dateTo}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleExportPdf = () => {
    if (!dataset) return
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
    doc.setFontSize(15)
    doc.text('Baby Bloom — Compliance & Security Audit Report', 14, 14)
    doc.setFontSize(9)
    doc.setTextColor(90, 90, 90)
    doc.text(
      `Period: ${dateFrom} to ${dateTo}   |   Branch: ${selectedBranchName}   |   Generated: ${colomboNow().format('YYYY-MM-DD HH:mm')}`,
      14,
      20
    )

    autoTable(doc, {
      startY: 25,
      head: [['Audited Events', 'Critical', 'Warnings', 'Privilege Changes', 'Voided Bills', 'Void Exposure', 'Cash Var Shifts', 'Shrinkage Loss']],
      body: [
        [
          String(dataset.kpis.totalEvents),
          String(dataset.kpis.criticalEvents),
          String(dataset.kpis.warningEvents),
          String(dataset.kpis.privilegeChangesCount),
          String(dataset.kpis.voidedInvoicesCount),
          fmtRs(dataset.kpis.voidedInvoicesAmount),
          String(dataset.kpis.cashVarianceShiftsCount),
          fmtRs(dataset.kpis.shrinkageCost),
        ],
      ],
      theme: 'grid',
      styles: { fontSize: 8 },
      headStyles: { fillColor: [6, 95, 70] },
    })

    const lastY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 45

    if (activeTab === 'exceptions') {
      autoTable(doc, {
        startY: lastY + 6,
        head: [['Date', 'Category', 'Reference', 'Actor', 'Description', 'Financial Impact', 'Severity']],
        body: filteredExceptions.slice(0, 60).map((ex) => [
          ex.date,
          ex.category,
          ex.reference,
          ex.actor,
          ex.description,
          fmtRs(ex.financialImpact),
          ex.severity.toUpperCase(),
        ]),
        styles: { fontSize: 7.5 },
        headStyles: { fillColor: [185, 28, 28] },
      })
    } else {
      autoTable(doc, {
        startY: lastY + 6,
        head: [['Timestamp', 'User', 'Event Type', 'Severity', 'Target', 'Summary']],
        body: filteredEvents.slice(0, 60).map((ev) => [
          ev.created_at.slice(0, 16).replace('T', ' '),
          ev.user_name || ev.user_email || 'System',
          ev.event_type,
          ev.severity.toUpperCase(),
          ev.target_table || '—',
          getEventSummary(ev),
        ]),
        styles: { fontSize: 7.5 },
        headStyles: { fillColor: [15, 118, 110] },
      })
    }

    doc.save(`baby-bloom-audit-report_${dateFrom}_to_${dateTo}.pdf`)
  }

  return (
    <div className="page-stack">
      {/* ── Breadcrumbs & Header ───────────────────────────────────────────── */}
      <div className="page-heading no-print">
        <div>
          <nav className="breadcrumbs" aria-label="Breadcrumb">
            <Link to="/dashboard">Home</Link>
            <span>/</span>
            <Link to="/finance/reports">Reports</Link>
            <span>/</span>
            <span aria-current="page">Audit Reports</span>
          </nav>
          <h1 className="flex items-center gap-2.5">
            <ShieldCheck className="w-7 h-7 text-emerald-400" />
            Audit Reports &amp; Compliance Analytics
          </h1>
          <p>
            Security compliance summary, privilege changes, voided bill exposure, cash drawer variances, shrinkage &amp; full audit ledger.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void reportQuery.refetch()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#082622] hover:bg-[#0d3b35] border border-[#164e48] text-teal-200 text-xs font-semibold cursor-pointer transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${reportQuery.isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={!dataset}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#082622] hover:bg-[#0d3b35] border border-[#164e48] text-emerald-300 text-xs font-semibold cursor-pointer transition disabled:opacity-40"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!dataset}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#082622] hover:bg-[#0d3b35] border border-[#164e48] text-cyan-300 text-xs font-semibold cursor-pointer transition disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={!dataset}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#082622] hover:bg-[#0d3b35] border border-[#164e48] text-amber-300 text-xs font-semibold cursor-pointer transition disabled:opacity-40"
          >
            <FileText className="w-3.5 h-3.5" />
            PDF
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow cursor-pointer transition"
          >
            <Printer className="w-3.5 h-3.5" />
            Print
          </button>
        </div>
      </div>

      {/* ── Print Header ───────────────────────────────────────────────────── */}
      <div className="hidden print:block mb-4 border-b border-gray-300 pb-3">
        <h2 className="text-xl font-bold text-black">Baby Bloom — Compliance &amp; Security Audit Report</h2>
        <p className="text-xs text-gray-700">
          Period: {dateFrom} to {dateTo} · Branch: {selectedBranchName} · Generated: {colomboNow().format('YYYY-MM-DD HH:mm')}
        </p>
      </div>

      {/* ── Filter Bar ─────────────────────────────────────────────────────── */}
      <div className="content-panel p-4 space-y-3 no-print">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#164e48]/70">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] uppercase tracking-wider font-bold text-teal-300/80 mr-1 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5" /> Audit Period:
            </span>
            {(
              [
                ['today', 'Today'],
                ['week', 'Last 7 Days'],
                ['month', 'This Month'],
                ['last_month', 'Last Month'],
                ['quarter', 'Last 90 Days'],
                ['year', 'This Year'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => applyPreset(key)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold border cursor-pointer transition ${
                  activePreset === key
                    ? 'bg-emerald-600 border-emerald-400 text-white'
                    : 'bg-[#041917] hover:bg-[#0d3b35] border-[#164e48] text-teal-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="text-xs text-[#8fa89e] font-mono">
            {selectedBranchName} · <strong className="text-white">{kpis?.totalEvents ?? 0}</strong> events · {dateFrom} → {dateTo}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div>
            <label className="block text-[10px] uppercase font-bold text-[#8fa89e] mb-1">From Date</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setActivePreset(null)
                setDateFrom(e.target.value)
              }}
              className="w-full bg-[#041917] border border-[#164e48] rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-teal-400"
            />
          </div>
          <div>
            <label className="block text-[10px] uppercase font-bold text-[#8fa89e] mb-1">To Date</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setActivePreset(null)
                setDateTo(e.target.value)
              }}
              className="w-full bg-[#041917] border border-[#164e48] rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-teal-400"
            />
          </div>
          <div>
            <label className="block text-[10px] uppercase font-bold text-[#8fa89e] mb-1">Branch</label>
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="w-full bg-[#041917] border border-[#164e48] rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-teal-400"
            >
              <option value="all">All Branches</option>
              {(branches as Array<{ id: string; name: string }>).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] uppercase font-bold text-[#8fa89e] mb-1">Event Type</label>
            <select
              value={eventTypeFilter}
              onChange={(e) => setEventTypeFilter(e.target.value)}
              className="w-full bg-[#041917] border border-[#164e48] rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-teal-400"
            >
              <option value="all">All Event Types</option>
              {(dataset?.availableEventTypes ?? []).map((et) => (
                <option key={et} value={et}>
                  {et.replaceAll('_', ' ')}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] uppercase font-bold text-[#8fa89e] mb-1">Severity</label>
            <select
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value)}
              className="w-full bg-[#041917] border border-[#164e48] rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-teal-400"
            >
              <option value="all">All Severities</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="warning">Warning</option>
              <option value="medium">Medium</option>
              <option value="info">Info</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] uppercase font-bold text-[#8fa89e] mb-1">Search</label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#8fa89e] absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="User, reference, table..."
                className="w-full bg-[#041917] border border-[#164e48] rounded-lg pl-8 pr-2.5 py-2 text-xs text-white placeholder-[#5c7e75] focus:outline-none focus:border-teal-400"
              />
            </div>
          </div>
        </div>
      </div>

      {/* ── 6 Executive KPI Cards ──────────────────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="content-panel p-3.5 border-t-2 border-t-emerald-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Audited Events</span>
            <Activity className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-lg font-black text-white mt-1 font-mono">{kpis?.totalEvents ?? 0}</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Users: <strong className="text-teal-200">{kpis?.uniqueUsersActive ?? 0}</strong> · Logins {kpis?.loginEventsCount ?? 0}
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-rose-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Critical &amp; Warnings</span>
            <AlertTriangle className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-lg font-black text-rose-300 mt-1 font-mono">
            {kpis?.criticalEvents ?? 0} <span className="text-xs font-semibold text-amber-300">/ {kpis?.warningEvents ?? 0} warn</span>
          </div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Info events: <strong className="text-white">{kpis?.infoEvents ?? 0}</strong>
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-cyan-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Privilege Changes</span>
            <Lock className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-lg font-black text-cyan-300 mt-1 font-mono">{kpis?.privilegeChangesCount ?? 0} overrides</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Access &amp; role updates
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-amber-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Voided Bills</span>
            <FileWarning className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-lg font-black text-amber-300 mt-1 font-mono">{fmtRs(kpis?.voidedInvoicesAmount ?? 0)}</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            {kpis?.voidedInvoicesCount ?? 0} sales · {kpis?.voidedPurchasesCount ?? 0} purchases
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-violet-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Drawer Discrepancies</span>
            <Wallet className="w-4 h-4 text-violet-400" />
          </div>
          <div className="text-lg font-black text-violet-300 mt-1 font-mono">{fmtRs(kpis?.netCashVariance ?? 0)}</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            {kpis?.cashVarianceShiftsCount ?? 0} closed shifts with diff
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-teal-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Shrinkage / Write-Offs</span>
            <ShieldCheck className="w-4 h-4 text-teal-400" />
          </div>
          <div className="text-lg font-black text-rose-300 mt-1 font-mono">{fmtRs(kpis?.shrinkageCost ?? 0)}</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            {kpis?.shrinkageDocsCount ?? 0} damaged / write-off docs
          </div>
        </div>
      </div>

      {/* ── Navigation Tabs ────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#164e48] pb-2 no-print">
        {(
          [
            ['overview', 'Overview & Compliance', ShieldCheck],
            ['exceptions', `Exceptions & Risk (${filteredExceptions.length})`, AlertTriangle],
            ['security', `Security & Privileges (${securityEvents.length})`, Lock],
            ['users', `User Activity Matrix (${filteredUsers.length})`, Users],
            ['ledger', `Full Audit Ledger (${filteredEvents.length})`, FileText],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer transition ${
              activeTab === id
                ? 'bg-emerald-600 text-white shadow'
                : 'bg-[#082622] hover:bg-[#0d3b35] text-teal-200 border border-[#164e48]'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* ── Body ───────────────────────────────────────────────────────────── */}
      {reportQuery.isLoading ? (
        <div className="content-panel p-12 text-center text-sm text-teal-200">
          Compiling live audit logs, void exposures, cash drawer discrepancies &amp; privilege changes...
        </div>
      ) : !dataset ? (
        <div className="content-panel p-12 text-center text-sm text-rose-300">
          Unable to load audit report data. Please click Refresh.
        </div>
      ) : (
        <>
          {/* ══════════════ TAB 1: OVERVIEW & COMPLIANCE ══════════════ */}
          {activeTab === 'overview' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="content-panel p-4 lg:col-span-2">
                  <div className="mb-3">
                    <h3 className="text-sm font-bold text-white">Daily Audit Event Velocity by Severity</h3>
                    <p className="text-[11px] text-[#8fa89e]">Stacked volume of Info, Warning, and Critical audit events</p>
                  </div>
                  <div className="h-72 w-full">
                    {dataset.dailyTrend.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-xs text-[#8fa89e]">
                        No audit activity in selected period.
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={dataset.dailyTrend}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#164e48" />
                          <XAxis dataKey="label" stroke="#8fa89e" tick={{ fontSize: 11 }} />
                          <YAxis stroke="#8fa89e" tick={{ fontSize: 11 }} />
                          <Tooltip
                            contentStyle={{ backgroundColor: '#041917', borderColor: '#164e48', borderRadius: 8, fontSize: 12 }}
                          />
                          <Legend wrapperStyle={{ fontSize: 12 }} />
                          <Bar dataKey="info" name="Info" stackId="a" fill="#10b981" />
                          <Bar dataKey="warning" name="Warning" stackId="a" fill="#f59e0b" />
                          <Bar dataKey="critical" name="Critical" stackId="a" fill="#f43f5e" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </div>

                <div className="content-panel p-4 flex flex-col">
                  <h3 className="text-sm font-bold text-white">Event Type Distribution</h3>
                  <p className="text-[11px] text-[#8fa89e] mb-2">Most frequent operational &amp; security events</p>
                  <div className="h-52 w-full">
                    {dataset.eventTypeBreakdown.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-xs text-[#8fa89e]">
                        No event categories recorded.
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <RechartsPieChart>
                          <Pie
                            data={dataset.eventTypeBreakdown.slice(0, 6)}
                            dataKey="count"
                            nameKey="label"
                            cx="50%"
                            cy="50%"
                            innerRadius={48}
                            outerRadius={78}
                            paddingAngle={3}
                          >
                            {dataset.eventTypeBreakdown.slice(0, 6).map((entry, idx) => (
                              <Cell key={entry.key} fill={EVENT_COLORS[idx % EVENT_COLORS.length]} />
                            ))}
                          </Pie>
                          <Tooltip
                            contentStyle={{ backgroundColor: '#041917', borderColor: '#164e48', borderRadius: 8, fontSize: 12 }}
                          />
                        </RechartsPieChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                  <div className="space-y-1.5 mt-2">
                    {dataset.eventTypeBreakdown.slice(0, 6).map((item, idx) => (
                      <div key={item.key} className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-2 text-teal-100">
                          <span
                            className="w-2.5 h-2.5 rounded-full inline-block"
                            style={{ backgroundColor: EVENT_COLORS[idx % EVENT_COLORS.length] }}
                          />
                          {item.label}
                        </span>
                        <span className="font-mono text-white">
                          {item.count} <span className="text-[#8fa89e]">({fmtPct(item.sharePct)})</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="content-panel p-4">
                  <div className="flex items-center justify-between mb-3">
                    <div>
                      <h3 className="text-sm font-bold text-white">Recent Financial &amp; Operational Exceptions</h3>
                      <p className="text-[11px] text-[#8fa89e]">Voids, cash variances, shrinkage &amp; security overrides</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('exceptions')}
                      className="text-xs font-semibold text-amber-300 hover:text-amber-200 cursor-pointer"
                    >
                      View all →
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                          <th className="py-2 pr-2">Category</th>
                          <th className="py-2 px-2">Reference</th>
                          <th className="py-2 px-2">Actor</th>
                          <th className="py-2 pl-2 text-right">Impact</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dataset.exceptions.slice(0, 6).map((ex) => (
                          <tr key={ex.id} className="border-b border-[#164e48]/40">
                            <td className="py-2 pr-2 font-semibold text-white">{ex.category}</td>
                            <td className="py-2 px-2 font-mono text-teal-200">{ex.reference}</td>
                            <td className="py-2 px-2 text-[#8fa89e]">{ex.actor}</td>
                            <td className="py-2 pl-2 text-right font-mono text-rose-300 font-bold">
                              {ex.financialImpact !== 0 ? fmtRs(ex.financialImpact) : 'Security'}
                            </td>
                          </tr>
                        ))}
                        {dataset.exceptions.length === 0 && (
                          <tr>
                            <td colSpan={4} className="py-6 text-center text-emerald-300">
                              Zero exceptions or discrepancies flagged in this window!
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="content-panel p-4">
                  <div className="flex items-center justify-between mb-3">
                    <div>
                      <h3 className="text-sm font-bold text-white">User Activity Summary</h3>
                      <p className="text-[11px] text-[#8fa89e]">Most active operators across POS, Finance &amp; Admin</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('users')}
                      className="text-xs font-semibold text-emerald-300 hover:text-emerald-200 cursor-pointer"
                    >
                      View all →
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                          <th className="py-2 pr-2">Operator</th>
                          <th className="py-2 px-2 text-right">Events</th>
                          <th className="py-2 px-2 text-right">Warnings</th>
                          <th className="py-2 pl-2 text-right">Critical</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dataset.userActivity.slice(0, 6).map((u) => (
                          <tr key={u.userKey} className="border-b border-[#164e48]/40">
                            <td className="py-2 pr-2">
                              <div className="font-semibold text-white">{u.userName}</div>
                              <div className="text-[10px] text-[#8fa89e]">{u.userEmail}</div>
                            </td>
                            <td className="py-2 px-2 text-right font-mono text-teal-200">{u.totalEvents}</td>
                            <td className="py-2 px-2 text-right font-mono text-amber-300">{u.warningEvents}</td>
                            <td className="py-2 pl-2 text-right font-mono text-rose-300 font-bold">{u.criticalEvents}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ══════════════ TAB 2: EXCEPTIONS & RISK ══════════════ */}
          {activeTab === 'exceptions' && (
            <div className="content-panel p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-white">Compliance Exceptions &amp; Financial Risk Register ({filteredExceptions.length})</h3>
                  <p className="text-[11px] text-[#8fa89e]">Consolidated voided bills, drawer over/short variances, damaged write-offs &amp; permission overrides</p>
                </div>
                <Link
                  to="/admin/audit-trail"
                  className="inline-flex items-center gap-1 text-xs font-bold text-emerald-300 hover:text-emerald-200"
                >
                  Open Live Security Audit Trail <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                      <th className="py-2.5 px-2">Date</th>
                      <th className="py-2.5 px-2">Category</th>
                      <th className="py-2.5 px-2">Reference #</th>
                      <th className="py-2.5 px-2">Operator / Branch</th>
                      <th className="py-2.5 px-2">Description</th>
                      <th className="py-2.5 px-2 text-right">Financial Impact</th>
                      <th className="py-2.5 px-2 text-center">Severity</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredExceptions.map((ex) => (
                      <tr key={ex.id} className="border-b border-[#164e48]/40">
                        <td className="py-2 px-2 font-mono text-teal-200 whitespace-nowrap">{ex.date}</td>
                        <td className="py-2 px-2 font-semibold text-white whitespace-nowrap">{ex.category}</td>
                        <td className="py-2 px-2 font-mono text-cyan-200 whitespace-nowrap">{ex.reference}</td>
                        <td className="py-2 px-2">
                          <div className="text-white">{ex.actor}</div>
                          <div className="text-[10px] text-[#8fa89e]">{ex.branchName}</div>
                        </td>
                        <td className="py-2 px-2 text-teal-100">{ex.description}</td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-rose-300">
                          {ex.financialImpact !== 0 ? fmtRs(ex.financialImpact) : '—'}
                        </td>
                        <td className="py-2 px-2 text-center">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              ex.severity === 'critical'
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-amber-500/20 text-amber-300'
                            }`}
                          >
                            {ex.severity}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {filteredExceptions.length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-10 text-center text-emerald-300">
                          No compliance exceptions detected in the selected period.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ══════════════ TAB 3: SECURITY & PRIVILEGES ══════════════ */}
          {activeTab === 'security' && (
            <div className="content-panel p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-white">Authentication Sessions &amp; Privilege Changes ({securityEvents.length})</h3>
                  <p className="text-[11px] text-[#8fa89e]">User sign-ins, session closures &amp; role privilege matrix modifications</p>
                </div>
                <Link
                  to="/admin/security"
                  className="inline-flex items-center gap-1 text-xs font-bold text-cyan-300 hover:text-cyan-200"
                >
                  Open User Privilege Matrix <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                      <th className="py-2.5 px-2">Timestamp</th>
                      <th className="py-2.5 px-2">User</th>
                      <th className="py-2.5 px-2">Event</th>
                      <th className="py-2.5 px-2">Branch / Target</th>
                      <th className="py-2.5 px-2">Detail</th>
                      <th className="py-2.5 px-2 text-center">Severity</th>
                    </tr>
                  </thead>
                  <tbody>
                    {securityEvents.map((ev) => (
                      <tr
                        key={ev.id}
                        onClick={() => setSelectedEvent(ev)}
                        className="border-b border-[#164e48]/40 hover:bg-[#0d3b35]/50 cursor-pointer"
                      >
                        <td className="py-2 px-2 font-mono text-teal-200 whitespace-nowrap">
                          {ev.created_at.slice(0, 16).replace('T', ' ')}
                        </td>
                        <td className="py-2 px-2">
                          <div className="font-semibold text-white">{ev.user_name || ev.user_email || 'User'}</div>
                          <div className="text-[10px] text-[#8fa89e]">{ev.user_email || '—'}</div>
                        </td>
                        <td className="py-2 px-2 text-cyan-200">{ev.event_type.replaceAll('_', ' ')}</td>
                        <td className="py-2 px-2 text-[#8fa89e]">{ev.branch_name || ev.target_table || 'Global'}</td>
                        <td className="py-2 px-2 text-white">{getEventSummary(ev)}</td>
                        <td className="py-2 px-2 text-center">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              ev.severity === 'critical'
                                ? 'bg-rose-500/20 text-rose-300'
                                : ev.severity === 'warning'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-emerald-500/20 text-emerald-300'
                            }`}
                          >
                            {ev.severity}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {securityEvents.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-[#8fa89e]">
                          No authentication or privilege change events recorded in this period.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ══════════════ TAB 4: USER ACTIVITY MATRIX ══════════════ */}
          {activeTab === 'users' && (
            <div className="content-panel p-4">
              <div className="mb-3">
                <h3 className="text-sm font-bold text-white">Operator Audit Activity Matrix ({filteredUsers.length})</h3>
                <p className="text-[11px] text-[#8fa89e]">Per-user breakdown of audited system actions, logins &amp; high-risk overrides</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                      <th className="py-2.5 px-2">User Name</th>
                      <th className="py-2.5 px-2">Email</th>
                      <th className="py-2.5 px-2 text-right">Total Events</th>
                      <th className="py-2.5 px-2 text-right">Critical</th>
                      <th className="py-2.5 px-2 text-right">Warnings</th>
                      <th className="py-2.5 px-2 text-right">Logins</th>
                      <th className="py-2.5 px-2 text-right">Privilege Changes</th>
                      <th className="py-2.5 px-2 text-right">Last Activity</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredUsers.map((u) => (
                      <tr key={u.userKey} className="border-b border-[#164e48]/40">
                        <td className="py-2 px-2 font-semibold text-white">{u.userName}</td>
                        <td className="py-2 px-2 text-[#8fa89e]">{u.userEmail}</td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-teal-200">{u.totalEvents}</td>
                        <td className="py-2 px-2 text-right font-mono text-rose-300 font-bold">{u.criticalEvents}</td>
                        <td className="py-2 px-2 text-right font-mono text-amber-300">{u.warningEvents}</td>
                        <td className="py-2 px-2 text-right font-mono text-cyan-300">{u.loginCount}</td>
                        <td className="py-2 px-2 text-right font-mono text-violet-300">{u.privilegeChanges}</td>
                        <td className="py-2 px-2 text-right font-mono text-[#8fa89e]">
                          {u.lastActivityAt.slice(0, 16).replace('T', ' ')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ══════════════ TAB 5: FULL AUDIT LEDGER ══════════════ */}
          {activeTab === 'ledger' && (
            <div className="content-panel p-4">
              <div className="mb-3">
                <h3 className="text-sm font-bold text-white">Complete Audit Ledger (Click any row to inspect payload diff)</h3>
                <p className="text-[11px] text-[#8fa89e]">Chronological tamper-evident log of system operations</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                      <th className="py-2.5 px-2">Timestamp</th>
                      <th className="py-2.5 px-2">Operator</th>
                      <th className="py-2.5 px-2">Event Type</th>
                      <th className="py-2.5 px-2">Target Table</th>
                      <th className="py-2.5 px-2">Summary</th>
                      <th className="py-2.5 px-2 text-center">Severity</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredEvents.slice(0, 200).map((ev) => (
                      <tr
                        key={ev.id}
                        onClick={() => setSelectedEvent(ev)}
                        className="border-b border-[#164e48]/40 hover:bg-[#0d3b35]/50 cursor-pointer"
                      >
                        <td className="py-2 px-2 font-mono text-teal-200 whitespace-nowrap">
                          {ev.created_at.slice(0, 16).replace('T', ' ')}
                        </td>
                        <td className="py-2 px-2">
                          <div className="font-semibold text-white">{ev.user_name || ev.user_email || 'System'}</div>
                        </td>
                        <td className="py-2 px-2 text-cyan-200 whitespace-nowrap">{ev.event_type.replaceAll('_', ' ')}</td>
                        <td className="py-2 px-2 font-mono text-[#8fa89e]">{ev.target_table || '—'}</td>
                        <td className="py-2 px-2 text-white">{getEventSummary(ev)}</td>
                        <td className="py-2 px-2 text-center">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              ev.severity === 'critical' || ev.severity === 'high'
                                ? 'bg-rose-500/20 text-rose-300'
                                : ev.severity === 'warning' || ev.severity === 'medium'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-emerald-500/20 text-emerald-300'
                            }`}
                          >
                            {ev.severity}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {filteredEvents.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-[#8fa89e]">
                          No audit log entries match your current filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* ── Slide-Over Audit Payload Inspector Drawer ──────────────────────── */}
      {selectedEvent && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex justify-end no-print">
          <div className="w-full max-w-xl bg-[#071d1a] border-l border-[#164e48] h-full overflow-y-auto p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between border-b border-[#164e48] pb-4">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-emerald-400 font-bold">
                  Audit Payload Inspector · {selectedEvent.severity.toUpperCase()}
                </div>
                <h2 className="text-lg font-black text-white mt-0.5">{getEventSummary(selectedEvent)}</h2>
                <p className="text-xs text-[#8fa89e] mt-1">
                  {selectedEvent.created_at} · {selectedEvent.user_name || selectedEvent.user_email || 'System'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                className="p-2 rounded-lg bg-[#041917] hover:bg-[#0d3b35] text-teal-200 cursor-pointer"
                aria-label="Close audit drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3">
                <div className="text-[10px] uppercase text-[#8fa89e]">Event Type</div>
                <div className="font-bold text-cyan-300 mt-1">{selectedEvent.event_type}</div>
              </div>
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3">
                <div className="text-[10px] uppercase text-[#8fa89e]">Target Table / ID</div>
                <div className="font-mono text-white mt-1 truncate">
                  {selectedEvent.target_table || '—'} / {selectedEvent.target_id || '—'}
                </div>
              </div>
            </div>

            {selectedEvent.new_values && (
              <div>
                <div className="text-[10px] uppercase font-bold text-teal-300 mb-1">New Values / Payload</div>
                <pre className="bg-[#041917] border border-[#164e48] rounded-xl p-3 text-[11px] text-emerald-200 overflow-x-auto">
                  {JSON.stringify(selectedEvent.new_values, null, 2)}
                </pre>
              </div>
            )}

            {selectedEvent.old_values && (
              <div>
                <div className="text-[10px] uppercase font-bold text-amber-300 mb-1">Previous Values</div>
                <pre className="bg-[#041917] border border-[#164e48] rounded-xl p-3 text-[11px] text-amber-200 overflow-x-auto">
                  {JSON.stringify(selectedEvent.old_values, null, 2)}
                </pre>
              </div>
            )}

            {selectedEvent.metadata && (
              <div>
                <div className="text-[10px] uppercase font-bold text-[#8fa89e] mb-1">Metadata</div>
                <pre className="bg-[#041917] border border-[#164e48] rounded-xl p-3 text-[11px] text-[#9abfad] overflow-x-auto">
                  {JSON.stringify(selectedEvent.metadata, null, 2)}
                </pre>
              </div>
            )}

            <div className="flex justify-end pt-2 border-t border-[#164e48]">
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                className="px-4 py-2 rounded-lg bg-[#082622] hover:bg-[#0d3b35] border border-[#164e48] text-xs font-semibold text-white cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
