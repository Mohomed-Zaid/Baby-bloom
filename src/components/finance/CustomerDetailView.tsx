import React, { useState } from 'react'
import {
  ArrowLeft,
  Plus,
  FileText,
  Eye,
  CreditCard,
  Receipt,
  CheckCircle2,
  X,
  Package,
  RefreshCw,
  AlertTriangle,
} from 'lucide-react'
import type {
  CustomerAccountDetailDataset,
  CustomerAccountInvoiceRow,
} from '../../services/financeService'
import { getInvoice as fetchSalesInvoiceDetail } from '../../services/sales'
import type { CustomerReceipt } from '../../types/finance'
import type { SalesInvoiceItemRow } from '../../types/sales'

interface CustomerDetailViewProps {
  detail: CustomerAccountDetailDataset | null
  loading: boolean
  onBack: () => void
  onAddPayment: (customerId: string) => void
  onOpenStatement?: (customerId: string) => void
  onInspectReceipt?: (receipt: CustomerReceipt) => void
}

const fmtLkr = (val: number) =>
  `Rs. ${Number(val || 0).toLocaleString('en-LK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`

const fmtDate = (d?: string | null) => {
  if (!d) return '—'
  const parsed = new Date(d)
  if (Number.isNaN(parsed.getTime())) return d
  return parsed.toLocaleDateString('en-GB')
}

const agingBadgeStyle = (bucket: CustomerAccountInvoiceRow['agingBucket']) => {
  switch (bucket) {
    case 'Current':
      return 'text-emerald-400'
    case '31-60':
      return 'text-amber-400'
    case '61-90':
      return 'text-orange-400'
    case '91-120':
      return 'text-rose-400'
    case 'Over 120':
      return 'text-red-500 font-extrabold'
  }
}

