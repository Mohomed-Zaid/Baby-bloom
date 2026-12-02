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
  ShoppingBag,
  Calendar,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  RefreshCw,
  Search,
  Wallet,
  CreditCard,
  Truck,
  Package,
  Building2,
  Warehouse,
  RotateCcw,
  Layers,
  Tag,
  ArrowUpDown,
  X,
  ExternalLink,
  AlertTriangle,
  Percent,
} from 'lucide-react'
import {
  fetchPurchaseReportData,
  type PurchaseReportRow,
  type PurchaseReportStatusFilter,
  type PurchaseReportTypeFilter,
} from '../services/purchaseReportsService'
import { fetchBranchesLookup } from '../services/orderService'
import { colomboNow } from '../lib/dates'

type PurchaseTab =
  | 'overview'
  | 'register'
  | 'items'
  | 'categories'
  | 'vendors'
  | 'locations'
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

const PAYMENT_COLORS = ['#10b981', '#06b6d4', '#8b5cf6', '#f59e0b', '#3b82f6', '#f43f5e']

function tooltipRsFormatter(value: unknown): string {
  return fmtRs(Number(value || 0))
}

export const PurchaseReportsPage: React.FC = () => {
  const now = colomboNow()
  const todayStr = now.format('YYYY-MM-DD')
  const monthStartStr = now.startOf('month').format('YYYY-MM-DD')

  const [dateFrom, setDateFrom] = useState<string>(monthStartStr)
  const [dateTo, setDateTo] = useState<string>(todayStr)
  const [activePreset, setActivePreset] = useState<DatePreset | null>('month')
  const [branchFilter, setBranchFilter] = useState<string>('all')
  const [typeFilter, setTypeFilter] = useState<PurchaseReportTypeFilter>('all')
  const [statusFilter, setStatusFilter] = useState<PurchaseReportStatusFilter>('active')
  const [searchTerm, setSearchTerm] = useState<string>('')
  const [activeTab, setActiveTab] = useState<PurchaseTab>('overview')
  const [selectedPurchase, setSelectedPurchase] = useState<PurchaseReportRow | null>(null)
  const [registerSort, setRegisterSort] = useState<{
    key: 'date' | 'grandTotal' | 'paidAmount' | 'balanceAmount'
    dir: 'asc' | 'desc'
  }>({ key: 'date', dir: 'desc' })
  const [itemSort, setItemSort] = useState<{
    key: 'totalSpend' | 'qtyPurchased' | 'avgUnitCost' | 'lastUnitCost'
    dir: 'asc' | 'desc'
  }>({ key: 'totalSpend', dir: 'desc' })

  const { data: branches = [] } = useQuery({
    queryKey: ['purchase-reports-branches'],
    queryFn: fetchBranchesLookup,
  })

  const selectedBranchName = useMemo(() => {
    if (branchFilter === 'all') return 'All Branches (Consolidated)'
    const found = (branches as Array<{ id: string; name: string }>).find((b) => b.id === branchFilter)
    return found?.name || branchFilter
  }, [branchFilter, branches])

  const reportQuery = useQuery({
    queryKey: ['purchase-reports-dataset', dateFrom, dateTo, branchFilter, typeFilter, statusFilter],
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: () =>
      fetchPurchaseReportData({
        dateFrom,
        dateTo,
        branchId: branchFilter,
        purchaseType: typeFilter,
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

  const filteredPurchases = useMemo(() => {
    const list = dataset?.purchases ?? []
    const matched = q
      ? list.filter(
          (po) =>
            po.purchaseNumber.toLowerCase().includes(q) ||
            po.vendorInvoiceNumber.toLowerCase().includes(q) ||
            po.vendorName.toLowerCase().includes(q) ||
            po.vendorCode.toLowerCase().includes(q) ||
            po.branchName.toLowerCase().includes(q) ||
            po.warehouseName.toLowerCase().includes(q)
        )
      : list

    return [...matched].sort((a, b) => {
      const mult = registerSort.dir === 'asc' ? 1 : -1
      if (registerSort.key === 'date') {
        return a.date.localeCompare(b.date) * mult || a.purchaseNumber.localeCompare(b.purchaseNumber) * mult
      }
      return (a[registerSort.key] - b[registerSort.key]) * mult
    })
  }, [dataset?.purchases, q, registerSort])

  const filteredItems = useMemo(() => {
    const list = dataset?.productPurchases ?? []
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
      const mult = itemSort.dir === 'asc' ? 1 : -1
      return (a[itemSort.key] - b[itemSort.key]) * mult
    })
  }, [dataset?.productPurchases, q, itemSort])

  const filteredVendors = useMemo(() => {
    const list = dataset?.vendorPurchases ?? []
    if (!q) return list
    return list.filter(
      (v) =>
        v.vendorName.toLowerCase().includes(q) ||
        v.vendorCode.toLowerCase().includes(q)
    )
  }, [dataset?.vendorPurchases, q])

  const filteredReturns = useMemo(() => {
    const list = dataset?.returns ?? []
    if (!q) return list
    return list.filter(
      (r) =>
        (r.return_number || '').toLowerCase().includes(q) ||
        (r.purchase_number || '').toLowerCase().includes(q) ||
        (r.vendor_name || '').toLowerCase().includes(q) ||
        (r.reason || '').toLowerCase().includes(q)
    )
  }, [dataset?.returns, q])

  const overduePurchases = useMemo(() => {
    return (dataset?.purchases ?? [])
      .filter((po) => po.isOverdue)
      .sort((a, b) => b.balanceAmount - a.balanceAmount)
  }, [dataset?.purchases])

  const landedCostBills = useMemo(() => {
    return [...(dataset?.purchases ?? [])]
      .filter((po) => po.landedExtras > 0 || po.taxTotal > 0)
      .sort((a, b) => b.landedExtras + b.taxTotal - (a.landedExtras + a.taxTotal))
      .slice(0, 20)
  }, [dataset?.purchases])

  const settlementMixData = useMemo(() => {
    const kpis = dataset?.kpis
    if (!kpis) return []
    return [
      { name: 'Cash', value: kpis.cashTotal },
      { name: 'Bank Transfer', value: kpis.bankTotal },
      { name: 'Cheque', value: kpis.chequeTotal },
      { name: 'Card / Online', value: kpis.cardTotal + kpis.onlineTotal },
      { name: 'Supplier Advance', value: kpis.advanceTotal },
      { name: 'Credit Payable', value: kpis.creditTotal },
    ].filter((item) => item.value > 0)
  }, [dataset?.kpis])

  const kpis = dataset?.kpis

  const registerTotals = useMemo(() => {
    return filteredPurchases.reduce(
      (acc, r) => ({
        units: acc.units + r.unitsReceived,
        freeUnits: acc.freeUnits + r.freeUnits,
        discount: acc.discount + r.discountTotal,
        extras: acc.extras + r.landedExtras,
        tax: acc.tax + r.taxTotal,
        grandTotal: acc.grandTotal + r.grandTotal,
        paid: acc.paid + r.paidAmount,
        balance: acc.balance + r.balanceAmount,
      }),
      { units: 0, freeUnits: 0, discount: 0, extras: 0, tax: 0, grandTotal: 0, paid: 0, balance: 0 }
    )
  }, [filteredPurchases])

  // ── Exports ─────────────────────────────────────────────────────────────────
  const handleExportExcel = () => {
    if (!dataset) return
    const wb = XLSX.utils.book_new()

    const summaryRows = [
      { Metric: 'Report Period', Value: `${dateFrom} to ${dateTo}` },
      { Metric: 'Branch Scope', Value: selectedBranchName },
      { Metric: 'Gross Purchases', Value: dataset.kpis.grossPurchases },
      { Metric: 'Purchase Returns', Value: dataset.kpis.purchaseReturnsTotal },
      { Metric: 'Net Purchases', Value: dataset.kpis.netPurchases },
      { Metric: 'Total Discounts', Value: dataset.kpis.totalDiscounts },
      { Metric: 'Total Tax', Value: dataset.kpis.totalTax },
      { Metric: 'Shipping & Freight', Value: dataset.kpis.totalShipping },
      { Metric: 'Other Landed Costs', Value: dataset.kpis.totalOtherCost },
      { Metric: 'Paid to Suppliers', Value: dataset.kpis.totalPaid },
      { Metric: 'Outstanding Payable', Value: dataset.kpis.outstandingPayable },
      { Metric: 'Overdue Payable', Value: dataset.kpis.overduePayable },
      { Metric: 'Settlement Rate (%)', Value: Number(dataset.kpis.settlementRatePct.toFixed(2)) },
      { Metric: 'Posted GRNs / POs', Value: dataset.kpis.purchaseCount },
      { Metric: 'Pending Approval / Draft', Value: dataset.kpis.pendingCount },
      { Metric: 'Units Received', Value: dataset.kpis.totalUnitsReceived },
      { Metric: 'Free Bonus Units', Value: dataset.kpis.freeUnitsReceived },
      { Metric: 'Average PO Value', Value: Number(dataset.kpis.averagePoValue.toFixed(2)) },
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Summary')

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        dataset.dailyTrend.map((d) => ({
          Date: d.date,
          Bills: d.bills,
          Units: d.units,
          GrossPurchases: d.grossPurchases,
          Returns: d.returns,
          NetPurchases: d.netPurchases,
          LandedExtras: d.landedExtras,
          Paid: d.paid,
          Credit: d.credit,
        }))
      ),
      'Daily Trend'
    )

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        filteredPurchases.map((po) => ({
          PurchaseNo: po.purchaseNumber,
          VendorInvNo: po.vendorInvoiceNumber,
          Date: po.date,
          DueDate: po.dueDate,
          Supplier: po.vendorName,
          Branch: po.branchName,
          Warehouse: po.warehouseName,
          Type: po.purchaseType,
          Units: po.unitsReceived,
          FreeUnits: po.freeUnits,
          Discount: po.discountTotal,
          LandedExtras: po.landedExtras,
          Tax: po.taxTotal,
          GrandTotal: po.grandTotal,
          Paid: po.paidAmount,
          Balance: po.balanceAmount,
          Status: po.paymentStatus,
        }))
      ),
      'Purchase Register'
    )

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        filteredItems.map((p) => ({
          SKU: p.sku,
          Product: p.productName,
          Variant: p.variantName,
          Category: p.categoryName,
          Brand: p.brandName,
          QtyPurchased: p.qtyPurchased,
          FreeQty: p.freeQty,
          TotalSpend: p.totalSpend,
          AvgUnitCost: Number(p.avgUnitCost.toFixed(2)),
          MinUnitCost: Number(p.minUnitCost.toFixed(2)),
          MaxUnitCost: Number(p.maxUnitCost.toFixed(2)),
          LastUnitCost: Number(p.lastUnitCost.toFixed(2)),
          LastPurchase: p.lastPurchaseDate,
          Suppliers: p.supplierCount,
        }))
      ),
      'Item Costs'
    )

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        filteredVendors.map((v) => ({
          Supplier: v.vendorName,
          Code: v.vendorCode,
          POs: v.poCount,
          Units: v.unitsReceived,
          GrossSpend: v.grossSpend,
          Returns: v.returnsTotal,
          NetSpend: v.netSpend,
          Paid: v.totalPaid,
          PeriodPayable: v.periodPayable,
          LiveOutstanding: v.liveTotalOutstanding,
          LiveOverdue: v.liveOverdueAmount,
          AvgPO: Number(v.avgPoValue.toFixed(2)),
          LastPurchase: v.lastPurchaseDate,
        }))
      ),
      'Suppliers'
    )

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        filteredReturns.map((r) => ({
          ReturnNo: r.return_number,
          Date: (r.return_date || '').slice(0, 10),
          OriginalPO: r.purchase_number || '—',
          Supplier: r.vendor_name || '—',
          Reason: r.reason || '—',
          ReturnTotal: Number(r.grand_total || 0),
          RefundAmount: Number(r.refund_amount || 0),
          Status: r.status,
        }))
      ),
      'Purchase Returns'
    )

    XLSX.writeFile(wb, `baby-bloom-purchase-report_${dateFrom}_to_${dateTo}.xlsx`)
  }

  const handleExportCsv = () => {
    if (!dataset) return
    let headers: string[]
    let rows: string[][]

    if (activeTab === 'items') {
      headers = ['SKU', 'Product', 'Category', 'Brand', 'Qty', 'Free Qty', 'Total Spend', 'Avg Cost', 'Min Cost', 'Max Cost', 'Last Cost']
      rows = filteredItems.map((p) => [
        `"${p.sku}"`,
        `"${p.productName.replace(/"/g, '""')}"`,
        `"${p.categoryName.replace(/"/g, '""')}"`,
        `"${p.brandName.replace(/"/g, '""')}"`,
        p.qtyPurchased.toFixed(2),
        p.freeQty.toFixed(2),
        p.totalSpend.toFixed(2),
        p.avgUnitCost.toFixed(2),
        p.minUnitCost.toFixed(2),
        p.maxUnitCost.toFixed(2),
        p.lastUnitCost.toFixed(2),
      ])
    } else if (activeTab === 'vendors') {
      headers = ['Supplier', 'Code', 'POs', 'Units', 'Gross Spend', 'Returns', 'Net Spend', 'Paid', 'Period Payable', 'Live Overdue']
      rows = filteredVendors.map((v) => [
        `"${v.vendorName.replace(/"/g, '""')}"`,
        `"${v.vendorCode}"`,
        String(v.poCount),
        v.unitsReceived.toFixed(2),
        v.grossSpend.toFixed(2),
        v.returnsTotal.toFixed(2),
        v.netSpend.toFixed(2),
        v.totalPaid.toFixed(2),
        v.periodPayable.toFixed(2),
        v.liveOverdueAmount.toFixed(2),
      ])
    } else if (activeTab === 'returns') {
      headers = ['Return No', 'Date', 'Original PO', 'Supplier', 'Reason', 'Return Total', 'Refund Amount', 'Status']
      rows = filteredReturns.map((r) => [
        `"${r.return_number}"`,
        (r.return_date || '').slice(0, 10),
        `"${r.purchase_number || '—'}"`,
        `"${(r.vendor_name || '—').replace(/"/g, '""')}"`,
        `"${(r.reason || '—').replace(/"/g, '""')}"`,
        Number(r.grand_total || 0).toFixed(2),
        Number(r.refund_amount || 0).toFixed(2),
        r.status,
      ])
    } else {
      headers = ['Date', 'Due Date', 'Purchase No', 'Vendor Inv', 'Supplier', 'Branch', 'Warehouse', 'Units', 'Landed Extras', 'Grand Total', 'Paid', 'Balance', 'Status']
      rows = filteredPurchases.map((po) => [
        po.date,
        po.dueDate,
        `"${po.purchaseNumber}"`,
        `"${po.vendorInvoiceNumber.replace(/"/g, '""')}"`,
        `"${po.vendorName.replace(/"/g, '""')}"`,
        `"${po.branchName.replace(/"/g, '""')}"`,
        `"${po.warehouseName.replace(/"/g, '""')}"`,
        po.unitsReceived.toFixed(2),
        po.landedExtras.toFixed(2),
        po.grandTotal.toFixed(2),
        po.paidAmount.toFixed(2),
        po.balanceAmount.toFixed(2),
        po.paymentStatus,
      ])
    }

    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `purchase-report-${activeTab}_${dateFrom}_to_${dateTo}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleExportPdf = () => {
    if (!dataset) return
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
    doc.setFontSize(15)
    doc.text('Baby Bloom — Purchase Reports & Procurement Analytics', 14, 14)
    doc.setFontSize(9)
    doc.setTextColor(90, 90, 90)
    doc.text(
      `Period: ${dateFrom} to ${dateTo}   |   Branch: ${selectedBranchName}   |   Generated: ${colomboNow().format('YYYY-MM-DD HH:mm')}`,
      14,
      20
    )

    autoTable(doc, {
      startY: 25,
      head: [['Gross Purchases', 'Returns', 'Net Purchases', 'Landed Extras + Tax', 'Paid to Vendors', 'Payable Balance', 'Overdue AP', 'GRNs / Units']],
      body: [
        [
          fmtRs(dataset.kpis.grossPurchases),
          fmtRs(dataset.kpis.purchaseReturnsTotal),
          fmtRs(dataset.kpis.netPurchases),
          fmtRs(dataset.kpis.totalLandedExtras + dataset.kpis.totalTax),
          `${fmtRs(dataset.kpis.totalPaid)} (${fmtPct(dataset.kpis.settlementRatePct)})`,
          fmtRs(dataset.kpis.outstandingPayable),
          fmtRs(dataset.kpis.overduePayable),
          `${dataset.kpis.purchaseCount} (${fmtQty(dataset.kpis.totalUnitsReceived)} units)`,
        ],
      ],
      theme: 'grid',
      styles: { fontSize: 8 },
      headStyles: { fillColor: [6, 95, 70] },
    })

    const lastY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 45

    if (activeTab === 'items') {
      autoTable(doc, {
        startY: lastY + 6,
        head: [['SKU', 'Product', 'Category', 'Qty (+Free)', 'Total Spend', 'Avg Cost', 'Min Cost', 'Max Cost', 'Last Cost']],
        body: filteredItems.slice(0, 60).map((p) => [
          p.sku,
          p.productName,
          p.categoryName,
          `${fmtQty(p.qtyPurchased)} (+${fmtQty(p.freeQty)})`,
          fmtRs(p.totalSpend),
          fmtRs(p.avgUnitCost),
          fmtRs(p.minUnitCost),
          fmtRs(p.maxUnitCost),
          fmtRs(p.lastUnitCost),
        ]),
        styles: { fontSize: 7.5 },
        headStyles: { fillColor: [15, 118, 110] },
      })
    } else if (activeTab === 'vendors') {
      autoTable(doc, {
        startY: lastY + 6,
        head: [['Supplier', 'Code', 'POs', 'Units', 'Gross Spend', 'Returns', 'Net Spend', 'Paid', 'Period Payable']],
        body: filteredVendors.slice(0, 60).map((v) => [
          v.vendorName,
          v.vendorCode,
          String(v.poCount),
          fmtQty(v.unitsReceived),
          fmtRs(v.grossSpend),
          fmtRs(v.returnsTotal),
          fmtRs(v.netSpend),
          fmtRs(v.totalPaid),
          fmtRs(v.periodPayable),
        ]),
        styles: { fontSize: 7.5 },
        headStyles: { fillColor: [15, 118, 110] },
      })
    } else {
      autoTable(doc, {
        startY: lastY + 6,
        head: [['Date', 'PO / GRN #', 'Vendor Inv', 'Supplier', 'Warehouse', 'Extras', 'Grand Total', 'Paid', 'Balance', 'Status']],
        body: filteredPurchases.slice(0, 60).map((po) => [
          po.date,
          po.purchaseNumber,
          po.vendorInvoiceNumber,
          po.vendorName,
          po.warehouseName,
          fmtRs(po.landedExtras),
          fmtRs(po.grandTotal),
          fmtRs(po.paidAmount),
          fmtRs(po.balanceAmount),
          po.isOverdue ? 'OVERDUE' : po.paymentStatus.toUpperCase(),
        ]),
        styles: { fontSize: 7.5 },
        headStyles: { fillColor: [15, 118, 110] },
      })
    }

    doc.save(`baby-bloom-purchase-report_${dateFrom}_to_${dateTo}.pdf`)
  }

  const toggleRegisterSort = (key: 'date' | 'grandTotal' | 'paidAmount' | 'balanceAmount') => {
    setRegisterSort((prev) =>
      prev.key === key ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: 'desc' }
    )
  }

  const toggleItemSort = (key: 'totalSpend' | 'qtyPurchased' | 'avgUnitCost' | 'lastUnitCost') => {
    setItemSort((prev) =>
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
            <span aria-current="page">Purchase Reports</span>
          </nav>
          <h1 className="flex items-center gap-2.5">
            <ShoppingBag className="w-7 h-7 text-emerald-400" />
            Purchase Reports &amp; Procurement Analytics
          </h1>
          <p>
            Supplier spend, GRN register, landed cost breakdown, item unit cost variance, AP aging &amp; purchase returns.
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
        <h2 className="text-xl font-bold text-black">Baby Bloom — Purchase Reports &amp; Procurement Analytics</h2>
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
            {selectedBranchName} · <strong className="text-white">{kpis?.purchaseCount ?? 0}</strong> bills · {dateFrom} → {dateTo}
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
            <label className="block text-[10px] uppercase font-bold text-[#8fa89e] mb-1">Purchase Type</label>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as PurchaseReportTypeFilter)}
              className="w-full bg-[#041917] border border-[#164e48] rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-teal-400"
            >
              <option value="all">All Types</option>
              <option value="cash">Cash Purchase</option>
              <option value="credit">Credit Terms</option>
              <option value="mixed">Mixed / Partial</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] uppercase font-bold text-[#8fa89e] mb-1">Status</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as PurchaseReportStatusFilter)}
              className="w-full bg-[#041917] border border-[#164e48] rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-teal-400"
            >
              <option value="active">Posted GRNs</option>
              <option value="paid">Paid in Full</option>
              <option value="partial">Partially Paid</option>
              <option value="unpaid">Unpaid Payables</option>
              <option value="pending">Draft / Pending Approval</option>
              <option value="cancelled">Cancelled / Reversed</option>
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
                placeholder="PO #, supplier, SKU..."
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
            <span>Net Purchases</span>
            <ShoppingBag className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-lg font-black text-white mt-1 font-mono">{fmtRs(kpis?.netPurchases ?? 0)}</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Gross: <span className="text-teal-200">{fmtRs(kpis?.grossPurchases ?? 0)}</span>
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-teal-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Paid to Suppliers</span>
            <Wallet className="w-4 h-4 text-teal-400" />
          </div>
          <div className="text-lg font-black text-emerald-300 mt-1 font-mono">{fmtRs(kpis?.totalPaid ?? 0)}</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Settled: <strong className="text-white">{fmtPct(kpis?.settlementRatePct ?? 0)}</strong> · Bank {fmtRs(kpis?.bankTotal ?? 0)}
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-amber-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Outstanding AP</span>
            <CreditCard className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-lg font-black text-amber-300 mt-1 font-mono">{fmtRs(kpis?.outstandingPayable ?? 0)}</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Overdue: <strong className="text-rose-300">{fmtRs(kpis?.overduePayable ?? 0)}</strong>
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-cyan-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>GRNs &amp; Units</span>
            <Package className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-lg font-black text-white mt-1 font-mono">
            {kpis?.purchaseCount ?? 0} <span className="text-xs font-semibold text-[#8fa89e]">({fmtQty(kpis?.totalUnitsReceived ?? 0)} pcs)</span>
          </div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Avg PO: <strong className="text-white">{fmtRs(kpis?.averagePoValue ?? 0)}</strong>
            {(kpis?.freeUnitsReceived ?? 0) > 0 ? ` · +${fmtQty(kpis?.freeUnitsReceived ?? 0)} free` : ''}
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-violet-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Landed &amp; Tax</span>
            <Truck className="w-4 h-4 text-violet-400" />
          </div>
          <div className="text-lg font-black text-violet-300 mt-1 font-mono">
            {fmtRs((kpis?.totalLandedExtras ?? 0) + (kpis?.totalTax ?? 0))}
          </div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Freight/Other: {fmtRs(kpis?.totalLandedExtras ?? 0)} · Tax {fmtRs(kpis?.totalTax ?? 0)}
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-rose-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Returns &amp; Pending</span>
            <RotateCcw className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-lg font-black text-rose-300 mt-1 font-mono">{fmtRs(kpis?.purchaseReturnsTotal ?? 0)}</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Pending POs: <strong className="text-white">{kpis?.pendingCount ?? 0}</strong> · Disc {fmtRs(kpis?.totalDiscounts ?? 0)}
          </div>
        </div>
      </div>

      {/* ── Navigation Tabs ────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#164e48] pb-2 no-print">
        {(
          [
            ['overview', 'Overview & Trends', ShoppingBag],
            ['register', `Purchase Register (${filteredPurchases.length})`, FileText],
            ['items', `Item & Cost Variance (${filteredItems.length})`, Package],
            ['categories', 'Category & Brand', Layers],
            ['vendors', `Suppliers (${filteredVendors.length})`, Building2],
            ['locations', 'Branch & Warehouse', Warehouse],
            ['returns', `Returns & Cost Audit (${filteredReturns.length})`, Percent],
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

      {/* ── Loading / Empty / Tab Body ─────────────────────────────────────── */}
      {reportQuery.isLoading ? (
        <div className="content-panel p-12 text-center text-sm text-teal-200">
          Loading live procurement records, supplier payments, landed costs &amp; returns...
        </div>
      ) : !dataset ? (
        <div className="content-panel p-12 text-center text-sm text-rose-300">
          Unable to load purchase report data. Please click Refresh.
        </div>
      ) : (
        <>
          {/* ══════════════ TAB 1: OVERVIEW & TRENDS ══════════════ */}
          {activeTab === 'overview' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="content-panel p-4 lg:col-span-2">
                  <div className="mb-3">
                    <h3 className="text-sm font-bold text-white">Daily Net Purchases vs. Supplier Settlements</h3>
                    <p className="text-[11px] text-[#8fa89e]">Net Procurement Spend (bars) vs. Paid Amount (line)</p>
                  </div>
                  <div className="h-72 w-full">
                    {dataset.dailyTrend.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-xs text-[#8fa89e]">
                        No purchase trend points for this period.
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
                          <Bar dataKey="netPurchases" name="Net Purchases (Rs.)" fill="#10b981" radius={[4, 4, 0, 0]} />
                          <Line type="monotone" dataKey="paid" name="Paid to Vendors (Rs.)" stroke="#06b6d4" strokeWidth={2.5} dot={{ r: 3 }} />
                        </ComposedChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </div>

                {/* Settlement Mix Donut */}
                <div className="content-panel p-4 flex flex-col">
                  <h3 className="text-sm font-bold text-white">Settlement &amp; AP Mix</h3>
                  <p className="text-[11px] text-[#8fa89e] mb-2">Cash, Bank, Cheque, Advance &amp; Credit Payable split</p>
                  <div className="h-52 w-full">
                    {settlementMixData.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-xs text-[#8fa89e]">
                        No settlement records in selected period.
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <RechartsPieChart>
                          <Pie
                            data={settlementMixData}
                            dataKey="value"
                            nameKey="name"
                            cx="50%"
                            cy="50%"
                            innerRadius={48}
                            outerRadius={78}
                            paddingAngle={3}
                          >
                            {settlementMixData.map((entry, idx) => (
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
                    {settlementMixData.map((item, idx) => {
                      const totalMix = settlementMixData.reduce((acc, x) => acc + x.value, 0)
                      const share = totalMix > 0 ? (item.value / totalMix) * 100 : 0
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

              {/* Top Suppliers + Top Procured SKUs Snapshot */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="content-panel p-4">
                  <div className="flex items-center justify-between mb-3">
                    <div>
                      <h3 className="text-sm font-bold text-white">Top Suppliers by Spend</h3>
                      <p className="text-[11px] text-[#8fa89e]">Highest volume vendors in selected date range</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('vendors')}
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
                          <th className="py-2 pl-2 text-right">Payable</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dataset.vendorPurchases.slice(0, 6).map((v) => (
                          <tr key={v.vendorId} className="border-b border-[#164e48]/40">
                            <td className="py-2 pr-2">
                              <div className="font-semibold text-white">{v.vendorName}</div>
                              <div className="text-[10px] text-[#8fa89e]">{v.vendorCode} · Last: {v.lastPurchaseDate}</div>
                            </td>
                            <td className="py-2 px-2 text-right font-mono text-teal-200">{v.poCount}</td>
                            <td className="py-2 px-2 text-right font-mono text-white font-semibold">{fmtRs(v.netSpend)}</td>
                            <td className="py-2 pl-2 text-right font-mono text-amber-300">{fmtRs(v.periodPayable)}</td>
                          </tr>
                        ))}
                        {dataset.vendorPurchases.length === 0 && (
                          <tr>
                            <td colSpan={4} className="py-6 text-center text-[#8fa89e]">
                              No supplier purchases recorded in this period.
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
                      <h3 className="text-sm font-bold text-white">Top Procured SKUs</h3>
                      <p className="text-[11px] text-[#8fa89e]">Items with highest purchase spend &amp; unit cost</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('items')}
                      className="text-xs font-semibold text-emerald-300 hover:text-emerald-200 cursor-pointer"
                    >
                      View all →
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                          <th className="py-2 pr-2">Item</th>
                          <th className="py-2 px-2 text-right">Qty</th>
                          <th className="py-2 px-2 text-right">Avg Cost</th>
                          <th className="py-2 pl-2 text-right">Total Spend</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dataset.productPurchases.slice(0, 6).map((p) => (
                          <tr key={p.key} className="border-b border-[#164e48]/40">
                            <td className="py-2 pr-2">
                              <div className="font-semibold text-white">{p.productName}</div>
                              <div className="text-[10px] text-[#8fa89e]">{p.sku} · {p.categoryName}</div>
                            </td>
                            <td className="py-2 px-2 text-right font-mono text-teal-200">{fmtQty(p.qtyPurchased)}</td>
                            <td className="py-2 px-2 text-right font-mono text-cyan-300">{fmtRs(p.avgUnitCost)}</td>
                            <td className="py-2 pl-2 text-right font-mono text-white font-semibold">{fmtRs(p.totalSpend)}</td>
                          </tr>
                        ))}
                        {dataset.productPurchases.length === 0 && (
                          <tr>
                            <td colSpan={4} className="py-6 text-center text-[#8fa89e]">
                              No itemized purchase lines found for this period.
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

          {/* ══════════════ TAB 2: PURCHASE REGISTER ══════════════ */}
          {activeTab === 'register' && (
            <div className="content-panel p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-white">Purchase / GRN Register (Click any row for item cost breakdown)</h3>
                  <p className="text-[11px] text-[#8fa89e]">Bill-wise procurement spend, landed extras, paid amounts &amp; AP due status</p>
                </div>
                <div className="text-xs text-[#8fa89e] font-mono">
                  {filteredPurchases.length} bills · Total {fmtRs(registerTotals.grandTotal)}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                      <th className="py-2.5 px-2">
                        <button type="button" onClick={() => toggleRegisterSort('date')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                          Date / Due <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2">PO / Vendor Inv #</th>
                      <th className="py-2.5 px-2">Supplier</th>
                      <th className="py-2.5 px-2">Branch / Warehouse</th>
                      <th className="py-2.5 px-2 text-right">Units</th>
                      <th className="py-2.5 px-2 text-right">Extras &amp; Tax</th>
                      <th className="py-2.5 px-2 text-right">
                        <button type="button" onClick={() => toggleRegisterSort('grandTotal')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                          Grand Total <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2 text-right">
                        <button type="button" onClick={() => toggleRegisterSort('paidAmount')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                          Paid <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2 text-right">
                        <button type="button" onClick={() => toggleRegisterSort('balanceAmount')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                          Balance <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPurchases.map((po) => (
                      <tr
                        key={po.id}
                        onClick={() => setSelectedPurchase(po)}
                        className="border-b border-[#164e48]/40 hover:bg-[#0d3b35]/50 cursor-pointer transition"
                      >
                        <td className="py-2 px-2 whitespace-nowrap font-mono text-teal-200">
                          <div>{po.date}</div>
                          <div className={`text-[10px] ${po.isOverdue ? 'text-rose-400 font-bold' : 'text-[#8fa89e]'}`}>
                            Due: {po.dueDate}
                          </div>
                        </td>
                        <td className="py-2 px-2 whitespace-nowrap">
                          <div className="font-bold text-white">{po.purchaseNumber}</div>
                          <div className="text-[10px] text-[#8fa89e]">Inv: {po.vendorInvoiceNumber}</div>
                        </td>
                        <td className="py-2 px-2">
                          <div className="font-medium text-white">{po.vendorName}</div>
                          <div className="text-[10px] text-[#8fa89e]">{po.vendorCode} · {po.purchaseType}</div>
                        </td>
                        <td className="py-2 px-2">
                          <div className="text-teal-100">{po.branchName}</div>
                          <div className="text-[10px] text-[#8fa89e]">{po.warehouseName}</div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono">
                          {fmtQty(po.unitsReceived)}
                          {po.freeUnits > 0 && <div className="text-[10px] text-emerald-300">+{fmtQty(po.freeUnits)} free</div>}
                        </td>
                        <td className="py-2 px-2 text-right font-mono text-violet-300">{fmtRs(po.landedExtras + po.taxTotal)}</td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-white">{fmtRs(po.grandTotal)}</td>
                        <td className="py-2 px-2 text-right font-mono text-emerald-300">{fmtRs(po.paidAmount)}</td>
                        <td className="py-2 px-2 text-right font-mono text-amber-300">{fmtRs(po.balanceAmount)}</td>
                        <td className="py-2 px-2 text-center">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              po.status === 'cancelled' || po.status === 'reversed'
                                ? 'bg-rose-500/20 text-rose-300'
                                : po.status !== 'posted'
                                ? 'bg-violet-500/20 text-violet-300'
                                : po.isOverdue
                                ? 'bg-rose-500/25 text-rose-200'
                                : po.paymentStatus === 'paid'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : po.paymentStatus === 'partial'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-rose-500/20 text-rose-300'
                            }`}
                          >
                            {po.status !== 'posted' ? po.status : po.isOverdue ? 'overdue' : po.paymentStatus}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {filteredPurchases.length === 0 && (
                      <tr>
                        <td colSpan={10} className="py-10 text-center text-[#8fa89e]">
                          No purchase bills match the selected filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {filteredPurchases.length > 0 && (
                    <tfoot>
                      <tr className="bg-[#041917] font-bold text-white border-t-2 border-[#164e48]">
                        <td colSpan={4} className="py-2.5 px-2">TOTAL ({filteredPurchases.length} Purchases)</td>
                        <td className="py-2.5 px-2 text-right font-mono">{fmtQty(registerTotals.units)}</td>
                        <td className="py-2.5 px-2 text-right font-mono text-violet-300">{fmtRs(registerTotals.extras + registerTotals.tax)}</td>
                        <td className="py-2.5 px-2 text-right font-mono">{fmtRs(registerTotals.grandTotal)}</td>
                        <td className="py-2.5 px-2 text-right font-mono text-emerald-300">{fmtRs(registerTotals.paid)}</td>
                        <td className="py-2.5 px-2 text-right font-mono text-amber-300">{fmtRs(registerTotals.balance)}</td>
                        <td />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          )}

          {/* ══════════════ TAB 3: ITEM & COST VARIANCE ══════════════ */}
          {activeTab === 'items' && (
            <div className="space-y-4">
              {filteredItems.length > 0 && (
                <div className="content-panel p-4">
                  <h3 className="text-sm font-bold text-white mb-1">Top 10 Procured SKUs by Spend</h3>
                  <p className="text-[11px] text-[#8fa89e] mb-3">Total expenditure per product SKU</p>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={filteredItems.slice(0, 10)}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#164e48" />
                        <XAxis dataKey="sku" stroke="#8fa89e" tick={{ fontSize: 10 }} />
                        <YAxis stroke="#8fa89e" tick={{ fontSize: 11 }} />
                        <Tooltip
                          contentStyle={{ backgroundColor: '#041917', borderColor: '#164e48', borderRadius: 8, fontSize: 12 }}
                          formatter={tooltipRsFormatter}
                        />
                        <Bar dataKey="totalSpend" name="Total Spend (Rs.)" fill="#10b981" radius={[4, 4, 0, 0]} />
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
                          <button type="button" onClick={() => toggleItemSort('qtyPurchased')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                            Qty (+Free) <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="py-2.5 px-2 text-right">
                          <button type="button" onClick={() => toggleItemSort('totalSpend')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                            Total Spend <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="py-2.5 px-2 text-right">
                          <button type="button" onClick={() => toggleItemSort('avgUnitCost')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                            Avg Cost <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="py-2.5 px-2 text-right">Min – Max Cost</th>
                        <th className="py-2.5 px-2 text-right">
                          <button type="button" onClick={() => toggleItemSort('lastUnitCost')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                            Last Cost <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="py-2.5 px-2 text-right">Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredItems.map((p) => (
                        <tr key={p.key} className="border-b border-[#164e48]/40 hover:bg-[#0d3b35]/40">
                          <td className="py-2 px-2 font-mono text-teal-200 whitespace-nowrap">{p.sku}</td>
                          <td className="py-2 px-2">
                            <div className="font-semibold text-white">{p.productName}</div>
                            <div className="text-[10px] text-[#8fa89e]">
                              {p.variantName} · {p.poCount} GRNs · {p.supplierCount} vendor(s)
                            </div>
                          </td>
                          <td className="py-2 px-2">
                            <div className="text-teal-100">{p.categoryName}</div>
                            <div className="text-[10px] text-[#8fa89e]">{p.brandName}</div>
                          </td>
                          <td className="py-2 px-2 text-right font-mono text-white">
                            {fmtQty(p.qtyPurchased)}
                            {p.freeQty > 0 && <span className="text-[10px] text-emerald-300"> (+{fmtQty(p.freeQty)})</span>}
                          </td>
                          <td className="py-2 px-2 text-right font-mono font-bold text-white">{fmtRs(p.totalSpend)}</td>
                          <td className="py-2 px-2 text-right font-mono text-cyan-300">{fmtRs(p.avgUnitCost)}</td>
                          <td className="py-2 px-2 text-right font-mono text-[#8fa89e]">
                            {fmtAmount(p.minUnitCost)} – {fmtAmount(p.maxUnitCost)}
                          </td>
                          <td className="py-2 px-2 text-right font-mono text-emerald-300">{fmtRs(p.lastUnitCost)}</td>
                          <td className="py-2 px-2 text-right">
                            <div className="text-[11px] font-mono text-teal-200">{fmtPct(p.sharePct)}</div>
                            <div className="w-16 h-1.5 bg-[#041917] rounded-full overflow-hidden ml-auto mt-0.5">
                              <div className="h-full bg-emerald-500" style={{ width: `${Math.min(100, p.sharePct)}%` }} />
                            </div>
                          </td>
                        </tr>
                      ))}
                      {filteredItems.length === 0 && (
                        <tr>
                          <td colSpan={9} className="py-10 text-center text-[#8fa89e]">
                            No itemized purchase lines match the selected filters.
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
              <div className="content-panel p-4">
                <div className="flex items-center gap-2 mb-3">
                  <Layers className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-sm font-bold text-white">Procurement by Category</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                        <th className="py-2 px-2">Category</th>
                        <th className="py-2 px-2 text-right">SKUs</th>
                        <th className="py-2 px-2 text-right">Qty (+Free)</th>
                        <th className="py-2 px-2 text-right">Total Spend</th>
                        <th className="py-2 px-2 text-right">Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dataset.categoryPurchases.map((c) => (
                        <tr key={c.name} className="border-b border-[#164e48]/40">
                          <td className="py-2 px-2 font-semibold text-white">{c.name}</td>
                          <td className="py-2 px-2 text-right font-mono text-[#8fa89e]">{c.skuCount}</td>
                          <td className="py-2 px-2 text-right font-mono text-teal-200">
                            {fmtQty(c.qtyPurchased)}{c.freeQty > 0 ? ` (+${fmtQty(c.freeQty)})` : ''}
                          </td>
                          <td className="py-2 px-2 text-right font-mono text-white font-semibold">{fmtRs(c.totalSpend)}</td>
                          <td className="py-2 px-2 text-right font-mono text-cyan-300">{fmtPct(c.sharePct)}</td>
                        </tr>
                      ))}
                      {dataset.categoryPurchases.length === 0 && (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-[#8fa89e]">
                            No category breakdown available for this period.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="content-panel p-4">
                <div className="flex items-center gap-2 mb-3">
                  <Tag className="w-4 h-4 text-cyan-400" />
                  <h3 className="text-sm font-bold text-white">Procurement by Brand</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                        <th className="py-2 px-2">Brand</th>
                        <th className="py-2 px-2 text-right">SKUs</th>
                        <th className="py-2 px-2 text-right">Qty (+Free)</th>
                        <th className="py-2 px-2 text-right">Total Spend</th>
                        <th className="py-2 px-2 text-right">Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dataset.brandPurchases.map((b) => (
                        <tr key={b.name} className="border-b border-[#164e48]/40">
                          <td className="py-2 px-2 font-semibold text-white">{b.name}</td>
                          <td className="py-2 px-2 text-right font-mono text-[#8fa89e]">{b.skuCount}</td>
                          <td className="py-2 px-2 text-right font-mono text-teal-200">
                            {fmtQty(b.qtyPurchased)}{b.freeQty > 0 ? ` (+${fmtQty(b.freeQty)})` : ''}
                          </td>
                          <td className="py-2 px-2 text-right font-mono text-white font-semibold">{fmtRs(b.totalSpend)}</td>
                          <td className="py-2 px-2 text-right font-mono text-cyan-300">{fmtPct(b.sharePct)}</td>
                        </tr>
                      ))}
                      {dataset.brandPurchases.length === 0 && (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-[#8fa89e]">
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

          {/* ══════════════ TAB 5: SUPPLIERS ══════════════ */}
          {activeTab === 'vendors' && (
            <div className="content-panel p-4">
              <div className="mb-3">
                <h3 className="text-sm font-bold text-white">Supplier Spend, Settlements &amp; AP Exposure</h3>
                <p className="text-[11px] text-[#8fa89e]">Period procurement combined with live vendor AP balances</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                      <th className="py-2.5 px-2">Supplier</th>
                      <th className="py-2.5 px-2 text-right">POs</th>
                      <th className="py-2.5 px-2 text-right">Units</th>
                      <th className="py-2.5 px-2 text-right">Gross Spend</th>
                      <th className="py-2.5 px-2 text-right">Returns</th>
                      <th className="py-2.5 px-2 text-right">Net Spend</th>
                      <th className="py-2.5 px-2 text-right">Paid</th>
                      <th className="py-2.5 px-2 text-right">Period Payable</th>
                      <th className="py-2.5 px-2 text-right">Live AP Due</th>
                      <th className="py-2.5 px-2 text-right">Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredVendors.map((v) => (
                      <tr key={v.vendorId} className="border-b border-[#164e48]/40 hover:bg-[#0d3b35]/40">
                        <td className="py-2 px-2">
                          <div className="font-semibold text-white">{v.vendorName}</div>
                          <div className="text-[10px] text-[#8fa89e]">{v.vendorCode} · Avg PO {fmtRs(v.avgPoValue)}</div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono">{v.poCount}</td>
                        <td className="py-2 px-2 text-right font-mono text-teal-200">{fmtQty(v.unitsReceived)}</td>
                        <td className="py-2 px-2 text-right font-mono text-white">{fmtRs(v.grossSpend)}</td>
                        <td className="py-2 px-2 text-right font-mono text-rose-300">{fmtRs(v.returnsTotal)}</td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-white">{fmtRs(v.netSpend)}</td>
                        <td className="py-2 px-2 text-right font-mono text-emerald-300">{fmtRs(v.totalPaid)}</td>
                        <td className="py-2 px-2 text-right font-mono text-amber-300">{fmtRs(v.periodPayable)}</td>
                        <td className="py-2 px-2 text-right font-mono">
                          <div className="text-white">{fmtRs(v.liveTotalOutstanding)}</div>
                          {v.liveOverdueAmount > 0 && (
                            <div className="text-[10px] text-rose-400">Overdue {fmtRs(v.liveOverdueAmount)}</div>
                          )}
                        </td>
                        <td className="py-2 px-2 text-right font-mono text-cyan-300">{fmtPct(v.sharePct)}</td>
                      </tr>
                    ))}
                    {filteredVendors.length === 0 && (
                      <tr>
                        <td colSpan={10} className="py-10 text-center text-[#8fa89e]">
                          No supplier transactions match the selected filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ══════════════ TAB 6: BRANCH & WAREHOUSE ══════════════ */}
          {activeTab === 'locations' && (
            <div className="space-y-4">
              <div className="content-panel p-4">
                <h3 className="text-sm font-bold text-white mb-3">Branch Procurement Summary</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                        <th className="py-2 px-2">Branch</th>
                        <th className="py-2 px-2 text-right">POs</th>
                        <th className="py-2 px-2 text-right">Units</th>
                        <th className="py-2 px-2 text-right">Gross Spend</th>
                        <th className="py-2 px-2 text-right">Returns</th>
                        <th className="py-2 px-2 text-right">Net Spend</th>
                        <th className="py-2 px-2 text-right">Paid</th>
                        <th className="py-2 px-2 text-right">Payable</th>
                        <th className="py-2 px-2 text-right">Landed Extras</th>
                        <th className="py-2 px-2 text-right">Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dataset.branchPurchases.map((b) => (
                        <tr key={b.id} className="border-b border-[#164e48]/40">
                          <td className="py-2 px-2 font-semibold text-white">{b.name}</td>
                          <td className="py-2 px-2 text-right font-mono">{b.poCount}</td>
                          <td className="py-2 px-2 text-right font-mono text-teal-200">{fmtQty(b.unitsReceived)}</td>
                          <td className="py-2 px-2 text-right font-mono text-white">{fmtRs(b.grossSpend)}</td>
                          <td className="py-2 px-2 text-right font-mono text-rose-300">{fmtRs(b.returnsTotal)}</td>
                          <td className="py-2 px-2 text-right font-mono font-bold text-emerald-300">{fmtRs(b.netSpend)}</td>
                          <td className="py-2 px-2 text-right font-mono text-teal-200">{fmtRs(b.paid)}</td>
                          <td className="py-2 px-2 text-right font-mono text-amber-300">{fmtRs(b.payable)}</td>
                          <td className="py-2 px-2 text-right font-mono text-violet-300">{fmtRs(b.landedExtras)}</td>
                          <td className="py-2 px-2 text-right font-mono text-cyan-300">{fmtPct(b.sharePct)}</td>
                        </tr>
                      ))}
                      {dataset.branchPurchases.length === 0 && (
                        <tr>
                          <td colSpan={10} className="py-8 text-center text-[#8fa89e]">
                            No branch procurement recorded in this period.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="content-panel p-4">
                <h3 className="text-sm font-bold text-white mb-3">Warehouse Stock Inward Summary</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                        <th className="py-2 px-2">Warehouse</th>
                        <th className="py-2 px-2 text-right">GRNs</th>
                        <th className="py-2 px-2 text-right">Units Received</th>
                        <th className="py-2 px-2 text-right">Gross Spend</th>
                        <th className="py-2 px-2 text-right">Returns</th>
                        <th className="py-2 px-2 text-right">Net Spend</th>
                        <th className="py-2 px-2 text-right">Landed Extras</th>
                        <th className="py-2 px-2 text-right">Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dataset.warehousePurchases.map((w) => (
                        <tr key={w.id} className="border-b border-[#164e48]/40">
                          <td className="py-2 px-2 font-semibold text-white">{w.name}</td>
                          <td className="py-2 px-2 text-right font-mono">{w.poCount}</td>
                          <td className="py-2 px-2 text-right font-mono text-teal-200">{fmtQty(w.unitsReceived)}</td>
                          <td className="py-2 px-2 text-right font-mono text-white">{fmtRs(w.grossSpend)}</td>
                          <td className="py-2 px-2 text-right font-mono text-rose-300">{fmtRs(w.returnsTotal)}</td>
                          <td className="py-2 px-2 text-right font-mono font-bold text-emerald-300">{fmtRs(w.netSpend)}</td>
                          <td className="py-2 px-2 text-right font-mono text-violet-300">{fmtRs(w.landedExtras)}</td>
                          <td className="py-2 px-2 text-right font-mono text-cyan-300">{fmtPct(w.sharePct)}</td>
                        </tr>
                      ))}
                      {dataset.warehousePurchases.length === 0 && (
                        <tr>
                          <td colSpan={8} className="py-8 text-center text-[#8fa89e]">
                            No warehouse receipts recorded in this period.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ══════════════ TAB 7: RETURNS & COST AUDIT ══════════════ */}
          {activeTab === 'returns' && (
            <div className="space-y-4">
              <div className="content-panel p-4">
                <div className="mb-3">
                  <h3 className="text-sm font-bold text-white">Purchase Returns &amp; Supplier Debit Notes</h3>
                  <p className="text-[11px] text-[#8fa89e]">
                    Return Rate: <strong className="text-rose-300">{fmtPct(kpis?.returnRatePct ?? 0)}</strong> of gross purchases ({fmtRs(kpis?.purchaseReturnsTotal ?? 0)})
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                        <th className="py-2 px-2">Return #</th>
                        <th className="py-2 px-2">Date</th>
                        <th className="py-2 px-2">Original PO</th>
                        <th className="py-2 px-2">Supplier</th>
                        <th className="py-2 px-2">Reason</th>
                        <th className="py-2 px-2 text-right">Return Total</th>
                        <th className="py-2 px-2 text-right">Refund / Credit</th>
                        <th className="py-2 px-2 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredReturns.map((ret) => (
                        <tr key={ret.id} className="border-b border-[#164e48]/40">
                          <td className="py-2 px-2 font-bold text-white">{ret.return_number}</td>
                          <td className="py-2 px-2 font-mono text-teal-200">{(ret.return_date || '').slice(0, 10)}</td>
                          <td className="py-2 px-2 font-mono text-[#8fa89e]">{ret.purchase_number || 'Unlinked'}</td>
                          <td className="py-2 px-2 text-white">{ret.vendor_name}</td>
                          <td className="py-2 px-2 text-[#8fa89e]">{ret.reason || '—'}</td>
                          <td className="py-2 px-2 text-right font-mono text-rose-300 font-bold">{fmtRs(Number(ret.grand_total || 0))}</td>
                          <td className="py-2 px-2 text-right font-mono text-amber-300">
                            {fmtRs(Number(ret.refund_amount || ret.balance_adjustment || 0))}
                          </td>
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
                            No purchase returns recorded in the selected date range.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="content-panel p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <AlertTriangle className="w-4 h-4 text-rose-400" />
                    <h3 className="text-sm font-bold text-white">Overdue Supplier Bills ({overduePurchases.length})</h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                          <th className="py-2 px-2">PO #</th>
                          <th className="py-2 px-2">Supplier</th>
                          <th className="py-2 px-2">Due Date</th>
                          <th className="py-2 px-2 text-right">Overdue Balance</th>
                        </tr>
                      </thead>
                      <tbody>
                        {overduePurchases.map((po) => (
                          <tr key={po.id} className="border-b border-[#164e48]/40">
                            <td className="py-2 px-2 font-bold text-white">{po.purchaseNumber}</td>
                            <td className="py-2 px-2 text-teal-100">{po.vendorName}</td>
                            <td className="py-2 px-2 font-mono text-rose-300">{po.dueDate}</td>
                            <td className="py-2 px-2 text-right font-mono font-bold text-rose-300">{fmtRs(po.balanceAmount)}</td>
                          </tr>
                        ))}
                        {overduePurchases.length === 0 && (
                          <tr>
                            <td colSpan={4} className="py-6 text-center text-[#8fa89e]">
                              No overdue supplier invoices in this period.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="content-panel p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <Truck className="w-4 h-4 text-violet-400" />
                    <h3 className="text-sm font-bold text-white">Landed Freight, Shipping &amp; Tax Audit</h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                          <th className="py-2 px-2">PO #</th>
                          <th className="py-2 px-2">Supplier</th>
                          <th className="py-2 px-2 text-right">Shipping/Other</th>
                          <th className="py-2 px-2 text-right">Tax</th>
                        </tr>
                      </thead>
                      <tbody>
                        {landedCostBills.map((po) => (
                          <tr key={po.id} className="border-b border-[#164e48]/40">
                            <td className="py-2 px-2 font-bold text-white">{po.purchaseNumber}</td>
                            <td className="py-2 px-2 text-teal-100">{po.vendorName}</td>
                            <td className="py-2 px-2 text-right font-mono text-violet-300">{fmtRs(po.landedExtras)}</td>
                            <td className="py-2 px-2 text-right font-mono text-cyan-300">{fmtRs(po.taxTotal)}</td>
                          </tr>
                        ))}
                        {landedCostBills.length === 0 && (
                          <tr>
                            <td colSpan={4} className="py-6 text-center text-[#8fa89e]">
                              No extra freight or tax charges recorded in this period.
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
        </>
      )}

      {/* ── Slide-Over GRN Detail Drawer ───────────────────────────────────── */}
      {selectedPurchase && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex justify-end no-print">
          <div className="w-full max-w-2xl bg-[#071d1a] border-l border-[#164e48] h-full overflow-y-auto p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between border-b border-[#164e48] pb-4">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-emerald-400 font-bold">GRN / Purchase Breakdown</div>
                <h2 className="text-xl font-black text-white mt-0.5">{selectedPurchase.purchaseNumber}</h2>
                <p className="text-xs text-[#8fa89e] mt-1">
                  {selectedPurchase.date} · Vendor Inv: {selectedPurchase.vendorInvoiceNumber} · {selectedPurchase.branchName} / {selectedPurchase.warehouseName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPurchase(null)}
                className="p-2 rounded-lg bg-[#041917] hover:bg-[#0d3b35] text-teal-200 cursor-pointer"
                aria-label="Close detail drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3">
                <div className="text-[10px] uppercase text-[#8fa89e]">Supplier</div>
                <div className="text-xs font-bold text-white mt-1">{selectedPurchase.vendorName}</div>
              </div>
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3">
                <div className="text-[10px] uppercase text-[#8fa89e]">Grand Total</div>
                <div className="text-sm font-black font-mono text-white mt-1">{fmtRs(selectedPurchase.grandTotal)}</div>
              </div>
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3">
                <div className="text-[10px] uppercase text-[#8fa89e]">Paid</div>
                <div className="text-sm font-black font-mono text-emerald-300 mt-1">{fmtRs(selectedPurchase.paidAmount)}</div>
              </div>
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3">
                <div className="text-[10px] uppercase text-[#8fa89e]">AP Balance</div>
                <div className="text-sm font-black font-mono text-amber-300 mt-1">{fmtRs(selectedPurchase.balanceAmount)}</div>
              </div>
            </div>

            <div>
              <h4 className="text-xs uppercase font-bold text-teal-300 mb-2">Line Items ({selectedPurchase.items.length})</h4>
              <div className="overflow-x-auto border border-[#164e48] rounded-xl">
                <table className="w-full text-xs">
                  <thead className="bg-[#041917] text-[#8fa89e]">
                    <tr>
                      <th className="py-2 px-3 text-left">Item / Batch</th>
                      <th className="py-2 px-2 text-right">Qty</th>
                      <th className="py-2 px-2 text-right">Unit Cost</th>
                      <th className="py-2 px-2 text-right">Landed Cost</th>
                      <th className="py-2 px-3 text-right">Line Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedPurchase.items.map((it) => (
                      <tr key={it.id} className="border-t border-[#164e48]/50">
                        <td className="py-2 px-3">
                          <div className="font-semibold text-white">{it.product_name}</div>
                          <div className="text-[10px] text-[#8fa89e]">
                            {it.sku} · {it.variant_name}
                            {it.batch_reference ? ` · Batch ${it.batch_reference}` : ''}
                            {it.expiry_date ? ` · Exp ${it.expiry_date}` : ''}
                          </div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono">
                          {fmtQty(it.quantity)}
                          {Number(it.free_quantity || 0) > 0 && (
                            <span className="text-[10px] text-emerald-300"> (+{fmtQty(it.free_quantity)})</span>
                          )}
                        </td>
                        <td className="py-2 px-2 text-right font-mono">{fmtRs(Number(it.unit_cost || 0))}</td>
                        <td className="py-2 px-2 text-right font-mono text-cyan-300">
                          {fmtRs(Number(it.final_unit_cost ?? it.unit_cost ?? 0))}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-white">
                          {fmtRs(Number(it.line_total || 0))}
                        </td>
                      </tr>
                    ))}
                    {selectedPurchase.items.length === 0 && (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-[#8fa89e]">
                          No itemized lines cached for this purchase bill.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[#164e48]">
              <Link
                to={`/purchases/${selectedPurchase.id}`}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300 hover:text-emerald-200"
              >
                Open Full Purchase Bill <ExternalLink className="w-3.5 h-3.5" />
              </Link>
              <button
                type="button"
                onClick={() => setSelectedPurchase(null)}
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
