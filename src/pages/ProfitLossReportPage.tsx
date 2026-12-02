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
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts'
import {
  TrendingUp,
  TrendingDown,
  Calendar,
  FileSpreadsheet,
  FileText,
  Printer,
  RefreshCw,
  Wallet,
  Package,
  AlertTriangle,
  CheckCircle2,
  Percent,
  Layers,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
} from 'lucide-react'
import {
  BABY_BLOOM_BUSINESS_NAME,
  MONTH_NAMES,
  OPERATING_EXPENSE_CATEGORY_META,
  fetchProfitLossReport,
} from '../services/profitLossService'
import { fetchBranchesLookup } from '../services/orderService'
import { useAuthStore } from '../stores/authStore'
import { useBranchStore } from '../stores/branchStore'
import { colomboNow } from '../lib/dates'
import type { MonthlyProfitLossData } from '../types/profitLoss'

type PnlTab = 'monthly' | 'annual'

const fmtAmt = (val: number) =>
  Number(val || 0).toLocaleString('en-LK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })

const fmtLkr = (val: number) => {
  const n = Number(val || 0)
  return n < 0 ? `-LKR ${fmtAmt(Math.abs(n))}` : `LKR ${fmtAmt(n)}`
}

const fmtPct = (val: number) => `${Number(val || 0).toFixed(2)}%`

function tooltipLkrFormatter(value: unknown): string {
  return fmtLkr(Number(value || 0))
}

export const ProfitLossReportPage: React.FC = () => {
  const now = colomboNow()
  const currentYear = now.year()
  const currentMonth = now.month() + 1

  const user = useAuthStore((s) => s.user)
  const activeBranchId = useBranchStore((s) => s.branchId)
  const canConsolidateBranches = !user || user.role === 'owner' || user.role === 'admin' || user.role === 'accountant'

  const yearOptions = useMemo(() => {
    const startYear = Math.min(2024, currentYear - 2)
    const endYear = Math.max(currentYear + 1, 2027)
    const years: number[] = []
    for (let y = startYear; y <= endYear; y++) years.push(y)
    return years
  }, [currentYear])

  const [activeTab, setActiveTab] = useState<PnlTab>('monthly')
  const [selectedYear, setSelectedYear] = useState<number>(currentYear)
  const [selectedMonth, setSelectedMonth] = useState<number>(currentMonth)
  const [branchFilter, setBranchFilter] = useState<string>(
    canConsolidateBranches ? 'all' : activeBranchId || 'all'
  )
  const [showExpenseTrace, setShowExpenseTrace] = useState<boolean>(false)

  const { data: branches = [] } = useQuery({
    queryKey: ['pnl-branches-lookup'],
    queryFn: fetchBranchesLookup,
    staleTime: 60_000,
  })

  const authorizedBranches = useMemo(() => {
    if (canConsolidateBranches) return branches
    if (!activeBranchId) return branches
    return branches.filter((b) => b.id === activeBranchId)
  }, [branches, canConsolidateBranches, activeBranchId])

  const effectiveBranchId = canConsolidateBranches
    ? branchFilter
    : activeBranchId || branchFilter

  const selectedBranchName = useMemo(() => {
    if (effectiveBranchId === 'all') return 'All Authorized Branches (Consolidated)'
    return authorizedBranches.find((b) => b.id === effectiveBranchId)?.name || 'Selected Branch'
  }, [authorizedBranches, effectiveBranchId])

  const reportQuery = useQuery({
    queryKey: ['baby-bloom-profit-loss', selectedYear, effectiveBranchId],
    queryFn: () => fetchProfitLossReport(selectedYear, effectiveBranchId, selectedBranchName),
    staleTime: 30_000,
  })

  const dataset = reportQuery.data

  const activeMonth: MonthlyProfitLossData | null = useMemo(() => {
    if (!dataset) return null
    return dataset.months.find((m) => m.month === selectedMonth) ?? dataset.months[0] ?? null
  }, [dataset, selectedMonth])

  const monthlyExpenseChartData = useMemo(() => {
    if (!activeMonth) return []
    return OPERATING_EXPENSE_CATEGORY_META.map((meta) => ({
      name: meta.label,
      amount: activeMonth.operatingExpenses[meta.key],
    })).filter((d) => d.amount > 0)
  }, [activeMonth])

  const annualTrendChartData = useMemo(() => {
    if (!dataset) return []
    return dataset.months.map((m) => ({
      month: m.monthLabel.slice(0, 3),
      fullMonth: m.monthLabel,
      netSales: m.netSalesRevenue,
      cogs: m.inventory.cogs,
      expenses: m.totalOperatingExpenses,
      netProfit: m.netProfit,
    }))
  }, [dataset])

  // ── Exports (strictly matching displayed UI figures) ────────────────────────

  const handleExportExcel = () => {
    if (!dataset) return
    const wb = XLSX.utils.book_new()
    const generatedAt = colomboNow().format('YYYY-MM-DD HH:mm')

    if (activeMonth) {
      const m = activeMonth
      const monthlyRows: Array<[string, string | number, string]> = [
        [BABY_BLOOM_BUSINESS_NAME, '', ''],
        [`Monthly Profit & Loss Report — ${m.monthLabel} ${m.year}`, '', ''],
        [`Branch Scope: ${selectedBranchName}   |   Generated: ${generatedAt} (Asia/Colombo)`, '', ''],
        ['', '', ''],
        ['Section / Line Item', 'Amount (LKR)', 'Notes'],
        ['A. REVENUE', '', ''],
        ['Total sales revenue (excl. tax)', Number(m.grossSalesRevenue.toFixed(2)), `${m.invoiceCount} active invoice(s)`],
        ['Less: Sales returns & refunds', Number((-m.totalSalesDeductions).toFixed(2)), `${m.salesReturnCount} return(s), ${m.refundCount} standalone refund(s)`],
        ['Net sales revenue', Number(m.netSalesRevenue.toFixed(2)), 'Total sales revenue - returns & refunds'],
        ['B. COST OF GOODS SOLD (COGS)', '', 'Inventory valued at purchase cost'],
        ['Opening inventory', Number(m.inventory.openingInventory.toFixed(2)), `Source: ${m.stockStatus.openingSource}`],
        ['Gross purchases', Number(m.inventory.grossPurchases.toFixed(2)), `${m.purchaseCount} purchase(s), excl. tax & internal transfers`],
        ['Less: Purchase returns & supplier notes', Number((-m.inventory.purchaseReturns + m.inventory.supplierPurchaseAdjustments).toFixed(2)), `${m.purchaseReturnCount} purchase return(s)`],
        ['Net inventory purchases', Number(m.inventory.netInventoryPurchases.toFixed(2)), 'Gross purchases - purchase returns + supplier adjustments'],
        ...(effectiveBranchId !== 'all'
          ? [['Net internal branch transfers (at cost)', Number(m.inventory.netInternalTransfersCost.toFixed(2)), 'Branch transfers in - transfers out (not purchases)'] as [string, number, string]]
          : []),
        ['Less: Closing inventory', Number((-m.inventory.closingInventory).toFixed(2)), `Source: ${m.stockStatus.closingSource}`],
        ['Cost of Goods Sold (COGS)', Number(m.inventory.cogs.toFixed(2)), 'Opening inventory + net purchases - closing inventory'],
        ['C. GROSS PROFIT', '', ''],
        ['Gross profit', Number(m.grossProfit.toFixed(2)), 'Net sales revenue - COGS'],
        ['Gross profit margin (%)', Number(m.grossProfitMarginPct.toFixed(2)), 'Gross profit / net sales revenue * 100'],
        ['D. OPERATING EXPENSES', '', 'Classified from Baby Bloom COA & posted vouchers'],
        ...OPERATING_EXPENSE_CATEGORY_META.map((meta): [string, number, string] => [
          meta.label,
          Number(m.operatingExpenses[meta.key].toFixed(2)),
          '',
        ]),
        ['Total operating expenses', Number(m.totalOperatingExpenses.toFixed(2)), 'Sum of operating expense categories'],
        ['E. OPERATING PROFIT', Number(m.operatingProfit.toFixed(2)), `Margin: ${m.operatingProfitMarginPct.toFixed(2)}%`],
        ['F. OTHER INCOME AND EXPENSES', '', 'Non-operating items'],
        ['Other income', Number(m.otherIncome.toFixed(2)), 'Non-operating income'],
        ['Less: Other expenses', Number((-m.otherExpenses).toFixed(2)), 'Non-operating expenses'],
        ['Net other income / (expenses)', Number(m.netOtherIncomeExpense.toFixed(2)), ''],
        ['G. NET RESULT', '', ''],
        [m.isLoss ? 'Net Loss' : 'Net Profit', Number(m.netProfit.toFixed(2)), 'Operating profit + other income - other expenses'],
        ['Net profit margin (%)', Number(m.netProfitMarginPct.toFixed(2)), 'Net profit / net sales revenue * 100'],
        ['', '', ''],
        ['DISCLOSURES', '', ''],
        ['Damaged stock & write-offs (at cost)', Number((m.inventory.damagedStockCost + m.inventory.writeOffCost).toFixed(2)), 'Reflected via stock reduction in COGS; not double-counted in Operating Expenses'],
        ['Net stock adjustments (at cost)', Number(m.inventory.stockAdjustmentsNetCost.toFixed(2)), 'Included in stock valuation'],
      ]

      const monthlySheet = XLSX.utils.aoa_to_sheet(monthlyRows)
      monthlySheet['!cols'] = [{ wch: 42 }, { wch: 22 }, { wch: 56 }]
      XLSX.utils.book_append_sheet(wb, monthlySheet, 'Monthly P&L')
    }

    const t = dataset.totals
    const annualRows: Array<Array<string | number>> = [
      [BABY_BLOOM_BUSINESS_NAME],
      [`Annual Profit & Loss Report — Financial Year ${dataset.year}`],
      [`Branch Scope: ${selectedBranchName}   |   Generated: ${generatedAt} (Asia/Colombo)`],
      [],
      [
        'Month',
        'Net Sales',
        'Opening Stock',
        'Purchases',
        'Closing Stock',
        'COGS',
        'Gross Profit',
        'Expenses',
        'Net Profit',
      ],
      ...dataset.months.map((r) => [
        r.monthLabel,
        Number(r.netSalesRevenue.toFixed(2)),
        Number(r.inventory.openingInventory.toFixed(2)),
        Number(r.inventory.netInventoryPurchases.toFixed(2)),
        Number(r.inventory.closingInventory.toFixed(2)),
        Number(r.inventory.cogs.toFixed(2)),
        Number(r.grossProfit.toFixed(2)),
        Number(r.totalOperatingExpenses.toFixed(2)),
        Number(r.netProfit.toFixed(2)),
      ]),
      [
        'YEAR TOTAL',
        Number(t.netSales.toFixed(2)),
        Number(t.openingStock.toFixed(2)),
        Number(t.netPurchases.toFixed(2)),
        Number(t.closingStock.toFixed(2)),
        Number(t.cogs.toFixed(2)),
        Number(t.grossProfit.toFixed(2)),
        Number(t.operatingExpenses.toFixed(2)),
        Number(t.netProfit.toFixed(2)),
      ],
      [],
      ['Annual Other Income (LKR)', Number(t.otherIncome.toFixed(2))],
      ['Annual Other Expenses (LKR)', Number(t.otherExpenses.toFixed(2))],
      ['Annual Operating Profit (LKR)', Number(t.operatingProfit.toFixed(2))],
      ['Annual Gross Profit Margin (%)', Number(t.grossProfitMarginPct.toFixed(2))],
      ['Annual Net Profit Margin (%)', Number(t.netProfitMarginPct.toFixed(2))],
    ]

    const annualSheet = XLSX.utils.aoa_to_sheet(annualRows)
    annualSheet['!cols'] = [
      { wch: 15 },
      { wch: 16 },
      { wch: 16 },
      { wch: 16 },
      { wch: 16 },
      { wch: 16 },
      { wch: 16 },
      { wch: 16 },
      { wch: 16 },
    ]
    XLSX.utils.book_append_sheet(wb, annualSheet, 'Annual P&L Summary')

    const expSheetRows = OPERATING_EXPENSE_CATEGORY_META.map((meta) => ({
      Category: meta.label,
      ...(activeMonth
        ? { [`${activeMonth.monthLabel} (LKR)`]: Number(activeMonth.operatingExpenses[meta.key].toFixed(2)) }
        : {}),
      [`FY ${dataset.year} Total (LKR)`]: Number(t.operatingExpenseBreakdown[meta.key].toFixed(2)),
    }))
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(expSheetRows), 'Expense Breakdown')

    const suffix =
      activeTab === 'monthly' && activeMonth
        ? `${dataset.year}-${String(activeMonth.month).padStart(2, '0')}_${activeMonth.monthLabel}`
        : `${dataset.year}_Annual`
    XLSX.writeFile(wb, `baby-bloom-profit-loss_${suffix}.xlsx`)
  }

  const handleExportPdf = () => {
    if (!dataset) return
    const generatedAt = colomboNow().format('YYYY-MM-DD HH:mm')
    const isMonthly = activeTab === 'monthly' && Boolean(activeMonth)

    const doc = new jsPDF({
      orientation: isMonthly ? 'portrait' : 'landscape',
      unit: 'mm',
      format: 'a4',
    })

    doc.setFontSize(15)
    doc.setTextColor(15, 23, 42)
    doc.text(BABY_BLOOM_BUSINESS_NAME, 14, 14)

    doc.setFontSize(11.5)
    doc.setTextColor(6, 95, 70)
    const reportTitle =
      isMonthly && activeMonth
        ? `Monthly Profit & Loss Report — ${activeMonth.monthLabel} ${selectedYear}`
        : `Annual Profit & Loss Report — Financial Year ${selectedYear}`
    doc.text(reportTitle, 14, 21)

    doc.setFontSize(8.5)
    doc.setTextColor(90, 90, 90)
    const periodLine =
      isMonthly && activeMonth
        ? `Period: ${activeMonth.periodStart} to ${activeMonth.periodEnd}`
        : `Period: ${selectedYear}-01-01 to ${selectedYear}-12-31`
    doc.text(
      `${periodLine}   |   Branch: ${selectedBranchName}   |   Generated: ${generatedAt} (Asia/Colombo)`,
      14,
      27
    )

    if (isMonthly && activeMonth) {
      const m = activeMonth
      autoTable(doc, {
        startY: 32,
        head: [['Net Sales', 'COGS', 'Gross Profit', 'Operating Expenses', m.isLoss ? 'Net Loss' : 'Net Profit']],
        body: [
          [
            fmtLkr(m.netSalesRevenue),
            fmtLkr(m.inventory.cogs),
            `${fmtLkr(m.grossProfit)} (${fmtPct(m.grossProfitMarginPct)})`,
            fmtLkr(m.totalOperatingExpenses),
            `${fmtLkr(m.netProfit)} (${fmtPct(m.netProfitMarginPct)})`,
          ],
        ],
        theme: 'grid',
        styles: { fontSize: 8.5, cellPadding: 2.2 },
        headStyles: { fillColor: [6, 95, 70], textColor: 255 },
      })

      const kpiBottomY =
        (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 50

      autoTable(doc, {
        startY: kpiBottomY + 5,
        head: [['Statement Line Item', 'Amount (LKR)', 'Notes']],
        body: [
          ['Total sales revenue', fmtLkr(m.grossSalesRevenue), `${m.invoiceCount} active invoice(s)`],
          ['Less: Sales returns & refunds', fmtLkr(-m.totalSalesDeductions), `${m.salesReturnCount} return(s)`],
          ['Net sales revenue', fmtLkr(m.netSalesRevenue), ''],
          ['Opening inventory (at cost)', fmtLkr(m.inventory.openingInventory), m.stockStatus.openingSource],
          ['Net inventory purchases', fmtLkr(m.inventory.netInventoryPurchases), `${m.purchaseCount} purchase(s), net of returns`],
          ...(effectiveBranchId !== 'all'
            ? [['Net branch transfers (at cost)', fmtLkr(m.inventory.netInternalTransfersCost), 'Internal branch movement']]
            : []),
          ['Closing inventory (at cost)', fmtLkr(m.inventory.closingInventory), m.stockStatus.closingSource],
          ['Cost of Goods Sold (COGS)', fmtLkr(m.inventory.cogs), 'Opening + Net Purchases - Closing'],
          ['Gross profit', fmtLkr(m.grossProfit), `Gross margin: ${fmtPct(m.grossProfitMarginPct)}`],
          ...OPERATING_EXPENSE_CATEGORY_META.map((meta) => [
            meta.label,
            fmtLkr(m.operatingExpenses[meta.key]),
            '',
          ]),
          ['Total operating expenses', fmtLkr(m.totalOperatingExpenses), ''],
          ['Operating profit', fmtLkr(m.operatingProfit), `Operating margin: ${fmtPct(m.operatingProfitMarginPct)}`],
          ['Other income', fmtLkr(m.otherIncome), 'Non-operating income'],
          ['Less: Other expenses', fmtLkr(-m.otherExpenses), 'Non-operating expenses'],
          [
            m.isLoss ? 'Net Loss' : 'Net Profit',
            fmtLkr(m.netProfit),
            `Net margin: ${fmtPct(m.netProfitMarginPct)}`,
          ],
        ],
        theme: 'striped',
        styles: { fontSize: 7.8, cellPadding: 1.8 },
        headStyles: { fillColor: [15, 118, 110], textColor: 255 },
        columnStyles: { 1: { halign: 'right' } },
      })

      doc.save(
        `baby-bloom-monthly-pl_${selectedYear}-${String(activeMonth.month).padStart(2, '0')}.pdf`
      )
      return
    }

    const t = dataset.totals
    autoTable(doc, {
      startY: 32,
      head: [
        [
          'Annual Net Sales',
          'Annual COGS',
          'Annual Gross Profit',
          'Annual Operating Expenses',
          'Net Other Inc/(Exp)',
          t.isLoss ? 'Annual Net Loss' : 'Annual Net Profit',
        ],
      ],
      body: [
        [
          fmtLkr(t.netSales),
          fmtLkr(t.cogs),
          `${fmtLkr(t.grossProfit)} (${fmtPct(t.grossProfitMarginPct)})`,
          fmtLkr(t.operatingExpenses),
          fmtLkr(t.netOtherIncomeExpense),
          `${fmtLkr(t.netProfit)} (${fmtPct(t.netProfitMarginPct)})`,
        ],
      ],
      theme: 'grid',
      styles: { fontSize: 8.5, cellPadding: 2.2 },
      headStyles: { fillColor: [6, 95, 70], textColor: 255 },
    })

    const afterAnnualKpiY =
      (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 52

    autoTable(doc, {
      startY: afterAnnualKpiY + 5,
      head: [
        [
          'Month',
          'Net Sales',
          'Opening Stock',
          'Purchases',
          'Closing Stock',
          'COGS',
          'Gross Profit',
          'Expenses',
          'Net Profit',
        ],
      ],
      body: [
        ...dataset.months.map((r) => [
          r.monthLabel,
          fmtAmt(r.netSalesRevenue),
          fmtAmt(r.inventory.openingInventory),
          fmtAmt(r.inventory.netInventoryPurchases),
          fmtAmt(r.inventory.closingInventory),
          fmtAmt(r.inventory.cogs),
          fmtAmt(r.grossProfit),
          fmtAmt(r.totalOperatingExpenses),
          fmtAmt(r.netProfit),
        ]),
        [
          'YEAR TOTAL',
          fmtAmt(t.netSales),
          fmtAmt(t.openingStock),
          fmtAmt(t.netPurchases),
          fmtAmt(t.closingStock),
          fmtAmt(t.cogs),
          fmtAmt(t.grossProfit),
          fmtAmt(t.operatingExpenses),
          fmtAmt(t.netProfit),
        ],
      ],
      theme: 'grid',
      styles: { fontSize: 7.5, cellPadding: 1.8 },
      headStyles: { fillColor: [15, 118, 110], textColor: 255 },
      columnStyles: {
        1: { halign: 'right' },
        2: { halign: 'right' },
        3: { halign: 'right' },
        4: { halign: 'right' },
        5: { halign: 'right' },
        6: { halign: 'right' },
        7: { halign: 'right' },
        8: { halign: 'right' },
      },
    })

    doc.save(`baby-bloom-annual-pl_${selectedYear}.pdf`)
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
            <span aria-current="page">Profit &amp; Loss Report</span>
          </nav>
          <h1 className="flex items-center gap-2.5">
            <TrendingUp className="w-7 h-7 text-emerald-400" />
            Profit &amp; Loss Report
          </h1>
          <p>
            Database-connected Monthly and Annual financial performance statement for Baby Bloom using posted sales, purchase-cost inventory movements, and general ledger accounts.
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
            Export Excel
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={!dataset}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#082622] hover:bg-[#0d3b35] border border-[#164e48] text-amber-300 text-xs font-semibold cursor-pointer transition disabled:opacity-40"
          >
            <FileText className="w-3.5 h-3.5" />
            Export PDF
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow cursor-pointer transition"
          >
            <Printer className="w-3.5 h-3.5" />
            Print Report
          </button>
        </div>
      </div>

      {/* ── Print Header ───────────────────────────────────────────────────── */}
      <div className="hidden print:block border-b border-slate-300 pb-3 mb-4 text-slate-900">
        <h2 className="text-xl font-bold">{BABY_BLOOM_BUSINESS_NAME} — Profit &amp; Loss Report</h2>
        <p className="text-xs text-slate-600 mt-1">
          {activeTab === 'monthly' && activeMonth
            ? `Period: ${activeMonth.monthLabel} ${selectedYear}`
            : `Financial Year: ${selectedYear} (January – December)`}{' '}
          | Branch: {selectedBranchName} | Generated: {colomboNow().format('YYYY-MM-DD HH:mm')} (Asia/Colombo)
        </p>
      </div>

      {/* ── Filter Controls & Data Integrity Bar ───────────────────────────── */}
      <div className="rounded-xl bg-[#041b18] border border-[#0f3833] p-4 space-y-3 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          {/* Tabs */}
          <div className="inline-flex p-1 rounded-lg bg-[#021210] border border-[#0f3833] w-fit">
            <button
              type="button"
              onClick={() => setActiveTab('monthly')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-md text-xs font-semibold cursor-pointer transition ${
                activeTab === 'monthly'
                  ? 'bg-emerald-600 text-white shadow'
                  : 'text-teal-300/80 hover:text-white'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              Monthly Profit &amp; Loss
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('annual')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-md text-xs font-semibold cursor-pointer transition ${
                activeTab === 'annual'
                  ? 'bg-emerald-600 text-white shadow'
                  : 'text-teal-300/80 hover:text-white'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Annual Summary (Jan – Dec)
            </button>
          </div>

          {/* Period & Branch Selectors */}
          <div className="flex flex-wrap items-center gap-3">
            {activeTab === 'monthly' && (
              <div className="flex items-center gap-2">
                <label htmlFor="pnl-month-select" className="text-xs font-medium text-teal-300/80">
                  Month
                </label>
                <select
                  id="pnl-month-select"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(Number(e.target.value))}
                  className="px-3 py-1.5 rounded-lg bg-[#021210] border border-[#164e48] text-white text-xs font-medium focus:outline-none focus:border-emerald-500"
                >
                  {MONTH_NAMES.map((label, idx) => (
                    <option key={label} value={idx + 1}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex items-center gap-2">
              <label htmlFor="pnl-year-select" className="text-xs font-medium text-teal-300/80">
                Financial Year
              </label>
              <select
                id="pnl-year-select"
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                className="px-3 py-1.5 rounded-lg bg-[#021210] border border-[#164e48] text-white text-xs font-medium focus:outline-none focus:border-emerald-500"
              >
                {yearOptions.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="pnl-branch-select" className="text-xs font-medium text-teal-300/80">
                Branch
              </label>
              <select
                id="pnl-branch-select"
                value={effectiveBranchId}
                disabled={!canConsolidateBranches}
                onChange={(e) => setBranchFilter(e.target.value)}
                className="px-3 py-1.5 rounded-lg bg-[#021210] border border-[#164e48] text-white text-xs font-medium focus:outline-none focus:border-emerald-500 disabled:opacity-60"
              >
                {canConsolidateBranches && <option value="all">All Authorized Branches</option>}
                {authorizedBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Supabase Source Sync Status */}
        {dataset && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#0f3833] text-[11px] text-teal-300/75">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="inline-flex items-center gap-1.5">
                {dataset.auditMeta.backendOnline ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                )}
                {dataset.auditMeta.backendOnline ? 'Supabase Connected' : 'Offline Fallback'}
              </span>
              <span>Sales Invoices: {dataset.auditMeta.invoiceCount}</span>
              <span>Purchases: {dataset.auditMeta.purchaseCount}</span>
              <span>Stock Movements: {dataset.auditMeta.movementCount}</span>
              <span>
                Posted Expense / GL Records:{' '}
                {dataset.auditMeta.expenseRecordCount +
                  dataset.auditMeta.pettyCashVoucherCount +
                  dataset.auditMeta.manualJournalCount}
              </span>
            </div>
            <span>
              Current Stock Valuation (Cost): {fmtLkr(dataset.auditMeta.currentSnapshotCostValue)}
            </span>
          </div>
        )}
      </div>

      {/* ── Loading / Error ────────────────────────────────────────────────── */}
      {reportQuery.isLoading && (
        <div className="rounded-xl bg-[#041b18] border border-[#0f3833] p-8 text-center text-teal-200 text-sm">
          Loading Baby Bloom financial ledger &amp; inventory movements...
        </div>
      )}

      {reportQuery.isError && (
        <div className="rounded-xl bg-rose-950/30 border border-rose-500/40 p-4 text-rose-200 text-sm flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          Failed to load Profit &amp; Loss data from Supabase. Click Refresh to retry.
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* TAB 1: MONTHLY PROFIT & LOSS REPORT                                  */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'monthly' && activeMonth && (
        <div className="space-y-5">
          {/* 5 Summary KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
            <div className="rounded-xl bg-[#041b18] border border-[#0f3833] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-teal-300/80">Net Sales</span>
                <TrendingUp className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="mt-2 text-lg font-bold text-white">
                {fmtLkr(activeMonth.netSalesRevenue)}
              </div>
              <div className="mt-1 text-[11px] text-teal-300/70">
                Gross: {fmtLkr(activeMonth.grossSalesRevenue)}
              </div>
            </div>

            <div className="rounded-xl bg-[#041b18] border border-[#0f3833] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-teal-300/80">Cost of Goods Sold</span>
                <Package className="w-4 h-4 text-amber-400" />
              </div>
              <div className="mt-2 text-lg font-bold text-amber-200">
                {fmtLkr(activeMonth.inventory.cogs)}
              </div>
              <div className="mt-1 text-[11px] text-teal-300/70">
                Opening + Net Pur − Closing
              </div>
            </div>

            <div className="rounded-xl bg-[#041b18] border border-[#0f3833] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-teal-300/80">Gross Profit</span>
                <Percent className="w-4 h-4 text-cyan-400" />
              </div>
              <div
                className={`mt-2 text-lg font-bold ${
                  activeMonth.grossProfit >= 0 ? 'text-cyan-300' : 'text-rose-400'
                }`}
              >
                {fmtLkr(activeMonth.grossProfit)}
              </div>
              <div className="mt-1 text-[11px] text-teal-300/70">
                Margin: <strong className="text-white">{fmtPct(activeMonth.grossProfitMarginPct)}</strong>
              </div>
            </div>

            <div className="rounded-xl bg-[#041b18] border border-[#0f3833] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-teal-300/80">Operating Expenses</span>
                <Wallet className="w-4 h-4 text-orange-400" />
              </div>
              <div className="mt-2 text-lg font-bold text-orange-300">
                {fmtLkr(activeMonth.totalOperatingExpenses)}
              </div>
              <div className="mt-1 text-[11px] text-teal-300/70">
                Op. Profit: {fmtLkr(activeMonth.operatingProfit)}
              </div>
            </div>

            <div
              className={`rounded-xl p-4 border ${
                activeMonth.isLoss
                  ? 'bg-rose-950/35 border-rose-500/45'
                  : 'bg-emerald-950/35 border-emerald-500/45'
              }`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`text-xs font-bold uppercase tracking-wide ${
                    activeMonth.isLoss ? 'text-rose-300' : 'text-emerald-300'
                  }`}
                >
                  {activeMonth.isLoss ? 'Net Loss' : 'Net Profit'}
                </span>
                {activeMonth.isLoss ? (
                  <TrendingDown className="w-4 h-4 text-rose-400" />
                ) : (
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                )}
              </div>
              <div
                className={`mt-2 text-lg font-bold ${
                  activeMonth.isLoss ? 'text-rose-300' : 'text-emerald-300'
                }`}
              >
                {fmtLkr(activeMonth.netProfit)}
              </div>
              <div className="mt-1 text-[11px] text-teal-200/80">
                Net Margin: <strong className="text-white">{fmtPct(activeMonth.netProfitMarginPct)}</strong>
              </div>
            </div>
          </div>

          {/* Historical Inventory Limitation Notices */}
          {activeMonth.stockStatus.limitationNotices.length > 0 && (
            <div className="rounded-xl bg-amber-950/30 border border-amber-500/40 p-3.5 text-xs text-amber-100 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-semibold text-amber-200">
                  Historical Inventory Valuation Notice — {activeMonth.monthLabel} {activeMonth.year}
                </div>
                {activeMonth.stockStatus.limitationNotices.map((msg, idx) => (
                  <p key={idx} className="text-amber-100/85">
                    • {msg}
                  </p>
                ))}
              </div>
            </div>
          )}

          {/* Main Monthly P&L Statement + Operating Expense Chart */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
            {/* Full Structured P&L Statement */}
            <div className="xl:col-span-2 rounded-xl bg-[#041b18] border border-[#0f3833] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#0f3833] bg-[#062420] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-white">
                    Monthly Profit &amp; Loss Statement — {activeMonth.monthLabel} {activeMonth.year}
                  </h2>
                  <p className="text-[11px] text-teal-300/75">
                    {activeMonth.periodStart} to {activeMonth.periodEnd} • {selectedBranchName}
                  </p>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                    activeMonth.isLoss
                      ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                      : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  }`}
                >
                  {activeMonth.isLoss ? 'NET LOSS' : 'NET PROFIT'}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#0f3833] bg-[#021210] text-teal-300/85 uppercase tracking-wider text-[11px]">
                      <th className="py-2.5 px-4">Particulars</th>
                      <th className="py-2.5 px-4 text-right">Amount (LKR)</th>
                      <th className="py-2.5 px-4">Basis / Audit Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#0b2b27] text-slate-200">
                    {/* A. Revenue */}
                    <tr className="bg-[#062420]/60">
                      <td colSpan={3} className="py-2 px-4 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                        A. Revenue
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2 px-4 font-medium text-white">Total sales revenue</td>
                      <td className="py-2 px-4 text-right font-mono text-white">
                        {fmtLkr(activeMonth.grossSalesRevenue)}
                      </td>
                      <td className="py-2 px-4 text-teal-300/75">
                        {activeMonth.invoiceCount} posted/active POS &amp; sales invoice(s), excl. tax
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2 px-4 text-rose-200/90">Less: Sales returns &amp; refunds</td>
                      <td className="py-2 px-4 text-right font-mono text-rose-300">
                        {fmtLkr(-activeMonth.totalSalesDeductions)}
                      </td>
                      <td className="py-2 px-4 text-teal-300/75">
                        {activeMonth.salesReturnCount} return(s), {activeMonth.refundCount} standalone refund(s)
                        {activeMonth.customerCreditNotesTotal > 0
                          ? `, ${fmtLkr(activeMonth.customerCreditNotesTotal)} credit notes`
                          : ''}
                      </td>
                    </tr>
                    <tr className="bg-[#062420]/35 font-bold">
                      <td className="py-2.5 px-4 text-emerald-300">Net sales revenue</td>
                      <td className="py-2.5 px-4 text-right font-mono text-emerald-300">
                        {fmtLkr(activeMonth.netSalesRevenue)}
                      </td>
                      <td className="py-2.5 px-4 font-normal text-teal-300/80">
                        Total sales revenue − sales returns &amp; refunds
                      </td>
                    </tr>

                    {/* B. Cost of Goods Sold */}
                    <tr className="bg-[#062420]/60">
                      <td colSpan={3} className="py-2 px-4 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                        B. Cost of Goods Sold (Inventory at Purchase Cost)
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2 px-4 font-medium text-white">Opening inventory</td>
                      <td className="py-2 px-4 text-right font-mono text-white">
                        {fmtLkr(activeMonth.inventory.openingInventory)}
                      </td>
                      <td className="py-2 px-4 text-teal-300/75">
                        {activeMonth.stockStatus.openingSource === 'stock_movements'
                          ? `Purchase-cost stock_movements before ${activeMonth.periodStart}`
                          : 'No pre-period movement history'}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2 px-4 font-medium text-white">Net inventory purchases</td>
                      <td className="py-2 px-4 text-right font-mono text-white">
                        {fmtLkr(activeMonth.inventory.netInventoryPurchases)}
                      </td>
                      <td className="py-2 px-4 text-teal-300/75">
                        Gross {fmtLkr(activeMonth.inventory.grossPurchases)} − Returns{' '}
                        {fmtLkr(activeMonth.inventory.purchaseReturns)}
                        {activeMonth.inventory.supplierPurchaseAdjustments !== 0
                          ? ` + Notes ${fmtLkr(activeMonth.inventory.supplierPurchaseAdjustments)}`
                          : ''}
                      </td>
                    </tr>
                    {effectiveBranchId !== 'all' && (
                      <tr>
                        <td className="py-2 px-4 font-medium text-cyan-200">
                          Net internal branch transfers (at cost)
                        </td>
                        <td className="py-2 px-4 text-right font-mono text-cyan-200">
                          {fmtLkr(activeMonth.inventory.netInternalTransfersCost)}
                        </td>
                        <td className="py-2 px-4 text-teal-300/75">
                          In {fmtLkr(activeMonth.inventory.internalTransfersInCost)} − Out{' '}
                          {fmtLkr(activeMonth.inventory.internalTransfersOutCost)} (not purchases)
                        </td>
                      </tr>
                    )}
                    <tr>
                      <td className="py-2 px-4 font-medium text-white">Less: Closing inventory</td>
                      <td className="py-2 px-4 text-right font-mono text-teal-200">
                        {fmtLkr(-activeMonth.inventory.closingInventory)}
                      </td>
                      <td className="py-2 px-4 text-teal-300/75">
                        {activeMonth.stockStatus.closingSource === 'stock_movements'
                          ? `Purchase-cost stock_movements through ${activeMonth.periodEnd}`
                          : 'No period movement history'}
                      </td>
                    </tr>
                    <tr className="bg-[#062420]/35 font-bold">
                      <td className="py-2.5 px-4 text-amber-200">Cost of Goods Sold (COGS)</td>
                      <td className="py-2.5 px-4 text-right font-mono text-amber-300">
                        {fmtLkr(activeMonth.inventory.cogs)}
                      </td>
                      <td className="py-2.5 px-4 font-normal text-teal-300/80">
                        Opening inventory + net purchases − closing inventory
                      </td>
                    </tr>
                    {(activeMonth.inventory.damagedStockCost > 0 ||
                      activeMonth.inventory.writeOffCost > 0 ||
                      activeMonth.inventory.stockAdjustmentsNetCost !== 0) && (
                      <tr className="bg-[#021210]/60 text-[11px]">
                        <td className="py-2 px-4 text-teal-300/80 italic">
                          Inventory shrinkage &amp; adjustment disclosure
                        </td>
                        <td className="py-2 px-4 text-right font-mono text-teal-200">
                          {fmtLkr(
                            activeMonth.inventory.damagedStockCost +
                              activeMonth.inventory.writeOffCost
                          )}
                        </td>
                        <td className="py-2 px-4 text-teal-300/70">
                          Damaged: {fmtLkr(activeMonth.inventory.damagedStockCost)}, Write-Off:{' '}
                          {fmtLkr(activeMonth.inventory.writeOffCost)}, Net Adj:{' '}
                          {fmtLkr(activeMonth.inventory.stockAdjustmentsNetCost)} (already captured in closing stock / COGS)
                        </td>
                      </tr>
                    )}

                    {/* C. Gross Profit */}
                    <tr className="bg-cyan-950/25 font-bold">
                      <td className="py-3 px-4 text-cyan-200">C. Gross Profit</td>
                      <td
                        className={`py-3 px-4 text-right font-mono ${
                          activeMonth.grossProfit >= 0 ? 'text-cyan-300' : 'text-rose-400'
                        }`}
                      >
                        {fmtLkr(activeMonth.grossProfit)}
                      </td>
                      <td className="py-3 px-4 font-normal text-cyan-200/85">
                        Net sales − COGS (Gross Profit Margin:{' '}
                        <strong>{fmtPct(activeMonth.grossProfitMarginPct)}</strong>)
                      </td>
                    </tr>

                    {/* D. Operating Expenses */}
                    <tr className="bg-[#062420]/60">
                      <td colSpan={3} className="py-2 px-4 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                        D. Operating Expenses (Chart of Accounts &amp; Posted Vouchers)
                      </td>
                    </tr>
                    {OPERATING_EXPENSE_CATEGORY_META.map((meta) => (
                      <tr key={meta.key}>
                        <td className="py-2 px-4 text-slate-200">{meta.label}</td>
                        <td className="py-2 px-4 text-right font-mono text-white">
                          {fmtLkr(activeMonth.operatingExpenses[meta.key])}
                        </td>
                        <td className="py-2 px-4 text-teal-300/65">
                          {activeMonth.expenseItems.filter((i) => i.categoryKey === meta.key).length > 0
                            ? `${activeMonth.expenseItems.filter((i) => i.categoryKey === meta.key).length} posted entry(s)`
                            : 'No posted entries'}
                        </td>
                      </tr>
                    ))}
                    <tr className="bg-[#062420]/35 font-bold">
                      <td className="py-2.5 px-4 text-orange-200">Total operating expenses</td>
                      <td className="py-2.5 px-4 text-right font-mono text-orange-300">
                        {fmtLkr(activeMonth.totalOperatingExpenses)}
                      </td>
                      <td className="py-2.5 px-4 font-normal text-teal-300/80">
                        {activeMonth.expenseItems.length} classified operating transaction(s)
                      </td>
                    </tr>

                    {/* E. Operating Profit */}
                    <tr className="font-bold">
                      <td className="py-2.5 px-4 text-white">E. Operating Profit</td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono ${
                          activeMonth.operatingProfit >= 0 ? 'text-white' : 'text-rose-400'
                        }`}
                      >
                        {fmtLkr(activeMonth.operatingProfit)}
                      </td>
                      <td className="py-2.5 px-4 font-normal text-teal-300/80">
                        Gross profit − operating expenses ({fmtPct(activeMonth.operatingProfitMarginPct)})
                      </td>
                    </tr>

                    {/* F. Other Income & Expenses */}
                    <tr className="bg-[#062420]/60">
                      <td colSpan={3} className="py-2 px-4 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                        F. Other Income and Expenses (Non-Operating)
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2 px-4 text-slate-200">Other non-operating income</td>
                      <td className="py-2 px-4 text-right font-mono text-emerald-300">
                        {fmtLkr(activeMonth.otherIncome)}
                      </td>
                      <td className="py-2 px-4 text-teal-300/70">
                        Separate from core trade sales; excludes owner capital
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2 px-4 text-slate-200">Less: Other non-operating expenses</td>
                      <td className="py-2 px-4 text-right font-mono text-rose-300">
                        {fmtLkr(-activeMonth.otherExpenses)}
                      </td>
                      <td className="py-2 px-4 text-teal-300/70">
                        Non-operating items; excludes owner drawings
                      </td>
                    </tr>

                    {/* G. Net Profit */}
                    <tr
                      className={`font-bold text-sm ${
                        activeMonth.isLoss ? 'bg-rose-950/40' : 'bg-emerald-950/40'
                      }`}
                    >
                      <td
                        className={`py-3.5 px-4 ${
                          activeMonth.isLoss ? 'text-rose-300' : 'text-emerald-300'
                        }`}
                      >
                        {activeMonth.isLoss ? 'G. Net Loss' : 'G. Net Profit'}
                      </td>
                      <td
                        className={`py-3.5 px-4 text-right font-mono ${
                          activeMonth.isLoss ? 'text-rose-300' : 'text-emerald-300'
                        }`}
                      >
                        {fmtLkr(activeMonth.netProfit)}
                      </td>
                      <td className="py-3.5 px-4 font-normal text-teal-100">
                        Net Profit Margin: <strong>{fmtPct(activeMonth.netProfitMarginPct)}</strong>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Monthly Visuals Column */}
            <div className="space-y-5 no-print">
              {/* Expense Category Breakdown Chart */}
              <div className="rounded-xl bg-[#041b18] border border-[#0f3833] p-4">
                <h3 className="text-sm font-bold text-white">Operating Expense Breakdown</h3>
                <p className="text-[11px] text-teal-300/70 mb-3">
                  {activeMonth.monthLabel} {activeMonth.year} recorded categories (LKR)
                </p>

                {monthlyExpenseChartData.length === 0 ? (
                  <div className="h-56 flex items-center justify-center text-xs text-teal-300/60 border border-dashed border-[#0f3833] rounded-lg">
                    No posted operating expenses recorded in {activeMonth.monthLabel} {activeMonth.year}.
                  </div>
                ) : (
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={monthlyExpenseChartData}
                        layout="vertical"
                        margin={{ top: 5, right: 16, left: 10, bottom: 5 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#0f3833" />
                        <XAxis type="number" tick={{ fill: '#99f6e4', fontSize: 10 }} />
                        <YAxis
                          dataKey="name"
                          type="category"
                          width={110}
                          tick={{ fill: '#cbd5e1', fontSize: 10 }}
                        />
                        <Tooltip
                          formatter={tooltipLkrFormatter}
                          contentStyle={{
                            backgroundColor: '#021210',
                            borderColor: '#164e48',
                            borderRadius: '8px',
                            fontSize: '12px',
                          }}
                        />
                        <Bar dataKey="amount" name="Amount" fill="#f59e0b" radius={[0, 4, 4, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              {/* Posted Expense & Other Ledger Audit Drawer */}
              <div className="rounded-xl bg-[#041b18] border border-[#0f3833] p-4">
                <button
                  type="button"
                  onClick={() => setShowExpenseTrace((p) => !p)}
                  className="w-full flex items-center justify-between text-left cursor-pointer"
                >
                  <div>
                    <h3 className="text-sm font-bold text-white">Source Ledger Audit</h3>
                    <p className="text-[11px] text-teal-300/70">
                      {activeMonth.expenseItems.length + activeMonth.otherItems.length} posted transaction(s)
                    </p>
                  </div>
                  {showExpenseTrace ? (
                    <ChevronUp className="w-4 h-4 text-teal-300" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-teal-300" />
                  )}
                </button>

                {showExpenseTrace && (
                  <div className="mt-3 max-h-72 overflow-y-auto divide-y divide-[#0b2b27] text-xs">
                    {activeMonth.expenseItems.length === 0 && activeMonth.otherItems.length === 0 ? (
                      <p className="py-4 text-center text-teal-300/60">
                        No direct expenses, petty cash vouchers, or manual journals in this period.
                      </p>
                    ) : (
                      <>
                        {activeMonth.expenseItems.map((item) => (
                          <div key={item.id} className="py-2 flex items-start justify-between gap-2">
                            <div>
                              <div className="font-medium text-white">{item.categoryLabel}</div>
                              <div className="text-[11px] text-teal-300/75">
                                {item.date} • {item.referenceNumber} • {item.description}
                              </div>
                            </div>
                            <span className="font-mono text-amber-300 shrink-0">
                              {fmtLkr(item.amount)}
                            </span>
                          </div>
                        ))}
                        {activeMonth.otherItems.map((item) => (
                          <div key={item.id} className="py-2 flex items-start justify-between gap-2">
                            <div>
                              <div className="font-medium text-cyan-200">
                                {item.kind === 'other_income' ? 'Other Income' : 'Other Expense'}:{' '}
                                {item.accountName}
                              </div>
                              <div className="text-[11px] text-teal-300/75">
                                {item.date} • {item.referenceNumber} • {item.description}
                              </div>
                            </div>
                            <span
                              className={`font-mono shrink-0 ${
                                item.kind === 'other_income' ? 'text-emerald-300' : 'text-rose-300'
                              }`}
                            >
                              {fmtLkr(item.amount)}
                            </span>
                          </div>
                        ))}
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* TAB 2: ANNUAL PROFIT & LOSS SUMMARY (JAN – DEC)                      */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'annual' && dataset && (
        <div className="space-y-5">
          {/* Annual KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
            <div className="rounded-xl bg-[#041b18] border border-[#0f3833] p-4">
              <span className="text-xs font-medium text-teal-300/80">Annual Net Sales ({dataset.year})</span>
              <div className="mt-2 text-lg font-bold text-white">
                {fmtLkr(dataset.totals.netSales)}
              </div>
              <div className="mt-1 text-[11px] text-teal-300/70">
                Purchases: {fmtLkr(dataset.totals.netPurchases)}
              </div>
            </div>

            <div className="rounded-xl bg-[#041b18] border border-[#0f3833] p-4">
              <span className="text-xs font-medium text-teal-300/80">Annual COGS</span>
              <div className="mt-2 text-lg font-bold text-amber-200">
                {fmtLkr(dataset.totals.cogs)}
              </div>
              <div className="mt-1 text-[11px] text-teal-300/70">
                Jan Open {fmtAmt(dataset.totals.openingStock)} / Dec Close {fmtAmt(dataset.totals.closingStock)}
              </div>
            </div>

            <div className="rounded-xl bg-[#041b18] border border-[#0f3833] p-4">
              <span className="text-xs font-medium text-teal-300/80">Annual Gross Profit</span>
              <div
                className={`mt-2 text-lg font-bold ${
                  dataset.totals.grossProfit >= 0 ? 'text-cyan-300' : 'text-rose-400'
                }`}
              >
                {fmtLkr(dataset.totals.grossProfit)}
              </div>
              <div className="mt-1 text-[11px] text-teal-300/70">
                Annual Gross Margin: <strong className="text-white">{fmtPct(dataset.totals.grossProfitMarginPct)}</strong>
              </div>
            </div>

            <div className="rounded-xl bg-[#041b18] border border-[#0f3833] p-4">
              <span className="text-xs font-medium text-teal-300/80">Annual Operating Expenses</span>
              <div className="mt-2 text-lg font-bold text-orange-300">
                {fmtLkr(dataset.totals.operatingExpenses)}
              </div>
              <div className="mt-1 text-[11px] text-teal-300/70">
                Other Inc/(Exp): {fmtLkr(dataset.totals.netOtherIncomeExpense)}
              </div>
            </div>

            <div
              className={`rounded-xl p-4 border ${
                dataset.totals.isLoss
                  ? 'bg-rose-950/35 border-rose-500/45'
                  : 'bg-emerald-950/35 border-emerald-500/45'
              }`}
            >
              <span
                className={`text-xs font-bold uppercase tracking-wide ${
                  dataset.totals.isLoss ? 'text-rose-300' : 'text-emerald-300'
                }`}
              >
                {dataset.totals.isLoss ? 'Annual Net Loss' : 'Annual Net Profit'}
              </span>
              <div
                className={`mt-2 text-lg font-bold ${
                  dataset.totals.isLoss ? 'text-rose-300' : 'text-emerald-300'
                }`}
              >
                {fmtLkr(dataset.totals.netProfit)}
              </div>
              <div className="mt-1 text-[11px] text-teal-200/80">
                Annual Net Margin: <strong className="text-white">{fmtPct(dataset.totals.netProfitMarginPct)}</strong>
              </div>
            </div>
          </div>

          {/* Monthly Profit Trend Chart (Recharts) */}
          <div className="rounded-xl bg-[#041b18] border border-[#0f3833] p-4 no-print">
            <div className="mb-3">
              <h2 className="text-sm font-bold text-white">
                Monthly Profit Trend — Financial Year {dataset.year}
              </h2>
              <p className="text-[11px] text-teal-300/75">
                Net Sales, COGS, Operating Expenses, and Net Profit/Loss progression across January–December (LKR)
              </p>
            </div>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={annualTrendChartData} margin={{ top: 10, right: 16, left: 6, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#0f3833" />
                  <XAxis dataKey="month" tick={{ fill: '#cbd5e1', fontSize: 11 }} />
                  <YAxis tick={{ fill: '#99f6e4', fontSize: 10 }} />
                  <Tooltip
                    formatter={tooltipLkrFormatter}
                    contentStyle={{
                      backgroundColor: '#021210',
                      borderColor: '#164e48',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="netSales" name="Net Sales" fill="#10b981" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="cogs" name="COGS" fill="#f59e0b" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="expenses" name="Operating Expenses" fill="#fb923c" radius={[3, 3, 0, 0]} />
                  <Line
                    type="monotone"
                    dataKey="netProfit"
                    name="Net Profit / (Loss)"
                    stroke="#22d3ee"
                    strokeWidth={2.5}
                    dot={{ r: 3.5 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Jan-Dec Annual Breakdown Table (Prompt Section 4 exact columns) */}
          <div className="rounded-xl bg-[#041b18] border border-[#0f3833] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#0f3833] bg-[#062420] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-white">
                  Annual Profit &amp; Loss Breakdown — {dataset.year}
                </h2>
                <p className="text-[11px] text-teal-300/75">
                  Click any month row to inspect that month&apos;s full statement and source transactions.
                </p>
              </div>
              <span className="text-[11px] text-teal-300/80">All amounts in LKR</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#0f3833] bg-[#021210] text-teal-300/85 uppercase tracking-wider text-[11px]">
                    <th className="py-3 px-3">Month</th>
                    <th className="py-3 px-3 text-right">Net Sales</th>
                    <th className="py-3 px-3 text-right">Opening Stock</th>
                    <th className="py-3 px-3 text-right">Purchases</th>
                    <th className="py-3 px-3 text-right">Closing Stock</th>
                    <th className="py-3 px-3 text-right">COGS</th>
                    <th className="py-3 px-3 text-right">Gross Profit</th>
                    <th className="py-3 px-3 text-right">Expenses</th>
                    <th className="py-3 px-3 text-right">Net Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#0b2b27] text-slate-200">
                  {dataset.months.map((row) => (
                    <tr
                      key={row.month}
                      onClick={() => {
                        setSelectedMonth(row.month)
                        setActiveTab('monthly')
                      }}
                      className="hover:bg-[#082622]/70 cursor-pointer transition"
                    >
                      <td className="py-2.5 px-3 font-semibold text-white">{row.monthLabel}</td>
                      <td className="py-2.5 px-3 text-right font-mono">{fmtAmt(row.netSalesRevenue)}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-teal-200/85">
                        {fmtAmt(row.inventory.openingInventory)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">
                        {fmtAmt(row.inventory.netInventoryPurchases)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-teal-200/85">
                        {fmtAmt(row.inventory.closingInventory)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-amber-200">
                        {fmtAmt(row.inventory.cogs)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono font-semibold ${
                          row.grossProfit >= 0 ? 'text-cyan-300' : 'text-rose-400'
                        }`}
                      >
                        {fmtAmt(row.grossProfit)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-orange-300">
                        {fmtAmt(row.totalOperatingExpenses)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono font-bold ${
                          row.isLoss ? 'text-rose-400' : 'text-emerald-300'
                        }`}
                      >
                        {fmtAmt(row.netProfit)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-emerald-500/40 bg-[#062420] font-bold text-white">
                    <td className="py-3 px-3">YEAR TOTAL</td>
                    <td className="py-3 px-3 text-right font-mono">{fmtAmt(dataset.totals.netSales)}</td>
                    <td className="py-3 px-3 text-right font-mono text-teal-200">
                      {fmtAmt(dataset.totals.openingStock)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono">
                      {fmtAmt(dataset.totals.netPurchases)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-teal-200">
                      {fmtAmt(dataset.totals.closingStock)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-amber-200">
                      {fmtAmt(dataset.totals.cogs)}
                    </td>
                    <td
                      className={`py-3 px-3 text-right font-mono ${
                        dataset.totals.grossProfit >= 0 ? 'text-cyan-300' : 'text-rose-400'
                      }`}
                    >
                      {fmtAmt(dataset.totals.grossProfit)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-orange-300">
                      {fmtAmt(dataset.totals.operatingExpenses)}
                    </td>
                    <td
                      className={`py-3 px-3 text-right font-mono ${
                        dataset.totals.isLoss ? 'text-rose-300' : 'text-emerald-300'
                      }`}
                    >
                      {fmtAmt(dataset.totals.netProfit)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Annual Expense Categories & Non-Operating Summary */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl bg-[#041b18] border border-[#0f3833] p-4 space-y-2.5 text-xs">
              <h3 className="text-sm font-bold text-white">
                Annual Operating Expense Category Totals ({dataset.year})
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-teal-200/85">
                {OPERATING_EXPENSE_CATEGORY_META.map((meta) => (
                  <div key={meta.key} className="flex justify-between py-1 border-b border-[#0b2b27]">
                    <span>{meta.label}</span>
                    <span className="font-mono text-white">
                      {fmtLkr(dataset.totals.operatingExpenseBreakdown[meta.key])}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl bg-[#041b18] border border-[#0f3833] p-4 space-y-2.5 text-xs">
              <h3 className="text-sm font-bold text-white">
                Annual Other Items, Margins &amp; Accounting Verification
              </h3>
              <div className="flex justify-between py-1 border-b border-[#0b2b27]">
                <span className="text-teal-200/85">Annual Operating Profit</span>
                <span className="font-mono font-semibold text-white">
                  {fmtLkr(dataset.totals.operatingProfit)}
                </span>
              </div>
              <div className="flex justify-between py-1 border-b border-[#0b2b27]">
                <span className="text-teal-200/85">Annual Other Income / (Expenses)</span>
                <span className="font-mono text-cyan-200">
                  {fmtLkr(dataset.totals.otherIncome)} / {fmtLkr(-dataset.totals.otherExpenses)}
                </span>
              </div>
              <div className="flex justify-between py-1 border-b border-[#0b2b27]">
                <span className="text-teal-200/85">Annual Gross Profit Margin (from Annual Totals)</span>
                <span className="font-mono font-bold text-cyan-300">
                  {fmtPct(dataset.totals.grossProfitMarginPct)}
                </span>
              </div>
              <div className="flex justify-between py-1 border-b border-[#0b2b27]">
                <span className="text-teal-200/85">Annual Net Profit Margin (from Annual Totals)</span>
                <span
                  className={`font-mono font-bold ${
                    dataset.totals.isLoss ? 'text-rose-300' : 'text-emerald-300'
                  }`}
                >
                  {fmtPct(dataset.totals.netProfitMarginPct)}
                </span>
              </div>
              <p className="text-[11px] text-teal-300/70 pt-1 leading-relaxed">
                Excludes {dataset.auditMeta.excludedReversalInvoices} reversed invoice doc(s),{' '}
                {dataset.auditMeta.excludedReversalPurchases} reversed purchase doc(s),{' '}
                {dataset.auditMeta.internalTransferDocsCount} internal stock transfer doc(s) from company purchases/expenses, owner capital/drawings, and AR/AP payment collections.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