export const CustomerDetailView: React.FC<CustomerDetailViewProps> = ({
  detail,
  loading,
  onBack,
  onAddPayment,
  onOpenStatement,
  onInspectReceipt,
}) => {
  const [inspectingInvoice, setInspectingInvoice] = useState<CustomerAccountInvoiceRow | null>(null)
  const [invoiceItems, setInvoiceItems] = useState<SalesInvoiceItemRow[]>([])
  const [loadingInvoiceItems, setLoadingInvoiceItems] = useState(false)
  const [paymentHistoryInvoice, setPaymentHistoryInvoice] =
    useState<CustomerAccountInvoiceRow | null>(null)

  const handleViewInvoice = async (inv: CustomerAccountInvoiceRow) => {
    setInspectingInvoice(inv)
    if (inv.items && inv.items.length > 0) {
      setInvoiceItems(inv.items)
      return
    }
    setInvoiceItems([])
    setLoadingInvoiceItems(true)
    try {
      const full = await fetchSalesInvoiceDetail(inv.id)
      setInvoiceItems(full.items || [])
    } catch {
      setInvoiceItems([])
    } finally {
      setLoadingInvoiceItems(false)
    }
  }

  if (loading && !detail) {
    return (
      <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl p-12 text-center text-[#7aa5a0]">
        <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-[#38d4c5]" />
        Loading customer account breakdown...
      </div>
    )
  }

  if (!detail) {
    return (
      <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl p-10 text-center space-y-3">
        <p className="text-sm text-[#a0c4c0]">Unable to load customer details.</p>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-xs font-bold text-white cursor-pointer"
        >
          <ArrowLeft size={14} /> Back to Customer Balances
        </button>
      </div>
    )
  }

  const availableNegative = detail.creditLimit > 0 && detail.availableCredit < 0

  return (
    <div className="space-y-4 no-print">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-semibold text-[#a0c4c0] hover:text-white transition cursor-pointer"
        >
          <ArrowLeft size={16} />
          Back to Customer Balances
        </button>

        <div className="flex items-center gap-2">
          {onOpenStatement && (
            <button
              type="button"
              onClick={() => onOpenStatement(detail.customerId)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#061e1c] hover:bg-[#0c2e2a] border border-[#164e48] text-xs font-semibold text-[#38d4c5] transition cursor-pointer"
            >
              <FileText size={14} />
              Full Statement
            </button>
          )}
          <button
            type="button"
            onClick={() => onAddPayment(detail.customerId)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0c2e2a] hover:bg-[#13423c] border border-[#38d4c5]/40 text-xs font-bold text-white shadow transition cursor-pointer"
          >
            <Plus size={15} />
            Add Payment
          </button>
        </div>
      </div>

      {/* Inbound Cheques In Hand / Returned Cheques Strip */}
      {detail.chequesInHand.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 p-3 bg-emerald-950/35 border border-emerald-500/30 rounded-xl text-xs">
          <span className="font-bold text-emerald-300">
            Cheques In Hand ({detail.chequesInHand.length}):
          </span>
          {detail.chequesInHand.map((chq) => (
            <div
              key={chq.id}
              className="inline-flex items-center gap-2 px-2.5 py-1 bg-[#041917] border border-emerald-500/30 rounded-lg"
            >
              <span className="font-mono font-bold text-white">{chq.cheque_number}</span>
              {chq.bank_name && <span className="text-[#7aa5a0]">{chq.bank_name}</span>}
              {chq.due_date && <span className="text-[#8fa89e]">{fmtDate(chq.due_date)}</span>}
              <span className="font-mono font-bold text-emerald-300">{fmtLkr(chq.amount)}</span>
            </div>
          ))}
        </div>
      )}

      {detail.returnedOrHandedOverCheques.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 p-3 bg-rose-950/25 border border-rose-500/30 rounded-xl text-xs">
          <span className="font-bold text-rose-300">
            Returned / Cancelled Cheques ({detail.returnedOrHandedOverCheques.length}):
          </span>
          {detail.returnedOrHandedOverCheques.map((chq) => (
            <div
              key={chq.id}
              className="inline-flex items-center gap-2 px-2.5 py-1 bg-[#041917] border border-rose-500/30 rounded-lg"
            >
              <span className="font-mono font-bold text-white">{chq.cheque_number}</span>
              <span className="font-mono font-bold text-rose-300">{fmtLkr(chq.amount)}</span>
              <span className="uppercase text-[10px] text-rose-400 font-bold">{chq.status}</span>
            </div>
          ))}
        </div>
      )}

      {/* Row 1: 7 Customer Credit & Balance Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
        <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl p-4">
          <div className="text-[11px] text-[#7aa5a0] mb-1">Customer Name</div>
          <div className="text-sm font-extrabold text-white leading-snug break-words">
            {detail.customerName}
          </div>
        </div>

        <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl p-4">
          <div className="text-[11px] text-[#7aa5a0] mb-1">Outstanding Balance</div>
          <div className="text-base font-extrabold text-white font-mono">
            {fmtLkr(detail.totalOutstanding)}
          </div>
        </div>

        <div className="bg-emerald-950/40 border border-emerald-500/35 rounded-xl p-4">
          <div className="text-[11px] text-emerald-300 mb-1">Customer Credit</div>
          <div className="text-base font-extrabold text-emerald-300 font-mono">
            {fmtLkr(detail.customerCredit)}
          </div>
        </div>

        <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl p-4">
          <div className="text-[11px] text-[#7aa5a0] mb-1">Credit Limit</div>
          <div className="text-base font-extrabold text-white font-mono">
            {detail.creditLimit > 0 ? fmtLkr(detail.creditLimit) : '—'}
          </div>
        </div>

        <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl p-4">
          <div className="text-[11px] text-[#7aa5a0] mb-1">Available Credit</div>
          <div
            className={`text-base font-extrabold font-mono ${
              availableNegative ? 'text-rose-400' : 'text-white'
            }`}
          >
            {detail.creditLimit > 0 ? fmtLkr(detail.availableCredit) : '—'}
          </div>
        </div>

        <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl p-4">
          <div className="text-[11px] text-[#7aa5a0] mb-1">Total Outstanding Invoices</div>
          <div className="text-base font-extrabold text-white font-mono">
            {detail.outstandingInvoiceCount}
          </div>
        </div>

        <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl p-4">
          <div className="text-[11px] text-[#7aa5a0] mb-1">Latest Invoice (Days)</div>
          <div className="text-base font-extrabold text-white font-mono">
            {detail.latestInvoiceDays !== null ? `${detail.latestInvoiceDays}d` : '—'}
          </div>
        </div>
      </div>

      {/* Row 2: 6 Aging Buckets Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
        <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl p-3.5">
          <div className="text-[11px] text-[#7aa5a0] mb-0.5">Total</div>
          <div className="text-base font-extrabold text-white font-mono">
            {fmtLkr(detail.aging.total)}
          </div>
        </div>
        <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl p-3.5">
          <div className="text-[11px] text-emerald-400 mb-0.5">Current (0-30)</div>
          <div className="text-base font-extrabold text-white font-mono">
            {fmtLkr(detail.aging.current)}
          </div>
        </div>
        <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl p-3.5">
          <div className="text-[11px] text-amber-400 mb-0.5">31-60</div>
          <div className="text-base font-extrabold text-white font-mono">
            {fmtLkr(detail.aging.bucket31_60)}
          </div>
        </div>
        <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl p-3.5">
          <div className="text-[11px] text-orange-400 mb-0.5">61-90</div>
          <div className="text-base font-extrabold text-white font-mono">
            {fmtLkr(detail.aging.bucket61_90)}
          </div>
        </div>
        <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl p-3.5">
          <div className="text-[11px] text-rose-400 mb-0.5">91-120</div>
          <div className="text-base font-extrabold text-white font-mono">
            {fmtLkr(detail.aging.bucket91_120)}
          </div>
        </div>
        <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl p-3.5">
          <div className="text-[11px] text-red-500 font-semibold mb-0.5">Over 120</div>
          <div className="text-base font-extrabold text-white font-mono">
            {fmtLkr(detail.aging.over120)}
          </div>
        </div>
      </div>

      {/* Row 3: Customer Identity & Totals Ribbon */}
      <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl p-5 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="text-[11px] text-[#7aa5a0]">Customer</div>
          <div className="text-lg font-extrabold text-white">{detail.customerName}</div>
          <div className="text-xs text-[#a0c4c0] font-mono mt-0.5">
            {detail.customerCode} {detail.phone && detail.phone !== '—' ? `• ${detail.phone}` : ''}
          </div>
          <div className="text-xs text-[#7aa5a0] mt-0.5">
            {detail.email && detail.email !== '—' ? detail.email : `${detail.customerType.toUpperCase()} ACCOUNT`} •{' '}
            Terms: Net {detail.creditDays}d •{' '}
            <span
              className={
                detail.creditStatus === 'hold'
                  ? 'text-rose-400 font-bold'
                  : detail.creditStatus === 'watch'
                    ? 'text-amber-300 font-bold'
                    : 'text-emerald-400 font-bold'
              }
            >
              {detail.creditStatus.toUpperCase()}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 text-right">
          <div>
            <div className="text-[11px] text-[#7aa5a0]">Invoiced</div>
            <div className="text-sm font-bold text-white font-mono">
              {fmtLkr(detail.totalInvoiced)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#7aa5a0]">Returns</div>
            <div className="text-sm font-bold text-rose-400 font-mono">
              {detail.totalReturned > 0 ? `−${fmtLkr(detail.totalReturned)}` : '—'}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#7aa5a0]">Paid</div>
            <div className="text-sm font-bold text-emerald-300 font-mono">
              {fmtLkr(detail.totalPaid)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#7aa5a0]">Balance</div>
            <div className="text-sm font-extrabold text-white font-mono">
              {fmtLkr(detail.totalOutstanding)}
            </div>
          </div>
        </div>
      </div>

      {/* Row 4: Invoices & Payment Details Table */}
      <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl overflow-hidden shadow-lg">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-[#041917] border-b border-[#164e48] text-[11px] uppercase tracking-wider text-[#7aa5a0]">
                <th className="py-3.5 px-4 font-semibold">Invoice No</th>
                <th className="py-3.5 px-3 font-semibold">Invoice Date</th>
                <th className="py-3.5 px-3 font-semibold">Due Date</th>
                <th className="py-3.5 px-3 text-right font-semibold">Outstanding Amount</th>
                <th className="py-3.5 px-3 text-center font-semibold">Days Outstanding</th>
                <th className="py-3.5 px-3 font-semibold">Aging Bucket</th>
                <th className="py-3.5 px-3 font-semibold">Status</th>
                <th className="py-3.5 px-4 font-semibold">Payment Details</th>
                <th className="py-3.5 px-4 text-right font-semibold"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#0c3830]/70">
              {detail.invoices.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-[#7aa5a0]">
                    <FileText size={24} className="mx-auto mb-2 opacity-40" />
                    No invoices recorded for this customer yet.
                  </td>
                </tr>
              ) : (
                detail.invoices.map((inv) => {
                  const latestPay = inv.payments[0]
                  return (
                    <tr key={inv.id} className="hover:bg-[#0c2e2a]/40 transition">
                      <td className="py-3.5 px-4 align-top">
                        <div className="font-mono font-bold text-white">{inv.invoiceNumber}</div>
                        <div className="text-[11px] text-[#7aa5a0] lowercase">
                          {inv.invoiceType || 'credit'}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 align-top text-xs text-[#cfe5e2]">
                        {fmtDate(inv.invoiceDate)}
                      </td>

                      <td className="py-3.5 px-3 align-top text-xs text-[#8fa89e]">
                        {inv.dueDate ? fmtDate(inv.dueDate) : '—'}
                      </td>

                      <td className="py-3.5 px-3 align-top text-right font-mono font-extrabold text-white">
                        {fmtLkr(inv.balanceAmount)}
                      </td>

                      <td className="py-3.5 px-3 align-top text-center font-mono text-xs font-bold text-[#cfe5e2]">
                        {inv.daysOutstanding}d
                      </td>

                      <td className="py-3.5 px-3 align-top text-xs font-bold">
                        <span className={agingBadgeStyle(inv.agingBucket)}>{inv.agingBucket}</span>
                      </td>

                      <td className="py-3.5 px-3 align-top">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                            inv.status === 'unpaid'
                              ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                              : inv.status === 'partial'
                                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                          }`}
                        >
                          {inv.status === 'unpaid'
                            ? 'Unpaid'
                            : inv.status === 'partial'
                              ? 'Partial'
                              : 'Paid'}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 align-top">
                        {!latestPay ? (
                          <span className="text-xs text-[#7aa5a0]">—</span>
                        ) : (
                          <div className="space-y-1">
                            <div className="text-xs font-extrabold text-white">
                              {latestPay.method.replace('_', ' ').toUpperCase()} •{' '}
                              {fmtLkr(latestPay.amount)}
                            </div>
                            <div className="text-[11px] text-[#a0c4c0] font-mono">
                              {fmtDate(latestPay.paidAt)}
                              {latestPay.reference ? ` • ${latestPay.reference}` : ''}
                            </div>
                            {latestPay.bankName && (
                              <div className="text-[10px] text-[#38d4c5]">{latestPay.bankName}</div>
                            )}
                            {inv.payments.length > 1 && (
                              <div className="text-[10px] font-semibold text-amber-300">
                                {inv.payments.length} payments applied
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={() => setPaymentHistoryInvoice(inv)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold bg-[#041917] hover:bg-[#0c3830] border border-[#164e48] text-[#cfe5e2] transition cursor-pointer"
                            >
                              <CreditCard size={11} />
                              Payment Breakdown ({inv.payments.length})
                            </button>
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 align-top text-right">
                        <button
                          type="button"
                          onClick={() => void handleViewInvoice(inv)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#041917] hover:bg-[#0c3830] border border-[#164e48] text-xs font-semibold text-white transition cursor-pointer"
                        >
                          <Eye size={13} />
                          View Invoice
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

      {/* Row 5: How He Paid (All Receipts) + Returns & Ledger Adjustments */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* All Payments & Receipts */}
        <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl overflow-hidden">
          <div className="px-4 py-3 bg-[#041917] border-b border-[#164e48] flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#38d4c5] flex items-center gap-1.5">
              <Receipt size={14} /> Payment & Receipt Log ({detail.receipts.length})
            </span>
          </div>
          <div className="max-h-72 overflow-y-auto divide-y divide-[#0c3830]/60">
            {detail.receipts.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#7aa5a0]">
                No standalone payment receipts recorded yet.
              </div>
            ) : (
              detail.receipts.map((rec) => (
                <div
                  key={rec.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#0c2e2a]/35 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-[#38d4c5]">
                        {rec.receipt_number}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[#0c2e2a] border border-[#164e48] text-[10px] font-bold uppercase text-white">
                        {rec.payment_method.replace('_', ' ')}
                      </span>
                      <span className="text-[#7aa5a0]">{fmtDate(rec.receipt_date)}</span>
                    </div>
                    {rec.card_reference && (
                      <div className="font-mono text-[11px] text-[#cfe5e2]">
                        Ref / Cheque: {rec.card_reference}
                      </div>
                    )}
                    {rec.allocations && rec.allocations.length > 0 ? (
                      <div className="text-[11px] text-[#8fa89e]">
                        Applied to:{' '}
                        {rec.allocations
                          .map((a) => a.invoice?.invoice_number || a.invoice_id)
                          .join(', ')}
                      </div>
                    ) : (
                      <div className="text-[11px] text-amber-300">On-Account / General Settlement</div>
                    )}
                    {rec.notes && <div className="text-[11px] text-[#7aa5a0]">{rec.notes}</div>}
                  </div>
                  <div className="text-right shrink-0 space-y-1">
                    <div className="font-mono font-extrabold text-emerald-300">
                      {fmtLkr(rec.amount)}
                    </div>
                    {onInspectReceipt && (
                      <button
                        type="button"
                        onClick={() => onInspectReceipt(rec)}
                        className="px-2 py-0.5 rounded bg-[#041917] border border-[#164e48] text-[10px] font-semibold text-[#cfe5e2] hover:text-white cursor-pointer"
                      >
                        Voucher
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Returns & Adjustments */}
        <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl overflow-hidden">
          <div className="px-4 py-3 bg-[#041917] border-b border-[#164e48] flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
              <AlertTriangle size={14} /> Returns & Ledger Activity ({detail.adjustments.length})
            </span>
          </div>
          <div className="max-h-72 overflow-y-auto divide-y divide-[#0c3830]/60">
            {detail.adjustments.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#7aa5a0]">
                No returns, credit notes, or dishonoured cheque events recorded.
              </div>
            ) : (
              detail.adjustments.map((adj) => (
                <div
                  key={adj.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#0c2e2a]/35 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-white">{adj.type}</span>
                      <span className="font-mono text-[#38d4c5]">{adj.reference}</span>
                      <span className="text-[#7aa5a0]">{fmtDate(adj.date)}</span>
                    </div>
                    <div className="text-[11px] text-[#8fa89e]">{adj.notes}</div>
                  </div>
                  <div
                    className={`font-mono font-extrabold shrink-0 ${
                      adj.direction === 'debit' ? 'text-rose-400' : 'text-emerald-300'
                    }`}
                  >
                    {adj.direction === 'debit' ? '+' : '−'}
                    {fmtLkr(adj.amount)}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* MODAL: VIEW INVOICE ITEMS & PAYMENTS (What he bought & how he paid) */}
      {inspectingInvoice && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#061e1c] border border-[#164e48] rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl p-5 space-y-4 text-white">
            <div className="flex items-center justify-between border-b border-[#164e48] pb-3">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-[#38d4c5] font-bold">
                  Invoice Activity Breakdown
                </div>
                <h3 className="text-lg font-extrabold font-mono">
                  {inspectingInvoice.invoiceNumber}{' '}
                  <span className="text-xs font-normal text-[#a0c4c0]">
                    ({fmtDate(inspectingInvoice.invoiceDate)})
                  </span>
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectingInvoice(null)}
                className="p-1.5 rounded-lg bg-[#041917] text-[#7aa5a0] hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#041917] border border-[#164e48] rounded-xl p-3 text-xs">
              <div>
                <div className="text-[#7aa5a0]">Invoice Total</div>
                <div className="font-mono font-bold text-white">
                  {fmtLkr(inspectingInvoice.grandTotal)}
                </div>
              </div>
              <div>
                <div className="text-[#7aa5a0]">Returned</div>
                <div className="font-mono font-bold text-rose-400">
                  {inspectingInvoice.returnedAmount > 0
                    ? fmtLkr(inspectingInvoice.returnedAmount)
                    : '—'}
                </div>
              </div>
              <div>
                <div className="text-[#7aa5a0]">Paid</div>
                <div className="font-mono font-bold text-emerald-300">
                  {fmtLkr(inspectingInvoice.paidAmount)}
                </div>
              </div>
              <div>
                <div className="text-[#7aa5a0]">Outstanding</div>
                <div className="font-mono font-extrabold text-amber-300">
                  {fmtLkr(inspectingInvoice.balanceAmount)}
                </div>
              </div>
            </div>

            {/* Line Items Purchased */}
            <div className="space-y-1.5">
              <div className="text-xs font-bold uppercase tracking-wider text-[#a0c4c0] flex items-center gap-1.5">
                <Package size={13} className="text-[#38d4c5]" /> Items Purchased
              </div>
              <div className="border border-[#164e48] rounded-xl overflow-hidden bg-[#041917]">
                {loadingInvoiceItems ? (
                  <div className="p-4 text-center text-xs text-[#7aa5a0]">
                    Loading line items...
                  </div>
                ) : invoiceItems.length === 0 ? (
                  <div className="p-4 text-center text-xs text-[#7aa5a0]">
                    Line item details are not stored separately for this opening/legacy invoice.
                  </div>
                ) : (
                  <table className="w-full text-xs text-left">
                    <thead className="bg-[#06221f] text-[#8fa89e] border-b border-[#164e48]">
                      <tr>
                        <th className="py-2 px-3">Item / SKU</th>
                        <th className="py-2 px-2 text-right">Qty</th>
                        <th className="py-2 px-2 text-right">Price</th>
                        <th className="py-2 px-3 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#164e48]/40">
                      {invoiceItems.map((it) => (
                        <tr key={it.id}>
                          <td className="py-2 px-3">
                            <div className="font-semibold text-white">{it.product_name}</div>
                            <div className="text-[10px] text-[#7aa5a0]">
                              {it.sku} {it.variant_name ? `• ${it.variant_name}` : ''}
                            </div>
                          </td>
                          <td className="py-2 px-2 text-right font-mono">{it.quantity}</td>
                          <td className="py-2 px-2 text-right font-mono text-[#a0c4c0]">
                            {fmtLkr(it.unit_price)}
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-white">
                            {fmtLkr(it.line_total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>

            {/* Payments Applied to this Invoice */}
            <div className="space-y-1.5">
              <div className="text-xs font-bold uppercase tracking-wider text-[#a0c4c0] flex items-center gap-1.5">
                <CheckCircle2 size={13} className="text-emerald-400" /> Payments Applied
              </div>
              <div className="border border-[#164e48] rounded-xl overflow-hidden bg-[#041917] divide-y divide-[#164e48]/40">
                {inspectingInvoice.payments.length === 0 ? (
                  <div className="p-4 text-center text-xs text-[#7aa5a0]">
                    No payments applied to this invoice yet.
                  </div>
                ) : (
                  inspectingInvoice.payments.map((p) => (
                    <div key={p.id} className="px-3.5 py-2.5 flex items-center justify-between text-xs">
                      <div>
                        <div className="font-bold text-white">
                          {p.method.replace('_', ' ').toUpperCase()} • {p.receiptNumber}
                        </div>
                        <div className="text-[11px] text-[#a0c4c0] font-mono">
                          {fmtDate(p.paidAt)}
                          {p.reference ? ` • ${p.reference}` : ''}
                          {p.bankName ? ` • ${p.bankName}` : ''}
                        </div>
                        {p.notes && <div className="text-[11px] text-[#7aa5a0]">{p.notes}</div>}
                      </div>
                      <div className="font-mono font-extrabold text-emerald-300">
                        {fmtLkr(p.amount)}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: PER-INVOICE PAYMENT BREAKDOWN */}
      {paymentHistoryInvoice && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#061e1c] border border-[#164e48] rounded-xl w-full max-w-lg shadow-2xl p-5 space-y-4 text-white">
            <div className="flex items-center justify-between border-b border-[#164e48] pb-3">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-[#38d4c5] font-bold">
                  Invoice Payments
                </div>
                <h3 className="text-base font-extrabold font-mono">
                  {paymentHistoryInvoice.invoiceNumber}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPaymentHistoryInvoice(null)}
                className="p-1.5 rounded-lg bg-[#041917] text-[#7aa5a0] hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="divide-y divide-[#164e48]/50 border border-[#164e48] rounded-xl bg-[#041917]">
              {paymentHistoryInvoice.payments.map((p) => (
                <div key={p.id} className="p-3 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-bold text-white">
                      {p.method.replace('_', ' ').toUpperCase()} • {p.receiptNumber}
                    </div>
                    <div className="text-[11px] text-[#a0c4c0] font-mono">
                      {fmtDate(p.paidAt)}
                      {p.reference ? ` • ${p.reference}` : ''}
                      {p.bankName ? ` • ${p.bankName}` : ''}
                    </div>
                    {p.notes && <div className="text-[11px] text-[#7aa5a0]">{p.notes}</div>}
                  </div>
                  <div className="font-mono font-extrabold text-emerald-300">
                    {fmtLkr(p.amount)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
