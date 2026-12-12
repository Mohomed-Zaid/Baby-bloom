import React, { useState, useMemo, useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Plus,
  RefreshCw,
  Search,
  CheckCircle2,
  TrendingDown,
  TrendingUp,
  X,
  Building2,
  CreditCard,
  User,
  ArrowDownRight,
  ArrowUpRight,
  Printer,
  DollarSign,
  Download,
  AlertCircle,
  Receipt,
  Coins,
  Wallet,
  BookOpenCheck,
  Truck,
} from 'lucide-react'
import {
  fetchIncomeExpenseEntries,
  createAndPostIncomeExpense,
  fetchCashAndBankAccounts,
  fetchChartOfAccounts,
} from '../services/financeService'
import { fetchBranchesLookup } from '../services/orderService'
import { requireSupabase } from '../services/client'
import { useBranchStore } from '../stores/branchStore'
import { formatLkr } from '../lib/currency'
import { formatBusinessDate } from '../lib/dates'
import { getErrorMessage } from '../lib/errors'

// Convert numbers to Sri Lankan English words for voucher print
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

type IncomeExpenseEntryItem = {
  id: string
  entry_number: string
  entry_date: string
  transaction_type: 'expense' | 'income'
  amount: number
  payee_or_payer: string
  payment_mode: string
  status: string
  reference_number?: string
  notes?: string
  branch?: { id: string; name: string }
  category_account?: { id: string; account_name: string; account_code: string }
  paid_through_account?: { id: string; account_name: string; account_code: string }
}

