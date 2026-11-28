import { useState, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useLocation } from 'react-router-dom'
import {
  Banknote,
  BookOpenCheck,
  FileSpreadsheet,
  CheckCircle2,
  Coins,
  FileCheck,
  FilePlus,
  FileText,
  Receipt,
  RefreshCw,
  Send,
  Wallet,
  XCircle,
  AlertTriangle,
  Search,
  Filter,
  Printer,
  Eye,
  Sliders,
  DollarSign,
  TrendingDown,
  Building2,
  Calendar,
  Layers,
  ArrowRight,
  ShieldAlert,
  ClipboardCheck,
  ArrowDownLeft,
  ChevronRight,
  Clock,
  Sparkles,
  Percent,
} from 'lucide-react'
import { useBranchStore } from '../stores/branchStore'
import { useAuthStore } from '../stores/authStore'
import { listLookup } from '../services/masterData'
import {
  fetchPettyCashVouchers,
  createPettyCashVoucher,
  approvePettyCashVoucher,
  postPettyCashVoucher,
  replenishPettyCashService,
  fetchPettyCashSummary,
  fetchImprestReplenishments,
  fetchImprestSettings,
  updateImprestSettings,
  recordCashCountAudit,
  fetchCashCountAudits,
} from '../services/pettyCashService'
import type { PettyCashVoucher, ImprestReplenishment } from '../types/pettyCash'
import { getErrorMessage } from '../lib/errors'

