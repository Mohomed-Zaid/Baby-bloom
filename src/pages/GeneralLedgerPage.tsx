import React, { useState, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import {
  BookOpenCheck,
  Search,
  RefreshCw,
  FileSpreadsheet,
  Printer,
  Calendar,
  Layers,
  DollarSign,
  ArrowUpRight,
  ArrowDownLeft,
  ArrowRightLeft,
  Scale,
  Eye,
  X,
  FileText,
  Building2,
  Wallet,
  Coins,
  Receipt,
  Banknote,
  Sparkles,
} from 'lucide-react'
import { listLookup } from '../services/masterData'
import {
  fetchGeneralLedgerReport,
  fetchAccountsForLedger,
  fetchLedgerSummaryByAccount,
  exportLedgerToCsv,
  type GeneralLedgerLine,
} from '../services/generalLedger'

const formatCurrency = (val: number) => {
  return new Intl.NumberFormat('en-LK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val || 0)
}

export const GeneralLedgerPage: React.FC = () => {
  // ── Filters State ──────────────────────────────────────────────────────────
  const now = new Date()
  const firstDayOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10)
  const todayStr = now.toISOString().slice(0, 10)

  const [datePreset, setDatePreset] = useState<'today' | 'month' | 'quarter' | 'year' | 'custom'>('month')
  const [dateFrom, setDateFrom] = useState<string>(firstDayOfMonth)
  const [dateTo, setDateTo] = useState<string>(todayStr)
  const [selectedAccountId, setSelectedAccountId] = useState<string>('all')
  const [selectedBranchId, setSelectedBranchId] = useState<string>('all')
  const [selectedEntryType, setSelectedEntryType] = useState<string>('all')
  const [search, setSearch] = useState('')
  const [activeTab, setActiveTab] = useState<'ledger' | 'accounts'>('ledger')

  // Pagination for transaction table
  const [page, setPage] = useState(1)
  const pageSize = 20

  // Modal inspection & printing
  const [inspectLine, setInspectLine] = useState<GeneralLedgerLine | null>(null)
  const [voucherToPrint, setVoucherToPrint] = useState<GeneralLedgerLine | null>(null)

  // ── Preset Date Handlers ───────────────────────────────────────────────────
  const applyPreset = (preset: 'today' | 'month' | 'quarter' | 'year') => {
    setDatePreset(preset)
    const current = new Date()
    if (preset === 'today') {
      const d = current.toISOString().slice(0, 10)
      setDateFrom(d)
      setDateTo(d)
    } else if (preset === 'month') {
      const f = new Date(current.getFullYear(), current.getMonth(), 1).toISOString().slice(0, 10)
      const t = current.toISOString().slice(0, 10)
      setDateFrom(f)
      setDateTo(t)
    } else if (preset === 'quarter') {
      const qMonth = Math.floor(current.getMonth() / 3) * 3
      const f = new Date(current.getFullYear(), qMonth, 1).toISOString().slice(0, 10)
      const t = current.toISOString().slice(0, 10)
      setDateFrom(f)
      setDateTo(t)
    } else if (preset === 'year') {
      const f = new Date(current.getFullYear(), 0, 1).toISOString().slice(0, 10)
      const t = current.toISOString().slice(0, 10)
      setDateFrom(f)
      setDateTo(t)
    }
  }

  // ── Queries ────────────────────────────────────────────────────────────────
  const { data: accounts = [] } = useQuery({
    queryKey: ['gl-accounts-lookup'],
    queryFn: fetchAccountsForLedger,
  })

  const { data: branches = [] } = useQuery({
    queryKey: ['lookup', 'branches'],
    queryFn: async () => (await listLookup('branches', 'name')) || [],
  })

  const {
    data: glReport,
    isLoading: loadingReport,
    refetch: refetchReport,
    isFetching: fetchingReport,
  } = useQuery({
    queryKey: [
      'general-ledger-report',
      selectedAccountId,
      selectedBranchId,
      dateFrom,
      dateTo,
      selectedEntryType,
      search,
    ],
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: () =>
      fetchGeneralLedgerReport({
        accountId: selectedAccountId,
        branchId: selectedBranchId,
        dateFrom,
        dateTo,
        entryType: selectedEntryType,
        search,
      }),
  })

  const { data: accountSummaries = [], isLoading: loadingSummaries } = useQuery({
    queryKey: ['general-ledger-summaries', dateFrom, dateTo, selectedBranchId],
    queryFn: () => fetchLedgerSummaryByAccount(dateFrom, dateTo),
    enabled: activeTab === 'accounts',
  })

  // ── Pagination Calculation ─────────────────────────────────────────────────
  const lines = glReport?.lines || []
  const totalLines = lines.length
  const totalPages = Math.ceil(totalLines / pageSize) || 1
  const paginatedLines = useMemo(() => {
    const start = (page - 1) * pageSize
    return lines.slice(start, start + pageSize)
  }, [lines, page, pageSize])

  // Reset page on search/filter changes
  React.useEffect(() => {
    void Promise.resolve().then(() => setPage(1))
  }, [selectedAccountId, selectedBranchId, selectedEntryType, search, dateFrom, dateTo])

  // ── Print Voucher Handler ──────────────────────────────────────────────────
  const handlePrintVoucher = (line: GeneralLedgerLine) => {
    setVoucherToPrint(line)
    setTimeout(() => {
      window.print()
    }, 150)
  }

  // ── Entry Type Badges ──────────────────────────────────────────────────────
  const renderEntryTypeBadge = (type: string) => {
    switch (type) {
      case 'sales':
        return <span className="px-2 py-0.5 text-[10px] rounded-md font-bold uppercase tracking-wider bg-[#062c26] text-[#34d399] border border-[#164e48]">Sales Invoice</span>
      case 'purchases':
        return <span className="px-2 py-0.5 text-[10px] rounded-md font-bold uppercase tracking-wider bg-[#0c2738] text-[#38bdf8] border border-[#0369a1]">Purchase GRN</span>
      case 'customer_payment':
        return <span className="px-2 py-0.5 text-[10px] rounded-md font-bold uppercase tracking-wider bg-[#062c26] text-[#5ec99a] border border-[#164e48]">Cust Receipt</span>
      case 'vendor_payment':
        return <span className="px-2 py-0.5 text-[10px] rounded-md font-bold uppercase tracking-wider bg-[#261538] text-[#c084fc] border border-[#581c87]">Supplier Pmt</span>
      case 'journal':
        return <span className="px-2 py-0.5 text-[10px] rounded-md font-bold uppercase tracking-wider bg-[#1b1e38] text-[#818cf8] border border-[#3730a3]">Journal Voucher</span>
      case 'inventory':
        return <span className="px-2 py-0.5 text-[10px] rounded-md font-bold uppercase tracking-wider bg-[#0b2733] text-[#67e8f9] border border-[#155e75]">Inventory</span>
      case 'expense':
        return <span className="px-2 py-0.5 text-[10px] rounded-md font-bold uppercase tracking-wider bg-[#3b1219] text-[#fb7185] border border-[#881337]">Direct Expense</span>
      case 'petty_cash':
        return <span className="px-2 py-0.5 text-[10px] rounded-md font-bold uppercase tracking-wider bg-[#3b2308] text-[#fbbf24] border border-[#92400e]">Petty Cash</span>
      case 'reversal':
        return <span className="px-2 py-0.5 text-[10px] rounded-md font-bold uppercase tracking-wider bg-[#3a1d0f] text-[#fb923c] border border-[#9a3412]">Reversal</span>
      default:
        return <span className="px-2 py-0.5 text-[10px] rounded-md font-bold uppercase tracking-wider bg-[#021110] text-[#9abfad] border border-[#164e48]">{type}</span>
    }
  }

  return (
    <div className="space-y-6 pb-16 font-sans">
      {/* ── SUB-NAVIGATION BAR ─────────────────────────────────────────────── */}
      <div className="bg-[#031413]/85 backdrop-blur-md border border-[#164e48] rounded-2xl px-5 py-3 shadow-lg flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 overflow-x-auto py-1 scrollbar-none">
          <Link
            to="/finance/general-ledger"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all bg-[#0d332e] text-[#38d4c5] border border-[#1b5e56] shadow-sm"
          >
            <BookOpenCheck className="w-3.5 h-3.5 text-[#38d4c5]" />
            General Ledger
          </Link>

          <Link
            to="/finance/journals"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <FileText className="w-3.5 h-3.5 text-[#818cf8]" />
            Journal Entries
          </Link>

          <Link
            to="/finance/adjustment-notes"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <ArrowRightLeft className="w-3.5 h-3.5 text-[#38bdf8]" />
            Adjustment Notes
          </Link>

          <Link
            to="/finance/chart-of-accounts"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <Layers className="w-3.5 h-3.5 text-[#38bdf8]" />
            Chart of Accounts
          </Link>

          <Link
            to="/finance/cash-book"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <Wallet className="w-3.5 h-3.5 text-[#5ec99a]" />
            Cash Book
          </Link>

          <Link
            to="/finance/bank-book"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <Building2 className="w-3.5 h-3.5 text-[#38bdf8]" />
            Bank Book
          </Link>

          <Link
            to="/finance/petty-cash"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <Banknote className="w-3.5 h-3.5 text-[#fbbf24]" />
            Petty Cash & Imprest
          </Link>

          <Link
            to="/suppliers/balances"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <Coins className="w-3.5 h-3.5 text-[#c084fc]" />
            Supplier Payables (AP)
          </Link>

          <Link
            to="/customers/balances"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <Receipt className="w-3.5 h-3.5 text-[#34d399]" />
            Customer Receivables (AR)
          </Link>
        </div>

        {/* Global Header Actions */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => refetchReport()}
            disabled={fetchingReport}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-[#061e1c] text-[#9abfad] border border-[#164e48] hover:bg-[#0c302a] hover:text-white transition-all cursor-pointer"
            title="Refresh Ledger"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#38d4c5] ${fetchingReport ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          <button
            type="button"
            onClick={() => glReport && exportLedgerToCsv(glReport)}
            disabled={!glReport || glReport.lines.length === 0}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-[#061e1c] text-[#9abfad] border border-[#164e48] hover:bg-[#0c302a] hover:text-[#38d4c5] transition-all cursor-pointer disabled:opacity-50"
            title="Export to CSV"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#38d4c5]" />
            Export CSV
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl shadow-md bg-gradient-to-r from-[#10b981] to-[#059669] text-white hover:brightness-110 active:scale-95 transition-all cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Print Ledger Statement
          </button>
        </div>
      </div>

      {/* ── 5 EXECUTIVE KPI METRIC CARDS ─────────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        {/* 1. Opening Balance */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">Opening Balance</span>
            <div className="p-2 rounded-xl bg-[#021110] border border-[#164e48] text-[#38d4c5]">
              <Scale className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-black text-white tracking-tight">
                Rs. {formatCurrency(Math.abs(glReport?.opening_balance || 0))}
              </span>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[#021110] border border-[#164e48] text-[#38d4c5]">
                {(glReport?.opening_balance || 0) >= 0 ? 'Dr' : 'Cr'}
              </span>
            </div>
            <div className="text-[11px] text-[#8fa89e] mt-1">
              Prior to <span className="font-mono text-[#a0c4c0]">{dateFrom}</span>
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-[#38d4c5]/5 rounded-full blur-xl pointer-events-none" />
        </div>

        {/* 2. Total Period Debits (Inflow / Asset Growth) */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">Period Debits</span>
            <div className="p-2 rounded-xl bg-[#021110] border border-[#164e48] text-[#34d399]">
              <ArrowDownLeft className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-[#34d399] tracking-tight">
              Rs. {formatCurrency(glReport?.total_debit || 0)}
            </div>
            <div className="text-[11px] text-[#8fa89e] mt-1">
              Total debit journal impacts
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-[#34d399]/5 rounded-full blur-xl pointer-events-none" />
        </div>

        {/* 3. Total Period Credits (Outflow / Liabilities) */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">Period Credits</span>
            <div className="p-2 rounded-xl bg-[#021110] border border-[#164e48] text-[#fb7185]">
              <ArrowUpRight className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-[#fb7185] tracking-tight">
              Rs. {formatCurrency(glReport?.total_credit || 0)}
            </div>
            <div className="text-[11px] text-[#8fa89e] mt-1">
              Total credit journal impacts
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-[#fb7185]/5 rounded-full blur-xl pointer-events-none" />
        </div>

        {/* 4. Net Period Movement */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">Net Movement</span>
            <div className="p-2 rounded-xl bg-[#021110] border border-[#164e48] text-[#fbbf24]">
              <Sparkles className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-white tracking-tight">
              Rs. {formatCurrency(Math.abs(glReport?.net_movement || 0))}
            </div>
            <div className="text-[11px] text-[#8fa89e] mt-1">
              Net {(glReport?.net_movement || 0) >= 0 ? 'Expansion' : 'Contraction'} in period
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-[#fbbf24]/5 rounded-full blur-xl pointer-events-none" />
        </div>

        {/* 5. Closing Balance */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">Closing Balance</span>
            <div className="p-2 rounded-xl bg-[#021110] border border-[#164e48] text-[#38bdf8]">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-black text-[#38bdf8] tracking-tight">
                Rs. {formatCurrency(Math.abs(glReport?.closing_balance || 0))}
              </span>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[#021110] border border-[#164e48] text-[#38bdf8]">
                {(glReport?.closing_balance || 0) >= 0 ? 'Dr' : 'Cr'}
              </span>
            </div>
            <div className="text-[11px] text-[#8fa89e] mt-1">
              Audited as of <span className="font-mono text-[#a0c4c0]">{dateTo}</span>
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-[#38bdf8]/5 rounded-full blur-xl pointer-events-none" />
        </div>
      </div>

      {/* ── FILTER & DATE PRESET CONTROLS BAR ─────────────────────────────── */}
      <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg space-y-4 backdrop-blur-md">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-end">
          {/* Account Selector */}
          <div className="md:col-span-4">
            <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1.5">
              General Ledger Account
            </label>
            <select
              value={selectedAccountId}
              onChange={(e) => setSelectedAccountId(e.target.value)}
              className="w-full bg-[#021110] border border-[#164e48] text-white text-xs rounded-xl px-3 py-2 focus:border-[#38d4c5] focus:outline-none"
            >
              <option value="all">★ Consolidated All Accounts (Full GL)</option>
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.account_code} - {acc.account_name} ({acc.account_type.toUpperCase()})
                </option>
              ))}
            </select>
          </div>

          {/* Operating Branch */}
          <div className="md:col-span-3">
            <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1.5">
              Operating Branch
            </label>
            <select
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              className="w-full bg-[#021110] border border-[#164e48] text-white text-xs rounded-xl px-3 py-2 focus:border-[#38d4c5] focus:outline-none"
            >
              <option value="all">All Store Branches</option>
              {branches.map((b) => (
                <option key={b.value} value={b.value}>{b.label}</option>
              ))}
            </select>
          </div>

          {/* Entry Type */}
          <div className="md:col-span-2">
            <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1.5">
              Voucher Type
            </label>
            <select
              value={selectedEntryType}
              onChange={(e) => setSelectedEntryType(e.target.value)}
              className="w-full bg-[#021110] border border-[#164e48] text-white text-xs rounded-xl px-3 py-2 focus:border-[#38d4c5] focus:outline-none"
            >
              <option value="all">All Types</option>
              <option value="sales">Sales Invoice</option>
              <option value="purchases">Purchase GRN</option>
              <option value="customer_payment">Customer Receipt</option>
              <option value="vendor_payment">Supplier Payment</option>
              <option value="petty_cash">Petty Cash</option>
              <option value="expense">Direct Expense</option>
              <option value="inventory">Inventory</option>
              <option value="journal">Journal Voucher</option>
              <option value="reversal">Reversal</option>
            </select>
          </div>

          {/* Quick Search */}
          <div className="md:col-span-3">
            <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1.5">
              Search Reference / Memo
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#5ec99a]" />
              <input
                type="text"
                placeholder="Search voucher #, account, or memo..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-9 pr-3.5 py-2 text-xs rounded-xl bg-[#021110] text-white placeholder-[#507267] border border-[#164e48] focus:border-[#38d4c5] outline-none"
              />
            </div>
          </div>
        </div>

        {/* Date Presets and Custom Range */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#164e48]/60 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mr-1">Period:</span>
            {(['today', 'month', 'quarter', 'year'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => applyPreset(p)}
                className={`px-3 py-1.5 text-xs font-bold rounded-xl transition-all cursor-pointer ${
                  datePreset === p
                    ? 'bg-[#10b981] text-white shadow-md'
                    : 'bg-[#021110] text-[#8fa89e] border border-[#164e48] hover:bg-[#092925] hover:text-white'
                }`}
              >
                {p === 'today' ? 'Today' : p === 'month' ? 'This Month' : p === 'quarter' ? 'Quarter' : 'Full Year'}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 bg-[#021110] border border-[#164e48] rounded-xl px-2.5 py-1">
              <Calendar className="w-3.5 h-3.5 text-[#5ec99a]" />
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value)
                  setDatePreset('custom')
                }}
                className="bg-transparent text-white text-xs outline-none"
              />
              <span className="text-[#8fa89e]">to</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value)
                  setDatePreset('custom')
                }}
                className="bg-transparent text-white text-xs outline-none"
              />
            </div>
          </div>
        </div>
      </div>

      {/* ── TAB SELECTOR: CHRONOLOGICAL LEDGER vs ACCOUNTS SUMMARY ────────── */}
      <div className="flex items-center gap-2 border-b border-[#164e48] pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('ledger')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'ledger'
              ? 'bg-[#0d332e] text-[#38d4c5] border border-[#1b5e56] shadow-sm'
              : 'text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#061e1c]'
          }`}
        >
          <BookOpenCheck className="w-4 h-4" />
          General Ledger Running Journal ({totalLines} Transactions)
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('accounts')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'accounts'
              ? 'bg-[#0d332e] text-[#38d4c5] border border-[#1b5e56] shadow-sm'
              : 'text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#061e1c]'
          }`}
        >
          <Layers className="w-4 h-4" />
          Trial Balance & Chart of Accounts Summary ({accountSummaries.length})
        </button>
      </div>

      {/* ── VIEW 1: CHRONOLOGICAL GENERAL LEDGER RUNNING JOURNAL ─────────── */}
      {activeTab === 'ledger' && (
        <div className="space-y-4">
          <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl shadow-xl overflow-hidden backdrop-blur-md">
            {/* Header info */}
            <div className="p-4 border-b border-[#164e48] flex flex-wrap items-center justify-between gap-3 bg-[#021110]/90">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <span className="font-mono text-[#38d4c5]">{glReport?.account_code}</span>
                  <span>{glReport?.account_name}</span>
                </h3>
                <p className="text-[11px] text-[#8fa89e] mt-0.5">
                  Accounting Period: <span className="text-white font-mono">{dateFrom}</span> to <span className="text-white font-mono">{dateTo}</span> &bull; Normal Balance: <span className="uppercase text-[#38d4c5] font-semibold">{glReport?.normal_balance}</span>
                </p>
              </div>
              <div className="text-xs text-[#8fa89e]">
                Showing page <strong>{page}</strong> of <strong>{totalPages}</strong> ({totalLines} total records)
              </div>
            </div>

            {loadingReport ? (
              <div className="p-16 text-center text-[#8fa89e]">
                <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-[#38d4c5]" />
                Calculating general ledger balances and running accounts...
              </div>
            ) : paginatedLines.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#164e48] bg-[#021110]/95 text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4">Voucher / Ref #</th>
                      <th className="py-3 px-4">Entry Type</th>
                      <th className="py-3 px-4">Account Code & Title</th>
                      <th className="py-3 px-4">Branch</th>
                      <th className="py-3 px-4">Transaction Narration</th>
                      <th className="py-3 px-4 text-right">Debit (LKR)</th>
                      <th className="py-3 px-4 text-right">Credit (LKR)</th>
                      <th className="py-3 px-4 text-right">Running Balance</th>
                      <th className="py-3 px-4 text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#164e48]/50">
                    {paginatedLines.map((line) => (
                      <tr
                        key={line.id}
                        onClick={() => setInspectLine(line)}
                        className="hover:bg-[#0a2e2a]/60 transition-colors cursor-pointer group"
                      >
                        <td className="py-3 px-4 whitespace-nowrap text-[#8fa89e] font-mono">
                          {line.entry_date}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap font-mono font-bold text-[#38d4c5]">
                          {line.reference_number}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {renderEntryTypeBadge(line.entry_type)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className="font-mono text-white font-semibold">
                            {line.account_code}
                          </span>{' '}
                          <span className="text-[#8fa89e]">({line.account_name})</span>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-[#9abfad]">
                          {line.branch_name || 'Flagship Store'}
                        </td>
                        <td className="py-3 px-4 max-w-[280px] truncate text-white" title={line.narration}>
                          {line.narration || 'No memo'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-[#34d399] whitespace-nowrap">
                          {line.debit > 0 ? formatCurrency(line.debit) : '—'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-[#fb7185] whitespace-nowrap">
                          {line.credit > 0 ? formatCurrency(line.credit) : '—'}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <span className="font-mono font-black text-white">
                            {formatCurrency(Math.abs(line.running_balance))}
                          </span>{' '}
                          <span className="text-[10px] font-bold text-[#8fa89e]">
                            {line.running_balance >= 0 ? 'Dr' : 'Cr'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handlePrintVoucher(line)}
                              className="p-1.5 rounded-lg bg-[#021110] text-[#9abfad] hover:text-[#38d4c5] border border-[#164e48] transition-colors cursor-pointer"
                              title="Print Journal Voucher"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setInspectLine(line)}
                              className="p-1.5 rounded-lg bg-[#021110] text-[#8fa89e] hover:text-white border border-[#164e48] transition-colors cursor-pointer"
                              title="Inspect Double-Entry Voucher"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-16 text-center">
                <BookOpenCheck className="w-12 h-12 text-[#1b5e56] mx-auto mb-3" />
                <h3 className="text-base font-bold text-white">No ledger entries match the criteria</h3>
                <p className="text-xs text-[#8fa89e] mt-1 max-w-sm mx-auto">
                  Try adjusting the date range, clearing search terms, or selecting "Consolidated All Accounts".
                </p>
              </div>
            )}

            {/* Pagination footer */}
            {totalPages > 1 && (
              <div className="p-4 border-t border-[#164e48] flex items-center justify-between text-xs bg-[#021110]">
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="px-3 py-1.5 rounded-xl bg-[#061e1c] text-[#8fa89e] hover:text-white border border-[#164e48] disabled:opacity-40 transition-all cursor-pointer"
                >
                  Previous
                </button>
                <span className="text-[#8fa89e]">
                  Page <strong>{page}</strong> of <strong>{totalPages}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page === totalPages}
                  className="px-3 py-1.5 rounded-xl bg-[#061e1c] text-[#8fa89e] hover:text-white border border-[#164e48] disabled:opacity-40 transition-all cursor-pointer"
                >
                  Next
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── VIEW 2: TRIAL BALANCE & ACCOUNTS SUMMARY ──────────────────────── */}
      {activeTab === 'accounts' && (
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl shadow-xl overflow-hidden backdrop-blur-md">
          <div className="p-4 border-b border-[#164e48] flex items-center justify-between bg-[#021110]">
            <div>
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#38d4c5]" />
                Chart of Accounts Balance & Movement Matrix
              </h4>
              <p className="text-[11px] text-[#8fa89e] mt-0.5">
                Summary of opening balances, period debits/credits, net movement, and ending position for each COA account.
              </p>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl bg-[#021110] text-[#38d4c5] border border-[#164e48] hover:bg-[#0c302a] transition-all cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Trial Balance
            </button>
          </div>

          {loadingSummaries ? (
            <div className="p-16 text-center text-[#8fa89e]">
              <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-[#38d4c5]" />
              Calculating account summaries...
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#164e48] bg-[#021110]/95 text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">
                    <th className="py-3 px-4">Code</th>
                    <th className="py-3 px-4">Account Title</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">Normal Bal</th>
                    <th className="py-3 px-4 text-right">Opening (LKR)</th>
                    <th className="py-3 px-4 text-right">Period Debits</th>
                    <th className="py-3 px-4 text-right">Period Credits</th>
                    <th className="py-3 px-4 text-right">Net Movement</th>
                    <th className="py-3 px-4 text-right">Closing Balance</th>
                    <th className="py-3 px-4 text-center">Tx Count</th>
                    <th className="py-3 px-4 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#164e48]/50">
                  {accountSummaries.map((acc) => (
                    <tr key={acc.id} className="hover:bg-[#0a2e2a]/60 transition-colors">
                      <td className="py-3 px-4 font-mono font-bold text-[#38d4c5] whitespace-nowrap">
                        {acc.account_code}
                      </td>
                      <td className="py-3 px-4 font-bold text-white whitespace-nowrap">
                        {acc.account_name}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap uppercase text-[10px] font-semibold text-[#8fa89e]">
                        {acc.account_type}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap uppercase text-[10px] font-semibold text-[#5ec99a]">
                        {acc.normal_balance}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-white whitespace-nowrap">
                        {formatCurrency(acc.opening_balance)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-[#34d399] font-bold whitespace-nowrap">
                        {acc.total_debit > 0 ? formatCurrency(acc.total_debit) : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-[#fb7185] font-bold whitespace-nowrap">
                        {acc.total_credit > 0 ? formatCurrency(acc.total_credit) : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-white whitespace-nowrap">
                        {formatCurrency(acc.net_movement)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-black text-[#38bdf8] whitespace-nowrap">
                        {formatCurrency(Math.abs(acc.closing_balance))}{' '}
                        <span className="text-[10px] text-[#8fa89e]">
                          {acc.closing_balance >= 0 ? 'Dr' : 'Cr'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center font-bold text-white whitespace-nowrap">
                        {acc.transaction_count}
                      </td>
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedAccountId(acc.id)
                            setActiveTab('ledger')
                          }}
                          className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-[#021110] text-[#38d4c5] hover:bg-[#0c302a] border border-[#164e48] transition-colors cursor-pointer"
                        >
                          View Ledger
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ── DRAWER: INSPECT GENERAL LEDGER LINE / JOURNAL VOUCHER ─────────── */}
      {inspectLine && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex justify-end animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-[#061e1c] border-l border-[#164e48] h-full shadow-2xl flex flex-col justify-between overflow-y-auto animate-in slide-in-from-right duration-200">
            <div>
              <div className="p-5 border-b border-[#164e48] flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-bold text-[#38d4c5] uppercase tracking-wider">
                    General Ledger Audit Inspector
                  </span>
                  <h3 className="text-base font-black text-white font-mono mt-0.5">
                    {inspectLine.reference_number}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectLine(null)}
                  className="p-1 rounded-lg text-[#8fa89e] hover:text-white hover:bg-[#021110] transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 space-y-4 text-xs">
                {/* Summary Card */}
                <div className="p-4 rounded-xl bg-[#021110] border border-[#164e48] flex justify-between items-center">
                  <div>
                    <span className="text-[10px] text-[#8fa89e] uppercase font-bold">Transaction Value</span>
                    <div className="text-xl font-black text-[#38d4c5] mt-0.5">
                      Rs. {formatCurrency(Math.max(inspectLine.debit, inspectLine.credit))}
                    </div>
                  </div>
                  <div>
                    {renderEntryTypeBadge(inspectLine.entry_type)}
                  </div>
                </div>

                {/* Details Matrix */}
                <div className="space-y-2.5">
                  <div className="flex justify-between py-1.5 border-b border-[#164e48]/50">
                    <span className="text-[#8fa89e]">Entry Date:</span>
                    <span className="font-bold text-white font-mono">{inspectLine.entry_date}</span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#164e48]/50">
                    <span className="text-[#8fa89e]">Operating Branch:</span>
                    <span className="text-white">{inspectLine.branch_name || 'Flagship Store'}</span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#164e48]/50">
                    <span className="text-[#8fa89e]">Account Code:</span>
                    <span className="font-mono text-[#38d4c5] font-bold">{inspectLine.account_code}</span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#164e48]/50">
                    <span className="text-[#8fa89e]">Account Title:</span>
                    <span className="text-white font-semibold text-right">{inspectLine.account_name}</span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#164e48]/50">
                    <span className="text-[#8fa89e]">Account Type:</span>
                    <span className="uppercase text-[#8fa89e] font-semibold">{inspectLine.account_type}</span>
                  </div>
                </div>

                {/* Memo */}
                <div>
                  <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider block mb-1">
                    Narration / Memo
                  </span>
                  <div className="p-3 rounded-xl bg-[#021110] border border-[#164e48] text-white text-xs leading-relaxed">
                    {inspectLine.narration || 'No memo provided'}
                  </div>
                </div>

                {/* Double Entry Impact */}
                <div className="p-3.5 rounded-xl bg-[#021110] border border-[#164e48] space-y-2">
                  <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider block">
                    Double-Entry Movement
                  </span>
                  <div className="flex justify-between items-center text-[11px]">
                    <span className="text-white">Debit Posting</span>
                    <span className="font-mono text-[#34d399] font-bold">
                      {inspectLine.debit > 0 ? `+Rs. ${formatCurrency(inspectLine.debit)}` : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-[11px]">
                    <span className="text-white">Credit Posting</span>
                    <span className="font-mono text-[#fb7185] font-bold">
                      {inspectLine.credit > 0 ? `-Rs. ${formatCurrency(inspectLine.credit)}` : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-[11px] pt-1 border-t border-[#164e48]">
                    <span className="text-[#8fa89e]">Cumulative Running Balance:</span>
                    <span className="font-mono text-[#38d4c5] font-black">
                      Rs. {formatCurrency(Math.abs(inspectLine.running_balance))}{' '}
                      <span className="text-[10px] text-[#8fa89e]">
                        {inspectLine.running_balance >= 0 ? 'Dr' : 'Cr'}
                      </span>
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="p-4 bg-[#021110] border-t border-[#164e48] flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => handlePrintVoucher(inspectLine)}
                className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl bg-[#061e1c] text-[#38d4c5] border border-[#164e48] hover:bg-[#0c302a] transition-all cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Voucher
              </button>

              <button
                type="button"
                onClick={() => setInspectLine(null)}
                className="px-4 py-2 bg-gradient-to-r from-[#10b981] to-[#059669] text-white text-xs font-bold rounded-xl shadow-md hover:brightness-110 transition-all cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── PRINTABLE LAYOUT 1: A4 GENERAL LEDGER STATEMENT ───────────────── */}
      <div id="general-ledger-printable" className="hidden">
        <div style={{ fontFamily: 'Arial, sans-serif', color: '#000', padding: '10mm', fontSize: '11px' }}>
          <div style={{ borderBottom: '2px solid #000', paddingBottom: '10px', marginBottom: '15px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <h1 style={{ fontSize: '18px', fontWeight: 'bold', margin: 0 }}>BABY BLOOM (PVT) LTD</h1>
                <p style={{ margin: '2px 0', fontSize: '11px', color: '#333' }}>
                  No. 142, Galle Road, Colombo 03, Sri Lanka | Finance & Accounting Division
                </p>
                <p style={{ margin: '2px 0', fontSize: '11px', color: '#555' }}>
                  Branch: Main Flagship Store - Colombo 03
                </p>
              </div>
              <div style={{ textAlign: 'right' }}>
                <h2 style={{ fontSize: '16px', fontWeight: 'bold', margin: 0 }}>OFFICIAL GENERAL LEDGER</h2>
                <div style={{ fontSize: '11px', marginTop: '2px' }}>
                  Period: <strong>{dateFrom}</strong> to <strong>{dateTo}</strong>
                </div>
                <div style={{ fontSize: '10px', color: '#666', marginTop: '2px' }}>
                  Generated on {new Date().toLocaleString()}
                </div>
              </div>
            </div>
          </div>

          <div style={{ background: '#f5f5f5', padding: '10px', border: '1px solid #ddd', marginBottom: '15px', display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
            <div>
              <div style={{ fontSize: '10px', color: '#666', textTransform: 'uppercase' }}>Account Code & Name</div>
              <div style={{ fontSize: '13px', fontWeight: 'bold' }}>{glReport?.account_code} - {glReport?.account_name}</div>
            </div>
            <div>
              <div style={{ fontSize: '10px', color: '#666', textTransform: 'uppercase' }}>Opening Balance</div>
              <div style={{ fontSize: '13px', fontWeight: 'bold' }}>
                Rs. {formatCurrency(Math.abs(glReport?.opening_balance || 0))} {(glReport?.opening_balance || 0) >= 0 ? 'Dr' : 'Cr'}
              </div>
            </div>
            <div>
              <div style={{ fontSize: '10px', color: '#666', textTransform: 'uppercase' }}>Closing Balance</div>
              <div style={{ fontSize: '13px', fontWeight: 'bold' }}>
                Rs. {formatCurrency(Math.abs(glReport?.closing_balance || 0))} {(glReport?.closing_balance || 0) >= 0 ? 'Dr' : 'Cr'}
              </div>
            </div>
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10px' }}>
            <thead>
              <tr style={{ background: '#eee', borderTop: '1px solid #000', borderBottom: '1px solid #000' }}>
                <th style={{ padding: '6px', textAlign: 'left' }}>Date</th>
                <th style={{ padding: '6px', textAlign: 'left' }}>Ref #</th>
                <th style={{ padding: '6px', textAlign: 'left' }}>Type</th>
                <th style={{ padding: '6px', textAlign: 'left' }}>Account</th>
                <th style={{ padding: '6px', textAlign: 'left' }}>Narration / Memo</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Debit (LKR)</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Credit (LKR)</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Running Balance</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.id} style={{ borderBottom: '1px solid #ddd' }}>
                  <td style={{ padding: '5px 6px', fontFamily: 'monospace' }}>{l.entry_date}</td>
                  <td style={{ padding: '5px 6px', fontFamily: 'monospace', fontWeight: 'bold' }}>{l.reference_number}</td>
                  <td style={{ padding: '5px 6px', textTransform: 'uppercase', fontSize: '9px' }}>{l.entry_type}</td>
                  <td style={{ padding: '5px 6px' }}>{l.account_code}</td>
                  <td style={{ padding: '5px 6px' }}>{l.narration}</td>
                  <td style={{ padding: '5px 6px', textAlign: 'right', fontWeight: 'bold' }}>
                    {l.debit > 0 ? formatCurrency(l.debit) : '—'}
                  </td>
                  <td style={{ padding: '5px 6px', textAlign: 'right', fontWeight: 'bold' }}>
                    {l.credit > 0 ? formatCurrency(l.credit) : '—'}
                  </td>
                  <td style={{ padding: '5px 6px', textAlign: 'right', fontWeight: 'bold', fontFamily: 'monospace' }}>
                    {formatCurrency(Math.abs(l.running_balance))} {l.running_balance >= 0 ? 'Dr' : 'Cr'}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr style={{ borderTop: '2px solid #000', borderBottom: '2px solid #000', background: '#fafafa', fontWeight: 'bold' }}>
                <td colSpan={5} style={{ padding: '8px', textAlign: 'right' }}>TOTAL PERIOD POSTINGS:</td>
                <td style={{ padding: '8px', textAlign: 'right' }}>Rs. {formatCurrency(glReport?.total_debit || 0)}</td>
                <td style={{ padding: '8px', textAlign: 'right' }}>Rs. {formatCurrency(glReport?.total_credit || 0)}</td>
                <td style={{ padding: '8px', textAlign: 'right' }}>
                  Rs. {formatCurrency(Math.abs(glReport?.closing_balance || 0))} {(glReport?.closing_balance || 0) >= 0 ? 'Dr' : 'Cr'}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* ── PRINTABLE LAYOUT 2: INDIVIDUAL JOURNAL VOUCHER ────────────────── */}
      <div id="gl-journal-voucher-printable" className="hidden">
        {voucherToPrint && (
          <div style={{ fontFamily: 'Arial, sans-serif', color: '#000', padding: '10mm', fontSize: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '2px solid #000', paddingBottom: '10px' }}>
              <div>
                <h1 style={{ fontSize: '18px', fontWeight: 'bold', margin: 0 }}>BABY BLOOM (PVT) LTD</h1>
                <p style={{ margin: '2px 0', fontSize: '11px', color: '#333' }}>
                  No. 142, Galle Road, Colombo 03, Sri Lanka | General Ledger Double-Entry Engine
                </p>
              </div>
              <div style={{ textAlign: 'right' }}>
                <h2 style={{ fontSize: '16px', fontWeight: 'bold', margin: 0 }}>JOURNAL AUDIT VOUCHER</h2>
                <div style={{ fontSize: '13px', fontWeight: 'bold', fontFamily: 'monospace', marginTop: '4px' }}>
                  {voucherToPrint.reference_number}
                </div>
                <div style={{ fontSize: '11px', color: '#555', marginTop: '2px' }}>
                  Date: {voucherToPrint.entry_date}
                </div>
              </div>
            </div>

            <div style={{ marginTop: '20px', padding: '10px', background: '#f9f9f9', border: '1px solid #ddd' }}>
              <div><strong>Account:</strong> {voucherToPrint.account_code} - {voucherToPrint.account_name} ({(voucherToPrint.account_type || 'general').toUpperCase()})</div>
              <div style={{ marginTop: '5px' }}><strong>Branch:</strong> {voucherToPrint.branch_name || 'Flagship Store'}</div>
              <div style={{ marginTop: '5px' }}><strong>Narration:</strong> {voucherToPrint.narration}</div>
            </div>

            <table style={{ width: '100%', marginTop: '20px', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: '#f0f0f0', borderTop: '1px solid #000', borderBottom: '1px solid #000' }}>
                  <th style={{ textAlign: 'left', padding: '8px' }}>Posting Description</th>
                  <th style={{ textAlign: 'right', padding: '8px' }}>Debit (LKR)</th>
                  <th style={{ textAlign: 'right', padding: '8px' }}>Credit (LKR)</th>
                </tr>
              </thead>
              <tbody>
                <tr style={{ borderBottom: '1px solid #eee' }}>
                  <td style={{ padding: '10px 8px' }}>{voucherToPrint.narration}</td>
                  <td style={{ padding: '10px 8px', textAlign: 'right', fontWeight: 'bold' }}>
                    {voucherToPrint.debit > 0 ? formatCurrency(voucherToPrint.debit) : '—'}
                  </td>
                  <td style={{ padding: '10px 8px', textAlign: 'right', fontWeight: 'bold' }}>
                    {voucherToPrint.credit > 0 ? formatCurrency(voucherToPrint.credit) : '—'}
                  </td>
                </tr>
              </tbody>
            </table>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '20px', marginTop: '60px', textAlign: 'center' }}>
              <div>
                <div style={{ borderTop: '1px dashed #000', paddingTop: '6px', fontSize: '11px', fontWeight: 'bold' }}>
                  Prepared By
                </div>
                <div style={{ fontSize: '10px', color: '#555', marginTop: '2px' }}>Accounts Executive</div>
              </div>
              <div>
                <div style={{ borderTop: '1px dashed #000', paddingTop: '6px', fontSize: '11px', fontWeight: 'bold' }}>
                  Checked & Verified
                </div>
                <div style={{ fontSize: '10px', color: '#555', marginTop: '2px' }}>Senior Accountant</div>
              </div>
              <div>
                <div style={{ borderTop: '1px dashed #000', paddingTop: '6px', fontSize: '11px', fontWeight: 'bold' }}>
                  Approved By
                </div>
                <div style={{ fontSize: '10px', color: '#555', marginTop: '2px' }}>Financial Controller</div>
              </div>
            </div>
          </div>
        )}
      </div>
      {/* ── PRINTABLE LAYOUT 3: TRIAL BALANCE / ACCOUNTS SUMMARY REPORT ───── */}
      <div id="gl-account-summary-printable" className="hidden">
        <div style={{ fontFamily: 'Arial, sans-serif', color: '#000', padding: '10mm', fontSize: '11px' }}>
          <div style={{ borderBottom: '2px solid #000', paddingBottom: '10px', marginBottom: '15px' }}>
            <h1 style={{ fontSize: '18px', fontWeight: 'bold', margin: 0 }}>BABY BLOOM (PVT) LTD</h1>
            <h2 style={{ fontSize: '14px', margin: '4px 0 0 0', textTransform: 'uppercase' }}>
              Official Trial Balance & Chart of Accounts Summary
            </h2>
            <div style={{ fontSize: '10px', color: '#555', marginTop: '2px' }}>
              Period: {dateFrom} to {dateTo} &bull; Generated {new Date().toLocaleString()}
            </div>
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10px' }}>
            <thead>
              <tr style={{ background: '#f0f0f0', borderTop: '1px solid #000', borderBottom: '1px solid #000' }}>
                <th style={{ padding: '6px', textAlign: 'left' }}>Code</th>
                <th style={{ padding: '6px', textAlign: 'left' }}>Account Title</th>
                <th style={{ padding: '6px', textAlign: 'left' }}>Type</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Opening (LKR)</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Period Debits</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Period Credits</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Net Movement</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Closing Balance</th>
              </tr>
            </thead>
            <tbody>
              {accountSummaries.map((acc) => (
                <tr key={acc.id} style={{ borderBottom: '1px solid #ddd' }}>
                  <td style={{ padding: '5px 6px', fontFamily: 'monospace', fontWeight: 'bold' }}>{acc.account_code}</td>
                  <td style={{ padding: '5px 6px' }}>{acc.account_name}</td>
                  <td style={{ padding: '5px 6px', textTransform: 'uppercase', fontSize: '9px' }}>{acc.account_type}</td>
                  <td style={{ padding: '5px 6px', textAlign: 'right' }}>{formatCurrency(acc.opening_balance)}</td>
                  <td style={{ padding: '5px 6px', textAlign: 'right', fontWeight: 'bold' }}>
                    {acc.total_debit > 0 ? formatCurrency(acc.total_debit) : '—'}
                  </td>
                  <td style={{ padding: '5px 6px', textAlign: 'right', fontWeight: 'bold' }}>
                    {acc.total_credit > 0 ? formatCurrency(acc.total_credit) : '—'}
                  </td>
                  <td style={{ padding: '5px 6px', textAlign: 'right' }}>{formatCurrency(acc.net_movement)}</td>
                  <td style={{ padding: '5px 6px', textAlign: 'right', fontWeight: 'bold', fontFamily: 'monospace' }}>
                    {formatCurrency(Math.abs(acc.closing_balance))} {acc.closing_balance >= 0 ? 'Dr' : 'Cr'}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr style={{ borderTop: '2px solid #000', borderBottom: '2px solid #000', background: '#fafafa', fontWeight: 'bold' }}>
                <td colSpan={4} style={{ padding: '8px', textAlign: 'right' }}>CONSOLIDATED MOVEMENT TOTALS:</td>
                <td style={{ padding: '8px', textAlign: 'right' }}>
                  Rs. {formatCurrency(accountSummaries.reduce((s, a) => s + a.total_debit, 0))}
                </td>
                <td style={{ padding: '8px', textAlign: 'right' }}>
                  Rs. {formatCurrency(accountSummaries.reduce((s, a) => s + a.total_credit, 0))}
                </td>
                <td style={{ padding: '8px', textAlign: 'right' }}>
                  Rs. {formatCurrency(accountSummaries.reduce((s, a) => s + a.net_movement, 0))}
                </td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  )
}
