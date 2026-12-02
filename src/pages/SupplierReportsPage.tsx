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
} from 'recharts'
import {
  Building2,
  Calendar,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  RefreshCw,
  Search,
  Wallet,
  CreditCard,
  Award,
  AlertTriangle,
  RotateCcw,
  Receipt,
  ArrowUpDown,
  X,
  ExternalLink,
  ShoppingBag,
} from 'lucide-react'
import {
  fetchSupplierReportData,
  type SupplierAnalyticsRow,
  type SupplierHealthFilter,
} from '../services/supplierReportsService'
import { fetchBranchesLookup } from '../services/orderService'
import { colomboNow } from '../lib/dates'

type SupplierTab = 'overview' | 'scorecard' | 'aging' | 'payments' | 'returns'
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

const MIX_COLORS = ['#10b981', '#06b6d4', '#f59e0b', '#8b5cf6', '#3b82f6', '#f43f5e']

function tooltipRsFormatter(value: unknown): string {
  return fmtRs(Number(value || 0))
}

export const SupplierReportsPage: React.FC = () => {
  const now = colomboNow()
  const todayStr = now.format('YYYY-MM-DD')
  const monthStartStr = now.startOf('month').format('YYYY-MM-DD')

  const [dateFrom, setDateFrom] = useState<string>(monthStartStr)
  const [dateTo, setDateTo] = useState<string>(todayStr)
  const [activePreset, setActivePreset] = useState<DatePreset | null>('month')
  const [branchFilter, setBranchFilter] = useState<string>('all')
  const [healthFilter, setHealthFilter] = useState<SupplierHealthFilter>('all')
  const [searchTerm, setSearchTerm] = useState<string>('')
  const [activeTab, setActiveTab] = useState<SupplierTab>('overview')
  const [selectedSupplier, setSelectedSupplier] = useState<SupplierAnalyticsRow | null>(null)
  const [vendorSort, setVendorSort] = useState<{
    key: 'periodNetSpend' | 'totalOutstanding' | 'overdueAmount' | 'periodPos' | 'avgPoValue'
    dir: 'asc' | 'desc'
  }>({ key: 'periodNetSpend', dir: 'desc' })

  const { data: branches = [] } = useQuery({
    queryKey: ['supplier-reports-branches'],
    queryFn: fetchBranchesLookup,
  })

  const selectedBranchName = useMemo(() => {
    if (branchFilter === 'all') return 'All Branches (Consolidated)'
    const found = (branches as Array<{ id: string; name: string }>).find((b) => b.id === branchFilter)
    return found?.name || branchFilter
  }, [branchFilter, branches])

  const reportQuery = useQuery({
    queryKey: ['supplier-reports-dataset', dateFrom, dateTo, branchFilter, healthFilter],
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: () =>
      fetchSupplierReportData({
        dateFrom,
        dateTo,
        branchId: branchFilter,
        health: healthFilter,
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

  const matchesVendorSearch = useMemo(
    () => (s: SupplierAnalyticsRow) =>
      !q ||
      s.vendorName.toLowerCase().includes(q) ||
      s.vendorCode.toLowerCase().includes(q) ||
      s.phone.toLowerCase().includes(q) ||
      s.email.toLowerCase().includes(q),
    [q]
  )

  const filteredSuppliers = useMemo(() => {
    const list = (dataset?.suppliers ?? []).filter(matchesVendorSearch)
    return [...list].sort((a, b) => {
      const mult = vendorSort.dir === 'asc' ? 1 : -1
      return (a[vendorSort.key] - b[vendorSort.key]) * mult
    })
  }, [dataset?.suppliers, matchesVendorSearch, vendorSort])

  const filteredAgingRows = useMemo(
    () => (dataset?.agingRows ?? []).filter(matchesVendorSearch),
    [dataset?.agingRows, matchesVendorSearch]
  )

  const filteredPayments = useMemo(() => {
    const list = dataset?.payments ?? []
    if (!q) return list
    return list.filter(
      (p) =>
        (p.payment_number || '').toLowerCase().includes(q) ||
        (p.vendor_name || '').toLowerCase().includes(q) ||
        (p.vendor_code || '').toLowerCase().includes(q) ||
        (p.payment_method || '').toLowerCase().includes(q) ||
        (p.reference_number || '').toLowerCase().includes(q)
    )
  }, [dataset?.payments, q])

  const filteredReturns = useMemo(() => {
    const list = dataset?.returns ?? []
    if (!q) return list
    return list.filter(
      (r) =>
        (r.return_number || '').toLowerCase().includes(q) ||
        (r.vendor_name || '').toLowerCase().includes(q) ||
        (r.purchase_number || '').toLowerCase().includes(q) ||
        (r.reason || '').toLowerCase().includes(q)
    )
  }, [dataset?.returns, q])

  const kpis = dataset?.kpis

  const scorecardTotals = useMemo(() => {
    return filteredSuppliers.reduce(
      (acc, s) => ({
        pos: acc.pos + s.periodPos,
        units: acc.units + s.periodUnits,
        netSpend: acc.netSpend + s.periodNetSpend,
        paid: acc.paid + s.periodPaid,
        outstanding: acc.outstanding + s.totalOutstanding,
        overdue: acc.overdue + s.overdueAmount,
      }),
      { pos: 0, units: 0, netSpend: 0, paid: 0, outstanding: 0, overdue: 0 }
    )
  }, [filteredSuppliers])

  const agingTotals = useMemo(() => {
    return filteredAgingRows.reduce(
      (acc, r) => ({
        b0: acc.b0 + r.bucket0_30,
        b31: acc.b31 + r.bucket31_60,
        b61: acc.b61 + r.bucket61_90,
        b90: acc.b90 + r.bucket90Plus,
        outstanding: acc.outstanding + r.totalOutstanding,
        overdue: acc.overdue + r.overdueAmount,
      }),
      { b0: 0, b31: 0, b61: 0, b90: 0, outstanding: 0, overdue: 0 }
    )
  }, [filteredAgingRows])

  // ── Exports ─────────────────────────────────────────────────────────────────
  const handleExportExcel = () => {
    if (!dataset) return
    const wb = XLSX.utils.book_new()

    const summaryRows = [
      { Metric: 'Report Period', Value: `${dateFrom} to ${dateTo}` },
      { Metric: 'Branch Scope', Value: selectedBranchName },
      { Metric: 'Total Registered Suppliers', Value: dataset.kpis.totalRegisteredSuppliers },
      { Metric: 'Active Suppliers in Period', Value: dataset.kpis.activePeriodSuppliers },
      { Metric: 'Period Gross Purchases', Value: dataset.kpis.periodGrossSpend },
      { Metric: 'Period Purchase Returns', Value: dataset.kpis.periodReturnsTotal },
      { Metric: 'Period Net Spend', Value: dataset.kpis.periodNetSpend },
      { Metric: 'Period Paid to Vendors', Value: dataset.kpis.periodPaidTotal },
      { Metric: 'Settlement Rate (%)', Value: Number(dataset.kpis.settlementRatePct.toFixed(2)) },
      { Metric: 'Average PO Value', Value: Number(dataset.kpis.averagePoValue.toFixed(2)) },
      { Metric: 'Total Accounts Payable (AP)', Value: dataset.kpis.totalPayablesOutstanding },
      { Metric: 'Total Overdue Payables', Value: dataset.kpis.totalOverduePayables },
      { Metric: 'Supplier Advances', Value: dataset.kpis.totalSupplierAdvances },
      { Metric: 'AP Aging 0-30 Days', Value: dataset.kpis.aging0_30 },
      { Metric: 'AP Aging 31-60 Days', Value: dataset.kpis.aging31_60 },
      { Metric: 'AP Aging 61-90 Days', Value: dataset.kpis.aging61_90 },
      { Metric: 'AP Aging 90+ Days', Value: dataset.kpis.aging90Plus },
      { Metric: 'Supplier Payments Logged', Value: dataset.kpis.periodPaymentsAmount },
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Summary')

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        filteredSuppliers.map((s) => ({
          Code: s.vendorCode,
          Supplier: s.vendorName,
          Phone: s.phone,
          Tier: s.tier,
          TermsDays: s.paymentTermsDays,
          PeriodPOs: s.periodPos,
          Units: s.periodUnits,
          GrossSpend: s.periodGrossSpend,
          Returns: s.periodReturns,
          NetSpend: s.periodNetSpend,
          Paid: s.periodPaid,
          LiveTotalAP: s.totalOutstanding,
          OverdueAP: s.overdueAmount,
          AdvanceBalance: s.supplierAdvance,
          LastPurchase: s.lastPurchaseDate,
        }))
      ),
      'Supplier Directory'
    )

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        filteredAgingRows.map((a) => ({
          Code: a.vendorCode,
          Supplier: a.vendorName,
          OpenBills: a.openBillCount,
          OldestDays: a.oldestBillDays,
          Bucket_0_30: a.bucket0_30,
          Bucket_31_60: a.bucket31_60,
          Bucket_61_90: a.bucket61_90,
          Bucket_90_Plus: a.bucket90Plus,
          TotalAP: a.totalOutstanding,
          OverdueAP: a.overdueAmount,
        }))
      ),
      'AP Aging'
    )

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        filteredPayments.map((p) => ({
          PaymentNo: p.payment_number,
          Date: (p.payment_date || '').slice(0, 10),
          Supplier: p.vendor_name,
          Branch: p.branch_name,
          Method: p.payment_method,
          Reference: p.reference_number || '—',
          Amount: Number(p.amount || 0),
          Clearing: p.clearing_status,
          Status: p.status,
        }))
      ),
      'Payments'
    )

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        filteredReturns.map((r) => ({
          ReturnNo: r.return_number,
          Date: (r.return_date || '').slice(0, 10),
          OriginalPO: r.purchase_number || '—',
          Supplier: r.vendor_name,
          Reason: r.reason || '—',
          ReturnTotal: Number(r.grand_total || 0),
          Status: r.status,
        }))
      ),
      'Purchase Returns'
    )

    XLSX.writeFile(wb, `baby-bloom-supplier-report_${dateFrom}_to_${dateTo}.xlsx`)
  }

  const handleExportCsv = () => {
    if (!dataset) return
    let headers: string[]
    let rows: string[][]

    if (activeTab === 'aging') {
      headers = ['Code', 'Supplier', 'Open Bills', 'Oldest Days', '0-30 Days', '31-60 Days', '61-90 Days', '90+ Days', 'Total AP', 'Overdue']
      rows = filteredAgingRows.map((a) => [
        `"${a.vendorCode}"`,
        `"${a.vendorName.replace(/"/g, '""')}"`,
        String(a.openBillCount),
        String(a.oldestBillDays),
        a.bucket0_30.toFixed(2),
        a.bucket31_60.toFixed(2),
        a.bucket61_90.toFixed(2),
        a.bucket90Plus.toFixed(2),
        a.totalOutstanding.toFixed(2),
        a.overdueAmount.toFixed(2),
      ])
    } else if (activeTab === 'payments') {
      headers = ['Payment #', 'Date', 'Supplier', 'Branch', 'Method', 'Reference', 'Amount', 'Status']
      rows = filteredPayments.map((p) => [
        `"${p.payment_number}"`,
        (p.payment_date || '').slice(0, 10),
        `"${(p.vendor_name || '').replace(/"/g, '""')}"`,
        `"${(p.branch_name || '').replace(/"/g, '""')}"`,
        p.payment_method,
        `"${p.reference_number || '—'}"`,
        Number(p.amount || 0).toFixed(2),
        p.status,
      ])
    } else if (activeTab === 'returns') {
      headers = ['Return #', 'Date', 'Original PO', 'Supplier', 'Reason', 'Return Total', 'Status']
      rows = filteredReturns.map((r) => [
        `"${r.return_number}"`,
        (r.return_date || '').slice(0, 10),
        `"${r.purchase_number || '—'}"`,
        `"${(r.vendor_name || '').replace(/"/g, '""')}"`,
        `"${(r.reason || '—').replace(/"/g, '""')}"`,
        Number(r.grand_total || 0).toFixed(2),
        r.status,
      ])
    } else {
      headers = ['Code', 'Supplier', 'Tier', 'POs', 'Units', 'Net Spend', 'Paid', 'Live Total AP', 'Overdue AP', 'Last Purchase']
      rows = filteredSuppliers.map((s) => [
        `"${s.vendorCode}"`,
        `"${s.vendorName.replace(/"/g, '""')}"`,
        s.tier,
        String(s.periodPos),
        s.periodUnits.toFixed(2),
        s.periodNetSpend.toFixed(2),
        s.periodPaid.toFixed(2),
        s.totalOutstanding.toFixed(2),
        s.overdueAmount.toFixed(2),
        s.lastPurchaseDate,
      ])
    }

    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `supplier-report-${activeTab}_${dateFrom}_to_${dateTo}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleExportPdf = () => {
    if (!dataset) return
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
    doc.setFontSize(15)
    doc.text('Baby Bloom — Supplier Reports & AP Procurement Analytics', 14, 14)
    doc.setFontSize(9)
    doc.setTextColor(90, 90, 90)
    doc.text(
      `Period: ${dateFrom} to ${dateTo}   |   Branch: ${selectedBranchName}   |   Generated: ${colomboNow().format('YYYY-MM-DD HH:mm')}`,
      14,
      20
    )

    autoTable(doc, {
      startY: 25,
      head: [['Vendors (Active)', 'Period Net Spend', 'Paid to Vendors', 'Total AP Due', 'Overdue AP', '0-30d AP', '90+d Overdue', 'Advances']],
      body: [
        [
          `${dataset.kpis.totalRegisteredSuppliers} (${dataset.kpis.activePeriodSuppliers} active)`,
          fmtRs(dataset.kpis.periodNetSpend),
          `${fmtRs(dataset.kpis.periodPaidTotal)} (${fmtPct(dataset.kpis.settlementRatePct)})`,
          fmtRs(dataset.kpis.totalPayablesOutstanding),
          fmtRs(dataset.kpis.totalOverduePayables),
          fmtRs(dataset.kpis.aging0_30),
          fmtRs(dataset.kpis.aging90Plus),
          fmtRs(dataset.kpis.totalSupplierAdvances),
        ],
      ],
      theme: 'grid',
      styles: { fontSize: 8 },
      headStyles: { fillColor: [6, 95, 70] },
    })

    const lastY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 45

    if (activeTab === 'aging') {
      autoTable(doc, {
        startY: lastY + 6,
        head: [['Code', 'Supplier', 'Open Bills', '0-30 Days', '31-60 Days', '61-90 Days', '90+ Days', 'Total AP', 'Overdue']],
        body: filteredAgingRows.slice(0, 60).map((a) => [
          a.vendorCode,
          a.vendorName,
          String(a.openBillCount),
          fmtRs(a.bucket0_30),
          fmtRs(a.bucket31_60),
          fmtRs(a.bucket61_90),
          fmtRs(a.bucket90Plus),
          fmtRs(a.totalOutstanding),
          fmtRs(a.overdueAmount),
        ]),
        styles: { fontSize: 7.5 },
        headStyles: { fillColor: [180, 83, 9] },
      })
    } else {
      autoTable(doc, {
        startY: lastY + 6,
        head: [['Code', 'Supplier', 'Tier', 'POs', 'Net Spend', 'Paid', 'Total AP Due', 'Overdue AP', 'Last Purchase']],
        body: filteredSuppliers.slice(0, 60).map((s) => [
          s.vendorCode,
          s.vendorName,
          s.tier,
          String(s.periodPos),
          fmtRs(s.periodNetSpend),
          fmtRs(s.periodPaid),
          fmtRs(s.totalOutstanding),
          fmtRs(s.overdueAmount),
          s.lastPurchaseDate,
        ]),
        styles: { fontSize: 7.5 },
        headStyles: { fillColor: [15, 118, 110] },
      })
    }

    doc.save(`baby-bloom-supplier-report_${dateFrom}_to_${dateTo}.pdf`)
  }

  const toggleSort = (
    key: 'periodNetSpend' | 'totalOutstanding' | 'overdueAmount' | 'periodPos' | 'avgPoValue'
  ) => {
    setVendorSort((prev) =>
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
            <span aria-current="page">Supplier Reports</span>
          </nav>
          <h1 className="flex items-center gap-2.5">
            <Building2 className="w-7 h-7 text-emerald-400" />
            Supplier Reports &amp; AP Procurement Analytics
          </h1>
          <p>
            Vendor spend scorecard, Accounts Payable aging (0–90+ days), payment disbursements, advances &amp; return debit notes.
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
        <h2 className="text-xl font-bold text-black">Baby Bloom — Supplier Reports &amp; AP Aging</h2>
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
            {selectedBranchName} · <strong className="text-white">{kpis?.activePeriodSuppliers ?? 0}</strong> active vendors · {dateFrom} → {dateTo}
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
            <label className="block text-[10px] uppercase font-bold text-[#8fa89e] mb-1">Account Status</label>
            <select
              value={healthFilter}
              onChange={(e) => setHealthFilter(e.target.value as SupplierHealthFilter)}
              className="w-full bg-[#041917] border border-[#164e48] rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-teal-400"
            >
              <option value="all">All Suppliers</option>
              <option value="active_vendors">Active in Period</option>
              <option value="has_payable">With Open AP Balance</option>
              <option value="overdue">Overdue Payables</option>
              <option value="dormant">Dormant (0 POs in Period)</option>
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
                placeholder="Supplier, code, phone..."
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
            <span>Active Suppliers</span>
            <Building2 className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-lg font-black text-white mt-1 font-mono">
            {kpis?.activePeriodSuppliers ?? 0} <span className="text-xs font-semibold text-[#8fa89e]">/ {kpis?.totalRegisteredSuppliers ?? 0}</span>
          </div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Avg PO: <strong className="text-teal-200">{fmtRs(kpis?.averagePoValue ?? 0)}</strong>
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-cyan-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Period Net Spend</span>
            <ShoppingBag className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-lg font-black text-white mt-1 font-mono">{fmtRs(kpis?.periodNetSpend ?? 0)}</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Gross: <strong className="text-cyan-300">{fmtRs(kpis?.periodGrossSpend ?? 0)}</strong>
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-teal-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Paid &amp; Settlements</span>
            <Wallet className="w-4 h-4 text-teal-400" />
          </div>
          <div className="text-lg font-black text-emerald-300 mt-1 font-mono">{fmtRs(kpis?.periodPaidTotal ?? 0)}</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Rate: <strong className="text-white">{fmtPct(kpis?.settlementRatePct ?? 0)}</strong> · {kpis?.periodPaymentsCount ?? 0} txns
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-amber-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Total Payables (AP)</span>
            <CreditCard className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-lg font-black text-amber-300 mt-1 font-mono">{fmtRs(kpis?.totalPayablesOutstanding ?? 0)}</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            0–30d: <strong className="text-white">{fmtRs(kpis?.aging0_30 ?? 0)}</strong>
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-rose-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Overdue AP Exposure</span>
            <AlertTriangle className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-lg font-black text-rose-300 mt-1 font-mono">{fmtRs(kpis?.totalOverduePayables ?? 0)}</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            90+d Overdue: <strong className="text-white">{fmtRs(kpis?.aging90Plus ?? 0)}</strong>
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-violet-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Returns &amp; Advances</span>
            <RotateCcw className="w-4 h-4 text-violet-400" />
          </div>
          <div className="text-lg font-black text-violet-300 mt-1 font-mono">{fmtRs(kpis?.periodReturnsTotal ?? 0)}</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Vendor Advances: <strong className="text-white">{fmtRs(kpis?.totalSupplierAdvances ?? 0)}</strong>
          </div>
        </div>
      </div>

      {/* ── Navigation Tabs ────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#164e48] pb-2 no-print">
        {(
          [
            ['overview', 'Overview & AP Aging', Building2],
            ['scorecard', `Supplier Scorecard (${filteredSuppliers.length})`, Award],
            ['aging', `AP Aging Schedule (${filteredAgingRows.length})`, AlertTriangle],
            ['payments', `Payments History (${filteredPayments.length})`, Receipt],
            ['returns', `Purchase Returns (${filteredReturns.length})`, RotateCcw],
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
          Loading live supplier ledger, AP aging buckets, disbursements &amp; debit notes...
        </div>
      ) : !dataset ? (
        <div className="content-panel p-12 text-center text-sm text-rose-300">
          Unable to load supplier report data. Please click Refresh.
        </div>
      ) : (
        <>
          {/* ══════════════ TAB 1: OVERVIEW & AP AGING ══════════════ */}
          {activeTab === 'overview' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="content-panel p-4 lg:col-span-2">
                  <div className="mb-3">
                    <h3 className="text-sm font-bold text-white">Accounts Payable Aging Buckets</h3>
                    <p className="text-[11px] text-[#8fa89e]">Unpaid supplier bills grouped by bill age</p>
                  </div>
                  <div className="h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={dataset.agingChart}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#164e48" />
                        <XAxis dataKey="bucket" stroke="#8fa89e" tick={{ fontSize: 11 }} />
                        <YAxis stroke="#8fa89e" tick={{ fontSize: 11 }} />
                        <Tooltip
                          contentStyle={{ backgroundColor: '#041917', borderColor: '#164e48', borderRadius: 8, fontSize: 12 }}
                          formatter={tooltipRsFormatter}
                        />
                        <Bar dataKey="amount" name="Payable Balance (Rs.)" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="content-panel p-4 flex flex-col">
                  <h3 className="text-sm font-bold text-white">Supplier Disbursement Mix</h3>
                  <p className="text-[11px] text-[#8fa89e] mb-2">Breakdown across Cash, Bank Transfer, Cheque &amp; Advances</p>
                  <div className="h-52 w-full">
                    {dataset.paymentMethodMix.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-xs text-[#8fa89e]">
                        No supplier payments logged in period.
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <RechartsPieChart>
                          <Pie
                            data={dataset.paymentMethodMix}
                            dataKey="amount"
                            nameKey="label"
                            cx="50%"
                            cy="50%"
                            innerRadius={48}
                            outerRadius={78}
                            paddingAngle={3}
                          >
                            {dataset.paymentMethodMix.map((entry, idx) => (
                              <Cell key={entry.method} fill={MIX_COLORS[idx % MIX_COLORS.length]} />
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
                    {dataset.paymentMethodMix.map((item, idx) => {
                      const totalPay = dataset.paymentMethodMix.reduce((acc, x) => acc + x.amount, 0)
                      const share = totalPay > 0 ? (item.amount / totalPay) * 100 : 0
                      return (
                        <div key={item.method} className="flex items-center justify-between text-xs">
                          <span className="flex items-center gap-2 text-teal-100">
                            <span
                              className="w-2.5 h-2.5 rounded-full inline-block"
                              style={{ backgroundColor: MIX_COLORS[idx % MIX_COLORS.length] }}
                            />
                            {item.label} ({item.count})
                          </span>
                          <span className="font-mono text-white">
                            {fmtRs(item.amount)} <span className="text-[#8fa89e]">({fmtPct(share)})</span>
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="content-panel p-4">
                  <div className="flex items-center justify-between mb-3">
                    <div>
                      <h3 className="text-sm font-bold text-white">Top Suppliers by Net Spend</h3>
                      <p className="text-[11px] text-[#8fa89e]">Largest vendor partners in selected date window</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('scorecard')}
                      className="text-xs font-semibold text-emerald-300 hover:text-emerald-200 cursor-pointer"
                    >
                      View all →
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                          <th className="py-2 pr-2">Supplier</th>
                          <th className="py-2 px-2 text-right">POs</th>
                          <th className="py-2 px-2 text-right">Net Spend</th>
                          <th className="py-2 pl-2 text-right">Open AP</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dataset.suppliers.slice(0, 6).map((s) => (
                          <tr key={s.vendorId} className="border-b border-[#164e48]/40">
                            <td className="py-2 pr-2">
                              <div className="font-semibold text-white">{s.vendorName}</div>
                              <div className="text-[10px] text-[#8fa89e]">{s.vendorCode} · {s.tier}</div>
                            </td>
                            <td className="py-2 px-2 text-right font-mono text-teal-200">{s.periodPos}</td>
                            <td className="py-2 px-2 text-right font-mono font-semibold text-white">{fmtRs(s.periodNetSpend)}</td>
                            <td className="py-2 pl-2 text-right font-mono text-amber-300">{fmtRs(s.totalOutstanding)}</td>
                          </tr>
                        ))}
                        {dataset.suppliers.length === 0 && (
                          <tr>
                            <td colSpan={4} className="py-6 text-center text-[#8fa89e]">
                              No supplier records found.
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
                      <h3 className="text-sm font-bold text-white">Priority AP Settlements Due</h3>
                      <p className="text-[11px] text-[#8fa89e]">Suppliers with highest unpaid &amp; overdue balances</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('aging')}
                      className="text-xs font-semibold text-amber-300 hover:text-amber-200 cursor-pointer"
                    >
                      View aging →
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                          <th className="py-2 pr-2">Supplier</th>
                          <th className="py-2 px-2 text-right">Open Bills</th>
                          <th className="py-2 px-2 text-right">Total AP</th>
                          <th className="py-2 pl-2 text-right">Overdue</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dataset.agingRows.slice(0, 6).map((a) => (
                          <tr key={a.vendorId} className="border-b border-[#164e48]/40">
                            <td className="py-2 pr-2">
                              <div className="font-semibold text-white">{a.vendorName}</div>
                              <div className="text-[10px] text-[#8fa89e]">{a.vendorCode} · Oldest {a.oldestBillDays}d</div>
                            </td>
                            <td className="py-2 px-2 text-right font-mono text-teal-200">{a.openBillCount}</td>
                            <td className="py-2 px-2 text-right font-mono font-semibold text-amber-300">{fmtRs(a.totalOutstanding)}</td>
                            <td className="py-2 pl-2 text-right font-mono font-bold text-rose-300">{fmtRs(a.overdueAmount)}</td>
                          </tr>
                        ))}
                        {dataset.agingRows.length === 0 && (
                          <tr>
                            <td colSpan={4} className="py-6 text-center text-emerald-300">
                              All supplier accounts are settled with 0 open AP!
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ══════════════ TAB 2: SUPPLIER SCORECARD ══════════════ */}
          {activeTab === 'scorecard' && (
            <div className="content-panel p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-white">Supplier Spend &amp; AP Scorecard (Click row for vendor profile)</h3>
                  <p className="text-[11px] text-[#8fa89e]">Procurement spend, returns, settlement coverage &amp; live vendor payables</p>
                </div>
                <div className="text-xs text-[#8fa89e] font-mono">
                  {filteredSuppliers.length} suppliers · Net Spend {fmtRs(scorecardTotals.netSpend)}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                      <th className="py-2.5 px-2">Supplier</th>
                      <th className="py-2.5 px-2">Tier / Terms</th>
                      <th className="py-2.5 px-2 text-right">
                        <button type="button" onClick={() => toggleSort('periodPos')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                          POs <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2 text-right">Units</th>
                      <th className="py-2.5 px-2 text-right">
                        <button type="button" onClick={() => toggleSort('periodNetSpend')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                          Net Spend <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2 text-right">Paid</th>
                      <th className="py-2.5 px-2 text-right">
                        <button type="button" onClick={() => toggleSort('avgPoValue')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                          Avg PO <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2 text-right">
                        <button type="button" onClick={() => toggleSort('totalOutstanding')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                          Live Total AP <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2 text-right">
                        <button type="button" onClick={() => toggleSort('overdueAmount')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                          Overdue <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2 text-right">Spend Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredSuppliers.map((s) => (
                      <tr
                        key={s.vendorId}
                        onClick={() => setSelectedSupplier(s)}
                        className="border-b border-[#164e48]/40 hover:bg-[#0d3b35]/50 cursor-pointer transition"
                      >
                        <td className="py-2 px-2">
                          <div className="font-semibold text-white">{s.vendorName}</div>
                          <div className="text-[10px] text-[#8fa89e]">{s.vendorCode} · {s.phone}</div>
                        </td>
                        <td className="py-2 px-2">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              s.tier === 'Strategic'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : s.tier === 'Core'
                                ? 'bg-cyan-500/20 text-cyan-300'
                                : s.tier === 'Occasional'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-gray-500/20 text-gray-300'
                            }`}
                          >
                            {s.tier}
                          </span>
                          <div className="text-[10px] text-[#8fa89e] mt-0.5">Net {s.paymentTermsDays}d</div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono">{s.periodPos}</td>
                        <td className="py-2 px-2 text-right font-mono text-teal-200">{fmtQty(s.periodUnits)}</td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-white">{fmtRs(s.periodNetSpend)}</td>
                        <td className="py-2 px-2 text-right font-mono text-emerald-300">{fmtRs(s.periodPaid)}</td>
                        <td className="py-2 px-2 text-right font-mono text-cyan-300">{fmtRs(s.avgPoValue)}</td>
                        <td className="py-2 px-2 text-right font-mono font-semibold text-amber-300">{fmtRs(s.totalOutstanding)}</td>
                        <td className="py-2 px-2 text-right font-mono text-rose-300">{fmtRs(s.overdueAmount)}</td>
                        <td className="py-2 px-2 text-right">
                          <div className="text-[11px] font-mono text-teal-200">{fmtPct(s.sharePct)}</div>
                          <div className="w-16 h-1.5 bg-[#041917] rounded-full overflow-hidden ml-auto mt-0.5">
                            <div className="h-full bg-emerald-500" style={{ width: `${Math.min(100, s.sharePct)}%` }} />
                          </div>
                        </td>
                      </tr>
                    ))}
                    {filteredSuppliers.length === 0 && (
                      <tr>
                        <td colSpan={10} className="py-10 text-center text-[#8fa89e]">
                          No suppliers match the selected filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {filteredSuppliers.length > 0 && (
                    <tfoot>
                      <tr className="bg-[#041917] font-bold text-white border-t-2 border-[#164e48]">
                        <td colSpan={2} className="py-2.5 px-2">TOTAL ({filteredSuppliers.length} Suppliers)</td>
                        <td className="py-2.5 px-2 text-right font-mono">{scorecardTotals.pos}</td>
                        <td className="py-2.5 px-2 text-right font-mono">{fmtQty(scorecardTotals.units)}</td>
                        <td className="py-2.5 px-2 text-right font-mono">{fmtRs(scorecardTotals.netSpend)}</td>
                        <td className="py-2.5 px-2 text-right font-mono text-emerald-300">{fmtRs(scorecardTotals.paid)}</td>
                        <td />
                        <td className="py-2.5 px-2 text-right font-mono text-amber-300">{fmtRs(scorecardTotals.outstanding)}</td>
                        <td className="py-2.5 px-2 text-right font-mono text-rose-300">{fmtRs(scorecardTotals.overdue)}</td>
                        <td />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          )}

          {/* ══════════════ TAB 3: AP AGING SCHEDULE ══════════════ */}
          {activeTab === 'aging' && (
            <div className="content-panel p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-white">Accounts Payable Aging Schedule</h3>
                  <p className="text-[11px] text-[#8fa89e]">Unpaid supplier bills grouped into 0–30, 31–60, 61–90 &amp; 90+ day buckets</p>
                </div>
                <Link
                  to="/supplier-payments"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
                >
                  Issue Supplier Payment <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                      <th className="py-2.5 px-2">Supplier</th>
                      <th className="py-2.5 px-2 text-right">Open Bills</th>
                      <th className="py-2.5 px-2 text-right">Oldest</th>
                      <th className="py-2.5 px-2 text-right">0–30 Days</th>
                      <th className="py-2.5 px-2 text-right">31–60 Days</th>
                      <th className="py-2.5 px-2 text-right">61–90 Days</th>
                      <th className="py-2.5 px-2 text-right">90+ Days</th>
                      <th className="py-2.5 px-2 text-right">Total AP</th>
                      <th className="py-2.5 px-2 text-right">Overdue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAgingRows.map((a) => (
                      <tr key={a.vendorId} className="border-b border-[#164e48]/40 hover:bg-[#0d3b35]/40">
                        <td className="py-2 px-2">
                          <div className="font-semibold text-white">{a.vendorName}</div>
                          <div className="text-[10px] text-[#8fa89e]">{a.vendorCode} · {a.phone}</div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono">{a.openBillCount}</td>
                        <td className="py-2 px-2 text-right font-mono text-teal-200">{a.oldestBillDays}d</td>
                        <td className="py-2 px-2 text-right font-mono text-white">{fmtRs(a.bucket0_30)}</td>
                        <td className="py-2 px-2 text-right font-mono text-amber-200">{fmtRs(a.bucket31_60)}</td>
                        <td className="py-2 px-2 text-right font-mono text-amber-300">{fmtRs(a.bucket61_90)}</td>
                        <td className="py-2 px-2 text-right font-mono text-rose-300 font-bold">{fmtRs(a.bucket90Plus)}</td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-white">{fmtRs(a.totalOutstanding)}</td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-rose-400">{fmtRs(a.overdueAmount)}</td>
                      </tr>
                    ))}
                    {filteredAgingRows.length === 0 && (
                      <tr>
                        <td colSpan={9} className="py-10 text-center text-emerald-300">
                          No open payable balances matching current filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {filteredAgingRows.length > 0 && (
                    <tfoot>
                      <tr className="bg-[#041917] font-bold text-white border-t-2 border-[#164e48]">
                        <td colSpan={3} className="py-2.5 px-2">TOTAL AP ({filteredAgingRows.length} Suppliers)</td>
                        <td className="py-2.5 px-2 text-right font-mono">{fmtRs(agingTotals.b0)}</td>
                        <td className="py-2.5 px-2 text-right font-mono text-amber-200">{fmtRs(agingTotals.b31)}</td>
                        <td className="py-2.5 px-2 text-right font-mono text-amber-300">{fmtRs(agingTotals.b61)}</td>
                        <td className="py-2.5 px-2 text-right font-mono text-rose-300">{fmtRs(agingTotals.b90)}</td>
                        <td className="py-2.5 px-2 text-right font-mono">{fmtRs(agingTotals.outstanding)}</td>
                        <td className="py-2.5 px-2 text-right font-mono text-rose-400">{fmtRs(agingTotals.overdue)}</td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          )}

          {/* ══════════════ TAB 4: PAYMENTS HISTORY ══════════════ */}
          {activeTab === 'payments' && (
            <div className="content-panel p-4">
              <div className="mb-3">
                <h3 className="text-sm font-bold text-white">Supplier Payment Disbursements ({filteredPayments.length})</h3>
                <p className="text-[11px] text-[#8fa89e]">Cash, bank, cheque &amp; advance settlements issued to vendors in period</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                      <th className="py-2.5 px-2">Payment #</th>
                      <th className="py-2.5 px-2">Date</th>
                      <th className="py-2.5 px-2">Supplier</th>
                      <th className="py-2.5 px-2">Branch / PO</th>
                      <th className="py-2.5 px-2">Method / Ref</th>
                      <th className="py-2.5 px-2 text-right">Amount</th>
                      <th className="py-2.5 px-2 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPayments.map((p) => (
                      <tr key={p.id} className="border-b border-[#164e48]/40">
                        <td className="py-2 px-2 font-bold text-white">{p.payment_number}</td>
                        <td className="py-2 px-2 font-mono text-teal-200">{(p.payment_date || '').slice(0, 10)}</td>
                        <td className="py-2 px-2">
                          <div className="text-white font-semibold">{p.vendor_name}</div>
                          <div className="text-[10px] text-[#8fa89e]">{p.vendor_code}</div>
                        </td>
                        <td className="py-2 px-2">
                          <div className="text-teal-100">{p.branch_name}</div>
                          <div className="text-[10px] text-[#8fa89e]">{p.purchase_number || 'On-Account'}</div>
                        </td>
                        <td className="py-2 px-2">
                          <div className="uppercase text-cyan-200">{p.payment_method.replaceAll('_', ' ')}</div>
                          <div className="text-[10px] text-[#8fa89e]">{p.reference_number || p.bank_account_name || '—'}</div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-emerald-300">{fmtRs(Number(p.amount || 0))}</td>
                        <td className="py-2 px-2 text-center">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-500/20 text-emerald-300">
                            {p.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {filteredPayments.length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-10 text-center text-[#8fa89e]">
                          No supplier payment disbursements in the selected period.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ══════════════ TAB 5: PURCHASE RETURNS ══════════════ */}
          {activeTab === 'returns' && (
            <div className="content-panel p-4">
              <div className="mb-3">
                <h3 className="text-sm font-bold text-white">Supplier Returns &amp; Debit Notes ({filteredReturns.length})</h3>
                <p className="text-[11px] text-[#8fa89e]">Outward merchandise returns &amp; payable debit credits in selected period</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                      <th className="py-2.5 px-2">Return #</th>
                      <th className="py-2.5 px-2">Date</th>
                      <th className="py-2.5 px-2">Original PO</th>
                      <th className="py-2.5 px-2">Supplier</th>
                      <th className="py-2.5 px-2">Reason</th>
                      <th className="py-2.5 px-2 text-right">Return Total</th>
                      <th className="py-2.5 px-2 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredReturns.map((r) => (
                      <tr key={r.id} className="border-b border-[#164e48]/40">
                        <td className="py-2 px-2 font-bold text-white">{r.return_number}</td>
                        <td className="py-2 px-2 font-mono text-teal-200">{(r.return_date || '').slice(0, 10)}</td>
                        <td className="py-2 px-2 font-mono text-[#8fa89e]">{r.purchase_number || 'Unlinked'}</td>
                        <td className="py-2 px-2 text-white">{r.vendor_name}</td>
                        <td className="py-2 px-2 text-[#8fa89e]">{r.reason || '—'}</td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-rose-300">{fmtRs(Number(r.grand_total || 0))}</td>
                        <td className="py-2 px-2 text-center">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-500/20 text-emerald-300">
                            {r.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {filteredReturns.length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-10 text-center text-[#8fa89e]">
                          No supplier return notes in the selected date range.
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

      {/* ── Slide-Over Supplier Detail Drawer ──────────────────────────────── */}
      {selectedSupplier && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex justify-end no-print">
          <div className="w-full max-w-xl bg-[#071d1a] border-l border-[#164e48] h-full overflow-y-auto p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between border-b border-[#164e48] pb-4">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-emerald-400 font-bold">
                  {selectedSupplier.tier} Supplier · Net {selectedSupplier.paymentTermsDays} Days
                </div>
                <h2 className="text-xl font-black text-white mt-0.5">{selectedSupplier.vendorName}</h2>
                <p className="text-xs text-[#8fa89e] mt-1">
                  {selectedSupplier.vendorCode} · {selectedSupplier.phone} · {selectedSupplier.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedSupplier(null)}
                className="p-2 rounded-lg bg-[#041917] hover:bg-[#0d3b35] text-teal-200 cursor-pointer"
                aria-label="Close supplier drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3">
                <div className="text-[10px] uppercase text-[#8fa89e]">Period Net Spend</div>
                <div className="text-sm font-black font-mono text-white mt-1">{fmtRs(selectedSupplier.periodNetSpend)}</div>
                <div className="text-[11px] text-[#8fa89e]">{selectedSupplier.periodPos} POs · {fmtQty(selectedSupplier.periodUnits)} units</div>
              </div>
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3">
                <div className="text-[10px] uppercase text-[#8fa89e]">Period Paid</div>
                <div className="text-sm font-black font-mono text-emerald-300 mt-1">{fmtRs(selectedSupplier.periodPaid)}</div>
                <div className="text-[11px] text-[#8fa89e]">Avg PO: {fmtRs(selectedSupplier.avgPoValue)}</div>
              </div>
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3">
                <div className="text-[10px] uppercase text-[#8fa89e]">Live Total Outstanding AP</div>
                <div className="text-sm font-black font-mono text-amber-300 mt-1">{fmtRs(selectedSupplier.totalOutstanding)}</div>
                <div className="text-[11px] text-rose-300">Overdue: {fmtRs(selectedSupplier.overdueAmount)}</div>
              </div>
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3">
                <div className="text-[10px] uppercase text-[#8fa89e]">Supplier Advance Balance</div>
                <div className="text-sm font-black font-mono text-cyan-300 mt-1">{fmtRs(selectedSupplier.supplierAdvance)}</div>
                <div className="text-[11px] text-[#8fa89e]">Last PO: {selectedSupplier.lastPurchaseDate}</div>
              </div>
            </div>

            <div className="bg-[#041917] border border-[#164e48] rounded-xl p-4 space-y-2">
              <div className="text-xs uppercase font-bold text-teal-300">AP Aging Bucket Breakdown</div>
              <div className="grid grid-cols-4 gap-2 text-xs font-mono">
                <div>
                  <div className="text-[10px] text-[#8fa89e]">0–30 Days</div>
                  <div className="text-white font-bold">{fmtRs(selectedSupplier.bucket0_30)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[#8fa89e]">31–60 Days</div>
                  <div className="text-amber-200 font-bold">{fmtRs(selectedSupplier.bucket31_60)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[#8fa89e]">61–90 Days</div>
                  <div className="text-amber-300 font-bold">{fmtRs(selectedSupplier.bucket61_90)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[#8fa89e]">90+ Days</div>
                  <div className="text-rose-300 font-bold">{fmtRs(selectedSupplier.bucket90Plus)}</div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#164e48]">
              <div className="flex items-center gap-3">
                <Link
                  to="/suppliers/statement"
                  className="inline-flex items-center gap-1 text-xs font-bold text-emerald-300 hover:text-emerald-200"
                >
                  Supplier Statement <ExternalLink className="w-3.5 h-3.5" />
                </Link>
                <Link
                  to="/finance/payables"
                  className="inline-flex items-center gap-1 text-xs font-bold text-cyan-300 hover:text-cyan-200"
                >
                  Payable Settlements <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              </div>
              <button
                type="button"
                onClick={() => setSelectedSupplier(null)}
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
