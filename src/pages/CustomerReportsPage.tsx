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
  Users,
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
  ShoppingBag,
  Layers,
  MapPin,
  Receipt,
  ArrowUpDown,
  X,
  ExternalLink,
} from 'lucide-react'
import {
  fetchCustomerReportData,
  type CustomerDirectoryAnalyticsRow,
  type CustomerReportHealthFilter,
  type CustomerReportTypeFilter,
} from '../services/customerReportsService'
import { fetchBranchesLookup } from '../services/orderService'
import { colomboNow } from '../lib/dates'

type CustomerTab =
  | 'overview'
  | 'leaderboard'
  | 'aging'
  | 'segments'
  | 'receipts'
  | 'orders'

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

const TYPE_COLORS = ['#10b981', '#06b6d4', '#8b5cf6', '#f59e0b']

function tooltipRsFormatter(value: unknown): string {
  return fmtRs(Number(value || 0))
}

export const CustomerReportsPage: React.FC = () => {
  const now = colomboNow()
  const todayStr = now.format('YYYY-MM-DD')
  const monthStartStr = now.startOf('month').format('YYYY-MM-DD')

  const [dateFrom, setDateFrom] = useState<string>(monthStartStr)
  const [dateTo, setDateTo] = useState<string>(todayStr)
  const [activePreset, setActivePreset] = useState<DatePreset | null>('month')
  const [branchFilter, setBranchFilter] = useState<string>('all')
  const [typeFilter, setTypeFilter] = useState<CustomerReportTypeFilter>('all')
  const [healthFilter, setHealthFilter] = useState<CustomerReportHealthFilter>('all')
  const [searchTerm, setSearchTerm] = useState<string>('')
  const [activeTab, setActiveTab] = useState<CustomerTab>('overview')
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerDirectoryAnalyticsRow | null>(null)
  const [custSort, setCustSort] = useState<{
    key: 'periodBilled' | 'totalOutstanding' | 'overdueAmount' | 'periodInvoices' | 'avgOrderValue'
    dir: 'asc' | 'desc'
  }>({ key: 'periodBilled', dir: 'desc' })

  const { data: branches = [] } = useQuery({
    queryKey: ['customer-reports-branches'],
    queryFn: fetchBranchesLookup,
  })

  const selectedBranchName = useMemo(() => {
    if (branchFilter === 'all') return 'All Branches (Consolidated)'
    const found = (branches as Array<{ id: string; name: string }>).find((b) => b.id === branchFilter)
    return found?.name || branchFilter
  }, [branchFilter, branches])

  const reportQuery = useQuery({
    queryKey: ['customer-reports-dataset', dateFrom, dateTo, branchFilter, typeFilter, healthFilter],
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: () =>
      fetchCustomerReportData({
        dateFrom,
        dateTo,
        branchId: branchFilter,
        customerType: typeFilter,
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

  const matchesCustomerSearch = useMemo(
    () => (c: CustomerDirectoryAnalyticsRow) =>
      !q ||
      c.customerName.toLowerCase().includes(q) ||
      c.customerCode.toLowerCase().includes(q) ||
      c.phone.toLowerCase().includes(q) ||
      c.area.toLowerCase().includes(q) ||
      c.email.toLowerCase().includes(q),
    [q]
  )

  const filteredCustomers = useMemo(() => {
    const list = (dataset?.customers ?? []).filter(matchesCustomerSearch)
    return [...list].sort((a, b) => {
      const mult = custSort.dir === 'asc' ? 1 : -1
      return (a[custSort.key] - b[custSort.key]) * mult
    })
  }, [dataset?.customers, matchesCustomerSearch, custSort])

  const filteredAgingRows = useMemo(
    () => (dataset?.agingRows ?? []).filter(matchesCustomerSearch),
    [dataset?.agingRows, matchesCustomerSearch]
  )

  const filteredReceipts = useMemo(() => {
    const list = dataset?.receipts ?? []
    if (!q) return list
    return list.filter(
      (r) =>
        (r.receipt_number || '').toLowerCase().includes(q) ||
        (r.customer?.name || '').toLowerCase().includes(q) ||
        (r.customer?.customer_code || '').toLowerCase().includes(q) ||
        (r.payment_method || '').toLowerCase().includes(q)
    )
  }, [dataset?.receipts, q])

  const filteredOrders = useMemo(() => {
    const list = dataset?.orders ?? []
    if (!q) return list
    return list.filter(
      (o) =>
        (o.order_number || '').toLowerCase().includes(q) ||
        (o.customer?.name || '').toLowerCase().includes(q) ||
        (o.order_status || '').toLowerCase().includes(q)
    )
  }, [dataset?.orders, q])

  const kpis = dataset?.kpis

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

  const leaderboardTotals = useMemo(() => {
    return filteredCustomers.reduce(
      (acc, c) => ({
        bills: acc.bills + c.periodInvoices,
        units: acc.units + c.periodUnits,
        billed: acc.billed + c.periodBilled,
        paid: acc.paid + c.periodPaid,
        outstanding: acc.outstanding + c.totalOutstanding,
        overdue: acc.overdue + c.overdueAmount,
      }),
      { bills: 0, units: 0, billed: 0, paid: 0, outstanding: 0, overdue: 0 }
    )
  }, [filteredCustomers])

  // ── Exports ─────────────────────────────────────────────────────────────────
  const handleExportExcel = () => {
    if (!dataset) return
    const wb = XLSX.utils.book_new()

    const summaryRows = [
      { Metric: 'Report Period', Value: `${dateFrom} to ${dateTo}` },
      { Metric: 'Branch Scope', Value: selectedBranchName },
      { Metric: 'Total Registered Customers', Value: dataset.kpis.totalRegisteredCustomers },
      { Metric: 'Active Buyers in Period', Value: dataset.kpis.activePeriodBuyers },
      { Metric: 'Repeat Buyers (2+ Bills)', Value: dataset.kpis.repeatBuyers },
      { Metric: 'Period Sales Billed', Value: dataset.kpis.periodTotalBilled },
      { Metric: 'Period Collected', Value: dataset.kpis.periodTotalCollected },
      { Metric: 'Collection Rate (%)', Value: Number(dataset.kpis.collectionRatePct.toFixed(2)) },
      { Metric: 'Average Order Value', Value: Number(dataset.kpis.periodAverageOrderValue.toFixed(2)) },
      { Metric: 'Total Receivables Outstanding', Value: dataset.kpis.totalReceivablesOutstanding },
      { Metric: 'Total Overdue Receivables', Value: dataset.kpis.totalOverdueReceivables },
      { Metric: 'Aging 0-30 Days', Value: dataset.kpis.aging0_30 },
      { Metric: 'Aging 31-60 Days', Value: dataset.kpis.aging31_60 },
      { Metric: 'Aging 61-90 Days', Value: dataset.kpis.aging61_90 },
      { Metric: 'Aging 90+ Days', Value: dataset.kpis.aging90Plus },
      { Metric: 'Customer Receipts Total', Value: dataset.kpis.periodReceiptsTotal },
      { Metric: 'Open Customer Orders Value', Value: dataset.kpis.openOrdersValue },
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Summary')

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        filteredCustomers.map((c) => ({
          Code: c.customerCode,
          Customer: c.customerName,
          Phone: c.phone,
          Area: c.area,
          Type: c.customerType,
          Segment: c.segment,
          PeriodBills: c.periodInvoices,
          Units: c.periodUnits,
          PeriodBilled: c.periodBilled,
          PeriodCollected: c.periodPaid,
          AvgOrderValue: Number(c.avgOrderValue.toFixed(2)),
          TotalOutstandingAR: c.totalOutstanding,
          OverdueAR: c.overdueAmount,
          CreditLimit: c.creditLimit,
          LastPurchase: c.lastPurchaseDate,
        }))
      ),
      'Customer Directory'
    )

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        filteredAgingRows.map((a) => ({
          Code: a.customerCode,
          Customer: a.customerName,
          OpenBills: a.openInvoiceCount,
          OldestDays: a.oldestInvoiceDays,
          Bucket_0_30: a.bucket0_30,
          Bucket_31_60: a.bucket31_60,
          Bucket_61_90: a.bucket61_90,
          Bucket_90_Plus: a.bucket90Plus,
          TotalOutstanding: a.totalOutstanding,
          Overdue: a.overdueAmount,
        }))
      ),
      'AR Aging'
    )

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        dataset.areaBreakdown.map((g) => ({
          Area: g.name,
          Customers: g.customerCount,
          ActiveBuyers: g.activeBuyers,
          PeriodBilled: g.periodBilled,
          TotalOutstanding: g.totalOutstanding,
          Overdue: g.overdueAmount,
          SharePct: Number(g.sharePct.toFixed(2)),
        }))
      ),
      'By Area'
    )

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        filteredReceipts.map((r) => ({
          ReceiptNo: r.receipt_number,
          Date: (r.receipt_date || '').slice(0, 10),
          Customer: r.customer?.name || r.customer_id,
          Method: r.payment_method,
          Amount: Number(r.amount || 0),
          Status: r.status,
        }))
      ),
      'Receipts'
    )

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        filteredOrders.map((o) => ({
          OrderNo: o.order_number,
          Date: (o.order_date || '').slice(0, 10),
          Customer: o.customer?.name || o.customer_id,
          DeliveryType: o.delivery_type,
          GrandTotal: Number(o.grand_total || 0),
          AdvancePaid: Number(o.advance_paid || 0),
          Balance: Number(o.balance_amount || 0),
          Status: o.order_status,
        }))
      ),
      'Customer Orders'
    )

    XLSX.writeFile(wb, `baby-bloom-customer-report_${dateFrom}_to_${dateTo}.xlsx`)
  }

  const handleExportCsv = () => {
    if (!dataset) return
    let headers: string[]
    let rows: string[][]

    if (activeTab === 'aging') {
      headers = ['Code', 'Customer', 'Open Bills', 'Oldest Days', '0-30 Days', '31-60 Days', '61-90 Days', '90+ Days', 'Total AR', 'Overdue']
      rows = filteredAgingRows.map((a) => [
        `"${a.customerCode}"`,
        `"${a.customerName.replace(/"/g, '""')}"`,
        String(a.openInvoiceCount),
        String(a.oldestInvoiceDays),
        a.bucket0_30.toFixed(2),
        a.bucket31_60.toFixed(2),
        a.bucket61_90.toFixed(2),
        a.bucket90Plus.toFixed(2),
        a.totalOutstanding.toFixed(2),
        a.overdueAmount.toFixed(2),
      ])
    } else if (activeTab === 'receipts') {
      headers = ['Receipt #', 'Date', 'Customer', 'Method', 'Amount', 'Status']
      rows = filteredReceipts.map((r) => [
        `"${r.receipt_number}"`,
        (r.receipt_date || '').slice(0, 10),
        `"${(r.customer?.name || r.customer_id).replace(/"/g, '""')}"`,
        r.payment_method,
        Number(r.amount || 0).toFixed(2),
        r.status,
      ])
    } else if (activeTab === 'orders') {
      headers = ['Order #', 'Date', 'Customer', 'Delivery', 'Grand Total', 'Advance Paid', 'Balance', 'Status']
      rows = filteredOrders.map((o) => [
        `"${o.order_number}"`,
        (o.order_date || '').slice(0, 10),
        `"${(o.customer?.name || o.customer_id).replace(/"/g, '""')}"`,
        o.delivery_type,
        Number(o.grand_total || 0).toFixed(2),
        Number(o.advance_paid || 0).toFixed(2),
        Number(o.balance_amount || 0).toFixed(2),
        o.order_status,
      ])
    } else {
      headers = ['Code', 'Customer', 'Phone', 'Area', 'Type', 'Segment', 'Bills', 'Period Billed', 'Period Paid', 'Total AR', 'Overdue', 'Last Purchase']
      rows = filteredCustomers.map((c) => [
        `"${c.customerCode}"`,
        `"${c.customerName.replace(/"/g, '""')}"`,
        `"${c.phone}"`,
        `"${c.area.replace(/"/g, '""')}"`,
        c.customerType,
        c.segment,
        String(c.periodInvoices),
        c.periodBilled.toFixed(2),
        c.periodPaid.toFixed(2),
        c.totalOutstanding.toFixed(2),
        c.overdueAmount.toFixed(2),
        c.lastPurchaseDate,
      ])
    }

    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `customer-report-${activeTab}_${dateFrom}_to_${dateTo}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleExportPdf = () => {
    if (!dataset) return
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
    doc.setFontSize(15)
    doc.text('Baby Bloom — Customer Reports & CRM Receivables Analytics', 14, 14)
    doc.setFontSize(9)
    doc.setTextColor(90, 90, 90)
    doc.text(
      `Period: ${dateFrom} to ${dateTo}   |   Branch: ${selectedBranchName}   |   Generated: ${colomboNow().format('YYYY-MM-DD HH:mm')}`,
      14,
      20
    )

    autoTable(doc, {
      startY: 25,
      head: [['Customers (Active)', 'Period Billed', 'Period Collected', 'Total AR Due', 'Overdue AR', '0-30d AR', '90+d Overdue', 'Receipts']],
      body: [
        [
          `${dataset.kpis.totalRegisteredCustomers} (${dataset.kpis.activePeriodBuyers} active)`,
          fmtRs(dataset.kpis.periodTotalBilled),
          `${fmtRs(dataset.kpis.periodTotalCollected)} (${fmtPct(dataset.kpis.collectionRatePct)})`,
          fmtRs(dataset.kpis.totalReceivablesOutstanding),
          fmtRs(dataset.kpis.totalOverdueReceivables),
          fmtRs(dataset.kpis.aging0_30),
          fmtRs(dataset.kpis.aging90Plus),
          fmtRs(dataset.kpis.periodReceiptsTotal),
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
        head: [['Code', 'Customer', 'Open Bills', '0-30 Days', '31-60 Days', '61-90 Days', '90+ Days', 'Total AR', 'Overdue']],
        body: filteredAgingRows.slice(0, 60).map((a) => [
          a.customerCode,
          a.customerName,
          String(a.openInvoiceCount),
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
        head: [['Code', 'Customer', 'Area', 'Segment', 'Bills', 'Period Billed', 'Paid', 'Total AR', 'Overdue']],
        body: filteredCustomers.slice(0, 60).map((c) => [
          c.customerCode,
          c.customerName,
          c.area,
          c.segment,
          String(c.periodInvoices),
          fmtRs(c.periodBilled),
          fmtRs(c.periodPaid),
          fmtRs(c.totalOutstanding),
          fmtRs(c.overdueAmount),
        ]),
        styles: { fontSize: 7.5 },
        headStyles: { fillColor: [15, 118, 110] },
      })
    }

    doc.save(`baby-bloom-customer-report_${dateFrom}_to_${dateTo}.pdf`)
  }

  const toggleSort = (
    key: 'periodBilled' | 'totalOutstanding' | 'overdueAmount' | 'periodInvoices' | 'avgOrderValue'
  ) => {
    setCustSort((prev) =>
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
            <span aria-current="page">Customer Reports</span>
          </nav>
          <h1 className="flex items-center gap-2.5">
            <Users className="w-7 h-7 text-emerald-400" />
            Customer Reports &amp; CRM Receivables Analytics
          </h1>
          <p>
            Customer revenue leaderboard, AR aging schedule (0–90+ days), credit utilization, payment receipts &amp; advance orders.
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
        <h2 className="text-xl font-bold text-black">Baby Bloom — Customer Reports &amp; AR Aging</h2>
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
            {selectedBranchName} · <strong className="text-white">{kpis?.activePeriodBuyers ?? 0}</strong> active buyers · {dateFrom} → {dateTo}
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
            <label className="block text-[10px] uppercase font-bold text-[#8fa89e] mb-1">Customer Type</label>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as CustomerReportTypeFilter)}
              className="w-full bg-[#041917] border border-[#164e48] rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-teal-400"
            >
              <option value="all">All Customer Types</option>
              <option value="retail">Retail</option>
              <option value="wholesale">Wholesale</option>
              <option value="vip">VIP Members</option>
              <option value="credit">Credit Account Holders</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] uppercase font-bold text-[#8fa89e] mb-1">Account Health</label>
            <select
              value={healthFilter}
              onChange={(e) => setHealthFilter(e.target.value as CustomerReportHealthFilter)}
              className="w-full bg-[#041917] border border-[#164e48] rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-teal-400"
            >
              <option value="all">All Accounts</option>
              <option value="active_buyers">Active Buyers in Period</option>
              <option value="has_balance">With Receivable Balance</option>
              <option value="overdue">Overdue Receivables</option>
              <option value="near_limit">Near/Over Credit Limit (80%+)</option>
              <option value="inactive">Dormant (0 Bills in Period)</option>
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
                placeholder="Customer, code, phone, area..."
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
            <span>Active Customers</span>
            <Users className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-lg font-black text-white mt-1 font-mono">
            {kpis?.activePeriodBuyers ?? 0} <span className="text-xs font-semibold text-[#8fa89e]">/ {kpis?.totalRegisteredCustomers ?? 0}</span>
          </div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Repeat (2+ bills): <strong className="text-emerald-300">{kpis?.repeatBuyers ?? 0}</strong>
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-cyan-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Period Sales Billed</span>
            <Award className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-lg font-black text-white mt-1 font-mono">{fmtRs(kpis?.periodTotalBilled ?? 0)}</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Avg Order: <strong className="text-cyan-300">{fmtRs(kpis?.periodAverageOrderValue ?? 0)}</strong>
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-teal-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Collections &amp; Receipts</span>
            <Wallet className="w-4 h-4 text-teal-400" />
          </div>
          <div className="text-lg font-black text-emerald-300 mt-1 font-mono">{fmtRs(kpis?.periodTotalCollected ?? 0)}</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Rate: <strong className="text-white">{fmtPct(kpis?.collectionRatePct ?? 0)}</strong> · Receipts {fmtRs(kpis?.periodReceiptsTotal ?? 0)}
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-amber-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Receivables (AR) Due</span>
            <CreditCard className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-lg font-black text-amber-300 mt-1 font-mono">{fmtRs(kpis?.totalReceivablesOutstanding ?? 0)}</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Overdue: <strong className="text-rose-300">{fmtRs(kpis?.totalOverdueReceivables ?? 0)}</strong>
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-rose-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Credit Risk (80%+)</span>
            <AlertTriangle className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-lg font-black text-rose-300 mt-1 font-mono">{kpis?.customersNearOrOverLimit ?? 0} accts</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            90+d Overdue: <strong className="text-white">{fmtRs(kpis?.aging90Plus ?? 0)}</strong>
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-violet-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Open Advance Orders</span>
            <ShoppingBag className="w-4 h-4 text-violet-400" />
          </div>
          <div className="text-lg font-black text-violet-300 mt-1 font-mono">{fmtRs(kpis?.openOrdersValue ?? 0)}</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Active bookings: <strong className="text-white">{kpis?.openOrdersCount ?? 0}</strong> orders
          </div>
        </div>
      </div>

      {/* ── Navigation Tabs ────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#164e48] pb-2 no-print">
        {(
          [
            ['overview', 'Overview & AR Aging', Users],
            ['leaderboard', `Customer Leaderboard (${filteredCustomers.length})`, Award],
            ['aging', `AR Aging Schedule (${filteredAgingRows.length})`, AlertTriangle],
            ['segments', 'Segments & Areas', Layers],
            ['receipts', `Payment Receipts (${filteredReceipts.length})`, Receipt],
            ['orders', `Advance Orders (${filteredOrders.length})`, ShoppingBag],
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
          Loading live customer ledger, aging buckets, receipts &amp; order history...
        </div>
      ) : !dataset ? (
        <div className="content-panel p-12 text-center text-sm text-rose-300">
          Unable to load customer report data. Please click Refresh.
        </div>
      ) : (
        <>
          {/* ══════════════ TAB 1: OVERVIEW & AR AGING ══════════════ */}
          {activeTab === 'overview' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="content-panel p-4 lg:col-span-2">
                  <div className="mb-3">
                    <h3 className="text-sm font-bold text-white">Accounts Receivable Aging Buckets</h3>
                    <p className="text-[11px] text-[#8fa89e]">Outstanding balances grouped by invoice age</p>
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
                        <Bar dataKey="amount" name="Receivable Balance (Rs.)" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="content-panel p-4 flex flex-col">
                  <h3 className="text-sm font-bold text-white">Revenue by Customer Type</h3>
                  <p className="text-[11px] text-[#8fa89e] mb-2">Retail, Wholesale &amp; VIP spend mix</p>
                  <div className="h-52 w-full">
                    {dataset.typeBreakdown.every((t) => t.periodBilled === 0) ? (
                      <div className="h-full flex items-center justify-center text-xs text-[#8fa89e]">
                        No period sales billed by segment yet.
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <RechartsPieChart>
                          <Pie
                            data={dataset.typeBreakdown.filter((t) => t.periodBilled > 0)}
                            dataKey="periodBilled"
                            nameKey="name"
                            cx="50%"
                            cy="50%"
                            innerRadius={48}
                            outerRadius={78}
                            paddingAngle={3}
                          >
                            {dataset.typeBreakdown.map((entry, idx) => (
                              <Cell key={entry.name} fill={TYPE_COLORS[idx % TYPE_COLORS.length]} />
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
                    {dataset.typeBreakdown.map((item, idx) => (
                      <div key={item.name} className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-2 text-teal-100">
                          <span
                            className="w-2.5 h-2.5 rounded-full inline-block"
                            style={{ backgroundColor: TYPE_COLORS[idx % TYPE_COLORS.length] }}
                          />
                          {item.name} ({item.customerCount})
                        </span>
                        <span className="font-mono text-white">
                          {fmtRs(item.periodBilled)} <span className="text-[#8fa89e]">({fmtPct(item.sharePct)})</span>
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
                      <h3 className="text-sm font-bold text-white">Top Customers by Revenue</h3>
                      <p className="text-[11px] text-[#8fa89e]">Highest billed buyers in period</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('leaderboard')}
                      className="text-xs font-semibold text-emerald-300 hover:text-emerald-200 cursor-pointer"
                    >
                      View all →
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                          <th className="py-2 pr-2">Customer</th>
                          <th className="py-2 px-2 text-right">Bills</th>
                          <th className="py-2 px-2 text-right">Period Billed</th>
                          <th className="py-2 pl-2 text-right">AR Balance</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dataset.customers.slice(0, 6).map((c) => (
                          <tr key={c.customerId} className="border-b border-[#164e48]/40">
                            <td className="py-2 pr-2">
                              <div className="font-semibold text-white">{c.customerName}</div>
                              <div className="text-[10px] text-[#8fa89e]">{c.customerCode} · {c.area}</div>
                            </td>
                            <td className="py-2 px-2 text-right font-mono text-teal-200">{c.periodInvoices}</td>
                            <td className="py-2 px-2 text-right font-mono font-semibold text-white">{fmtRs(c.periodBilled)}</td>
                            <td className="py-2 pl-2 text-right font-mono text-amber-300">{fmtRs(c.totalOutstanding)}</td>
                          </tr>
                        ))}
                        {dataset.customers.length === 0 && (
                          <tr>
                            <td colSpan={4} className="py-6 text-center text-[#8fa89e]">
                              No customer data available.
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
                      <h3 className="text-sm font-bold text-white">Highest Outstanding Receivables</h3>
                      <p className="text-[11px] text-[#8fa89e]">Priority accounts for follow-up &amp; collection</p>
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
                          <th className="py-2 pr-2">Customer</th>
                          <th className="py-2 px-2 text-right">Open Bills</th>
                          <th className="py-2 px-2 text-right">Total AR</th>
                          <th className="py-2 pl-2 text-right">Overdue</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dataset.agingRows.slice(0, 6).map((a) => (
                          <tr key={a.customerId} className="border-b border-[#164e48]/40">
                            <td className="py-2 pr-2">
                              <div className="font-semibold text-white">{a.customerName}</div>
                              <div className="text-[10px] text-[#8fa89e]">{a.customerCode} · Oldest {a.oldestInvoiceDays}d</div>
                            </td>
                            <td className="py-2 px-2 text-right font-mono text-teal-200">{a.openInvoiceCount}</td>
                            <td className="py-2 px-2 text-right font-mono font-semibold text-amber-300">{fmtRs(a.totalOutstanding)}</td>
                            <td className="py-2 pl-2 text-right font-mono text-rose-300 font-bold">{fmtRs(a.overdueAmount)}</td>
                          </tr>
                        ))}
                        {dataset.agingRows.length === 0 && (
                          <tr>
                            <td colSpan={4} className="py-6 text-center text-emerald-300">
                              No outstanding customer receivables!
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

          {/* ══════════════ TAB 2: CUSTOMER LEADERBOARD ══════════════ */}
          {activeTab === 'leaderboard' && (
            <div className="content-panel p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-white">Customer Revenue &amp; Credit Directory (Click row for AR profile)</h3>
                  <p className="text-[11px] text-[#8fa89e]">Combined POS billing, collections, credit utilization &amp; recency</p>
                </div>
                <div className="text-xs text-[#8fa89e] font-mono">
                  {filteredCustomers.length} customers · Billed {fmtRs(leaderboardTotals.billed)}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                      <th className="py-2.5 px-2">Customer</th>
                      <th className="py-2.5 px-2">Area / Tier</th>
                      <th className="py-2.5 px-2 text-right">
                        <button type="button" onClick={() => toggleSort('periodInvoices')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                          Bills <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2 text-right">
                        <button type="button" onClick={() => toggleSort('periodBilled')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                          Period Billed <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2 text-right">Collected</th>
                      <th className="py-2.5 px-2 text-right">
                        <button type="button" onClick={() => toggleSort('avgOrderValue')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                          Avg Bill <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2 text-right">
                        <button type="button" onClick={() => toggleSort('totalOutstanding')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                          Live AR Due <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2 text-right">
                        <button type="button" onClick={() => toggleSort('overdueAmount')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                          Overdue <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2 text-right">Credit Limit Usage</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredCustomers.map((c) => (
                      <tr
                        key={c.customerId}
                        onClick={() => setSelectedCustomer(c)}
                        className="border-b border-[#164e48]/40 hover:bg-[#0d3b35]/50 cursor-pointer transition"
                      >
                        <td className="py-2 px-2">
                          <div className="font-semibold text-white">{c.customerName}</div>
                          <div className="text-[10px] text-[#8fa89e]">{c.customerCode} · {c.phone}</div>
                        </td>
                        <td className="py-2 px-2">
                          <div className="text-teal-100">{c.area}</div>
                          <span
                            className={`inline-block mt-0.5 px-1.5 py-0.2 rounded text-[10px] font-bold ${
                              c.segment === 'VIP'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : c.segment === 'Repeat'
                                ? 'bg-cyan-500/20 text-cyan-300'
                                : c.segment === 'Regular'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-gray-500/20 text-gray-300'
                            }`}
                          >
                            {c.customerType.toUpperCase()} · {c.segment}
                          </span>
                        </td>
                        <td className="py-2 px-2 text-right font-mono">{c.periodInvoices}</td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-white">{fmtRs(c.periodBilled)}</td>
                        <td className="py-2 px-2 text-right font-mono text-emerald-300">{fmtRs(c.periodPaid)}</td>
                        <td className="py-2 px-2 text-right font-mono text-cyan-300">{fmtRs(c.avgOrderValue)}</td>
                        <td className="py-2 px-2 text-right font-mono text-amber-300 font-semibold">{fmtRs(c.totalOutstanding)}</td>
                        <td className="py-2 px-2 text-right font-mono text-rose-300">{fmtRs(c.overdueAmount)}</td>
                        <td className="py-2 px-2 text-right">
                          {c.creditLimit > 0 ? (
                            <>
                              <div className="text-[11px] font-mono text-teal-200">{fmtPct(c.creditUtilizationPct)}</div>
                              <div className="w-16 h-1.5 bg-[#041917] rounded-full overflow-hidden ml-auto mt-0.5">
                                <div
                                  className={`h-full ${c.creditUtilizationPct >= 85 ? 'bg-rose-500' : 'bg-emerald-500'}`}
                                  style={{ width: `${Math.min(100, c.creditUtilizationPct)}%` }}
                                />
                              </div>
                            </>
                          ) : (
                            <span className="text-[10px] text-[#8fa89e]">Cash</span>
                          )}
                        </td>
                      </tr>
                    ))}
                    {filteredCustomers.length === 0 && (
                      <tr>
                        <td colSpan={9} className="py-10 text-center text-[#8fa89e]">
                          No customers match the selected filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {filteredCustomers.length > 0 && (
                    <tfoot>
                      <tr className="bg-[#041917] font-bold text-white border-t-2 border-[#164e48]">
                        <td colSpan={2} className="py-2.5 px-2">TOTAL ({filteredCustomers.length} Accounts)</td>
                        <td className="py-2.5 px-2 text-right font-mono">{leaderboardTotals.bills}</td>
                        <td className="py-2.5 px-2 text-right font-mono">{fmtRs(leaderboardTotals.billed)}</td>
                        <td className="py-2.5 px-2 text-right font-mono text-emerald-300">{fmtRs(leaderboardTotals.paid)}</td>
                        <td />
                        <td className="py-2.5 px-2 text-right font-mono text-amber-300">{fmtRs(leaderboardTotals.outstanding)}</td>
                        <td className="py-2.5 px-2 text-right font-mono text-rose-300">{fmtRs(leaderboardTotals.overdue)}</td>
                        <td />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          )}

          {/* ══════════════ TAB 3: AR AGING SCHEDULE ══════════════ */}
          {activeTab === 'aging' && (
            <div className="content-panel p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-white">Accounts Receivable Aging Schedule</h3>
                  <p className="text-[11px] text-[#8fa89e]">Open customer credit exposure broken into 0–30, 31–60, 61–90 &amp; 90+ day buckets</p>
                </div>
                <Link
                  to="/finance/receive-payments"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
                >
                  Receive Customer Payment <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                      <th className="py-2.5 px-2">Customer</th>
                      <th className="py-2.5 px-2 text-right">Open Bills</th>
                      <th className="py-2.5 px-2 text-right">Oldest</th>
                      <th className="py-2.5 px-2 text-right">0–30 Days</th>
                      <th className="py-2.5 px-2 text-right">31–60 Days</th>
                      <th className="py-2.5 px-2 text-right">61–90 Days</th>
                      <th className="py-2.5 px-2 text-right">90+ Days</th>
                      <th className="py-2.5 px-2 text-right">Total AR</th>
                      <th className="py-2.5 px-2 text-right">Overdue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAgingRows.map((a) => (
                      <tr key={a.customerId} className="border-b border-[#164e48]/40 hover:bg-[#0d3b35]/40">
                        <td className="py-2 px-2">
                          <div className="font-semibold text-white">{a.customerName}</div>
                          <div className="text-[10px] text-[#8fa89e]">{a.customerCode} · {a.phone}</div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono">{a.openInvoiceCount}</td>
                        <td className="py-2 px-2 text-right font-mono text-teal-200">{a.oldestInvoiceDays}d</td>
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
                          No open receivable balances matching current filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {filteredAgingRows.length > 0 && (
                    <tfoot>
                      <tr className="bg-[#041917] font-bold text-white border-t-2 border-[#164e48]">
                        <td colSpan={3} className="py-2.5 px-2">TOTAL AR ({filteredAgingRows.length} Accounts)</td>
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

          {/* ══════════════ TAB 4: SEGMENTS & AREAS ══════════════ */}
          {activeTab === 'segments' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="content-panel p-4">
                <div className="flex items-center gap-2 mb-3">
                  <Layers className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-sm font-bold text-white">Breakdown by Customer Type</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                        <th className="py-2 px-2">Type</th>
                        <th className="py-2 px-2 text-right">Accounts</th>
                        <th className="py-2 px-2 text-right">Active</th>
                        <th className="py-2 px-2 text-right">Period Billed</th>
                        <th className="py-2 px-2 text-right">AR Balance</th>
                        <th className="py-2 px-2 text-right">Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dataset.typeBreakdown.map((t) => (
                        <tr key={t.name} className="border-b border-[#164e48]/40">
                          <td className="py-2 px-2 font-semibold text-white">{t.name}</td>
                          <td className="py-2 px-2 text-right font-mono">{t.customerCount}</td>
                          <td className="py-2 px-2 text-right font-mono text-teal-200">{t.activeBuyers}</td>
                          <td className="py-2 px-2 text-right font-mono font-bold text-white">{fmtRs(t.periodBilled)}</td>
                          <td className="py-2 px-2 text-right font-mono text-amber-300">{fmtRs(t.totalOutstanding)}</td>
                          <td className="py-2 px-2 text-right font-mono text-cyan-300">{fmtPct(t.sharePct)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="content-panel p-4">
                <div className="flex items-center gap-2 mb-3">
                  <MapPin className="w-4 h-4 text-cyan-400" />
                  <h3 className="text-sm font-bold text-white">Breakdown by Geographic Area / Region</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                        <th className="py-2 px-2">Area / City</th>
                        <th className="py-2 px-2 text-right">Accounts</th>
                        <th className="py-2 px-2 text-right">Active</th>
                        <th className="py-2 px-2 text-right">Period Billed</th>
                        <th className="py-2 px-2 text-right">AR Balance</th>
                        <th className="py-2 px-2 text-right">Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dataset.areaBreakdown.map((a) => (
                        <tr key={a.name} className="border-b border-[#164e48]/40">
                          <td className="py-2 px-2 font-semibold text-white">{a.name}</td>
                          <td className="py-2 px-2 text-right font-mono">{a.customerCount}</td>
                          <td className="py-2 px-2 text-right font-mono text-teal-200">{a.activeBuyers}</td>
                          <td className="py-2 px-2 text-right font-mono font-bold text-white">{fmtRs(a.periodBilled)}</td>
                          <td className="py-2 px-2 text-right font-mono text-amber-300">{fmtRs(a.totalOutstanding)}</td>
                          <td className="py-2 px-2 text-right font-mono text-cyan-300">{fmtPct(a.sharePct)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ══════════════ TAB 5: RECEIPTS HISTORY ══════════════ */}
          {activeTab === 'receipts' && (
            <div className="content-panel p-4">
              <div className="mb-3">
                <h3 className="text-sm font-bold text-white">Customer Payment Receipts ({filteredReceipts.length})</h3>
                <p className="text-[11px] text-[#8fa89e]">AR settlements received via Cash, Bank Transfer, Card &amp; Cheque in selected window</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                      <th className="py-2.5 px-2">Receipt #</th>
                      <th className="py-2.5 px-2">Date</th>
                      <th className="py-2.5 px-2">Customer</th>
                      <th className="py-2.5 px-2">Method</th>
                      <th className="py-2.5 px-2 text-right">Amount</th>
                      <th className="py-2.5 px-2 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredReceipts.map((r) => (
                      <tr key={r.id} className="border-b border-[#164e48]/40">
                        <td className="py-2 px-2 font-bold text-white">{r.receipt_number}</td>
                        <td className="py-2 px-2 font-mono text-teal-200">{(r.receipt_date || '').slice(0, 10)}</td>
                        <td className="py-2 px-2 text-white">{r.customer?.name || r.customer_id}</td>
                        <td className="py-2 px-2 uppercase text-cyan-200">{r.payment_method.replaceAll('_', ' ')}</td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-emerald-300">{fmtRs(Number(r.amount || 0))}</td>
                        <td className="py-2 px-2 text-center">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-500/20 text-emerald-300">
                            {r.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {filteredReceipts.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-[#8fa89e]">
                          No customer payment receipts recorded in this date range.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ══════════════ TAB 6: ADVANCE ORDERS ══════════════ */}
          {activeTab === 'orders' && (
            <div className="content-panel p-4">
              <div className="mb-3">
                <h3 className="text-sm font-bold text-white">Customer Advance Orders &amp; Deliveries ({filteredOrders.length})</h3>
                <p className="text-[11px] text-[#8fa89e]">Booked customer orders, deposit advances &amp; fulfillment progress</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                      <th className="py-2.5 px-2">Order #</th>
                      <th className="py-2.5 px-2">Date</th>
                      <th className="py-2.5 px-2">Customer</th>
                      <th className="py-2.5 px-2">Delivery Type</th>
                      <th className="py-2.5 px-2 text-right">Order Total</th>
                      <th className="py-2.5 px-2 text-right">Advance Paid</th>
                      <th className="py-2.5 px-2 text-right">Balance Due</th>
                      <th className="py-2.5 px-2 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredOrders.map((o) => (
                      <tr key={o.id} className="border-b border-[#164e48]/40">
                        <td className="py-2 px-2 font-bold text-white">{o.order_number}</td>
                        <td className="py-2 px-2 font-mono text-teal-200">{(o.order_date || '').slice(0, 10)}</td>
                        <td className="py-2 px-2 text-white">{o.customer?.name || o.customer_id}</td>
                        <td className="py-2 px-2 text-cyan-200 capitalize">{o.delivery_type.replaceAll('_', ' ')}</td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-white">{fmtRs(Number(o.grand_total || 0))}</td>
                        <td className="py-2 px-2 text-right font-mono text-emerald-300">{fmtRs(Number(o.advance_paid || 0))}</td>
                        <td className="py-2 px-2 text-right font-mono text-amber-300">{fmtRs(Number(o.balance_amount || 0))}</td>
                        <td className="py-2 px-2 text-center">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-cyan-500/20 text-cyan-300">
                            {o.order_status.replaceAll('_', ' ')}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {filteredOrders.length === 0 && (
                      <tr>
                        <td colSpan={8} className="py-10 text-center text-[#8fa89e]">
                          No customer advance orders in the selected date range.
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

      {/* ── Slide-Over Customer Profile Drawer ─────────────────────────────── */}
      {selectedCustomer && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex justify-end no-print">
          <div className="w-full max-w-xl bg-[#071d1a] border-l border-[#164e48] h-full overflow-y-auto p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between border-b border-[#164e48] pb-4">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-emerald-400 font-bold">
                  {selectedCustomer.customerType.toUpperCase()} · {selectedCustomer.segment} Customer
                </div>
                <h2 className="text-xl font-black text-white mt-0.5">{selectedCustomer.customerName}</h2>
                <p className="text-xs text-[#8fa89e] mt-1">
                  {selectedCustomer.customerCode} · {selectedCustomer.phone} · {selectedCustomer.area}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCustomer(null)}
                className="p-2 rounded-lg bg-[#041917] hover:bg-[#0d3b35] text-teal-200 cursor-pointer"
                aria-label="Close customer drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3">
                <div className="text-[10px] uppercase text-[#8fa89e]">Period Revenue</div>
                <div className="text-sm font-black font-mono text-white mt-1">{fmtRs(selectedCustomer.periodBilled)}</div>
                <div className="text-[11px] text-[#8fa89e]">{selectedCustomer.periodInvoices} bills · {fmtQty(selectedCustomer.periodUnits)} units</div>
              </div>
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3">
                <div className="text-[10px] uppercase text-[#8fa89e]">Period Collected</div>
                <div className="text-sm font-black font-mono text-emerald-300 mt-1">{fmtRs(selectedCustomer.periodPaid)}</div>
                <div className="text-[11px] text-[#8fa89e]">Avg Bill: {fmtRs(selectedCustomer.avgOrderValue)}</div>
              </div>
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3">
                <div className="text-[10px] uppercase text-[#8fa89e]">Live Total Outstanding AR</div>
                <div className="text-sm font-black font-mono text-amber-300 mt-1">{fmtRs(selectedCustomer.totalOutstanding)}</div>
                <div className="text-[11px] text-rose-300">Overdue: {fmtRs(selectedCustomer.overdueAmount)}</div>
              </div>
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3">
                <div className="text-[10px] uppercase text-[#8fa89e]">Credit Terms &amp; Limit</div>
                <div className="text-sm font-black font-mono text-cyan-300 mt-1">{fmtRs(selectedCustomer.creditLimit)}</div>
                <div className="text-[11px] text-[#8fa89e]">{selectedCustomer.creditDays} days · Used {fmtPct(selectedCustomer.creditUtilizationPct)}</div>
              </div>
            </div>

            <div className="bg-[#041917] border border-[#164e48] rounded-xl p-4 space-y-2">
              <div className="text-xs uppercase font-bold text-teal-300">Aging Bucket Breakdown</div>
              <div className="grid grid-cols-4 gap-2 text-xs font-mono">
                <div>
                  <div className="text-[10px] text-[#8fa89e]">0–30 Days</div>
                  <div className="text-white font-bold">{fmtRs(selectedCustomer.bucket0_30)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[#8fa89e]">31–60 Days</div>
                  <div className="text-amber-200 font-bold">{fmtRs(selectedCustomer.bucket31_60)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[#8fa89e]">61–90 Days</div>
                  <div className="text-amber-300 font-bold">{fmtRs(selectedCustomer.bucket61_90)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[#8fa89e]">90+ Days</div>
                  <div className="text-rose-300 font-bold">{fmtRs(selectedCustomer.bucket90Plus)}</div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#164e48]">
              <div className="flex items-center gap-3">
                <Link
                  to="/customers/statement"
                  className="inline-flex items-center gap-1 text-xs font-bold text-emerald-300 hover:text-emerald-200"
                >
                  Customer Statement <ExternalLink className="w-3.5 h-3.5" />
                </Link>
                <Link
                  to="/finance/receivables"
                  className="inline-flex items-center gap-1 text-xs font-bold text-cyan-300 hover:text-cyan-200"
                >
                  Receive Payment <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCustomer(null)}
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
