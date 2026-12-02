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
  Boxes,
  Calendar,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  RefreshCw,
  Search,
  Package,
  TrendingUp,
  AlertTriangle,
  Archive,
  Layers,
  Tag,
  Warehouse,
  ArrowRightLeft,
  ArrowUpDown,
  X,
  ExternalLink,
  Award,
} from 'lucide-react'
import {
  fetchInventoryReportData,
  type InventoryHealthFilter,
  type InventoryValuationRow,
} from '../services/inventoryReportsService'
import { fetchBranchesLookup } from '../services/orderService'
import { colomboNow } from '../lib/dates'

type InventoryTab =
  | 'overview'
  | 'valuation'
  | 'reorder'
  | 'slow'
  | 'categories'
  | 'locations'
  | 'movements'

type DatePreset = 'today' | 'week' | 'month' | 'days30' | 'quarter' | 'year'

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

const ABC_COLORS = ['#10b981', '#06b6d4', '#f59e0b']

function tooltipRsFormatter(value: unknown): string {
  return fmtRs(Number(value || 0))
}

export const InventoryReportsPage: React.FC = () => {
  const now = colomboNow()
  const todayStr = now.format('YYYY-MM-DD')
  const monthStartStr = now.startOf('month').format('YYYY-MM-DD')

  const [dateFrom, setDateFrom] = useState<string>(monthStartStr)
  const [dateTo, setDateTo] = useState<string>(todayStr)
  const [activePreset, setActivePreset] = useState<DatePreset | null>('month')
  const [branchFilter, setBranchFilter] = useState<string>('all')
  const [warehouseFilter, setWarehouseFilter] = useState<string>('all')
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [healthFilter, setHealthFilter] = useState<InventoryHealthFilter>('all')
  const [searchTerm, setSearchTerm] = useState<string>('')
  const [activeTab, setActiveTab] = useState<InventoryTab>('overview')
  const [selectedSku, setSelectedSku] = useState<InventoryValuationRow | null>(null)
  const [valSort, setValSort] = useState<{
    key: 'costValue' | 'retailValue' | 'qtyOnHand' | 'potentialMargin' | 'periodSoldQty'
    dir: 'asc' | 'desc'
  }>({ key: 'costValue', dir: 'desc' })

  const { data: branches = [] } = useQuery({
    queryKey: ['inventory-reports-branches'],
    queryFn: fetchBranchesLookup,
  })

  const selectedBranchName = useMemo(() => {
    if (branchFilter === 'all') return 'All Branches (Consolidated)'
    const found = (branches as Array<{ id: string; name: string }>).find((b) => b.id === branchFilter)
    return found?.name || branchFilter
  }, [branchFilter, branches])

  const reportQuery = useQuery({
    queryKey: [
      'inventory-reports-dataset',
      dateFrom,
      dateTo,
      branchFilter,
      warehouseFilter,
      categoryFilter,
      healthFilter,
    ],
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: () =>
      fetchInventoryReportData({
        dateFrom,
        dateTo,
        branchId: branchFilter,
        warehouseId: warehouseFilter,
        categoryName: categoryFilter,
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
    } else if (preset === 'days30') {
      setDateFrom(ref.subtract(29, 'day').format('YYYY-MM-DD'))
      setDateTo(ref.format('YYYY-MM-DD'))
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

  const matchesSearch = useMemo(
    () => (r: InventoryValuationRow) =>
      !q ||
      r.productName.toLowerCase().includes(q) ||
      r.sku.toLowerCase().includes(q) ||
      r.productCode.toLowerCase().includes(q) ||
      r.barcode.toLowerCase().includes(q) ||
      r.categoryName.toLowerCase().includes(q) ||
      r.brandName.toLowerCase().includes(q) ||
      r.warehouseName.toLowerCase().includes(q),
    [q]
  )

  const filteredStockRows = useMemo(() => {
    const list = (dataset?.stockRows ?? []).filter(matchesSearch)
    return [...list].sort((a, b) => {
      const mult = valSort.dir === 'asc' ? 1 : -1
      return (a[valSort.key] - b[valSort.key]) * mult
    })
  }, [dataset?.stockRows, matchesSearch, valSort])

  const filteredLowRows = useMemo(
    () => (dataset?.lowAndOutRows ?? []).filter(matchesSearch),
    [dataset?.lowAndOutRows, matchesSearch]
  )

  const filteredSlowRows = useMemo(
    () => (dataset?.slowMovingRows ?? []).filter(matchesSearch),
    [dataset?.slowMovingRows, matchesSearch]
  )

  const filteredMovements = useMemo(() => {
    const list = dataset?.movements ?? []
    if (!q) return list
    return list.filter(
      (m) =>
        (m.product_name || '').toLowerCase().includes(q) ||
        (m.sku || '').toLowerCase().includes(q) ||
        (m.reference_number || '').toLowerCase().includes(q) ||
        (m.movement_type || '').toLowerCase().includes(q) ||
        (m.warehouse_name || '').toLowerCase().includes(q)
    )
  }, [dataset?.movements, q])

  const abcChartData = useMemo(() => {
    const k = dataset?.kpis
    if (!k) return []
    return [
      { name: `Class A (${k.classACount} SKUs)`, value: k.classAValue },
      { name: `Class B (${k.classBCount} SKUs)`, value: k.classBValue },
      { name: `Class C (${k.classCCount} SKUs)`, value: k.classCValue },
    ].filter((x) => x.value > 0)
  }, [dataset?.kpis])

  const kpis = dataset?.kpis

  const valuationTotals = useMemo(() => {
    return filteredStockRows.reduce(
      (acc, r) => ({
        onHand: acc.onHand + r.qtyOnHand,
        avail: acc.avail + r.availableQty,
        costValue: acc.costValue + r.costValue,
        retailValue: acc.retailValue + r.retailValue,
        margin: acc.margin + r.potentialMargin,
        soldQty: acc.soldQty + r.periodSoldQty,
      }),
      { onHand: 0, avail: 0, costValue: 0, retailValue: 0, margin: 0, soldQty: 0 }
    )
  }, [filteredStockRows])

  const reorderTotals = useMemo(() => {
    return filteredLowRows.reduce(
      (acc, r) => ({
        shortage: acc.shortage + r.shortageQty,
        estCost: acc.estCost + r.estReorderCost,
      }),
      { shortage: 0, estCost: 0 }
    )
  }, [filteredLowRows])

  // ── Exports ─────────────────────────────────────────────────────────────────
  const handleExportExcel = () => {
    if (!dataset) return
    const wb = XLSX.utils.book_new()

    const summaryRows = [
      { Metric: 'Movement Velocity Window', Value: `${dateFrom} to ${dateTo}` },
      { Metric: 'Branch Scope', Value: selectedBranchName },
      { Metric: 'Unique SKUs', Value: dataset.kpis.totalSkus },
      { Metric: 'Total Units On Hand', Value: dataset.kpis.totalUnitsOnHand },
      { Metric: 'Reserved Units', Value: dataset.kpis.totalReservedUnits },
      { Metric: 'Available Units', Value: dataset.kpis.totalAvailableUnits },
      { Metric: 'Inventory Cost Value (WAC)', Value: dataset.kpis.totalCostValue },
      { Metric: 'Potential Retail Value', Value: dataset.kpis.totalRetailValue },
      { Metric: 'Unrealized Gross Profit', Value: dataset.kpis.potentialGrossProfit },
      { Metric: 'Potential Margin (%)', Value: Number(dataset.kpis.potentialMarginPct.toFixed(2)) },
      { Metric: 'Low Stock SKUs', Value: dataset.kpis.lowStockSkus },
      { Metric: 'Out of Stock SKUs', Value: dataset.kpis.outOfStockSkus },
      { Metric: 'Estimated Reorder Spend', Value: dataset.kpis.estimatedReorderSpend },
      { Metric: 'Slow / Non-Moving SKUs', Value: dataset.kpis.slowMovingSkus },
      { Metric: 'Slow / Non-Moving Capital', Value: dataset.kpis.slowMovingValue },
      { Metric: 'Period Sales Velocity (Units)', Value: dataset.kpis.periodSoldUnits },
      { Metric: 'Period Damaged & Write-Off Cost', Value: dataset.kpis.damagedAndWriteOffCost },
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Summary')

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        filteredStockRows.map((r) => ({
          SKU: r.sku,
          Product: r.productName,
          Variant: r.variantName,
          Category: r.categoryName,
          Brand: r.brandName,
          Branch: r.branchName,
          Warehouse: r.warehouseName,
          OnHand: r.qtyOnHand,
          Available: r.availableQty,
          ReorderLevel: r.reorderLevel,
          UnitCost: r.unitCost,
          RetailPrice: r.retailPrice,
          CostValue: r.costValue,
          RetailValue: r.retailValue,
          UnrealizedProfit: r.potentialMargin,
          ABCClass: r.abcClass,
          Health: r.healthStatus,
          PeriodSoldQty: r.periodSoldQty,
          DaysOfCover: r.daysOfCover ?? 'N/A',
        }))
      ),
      'Stock Valuation'
    )

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        filteredLowRows.map((r) => ({
          SKU: r.sku,
          Product: r.productName,
          Warehouse: r.warehouseName,
          Available: r.availableQty,
          ReorderLevel: r.reorderLevel,
          Shortage: r.shortageQty,
          UnitCost: r.unitCost,
          EstReorderSpend: r.estReorderCost,
          Status: r.healthStatus,
        }))
      ),
      'Low & Reorder'
    )

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        filteredSlowRows.map((r) => ({
          SKU: r.sku,
          Product: r.productName,
          Category: r.categoryName,
          Warehouse: r.warehouseName,
          OnHand: r.qtyOnHand,
          CostValue: r.costValue,
          RetailValue: r.retailValue,
          ABCClass: r.abcClass,
        }))
      ),
      'Slow Moving'
    )

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        dataset.categoryBreakdown.map((c) => ({
          Category: c.name,
          SKUs: c.skuCount,
          UnitsOnHand: c.unitsOnHand,
          CostValue: c.costValue,
          RetailValue: c.retailValue,
          PotentialMargin: c.potentialMargin,
          MarginPct: Number(c.marginPct.toFixed(2)),
          LowStock: c.lowStockCount,
          OutOfStock: c.outOfStockCount,
        }))
      ),
      'Categories'
    )

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        filteredMovements.map((m) => ({
          Date: (m.movement_date || '').slice(0, 10),
          Reference: m.reference_number,
          Type: m.movement_type,
          SKU: m.sku,
          Product: m.product_name,
          Warehouse: m.warehouse_name,
          QtyIn: m.quantity_in,
          QtyOut: m.quantity_out,
          RunningQty: m.running_quantity,
          TotalCost: Number(m.total_cost || 0),
          User: m.created_user || 'System',
        }))
      ),
      'Movements'
    )

    XLSX.writeFile(wb, `baby-bloom-inventory-report_${dateFrom}_to_${dateTo}.xlsx`)
  }

  const handleExportCsv = () => {
    if (!dataset) return
    let headers: string[]
    let rows: string[][]

    if (activeTab === 'reorder') {
      headers = ['SKU', 'Product', 'Warehouse', 'Available', 'Reorder Level', 'Shortage', 'Unit Cost', 'Est Reorder Cost', 'Status']
      rows = filteredLowRows.map((r) => [
        `"${r.sku}"`,
        `"${r.productName.replace(/"/g, '""')}"`,
        `"${r.warehouseName.replace(/"/g, '""')}"`,
        r.availableQty.toFixed(2),
        r.reorderLevel.toFixed(2),
        r.shortageQty.toFixed(2),
        r.unitCost.toFixed(2),
        r.estReorderCost.toFixed(2),
        r.healthStatus,
      ])
    } else if (activeTab === 'slow') {
      headers = ['SKU', 'Product', 'Category', 'Warehouse', 'On Hand', 'Unit Cost', 'Cost Value', 'Retail Value']
      rows = filteredSlowRows.map((r) => [
        `"${r.sku}"`,
        `"${r.productName.replace(/"/g, '""')}"`,
        `"${r.categoryName.replace(/"/g, '""')}"`,
        `"${r.warehouseName.replace(/"/g, '""')}"`,
        r.qtyOnHand.toFixed(2),
        r.unitCost.toFixed(2),
        r.costValue.toFixed(2),
        r.retailValue.toFixed(2),
      ])
    } else if (activeTab === 'movements') {
      headers = ['Date', 'Reference', 'Type', 'SKU', 'Product', 'Warehouse', 'Qty In', 'Qty Out', 'Running', 'Cost']
      rows = filteredMovements.map((m) => [
        (m.movement_date || '').slice(0, 10),
        `"${m.reference_number}"`,
        m.movement_type,
        `"${m.sku}"`,
        `"${(m.product_name || '').replace(/"/g, '""')}"`,
        `"${(m.warehouse_name || '').replace(/"/g, '""')}"`,
        Number(m.quantity_in || 0).toFixed(2),
        Number(m.quantity_out || 0).toFixed(2),
        Number(m.running_quantity || 0).toFixed(2),
        Number(m.total_cost || 0).toFixed(2),
      ])
    } else {
      headers = ['SKU', 'Product', 'Category', 'Brand', 'Warehouse', 'On Hand', 'Available', 'WAC Cost', 'Cost Value', 'Retail Value', 'ABC', 'Status']
      rows = filteredStockRows.map((r) => [
        `"${r.sku}"`,
        `"${r.productName.replace(/"/g, '""')}"`,
        `"${r.categoryName.replace(/"/g, '""')}"`,
        `"${r.brandName.replace(/"/g, '""')}"`,
        `"${r.warehouseName.replace(/"/g, '""')}"`,
        r.qtyOnHand.toFixed(2),
        r.availableQty.toFixed(2),
        r.unitCost.toFixed(2),
        r.costValue.toFixed(2),
        r.retailValue.toFixed(2),
        r.abcClass,
        r.healthStatus,
      ])
    }

    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `inventory-report-${activeTab}_${dateFrom}_to_${dateTo}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleExportPdf = () => {
    if (!dataset) return
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
    doc.setFontSize(15)
    doc.text('Baby Bloom — Inventory Valuation & Stock Control Report', 14, 14)
    doc.setFontSize(9)
    doc.setTextColor(90, 90, 90)
    doc.text(
      `Velocity Window: ${dateFrom} to ${dateTo}   |   Branch: ${selectedBranchName}   |   Generated: ${colomboNow().format('YYYY-MM-DD HH:mm')}`,
      14,
      20
    )

    autoTable(doc, {
      startY: 25,
      head: [['Unique SKUs', 'Units On Hand', 'Cost Value (WAC)', 'Retail Value', 'Unrealized Profit', 'Low / OOS', 'Reorder Spend', 'Slow Stock Cap.']],
      body: [
        [
          String(dataset.kpis.totalSkus),
          fmtQty(dataset.kpis.totalUnitsOnHand),
          fmtRs(dataset.kpis.totalCostValue),
          fmtRs(dataset.kpis.totalRetailValue),
          `${fmtRs(dataset.kpis.potentialGrossProfit)} (${fmtPct(dataset.kpis.potentialMarginPct)})`,
          `${dataset.kpis.lowStockSkus} / ${dataset.kpis.outOfStockSkus}`,
          fmtRs(dataset.kpis.estimatedReorderSpend),
          fmtRs(dataset.kpis.slowMovingValue),
        ],
      ],
      theme: 'grid',
      styles: { fontSize: 8 },
      headStyles: { fillColor: [6, 95, 70] },
    })

    const lastY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 45

    if (activeTab === 'reorder') {
      autoTable(doc, {
        startY: lastY + 6,
        head: [['SKU', 'Product', 'Warehouse', 'Avail', 'Reorder Lvl', 'Shortage', 'Unit Cost', 'Est. Spend', 'Status']],
        body: filteredLowRows.slice(0, 60).map((r) => [
          r.sku,
          r.productName,
          r.warehouseName,
          fmtQty(r.availableQty),
          fmtQty(r.reorderLevel),
          fmtQty(r.shortageQty),
          fmtRs(r.unitCost),
          fmtRs(r.estReorderCost),
          r.healthStatus.toUpperCase(),
        ]),
        styles: { fontSize: 7.5 },
        headStyles: { fillColor: [180, 83, 9] },
      })
    } else {
      autoTable(doc, {
        startY: lastY + 6,
        head: [['SKU', 'Product', 'Category', 'Warehouse', 'On Hand', 'WAC Cost', 'Cost Value', 'Retail Value', 'ABC', 'Health']],
        body: filteredStockRows.slice(0, 60).map((r) => [
          r.sku,
          r.productName,
          r.categoryName,
          r.warehouseName,
          fmtQty(r.qtyOnHand),
          fmtRs(r.unitCost),
          fmtRs(r.costValue),
          fmtRs(r.retailValue),
          r.abcClass,
          r.healthStatus.toUpperCase(),
        ]),
        styles: { fontSize: 7.5 },
        headStyles: { fillColor: [15, 118, 110] },
      })
    }

    doc.save(`baby-bloom-inventory-report_${dateFrom}_to_${dateTo}.pdf`)
  }

  const toggleValSort = (key: 'costValue' | 'retailValue' | 'qtyOnHand' | 'potentialMargin' | 'periodSoldQty') => {
    setValSort((prev) =>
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
            <span aria-current="page">Inventory Reports</span>
          </nav>
          <h1 className="flex items-center gap-2.5">
            <Boxes className="w-7 h-7 text-emerald-400" />
            Inventory Reports &amp; Stock Valuation Analytics
          </h1>
          <p>
            Live WAC stock valuation, ABC classification, reorder shortages, slow-moving capital, warehouse balances &amp; movement audit.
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
        <h2 className="text-xl font-bold text-black">Baby Bloom — Inventory Reports &amp; Stock Valuation</h2>
        <p className="text-xs text-gray-700">
          Velocity Window: {dateFrom} to {dateTo} · Branch: {selectedBranchName} · Generated: {colomboNow().format('YYYY-MM-DD HH:mm')}
        </p>
      </div>

      {/* ── Filter Bar ─────────────────────────────────────────────────────── */}
      <div className="content-panel p-4 space-y-3 no-print">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#164e48]/70">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] uppercase tracking-wider font-bold text-teal-300/80 mr-1 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5" /> Velocity Window:
            </span>
            {(
              [
                ['today', 'Today'],
                ['week', 'Last 7 Days'],
                ['month', 'This Month'],
                ['days30', 'Last 30 Days'],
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
            {selectedBranchName} · <strong className="text-white">{kpis?.totalSkus ?? 0}</strong> SKUs · Velocity {dateFrom} → {dateTo}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3">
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
              onChange={(e) => {
                setBranchFilter(e.target.value)
                setWarehouseFilter('all')
              }}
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
            <label className="block text-[10px] uppercase font-bold text-[#8fa89e] mb-1">Warehouse</label>
            <select
              value={warehouseFilter}
              onChange={(e) => setWarehouseFilter(e.target.value)}
              className="w-full bg-[#041917] border border-[#164e48] rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-teal-400"
            >
              <option value="all">All Warehouses</option>
              {(dataset?.availableWarehouses ?? []).map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] uppercase font-bold text-[#8fa89e] mb-1">Category</label>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full bg-[#041917] border border-[#164e48] rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-teal-400"
            >
              <option value="all">All Categories</option>
              {(dataset?.availableCategories ?? []).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] uppercase font-bold text-[#8fa89e] mb-1">Stock Health</label>
            <select
              value={healthFilter}
              onChange={(e) => setHealthFilter(e.target.value as InventoryHealthFilter)}
              className="w-full bg-[#041917] border border-[#164e48] rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-teal-400"
            >
              <option value="all">All Stock Levels</option>
              <option value="healthy">Healthy Stock</option>
              <option value="low">Low Stock Alert</option>
              <option value="out_of_stock">Out of Stock (0)</option>
              <option value="slow_moving">Slow / Non-Moving</option>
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
                placeholder="SKU, product, barcode..."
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
            <span>Stock Cost Value (WAC)</span>
            <Boxes className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-lg font-black text-white mt-1 font-mono">{fmtRs(kpis?.totalCostValue ?? 0)}</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Class A: <strong className="text-teal-200">{kpis?.classACount ?? 0}</strong> SKUs ({fmtRs(kpis?.classAValue ?? 0)})
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-cyan-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Potential Retail Value</span>
            <Award className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-lg font-black text-cyan-300 mt-1 font-mono">{fmtRs(kpis?.totalRetailValue ?? 0)}</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Est. Profit: <strong className="text-emerald-300">{fmtRs(kpis?.potentialGrossProfit ?? 0)}</strong> ({fmtPct(kpis?.potentialMarginPct ?? 0)})
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-teal-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>On Hand &amp; Available</span>
            <Package className="w-4 h-4 text-teal-400" />
          </div>
          <div className="text-lg font-black text-white mt-1 font-mono">
            {fmtQty(kpis?.totalUnitsOnHand ?? 0)} <span className="text-xs font-semibold text-[#8fa89e]">pcs</span>
          </div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Avail: <strong className="text-white">{fmtQty(kpis?.totalAvailableUnits ?? 0)}</strong> · Reserved {fmtQty(kpis?.totalReservedUnits ?? 0)}
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-amber-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Low &amp; Out-of-Stock</span>
            <AlertTriangle className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-lg font-black text-amber-300 mt-1 font-mono">
            {(kpis?.lowStockSkus ?? 0) + (kpis?.outOfStockSkus ?? 0)} <span className="text-xs font-semibold text-rose-300">({kpis?.outOfStockSkus ?? 0} OOS)</span>
          </div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Reorder Est: <strong className="text-white">{fmtRs(kpis?.estimatedReorderSpend ?? 0)}</strong>
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-violet-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Slow-Moving Capital</span>
            <Archive className="w-4 h-4 text-violet-400" />
          </div>
          <div className="text-lg font-black text-violet-300 mt-1 font-mono">{fmtRs(kpis?.slowMovingValue ?? 0)}</div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            <strong className="text-white">{kpis?.slowMovingSkus ?? 0}</strong> SKUs with 0 sales in period
          </div>
        </div>

        <div className="content-panel p-3.5 border-t-2 border-t-rose-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Velocity &amp; Shrinkage</span>
            <TrendingUp className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-lg font-black text-white mt-1 font-mono">
            {fmtQty(kpis?.periodSoldUnits ?? 0)} <span className="text-xs font-semibold text-[#8fa89e]">sold</span>
          </div>
          <div className="text-[11px] text-[#8fa89e] mt-1">
            Dmg/Write-Off: <strong className="text-rose-300">{fmtRs(kpis?.damagedAndWriteOffCost ?? 0)}</strong>
          </div>
        </div>
      </div>

      {/* ── Navigation Tabs ────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#164e48] pb-2 no-print">
        {(
          [
            ['overview', 'Overview & ABC Mix', Boxes],
            ['valuation', `Stock Valuation (${filteredStockRows.length})`, FileText],
            ['reorder', `Low & Reorder (${filteredLowRows.length})`, AlertTriangle],
            ['slow', `Slow / Dead Stock (${filteredSlowRows.length})`, Archive],
            ['categories', 'Category & Brand', Layers],
            ['locations', 'Warehouse & Branch', Warehouse],
            ['movements', `Movements & Write-Offs (${filteredMovements.length})`, ArrowRightLeft],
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
          Loading live stock valuation, warehouse balances, sales velocity &amp; movement logs...
        </div>
      ) : !dataset ? (
        <div className="content-panel p-12 text-center text-sm text-rose-300">
          Unable to load inventory report data. Please click Refresh.
        </div>
      ) : (
        <>
          {/* ══════════════ TAB 1: OVERVIEW & ABC MIX ══════════════ */}
          {activeTab === 'overview' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="content-panel p-4 lg:col-span-2">
                  <div className="mb-3">
                    <h3 className="text-sm font-bold text-white">Inventory Capital by Category (Cost vs. Retail Value)</h3>
                    <p className="text-[11px] text-[#8fa89e]">Top categories ranked by Weighted Average Cost investment</p>
                  </div>
                  <div className="h-72 w-full">
                    {dataset.categoryBreakdown.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-xs text-[#8fa89e]">
                        No category valuation data found.
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={dataset.categoryBreakdown.slice(0, 10)}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#164e48" />
                          <XAxis dataKey="name" stroke="#8fa89e" tick={{ fontSize: 10 }} />
                          <YAxis stroke="#8fa89e" tick={{ fontSize: 11 }} />
                          <Tooltip
                            contentStyle={{ backgroundColor: '#041917', borderColor: '#164e48', borderRadius: 8, fontSize: 12 }}
                            formatter={tooltipRsFormatter}
                          />
                          <Legend wrapperStyle={{ fontSize: 12 }} />
                          <Bar dataKey="costValue" name="Cost Value (Rs.)" fill="#10b981" radius={[4, 4, 0, 0]} />
                          <Bar dataKey="retailValue" name="Retail Value (Rs.)" fill="#06b6d4" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </div>

                <div className="content-panel p-4 flex flex-col">
                  <h3 className="text-sm font-bold text-white">ABC Inventory Value Mix</h3>
                  <p className="text-[11px] text-[#8fa89e] mb-2">Class A (Top 80% value) · Class B (Next 15%) · Class C (Bottom 5%)</p>
                  <div className="h-52 w-full">
                    {abcChartData.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-xs text-[#8fa89e]">
                        No stock value recorded.
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <RechartsPieChart>
                          <Pie
                            data={abcChartData}
                            dataKey="value"
                            nameKey="name"
                            cx="50%"
                            cy="50%"
                            innerRadius={48}
                            outerRadius={78}
                            paddingAngle={3}
                          >
                            {abcChartData.map((entry, idx) => (
                              <Cell key={entry.name} fill={ABC_COLORS[idx % ABC_COLORS.length]} />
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
                    {abcChartData.map((item, idx) => {
                      const share = kpis && kpis.totalCostValue > 0 ? (item.value / kpis.totalCostValue) * 100 : 0
                      return (
                        <div key={item.name} className="flex items-center justify-between text-xs">
                          <span className="flex items-center gap-2 text-teal-100">
                            <span
                              className="w-2.5 h-2.5 rounded-full inline-block"
                              style={{ backgroundColor: ABC_COLORS[idx % ABC_COLORS.length] }}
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

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="content-panel p-4">
                  <div className="flex items-center justify-between mb-3">
                    <div>
                      <h3 className="text-sm font-bold text-white">Highest Value Stock Items</h3>
                      <p className="text-[11px] text-[#8fa89e]">Top SKUs by capital tied up in inventory</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('valuation')}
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
                          <th className="py-2 px-2 text-right">On Hand</th>
                          <th className="py-2 px-2 text-right">Cost Value</th>
                          <th className="py-2 pl-2 text-center">ABC</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dataset.stockRows.slice(0, 6).map((r) => (
                          <tr key={r.key} className="border-b border-[#164e48]/40">
                            <td className="py-2 pr-2">
                              <div className="font-semibold text-white">{r.productName}</div>
                              <div className="text-[10px] text-[#8fa89e]">{r.sku} · {r.warehouseName}</div>
                            </td>
                            <td className="py-2 px-2 text-right font-mono text-teal-200">{fmtQty(r.qtyOnHand)}</td>
                            <td className="py-2 px-2 text-right font-mono font-semibold text-white">{fmtRs(r.costValue)}</td>
                            <td className="py-2 pl-2 text-center">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  r.abcClass === 'A'
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : r.abcClass === 'B'
                                    ? 'bg-cyan-500/20 text-cyan-300'
                                    : 'bg-amber-500/20 text-amber-300'
                                }`}
                              >
                                {r.abcClass}
                              </span>
                            </td>
                          </tr>
                        ))}
                        {dataset.stockRows.length === 0 && (
                          <tr>
                            <td colSpan={4} className="py-6 text-center text-[#8fa89e]">
                              No stock balances available.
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
                      <h3 className="text-sm font-bold text-white">Critical Reorder Alerts</h3>
                      <p className="text-[11px] text-[#8fa89e]">Lowest availability items requiring replenishment</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('reorder')}
                      className="text-xs font-semibold text-amber-300 hover:text-amber-200 cursor-pointer"
                    >
                      View all →
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                          <th className="py-2 pr-2">Item</th>
                          <th className="py-2 px-2 text-right">Avail / Reorder</th>
                          <th className="py-2 px-2 text-right">Shortage</th>
                          <th className="py-2 pl-2 text-right">Est. Cost</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dataset.lowAndOutRows.slice(0, 6).map((r) => (
                          <tr key={r.key} className="border-b border-[#164e48]/40">
                            <td className="py-2 pr-2">
                              <div className="font-semibold text-white">{r.productName}</div>
                              <div className="text-[10px] text-[#8fa89e]">{r.sku} · {r.warehouseName}</div>
                            </td>
                            <td className="py-2 px-2 text-right font-mono">
                              <span className={r.availableQty <= 0 ? 'text-rose-400 font-bold' : 'text-amber-300'}>
                                {fmtQty(r.availableQty)}
                              </span>{' '}
                              / {fmtQty(r.reorderLevel)}
                            </td>
                            <td className="py-2 px-2 text-right font-mono text-rose-300 font-bold">{fmtQty(r.shortageQty)}</td>
                            <td className="py-2 pl-2 text-right font-mono text-white">{fmtRs(r.estReorderCost)}</td>
                          </tr>
                        ))}
                        {dataset.lowAndOutRows.length === 0 && (
                          <tr>
                            <td colSpan={4} className="py-6 text-center text-emerald-300">
                              All stocked items are above reorder levels!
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

          {/* ══════════════ TAB 2: STOCK VALUATION & LEDGER ══════════════ */}
          {activeTab === 'valuation' && (
            <div className="content-panel p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-white">Stock Valuation Register (Click any row for SKU metrics)</h3>
                  <p className="text-[11px] text-[#8fa89e]">WAC unit cost, potential retail margin, ABC tier &amp; estimated days of cover</p>
                </div>
                <div className="text-xs text-[#8fa89e] font-mono">
                  {filteredStockRows.length} rows · Cost {fmtRs(valuationTotals.costValue)}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                      <th className="py-2.5 px-2">SKU</th>
                      <th className="py-2.5 px-2">Product / Category</th>
                      <th className="py-2.5 px-2">Warehouse / Loc</th>
                      <th className="py-2.5 px-2 text-right">
                        <button type="button" onClick={() => toggleValSort('qtyOnHand')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                          On Hand <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2 text-right">WAC Cost</th>
                      <th className="py-2.5 px-2 text-right">
                        <button type="button" onClick={() => toggleValSort('costValue')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                          Cost Value <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2 text-right">
                        <button type="button" onClick={() => toggleValSort('retailValue')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                          Retail Value <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2 text-right">
                        <button type="button" onClick={() => toggleValSort('potentialMargin')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                          Est. Profit <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2 text-right">
                        <button type="button" onClick={() => toggleValSort('periodSoldQty')} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                          Sold (Cover) <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2 text-center">ABC / Health</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredStockRows.map((r) => (
                      <tr
                        key={r.key}
                        onClick={() => setSelectedSku(r)}
                        className="border-b border-[#164e48]/40 hover:bg-[#0d3b35]/50 cursor-pointer transition"
                      >
                        <td className="py-2 px-2 font-mono text-teal-200 whitespace-nowrap">{r.sku}</td>
                        <td className="py-2 px-2">
                          <div className="font-semibold text-white">{r.productName}</div>
                          <div className="text-[10px] text-[#8fa89e]">{r.variantName} · {r.categoryName} · {r.brandName}</div>
                        </td>
                        <td className="py-2 px-2">
                          <div className="text-teal-100">{r.warehouseName}</div>
                          <div className="text-[10px] text-[#8fa89e]">{r.branchName}</div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono">
                          <div className="text-white font-semibold">{fmtQty(r.qtyOnHand)}</div>
                          <div className="text-[10px] text-[#8fa89e]">Avail {fmtQty(r.availableQty)}</div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono text-teal-200">{fmtRs(r.unitCost)}</td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-white">{fmtRs(r.costValue)}</td>
                        <td className="py-2 px-2 text-right font-mono text-cyan-300">{fmtRs(r.retailValue)}</td>
                        <td className="py-2 px-2 text-right font-mono text-emerald-300">
                          <div>{fmtRs(r.potentialMargin)}</div>
                          <div className="text-[10px] text-[#8fa89e]">{fmtPct(r.marginPct)}</div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono">
                          <div className="text-white">{fmtQty(r.periodSoldQty)}</div>
                          <div className="text-[10px] text-[#8fa89e]">
                            {r.daysOfCover !== null ? `${r.daysOfCover}d cover` : 'No sales'}
                          </div>
                        </td>
                        <td className="py-2 px-2 text-center whitespace-nowrap">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold mr-1 ${
                              r.abcClass === 'A'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : r.abcClass === 'B'
                                ? 'bg-cyan-500/20 text-cyan-300'
                                : 'bg-amber-500/20 text-amber-300'
                            }`}
                          >
                            {r.abcClass}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              r.healthStatus === 'out_of_stock'
                                ? 'bg-rose-500/20 text-rose-300'
                                : r.healthStatus === 'low'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-emerald-500/20 text-emerald-300'
                            }`}
                          >
                            {r.healthStatus === 'out_of_stock' ? 'OOS' : r.healthStatus}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {filteredStockRows.length === 0 && (
                      <tr>
                        <td colSpan={10} className="py-10 text-center text-[#8fa89e]">
                          No inventory items match the selected filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {filteredStockRows.length > 0 && (
                    <tfoot>
                      <tr className="bg-[#041917] font-bold text-white border-t-2 border-[#164e48]">
                        <td colSpan={3} className="py-2.5 px-2">TOTAL ({filteredStockRows.length} Stock Lines)</td>
                        <td className="py-2.5 px-2 text-right font-mono">{fmtQty(valuationTotals.onHand)}</td>
                        <td />
                        <td className="py-2.5 px-2 text-right font-mono">{fmtRs(valuationTotals.costValue)}</td>
                        <td className="py-2.5 px-2 text-right font-mono text-cyan-300">{fmtRs(valuationTotals.retailValue)}</td>
                        <td className="py-2.5 px-2 text-right font-mono text-emerald-300">{fmtRs(valuationTotals.margin)}</td>
                        <td className="py-2.5 px-2 text-right font-mono">{fmtQty(valuationTotals.soldQty)}</td>
                        <td />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          )}

          {/* ══════════════ TAB 3: LOW STOCK & REORDER ══════════════ */}
          {activeTab === 'reorder' && (
            <div className="content-panel p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-white">Low Stock &amp; Replenishment Planner</h3>
                  <p className="text-[11px] text-[#8fa89e]">Items below reorder threshold with estimated procurement budget</p>
                </div>
                <Link
                  to="/purchases/new"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
                >
                  Create Purchase Order <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                      <th className="py-2.5 px-2">SKU</th>
                      <th className="py-2.5 px-2">Product</th>
                      <th className="py-2.5 px-2">Warehouse / Branch</th>
                      <th className="py-2.5 px-2 text-right">Available</th>
                      <th className="py-2.5 px-2 text-right">Reorder Level</th>
                      <th className="py-2.5 px-2 text-right">Shortage Qty</th>
                      <th className="py-2.5 px-2 text-right">Unit Cost</th>
                      <th className="py-2.5 px-2 text-right">Est. Reorder Cost</th>
                      <th className="py-2.5 px-2 text-center">Alert</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLowRows.map((r) => (
                      <tr key={r.key} className="border-b border-[#164e48]/40 hover:bg-[#0d3b35]/40">
                        <td className="py-2 px-2 font-mono text-teal-200">{r.sku}</td>
                        <td className="py-2 px-2">
                          <div className="font-semibold text-white">{r.productName}</div>
                          <div className="text-[10px] text-[#8fa89e]">{r.variantName} · {r.categoryName}</div>
                        </td>
                        <td className="py-2 px-2">
                          <div className="text-teal-100">{r.warehouseName}</div>
                          <div className="text-[10px] text-[#8fa89e]">{r.branchName}</div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-amber-300">{fmtQty(r.availableQty)}</td>
                        <td className="py-2 px-2 text-right font-mono text-[#8fa89e]">{fmtQty(r.reorderLevel)}</td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-rose-300">{fmtQty(r.shortageQty)}</td>
                        <td className="py-2 px-2 text-right font-mono text-white">{fmtRs(r.unitCost)}</td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-cyan-300">{fmtRs(r.estReorderCost)}</td>
                        <td className="py-2 px-2 text-center">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              r.healthStatus === 'out_of_stock'
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-amber-500/20 text-amber-300'
                            }`}
                          >
                            {r.healthStatus === 'out_of_stock' ? 'Out of Stock' : 'Low Stock'}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {filteredLowRows.length === 0 && (
                      <tr>
                        <td colSpan={9} className="py-10 text-center text-emerald-300">
                          No low-stock or out-of-stock SKUs matching current filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {filteredLowRows.length > 0 && (
                    <tfoot>
                      <tr className="bg-[#041917] font-bold text-white border-t-2 border-[#164e48]">
                        <td colSpan={5} className="py-2.5 px-2">TOTAL SHORTAGE ({filteredLowRows.length} SKUs)</td>
                        <td className="py-2.5 px-2 text-right font-mono text-rose-300">{fmtQty(reorderTotals.shortage)}</td>
                        <td />
                        <td className="py-2.5 px-2 text-right font-mono text-cyan-300">{fmtRs(reorderTotals.estCost)}</td>
                        <td />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          )}

          {/* ══════════════ TAB 4: SLOW / DEAD STOCK ══════════════ */}
          {activeTab === 'slow' && (
            <div className="content-panel p-4 space-y-3">
              <div>
                <h3 className="text-sm font-bold text-white">Slow &amp; Non-Moving Stock Analysis ({dateFrom} → {dateTo})</h3>
                <p className="text-[11px] text-[#8fa89e]">
                  On-hand inventory with zero units sold during the selected velocity window ({fmtRs(kpis?.slowMovingValue ?? 0)} tied up)
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                      <th className="py-2.5 px-2">SKU</th>
                      <th className="py-2.5 px-2">Product / Category</th>
                      <th className="py-2.5 px-2">Warehouse</th>
                      <th className="py-2.5 px-2 text-right">On Hand Qty</th>
                      <th className="py-2.5 px-2 text-right">Unit Cost</th>
                      <th className="py-2.5 px-2 text-right">Tied-Up Cost Value</th>
                      <th className="py-2.5 px-2 text-right">Potential Retail</th>
                      <th className="py-2.5 px-2 text-right">Share of Total Stock</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredSlowRows.map((r) => (
                      <tr key={r.key} className="border-b border-[#164e48]/40 hover:bg-[#0d3b35]/40">
                        <td className="py-2 px-2 font-mono text-teal-200">{r.sku}</td>
                        <td className="py-2 px-2">
                          <div className="font-semibold text-white">{r.productName}</div>
                          <div className="text-[10px] text-[#8fa89e]">{r.variantName} · {r.categoryName}</div>
                        </td>
                        <td className="py-2 px-2 text-teal-100">{r.warehouseName}</td>
                        <td className="py-2 px-2 text-right font-mono text-white">{fmtQty(r.qtyOnHand)}</td>
                        <td className="py-2 px-2 text-right font-mono text-[#8fa89e]">{fmtRs(r.unitCost)}</td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-violet-300">{fmtRs(r.costValue)}</td>
                        <td className="py-2 px-2 text-right font-mono text-cyan-300">{fmtRs(r.retailValue)}</td>
                        <td className="py-2 px-2 text-right font-mono text-teal-200">{fmtPct(r.sharePct)}</td>
                      </tr>
                    ))}
                    {filteredSlowRows.length === 0 && (
                      <tr>
                        <td colSpan={8} className="py-10 text-center text-emerald-300">
                          All stocked SKUs recorded movement/sales in this window!
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ══════════════ TAB 5: CATEGORY & BRAND ══════════════ */}
          {activeTab === 'categories' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="content-panel p-4">
                <div className="flex items-center gap-2 mb-3">
                  <Layers className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-sm font-bold text-white">Valuation by Category</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                        <th className="py-2 px-2">Category</th>
                        <th className="py-2 px-2 text-right">SKUs</th>
                        <th className="py-2 px-2 text-right">Units</th>
                        <th className="py-2 px-2 text-right">Cost Value</th>
                        <th className="py-2 px-2 text-right">Retail Value</th>
                        <th className="py-2 px-2 text-right">Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dataset.categoryBreakdown.map((c) => (
                        <tr key={c.name} className="border-b border-[#164e48]/40">
                          <td className="py-2 px-2">
                            <div className="font-semibold text-white">{c.name}</div>
                            {(c.lowStockCount > 0 || c.outOfStockCount > 0) && (
                              <div className="text-[10px] text-amber-300">
                                {c.lowStockCount} low · {c.outOfStockCount} OOS
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-2 text-right font-mono text-[#8fa89e]">{c.skuCount}</td>
                          <td className="py-2 px-2 text-right font-mono text-teal-200">{fmtQty(c.unitsOnHand)}</td>
                          <td className="py-2 px-2 text-right font-mono font-bold text-white">{fmtRs(c.costValue)}</td>
                          <td className="py-2 px-2 text-right font-mono text-cyan-300">{fmtRs(c.retailValue)}</td>
                          <td className="py-2 px-2 text-right font-mono text-emerald-300">{fmtPct(c.sharePct)}</td>
                        </tr>
                      ))}
                      {dataset.categoryBreakdown.length === 0 && (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-[#8fa89e]">
                            No category valuation data available.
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
                  <h3 className="text-sm font-bold text-white">Valuation by Brand</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                        <th className="py-2 px-2">Brand</th>
                        <th className="py-2 px-2 text-right">SKUs</th>
                        <th className="py-2 px-2 text-right">Units</th>
                        <th className="py-2 px-2 text-right">Cost Value</th>
                        <th className="py-2 px-2 text-right">Retail Value</th>
                        <th className="py-2 px-2 text-right">Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dataset.brandBreakdown.map((b) => (
                        <tr key={b.name} className="border-b border-[#164e48]/40">
                          <td className="py-2 px-2 font-semibold text-white">{b.name}</td>
                          <td className="py-2 px-2 text-right font-mono text-[#8fa89e]">{b.skuCount}</td>
                          <td className="py-2 px-2 text-right font-mono text-teal-200">{fmtQty(b.unitsOnHand)}</td>
                          <td className="py-2 px-2 text-right font-mono font-bold text-white">{fmtRs(b.costValue)}</td>
                          <td className="py-2 px-2 text-right font-mono text-cyan-300">{fmtRs(b.retailValue)}</td>
                          <td className="py-2 px-2 text-right font-mono text-emerald-300">{fmtPct(b.sharePct)}</td>
                        </tr>
                      ))}
                      {dataset.brandBreakdown.length === 0 && (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-[#8fa89e]">
                            No brand valuation data available.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ══════════════ TAB 6: WAREHOUSE & BRANCH ══════════════ */}
          {activeTab === 'locations' && (
            <div className="space-y-4">
              <div className="content-panel p-4">
                <h3 className="text-sm font-bold text-white mb-3">Branch Stock Distribution</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                        <th className="py-2 px-2">Branch</th>
                        <th className="py-2 px-2 text-right">SKUs</th>
                        <th className="py-2 px-2 text-right">On Hand</th>
                        <th className="py-2 px-2 text-right">Reserved</th>
                        <th className="py-2 px-2 text-right">Cost Value</th>
                        <th className="py-2 px-2 text-right">Retail Value</th>
                        <th className="py-2 px-2 text-right">Alerts (Low / OOS)</th>
                        <th className="py-2 px-2 text-right">Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dataset.branchBreakdown.map((b) => (
                        <tr key={b.id} className="border-b border-[#164e48]/40">
                          <td className="py-2 px-2 font-semibold text-white">{b.name}</td>
                          <td className="py-2 px-2 text-right font-mono">{b.skuCount}</td>
                          <td className="py-2 px-2 text-right font-mono text-teal-200">{fmtQty(b.unitsOnHand)}</td>
                          <td className="py-2 px-2 text-right font-mono text-[#8fa89e]">{fmtQty(b.reservedUnits)}</td>
                          <td className="py-2 px-2 text-right font-mono font-bold text-white">{fmtRs(b.costValue)}</td>
                          <td className="py-2 px-2 text-right font-mono text-cyan-300">{fmtRs(b.retailValue)}</td>
                          <td className="py-2 px-2 text-right font-mono text-amber-300">
                            {b.lowStockCount} / <span className="text-rose-300">{b.outOfStockCount}</span>
                          </td>
                          <td className="py-2 px-2 text-right font-mono text-emerald-300">{fmtPct(b.sharePct)}</td>
                        </tr>
                      ))}
                      {dataset.branchBreakdown.length === 0 && (
                        <tr>
                          <td colSpan={8} className="py-8 text-center text-[#8fa89e]">
                            No branch stock data found.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="content-panel p-4">
                <h3 className="text-sm font-bold text-white mb-3">Warehouse Storage Valuation</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                        <th className="py-2 px-2">Warehouse</th>
                        <th className="py-2 px-2 text-right">SKUs</th>
                        <th className="py-2 px-2 text-right">On Hand</th>
                        <th className="py-2 px-2 text-right">Reserved</th>
                        <th className="py-2 px-2 text-right">Cost Value</th>
                        <th className="py-2 px-2 text-right">Retail Value</th>
                        <th className="py-2 px-2 text-right">Alerts (Low / OOS)</th>
                        <th className="py-2 px-2 text-right">Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dataset.warehouseBreakdown.map((w) => (
                        <tr key={w.id} className="border-b border-[#164e48]/40">
                          <td className="py-2 px-2 font-semibold text-white">{w.name}</td>
                          <td className="py-2 px-2 text-right font-mono">{w.skuCount}</td>
                          <td className="py-2 px-2 text-right font-mono text-teal-200">{fmtQty(w.unitsOnHand)}</td>
                          <td className="py-2 px-2 text-right font-mono text-[#8fa89e]">{fmtQty(w.reservedUnits)}</td>
                          <td className="py-2 px-2 text-right font-mono font-bold text-white">{fmtRs(w.costValue)}</td>
                          <td className="py-2 px-2 text-right font-mono text-cyan-300">{fmtRs(w.retailValue)}</td>
                          <td className="py-2 px-2 text-right font-mono text-amber-300">
                            {w.lowStockCount} / <span className="text-rose-300">{w.outOfStockCount}</span>
                          </td>
                          <td className="py-2 px-2 text-right font-mono text-emerald-300">{fmtPct(w.sharePct)}</td>
                        </tr>
                      ))}
                      {dataset.warehouseBreakdown.length === 0 && (
                        <tr>
                          <td colSpan={8} className="py-8 text-center text-[#8fa89e]">
                            No warehouse stock data found.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ══════════════ TAB 7: MOVEMENTS & WRITE-OFFS ══════════════ */}
          {activeTab === 'movements' && (
            <div className="space-y-4">
              {/* Summary by Movement Type + Adjustment Docs */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="content-panel p-4">
                  <h3 className="text-sm font-bold text-white mb-2">Stock Movements Summary by Type</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                          <th className="py-2 px-2">Movement Type</th>
                          <th className="py-2 px-2 text-right">Entries</th>
                          <th className="py-2 px-2 text-right">Qty In</th>
                          <th className="py-2 px-2 text-right">Qty Out</th>
                          <th className="py-2 px-2 text-right">Cost Value</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dataset.movementSummary.map((ms) => (
                          <tr key={ms.movementType} className="border-b border-[#164e48]/40">
                            <td className="py-2 px-2 font-semibold text-white">{ms.label}</td>
                            <td className="py-2 px-2 text-right font-mono">{ms.entries}</td>
                            <td className="py-2 px-2 text-right font-mono text-emerald-300">+{fmtQty(ms.qtyIn)}</td>
                            <td className="py-2 px-2 text-right font-mono text-rose-300">-{fmtQty(ms.qtyOut)}</td>
                            <td className="py-2 px-2 text-right font-mono text-white">{fmtRs(ms.totalCost)}</td>
                          </tr>
                        ))}
                        {dataset.movementSummary.length === 0 && (
                          <tr>
                            <td colSpan={5} className="py-6 text-center text-[#8fa89e]">
                              No stock movements recorded in this window.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="content-panel p-4">
                  <h3 className="text-sm font-bold text-white mb-2">Adjustments, Damaged &amp; Write-Off Documents ({dataset.adjustmentsAndDamage.length})</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                          <th className="py-2 px-2">Doc #</th>
                          <th className="py-2 px-2">Type</th>
                          <th className="py-2 px-2">Date</th>
                          <th className="py-2 px-2 text-right">Cost</th>
                          <th className="py-2 px-2 text-center">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dataset.adjustmentsAndDamage.slice(0, 15).map((doc) => (
                          <tr key={doc.id} className="border-b border-[#164e48]/40">
                            <td className="py-2 px-2 font-bold text-white">{doc.document_number}</td>
                            <td className="py-2 px-2 text-teal-100">{doc.document_type.replaceAll('_', ' ')}</td>
                            <td className="py-2 px-2 font-mono text-[#8fa89e]">{(doc.document_date || '').slice(0, 10)}</td>
                            <td className="py-2 px-2 text-right font-mono text-rose-300">{fmtRs(Number(doc.total_cost || 0))}</td>
                            <td className="py-2 px-2 text-center">
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-500/20 text-emerald-300">
                                {doc.status}
                              </span>
                            </td>
                          </tr>
                        ))}
                        {dataset.adjustmentsAndDamage.length === 0 && (
                          <tr>
                            <td colSpan={5} className="py-6 text-center text-[#8fa89e]">
                              No adjustment, damage, or write-off documents in this period.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Detailed Movement Audit Log */}
              <div className="content-panel p-4">
                <h3 className="text-sm font-bold text-white mb-2">Chronological Stock Movement Audit</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#164e48] text-[#8fa89e] text-left">
                        <th className="py-2 px-2">Date</th>
                        <th className="py-2 px-2">Reference #</th>
                        <th className="py-2 px-2">Type</th>
                        <th className="py-2 px-2">Product / SKU</th>
                        <th className="py-2 px-2">Warehouse / Location</th>
                        <th className="py-2 px-2 text-right">In (+)</th>
                        <th className="py-2 px-2 text-right">Out (-)</th>
                        <th className="py-2 px-2 text-right">Balance</th>
                        <th className="py-2 px-2 text-right">Total Cost</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredMovements.slice(0, 150).map((m) => (
                        <tr key={m.id} className="border-b border-[#164e48]/40">
                          <td className="py-2 px-2 font-mono text-teal-200 whitespace-nowrap">{(m.movement_date || '').slice(0, 10)}</td>
                          <td className="py-2 px-2 font-bold text-white whitespace-nowrap">{m.reference_number}</td>
                          <td className="py-2 px-2 text-cyan-200 whitespace-nowrap">{m.movement_type.replaceAll('_', ' ')}</td>
                          <td className="py-2 px-2">
                            <div className="font-semibold text-white">{m.product_name}</div>
                            <div className="text-[10px] text-[#8fa89e]">{m.sku}</div>
                          </td>
                          <td className="py-2 px-2">
                            <div className="text-teal-100">{m.warehouse_name}</div>
                            <div className="text-[10px] text-[#8fa89e]">{m.location_name}</div>
                          </td>
                          <td className="py-2 px-2 text-right font-mono text-emerald-300">
                            {Number(m.quantity_in || 0) > 0 ? `+${fmtQty(m.quantity_in)}` : '—'}
                          </td>
                          <td className="py-2 px-2 text-right font-mono text-rose-300">
                            {Number(m.quantity_out || 0) > 0 ? `-${fmtQty(m.quantity_out)}` : '—'}
                          </td>
                          <td className="py-2 px-2 text-right font-mono text-white">{fmtQty(m.running_quantity)}</td>
                          <td className="py-2 px-2 text-right font-mono text-white">{fmtRs(Number(m.total_cost || 0))}</td>
                        </tr>
                      ))}
                      {filteredMovements.length === 0 && (
                        <tr>
                          <td colSpan={9} className="py-8 text-center text-[#8fa89e]">
                            No stock movement logs match the selected filters.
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

      {/* ── Slide-Over SKU Detail Drawer ───────────────────────────────────── */}
      {selectedSku && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex justify-end no-print">
          <div className="w-full max-w-xl bg-[#071d1a] border-l border-[#164e48] h-full overflow-y-auto p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between border-b border-[#164e48] pb-4">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-emerald-400 font-bold">
                  SKU Inventory Profile · Class {selectedSku.abcClass}
                </div>
                <h2 className="text-xl font-black text-white mt-0.5">{selectedSku.productName}</h2>
                <p className="text-xs text-[#8fa89e] mt-1">
                  {selectedSku.sku} · {selectedSku.variantName} · {selectedSku.categoryName} / {selectedSku.brandName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedSku(null)}
                className="p-2 rounded-lg bg-[#041917] hover:bg-[#0d3b35] text-teal-200 cursor-pointer"
                aria-label="Close SKU drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3">
                <div className="text-[10px] uppercase text-[#8fa89e]">Warehouse Location</div>
                <div className="text-xs font-bold text-white mt-1">{selectedSku.warehouseName}</div>
                <div className="text-[11px] text-[#8fa89e]">{selectedSku.branchName} · {selectedSku.locationName}</div>
              </div>
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3">
                <div className="text-[10px] uppercase text-[#8fa89e]">Stock Quantity</div>
                <div className="text-sm font-black font-mono text-white mt-1">
                  {fmtQty(selectedSku.qtyOnHand)} On Hand ({fmtQty(selectedSku.availableQty)} Avail)
                </div>
                <div className="text-[11px] text-[#8fa89e]">Reorder Level: {fmtQty(selectedSku.reorderLevel)}</div>
              </div>
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3">
                <div className="text-[10px] uppercase text-[#8fa89e]">WAC Cost Value</div>
                <div className="text-sm font-black font-mono text-emerald-300 mt-1">{fmtRs(selectedSku.costValue)}</div>
                <div className="text-[11px] text-[#8fa89e]">Unit Cost: {fmtRs(selectedSku.unitCost)}</div>
              </div>
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3">
                <div className="text-[10px] uppercase text-[#8fa89e]">Potential Retail &amp; Profit</div>
                <div className="text-sm font-black font-mono text-cyan-300 mt-1">{fmtRs(selectedSku.retailValue)}</div>
                <div className="text-[11px] text-emerald-300">
                  +{fmtRs(selectedSku.potentialMargin)} ({fmtPct(selectedSku.marginPct)})
                </div>
              </div>
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3 col-span-2">
                <div className="text-[10px] uppercase text-[#8fa89e]">Period Sales Velocity</div>
                <div className="text-sm font-bold text-white mt-1 font-mono">
                  {fmtQty(selectedSku.periodSoldQty)} units sold ({fmtRs(selectedSku.periodSoldRevenue)}) ·{' '}
                  {selectedSku.daysOfCover !== null ? `${selectedSku.daysOfCover} days of cover left` : 'No sales in window'}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#164e48]">
              <div className="flex items-center gap-3">
                <Link
                  to="/inventory/current-stock"
                  className="inline-flex items-center gap-1 text-xs font-bold text-emerald-300 hover:text-emerald-200"
                >
                  Current Stock <ExternalLink className="w-3.5 h-3.5" />
                </Link>
                <Link
                  to="/inventory/stock-movement"
                  className="inline-flex items-center gap-1 text-xs font-bold text-cyan-300 hover:text-cyan-200"
                >
                  Movement History <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              </div>
              <button
                type="button"
                onClick={() => setSelectedSku(null)}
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
