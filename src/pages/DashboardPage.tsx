import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  BadgeDollarSign,
  Barcode,
  BookOpen,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileSpreadsheet,
  Landmark,
  PlusCircle,
  ReceiptText,
  Scan,
  TrendingUp,
  Wallet,
  AlertTriangle,
  RefreshCw,
  Building2,
  ArrowUpRight,
  ShieldCheck,
} from 'lucide-react'
import { PageHeader } from '../components/common/PageHeader'
import { SalesProfitChartCard } from '../components/dashboard/SalesProfitChartCard'
import { useAuthStore } from '../stores/authStore'
import { useBranchStore } from '../stores/branchStore'
import {
  fetchCashierCommissionSummary,
  fetchDashboardSummary,
  fetchSalesAndProfitChartData,
  type UpcomingPayableCheque,
} from '../services/dashboardService'
import { transitionCheque } from '../services/bankingService'
import { listLookup } from '../services/masterData'

export const DashboardPage: React.FC = () => {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const currentUser = useAuthStore((state) => state.user)
  const userRole = currentUser?.role
  const isCashier = userRole === 'cashier'
  const branchId = useBranchStore((state) => state.branchId)
  const branchName = useBranchStore((state) => state.branchName)
  const setBranch = useBranchStore((state) => state.setBranch)

  const [clearCheque, setClearCheque] = useState<UpcomingPayableCheque | null>(null)
  const [clearDate, setClearDate] = useState(new Date().toISOString().split('T')[0] || '')

  // Branches lookup
  const { data: branchList = [] } = useQuery({
    queryKey: ['lookup', 'branches'],
    queryFn: async () => (await listLookup('branches', 'name')) || [],
  })

  // Executive Dashboard Metrics query
  const {
    data: metrics,
    isLoading,
    refetch,
    isRefetching,
  } = useQuery({
    queryKey: ['executive-dashboard', branchId],
    queryFn: () => fetchDashboardSummary(branchId || undefined),
    refetchInterval: 30000,
  })

  // 12-Month Sales & Profit Chart query
  const {
    data: salesProfitData,
    isLoading: isSalesProfitLoading,
    refetch: refetchSalesProfit,
  } = useQuery({
    queryKey: ['dashboard-sales-profit', branchId],
    queryFn: () => fetchSalesAndProfitChartData(branchId || undefined),
    staleTime: 15000,
    refetchInterval: 30000,
  })

  // Cashier Commission Metrics query (2.5% of personal net posted sales)
  const { data: cashierCommission, isLoading: isCommissionLoading, refetch: refetchCommission } = useQuery({
    queryKey: ['cashier-commission', currentUser?.id, currentUser?.email, branchId],
    queryFn: () =>
      fetchCashierCommissionSummary({
        userId: currentUser?.id,
        userEmail: currentUser?.email,
        displayName: currentUser?.displayName,
        branchId: branchId || undefined,
      }),
    enabled: isCashier && !!currentUser?.id,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchInterval: 15000,
  })

  // Clear payable cheque mutation
  const clearChequeMutation = useMutation({
    mutationFn: async ({ id, date }: { id: string; date: string }) => {
      await transitionCheque(id, 'cleared', { clearDate: date })
    },
    onSuccess: () => {
      setClearCheque(null)
      void queryClient.invalidateQueries({ queryKey: ['executive-dashboard'] })
      void queryClient.invalidateQueries({ queryKey: ['cheques'] })
    },
  })

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('en-LK', {
      style: 'currency',
      currency: 'LKR',
      minimumFractionDigits: 2,
    }).format(val).replace('LKR', 'Rs.')
  }

  const todayIso = new Date().toISOString().split('T')[0] || ''

  return (
    <div className="page-stack flex flex-col gap-5">
      {/* HEADER SECTION */}
      <PageHeader
        title="Executive Dashboard"
        description="Real-time financial status, payable cheques due, daily sales, and quick operations."
        breadcrumbs={[{ label: 'Executive Workspace' }]}
        actions={
          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-2 bg-[#061e1c] border border-[#164e48] rounded-xl px-3 py-1.5 shadow-sm">
              <Building2 size={16} className="text-teal-400" />
              <select
                className="bg-transparent text-xs font-semibold text-teal-200 outline-none cursor-pointer border-none"
                value={branchId || ''}
                onChange={(e) => {
                  const bId = e.target.value
                  const b = branchList.find((x) => x.value === bId)
                  setBranch(bId, b ? b.label : '')
                }}
              >
                <option value="" className="bg-[#061e1c] text-white">All Branches (Consolidated)</option>
                {branchList.map((b) => (
                  <option key={b.value} value={b.value} className="bg-[#061e1c] text-white">
                    {b.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              className="button secondary flex items-center gap-1.5 min-h-[34px] px-3 text-xs font-semibold rounded-xl cursor-pointer"
              onClick={() => {
                void refetch()
                void refetchSalesProfit()
                if (isCashier) void refetchCommission()
              }}
              disabled={isLoading || isRefetching}
              title="Refresh real-time data"
            >
              <RefreshCw
                size={14}
                className={isRefetching ? 'animate-spin' : ''}
              />
              <span>{isRefetching ? 'Syncing...' : 'Refresh'}</span>
            </button>
          </div>
        }
      />

      {/* CASHIER PERSONAL COMMISSION TRACKER (2.5%) */}
      {isCashier && (
        <section className="bg-[#061e1c]/90 border border-emerald-500/40 rounded-2xl shadow-xl backdrop-blur-md overflow-hidden">
          <div className="px-5 py-4 border-b border-[#164e48] bg-[#041917]/90 flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-[10px] font-bold text-emerald-400 uppercase tracking-widest block">
                Cashier Performance &amp; Earnings
              </span>
              <h2 className="text-base font-bold text-white mt-0.5 flex items-center gap-2">
                My Sales &amp; Profit — {currentUser?.displayName} ({currentUser?.email})
              </h2>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => navigate('/pos/shift')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#041917] hover:bg-[#0c312e] border border-[#164e48] text-teal-200 text-xs font-semibold transition-colors cursor-pointer"
              >
                <Wallet size={14} />
                Shift &amp; Cash Drawer
              </button>
              <button
                type="button"
                onClick={() => navigate('/sales/pos')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#031413] text-xs font-bold shadow-md transition-colors cursor-pointer"
              >
                <PlusCircle size={14} />
                Make POS Sale
              </button>
            </div>
          </div>

          <div className="p-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3.5">
                <div className="flex items-center justify-between text-[11px] font-semibold text-[#8fa89e] uppercase">
                  <span>Today&apos;s My Sales</span>
                  <ReceiptText size={14} className="text-teal-400" />
                </div>
                <div className="text-xl font-bold text-white mt-1.5 font-mono">
                  {isCommissionLoading ? '...' : formatCurrency(cashierCommission?.today_sales || 0)}
                </div>
                <div className="text-[11px] text-[#7aa5a0] mt-1">
                  {cashierCommission?.today_bills_count || 0} posted invoice(s) today
                </div>
              </div>

              <div className="bg-emerald-950/35 border border-emerald-500/40 rounded-xl p-3.5">
                <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-300 uppercase">
                  <span>Today&apos;s Profit</span>
                  <BadgeDollarSign size={14} className="text-emerald-400" />
                </div>
                <div className="text-xl font-bold text-emerald-300 mt-1.5 font-mono">
                  {isCommissionLoading ? '...' : formatCurrency(cashierCommission?.today_commission || 0)}
                </div>
                <div className="text-[11px] text-emerald-400/80 mt-1">
                  Earned on today&apos;s net sales
                </div>
              </div>

              <div className="bg-teal-950/35 border border-teal-500/40 rounded-xl p-3.5">
                <div className="flex items-center justify-between text-[11px] font-semibold text-teal-300 uppercase">
                  <span>Monthly Profit</span>
                  <ShieldCheck size={14} className="text-teal-400" />
                </div>
                <div className="text-xl font-bold text-teal-300 mt-1.5 font-mono">
                  {isCommissionLoading ? '...' : formatCurrency(cashierCommission?.month_commission || 0)}
                </div>
                <div className="text-[11px] text-teal-400/80 mt-1">
                  All-time: {formatCurrency(cashierCommission?.total_commission || 0)}
                </div>
              </div>

              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3.5">
                <div className="flex items-center justify-between text-[11px] font-semibold text-[#8fa89e] uppercase">
                  <span>This Month&apos;s Sales</span>
                  <TrendingUp size={14} className="text-cyan-400" />
                </div>
                <div className="text-xl font-bold text-white mt-1.5 font-mono">
                  {isCommissionLoading ? '...' : formatCurrency(cashierCommission?.month_sales || 0)}
                </div>
                <div className="text-[11px] text-[#7aa5a0] mt-1">
                  {cashierCommission?.month_bills_count || 0} posted invoice(s) this month
                </div>
              </div>
            </div>

            {cashierCommission && cashierCommission.recent_sales.length > 0 ? (
              <div className="overflow-x-auto rounded-xl border border-[#164e48]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#041917] text-[11px] font-bold text-[#8fa89e] uppercase tracking-wider border-b border-[#164e48]">
                      <th className="py-2.5 px-3">Invoice #</th>
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Customer</th>
                      <th className="py-2.5 px-3 text-right">Net Sale</th>
                      <th className="py-2.5 px-3 text-right">Profit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#164e48]/50">
                    {cashierCommission.recent_sales.map((sale) => (
                      <tr key={sale.id} className="hover:bg-[#0a2b28]/60">
                        <td className="py-2 px-3 font-mono font-bold text-white">{sale.invoice_number}</td>
                        <td className="py-2 px-3 text-[#9ebfb9]">{sale.invoice_date}</td>
                        <td className="py-2 px-3 text-[#e2f1ef]">{sale.customer_name}</td>
                        <td className="py-2 px-3 text-right font-mono text-white">
                          {formatCurrency(sale.net_sale)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-emerald-300">
                          {formatCurrency(sale.commission_amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-[#164e48] bg-[#041917]/60 p-4 text-center text-xs text-[#8fa89e]">
                No posted POS sales recorded under <strong>{currentUser?.email}</strong> yet. Process a sale in POS Billing to start accruing your daily profit.
              </div>
            )}
          </div>
        </section>
      )}

      {/* TOP 5 KPI SUMMARY CARDS (5-COLUMN GRID) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        {/* Card 1: Payable Cheques */}
        <div
          onClick={() => {
            if (!isCashier) navigate('/banking/cheques')
          }}
          className={`bg-[#061e1c]/80 border border-[#164e48] rounded-2xl p-4 shadow-lg backdrop-blur-md relative overflow-hidden group flex flex-col justify-between min-h-[142px] transition-all ${
            isCashier ? 'cursor-default' : 'hover:border-teal-400/50 cursor-pointer'
          }`}
        >
          <div className="absolute top-0 right-0 w-24 h-24 bg-teal-500/10 rounded-full blur-2xl -mr-6 -mt-6 pointer-events-none" />
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-teal-950/80 border border-teal-500/30 text-teal-300">
              Issued
            </span>
            <div className="p-2 rounded-xl bg-teal-950/80 border border-teal-500/30 text-teal-400">
              <Landmark size={16} />
            </div>
          </div>

          <div className="mt-2.5">
            <span className="text-[11px] font-semibold text-[#8fa89e] uppercase tracking-wider block">
              Payable Cheques Tally
            </span>
            <div className="text-xl font-bold text-white tracking-tight mt-1">
              {isLoading ? '...' : formatCurrency(metrics?.payable_cheques_total || 0)}
            </div>
          </div>

          <div className="flex items-center justify-between text-xs text-[#8fa89e] border-t border-[#164e48]/60 pt-2 mt-2">
            <span className="flex items-center gap-1 text-[11px]">
              <Clock size={12} className="text-teal-400" /> {metrics?.payable_cheques_count || 0} pending
            </span>
            <span className="font-semibold text-teal-400 flex items-center gap-0.5 text-[11px] group-hover:translate-x-0.5 transition-transform">
              View <ArrowUpRight size={12} />
            </span>
          </div>
        </div>

        {/* Card 2: Day Book Balance */}
        <div
          onClick={() => navigate(isCashier ? '/reports/day-book-balance' : '/finance/journals')}
          className="bg-[#061e1c]/80 border border-[#164e48] rounded-2xl p-4 shadow-lg backdrop-blur-md relative overflow-hidden group hover:border-emerald-400/50 cursor-pointer flex flex-col justify-between min-h-[142px] transition-all"
        >
          <div className="absolute top-0 right-0 w-24 h-24 bg-emerald-500/10 rounded-full blur-2xl -mr-6 -mt-6 pointer-events-none" />
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-950/80 border border-emerald-500/30 text-emerald-300">
              Cash & Bank
            </span>
            <div className="p-2 rounded-xl bg-emerald-950/80 border border-emerald-500/30 text-emerald-400">
              <BookOpen size={16} />
            </div>
          </div>

          <div className="mt-2.5">
            <span className="text-[11px] font-semibold text-[#8fa89e] uppercase tracking-wider block">
              Day Book Balance
            </span>
            <div className="text-xl font-bold text-white tracking-tight mt-1">
              {isLoading ? '...' : formatCurrency(metrics?.day_book_balance || 0)}
            </div>
          </div>

          <div className="flex items-center justify-between text-xs text-[#8fa89e] border-t border-[#164e48]/60 pt-2 mt-2">
            <span className="flex items-center gap-1 text-[11px] truncate max-w-[130px]">
              <Building2 size={12} className="text-emerald-400" /> {branchName || 'All Branch Net'}
            </span>
            <span className="font-semibold text-emerald-400 flex items-center gap-0.5 text-[11px] group-hover:translate-x-0.5 transition-transform">
              Day Book <ArrowUpRight size={12} />
            </span>
          </div>
        </div>

        {/* Card 3: Day Sales */}
        <div
          onClick={() => navigate(isCashier ? '/reports/sales-reports' : '/sales/invoices')}
          className="bg-[#061e1c]/80 border border-[#164e48] rounded-2xl p-4 shadow-lg backdrop-blur-md relative overflow-hidden group hover:border-teal-400/50 cursor-pointer flex flex-col justify-between min-h-[142px] transition-all"
        >
          <div className="absolute top-0 right-0 w-24 h-24 bg-teal-500/10 rounded-full blur-2xl -mr-6 -mt-6 pointer-events-none" />
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-teal-950/80 border border-teal-500/30 text-teal-300">
              Today
            </span>
            <div className="p-2 rounded-xl bg-teal-950/80 border border-teal-500/30 text-teal-400">
              <TrendingUp size={16} />
            </div>
          </div>

          <div className="mt-2.5">
            <span className="text-[11px] font-semibold text-[#8fa89e] uppercase tracking-wider block">
              Daily Sales Gross
            </span>
            <div className="text-xl font-bold text-white tracking-tight mt-1">
              {isLoading ? '...' : formatCurrency(metrics?.day_sales || 0)}
            </div>
          </div>

          <div className="flex items-center justify-between text-xs text-[#8fa89e] border-t border-[#164e48]/60 pt-2 mt-2">
            <span className="flex items-center gap-1 text-[11px]">
              <ReceiptText size={12} className="text-teal-400" /> Daily Revenue
            </span>
            <span className="font-semibold text-teal-400 flex items-center gap-0.5 text-[11px] group-hover:translate-x-0.5 transition-transform">
              Sales <ArrowUpRight size={12} />
            </span>
          </div>
        </div>

        {/* Card 4: Petty Cash Balance */}
        <div
          onClick={() => navigate(isCashier ? '/pos/shift' : '/finance/petty-cash')}
          className="bg-[#061e1c]/80 border border-[#164e48] rounded-2xl p-4 shadow-lg backdrop-blur-md relative overflow-hidden group hover:border-amber-400/50 cursor-pointer flex flex-col justify-between min-h-[142px] transition-all"
        >
          <div className="absolute top-0 right-0 w-24 h-24 bg-amber-500/10 rounded-full blur-2xl -mr-6 -mt-6 pointer-events-none" />
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-950/80 border border-amber-500/30 text-amber-300">
              Cash Drawer
            </span>
            <div className="p-2 rounded-xl bg-amber-950/80 border border-amber-500/30 text-amber-400">
              <Wallet size={16} />
            </div>
          </div>

          <div className="mt-2.5">
            <span className="text-[11px] font-semibold text-[#8fa89e] uppercase tracking-wider block">
              Petty Cash Balance
            </span>
            <div className="text-xl font-bold text-white tracking-tight mt-1">
              {isLoading ? '...' : formatCurrency(metrics?.petty_cash_balance || 0)}
            </div>
          </div>

          <div className="flex items-center justify-between text-xs text-[#8fa89e] border-t border-[#164e48]/60 pt-2 mt-2">
            <span className="flex items-center gap-1 text-[11px]">
              <BadgeDollarSign size={12} className="text-amber-400" /> Discretionary Float
            </span>
            <span className="font-semibold text-amber-400 flex items-center gap-0.5 text-[11px] group-hover:translate-x-0.5 transition-transform">
              Ledger <ArrowUpRight size={12} />
            </span>
          </div>
        </div>

        {/* Card 5: Expiry Counter */}
        <div
          onClick={() => navigate(isCashier ? '/products' : '/inventory/current-stock')}
          className="bg-[#061e1c]/80 border border-[#164e48] rounded-2xl p-4 shadow-lg backdrop-blur-md relative overflow-hidden group hover:border-rose-400/50 cursor-pointer flex flex-col justify-between min-h-[142px] transition-all"
        >
          <div className="absolute top-0 right-0 w-24 h-24 bg-rose-500/10 rounded-full blur-2xl -mr-6 -mt-6 pointer-events-none" />
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-rose-950/80 border border-rose-500/30 text-rose-300">
              &le; 30 Days
            </span>
            <div className="p-2 rounded-xl bg-rose-950/80 border border-rose-500/30 text-rose-400">
              <AlertTriangle size={16} />
            </div>
          </div>

          <div className="mt-2.5">
            <span className="text-[11px] font-semibold text-[#8fa89e] uppercase tracking-wider block">
              Expiry Date Counter
            </span>
            <div className="text-xl font-bold text-white tracking-tight mt-1">
              {isLoading ? '...' : `${metrics?.expiring_soon_count || 0} Batches`}
            </div>
          </div>

          <div className="flex items-center justify-between text-xs text-[#8fa89e] border-t border-[#164e48]/60 pt-2 mt-2">
            <span className="flex items-center gap-1 text-[11px]">
              <ShieldCheck size={12} className="text-rose-400" /> Stock Freshness
            </span>
            <span className="font-semibold text-rose-400 flex items-center gap-0.5 text-[11px] group-hover:translate-x-0.5 transition-transform">
              Stock <ArrowUpRight size={12} />
            </span>
          </div>
        </div>
      </div>

      {/* 12-MONTH SALES & PROFIT CHART */}
      <SalesProfitChartCard
        data={salesProfitData}
        isLoading={isSalesProfitLoading}
      />

      {/* MAIN TWO-COLUMN SPLIT: PAYABLE CHEQUES SCHEDULE (ADMIN) + FAST OPERATIONS LAUNCHER */}
      <div className={`grid grid-cols-1 ${isCashier ? '' : 'lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]'} gap-4 items-start`}>
        {/* LEFT COLUMN: PAYABLE CHEQUES MATURITY SCHEDULE (HIDDEN FOR CASHIER) */}
        {!isCashier && (
        <section className="bg-[#061e1c]/80 border border-[#164e48] rounded-2xl shadow-xl backdrop-blur-md overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-[#164e48] bg-[#041917]/90">
            <div>
              <span className="text-[10px] font-bold text-teal-400 uppercase tracking-widest block">
                Payables Pipeline
              </span>
              <h2 className="text-base font-bold text-white mt-0.5">
                Payable Cheques Maturity Schedule
              </h2>
            </div>

            <button
              className="button secondary flex items-center gap-1.5 min-h-[30px] px-3 text-xs font-semibold rounded-xl"
              onClick={() => navigate('/banking/cheques')}
            >
              <ExternalLink size={13} /> Full Registry
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="bg-[#041917] text-teal-300 font-semibold uppercase text-[11px] tracking-wider border-b border-[#164e48]">
                  <th className="py-3 px-4">Maturity Date</th>
                  <th className="py-3 px-4">Supplier / Payee</th>
                  <th className="py-3 px-4">Cheque No</th>
                  <th className="py-3 px-4">Bank</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4 text-center">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#0c3830]">
                {isLoading ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-[#8fa89e]">
                      <div className="w-6 h-6 border-2 border-teal-500 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                      Loading payable cheques schedule...
                    </td>
                  </tr>
                ) : !metrics?.upcoming_payable_cheques || metrics.upcoming_payable_cheques.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-[#8fa89e]">
                      <Landmark size={28} className="mx-auto mb-2 opacity-40 text-teal-400" />
                      <div className="font-semibold text-white">No pending payable cheques</div>
                      <small className="text-[#8fa89e]">Issued supplier &amp; expense cheques (Outbound) registered in Banking will appear here.</small>
                    </td>
                  </tr>
                ) : (
                  metrics.upcoming_payable_cheques.map((c) => {
                    const isDueToday = c.due_date <= todayIso
                    return (
                      <tr
                        key={c.id}
                        className={`hover:bg-[#0c312e]/50 transition-colors ${
                          isDueToday ? 'bg-amber-950/20' : ''
                        }`}
                      >
                        <td className="py-3 px-4">
                          <div className="flex flex-col gap-0.5">
                            <strong className="text-white text-xs">{c.due_date}</strong>
                            {isDueToday && (
                              <span className="text-[9px] font-bold text-amber-300 bg-amber-950/80 border border-amber-500/30 rounded px-1.5 py-0.5 w-fit">
                                Mature / Due
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-3 px-4">
                          <strong className="text-white text-xs">{c.payee_name}</strong>
                        </td>

                        <td className="py-3 px-4">
                          <code className="font-mono font-bold bg-[#041917] border border-[#164e48] px-2 py-0.5 rounded text-teal-300 text-xs">
                            {c.cheque_number}
                          </code>
                        </td>

                        <td className="py-3 px-4 text-[#8fa89e]">{c.bank_name || 'N/A'}</td>

                        <td className="py-3 px-4 text-right">
                          <strong className="text-teal-300 text-xs font-bold">{formatCurrency(c.amount)}</strong>
                        </td>

                        <td className="py-3 px-4 text-center">
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full capitalize border ${
                            c.status === 'in_hand'
                              ? 'bg-amber-950/80 text-amber-300 border-amber-500/30'
                              : 'bg-cyan-950/80 text-cyan-300 border-cyan-500/30'
                          }`}>
                            {c.status === 'in_hand' ? 'Issued' : c.status.replace('_', ' ')}
                          </span>
                        </td>

                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center gap-1.5 justify-end">
                            <button
                              className="button primary min-h-[26px] px-2 text-[11px] rounded-lg"
                              onClick={() => setClearCheque(c)}
                              title="Mark payable cheque as cleared by bank"
                            >
                              Clear
                            </button>
                            <button
                              className="button secondary min-h-[26px] px-2 text-[11px] rounded-lg"
                              onClick={() => navigate('/banking/cheques')}
                              title="View details"
                            >
                              View
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
        )}

        {/* RIGHT COLUMN: FAST OPERATIONS LAUNCHER */}
        <section className="bg-[#061e1c]/80 border border-[#164e48] rounded-2xl shadow-xl backdrop-blur-md overflow-hidden">
          <div className="px-5 py-4 border-b border-[#164e48] bg-[#041917]/90">
            <span className="text-[10px] font-bold text-teal-400 uppercase tracking-widest block">
              Quick Jump
            </span>
            <h2 className="text-base font-bold text-white mt-0.5">
              Fast Operations Launcher
            </h2>
          </div>

          <div className={`grid ${isCashier ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3' : 'grid-cols-2'} gap-2.5 p-4`}>
            {/* Action 1: POS Billing */}
            <div
              onClick={() => navigate('/sales/pos')}
              className="flex items-center gap-3 p-3 bg-[#041917] hover:bg-[#0c312e] border border-[#164e48] hover:border-teal-400/50 rounded-xl cursor-pointer transition-all group"
            >
              <div className="w-10 h-10 rounded-xl bg-teal-950/80 border border-teal-500/30 text-teal-400 flex items-center justify-center flex-shrink-0 group-hover:scale-105 transition-transform">
                <ReceiptText size={18} />
              </div>
              <div>
                <strong className="block text-xs font-bold text-white">POS Billing</strong>
                <small className="block text-[10px] text-[#8fa89e] mt-0.5">
                  Fast cashier invoice
                </small>
              </div>
            </div>

            {/* Action 2: Barcode Generator / Shift & Cash Drawer */}
            <div
              onClick={() => navigate(isCashier ? '/pos/shift' : '/inventory/generate-barcode')}
              className="flex items-center gap-3 p-3 bg-[#041917] hover:bg-[#0c312e] border border-[#164e48] hover:border-teal-400/50 rounded-xl cursor-pointer transition-all group"
            >
              <div className="w-10 h-10 rounded-xl bg-teal-950/80 border border-teal-500/30 text-teal-400 flex items-center justify-center flex-shrink-0 group-hover:scale-105 transition-transform">
                {isCashier ? <Wallet size={18} /> : <Barcode size={18} />}
              </div>
              <div>
                <strong className="block text-xs font-bold text-white">
                  {isCashier ? 'Shift & Cash Drawer' : 'Barcode Labels'}
                </strong>
                <small className="block text-[10px] text-[#8fa89e] mt-0.5">
                  {isCashier ? 'Open or close shift' : 'Thermal roll designer'}
                </small>
              </div>
            </div>

            {/* Action 3: Price Check / Customer Orders */}
            <div
              onClick={() => navigate(isCashier ? '/sales/orders' : '/extras/price-check')}
              className="flex items-center gap-3 p-3 bg-[#041917] hover:bg-[#0c312e] border border-[#164e48] hover:border-teal-400/50 rounded-xl cursor-pointer transition-all group"
            >
              <div className="w-10 h-10 rounded-xl bg-cyan-950/80 border border-cyan-500/30 text-cyan-400 flex items-center justify-center flex-shrink-0 group-hover:scale-105 transition-transform">
                <Scan size={18} />
              </div>
              <div>
                <strong className="block text-xs font-bold text-white">
                  {isCashier ? 'Customer Orders' : 'Floor Price Check'}
                </strong>
                <small className="block text-[10px] text-[#8fa89e] mt-0.5">
                  {isCashier ? 'Manage advance orders' : 'Rapid item scanner'}
                </small>
              </div>
            </div>

            {/* Action 4: Journal Entry */}
            <div
              onClick={() => navigate('/finance/journals')}
              className="flex items-center gap-3 p-3 bg-[#041917] hover:bg-[#0c312e] border border-[#164e48] hover:border-teal-400/50 rounded-xl cursor-pointer transition-all group"
            >
              <div className="w-10 h-10 rounded-xl bg-emerald-950/80 border border-emerald-500/30 text-emerald-400 flex items-center justify-center flex-shrink-0 group-hover:scale-105 transition-transform">
                <BookOpen size={18} />
              </div>
              <div>
                <strong className="block text-xs font-bold text-white">
                  {isCashier ? 'Journal Entry' : 'Journal & Day Book'}
                </strong>
                <small className="block text-[10px] text-[#8fa89e] mt-0.5">
                  Debit/Credit entries
                </small>
              </div>
            </div>

            {/* Action 5: Financial Reports / Receive Payment */}
            <div
              onClick={() => navigate(isCashier ? '/finance/receive-payments' : '/finance/reports')}
              className="flex items-center gap-3 p-3 bg-[#041917] hover:bg-[#0c312e] border border-[#164e48] hover:border-teal-400/50 rounded-xl cursor-pointer transition-all group"
            >
              <div className="w-10 h-10 rounded-xl bg-teal-950/80 border border-teal-500/30 text-teal-400 flex items-center justify-center flex-shrink-0 group-hover:scale-105 transition-transform">
                {isCashier ? <BadgeDollarSign size={18} /> : <FileSpreadsheet size={18} />}
              </div>
              <div>
                <strong className="block text-xs font-bold text-white">
                  {isCashier ? 'Receive Payment' : 'Financial Reports'}
                </strong>
                <small className="block text-[10px] text-[#8fa89e] mt-0.5">
                  {isCashier ? 'Customer payment receipts' : 'Trial Balance & P&L'}
                </small>
              </div>
            </div>

            {/* Action 6: POS Shortcut Keys / Sales Reports */}
            <div
              onClick={() => navigate(isCashier ? '/reports/sales-reports' : '/extras/shortcut-keys')}
              className="flex items-center gap-3 p-3 bg-[#041917] hover:bg-[#0c312e] border border-[#164e48] hover:border-teal-400/50 rounded-xl cursor-pointer transition-all group"
            >
              <div className="w-10 h-10 rounded-xl bg-teal-950/80 border border-teal-500/30 text-teal-400 flex items-center justify-center flex-shrink-0 group-hover:scale-105 transition-transform">
                {isCashier ? <FileSpreadsheet size={18} /> : <PlusCircle size={18} />}
              </div>
              <div>
                <strong className="block text-xs font-bold text-white">
                  {isCashier ? 'Sales Reports' : 'POS Shortcuts'}
                </strong>
                <small className="block text-[10px] text-[#8fa89e] mt-0.5">
                  {isCashier ? 'Daily & periodic sales' : 'Hotkey definitions'}
                </small>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* CLEAR PAYABLE CHEQUE MODAL */}
      {clearCheque && (
        <div className="modal-overlay">
          <div className="modal-box deposit-modal-box">
            <div className="modal-header">
              <h3>Mark Payable Cheque Cleared</h3>
              <button
                className="modal-close"
                onClick={() => setClearCheque(null)}
              >
                &times;
              </button>
            </div>
            <div className="deposit-modal-content">
              <div className="deposit-info-card">
                <div>
                  <span className="text-muted">Cheque Number</span>
                  <strong>{clearCheque.cheque_number}</strong>
                </div>
                <div>
                  <span className="text-muted">Payee</span>
                  <strong>{clearCheque.payee_name}</strong>
                </div>
                <div>
                  <span className="text-muted">Amount</span>
                  <strong className="text-emerald-700">
                    {formatCurrency(clearCheque.amount)}
                  </strong>
                </div>
              </div>

              <div className="form-group mt-3">
                <label className="field-label">Bank Clearance Date</label>
                <input
                  type="date"
                  className="text-input"
                  value={clearDate}
                  onChange={(e) => setClearDate(e.target.value)}
                />
              </div>

              <div className="dialog-actions mt-4">
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => setClearCheque(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="button primary"
                  disabled={clearChequeMutation.isPending}
                  onClick={() => {
                    if (clearCheque) {
                      clearChequeMutation.mutate({
                        id: clearCheque.id,
                        date: clearDate,
                      })
                    }
                  }}
                >
                  <CheckCircle2 size={15} />
                  {clearChequeMutation.isPending
                    ? 'Processing...'
                    : 'Confirm Clearance'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}