export function DirectIncomeExpensePage() {
  const queryClient = useQueryClient()
  const location = useLocation()

  // Initialize active tab from location pathname if applicable
  const [activeTab, setActiveTab] = useState<'all' | 'expense' | 'income'>(() => {
    if (location.pathname.includes('expense')) return 'expense'
    if (location.pathname.includes('income') && !location.pathname.includes('direct-income-expenses')) return 'income'
    return 'all'
  })
  useEffect(() => {
    void Promise.resolve().then(() => {
      if (location.pathname.includes('expense')) {
        setActiveTab('expense')
      } else if (location.pathname.includes('income') && !location.pathname.includes('direct-income-expenses')) {
        setActiveTab('income')
      }
    })
  }, [location.pathname])

  const [search, setSearch] = useState('')
  const [modeFilter, setModeFilter] = useState<string>('all')

  // Create Voucher Modal
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [transactionType, setTransactionType] = useState<'expense' | 'income'>('expense')
  const [branchId, setBranchId] = useState('')
  const [categoryAccountId, setCategoryAccountId] = useState('')
  const [paidThroughAccountId, setPaidThroughAccountId] = useState('')
  const [amount, setAmount] = useState<number>(0)
  const [payeeOrPayer, setPayeeOrPayer] = useState('')
  const [paymentMode, setPaymentMode] = useState<'cash' | 'bank_transfer' | 'cheque' | 'card'>('cash')
  const [referenceNumber, setReferenceNumber] = useState('')
  const [notes, setNotes] = useState('')

  // Printable Voucher Preview State
  const [printedVoucher, setPrintedVoucher] = useState<IncomeExpenseEntryItem | null>(null)

  // Toast Notification State
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null)
  const showToast = (text: string, type: 'success' | 'error' | 'info' = 'success') => {
    setToastMessage({ text, type })
    setTimeout(() => setToastMessage(null), 3500)
  }

  // Lookups
  const storeBranchId = useBranchStore((s) => s.branchId)
  const { data: branches } = useQuery({
    queryKey: ['direct-ie-branches'],
    queryFn: fetchBranchesLookup,
  })

  const { data: coa } = useQuery({
    queryKey: ['chart-of-accounts'],
    queryFn: () => fetchChartOfAccounts(false),
    staleTime: 0,
    refetchOnMount: 'always',
  })

  const { data: cashBankAccounts } = useQuery({
    queryKey: ['cash-bank-accounts'],
    queryFn: fetchCashAndBankAccounts,
    staleTime: 0,
    refetchOnMount: 'always',
  })

  // Filter COA categories based on selected transaction type
  const categoryAccounts = useMemo(() => {
    return (coa || []).filter((acc) => {
      if (transactionType === 'expense') {
        return (
          acc.account_type === 'expense' ||
          acc.subtype === 'operating_expense' ||
          acc.subtype === 'admin_expense'
        )
      } else {
        return (
          acc.account_type === 'income' ||
          acc.subtype === 'direct_income' ||
          acc.subtype === 'indirect_income'
        )
      }
    })
  }, [coa, transactionType])

  // Live Supabase Realtime subscription for Direct Income & Expense Vouchers
  useEffect(() => {
    let client: ReturnType<typeof requireSupabase>
    try {
      client = requireSupabase()
    } catch (err) {
      console.error('Realtime income_and_expense_entries init failed:', err)
      return
    }
    const channel = client
      .channel('income-expense-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'income_and_expense_entries' },
        () => {
          void queryClient.invalidateQueries({ queryKey: ['income-expense-entries'] })
          void queryClient.invalidateQueries({ queryKey: ['cash-bank-ledger'] })
          void queryClient.invalidateQueries({ queryKey: ['general-ledger-report'] })
        }
      )
      .subscribe()

    return () => {
      void client.removeChannel(channel)
    }
  }, [queryClient])

  // Entries Query (always fetch all types so KPIs and tab badges stay accurate)
  const {
    data: entries,
    isLoading,
    refetch,
    isRefetching,
  } = useQuery({
    queryKey: ['income-expense-entries'],
    queryFn: () => fetchIncomeExpenseEntries(undefined, 200),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  })

  // Mutation
  const voucherMutation = useMutation({
    mutationFn: (payload: Parameters<typeof createAndPostIncomeExpense>[0]) =>
      createAndPostIncomeExpense(payload),
    onSuccess: (res) => {
      const keys = [
        'income-expense-entries',
        'cash-bank-ledger',
        'cash-bank-accounts',
        'general-ledger-report',
        'gl-summary-by-account',
        'chart-of-accounts',
        'coa-accounts',
        'report-trial-balance',
        'report-profit-loss',
        'report-expense-summary',
        'day-book-balance-report',
        'cheques',
        'audit-trail',
        'dashboard-summary',
      ]
      keys.forEach((key) => queryClient.invalidateQueries({ queryKey: [key] }))
      if (activeTab !== 'all' && activeTab !== transactionType) {
        setActiveTab(transactionType)
      }
      setIsModalOpen(false)
      setCategoryAccountId('')
      setPaidThroughAccountId('')
      setAmount(0)
      setPayeeOrPayer('')
      setReferenceNumber('')
      setNotes('')
      showToast(`Voucher #${res.entry_number} posted with balanced GL double entries!`, 'success')
    },
    onError: (err: unknown) => {
      showToast(getErrorMessage(err), 'error')
    },
  })

  const activeBranchId = branchId || storeBranchId || (branches?.[0]?.id ?? '')

  const handleOpenModal = (type: 'expense' | 'income') => {
    setTransactionType(type)
    setCategoryAccountId('')
    setPaidThroughAccountId(cashBankAccounts?.[0]?.id ?? '')
    setAmount(0)
    setPayeeOrPayer('')
    setReferenceNumber('')
    setNotes('')
    setIsModalOpen(true)
  }

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeBranchId) {
      showToast('Please select a branch', 'error')
      return
    }
    if (!categoryAccountId) {
      showToast('Please select an account category', 'error')
      return
    }
    if (!paidThroughAccountId) {
      showToast('Please select a paid-through (Cash / Bank) account', 'error')
      return
    }
    if (amount <= 0) {
      showToast('Amount must be greater than 0', 'error')
      return
    }
    if (!payeeOrPayer.trim()) {
      showToast('Payee / Payer name is required', 'error')
      return
    }

    voucherMutation.mutate({
      branch_id: activeBranchId,
      transaction_type: transactionType,
      category_account_id: categoryAccountId,
      paid_through_account_id: paidThroughAccountId,
      amount,
      payee_or_payer: payeeOrPayer.trim(),
      payment_mode: paymentMode,
      reference_number: referenceNumber.trim() || undefined,
      notes: notes.trim() || undefined,
    })
  }

  // Summary Metrics
  const totalExpense = useMemo(() => {
    return (entries || [])
      .filter((e) => e.transaction_type === 'expense')
      .reduce((sum, e) => sum + Number(e.amount), 0)
  }, [entries])

  const totalIncome = useMemo(() => {
    return (entries || [])
      .filter((e) => e.transaction_type === 'income')
      .reduce((sum, e) => sum + Number(e.amount), 0)
  }, [entries])

  const netCashflow = totalIncome - totalExpense
  const totalCount = entries?.length || 0
  const avgVoucher = totalCount > 0 ? (totalExpense + totalIncome) / totalCount : 0

  // Filtered entries
  const filteredEntries = useMemo(() => {
    return (entries || []).filter((e) => {
      if (activeTab !== 'all' && e.transaction_type !== activeTab) return false
      if (modeFilter !== 'all' && e.payment_mode !== modeFilter) return false
      if (search.trim()) {
        const term = search.toLowerCase()
        const matchNo = e.entry_number.toLowerCase().includes(term)
        const matchPayee = e.payee_or_payer.toLowerCase().includes(term)
        const matchCategory =
          e.category_account?.account_name && e.category_account.account_name.toLowerCase().includes(term)
        const matchRef = e.reference_number && e.reference_number.toLowerCase().includes(term)
        if (!matchNo && !matchPayee && !matchCategory && !matchRef) return false
      }
      return true
    })
  }, [entries, activeTab, modeFilter, search])

  // Export to CSV
  const handleExportCsv = () => {
    if (filteredEntries.length === 0) {
      showToast('No vouchers to export', 'error')
      return
    }
    const headers = [
      'Voucher #',
      'Date',
      'Type',
      'Category Account',
      'Paid Through Account',
      'Payee / Payer',
      'Payment Mode',
      'Amount (LKR)',
      'Reference #',
      'Status',
    ]
    const rows = filteredEntries.map((e) => [
      `"${e.entry_number}"`,
      e.entry_date,
      e.transaction_type.toUpperCase(),
      `"${e.category_account?.account_name || ''}"`,
      `"${e.paid_through_account?.account_name || ''}"`,
      `"${e.payee_or_payer.replace(/"/g, '""')}"`,
      e.payment_mode,
      e.amount,
      `"${e.reference_number || ''}"`,
      e.status,
    ])
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const encodedUri = encodeURI(csvContent)
    const link = document.createElement('a')
    link.setAttribute('href', encodedUri)
    link.setAttribute('download', `Direct_Income_Expense_${new Date().toISOString().slice(0, 10)}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    showToast('Direct income & expense log exported to CSV')
  }

  return (
    <div
      className="min-h-screen text-[#e2f1ef] p-6 space-y-6"
      style={{
        background: 'radial-gradient(circle at 50% 20%, #0e3b37 0%, #082321 55%, #031413 100%)',
      }}
    >
      {/* ── TOAST NOTIFICATION ──────────────────────────────────────────────── */}
      {toastMessage && (
        <div
          className={`fixed top-4 right-4 z-50 px-4 py-3 rounded-xl border shadow-xl flex items-center gap-3 transition-all duration-300 no-print ${
            toastMessage.type === 'error'
              ? 'bg-[#1e0a0f] border-[#5e1624] text-[#f43f5e]'
              : toastMessage.type === 'info'
              ? 'bg-[#042028] border-[#0c4a6e] text-[#38bdf8]'
              : 'bg-[#062320] border-[#164e48] text-[#38d4c5]'
          }`}
        >
          {toastMessage.type === 'error' ? (
            <AlertCircle className="w-5 h-5 shrink-0" />
          ) : (
            <CheckCircle2 className="w-5 h-5 shrink-0" />
          )}
          <span className="text-sm font-medium">{toastMessage.text}</span>
          <button onClick={() => setToastMessage(null)} className="text-[#8fa89e] hover:text-white ml-2">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ── SUB-NAVIGATION BAR ─────────────────────────────────────────────── */}
      <div className="bg-[#031413]/85 backdrop-blur-md border border-[#164e48] rounded-2xl px-5 py-3 shadow-lg flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-2 overflow-x-auto py-1 scrollbar-none">
          <Link
            to="/finance/income"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all bg-[#0d332e] text-[#38d4c5] border border-[#1b5e56] shadow-sm"
          >
            <Wallet className="w-3.5 h-3.5 text-[#38d4c5]" />
            Direct Income &amp; Expenses
          </Link>

          <Link
            to="/finance/petty-cash"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <Coins className="w-3.5 h-3.5 text-[#a78bfa]" />
            Petty Cash &amp; Imprest
          </Link>

          <Link
            to="/finance/cash-book"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <Wallet className="w-3.5 h-3.5 text-[#5ec99a]" />
            Cash Book (GL)
          </Link>

          <Link
            to="/finance/bank-book"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <Building2 className="w-3.5 h-3.5 text-[#38bdf8]" />
            Bank Book (GL)
          </Link>

          <Link
            to="/finance/bank-reconciliation"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#fbbf24]" />
            Bank Reconciliation
          </Link>

          <Link
            to="/finance/general-ledger"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <BookOpenCheck className="w-3.5 h-3.5 text-[#5ec99a]" />
            General Ledger
          </Link>

          <Link
            to="/finance/journals"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <Receipt className="w-3.5 h-3.5 text-[#818cf8]" />
            Journal Entries
          </Link>

          <Link
            to="/banking/cheques"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <CreditCard className="w-3.5 h-3.5 text-[#fbbf24]" />
            Cheques &amp; Bank Cards
          </Link>

          <Link
            to="/finance/receivables"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <DollarSign className="w-3.5 h-3.5 text-[#38d4c5]" />
            Customer Receivables (AR)
          </Link>

          <Link
            to="/finance/payables"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <Truck className="w-3.5 h-3.5 text-[#fbbf24]" />
            Vendor Payables (AP)
          </Link>
        </div>

        {/* Right side live cash impact pill */}
        <div className="flex items-center gap-2 text-[11px] font-mono">
          <span className="px-2.5 py-1 rounded-xl bg-[#082824] border border-[#164e48] text-[#34d399] font-bold">
            Inflow: {formatLkr(totalIncome)}
          </span>
          <span className="px-2.5 py-1 rounded-xl bg-[#1e0a0f] border border-[#5e1624] text-[#fb7185] font-bold">
            Outflow: {formatLkr(totalExpense)}
          </span>
          <span className="px-2.5 py-1 rounded-xl bg-[#041c28] border border-[#0c4a6e] text-cyan-300 font-bold">
            Net: {netCashflow >= 0 ? '+' : ''}{formatLkr(netCashflow)}
          </span>
        </div>
      </div>

      {/* ── PAGE HEADER ────────────────────────────────────────────────────── */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 border-b border-[#164e48] pb-6 no-print">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-[#0a2f2b] border border-[#164e48] rounded-xl text-[#38d4c5] shadow-inner">
            <Wallet className="w-8 h-8" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-white">
                Direct Income &amp; Expense Vouchers
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#113e3a] text-[#38d4c5] border border-[#164e48]">
                Operating Cashflow &amp; Sundry Ledger
              </span>
            </div>
            <p className="text-sm text-[#7aa5a0] mt-0.5">
              Record operational overheads, utility payments, sundry direct income, and cashier vouchers
            </p>
          </div>
        </div>

        {/* Global Action Suite */}
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              refetch()
              showToast('Vouchers refreshed', 'info')
            }}
            disabled={isRefetching}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-[#0c2e2a] hover:bg-[#12423c] border border-[#164e48] text-[#a0c4c0] hover:text-white transition-all cursor-pointer"
            title="Refresh Data"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#38d4c5] ${isRefetching ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-[#0c2e2a] hover:bg-[#12423c] border border-[#164e48] text-[#a0c4c0] hover:text-[#38d4c5] transition-all cursor-pointer"
            title="Export CSV"
          >
            <Download className="w-3.5 h-3.5 text-[#38d4c5]" />
            Export CSV
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-[#0c2e2a] hover:bg-[#12423c] border border-[#164e48] text-[#a0c4c0] hover:text-white transition-all cursor-pointer"
            title="Print Register"
          >
            <Printer className="w-3.5 h-3.5 text-[#38d4c5]" />
            Print Log
          </button>

          <button
            type="button"
            onClick={() => handleOpenModal('expense')}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#f43f5e] hover:bg-[#e11d48] text-white rounded-xl text-xs font-bold shadow-lg shadow-[#f43f5e]/20 transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Record Expense
          </button>

          <button
            type="button"
            onClick={() => handleOpenModal('income')}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#10b981] hover:bg-[#059669] text-[#021110] rounded-xl text-xs font-bold shadow-lg shadow-[#10b981]/20 transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Record Income
          </button>
        </div>
      </div>

      {/* ── 5 EXECUTIVE KPI METRIC CARDS ─────────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 no-print">
        {/* 1. Direct Expenses */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#fb7185] uppercase tracking-wider">Direct Expenses</span>
            <div className="p-2 rounded-xl bg-[#1e0a0f] border border-[#5e1624] text-[#fb7185]">
              <TrendingDown className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-[#fb7185] font-mono tracking-tight">
              {isLoading ? '...' : formatLkr(totalExpense)}
            </div>
            <div className="text-[11px] text-[#fb7185]/80 mt-1">
              Operational overheads &amp; utilities
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-[#fb7185]/5 rounded-full blur-xl pointer-events-none" />
        </div>

        {/* 2. Direct Income */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#34d399] uppercase tracking-wider">Direct Income</span>
            <div className="p-2 rounded-xl bg-[#0d332e] border border-[#1b5e56] text-[#34d399]">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-[#34d399] font-mono tracking-tight">
              {isLoading ? '...' : formatLkr(totalIncome)}
            </div>
            <div className="text-[11px] text-[#34d399]/80 mt-1">
              Sundry operational inflows
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-[#34d399]/5 rounded-full blur-xl pointer-events-none" />
        </div>

        {/* 3. Net Cash Impact */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">Net Cash Impact</span>
            <div className="p-2 rounded-xl bg-[#021110] border border-[#164e48] text-cyan-300">
              {netCashflow >= 0 ? <ArrowUpRight className="w-4 h-4" /> : <ArrowDownRight className="w-4 h-4" />}
            </div>
          </div>
          <div className="mt-2">
            <div className={`text-2xl font-black font-mono tracking-tight ${netCashflow >= 0 ? 'text-cyan-300' : 'text-amber-300'}`}>
              {isLoading ? '...' : (netCashflow >= 0 ? '+' : '') + formatLkr(netCashflow)}
            </div>
            <div className="text-[11px] text-[#8fa89e] mt-1">
              Income minus operating expenses
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-cyan-400/5 rounded-full blur-xl pointer-events-none" />
        </div>

        {/* 4. Total Vouchers */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">Vouchers Posted</span>
            <div className="p-2 rounded-xl bg-[#021110] border border-[#164e48] text-[#38d4c5]">
              <Receipt className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-white font-mono tracking-tight">
              {isLoading ? '...' : totalCount}
            </div>
            <div className="text-[11px] text-[#8fa89e] mt-1">
              Direct vouchers in current scope
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-[#38d4c5]/5 rounded-full blur-xl pointer-events-none" />
        </div>

        {/* 5. Average Voucher Size */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">Mean Voucher Size</span>
            <div className="p-2 rounded-xl bg-[#021110] border border-[#164e48] text-[#38bdf8]">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-[#38bdf8] font-mono tracking-tight">
              {isLoading ? '...' : formatLkr(avgVoucher)}
            </div>
            <div className="text-[11px] text-[#8fa89e] mt-1">
              Average transaction ticket value
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-[#38bdf8]/5 rounded-full blur-xl pointer-events-none" />
        </div>
      </div>

      {/* ── TABS NAVIGATION ──────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#164e48] pb-3 no-print">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('all')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'all'
                ? 'bg-[#10b981] text-[#021110] shadow-sm'
                : 'text-[#8fa89e] hover:text-white hover:bg-[#0c2e2a]'
            }`}
          >
            <Receipt className="w-4 h-4" />
            All Vouchers
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono ${
              activeTab === 'all' ? 'bg-[#021110] text-[#10b981]' : 'bg-[#061e1c] text-[#8fa89e]'
            }`}>
              {entries?.length || 0}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('expense')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'expense'
                ? 'bg-[#10b981] text-[#021110] shadow-sm'
                : 'text-[#8fa89e] hover:text-white hover:bg-[#0c2e2a]'
            }`}
          >
            <TrendingDown className="w-4 h-4 text-rose-400" />
            Expenses Only
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono ${
              activeTab === 'expense' ? 'bg-[#021110] text-[#10b981]' : 'bg-[#061e1c] text-[#8fa89e]'
            }`}>
              {entries?.filter((e) => e.transaction_type === 'expense').length || 0}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('income')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'income'
                ? 'bg-[#10b981] text-[#021110] shadow-sm'
                : 'text-[#8fa89e] hover:text-white hover:bg-[#0c2e2a]'
            }`}
          >
            <TrendingUp className="w-4 h-4 text-emerald-400" />
            Incomes Only
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono ${
              activeTab === 'income' ? 'bg-[#021110] text-[#10b981]' : 'bg-[#061e1c] text-[#8fa89e]'
            }`}>
              {entries?.filter((e) => e.transaction_type === 'income').length || 0}
            </span>
          </button>
        </div>
      </div>

      {/* ── FILTER TOOLBAR ─────────────────────────────────────────────────── */}
      <div className="bg-[#031413]/85 backdrop-blur-md border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col md:flex-row items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3 w-full md:w-auto flex-1">
          <div className="relative w-full md:max-w-md">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#7aa5a0]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search voucher #, payee / payer, category, or reference..."
              className="w-full pl-10 pr-4 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-xs text-white placeholder-[#7aa5a0]/50 focus:outline-none focus:border-[#38d4c5]"
            />
            {search && (
              <button
                onClick={() => setSearch('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#7aa5a0] hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto">
            <button
              type="button"
              onClick={() => setModeFilter('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                modeFilter === 'all'
                  ? 'bg-[#0d332e] text-[#38d4c5] border border-[#1b5e56]'
                  : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
              }`}
            >
              All Modes
            </button>
            <button
              type="button"
              onClick={() => setModeFilter('cash')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                modeFilter === 'cash'
                  ? 'bg-[#0d332e] text-[#34d399] border border-[#1b5e56]'
                  : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
              }`}
            >
              Cash
            </button>
            <button
              type="button"
              onClick={() => setModeFilter('bank_transfer')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                modeFilter === 'bank_transfer'
                  ? 'bg-[#042028] text-[#38bdf8] border border-[#0c4a6e]'
                  : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
              }`}
            >
              Bank Transfer
            </button>
            <button
              type="button"
              onClick={() => setModeFilter('cheque')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                modeFilter === 'cheque'
                  ? 'bg-[#25103a] text-purple-300 border border-purple-500/40'
                  : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
              }`}
            >
              Cheque
            </button>
            <button
              type="button"
              onClick={() => setModeFilter('card')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                modeFilter === 'card'
                  ? 'bg-[#08232c] text-[#38d4c5] border border-[#164e48]'
                  : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
              }`}
            >
              Card
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-[#7aa5a0]">
            Showing <strong>{filteredEntries.length}</strong> of <strong>{entries?.length || 0}</strong> vouchers
          </span>
        </div>
      </div>

      {/* ── MAIN VOUCHERS TABLE ────────────────────────────────────────────── */}
      <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl shadow-xl overflow-hidden backdrop-blur-md">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#031413] border-b border-[#164e48] text-[#8fa89e] uppercase tracking-wider font-semibold">
                <th className="py-3.5 px-4">Voucher #</th>
                <th className="py-3.5 px-4">Date</th>
                <th className="py-3.5 px-4 text-center">Type</th>
                <th className="py-3.5 px-4">Category Account</th>
                <th className="py-3.5 px-4">Paid Through (Cash / Bank)</th>
                <th className="py-3.5 px-4">Payee / Payer</th>
                <th className="py-3.5 px-4">Mode</th>
                <th className="py-3.5 px-4 text-right">Amount (LKR)</th>
                <th className="py-3.5 px-4 text-center">Status</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#164e48]/30">
              {isLoading ? (
                <tr>
                  <td colSpan={10} className="py-12 text-center text-[#7aa5a0]">
                    <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-[#38d4c5]" />
                    Loading direct income and expense vouchers...
                  </td>
                </tr>
              ) : filteredEntries.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-16 text-center">
                    <Receipt className="w-10 h-10 text-[#38d4c5]/40 mx-auto mb-2" />
                    <p className="text-base font-semibold text-white">No vouchers found</p>
                    <p className="text-xs text-[#7aa5a0] mt-1">
                      Direct operational expenses and sundry income entries will appear here.
                    </p>
                  </td>
                </tr>
              ) : (
                filteredEntries.map((e) => {
                  const isExp = e.transaction_type === 'expense'
                  const modeBadgeColor =
                    e.payment_mode === 'cash'
                      ? 'bg-[#0d332e] text-[#34d399] border-[#1b5e56]'
                      : e.payment_mode === 'bank_transfer'
                      ? 'bg-[#042028] text-[#38bdf8] border-[#0c4a6e]'
                      : e.payment_mode === 'card'
                      ? 'bg-[#08232c] text-[#38d4c5] border-[#164e48]'
                      : 'bg-[#25103a] text-purple-300 border-purple-500/40'

                  return (
                    <tr key={e.id} className="hover:bg-[#0a2e2a]/50 transition-colors">
                      {/* Voucher # */}
                      <td className="py-3.5 px-4 font-mono font-bold text-[#38d4c5] text-xs">
                        {e.entry_number}
                      </td>

                      {/* Date */}
                      <td className="py-3.5 px-4 font-mono text-xs text-[#a0c4c0]">
                        {formatBusinessDate(e.entry_date)}
                      </td>

                      {/* Type Badge */}
                      <td className="py-3.5 px-4 text-center">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                            isExp
                              ? 'bg-[#1e0a0f] text-[#fb7185] border-[#5e1624]'
                              : 'bg-[#0d332e] text-[#34d399] border-[#1b5e56]'
                          }`}
                        >
                          {isExp ? <TrendingDown className="w-3 h-3" /> : <TrendingUp className="w-3 h-3" />}
                          {isExp ? 'Expense' : 'Income'}
                        </span>
                      </td>

                      {/* Category Account */}
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-white">
                          {e.category_account?.account_name || 'Account'}
                        </div>
                        <div className="text-[11px] text-[#7aa5a0] font-mono">
                          {e.category_account?.account_code}
                        </div>
                      </td>

                      {/* Paid Through Account */}
                      <td className="py-3.5 px-4">
                        <div className="text-[#d1ede6] font-medium">
                          {e.paid_through_account?.account_name}
                        </div>
                        <div className="text-[11px] text-[#7aa5a0] font-mono">
                          {e.paid_through_account?.account_code}
                        </div>
                      </td>

                      {/* Payee / Payer */}
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-white">{e.payee_or_payer}</div>
                        {e.reference_number && (
                          <div className="text-[11px] text-[#38d4c5] font-mono">
                            Ref: {e.reference_number}
                          </div>
                        )}
                      </td>

                      {/* Mode */}
                      <td className="py-3.5 px-4">
                        <span className={`px-2 py-0.5 rounded text-[11px] font-semibold uppercase border ${modeBadgeColor}`}>
                          {e.payment_mode.replace(/_/g, ' ')}
                        </span>
                      </td>

                      {/* Amount */}
                      <td
                        className={`py-3.5 px-4 text-right font-mono font-bold text-sm ${
                          isExp ? 'text-[#fb7185]' : 'text-[#34d399]'
                        }`}
                      >
                        {isExp ? '-' : '+'}{formatLkr(e.amount)}
                      </td>

                      {/* Status */}
                      <td className="py-3.5 px-4 text-center">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                            e.status === 'posted'
                              ? 'bg-[#0d332e] text-[#34d399] border-[#1b5e56]'
                              : 'bg-[#2a240c] text-amber-300 border-[#ca8a04]/40'
                          }`}
                        >
                          {e.status === 'posted' && <CheckCircle2 className="w-3 h-3" />}
                          {e.status}
                        </span>
                      </td>

                      {/* Actions */}
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => setPrintedVoucher(e as unknown as IncomeExpenseEntryItem)}
                          className="px-2.5 py-1 bg-[#0c2e2a] hover:bg-[#12423c] border border-[#164e48] text-[#38d4c5] rounded-lg text-xs font-semibold transition inline-flex items-center gap-1 shadow-sm cursor-pointer"
                          title="Print Official Voucher"
                        >
                          <Printer className="w-3 h-3" />
                          Voucher
                        </button>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* MODAL: CREATE VOUCHER ENTRY                                         */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto no-print">
          <div className="bg-[#031413] border border-[#164e48] rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-5 text-white my-8">
            <div className="flex items-center justify-between border-b border-[#164e48] pb-4">
              <div className="flex items-center gap-3">
                <div
                  className={`p-2.5 rounded-xl border ${
                    transactionType === 'expense'
                      ? 'bg-[#1e0a0f] border-[#5e1624] text-[#fb7185]'
                      : 'bg-[#0d332e] border-[#1b5e56] text-[#34d399]'
                  }`}
                >
                  {transactionType === 'expense' ? <TrendingDown className="w-6 h-6" /> : <TrendingUp className="w-6 h-6" />}
                </div>
                <div>
                  <h3 className="text-lg font-bold">
                    {transactionType === 'expense' ? 'Record Expense Voucher' : 'Record Direct Income'}
                  </h3>
                  <p className="text-xs text-[#7aa5a0]">
                    Post balanced double entries automatically to general ledger accounts
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-lg text-[#7aa5a0] hover:text-white hover:bg-[#0c2e2a] transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleFormSubmit} className="space-y-4">
              {voucherMutation.isError && (
                <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-500/50 text-rose-200 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>{getErrorMessage(voucherMutation.error)}</span>
                </div>
              )}
              {/* Branch */}
              <div>
                <label className="block text-xs font-semibold text-[#8fa89e] mb-1">
                  Operating Branch <span className="text-[#fb7185]">*</span>
                </label>
                <div className="relative">
                  <Building2 className="w-4 h-4 text-[#7aa5a0] absolute left-3 top-1/2 -translate-y-1/2" />
                  <select
                    value={activeBranchId}
                    onChange={(e) => setBranchId(e.target.value)}
                    className="w-full pl-9 pr-4 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:outline-none focus:border-[#38d4c5]"
                    required
                  >
                    {branches?.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Category Account */}
              <div>
                <label className="block text-xs font-semibold text-[#8fa89e] mb-1">
                  {transactionType === 'expense' ? 'Expense Account' : 'Income Account'} <span className="text-[#fb7185]">*</span>
                </label>
                <select
                  value={categoryAccountId}
                  onChange={(e) => setCategoryAccountId(e.target.value)}
                  className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:outline-none focus:border-[#38d4c5]"
                  required
                >
                  <option value="">
                    Select {transactionType === 'expense' ? 'Expense' : 'Income'} Category
                  </option>
                  {categoryAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.account_code} - {acc.account_name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Paid Through Account */}
              <div>
                <label className="block text-xs font-semibold text-[#8fa89e] mb-1">
                  Paid Through (Cash / Bank Account) <span className="text-[#fb7185]">*</span>
                </label>
                <select
                  value={paidThroughAccountId}
                  onChange={(e) => setPaidThroughAccountId(e.target.value)}
                  className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:outline-none focus:border-[#38d4c5]"
                  required
                >
                  <option value="">Select Cash / Bank Account</option>
                  {cashBankAccounts?.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.account_code} - {acc.account_name} ({acc.subtype.toUpperCase()})
                    </option>
                  ))}
                </select>
              </div>

              {/* Payee / Payer */}
              <div>
                <label className="block text-xs font-semibold text-[#8fa89e] mb-1">
                  {transactionType === 'expense' ? 'Paid To (Payee)' : 'Received From (Payer)'} <span className="text-[#fb7185]">*</span>
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-[#7aa5a0] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="e.g. Ceylon Electricity Board, Office Cleaner, Scrap Buyer..."
                    value={payeeOrPayer}
                    onChange={(e) => setPayeeOrPayer(e.target.value)}
                    className="w-full pl-9 pr-4 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:outline-none focus:border-[#38d4c5]"
                    required
                  />
                </div>
              </div>

              {/* Amount & Payment Mode */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#8fa89e] mb-1">
                    Amount (Rs.) <span className="text-[#fb7185]">*</span>
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={amount || ''}
                    onChange={(e) => setAmount(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm font-mono font-bold text-white focus:outline-none focus:border-[#38d4c5]"
                    placeholder="0.00"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#8fa89e] mb-1">
                    Payment Mode <span className="text-[#fb7185]">*</span>
                  </label>
                  <select
                    value={paymentMode}
                    onChange={(e) =>
                      setPaymentMode(
                        e.target.value as 'cash' | 'bank_transfer' | 'cheque' | 'card'
                      )
                    }
                    className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:outline-none focus:border-[#38d4c5]"
                  >
                    <option value="cash">Cash in Hand</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="cheque">Cheque</option>
                    <option value="card">Card POS</option>
                  </select>
                </div>
              </div>

              {/* Reference # */}
              <div>
                <label className="block text-xs font-semibold text-[#8fa89e] mb-1">
                  Reference # (Bill / Receipt #)
                </label>
                <div className="relative">
                  <CreditCard className="w-4 h-4 text-[#7aa5a0] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="e.g. CEB-BILL-8891, TXN-341"
                    value={referenceNumber}
                    onChange={(e) => setReferenceNumber(e.target.value)}
                    className="w-full pl-9 pr-4 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:outline-none focus:border-[#38d4c5]"
                  />
                </div>
              </div>

              {/* Description / Narration */}
              <div>
                <label className="block text-xs font-semibold text-[#8fa89e] mb-1">
                  Description / Narration
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Purpose of voucher, department or counter..."
                  className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:outline-none focus:border-[#38d4c5]"
                />
              </div>

              {/* Actions */}
              <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#164e48]">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-white bg-[#061e1c] border border-[#164e48] transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={voucherMutation.isPending || amount <= 0}
                  className={`inline-flex items-center gap-2 px-5 py-2 font-bold text-xs rounded-xl shadow-md transition cursor-pointer disabled:opacity-40 ${
                    transactionType === 'expense'
                      ? 'bg-[#f43f5e] hover:bg-[#e11d48] text-white shadow-[#f43f5e]/20'
                      : 'bg-gradient-to-r from-[#10b981] to-[#059669] text-[#021110] shadow-[#10b981]/20'
                  }`}
                >
                  {voucherMutation.isPending
                    ? 'Posting...'
                    : `Post ${transactionType === 'expense' ? 'Expense' : 'Income'} Voucher`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* MODAL: PRINTABLE OFFICIAL VOUCHER                                   */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {printedVoucher && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto no-print">
          <div
            id="income-expense-voucher-printable"
            className="bg-white text-slate-900 rounded-2xl max-w-2xl w-full p-8 shadow-2xl my-8 space-y-6 print:p-0 print:m-0 print:shadow-none print:w-full"
          >
            {/* Action Bar (Hidden in Print) */}
            <div className="flex items-center justify-between border-b pb-4 no-print">
              <div className="flex items-center gap-2 text-slate-700">
                <Receipt className="w-5 h-5 text-teal-700" />
                <span className="font-bold text-sm">Official Voucher Preview</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-4 py-1.5 bg-teal-700 hover:bg-teal-800 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  Print / Save PDF
                </button>
                <button
                  type="button"
                  onClick={() => setPrintedVoucher(null)}
                  className="px-3 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>

            {/* Branded Header */}
            <div className="flex items-start justify-between border-b border-slate-200 pb-5">
              <div>
                <h1 className="text-2xl font-black text-teal-900 tracking-tight">BABY BLOOM (PVT) LTD</h1>
                <p className="text-xs text-slate-500 font-medium">Premium Maternity &amp; Baby Care</p>
                <p className="text-[11px] text-slate-600 mt-1">
                  124 Galle Road, Colombo 03, Sri Lanka <br />
                  Tel: +94 11 234 5678 | Email: accounts@babybloom.lk
                </p>
              </div>
              <div className="text-right">
                <div
                  className={`inline-block px-3 py-1 rounded text-xs font-bold uppercase tracking-wider border ${
                    printedVoucher.transaction_type === 'expense'
                      ? 'bg-rose-50 border-rose-300 text-rose-900'
                      : 'bg-emerald-50 border-emerald-300 text-emerald-900'
                  }`}
                >
                  {printedVoucher.transaction_type === 'expense' ? 'Debit / Expense Voucher' : 'Credit / Income Voucher'}
                </div>
                <div className="text-xs text-slate-600 mt-2 space-y-0.5 font-mono">
                  <div>
                    Voucher #: <strong>{printedVoucher.entry_number}</strong>
                  </div>
                  <div>
                    Date: <strong>{formatBusinessDate(printedVoucher.entry_date)}</strong>
                  </div>
                </div>
              </div>
            </div>

            {/* Payee / Category Details Box */}
            <div className="grid grid-cols-2 gap-4 bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-xs">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {printedVoucher.transaction_type === 'expense' ? 'Paid To (Payee):' : 'Received From (Payer):'}
                </div>
                <div className="text-sm font-bold text-slate-900 mt-0.5">
                  {printedVoucher.payee_or_payer}
                </div>
                {printedVoucher.reference_number && (
                  <div className="text-slate-600 font-mono text-[11px] mt-0.5">
                    Ref #: {printedVoucher.reference_number}
                  </div>
                )}
              </div>

              <div className="text-right">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Settlement Account:
                </div>
                <div className="text-sm font-bold text-teal-900 uppercase mt-0.5">
                  {printedVoucher.payment_mode.replace(/_/g, ' ')}
                </div>
                <div className="text-slate-600 text-[11px] font-mono mt-0.5">
                  {printedVoucher.paid_through_account?.account_name} ({printedVoucher.paid_through_account?.account_code})
                </div>
              </div>
            </div>

            {/* Accounting Classification */}
            <div className="border border-slate-200 rounded-lg overflow-hidden text-xs">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-200 font-bold text-slate-700">
                    <th className="py-2 px-3">GL Category Account</th>
                    <th className="py-2 px-3">Account Code</th>
                    <th className="py-2 px-3">Branch</th>
                    <th className="py-2 px-3 text-right">Amount (LKR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                  <tr>
                    <td className="py-2.5 px-3 font-semibold text-slate-900">
                      {printedVoucher.category_account?.account_name}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">
                      {printedVoucher.category_account?.account_code}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 font-sans">
                      {printedVoucher.branch?.name || 'Main Branch'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold text-teal-950">
                      {formatLkr(printedVoucher.amount)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Narration */}
            {printedVoucher.notes && (
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs">
                <span className="font-bold text-slate-500 uppercase tracking-wider text-[10px] block mb-0.5">
                  Narration / Remarks:
                </span>
                <p className="text-slate-700 italic">{printedVoucher.notes}</p>
              </div>
            )}

            {/* Total Banner */}
            <div
              className={`flex items-center justify-between rounded-xl p-4 font-mono border ${
                printedVoucher.transaction_type === 'expense'
                  ? 'bg-rose-50 border-rose-300 text-rose-900'
                  : 'bg-emerald-50 border-emerald-300 text-emerald-900'
              }`}
            >
              <span className="text-xs uppercase tracking-wider font-bold">
                Total Voucher Valuation:
              </span>
              <span className="text-2xl font-black">
                {formatLkr(printedVoucher.amount)}
              </span>
            </div>

            {/* Amount in English Words */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs">
              <span className="font-bold text-slate-600 uppercase tracking-wider text-[10px] block mb-0.5">
                Amount in Words:
              </span>
              <span className="font-bold text-teal-950 italic text-sm">
                {numberToWords(printedVoucher.amount)}
              </span>
            </div>

            {/* Signatures */}
            <div className="border-t border-slate-200 pt-6 flex items-center justify-between text-[11px] text-slate-500">
              <div className="space-y-1">
                <div>Prepared By: _________________________</div>
                <div className="text-[10px] text-slate-400">Cashier / Disbursing Officer</div>
              </div>
              <div className="space-y-1 text-center">
                <div>Verified By: _________________________</div>
                <div className="text-[10px] text-slate-400">Internal Audit / Accounts</div>
              </div>
              <div className="space-y-1 text-right">
                <div>Approved By: _________________________</div>
                <div className="text-[10px] text-slate-400">Authorized Signatory</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── PRINTABLE LAYOUT: VOUCHERS REGISTER LOG ───────────────────────── */}
      <div id="income-expense-register-printable" className="hidden">
        <div style={{ fontFamily: 'Arial, sans-serif', color: '#000', padding: '10mm', fontSize: '10px' }}>
          <div style={{ borderBottom: '2px solid #000', paddingBottom: '10px', marginBottom: '15px' }}>
            <h1 style={{ fontSize: '18px', fontWeight: 'bold', margin: 0 }}>BABY BLOOM (PVT) LTD</h1>
            <h2 style={{ fontSize: '13px', margin: '4px 0 0 0', textTransform: 'uppercase' }}>
              Direct Income &amp; Expense Vouchers Audit Register
            </h2>
            <div style={{ fontSize: '10px', color: '#555', marginTop: '2px' }}>
              Generated on {new Date().toLocaleString()} &bull; Total Vouchers: {filteredEntries.length}
            </div>
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '9px' }}>
            <thead>
              <tr style={{ background: '#f0f0f0', borderTop: '1px solid #000', borderBottom: '1px solid #000' }}>
                <th style={{ padding: '6px', textAlign: 'left' }}>Voucher #</th>
                <th style={{ padding: '6px', textAlign: 'left' }}>Date</th>
                <th style={{ padding: '6px', textAlign: 'center' }}>Type</th>
                <th style={{ padding: '6px', textAlign: 'left' }}>Category Account</th>
                <th style={{ padding: '6px', textAlign: 'left' }}>Paid Through Account</th>
                <th style={{ padding: '6px', textAlign: 'left' }}>Payee / Payer</th>
                <th style={{ padding: '6px', textAlign: 'left' }}>Mode</th>
                <th style={{ padding: '6px', textAlign: 'center' }}>Status</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Amount (LKR)</th>
              </tr>
            </thead>
            <tbody>
              {filteredEntries.map((e) => (
                <tr key={e.id} style={{ borderBottom: '1px solid #ddd' }}>
                  <td style={{ padding: '5px 6px', fontFamily: 'monospace', fontWeight: 'bold' }}>{e.entry_number}</td>
                  <td style={{ padding: '5px 6px' }}>{formatBusinessDate(e.entry_date)}</td>
                  <td style={{ padding: '5px 6px', textAlign: 'center', textTransform: 'uppercase', fontWeight: 'bold' }}>
                    {e.transaction_type}
                  </td>
                  <td style={{ padding: '5px 6px' }}>{e.category_account?.account_name} ({e.category_account?.account_code})</td>
                  <td style={{ padding: '5px 6px' }}>{e.paid_through_account?.account_name}</td>
                  <td style={{ padding: '5px 6px', fontWeight: 'bold' }}>{e.payee_or_payer}</td>
                  <td style={{ padding: '5px 6px', textTransform: 'uppercase' }}>{e.payment_mode.replace(/_/g, ' ')}</td>
                  <td style={{ padding: '5px 6px', textAlign: 'center', textTransform: 'uppercase' }}>{e.status}</td>
                  <td style={{ padding: '5px 6px', textAlign: 'right', fontWeight: 'bold' }}>
                    {e.transaction_type === 'expense' ? '-' : '+'}{formatLkr(e.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr style={{ borderTop: '2px solid #000', borderBottom: '2px solid #000', background: '#fafafa', fontWeight: 'bold' }}>
                <td colSpan={6} style={{ padding: '8px', textAlign: 'right' }}>TOTAL EXPENSES:</td>
                <td colSpan={3} style={{ padding: '8px', textAlign: 'right', color: '#b91c1c' }}>
                  {formatLkr(filteredEntries.filter(e => e.transaction_type === 'expense').reduce((s, e) => s + Number(e.amount), 0))}
                </td>
              </tr>
              <tr style={{ borderBottom: '2px solid #000', background: '#fafafa', fontWeight: 'bold' }}>
                <td colSpan={6} style={{ padding: '8px', textAlign: 'right' }}>TOTAL INCOMES:</td>
                <td colSpan={3} style={{ padding: '8px', textAlign: 'right', color: '#047857' }}>
                  {formatLkr(filteredEntries.filter(e => e.transaction_type === 'income').reduce((s, e) => s + Number(e.amount), 0))}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  )
}
export default DirectIncomeExpensePage
