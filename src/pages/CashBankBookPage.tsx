import { useState, useMemo, useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  RefreshCw,
  Search,
  Building2,
  Calendar,
  Wallet,
  Landmark,
  TrendingDown,
  TrendingUp,
  ArrowDownLeft,
  ArrowUpRight,
  Download,
  Printer,
  FileText,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  X,
  ArrowRightLeft,
  CreditCard,
  Receipt,
  Eye,
  BookOpen,
  Filter,
} from 'lucide-react'
import {
  fetchCashAndBankAccounts,
  fetchCashBankLedger,
  recordCashBankContraTransfer,
  CashBankContraInput,
} from '../services/financeService'
import { fetchBranchesLookup } from '../services/orderService'
import { requireSupabase } from '../services/client'
import { useBranchStore } from '../stores/branchStore'
import type { CashBankLedgerTransaction } from '../types/finance'

function numberToWords(num: number): string {
  if (!num || num === 0) return 'Zero Rupees Only'
  const a = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
    'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'
  ]
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

  const inWords = (n: number): string => {
    if (n < 20) return a[n] || ''
    if (n < 100) return (b[Math.floor(n / 10)] || '') + (n % 10 !== 0 ? ' ' + (a[n % 10] || '') : '')
    if (n < 1000) return (a[Math.floor(n / 100)] || '') + ' Hundred' + (n % 100 !== 0 ? ' and ' + inWords(n % 100) : '')
    if (n < 100000) return inWords(Math.floor(n / 1000)) + ' Thousand' + (n % 1000 !== 0 ? ' ' + inWords(n % 1000) : '')
    if (n < 10000000) return inWords(Math.floor(n / 100000)) + ' Lakh' + (n % 100000 !== 0 ? ' ' + inWords(n % 100000) : '')
    return inWords(Math.floor(n / 10000000)) + ' Crore' + (n % 10000000 !== 0 ? ' ' + inWords(n % 10000000) : '')
  }

  const integerPart = Math.floor(num)
  const cents = Math.round((num - integerPart) * 100)
  const rupeesStr = inWords(integerPart) + ' Rupees'
  const centsStr = cents > 0 ? ` and ${cents}/100 Cents` : ''
  return `${rupeesStr}${centsStr} Only`
}

