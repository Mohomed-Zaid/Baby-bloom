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
  UserCheck,
  Calendar,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  RefreshCw,
  Search,
  Award,
  Wallet,
  Clock,
  AlertTriangle,
  Percent,
  Layers,
  Activity,
  ArrowUpDown,
  X,
  ExternalLink,
  TrendingUp,
} from 'lucide-react'
import {
  fetchStaffReportData,
  type StaffPerformanceRow,
  type StaffRoleFilter,
} from '../services/staffReportsService'
import { fetchBranchesLookup } from '../services/orderService'
import { colomboNow } from '../lib/dates'

type StaffTab = 'overview' | 'scorecard' | 'shifts' | 'commission' | 'activity'
type DatePreset = 'today' | 'week' | 'month' | 'last_month' | 'quarter' | 'year'

const fmtAmount = (val: number) =>
  Number(val || 0).toLocaleString('en-LK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })

const fmtRs = (val: number) => `Rs. ${fmtAmount(val)}`

const fmtPct = (val: number) => `${Number(val || 0).toFixed(1)}%`

const fmtQty = (val: number) =>
  Number(val || 0).toLocaleString('en-LK', {
    maximumFractionDigits: 2,
  })

const DEPT_COLORS = ['#10b981', '#06b6d4', '#8b5cf6', '#f59e0b', '#3b82f6']

function tooltipRsFormatter(value: unknown): string {
  return fmtRs(Number(value || 0))
}

export const StaffReportsPage: React.FC = () => {
  const now = colomboNow()
  const todayStr = now.format('YYYY-MM-DD')
  const monthStartStr = now.startOf('month').format('YYYY-MM-DD')

  const [dateFrom, setDateFrom] = useState<string>(monthStartStr)
  const [dateTo, setDateTo] = useState<string>(todayStr)
  const [activePreset, setActivePreset] = useState<DatePreset | null>('month')
  const [branchFilter, setBranchFilter] = useState<string>('all')
  const [roleFilter, setRoleFilter] = useState<StaffRoleFilter>('all')
  const [searchTerm, setSearchTerm] = useState<string>('')
  const [activeTab, setActiveTab] = useState<StaffTab>('overview')
  const [selectedStaff, setSelectedStaff] = useState<StaffPerformanceRow | null>(null)
  const [staffSort, setStaffSort] = useState<{
    key: 'periodSalesTotal' | 'periodBills' | 'estimatedCommission' | 'totalCashVariance'
    dir: 'asc' | 'desc'
  }>({ key: 'periodSalesTotal', dir: 'desc' })

  const { data: branches = [] } = useQuery({
    queryKey: ['staff-reports-branches'],
    queryFn: fetchBranchesLookup,
  })

  const selectedBranchName = useMemo(() => {
    if (branchFilter === 'all') return 'All Branches (Consolidated)'
    const found = (branches as Array<{ id: string; name: string }>).find((b) => b.id === branchFilter)
    return found?.name || branchFilter
  }, [branchFilter, branches])

  const reportQuery = useQuery({
    queryKey: ['staff-reports-dataset', dateFrom, dateTo, branchFilter, roleFilter],
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: () =>
      fetchStaffReportData({
        dateFrom,
        dateTo,
        branchId: branchFilter,
        roleFilter,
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

  const filteredStaff = useMemo(() => {
    const list = dataset?.staffRows ?? []
    const matched = q
      ? list.filter(
          (s) =>
            s.fullName.toLowerCase().includes(q) ||
            s.staffCode.toLowerCase().includes(q) ||
            s.designation.toLowerCase().includes(q) ||
            s.departmentName.toLowerCase().includes(q) ||
            s.branchName.toLowerCase().includes(q)
        )
      : list

    return [...matched].sort((a, b) => {
      const mult = staffSort.dir === 'asc' ? 1 : -1
      return (a[staffSort.key] - b[staffSort.key]) * mult
    })
  }, [dataset?.staffRows, q, staffSort])

  const filteredShifts = useMemo(() => {
    const list = dataset?.shiftRows ?? []
    if (!q) return list
    return list.filter(
      (sh) =>
        sh.cashierName.toLowerCase().includes(q) ||
        sh.terminalName.toLowerCase().includes(q) ||
        sh.branchName.toLowerCase().includes(q) ||
        sh.status.toLowerCase().includes(q)
    )
  }, [dataset?.shiftRows, q])

  const filteredActivity = useMemo(() => {
    const list = dataset?.recentActivity ?? []
    if (!q) return list
    return list.filter(
      (a) =>
        (a.user_name || '').toLowerCase().includes(q) ||
        (a.user_email || '').toLowerCase().includes(q) ||
        (a.event_type || '').toLowerCase().includes(q) ||
        (a.target_table || '').toLowerCase().includes(q)
    )
  }, [dataset?.recentActivity, q])

  const kpis = dataset?.kpis

  const scorecardTotals = useMemo(() => {
    return filteredStaff.reduce(
      (acc, s) => ({
        bills: acc.bills + s.periodBills,
        units: acc.units + s.periodUnits,
        sales: acc.sales + s.periodSalesTotal,
        discounts: acc.discounts + s.periodDiscounts,
        commission: acc.commission + s.estimatedCommission,
        voids: acc.voids + s.voidCount,
        shifts: acc.shifts + s.shiftCount,
        variance: acc.variance + s.totalCashVariance,
      }),
      { bills: 0, units: 0, sales: 0, discounts: 0, commission: 0, voids: 0, shifts: 0, variance: 0 }
    )
  }, [filteredStaff])

  // ── Exports ─────────────────────────────────────────────────────────────────
  const handleExportExcel = () => {
    if (!dataset) return
    const wb = XLSX.utils.book_new()

    const summaryRows = [
      { Metric: 'Report Period', Value: `${dateFrom} to ${dateTo}` },
      { Metric: 'Branch Scope', Value: selectedBranchName },
      { Metric: 'Total Workforce', Value: dataset.kpis.totalStaff },
      { Metric: 'Active Staff', Value: dataset.kpis.activeStaff },
      { Metric: 'Billing Staff Count', Value: dataset.kpis.billingStaffCount },
      { Metric: 'Total Staff Sales', Value: dataset.kpis.totalStaffSales },
      { Metric: 'Total Discounts Granted', Value: dataset.kpis.totalDiscountsGranted },
      { Metric: 'Estimated Commission Pool', Value: Number(dataset.kpis.totalEstimatedCommission.toFixed(2)) },
      { Metric: 'Voided Bills Count', Value: dataset.kpis.totalVoidedBills },
      { Metric: 'POS Shifts Operated', Value: dataset.kpis.totalShiftsOperated },
      { Metric: 'Open Shifts', Value: dataset.kpis.openShiftsCount },
      { Metric: 'Net Shift Cash Variance', Value: dataset.kpis.netCashVariance },
      { Metric: 'Staff Audit Events', Value: dataset.kpis.totalStaffAuditEvents },
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Summary')

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        filteredStaff.map((s) => ({
          Code: s.staffCode,
          StaffName: s.fullName,
          Designation: s.designation,
          Department: s.departmentName,
          Branch: s.branchName,
          Bills: s.periodBills,
          UnitsSold: s.periodUnits,
          SalesTotal: s.periodSalesTotal,
          AvgBill: Number(s.avgBillValue.toFixed(2)),
          Discounts: s.periodDiscounts,
          CommissionRatePct: s.commissionRate,
          EstCommission: Number(s.estimatedCommission.toFixed(2)),
          Voids: s.voidCount,
          Shifts: s.shiftCount,
          CashVariance: s.totalCashVariance,
          AuditEvents: s.auditEventCount,
        }))
      ),
      'Staff Scorecard'
    )

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        dataset.departmentBreakdown.map((d) => ({
          Department: d.name,
          Headcount: d.headcount,
          Active: d.activeCount,
          Bills: d.totalBills,
          SalesTotal: d.totalSales,
          EstCommission: Number(d.totalCommission.toFixed(2)),
          Discounts: d.totalDiscounts,
          Shifts: d.shiftCount,
        }))
      ),
      'Departments'
    )

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        filteredShifts.map((sh) => ({
          Date: sh.openedDate,
          Terminal: sh.terminalName,
          Branch: sh.branchName,
          Cashier: sh.cashierName,
          OpeningFloat: sh.openingFloat,
          CashSales: sh.cashSales,
          CardSales: sh.cardSales,
          ExpectedCash: sh.expectedCash,
          CountedCash: sh.countedCash,
          Variance: sh.variance,
          Status: sh.status,
        }))
      ),
      'POS Shifts'
    )

    XLSX.writeFile(wb, `baby-bloom-staff-report_${dateFrom}_to_${dateTo}.xlsx`)
  }

  const handleExportCsv = () => {
    if (!dataset) return
    let headers: string[]
    let rows: string[][]

    if (activeTab === 'shifts') {
      headers = ['Date', 'Terminal', 'Branch', 'Cashier', 'Float', 'Cash Sales', 'Card Sales', 'Expected Cash', 'Counted Cash', 'Variance', 'Status']
      rows = filteredShifts.map((sh) => [
        sh.openedDate,
        `"${sh.terminalName.replace(/"/g, '""')}"`,
        `"${sh.branchName.replace(/"/g, '""')}"`,
        `"${sh.cashierName.replace(/"/g, '""')}"`,
        sh.openingFloat.toFixed(2),
        sh.cashSales.toFixed(2),
        sh.cardSales.toFixed(2),
        sh.expectedCash.toFixed(2),
        sh.countedCash.toFixed(2),
        sh.variance.toFixed(2),
        sh.status,
      ])
    } else {
      headers = ['Code', 'Staff Name', 'Designation', 'Department', 'Branch', 'Bills', 'Sales Total', 'Discounts', 'Comm %', 'Est Commission', 'Voids', 'Shifts', 'Cash Variance']
      rows = filteredStaff.map((s) => [
        `"${s.staffCode}"`,
        `"${s.fullName.replace(/"/g, '""')}"`,
        `"${s.designation.replace(/"/g, '""')}"`,
        `"${s.departmentName.replace(/"/g, '""')}"`,
        `"${s.branchName.replace(/"/g, '""')}"`,
        String(s.periodBills),
        s.periodSalesTotal.toFixed(2),
        s.periodDiscounts.toFixed(2),
        s.commissionRate.toFixed(2),
        s.estimatedCommission.toFixed(2),
        String(s.voidCount),
        String(s.shiftCount),
        s.totalCashVariance.toFixed(2),
      ])
    }

    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `staff-report-${activeTab}_${dateFrom}_to_${dateTo}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleExportPdf = () => {
    if (!dataset) return
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
    doc.setFontSize(15)
    doc.text('Baby Bloom — Staff Reports & Workforce Analytics', 14, 14)
    doc.setFontSize(9)
    doc.setTextColor(90, 90, 90)
    doc.text(
      `Period: ${dateFrom} to ${dateTo}   |   Branch: ${selectedBranchName}   |   Generated: ${colomboNow().format('YYYY-MM-DD HH:mm')}`,
      14,
      20
    )

    autoTable(doc, {
      startY: 25,
      head: [['Active / Total Staff', 'Total Staff Sales', 'Discounts', 'Est. Commission', 'Voided Bills', 'POS Shifts', 'Net Cash Variance', 'Audit Events']],
      body: [
        [
          `${dataset.kpis.activeStaff} / ${dataset.kpis.totalStaff}`,
          fmtRs(dataset.kpis.totalStaffSales),
          fmtRs(dataset.kpis.totalDiscountsGranted),
          fmtRs(dataset.kpis.totalEstimatedCommission),
          String(dataset.kpis.totalVoidedBills),
          String(dataset.kpis.totalShiftsOperated),
          fmtRs(dataset.kpis.netCashVariance),
          String(dataset.kpis.totalStaffAuditEvents),
        ],
      ],
      theme: 'grid',
      styles: { fontSize: 8 },
      headStyles: { fillColor: [6, 95, 70] },
    })

    const lastY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 45

    if (activeTab === 'shifts') {
      autoTable(doc, {
        startY: lastY + 6,
        head: [['Date', 'Terminal', 'Cashier', 'Float', 'Cash Sales', 'Card Sales', 'Expected Cash', 'Counted Cash', 'Variance', 'Status']],
        body: filteredShifts.slice(0, 60).map((sh) => [
          sh.openedDate,
          sh.terminalName,
          sh.cashierName,
          fmtRs(sh.openingFloat),
          fmtRs(sh.cashSales),
          fmtRs(sh.cardSales),
          fmtRs(sh.expectedCash),
          fmtRs(sh.countedCash),
          fmtRs(sh.variance),
          sh.status.toUpperCase(),
        ]),
        styles: { fontSize: 7.5 },
        headStyles: { fillColor: [15, 118, 110] },
      })
    } else {
      autoTable(doc, {
        startY: lastY + 6,
        head: [['Code', 'Staff Name', 'Designation', 'Department', 'Bills', 'Sales Total', 'Discounts', 'Comm %', 'Est Comm.', 'Shifts', 'Variance']],
        body: filteredStaff.slice(0, 60).map((s) => [
          s.staffCode,
          s.fullName,
          s.designation,
          s.departmentName,
          String(s.periodBills),
          fmtRs(s.periodSalesTotal),
          fmtRs(s.periodDiscounts),
          fmtPct(s.commissionRate),
          fmtRs(s.estimatedCommission),
          String(s.shiftCount),
          fmtRs(s.totalCashVariance),
        ]),
        styles: { fontSize: 7.5 },
        headStyles: { fillColor: [15, 118, 110] },
      })
    }

    doc.save(`baby-bloom-staff-report_${dateFrom}_to_${dateTo}.pdf`)
  }

  const toggleSort = (
    key: 'periodSalesTotal' | 'periodBills' | 'estimatedCommission' | 'totalCashVariance'
  ) => {
    setStaffSort((prev) =>
      prev.key === key ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: 'desc' }
    )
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
            <span aria-current="page">Staff Reports</span>
          </nav>
          <h1 className="flex items-center gap-2.5">
            <UserCheck className="w-7 h-7 text-emerald-400" />
            Staff Reports &amp; Workforce Analytics
          </h1>
          <p>
            Cashier &amp; rep sales productivity, commission estimation, POS shift cash variance, discount &amp; void accountability.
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
        <h2 className="text-xl font-bold text-black">Baby Bloom — Staff Reports &amp; Workforce Performance</h2>
        <p className="text-xs text-gray-700">
          Period: {dateFrom} to {dateTo} · Branch: {selectedBranchName} · Generated: {colomboNow().format('YYYY-MM-DD HH:mm')}
        </p>
      </div>

      {/* ── Filter Bar ─────────────────────────────────────────────────────── */}
      <div className="content-panel p-4 space-y-3 no-print">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#164e48]/70">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] uppercase tracking-wider font-bold text-teal-300/80 mr-1 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5" /> Period:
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
            {selectedBranchName} · <strong className="text-white">{kpis?.activeStaff ?? 0}</strong> active staff · {dateFrom} → {dateTo}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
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
            <label className="block text-[10px] uppercase font-bold text-[#8fa89e] mb-1">Role Group</label>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as StaffRoleFilter)}
              className="w-full bg-[#041917] border border-[#164e48] rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-teal-400"
            >
              <option value="all">All Staff Roles</option>
              <option value="management">Management / Admin</option>
              <option value="cashier">Cashiers</option>
              <option value="sales_rep">Sales Representatives</option>
              <option value="inactive">Inactive / Archived</option>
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
                placeholder="Name, code, role, terminal..."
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
            <span>Workforce</span>
            <UserCheck className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-lg font-black text-white mt-1 font-mono">
            {kpis?.activeStaff ?? 0} <span className="text-xs font-semibold text-[#8fa89e]">/ {kpis?.totalStaff ?? 0}</span>
          </div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Billing Staff: <strong className="text-teal-200">{kpis?.billingStaffCount ?? 0}</strong>
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-cyan-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Attributed Sales</span>
            <TrendingUp className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-lg font-black text-white mt-1 font-mono">{fmtRs(kpis?.totalStaffSales ?? 0)}</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Audit Logs: <strong className="text-cyan-300">{kpis?.totalStaffAuditEvents ?? 0}</strong> actions
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-teal-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Est. Commissions</span>
            <Award className="w-4 h-4 text-teal-400" />
          </div>
          <div className="text-lg font-black text-emerald-300 mt-1 font-mono">{fmtRs(kpis?.totalEstimatedCommission ?? 0)}</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Based on staff % rates
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-violet-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>POS Shifts</span>
            <Clock className="w-4 h-4 text-violet-400" />
          </div>
          <div className="text-lg font-black text-violet-300 mt-1 font-mono">{kpis?.totalShiftsOperated ?? 0} shifts</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Currently Open: <strong className="text-white">{kpis?.openShiftsCount ?? 0}</strong>
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-amber-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Shift Cash Variance</span>
            <Wallet className="w-4 h-4 text-amber-400" />
          </div>
          <div
            className={`text-lg font-black mt-1 font-mono ${
              (kpis?.netCashVariance ?? 0) < 0
                ? 'text-rose-300'
                : (kpis?.netCashVariance ?? 0) > 0
                ? 'text-amber-300'
                : 'text-emerald-300'
            }`}
          >
            {fmtRs(kpis?.netCashVariance ?? 0)}
          </div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Abs Diff: {fmtRs(kpis?.absoluteCashVariance ?? 0)}
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-rose-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Discounts &amp; Voids</span>
            <AlertTriangle className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-lg font-black text-amber-300 mt-1 font-mono">{fmtRs(kpis?.totalDiscountsGranted ?? 0)}</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Voided Bills: <strong className="text-rose-300">{kpis?.totalVoidedBills ?? 0}</strong>
          </div>
        </div>
      </div>

      {/* ── Navigation Tabs ────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#164e48] pb-2 no-print">
        {(
          [
            ['overview', 'Overview & Departments', UserCheck],
            ['scorecard', `Staff Scorecard (${filteredStaff.length})`, Award],
            ['shifts', `POS Shifts (${filteredShifts.length})`, Clock],
            ['commission', 'Commission & Discounts', Percent],
            ['activity', `Activity Log (${filteredActivity.length})`, Activity],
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
          Loading live staff performance, commission calculations, POS shifts &amp; audit events...
        </div>
      ) : !dataset ? (
        <div className="content-panel p-12 text-center text-sm text-rose-300">
          Unable to load staff report data. Please click Refresh.
        </div>
      ) : (
        <>
          {/* ══════════════ TAB 1: OVERVIEW & DEPARTMENTS ══════════════ */}
          {activeTab === 'overview' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="content-panel p-4 lg:col-span-2">
                  <div className="mb-3">
                    <h3 className="text-sm font-bold text-white">Staff Sales &amp; Commission Leaderboard</h3>
                    <p className="text-[11px] text-[#8fa89e]">Top performing employees by billed revenue</p>
                  </div>
                  <div className="h-72 w-full">
                    {dataset.staffRows.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-xs text-[#8fa89e]">
                        No staff sales activity found for this period.
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={dataset.staffRows.slice(0, 8)}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#164e48" />
                          <XAxis dataKey="fullName" stroke="#8fa89e" tick={{ fontSize: 10 }} />
                          <YAxis stroke="#8fa89e" tick={{ fontSize: 11 }} />
                          <Tooltip
                            contentStyle={{ backgroundColor: '#041917', borderColor: '#164e48', borderRadius: 8, fontSize: 12 }}
                            formatter={tooltipRsFormatter}
                          />
                          <Legend wrapperStyle={{ fontSize: 12 }} />
                          <Bar dataKey="periodSalesTotal" name="Gross Sales (Rs.)" fill="#10b981" radius={[4, 4, 0, 0]} />
                          <Bar dataKey="estimatedCommission" name="Est. Commission (Rs.)" fill="#06b6d4" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </div>

                <div className="content-panel p-4 flex flex-col">
                  <h3 className="text-sm font-bold text-white">Department Contribution</h3>
                  <p className="text-[11px] text-[#8fa89e] mb-2">Sales share across store departments</p>
                  <div className="h-52 w-full">
                    {dataset.departmentBreakdown.every((d) => d.totalSales === 0) ? (
                      <div className="h-full flex items-center justify-center text-xs text-[#8fa89e]">
                        No billed revenue by department in period.
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <RechartsPieChart>
                          <Pie
                            data={dataset.departmentBreakdown.filter((d) => d.totalSales > 0)}
                            dataKey="totalSales"
                            nameKey="name"
                            cx="50%"
                            cy="50%"
                            innerRadius={48}
                            outerRadius={78}
                            paddingAngle={3}
                          >
                            {dataset.departmentBreakdown.map((entry, idx) => (
                              <Cell key={entry.name} fill={DEPT_COLORS[idx % DEPT_COLORS.length]} />
                            ))}
                          </Pie>
                          <Tooltip
                            contentStyle={{ backgroundColor: '#041917', borderColor: '#164e48', borderRadius: 8, fontSize: 12 }}
                            formatter={tooltipRsFormatter}
                          />
                        </RechartsPieChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                  <div className="space-y-1.5 mt-2">
                    {dataset.departmentBreakdown.map((d, idx) => (
                      <div key={d.name} className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-2 text-teal-100">
                          <span
                            className="w-2.5 h-2.5 rounded-full inline-block"
                            style={{ backgroundColor: DEPT_COLORS[idx % DEPT_COLORS.length] }}
                          />
                          {d.name} ({d.headcount})
                        </span>
                        <span className="font-mono text-white">
                          {fmtRs(d.totalSales)} <span className="text-[#8fa89e]">({fmtPct(d.sharePct)})</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="content-panel p-4">
                <div className="flex items-center gap-2 mb-3">
                  <Layers className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-sm font-bold text-white">Department Productivity Breakdown</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                        <th className="py-2 px-2">Department</th>
                        <th className="py-2 px-2 text-right">Headcount</th>
                        <th className="py-2 px-2 text-right">Bills</th>
                        <th className="py-2 px-2 text-right">Shifts</th>
                        <th className="py-2 px-2 text-right">Sales Total</th>
                        <th className="py-2 px-2 text-right">Discounts</th>
                        <th className="py-2 px-2 text-right">Est. Commission</th>
                        <th className="py-2 px-2 text-right">Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dataset.departmentBreakdown.map((d) => (
                        <tr key={d.name} className="border-b border-[#164e48]/40">
                          <td className="py-2 px-2 font-semibold text-white">{d.name}</td>
                          <td className="py-2 px-2 text-right font-mono">{d.activeCount} / {d.headcount}</td>
                          <td className="py-2 px-2 text-right font-mono text-teal-200">{d.totalBills}</td>
                          <td className="py-2 px-2 text-right font-mono">{d.shiftCount}</td>
                          <td className="py-2 px-2 text-right font-mono font-bold text-white">{fmtRs(d.totalSales)}</td>
                          <td className="py-2 px-2 text-right font-mono text-amber-300">{fmtRs(d.totalDiscounts)}</td>
                          <td className="py-2 px-2 text-right font-mono text-emerald-300">{fmtRs(d.totalCommission)}</td>
                          <td className="py-2 px-2 text-right font-mono text-cyan-300">{fmtPct(d.sharePct)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ══════════════ TAB 2: STAFF SCORECARD ══════════════ */}
          {activeTab === 'scorecard' && (
            <div className="content-panel p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-white">Staff Performance Scorecard (Click row for profile details)</h3>
                  <p className="text-[11px] text-[#8fa89e]">Sales revenue, bill count, commissions, void count &amp; shift cash accuracy</p>
                </div>
                <div className="text-xs text-[#8fa89e] font-mono">
                  {filteredStaff.length} staff · Total {fmtRs(scorecardTotals.sales)}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                      <th className="py-2.5 px-2">Staff Member</th>
                      <th className="py-2.5 px-2">Role / Dept</th>
                      <th className="py-2.5 px-2 text-right">
                        <button type="button" onClick={() => toggleSort('periodBills')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                          Bills <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2 text-right">
                        <button type="button" onClick={() => toggleSort('periodSalesTotal')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                          Sales Total <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2 text-right">Avg Bill</th>
                      <th className="py-2.5 px-2 text-right">Discounts</th>
                      <th className="py-2.5 px-2 text-right">
                        <button type="button" onClick={() => toggleSort('estimatedCommission')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                          Est. Comm <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2 text-right">Shifts</th>
                      <th className="py-2.5 px-2 text-right">
                        <button type="button" onClick={() => toggleSort('totalCashVariance')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                          Cash Var <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2 text-center">Voids</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredStaff.map((s) => (
                      <tr
                        key={s.key}
                        onClick={() => setSelectedStaff(s)}
                        className="border-b border-[#164e48]/40 hover:bg-[#0d3b35]/50 cursor-pointer transition"
                      >
                        <td className="py-2 px-2">
                          <div className="font-semibold text-white">{s.fullName}</div>
                          <div className="text-[10px] text-[#8fa89e]">#{s.staffCode} · {s.branchName}</div>
                        </td>
                        <td className="py-2 px-2">
                          <div className="text-teal-100">{s.designation}</div>
                          <div className="text-[10px] text-[#8fa89e]">{s.departmentName}</div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono">{s.periodBills}</td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-white">{fmtRs(s.periodSalesTotal)}</td>
                        <td className="py-2 px-2 text-right font-mono text-cyan-300">{fmtRs(s.avgBillValue)}</td>
                        <td className="py-2 px-2 text-right font-mono text-amber-300">{fmtRs(s.periodDiscounts)}</td>
                        <td className="py-2 px-2 text-right font-mono text-emerald-300">
                          <div>{fmtRs(s.estimatedCommission)}</div>
                          <div className="text-[10px] text-[#8fa89e]">{fmtPct(s.commissionRate)}</div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono">{s.shiftCount}</td>
                        <td
                          className={`py-2 px-2 text-right font-mono font-semibold ${
                            s.totalCashVariance < 0
                              ? 'text-rose-300'
                              : s.totalCashVariance > 0
                              ? 'text-amber-300'
                              : 'text-emerald-300'
                          }`}
                        >
                          {fmtRs(s.totalCashVariance)}
                        </td>
                        <td className="py-2 px-2 text-center font-mono text-rose-300">{s.voidCount}</td>
                      </tr>
                    ))}
                    {filteredStaff.length === 0 && (
                      <tr>
                        <td colSpan={10} className="py-10 text-center text-[#8fa89e]">
                          No staff members match the selected filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {filteredStaff.length > 0 && (
                    <tfoot>
                      <tr className="bg-[#041917] font-bold text-white border-t-2 border-[#164e48]">
                        <td colSpan={2} className="py-2.5 px-2">TOTAL ({filteredStaff.length} Staff)</td>
                        <td className="py-2.5 px-2 text-right font-mono">{scorecardTotals.bills}</td>
                        <td className="py-2.5 px-2 text-right font-mono">{fmtRs(scorecardTotals.sales)}</td>
                        <td />
                        <td className="py-2.5 px-2 text-right font-mono text-amber-300">{fmtRs(scorecardTotals.discounts)}</td>
                        <td className="py-2.5 px-2 text-right font-mono text-emerald-300">{fmtRs(scorecardTotals.commission)}</td>
                        <td className="py-2.5 px-2 text-right font-mono">{scorecardTotals.shifts}</td>
                        <td className="py-2.5 px-2 text-right font-mono">{fmtRs(scorecardTotals.variance)}</td>
                        <td className="py-2.5 px-2 text-center font-mono text-rose-300">{scorecardTotals.voids}</td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          )}

          {/* ══════════════ TAB 3: POS SHIFTS & CASH VARIANCE ══════════════ */}
          {activeTab === 'shifts' && (
            <div className="content-panel p-4">
              <div className="mb-3">
                <h3 className="text-sm font-bold text-white">POS Register Shifts &amp; Cash Drawer Reconciliation ({filteredShifts.length})</h3>
                <p className="text-[11px] text-[#8fa89e]">Shift floats, expected vs. counted drawer balances &amp; cashier discrepancies</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                      <th className="py-2.5 px-2">Opened Date</th>
                      <th className="py-2.5 px-2">Terminal / Branch</th>
                      <th className="py-2.5 px-2">Cashier</th>
                      <th className="py-2.5 px-2 text-right">Float</th>
                      <th className="py-2.5 px-2 text-right">Cash Sales</th>
                      <th className="py-2.5 px-2 text-right">Card Sales</th>
                      <th className="py-2.5 px-2 text-right">Expected Cash</th>
                      <th className="py-2.5 px-2 text-right">Counted Cash</th>
                      <th className="py-2.5 px-2 text-right">Variance</th>
                      <th className="py-2.5 px-2 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredShifts.map((sh) => (
                      <tr key={sh.id} className="border-b border-[#164e48]/40">
                        <td className="py-2 px-2 font-mono text-teal-200">{sh.openedDate}</td>
                        <td className="py-2 px-2">
                          <div className="font-semibold text-white">{sh.terminalName}</div>
                          <div className="text-[10px] text-[#8fa89e]">{sh.branchName}</div>
                        </td>
                        <td className="py-2 px-2 text-white font-medium">{sh.cashierName}</td>
                        <td className="py-2 px-2 text-right font-mono">{fmtRs(sh.openingFloat)}</td>
                        <td className="py-2 px-2 text-right font-mono text-emerald-300">{fmtRs(sh.cashSales)}</td>
                        <td className="py-2 px-2 text-right font-mono text-cyan-300">{fmtRs(sh.cardSales)}</td>
                        <td className="py-2 px-2 text-right font-mono">{fmtRs(sh.expectedCash)}</td>
                        <td className="py-2 px-2 text-right font-mono">{sh.status === 'open' ? 'Open' : fmtRs(sh.countedCash)}</td>
                        <td
                          className={`py-2 px-2 text-right font-mono font-bold ${
                            sh.variance < 0
                              ? 'text-rose-300'
                              : sh.variance > 0
                              ? 'text-amber-300'
                              : 'text-emerald-300'
                          }`}
                        >
                          {sh.status === 'open' ? '—' : fmtRs(sh.variance)}
                        </td>
                        <td className="py-2 px-2 text-center">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              sh.status === 'open'
                                ? 'bg-cyan-500/20 text-cyan-300'
                                : 'bg-emerald-500/20 text-emerald-300'
                            }`}
                          >
                            {sh.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {filteredShifts.length === 0 && (
                      <tr>
                        <td colSpan={10} className="py-10 text-center text-[#8fa89e]">
                          No POS register shifts recorded in the selected date window.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ══════════════ TAB 4: COMMISSION & DISCOUNTS ══════════════ */}
          {activeTab === 'commission' && (
            <div className="content-panel p-4">
              <div className="mb-3">
                <h3 className="text-sm font-bold text-white">Staff Commission &amp; Discount Ratio Audit</h3>
                <p className="text-[11px] text-[#8fa89e]">Earned sales commission calculation vs. discounts &amp; voided invoices per employee</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                      <th className="py-2.5 px-2">Staff Member</th>
                      <th className="py-2.5 px-2">Designation</th>
                      <th className="py-2.5 px-2 text-right">Bills</th>
                      <th className="py-2.5 px-2 text-right">Net Sales</th>
                      <th className="py-2.5 px-2 text-right">Comm Rate</th>
                      <th className="py-2.5 px-2 text-right">Commission Earned</th>
                      <th className="py-2.5 px-2 text-right">Discounts Given</th>
                      <th className="py-2.5 px-2 text-right">Disc % of Sales</th>
                      <th className="py-2.5 px-2 text-right">Voided Bills</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredStaff.map((s) => {
                      const discRatio = s.periodSalesTotal > 0 ? (s.periodDiscounts / s.periodSalesTotal) * 100 : 0
                      return (
                        <tr key={s.key} className="border-b border-[#164e48]/40">
                          <td className="py-2 px-2 font-semibold text-white">{s.fullName}</td>
                          <td className="py-2 px-2 text-teal-100">{s.designation}</td>
                          <td className="py-2 px-2 text-right font-mono">{s.periodBills}</td>
                          <td className="py-2 px-2 text-right font-mono font-bold text-white">{fmtRs(s.periodSalesTotal)}</td>
                          <td className="py-2 px-2 text-right font-mono text-cyan-300">{fmtPct(s.commissionRate)}</td>
                          <td className="py-2 px-2 text-right font-mono font-bold text-emerald-300">{fmtRs(s.estimatedCommission)}</td>
                          <td className="py-2 px-2 text-right font-mono text-amber-300">{fmtRs(s.periodDiscounts)}</td>
                          <td className="py-2 px-2 text-right font-mono text-amber-200">{fmtPct(discRatio)}</td>
                          <td className="py-2 px-2 text-right font-mono text-rose-300">{s.voidCount}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ══════════════ TAB 5: ACTIVITY LOG ══════════════ */}
          {activeTab === 'activity' && (
            <div className="content-panel p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h3 className="text-sm font-bold text-white">Staff Activity &amp; Security Events ({filteredActivity.length})</h3>
                  <p className="text-[11px] text-[#8fa89e]">Logins, privilege overrides, inventory adjustments &amp; system actions</p>
                </div>
                <Link
                  to="/reports/audit-reports"
                  className="inline-flex items-center gap-1 text-xs font-bold text-emerald-300 hover:text-emerald-200"
                >
                  Open Full Audit Reports <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                      <th className="py-2 px-2">Timestamp</th>
                      <th className="py-2 px-2">User</th>
                      <th className="py-2 px-2">Event Type</th>
                      <th className="py-2 px-2">Target / Branch</th>
                      <th className="py-2 px-2">Summary</th>
                      <th className="py-2 px-2 text-center">Severity</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredActivity.map((ev) => {
                      const summary =
                        typeof ev.metadata?.title === 'string'
                          ? ev.metadata.title
                          : typeof ev.new_values?.title === 'string'
                          ? ev.new_values.title
                          : ev.target_table || ev.event_type
                      return (
                        <tr key={ev.id} className="border-b border-[#164e48]/40">
                          <td className="py-2 px-2 font-mono text-teal-200 whitespace-nowrap">
                            {ev.created_at.slice(0, 16).replace('T', ' ')}
                          </td>
                          <td className="py-2 px-2">
                            <div className="font-semibold text-white">{ev.user_name || ev.user_email || 'System'}</div>
                          </td>
                          <td className="py-2 px-2 text-cyan-200">{ev.event_type.replaceAll('_', ' ')}</td>
                          <td className="py-2 px-2 text-[#8fa89e]">{ev.branch_name || ev.target_table || '—'}</td>
                          <td className="py-2 px-2 text-white">{summary}</td>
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
                      )
                    })}
                    {filteredActivity.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-[#8fa89e]">
                          No staff activity events recorded in this date window.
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

      {/* ── Slide-Over Staff Profile Drawer ────────────────────────────────── */}
      {selectedStaff && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex justify-end no-print">
          <div className="w-full max-w-xl bg-[#071d1a] border-l border-[#164e48] h-full overflow-y-auto p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between border-b border-[#164e48] pb-4">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-emerald-400 font-bold">
                  #{selectedStaff.staffCode} · {selectedStaff.departmentName}
                </div>
                <h2 className="text-xl font-black text-white mt-0.5">{selectedStaff.fullName}</h2>
                <p className="text-xs text-[#8fa89e] mt-1">
                  {selectedStaff.designation} · {selectedStaff.branchName} · {selectedStaff.mobileNumber}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStaff(null)}
                className="p-2 rounded-lg bg-[#041917] hover:bg-[#0d3b35] text-teal-200 cursor-pointer"
                aria-label="Close staff drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3">
                <div className="text-[10px] uppercase text-[#8fa89e]">Period Sales Revenue</div>
                <div className="text-sm font-black font-mono text-white mt-1">{fmtRs(selectedStaff.periodSalesTotal)}</div>
                <div className="text-[11px] text-[#8fa89e]">{selectedStaff.periodBills} bills · {fmtQty(selectedStaff.periodUnits)} units</div>
              </div>
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3">
                <div className="text-[10px] uppercase text-[#8fa89e]">Estimated Commission</div>
                <div className="text-sm font-black font-mono text-emerald-300 mt-1">{fmtRs(selectedStaff.estimatedCommission)}</div>
                <div className="text-[11px] text-[#8fa89e]">Rate: {fmtPct(selectedStaff.commissionRate)}</div>
              </div>
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3">
                <div className="text-[10px] uppercase text-[#8fa89e]">Discounts &amp; Voids</div>
                <div className="text-sm font-black font-mono text-amber-300 mt-1">{fmtRs(selectedStaff.periodDiscounts)}</div>
                <div className="text-[11px] text-rose-300">{selectedStaff.voidCount} voided invoices</div>
              </div>
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3">
                <div className="text-[10px] uppercase text-[#8fa89e]">POS Shifts &amp; Variance</div>
                <div className="text-sm font-black font-mono text-cyan-300 mt-1">{selectedStaff.shiftCount} shifts</div>
                <div className="text-[11px] text-[#8fa89e]">Cash Variance: {fmtRs(selectedStaff.totalCashVariance)}</div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#164e48]">
              <div className="flex items-center gap-3">
                <Link
                  to="/admin/staff"
                  className="inline-flex items-center gap-1 text-xs font-bold text-emerald-300 hover:text-emerald-200"
                >
                  Staff Directory <ExternalLink className="w-3.5 h-3.5" />
                </Link>
                <Link
                  to="/pos/shift"
                  className="inline-flex items-center gap-1 text-xs font-bold text-cyan-300 hover:text-cyan-200"
                >
                  Shift Administration <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStaff(null)}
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
