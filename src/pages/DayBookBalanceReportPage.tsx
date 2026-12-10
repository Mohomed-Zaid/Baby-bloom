import React, { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import {
  BookOpen,
  Calendar,
  Download,
  Printer,
  RefreshCw,
  Search,
  Wallet,
  Landmark,
  CreditCard,
  Receipt,
  Building2,
  X,
  CheckCircle2,
  Percent,
  FileText,
} from 'lucide-react'
import dayjs from 'dayjs'
import { listInvoices, getStoredInvoices } from '../services/sales'
import { fetchBranchesLookup } from '../services/orderService'
import { fetchStaffLookup } from '../services/auditService'
import { requireSupabase } from '../services/client'
import { isBackendOffline } from '../lib/supabase'
import { BUSINESS_TIMEZONE, colomboNow } from '../lib/dates'
import type { InvoicePaymentRow } from '../types/sales'

type ModeFilter = 'all' | 'cash' | 'card' | 'cheque' | 'bank' | 'credit'

interface DayBookInvoiceRow {
  id: string
  date: string
  customer: string
  invoice: string
  totalBill: number
  cash: number
  card: number
  cheque: number
  bank: number
  discount: number
  received: number
  credit: number
  time: string
  salesPerson: string
  user: string
  branchName: string
  status: string
}

const fmtAmount = (val: number) =>
  Number(val || 0).toLocaleString('en-LK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })

const fmtCurrency = (val: number) => `Rs. ${fmtAmount(val)}`

export const DayBookBalanceReportPage: React.FC = () => {
  const todayStr = colomboNow().format('YYYY-MM-DD')
  const [dateFrom, setDateFrom] = useState(todayStr)
  const [dateTo, setDateTo] = useState(todayStr)
  const [branchFilter, setBranchFilter] = useState<string>('all')
  const [modeFilter, setModeFilter] = useState<ModeFilter>('all')
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedRow, setSelectedRow] = useState<DayBookInvoiceRow | null>(null)

  const { data: branches = [] } = useQuery({
    queryKey: ['daybook-branches'],
    queryFn: fetchBranchesLookup,
  })

  const { data: staffList = [] } = useQuery({
    queryKey: ['daybook-staff-lookup'],
    queryFn: fetchStaffLookup,
  })

  const staffNameMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const s of staffList) {
      map.set(s.value, s.label)
    }
    return map
  }, [staffList])

  const selectedBranchName = useMemo(() => {
    if (branchFilter === 'all') return 'All Branches (Consolidated)'
    const found = (branches as Array<{ id: string; name: string }>).find((b) => b.id === branchFilter)
    return found?.name || branchFilter
  }, [branchFilter, branches])

  const reportQuery = useQuery({
    queryKey: ['day-book-balance-report', dateFrom, dateTo, branchFilter, staffList.length],
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: async (): Promise<DayBookInvoiceRow[]> => {
      const invoicesRes = await listInvoices({
        page: 1,
        pageSize: 500,
        dateFrom,
        dateTo,
        branchId: branchFilter !== 'all' ? branchFilter : undefined,
      }).catch(() => ({ rows: [], count: 0 }))

      const activeInvoices = (invoicesRes.rows || []).filter(
        (inv) => inv.status !== 'cancelled' && inv.status !== 'draft' && inv.status !== 'held'
      )

      // Collect payments per invoice from both localStorage and Supabase invoice_payment_history
      const paymentMap = new Map<string, InvoicePaymentRow[]>()

      for (const stored of getStoredInvoices()) {
        if (stored.payments?.length) {
          paymentMap.set(stored.header.id, stored.payments)
        }
      }

      const invoiceIds = activeInvoices.map((i) => i.id).filter(Boolean)
      if (!isBackendOffline() && invoiceIds.length > 0) {
        try {
          const { data: remotePayments, error } = await requireSupabase()
            .from('invoice_payment_history')
            .select('*')
            .in('invoice_id', invoiceIds)
          if (!error && remotePayments) {
            for (const pm of remotePayments as unknown as InvoicePaymentRow[]) {
              if (!pm.invoice_id || pm.status === 'cancelled' || pm.status === 'reversed') continue
              const existing = paymentMap.get(pm.invoice_id) ?? []
              if (!existing.some((x) => x.id === pm.id)) {
                paymentMap.set(pm.invoice_id, [...existing, pm])
              }
            }
          }
        } catch (err) {
          console.error('Failed to fetch invoice payments for Day Book:', err)
        }
      }

      const rows: DayBookInvoiceRow[] = activeInvoices.map((inv) => {
        const payments = paymentMap.get(inv.id) ?? []
        let cash = 0
        let card = 0
        let cheque = 0
        let bank = 0

        if (payments.length > 0) {
          for (const pm of payments) {
            const amt = Number(pm.amount || 0)
            if (pm.payment_method === 'cash') cash += amt
            else if (pm.payment_method === 'card') card += amt
            else if (pm.payment_method === 'cheque') cheque += amt
            else if (pm.payment_method === 'bank_transfer') bank += amt
          }
        } else {
          const paidAmt = Number(inv.paid_amount ?? 0)
          const invType = String(inv.invoice_type || '').toLowerCase()
          if (paidAmt > 0) {
            if (invType.includes('card')) card = paidAmt
            else if (invType.includes('cheque')) cheque = paidAmt
            else if (invType.includes('bank')) bank = paidAmt
            else cash = paidAmt
          }
        }

        const totalBill = Number(inv.grand_total || 0)
        const discount = Number(inv.item_discount_total || 0) + Number(inv.bill_discount_amount || 0)
        const paymentSum = cash + card + cheque + bank
        const received = paymentSum > 0 ? paymentSum : Number(inv.paid_amount ?? 0)
        const credit = Number(inv.balance_amount ?? Math.max(0, totalBill - received))

        const timestamp = inv.posted_at || inv.created_at
        let timeStr = '—'
        if (timestamp) {
          const trimmedTs = timestamp.trim()
          const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(trimmedTs)
          const parsed = hasZone
            ? dayjs(trimmedTs).tz(BUSINESS_TIMEZONE)
            : dayjs.utc(trimmedTs).tz(BUSINESS_TIMEZONE)
          if (parsed.isValid()) {
            timeStr = parsed.format('h:mm A')
          }
        }

        const salesPerson =
          (inv.rep_id && staffNameMap.get(inv.rep_id)) ||
          'Baby Bloom (Default)'

        return {
          id: inv.id,
          date: (inv.invoice_date || dateFrom).slice(0, 10),
          customer: inv.customer_name || 'Walk-In Cash Customer',
          invoice: inv.invoice_number,
          totalBill,
          cash,
          card,
          cheque,
          bank,
          discount,
          received,
          credit,
          time: timeStr,
          salesPerson,
          user: inv.created_user || 'babybloom',
          branchName: inv.branch_name || 'Main Flagship Store - Colombo 03',
          status: inv.status,
        }
      })

      rows.sort((a, b) => a.date.localeCompare(b.date) || a.invoice.localeCompare(b.invoice))
      return rows
    },
  })

  const allRows = reportQuery.data ?? []

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase()
    return allRows.filter((row) => {
      if (modeFilter === 'cash' && row.cash <= 0) return false
      if (modeFilter === 'card' && row.card <= 0) return false
      if (modeFilter === 'cheque' && row.cheque <= 0) return false
      if (modeFilter === 'bank' && row.bank <= 0) return false
      if (modeFilter === 'credit' && row.credit <= 0) return false
      if (q) {
        const hay = `${row.date} ${row.customer} ${row.invoice} ${row.salesPerson} ${row.user} ${row.branchName}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [allRows, modeFilter, searchTerm])

  const totals = useMemo(() => {
    return filteredRows.reduce(
      (acc, r) => ({
        totalBill: acc.totalBill + r.totalBill,
        cash: acc.cash + r.cash,
        card: acc.card + r.card,
        cheque: acc.cheque + r.cheque,
        bank: acc.bank + r.bank,
        discount: acc.discount + r.discount,
        received: acc.received + r.received,
        credit: acc.credit + r.credit,
      }),
      { totalBill: 0, cash: 0, card: 0, cheque: 0, bank: 0, discount: 0, received: 0, credit: 0 }
    )
  }, [filteredRows])

  const applyPreset = (preset: 'today' | 'yesterday' | 'week' | 'month') => {
    const now = colomboNow()
    if (preset === 'today') {
      const d = now.format('YYYY-MM-DD')
      setDateFrom(d)
      setDateTo(d)
    } else if (preset === 'yesterday') {
      const d = now.subtract(1, 'day').format('YYYY-MM-DD')
      setDateFrom(d)
      setDateTo(d)
    } else if (preset === 'week') {
      setDateFrom(now.subtract(6, 'day').format('YYYY-MM-DD'))
      setDateTo(now.format('YYYY-MM-DD'))
    } else {
      setDateFrom(now.startOf('month').format('YYYY-MM-DD'))
      setDateTo(now.format('YYYY-MM-DD'))
    }
  }

  const handleExportCsv = () => {
    const headers = [
      'Date',
      'Customer',
      'Invoice',
      'Total Bill',
      'Cash',
      'Card',
      'Cheque',
      'Bank',
      'Discount',
      'Recieved',
      'Credit',
      'Time',
      'Sales person',
      'User',
    ]
    const csvRows = [
      headers.join(','),
      ...filteredRows.map((r) =>
        [
          r.date,
          `"${r.customer.replace(/"/g, '""')}"`,
          `"${r.invoice}"`,
          r.totalBill.toFixed(2),
          r.cash.toFixed(2),
          r.card.toFixed(2),
          r.cheque.toFixed(2),
          r.bank.toFixed(2),
          r.discount.toFixed(2),
          r.received.toFixed(2),
          r.credit.toFixed(2),
          `"${r.time}"`,
          `"${r.salesPerson.replace(/"/g, '""')}"`,
          `"${r.user.replace(/"/g, '""')}"`,
        ].join(',')
      ),
      [
        'TOTAL',
        '""',
        `"${filteredRows.length} Bills"`,
        totals.totalBill.toFixed(2),
        totals.cash.toFixed(2),
        totals.card.toFixed(2),
        totals.cheque.toFixed(2),
        totals.bank.toFixed(2),
        totals.discount.toFixed(2),
        totals.received.toFixed(2),
        totals.credit.toFixed(2),
        '""',
        '""',
        '""',
      ].join(','),
    ]
    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `day-book-balance_${dateFrom}_to_${dateTo}.csv`
    a.click()
    URL.revokeObjectURL(url)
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
            <span aria-current="page">Day Book Balance Report</span>
          </nav>
          <h1 className="flex items-center gap-2.5">
            <BookOpen className="w-7 h-7 text-teal-400" />
            Day Book Balance Report
          </h1>
          <p>
            Invoice-wise daily collection breakdown across Cash, Card, Cheque, Bank, Discount, Received &amp; Credit.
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
            Print Report
          </button>
        </div>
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
            Showing <strong className="text-white">{filteredRows.length}</strong> invoices · {dateFrom} to {dateTo}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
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
            <label className="block text-[10px] uppercase font-bold text-[#8fa89e] mb-1">Payment Mode</label>
            <select
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value as ModeFilter)}
              className="w-full bg-[#041917] border border-[#164e48] rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-teal-400"
            >
              <option value="all">All Modes</option>
              <option value="cash">Cash</option>
              <option value="card">Card</option>
              <option value="cheque">Cheque</option>
              <option value="bank">Bank</option>
              <option value="credit">Credit</option>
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
                placeholder="Customer, invoice, user..."
                className="w-full bg-[#041917] border border-[#164e48] rounded-lg pl-8 pr-2.5 py-2 text-xs text-white placeholder-[#5c7e75] focus:outline-none focus:border-teal-400"
              />
            </div>
          </div>
        </div>
      </div>

      {/* ── Summary KPI Cards ──────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5 no-print">
        <div className="content-panel p-3 border-t-2 border-t-teal-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Total Bill</span>
            <FileText className="w-3.5 h-3.5 text-teal-400" />
          </div>
          <div className="text-sm font-black text-white mt-1.5 font-mono">{fmtCurrency(totals.totalBill)}</div>
        </div>

        <div className="content-panel p-3 border-t-2 border-t-emerald-500">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Cash</span>
            <Wallet className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="text-sm font-black text-emerald-400 mt-1.5 font-mono">{fmtCurrency(totals.cash)}</div>
        </div>

        <div className="content-panel p-3 border-t-2 border-t-cyan-500">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Card</span>
            <CreditCard className="w-3.5 h-3.5 text-cyan-400" />
          </div>
          <div className="text-sm font-black text-cyan-300 mt-1.5 font-mono">{fmtCurrency(totals.card)}</div>
        </div>

        <div className="content-panel p-3 border-t-2 border-t-amber-500">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Cheque</span>
            <Receipt className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <div className="text-sm font-black text-amber-300 mt-1.5 font-mono">{fmtCurrency(totals.cheque)}</div>
        </div>

        <div className="content-panel p-3 border-t-2 border-t-sky-500">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Bank</span>
            <Landmark className="w-3.5 h-3.5 text-sky-400" />
          </div>
          <div className="text-sm font-black text-sky-300 mt-1.5 font-mono">{fmtCurrency(totals.bank)}</div>
        </div>

        <div className="content-panel p-3 border-t-2 border-t-slate-400">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Discount</span>
            <Percent className="w-3.5 h-3.5 text-slate-300" />
          </div>
          <div className="text-sm font-black text-slate-200 mt-1.5 font-mono">{fmtCurrency(totals.discount)}</div>
        </div>

        <div className="content-panel p-3 border-t-2 border-t-emerald-400 bg-[#052520]">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-emerald-200">
            <span>Recieved</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="text-sm font-black text-emerald-300 mt-1.5 font-mono">{fmtCurrency(totals.received)}</div>
        </div>

        <div className="content-panel p-3 border-t-2 border-t-rose-500">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[#8fa89e]">
            <span>Credit</span>
            <Building2 className="w-3.5 h-3.5 text-rose-400" />
          </div>
          <div className="text-sm font-black text-rose-400 mt-1.5 font-mono">{fmtCurrency(totals.credit)}</div>
        </div>
      </div>

      {/* ── Main Day Book Balance Table ────────────────────────────────────── */}
      <div className="content-panel overflow-hidden no-print">
        <div className="panel-heading-bar">
          <div>
            <div className="text-[10px] uppercase tracking-wider font-bold text-teal-400">
              Daily Sales &amp; Collection Register
            </div>
            <h2 className="panel-title">Day Book Balance ({selectedBranchName})</h2>
          </div>
          <span className="badge-count">{filteredRows.length} Invoices</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-[#041917] border-b border-[#164e48] text-[10px] uppercase tracking-wider text-[#8fa89e] whitespace-nowrap">
                <th className="py-3 px-3">Date</th>
                <th className="py-3 px-3">Customer</th>
                <th className="py-3 px-3">Invoice</th>
                <th className="py-3 px-3 text-right">Total Bill</th>
                <th className="py-3 px-3 text-right">Cash</th>
                <th className="py-3 px-3 text-right">Card</th>
                <th className="py-3 px-3 text-right">Cheque</th>
                <th className="py-3 px-3 text-right">Bank</th>
                <th className="py-3 px-3 text-right">Discount</th>
                <th className="py-3 px-3 text-right">Recieved</th>
                <th className="py-3 px-3 text-right">Credit</th>
                <th className="py-3 px-3">Time</th>
                <th className="py-3 px-3">Sales person</th>
                <th className="py-3 px-3">User</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#0d3832]">
              {reportQuery.isLoading ? (
                <tr>
                  <td colSpan={14} className="py-10 text-center text-[#8fa89e]">
                    Loading Day Book Balance entries...
                  </td>
                </tr>
              ) : filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={14} className="py-10 text-center text-[#8fa89e]">
                    No invoices found for the selected period and filters.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => setSelectedRow(row)}
                    className="hover:bg-[#0b302c]/70 transition cursor-pointer whitespace-nowrap"
                  >
                    <td className="py-2.5 px-3 font-mono text-[#cbd5e1]">{row.date}</td>
                    <td className="py-2.5 px-3 font-medium text-white max-w-[180px] truncate">{row.customer}</td>
                    <td className="py-2.5 px-3 font-mono font-bold text-teal-300">{row.invoice}</td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-white">
                      {fmtAmount(row.totalBill)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-emerald-400">
                      {row.cash > 0 ? fmtAmount(row.cash) : '0.00'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-cyan-300">
                      {row.card > 0 ? fmtAmount(row.card) : '0.00'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-amber-300">
                      {row.cheque > 0 ? fmtAmount(row.cheque) : '0.00'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-sky-300">
                      {row.bank > 0 ? fmtAmount(row.bank) : '0.00'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-300">
                      {row.discount > 0 ? fmtAmount(row.discount) : '0.00'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-300">
                      {fmtAmount(row.received)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-rose-400">
                      {row.credit > 0 ? fmtAmount(row.credit) : '0.00'}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[#a7c4bc]">{row.time}</td>
                    <td className="py-2.5 px-3 text-[#e2e8f0]">{row.salesPerson}</td>
                    <td className="py-2.5 px-3 text-teal-200">{row.user}</td>
                  </tr>
                ))
              )}

              {filteredRows.length > 0 && (
                <tr className="bg-[#04231f] border-t-2 border-teal-500/50 font-bold whitespace-nowrap">
                  <td colSpan={3} className="py-3 px-3 text-right uppercase tracking-wider text-teal-200">
                    Totals ({filteredRows.length} Bills):
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-white">{fmtAmount(totals.totalBill)}</td>
                  <td className="py-3 px-3 text-right font-mono text-emerald-300">{fmtAmount(totals.cash)}</td>
                  <td className="py-3 px-3 text-right font-mono text-cyan-300">{fmtAmount(totals.card)}</td>
                  <td className="py-3 px-3 text-right font-mono text-amber-300">{fmtAmount(totals.cheque)}</td>
                  <td className="py-3 px-3 text-right font-mono text-sky-300">{fmtAmount(totals.bank)}</td>
                  <td className="py-3 px-3 text-right font-mono text-slate-200">{fmtAmount(totals.discount)}</td>
                  <td className="py-3 px-3 text-right font-mono text-emerald-300">{fmtAmount(totals.received)}</td>
                  <td className="py-3 px-3 text-right font-mono text-rose-300">{fmtAmount(totals.credit)}</td>
                  <td colSpan={3} />
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Printable A4 Day Book Balance Report ────────────────────────────── */}
      <div
        id="day-book-balance-report-printable"
        className="hidden print:block bg-white text-black p-4 font-sans text-xs"
      >
        <div className="flex justify-between items-start border-b-2 border-black pb-2 mb-3">
          <div>
            <h1 className="text-lg font-black uppercase tracking-wider text-black">BABY BLOOM (PVT) LTD</h1>
            <p className="text-xs font-bold text-black">Day Book Balance Report</p>
            <p className="text-[10px] text-black">Branch: {selectedBranchName}</p>
          </div>
          <div className="text-right text-[10px] text-black">
            <div>
              <strong>Period:</strong> {dateFrom} to {dateTo}
            </div>
            <div>
              <strong>Printed:</strong> {colomboNow().format('YYYY-MM-DD HH:mm')}
            </div>
            <div>
              <strong>Invoices:</strong> {filteredRows.length}
            </div>
          </div>
        </div>

        <table className="w-full border-collapse border border-black text-[9px]">
          <thead>
            <tr className="border-b-2 border-black">
              <th className="p-1 text-left border-r border-black">Date</th>
              <th className="p-1 text-left border-r border-black">Customer</th>
              <th className="p-1 text-left border-r border-black">Invoice</th>
              <th className="p-1 text-right border-r border-black">Total Bill</th>
              <th className="p-1 text-right border-r border-black">Cash</th>
              <th className="p-1 text-right border-r border-black">Card</th>
              <th className="p-1 text-right border-r border-black">Cheque</th>
              <th className="p-1 text-right border-r border-black">Bank</th>
              <th className="p-1 text-right border-r border-black">Discount</th>
              <th className="p-1 text-right border-r border-black">Recieved</th>
              <th className="p-1 text-right border-r border-black">Credit</th>
              <th className="p-1 text-left border-r border-black">Time</th>
              <th className="p-1 text-left border-r border-black">Sales person</th>
              <th className="p-1 text-left">User</th>
            </tr>
          </thead>
          <tbody>
            {filteredRows.map((row) => (
              <tr key={`print-${row.id}`} className="border-b border-black">
                <td className="p-1 border-r border-black font-mono whitespace-nowrap">{row.date}</td>
                <td className="p-1 border-r border-black">{row.customer}</td>
                <td className="p-1 border-r border-black font-mono whitespace-nowrap">{row.invoice}</td>
                <td className="p-1 text-right border-r border-black font-mono">{fmtAmount(row.totalBill)}</td>
                <td className="p-1 text-right border-r border-black font-mono">{fmtAmount(row.cash)}</td>
                <td className="p-1 text-right border-r border-black font-mono">{fmtAmount(row.card)}</td>
                <td className="p-1 text-right border-r border-black font-mono">{fmtAmount(row.cheque)}</td>
                <td className="p-1 text-right border-r border-black font-mono">{fmtAmount(row.bank)}</td>
                <td className="p-1 text-right border-r border-black font-mono">{fmtAmount(row.discount)}</td>
                <td className="p-1 text-right border-r border-black font-mono font-bold">{fmtAmount(row.received)}</td>
                <td className="p-1 text-right border-r border-black font-mono">{fmtAmount(row.credit)}</td>
                <td className="p-1 border-r border-black font-mono whitespace-nowrap">{row.time}</td>
                <td className="p-1 border-r border-black">{row.salesPerson}</td>
                <td className="p-1">{row.user}</td>
              </tr>
            ))}
            <tr className="border-t-2 border-black font-bold">
              <td colSpan={3} className="p-1 text-right border-r border-black uppercase">
                Totals:
              </td>
              <td className="p-1 text-right border-r border-black font-mono">{fmtAmount(totals.totalBill)}</td>
              <td className="p-1 text-right border-r border-black font-mono">{fmtAmount(totals.cash)}</td>
              <td className="p-1 text-right border-r border-black font-mono">{fmtAmount(totals.card)}</td>
              <td className="p-1 text-right border-r border-black font-mono">{fmtAmount(totals.cheque)}</td>
              <td className="p-1 text-right border-r border-black font-mono">{fmtAmount(totals.bank)}</td>
              <td className="p-1 text-right border-r border-black font-mono">{fmtAmount(totals.discount)}</td>
              <td className="p-1 text-right border-r border-black font-mono">{fmtAmount(totals.received)}</td>
              <td className="p-1 text-right border-r border-black font-mono">{fmtAmount(totals.credit)}</td>
              <td colSpan={3} />
            </tr>
          </tbody>
        </table>

        <div className="grid grid-cols-3 gap-8 pt-10 text-center text-[10px]">
          <div className="border-t border-black pt-1">Prepared By (Cashier)</div>
          <div className="border-t border-black pt-1">Verified By (Supervisor)</div>
          <div className="border-t border-black pt-1">Approved By (Manager)</div>
        </div>
      </div>

      {/* ── Invoice Breakdown Modal ────────────────────────────────────────── */}
      {selectedRow && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 no-print print:hidden">
          <div className="bg-[#06211e] border border-[#164e48] rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-[#041917] border-b border-[#164e48] flex items-center justify-between">
              <div>
                <div className="text-[10px] uppercase tracking-wider font-bold text-teal-400">Day Book Bill Detail</div>
                <h3 className="text-sm font-bold text-white font-mono">{selectedRow.invoice}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRow(null)}
                className="p-1 rounded-lg text-[#8fa89e] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="bg-[#041917] border border-[#164e48] rounded-lg p-3 space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-[#8fa89e]">Date &amp; Time:</span>
                  <span className="font-mono text-white">{selectedRow.date} · {selectedRow.time}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8fa89e]">Customer:</span>
                  <span className="text-white font-semibold">{selectedRow.customer}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8fa89e]">Sales person:</span>
                  <span className="text-teal-200">{selectedRow.salesPerson}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8fa89e]">User:</span>
                  <span className="text-white">{selectedRow.user}</span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="bg-[#041917] border border-[#164e48] rounded-lg p-2.5 flex justify-between">
                  <span className="text-[#8fa89e]">Total Bill</span>
                  <span className="font-mono font-bold text-white">{fmtCurrency(selectedRow.totalBill)}</span>
                </div>
                <div className="bg-[#041917] border border-[#164e48] rounded-lg p-2.5 flex justify-between">
                  <span className="text-[#8fa89e]">Discount</span>
                  <span className="font-mono font-bold text-slate-200">{fmtCurrency(selectedRow.discount)}</span>
                </div>
                <div className="bg-[#041917] border border-[#164e48] rounded-lg p-2.5 flex justify-between">
                  <span className="text-[#8fa89e]">Cash</span>
                  <span className="font-mono font-bold text-emerald-400">{fmtCurrency(selectedRow.cash)}</span>
                </div>
                <div className="bg-[#041917] border border-[#164e48] rounded-lg p-2.5 flex justify-between">
                  <span className="text-[#8fa89e]">Card</span>
                  <span className="font-mono font-bold text-cyan-300">{fmtCurrency(selectedRow.card)}</span>
                </div>
                <div className="bg-[#041917] border border-[#164e48] rounded-lg p-2.5 flex justify-between">
                  <span className="text-[#8fa89e]">Cheque</span>
                  <span className="font-mono font-bold text-amber-300">{fmtCurrency(selectedRow.cheque)}</span>
                </div>
                <div className="bg-[#041917] border border-[#164e48] rounded-lg p-2.5 flex justify-between">
                  <span className="text-[#8fa89e]">Bank</span>
                  <span className="font-mono font-bold text-sky-300">{fmtCurrency(selectedRow.bank)}</span>
                </div>
                <div className="bg-[#052520] border border-emerald-500/40 rounded-lg p-2.5 flex justify-between">
                  <span className="text-emerald-200 font-semibold">Recieved</span>
                  <span className="font-mono font-bold text-emerald-300">{fmtCurrency(selectedRow.received)}</span>
                </div>
                <div className="bg-[#041917] border border-[#164e48] rounded-lg p-2.5 flex justify-between">
                  <span className="text-[#8fa89e]">Credit</span>
                  <span className="font-mono font-bold text-rose-400">{fmtCurrency(selectedRow.credit)}</span>
                </div>
              </div>
            </div>
            <div className="px-5 py-3 bg-[#041917] border-t border-[#164e48] flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedRow(null)}
                className="px-4 py-1.5 rounded-lg bg-[#0d3b35] hover:bg-[#164e48] text-white text-xs font-semibold cursor-pointer"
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