export function CashBankBookPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  // Detect route preference: bank vs cash
  const initialBookType = location.pathname.includes('bank') ? 'bank' : 'cash'
  const [bookType, setBookType] = useState<'cash' | 'bank'>(initialBookType)
  const [selectedAccountId, setSelectedAccountId] = useState('')
  const [selectedBranchId, setSelectedBranchId] = useState<string>('all')
  const [typeFilter, setTypeFilter] = useState<string>('all')

  // Date range defaults: 1st of current month to today
  const today = new Date().toISOString().split('T')[0] ?? ''
  const firstDayOfMonth =
    new Date(new Date().getFullYear(), new Date().getMonth(), 1)
      .toISOString()
      .split('T')[0] ?? ''
  const [dateFrom, setDateFrom] = useState(firstDayOfMonth)
  const [dateTo, setDateTo] = useState(today)
  const [search, setSearch] = useState('')

  // Toast notification state
  const [toastMessage, setToastMessage] = useState<string | null>(null)

  const showToast = (msg: string) => {
    setToastMessage(msg)
    setTimeout(() => setToastMessage(null), 3500)
  }

  // Modals
  const [isContraModalOpen, setIsContraModalOpen] = useState(false)
  const [selectedTxForDetail, setSelectedTxForDetail] = useState<CashBankLedgerTransaction | null>(null)

  // Contra form state
  const [contraDirection, setContraDirection] = useState<'cash_to_bank' | 'bank_to_cash'>('cash_to_bank')
  const [contraAmount, setContraAmount] = useState<number | ''>('')
  const [contraDate, setContraDate] = useState(today)
  const [contraRef, setContraRef] = useState(() => `CONTRA-2026-${Math.floor(1000 + Math.random() * 9000)}`)
  const [contraBranch, setContraBranch] = useState('Colombo Main Branch')
  const [contraNarration, setContraNarration] = useState('')

  // Sync route changes
  useEffect(() => {
    if (location.pathname.includes('bank') && bookType !== 'bank') {
      setBookType('bank')
      setSelectedAccountId('')
    } else if (location.pathname.includes('cash') && bookType !== 'cash') {
      setBookType('cash')
      setSelectedAccountId('')
    }
  }, [location.pathname])

  // Lookups
  const storeBranchId = useBranchStore((s) => s.branchId)
  const { data: branches } = useQuery({
    queryKey: ['cash-bank-branches'],
    queryFn: fetchBranchesLookup,
  })

  // Live Supabase Realtime subscription for Cash & Bank Book Subledger
  useEffect(() => {
    let client: ReturnType<typeof requireSupabase>
    try {
      client = requireSupabase()
    } catch (err) {
      console.error('Realtime cash-bank-ledger init failed:', err)
      return
    }
    const invalidate = () => {
      void queryClient.invalidateQueries({ queryKey: ['cash-bank-ledger'] })
      void queryClient.invalidateQueries({ queryKey: ['cash-bank-accounts'] })
    }
    const channel = client
      .channel('cash-bank-book-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'journal_entries' }, invalidate)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'journal_entry_lines' }, invalidate)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'income_and_expense_entries' }, invalidate)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'purchase_payments' }, invalidate)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'invoice_payments' }, invalidate)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bank_accounts' }, invalidate)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cheques' }, invalidate)
      .subscribe()

    return () => {
      void client.removeChannel(channel)
    }
  }, [queryClient])

  const { data: accounts, isLoading: loadingAccounts } = useQuery({
    queryKey: ['cash-bank-accounts'],
    queryFn: fetchCashAndBankAccounts,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  })

  // Filter accounts by tab
  const filteredAccounts = useMemo(() => {
    return (accounts || []).filter((a) => a.subtype === bookType)
  }, [accounts, bookType])

  // Active account ID
  const activeAccountId = useMemo(() => {
    if (selectedAccountId && filteredAccounts.some((a) => a.id === selectedAccountId)) {
      return selectedAccountId
    }
    return filteredAccounts[0]?.id || ''
  }, [selectedAccountId, filteredAccounts])

  // Fetch Ledger Report via service/RPC
  const {
    data: ledgerReport,
    isLoading: loadingLedger,
    isError: ledgerIsError,
    error: ledgerError,
    refetch,
    isRefetching,
  } = useQuery({
    queryKey: ['cash-bank-ledger', selectedBranchId, activeAccountId, dateFrom, dateTo],
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    queryFn: () =>
      activeAccountId
        ? fetchCashBankLedger(
            selectedBranchId === 'all' ? null : selectedBranchId,
            activeAccountId,
            dateFrom,
            dateTo
          )
        : null,
    enabled: !!activeAccountId,
  })

  // Mutation for Contra Transfer
  const contraMutation = useMutation({
    mutationFn: (input: CashBankContraInput) => recordCashBankContraTransfer(input),
    onSuccess: () => {
      const keys = [
        'cash-bank-ledger',
        'cash-bank-accounts',
        'general-ledger-report',
        'gl-summary-by-account',
        'chart-of-accounts',
        'coa-accounts',
        'report-trial-balance',
        'day-book-balance-report',
        'audit-trail',
        'dashboard-summary',
      ]
      keys.forEach((key) => queryClient.invalidateQueries({ queryKey: [key] }))
      setIsContraModalOpen(false)
      setContraAmount('')
      setContraNarration('')
      setContraRef(`CONTRA-2026-${Math.floor(1000 + Math.random() * 9000)}`)
      showToast('Cash / Bank Contra Transfer recorded successfully.')
    },
    onError: (err: unknown) => {
      showToast(err instanceof Error ? err.message : 'Failed to record contra transfer.')
    },
  })

  const handleContraSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!contraAmount || Number(contraAmount) <= 0) {
      showToast('Please enter a valid transfer amount.')
      return
    }

    const cashAcc = (accounts || []).find((a) => a.subtype === 'cash')
    const bankAcc = (accounts || []).find((a) => a.subtype === 'bank')
    if (!cashAcc?.id || !bankAcc?.id) {
      showToast('Both a Cash account and a Bank account must exist in Chart of Accounts.')
      return
    }

    const targetBranchId =
      selectedBranchId !== 'all'
        ? selectedBranchId
        : storeBranchId || branches?.[0]?.id || ''

    contraMutation.mutate({
      transfer_date: contraDate,
      direction: contraDirection,
      from_account_id: contraDirection === 'cash_to_bank' ? cashAcc.id : bankAcc.id,
      to_account_id: contraDirection === 'cash_to_bank' ? bankAcc.id : cashAcc.id,
      amount: Number(contraAmount),
      reference_number: contraRef,
      branch_id: targetBranchId || undefined,
      branch_name: contraBranch,
      narration: contraNarration || (contraDirection === 'cash_to_bank' ? 'Cash Deposited to Bank' : 'Cash Withdrawn from Bank'),
    })
  }

  // Filter transactions
  const transactions = useMemo(() => {
    return (ledgerReport?.transactions || []).filter((t) => {
      const term = search.toLowerCase()
      const matchesSearch =
        (t.reference_number || '').toLowerCase().includes(term) ||
        (t.narration || '').toLowerCase().includes(term) ||
        (t.branch_name || '').toLowerCase().includes(term) ||
        (t.entry_type || '').toLowerCase().includes(term)

      const matchesType =
        typeFilter === 'all' ||
        (typeFilter === 'receipts' && Number(t.inflow) > 0) ||
        (typeFilter === 'payments' && Number(t.outflow) > 0) ||
        (typeFilter === 'contra' && (t.entry_type || '').includes('contra'))

      return matchesSearch && matchesType
    })
  }, [ledgerReport?.transactions, search, typeFilter])

  // Summary figures
  const openingBalance = Number(ledgerReport?.opening_balance || 0)
  const totalInflow = Number(ledgerReport?.total_inflow || 0)
  const totalOutflow = Number(ledgerReport?.total_outflow || 0)
  const netMovement = totalInflow - totalOutflow
  const closingBalance = Number(ledgerReport?.closing_balance || (openingBalance + netMovement))

  // Export CSV
  const handleExportCSV = () => {
    if (!transactions.length) {
      showToast('No ledger transactions available to export.')
      return
    }

    const headers = ['Date', 'Reference #', 'Type', 'Branch', 'Narration', 'Inflow (Debit)', 'Outflow (Credit)', 'Running Balance']
    const csvRows = [headers.join(',')]

    transactions.forEach((t) => {
      const row = [
        `"${t.entry_date}"`,
        `"${t.reference_number}"`,
        `"${(t.entry_type || '').replace('_', ' ')}"`,
        `"${t.branch_name || ''}"`,
        `"${(t.narration || '').replace(/"/g, '""')}"`,
        Number(t.inflow || 0).toFixed(2),
        Number(t.outflow || 0).toFixed(2),
        Number(t.running_balance || 0).toFixed(2),
      ]
      csvRows.push(row.join(','))
    })

    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.setAttribute('download', `${bookType}-book-${ledgerReport?.account_code || 'subledger'}-${dateFrom}-to-${dateTo}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    showToast('Subledger CSV exported successfully.')
  }

  // Print ledger statement
  const handlePrintStatement = () => {
    window.print()
  }

  return (
    <div className="min-h-screen text-[#e2f1ef] p-6 space-y-6">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2 bg-[#082321] border border-[#38d4c5]/40 text-[#38d4c5] px-5 py-3 rounded-xl shadow-2xl shadow-black/80 backdrop-blur-md animate-fade-in text-sm font-medium">
          <CheckCircle2 className="w-5 h-5 text-[#38d4c5] shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Top 10-Module Treasury & Accounting Navigation Hub */}
      <div className="bg-[#082321]/80 border border-[#164e48] rounded-2xl p-3 backdrop-blur-md shadow-xl flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium">
          <button
            onClick={() => {
              setBookType('cash')
              setSelectedAccountId('')
              navigate('/finance/cash-book')
            }}
            className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 ${
              bookType === 'cash'
                ? 'bg-[#164e48] text-[#38d4c5] font-semibold border border-[#38d4c5]/40 shadow-sm'
                : 'text-[#9cbab6] hover:bg-[#0c2f2c] hover:text-[#e2f1ef]'
            }`}
          >
            <Wallet className="w-3.5 h-3.5" />
            Cash Book (GL 1010)
          </button>

          <button
            onClick={() => {
              setBookType('bank')
              setSelectedAccountId('')
              navigate('/finance/bank-book')
            }}
            className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 ${
              bookType === 'bank'
                ? 'bg-[#164e48] text-[#38d4c5] font-semibold border border-[#38d4c5]/40 shadow-sm'
                : 'text-[#9cbab6] hover:bg-[#0c2f2c] hover:text-[#e2f1ef]'
            }`}
          >
            <Landmark className="w-3.5 h-3.5" />
            Bank Book (GL 1020)
          </button>

          <button
            onClick={() => navigate('/finance/income')}
            className="px-3 py-1.5 rounded-lg text-[#9cbab6] hover:bg-[#0c2f2c] hover:text-[#e2f1ef] transition-all flex items-center gap-1.5"
          >
            <Receipt className="w-3.5 h-3.5" />
            Direct Income & Expenses
          </button>

          <button
            onClick={() => navigate('/finance/petty-cash')}
            className="px-3 py-1.5 rounded-lg text-[#9cbab6] hover:bg-[#0c2f2c] hover:text-[#e2f1ef] transition-all flex items-center gap-1.5"
          >
            <Wallet className="w-3.5 h-3.5" />
            Petty Cash & Imprest
          </button>

          <button
            onClick={() => navigate('/finance/bank-reconciliation')}
            className="px-3 py-1.5 rounded-lg text-[#9cbab6] hover:bg-[#0c2f2c] hover:text-[#e2f1ef] transition-all flex items-center gap-1.5"
          >
            <Landmark className="w-3.5 h-3.5" />
            Bank Reconciliation
          </button>

          <button
            onClick={() => navigate('/finance/general-ledger')}
            className="px-3 py-1.5 rounded-lg text-[#9cbab6] hover:bg-[#0c2f2c] hover:text-[#e2f1ef] transition-all flex items-center gap-1.5"
          >
            <BookOpen className="w-3.5 h-3.5" />
            General Ledger
          </button>

          <button
            onClick={() => navigate('/finance/journals')}
            className="px-3 py-1.5 rounded-lg text-[#9cbab6] hover:bg-[#0c2f2c] hover:text-[#e2f1ef] transition-all flex items-center gap-1.5"
          >
            <FileText className="w-3.5 h-3.5" />
            Journal Entries
          </button>

          <button
            onClick={() => navigate('/banking/cheques')}
            className="px-3 py-1.5 rounded-lg text-[#9cbab6] hover:bg-[#0c2f2c] hover:text-[#e2f1ef] transition-all flex items-center gap-1.5"
          >
            <CreditCard className="w-3.5 h-3.5" />
            Cheques & Cards
          </button>

          <button
            onClick={() => navigate('/finance/receivables')}
            className="px-3 py-1.5 rounded-lg text-[#9cbab6] hover:bg-[#0c2f2c] hover:text-[#e2f1ef] transition-all flex items-center gap-1.5"
          >
            <ArrowDownLeft className="w-3.5 h-3.5" />
            Customer Receivables
          </button>

          <button
            onClick={() => navigate('/finance/payables')}
            className="px-3 py-1.5 rounded-lg text-[#9cbab6] hover:bg-[#0c2f2c] hover:text-[#e2f1ef] transition-all flex items-center gap-1.5"
          >
            <ArrowUpRight className="w-3.5 h-3.5" />
            Vendor Payables
          </button>
        </div>

        <div className="flex items-center gap-3 text-xs border-l border-[#164e48] pl-3">
          <div className="flex items-center gap-2">
            <span className="text-[#9cbab6]">Subledger:</span>
            <span className="font-mono font-semibold text-[#38d4c5] bg-[#0c2f2c] px-2 py-0.5 rounded border border-[#164e48]">
              {ledgerReport?.account_code || (bookType === 'cash' ? '1010' : '1020')}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
            <span className="text-emerald-300 font-semibold">Running Balance Active</span>
          </div>
        </div>
      </div>

      {/* Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-gradient-to-r from-[#082321] via-[#0a2f2b] to-[#041a18] border border-[#164e48] rounded-2xl p-6 shadow-2xl relative overflow-hidden">
        <div className="absolute top-0 right-0 w-96 h-96 bg-[#38d4c5]/5 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20"></div>

        <div className="relative z-10 flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-[#0c2f2c] border border-[#38d4c5]/30 flex items-center justify-center text-[#38d4c5] shadow-lg shadow-[#38d4c5]/10 shrink-0">
            {bookType === 'cash' ? <Wallet className="w-7 h-7" /> : <Landmark className="w-7 h-7" />}
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-[#e2f1ef]">
                {bookType === 'cash' ? 'Cash Book' : 'Bank Book'} Subledger
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#164e48] text-[#38d4c5] border border-[#38d4c5]/30">
                {ledgerReport?.account_code || (bookType === 'cash' ? 'GL 1010' : 'GL 1020')}
              </span>
            </div>
            <p className="text-sm text-[#9cbab6] mt-1 max-w-xl">
              Real-time chronological double-entry movement ledger for cash in hand and banking operations with running balances and contra support.
            </p>
          </div>
        </div>

        <div className="relative z-10 flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => refetch()}
            disabled={isRefetching}
            className="px-3.5 py-2 rounded-xl bg-[#082321] hover:bg-[#0c2f2c] text-[#9cbab6] hover:text-[#38d4c5] border border-[#164e48] transition-all flex items-center gap-2 text-sm font-medium shadow-sm"
            title="Refresh Ledger"
          >
            <RefreshCw className={`w-4 h-4 ${isRefetching ? 'animate-spin text-[#38d4c5]' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            onClick={handleExportCSV}
            className="px-3.5 py-2 rounded-xl bg-[#082321] hover:bg-[#0c2f2c] text-[#e2f1ef] border border-[#164e48] hover:border-[#38d4c5]/40 transition-all flex items-center gap-2 text-sm font-medium shadow-sm"
          >
            <Download className="w-4 h-4 text-[#38d4c5]" />
            <span>Export CSV</span>
          </button>

          <button
            onClick={handlePrintStatement}
            className="px-3.5 py-2 rounded-xl bg-[#082321] hover:bg-[#0c2f2c] text-[#e2f1ef] border border-[#164e48] hover:border-[#38d4c5]/40 transition-all flex items-center gap-2 text-sm font-medium shadow-sm"
          >
            <Printer className="w-4 h-4 text-[#38d4c5]" />
            <span>Print Statement</span>
          </button>

          <button
            onClick={() => setIsContraModalOpen(true)}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white font-semibold shadow-lg shadow-teal-900/40 hover:shadow-teal-800/60 transition-all flex items-center gap-2 text-sm"
          >
            <ArrowRightLeft className="w-4 h-4" />
            <span>Record Contra Transfer</span>
          </button>
        </div>
      </div>

      {/* 5 Executive KPI Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {/* 1. Opening Balance */}
        <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl p-4 shadow-xl relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between text-xs text-[#9cbab6] font-semibold uppercase tracking-wider">
            <span>Opening Balance</span>
            <Calendar className="w-4 h-4 text-[#9cbab6]" />
          </div>
          <div className="mt-3">
            <p className="text-xs text-[#9cbab6]">As of {new Date(dateFrom).toLocaleDateString()}</p>
            <p className="text-xl font-bold font-mono text-[#e2f1ef] mt-0.5">
              Rs. {openingBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
          </div>
        </div>

        {/* 2. Total Inflow */}
        <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl p-4 shadow-xl relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between text-xs text-emerald-400 font-semibold uppercase tracking-wider">
            <span>Total Receipts / Inflow</span>
            <TrendingUp className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="mt-3">
            <p className="text-xs text-[#9cbab6]">Debits into Subledger</p>
            <p className="text-xl font-bold font-mono text-emerald-400 mt-0.5">
              +Rs. {totalInflow.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
          </div>
        </div>

        {/* 3. Total Outflow */}
        <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl p-4 shadow-xl relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between text-xs text-rose-400 font-semibold uppercase tracking-wider">
            <span>Total Payments / Outflow</span>
            <TrendingDown className="w-4 h-4 text-rose-400" />
          </div>
          <div className="mt-3">
            <p className="text-xs text-[#9cbab6]">Credits from Subledger</p>
            <p className="text-xl font-bold font-mono text-rose-400 mt-0.5">
              -Rs. {totalOutflow.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
          </div>
        </div>

        {/* 4. Net Movement */}
        <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl p-4 shadow-xl relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between text-xs text-[#38d4c5] font-semibold uppercase tracking-wider">
            <span>Net Movement</span>
            <ArrowRightLeft className="w-4 h-4 text-[#38d4c5]" />
          </div>
          <div className="mt-3">
            <p className="text-xs text-[#9cbab6]">Inflows minus Outflows</p>
            <p className={`text-xl font-bold font-mono mt-0.5 ${netMovement >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {netMovement >= 0 ? '+' : '-'}Rs. {Math.abs(netMovement).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
          </div>
        </div>

        {/* 5. Closing Balance */}
        <div className="bg-gradient-to-br from-[#0a2f2b] to-[#041a18] border border-[#38d4c5]/40 rounded-2xl p-4 shadow-2xl relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between text-xs text-[#38d4c5] font-semibold uppercase tracking-wider">
            <span>Closing Balance</span>
            {bookType === 'cash' ? <Wallet className="w-4 h-4 text-[#38d4c5]" /> : <Landmark className="w-4 h-4 text-[#38d4c5]" />}
          </div>
          <div className="mt-3">
            <p className="text-xs text-[#9cbab6]">As of {new Date(dateTo).toLocaleDateString()}</p>
            <p className="text-xl font-bold font-mono text-[#38d4c5] mt-0.5">
              Rs. {closingBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
          </div>
        </div>
      </div>

      {/* Control Filter Bar */}
      <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl p-4 shadow-xl space-y-4 backdrop-blur-md">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#164e48] pb-4">
          {/* Cash / Bank Mode Switcher */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                setBookType('cash')
                setSelectedAccountId('')
                navigate('/finance/cash-book')
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-xl transition-all ${
                bookType === 'cash'
                  ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-lg shadow-emerald-950/40 border border-emerald-400/40'
                  : 'bg-[#061e1c] text-[#9cbab6] hover:text-[#e2f1ef] border border-[#164e48]'
              }`}
            >
              <Wallet className="w-4 h-4" />
              Cash Book Subledger
            </button>
            <button
              onClick={() => {
                setBookType('bank')
                setSelectedAccountId('')
                navigate('/finance/bank-book')
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-xl transition-all ${
                bookType === 'bank'
                  ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-lg shadow-emerald-950/40 border border-emerald-400/40'
                  : 'bg-[#061e1c] text-[#9cbab6] hover:text-[#e2f1ef] border border-[#164e48]'
              }`}
            >
              <Landmark className="w-4 h-4" />
              Bank Book Subledger
            </button>
          </div>

          {/* Account Dropdown */}
          <div className="flex items-center gap-2">
            <label className="text-xs font-semibold text-[#9cbab6] uppercase tracking-wider whitespace-nowrap">
              Account:
            </label>
            <select
              value={activeAccountId}
              onChange={(e) => setSelectedAccountId(e.target.value)}
              className="px-3.5 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm font-medium text-[#e2f1ef] focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
              disabled={loadingAccounts}
            >
              {filteredAccounts.map((acc) => (
                <option key={acc.id} value={acc.id} className="bg-[#082321] text-[#e2f1ef]">
                  {acc.account_code} - {acc.account_name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Secondary Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
              Branch Filter
            </label>
            <div className="relative">
              <Building2 className="w-4 h-4 text-[#9cbab6] absolute left-3 top-1/2 -translate-y-1/2" />
              <select
                value={selectedBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value)}
                className="w-full pl-9 pr-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-[#e2f1ef] focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
              >
                <option value="all" className="bg-[#082321] text-[#e2f1ef]">All Branches (Consolidated)</option>
                {branches?.map((b) => (
                  <option key={b.id} value={b.id} className="bg-[#082321] text-[#e2f1ef]">
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
              From Date
            </label>
            <div className="relative">
              <Calendar className="w-4 h-4 text-[#9cbab6] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="w-full pl-9 pr-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-[#e2f1ef] focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
              To Date
            </label>
            <div className="relative">
              <Calendar className="w-4 h-4 text-[#9cbab6] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="w-full pl-9 pr-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-[#e2f1ef] focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
              Search Subledger
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-[#9cbab6] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search ref #, narration, branch..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-[#e2f1ef] placeholder-[#9cbab6]/50 focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Filter Chips */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#164e48]/60">
          <span className="text-xs font-semibold text-[#9cbab6] uppercase tracking-wider flex items-center gap-1 mr-1">
            <Filter className="w-3.5 h-3.5" />
            Filter By:
          </span>
          {[
            { id: 'all', label: 'All Transactions' },
            { id: 'receipts', label: 'Receipts & Inflows Only' },
            { id: 'payments', label: 'Payments & Outflows Only' },
            { id: 'contra', label: 'Contra Transfers (C)' },
          ].map((chip) => (
            <button
              key={chip.id}
              onClick={() => setTypeFilter(chip.id)}
              className={`px-3 py-1 rounded-lg text-xs font-medium transition-all ${
                typeFilter === chip.id
                  ? 'bg-[#164e48] text-[#38d4c5] border border-[#38d4c5]/40 font-semibold'
                  : 'bg-[#061e1c] text-[#9cbab6] hover:text-[#e2f1ef] border border-[#164e48]'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Subledger Transactions Table */}
      <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl shadow-xl overflow-hidden backdrop-blur-md">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between p-4 border-b border-[#164e48] gap-3">
          <div className="flex items-center gap-3">
            <div className="w-3 h-3 rounded-full bg-[#38d4c5] animate-pulse"></div>
            <div>
              <h2 className="text-base font-bold text-[#e2f1ef]">
                Chronological Entries: {ledgerReport?.account_name || (bookType === 'cash' ? 'Cash Account' : 'Bank Account')}
              </h2>
              <p className="text-xs text-[#9cbab6]">
                Code: {ledgerReport?.account_code || (bookType === 'cash' ? '1010' : '1020')} &bull; Showing {transactions.length} record(s)
              </p>
            </div>
          </div>

          <div className="text-xs text-[#9cbab6] font-mono bg-[#061e1c] px-3 py-1.5 rounded-lg border border-[#164e48]">
            Period: {new Date(dateFrom).toLocaleDateString()} &mdash; {new Date(dateTo).toLocaleDateString()}
          </div>
        </div>

        <div className="overflow-x-auto">
          {loadingLedger ? (
            <div className="text-center py-16 text-sm text-[#9cbab6] flex flex-col items-center gap-3">
              <RefreshCw className="w-6 h-6 animate-spin text-[#38d4c5]" />
              <span>Calculating continuous subledger running balances...</span>
            </div>
          ) : ledgerIsError ? (
            <div className="text-center py-12 text-sm text-rose-300 flex flex-col items-center gap-2">
              <AlertCircle className="w-7 h-7 text-rose-400" />
              <span className="font-semibold">Failed to load Cash / Bank Book subledger</span>
              <span className="text-xs text-rose-300/80">
                {ledgerError instanceof Error ? ledgerError.message : 'Unexpected database error'}
              </span>
            </div>
          ) : transactions.length === 0 ? (
            <div className="text-center py-16 text-sm text-[#9cbab6] flex flex-col items-center gap-3">
              <FileText className="w-8 h-8 text-[#9cbab6]/50" />
              <span>No subledger transactions recorded matching this period and filter.</span>
            </div>
          ) : (
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="border-b border-[#164e48] text-xs font-semibold uppercase text-[#9cbab6] tracking-wider bg-[#0a2f2b]/80">
                  <th className="py-3.5 px-4">Date</th>
                  <th className="py-3.5 px-4">Ref #</th>
                  <th className="py-3.5 px-4">Type</th>
                  <th className="py-3.5 px-4">Branch</th>
                  <th className="py-3.5 px-4">Particulars / Narration</th>
                  <th className="py-3.5 px-4 text-right">Inflow (Debit)</th>
                  <th className="py-3.5 px-4 text-right">Outflow (Credit)</th>
                  <th className="py-3.5 px-4 text-right">Running Balance</th>
                  <th className="py-3.5 px-4 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#164e48]/60">
                {/* Opening balance indicator row */}
                <tr className="bg-[#0c2f2c]/40 font-mono text-xs">
                  <td className="py-2.5 px-4 text-[#9cbab6]">{dateFrom}</td>
                  <td className="py-2.5 px-4 text-[#38d4c5] font-semibold">OPENING</td>
                  <td className="py-2.5 px-4 text-[#9cbab6] uppercase">B/FWD</td>
                  <td className="py-2.5 px-4 text-[#9cbab6]">System Initial</td>
                  <td className="py-2.5 px-4 text-[#e2f1ef] italic">Opening Balance Brought Forward</td>
                  <td className="py-2.5 px-4 text-right text-gray-500">&mdash;</td>
                  <td className="py-2.5 px-4 text-right text-gray-500">&mdash;</td>
                  <td className="py-2.5 px-4 text-right font-bold text-[#e2f1ef]">
                    Rs. {openingBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                  <td className="py-2.5 px-4 text-center text-gray-500">&mdash;</td>
                </tr>

                {transactions.map((t) => {
                  const isInflow = Number(t.inflow) > 0
                  const isOutflow = Number(t.outflow) > 0
                  const isContra = (t.entry_type || '').includes('contra')

                  return (
                    <tr key={t.id} className="hover:bg-[#0c2f2c]/50 transition-colors">
                      <td className="py-3.5 px-4 text-[#9cbab6] whitespace-nowrap font-mono text-xs">
                        {t.entry_date}
                      </td>
                      <td className="py-3.5 px-4 font-mono font-semibold text-[#38d4c5] whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          {isContra && (
                            <span className="w-5 h-5 rounded-full bg-teal-900/60 text-teal-300 border border-teal-500/40 text-[10px] font-bold flex items-center justify-center shrink-0" title="Contra Entry (C)">
                              C
                            </span>
                          )}
                          <span>{t.reference_number}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className={`capitalize px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                          isContra
                            ? 'bg-teal-950/80 text-teal-300 border-teal-700/50'
                            : isInflow
                            ? 'bg-emerald-950/80 text-emerald-300 border-emerald-700/50'
                            : 'bg-rose-950/80 text-rose-300 border-rose-700/50'
                        }`}>
                          {(t.entry_type || 'transaction').replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-[#9cbab6] text-xs whitespace-nowrap">
                        {t.branch_name || 'Colombo Main Branch'}
                      </td>
                      <td className="py-3.5 px-4 text-[#e2f1ef] max-w-sm truncate" title={t.narration}>
                        {t.narration}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-medium whitespace-nowrap">
                        {isInflow ? (
                          <span className="inline-flex items-center gap-1 text-emerald-400">
                            <ArrowDownLeft className="w-3.5 h-3.5" />
                            Rs. {Number(t.inflow).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        ) : (
                          <span className="text-[#9cbab6]/40">&mdash;</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-medium whitespace-nowrap">
                        {isOutflow ? (
                          <span className="inline-flex items-center gap-1 text-rose-400">
                            <ArrowUpRight className="w-3.5 h-3.5" />
                            Rs. {Number(t.outflow).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        ) : (
                          <span className="text-[#9cbab6]/40">&mdash;</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-bold text-[#e2f1ef] whitespace-nowrap">
                        Rs. {Number(t.running_balance).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className="py-3.5 px-4 text-center whitespace-nowrap">
                        <button
                          onClick={() => setSelectedTxForDetail(t)}
                          className="px-2.5 py-1 rounded-lg bg-[#061e1c] hover:bg-[#164e48] text-[#38d4c5] border border-[#164e48] transition-all text-xs font-medium inline-flex items-center gap-1"
                          title="View Transaction Slip"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Slip</span>
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-[#164e48] bg-[#0a2f2b]/90 font-mono text-xs font-bold">
                  <td colSpan={5} className="py-3.5 px-4 text-right uppercase text-[#9cbab6]">
                    Period Totals & Net Position:
                  </td>
                  <td className="py-3.5 px-4 text-right text-emerald-400">
                    +Rs. {totalInflow.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                  <td className="py-3.5 px-4 text-right text-rose-400">
                    -Rs. {totalOutflow.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                  <td className="py-3.5 px-4 text-right text-[#38d4c5] text-sm">
                    Rs. {closingBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          )}
        </div>
      </div>

      {/* Record Contra Transfer Modal */}
      {isContraModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#082321] border border-[#164e48] w-full max-w-lg rounded-2xl p-6 shadow-2xl space-y-5 text-[#e2f1ef] relative">
            <div className="flex items-center justify-between border-b border-[#164e48] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#0c2f2c] border border-[#38d4c5]/40 flex items-center justify-center text-[#38d4c5]">
                  <ArrowRightLeft className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold">Record Cash / Bank Contra Transfer</h3>
                  <p className="text-xs text-[#9cbab6]">Double-entry internal transfer between cash & bank</p>
                </div>
              </div>
              <button
                onClick={() => setIsContraModalOpen(false)}
                className="p-1.5 text-[#9cbab6] hover:text-[#e2f1ef] rounded-lg hover:bg-[#0c2f2c] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleContraSubmit} className="space-y-4 text-sm">
              <div>
                <label className="block text-xs font-semibold text-[#9cbab6] uppercase tracking-wider mb-1.5">
                  Transfer Direction
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setContraDirection('cash_to_bank')
                      setContraNarration('Cash Deposited to Commercial Bank Operating A/C')
                    }}
                    className={`p-3 rounded-xl border text-left text-xs transition-all ${
                      contraDirection === 'cash_to_bank'
                        ? 'bg-[#164e48] border-[#38d4c5] text-[#38d4c5] font-semibold'
                        : 'bg-[#061e1c] border-[#164e48] text-[#9cbab6]'
                    }`}
                  >
                    <p className="font-bold text-sm text-[#e2f1ef] mb-0.5">Cash &rarr; Bank</p>
                    <p className="text-[11px] text-[#9cbab6]">Deposit cash into bank</p>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setContraDirection('bank_to_cash')
                      setContraNarration('Cash Withdrawn from Commercial Bank Operating A/C')
                    }}
                    className={`p-3 rounded-xl border text-left text-xs transition-all ${
                      contraDirection === 'bank_to_cash'
                        ? 'bg-[#164e48] border-[#38d4c5] text-[#38d4c5] font-semibold'
                        : 'bg-[#061e1c] border-[#164e48] text-[#9cbab6]'
                    }`}
                  >
                    <p className="font-bold text-sm text-[#e2f1ef] mb-0.5">Bank &rarr; Cash</p>
                    <p className="text-[11px] text-[#9cbab6]">Withdraw cash from bank</p>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                    Transfer Date
                  </label>
                  <input
                    type="date"
                    value={contraDate}
                    onChange={(e) => setContraDate(e.target.value)}
                    className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-[#e2f1ef] focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                    Reference #
                  </label>
                  <input
                    type="text"
                    value={contraRef}
                    onChange={(e) => setContraRef(e.target.value)}
                    className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm font-mono text-[#38d4c5] focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                  Transfer Amount (LKR)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-[#9cbab6]">Rs.</span>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    value={contraAmount}
                    onChange={(e) => setContraAmount(e.target.value ? Number(e.target.value) : '')}
                    placeholder="0.00"
                    className="w-full pl-10 pr-3 py-2.5 bg-[#061e1c] border border-[#164e48] rounded-xl text-base font-mono font-bold text-[#38d4c5] focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                    required
                  />
                </div>
                {Number(contraAmount) > 0 && (
                  <p className="text-[11px] text-[#9cbab6] mt-1 italic">
                    {numberToWords(Number(contraAmount))}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                  Branch / Operating Unit
                </label>
                <select
                  value={contraBranch}
                  onChange={(e) => setContraBranch(e.target.value)}
                  className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-[#e2f1ef] focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                >
                  <option value="Colombo Main Branch" className="bg-[#082321]">Colombo Main Branch</option>
                  <option value="Kandy Branch" className="bg-[#082321]">Kandy Branch</option>
                  <option value="Head Office" className="bg-[#082321]">Head Office</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                  Narration / Notes
                </label>
                <textarea
                  value={contraNarration}
                  onChange={(e) => setContraNarration(e.target.value)}
                  placeholder="e.g. Daily cash drawer banking into Commercial Bank"
                  rows={2}
                  className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-[#e2f1ef] placeholder-[#9cbab6]/50 focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                />
              </div>

              <div className="bg-[#0a2f2b]/60 border border-[#164e48] rounded-xl p-3 text-xs text-[#9cbab6] space-y-1">
                <p className="font-semibold text-[#38d4c5] flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4" /> Double-Entry General Ledger Impact:
                </p>
                {contraDirection === 'cash_to_bank' ? (
                  <>
                    <p>&bull; <strong className="text-emerald-400">Debit (Dr):</strong> Bank Operating A/C (GL 1020) +Rs. {Number(contraAmount || 0).toLocaleString()}</p>
                    <p>&bull; <strong className="text-rose-400">Credit (Cr):</strong> Cash in Hand (GL 1010) -Rs. {Number(contraAmount || 0).toLocaleString()}</p>
                  </>
                ) : (
                  <>
                    <p>&bull; <strong className="text-emerald-400">Debit (Dr):</strong> Cash in Hand (GL 1010) +Rs. {Number(contraAmount || 0).toLocaleString()}</p>
                    <p>&bull; <strong className="text-rose-400">Credit (Cr):</strong> Bank Operating A/C (GL 1020) -Rs. {Number(contraAmount || 0).toLocaleString()}</p>
                  </>
                )}
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#164e48]">
                <button
                  type="button"
                  onClick={() => setIsContraModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-[#061e1c] text-[#9cbab6] hover:text-[#e2f1ef] border border-[#164e48] text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={contraMutation.isPending}
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white font-semibold shadow-lg shadow-teal-950/50 flex items-center gap-2 text-sm"
                >
                  {contraMutation.isPending && <RefreshCw className="w-4 h-4 animate-spin" />}
                  <span>Post Contra Entry</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Transaction Detail Slip Modal */}
      {selectedTxForDetail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#082321] border border-[#164e48] w-full max-w-lg rounded-2xl p-6 shadow-2xl space-y-5 text-[#e2f1ef] relative">
            <div className="flex items-center justify-between border-b border-[#164e48] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#0c2f2c] border border-[#38d4c5]/40 flex items-center justify-center text-[#38d4c5]">
                  <FileText className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold">Subledger Transaction Slip</h3>
                  <p className="text-xs text-[#9cbab6] font-mono">{selectedTxForDetail.reference_number}</p>
                </div>
              </div>
              <button
                onClick={() => setSelectedTxForDetail(null)}
                className="p-1.5 text-[#9cbab6] hover:text-[#e2f1ef] rounded-lg hover:bg-[#0c2f2c] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3 bg-[#061e1c] p-3 rounded-xl border border-[#164e48]">
                <div>
                  <p className="text-[#9cbab6] uppercase">Posting Date</p>
                  <p className="font-mono font-semibold text-sm text-[#e2f1ef] mt-0.5">{selectedTxForDetail.entry_date}</p>
                </div>
                <div>
                  <p className="text-[#9cbab6] uppercase">Transaction Type</p>
                  <p className="font-semibold text-sm text-[#38d4c5] capitalize mt-0.5">
                    {(selectedTxForDetail.entry_type || '').replace(/_/g, ' ')}
                  </p>
                </div>
                <div>
                  <p className="text-[#9cbab6] uppercase">Branch</p>
                  <p className="font-semibold text-[#e2f1ef] mt-0.5">{selectedTxForDetail.branch_name || 'Colombo Main Branch'}</p>
                </div>
                <div>
                  <p className="text-[#9cbab6] uppercase">Running Balance After</p>
                  <p className="font-mono font-bold text-sm text-[#38d4c5] mt-0.5">
                    Rs. {Number(selectedTxForDetail.running_balance).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </p>
                </div>
              </div>

              <div>
                <p className="text-[#9cbab6] uppercase text-[11px] mb-1">Particulars / Narration</p>
                <div className="p-3 bg-[#061e1c] rounded-xl border border-[#164e48] text-sm text-[#e2f1ef]">
                  {selectedTxForDetail.narration}
                </div>
              </div>

              <div className="bg-[#0a2f2b]/70 border border-[#164e48] rounded-xl p-3.5 flex items-center justify-between">
                <div>
                  <p className="text-[11px] text-[#9cbab6] uppercase">Amount Impact</p>
                  <p className="text-xl font-mono font-bold mt-0.5">
                    {Number(selectedTxForDetail.inflow) > 0 ? (
                      <span className="text-emerald-400">
                        +Rs. {Number(selectedTxForDetail.inflow).toLocaleString('en-US', { minimumFractionDigits: 2 })} (Debit)
                      </span>
                    ) : (
                      <span className="text-rose-400">
                        -Rs. {Number(selectedTxForDetail.outflow).toLocaleString('en-US', { minimumFractionDigits: 2 })} (Credit)
                      </span>
                    )}
                  </p>
                  <p className="text-[11px] text-[#9cbab6] italic mt-1">
                    {numberToWords(Number(selectedTxForDetail.inflow || selectedTxForDetail.outflow))}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#164e48]">
              <button
                onClick={() => setSelectedTxForDetail(null)}
                className="px-4 py-2 rounded-xl bg-[#061e1c] text-[#9cbab6] hover:text-[#e2f1ef] border border-[#164e48] text-sm"
              >
                Close
              </button>
              <button
                onClick={() => window.print()}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white font-semibold flex items-center gap-2 text-sm shadow-lg shadow-teal-950/40"
              >
                <Printer className="w-4 h-4" />
                <span>Print Voucher Slip</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          PRINTABLE TEMPLATE: Statement of Cash/Bank Subledger
      ───────────────────────────────────────────────────────────── */}
      <div id="cash-book-statement-printable" className="hidden">
        <div style={{ fontFamily: 'Arial, sans-serif', color: '#000', padding: '15mm' }}>
          {/* Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '2px solid #000', paddingBottom: '12px', marginBottom: '16px' }}>
            <div>
              <h1 style={{ fontSize: '20px', fontWeight: 'bold', margin: 0, textTransform: 'uppercase' }}>
                Baby Bloom (Pvt) Ltd
              </h1>
              <p style={{ margin: '2px 0', fontSize: '11px', color: '#444' }}>
                45/A Galle Road, Colombo 03, Sri Lanka &bull; Tel: +94 11 234 5678
              </p>
              <h2 style={{ fontSize: '14px', fontWeight: 'bold', margin: '8px 0 0', textTransform: 'uppercase', letterSpacing: '1px' }}>
                {bookType === 'cash' ? 'Cash Book' : 'Bank Book'} Subledger Statement
              </h2>
            </div>
            <div style={{ textAlign: 'right', fontSize: '11px' }}>
              <p style={{ margin: '2px 0' }}><strong>Account Code:</strong> {ledgerReport?.account_code || (bookType === 'cash' ? '1010' : '1020')}</p>
              <p style={{ margin: '2px 0' }}><strong>Account Name:</strong> {ledgerReport?.account_name}</p>
              <p style={{ margin: '2px 0' }}><strong>Period:</strong> {dateFrom} to {dateTo}</p>
              <p style={{ margin: '2px 0' }}><strong>Printed On:</strong> {new Date().toLocaleString()}</p>
            </div>
          </div>

          {/* KPI Summary strip */}
          <div style={{ display: 'flex', justifyContent: 'space-between', background: '#f5f5f5', border: '1px solid #ddd', padding: '8px 12px', marginBottom: '16px', fontSize: '11px' }}>
            <div><strong>Opening Balance:</strong> LKR {openingBalance.toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
            <div><strong>Total Inflow (Dr):</strong> LKR {totalInflow.toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
            <div><strong>Total Outflow (Cr):</strong> LKR {totalOutflow.toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
            <div><strong>Closing Balance:</strong> LKR {closingBalance.toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
          </div>

          {/* Audit Ledger Table */}
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10px', marginBottom: '24px' }}>
            <thead>
              <tr style={{ background: '#e5e5e5', borderBottom: '1.5px solid #000' }}>
                <th style={{ padding: '6px 4px', textAlign: 'left', width: '12%' }}>Date</th>
                <th style={{ padding: '6px 4px', textAlign: 'left', width: '15%' }}>Ref #</th>
                <th style={{ padding: '6px 4px', textAlign: 'left', width: '12%' }}>Type</th>
                <th style={{ padding: '6px 4px', textAlign: 'left', width: '31%' }}>Narration / Particulars</th>
                <th style={{ padding: '6px 4px', textAlign: 'right', width: '10%' }}>Inflow (Dr)</th>
                <th style={{ padding: '6px 4px', textAlign: 'right', width: '10%' }}>Outflow (Cr)</th>
                <th style={{ padding: '6px 4px', textAlign: 'right', width: '10%' }}>Balance</th>
              </tr>
            </thead>
            <tbody>
              <tr style={{ borderBottom: '1px solid #ddd', fontStyle: 'italic', background: '#fafafa' }}>
                <td style={{ padding: '5px 4px' }}>{dateFrom}</td>
                <td style={{ padding: '5px 4px', fontWeight: 'bold' }}>OPENING</td>
                <td style={{ padding: '5px 4px' }}>B/FWD</td>
                <td style={{ padding: '5px 4px' }}>Opening Balance Brought Forward</td>
                <td style={{ padding: '5px 4px', textAlign: 'right' }}>&mdash;</td>
                <td style={{ padding: '5px 4px', textAlign: 'right' }}>&mdash;</td>
                <td style={{ padding: '5px 4px', textAlign: 'right', fontWeight: 'bold' }}>
                  {openingBalance.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </td>
              </tr>
              {transactions.map((t) => (
                <tr key={t.id} style={{ borderBottom: '1px solid #eee' }}>
                  <td style={{ padding: '5px 4px' }}>{t.entry_date}</td>
                  <td style={{ padding: '5px 4px', fontFamily: 'monospace', fontWeight: 'bold' }}>{t.reference_number}</td>
                  <td style={{ padding: '5px 4px', textTransform: 'capitalize' }}>{(t.entry_type || '').replace(/_/g, ' ')}</td>
                  <td style={{ padding: '5px 4px' }}>{t.narration}</td>
                  <td style={{ padding: '5px 4px', textAlign: 'right' }}>
                    {Number(t.inflow) > 0 ? Number(t.inflow).toLocaleString('en-US', { minimumFractionDigits: 2 }) : '-'}
                  </td>
                  <td style={{ padding: '5px 4px', textAlign: 'right' }}>
                    {Number(t.outflow) > 0 ? Number(t.outflow).toLocaleString('en-US', { minimumFractionDigits: 2 }) : '-'}
                  </td>
                  <td style={{ padding: '5px 4px', textAlign: 'right', fontWeight: 'bold' }}>
                    {Number(t.running_balance).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr style={{ borderTop: '2px solid #000', fontWeight: 'bold', background: '#f5f5f5' }}>
                <td colSpan={4} style={{ padding: '6px 4px', textAlign: 'right' }}>CLOSING BALANCE:</td>
                <td style={{ padding: '6px 4px', textAlign: 'right' }}>{totalInflow.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                <td style={{ padding: '6px 4px', textAlign: 'right' }}>{totalOutflow.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                <td style={{ padding: '6px 4px', textAlign: 'right' }}>{closingBalance.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
              </tr>
            </tfoot>
          </table>

          {/* Signature block */}
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '48px', paddingTop: '16px', fontSize: '11px' }}>
            <div style={{ textAlign: 'center', width: '28%' }}>
              <div style={{ borderTop: '1px dashed #000', paddingTop: '4px' }}>Prepared By (Accounts Officer)</div>
            </div>
            <div style={{ textAlign: 'center', width: '28%' }}>
              <div style={{ borderTop: '1px dashed #000', paddingTop: '4px' }}>Verified By (Internal Auditor)</div>
            </div>
            <div style={{ textAlign: 'center', width: '28%' }}>
              <div style={{ borderTop: '1px dashed #000', paddingTop: '4px' }}>Authorized Signatory (CFO)</div>
            </div>
          </div>
        </div>
      </div>

      {/* ─────────────────────────────────────────────────────────────
          PRINTABLE TEMPLATE: Voucher Slip
      ───────────────────────────────────────────────────────────── */}
      {selectedTxForDetail && (
        <div id="cash-book-voucher-printable" className="hidden">
          <div style={{ fontFamily: 'Arial, sans-serif', color: '#000', padding: '15mm', border: '2px solid #333' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '2px solid #000', paddingBottom: '10px' }}>
              <div>
                <h2 style={{ fontSize: '18px', fontWeight: 'bold', margin: 0 }}>BABY BLOOM (PVT) LTD</h2>
                <p style={{ margin: '2px 0', fontSize: '11px' }}>45/A Galle Road, Colombo 03 &bull; Tel: +94 11 234 5678</p>
                <h3 style={{ fontSize: '13px', fontWeight: 'bold', margin: '6px 0 0', textTransform: 'uppercase' }}>
                  {selectedTxForDetail.entry_type.includes('contra') ? 'CONTRA TRANSFER VOUCHER' : 'SUBLEDGER TRANSACTION VOUCHER'}
                </h3>
              </div>
              <div style={{ textAlign: 'right', fontSize: '11px' }}>
                <p style={{ margin: '2px 0' }}><strong>Voucher Ref:</strong> {selectedTxForDetail.reference_number}</p>
                <p style={{ margin: '2px 0' }}><strong>Date:</strong> {selectedTxForDetail.entry_date}</p>
                <p style={{ margin: '2px 0' }}><strong>Branch:</strong> {selectedTxForDetail.branch_name || 'Colombo Main Branch'}</p>
              </div>
            </div>

            <div style={{ margin: '20px 0', padding: '12px', background: '#f5f5f5', border: '1px solid #ccc' }}>
              <p style={{ margin: '4px 0', fontSize: '12px' }}>
                <strong>Account:</strong> {ledgerReport?.account_code} &mdash; {ledgerReport?.account_name}
              </p>
              <p style={{ margin: '4px 0', fontSize: '12px' }}>
                <strong>Particulars:</strong> {selectedTxForDetail.narration}
              </p>
              <p style={{ margin: '4px 0', fontSize: '14px', fontWeight: 'bold' }}>
                <strong>Amount:</strong> LKR {Number(selectedTxForDetail.inflow || selectedTxForDetail.outflow).toLocaleString('en-US', { minimumFractionDigits: 2 })}
              </p>
              <p style={{ margin: '4px 0', fontSize: '11px', fontStyle: 'italic' }}>
                <strong>Amount in Words:</strong> {numberToWords(Number(selectedTxForDetail.inflow || selectedTxForDetail.outflow))}
              </p>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '60px', fontSize: '11px' }}>
              <div style={{ textAlign: 'center', width: '30%', borderTop: '1px solid #000', paddingTop: '4px' }}>
                Prepared By
              </div>
              <div style={{ textAlign: 'center', width: '30%', borderTop: '1px solid #000', paddingTop: '4px' }}>
                Checked & Verified By
              </div>
              <div style={{ textAlign: 'center', width: '30%', borderTop: '1px solid #000', paddingTop: '4px' }}>
                Authorized Officer
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
