import React, { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import * as XLSX from 'xlsx'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import {
  BarChart,
  Bar,
  ComposedChart,
  Line,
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
  TrendingUp,
  Calendar,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  RefreshCw,
  Search,
  Wallet,
  CreditCard,
  Receipt,
  Package,
  Users,
  Store,
  RotateCcw,
  Percent,
  Layers,
  Award,
  ArrowUpDown,
  X,
  ExternalLink,
  Clock,
  Tag,
} from 'lucide-react'
import {
  fetchSalesReportData,
  type SalesReportInvoiceRow,
  type SalesReportPaymentFilter,
  type SalesReportStatusFilter,
} from '../services/salesReportsService'
import { fetchBranchesLookup } from '../services/orderService'
import { colomboNow } from '../lib/dates'

type SalesTab =
  | 'overview'
  | 'invoices'
  | 'products'
  | 'categories'
  | 'customers'
  | 'staff'
  | 'returns'

type DatePreset = 'today' | 'yesterday' | 'week' | 'month' | 'last_month' | 'year'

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

const PAYMENT_COLORS = ['#10b981', '#06b6d4', '#f59e0b', '#8b5cf6', '#f43f5e']

function tooltipRsFormatter(value: unknown): string {
  return fmtRs(Number(value || 0))
}

export const SalesReportsPage: React.FC = () => {
  const now = colomboNow()
  const todayStr = now.format('YYYY-MM-DD')
  const monthStartStr = now.startOf('month').format('YYYY-MM-DD')

  const [dateFrom, setDateFrom] = useState<string>(monthStartStr)
  const [dateTo, setDateTo] = useState<string>(todayStr)
  const [activePreset, setActivePreset] = useState<DatePreset | null>('month')
  const [branchFilter, setBranchFilter] = useState<string>('all')
  const [paymentFilter, setPaymentFilter] = useState<SalesReportPaymentFilter>('all')
  const [statusFilter, setStatusFilter] = useState<SalesReportStatusFilter>('active')
  const [searchTerm, setSearchTerm] = useState<string>('')
  const [activeTab, setActiveTab] = useState<SalesTab>('overview')
  const [selectedInvoice, setSelectedInvoice] = useState<SalesReportInvoiceRow | null>(null)
  const [invoiceSort, setInvoiceSort] = useState<{
    key: 'date' | 'grandTotal' | 'grossProfit' | 'receivedAmount'
    dir: 'asc' | 'desc'
  }>({ key: 'date', dir: 'desc' })
  const [productSort, setProductSort] = useState<{
    key: 'netRevenue' | 'qtySold' | 'grossProfit' | 'marginPct'
    dir: 'asc' | 'desc'
  }>({ key: 'netRevenue', dir: 'desc' })

  const { data: branches = [] } = useQuery({
    queryKey: ['sales-reports-branches'],
    queryFn: fetchBranchesLookup,
  })

  const selectedBranchName = useMemo(() => {
    if (branchFilter === 'all') return 'All Branches (Consolidated)'
    const found = (branches as Array<{ id: string; name: string }>).find((b) => b.id === branchFilter)
    return found?.name || branchFilter
  }, [branchFilter, branches])

  const reportQuery = useQuery({
    queryKey: ['sales-reports-dataset', dateFrom, dateTo, branchFilter, paymentFilter, statusFilter],
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: () =>
      fetchSalesReportData({
        dateFrom,
        dateTo,
        branchId: branchFilter,
        paymentMethod: paymentFilter,
        status: statusFilter,
      }),
  })

  const applyPreset = (preset: DatePreset) => {
    const ref = colomboNow()
    setActivePreset(preset)
    if (preset === 'today') {
      const s = ref.format('YYYY-MM-DD')
      setDateFrom(s)
      setDateTo(s)
    } else if (preset === 'yesterday') {
      const y = ref.subtract(1, 'day').format('YYYY-MM-DD')
      setDateFrom(y)
      setDateTo(y)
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
    } else if (preset === 'year') {
      setDateFrom(ref.startOf('year').format('YYYY-MM-DD'))
      setDateTo(ref.format('YYYY-MM-DD'))
    }
  }

  const dataset = reportQuery.data

  const q = searchTerm.trim().toLowerCase()

  const filteredInvoices = useMemo(() => {
    const list = dataset?.invoices ?? []
    const matched = q
      ? list.filter(
          (inv) =>
            inv.invoiceNumber.toLowerCase().includes(q) ||
            inv.customerName.toLowerCase().includes(q) ||
            inv.customerCode.toLowerCase().includes(q) ||
            inv.branchName.toLowerCase().includes(q) ||
            inv.cashierName.toLowerCase().includes(q)
        )
      : list

    return [...matched].sort((a, b) => {
      const mult = invoiceSort.dir === 'asc' ? 1 : -1
      if (invoiceSort.key === 'date') {
        return a.date.localeCompare(b.date) * mult || a.invoiceNumber.localeCompare(b.invoiceNumber) * mult
      }
      return (a[invoiceSort.key] - b[invoiceSort.key]) * mult
    })
  }, [dataset?.invoices, q, invoiceSort])

  const filteredProducts = useMemo(() => {
    const list = dataset?.productSales ?? []
    const matched = q
      ? list.filter(
          (p) =>
            p.productName.toLowerCase().includes(q) ||
            p.sku.toLowerCase().includes(q) ||
            p.categoryName.toLowerCase().includes(q) ||
            p.brandName.toLowerCase().includes(q) ||
            p.variantName.toLowerCase().includes(q)
        )
      : list

    return [...matched].sort((a, b) => {
      const mult = productSort.dir === 'asc' ? 1 : -1
      return (a[productSort.key] - b[productSort.key]) * mult
    })
  }, [dataset?.productSales, q, productSort])

  const filteredCustomers = useMemo(() => {
    const list = dataset?.customerSales ?? []
    if (!q) return list
    return list.filter(
      (c) =>
        c.customerName.toLowerCase().includes(q) ||
        c.customerCode.toLowerCase().includes(q) ||
        c.customerPhone.toLowerCase().includes(q)
    )
  }, [dataset?.customerSales, q])

  const filteredReturns = useMemo(() => {
    const list = dataset?.returns ?? []
    if (!q) return list
    return list.filter(
      (r) =>
        (r.return_number || '').toLowerCase().includes(q) ||
        (r.invoice_number || '').toLowerCase().includes(q) ||
        (r.customer_name || '').toLowerCase().includes(q) ||
        (r.reason || '').toLowerCase().includes(q)
    )
  }, [dataset?.returns, q])

  const topDiscountInvoices = useMemo(() => {
    return [...(dataset?.invoices ?? [])]
      .filter((inv) => inv.discountTotal > 0)
      .sort((a, b) => b.discountTotal - a.discountTotal)
      .slice(0, 20)
  }, [dataset?.invoices])

  const paymentMixData = useMemo(() => {
    const kpis = dataset?.kpis
    if (!kpis) return []
    return [
      { name: 'Cash', value: kpis.cashTotal },
      { name: 'Card', value: kpis.cardTotal },
      { name: 'Cheque', value: kpis.chequeTotal },
      { name: 'Bank Transfer', value: kpis.bankTotal },
      { name: 'Credit', value: kpis.creditTotal },
    ].filter((item) => item.value > 0)
  }, [dataset?.kpis])

  const kpis = dataset?.kpis

  const invoiceTotals = useMemo(() => {
    return filteredInvoices.reduce(
      (acc, r) => ({
        units: acc.units + r.unitsSold,
        discount: acc.discount + r.discountTotal,
        grandTotal: acc.grandTotal + r.grandTotal,
        cash: acc.cash + r.cashAmount,
        card: acc.card + r.cardAmount,
        cheque: acc.cheque + r.chequeAmount,
        bank: acc.bank + r.bankAmount,
        received: acc.received + r.receivedAmount,
        credit: acc.credit + r.creditAmount,
        cogs: acc.cogs + r.cogs,
        profit: acc.profit + r.grossProfit,
      }),
      {
        units: 0,
        discount: 0,
        grandTotal: 0,
        cash: 0,
        card: 0,
        cheque: 0,
        bank: 0,
        received: 0,
        credit: 0,
        cogs: 0,
        profit: 0,
      }
    )
  }, [filteredInvoices])

  // ── Exports ─────────────────────────────────────────────────────────────────
  const handleExportExcel = () => {
    if (!dataset) return
    const wb = XLSX.utils.book_new()

    const summaryRows = [
      { Metric: 'Report Period', Value: `${dateFrom} to ${dateTo}` },
      { Metric: 'Branch Scope', Value: selectedBranchName },
      { Metric: 'Gross Sales', Value: dataset.kpis.grossSales },
      { Metric: 'Total Discounts', Value: dataset.kpis.totalDiscounts },
      { Metric: 'Sales Returns', Value: dataset.kpis.salesReturnsTotal },
      { Metric: 'Net Sales', Value: dataset.kpis.netSales },
      { Metric: 'Estimated COGS', Value: dataset.kpis.estimatedCogs },
      { Metric: 'Gross Profit', Value: dataset.kpis.grossProfit },
      { Metric: 'Gross Margin (%)', Value: Number(dataset.kpis.grossMarginPct.toFixed(2)) },
      { Metric: 'Total Collected', Value: dataset.kpis.totalCollected },
      { Metric: 'Outstanding Credit', Value: dataset.kpis.outstandingCredit },
      { Metric: 'Collection Rate (%)', Value: Number(dataset.kpis.collectionRatePct.toFixed(2)) },
      { Metric: 'Invoices Count', Value: dataset.kpis.invoiceCount },
      { Metric: 'Units Sold', Value: dataset.kpis.totalUnitsSold },
      { Metric: 'Average Bill Value', Value: Number(dataset.kpis.averageBillValue.toFixed(2)) },
      { Metric: 'Cash Total', Value: dataset.kpis.cashTotal },
      { Metric: 'Card Total', Value: dataset.kpis.cardTotal },
      { Metric: 'Cheque Total', Value: dataset.kpis.chequeTotal },
      { Metric: 'Bank Transfer Total', Value: dataset.kpis.bankTotal },
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Summary')

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        dataset.dailyTrend.map((d) => ({
          Date: d.date,
          Invoices: d.invoices,
          Units: d.units,
          GrossSales: d.grossSales,
          Returns: d.returns,
          NetSales: d.netSales,
          COGS: d.cogs,
          GrossProfit: d.grossProfit,
          Cash: d.cash,
          Card: d.card,
          Cheque: d.cheque,
          Bank: d.bank,
          Credit: d.credit,
        }))
      ),
      'Daily Trend'
    )

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        filteredInvoices.map((inv) => ({
          InvoiceNo: inv.invoiceNumber,
          Date: inv.date,
          Time: inv.time,
          Customer: inv.customerName,
          Branch: inv.branchName,
          Cashier: inv.cashierName,
          Units: inv.unitsSold,
          Discount: inv.discountTotal,
          TotalBill: inv.grandTotal,
          Cash: inv.cashAmount,
          Card: inv.cardAmount,
          Cheque: inv.chequeAmount,
          Bank: inv.bankAmount,
          Collected: inv.receivedAmount,
          CreditBalance: inv.creditAmount,
          COGS: inv.cogs,
          GrossProfit: inv.grossProfit,
          MarginPct: Number(inv.marginPct.toFixed(2)),
          PaymentStatus: inv.paymentStatus,
        }))
      ),
      'Invoices'
    )

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        filteredProducts.map((p) => ({
          SKU: p.sku,
          Product: p.productName,
          Variant: p.variantName,
          Category: p.categoryName,
          Brand: p.brandName,
          QtySold: p.qtySold,
          NetRevenue: p.netRevenue,
          COGS: p.cogs,
          GrossProfit: p.grossProfit,
          MarginPct: Number(p.marginPct.toFixed(2)),
          SharePct: Number(p.sharePct.toFixed(2)),
        }))
      ),
      'Products'
    )

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        filteredCustomers.map((c) => ({
          Customer: c.customerName,
          Code: c.customerCode,
          Phone: c.customerPhone,
          Invoices: c.invoiceCount,
          Units: c.unitsSold,
          TotalBilled: c.totalBilled,
          TotalPaid: c.totalPaid,
          Outstanding: c.outstandingBalance,
          Discounts: c.totalDiscount,
          AvgOrderValue: Number(c.avgOrderValue.toFixed(2)),
          LastPurchase: c.lastPurchaseDate,
        }))
      ),
      'Customers'
    )

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        filteredReturns.map((r) => ({
          ReturnNo: r.return_number,
          Date: (r.return_date || '').slice(0, 10),
          OriginalInvoice: r.invoice_number || '—',
          Customer: r.customer_name || '—',
          Reason: r.reason || '—',
          ReturnTotal: Number(r.grand_total || 0),
          RefundAmount: Number(r.refund_amount || 0),
          Status: r.status,
        }))
      ),
      'Returns'
    )

    XLSX.writeFile(wb, `baby-bloom-sales-report_${dateFrom}_to_${dateTo}.xlsx`)
  }

  const handleExportCsv = () => {
    if (!dataset) return
    let headers: string[]
    let rows: string[][]

    if (activeTab === 'products') {
      headers = ['SKU', 'Product', 'Variant', 'Category', 'Brand', 'Qty Sold', 'Net Revenue', 'COGS', 'Gross Profit', 'Margin %']
      rows = filteredProducts.map((p) => [
        `"${p.sku}"`,
        `"${p.productName.replace(/"/g, '""')}"`,
        `"${p.variantName.replace(/"/g, '""')}"`,
        `"${p.categoryName.replace(/"/g, '""')}"`,
        `"${p.brandName.replace(/"/g, '""')}"`,
        p.qtySold.toFixed(2),
        p.netRevenue.toFixed(2),
        p.cogs.toFixed(2),
        p.grossProfit.toFixed(2),
        p.marginPct.toFixed(2),
      ])
    } else if (activeTab === 'customers') {
      headers = ['Customer', 'Code', 'Invoices', 'Units', 'Total Billed', 'Paid', 'Outstanding', 'Avg Order Value', 'Last Purchase']
      rows = filteredCustomers.map((c) => [
        `"${c.customerName.replace(/"/g, '""')}"`,
        `"${c.customerCode}"`,
        String(c.invoiceCount),
        c.unitsSold.toFixed(2),
        c.totalBilled.toFixed(2),
        c.totalPaid.toFixed(2),
        c.outstandingBalance.toFixed(2),
        c.avgOrderValue.toFixed(2),
        c.lastPurchaseDate,
      ])
    } else if (activeTab === 'returns') {
      headers = ['Return No', 'Date', 'Original Invoice', 'Customer', 'Reason', 'Return Total', 'Refund Amount', 'Status']
      rows = filteredReturns.map((r) => [
        `"${r.return_number}"`,
        (r.return_date || '').slice(0, 10),
        `"${r.invoice_number || '—'}"`,
        `"${(r.customer_name || '—').replace(/"/g, '""')}"`,
        `"${(r.reason || '—').replace(/"/g, '""')}"`,
        Number(r.grand_total || 0).toFixed(2),
        Number(r.refund_amount || 0).toFixed(2),
        r.status,
      ])
    } else {
      headers = ['Date', 'Invoice No', 'Customer', 'Branch', 'Cashier', 'Units', 'Discount', 'Grand Total', 'Collected', 'Credit', 'Profit', 'Status']
      rows = filteredInvoices.map((inv) => [
        inv.date,
        `"${inv.invoiceNumber}"`,
        `"${inv.customerName.replace(/"/g, '""')}"`,
        `"${inv.branchName.replace(/"/g, '""')}"`,
        `"${inv.cashierName.replace(/"/g, '""')}"`,
        inv.unitsSold.toFixed(2),
        inv.discountTotal.toFixed(2),
        inv.grandTotal.toFixed(2),
        inv.receivedAmount.toFixed(2),
        inv.creditAmount.toFixed(2),
        inv.grossProfit.toFixed(2),
        inv.paymentStatus,
      ])
    }

    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `sales-report-${activeTab}_${dateFrom}_to_${dateTo}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleExportPdf = () => {
    if (!dataset) return
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
    doc.setFontSize(15)
    doc.text('Baby Bloom — Sales Reports & Revenue Analytics', 14, 14)
    doc.setFontSize(9)
    doc.setTextColor(90, 90, 90)
    doc.text(
      `Period: ${dateFrom} to ${dateTo}   |   Branch: ${selectedBranchName}   |   Generated: ${colomboNow().format('YYYY-MM-DD HH:mm')}`,
      14,
      20
    )

    autoTable(doc, {
      startY: 25,
      head: [['Gross Sales', 'Sales Returns', 'Net Sales', 'Est. COGS', 'Gross Profit', 'Collected', 'Outstanding Credit', 'Invoices']],
      body: [
        [
          fmtRs(dataset.kpis.grossSales),
          fmtRs(dataset.kpis.salesReturnsTotal),
          fmtRs(dataset.kpis.netSales),
          fmtRs(dataset.kpis.estimatedCogs),
          `${fmtRs(dataset.kpis.grossProfit)} (${fmtPct(dataset.kpis.grossMarginPct)})`,
          fmtRs(dataset.kpis.totalCollected),
          fmtRs(dataset.kpis.outstandingCredit),
          `${dataset.kpis.invoiceCount} (${dataset.kpis.totalUnitsSold} units)`,
        ],
      ],
      theme: 'grid',
      styles: { fontSize: 8 },
      headStyles: { fillColor: [6, 95, 70] },
    })

    const lastY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 45

    if (activeTab === 'products') {
      autoTable(doc, {
        startY: lastY + 6,
        head: [['SKU', 'Product', 'Category', 'Brand', 'Qty Sold', 'Net Revenue', 'COGS', 'Gross Profit', 'Margin %']],
        body: filteredProducts.slice(0, 60).map((p) => [
          p.sku,
          p.productName,
          p.categoryName,
          p.brandName,
          fmtQty(p.qtySold),
          fmtRs(p.netRevenue),
          fmtRs(p.cogs),
          fmtRs(p.grossProfit),
          fmtPct(p.marginPct),
        ]),
        styles: { fontSize: 7.5 },
        headStyles: { fillColor: [15, 118, 110] },
      })
    } else if (activeTab === 'customers') {
      autoTable(doc, {
        startY: lastY + 6,
        head: [['Customer', 'Code', 'Invoices', 'Units', 'Total Billed', 'Paid', 'Outstanding', 'Avg Order Value', 'Last Purchase']],
        body: filteredCustomers.slice(0, 60).map((c) => [
          c.customerName,
          c.customerCode,
          String(c.invoiceCount),
          fmtQty(c.unitsSold),
          fmtRs(c.totalBilled),
          fmtRs(c.totalPaid),
          fmtRs(c.outstandingBalance),
          fmtRs(c.avgOrderValue),
          c.lastPurchaseDate,
        ]),
        styles: { fontSize: 7.5 },
        headStyles: { fillColor: [15, 118, 110] },
      })
    } else {
      autoTable(doc, {
        startY: lastY + 6,
        head: [['Date', 'Invoice #', 'Customer', 'Branch', 'Cashier', 'Discount', 'Grand Total', 'Collected', 'Credit', 'Profit', 'Status']],
        body: filteredInvoices.slice(0, 60).map((inv) => [
          inv.date,
          inv.invoiceNumber,
          inv.customerName,
          inv.branchName,
          inv.cashierName,
          fmtRs(inv.discountTotal),
          fmtRs(inv.grandTotal),
          fmtRs(inv.receivedAmount),
          fmtRs(inv.creditAmount),
          fmtRs(inv.grossProfit),
          inv.paymentStatus.toUpperCase(),
        ]),
        styles: { fontSize: 7.5 },
        headStyles: { fillColor: [15, 118, 110] },
      })
    }

    doc.save(`baby-bloom-sales-report_${dateFrom}_to_${dateTo}.pdf`)
  }

  const toggleInvoiceSort = (key: 'date' | 'grandTotal' | 'grossProfit' | 'receivedAmount') => {
    setInvoiceSort((prev) =>
      prev.key === key ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: 'desc' }
    )
  }

  const toggleProductSort = (key: 'netRevenue' | 'qtySold' | 'grossProfit' | 'marginPct') => {
    setProductSort((prev) =>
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
            <span aria-current="page">Sales Reports</span>
          </nav>
          <h1 className="flex items-center gap-2.5">
            <TrendingUp className="w-7 h-7 text-emerald-400" />
            Sales Reports &amp; Revenue Analytics
          </h1>
          <p>
            Live POS &amp; invoice performance across products, categories, brands, customers, cashiers, branches &amp; returns.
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

      {/* ── Print Header (Only visible in print) ──────────────────────────── */}
      <div className="hidden print:block mb-4 border-b border-gray-300 pb-3">
        <h2 className="text-xl font-bold text-black">Baby Bloom — Sales Reports &amp; Revenue Analytics</h2>
        <p className="text-xs text-gray-700">
          Period: {dateFrom} to {dateTo} · Branch: {selectedBranchName} · Generated: {colomboNow().format('YYYY-MM-DD HH:mm')}
        </p>
      </div>

      {/* ── Filter Bar ─────────────────────────────────────────────────────── */}
      <div className="content-panel p-4 space-y-3 no-print">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#164e48]/70">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] uppercase tracking-wider font-bold text-teal-300/80 mr-1 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5" /> Quick Period:
            </span>
            {(
              [
                ['today', 'Today'],
                ['yesterday', 'Yesterday'],
                ['week', 'Last 7 Days'],
                ['month', 'This Month'],
                ['last_month', 'Last Month'],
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
            {selectedBranchName} · <strong className="text-white">{kpis?.invoiceCount ?? 0}</strong> invoices · {dateFrom} → {dateTo}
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
            <label className="block text-[10px] uppercase font-bold text-[#8fa89e] mb-1">Payment Mode</label>
            <select
              value={paymentFilter}
              onChange={(e) => setPaymentFilter(e.target.value as SalesReportPaymentFilter)}
              className="w-full bg-[#041917] border border-[#164e48] rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-teal-400"
            >
              <option value="all">All Modes</option>
              <option value="cash">Cash</option>
              <option value="card">Card</option>
              <option value="cheque">Cheque</option>
              <option value="bank_transfer">Bank Transfer</option>
              <option value="credit">Credit / Unpaid</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] uppercase font-bold text-[#8fa89e] mb-1">Status</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as SalesReportStatusFilter)}
              className="w-full bg-[#041917] border border-[#164e48] rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-teal-400"
            >
              <option value="active">All Posted Bills</option>
              <option value="paid">Paid in Full</option>
              <option value="partial">Partially Paid</option>
              <option value="unpaid">Unpaid Credit</option>
              <option value="cancelled">Cancelled / Voided</option>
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
                placeholder="Invoice, SKU, customer..."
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
            <span>Net Sales</span>
            <TrendingUp className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-lg font-black text-white mt-1 font-mono">{fmtRs(kpis?.netSales ?? 0)}</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Gross: <span className="text-teal-200">{fmtRs(kpis?.grossSales ?? 0)}</span>
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-cyan-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Gross Profit</span>
            <Award className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-lg font-black text-cyan-300 mt-1 font-mono">{fmtRs(kpis?.grossProfit ?? 0)}</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Margin: <strong className="text-white">{fmtPct(kpis?.grossMarginPct ?? 0)}</strong> · COGS {fmtRs(kpis?.estimatedCogs ?? 0)}
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-teal-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Collected Revenue</span>
            <Wallet className="w-4 h-4 text-teal-400" />
          </div>
          <div className="text-lg font-black text-emerald-300 mt-1 font-mono">{fmtRs(kpis?.totalCollected ?? 0)}</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Rate: <strong className="text-white">{fmtPct(kpis?.collectionRatePct ?? 0)}</strong> · Cash {fmtRs(kpis?.cashTotal ?? 0)}
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-amber-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Outstanding Credit</span>
            <CreditCard className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-lg font-black text-amber-300 mt-1 font-mono">{fmtRs(kpis?.outstandingCredit ?? 0)}</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Card: {fmtRs(kpis?.cardTotal ?? 0)} · Bank {fmtRs((kpis?.bankTotal ?? 0) + (kpis?.chequeTotal ?? 0))}
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-violet-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Invoices &amp; Units</span>
            <Receipt className="w-4 h-4 text-violet-400" />
          </div>
          <div className="text-lg font-black text-white mt-1 font-mono">
            {kpis?.invoiceCount ?? 0} <span className="text-xs font-semibold text-[#8fa89e]">({fmtQty(kpis?.totalUnitsSold ?? 0)} pcs)</span>
          </div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Avg Bill: <strong className="text-white">{fmtRs(kpis?.averageBillValue ?? 0)}</strong>
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-rose-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Returns &amp; Discounts</span>
            <RotateCcw className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-lg font-black text-rose-300 mt-1 font-mono">{fmtRs(kpis?.salesReturnsTotal ?? 0)}</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Disc: {fmtRs(kpis?.totalDiscounts ?? 0)} · Void: {kpis?.cancelledCount ?? 0}
          </div>
        </div>
      </div>

      {/* ── Navigation Tabs ────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#164e48] pb-2 no-print">
        {(
          [
            ['overview', 'Overview & Trends', TrendingUp],
            ['invoices', `Invoice Register (${filteredInvoices.length})`, Receipt],
            ['products', `Product & SKU (${filteredProducts.length})`, Package],
            ['categories', 'Category & Brand', Layers],
            ['customers', `Customers (${filteredCustomers.length})`, Users],
            ['staff', 'Cashier & Branch', Store],
            ['returns', `Returns & Discounts (${filteredReturns.length})`, Percent],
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

      {/* ── Loading State ──────────────────────────────────────────────────── */}
      {reportQuery.isLoading ? (
        <div className="content-panel p-12 text-center text-sm text-teal-200">
          Loading live sales analytics from invoices, items, returns &amp; payments...
        </div>
      ) : !dataset ? (
        <div className="content-panel p-12 text-center text-sm text-rose-300">
          Unable to load sales report data. Please click Refresh.
        </div>
      ) : (
        <>
          {/* ══════════════ TAB 1: OVERVIEW & TRENDS ══════════════ */}
          {activeTab === 'overview' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {/* Daily Sales & Profit Trend */}
                <div className="content-panel p-4 lg:col-span-2">
                  <div className="flex items-center justify-between mb-3">
                    <div>
                      <h3 className="text-sm font-bold text-white">Daily Net Sales &amp; Gross Profit Trend</h3>
                      <p className="text-[11px] text-[#8fa89e]">Net Revenue (bars) vs. Estimated Gross Profit (line)</p>
                    </div>
                  </div>
                  <div className="h-72 w-full">
                    {dataset.dailyTrend.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-xs text-[#8fa89e]">
                        No sales trend points for this date range.
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart data={dataset.dailyTrend}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#164e48" />
                          <XAxis dataKey="label" stroke="#8fa89e" tick={{ fontSize: 11 }} />
                          <YAxis stroke="#8fa89e" tick={{ fontSize: 11 }} />
                          <Tooltip
                            contentStyle={{ backgroundColor: '#041917', borderColor: '#164e48', borderRadius: 8, fontSize: 12 }}
                            formatter={tooltipRsFormatter}
                          />
                          <Legend wrapperStyle={{ fontSize: 12 }} />
                          <Bar dataKey="netSales" name="Net Sales (Rs.)" fill="#10b981" radius={[4, 4, 0, 0]} />
                          <Line type="monotone" dataKey="grossProfit" name="Gross Profit (Rs.)" stroke="#06b6d4" strokeWidth={2.5} dot={{ r: 3 }} />
                        </ComposedChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </div>

                {/* Payment Method Breakdown */}
                <div className="content-panel p-4 flex flex-col">
                  <h3 className="text-sm font-bold text-white">Tender &amp; Payment Mix</h3>
                  <p className="text-[11px] text-[#8fa89e] mb-2">Breakdown across Cash, Card, Cheque, Bank &amp; Credit</p>
                  <div className="h-52 w-full">
                    {paymentMixData.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-xs text-[#8fa89e]">
                        No payment records in selected period.
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <RechartsPieChart>
                          <Pie
                            data={paymentMixData}
                            dataKey="value"
                            nameKey="name"
                            cx="50%"
                            cy="50%"
                            innerRadius={48}
                            outerRadius={78}
                            paddingAngle={3}
                          >
                            {paymentMixData.map((entry, idx) => (
                              <Cell key={entry.name} fill={PAYMENT_COLORS[idx % PAYMENT_COLORS.length]} />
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
                    {paymentMixData.map((item, idx) => {
                      const totalTender = paymentMixData.reduce((acc, x) => acc + x.value, 0)
                      const share = totalTender > 0 ? (item.value / totalTender) * 100 : 0
                      return (
                        <div key={item.name} className="flex items-center justify-between text-xs">
                          <span className="flex items-center gap-2 text-teal-100">
                            <span
                              className="w-2.5 h-2.5 rounded-full inline-block"
                              style={{ backgroundColor: PAYMENT_COLORS[idx % PAYMENT_COLORS.length] }}
                            />
                            {item.name}
                          </span>
                          <span className="font-mono text-white">
                            {fmtRs(item.value)} <span className="text-[#8fa89e]">({fmtPct(share)})</span>
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>

              {/* Peak Store Hours + Branch Summary */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="content-panel p-4">
                  <div className="flex items-center gap-2 mb-3">
                    <Clock className="w-4 h-4 text-cyan-400" />
                    <div>
                      <h3 className="text-sm font-bold text-white">Hourly Traffic &amp; Peak Sales Windows (Colombo Time)</h3>
                      <p className="text-[11px] text-[#8fa89e]">Gross sales volume grouped by billing hour</p>
                    </div>
                  </div>
                  <div className="h-60 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={dataset.hourlyBreakdown}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#164e48" />
                        <XAxis dataKey="label" stroke="#8fa89e" tick={{ fontSize: 10 }} />
                        <YAxis stroke="#8fa89e" tick={{ fontSize: 11 }} />
                        <Tooltip
                          contentStyle={{ backgroundColor: '#041917', borderColor: '#164e48', borderRadius: 8, fontSize: 12 }}
                          formatter={tooltipRsFormatter}
                        />
                        <Bar dataKey="sales" name="Hourly Sales (Rs.)" fill="#06b6d4" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Top 5 Products Snapshot */}
                <div className="content-panel p-4">
                  <div className="flex items-center justify-between mb-3">
                    <div>
                      <h3 className="text-sm font-bold text-white">Top Selling SKUs</h3>
                      <p className="text-[11px] text-[#8fa89e]">Highest revenue products in selected period</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('products')}
                      className="text-xs font-semibold text-emerald-300 hover:text-emerald-200 cursor-pointer"
                    >
                      View all →
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                          <th className="py-2 pr-2">Product</th>
                          <th className="py-2 px-2 text-right">Qty</th>
                          <th className="py-2 px-2 text-right">Revenue</th>
                          <th className="py-2 pl-2 text-right">Profit</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dataset.productSales.slice(0, 6).map((p) => (
                          <tr key={p.key} className="border-b border-[#164e48]/40">
                            <td className="py-2 pr-2">
                              <div className="font-semibold text-white">{p.productName}</div>
                              <div className="text-[10px] text-[#8fa89e]">
                                {p.sku} · {p.categoryName}
                              </div>
                            </td>
                            <td className="py-2 px-2 text-right font-mono text-teal-200">{fmtQty(p.qtySold)}</td>
                            <td className="py-2 px-2 text-right font-mono text-white">{fmtRs(p.netRevenue)}</td>
                            <td className="py-2 pl-2 text-right font-mono text-emerald-300">{fmtRs(p.grossProfit)}</td>
                          </tr>
                        ))}
                        {dataset.productSales.length === 0 && (
                          <tr>
                            <td colSpan={4} className="py-6 text-center text-[#8fa89e]">
                              No itemized product sales found for this period.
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

          {/* ══════════════ TAB 2: INVOICE REGISTER ══════════════ */}
          {activeTab === 'invoices' && (
            <div className="content-panel p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-white">Invoice Register (Click any row for item breakdown)</h3>
                  <p className="text-[11px] text-[#8fa89e]">Complete bill-wise revenue, tender split, COGS &amp; margin</p>
                </div>
                <div className="text-xs text-[#8fa89e] font-mono">
                  {filteredInvoices.length} bills · Total {fmtRs(invoiceTotals.grandTotal)}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                      <th className="py-2.5 px-2">
                        <button type="button" onClick={() => toggleInvoiceSort('date')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                          Date <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2">Invoice #</th>
                      <th className="py-2.5 px-2">Customer</th>
                      <th className="py-2.5 px-2">Branch / Cashier</th>
                      <th className="py-2.5 px-2 text-right">Units</th>
                      <th className="py-2.5 px-2 text-right">Discount</th>
                      <th className="py-2.5 px-2 text-right">
                        <button type="button" onClick={() => toggleInvoiceSort('grandTotal')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                          Grand Total <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2 text-right">
                        <button type="button" onClick={() => toggleInvoiceSort('receivedAmount')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                          Collected <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2 text-right">Credit</th>
                      <th className="py-2.5 px-2 text-right">
                        <button type="button" onClick={() => toggleInvoiceSort('grossProfit')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                          Profit <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredInvoices.map((inv) => (
                      <tr
                        key={inv.id}
                        onClick={() => setSelectedInvoice(inv)}
                        className="border-b border-[#164e48]/40 hover:bg-[#0d3b35]/50 cursor-pointer transition"
                      >
                        <td className="py-2 px-2 whitespace-nowrap font-mono text-teal-200">
                          <div>{inv.date}</div>
                          <div className="text-[10px] text-[#8fa89e]">{inv.time}</div>
                        </td>
                        <td className="py-2 px-2 font-bold text-white whitespace-nowrap">{inv.invoiceNumber}</td>
                        <td className="py-2 px-2">
                          <div className="font-medium text-white">{inv.customerName}</div>
                          <div className="text-[10px] text-[#8fa89e]">{inv.customerCode}</div>
                        </td>
                        <td className="py-2 px-2">
                          <div className="text-teal-100">{inv.branchName}</div>
                          <div className="text-[10px] text-[#8fa89e]">{inv.cashierName}</div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono">{fmtQty(inv.unitsSold)}</td>
                        <td className="py-2 px-2 text-right font-mono text-amber-300">{fmtRs(inv.discountTotal)}</td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-white">{fmtRs(inv.grandTotal)}</td>
                        <td className="py-2 px-2 text-right font-mono text-emerald-300">{fmtRs(inv.receivedAmount)}</td>
                        <td className="py-2 px-2 text-right font-mono text-rose-300">{fmtRs(inv.creditAmount)}</td>
                        <td className="py-2 px-2 text-right font-mono text-cyan-300">
                          <div>{fmtRs(inv.grossProfit)}</div>
                          <div className="text-[10px] text-[#8fa89e]">{fmtPct(inv.marginPct)}</div>
                        </td>
                        <td className="py-2 px-2 text-center">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              inv.status === 'cancelled' || inv.status === 'reversed'
                                ? 'bg-rose-500/20 text-rose-300'
                                : inv.paymentStatus === 'paid'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : inv.paymentStatus === 'partial'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-rose-500/20 text-rose-300'
                            }`}
                          >
                            {inv.status === 'cancelled' || inv.status === 'reversed' ? inv.status : inv.paymentStatus}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {filteredInvoices.length === 0 && (
                      <tr>
                        <td colSpan={11} className="py-10 text-center text-[#8fa89e]">
                          No invoices match the selected filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {filteredInvoices.length > 0 && (
                    <tfoot>
                      <tr className="bg-[#041917] font-bold text-white border-t-2 border-[#164e48]">
                        <td colSpan={4} className="py-2.5 px-2">TOTAL ({filteredInvoices.length} Invoices)</td>
                        <td className="py-2.5 px-2 text-right font-mono">{fmtQty(invoiceTotals.units)}</td>
                        <td className="py-2.5 px-2 text-right font-mono text-amber-300">{fmtRs(invoiceTotals.discount)}</td>
                        <td className="py-2.5 px-2 text-right font-mono">{fmtRs(invoiceTotals.grandTotal)}</td>
                        <td className="py-2.5 px-2 text-right font-mono text-emerald-300">{fmtRs(invoiceTotals.received)}</td>
                        <td className="py-2.5 px-2 text-right font-mono text-rose-300">{fmtRs(invoiceTotals.credit)}</td>
                        <td className="py-2.5 px-2 text-right font-mono text-cyan-300">{fmtRs(invoiceTotals.profit)}</td>
                        <td />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          )}

          {/* ══════════════ TAB 3: PRODUCT & SKU SALES ══════════════ */}
          {activeTab === 'products' && (
            <div className="space-y-4">
              {filteredProducts.length > 0 && (
                <div className="content-panel p-4">
                  <h3 className="text-sm font-bold text-white mb-1">Top 10 Products by Net Revenue</h3>
                  <p className="text-[11px] text-[#8fa89e] mb-3">Comparing net sales vs. gross profit</p>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={filteredProducts.slice(0, 10)}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#164e48" />
                        <XAxis dataKey="sku" stroke="#8fa89e" tick={{ fontSize: 10 }} />
                        <YAxis stroke="#8fa89e" tick={{ fontSize: 11 }} />
                        <Tooltip
                          contentStyle={{ backgroundColor: '#041917', borderColor: '#164e48', borderRadius: 8, fontSize: 12 }}
                          formatter={tooltipRsFormatter}
                        />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        <Bar dataKey="netRevenue" name="Net Revenue (Rs.)" fill="#10b981" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="grossProfit" name="Gross Profit (Rs.)" fill="#06b6d4" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              <div className="content-panel p-4">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                        <th className="py-2.5 px-2">SKU</th>
                        <th className="py-2.5 px-2">Product / Variant</th>
                        <th className="py-2.5 px-2">Category / Brand</th>
                        <th className="py-2.5 px-2 text-right">
                          <button type="button" onClick={() => toggleProductSort('qtySold')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                            Qty Sold <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="py-2.5 px-2 text-right">
                          <button type="button" onClick={() => toggleProductSort('netRevenue')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                            Net Revenue <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="py-2.5 px-2 text-right">Est. COGS</th>
                        <th className="py-2.5 px-2 text-right">
                          <button type="button" onClick={() => toggleProductSort('grossProfit')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                            Gross Profit <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="py-2.5 px-2 text-right">
                          <button type="button" onClick={() => toggleProductSort('marginPct')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                            Margin % <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="py-2.5 px-2 text-right">Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredProducts.map((p) => (
                        <tr key={p.key} className="border-b border-[#164e48]/40 hover:bg-[#0d3b35]/40">
                          <td className="py-2 px-2 font-mono text-teal-200 whitespace-nowrap">{p.sku}</td>
                          <td className="py-2 px-2">
                            <div className="font-semibold text-white">{p.productName}</div>
                            <div className="text-[10px] text-[#8fa89e]">{p.variantName} · {p.invoiceCount} bills</div>
                          </td>
                          <td className="py-2 px-2">
                            <div className="text-teal-100">{p.categoryName}</div>
                            <div className="text-[10px] text-[#8fa89e]">{p.brandName}</div>
                          </td>
                          <td className="py-2 px-2 text-right font-mono text-white">{fmtQty(p.qtySold)}</td>
                          <td className="py-2 px-2 text-right font-mono font-bold text-white">{fmtRs(p.netRevenue)}</td>
                          <td className="py-2 px-2 text-right font-mono text-[#8fa89e]">{fmtRs(p.cogs)}</td>
                          <td className="py-2 px-2 text-right font-mono text-emerald-300">{fmtRs(p.grossProfit)}</td>
                          <td className="py-2 px-2 text-right font-mono text-cyan-300">{fmtPct(p.marginPct)}</td>
                          <td className="py-2 px-2 text-right">
                            <div className="text-[11px] font-mono text-teal-200">{fmtPct(p.sharePct)}</div>
                            <div className="w-16 h-1.5 bg-[#041917] rounded-full overflow-hidden ml-auto mt-0.5">
                              <div className="h-full bg-emerald-500" style={{ width: `${Math.min(100, p.sharePct)}%` }} />
                            </div>
                          </td>
                        </tr>
                      ))}
                      {filteredProducts.length === 0 && (
                        <tr>
                          <td colSpan={9} className="py-10 text-center text-[#8fa89e]">
                            No itemized product sales match the selected filters.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ══════════════ TAB 4: CATEGORY & BRAND ══════════════ */}
          {activeTab === 'categories' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Categories */}
              <div className="content-panel p-4">
                <div className="flex items-center gap-2 mb-3">
                  <Layers className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-sm font-bold text-white">Category Performance</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                        <th className="py-2 px-2">Category</th>
                        <th className="py-2 px-2 text-right">SKUs</th>
                        <th className="py-2 px-2 text-right">Qty</th>
                        <th className="py-2 px-2 text-right">Revenue</th>
                        <th className="py-2 px-2 text-right">Profit</th>
                        <th className="py-2 px-2 text-right">Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dataset.categorySales.map((c) => (
                        <tr key={c.name} className="border-b border-[#164e48]/40">
                          <td className="py-2 px-2 font-semibold text-white">{c.name}</td>
                          <td className="py-2 px-2 text-right font-mono text-[#8fa89e]">{c.skuCount}</td>
                          <td className="py-2 px-2 text-right font-mono text-teal-200">{fmtQty(c.qtySold)}</td>
                          <td className="py-2 px-2 text-right font-mono text-white font-semibold">{fmtRs(c.revenue)}</td>
                          <td className="py-2 px-2 text-right font-mono text-emerald-300">
                            {fmtRs(c.profit)} <span className="text-[10px] text-[#8fa89e]">({fmtPct(c.marginPct)})</span>
                          </td>
                          <td className="py-2 px-2 text-right font-mono text-cyan-300">{fmtPct(c.sharePct)}</td>
                        </tr>
                      ))}
                      {dataset.categorySales.length === 0 && (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-[#8fa89e]">
                            No category breakdown available for this period.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Brands */}
              <div className="content-panel p-4">
                <div className="flex items-center gap-2 mb-3">
                  <Tag className="w-4 h-4 text-cyan-400" />
                  <h3 className="text-sm font-bold text-white">Brand Performance</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                        <th className="py-2 px-2">Brand</th>
                        <th className="py-2 px-2 text-right">SKUs</th>
                        <th className="py-2 px-2 text-right">Qty</th>
                        <th className="py-2 px-2 text-right">Revenue</th>
                        <th className="py-2 px-2 text-right">Profit</th>
                        <th className="py-2 px-2 text-right">Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dataset.brandSales.map((b) => (
                        <tr key={b.name} className="border-b border-[#164e48]/40">
                          <td className="py-2 px-2 font-semibold text-white">{b.name}</td>
                          <td className="py-2 px-2 text-right font-mono text-[#8fa89e]">{b.skuCount}</td>
                          <td className="py-2 px-2 text-right font-mono text-teal-200">{fmtQty(b.qtySold)}</td>
                          <td className="py-2 px-2 text-right font-mono text-white font-semibold">{fmtRs(b.revenue)}</td>
                          <td className="py-2 px-2 text-right font-mono text-emerald-300">
                            {fmtRs(b.profit)} <span className="text-[10px] text-[#8fa89e]">({fmtPct(b.marginPct)})</span>
                          </td>
                          <td className="py-2 px-2 text-right font-mono text-cyan-300">{fmtPct(b.sharePct)}</td>
                        </tr>
                      ))}
                      {dataset.brandSales.length === 0 && (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-[#8fa89e]">
                            No brand breakdown available for this period.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ══════════════ TAB 5: CUSTOMER ANALYTICS ══════════════ */}
          {activeTab === 'customers' && (
            <div className="content-panel p-4">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="text-sm font-bold text-white">Customer Revenue &amp; Credit Leaderboard</h3>
                  <p className="text-[11px] text-[#8fa89e]">Ranked by total billed sales within the selected period</p>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                      <th className="py-2.5 px-2">Customer</th>
                      <th className="py-2.5 px-2 text-right">Bills</th>
                      <th className="py-2.5 px-2 text-right">Units</th>
                      <th className="py-2.5 px-2 text-right">Total Billed</th>
                      <th className="py-2.5 px-2 text-right">Collected</th>
                      <th className="py-2.5 px-2 text-right">Credit Due</th>
                      <th className="py-2.5 px-2 text-right">Discounts</th>
                      <th className="py-2.5 px-2 text-right">Avg Bill</th>
                      <th className="py-2.5 px-2 text-right">Last Purchase</th>
                      <th className="py-2.5 px-2 text-right">Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredCustomers.map((c) => (
                      <tr key={c.customerId} className="border-b border-[#164e48]/40 hover:bg-[#0d3b35]/40">
                        <td className="py-2 px-2">
                          <div className="font-semibold text-white">{c.customerName}</div>
                          <div className="text-[10px] text-[#8fa89e]">{c.customerCode} · {c.customerPhone}</div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono text-white">{c.invoiceCount}</td>
                        <td className="py-2 px-2 text-right font-mono text-teal-200">{fmtQty(c.unitsSold)}</td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-white">{fmtRs(c.totalBilled)}</td>
                        <td className="py-2 px-2 text-right font-mono text-emerald-300">{fmtRs(c.totalPaid)}</td>
                        <td className="py-2 px-2 text-right font-mono text-amber-300">{fmtRs(c.outstandingBalance)}</td>
                        <td className="py-2 px-2 text-right font-mono text-[#8fa89e]">{fmtRs(c.totalDiscount)}</td>
                        <td className="py-2 px-2 text-right font-mono text-cyan-300">{fmtRs(c.avgOrderValue)}</td>
                        <td className="py-2 px-2 text-right font-mono text-teal-200">{c.lastPurchaseDate}</td>
                        <td className="py-2 px-2 text-right font-mono text-teal-200">{fmtPct(c.sharePct)}</td>
                      </tr>
                    ))}
                    {filteredCustomers.length === 0 && (
                      <tr>
                        <td colSpan={10} className="py-10 text-center text-[#8fa89e]">
                          No customer purchases match the selected filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ══════════════ TAB 6: CASHIER & BRANCH ══════════════ */}
          {activeTab === 'staff' && (
            <div className="space-y-4">
              {/* Branch Comparison */}
              <div className="content-panel p-4">
                <h3 className="text-sm font-bold text-white mb-3">Branch Sales &amp; Profitability Summary</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                        <th className="py-2 px-2">Branch</th>
                        <th className="py-2 px-2 text-right">Bills</th>
                        <th className="py-2 px-2 text-right">Units</th>
                        <th className="py-2 px-2 text-right">Gross Sales</th>
                        <th className="py-2 px-2 text-right">Returns</th>
                        <th className="py-2 px-2 text-right">Net Sales</th>
                        <th className="py-2 px-2 text-right">Collected</th>
                        <th className="py-2 px-2 text-right">Credit</th>
                        <th className="py-2 px-2 text-right">Gross Profit</th>
                        <th className="py-2 px-2 text-right">Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dataset.branchSales.map((b) => (
                        <tr key={b.branchId} className="border-b border-[#164e48]/40">
                          <td className="py-2 px-2 font-semibold text-white">{b.branchName}</td>
                          <td className="py-2 px-2 text-right font-mono">{b.invoiceCount}</td>
                          <td className="py-2 px-2 text-right font-mono text-teal-200">{fmtQty(b.unitsSold)}</td>
                          <td className="py-2 px-2 text-right font-mono text-white">{fmtRs(b.grossSales)}</td>
                          <td className="py-2 px-2 text-right font-mono text-rose-300">{fmtRs(b.returnsTotal)}</td>
                          <td className="py-2 px-2 text-right font-mono font-bold text-emerald-300">{fmtRs(b.netSales)}</td>
                          <td className="py-2 px-2 text-right font-mono text-teal-200">{fmtRs(b.collected)}</td>
                          <td className="py-2 px-2 text-right font-mono text-amber-300">{fmtRs(b.credit)}</td>
                          <td className="py-2 px-2 text-right font-mono text-cyan-300">
                            {fmtRs(b.grossProfit)} ({fmtPct(b.marginPct)})
                          </td>
                          <td className="py-2 px-2 text-right font-mono text-teal-200">{fmtPct(b.sharePct)}</td>
                        </tr>
                      ))}
                      {dataset.branchSales.length === 0 && (
                        <tr>
                          <td colSpan={10} className="py-8 text-center text-[#8fa89e]">
                            No branch sales recorded in this period.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Staff / Cashier Productivity */}
              <div className="content-panel p-4">
                <h3 className="text-sm font-bold text-white mb-3">Cashier &amp; Sales Staff Leaderboard</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                        <th className="py-2 px-2">Staff / Cashier</th>
                        <th className="py-2 px-2 text-right">Bills</th>
                        <th className="py-2 px-2 text-right">Units Sold</th>
                        <th className="py-2 px-2 text-right">Gross Sales</th>
                        <th className="py-2 px-2 text-right">Discounts Given</th>
                        <th className="py-2 px-2 text-right">Collected</th>
                        <th className="py-2 px-2 text-right">Credit Issued</th>
                        <th className="py-2 px-2 text-right">Avg Bill</th>
                        <th className="py-2 px-2 text-right">Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dataset.staffSales.map((s) => (
                        <tr key={s.name} className="border-b border-[#164e48]/40">
                          <td className="py-2 px-2">
                            <div className="font-semibold text-white">{s.name}</div>
                            <div className="text-[10px] text-[#8fa89e]">{s.roleLabel}</div>
                          </td>
                          <td className="py-2 px-2 text-right font-mono">{s.invoiceCount}</td>
                          <td className="py-2 px-2 text-right font-mono text-teal-200">{fmtQty(s.unitsSold)}</td>
                          <td className="py-2 px-2 text-right font-mono font-bold text-white">{fmtRs(s.grossSales)}</td>
                          <td className="py-2 px-2 text-right font-mono text-amber-300">{fmtRs(s.discounts)}</td>
                          <td className="py-2 px-2 text-right font-mono text-emerald-300">{fmtRs(s.netCollected)}</td>
                          <td className="py-2 px-2 text-right font-mono text-rose-300">{fmtRs(s.creditIssued)}</td>
                          <td className="py-2 px-2 text-right font-mono text-cyan-300">{fmtRs(s.avgBillValue)}</td>
                          <td className="py-2 px-2 text-right font-mono text-teal-200">{fmtPct(s.sharePct)}</td>
                        </tr>
                      ))}
                      {dataset.staffSales.length === 0 && (
                        <tr>
                          <td colSpan={9} className="py-8 text-center text-[#8fa89e]">
                            No cashier performance data available for this period.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ══════════════ TAB 7: RETURNS & DISCOUNTS ══════════════ */}
          {activeTab === 'returns' && (
            <div className="space-y-4">
              <div className="content-panel p-4">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h3 className="text-sm font-bold text-white">Sales Returns &amp; Credit Notes</h3>
                    <p className="text-[11px] text-[#8fa89e]">
                      Return Rate: <strong className="text-rose-300">{fmtPct(kpis?.returnRatePct ?? 0)}</strong> of gross sales ({fmtRs(kpis?.salesReturnsTotal ?? 0)})
                    </p>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                        <th className="py-2 px-2">Return #</th>
                        <th className="py-2 px-2">Date</th>
                        <th className="py-2 px-2">Original Invoice</th>
                        <th className="py-2 px-2">Customer</th>
                        <th className="py-2 px-2">Reason</th>
                        <th className="py-2 px-2 text-right">Return Total</th>
                        <th className="py-2 px-2 text-right">Refund Paid</th>
                        <th className="py-2 px-2 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredReturns.map((ret) => (
                        <tr key={ret.id} className="border-b border-[#164e48]/40">
                          <td className="py-2 px-2 font-bold text-white">{ret.return_number}</td>
                          <td className="py-2 px-2 font-mono text-teal-200">{(ret.return_date || '').slice(0, 10)}</td>
                          <td className="py-2 px-2 font-mono text-[#8fa89e]">{ret.invoice_number || 'Unlinked'}</td>
                          <td className="py-2 px-2 text-white">{ret.customer_name || 'Walk-In'}</td>
                          <td className="py-2 px-2 text-[#8fa89e]">{ret.reason || '—'}</td>
                          <td className="py-2 px-2 text-right font-mono text-rose-300 font-bold">{fmtRs(Number(ret.grand_total || 0))}</td>
                          <td className="py-2 px-2 text-right font-mono text-amber-300">{fmtRs(Number(ret.refund_amount || 0))}</td>
                          <td className="py-2 px-2 text-center">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-500/20 text-emerald-300">
                              {ret.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                      {filteredReturns.length === 0 && (
                        <tr>
                          <td colSpan={8} className="py-8 text-center text-[#8fa89e]">
                            No sales returns recorded in the selected date range.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="content-panel p-4">
                <h3 className="text-sm font-bold text-white mb-1">Discount Audit — Highest Discounted Invoices</h3>
                <p className="text-[11px] text-[#8fa89e] mb-3">
                  Total discounts granted: <strong className="text-amber-300">{fmtRs(kpis?.totalDiscounts ?? 0)}</strong>
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                        <th className="py-2 px-2">Invoice #</th>
                        <th className="py-2 px-2">Date</th>
                        <th className="py-2 px-2">Customer</th>
                        <th className="py-2 px-2">Cashier</th>
                        <th className="py-2 px-2 text-right">Subtotal</th>
                        <th className="py-2 px-2 text-right">Discount</th>
                        <th className="py-2 px-2 text-right">Discount %</th>
                        <th className="py-2 px-2 text-right">Net Billed</th>
                      </tr>
                    </thead>
                    <tbody>
                      {topDiscountInvoices.map((inv) => {
                        const base = inv.subtotal > 0 ? inv.subtotal : inv.grandTotal + inv.discountTotal
                        const discPct = base > 0 ? (inv.discountTotal / base) * 100 : 0
                        return (
                          <tr key={inv.id} className="border-b border-[#164e48]/40">
                            <td className="py-2 px-2 font-bold text-white">{inv.invoiceNumber}</td>
                            <td className="py-2 px-2 font-mono text-teal-200">{inv.date}</td>
                            <td className="py-2 px-2 text-white">{inv.customerName}</td>
                            <td className="py-2 px-2 text-[#8fa89e]">{inv.cashierName}</td>
                            <td className="py-2 px-2 text-right font-mono">{fmtRs(base)}</td>
                            <td className="py-2 px-2 text-right font-mono font-bold text-amber-300">{fmtRs(inv.discountTotal)}</td>
                            <td className="py-2 px-2 text-right font-mono text-amber-200">{fmtPct(discPct)}</td>
                            <td className="py-2 px-2 text-right font-mono font-bold text-white">{fmtRs(inv.grandTotal)}</td>
                          </tr>
                        )
                      })}
                      {topDiscountInvoices.length === 0 && (
                        <tr>
                          <td colSpan={8} className="py-8 text-center text-[#8fa89e]">
                            No discounted invoices found in the selected period.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* ── Slide-Over Invoice Detail Drawer ───────────────────────────────── */}
      {selectedInvoice && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex justify-end no-print">
          <div className="w-full max-w-2xl bg-[#071d1a] border-l border-[#164e48] h-full overflow-y-auto p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between border-b border-[#164e48] pb-4">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-emerald-400 font-bold">Invoice Breakdown</div>
                <h2 className="text-xl font-black text-white mt-0.5">{selectedInvoice.invoiceNumber}</h2>
                <p className="text-xs text-[#8fa89e] mt-1">
                  {selectedInvoice.date} · {selectedInvoice.time} · {selectedInvoice.branchName} · Cashier: {selectedInvoice.cashierName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedInvoice(null)}
                className="p-2 rounded-lg bg-[#041917] hover:bg-[#0d3b35] text-teal-200 cursor-pointer"
                aria-label="Close detail drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3">
                <div className="text-[10px] uppercase text-[#8fa89e]">Customer</div>
                <div className="text-xs font-bold text-white mt-1">{selectedInvoice.customerName}</div>
              </div>
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3">
                <div className="text-[10px] uppercase text-[#8fa89e]">Grand Total</div>
                <div className="text-sm font-black font-mono text-white mt-1">{fmtRs(selectedInvoice.grandTotal)}</div>
              </div>
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3">
                <div className="text-[10px] uppercase text-[#8fa89e]">Collected</div>
                <div className="text-sm font-black font-mono text-emerald-300 mt-1">{fmtRs(selectedInvoice.receivedAmount)}</div>
              </div>
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3">
                <div className="text-[10px] uppercase text-[#8fa89e]">Est. Profit</div>
                <div className="text-sm font-black font-mono text-cyan-300 mt-1">
                  {fmtRs(selectedInvoice.grossProfit)} ({fmtPct(selectedInvoice.marginPct)})
                </div>
              </div>
            </div>

            <div>
              <h4 className="text-xs uppercase font-bold text-teal-300 mb-2">Line Items ({selectedInvoice.items.length})</h4>
              <div className="overflow-x-auto border border-[#164e48] rounded-xl">
                <table className="w-full text-xs">
                  <thead className="bg-[#041917] text-[#8fa89e]">
                    <tr>
                      <th className="py-2 px-3 text-left">Item</th>
                      <th className="py-2 px-2 text-right">Qty</th>
                      <th className="py-2 px-2 text-right">Unit Price</th>
                      <th className="py-2 px-2 text-right">Disc</th>
                      <th className="py-2 px-3 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedInvoice.items.map((it) => (
                      <tr key={it.id} className="border-t border-[#164e48]/50">
                        <td className="py-2 px-3">
                          <div className="font-semibold text-white">{it.product_name}</div>
                          <div className="text-[10px] text-[#8fa89e]">{it.sku} · {it.variant_name}</div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono">{fmtQty(it.quantity)}</td>
                        <td className="py-2 px-2 text-right font-mono">{fmtRs(it.unit_price)}</td>
                        <td className="py-2 px-2 text-right font-mono text-amber-300">{fmtRs(it.discount_amount)}</td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-white">{fmtRs(it.line_total)}</td>
                      </tr>
                    ))}
                    {selectedInvoice.items.length === 0 && (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-[#8fa89e]">
                          No itemized lines cached for this bill.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[#164e48]">
              <Link
                to={`/sales/invoices/${selectedInvoice.id}`}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300 hover:text-emerald-200"
              >
                Open Full Invoice <ExternalLink className="w-3.5 h-3.5" />
              </Link>
              <button
                type="button"
                onClick={() => setSelectedInvoice(null)}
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
