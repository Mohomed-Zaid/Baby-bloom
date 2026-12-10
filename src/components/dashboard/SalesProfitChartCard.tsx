import React, { useState } from 'react'
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts'
import type { SalesProfitChartData, SalesProfitMonthPoint } from '../../services/dashboardService'

interface SalesProfitChartCardProps {
  data?: SalesProfitChartData
  isLoading?: boolean
}

const formatExactRs = (val: number): string => {
  const num = Number(val || 0)
  const formatted = Math.abs(num).toLocaleString('en-LK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  return num < 0 ? `-Rs. ${formatted}` : `Rs. ${formatted}`
}

const formatCompactAxis = (value: number): string => {
  if (!Number.isFinite(value) || value === 0) return '0'
  const abs = Math.abs(value)
  if (abs >= 1_000_000) {
    const m = value / 1_000_000
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`
  }
  if (abs >= 1_000) {
    const k = value / 1_000
    return `${Number.isInteger(k) ? k : k.toFixed(0)}k`
  }
  return `${Math.round(value)}`
}

interface ChartTooltipProps {
  active?: boolean
  payload?: Array<{
    dataKey?: string
    value?: number
    payload?: SalesProfitMonthPoint
  }>
}

const SalesProfitTooltip: React.FC<ChartTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null
  const point = payload[0]?.payload
  if (!point) return null

  return (
    <div className="bg-[#0b1526]/95 border border-slate-600/50 rounded-lg shadow-2xl backdrop-blur-md min-w-[200px] overflow-hidden">
      <div className="px-3.5 py-2 border-b border-slate-700/60 text-xs font-semibold text-slate-200">
        {point.fullLabel}
      </div>
      <div className="px-3.5 py-2.5 space-y-1.5 text-xs">
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-2 text-slate-300">
            <span className="w-2.5 h-2.5 rounded-full bg-slate-200 inline-block" />
            Sales:
          </span>
          <span className="font-bold text-white font-mono tabular-nums">
            {formatExactRs(point.sales)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-2 text-slate-300">
            <span className="w-2.5 h-2.5 rounded-full bg-slate-400 inline-block" />
            Profit:
          </span>
          <span
            className={`font-bold font-mono tabular-nums ${
              point.profit < 0 ? 'text-rose-300' : 'text-emerald-200'
            }`}
          >
            {formatExactRs(point.profit)}
          </span>
        </div>
      </div>
    </div>
  )
}

export const SalesProfitChartCard: React.FC<SalesProfitChartCardProps> = ({
  data,
  isLoading = false,
}) => {
  const [showSales, setShowSales] = useState(true)
  const [showProfit, setShowProfit] = useState(true)

  const chartData = data?.months ?? []
  const currentMonthSales = data?.currentMonthSales ?? 0
  const currentMonthPurchase = data?.currentMonthPurchase ?? 0
  const profitPercentage = data?.profitPercentage ?? 0

  return (
    <section className="bg-[#041816]/95 border border-[#164e48] rounded-2xl p-5 shadow-xl backdrop-blur-md">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-2 mb-4">
        <div>
          <h2 className="text-base font-bold text-white tracking-tight">Sales &amp; Profit</h2>
          <p className="text-xs text-[#8fa89e] mt-0.5">Last 12 months</p>
        </div>
        <span className="text-xs text-[#8fa89e]">Amounts are exact (hover on chart)</span>
      </div>

      {/* Inner Dark Chart Panel */}
      <div className="bg-[#091222] border border-[#172a3a] rounded-xl px-4 pt-3.5 pb-4">
        {/* Interactive Top-Left Legend */}
        <div className="flex items-center gap-4 mb-3 pl-1">
          <button
            type="button"
            onClick={() => setShowSales((v) => !v)}
            className={`inline-flex items-center gap-2 text-xs font-medium transition-opacity cursor-pointer bg-transparent border-none p-0 ${
              showSales ? 'text-slate-200 opacity-100' : 'text-slate-500 opacity-50 line-through'
            }`}
          >
            <span className="w-3 h-3 rounded-full bg-white inline-block shadow-sm" />
            <span>Sales</span>
          </button>

          <button
            type="button"
            onClick={() => setShowProfit((v) => !v)}
            className={`inline-flex items-center gap-2 text-xs font-medium transition-opacity cursor-pointer bg-transparent border-none p-0 ${
              showProfit ? 'text-slate-300 opacity-100' : 'text-slate-500 opacity-50 line-through'
            }`}
          >
            <span className="w-3 h-3 rounded-full bg-slate-400 border border-slate-200/70 inline-block" />
            <span>Profit</span>
          </button>
        </div>

        {/* Chart Area */}
        <div className="w-full h-[265px]">
          {isLoading ? (
            <div className="w-full h-full flex flex-col items-center justify-center text-xs text-[#8fa89e] gap-2">
              <div className="w-6 h-6 border-2 border-teal-400 border-t-transparent rounded-full animate-spin" />
              <span>Loading 12-month sales &amp; profit history...</span>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                <defs>
                  <linearGradient id="bbSalesAreaFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#cbd5e1" stopOpacity={0.48} />
                    <stop offset="95%" stopColor="#94a3b8" stopOpacity={0.08} />
                  </linearGradient>
                  <linearGradient id="bbProfitAreaFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#94a3b8" stopOpacity={0.42} />
                    <stop offset="95%" stopColor="#64748b" stopOpacity={0.08} />
                  </linearGradient>
                </defs>

                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="rgba(148, 163, 184, 0.14)"
                  vertical
                  horizontal
                />

                <XAxis
                  dataKey="label"
                  axisLine={{ stroke: 'rgba(148, 163, 184, 0.2)' }}
                  tickLine={false}
                  tick={{ fill: '#94a3b8', fontSize: 11, fontWeight: 500 }}
                  dy={8}
                />

                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={formatCompactAxis}
                  tick={{ fill: '#94a3b8', fontSize: 11 }}
                  width={48}
                />

                <Tooltip
                  content={<SalesProfitTooltip />}
                  cursor={{
                    stroke: 'rgba(226, 232, 240, 0.45)',
                    strokeDasharray: '3 3',
                    strokeWidth: 1.5,
                  }}
                />

                {showSales && (
                  <Area
                    type="monotone"
                    dataKey="sales"
                    name="Sales"
                    stroke="#e2e8f0"
                    strokeWidth={2}
                    fill="url(#bbSalesAreaFill)"
                    activeDot={{ r: 5, fill: '#e2e8f0', stroke: '#ffffff', strokeWidth: 2 }}
                  />
                )}

                {showProfit && (
                  <Area
                    type="monotone"
                    dataKey="profitPlot"
                    name="Profit"
                    stroke="#94a3b8"
                    strokeWidth={2}
                    fill="url(#bbProfitAreaFill)"
                    activeDot={{ r: 5, fill: '#94a3b8', stroke: '#ffffff', strokeWidth: 2 }}
                  />
                )}
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Bottom 3 Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4">
        <div className="bg-[#041d1a]/90 border border-[#144743] rounded-xl px-4 py-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8fa89e]">
            Current Month Sales
          </div>
          <div className="text-lg font-bold text-white mt-1.5 font-mono tabular-nums">
            {isLoading ? '...' : formatExactRs(currentMonthSales)}
          </div>
        </div>

        <div className="bg-[#041d1a]/90 border border-[#144743] rounded-xl px-4 py-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8fa89e]">
            Current Month Purchase
          </div>
          <div className="text-lg font-bold text-white mt-1.5 font-mono tabular-nums">
            {isLoading ? '...' : formatExactRs(currentMonthPurchase)}
          </div>
        </div>

        <div className="bg-[#041d1a]/90 border border-[#144743] rounded-xl px-4 py-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8fa89e]">
            Profit Percentage
          </div>
          <div
            className={`text-lg font-bold mt-1.5 font-mono tabular-nums ${
              profitPercentage < 0 ? 'text-rose-300' : 'text-white'
            }`}
          >
            {isLoading ? '...' : `${profitPercentage.toFixed(2)}%`}
          </div>
        </div>
      </div>
    </section>
  )
}
