import React, { useState, useMemo, useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  BookOpenCheck,
  PlusCircle,
  CheckCircle2,
  Trash2,
  ArrowRightLeft,
  FileSpreadsheet,
  RefreshCw,
  ArrowUpRight,
  ArrowDownLeft,
  AlertTriangle,
  X,
  ExternalLink,
  Printer,
  Eye,
  Building2,
  Layers,
  Sparkles,
  Search,
  Wallet,
  Banknote,
  Plus,
} from 'lucide-react'
import { listLookup } from '../services/masterData'
import { requireSupabase } from '../services/client'
import { getErrorMessage } from '../lib/errors'
import { useAuthStore } from '../stores/authStore'
import {
  fetchJournalEntries,
  createJournalEntry,
  postJournalEntryService,
  fetchDebitCreditNotes,
  createDebitCreditNote,
} from '../services/accountingService'
import type { JournalEntry } from '../types/admin'

const formatCurrency = (val: number) => {
  return new Intl.NumberFormat('en-LK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val || 0)
}

interface DraftLine {
  account_id: string
  description: string
  debit: number
  credit: number
}

const REFERENCE_TYPES = [
  { value: 'manual', label: 'Manual Adjustment Voucher' },
  { value: 'accrual', label: 'Payroll & Operating Accrual' },
  { value: 'amortization', label: 'Prepayment Amortization' },
  { value: 'correction', label: 'Reclassification / Error Correction' },
  { value: 'depreciation', label: 'Fixed Assets Depreciation' },
  { value: 'tax', label: 'VAT / Tax Adjustment' },
]

export const JournalEntriesPage: React.FC = () => {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  // ── Tabs & View States ─────────────────────────────────────────────────────
  const [activeTab, setActiveTab] = useState<'journals' | 'create' | 'notes'>('journals')
  const [statusFilter, setStatusFilter] = useState<'all' | 'draft' | 'posted'>('all')
  const [refTypeFilter, setRefTypeFilter] = useState<string>('all')
  const [search, setSearch] = useState('')

  // ── Inspection & Print States ──────────────────────────────────────────────
  const [inspectJournal, setInspectJournal] = useState<JournalEntry | null>(null)
  const [journalToPrint, setJournalToPrint] = useState<JournalEntry | null>(null)

  // ── Create Journal Form State ──────────────────────────────────────────────
  const [branchId, setBranchId] = useState('')
  const [entryDate, setEntryDate] = useState<string>(new Date().toISOString().slice(0, 10))
  const [referenceType, setReferenceType] = useState('manual')
  const [journalDescription, setJournalDescription] = useState('')
  const [lines, setLines] = useState<DraftLine[]>([
    { account_id: '', description: '', debit: 0, credit: 0 },
    { account_id: '', description: '', debit: 0, credit: 0 },
  ])
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  // ── Adjustment Note Modal State ────────────────────────────────────────────
  const [showNoteModal, setShowNoteModal] = useState(false)
  const [noteType, setNoteType] = useState<'debit_note' | 'credit_note'>('credit_note')
  const [entityType, setEntityType] = useState<'customer' | 'vendor'>('customer')
  const [entityId, setEntityId] = useState('')
  const [noteAmount, setNoteAmount] = useState<number>(0)
  const [noteReason, setNoteReason] = useState('')

  const notify = (message: string, type: 'success' | 'error' = 'success') => {
    setNotice({ type, message })
    setTimeout(() => setNotice(null), 5000)
  }

  // ── Lookups ────────────────────────────────────────────────────────────────
  const { data: accounts = [] } = useQuery({
    queryKey: ['lookup', 'chart_of_accounts'],
    queryFn: async () => (await listLookup('chart_of_accounts', 'account_name')) || [],
  })

  const { data: branches = [] } = useQuery({
    queryKey: ['lookup', 'branches'],
    queryFn: async () => (await listLookup('branches', 'name')) || [],
  })

  const { data: customers = [] } = useQuery({
    queryKey: ['lookup', 'customers'],
    queryFn: async () => (await listLookup('customers', 'name')) || [],
  })

  const { data: vendors = [] } = useQuery({
    queryKey: ['lookup', 'vendors'],
    queryFn: async () => (await listLookup('vendors', 'name')) || [],
  })

  // ── Live Supabase Realtime subscription for Journal Entries & Notes ─────────
  useEffect(() => {
    let client: ReturnType<typeof requireSupabase>
    try {
      client = requireSupabase()
    } catch (err) {
      console.error('Realtime journal_entries init failed:', err)
      return
    }
    const channel = client
      .channel('journal-entries-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'journal_entries' },
        () => {
          void queryClient.invalidateQueries({ queryKey: ['journal-entries'] })
          void queryClient.invalidateQueries({ queryKey: ['general-ledger-report'] })
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'journal_entry_lines' },
        () => {
          void queryClient.invalidateQueries({ queryKey: ['journal-entries'] })
          void queryClient.invalidateQueries({ queryKey: ['general-ledger-report'] })
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'debit_credit_notes' },
        () => {
          void queryClient.invalidateQueries({ queryKey: ['debit-credit-notes'] })
        }
      )
      .subscribe()

    return () => {
      void client.removeChannel(channel)
    }
  }, [queryClient])

  // ── Journal & Note Queries ─────────────────────────────────────────────────
  const {
    data: journals = [],
    isLoading: loadingJournals,
    isError: journalsIsError,
    error: journalsError,
    refetch: refetchJournals,
    isFetching: fetchingJournals,
  } = useQuery({
    queryKey: ['journal-entries'],
    queryFn: () => fetchJournalEntries(),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  })

  const { data: notes = [], refetch: refetchNotes } = useQuery({
    queryKey: ['debit-credit-notes'],
    queryFn: () => fetchDebitCreditNotes(),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  })

  // ── KPIs ───────────────────────────────────────────────────────────────────
  const kpis = useMemo(() => {
    const totalJournals = journals.length
    const totalDebit = journals
      .filter((j) => j.status === 'posted')
      .reduce((sum, j) => sum + (j.total_debit || 0), 0)
    const totalCredit = journals
      .filter((j) => j.status === 'posted')
      .reduce((sum, j) => sum + (j.total_credit || 0), 0)
    const pendingDrafts = journals.filter((j) => j.status === 'draft')
    const pendingAmount = pendingDrafts.reduce((sum, j) => sum + (j.total_debit || 0), 0)

    return {
      totalJournals,
      totalDebit,
      totalCredit,
      pendingDraftCount: pendingDrafts.length,
      pendingDraftAmount: pendingAmount,
      totalNotes: notes.length,
    }
  }, [journals, notes])

  // ── Mutations ──────────────────────────────────────────────────────────────
  const invalidateAccountingQueries = () => {
    const keys = [
      'journal-entries',
      'general-ledger-report',
      'gl-summary-by-account',
      'gl-accounts-lookup',
      'chart-of-accounts',
      'coa-accounts',
      'report-trial-balance',
      'report-day-book',
      'report-profit-loss',
      'report-expense-summary',
      'day-book-balance-report',
      'audit-trail',
    ]
    keys.forEach((key) => queryClient.invalidateQueries({ queryKey: [key] }))
  }

  const createJournalMutation = useMutation({
    mutationFn: createJournalEntry,
    onSuccess: (data) => {
      notify(`Journal Voucher ${data.entry_number} created in draft status!`)
      invalidateAccountingQueries()
      resetJournalForm()
      setActiveTab('journals')
    },
    onError: (err: Error) => {
      notify(getErrorMessage(err, 'Failed to create journal entry'), 'error')
    },
  })

  const postJournalMutation = useMutation({
    mutationFn: async (id: string) => {
      const actorId = useAuthStore.getState().user?.id || '00000000-0000-0000-0000-000000000000'
      await postJournalEntryService(id, actorId)
    },
    onSuccess: () => {
      notify('Journal Voucher posted to General Ledger!')
      invalidateAccountingQueries()
    },
    onError: (err: Error) => {
      notify(getErrorMessage(err, 'Failed to post journal entry'), 'error')
    },
  })

  const createNoteMutation = useMutation({
    mutationFn: createDebitCreditNote,
    onSuccess: (data) => {
      notify(`Adjustment Note ${data.note_number} issued successfully!`)
      queryClient.invalidateQueries({ queryKey: ['debit-credit-notes'] })
      queryClient.invalidateQueries({ queryKey: ['adjustment-notes-list'] })
      invalidateAccountingQueries()
      setShowNoteModal(false)
      resetNoteForm()
    },
    onError: (err: Error) => {
      notify(getErrorMessage(err, 'Failed to create adjustment note'), 'error')
    },
  })

  // ── Double-Entry Math & Balance Validation ─────────────────────────────────
  const totalDebit = lines.reduce((sum, l) => sum + (Number(l.debit) || 0), 0)
  const totalCredit = lines.reduce((sum, l) => sum + (Number(l.credit) || 0), 0)
  const balanceDelta = Math.abs(totalDebit - totalCredit)
  const isBalanced = balanceDelta < 0.001 && totalDebit > 0

  function handleAddLine() {
    setLines([...lines, { account_id: '', description: '', debit: 0, credit: 0 }])
  }

  function handleRemoveLine(index: number) {
    if (lines.length <= 2) return
    setLines(lines.filter((_, i) => i !== index))
  }

  function updateLine(index: number, field: keyof DraftLine, val: string | number) {
    const updated = [...lines]
    const numVal = Number(val) || 0
    const cur = { ...updated[index]!, [field]: val }
    if (field === 'debit' && numVal > 0) cur.credit = 0
    if (field === 'credit' && numVal > 0) cur.debit = 0
    updated[index] = cur
    setLines(updated)
  }

  // Quick Auto-Balance: adds a balancing debit or credit to the last line
  function handleAutoBalance() {
    if (lines.length === 0) return
    const diff = totalDebit - totalCredit
    const lastIdx = lines.length - 1
    const lastLine = { ...lines[lastIdx]! }

    if (diff > 0) {
      // Debits exceed credits: need additional credit
      lastLine.credit = Number((Number(lastLine.credit || 0) + diff).toFixed(2))
      lastLine.debit = 0
    } else if (diff < 0) {
      // Credits exceed debits: need additional debit
      lastLine.debit = Number((Number(lastLine.debit || 0) + Math.abs(diff)).toFixed(2))
      lastLine.credit = 0
    }
    const updated = [...lines]
    updated[lastIdx] = lastLine
    setLines(updated)
  }

  function resetJournalForm() {
    setJournalDescription('')
    setLines([
      { account_id: '', description: '', debit: 0, credit: 0 },
      { account_id: '', description: '', debit: 0, credit: 0 },
    ])
  }

  function resetNoteForm() {
    setNoteAmount(0)
    setNoteReason('')
    setEntityId('')
  }

  // ── Filtered Journals ──────────────────────────────────────────────────────
  const filteredJournals = useMemo(() => {
    return journals.filter((j) => {
      if (statusFilter !== 'all' && j.status !== statusFilter) return false
      if (refTypeFilter !== 'all' && j.reference_type !== refTypeFilter) return false
      if (search.trim()) {
        const q = search.toLowerCase()
        return (
          j.entry_number.toLowerCase().includes(q) ||
          j.description.toLowerCase().includes(q) ||
          (j.lines || []).some(
            (l) =>
              (l.account_code && l.account_code.toLowerCase().includes(q)) ||
              (l.account_name && l.account_name.toLowerCase().includes(q)) ||
              (l.description && l.description.toLowerCase().includes(q))
          )
        )
      }
      return true
    })
  }, [journals, statusFilter, refTypeFilter, search])

  // ── Print Voucher Trigger ──────────────────────────────────────────────────
  const handlePrintVoucher = (j: JournalEntry) => {
    setJournalToPrint(j)
    setTimeout(() => {
      window.print()
    }, 150)
  }

  return (
    <div className="space-y-6 pb-16 font-sans">
      {/* ── SUB-NAVIGATION BAR ─────────────────────────────────────────────── */}
      <div className="bg-[#031413]/85 backdrop-blur-md border border-[#164e48] rounded-2xl px-5 py-3 shadow-lg flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 overflow-x-auto py-1 scrollbar-none">
          <Link
            to="/finance/journals"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all bg-[#0d332e] text-[#38d4c5] border border-[#1b5e56] shadow-sm"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#38d4c5]" />
            Journal Entries & Adjustments
          </Link>

          <Link
            to="/finance/general-ledger"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <BookOpenCheck className="w-3.5 h-3.5 text-[#5ec99a]" />
            General Ledger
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
            <Layers className="w-3.5 h-3.5 text-[#fbbf24]" />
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
            <Banknote className="w-3.5 h-3.5 text-[#a78bfa]" />
            Petty Cash & Imprest
          </Link>
        </div>

        {/* Global Header Actions */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              refetchJournals()
              refetchNotes()
            }}
            disabled={fetchingJournals}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-[#061e1c] text-[#9abfad] border border-[#164e48] hover:bg-[#0c302a] hover:text-white transition-all cursor-pointer"
            title="Refresh Journal Vouchers"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#38d4c5] ${fetchingJournals ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          <button
            type="button"
            onClick={() => setShowNoteModal(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl bg-[#061e1c] text-[#38d4c5] border border-[#164e48] hover:bg-[#0c302a] hover:text-white transition-all cursor-pointer"
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            Issue Adjustment Note
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('create')}
            className="flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-xl shadow-md bg-gradient-to-r from-[#10b981] to-[#059669] text-white hover:brightness-110 active:scale-95 transition-all cursor-pointer"
          >
            <PlusCircle className="w-4 h-4" />
            New Journal Voucher
          </button>
        </div>
      </div>

      {/* ── NOTIFICATION BANNER ────────────────────────────────────────────── */}
      {notice && (
        <div
          className={`p-4 rounded-2xl flex items-center gap-3 text-sm font-semibold border backdrop-blur-md shadow-lg animate-in fade-in duration-200 ${
            notice.type === 'error'
              ? 'bg-[#2a0b12]/90 text-[#fb7185] border-[#5c1d28]'
              : 'bg-[#062c26]/90 text-[#34d399] border-[#164e48]'
          }`}
        >
          {notice.type === 'error' ? (
            <AlertTriangle className="w-5 h-5 flex-shrink-0 text-[#f43f5e]" />
          ) : (
            <CheckCircle2 className="w-5 h-5 flex-shrink-0 text-[#10b981]" />
          )}
          <span>{notice.message}</span>
        </div>
      )}

      {/* ── 5 EXECUTIVE KPI METRIC CARDS ─────────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        {/* 1. Total Journals */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">
              Journal Vouchers (JV)
            </span>
            <div className="p-2 rounded-xl bg-[#021110] border border-[#164e48] text-[#38d4c5]">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-white tracking-tight">
              {kpis.totalJournals}
            </div>
            <div className="text-[11px] text-[#8fa89e] mt-1">
              Total manual double-entry vouchers
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-[#38d4c5]/5 rounded-full blur-xl pointer-events-none" />
        </div>

        {/* 2. Total Posted Debits */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">
              Total Posted Debits
            </span>
            <div className="p-2 rounded-xl bg-[#021110] border border-[#164e48] text-[#34d399]">
              <ArrowDownLeft className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-[#34d399] tracking-tight">
              Rs. {formatCurrency(kpis.totalDebit)}
            </div>
            <div className="text-[11px] text-[#8fa89e] mt-1">
              Total posted journal debits
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-[#34d399]/5 rounded-full blur-xl pointer-events-none" />
        </div>

        {/* 3. Total Posted Credits */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">
              Total Posted Credits
            </span>
            <div className="p-2 rounded-xl bg-[#021110] border border-[#164e48] text-[#fb7185]">
              <ArrowUpRight className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-[#fb7185] tracking-tight">
              Rs. {formatCurrency(kpis.totalCredit)}
            </div>
            <div className="text-[11px] text-[#8fa89e] mt-1">
              Total posted journal credits
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-[#fb7185]/5 rounded-full blur-xl pointer-events-none" />
        </div>

        {/* 4. Drafts Awaiting Posting */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">
              Pending Drafts
            </span>
            <div className="p-2 rounded-xl bg-[#021110] border border-[#164e48] text-[#fbbf24]">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-[#fbbf24] tracking-tight">
              {kpis.pendingDraftCount}
            </div>
            <div className="text-[11px] text-[#8fa89e] mt-1">
              Rs. {formatCurrency(kpis.pendingDraftAmount)} awaiting GL posting
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-[#fbbf24]/5 rounded-full blur-xl pointer-events-none" />
        </div>

        {/* 5. Active Adjustment Notes */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">
              Adjustment Notes
            </span>
            <div className="p-2 rounded-xl bg-[#021110] border border-[#164e48] text-[#38bdf8]">
              <ArrowRightLeft className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-[#38bdf8] tracking-tight">
              {kpis.totalNotes}
            </div>
            <div className="text-[11px] text-[#8fa89e] mt-1">
              Customer & vendor debit/credit notes
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-[#38bdf8]/5 rounded-full blur-xl pointer-events-none" />
        </div>
      </div>

      {/* ── 3 OPERATIONAL TABS ────────────────────────────────────────────── */}
      <div className="flex items-center gap-2 border-b border-[#164e48] pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('journals')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'journals'
              ? 'bg-[#0d332e] text-[#38d4c5] border border-[#1b5e56] shadow-sm'
              : 'text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#061e1c]'
          }`}
        >
          <FileSpreadsheet className="w-4 h-4" />
          Journal Vouchers Registry ({filteredJournals.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('create')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'create'
              ? 'bg-[#0d332e] text-[#38d4c5] border border-[#1b5e56] shadow-sm'
              : 'text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#061e1c]'
          }`}
        >
          <PlusCircle className="w-4 h-4" />
          New Double-Entry Journal Voucher
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('notes')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'notes'
              ? 'bg-[#0d332e] text-[#38d4c5] border border-[#1b5e56] shadow-sm'
              : 'text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#061e1c]'
          }`}
        >
          <ArrowRightLeft className="w-4 h-4" />
          Debit & Credit Adjustment Notes ({notes.length})
        </button>
      </div>

      {/* ── TAB 1: JOURNAL VOUCHERS REGISTRY ──────────────────────────────── */}
      {activeTab === 'journals' && (
        <div className="space-y-4">
          {/* Filter Bar */}
          <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg backdrop-blur-md flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold text-[#8fa89e] uppercase tracking-wider mr-1">
                Status:
              </span>
              {(['all', 'draft', 'posted'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 text-xs font-bold rounded-xl transition-all cursor-pointer ${
                    statusFilter === st
                      ? 'bg-[#10b981] text-white shadow-md'
                      : 'bg-[#021110] text-[#8fa89e] border border-[#164e48] hover:bg-[#092925] hover:text-white'
                  }`}
                >
                  {st.toUpperCase()}
                </button>
              ))}

              <div className="h-5 w-[1px] bg-[#164e48] mx-2 hidden sm:block" />

              <span className="text-[11px] font-bold text-[#8fa89e] uppercase tracking-wider mr-1">
                Type:
              </span>
              <select
                value={refTypeFilter}
                onChange={(e) => setRefTypeFilter(e.target.value)}
                className="px-3 py-1.5 text-xs font-semibold rounded-xl bg-[#021110] text-white border border-[#164e48] focus:border-[#38d4c5] outline-none"
              >
                <option value="all">All Reference Types</option>
                {REFERENCE_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-3 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-72">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#5ec99a]" />
                <input
                  type="text"
                  placeholder="Search JV #, description, or accounts..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full pl-9 pr-3.5 py-1.5 text-xs rounded-xl bg-[#021110] text-white placeholder-[#507267] border border-[#164e48] focus:border-[#38d4c5] outline-none transition-all"
                />
              </div>

              <button
                type="button"
                onClick={() => window.print()}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl bg-[#021110] text-[#38d4c5] border border-[#164e48] hover:bg-[#0c302a] transition-all cursor-pointer"
                title="Print Journal Register"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Register
              </button>
            </div>
          </div>

          {/* Vouchers List / Cards */}
          {loadingJournals ? (
            <div className="p-16 text-center text-[#8fa89e] bg-[#061e1c]/85 border border-[#164e48] rounded-2xl">
              <RefreshCw className="w-6 h-6 animate-spin mx-auto text-[#38d4c5] mb-2" />
              Loading journal vouchers...
            </div>
          ) : journalsIsError ? (
            <div className="p-10 text-center text-rose-300 bg-rose-950/30 border border-rose-500/40 rounded-2xl">
              <AlertTriangle className="w-6 h-6 mx-auto mb-2 text-rose-400" />
              <div className="font-bold">Failed to load journal entries</div>
              <div className="text-xs text-rose-300/80 mt-1">{getErrorMessage(journalsError)}</div>
            </div>
          ) : filteredJournals.length > 0 ? (
            <div className="space-y-3">
              {filteredJournals.map((j) => (
                <div
                  key={j.id}
                  className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-5 shadow-lg backdrop-blur-md hover:border-[#1b5e56] transition-all cursor-pointer group"
                  onClick={() => setInspectJournal(j)}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#164e48]/70 pb-3">
                    <div className="flex items-center gap-3">
                      <span className="font-mono font-black text-sm text-[#38d4c5]">
                        {j.entry_number}
                      </span>
                      <span className="text-xs text-[#8fa89e] font-mono">
                        {j.entry_date}
                      </span>
                      <span className="text-[10px] px-2.5 py-0.5 bg-[#021110] text-[#9abfad] border border-[#164e48] rounded-full font-bold uppercase tracking-wider">
                        {j.reference_type || 'Manual'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2.5" onClick={(e) => e.stopPropagation()}>
                      {j.status === 'draft' ? (
                        <>
                          <span className="px-2.5 py-0.5 bg-[#3b2308] text-[#fbbf24] border border-[#92400e] text-[10px] font-bold rounded-full uppercase tracking-wider">
                            Draft (Unposted)
                          </span>
                          <button
                            type="button"
                            onClick={() => postJournalMutation.mutate(j.id)}
                            disabled={postJournalMutation.isPending}
                            className="px-3 py-1 bg-gradient-to-r from-[#10b981] to-[#059669] text-white text-xs font-bold rounded-xl shadow-sm hover:brightness-110 transition-all cursor-pointer flex items-center gap-1"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Post to GL
                          </button>
                        </>
                      ) : (
                        <span className="px-2.5 py-0.5 bg-[#062c26] text-[#34d399] border border-[#164e48] text-[10px] font-bold rounded-full uppercase tracking-wider flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> Posted to GL
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={() => handlePrintVoucher(j)}
                        className="p-1.5 rounded-lg bg-[#021110] text-[#9abfad] hover:text-[#38d4c5] border border-[#164e48] transition-colors cursor-pointer"
                        title="Print Official Journal Voucher"
                      >
                        <Printer className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => setInspectJournal(j)}
                        className="p-1.5 rounded-lg bg-[#021110] text-[#8fa89e] hover:text-white border border-[#164e48] transition-colors cursor-pointer"
                        title="Inspect Double-Entry Details"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <p className="text-xs font-semibold text-white mt-3 mb-2">{j.description}</p>

                  {/* Lines Table Preview */}
                  <div className="bg-[#021110] rounded-xl border border-[#164e48] overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#041a18] text-[#8fa89e] text-[10px] font-bold uppercase tracking-wider border-b border-[#164e48]">
                        <tr>
                          <th className="py-2 px-3">Account Code & Title</th>
                          <th className="py-2 px-3">Particulars / Memo</th>
                          <th className="py-2 px-3 text-right">Debit (LKR)</th>
                          <th className="py-2 px-3 text-right">Credit (LKR)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#164e48]/50">
                        {j.lines?.map((line, idx) => (
                          <tr key={idx} className="hover:bg-[#062421]/50">
                            <td className="py-2 px-3 font-medium text-white">
                              <span className="font-mono text-[#38d4c5] mr-1.5 font-bold">
                                {line.account_code || 'ACC'}
                              </span>
                              - {line.account_name || 'Account'}
                            </td>
                            <td className="py-2 px-3 text-[#9abfad]">{line.description || '—'}</td>
                            <td className="py-2 px-3 text-right font-mono font-bold text-[#34d399]">
                              {line.debit > 0 ? formatCurrency(line.debit) : '—'}
                            </td>
                            <td className="py-2 px-3 text-right font-mono font-bold text-[#fb7185]">
                              {line.credit > 0 ? formatCurrency(line.credit) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="border-t border-[#164e48] bg-[#021110] font-bold text-white text-xs">
                        <tr>
                          <td colSpan={2} className="py-2 px-3 text-right text-[#8fa89e]">
                            Balanced Totals:
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-[#34d399] font-black">
                            Rs. {formatCurrency(j.total_debit)}
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-[#fb7185] font-black">
                            Rs. {formatCurrency(j.total_credit)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-16 text-center text-[#8fa89e]">
              <FileSpreadsheet className="w-12 h-12 text-[#1b5e56] mx-auto mb-3" />
              <h3 className="text-base font-bold text-white">No journal vouchers found</h3>
              <p className="text-xs text-[#8fa89e] mt-1 max-w-sm mx-auto">
                Click "+ New Double-Entry Journal Voucher" to post adjusting, payroll, accrual, or depreciation journal vouchers.
              </p>
            </div>
          )}
        </div>
      )}

      {/* ── TAB 2: NEW DOUBLE-ENTRY JOURNAL VOUCHER BUILDER ──────────────── */}
      {activeTab === 'create' && (
        <div className="space-y-6">
          <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-6 shadow-xl backdrop-blur-md">
            <div className="flex items-center justify-between border-b border-[#164e48] pb-4 mb-6">
              <div>
                <span className="text-[10px] font-bold text-[#38d4c5] uppercase tracking-wider flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  Double-Entry Journal Engine
                </span>
                <h3 className="text-lg font-black text-white mt-0.5">
                  New Manual Journal Voucher (JV)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('journals')}
                className="px-3 py-1.5 rounded-xl bg-[#021110] text-[#9abfad] hover:text-white border border-[#164e48] text-xs font-semibold transition-colors cursor-pointer"
              >
                Cancel & Return
              </button>
            </div>

            {/* Header Form Inputs */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6 text-xs">
              <div>
                <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1.5">
                  Voucher Date *
                </label>
                <input
                  type="date"
                  value={entryDate}
                  onChange={(e) => setEntryDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#021110] text-white border border-[#164e48] focus:border-[#38d4c5] outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1.5">
                  Operating Branch *
                </label>
                <select
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#021110] text-white border border-[#164e48] focus:border-[#38d4c5] outline-none"
                >
                  <option value="">Main Flagship Store - Colombo 03</option>
                  {branches.map((b) => (
                    <option key={b.value} value={b.value}>{b.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1.5">
                  Reference / Adjustment Type *
                </label>
                <select
                  value={referenceType}
                  onChange={(e) => setReferenceType(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#021110] text-white border border-[#164e48] focus:border-[#38d4c5] outline-none"
                >
                  {REFERENCE_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1.5">
                  Primary Memo / Justification *
                </label>
                <input
                  type="text"
                  placeholder="e.g. Month-End Showroom Depreciation Allocation"
                  value={journalDescription}
                  onChange={(e) => setJournalDescription(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#021110] text-white border border-[#164e48] focus:border-[#38d4c5] outline-none"
                />
              </div>
            </div>

            {/* Double-Entry Multi-Line Builder */}
            <div className="space-y-3 mb-6">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-white uppercase tracking-wider">
                  Journal Lines Breakdown
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleAutoBalance}
                    disabled={balanceDelta === 0}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl bg-[#021110] text-[#fbbf24] hover:bg-[#0c302a] border border-[#164e48] disabled:opacity-40 transition-all cursor-pointer"
                    title="Automatically balance debit and credit difference"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Auto-Balance ({formatCurrency(balanceDelta)})
                  </button>

                  <button
                    type="button"
                    onClick={handleAddLine}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl bg-[#0d332e] text-[#38d4c5] border border-[#1b5e56] hover:bg-[#12423c] transition-all cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Line
                  </button>
                </div>
              </div>

              <div className="bg-[#021110] rounded-2xl border border-[#164e48] overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#041a18] text-[#8fa89e] text-[10px] font-bold uppercase tracking-wider border-b border-[#164e48]">
                    <tr>
                      <th className="py-2.5 px-3 w-1/3">Chart of Account *</th>
                      <th className="py-2.5 px-3 w-1/3">Line Particulars / Sub-Memo</th>
                      <th className="py-2.5 px-3 text-right w-1/6">Debit (LKR)</th>
                      <th className="py-2.5 px-3 text-right w-1/6">Credit (LKR)</th>
                      <th className="py-2.5 px-3 w-10 text-center"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#164e48]/50">
                    {lines.map((line, idx) => (
                      <tr key={idx} className="hover:bg-[#062421]/50">
                        <td className="p-2">
                          <select
                            value={line.account_id}
                            onChange={(e) => updateLine(idx, 'account_id', e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded-lg bg-[#061e1c] text-white border border-[#164e48] focus:border-[#38d4c5] outline-none text-xs"
                          >
                            <option value="">Select General Ledger Account...</option>
                            {accounts.map((a) => (
                              <option key={a.value} value={a.value}>{a.label}</option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2">
                          <input
                            type="text"
                            placeholder="Line narration or invoice reference"
                            value={line.description}
                            onChange={(e) => updateLine(idx, 'description', e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded-lg bg-[#061e1c] text-white border border-[#164e48] focus:border-[#38d4c5] outline-none text-xs"
                          />
                        </td>
                        <td className="p-2 text-right">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            placeholder="0.00"
                            value={line.debit || ''}
                            onChange={(e) => updateLine(idx, 'debit', e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded-lg bg-[#061e1c] text-[#34d399] font-mono font-bold text-right border border-[#164e48] focus:border-[#38d4c5] outline-none text-xs"
                          />
                        </td>
                        <td className="p-2 text-right">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            placeholder="0.00"
                            value={line.credit || ''}
                            onChange={(e) => updateLine(idx, 'credit', e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded-lg bg-[#061e1c] text-[#fb7185] font-mono font-bold text-right border border-[#164e48] focus:border-[#38d4c5] outline-none text-xs"
                          />
                        </td>
                        <td className="p-2 text-center">
                          <button
                            type="button"
                            onClick={() => handleRemoveLine(idx)}
                            disabled={lines.length <= 2}
                            className="p-1 rounded text-[#8fa89e] hover:text-[#f43f5e] disabled:opacity-30 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t border-[#164e48] bg-[#021110] font-bold text-white text-xs">
                    <tr>
                      <td colSpan={2} className="py-3 px-3 text-right text-[#8fa89e]">
                        Total Entry Movement:
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-[#34d399] font-black text-sm">
                        Rs. {formatCurrency(totalDebit)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-[#fb7185] font-black text-sm">
                        Rs. {formatCurrency(totalCredit)}
                      </td>
                      <td></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* Live Balance Status Indicator Banner */}
            <div
              className={`p-4 rounded-2xl flex items-center justify-between gap-4 border text-xs font-semibold ${
                isBalanced
                  ? 'bg-[#062c26]/90 text-[#34d399] border-[#164e48]'
                  : 'bg-[#3b1219]/90 text-[#fca5a5] border-[#881337]'
              }`}
            >
              <div className="flex items-center gap-3">
                {isBalanced ? (
                  <CheckCircle2 className="w-5 h-5 text-[#10b981] flex-shrink-0" />
                ) : (
                  <AlertTriangle className="w-5 h-5 text-[#f43f5e] flex-shrink-0 animate-pulse" />
                )}
                <div>
                  <div className="font-bold text-sm text-white">
                    {isBalanced ? 'Entry Is Perfectly Balanced (Debits = Credits)' : 'Entry Is Out of Balance!'}
                  </div>
                  <div className="mt-0.5">
                    {isBalanced ? (
                      <span>Ready to save and post to General Ledger. Net discrepancy is Rs. 0.00.</span>
                    ) : (
                      <span>
                        Debits must equal Credits prior to saving. Difference is{' '}
                        <strong className="text-white font-mono">Rs. {formatCurrency(balanceDelta)}</strong>.
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {!isBalanced && (
                <button
                  type="button"
                  onClick={handleAutoBalance}
                  className="px-3.5 py-1.5 bg-[#f43f5e] hover:bg-[#e11d48] text-white font-bold rounded-xl text-xs transition-colors cursor-pointer flex-shrink-0"
                >
                  Balance Entry
                </button>
              )}
            </div>

            {/* Form Footer Action */}
            <div className="mt-6 pt-4 border-t border-[#164e48] flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={resetJournalForm}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-white transition-colors cursor-pointer"
              >
                Reset Form
              </button>

              <button
                type="button"
                disabled={
                  !isBalanced ||
                  !journalDescription.trim() ||
                  lines.some((l) => !l.account_id) ||
                  createJournalMutation.isPending
                }
                onClick={() =>
                  createJournalMutation.mutate({
                    branch_id: branchId || branches[0]?.value || 'b1111111-1111-1111-1111-111111111111',
                    entry_date: entryDate,
                    reference_type: referenceType,
                    description: journalDescription,
                    lines: lines.map((l) => ({
                      account_id: l.account_id,
                      description: l.description || journalDescription,
                      debit: Number(l.debit) || 0,
                      credit: Number(l.credit) || 0,
                    })),
                  })
                }
                className="px-6 py-2.5 bg-gradient-to-r from-[#10b981] to-[#059669] text-white text-xs font-bold rounded-xl shadow-lg hover:brightness-110 active:scale-95 disabled:opacity-40 transition-all cursor-pointer"
              >
                {createJournalMutation.isPending ? 'Saving...' : 'Create & Save Journal Voucher'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── TAB 3: DEBIT & CREDIT ADJUSTMENT NOTES ─────────────────────────── */}
      {activeTab === 'notes' && (
        <div className="space-y-4">
          <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg backdrop-blur-md flex items-center justify-between">
            <div>
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <ArrowRightLeft className="w-4 h-4 text-[#38d4c5]" />
                Customer & Supplier Adjustment Notes Registry
              </h4>
              <p className="text-xs text-[#8fa89e] mt-0.5">
                Issue Credit Notes (reducing customer receivables / granting allowances) and Debit Notes (reducing supplier payables / charging back variances).
              </p>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => navigate('/finance/adjustment-notes')}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl bg-[#021110] text-[#38d4c5] border border-[#164e48] hover:bg-[#0c302a] transition-all cursor-pointer"
              >
                Full Adjustment Workspace <ExternalLink className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setShowNoteModal(true)}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl shadow-md bg-gradient-to-r from-[#10b981] to-[#059669] text-white hover:brightness-110 transition-all cursor-pointer"
              >
                <PlusCircle className="w-4 h-4" />
                Issue Adjustment Note
              </button>
            </div>
          </div>

          <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl shadow-xl overflow-hidden backdrop-blur-md">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#164e48] bg-[#021110]/95 text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">
                    <th className="py-3 px-4">Note #</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">Entity Type</th>
                    <th className="py-3 px-4">Entity Name / Counterparty</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Reason / Particulars</th>
                    <th className="py-3 px-4 text-right">Adjustment Amount</th>
                    <th className="py-3 px-4 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#164e48]/50">
                  {notes.map((n) => (
                    <tr key={n.id} className="hover:bg-[#0a2e2a]/60 transition-colors">
                      <td className="py-3 px-4 font-mono font-bold text-[#38d4c5]">
                        {n.note_number}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                            n.note_type === 'credit_note'
                              ? 'bg-[#062c26] text-[#34d399] border border-[#164e48]'
                              : 'bg-[#0c2738] text-[#38bdf8] border border-[#0369a1]'
                          }`}
                        >
                          {n.note_type === 'credit_note' ? 'Credit Note' : 'Debit Note'}
                        </span>
                      </td>
                      <td className="py-3 px-4 capitalize text-[#9abfad]">
                        {n.entity_type}
                      </td>
                      <td className="py-3 px-4 font-bold text-white">
                        {n.entity_name}
                      </td>
                      <td className="py-3 px-4 text-[#8fa89e] font-mono">
                        {n.note_date}
                      </td>
                      <td className="py-3 px-4 max-w-[280px] truncate text-white" title={n.reason}>
                        {n.reason}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-black text-white whitespace-nowrap">
                        Rs. {formatCurrency(n.amount)}
                      </td>
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#062c26] text-[#34d399] border border-[#164e48] uppercase tracking-wider">
                          {n.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: ISSUE ADJUSTMENT NOTE ──────────────────────────────────── */}
      {showNoteModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#061e1c] border border-[#164e48] rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden text-white animate-in fade-in zoom-in-95 duration-150">
            <div className="p-5 border-b border-[#164e48] flex items-center justify-between">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <ArrowRightLeft className="w-5 h-5 text-[#38d4c5]" />
                Issue Debit / Credit Adjustment Note
              </h3>
              <button
                type="button"
                onClick={() => setShowNoteModal(false)}
                className="text-[#8fa89e] hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1">
                    Note Type
                  </label>
                  <select
                    value={noteType}
                    onChange={(e) => setNoteType(e.target.value as 'credit_note' | 'debit_note')}
                    className="w-full px-3 py-2 rounded-xl bg-[#021110] text-white border border-[#164e48] focus:border-[#38d4c5] outline-none"
                  >
                    <option value="credit_note">Credit Note (Credit Allowance)</option>
                    <option value="debit_note">Debit Note (Debit Chargeback)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1">
                    Counterparty Entity
                  </label>
                  <select
                    value={entityType}
                    onChange={(e) => {
                      setEntityType(e.target.value as 'customer' | 'vendor')
                      setEntityId('')
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-[#021110] text-white border border-[#164e48] focus:border-[#38d4c5] outline-none"
                  >
                    <option value="customer">Customer (Receivables)</option>
                    <option value="vendor">Supplier / Vendor (Payables)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1">
                  Select {entityType === 'customer' ? 'Customer' : 'Supplier'} Account *
                </label>
                <select
                  value={entityId}
                  onChange={(e) => setEntityId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#021110] text-white border border-[#164e48] focus:border-[#38d4c5] outline-none"
                >
                  <option value="">Choose party...</option>
                  {entityType === 'customer'
                    ? customers.map((c) => (
                        <option key={c.value} value={c.value}>{c.label}</option>
                      ))
                    : vendors.map((v) => (
                        <option key={v.value} value={v.value}>{v.label}</option>
                      ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1">
                  Adjustment Amount (Rs.) *
                </label>
                <input
                  type="number"
                  min="1"
                  placeholder="2500"
                  value={noteAmount || ''}
                  onChange={(e) => setNoteAmount(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl bg-[#021110] text-[#38d4c5] font-bold border border-[#164e48] focus:border-[#38d4c5] outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1">
                  Business Justification / Reason *
                </label>
                <textarea
                  rows={2}
                  placeholder="e.g. Price difference allowance or defective package return"
                  value={noteReason}
                  onChange={(e) => setNoteReason(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#021110] text-white border border-[#164e48] focus:border-[#38d4c5] outline-none"
                />
              </div>
            </div>

            <div className="p-4 bg-[#021110] border-t border-[#164e48] flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowNoteModal(false)}
                className="px-4 py-2 text-xs font-semibold text-[#8fa89e] hover:text-white transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!entityId || noteAmount <= 0 || !noteReason.trim() || createNoteMutation.isPending}
                onClick={() => {
                  createNoteMutation.mutate({
                    branch_id: branchId || branches[0]?.value || 'b1111111-1111-1111-1111-111111111111',
                    note_type: noteType,
                    entity_type: entityType,
                    entity_id: entityId,
                    amount: noteAmount,
                    reason: noteReason,
                  })
                }}
                className="px-5 py-2 bg-gradient-to-r from-[#10b981] to-[#059669] text-white text-xs font-bold rounded-xl shadow-md hover:brightness-110 disabled:opacity-40 transition-all cursor-pointer"
              >
                {createNoteMutation.isPending ? 'Saving...' : 'Issue Note'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── DRAWER: INSPECT JOURNAL VOUCHER ──────────────────────────────── */}
      {inspectJournal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex justify-end animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-[#061e1c] border-l border-[#164e48] h-full shadow-2xl flex flex-col justify-between overflow-y-auto animate-in slide-in-from-right duration-200">
            <div>
              <div className="p-5 border-b border-[#164e48] flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-bold text-[#38d4c5] uppercase tracking-wider">
                    Journal Voucher Inspector
                  </span>
                  <h3 className="text-base font-black text-white font-mono mt-0.5">
                    {inspectJournal.entry_number}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectJournal(null)}
                  className="p-1 rounded-lg text-[#8fa89e] hover:text-white hover:bg-[#021110] transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 space-y-4 text-xs">
                {/* Value Card */}
                <div className="p-4 rounded-xl bg-[#021110] border border-[#164e48] flex justify-between items-center">
                  <div>
                    <span className="text-[10px] text-[#8fa89e] uppercase font-bold">Voucher Value</span>
                    <div className="text-xl font-black text-[#38d4c5] mt-0.5">
                      Rs. {formatCurrency(inspectJournal.total_debit)}
                    </div>
                  </div>
                  <span
                    className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                      inspectJournal.status === 'posted'
                        ? 'bg-[#062c26] text-[#34d399] border border-[#164e48]'
                        : 'bg-[#3b2308] text-[#fbbf24] border border-[#92400e]'
                    }`}
                  >
                    {inspectJournal.status}
                  </span>
                </div>

                <div className="space-y-2.5">
                  <div className="flex justify-between py-1.5 border-b border-[#164e48]/50">
                    <span className="text-[#8fa89e]">Posting Date:</span>
                    <span className="font-bold text-white font-mono">{inspectJournal.entry_date}</span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#164e48]/50">
                    <span className="text-[#8fa89e]">Reference Type:</span>
                    <span className="uppercase text-[#38d4c5] font-semibold">{inspectJournal.reference_type || 'Manual'}</span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#164e48]/50">
                    <span className="text-[#8fa89e]">Lines Count:</span>
                    <span className="text-white font-bold">{inspectJournal.lines?.length || 0} accounts</span>
                  </div>
                </div>

                <div>
                  <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider block mb-1">
                    Voucher Description / Memo
                  </span>
                  <div className="p-3 rounded-xl bg-[#021110] border border-[#164e48] text-white text-xs leading-relaxed">
                    {inspectJournal.description}
                  </div>
                </div>

                {/* Lines breakdown */}
                <div>
                  <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider block mb-1">
                    Debit & Credit Accounts
                  </span>
                  <div className="space-y-2">
                    {inspectJournal.lines?.map((line, idx) => (
                      <div key={idx} className="p-2.5 rounded-xl bg-[#021110] border border-[#164e48]">
                        <div className="flex justify-between items-start">
                          <span className="font-mono text-[#38d4c5] font-bold">
                            {line.account_code || 'ACC'}
                          </span>
                          <span className={`font-mono font-bold ${line.debit > 0 ? 'text-[#34d399]' : 'text-[#fb7185]'}`}>
                            {line.debit > 0 ? `+Dr Rs. ${formatCurrency(line.debit)}` : `-Cr Rs. ${formatCurrency(line.credit)}`}
                          </span>
                        </div>
                        <div className="text-white font-semibold mt-0.5">{line.account_name}</div>
                        {line.description && (
                          <div className="text-[#8fa89e] text-[10px] mt-0.5">{line.description}</div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="p-4 bg-[#021110] border-t border-[#164e48] flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => handlePrintVoucher(inspectJournal)}
                className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl bg-[#061e1c] text-[#38d4c5] border border-[#164e48] hover:bg-[#0c302a] transition-all cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Voucher
              </button>

              {inspectJournal.status === 'draft' ? (
                <button
                  type="button"
                  onClick={() => {
                    postJournalMutation.mutate(inspectJournal.id)
                    setInspectJournal(null)
                  }}
                  className="px-4 py-2 bg-gradient-to-r from-[#10b981] to-[#059669] text-white text-xs font-bold rounded-xl shadow-md hover:brightness-110 transition-all cursor-pointer"
                >
                  Post to GL
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setInspectJournal(null)}
                  className="px-4 py-2 bg-[#061e1c] text-white text-xs font-bold rounded-xl border border-[#164e48] hover:bg-[#0c302a] transition-all cursor-pointer"
                >
                  Close
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── PRINTABLE LAYOUT: OFFICIAL JOURNAL VOUCHER (A4) ──────────────── */}
      <div id="journal-voucher-printable" className="hidden">
        {journalToPrint && (
          <div style={{ fontFamily: 'Arial, sans-serif', color: '#000', padding: '10mm', fontSize: '11px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '2px solid #000', paddingBottom: '10px' }}>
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
                <h2 style={{ fontSize: '16px', fontWeight: 'bold', margin: 0 }}>JOURNAL VOUCHER</h2>
                <div style={{ fontSize: '13px', fontWeight: 'bold', fontFamily: 'monospace', marginTop: '4px' }}>
                  {journalToPrint.entry_number}
                </div>
                <div style={{ fontSize: '11px', color: '#444', marginTop: '2px' }}>
                  Date: {journalToPrint.entry_date}
                </div>
              </div>
            </div>

            <div style={{ marginTop: '15px', padding: '10px', background: '#f9f9f9', border: '1px solid #ddd' }}>
              <div><strong>Voucher Purpose / Narration:</strong> {journalToPrint.description}</div>
              <div style={{ marginTop: '4px', fontSize: '10px', color: '#555' }}>
                Reference Type: {journalToPrint.reference_type || 'Manual'} &bull; Status: {journalToPrint.status.toUpperCase()}
              </div>
            </div>

            <table style={{ width: '100%', marginTop: '20px', borderCollapse: 'collapse', fontSize: '11px' }}>
              <thead>
                <tr style={{ background: '#f0f0f0', borderTop: '1px solid #000', borderBottom: '1px solid #000' }}>
                  <th style={{ padding: '8px', textAlign: 'left' }}>Account Code & Name</th>
                  <th style={{ padding: '8px', textAlign: 'left' }}>Line Particulars</th>
                  <th style={{ padding: '8px', textAlign: 'right', width: '130px' }}>Debit (LKR)</th>
                  <th style={{ padding: '8px', textAlign: 'right', width: '130px' }}>Credit (LKR)</th>
                </tr>
              </thead>
              <tbody>
                {journalToPrint.lines?.map((line, idx) => (
                  <tr key={idx} style={{ borderBottom: '1px solid #eee' }}>
                    <td style={{ padding: '8px' }}>
                      <strong>{line.account_code || 'ACC'}</strong> - {line.account_name}
                    </td>
                    <td style={{ padding: '8px', color: '#444' }}>{line.description || '—'}</td>
                    <td style={{ padding: '8px', textAlign: 'right', fontFamily: 'monospace', fontWeight: 'bold' }}>
                      {line.debit > 0 ? formatCurrency(line.debit) : '—'}
                    </td>
                    <td style={{ padding: '8px', textAlign: 'right', fontFamily: 'monospace', fontWeight: 'bold' }}>
                      {line.credit > 0 ? formatCurrency(line.credit) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr style={{ borderTop: '2px solid #000', borderBottom: '2px solid #000', background: '#fafafa', fontWeight: 'bold' }}>
                  <td colSpan={2} style={{ padding: '8px', textAlign: 'right' }}>BALANCED VOUCHER TOTALS:</td>
                  <td style={{ padding: '8px', textAlign: 'right', fontFamily: 'monospace', fontSize: '13px' }}>
                    Rs. {formatCurrency(journalToPrint.total_debit)}
                  </td>
                  <td style={{ padding: '8px', textAlign: 'right', fontFamily: 'monospace', fontSize: '13px' }}>
                    Rs. {formatCurrency(journalToPrint.total_credit)}
                  </td>
                </tr>
              </tfoot>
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

            <div style={{ marginTop: '30px', textAlign: 'center', fontSize: '9px', color: '#777', borderTop: '1px solid #eee', paddingTop: '8px' }}>
              Baby Bloom ERP &bull; Official Fiscal Double-Entry Engine &bull; Generated {new Date().toLocaleString()}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
