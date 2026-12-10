import React, { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import {
  PieChart,
  Printer,
  FileText,
  Calendar,
  TrendingUp,
  Wallet,
  Download,
  RefreshCw,
  Search,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  Scale,
} from 'lucide-react'
import {
  fetchTrialBalance,
  fetchDayBook,
  fetchProfitLoss,
  fetchExpenseSummary,
  fetchJournalEntries,
} from '../services/accountingService'
import { fetchIncomeExpenseEntries } from '../services/financeService'
import { listInvoices } from '../services/sales'
import { fetchBranchesLookup } from '../services/orderService'
import { colomboNow } from '../lib/dates'

type ReportTab = 'tb' | 'daybook' | 'pnl' | 'expense'

const fmtAmt = (val: number) =>
  Number(val || 0).toLocaleString('en-LK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })

const fmtRs = (val: number) => `Rs. ${fmtAmt(val)}`

export const FinancialReportsPage: React.FC = () => {
  const todayStr = colomboNow().format('YYYY-MM-DD')
  const monthStartStr = colomboNow().startOf('month').format('YYYY-MM-DD')

  const [activeReport, setActiveReport] = useState<ReportTab>('tb')
  const [dateFrom, setDateFrom] = useState(monthStartStr)
  const [dateTo, setDateTo] = useState(todayStr)
  const [branchFilter, setBranchFilter] = useState('all')
  const [searchTerm, setSearchTerm] = useState('')

  const { data: branches = [] } = useQuery({
    queryKey: ['fin-reports-branches'],
    queryFn: fetchBranchesLookup,
  })

  const selectedBranchName = useMemo(() => {
    if (branchFilter === 'all') return 'All Branches (Consolidated)'
    const found = (branches as Array<{ id: string; name: string }>).find((b) => b.id === branchFilter)
    return found?.name || branchFilter
  }, [branchFilter, branches])

  // 1. Trial Balance
  const tbQuery = useQuery({
    queryKey: ['report-trial-balance'],
    queryFn: fetchTrialBalance,
  })

  // 2. Day Book (v_day_book + fallback from posted Journal Entries & Sales Invoices)
  const daybookQuery = useQuery({
    queryKey: ['report-day-book', branchFilter, dateFrom, dateTo],
    queryFn: async () => {
      const [viewRows, journals, invoicesRes, ieRows] = await Promise.all([
        fetchDayBook(branchFilter !== 'all' ? branchFilter : undefined).catch(() => []),
        fetchJournalEntries(branchFilter !== 'all' ? branchFilter : undefined).catch(() => []),
        listInvoices({
          page: 1,
          pageSize: 300,
          dateFrom,
          dateTo,
          branchId: branchFilter !== 'all' ? branchFilter : undefined,
        }).catch(() => ({ rows: [], count: 0 })),
        fetchIncomeExpenseEntries(undefined, 200).catch(() => []),
      ])

      if (viewRows.length > 0) {
        return viewRows.map((raw) => {
          const r = raw as unknown as Record<string, unknown>
          return {
            id: `${r.journal_entry_id || r.id || ''}-${r.account_code}`,
            date: String(r.entry_date || '').slice(0, 10),
            entryNumber: String(r.journal_number || r.journal_entry_id || r.entry_number || ''),
            accountLabel: `${r.account_code} - ${r.account_name}`,
            particulars: String(r.narration || r.source_type || r.description || 'Journal Entry'),
            debit: Number(r.debit || 0),
            credit: Number(r.credit || 0),
          }
        })
      }

      const combined: Array<{
        id: string
        date: string
        entryNumber: string
        accountLabel: string
        particulars: string
        debit: number
        credit: number
      }> = []

      for (const j of journals) {
        const jExtra = j as unknown as { journal_number?: string; narration?: string; source_type?: string }
        const jDate = (j.entry_date || '').slice(0, 10)
        if (jDate < dateFrom || jDate > dateTo) continue
        for (const l of j.lines || []) {
          const lExtra = l as unknown as { account?: { account_code?: string; account_name?: string } }
          combined.push({
            id: `${j.id}-${l.id || l.account_id}`,
            date: jDate,
            entryNumber: j.entry_number || jExtra.journal_number || j.id,
            accountLabel: lExtra.account?.account_code
              ? `${lExtra.account.account_code} - ${lExtra.account.account_name}`
              : l.account_code
              ? `${l.account_code} - ${l.account_name || ''}`
              : l.account_id,
            particulars: l.description || j.description || jExtra.narration || jExtra.source_type || 'Journal Entry',
            debit: Number(l.debit || 0),
            credit: Number(l.credit || 0),
          })
        }
      }

      for (const inv of invoicesRes.rows || []) {
        if (inv.status === 'cancelled' || inv.status === 'draft' || inv.status === 'held') continue
        const invDate = (inv.invoice_date || '').slice(0, 10)
        if (invDate < dateFrom || invDate > dateTo) continue
        const amt = Number(inv.grand_total || 0)
        combined.push({
          id: `inv-${inv.id}`,
          date: invDate,
          entryNumber: inv.invoice_number,
          accountLabel: '4000 - Retail Sales / Collections',
          particulars: `Sales Invoice (${inv.customer_name || 'Walk-In'})`,
          debit: Number(inv.paid_amount || 0),
          credit: amt,
        })
      }

      for (const ie of ieRows) {
        const ieExtra = ie as unknown as {
          entry_type?: string
          voucher_number?: string
          description?: string
          account?: { account_name?: string }
        }
        const ieDate = (ie.entry_date || '').slice(0, 10)
        if (ieDate < dateFrom || ieDate > dateTo) continue
        if (branchFilter !== 'all' && ie.branch_id && ie.branch_id !== branchFilter) continue
        const isInc = (ie.transaction_type || ieExtra.entry_type) === 'income'
        const amt = Number(ie.amount || 0)
        combined.push({
          id: `ie-${ie.id}`,
          date: ieDate,
          entryNumber: ie.entry_number || ieExtra.voucher_number || ie.id,
          accountLabel: ie.category_account?.account_name || ieExtra.account?.account_name || (isInc ? '4100 - Other Income' : '6000 - Operating Expense'),
          particulars: ie.notes || ieExtra.description || ie.payee_or_payer || 'Direct Voucher',
          debit: isInc ? 0 : amt,
          credit: isInc ? amt : 0,
        })
      }

      combined.sort((a, b) => b.date.localeCompare(a.date) || b.entryNumber.localeCompare(a.entryNumber))
      return combined
    },
  })

  // 3. Profit & Loss (v_profit_loss + live fallback from Trial Balance / Invoices / Expenses)
  const pnlQuery = useQuery({
    queryKey: ['report-profit-loss', dateFrom, dateTo, branchFilter],
    queryFn: async () => {
      const [viewPnl, tbRows, invoicesRes, ieRows] = await Promise.all([
        fetchProfitLoss().catch(() => []),
        fetchTrialBalance().catch(() => []),
        listInvoices({
          page: 1,
          pageSize: 500,
          dateFrom,
          dateTo,
          branchId: branchFilter !== 'all' ? branchFilter : undefined,
        }).catch(() => ({ rows: [], count: 0 })),
        fetchIncomeExpenseEntries(undefined, 300).catch(() => []),
      ])

      if (viewPnl.length > 0) return viewPnl

      const items: Array<{ account_code: string; account_name: string; account_type: string; net_amount: number }> = []

      // Pull from COA balances if populated
      for (const a of tbRows) {
        if (['revenue', 'other_income', 'cost_of_goods_sold', 'expense'].includes(a.account_type)) {
          if (Math.abs(a.net_balance) > 0.001) {
            items.push({
              account_code: a.account_code,
              account_name: a.account_name,
              account_type: a.account_type,
              net_amount: Math.abs(a.net_balance),
            })
          }
        }
      }

      // If no P&L COA balances yet, aggregate from period Sales & Income/Expense vouchers
      if (items.length === 0) {
        const salesTotal = (invoicesRes.rows || [])
          .filter((i) => i.status !== 'cancelled' && i.status !== 'draft' && i.status !== 'held')
          .reduce((s, i) => s + Number(i.grand_total || 0), 0)
        if (salesTotal > 0) {
          items.push({
            account_code: '4000',
            account_name: 'POS & Retail Sales Revenue',
            account_type: 'revenue',
            net_amount: salesTotal,
          })
        }

        const otherInc = (ieRows || [])
          .filter((e) => (e.transaction_type || (e as { entry_type?: string }).entry_type) === 'income' && (e.entry_date || '').slice(0, 10) >= dateFrom && (e.entry_date || '').slice(0, 10) <= dateTo)
          .reduce((s, e) => s + Number(e.amount || 0), 0)
        if (otherInc > 0) {
          items.push({
            account_code: '4100',
            account_name: 'Direct & Sundry Income',
            account_type: 'other_income',
            net_amount: otherInc,
          })
        }

        const expMap = new Map<string, number>()
        for (const e of ieRows || []) {
          const eExtra = e as unknown as { entry_type?: string; account?: { account_name?: string } }
          const d = (e.entry_date || '').slice(0, 10)
          if ((e.transaction_type || eExtra.entry_type) !== 'expense' || d < dateFrom || d > dateTo) continue
          const name = e.category_account?.account_name || eExtra.account?.account_name || 'Operating Expenses'
          expMap.set(name, (expMap.get(name) || 0) + Number(e.amount || 0))
        }
        let expIdx = 1
        for (const [name, amt] of expMap.entries()) {
          items.push({
            account_code: `60${String(expIdx++).padStart(2, '0')}`,
            account_name: name,
            account_type: 'expense',
            net_amount: amt,
          })
        }
      }

      return items
    },
  })

  // 4. Expense Summary (v_expense_summary + fallback from Direct Expenses)
  const expensesQuery = useQuery({
    queryKey: ['report-expense-summary', branchFilter, dateFrom, dateTo],
    queryFn: async () => {
      const [viewExp, ieRows] = await Promise.all([
        fetchExpenseSummary(branchFilter !== 'all' ? branchFilter : undefined).catch(() => []),
        fetchIncomeExpenseEntries('expense', 300).catch(() => []),
      ])

      if (viewExp.length > 0) return viewExp

      const grouped = new Map<string, { branch_name: string; account_code: string; account_name: string; total_expense: number }>()
      for (const e of ieRows || []) {
        const d = (e.entry_date || '').slice(0, 10)
        if (d < dateFrom || d > dateTo) continue
        if (branchFilter !== 'all' && e.branch_id && e.branch_id !== branchFilter) continue
        const eExtra = e as unknown as { account?: { account_code?: string; account_name?: string } }
        const bName = e.branch?.name || 'Main Flagship Store - Colombo 03'
        const aCode = e.category_account?.account_code || eExtra.account?.account_code || '6000'
        const aName = e.category_account?.account_name || eExtra.account?.account_name || 'Store Operating Expense'
        const key = `${bName}|${aCode}|${aName}`
        const cur = grouped.get(key)
        if (cur) {
          cur.total_expense += Number(e.amount || 0)
        } else {
          grouped.set(key, {
            branch_name: bName,
            account_code: aCode,
            account_name: aName,
            total_expense: Number(e.amount || 0),
          })
        }
      }
      return Array.from(grouped.values()).sort((a, b) => b.total_expense - a.total_expense)
    },
  })

  const tb = tbQuery.data ?? []
  const daybook = daybookQuery.data ?? []
  const pnl = pnlQuery.data ?? []
  const expenses = expensesQuery.data ?? []

  // Filtered views by search term
  const q = searchTerm.trim().toLowerCase()

  const filteredTb = useMemo(
    () =>
      q
        ? tb.filter((i) => `${i.account_code} ${i.account_name} ${i.account_type}`.toLowerCase().includes(q))
        : tb,
    [tb, q]
  )

  const filteredDaybook = useMemo(
    () =>
      q
        ? daybook.filter((r) => `${r.date} ${r.entryNumber} ${r.accountLabel} ${r.particulars}`.toLowerCase().includes(q))
        : daybook,
    [daybook, q]
  )

  const filteredExpenses = useMemo(
    () =>
      q
        ? expenses.filter((e) => `${e.branch_name} ${e.account_code} ${e.account_name}`.toLowerCase().includes(q))
        : expenses,
    [expenses, q]
  )

  // Totals
  const totalTbDebit = filteredTb.reduce((sum, item) => sum + Number(item.total_debit || 0), 0)
  const totalTbCredit = filteredTb.reduce((sum, item) => sum + Number(item.total_credit || 0), 0)
  const tbBalanced = Math.abs(totalTbDebit - totalTbCredit) < 0.01

  const revenueTotal = pnl
    .filter((i) => i.account_type === 'revenue' || i.account_type === 'other_income')
    .reduce((sum, i) => sum + Number(i.net_amount || 0), 0)
  const cogsTotal = pnl
    .filter((i) => i.account_type === 'cost_of_goods_sold')
    .reduce((sum, i) => sum + Number(i.net_amount || 0), 0)
  const expenseTotal = pnl
    .filter((i) => i.account_type === 'expense')
    .reduce((sum, i) => sum + Number(i.net_amount || 0), 0)
  const grossProfit = revenueTotal - cogsTotal
  const netProfit = grossProfit - expenseTotal

  const totalDaybookDebit = filteredDaybook.reduce((s, r) => s + r.debit, 0)
  const totalDaybookCredit = filteredDaybook.reduce((s, r) => s + r.credit, 0)
  const totalExpenseSum = filteredExpenses.reduce((s, e) => s + Number(e.total_expense || 0), 0)

  const applyPreset = (preset: 'today' | 'month' | 'quarter' | 'year') => {
    const now = colomboNow()
    setDateTo(now.format('YYYY-MM-DD'))
    if (preset === 'today') setDateFrom(now.format('YYYY-MM-DD'))
    else if (preset === 'month') setDateFrom(now.startOf('month').format('YYYY-MM-DD'))
    else if (preset === 'quarter') setDateFrom(now.subtract(3, 'month').startOf('month').format('YYYY-MM-DD'))
    else setDateFrom(now.startOf('year').format('YYYY-MM-DD'))
  }

  const handleRefreshAll = () => {
    void Promise.all([tbQuery.refetch(), daybookQuery.refetch(), pnlQuery.refetch(), expensesQuery.refetch()])
  }

  const handleExportCsv = () => {
    let lines: string[]
    if (activeReport === 'tb') {
      lines = [
        'Account Code,Account Name,Type,Total Debit (LKR),Total Credit (LKR),Net Balance (LKR)',
        ...filteredTb.map(
          (i) =>
            `"${i.account_code}","${i.account_name.replace(/"/g, '""')}",${i.account_type},${Number(i.total_debit || 0).toFixed(2)},${Number(i.total_credit || 0).toFixed(2)},${Number(i.net_balance || 0).toFixed(2)}`
        ),
        `TOTAL,"","",${totalTbDebit.toFixed(2)},${totalTbCredit.toFixed(2)},${(totalTbDebit - totalTbCredit).toFixed(2)}`,
      ]
    } else if (activeReport === 'daybook') {
      lines = [
        'Date,Entry No,Account,Particulars,Debit (LKR),Credit (LKR)',
        ...filteredDaybook.map(
          (r) =>
            `${r.date},"${r.entryNumber}","${r.accountLabel.replace(/"/g, '""')}","${r.particulars.replace(/"/g, '""')}",${r.debit.toFixed(2)},${r.credit.toFixed(2)}`
        ),
        `TOTAL,"","","",${totalDaybookDebit.toFixed(2)},${totalDaybookCredit.toFixed(2)}`,
      ]
    } else if (activeReport === 'pnl') {
      lines = [
        'Section,Account Code,Account Name,Amount (LKR)',
        ...pnl.map(
          (i) => `${i.account_type},"${i.account_code}","${i.account_name.replace(/"/g, '""')}",${Number(i.net_amount || 0).toFixed(2)}`
        ),
        `SUMMARY,"","Total Revenue",${revenueTotal.toFixed(2)}`,
        `SUMMARY,"","Total COGS",${cogsTotal.toFixed(2)}`,
        `SUMMARY,"","Gross Profit",${grossProfit.toFixed(2)}`,
        `SUMMARY,"","Total Expenses",${expenseTotal.toFixed(2)}`,
        `SUMMARY,"","Net Profit / (Loss)",${netProfit.toFixed(2)}`,
      ]
    } else {
      lines = [
        'Branch,Account Code,Expense Category,Total Expense (LKR)',
        ...filteredExpenses.map(
          (e) =>
            `"${e.branch_name.replace(/"/g, '""')}","${e.account_code}","${e.account_name.replace(/"/g, '""')}",${Number(e.total_expense || 0).toFixed(2)}`
        ),
        `TOTAL,"","",${totalExpenseSum.toFixed(2)}`,
      ]
    }

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `financial-report-${activeReport}_${dateFrom}_to_${dateTo}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const isFetchingAny = tbQuery.isFetching || daybookQuery.isFetching || pnlQuery.isFetching || expensesQuery.isFetching

  return (
    <div className="page-stack">
      {/* ── Breadcrumbs & Header ───────────────────────────────────────────── */}
      <div className="page-heading no-print">
        <div>
          <nav className="breadcrumbs" aria-label="Breadcrumb">
            <Link to="/dashboard">Home</Link>
            <span>/</span>
            <span aria-current="page">Admin Financial Reports &amp; Statements</span>
          </nav>
          <h1 className="flex items-center gap-2.5">
            <PieChart className="w-7 h-7 text-teal-400" />
            Admin Financial Reports &amp; Statements
          </h1>
          <p>
            Executive financial accounting statements: Trial Balance, Day Book Audit, Profit &amp; Loss, and Expense Breakdown.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/reports/profit-reports"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#082622] hover:bg-[#0d3b35] border border-[#164e48] text-emerald-300 text-xs font-semibold transition"
          >
            Profit &amp; Loss Report <ArrowRight className="w-3.5 h-3.5" />
          </Link>
          <Link
            to="/reports/day-book-balance"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#082622] hover:bg-[#0d3b35] border border-[#164e48] text-teal-300 text-xs font-semibold transition"
          >
            Day Book Balance <ArrowRight className="w-3.5 h-3.5" />
          </Link>
          <button
            type="button"
            onClick={handleRefreshAll}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#082622] hover:bg-[#0d3b35] border border-[#164e48] text-teal-200 text-xs font-semibold cursor-pointer transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isFetchingAny ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#082622] hover:bg-[#0d3b35] border border-[#164e48] text-emerald-300 text-xs font-semibold cursor-pointer transition"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow cursor-pointer transition"
          >
            <Printer className="w-3.5 h-3.5" />
            Print A4 Statement
          </button>
        </div>
      </div>

      {/* ── Report Selector Tabs ───────────────────────────────────────────── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 no-print">
        {[
          { key: 'tb' as const, code: 'TB', title: 'Trial Balance', sub: 'Account ledger balance proof', icon: FileText },
          { key: 'daybook' as const, code: 'DB', title: 'Day Book Audit', sub: 'Posted journal & voucher audit', icon: Calendar },
          { key: 'pnl' as const, code: 'P&L', title: 'Profit & Loss', sub: 'Revenue, COGS & net profit', icon: TrendingUp },
          { key: 'expense' as const, code: 'EXP', title: 'Expense Summary', sub: 'Branch category expenditure', icon: Wallet },
        ].map((tab) => {
          const Icon = tab.icon
          const active = activeReport === tab.key
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveReport(tab.key)}
              className={`content-panel p-4 text-left transition cursor-pointer ${
                active ? 'border-teal-400 bg-[#0b332e]' : 'hover:border-teal-600/60'
              }`}
            >
              <div className="flex items-center justify-between">
                <Icon className={`w-5 h-5 ${active ? 'text-teal-300' : 'text-[#8fa89e]'}`} />
                <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded ${active ? 'bg-teal-500/20 text-teal-300' : 'bg-[#041917] text-[#8fa89e]'}`}>
                  {tab.code}
                </span>
              </div>
              <div className="font-bold text-white mt-2 text-sm">{tab.title}</div>
              <div className="text-[11px] text-[#8fa89e] mt-0.5">{tab.sub}</div>
            </button>
          )
        })}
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
                ['month', 'This Month'],
                ['quarter', 'Last 3 Months'],
                ['year', 'Year to Date'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => applyPreset(key)}
                className="px-2.5 py-1 rounded-md text-xs font-semibold bg-[#041917] hover:bg-[#0d3b35] border border-[#164e48] text-teal-200 cursor-pointer transition"
              >
                {label}
              </button>
            ))}
          </div>
          <div className="text-xs text-[#8fa89e] font-mono">
            {selectedBranchName} · {dateFrom} to {dateTo}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[10px] uppercase font-bold text-[#8fa89e] mb-1">From Date</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full bg-[#041917] border border-[#164e48] rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-teal-400"
            />
          </div>
          <div>
            <label className="block text-[10px] uppercase font-bold text-[#8fa89e] mb-1">To Date</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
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
            <label className="block text-[10px] uppercase font-bold text-[#8fa89e] mb-1">Filter Accounts / Entries</label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#8fa89e] absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Code, account, particulars..."
                className="w-full bg-[#041917] border border-[#164e48] rounded-lg pl-8 pr-2.5 py-2 text-xs text-white placeholder-[#5c7e75] focus:outline-none focus:border-teal-400"
              />
            </div>
          </div>
        </div>
      </div>

      {/* ── ON-SCREEN REPORT CONTENT ───────────────────────────────────────── */}
      <div className="content-panel overflow-hidden no-print">
        {/* REPORT 1: TRIAL BALANCE */}
        {activeReport === 'tb' && (
          <div>
            <div className="panel-heading-bar">
              <div>
                <div className="text-[10px] uppercase tracking-wider font-bold text-teal-400">Double-Entry Proof</div>
                <h2 className="panel-title">Trial Balance Statement (As of {dateTo})</h2>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${
                  tbBalanced
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                }`}
              >
                {tbBalanced ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
                {tbBalanced ? 'BALANCED' : `VARIANCE: ${fmtRs(Math.abs(totalTbDebit - totalTbCredit))}`}
              </span>
            </div>

            {tbQuery.isLoading ? (
              <p className="p-8 text-center text-xs text-[#8fa89e]">Loading trial balance...</p>
            ) : filteredTb.length === 0 ? (
              <p className="p-8 text-center text-xs text-[#8fa89e]">No accounts found in Trial Balance.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#041917] border-b border-[#164e48] text-[10px] uppercase tracking-wider text-[#8fa89e]">
                      <th className="py-3 px-4">Account Code</th>
                      <th className="py-3 px-4">Account Name</th>
                      <th className="py-3 px-4">Type</th>
                      <th className="py-3 px-4 text-right">Total Debit (Rs)</th>
                      <th className="py-3 px-4 text-right">Total Credit (Rs)</th>
                      <th className="py-3 px-4 text-right">Net Balance (Rs)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#0d3832]">
                    {filteredTb.map((item) => (
                      <tr key={item.account_id} className="hover:bg-[#0b302c]/70 transition">
                        <td className="py-2.5 px-4 font-mono font-bold text-teal-300">{item.account_code}</td>
                        <td className="py-2.5 px-4 font-medium text-white">{item.account_name}</td>
                        <td className="py-2.5 px-4 capitalize text-[#8fa89e]">{item.account_type.replace(/_/g, ' ')}</td>
                        <td className="py-2.5 px-4 text-right font-mono text-emerald-300">
                          {item.total_debit > 0 ? fmtAmt(item.total_debit) : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono text-cyan-300">
                          {item.total_credit > 0 ? fmtAmt(item.total_credit) : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono font-bold text-white">
                          {fmtAmt(item.net_balance)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-[#04231f] border-t-2 border-teal-500/50 font-bold font-mono">
                      <td colSpan={3} className="py-3 px-4 text-right text-teal-200 uppercase">
                        Total Proof:
                      </td>
                      <td className="py-3 px-4 text-right text-emerald-300">{fmtAmt(totalTbDebit)}</td>
                      <td className="py-3 px-4 text-right text-cyan-300">{fmtAmt(totalTbCredit)}</td>
                      <td className="py-3 px-4 text-right text-teal-300">
                        {tbBalanced ? 'BALANCED ✓' : fmtAmt(totalTbDebit - totalTbCredit)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        )}

        {/* REPORT 2: DAY BOOK AUDIT */}
        {activeReport === 'daybook' && (
          <div>
            <div className="panel-heading-bar">
              <div>
                <div className="text-[10px] uppercase tracking-wider font-bold text-teal-400">Daily Journal Audit</div>
                <h2 className="panel-title">Daily Journal Day Book ({dateFrom} to {dateTo})</h2>
              </div>
              <span className="badge-count">{filteredDaybook.length} Entries</span>
            </div>

            {daybookQuery.isLoading ? (
              <p className="p-8 text-center text-xs text-[#8fa89e]">Loading day book...</p>
            ) : filteredDaybook.length === 0 ? (
              <p className="p-8 text-center text-xs text-[#8fa89e]">No posted transactions in day book for this period.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#041917] border-b border-[#164e48] text-[10px] uppercase tracking-wider text-[#8fa89e]">
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4">Entry No</th>
                      <th className="py-3 px-4">Account Code &amp; Name</th>
                      <th className="py-3 px-4">Particulars</th>
                      <th className="py-3 px-4 text-right">Debit (Rs)</th>
                      <th className="py-3 px-4 text-right">Credit (Rs)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#0d3832]">
                    {filteredDaybook.map((row) => (
                      <tr key={row.id} className="hover:bg-[#0b302c]/70 transition">
                        <td className="py-2.5 px-4 font-mono text-[#cbd5e1] whitespace-nowrap">{row.date}</td>
                        <td className="py-2.5 px-4 font-mono font-bold text-teal-300 whitespace-nowrap">{row.entryNumber}</td>
                        <td className="py-2.5 px-4 text-white font-medium">{row.accountLabel}</td>
                        <td className="py-2.5 px-4 text-[#a7c4bc]">{row.particulars}</td>
                        <td className="py-2.5 px-4 text-right font-mono text-emerald-300">
                          {row.debit > 0 ? fmtAmt(row.debit) : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono text-rose-300">
                          {row.credit > 0 ? fmtAmt(row.credit) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-[#04231f] border-t-2 border-teal-500/50 font-bold font-mono">
                      <td colSpan={4} className="py-3 px-4 text-right text-teal-200 uppercase">
                        Day Book Totals:
                      </td>
                      <td className="py-3 px-4 text-right text-emerald-300">{fmtAmt(totalDaybookDebit)}</td>
                      <td className="py-3 px-4 text-right text-rose-300">{fmtAmt(totalDaybookCredit)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        )}

        {/* REPORT 3: PROFIT & LOSS */}
        {activeReport === 'pnl' && (
          <div>
            <div className="panel-heading-bar">
              <div>
                <div className="text-[10px] uppercase tracking-wider font-bold text-teal-400">Income Statement</div>
                <h2 className="panel-title">Profit &amp; Loss Statement ({dateFrom} to {dateTo})</h2>
              </div>
              <span className="badge-count flex items-center gap-1">
                <Scale className="w-3.5 h-3.5" /> Net: {fmtRs(netProfit)}
              </span>
            </div>

            {pnlQuery.isLoading ? (
              <p className="p-8 text-center text-xs text-[#8fa89e]">Loading profit &amp; loss statement...</p>
            ) : (
              <div className="p-6 max-w-3xl space-y-6">
                {/* Revenue */}
                <div className="bg-[#041917] border border-[#164e48] rounded-xl p-4 space-y-2">
                  <h3 className="text-xs font-bold text-emerald-400 uppercase tracking-wider border-b border-[#164e48] pb-2">
                    Operating Revenue &amp; Other Income
                  </h3>
                  {pnl.filter((i) => i.account_type === 'revenue' || i.account_type === 'other_income').length === 0 ? (
                    <p className="text-xs text-[#8fa89e] py-1">No revenue recorded for this period.</p>
                  ) : (
                    pnl
                      .filter((i) => i.account_type === 'revenue' || i.account_type === 'other_income')
                      .map((item, idx) => (
                        <div key={idx} className="flex justify-between text-xs py-1">
                          <span className="text-[#e2e8f0]">
                            <span className="font-mono text-teal-300 mr-2">{item.account_code}</span>
                            {item.account_name}
                          </span>
                          <span className="font-mono font-semibold text-white">{fmtRs(item.net_amount)}</span>
                        </div>
                      ))
                  )}
                  <div className="flex justify-between text-sm font-bold pt-2 border-t border-[#164e48] text-emerald-300">
                    <span>TOTAL REVENUE</span>
                    <span className="font-mono">{fmtRs(revenueTotal)}</span>
                  </div>
                </div>

                {/* COGS */}
                <div className="bg-[#041917] border border-[#164e48] rounded-xl p-4 space-y-2">
                  <h3 className="text-xs font-bold text-amber-400 uppercase tracking-wider border-b border-[#164e48] pb-2">
                    Cost of Goods Sold (COGS)
                  </h3>
                  {pnl.filter((i) => i.account_type === 'cost_of_goods_sold').length === 0 ? (
                    <p className="text-xs text-[#8fa89e] py-1">No COGS entries posted for this period.</p>
                  ) : (
                    pnl
                      .filter((i) => i.account_type === 'cost_of_goods_sold')
                      .map((item, idx) => (
                        <div key={idx} className="flex justify-between text-xs py-1">
                          <span className="text-[#e2e8f0]">
                            <span className="font-mono text-amber-300 mr-2">{item.account_code}</span>
                            {item.account_name}
                          </span>
                          <span className="font-mono font-semibold text-white">{fmtRs(item.net_amount)}</span>
                        </div>
                      ))
                  )}
                  <div className="flex justify-between text-sm font-bold pt-2 border-t border-[#164e48] text-amber-300">
                    <span>TOTAL COGS</span>
                    <span className="font-mono">{fmtRs(cogsTotal)}</span>
                  </div>
                </div>

                {/* Gross Profit */}
                <div className="p-4 bg-[#072924] rounded-xl border border-teal-500/40 flex justify-between items-center text-sm font-bold">
                  <span className="text-teal-200 uppercase tracking-wider">Gross Profit</span>
                  <span className="font-mono text-lg text-teal-300">{fmtRs(grossProfit)}</span>
                </div>

                {/* Operating Expenses */}
                <div className="bg-[#041917] border border-[#164e48] rounded-xl p-4 space-y-2">
                  <h3 className="text-xs font-bold text-rose-400 uppercase tracking-wider border-b border-[#164e48] pb-2">
                    Operating Expenses
                  </h3>
                  {pnl.filter((i) => i.account_type === 'expense').length === 0 ? (
                    <p className="text-xs text-[#8fa89e] py-1">No operating expenses recorded for this period.</p>
                  ) : (
                    pnl
                      .filter((i) => i.account_type === 'expense')
                      .map((item, idx) => (
                        <div key={idx} className="flex justify-between text-xs py-1">
                          <span className="text-[#e2e8f0]">
                            <span className="font-mono text-rose-300 mr-2">{item.account_code}</span>
                            {item.account_name}
                          </span>
                          <span className="font-mono font-semibold text-white">{fmtRs(item.net_amount)}</span>
                        </div>
                      ))
                  )}
                  <div className="flex justify-between text-sm font-bold pt-2 border-t border-[#164e48] text-rose-300">
                    <span>TOTAL EXPENSES</span>
                    <span className="font-mono">{fmtRs(expenseTotal)}</span>
                  </div>
                </div>

                {/* Net Operating Profit */}
                <div
                  className={`p-5 rounded-xl border flex justify-between items-center font-bold ${
                    netProfit >= 0
                      ? 'bg-emerald-900/40 border-emerald-500/50 text-emerald-200'
                      : 'bg-rose-900/40 border-rose-500/50 text-rose-200'
                  }`}
                >
                  <span className="text-sm uppercase tracking-wider">Net Operating Profit / (Loss)</span>
                  <span className="font-mono text-2xl">{fmtRs(netProfit)}</span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* REPORT 4: EXPENSE SUMMARY */}
        {activeReport === 'expense' && (
          <div>
            <div className="panel-heading-bar">
              <div>
                <div className="text-[10px] uppercase tracking-wider font-bold text-teal-400">Expenditure Analysis</div>
                <h2 className="panel-title">Expense Breakdown Summary ({dateFrom} to {dateTo})</h2>
              </div>
              <span className="badge-count">{fmtRs(totalExpenseSum)}</span>
            </div>

            {expensesQuery.isLoading ? (
              <p className="p-8 text-center text-xs text-[#8fa89e]">Loading expense breakdown...</p>
            ) : filteredExpenses.length === 0 ? (
              <p className="p-8 text-center text-xs text-[#8fa89e]">No expense records found for this period.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#041917] border-b border-[#164e48] text-[10px] uppercase tracking-wider text-[#8fa89e]">
                      <th className="py-3 px-4">Branch</th>
                      <th className="py-3 px-4">Account Code</th>
                      <th className="py-3 px-4">Expense Category</th>
                      <th className="py-3 px-4 text-right">Total Expense (Rs)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#0d3832]">
                    {filteredExpenses.map((exp, idx) => (
                      <tr key={idx} className="hover:bg-[#0b302c]/70 transition">
                        <td className="py-2.5 px-4 text-[#cbd5e1]">{exp.branch_name}</td>
                        <td className="py-2.5 px-4 font-mono font-bold text-rose-300">{exp.account_code}</td>
                        <td className="py-2.5 px-4 font-medium text-white">{exp.account_name}</td>
                        <td className="py-2.5 px-4 text-right font-mono font-bold text-white">
                          {fmtAmt(exp.total_expense)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-[#04231f] border-t-2 border-teal-500/50 font-bold font-mono">
                      <td colSpan={3} className="py-3 px-4 text-right text-teal-200 uppercase">
                        Total Expenditure:
                      </td>
                      <td className="py-3 px-4 text-right text-rose-300">{fmtAmt(totalExpenseSum)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── PRINTABLE A4 STATEMENT ─────────────────────────────────────────── */}
      <div id="financial-reports-printable" className="hidden print:block bg-white text-black p-6 font-sans text-xs">
        <div className="flex justify-between items-start border-b-2 border-black pb-3 mb-4">
          <div>
            <h1 className="text-xl font-black uppercase tracking-wider text-black">BABY BLOOM (PVT) LTD</h1>
            <p className="text-xs font-bold text-black">
              {activeReport === 'tb'
                ? 'Trial Balance Statement'
                : activeReport === 'daybook'
                ? 'Daily Journal Day Book Audit'
                : activeReport === 'pnl'
                ? 'Profit & Loss Statement'
                : 'Expense Breakdown Summary'}
            </p>
            <p className="text-[11px] text-black">Branch: {selectedBranchName}</p>
          </div>
          <div className="text-right text-[11px] text-black">
            <div>
              <strong>Period:</strong> {dateFrom} to {dateTo}
            </div>
            <div>
              <strong>Printed:</strong> {colomboNow().format('YYYY-MM-DD HH:mm')}
            </div>
          </div>
        </div>

        {activeReport === 'tb' && (
          <table className="w-full border-collapse border border-black text-[10px]">
            <thead>
              <tr className="border-b-2 border-black">
                <th className="p-1.5 text-left border-r border-black">Code</th>
                <th className="p-1.5 text-left border-r border-black">Account Name</th>
                <th className="p-1.5 text-left border-r border-black">Type</th>
                <th className="p-1.5 text-right border-r border-black">Debit</th>
                <th className="p-1.5 text-right border-r border-black">Credit</th>
                <th className="p-1.5 text-right">Net Balance</th>
              </tr>
            </thead>
            <tbody>
              {filteredTb.map((item) => (
                <tr key={`p-tb-${item.account_id}`} className="border-b border-black">
                  <td className="p-1.5 border-r border-black font-mono">{item.account_code}</td>
                  <td className="p-1.5 border-r border-black">{item.account_name}</td>
                  <td className="p-1.5 border-r border-black capitalize">{item.account_type}</td>
                  <td className="p-1.5 text-right border-r border-black font-mono">{fmtAmt(item.total_debit)}</td>
                  <td className="p-1.5 text-right border-r border-black font-mono">{fmtAmt(item.total_credit)}</td>
                  <td className="p-1.5 text-right font-mono">{fmtAmt(item.net_balance)}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-black font-bold">
                <td colSpan={3} className="p-1.5 text-right border-r border-black">TOTAL PROOF:</td>
                <td className="p-1.5 text-right border-r border-black font-mono">{fmtAmt(totalTbDebit)}</td>
                <td className="p-1.5 text-right border-r border-black font-mono">{fmtAmt(totalTbCredit)}</td>
                <td className="p-1.5 text-right font-mono">{tbBalanced ? 'BALANCED' : 'UNBALANCED'}</td>
              </tr>
            </tbody>
          </table>
        )}

        {activeReport === 'daybook' && (
          <table className="w-full border-collapse border border-black text-[10px]">
            <thead>
              <tr className="border-b-2 border-black">
                <th className="p-1.5 text-left border-r border-black">Date</th>
                <th className="p-1.5 text-left border-r border-black">Entry No</th>
                <th className="p-1.5 text-left border-r border-black">Account</th>
                <th className="p-1.5 text-left border-r border-black">Particulars</th>
                <th className="p-1.5 text-right border-r border-black">Debit</th>
                <th className="p-1.5 text-right">Credit</th>
              </tr>
            </thead>
            <tbody>
              {filteredDaybook.map((r) => (
                <tr key={`p-db-${r.id}`} className="border-b border-black">
                  <td className="p-1.5 border-r border-black font-mono">{r.date}</td>
                  <td className="p-1.5 border-r border-black font-mono">{r.entryNumber}</td>
                  <td className="p-1.5 border-r border-black">{r.accountLabel}</td>
                  <td className="p-1.5 border-r border-black">{r.particulars}</td>
                  <td className="p-1.5 text-right border-r border-black font-mono">{fmtAmt(r.debit)}</td>
                  <td className="p-1.5 text-right font-mono">{fmtAmt(r.credit)}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-black font-bold">
                <td colSpan={4} className="p-1.5 text-right border-r border-black">TOTALS:</td>
                <td className="p-1.5 text-right border-r border-black font-mono">{fmtAmt(totalDaybookDebit)}</td>
                <td className="p-1.5 text-right font-mono">{fmtAmt(totalDaybookCredit)}</td>
              </tr>
            </tbody>
          </table>
        )}

        {activeReport === 'pnl' && (
          <table className="w-full border-collapse border border-black text-[11px]">
            <thead>
              <tr className="border-b-2 border-black">
                <th className="p-1.5 text-left border-r border-black">Category</th>
                <th className="p-1.5 text-left border-r border-black">Account</th>
                <th className="p-1.5 text-right">Amount (Rs)</th>
              </tr>
            </thead>
            <tbody>
              {pnl.map((i, idx) => (
                <tr key={`p-pnl-${idx}`} className="border-b border-black">
                  <td className="p-1.5 border-r border-black uppercase">{i.account_type.replace(/_/g, ' ')}</td>
                  <td className="p-1.5 border-r border-black">{i.account_code} - {i.account_name}</td>
                  <td className="p-1.5 text-right font-mono">{fmtAmt(i.net_amount)}</td>
                </tr>
              ))}
              <tr className="border-b border-black font-bold">
                <td colSpan={2} className="p-1.5 text-right border-r border-black">Total Revenue:</td>
                <td className="p-1.5 text-right font-mono">{fmtAmt(revenueTotal)}</td>
              </tr>
              <tr className="border-b border-black font-bold">
                <td colSpan={2} className="p-1.5 text-right border-r border-black">Total COGS:</td>
                <td className="p-1.5 text-right font-mono">{fmtAmt(cogsTotal)}</td>
              </tr>
              <tr className="border-b border-black font-bold">
                <td colSpan={2} className="p-1.5 text-right border-r border-black">Gross Profit:</td>
                <td className="p-1.5 text-right font-mono">{fmtAmt(grossProfit)}</td>
              </tr>
              <tr className="border-b border-black font-bold">
                <td colSpan={2} className="p-1.5 text-right border-r border-black">Total Expenses:</td>
                <td className="p-1.5 text-right font-mono">{fmtAmt(expenseTotal)}</td>
              </tr>
              <tr className="border-t-2 border-black font-black">
                <td colSpan={2} className="p-1.5 text-right border-r border-black">NET PROFIT / (LOSS):</td>
                <td className="p-1.5 text-right font-mono">{fmtAmt(netProfit)}</td>
              </tr>
            </tbody>
          </table>
        )}

        {activeReport === 'expense' && (
          <table className="w-full border-collapse border border-black text-[10px]">
            <thead>
              <tr className="border-b-2 border-black">
                <th className="p-1.5 text-left border-r border-black">Branch</th>
                <th className="p-1.5 text-left border-r border-black">Account Code</th>
                <th className="p-1.5 text-left border-r border-black">Expense Category</th>
                <th className="p-1.5 text-right">Total Expense (Rs)</th>
              </tr>
            </thead>
            <tbody>
              {filteredExpenses.map((e, idx) => (
                <tr key={`p-exp-${idx}`} className="border-b border-black">
                  <td className="p-1.5 border-r border-black">{e.branch_name}</td>
                  <td className="p-1.5 border-r border-black font-mono">{e.account_code}</td>
                  <td className="p-1.5 border-r border-black">{e.account_name}</td>
                  <td className="p-1.5 text-right font-mono">{fmtAmt(e.total_expense)}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-black font-bold">
                <td colSpan={3} className="p-1.5 text-right border-r border-black">TOTAL EXPENDITURE:</td>
                <td className="p-1.5 text-right font-mono">{fmtAmt(totalExpenseSum)}</td>
              </tr>
            </tbody>
          </table>
        )}

        <div className="grid grid-cols-3 gap-8 pt-12 text-center text-[11px]">
          <div className="border-t border-black pt-1">Prepared By (Accounts)</div>
          <div className="border-t border-black pt-1">Verified By (Finance Officer)</div>
          <div className="border-t border-black pt-1">Approved By (Director)</div>
        </div>
      </div>
    </div>
  )
}
