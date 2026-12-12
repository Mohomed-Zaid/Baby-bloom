import { useState, useMemo, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  RefreshCw,
  Landmark,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Calendar,
  X,
  Lock,
  ArrowDownLeft,
  ArrowUpRight,
  FileSpreadsheet,
  Download,
  Printer,
  Search,
  Wallet,
  Receipt,
  BookOpen,
  FileText,
  CreditCard,
  CheckSquare,
  Square,
  Scale,
  Sparkles,
} from 'lucide-react'
import {
  fetchBankAccountsLookup,
  fetchBankStatements,
  createBankStatement,
  fetchUnreconciledGLTransactions,
  finalizeBankReconciliation,
  fetchChartOfAccounts,
} from '../services/financeService'
import { requireSupabase } from '../services/client'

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

export function BankReconciliationPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  // Selected bank account & statement
  const [selectedBankAccountId, setSelectedBankAccountId] = useState('')
  const [selectedStatementId, setSelectedStatementId] = useState('')
  const [search, setSearch] = useState('')
  const [filterType, setFilterType] = useState<'all' | 'cleared' | 'uncleared' | 'debits' | 'credits'>('all')

  // Toast state
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const showToast = (msg: string) => {
    setToastMessage(msg)
    setTimeout(() => setToastMessage(null), 3500)
  }

  // New Statement Modal
  const [isNewStatementModalOpen, setIsNewStatementModalOpen] = useState(false)
  const [newStatementDate, setNewStatementDate] = useState(
    new Date().toISOString().split('T')[0] ?? ''
  )
  const [newOpeningBalance, setNewOpeningBalance] = useState<number | ''>('')
  const [newClosingBalance, setNewClosingBalance] = useState<number | ''>('')

  // Cleared state mapping: gl_entry_id -> { is_cleared: boolean, cleared_date: string, notes?: string }
  const [clearedMap, setClearedMap] = useState<
    Record<string, { is_cleared: boolean; cleared_date: string; notes?: string }>
  >({})

  // Lookups
  const { data: bankAccounts, isLoading: loadingBankAccounts } = useQuery({
    queryKey: ['lookup', 'bank-accounts'],
    queryFn: fetchBankAccountsLookup,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  })

  const { data: coa } = useQuery({
    queryKey: ['chart-of-accounts'],
    queryFn: () => fetchChartOfAccounts(false),
  })

  // Set active bank account
  const activeBankAccountId =
    selectedBankAccountId || (bankAccounts?.[0]?.id ?? '')

  const currentBankAccount = bankAccounts?.find((ba) => ba.id === activeBankAccountId)

  // Live Supabase Realtime subscription for Bank Reconciliation Engine
  useEffect(() => {
    let client: ReturnType<typeof requireSupabase>
    try {
      client = requireSupabase()
    } catch (err) {
      console.error('Realtime bank-reconciliation init failed:', err)
      return
    }
    const invalidate = () => {
      void queryClient.invalidateQueries({ queryKey: ['bank-statements'] })
      void queryClient.invalidateQueries({ queryKey: ['unreconciled-gl'] })
      void queryClient.invalidateQueries({ queryKey: ['lookup', 'bank-accounts'] })
    }
    const channel = client
      .channel('bank-reconciliation-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bank_statements' }, invalidate)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bank_statement_lines' }, invalidate)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bank_accounts' }, invalidate)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'journal_entries' }, invalidate)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'journal_entry_lines' }, invalidate)
      .subscribe()

    return () => {
      void client.removeChannel(channel)
    }
  }, [queryClient])

  // Find associated GL account (using real ledger_account_id or asset bank account in COA)
  const linkedGlAccount =
    currentBankAccount?.gl_account_id ||
    coa?.find(
      (a) =>
        a.account_type === 'asset' &&
        (a.account_code.startsWith('102') ||
          a.account_code.startsWith('103') ||
          a.account_code === '1300' ||
          a.account_name.toLowerCase().includes('bank')) &&
        (a.account_name.toLowerCase().includes(currentBankAccount?.bank_name?.toLowerCase() || '') ||
          a.account_code.startsWith('1020') ||
          a.account_code === '1300')
    )?.id || ''

  // Bank statements for this account
  const {
    data: statements,
    refetch: refetchStatements,
    isRefetching,
  } = useQuery({
    queryKey: ['bank-statements', activeBankAccountId],
    queryFn: () => (activeBankAccountId ? fetchBankStatements(activeBankAccountId) : []),
    enabled: !!activeBankAccountId,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  })

  // Active statement
  const activeStatement = useMemo(() => {
    if (selectedStatementId && statements?.some((s) => s.id === selectedStatementId)) {
      return statements.find((s) => s.id === selectedStatementId)
    }
    return statements?.[0]
  }, [selectedStatementId, statements])

  // Unreconciled GL Transactions
  const { data: glTransactions, isLoading: loadingGL } = useQuery({
    queryKey: ['unreconciled-gl', linkedGlAccount, activeStatement?.statement_date],
    queryFn: () =>
      linkedGlAccount && activeStatement
        ? fetchUnreconciledGLTransactions(linkedGlAccount, activeStatement.statement_date)
        : [],
    enabled: !!linkedGlAccount && !!activeStatement,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  })

  // Restore saved cleared items for reconciled statements
  const restoredClearedMap = useMemo(() => {
    if (
      glTransactions &&
      glTransactions.length > 0 &&
      activeStatement?.status === 'reconciled'
    ) {
      const fullMap: Record<string, { is_cleared: boolean; cleared_date: string }> = {}
      try {
        const savedRaw = localStorage.getItem(`bb_bank_reconciled_${activeStatement.id}`)
        if (savedRaw) {
          const saved = JSON.parse(savedRaw) as Array<{
            general_ledger_entry_id: string
            is_cleared: boolean
            cleared_date?: string
          }>
          saved.forEach((item) => {
            fullMap[item.general_ledger_entry_id] = {
              is_cleared: item.is_cleared,
              cleared_date: item.cleared_date || activeStatement.statement_date,
            }
          })
        }
      } catch (err) {
        console.warn('Could not restore reconciled items from localStorage:', err)
      }
      if (Object.keys(fullMap).length === 0) {
        glTransactions.forEach((tx) => {
          fullMap[tx.id] = { is_cleared: true, cleared_date: activeStatement.statement_date }
        })
      }
      return fullMap
    }
    return {}
  }, [glTransactions, activeStatement])

  const effectiveClearedMap =
    Object.keys(clearedMap).length > 0 ? clearedMap : restoredClearedMap

  // Create Statement Mutation
  const createStatementMutation = useMutation({
    mutationFn: (payload: Parameters<typeof createBankStatement>[0]) =>
      createBankStatement(payload),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['bank-statements'] })
      setIsNewStatementModalOpen(false)
      setSelectedStatementId(res.id)
      setClearedMap({})
      showToast(`Bank Statement for ${res.statement_date} created successfully!`)
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : 'Failed to create statement'
      showToast(`Error: ${msg}`)
    },
  })

  // Finalize Reconciliation Mutation
  const finalizeMutation = useMutation({
    mutationFn: (payload: {
      statementId: string
      clearedItems: Array<{
        general_ledger_entry_id: string
        is_cleared: boolean
        cleared_date?: string
        notes?: string
      }>
    }) => finalizeBankReconciliation(payload.statementId, payload.clearedItems),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['bank-statements'] })
      queryClient.invalidateQueries({ queryKey: ['unreconciled-gl'] })
      queryClient.invalidateQueries({ queryKey: ['cash-bank-ledger'] })
      queryClient.invalidateQueries({ queryKey: ['general-ledger-report'] })
      queryClient.invalidateQueries({ queryKey: ['audit-trail'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] })
      showToast(`Bank Reconciliation finalized & locked successfully! Closing Balance: Rs. ${res.closing_balance.toLocaleString()}`)
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : 'Finalization failed'
      showToast(`Reconciliation Error: ${msg}`)
    },
  })

  // Reconciliation calculations
  const openingBal = Number(activeStatement?.opening_balance || 0)
  const statementClosing = Number(activeStatement?.closing_balance || 0)

  // Compute sum of cleared debits and credits
  let clearedDebits = 0
  let clearedCredits = 0
  let unclearedDebits = 0
  let unclearedCredits = 0

  if (glTransactions) {
    for (const tx of glTransactions) {
      const isCleared = effectiveClearedMap[tx.id]?.is_cleared
      const d = Number(tx.debit_amount || 0)
      const c = Number(tx.credit_amount || 0)
      if (isCleared) {
        clearedDebits += d
        clearedCredits += c
      } else {
        unclearedDebits += d
        unclearedCredits += c
      }
    }
  }

  const calculatedBookClosing = openingBal + (clearedDebits - clearedCredits)
  const variance = Math.round(Math.abs(statementClosing - calculatedBookClosing) * 100) / 100
  const isBalanced = variance < 0.01

  // Toggle cleared item
  const handleToggleCleared = (txId: string, defaultDate: string) => {
    if (activeStatement?.status === 'reconciled') return
    setClearedMap((prev) => {
      const curr = prev[txId]
      const nextCleared = !curr?.is_cleared
      return {
        ...prev,
        [txId]: {
          is_cleared: nextCleared,
          cleared_date: curr?.cleared_date || defaultDate,
        },
      }
    })
  }

  // Select All / Clear All
  const handleSelectAll = (select: boolean) => {
    if (!glTransactions || activeStatement?.status === 'reconciled') return
    const newMap: Record<string, { is_cleared: boolean; cleared_date: string }> = {}
    for (const tx of glTransactions) {
      newMap[tx.id] = {
        is_cleared: select,
        cleared_date: activeStatement?.statement_date || tx.entry_date,
      }
    }
    setClearedMap(newMap)
  }

  // Submit Finalize
  const handleFinalize = () => {
    if (!activeStatement) return
    if (!isBalanced) {
      showToast(`Cannot finalize with unreconciled variance of Rs. ${variance.toFixed(2)}`)
      return
    }

    const items = Object.entries(effectiveClearedMap).map(([gleId, item]) => ({
      general_ledger_entry_id: gleId,
      is_cleared: item.is_cleared,
      cleared_date: item.cleared_date,
    }))

    finalizeMutation.mutate({
      statementId: activeStatement.id,
      clearedItems: items,
    })
  }

  const handleCreateStatementSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeBankAccountId) {
      showToast('Please select a bank account')
      return
    }

    createStatementMutation.mutate({
      bank_account_id: activeBankAccountId,
      statement_date: newStatementDate,
      opening_balance: Number(newOpeningBalance || 0),
      closing_balance: Number(newClosingBalance || 0),
    })
  }

  // Filter transactions
  const filteredGLTransactions = useMemo(() => {
    return (glTransactions || []).filter((tx) => {
      const term = search.toLowerCase()
      const matchesSearch =
        (tx.reference_number || '').toLowerCase().includes(term) ||
        (tx.narration || '').toLowerCase().includes(term) ||
        (tx.entry_type || '').toLowerCase().includes(term)

      const isCleared = !!effectiveClearedMap[tx.id]?.is_cleared
      const isDebit = Number(tx.debit_amount) > 0
      const isCredit = Number(tx.credit_amount) > 0

      let matchesFilter = true
      if (filterType === 'cleared') matchesFilter = isCleared
      if (filterType === 'uncleared') matchesFilter = !isCleared
      if (filterType === 'debits') matchesFilter = isDebit
      if (filterType === 'credits') matchesFilter = isCredit

      return matchesSearch && matchesFilter
    })
  }, [glTransactions, search, filterType, effectiveClearedMap])

  // Export CSV
  const handleExportCSV = () => {
    if (!glTransactions || glTransactions.length === 0) {
      showToast('No ledger transactions available to export.')
      return
    }

    const headers = ['Status', 'Date', 'Reference #', 'Type', 'Narration', 'Debit (Deposit)', 'Credit (Withdrawal)', 'Cleared Date']
    const csvRows = [headers.join(',')]

    glTransactions.forEach((tx) => {
      const isCleared = !!effectiveClearedMap[tx.id]?.is_cleared
      const row = [
        `"${isCleared ? 'CLEARED' : 'OUTSTANDING'}"`,
        `"${tx.entry_date}"`,
        `"${tx.reference_number}"`,
        `"${(tx.entry_type || '').replace(/_/g, ' ')}"`,
        `"${(tx.narration || '').replace(/"/g, '""')}"`,
        Number(tx.debit_amount || 0).toFixed(2),
        Number(tx.credit_amount || 0).toFixed(2),
        `"${effectiveClearedMap[tx.id]?.cleared_date || ''}"`,
      ]
      csvRows.push(row.join(','))
    })

    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.setAttribute('download', `bank_reconciliation_${currentBankAccount?.account_number || 'statement'}_${activeStatement?.statement_date || 'date'}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    showToast('Bank reconciliation audit log exported successfully.')
  }

  // Print Statement
  const handlePrint = () => {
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
            onClick={() => navigate('/finance/bank-reconciliation')}
            className="px-3 py-1.5 rounded-lg bg-[#164e48] text-[#38d4c5] font-semibold border border-[#38d4c5]/40 shadow-sm flex items-center gap-1.5"
          >
            <Scale className="w-3.5 h-3.5" />
            Bank Reconciliation
          </button>

          <button
            onClick={() => navigate('/finance/cash-book')}
            className="px-3 py-1.5 rounded-lg text-[#9cbab6] hover:bg-[#0c2f2c] hover:text-[#e2f1ef] transition-all flex items-center gap-1.5"
          >
            <Wallet className="w-3.5 h-3.5" />
            Cash Book (GL 1010)
          </button>

          <button
            onClick={() => navigate('/finance/bank-book')}
            className="px-3 py-1.5 rounded-lg text-[#9cbab6] hover:bg-[#0c2f2c] hover:text-[#e2f1ef] transition-all flex items-center gap-1.5"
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
          <div className="flex items-center gap-1.5">
            {isBalanced ? (
              <>
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                <span className="text-emerald-300 font-semibold">Variance: Rs. 0.00 (Balanced)</span>
              </>
            ) : (
              <>
                <span className="w-2 h-2 rounded-full bg-rose-400 animate-ping"></span>
                <span className="text-rose-300 font-semibold">Variance: Rs. {variance.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-gradient-to-r from-[#082321] via-[#0a2f2b] to-[#041a18] border border-[#164e48] rounded-2xl p-6 shadow-2xl relative overflow-hidden">
        <div className="absolute top-0 right-0 w-96 h-96 bg-[#38d4c5]/5 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20"></div>

        <div className="relative z-10 flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-[#0c2f2c] border border-[#38d4c5]/30 flex items-center justify-center text-[#38d4c5] shadow-lg shadow-[#38d4c5]/10 shrink-0">
            <Scale className="w-7 h-7" />
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-[#e2f1ef]">
                Bank Reconciliation Engine
              </h1>
              <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                activeStatement?.status === 'reconciled'
                  ? 'bg-emerald-950/80 text-emerald-300 border-emerald-500/40'
                  : 'bg-amber-950/80 text-amber-300 border-amber-500/40'
              }`}>
                {activeStatement?.status === 'reconciled' ? 'RECONCILED & LOCKED' : 'OPEN RECONCILIATION'}
              </span>
            </div>
            <p className="text-sm text-[#9cbab6] mt-1 max-w-xl">
              Match physical bank statements against General Ledger cash/bank entries with live variance verification, audit lock, and printable statements.
            </p>
          </div>
        </div>

        <div className="relative z-10 flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => refetchStatements()}
            disabled={isRefetching}
            className="px-3.5 py-2 rounded-xl bg-[#082321] hover:bg-[#0c2f2c] text-[#9cbab6] hover:text-[#38d4c5] border border-[#164e48] transition-all flex items-center gap-2 text-sm font-medium shadow-sm"
            title="Refresh Statements"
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
            onClick={handlePrint}
            className="px-3.5 py-2 rounded-xl bg-[#082321] hover:bg-[#0c2f2c] text-[#e2f1ef] border border-[#164e48] hover:border-[#38d4c5]/40 transition-all flex items-center gap-2 text-sm font-medium shadow-sm"
          >
            <Printer className="w-4 h-4 text-[#38d4c5]" />
            <span>Print Report</span>
          </button>

          <button
            onClick={() => setIsNewStatementModalOpen(true)}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white font-semibold shadow-lg shadow-teal-900/40 hover:shadow-teal-800/60 transition-all flex items-center gap-2 text-sm"
          >
            <Plus className="w-4 h-4" />
            <span>New Bank Statement</span>
          </button>
        </div>
      </div>

      {/* Account & Statement Selector Bar */}
      <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl p-4 shadow-xl backdrop-blur-md flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#0c2f2c] border border-[#38d4c5]/30 text-[#38d4c5] flex items-center justify-center shrink-0">
            <Landmark className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-[240px] max-w-md">
            <label className="text-[11px] font-semibold text-[#9cbab6] uppercase tracking-wider block mb-1">
              Active Bank Account
            </label>
            <select
              value={activeBankAccountId}
              onChange={(e) => {
                setSelectedBankAccountId(e.target.value)
                setSelectedStatementId('')
                setClearedMap({})
              }}
              className="w-full min-w-[260px] text-sm font-semibold text-[#e2f1ef] bg-[#061e1c] border border-[#164e48] rounded-xl px-3.5 py-2 focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
              disabled={loadingBankAccounts}
            >
              {loadingBankAccounts ? (
                <option value="" className="bg-[#082321]">
                  Loading bank accounts...
                </option>
              ) : !bankAccounts || bankAccounts.length === 0 ? (
                <option value="" className="bg-[#082321]">
                  No bank accounts found — add one first
                </option>
              ) : (
                bankAccounts.map((ba) => (
                  <option key={ba.id} value={ba.id} className="bg-[#082321]">
                    {ba.bank_name} &mdash; {ba.account_number} ({ba.account_name})
                  </option>
                ))
              )}
            </select>
          </div>
          {!loadingBankAccounts && (!bankAccounts || bankAccounts.length === 0) && (
            <button
              type="button"
              onClick={() => navigate('/bank-accounts')}
              className="mt-4 sm:mt-5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white text-xs font-semibold shadow-md flex items-center gap-1.5 transition-all cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Bank Account
            </button>
          )}
        </div>

        {/* Statement Selector */}
        {statements && statements.length > 0 && (
          <div className="flex items-center gap-3">
            <div className="min-w-[240px]">
              <label className="text-[11px] font-semibold text-[#9cbab6] uppercase tracking-wider block mb-1 text-right md:text-left">
                Reconciliation Statement
              </label>
              <select
                value={activeStatement?.id || ''}
                onChange={(e) => {
                  setSelectedStatementId(e.target.value)
                  setClearedMap({})
                }}
                className="w-full text-sm font-semibold text-[#38d4c5] bg-[#061e1c] border border-[#164e48] rounded-xl px-3.5 py-2 focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
              >
                {statements.map((s) => (
                  <option key={s.id} value={s.id} className="bg-[#082321]">
                    {new Date(s.statement_date).toLocaleDateString()} &mdash; ({s.status.toUpperCase()})
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>

      {/* Main Reconciliation Workspace */}
      {!activeStatement ? (
        <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl p-16 text-center shadow-xl backdrop-blur-md">
          <FileSpreadsheet className="w-14 h-14 text-[#9cbab6]/40 mx-auto mb-4" />
          <h3 className="text-lg font-bold text-[#e2f1ef]">No Bank Statement Available</h3>
          <p className="text-sm text-[#9cbab6] mt-1 max-w-md mx-auto">
            Create a bank statement with the opening and closing balances from your physical bank statement to begin matching movements.
          </p>
          <button
            onClick={() => setIsNewStatementModalOpen(true)}
            className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white font-semibold rounded-xl shadow-lg shadow-teal-950/50 transition-all text-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Create Bank Statement</span>
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* 5 Executive KPI Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {/* 1. Opening Balance */}
            <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl p-4 shadow-xl relative overflow-hidden backdrop-blur-md">
              <div className="flex items-center justify-between text-xs text-[#9cbab6] font-semibold uppercase tracking-wider">
                <span>Statement Opening</span>
                <Calendar className="w-4 h-4 text-[#9cbab6]" />
              </div>
              <div className="mt-3">
                <p className="text-xs text-[#9cbab6]">Physical statement baseline</p>
                <p className="text-xl font-bold font-mono text-[#e2f1ef] mt-0.5">
                  Rs. {openingBal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
              </div>
            </div>

            {/* 2. Cleared Debits */}
            <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl p-4 shadow-xl relative overflow-hidden backdrop-blur-md">
              <div className="flex items-center justify-between text-xs text-emerald-400 font-semibold uppercase tracking-wider">
                <span>Cleared Deposits (Dr)</span>
                <ArrowDownLeft className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="mt-3">
                <p className="text-xs text-[#9cbab6]">Matched incoming credits</p>
                <p className="text-xl font-bold font-mono text-emerald-400 mt-0.5">
                  +Rs. {clearedDebits.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
              </div>
            </div>

            {/* 3. Cleared Credits */}
            <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl p-4 shadow-xl relative overflow-hidden backdrop-blur-md">
              <div className="flex items-center justify-between text-xs text-rose-400 font-semibold uppercase tracking-wider">
                <span>Cleared Payments (Cr)</span>
                <ArrowUpRight className="w-4 h-4 text-rose-400" />
              </div>
              <div className="mt-3">
                <p className="text-xs text-[#9cbab6]">Matched disbursements</p>
                <p className="text-xl font-bold font-mono text-rose-400 mt-0.5">
                  -Rs. {clearedCredits.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
              </div>
            </div>

            {/* 4. Calculated Book Balance */}
            <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl p-4 shadow-xl relative overflow-hidden backdrop-blur-md">
              <div className="flex items-center justify-between text-xs text-[#38d4c5] font-semibold uppercase tracking-wider">
                <span>Calculated Book Balance</span>
                <BookOpen className="w-4 h-4 text-[#38d4c5]" />
              </div>
              <div className="mt-3">
                <p className="text-xs text-[#9cbab6]">Opening + Dr - Cr</p>
                <p className="text-xl font-bold font-mono text-[#38d4c5] mt-0.5">
                  Rs. {calculatedBookClosing.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
              </div>
            </div>

            {/* 5. Target & Variance */}
            <div className={`border rounded-2xl p-4 shadow-2xl relative overflow-hidden backdrop-blur-md ${
              isBalanced
                ? 'bg-gradient-to-br from-emerald-950/60 to-[#041a18] border-emerald-500/50'
                : 'bg-gradient-to-br from-rose-950/60 to-[#041a18] border-rose-500/50'
            }`}>
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider">
                <span className={isBalanced ? 'text-emerald-300' : 'text-rose-300'}>
                  {isBalanced ? 'Reconciled (Rs. 0.00)' : 'Variance (Difference)'}
                </span>
                {isBalanced ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-400 animate-pulse" />
                )}
              </div>
              <div className="mt-3">
                <p className="text-xs text-[#9cbab6]">
                  Target: Rs. {statementClosing.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </p>
                <p className={`text-xl font-bold font-mono mt-0.5 ${isBalanced ? 'text-emerald-300' : 'text-rose-300'}`}>
                  Rs. {variance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
              </div>
            </div>
          </div>

          {/* Variance Status Banner & Finalize Action */}
          <div
            className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl ${
              isBalanced
                ? 'bg-[#0a2f2b]/90 border-emerald-500/40 text-emerald-300'
                : 'bg-amber-950/40 border-amber-600/40 text-amber-200'
            }`}
          >
            <div className="flex items-center gap-3">
              {isBalanced ? (
                <div className="w-10 h-10 rounded-xl bg-emerald-900/50 border border-emerald-500/40 flex items-center justify-center text-emerald-300 shrink-0">
                  <Sparkles className="w-5 h-5" />
                </div>
              ) : (
                <div className="w-10 h-10 rounded-xl bg-amber-900/50 border border-amber-500/40 flex items-center justify-center text-amber-300 shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
              )}
              <div>
                <p className="text-sm font-bold text-[#e2f1ef]">
                  {isBalanced
                    ? 'Statement Reconciled to Rs. 0.00 Variance!'
                    : `Unreconciled Variance of Rs. ${variance.toFixed(2)}`}
                </p>
                <p className="text-xs text-[#9cbab6] mt-0.5">
                  {isBalanced
                    ? 'All selected movements match the physical statement balance exactly. You may lock and finalize this reconciliation.'
                    : 'Check or uncheck the items cleared on this statement. Finalization is locked until variance reaches zero.'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              {activeStatement.status === 'reconciled' ? (
                <span className="inline-flex items-center gap-2 px-4 py-2 bg-[#0c2f2c] border border-emerald-500/40 text-emerald-300 text-sm font-semibold rounded-xl shadow-sm">
                  <Lock className="w-4 h-4" /> Reconciled & Locked
                </span>
              ) : (
                <button
                  onClick={handleFinalize}
                  disabled={!isBalanced || finalizeMutation.isPending}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white font-semibold text-sm rounded-xl shadow-lg shadow-teal-950/50 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Lock className="w-4 h-4" />
                  <span>{finalizeMutation.isPending ? 'Finalizing...' : 'Finalize & Lock Reconciliation'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Unreconciled GL Transactions Matching Table */}
          <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl shadow-xl overflow-hidden backdrop-blur-md">
            <div className="p-4 border-b border-[#164e48] space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-base font-bold text-[#e2f1ef] flex items-center gap-2">
                    <span>General Ledger Bank Transactions Matching</span>
                    <span className="text-xs font-mono font-normal text-[#38d4c5] bg-[#0c2f2c] px-2 py-0.5 rounded border border-[#164e48]">
                      Up to {new Date(activeStatement.statement_date).toLocaleDateString()}
                    </span>
                  </h3>
                  <p className="text-xs text-[#9cbab6] mt-0.5">
                    Click any row or checkbox to toggle its cleared status against the bank statement.
                  </p>
                </div>

                {activeStatement.status !== 'reconciled' && (
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleSelectAll(true)}
                      className="px-3 py-1.5 text-xs font-semibold bg-[#061e1c] hover:bg-[#164e48] text-[#38d4c5] border border-[#164e48] rounded-lg transition-colors flex items-center gap-1.5"
                    >
                      <CheckSquare className="w-3.5 h-3.5" />
                      <span>Select All</span>
                    </button>
                    <button
                      onClick={() => handleSelectAll(false)}
                      className="px-3 py-1.5 text-xs font-semibold bg-[#061e1c] hover:bg-[#164e48] text-[#9cbab6] hover:text-[#e2f1ef] border border-[#164e48] rounded-lg transition-colors flex items-center gap-1.5"
                    >
                      <Square className="w-3.5 h-3.5" />
                      <span>Clear All</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Search & Filter Toolbar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[#164e48]/50">
                <div className="relative flex-1 max-w-sm">
                  <Search className="w-4 h-4 text-[#9cbab6] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Search ref #, narration, type..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="w-full pl-9 pr-3 py-1.5 bg-[#061e1c] border border-[#164e48] rounded-xl text-xs text-[#e2f1ef] placeholder-[#9cbab6]/50 focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { id: 'all' as const, label: `All (${glTransactions?.length || 0})` },
                    { id: 'cleared' as const, label: 'Cleared Only' },
                    { id: 'uncleared' as const, label: 'Uncleared Only' },
                    { id: 'debits' as const, label: 'Deposits (Dr)' },
                    { id: 'credits' as const, label: 'Withdrawals (Cr)' },
                  ].map((chip) => (
                    <button
                      key={chip.id}
                      onClick={() => setFilterType(chip.id)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all ${
                        filterType === chip.id
                          ? 'bg-[#164e48] text-[#38d4c5] border border-[#38d4c5]/40 font-semibold'
                          : 'bg-[#061e1c] text-[#9cbab6] hover:text-[#e2f1ef] border border-[#164e48]'
                      }`}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              {loadingGL ? (
                <div className="text-center py-16 text-sm text-[#9cbab6] flex flex-col items-center gap-3">
                  <RefreshCw className="w-6 h-6 animate-spin text-[#38d4c5]" />
                  <span>Loading ledger bank movements for matching...</span>
                </div>
              ) : !filteredGLTransactions || filteredGLTransactions.length === 0 ? (
                <div className="text-center py-16 text-sm text-[#9cbab6] flex flex-col items-center gap-3">
                  <FileText className="w-8 h-8 text-[#9cbab6]/50" />
                  <span>No GL transactions found matching this search or filter.</span>
                </div>
              ) : (
                <table className="w-full text-left text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-[#164e48] text-xs font-semibold uppercase text-[#9cbab6] tracking-wider bg-[#0a2f2b]/80">
                      <th className="py-3.5 px-4 w-14 text-center">Cleared</th>
                      <th className="py-3.5 px-4">Date</th>
                      <th className="py-3.5 px-4">Ref #</th>
                      <th className="py-3.5 px-4">Type</th>
                      <th className="py-3.5 px-4">Particulars / Narration</th>
                      <th className="py-3.5 px-4 text-right">Debit (Deposit)</th>
                      <th className="py-3.5 px-4 text-right">Credit (Withdrawal)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#164e48]/60">
                    {filteredGLTransactions.map((tx) => {
                      const isCleared = !!effectiveClearedMap[tx.id]?.is_cleared
                      const isDebit = Number(tx.debit_amount) > 0
                      const isCredit = Number(tx.credit_amount) > 0

                      return (
                        <tr
                          key={tx.id}
                          className={`transition-colors cursor-pointer ${
                            isCleared
                              ? 'bg-emerald-950/25 hover:bg-emerald-950/40'
                              : 'hover:bg-[#0c2f2c]/50'
                          }`}
                          onClick={() => handleToggleCleared(tx.id, activeStatement.statement_date)}
                        >
                          <td className="py-3.5 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={isCleared}
                              disabled={activeStatement.status === 'reconciled'}
                              onChange={() => handleToggleCleared(tx.id, activeStatement.statement_date)}
                              className="w-4 h-4 text-emerald-500 rounded border-[#164e48] bg-[#061e1c] focus:ring-[#38d4c5] focus:ring-offset-0 cursor-pointer"
                            />
                          </td>
                          <td className="py-3.5 px-4 text-[#9cbab6] whitespace-nowrap font-mono text-xs">
                            {tx.entry_date}
                          </td>
                          <td className="py-3.5 px-4 font-mono font-semibold text-[#38d4c5] whitespace-nowrap">
                            {tx.reference_number}
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <span className="capitalize px-2.5 py-0.5 rounded-full text-xs font-medium bg-[#0c2f2c] text-[#9cbab6] border border-[#164e48]">
                              {(tx.entry_type || 'gl_movement').replace(/_/g, ' ')}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-[#e2f1ef] max-w-sm truncate" title={tx.narration}>
                            {tx.narration}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono font-medium whitespace-nowrap">
                            {isDebit ? (
                              <span className="inline-flex items-center gap-1 text-emerald-400">
                                <ArrowDownLeft className="w-3.5 h-3.5" />
                                Rs. {Number(tx.debit_amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                              </span>
                            ) : (
                              <span className="text-[#9cbab6]/40">&mdash;</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono font-medium whitespace-nowrap">
                            {isCredit ? (
                              <span className="inline-flex items-center gap-1 text-rose-400">
                                <ArrowUpRight className="w-3.5 h-3.5" />
                                Rs. {Number(tx.credit_amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                              </span>
                            ) : (
                              <span className="text-[#9cbab6]/40">&mdash;</span>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-[#164e48] bg-[#0a2f2b]/90 font-mono text-xs font-bold">
                      <td colSpan={5} className="py-3.5 px-4 text-right uppercase text-[#9cbab6]">
                        Cleared Items Subtotal:
                      </td>
                      <td className="py-3.5 px-4 text-right text-emerald-400">
                        +Rs. {clearedDebits.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-3.5 px-4 text-right text-rose-400">
                        -Rs. {clearedCredits.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* New Bank Statement Modal */}
      {isNewStatementModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#082321] border border-[#164e48] w-full max-w-md rounded-2xl p-6 shadow-2xl space-y-5 text-[#e2f1ef] relative">
            <div className="flex items-center justify-between border-b border-[#164e48] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#0c2f2c] border border-[#38d4c5]/40 flex items-center justify-center text-[#38d4c5]">
                  <Landmark className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold">New Bank Statement</h3>
                  <p className="text-xs text-[#9cbab6]">Enter physical bank statement details</p>
                </div>
              </div>
              <button
                onClick={() => setIsNewStatementModalOpen(false)}
                className="p-1.5 text-[#9cbab6] hover:text-[#e2f1ef] rounded-lg hover:bg-[#0c2f2c] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateStatementSubmit} className="space-y-4 text-sm">
              <div>
                <label className="block text-xs font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                  Bank Account
                </label>
                <div className="p-3 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm font-semibold text-[#38d4c5]">
                  {currentBankAccount?.bank_name} &mdash; {currentBankAccount?.account_number}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                  Statement Date
                </label>
                <div className="relative">
                  <Calendar className="w-4 h-4 text-[#9cbab6] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="date"
                    value={newStatementDate}
                    onChange={(e) => setNewStatementDate(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-[#e2f1ef] focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                  Opening Balance (Rs.)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={newOpeningBalance}
                  onChange={(e) => setNewOpeningBalance(e.target.value ? Number(e.target.value) : '')}
                  className="w-full px-3 py-2.5 bg-[#061e1c] border border-[#164e48] rounded-xl text-base font-mono font-bold text-[#e2f1ef] focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                  Target Closing Balance (Rs.)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={newClosingBalance}
                  onChange={(e) => setNewClosingBalance(e.target.value ? Number(e.target.value) : '')}
                  className="w-full px-3 py-2.5 bg-[#061e1c] border border-[#164e48] rounded-xl text-base font-mono font-bold text-[#38d4c5] focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#164e48]">
                <button
                  type="button"
                  onClick={() => setIsNewStatementModalOpen(false)}
                  className="px-4 py-2 text-sm text-[#9cbab6] hover:text-[#e2f1ef] rounded-xl bg-[#061e1c] border border-[#164e48]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createStatementMutation.isPending}
                  className="px-5 py-2 bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white font-semibold text-sm rounded-xl shadow-lg shadow-teal-950/50 flex items-center gap-2"
                >
                  {createStatementMutation.isPending && <RefreshCw className="w-4 h-4 animate-spin" />}
                  <span>Create Statement</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          PRINTABLE TEMPLATE: Formal Bank Reconciliation Statement
      ───────────────────────────────────────────────────────────── */}
      <div id="bank-reconciliation-statement-printable" className="hidden">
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
                Bank Reconciliation Statement
              </h2>
            </div>
            <div style={{ textAlign: 'right', fontSize: '11px' }}>
              <p style={{ margin: '2px 0' }}><strong>Bank:</strong> {currentBankAccount?.bank_name}</p>
              <p style={{ margin: '2px 0' }}><strong>Account #:</strong> {currentBankAccount?.account_number}</p>
              <p style={{ margin: '2px 0' }}><strong>Statement Date:</strong> {activeStatement?.statement_date || new Date().toISOString().split('T')[0]}</p>
              <p style={{ margin: '2px 0' }}><strong>Status:</strong> {(activeStatement?.status || 'OPEN').toUpperCase()}</p>
            </div>
          </div>

          {/* Formal Reconciliation Schedule */}
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', marginBottom: '24px' }}>
            <tbody>
              <tr style={{ borderBottom: '1.5px solid #000', background: '#f5f5f5', fontWeight: 'bold' }}>
                <td style={{ padding: '8px 6px' }}>Balance as per Physical Bank Statement</td>
                <td style={{ padding: '8px 6px', textAlign: 'right' }}>
                  LKR {statementClosing.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </td>
              </tr>
              <tr>
                <td style={{ padding: '6px 6px', fontWeight: 'bold' }}>Add: Deposits in Transit / Uncredited Receipts</td>
                <td style={{ padding: '6px 6px', textAlign: 'right' }}>
                  LKR {unclearedDebits.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </td>
              </tr>
              <tr style={{ borderBottom: '1px solid #ddd' }}>
                <td style={{ padding: '6px 6px', fontWeight: 'bold' }}>Less: Unpresented Cheques / Outstanding Payments</td>
                <td style={{ padding: '6px 6px', textAlign: 'right' }}>
                  (LKR {unclearedCredits.toLocaleString('en-US', { minimumFractionDigits: 2 })})
                </td>
              </tr>
              <tr style={{ borderBottom: '1.5px solid #000', background: '#f5f5f5', fontWeight: 'bold' }}>
                <td style={{ padding: '8px 6px' }}>Adjusted Bank Balance</td>
                <td style={{ padding: '8px 6px', textAlign: 'right' }}>
                  LKR {(statementClosing + unclearedDebits - unclearedCredits).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </td>
              </tr>
              <tr style={{ borderBottom: '1px solid #ddd' }}>
                <td style={{ padding: '8px 6px', fontWeight: 'bold' }}>Balance as per General Ledger (Books)</td>
                <td style={{ padding: '8px 6px', textAlign: 'right' }}>
                  LKR {calculatedBookClosing.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </td>
              </tr>
              <tr style={{ borderTop: '2px solid #000', borderBottom: '2px solid #000', fontWeight: 'bold', background: '#e5e5e5' }}>
                <td style={{ padding: '8px 6px' }}>Reconciliation Variance / Difference</td>
                <td style={{ padding: '8px 6px', textAlign: 'right', color: isBalanced ? '#000' : '#b91c1c' }}>
                  LKR {variance.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </td>
              </tr>
            </tbody>
          </table>

          {/* Words */}
          <div style={{ margin: '16px 0', padding: '10px', background: '#fafafa', border: '1px solid #ddd', fontSize: '11px' }}>
            <p style={{ margin: 0 }}>
              <strong>Closing Reconciled Amount in Words:</strong> {numberToWords(statementClosing)}
            </p>
          </div>

          {/* Signatures */}
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '60px', fontSize: '11px' }}>
            <div style={{ textAlign: 'center', width: '28%', borderTop: '1px dashed #000', paddingTop: '4px' }}>
              Prepared By (Accountant)
            </div>
            <div style={{ textAlign: 'center', width: '28%', borderTop: '1px dashed #000', paddingTop: '4px' }}>
              Checked & Verified By (Finance Manager)
            </div>
            <div style={{ textAlign: 'center', width: '28%', borderTop: '1px dashed #000', paddingTop: '4px' }}>
              Authorized Signatory (CFO / Director)
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