const cash = (n: number) =>
  `Rs. ${Number(n || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const CATEGORIES = [
  'Refreshments & Pantry',
  'Office Stationery',
  'Local Travel & Courier',
  'Cleaning & Sanitation',
  'Emergency Maintenance',
  'Staff Welfare',
  'Miscellaneous',
]

const DENOMINATIONS = [5000, 1000, 500, 100, 50, 20, 10]

export function PettyCashPage() {
  const qc = useQueryClient()
  const location = useLocation()
  const branchId = useBranchStore((s) => s.branchId)
  const activeUser = useAuthStore((s) => s.user)

  // ── Tab Navigation ────────────────────────────────────────────────────────
  const [activeTab, setActiveTab] = useState<'vouchers' | 'replenish' | 'analytics' | 'cash_count'>('vouchers')

  // ── Search & Filters ──────────────────────────────────────────────────────
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'draft' | 'approved' | 'posted'>('all')
  const [categoryFilter, setCategoryFilter] = useState<string>('all')

  // ── Modals & Drawers ──────────────────────────────────────────────────────
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [showReplenishModal, setShowReplenishModal] = useState(false)
  const [showSettingsModal, setShowSettingsModal] = useState(false)
  const [selectedVoucher, setSelectedVoucher] = useState<PettyCashVoucher | null>(null)
  const [voucherToPrint, setVoucherToPrint] = useState<PettyCashVoucher | null>(null)
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  // ── Create Voucher Form ───────────────────────────────────────────────────
  const [voucherBranchId, setVoucherBranchId] = useState(branchId || '')
  const [voucherDate, setVoucherDate] = useState(new Date().toISOString().slice(0, 10))
  const [expenseAccountId, setExpenseAccountId] = useState('')
  const [category, setCategory] = useState(CATEGORIES[0])
  const [payee, setPayee] = useState('')
  const [amount, setAmount] = useState<number>(0)
  const [description, setDescription] = useState('')
  const [receiptNumber, setReceiptNumber] = useState('')
  const [receiptUrl, setReceiptUrl] = useState('')

  // ── Replenish Form ────────────────────────────────────────────────────────
  const [replenishBranchId, setReplenishBranchId] = useState(branchId || '')
  const [sourceAccountId, setSourceAccountId] = useState('')
  const [replenishAmount, setReplenishAmount] = useState<number>(0)
  const [replenishRef, setReplenishRef] = useState('')
  const [replenishNotes, setReplenishNotes] = useState('')

  // ── Settings Form ─────────────────────────────────────────────────────────
  const [settingsLimit, setSettingsLimit] = useState<number>(50000)
  const [settingsThreshold, setSettingsThreshold] = useState<number>(15000)
  const [settingsCustodian, setSettingsCustodian] = useState(activeUser?.displayName || 'babybloom')

  // ── Cash Count Form ───────────────────────────────────────────────────────
  const [denoms, setDenoms] = useState<Record<number, number>>({
    5000: 0,
    1000: 0,
    500: 0,
    100: 0,
    50: 0,
    20: 0,
    10: 0,
  })
  const [coinTotal, setCoinTotal] = useState<number>(0)
  const [countNotes, setCountNotes] = useState('')

  const notify = (message: string, type: 'success' | 'error' = 'success') => {
    setNotice({ type, message })
    setTimeout(() => setNotice(null), 5000)
  }

  // ── Queries ───────────────────────────────────────────────────────────────
  const branches = useQuery({
    queryKey: ['lookup', 'branches'],
    queryFn: () => listLookup('branches'),
  })

  const expenseAccounts = useQuery({
    queryKey: ['lookup', 'expense-accounts'],
    queryFn: () => listLookup('chart_of_accounts', 'account_name', { account_type: 'expense', is_active: true }),
  })

  const bankAndCashAccounts = useQuery({
    queryKey: ['lookup', 'bank-cash-accounts'],
    queryFn: () => listLookup('chart_of_accounts', 'account_name', { account_type: 'asset', is_active: true }),
  })

  const { data: summary, isLoading: summaryLoading } = useQuery({
    queryKey: ['petty-cash-summary', branchId],
    queryFn: () => fetchPettyCashSummary(branchId || undefined),
    refetchInterval: 15000,
  })

  const { data: vouchers = [], isLoading: vouchersLoading } = useQuery({
    queryKey: ['petty-cash-vouchers', branchId],
    queryFn: () => fetchPettyCashVouchers(branchId || undefined),
  })

  const { data: replenishments = [] } = useQuery({
    queryKey: ['petty-cash-replenishments', branchId],
    queryFn: () => fetchImprestReplenishments(branchId || undefined),
  })

  const { data: settings } = useQuery({
    queryKey: ['petty-cash-settings', branchId],
    queryFn: () => {
      const s = fetchImprestSettings(branchId || undefined)
      setSettingsLimit(s.imprest_limit)
      setSettingsThreshold(s.minimum_threshold)
      setSettingsCustodian(s.custodian_name)
      return s
    },
  })

  const { data: cashCounts = [] } = useQuery({
    queryKey: ['petty-cash-counts', branchId],
    queryFn: () => fetchCashCountAudits(),
  })

  // ── Mutations ─────────────────────────────────────────────────────────────
  const createMutation = useMutation({
    mutationFn: () =>
      createPettyCashVoucher({
        branch_id: voucherBranchId || branchId || branches.data?.[0]?.value || 'b1111111-1111-1111-1111-111111111111',
        voucher_date: voucherDate,
        expense_account_id: expenseAccountId || expenseAccounts.data?.[0]?.value || '6000-general',
        category,
        payee,
        amount: Number(amount),
        description,
        receipt_number: receiptNumber || undefined,
        receipt_attachment_url: receiptUrl || null,
      }),
    onSuccess: (data) => {
      notify(`Petty cash voucher ${data.voucher_number} created successfully!`)
      setShowCreateModal(false)
      setPayee('')
      setAmount(0)
      setDescription('')
      setReceiptNumber('')
      setReceiptUrl('')
      qc.invalidateQueries({ queryKey: ['petty-cash-vouchers'] })
      qc.invalidateQueries({ queryKey: ['petty-cash-summary'] })
    },
    onError: (err) => notify(getErrorMessage(err), 'error'),
  })

  const approveMutation = useMutation({
    mutationFn: (voucherId: string) => approvePettyCashVoucher(voucherId),
    onSuccess: () => {
      notify('Petty cash voucher approved by Finance!')
      qc.invalidateQueries({ queryKey: ['petty-cash-vouchers'] })
      qc.invalidateQueries({ queryKey: ['petty-cash-summary'] })
    },
    onError: (err) => notify(getErrorMessage(err), 'error'),
  })

  const postMutation = useMutation({
    mutationFn: (voucherId: string) => postPettyCashVoucher(voucherId),
    onSuccess: (data) => {
      notify(`Voucher ${data.voucher_number} posted to GL! Float balance updated.`)
      qc.invalidateQueries({ queryKey: ['petty-cash-vouchers'] })
      qc.invalidateQueries({ queryKey: ['petty-cash-summary'] })
      qc.invalidateQueries({ queryKey: ['active-pos-shift'] })
      qc.invalidateQueries({ queryKey: ['cash-bank-ledger'] })
      qc.invalidateQueries({ queryKey: ['cash-bank-accounts'] })
      qc.invalidateQueries({ queryKey: ['audit-trail'] })
    },
    onError: (err) => notify(getErrorMessage(err), 'error'),
  })

  const replenishMutation = useMutation({
    mutationFn: () =>
      replenishPettyCashService({
        branch_id: replenishBranchId || branchId || branches.data?.[0]?.value || '',
        source_account_id: sourceAccountId || bankAndCashAccounts.data?.[0]?.value || '',
        amount: Number(replenishAmount),
        reference: replenishRef,
        notes: replenishNotes,
      }),
    onSuccess: (data) => {
      notify(`Petty cash float replenished by ${cash(data.amount)}! (Ref: ${data.replenishment_number})`)
      setShowReplenishModal(false)
      setReplenishAmount(0)
      setReplenishRef('')
      setReplenishNotes('')
      qc.invalidateQueries({ queryKey: ['petty-cash-replenishments'] })
      qc.invalidateQueries({ queryKey: ['petty-cash-summary'] })
      qc.invalidateQueries({ queryKey: ['cash-bank-ledger'] })
      qc.invalidateQueries({ queryKey: ['cash-bank-accounts'] })
      qc.invalidateQueries({ queryKey: ['audit-trail'] })
    },
    onError: (err) => notify(getErrorMessage(err), 'error'),
  })

  // ── Calculated Physical Cash Count ─────────────────────────────────────────
  const physicalNoteTotal = useMemo(() => {
    return Object.entries(denoms).reduce((sum, [denom, count]) => sum + Number(denom) * Number(count || 0), 0)
  }, [denoms])

  const totalPhysicalCash = physicalNoteTotal + Number(coinTotal || 0)
  const systemFloatBalance = summary?.current_balance || 0
  const cashCountVariance = totalPhysicalCash - systemFloatBalance

  const handleSaveCashCount = () => {
    recordCashCountAudit({
      count_date: new Date().toISOString().slice(0, 10),
      branch_id: branchId || 'b1111111-1111-1111-1111-111111111111',
      counted_by: 'Lakshan Silva (Petty Cash Custodian)',
      verified_by: 'Zaid (Finance Manager)',
      notes: countNotes || 'Periodic imprest cash count reconciliation',
      denominations: Object.fromEntries(
        Object.entries(denoms).map(([k, v]) => [k, Number(v || 0)])
      ),
      total_physical_cash: totalPhysicalCash,
      system_balance: systemFloatBalance,
      variance: cashCountVariance,
      status: cashCountVariance === 0 ? 'balanced' : cashCountVariance > 0 ? 'surplus' : 'shortage',
    })
    notify('Physical cash count audit recorded!')
    qc.invalidateQueries({ queryKey: ['petty-cash-counts'] })
    setCountNotes('')
  }

  // ── Filtered Vouchers ───────────────────────────────────────────────────────
  const filteredVouchers = useMemo(() => {
    return vouchers.filter((v) => {
      if (statusFilter !== 'all' && v.status !== statusFilter) return false
      if (categoryFilter !== 'all' && v.category !== categoryFilter) return false
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase()
        return (
          v.voucher_number.toLowerCase().includes(q) ||
          v.payee.toLowerCase().includes(q) ||
          v.description.toLowerCase().includes(q) ||
          (v.category && v.category.toLowerCase().includes(q)) ||
          (v.expense_account_name && v.expense_account_name.toLowerCase().includes(q))
        )
      }
      return true
    })
  }, [vouchers, statusFilter, categoryFilter, searchQuery])

  // ── Category Breakdown Stats ──────────────────────────────────────────────
  const categoryStats = useMemo(() => {
    const map: Record<string, { count: number; total: number }> = {}
    vouchers
      .filter((v) => v.status === 'posted')
      .forEach((v) => {
        const cat = v.category || 'General Expenses'
        if (!map[cat]) map[cat] = { count: 0, total: 0 }
        map[cat].count += 1
        map[cat].total += Number(v.amount)
      })

    const grandTotal = Object.values(map).reduce((s, c) => s + c.total, 0)
    return Object.entries(map).map(([name, data]) => ({
      name,
      count: data.count,
      total: data.total,
      percent: grandTotal > 0 ? (data.total / grandTotal) * 100 : 0,
    })).sort((a, b) => b.total - a.total)
  }, [vouchers])

  // ── Trigger Print ──────────────────────────────────────────────────────────
  const handlePrintVoucher = (v: PettyCashVoucher) => {
    setVoucherToPrint(v)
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
            to="/finance/petty-cash"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all bg-[#0d332e] text-[#38d4c5] border border-[#1b5e56] shadow-sm"
          >
            <Banknote className="w-3.5 h-3.5 text-[#38d4c5]" />
            Petty Cash & Imprest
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
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#818cf8]" />
            Journal Entries & Adjustments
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
            to="/suppliers/balances"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <Coins className="w-3.5 h-3.5 text-[#fbbf24]" />
            Supplier Payables (AP)
          </Link>

          <Link
            to="/customers/balances"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <Receipt className="w-3.5 h-3.5 text-[#a78bfa]" />
            Customer Receivables (AR)
          </Link>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowSettingsModal(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-[#061e1c] text-[#9abfad] border border-[#164e48] hover:bg-[#0c302a] hover:text-white transition-all cursor-pointer"
            title="Configure Imprest Cap & Custodian"
          >
            <Sliders className="w-3.5 h-3.5 text-[#38d4c5]" />
            Imprest Policy
          </button>

          <button
            type="button"
            onClick={() => {
              const deficit = Math.max(0, (summary?.imprest_limit || 50000) - (summary?.current_balance || 0))
              setReplenishAmount(deficit)
              setReplenishRef(`FT-${Math.floor(100000 + Math.random() * 900000)}`)
              setReplenishNotes(`Routine imprest restoration to cap of ${cash(summary?.imprest_limit || 50000)}`)
              setShowReplenishModal(true)
            }}
            className="flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-xl shadow-md bg-gradient-to-r from-[#114b43] to-[#0d3b35] text-[#38d4c5] border border-[#1b5e56] hover:from-[#165a50] hover:to-[#114b43] hover:text-white transition-all cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#38d4c5]" />
            Replenish Float
          </button>

          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-xl shadow-md bg-gradient-to-r from-[#10b981] to-[#059669] text-white hover:brightness-110 active:scale-95 transition-all cursor-pointer"
          >
            <FilePlus className="w-4 h-4" />
            New Petty Cash Voucher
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

      {/* ── LOW FLOAT CRITICAL ALERT ──────────────────────────────────────── */}
      {summary?.is_low_float && (
        <div className="p-4 rounded-2xl bg-gradient-to-r from-[#3b1219]/90 to-[#220a0f]/90 border border-[#881337] backdrop-blur-md text-[#fda4af] flex items-center justify-between gap-4 shadow-xl">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-[#4c0519] text-[#f43f5e] rounded-xl border border-[#9f1239]">
              <ShieldAlert className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                Petty Cash Float Depleted Below Safety Threshold!
              </h4>
              <p className="text-xs text-[#fca5a5] mt-0.5">
                Current float balance is <strong>{cash(summary?.current_balance || 0)}</strong>, which is below the minimum threshold of <strong>{cash(settings?.minimum_threshold || 15000)}</strong>. Immediate replenishment is advised.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              const deficit = Math.max(0, (summary?.imprest_limit || 50000) - (summary?.current_balance || 0))
              setReplenishAmount(deficit)
              setReplenishRef(`FT-${Math.floor(100000 + Math.random() * 900000)}`)
              setShowReplenishModal(true)
            }}
            className="flex-shrink-0 px-4 py-2 bg-[#e11d48] hover:bg-[#f43f5e] text-white text-xs font-bold rounded-xl shadow-md transition-all cursor-pointer"
          >
            Restore Full Float ({cash((summary?.imprest_limit || 50000) - (summary?.current_balance || 0))})
          </button>
        </div>
      )}

      {/* ── 5 EXECUTIVE KPI CARDS ─────────────────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        {/* Card 1: Float Cash In Hand */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">
              Cash In Hand (Box)
            </span>
            <div className="p-2 rounded-xl bg-[#021110] border border-[#164e48] text-[#38d4c5]">
              <Wallet className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-white tracking-tight">
              {summaryLoading ? '...' : cash(summary?.current_balance || 0)}
            </div>
            <div className="flex items-center justify-between text-[11px] text-[#8fa89e] mt-1">
              <span>Custodian: {summary?.custodian_name.split(' ')[0] || 'Lakshan'}</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                summary?.is_low_float
                  ? 'bg-[#4c0519] text-[#f43f5e] border border-[#9f1239]'
                  : 'bg-[#062c26] text-[#34d399] border border-[#164e48]'
              }`}>
                {summary?.is_low_float ? 'LOW FLOAT' : 'HEALTHY'}
              </span>
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-[#38d4c5]/5 rounded-full blur-xl pointer-events-none" />
        </div>

        {/* Card 2: Approved Imprest Cap */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">
              Imprest Limit (Cap)
            </span>
            <div className="p-2 rounded-xl bg-[#021110] border border-[#164e48] text-[#38bdf8]">
              <Sliders className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-[#38bdf8] tracking-tight">
              {summaryLoading ? '...' : cash(summary?.imprest_limit || 50000)}
            </div>
            <div className="text-[11px] text-[#8fa89e] mt-1">
              Ceiling for Flagship Store
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-[#38bdf8]/5 rounded-full blur-xl pointer-events-none" />
        </div>

        {/* Card 3: Float Utilization % */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">
              Float Utilized
            </span>
            <div className="p-2 rounded-xl bg-[#021110] border border-[#164e48] text-[#fbbf24]">
              <Percent className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-[#fbbf24] tracking-tight">
              {summaryLoading ? '...' : `${summary?.utilized_percent || 0}%`}
            </div>
            <div className="w-full bg-[#021110] rounded-full h-1.5 mt-2 overflow-hidden border border-[#164e48]">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  (summary?.utilized_percent || 0) > 75 ? 'bg-[#f43f5e]' : 'bg-[#fbbf24]'
                }`}
                style={{ width: `${Math.min(100, summary?.utilized_percent || 0)}%` }}
              />
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-[#fbbf24]/5 rounded-full blur-xl pointer-events-none" />
        </div>

        {/* Card 4: Month-To-Date Disbursed */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">
              Disbursed (MTD)
            </span>
            <div className="p-2 rounded-xl bg-[#021110] border border-[#164e48] text-[#a78bfa]">
              <Coins className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-white tracking-tight">
              {summaryLoading ? '...' : cash(summary?.total_disbursed_month || 0)}
            </div>
            <div className="text-[11px] text-[#8fa89e] mt-1">
              Posted small branch expenses
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-[#a78bfa]/5 rounded-full blur-xl pointer-events-none" />
        </div>

        {/* Card 5: Pending Approval & Posting */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">
              Pending Vouchers
            </span>
            <div className="p-2 rounded-xl bg-[#021110] border border-[#164e48] text-[#f43f5e]">
              <FileCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-[#f43f5e] tracking-tight">
              {summaryLoading ? '...' : summary?.pending_approval_count || 0}
            </div>
            <div className="text-[11px] text-[#8fa89e] mt-1">
              Total {cash(summary?.pending_approval_amount || 0)} awaiting sign-off
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-[#f43f5e]/5 rounded-full blur-xl pointer-events-none" />
        </div>
      </div>

      {/* ── 4 OPERATIONAL TABS ────────────────────────────────────────────── */}
      <div className="flex items-center gap-2 border-b border-[#164e48] pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('vouchers')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'vouchers'
              ? 'bg-[#0d332e] text-[#38d4c5] border border-[#1b5e56] shadow-sm'
              : 'text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#061e1c]'
          }`}
        >
          <FileText className="w-4 h-4" />
          Petty Cash Vouchers ({filteredVouchers.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('replenish')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'replenish'
              ? 'bg-[#0d332e] text-[#38d4c5] border border-[#1b5e56] shadow-sm'
              : 'text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#061e1c]'
          }`}
        >
          <RefreshCw className="w-4 h-4" />
          Float & Replenishments ({replenishments.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('analytics')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'analytics'
              ? 'bg-[#0d332e] text-[#38d4c5] border border-[#1b5e56] shadow-sm'
              : 'text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#061e1c]'
          }`}
        >
          <Layers className="w-4 h-4" />
          Expense Categories
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('cash_count')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'cash_count'
              ? 'bg-[#0d332e] text-[#38d4c5] border border-[#1b5e56] shadow-sm'
              : 'text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#061e1c]'
          }`}
        >
          <ClipboardCheck className="w-4 h-4" />
          Physical Cash Count Audit
        </button>
      </div>

      {/* ── TAB 1: PETTY CASH VOUCHERS REGISTER ───────────────────────────── */}
      {activeTab === 'vouchers' && (
        <div className="space-y-4">
          {/* Filters Bar */}
          <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg backdrop-blur-md flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold text-[#8fa89e] uppercase tracking-wider mr-1">
                Status:
              </span>
              {(['all', 'draft', 'approved', 'posted'] as const).map((st) => (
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
                Category:
              </span>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="px-3 py-1.5 text-xs font-semibold rounded-xl bg-[#021110] text-white border border-[#164e48] focus:border-[#38d4c5] outline-none"
              >
                <option value="all">All Categories</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-3 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-72">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#5ec99a]" />
                <input
                  type="text"
                  placeholder="Search voucher #, payee, or description..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3.5 py-1.5 text-xs rounded-xl bg-[#021110] text-white placeholder-[#507267] border border-[#164e48] focus:border-[#38d4c5] outline-none transition-all"
                />
              </div>

              <button
                type="button"
                onClick={() => {
                  window.print()
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl bg-[#021110] text-[#38d4c5] border border-[#164e48] hover:bg-[#0c302a] transition-all cursor-pointer"
                title="Print Full Petty Cash Register"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Register
              </button>
            </div>
          </div>

          {/* Vouchers Table */}
          <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl shadow-lg overflow-hidden backdrop-blur-md">
            {vouchersLoading ? (
              <div className="p-12 text-center text-[#8fa89e]">
                <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-[#38d4c5]" />
                Loading petty cash vouchers...
              </div>
            ) : filteredVouchers.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#164e48] bg-[#021110]/90 text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">
                      <th className="py-3 px-4">Voucher #</th>
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4">Payee / Claimant</th>
                      <th className="py-3 px-4">Category</th>
                      <th className="py-3 px-4">Description / Purpose</th>
                      <th className="py-3 px-4 text-right">Amount</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Receipt</th>
                      <th className="py-3 px-4 text-center">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#164e48]/50">
                    {filteredVouchers.map((v) => (
                      <tr
                        key={v.id}
                        className="hover:bg-[#0a2e2a]/60 transition-colors cursor-pointer group"
                        onClick={() => setSelectedVoucher(v)}
                      >
                        <td className="py-3 px-4 font-mono font-bold text-[#38d4c5]">
                          {v.voucher_number}
                        </td>
                        <td className="py-3 px-4 text-[#8fa89e] whitespace-nowrap">
                          {v.voucher_date}
                        </td>
                        <td className="py-3 px-4 font-bold text-white whitespace-nowrap">
                          {v.payee}
                        </td>
                        <td className="py-3 px-4 text-[#9abfad] whitespace-nowrap">
                          <span className="px-2 py-0.5 rounded-lg bg-[#021110] border border-[#164e48] text-[11px]">
                            {v.category || 'General'}
                          </span>
                        </td>
                        <td className="py-3 px-4 max-w-[240px] truncate text-[#9abfad]" title={v.description}>
                          {v.description}
                        </td>
                        <td className="py-3 px-4 text-right font-black text-white whitespace-nowrap">
                          {cash(v.amount)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                              v.status === 'posted'
                                ? 'bg-[#062c26] text-[#34d399] border border-[#164e48]'
                                : v.status === 'approved'
                                ? 'bg-[#0c2738] text-[#38bdf8] border border-[#0369a1]'
                                : v.status === 'draft'
                                ? 'bg-[#3b2308] text-[#fbbf24] border border-[#92400e]'
                                : 'bg-[#1e293b] text-gray-400'
                            }`}
                          >
                            {v.status === 'posted' && <CheckCircle2 className="w-2.5 h-2.5" />}
                            {v.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {v.receipt_number ? (
                            <span className="text-[11px] text-[#5ec99a] font-mono">
                              #{v.receipt_number}
                            </span>
                          ) : (
                            <span className="text-[#507267] text-[11px]">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handlePrintVoucher(v)}
                              className="p-1.5 rounded-lg bg-[#021110] text-[#9abfad] hover:text-[#38d4c5] border border-[#164e48] transition-colors cursor-pointer"
                              title="Print Petty Cash Voucher"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>

                            {v.status === 'draft' && (
                              <button
                                type="button"
                                onClick={() => approveMutation.mutate(v.id)}
                                disabled={approveMutation.isPending}
                                className="px-2.5 py-1 text-[11px] font-bold text-[#38bdf8] bg-[#0c2738] hover:bg-[#075985] border border-[#0369a1] rounded-lg transition-colors cursor-pointer"
                                title="Approve Voucher"
                              >
                                Approve
                              </button>
                            )}

                            {(v.status === 'draft' || v.status === 'approved') && (
                              <button
                                type="button"
                                onClick={() => postMutation.mutate(v.id)}
                                disabled={postMutation.isPending}
                                className="px-2.5 py-1 text-[11px] font-bold text-white bg-gradient-to-r from-[#10b981] to-[#059669] hover:brightness-110 rounded-lg shadow-sm transition-all cursor-pointer"
                                title="Post to General Ledger & Deduct from Petty Cash Float"
                              >
                                Post to GL
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => setSelectedVoucher(v)}
                              className="p-1.5 rounded-lg bg-[#021110] text-[#8fa89e] hover:text-white border border-[#164e48] transition-colors cursor-pointer"
                              title="View Voucher Details"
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
                <FileText className="w-12 h-12 text-[#1b5e56] mx-auto mb-3" />
                <h3 className="text-base font-bold text-white">No petty cash vouchers match the criteria</h3>
                <p className="text-xs text-[#8fa89e] mt-1 max-w-sm mx-auto">
                  Click "New Petty Cash Voucher" to record small branch disbursements for tea/coffee, travel, or supplies.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── TAB 2: IMPREST FLOAT & REPLENISHMENT HISTORY ──────────────────── */}
      {activeTab === 'replenish' && (
        <div className="space-y-6">
          {/* Float Health & Restoration Card */}
          <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-6 shadow-xl backdrop-blur-md">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <span className="text-[11px] font-bold text-[#38d4c5] uppercase tracking-wider flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  Imprest Float Restoration Status
                </span>
                <h3 className="text-lg font-black text-white mt-1">
                  Petty Cash Drawer Imprest Position
                </h3>
                <p className="text-xs text-[#8fa89e] mt-0.5">
                  Branch custodian is responsible for retaining receipts that equal the difference between the approved limit and physical cash in the box.
                </p>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    const deficit = Math.max(0, (summary?.imprest_limit || 50000) - (summary?.current_balance || 0))
                    setReplenishAmount(deficit)
                    setReplenishRef(`FT-${Math.floor(100000 + Math.random() * 900000)}`)
                    setShowReplenishModal(true)
                  }}
                  className="px-5 py-2.5 bg-gradient-to-r from-[#10b981] to-[#059669] text-white font-bold text-xs rounded-xl shadow-lg hover:brightness-110 transition-all cursor-pointer flex items-center gap-2"
                >
                  <RefreshCw className="w-4 h-4" />
                  Restore Float to Ceiling ({cash(Math.max(0, (summary?.imprest_limit || 50000) - (summary?.current_balance || 0)))})
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-6 pt-6 border-t border-[#164e48]">
              <div className="p-4 rounded-xl bg-[#021110] border border-[#164e48]">
                <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">Approved Imprest Limit</span>
                <div className="text-xl font-black text-white mt-1">{cash(summary?.imprest_limit || 50000)}</div>
                <div className="text-[11px] text-[#5ec99a] mt-1">Maintained by {settings?.custodian_name}</div>
              </div>

              <div className="p-4 rounded-xl bg-[#021110] border border-[#164e48]">
                <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">Current Cash in Box</span>
                <div className="text-xl font-black text-[#38d4c5] mt-1">{cash(summary?.current_balance || 0)}</div>
                <div className="text-[11px] text-[#8fa89e] mt-1">Live available disbursement float</div>
              </div>

              <div className="p-4 rounded-xl bg-[#021110] border border-[#164e48]">
                <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">Reimbursement Deficit Required</span>
                <div className="text-xl font-black text-[#fbbf24] mt-1">
                  {cash(Math.max(0, (summary?.imprest_limit || 50000) - (summary?.current_balance || 0)))}
                </div>
                <div className="text-[11px] text-[#8fa89e] mt-1">Required to return to 100% capacity</div>
              </div>
            </div>
          </div>

          {/* Replenishments History Table */}
          <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl shadow-xl overflow-hidden backdrop-blur-md">
            <div className="p-4 border-b border-[#164e48] flex items-center justify-between">
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <RefreshCw className="w-4 h-4 text-[#38d4c5]" />
                Float Replenishment & Restoration Log
              </h4>
              <span className="text-xs text-[#8fa89e]">
                {replenishments.length} past float allocations
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#164e48] bg-[#021110]/90 text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">
                    <th className="py-3 px-4">Replenishment #</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Source Account (Fund Origin)</th>
                    <th className="py-3 px-4">Reference / Cheque</th>
                    <th className="py-3 px-4">Notes</th>
                    <th className="py-3 px-4 text-right">Amount Restored</th>
                    <th className="py-3 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#164e48]/50">
                  {replenishments.map((r) => (
                    <tr key={r.id} className="hover:bg-[#0a2e2a]/60 transition-colors">
                      <td className="py-3 px-4 font-mono font-bold text-[#38d4c5]">
                        {r.replenishment_number}
                      </td>
                      <td className="py-3 px-4 text-[#8fa89e] whitespace-nowrap">
                        {r.replenishment_date}
                      </td>
                      <td className="py-3 px-4 text-white font-medium">
                        {r.source_account_name}
                      </td>
                      <td className="py-3 px-4 font-mono text-[#9abfad]">
                        {r.reference_number || '—'}
                      </td>
                      <td className="py-3 px-4 max-w-[260px] truncate text-[#8fa89e]" title={r.notes}>
                        {r.notes || '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-black text-[#34d399] whitespace-nowrap">
                        +{cash(r.amount)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#062c26] text-[#34d399] border border-[#164e48]">
                          POSTED TO GL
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

      {/* ── TAB 3: CATEGORY EXPENSE BREAKDOWN & ANALYTICS ─────────────────── */}
      {activeTab === 'analytics' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Category Bars List */}
            <div className="lg:col-span-2 bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-6 shadow-xl backdrop-blur-md">
              <h3 className="text-base font-bold text-white flex items-center gap-2 mb-1">
                <Layers className="w-5 h-5 text-[#38d4c5]" />
                Petty Cash Disbursements by Category
              </h3>
              <p className="text-xs text-[#8fa89e] mb-6">
                Aggregated spend across all posted petty cash vouchers
              </p>

              <div className="space-y-5">
                {categoryStats.map((c) => (
                  <div key={c.name} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-white flex items-center gap-2">
                        {c.name}
                        <span className="text-[10px] font-semibold text-[#8fa89e]">
                          ({c.count} vouchers)
                        </span>
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-[#38d4c5]">{cash(c.total)}</span>
                        <span className="text-[10px] text-[#8fa89e] font-mono">({Math.round(c.percent)}%)</span>
                      </div>
                    </div>
                    <div className="w-full bg-[#021110] rounded-full h-2 overflow-hidden border border-[#164e48]">
                      <div
                        className="bg-gradient-to-r from-[#10b981] to-[#38d4c5] h-full rounded-full transition-all duration-500"
                        style={{ width: `${c.percent}%` }}
                      />
                    </div>
                  </div>
                ))}

                {categoryStats.length === 0 && (
                  <div className="p-8 text-center text-[#8fa89e] text-xs">
                    No posted vouchers available for category analysis yet.
                  </div>
                )}
              </div>
            </div>

            {/* Quick Policy & Best Practices Box */}
            <div className="space-y-4">
              <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-6 shadow-xl backdrop-blur-md">
                <h4 className="text-sm font-bold text-[#38d4c5] flex items-center gap-2 mb-3">
                  <ShieldAlert className="w-4 h-4 text-[#38d4c5]" />
                  Petty Cash Governance Policy
                </h4>
                <ul className="space-y-2.5 text-xs text-[#9abfad] leading-relaxed">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#5ec99a] flex-shrink-0 mt-0.5" />
                    <span>Maximum single voucher threshold is <strong>Rs. 10,000.00</strong>. Any expenditure above requires formal PO/Invoice approval.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#5ec99a] flex-shrink-0 mt-0.5" />
                    <span>Original physical tax invoice or thermal receipt must be attached to every voucher before posting.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#5ec99a] flex-shrink-0 mt-0.5" />
                    <span>Float reconciliations must be conducted weekly with physical denomination cash count audits.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#5ec99a] flex-shrink-0 mt-0.5" />
                    <span>Petty cash cannot be used for staff IOU loans, personal advances, or payroll wages.</span>
                  </li>
                </ul>
              </div>

              <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-6 shadow-xl backdrop-blur-md">
                <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">Custodian in Charge</span>
                <div className="text-sm font-bold text-white mt-1">{settings?.custodian_name}</div>
                <div className="text-xs text-[#5ec99a] mt-0.5">Authorized Cashier & Keyholder</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── TAB 4: SURPRISE / PERIODIC CASH COUNT VERIFICATION ─────────────── */}
      {activeTab === 'cash_count' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left: Interactive Denomination Counter */}
            <div className="lg:col-span-7 bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-6 shadow-xl backdrop-blur-md">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-base font-bold text-white flex items-center gap-2">
                    <ClipboardCheck className="w-5 h-5 text-[#38d4c5]" />
                    Physical Cash Drawer Count
                  </h3>
                  <p className="text-xs text-[#8fa89e] mt-0.5">
                    Count notes and coins inside the physical petty cash lockbox to verify system ledger accuracy.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDenoms({ 5000: 0, 1000: 0, 500: 0, 100: 0, 50: 0, 20: 0, 10: 0 })
                    setCoinTotal(0)
                  }}
                  className="px-3 py-1.5 text-xs font-semibold rounded-xl bg-[#021110] text-[#9abfad] hover:text-white border border-[#164e48] cursor-pointer"
                >
                  Reset Counts
                </button>
              </div>

              <div className="space-y-3">
                {DENOMINATIONS.map((d) => {
                  const count = denoms[d] || 0
                  const subtotal = d * count
                  return (
                    <div
                      key={d}
                      className="flex items-center justify-between p-3 rounded-xl bg-[#021110] border border-[#164e48]"
                    >
                      <div className="flex items-center gap-3">
                        <span className="w-20 font-bold text-xs text-white">Rs. {d}</span>
                        <span className="text-xs text-[#8fa89e]">x</span>
                        <input
                          type="number"
                          min="0"
                          value={count || ''}
                          placeholder="0"
                          onChange={(e) =>
                            setDenoms((prev) => ({
                              ...prev,
                              [d]: Math.max(0, parseInt(e.target.value) || 0),
                            }))
                          }
                          className="w-24 px-3 py-1 text-xs text-center font-bold bg-[#061e1c] text-white border border-[#164e48] rounded-lg focus:border-[#38d4c5] outline-none"
                        />
                        <span className="text-xs text-[#8fa89e]">pieces</span>
                      </div>
                      <span className="font-mono font-bold text-xs text-[#38d4c5]">
                        {cash(subtotal)}
                      </span>
                    </div>
                  )
                })}

                {/* Coins Total */}
                <div className="flex items-center justify-between p-3 rounded-xl bg-[#021110] border border-[#164e48]">
                  <div className="flex items-center gap-3">
                    <span className="w-20 font-bold text-xs text-white">Coins (Total)</span>
                    <span className="text-xs text-[#8fa89e]">=</span>
                    <input
                      type="number"
                      min="0"
                      value={coinTotal || ''}
                      placeholder="0"
                      onChange={(e) => setCoinTotal(Math.max(0, parseFloat(e.target.value) || 0))}
                      className="w-24 px-3 py-1 text-xs text-center font-bold bg-[#061e1c] text-white border border-[#164e48] rounded-lg focus:border-[#38d4c5] outline-none"
                    />
                  </div>
                  <span className="font-mono font-bold text-xs text-[#38d4c5]">
                    {cash(coinTotal)}
                  </span>
                </div>
              </div>
            </div>

            {/* Right: Variance & Audit Confirmation */}
            <div className="lg:col-span-5 space-y-4">
              <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-6 shadow-xl backdrop-blur-md">
                <h4 className="text-sm font-bold text-white mb-4">Cash Count Reconciliation</h4>

                <div className="space-y-3">
                  <div className="flex justify-between items-center text-xs pb-2 border-b border-[#164e48]">
                    <span className="text-[#8fa89e]">Total Physical Cash Counted:</span>
                    <strong className="text-white font-mono text-sm">{cash(totalPhysicalCash)}</strong>
                  </div>

                  <div className="flex justify-between items-center text-xs pb-2 border-b border-[#164e48]">
                    <span className="text-[#8fa89e]">System Ledger Imprest Balance:</span>
                    <strong className="text-[#38d4c5] font-mono text-sm">{cash(systemFloatBalance)}</strong>
                  </div>

                  <div className="flex justify-between items-center text-xs pt-1">
                    <span className="font-bold text-white">Audit Variance:</span>
                    <strong
                      className={`font-mono text-base ${
                        cashCountVariance === 0
                          ? 'text-[#34d399]'
                          : cashCountVariance > 0
                          ? 'text-[#38bdf8]'
                          : 'text-[#f43f5e]'
                      }`}
                    >
                      {cashCountVariance > 0 ? `+${cash(cashCountVariance)}` : cash(cashCountVariance)}
                    </strong>
                  </div>

                  <div
                    className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 ${
                      cashCountVariance === 0
                        ? 'bg-[#062c26] text-[#34d399] border border-[#164e48]'
                        : cashCountVariance > 0
                        ? 'bg-[#0c2738] text-[#38bdf8] border border-[#0369a1]'
                        : 'bg-[#3b1219] text-[#fca5a5] border border-[#881337]'
                    }`}
                  >
                    {cashCountVariance === 0 ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 text-[#10b981]" />
                        <span>Perfect Match: Physical cash matches general ledger.</span>
                      </>
                    ) : cashCountVariance > 0 ? (
                      <>
                        <AlertTriangle className="w-4 h-4 text-[#38bdf8]" />
                        <span>Cash Surplus: Found {cash(cashCountVariance)} more than recorded.</span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="w-4 h-4 text-[#f43f5e]" />
                        <span>Cash Shortage: Deficit of {cash(Math.abs(cashCountVariance))}.</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="mt-4">
                  <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1">
                    Auditor Notes / Reason for Variance
                  </label>
                  <textarea
                    rows={2}
                    value={countNotes}
                    onChange={(e) => setCountNotes(e.target.value)}
                    placeholder="e.g. Surprise inspection by Finance Manager; drawer balanced."
                    className="w-full px-3 py-2 text-xs rounded-xl bg-[#021110] text-white border border-[#164e48] focus:border-[#38d4c5] outline-none"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleSaveCashCount}
                  disabled={totalPhysicalCash === 0}
                  className="w-full mt-4 py-2.5 bg-gradient-to-r from-[#10b981] to-[#059669] text-white font-bold text-xs rounded-xl shadow-md hover:brightness-110 active:scale-95 disabled:opacity-50 transition-all cursor-pointer"
                >
                  Record Official Cash Count Audit
                </button>
              </div>

              {/* Past Counts Log */}
              <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-5 shadow-xl backdrop-blur-md">
                <h5 className="text-xs font-bold text-[#8fa89e] uppercase tracking-wider mb-3">
                  Recent Reconciliation Audits
                </h5>
                <div className="space-y-2 text-xs">
                  {cashCounts.length > 0 ? (
                    cashCounts.slice(0, 4).map((cnt) => (
                      <div
                        key={cnt.id}
                        className="p-2.5 rounded-xl bg-[#021110] border border-[#164e48] flex justify-between items-center"
                      >
                        <div>
                          <div className="font-bold text-white">{cnt.count_date}</div>
                          <div className="text-[10px] text-[#8fa89e]">{cnt.counted_by}</div>
                        </div>
                        <div className="text-right">
                          <div className="font-mono font-bold text-[#38d4c5]">
                            {cash(cnt.total_physical_cash)}
                          </div>
                          <span
                            className={`text-[10px] font-bold ${
                              cnt.status === 'balanced'
                                ? 'text-[#34d399]'
                                : cnt.status === 'surplus'
                                ? 'text-[#38bdf8]'
                                : 'text-[#f43f5e]'
                            }`}
                          >
                            {cnt.status.toUpperCase()} ({cnt.variance >= 0 ? `+${cnt.variance}` : cnt.variance})
                          </span>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="text-center text-[#507267] py-2">No past counts logged yet.</div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL 1: CREATE NEW PETTY CASH VOUCHER ────────────────────────── */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#061e1c] border border-[#164e48] rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden text-white animate-in fade-in zoom-in-95 duration-150">
            <div className="p-5 border-b border-[#164e48] flex items-center justify-between">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <FilePlus className="w-5 h-5 text-[#38d4c5]" />
                New Petty Cash Expense Voucher
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-[#8fa89e] hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1">
                    Branch Location
                  </label>
                  <select
                    value={voucherBranchId}
                    onChange={(e) => setVoucherBranchId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#021110] text-white border border-[#164e48] focus:border-[#38d4c5] outline-none"
                  >
                    {branches.data?.map((b) => (
                      <option key={b.value} value={b.value}>{b.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1">
                    Voucher Date
                  </label>
                  <input
                    type="date"
                    value={voucherDate}
                    onChange={(e) => setVoucherDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#021110] text-white border border-[#164e48] focus:border-[#38d4c5] outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1">
                    Expense Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#021110] text-white border border-[#164e48] focus:border-[#38d4c5] outline-none"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1">
                    General Ledger Account
                  </label>
                  <select
                    value={expenseAccountId}
                    onChange={(e) => setExpenseAccountId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#021110] text-white border border-[#164e48] focus:border-[#38d4c5] outline-none"
                  >
                    <option value="">Select Expense COA Account...</option>
                    {expenseAccounts.data?.map((a) => (
                      <option key={a.value} value={a.value}>{a.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1">
                    Payee / Claimant *
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Keells Super / Courier driver"
                    value={payee}
                    onChange={(e) => setPayee(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#021110] text-white border border-[#164e48] focus:border-[#38d4c5] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1">
                    Amount (Rs.) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    placeholder="1500"
                    value={amount || ''}
                    onChange={(e) => setAmount(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-[#021110] text-[#38d4c5] font-bold border border-[#164e48] focus:border-[#38d4c5] outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1">
                  Business Purpose / Description *
                </label>
                <textarea
                  rows={2}
                  placeholder="Detail exact items purchased and business necessity..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#021110] text-white border border-[#164e48] focus:border-[#38d4c5] outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1">
                    Receipt / Bill # (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. KLS-99120"
                    value={receiptNumber}
                    onChange={(e) => setReceiptNumber(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#021110] text-white border border-[#164e48] focus:border-[#38d4c5] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1">
                    Receipt Attachment URL (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="https://... receipt image"
                    value={receiptUrl}
                    onChange={(e) => setReceiptUrl(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#021110] text-white border border-[#164e48] focus:border-[#38d4c5] outline-none"
                  />
                </div>
              </div>

              <div className="p-3 bg-[#021110] border border-[#164e48] rounded-xl text-[11px] text-[#5ec99a] leading-relaxed">
                <strong>GL Accounting Impact:</strong> On posting, this voucher will debit the selected Expense Account and credit Petty Cash Imprest Asset, immediately reducing the physical float.
              </div>
            </div>

            <div className="p-4 bg-[#021110] border-t border-[#164e48] flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="px-4 py-2 text-xs font-semibold text-[#8fa89e] hover:text-white transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={createMutation.isPending || !payee.trim() || amount <= 0 || !description.trim()}
                onClick={() => createMutation.mutate()}
                className="px-5 py-2 bg-gradient-to-r from-[#10b981] to-[#059669] text-white text-xs font-bold rounded-xl shadow-md hover:brightness-110 disabled:opacity-50 transition-all cursor-pointer"
              >
                {createMutation.isPending ? 'Saving...' : 'Create Voucher'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL 2: REPLENISH IMPREST FLOAT ─────────────────────────────── */}
      {showReplenishModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#061e1c] border border-[#164e48] rounded-2xl shadow-2xl max-w-md w-full overflow-hidden text-white animate-in fade-in zoom-in-95 duration-150">
            <div className="p-5 border-b border-[#164e48] flex items-center justify-between">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <RefreshCw className="w-5 h-5 text-[#38d4c5]" />
                Replenish Petty Cash Imprest Float
              </h3>
              <button
                type="button"
                onClick={() => setShowReplenishModal(false)}
                className="text-[#8fa89e] hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="p-3 bg-[#021110] border border-[#164e48] rounded-xl flex items-center justify-between">
                <div>
                  <span className="text-[10px] text-[#8fa89e] uppercase font-bold">Current Balance</span>
                  <div className="text-base font-black text-white">{cash(summary?.current_balance || 0)}</div>
                </div>
                <ArrowRight className="w-4 h-4 text-[#164e48]" />
                <div className="text-right">
                  <span className="text-[10px] text-[#38d4c5] uppercase font-bold">Imprest Cap</span>
                  <div className="text-base font-black text-[#38d4c5]">{cash(summary?.imprest_limit || 50000)}</div>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1">
                  Source Account (Fund Origin) *
                </label>
                <select
                  value={sourceAccountId}
                  onChange={(e) => setSourceAccountId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#021110] text-white border border-[#164e48] focus:border-[#38d4c5] outline-none"
                >
                  <option value="">Commercial Bank - Corporate A/C 1000294821</option>
                  {bankAndCashAccounts.data?.map((a) => (
                    <option key={a.value} value={a.value}>{a.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">
                    Replenishment Amount (Rs.) *
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const deficit = Math.max(0, (summary?.imprest_limit || 50000) - (summary?.current_balance || 0))
                      setReplenishAmount(deficit)
                    }}
                    className="text-[10px] text-[#38d4c5] hover:underline font-bold"
                  >
                    Set to Full Deficit ({cash(Math.max(0, (summary?.imprest_limit || 50000) - (summary?.current_balance || 0)))})
                  </button>
                </div>
                <input
                  type="number"
                  min="1"
                  value={replenishAmount || ''}
                  onChange={(e) => setReplenishAmount(Number(e.target.value))}
                  placeholder="25000"
                  className="w-full px-3 py-2 rounded-xl bg-[#021110] text-[#38d4c5] font-bold text-sm border border-[#164e48] focus:border-[#38d4c5] outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1">
                  Cheque Number / Transfer Ref #
                </label>
                <input
                  type="text"
                  placeholder="e.g. CHQ-882014 or FT-49102"
                  value={replenishRef}
                  onChange={(e) => setReplenishRef(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#021110] text-white border border-[#164e48] focus:border-[#38d4c5] outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1">
                  Notes / Approval Remarks
                </label>
                <input
                  type="text"
                  placeholder="e.g. Mid-month restoration for showroom operations"
                  value={replenishNotes}
                  onChange={(e) => setReplenishNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#021110] text-white border border-[#164e48] focus:border-[#38d4c5] outline-none"
                />
              </div>
            </div>

            <div className="p-4 bg-[#021110] border-t border-[#164e48] flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowReplenishModal(false)}
                className="px-4 py-2 text-xs font-semibold text-[#8fa89e] hover:text-white transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={replenishMutation.isPending || replenishAmount <= 0}
                onClick={() => replenishMutation.mutate()}
                className="px-5 py-2 bg-gradient-to-r from-[#10b981] to-[#059669] text-white text-xs font-bold rounded-xl shadow-md hover:brightness-110 disabled:opacity-50 transition-all cursor-pointer"
              >
                {replenishMutation.isPending ? 'Processing...' : 'Confirm Replenishment'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL 3: IMPREST POLICY SETTINGS ──────────────────────────────── */}
      {showSettingsModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#061e1c] border border-[#164e48] rounded-2xl shadow-2xl max-w-md w-full overflow-hidden text-white animate-in fade-in zoom-in-95 duration-150">
            <div className="p-5 border-b border-[#164e48] flex items-center justify-between">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Sliders className="w-5 h-5 text-[#38d4c5]" />
                Configure Imprest Float Policy
              </h3>
              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                className="text-[#8fa89e] hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div>
                <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1">
                  Authorized Imprest Limit / Cap (Rs.)
                </label>
                <input
                  type="number"
                  min="5000"
                  step="5000"
                  value={settingsLimit}
                  onChange={(e) => setSettingsLimit(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl bg-[#021110] text-white font-bold border border-[#164e48] focus:border-[#38d4c5] outline-none"
                />
                <span className="text-[10px] text-[#8fa89e] mt-1 block">
                  The maximum authorized cash ceiling for this branch box.
                </span>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1">
                  Low Float Minimum Alert Threshold (Rs.)
                </label>
                <input
                  type="number"
                  min="1000"
                  step="1000"
                  value={settingsThreshold}
                  onChange={(e) => setSettingsThreshold(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl bg-[#021110] text-white font-bold border border-[#164e48] focus:border-[#38d4c5] outline-none"
                />
                <span className="text-[10px] text-[#8fa89e] mt-1 block">
                  Triggers safety alert banners when remaining cash drops below this amount.
                </span>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider mb-1">
                  Designated Petty Cash Custodian
                </label>
                <input
                  type="text"
                  value={settingsCustodian}
                  onChange={(e) => setSettingsCustodian(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#021110] text-white border border-[#164e48] focus:border-[#38d4c5] outline-none"
                />
              </div>
            </div>

            <div className="p-4 bg-[#021110] border-t border-[#164e48] flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                className="px-4 py-2 text-xs font-semibold text-[#8fa89e] hover:text-white transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  updateImprestSettings({
                    branch_id: branchId || 'b1111111-1111-1111-1111-111111111111',
                    branch_name: 'Main Flagship Store - Colombo 03',
                    imprest_limit: settingsLimit,
                    minimum_threshold: settingsThreshold,
                    custodian_name: settingsCustodian,
                    updated_at: new Date().toISOString(),
                  })
                  notify('Imprest policy settings updated!')
                  setShowSettingsModal(false)
                  qc.invalidateQueries({ queryKey: ['petty-cash-settings'] })
                  qc.invalidateQueries({ queryKey: ['petty-cash-summary'] })
                }}
                className="px-5 py-2 bg-gradient-to-r from-[#10b981] to-[#059669] text-white text-xs font-bold rounded-xl shadow-md hover:brightness-110 transition-all cursor-pointer"
              >
                Save Settings
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── DRAWER: VOUCHER AUDIT & DETAILS ──────────────────────────────── */}
      {selectedVoucher && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex justify-end animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-[#061e1c] border-l border-[#164e48] h-full shadow-2xl flex flex-col justify-between overflow-y-auto animate-in slide-in-from-right duration-200">
            <div>
              <div className="p-5 border-b border-[#164e48] flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-bold text-[#38d4c5] uppercase tracking-wider">
                    Voucher Audit Inspector
                  </span>
                  <h3 className="text-base font-black text-white font-mono mt-0.5">
                    {selectedVoucher.voucher_number}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedVoucher(null)}
                  className="p-1 rounded-lg text-[#8fa89e] hover:text-white hover:bg-[#021110] transition-colors cursor-pointer"
                >
                  <XCircle className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 space-y-4 text-xs">
                {/* Header Summary */}
                <div className="p-4 rounded-xl bg-[#021110] border border-[#164e48] flex justify-between items-center">
                  <div>
                    <span className="text-[10px] text-[#8fa89e] uppercase font-bold">Disbursed Amount</span>
                    <div className="text-xl font-black text-[#38d4c5] mt-0.5">
                      {cash(selectedVoucher.amount)}
                    </div>
                  </div>
                  <span
                    className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                      selectedVoucher.status === 'posted'
                        ? 'bg-[#062c26] text-[#34d399] border border-[#164e48]'
                        : selectedVoucher.status === 'approved'
                        ? 'bg-[#0c2738] text-[#38bdf8] border border-[#0369a1]'
                        : 'bg-[#3b2308] text-[#fbbf24] border border-[#92400e]'
                    }`}
                  >
                    {selectedVoucher.status}
                  </span>
                </div>

                {/* Details Matrix */}
                <div className="space-y-2.5">
                  <div className="flex justify-between py-1.5 border-b border-[#164e48]/50">
                    <span className="text-[#8fa89e]">Voucher Date:</span>
                    <span className="font-bold text-white">{selectedVoucher.voucher_date}</span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#164e48]/50">
                    <span className="text-[#8fa89e]">Payee / Claimant:</span>
                    <span className="font-bold text-white">{selectedVoucher.payee}</span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#164e48]/50">
                    <span className="text-[#8fa89e]">Expense Category:</span>
                    <span className="text-[#38d4c5] font-semibold">{selectedVoucher.category || 'General'}</span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#164e48]/50">
                    <span className="text-[#8fa89e]">COA Ledger Account:</span>
                    <span className="text-[#9abfad] text-right font-mono">
                      {selectedVoucher.expense_account_name || 'General Expense'} ({selectedVoucher.expense_account_code || 'EXP-6000'})
                    </span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#164e48]/50">
                    <span className="text-[#8fa89e]">Bill / Receipt #:</span>
                    <span className="font-mono text-white">{selectedVoucher.receipt_number || 'N/A'}</span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#164e48]/50">
                    <span className="text-[#8fa89e]">Created By:</span>
                    <span className="text-white">{selectedVoucher.creator_name || 'Lakshan Silva'}</span>
                  </div>
                  {selectedVoucher.approved_at && (
                    <div className="flex justify-between py-1.5 border-b border-[#164e48]/50">
                      <span className="text-[#8fa89e]">Approved By:</span>
                      <span className="text-[#38bdf8]">{selectedVoucher.approver_name || 'Zaid (Finance Manager)'}</span>
                    </div>
                  )}
                  {selectedVoucher.journal_entry_id && (
                    <div className="flex justify-between py-1.5 border-b border-[#164e48]/50">
                      <span className="text-[#8fa89e]">General Ledger Journal #:</span>
                      <span className="font-mono text-[#34d399]">{selectedVoucher.journal_entry_id}</span>
                    </div>
                  )}
                </div>

                {/* Description */}
                <div>
                  <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider block mb-1">
                    Business Purpose / Narration
                  </span>
                  <div className="p-3 rounded-xl bg-[#021110] border border-[#164e48] text-white text-xs leading-relaxed">
                    {selectedVoucher.description}
                  </div>
                </div>

                {/* GL Double-Entry Visualizer */}
                <div className="p-3.5 rounded-xl bg-[#021110] border border-[#164e48] space-y-2">
                  <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider block">
                    Double-Entry Impact
                  </span>
                  <div className="flex justify-between items-center text-[11px]">
                    <span className="text-white">Debit: {selectedVoucher.expense_account_name || 'Expense Account'}</span>
                    <span className="font-mono text-[#34d399] font-bold">+{cash(selectedVoucher.amount)}</span>
                  </div>
                  <div className="flex justify-between items-center text-[11px]">
                    <span className="text-white">Credit: Petty Cash Float (Asset)</span>
                    <span className="font-mono text-[#f43f5e] font-bold">-{cash(selectedVoucher.amount)}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="p-4 bg-[#021110] border-t border-[#164e48] flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => handlePrintVoucher(selectedVoucher)}
                className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl bg-[#061e1c] text-[#38d4c5] border border-[#164e48] hover:bg-[#0c302a] transition-all cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Voucher
              </button>

              <div className="flex items-center gap-2">
                {selectedVoucher.status === 'draft' && (
                  <button
                    type="button"
                    onClick={() => {
                      approveMutation.mutate(selectedVoucher.id)
                      setSelectedVoucher(null)
                    }}
                    className="px-3.5 py-2 text-xs font-bold text-[#38bdf8] bg-[#0c2738] hover:bg-[#075985] border border-[#0369a1] rounded-xl transition-all cursor-pointer"
                  >
                    Approve
                  </button>
                )}

                {(selectedVoucher.status === 'draft' || selectedVoucher.status === 'approved') && (
                  <button
                    type="button"
                    onClick={() => {
                      postMutation.mutate(selectedVoucher.id)
                      setSelectedVoucher(null)
                    }}
                    className="px-4 py-2 bg-gradient-to-r from-[#10b981] to-[#059669] text-white text-xs font-bold rounded-xl shadow-md hover:brightness-110 transition-all cursor-pointer"
                  >
                    Post to GL
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── PRINTABLE LAYOUT 1: OFFICIAL PETTY CASH VOUCHER (A4 / Half A4) ─── */}
      <div id="petty-cash-voucher-printable" className="hidden">
        {voucherToPrint && (
          <div style={{ fontFamily: 'Arial, sans-serif', color: '#000', padding: '10mm', fontSize: '12px' }}>
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '2px solid #000', paddingBottom: '10px' }}>
              <div>
                <h1 style={{ fontSize: '18px', fontWeight: 'bold', margin: 0, textTransform: 'uppercase' }}>
                  BABY BLOOM (PVT) LTD
                </h1>
                <p style={{ margin: '2px 0', fontSize: '11px', color: '#333' }}>
                  No. 142, Galle Road, Colombo 03, Sri Lanka | Tel: +94 11 234 5678
                </p>
                <p style={{ margin: '2px 0', fontSize: '11px', color: '#555' }}>
                  Branch: Main Flagship Store - Colombo 03
                </p>
              </div>
              <div style={{ textAlign: 'right' }}>
                <h2 style={{ fontSize: '16px', fontWeight: 'bold', margin: 0, color: '#000' }}>
                  PETTY CASH VOUCHER
                </h2>
                <div style={{ fontSize: '13px', fontWeight: 'bold', fontFamily: 'monospace', marginTop: '4px' }}>
                  {voucherToPrint.voucher_number}
                </div>
                <div style={{ fontSize: '11px', color: '#444', marginTop: '2px' }}>
                  Date: {voucherToPrint.voucher_date}
                </div>
              </div>
            </div>

            {/* Voucher Metadata */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px', marginTop: '15px', padding: '10px', background: '#f9f9f9', border: '1px solid #ddd' }}>
              <div>
                <div style={{ fontSize: '10px', textTransform: 'uppercase', color: '#666' }}>Payee / Claimant</div>
                <div style={{ fontSize: '13px', fontWeight: 'bold' }}>{voucherToPrint.payee}</div>
              </div>
              <div>
                <div style={{ fontSize: '10px', textTransform: 'uppercase', color: '#666' }}>Expense Category</div>
                <div style={{ fontSize: '13px', fontWeight: 'bold' }}>{voucherToPrint.category || 'General'}</div>
              </div>
              <div>
                <div style={{ fontSize: '10px', textTransform: 'uppercase', color: '#666' }}>General Ledger Account</div>
                <div style={{ fontSize: '12px' }}>{voucherToPrint.expense_account_name || 'Operating Expenses'} ({voucherToPrint.expense_account_code || 'EXP-6000'})</div>
              </div>
              <div>
                <div style={{ fontSize: '10px', textTransform: 'uppercase', color: '#666' }}>Receipt / Bill Reference #</div>
                <div style={{ fontSize: '12px', fontFamily: 'monospace' }}>{voucherToPrint.receipt_number || 'N/A'}</div>
              </div>
            </div>

            {/* Narration & Amount Table */}
            <table style={{ width: '100%', marginTop: '20px', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: '#f0f0f0', borderTop: '1px solid #000', borderBottom: '1px solid #000' }}>
                  <th style={{ textAlign: 'left', padding: '8px' }}>Description / Business Purpose</th>
                  <th style={{ textAlign: 'right', padding: '8px', width: '160px' }}>Amount (LKR)</th>
                </tr>
              </thead>
              <tbody>
                <tr style={{ borderBottom: '1px solid #eee' }}>
                  <td style={{ padding: '12px 8px', verticalAlign: 'top', lineHeight: '1.4' }}>
                    {voucherToPrint.description}
                  </td>
                  <td style={{ textAlign: 'right', padding: '12px 8px', verticalAlign: 'top', fontWeight: 'bold', fontSize: '14px' }}>
                    {cash(voucherToPrint.amount)}
                  </td>
                </tr>
                <tr style={{ borderTop: '2px solid #000', borderBottom: '2px solid #000', background: '#fafafa' }}>
                  <td style={{ padding: '8px', textAlign: 'right', fontWeight: 'bold' }}>TOTAL CASH DISBURSEMENT:</td>
                  <td style={{ textAlign: 'right', padding: '8px', fontWeight: 'bold', fontSize: '15px' }}>
                    {cash(voucherToPrint.amount)}
                  </td>
                </tr>
              </tbody>
            </table>

            {/* Authorization Sign-off Blocks */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '20px', marginTop: '60px', textAlign: 'center' }}>
              <div>
                <div style={{ borderTop: '1px dashed #000', paddingTop: '6px', fontSize: '11px', fontWeight: 'bold' }}>
                  Claimant Signature
                </div>
                <div style={{ fontSize: '10px', color: '#555', marginTop: '2px' }}>{voucherToPrint.payee}</div>
              </div>
              <div>
                <div style={{ borderTop: '1px dashed #000', paddingTop: '6px', fontSize: '11px', fontWeight: 'bold' }}>
                  Petty Cash Custodian
                </div>
                <div style={{ fontSize: '10px', color: '#555', marginTop: '2px' }}>Lakshan Silva</div>
              </div>
              <div>
                <div style={{ borderTop: '1px dashed #000', paddingTop: '6px', fontSize: '11px', fontWeight: 'bold' }}>
                  Authorizing Manager / Finance
                </div>
                <div style={{ fontSize: '10px', color: '#555', marginTop: '2px' }}>Zaid (Finance Manager)</div>
              </div>
            </div>

            <div style={{ marginTop: '30px', textAlign: 'center', fontSize: '9px', color: '#777', borderTop: '1px solid #eee', paddingTop: '8px' }}>
              Baby Bloom ERP &bull; Official Petty Cash Subledger Voucher &bull; Generated {new Date().toLocaleString()}
            </div>
          </div>
        )}
      </div>

      {/* ── PRINTABLE LAYOUT 2: FULL PETTY CASH REGISTER REPORT ────────────── */}
      <div id="petty-cash-register-printable" className="hidden">
        <div style={{ fontFamily: 'Arial, sans-serif', color: '#000', padding: '10mm', fontSize: '11px' }}>
          <div style={{ borderBottom: '2px solid #000', paddingBottom: '10px', marginBottom: '15px' }}>
            <h1 style={{ fontSize: '18px', fontWeight: 'bold', margin: 0 }}>BABY BLOOM (PVT) LTD</h1>
            <h2 style={{ fontSize: '14px', margin: '4px 0 0 0', textTransform: 'uppercase' }}>
              Official Petty Cash & Imprest Register Summary
            </h2>
            <div style={{ fontSize: '10px', color: '#555', marginTop: '2px' }}>
              Branch: Main Flagship Store - Colombo 03 &bull; Generated {new Date().toLocaleString()}
            </div>
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10px' }}>
            <thead>
              <tr style={{ background: '#f0f0f0', borderTop: '1px solid #000', borderBottom: '1px solid #000' }}>
                <th style={{ padding: '6px', textAlign: 'left' }}>Voucher #</th>
                <th style={{ padding: '6px', textAlign: 'left' }}>Date</th>
                <th style={{ padding: '6px', textAlign: 'left' }}>Payee</th>
                <th style={{ padding: '6px', textAlign: 'left' }}>Category</th>
                <th style={{ padding: '6px', textAlign: 'left' }}>Description</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Amount</th>
                <th style={{ padding: '6px', textAlign: 'center' }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {filteredVouchers.map((v) => (
                <tr key={v.id} style={{ borderBottom: '1px solid #ddd' }}>
                  <td style={{ padding: '6px', fontFamily: 'monospace', fontWeight: 'bold' }}>{v.voucher_number}</td>
                  <td style={{ padding: '6px' }}>{v.voucher_date}</td>
                  <td style={{ padding: '6px', fontWeight: 'bold' }}>{v.payee}</td>
                  <td style={{ padding: '6px' }}>{v.category || 'General'}</td>
                  <td style={{ padding: '6px' }}>{v.description}</td>
                  <td style={{ padding: '6px', textAlign: 'right', fontWeight: 'bold' }}>{cash(v.amount)}</td>
                  <td style={{ padding: '6px', textAlign: 'center', textTransform: 'uppercase', fontSize: '9px' }}>{v.status}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr style={{ borderTop: '2px solid #000', borderBottom: '2px solid #000', background: '#fafafa', fontWeight: 'bold' }}>
                <td colSpan={5} style={{ padding: '8px', textAlign: 'right' }}>TOTAL REGISTER DISBURSEMENTS:</td>
                <td style={{ padding: '8px', textAlign: 'right' }}>
                  {cash(filteredVouchers.reduce((s, v) => s + Number(v.amount), 0))}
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
