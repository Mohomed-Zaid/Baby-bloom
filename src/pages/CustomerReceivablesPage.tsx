import { useState, useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  DollarSign,
  Plus,
  RefreshCw,
  Search,
  CheckCircle2,
  AlertTriangle,
  Receipt,
  X,
  Building2,
  Phone,
  Printer,
  Clock,
  Eye,
  Check,
  Users,
  FileSpreadsheet,
  CreditCard,
  Landmark,
  Wallet,
  BookOpenCheck,
  Coins,
  Download,
  AlertCircle,
  FileText,
  Layers,
} from 'lucide-react'
import {
  fetchCustomerReceivablesSummary,
  fetchUnpaidCustomerInvoices,
  createAndPostCustomerReceipt,
  fetchBankAccountsLookup,
  fetchCustomerReceipts,
} from '../services/financeService'
import { createCheque, fetchCheques } from '../services/bankingService'
import { fetchBranchesLookup } from '../services/orderService'
import { ChequeLinesSection, type ChequeLineItem } from '../components/finance/ChequeLinesSection'
import {
  findDuplicateChequeNumbers,
  isChequeLineValid,
  validateChequeLines,
} from '../lib/sriLankaBanks'
import { formatLkr } from '../lib/currency'
import { colomboNow, formatBusinessDate } from '../lib/dates'
import { getErrorMessage } from '../lib/errors'
import { useBranchStore } from '../stores/branchStore'
import { useAuthStore } from '../stores/authStore'
import { permissions } from '../config/permissions'
import { logSystemAction } from '../services/auditService'
import type { CustomerReceipt } from '../types/finance'

// Convert numbers to Sri Lankan English words for official receipt voucher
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

export function CustomerReceivablesPage() {
  const queryClient = useQueryClient()
  const [searchParams] = useSearchParams()
  const activeBranchId = useBranchStore((s) => s.branchId)
  const userPermissions = useAuthStore((s) => s.user?.permissions)

  const canReceivePayment = userPermissions?.includes(permissions.receivablesReceive) ?? true

  // URL query sync
  const initialCustomer = searchParams.get('customer') || searchParams.get('id') || ''

  const [activeTab, setActiveTab] = useState<'receivables' | 'receipts'>('receivables')
  const [search, setSearch] = useState('')
  const [receivablesFilter, setReceivablesFilter] = useState<'all' | 'overdue' | 'high' | 'limit_exceeded'>('all')

  // Receipts search & filter
  const [receiptSearch, setReceiptSearch] = useState('')
  const [receiptMethodFilter, setReceiptMethodFilter] = useState<string>('all')

  // Payment Receipt Modal State
  const [isReceiptModalOpen, setIsReceiptModalOpen] = useState(false)
  const [selectedCustomerId, setSelectedCustomerId] = useState(initialCustomer)
  const [branchId, setBranchId] = useState(activeBranchId || '')
  const [paymentDate, setPaymentDate] = useState(() => colomboNow().format('YYYY-MM-DD'))
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'cheque' | 'bank' | 'other'>('cash')
  const [otherSubMethod, setOtherSubMethod] = useState<'other' | 'card'>('other')
  const [receiptAmount, setReceiptAmount] = useState<number>(0)
  const [bankAccountId, setBankAccountId] = useState('')
  const [cardReference, setCardReference] = useState('')
  const [chequeLines, setChequeLines] = useState<ChequeLineItem[]>([])
  const [receiptNotes, setReceiptNotes] = useState('')
  const [isPostingCheques, setIsPostingCheques] = useState(false)

  // Allocation mapping: invoice_id -> allocated_amount
  const [allocations, setAllocations] = useState<Record<string, number>>({})

  // Printable Receipt Modal State
  const [printedReceipt, setPrintedReceipt] = useState<CustomerReceipt | null>(null)

  // Toast notification
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null)
  const showToast = (text: string, type: 'success' | 'error' | 'info' = 'success') => {
    setToastMessage({ text, type })
    setTimeout(() => setToastMessage(null), 3500)
  }

  // Lookups
  const { data: branches } = useQuery({
    queryKey: ['lookup', 'branches'],
    queryFn: fetchBranchesLookup,
  })

  const { data: bankAccounts } = useQuery({
    queryKey: ['lookup', 'bank-accounts'],
    queryFn: fetchBankAccountsLookup,
  })

  // Customer Receivables Summary
  const {
    data: receivables,
    isLoading: loadingReceivables,
    refetch,
    isRefetching,
  } = useQuery({
    queryKey: ['customer-receivables'],
    queryFn: fetchCustomerReceivablesSummary,
    staleTime: 0,
    refetchOnMount: 'always',
  })

  // Recent Receipts
  const { data: receipts, isLoading: loadingReceipts } = useQuery({
    queryKey: ['customer-receipts'],
    queryFn: () => fetchCustomerReceipts(50),
    enabled: activeTab === 'receipts',
    staleTime: 0,
    refetchOnMount: 'always',
  })

  // Unpaid Invoices for Selected Customer
  const { data: unpaidInvoices, isLoading: loadingInvoices } = useQuery({
    queryKey: ['unpaid-invoices', selectedCustomerId],
    queryFn: () => (selectedCustomerId ? fetchUnpaidCustomerInvoices(selectedCustomerId) : []),
    enabled: !!selectedCustomerId && isReceiptModalOpen,
    staleTime: 0,
    refetchOnMount: 'always',
  })

  // Inbound Cheques lookup (duplicate cheque prevention matching Shayan Kids Care)
  const { data: inboundCheques } = useQuery({
    queryKey: ['inbound-cheques-lookup'],
    queryFn: () => fetchCheques({ direction: 'inbound' }),
    enabled: isReceiptModalOpen,
  })

  const usedChequeNumbers = useMemo(() => {
    const used = new Set<string>()
    for (const chq of inboundCheques || []) {
      if (chq.cheque_number && chq.status !== 'cancelled') {
        used.add(String(chq.cheque_number).trim())
      }
    }
    for (const rec of receipts || []) {
      if (rec.payment_method === 'cheque' && rec.status !== 'reversed' && rec.card_reference) {
        used.add(String(rec.card_reference).trim())
      }
    }
    return used
  }, [inboundCheques, receipts])

  const isAllChequesValid = useMemo(() => {
    if (chequeLines.length === 0) return false
    const dupes = findDuplicateChequeNumbers(chequeLines.map((c) => c.chequeNumber))
    if (dupes.size > 0) return false
    return chequeLines.every((c) => isChequeLineValid(c, usedChequeNumbers))
  }, [chequeLines, usedChequeNumbers])

  // Selected customer object in modal
  const selectedCustomerObj = useMemo(() => {
    return receivables?.find((c) => c.customer_id === selectedCustomerId) || null
  }, [receivables, selectedCustomerId])

  // Auto-allocate helper: fills invoices sequentially from oldest to newest
  const handleAutoAllocate = (amount: number) => {
    if (!unpaidInvoices || unpaidInvoices.length === 0) return
    let remaining = amount
    const newAlloc: Record<string, number> = {}

    for (const inv of unpaidInvoices) {
      if (remaining <= 0) break
      const alloc = Math.min(remaining, inv.balance_amount)
      newAlloc[inv.id] = alloc
      remaining -= alloc
    }
    setAllocations(newAlloc)
  }

  // Mutation to post customer receipt
  const receiptMutation = useMutation({
    mutationFn: (payload: {
      receipt: Parameters<typeof createAndPostCustomerReceipt>[0]
      allocations: Parameters<typeof createAndPostCustomerReceipt>[1]
    }) => createAndPostCustomerReceipt(payload.receipt, payload.allocations),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['customer-receivables'] })
      queryClient.invalidateQueries({ queryKey: ['customer-receipts'] })
      queryClient.invalidateQueries({ queryKey: ['unpaid-invoices'] })
      queryClient.invalidateQueries({ queryKey: ['customer-balances-list'] })
      queryClient.invalidateQueries({ queryKey: ['customer-statement-ledger'] })
      queryClient.invalidateQueries({ queryKey: ['general-ledger-report'] })
      queryClient.invalidateQueries({ queryKey: ['gl-summary-by-account'] })
      queryClient.invalidateQueries({ queryKey: ['chart-of-accounts'] })
      queryClient.invalidateQueries({ queryKey: ['coa-accounts'] })
      queryClient.invalidateQueries({ queryKey: ['report-trial-balance'] })
      queryClient.invalidateQueries({ queryKey: ['cash-bank-ledger'] })
      queryClient.invalidateQueries({ queryKey: ['day-book-balance-report'] })
      queryClient.invalidateQueries({ queryKey: ['inbound-cheques-lookup'] })
      queryClient.invalidateQueries({ queryKey: ['cheques'] })
      queryClient.invalidateQueries({ queryKey: ['audit-trail'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] })
      void logSystemAction({
        branchId: branchId || activeBranchId,
        eventType: 'other',
        severity: 'info',
        targetTable: 'customer_receipts',
        targetId: (res as { receipt_id?: string })?.receipt_id || undefined,
        action: 'customer_receipt_posted',
        title: `Customer Receipt #${res.receipt_number} Posted`,
        details: {
          receipt_number: res.receipt_number,
          customer_id: selectedCustomerId,
          amount: receiptAmount,
          payment_method: paymentMethod,
          cheque_numbers: chequeLines.map((c) => c.chequeNumber).filter(Boolean),
          card_reference: cardReference || undefined,
        },
      })
      setIsReceiptModalOpen(false)
      setSelectedCustomerId('')
      setReceiptAmount(0)
      setAllocations({})
      showToast(`Payment Receipt #${res.receipt_number} posted and ledger updated successfully!`, 'success')
    },
    onError: (err: Error) => showToast(getErrorMessage(err), 'error'),
  })

  const handleOpenReceivePayment = (customerId?: string) => {
    const custId = customerId || ''
    const today = colomboNow().format('YYYY-MM-DD')
    setSelectedCustomerId(custId)
    setBranchId(activeBranchId || (branches?.[0]?.id ?? ''))
    setAllocations({})
    setReceiptNotes('')
    setCardReference('')
    setPaymentDate(today)
    setPaymentMethod('cash')
    setOtherSubMethod('other')

    const cust = custId && receivables ? receivables.find((c) => c.customer_id === custId) : undefined
    const out = cust ? Math.max(0, Number(cust.total_outstanding)) : 0
    setReceiptAmount(out)
    setChequeLines([
      {
        id: `chq-cr-${Date.now()}`,
        chequeDate: today,
        chequeNumber: '',
        amount: out,
        bankCode: '',
        bankName: '',
      },
    ])

    setIsReceiptModalOpen(true)
  }

  const handleChequeLinesChange = (nextLines: ChequeLineItem[]) => {
    setChequeLines(nextLines)
    const chequeTotal = nextLines.reduce((s, c) => s + Number(c.amount || 0), 0)
    setReceiptAmount(Number(chequeTotal.toFixed(2)))
    handleAutoAllocate(chequeTotal)
  }

  // Metrics
  const totalReceivables = useMemo(
    () => receivables?.reduce((acc, c) => acc + Number(c.total_outstanding || 0), 0) ?? 0,
    [receivables]
  )
  const totalOverdue = useMemo(
    () => receivables?.reduce((acc, c) => acc + Number(c.overdue_amount || 0), 0) ?? 0,
    [receivables]
  )
  const totalCustomersWithBalance = receivables?.length ?? 0
  const totalCreditLimit = useMemo(
    () => receivables?.reduce((acc, c) => acc + Number(c.credit_limit || 0), 0) ?? 0,
    [receivables]
  )
  const totalReceiptsAmount = useMemo(
    () => receipts?.reduce((acc, r) => acc + Number(r.amount || 0), 0) ?? 0,
    [receipts]
  )

  // Filtered Receivables
  const filteredReceivables = useMemo(() => {
    if (!receivables) return []
    return receivables.filter((c) => {
      // Search
      if (search.trim()) {
        const q = search.toLowerCase()
        const matchesName = c.customer_name.toLowerCase().includes(q)
        const matchesCode = c.customer_code.toLowerCase().includes(q)
        const matchesPhone = c.phone && c.phone.includes(q)
        if (!matchesName && !matchesCode && !matchesPhone) return false
      }

      // Filter tag
      if (receivablesFilter === 'overdue' && Number(c.overdue_amount || 0) <= 0) return false
      if (receivablesFilter === 'high' && Number(c.total_outstanding || 0) < 50000) return false
      if (
        receivablesFilter === 'limit_exceeded' &&
        (Number(c.credit_limit || 0) <= 0 || Number(c.total_outstanding || 0) <= Number(c.credit_limit || 0))
      )
        return false

      return true
    })
  }, [receivables, search, receivablesFilter])

  // Filtered Receipts
  const filteredReceipts = useMemo(() => {
    if (!receipts) return []
    return receipts.filter((r) => {
      if (receiptMethodFilter !== 'all' && r.payment_method !== receiptMethodFilter) return false
      if (receiptSearch.trim()) {
        const q = receiptSearch.toLowerCase()
        const matchNo = r.receipt_number.toLowerCase().includes(q)
        const matchCust = r.customer?.name.toLowerCase().includes(q) || r.customer?.customer_code.toLowerCase().includes(q)
        const matchRef = r.card_reference?.toLowerCase().includes(q) || r.notes?.toLowerCase().includes(q)
        if (!matchNo && !matchCust && !matchRef) return false
      }
      return true
    })
  }, [receipts, receiptMethodFilter, receiptSearch])

  const allocatedTotal = useMemo(
    () => Object.values(allocations).reduce((acc, v) => acc + (Number(v) || 0), 0),
    [allocations]
  )
  const unallocatedAmount = Math.max(0, receiptAmount - allocatedTotal)

  // Export to CSV handlers
  const handleExportReceivablesCsv = () => {
    if (!filteredReceivables || filteredReceivables.length === 0) {
      showToast('No customer receivables to export', 'error')
      return
    }
    const headers = ['Customer Name', 'Customer Code', 'Phone', 'Email', 'Credit Limit', 'Total Outstanding', 'Overdue Amount', 'Last Transaction']
    const rows = filteredReceivables.map((c) => [
      `"${c.customer_name.replace(/"/g, '""')}"`,
      `"${c.customer_code}"`,
      `"${c.phone || ''}"`,
      `"${c.email || ''}"`,
      c.credit_limit || 0,
      c.total_outstanding || 0,
      c.overdue_amount || 0,
      c.last_transaction_date || '',
    ])
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `Customer_Receivables_${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
    showToast('Customer receivables exported to CSV')
  }

  const handleExportReceiptsCsv = () => {
    if (!filteredReceipts || filteredReceipts.length === 0) {
      showToast('No payment receipts to export', 'error')
      return
    }
    const headers = ['Receipt #', 'Date', 'Customer Name', 'Customer Code', 'Tender Method', 'Amount (LKR)', 'Status', 'Allocations / Ref']
    const rows = filteredReceipts.map((r) => [
      `"${r.receipt_number}"`,
      r.receipt_date,
      `"${(r.customer?.name || '').replace(/"/g, '""')}"`,
      `"${r.customer?.customer_code || ''}"`,
      r.payment_method,
      r.amount || 0,
      r.status,
      `"${(r.card_reference || r.notes || '').replace(/"/g, '""')}"`,
    ])
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `Customer_Receipts_${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
    showToast('Payment receipts exported to CSV')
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
            to="/finance/receivables"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all bg-[#0d332e] text-[#38d4c5] border border-[#1b5e56] shadow-sm"
          >
            <DollarSign className="w-3.5 h-3.5 text-[#38d4c5]" />
            Receivables &amp; Receipts
          </Link>

          <Link
            to="/customers/balances"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <Users className="w-3.5 h-3.5 text-[#34d399]" />
            Customer Balances
          </Link>

          <Link
            to="/customers/statement"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#38bdf8]" />
            Customer Statement
          </Link>

          <Link
            to="/banking/cheques"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <CreditCard className="w-3.5 h-3.5 text-[#fbbf24]" />
            Cheques &amp; Bank Cards
          </Link>

          <Link
            to="/finance/bank-book"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <Building2 className="w-3.5 h-3.5 text-[#38bdf8]" />
            Bank Book (GL)
          </Link>

          <Link
            to="/finance/cash-book"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <Wallet className="w-3.5 h-3.5 text-[#5ec99a]" />
            Cash Book (GL)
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
            to="/finance/petty-cash"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <Coins className="w-3.5 h-3.5 text-[#a78bfa]" />
            Petty Cash &amp; Imprest
          </Link>

          <Link
            to="/suppliers/balances"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <Building2 className="w-3.5 h-3.5 text-[#fbbf24]" />
            Supplier Payables (AP)
          </Link>
        </div>

        {/* Right side quick balance pill */}
        <div className="flex items-center gap-2 text-[11px] font-mono">
          <span className="px-2.5 py-1 rounded-xl bg-[#082824] border border-[#164e48] text-amber-300 font-bold">
            Net Receivable: {formatLkr(totalReceivables)}
          </span>
          <span className="px-2.5 py-1 rounded-xl bg-[#1e0a0f] border border-[#5e1624] text-[#fb7185] font-bold">
            Overdue: {formatLkr(totalOverdue)}
          </span>
        </div>
      </div>

      {/* ── PAGE HEADER ────────────────────────────────────────────────────── */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 border-b border-[#164e48] pb-6 no-print">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-[#0a2f2b] border border-[#164e48] rounded-xl text-[#38d4c5] shadow-inner">
            <DollarSign className="w-8 h-8" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-white">
                Customer Receivables &amp; Payment Receipts
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#113e3a] text-[#38d4c5] border border-[#164e48]">
                Accounts Receivable Subledger
              </span>
            </div>
            <p className="text-sm text-[#7aa5a0] mt-0.5">
              Dynamic debtor tracking, multi-tender payment receipts, automatic open invoice settlements, and official payment vouchers
            </p>
          </div>
        </div>

        {/* Global Actions */}
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              refetch()
              queryClient.invalidateQueries({ queryKey: ['customer-receipts'] })
              showToast('Receivables & Receipts data refreshed', 'info')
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
            onClick={activeTab === 'receivables' ? handleExportReceivablesCsv : handleExportReceiptsCsv}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-[#0c2e2a] hover:bg-[#12423c] border border-[#164e48] text-[#a0c4c0] hover:text-[#38d4c5] transition-all cursor-pointer"
            title="Export to CSV"
          >
            <Download className="w-3.5 h-3.5 text-[#38d4c5]" />
            {activeTab === 'receivables' ? 'Export Debtors CSV' : 'Export Receipts CSV'}
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-[#0c2e2a] hover:bg-[#12423c] border border-[#164e48] text-[#a0c4c0] hover:text-white transition-all cursor-pointer"
            title="Print Document"
          >
            <Printer className="w-3.5 h-3.5 text-[#38d4c5]" />
            {activeTab === 'receivables' ? 'Print Debtors Schedule' : 'Print Receipts Log'}
          </button>

          {canReceivePayment && (
            <button
              type="button"
              onClick={() => handleOpenReceivePayment()}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#00b4d8] hover:bg-[#0096c7] text-[#031413] rounded-xl text-xs font-bold shadow-lg shadow-[#00b4d8]/20 transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Receive Customer Payment
            </button>
          )}
        </div>
      </div>

      {/* ── 5 EXECUTIVE KPI METRIC CARDS ─────────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 no-print">
        {/* 1. Net Receivables */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">Net Receivables</span>
            <div className="p-2 rounded-xl bg-[#021110] border border-[#164e48] text-[#38d4c5]">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-amber-300 font-mono tracking-tight">
              {loadingReceivables ? '...' : formatLkr(totalReceivables)}
            </div>
            <div className="text-[11px] text-[#8fa89e] mt-1">
              Live customer sales ledger balance
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-[#38d4c5]/5 rounded-full blur-xl pointer-events-none" />
        </div>

        {/* 2. Overdue Exposure */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#fb7185] uppercase tracking-wider">Overdue Balance</span>
            <div className="p-2 rounded-xl bg-[#1e0a0f] border border-[#5e1624] text-[#fb7185]">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-[#fb7185] font-mono tracking-tight">
              {loadingReceivables ? '...' : formatLkr(totalOverdue)}
            </div>
            <div className="text-[11px] text-[#fb7185]/80 mt-1 flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5" />
              Past agreed credit terms
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-[#fb7185]/5 rounded-full blur-xl pointer-events-none" />
        </div>

        {/* 3. Active Debtors */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">Active Debtors</span>
            <div className="p-2 rounded-xl bg-[#021110] border border-[#164e48] text-[#34d399]">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-white font-mono tracking-tight">
              {loadingReceivables ? '...' : totalCustomersWithBalance}
            </div>
            <div className="text-[11px] text-[#8fa89e] mt-1">
              Accounts with open debit balance
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-[#34d399]/5 rounded-full blur-xl pointer-events-none" />
        </div>

        {/* 4. Total Credit Limit Extended */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">Credit Ceiling</span>
            <div className="p-2 rounded-xl bg-[#021110] border border-[#164e48] text-[#38bdf8]">
              <Layers className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-[#38bdf8] font-mono tracking-tight">
              {loadingReceivables ? '...' : formatLkr(totalCreditLimit)}
            </div>
            <div className="text-[11px] text-[#8fa89e] mt-1">
              Authorized customer credit limits
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-[#38bdf8]/5 rounded-full blur-xl pointer-events-none" />
        </div>

        {/* 5. Recent Receipts Collected */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">Receipts (LKR)</span>
            <div className="p-2 rounded-xl bg-[#021110] border border-[#164e48] text-[#38d4c5]">
              <Receipt className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-[#38d4c5] font-mono tracking-tight">
              {loadingReceipts && activeTab === 'receipts' ? '...' : formatLkr(totalReceiptsAmount)}
            </div>
            <div className="text-[11px] text-[#8fa89e] mt-1">
              Disbursed payment receipts log
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-[#38d4c5]/5 rounded-full blur-xl pointer-events-none" />
        </div>
      </div>

      {/* ── TABS NAVIGATION ──────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#164e48] pb-3 no-print">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('receivables')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'receivables'
                ? 'bg-[#10b981] text-[#021110] shadow-sm'
                : 'text-[#8fa89e] hover:text-white hover:bg-[#0c2e2a]'
            }`}
          >
            <DollarSign className="w-4 h-4" />
            Customer Outstanding Balances
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono ${
              activeTab === 'receivables' ? 'bg-[#021110] text-[#10b981]' : 'bg-[#061e1c] text-[#8fa89e]'
            }`}>
              {receivables?.length || 0}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('receipts')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'receipts'
                ? 'bg-[#10b981] text-[#021110] shadow-sm'
                : 'text-[#8fa89e] hover:text-white hover:bg-[#0c2e2a]'
            }`}
          >
            <Receipt className="w-4 h-4" />
            Payment Receipts Log &amp; Vouchers
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono ${
              activeTab === 'receipts' ? 'bg-[#021110] text-[#10b981]' : 'bg-[#061e1c] text-[#8fa89e]'
            }`}>
              {receipts?.length || 0}
            </span>
          </button>
        </div>
      </div>

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* TAB 1: CUSTOMER RECEIVABLES LEDGER                                 */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {activeTab === 'receivables' && (
        <div className="space-y-4">
          {/* Filter Toolbar */}
          <div className="bg-[#031413]/85 backdrop-blur-md border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col md:flex-row items-center justify-between gap-4 no-print">
            <div className="flex items-center gap-3 w-full md:w-auto flex-1">
              <div className="relative w-full md:max-w-md">
                <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#7aa5a0]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search customer name, code, or phone..."
                  className="w-full pl-10 pr-4 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-xs text-white placeholder-[#7aa5a0]/50 focus:outline-none focus:border-[#38d4c5]"
                />
                {search && (
                  <button
                    onClick={() => setSearch('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#7aa5a0] hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0">
                <button
                  type="button"
                  onClick={() => setReceivablesFilter('all')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                    receivablesFilter === 'all'
                      ? 'bg-[#0d332e] text-[#38d4c5] border border-[#1b5e56]'
                      : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
                  }`}
                >
                  All Debtors ({receivables?.length || 0})
                </button>
                <button
                  type="button"
                  onClick={() => setReceivablesFilter('overdue')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                    receivablesFilter === 'overdue'
                      ? 'bg-[#1e0a0f] text-[#fb7185] border border-[#5e1624]'
                      : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
                  }`}
                >
                  Overdue Only
                </button>
                <button
                  type="button"
                  onClick={() => setReceivablesFilter('high')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                    receivablesFilter === 'high'
                      ? 'bg-[#2a240c] text-amber-300 border border-[#ca8a04]/40'
                      : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
                  }`}
                >
                  High Due (&gt; 50k)
                </button>
                <button
                  type="button"
                  onClick={() => setReceivablesFilter('limit_exceeded')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                    receivablesFilter === 'limit_exceeded'
                      ? 'bg-[#25103a] text-purple-300 border border-purple-500/40'
                      : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
                  }`}
                >
                  Over Credit Limit
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2 self-end md:self-auto">
              <span className="text-xs text-[#7aa5a0]">
                Showing <strong>{filteredReceivables.length}</strong> of{' '}
                <strong>{receivables?.length || 0}</strong> debtors
              </span>
            </div>
          </div>

          {/* Receivables Table */}
          <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl shadow-xl overflow-hidden backdrop-blur-md">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#031413] border-b border-[#164e48] text-[#8fa89e] uppercase tracking-wider font-semibold">
                    <th className="py-3.5 px-4">Customer</th>
                    <th className="py-3.5 px-4">Contact</th>
                    <th className="py-3.5 px-4 text-center">Credit Limit &amp; Utilization</th>
                    <th className="py-3.5 px-4 text-right">Total Outstanding</th>
                    <th className="py-3.5 px-4 text-right">Overdue Balance</th>
                    <th className="py-3.5 px-4 text-center">Last Transaction</th>
                    <th className="py-3.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#164e48]/30">
                  {loadingReceivables ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-[#7aa5a0]">
                        <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-[#38d4c5]" />
                        Loading customer subledger balances...
                      </td>
                    </tr>
                  ) : filteredReceivables.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-16 text-center">
                        <CheckCircle2 className="w-10 h-10 text-emerald-400/40 mx-auto mb-2" />
                        <p className="text-base font-semibold text-white">All customer receivables cleared!</p>
                        <p className="text-xs text-[#7aa5a0] mt-1">
                          No customers currently match the active filter or have unpaid accounts.
                        </p>
                      </td>
                    </tr>
                  ) : (
                    filteredReceivables.map((c) => {
                      const outstanding = Number(c.total_outstanding || 0)
                      const overdue = Number(c.overdue_amount || 0)
                      const limit = Number(c.credit_limit || 0)
                      const utilization = limit > 0 ? Math.min(100, Math.round((outstanding / limit) * 100)) : 0
                      const isOverLimit = limit > 0 && outstanding > limit

                      return (
                        <tr key={c.customer_id} className="hover:bg-[#0a2e2a]/50 transition-colors group">
                          {/* Customer */}
                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-white group-hover:text-[#38d4c5] transition">
                              {c.customer_name}
                            </div>
                            <div className="text-[11px] text-[#38d4c5] font-mono mt-0.5">
                              {c.customer_code}
                            </div>
                          </td>

                          {/* Contact */}
                          <td className="py-3.5 px-4 text-xs text-[#a0c4c0]">
                            {c.phone ? (
                              <div className="flex items-center gap-1.5 text-slate-300">
                                <Phone className="w-3 h-3 text-[#38d4c5]" />
                                <span>{c.phone}</span>
                              </div>
                            ) : (
                              <span className="text-[#164e48]">—</span>
                            )}
                            {c.email && <div className="text-[11px] text-[#7aa5a0]">{c.email}</div>}
                          </td>

                          {/* Credit Limit & Utilization */}
                          <td className="py-3.5 px-4 text-center">
                            {limit > 0 ? (
                              <div className="max-w-[150px] mx-auto space-y-1">
                                <div className="flex justify-between text-[11px] font-mono">
                                  <span className="text-[#7aa5a0]">{formatLkr(limit)}</span>
                                  <span className={isOverLimit ? 'text-[#fb7185] font-bold' : 'text-[#a0c4c0]'}>
                                    {utilization}%
                                  </span>
                                </div>
                                <div className="h-1.5 w-full bg-[#031413] rounded-full overflow-hidden border border-[#164e48]">
                                  <div
                                    className={`h-full rounded-full transition-all ${
                                      isOverLimit
                                        ? 'bg-[#fb7185]'
                                        : utilization > 80
                                        ? 'bg-amber-400'
                                        : 'bg-emerald-400'
                                    }`}
                                    style={{ width: `${utilization}%` }}
                                  />
                                </div>
                              </div>
                            ) : (
                              <span className="text-xs text-[#164e48]">No Limit</span>
                            )}
                          </td>

                          {/* Total Outstanding */}
                          <td className="py-3.5 px-4 text-right font-mono font-bold text-amber-300 text-sm">
                            {formatLkr(outstanding)}
                          </td>

                          {/* Overdue Balance */}
                          <td className="py-3.5 px-4 text-right font-mono">
                            {overdue > 0 ? (
                              <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-[#1e0a0f] text-[#fb7185] border border-[#5e1624]">
                                {formatLkr(overdue)}
                              </span>
                            ) : (
                              <span className="text-[#7aa5a0] text-xs">Nil</span>
                            )}
                          </td>

                          {/* Last Transaction */}
                          <td className="py-3.5 px-4 text-center text-xs text-[#a0c4c0]">
                            {c.last_transaction_date ? formatBusinessDate(c.last_transaction_date) : '—'}
                          </td>

                          {/* Actions */}
                          <td className="py-3.5 px-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {canReceivePayment && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenReceivePayment(c.customer_id)}
                                  className="px-2.5 py-1 bg-[#10b981]/15 hover:bg-[#10b981]/25 border border-[#10b981]/30 text-[#34d399] rounded-lg text-xs font-semibold transition flex items-center gap-1 shadow-sm cursor-pointer"
                                  title="Receive Customer Payment"
                                >
                                  <Receipt className="w-3 h-3" />
                                  Receive
                                </button>
                              )}
                              <Link
                                to={`/customers/statement?customer=${c.customer_id}`}
                                className="px-2.5 py-1 bg-[#0c2e2a] hover:bg-[#12423c] border border-[#164e48] text-[#38d4c5] rounded-lg text-xs font-medium transition flex items-center gap-1"
                                title="View Statement of Account"
                              >
                                <Eye className="w-3 h-3" />
                                Statement
                              </Link>
                            </div>
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* TAB 2: PAYMENT RECEIPTS LOG & VOUCHERS                              */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {activeTab === 'receipts' && (
        <div className="space-y-4">
          {/* Filter Toolbar */}
          <div className="bg-[#031413]/85 backdrop-blur-md border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col md:flex-row items-center justify-between gap-4 no-print">
            <div className="flex items-center gap-3 w-full md:w-auto flex-1">
              <div className="relative w-full md:max-w-md">
                <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#7aa5a0]" />
                <input
                  type="text"
                  value={receiptSearch}
                  onChange={(e) => setReceiptSearch(e.target.value)}
                  placeholder="Search receipt #, customer, or reference..."
                  className="w-full pl-10 pr-4 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-xs text-white placeholder-[#7aa5a0]/50 focus:outline-none focus:border-[#38d4c5]"
                />
                {receiptSearch && (
                  <button
                    onClick={() => setReceiptSearch('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#7aa5a0] hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setReceiptMethodFilter('all')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                    receiptMethodFilter === 'all'
                      ? 'bg-[#0d332e] text-[#38d4c5] border border-[#1b5e56]'
                      : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
                  }`}
                >
                  All Tenders
                </button>
                <button
                  type="button"
                  onClick={() => setReceiptMethodFilter('cash')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                    receiptMethodFilter === 'cash'
                      ? 'bg-[#0d332e] text-[#34d399] border border-[#1b5e56]'
                      : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
                  }`}
                >
                  Cash
                </button>
                <button
                  type="button"
                  onClick={() => setReceiptMethodFilter('bank_transfer')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                    receiptMethodFilter === 'bank_transfer'
                      ? 'bg-[#042028] text-[#38bdf8] border border-[#0c4a6e]'
                      : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
                  }`}
                >
                  Bank
                </button>
                <button
                  type="button"
                  onClick={() => setReceiptMethodFilter('card')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                    receiptMethodFilter === 'card'
                      ? 'bg-[#08232c] text-[#38d4c5] border border-[#164e48]'
                      : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
                  }`}
                >
                  Card POS
                </button>
                <button
                  type="button"
                  onClick={() => setReceiptMethodFilter('cheque')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                    receiptMethodFilter === 'cheque'
                      ? 'bg-[#25103a] text-purple-300 border border-purple-500/40'
                      : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
                  }`}
                >
                  Cheque
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs text-[#7aa5a0]">
                Total Vouchers: <strong>{filteredReceipts.length}</strong>
              </span>
            </div>
          </div>

          {/* Receipts Table */}
          <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl shadow-xl overflow-hidden backdrop-blur-md">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#031413] border-b border-[#164e48] text-[#8fa89e] uppercase tracking-wider font-semibold">
                    <th className="py-3.5 px-4">Receipt #</th>
                    <th className="py-3.5 px-4">Date</th>
                    <th className="py-3.5 px-4">Customer</th>
                    <th className="py-3.5 px-4">Tender</th>
                    <th className="py-3.5 px-4 text-right">Amount (LKR)</th>
                    <th className="py-3.5 px-4 text-center">Status</th>
                    <th className="py-3.5 px-4">Invoice Allocations</th>
                    <th className="py-3.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#164e48]/30">
                  {loadingReceipts ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-[#7aa5a0]">
                        <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-[#38d4c5]" />
                        Loading recent payment receipts...
                      </td>
                    </tr>
                  ) : filteredReceipts.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-16 text-center">
                        <Receipt className="w-10 h-10 text-[#38d4c5]/40 mx-auto mb-2" />
                        <p className="text-base font-semibold text-white">No payment receipts found</p>
                        <p className="text-xs text-[#7aa5a0] mt-1">
                          Disbursed customer payment receipts will appear here with full invoice settlement audit trail.
                        </p>
                      </td>
                    </tr>
                  ) : (
                    filteredReceipts.map((r) => {
                      const tenderBadgeColor =
                        r.payment_method === 'cash'
                          ? 'bg-[#0d332e] text-[#34d399] border-[#1b5e56]'
                          : r.payment_method === 'bank_transfer'
                          ? 'bg-[#042028] text-[#38bdf8] border-[#0c4a6e]'
                          : r.payment_method === 'card'
                          ? 'bg-[#08232c] text-[#38d4c5] border-[#164e48]'
                          : 'bg-[#25103a] text-purple-300 border-purple-500/40'

                      return (
                        <tr key={r.id} className="hover:bg-[#0a2e2a]/50 transition-colors">
                          {/* Receipt # */}
                          <td className="py-3.5 px-4 font-mono font-bold text-[#38d4c5] text-xs">
                            {r.receipt_number}
                          </td>

                          {/* Date */}
                          <td className="py-3.5 px-4 font-mono text-xs text-[#a0c4c0]">
                            {formatBusinessDate(r.receipt_date)}
                          </td>

                          {/* Customer */}
                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-white">{r.customer?.name}</div>
                            <div className="text-[11px] text-[#38d4c5] font-mono">
                              {r.customer?.customer_code}
                            </div>
                          </td>

                          {/* Tender */}
                          <td className="py-3.5 px-4">
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-semibold uppercase border ${tenderBadgeColor}`}
                            >
                              {r.payment_method.replace(/_/g, ' ')}
                            </span>
                          </td>

                          {/* Amount */}
                          <td className="py-3.5 px-4 text-right font-mono font-bold text-emerald-400 text-sm">
                            {formatLkr(r.amount)}
                          </td>

                          {/* Status */}
                          <td className="py-3.5 px-4 text-center">
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                                r.status === 'posted'
                                  ? 'bg-[#0d332e] text-[#34d399] border-[#1b5e56]'
                                  : r.status === 'draft'
                                  ? 'bg-[#2a240c] text-amber-300 border-[#ca8a04]/40'
                                  : 'bg-[#1e0a0f] text-[#fb7185] border-[#5e1624]'
                              }`}
                            >
                              {r.status}
                            </span>
                          </td>

                          {/* Allocations */}
                          <td className="py-3.5 px-4 text-xs text-[#a0c4c0] max-w-xs">
                            {r.allocations && r.allocations.length > 0 ? (
                              <div>
                                <span className="font-semibold text-white">
                                  {r.allocations.length} invoice(s) settled
                                </span>
                                <div className="text-[11px] text-[#7aa5a0] font-mono truncate">
                                  {r.allocations
                                    .map((a) => a.invoice?.invoice_number)
                                    .filter(Boolean)
                                    .join(', ')}
                                </div>
                              </div>
                            ) : (
                              <span className="italic text-[#7aa5a0]">On-Account Credit</span>
                            )}
                          </td>

                          {/* Actions */}
                          <td className="py-3.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => setPrintedReceipt(r)}
                              className="px-2.5 py-1 bg-[#0c2e2a] hover:bg-[#12423c] border border-[#164e48] text-[#38d4c5] rounded-lg text-xs font-semibold transition inline-flex items-center gap-1 shadow-sm cursor-pointer"
                              title="Print Payment Receipt"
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
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* MODAL: RECEIVE CUSTOMER PAYMENT & INVOICE ALLOCATION                */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {isReceiptModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto no-print">
          <div className="bg-[#031413] border border-[#164e48] rounded-2xl max-w-2xl w-full p-6 shadow-2xl space-y-5 text-white my-8">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-[#164e48] pb-4">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-[#0a2f2b] border border-[#164e48] rounded-xl text-[#38d4c5]">
                  <Receipt className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold">Receive Customer Payment</h3>
                  <p className="text-xs text-[#7aa5a0]">
                    Post payment receipt, record cash drawer / bank entries, and settle open invoices
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsReceiptModalOpen(false)}
                className="p-1.5 rounded-lg text-[#7aa5a0] hover:text-white hover:bg-[#0c2e2a] transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Customer & Branch */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#8fa89e] mb-1">
                  Customer Account <span className="text-[#fb7185]">*</span>
                </label>
                <select
                  className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:outline-none focus:border-[#38d4c5]"
                  value={selectedCustomerId}
                  onChange={(e) => {
                    setSelectedCustomerId(e.target.value)
                    setAllocations({})
                    const cust = receivables?.find((c) => c.customer_id === e.target.value)
                    const nextOut = cust ? Math.max(0, Number(cust.total_outstanding)) : 0
                    setReceiptAmount(nextOut)
                    setChequeLines([
                      {
                        id: `chq-cr-${Date.now()}`,
                        chequeDate: paymentDate,
                        chequeNumber: '',
                        amount: nextOut,
                        bankCode: '',
                        bankName: '',
                      },
                    ])
                  }}
                >
                  <option value="">-- Choose Customer --</option>
                  {receivables?.map((c) => (
                    <option key={c.customer_id} value={c.customer_id}>
                      {c.customer_name} ({c.customer_code}) — Bal: {formatLkr(c.total_outstanding)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#8fa89e] mb-1">
                  Receiving Branch <span className="text-[#fb7185]">*</span>
                </label>
                <select
                  className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:outline-none focus:border-[#38d4c5]"
                  value={branchId || (branches?.[0]?.id ?? '')}
                  onChange={(e) => setBranchId(e.target.value)}
                >
                  {branches?.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Customer Live Balance Banner */}
            {selectedCustomerObj && (
              <div className="bg-[#061e1c] border border-[#164e48] rounded-xl p-3 flex items-center justify-between text-xs">
                <div>
                  <span className="text-[#7aa5a0]">Total Outstanding:</span>{' '}
                  <strong className="text-amber-300 font-mono text-sm ml-1">
                    {formatLkr(selectedCustomerObj.total_outstanding)}
                  </strong>
                </div>
                <div>
                  <span className="text-[#7aa5a0]">Overdue Balance:</span>{' '}
                  <strong className="text-[#fb7185] font-mono text-sm ml-1">
                    {formatLkr(selectedCustomerObj.overdue_amount)}
                  </strong>
                </div>
              </div>
            )}

            {/* Payment Date & Method (Matching Shayan Kids Care Receivables) */}
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#8fa89e] mb-1">
                  Payment Date <span className="text-[#fb7185]">*</span>
                </label>
                <input
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:outline-none focus:border-[#38d4c5]"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#8fa89e] mb-1.5">
                  Method <span className="text-[#fb7185]">*</span>
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {(
                    [
                      ['cash', 'CASH'],
                      ['cheque', 'CHEQUE'],
                      ['bank', 'BANK'],
                      ['other', 'OTHER'],
                    ] as const
                  ).map(([mKey, label]) => {
                    const isActive = paymentMethod === mKey
                    return (
                      <button
                        key={mKey}
                        type="button"
                        onClick={() => {
                          setPaymentMethod(mKey)
                          if (mKey === 'cheque') {
                            const targetAmt =
                              receiptAmount ||
                              Math.max(0, Number(selectedCustomerObj?.total_outstanding || 0))
                            if (chequeLines.length === 0) {
                              setChequeLines([
                                {
                                  id: `chq-cr-${Date.now()}`,
                                  chequeDate: paymentDate,
                                  chequeNumber: '',
                                  amount: targetAmt,
                                  bankCode: '',
                                  bankName: '',
                                },
                              ])
                            } else if (
                              chequeLines.length === 1 &&
                              chequeLines[0] &&
                              !chequeLines[0].chequeNumber &&
                              Number(chequeLines[0].amount || 0) <= 0 &&
                              targetAmt > 0
                            ) {
                              setChequeLines([{ ...chequeLines[0], amount: targetAmt }])
                            }
                          }
                        }}
                        className={`py-2 rounded-lg text-xs font-bold border transition cursor-pointer ${
                          isActive
                            ? 'bg-emerald-950/90 border-emerald-400 text-emerald-300 shadow-inner'
                            : 'bg-[#041917] border-[#164e48] text-[#a0c4c0] hover:text-white hover:bg-[#0c2e2a]'
                        }`}
                      >
                        {label}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>

            {/* OTHER Type Selector */}
            {paymentMethod === 'other' && (
              <div>
                <label className="block text-xs font-semibold text-[#8fa89e] mb-1">
                  Type
                </label>
                <select
                  className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:outline-none focus:border-[#38d4c5]"
                  value={otherSubMethod}
                  onChange={(e) => setOtherSubMethod(e.target.value as 'other' | 'card')}
                >
                  <option value="other">Other</option>
                  <option value="card">Card</option>
                </select>
              </div>
            )}

            {/* BANK Account Selector */}
            {paymentMethod === 'bank' && (
              <div>
                <label className="block text-xs font-semibold text-[#8fa89e] mb-1">
                  Receiving Bank Account <span className="text-[#fb7185]">*</span>
                </label>
                <select
                  className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:outline-none focus:border-[#38d4c5]"
                  value={bankAccountId}
                  onChange={(e) => setBankAccountId(e.target.value)}
                >
                  <option value="">Select bank</option>
                  {bankAccounts?.map((ba) => (
                    <option key={ba.id} value={ba.id}>
                      {ba.bank_name ? `${ba.bank_name} - ` : ''}
                      {ba.account_number} ({ba.account_name})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Multi-Cheque Input Block OR Standard Amount + Reference */}
            {paymentMethod === 'cheque' ? (
              <ChequeLinesSection
                cheques={chequeLines}
                onChange={handleChequeLinesChange}
                defaultDate={paymentDate}
                totalOutstandingTarget={Math.max(
                  0,
                  Number(selectedCustomerObj?.total_outstanding || 0)
                )}
                bankAccounts={bankAccounts || []}
                selectedBankAccountId={bankAccountId}
                onSelectBankAccountId={setBankAccountId}
                usedChequeNumbers={usedChequeNumbers}
                duplicateUsedLabel="Cheque number already recorded in customer payments"
                bankSelectLabel="Deposit Bank Account (Optional)"
                bankSelectPlaceholder="-- Select deposit bank account --"
              />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-[#8fa89e]">
                      Amount (LKR) <span className="text-[#fb7185]">*</span>
                    </label>
                    {selectedCustomerObj && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const val = Math.max(0, Number(selectedCustomerObj.total_outstanding))
                            setReceiptAmount(val)
                            handleAutoAllocate(val)
                          }}
                          className="text-[10px] text-[#38d4c5] hover:underline"
                        >
                          Full Balance
                        </button>
                        {Number(selectedCustomerObj.overdue_amount) > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              const val = Number(selectedCustomerObj.overdue_amount)
                              setReceiptAmount(val)
                              handleAutoAllocate(val)
                            }}
                            className="text-[10px] text-[#fb7185] hover:underline"
                          >
                            Overdue
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white font-mono font-bold focus:outline-none focus:border-[#38d4c5]"
                    value={receiptAmount || ''}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value) || 0
                      setReceiptAmount(val)
                      handleAutoAllocate(val)
                    }}
                    placeholder="0.00"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#8fa89e] mb-1">
                    Reference
                  </label>
                  <input
                    type="text"
                    className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:outline-none focus:border-[#38d4c5]"
                    placeholder={
                      paymentMethod === 'bank'
                        ? 'Bank slip / transfer ref'
                        : paymentMethod === 'other' && otherSubMethod === 'card'
                          ? 'Card approval code'
                          : 'Reference'
                    }
                    value={cardReference}
                    onChange={(e) => setCardReference(e.target.value)}
                  />
                </div>
              </div>
            )}

            {/* Open Invoices Table */}
            {selectedCustomerId && (
              <div className="space-y-2 pt-2 border-t border-[#164e48]">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-[#38d4c5] uppercase tracking-wider">
                    Open Sales Invoices for Allocation
                  </div>
                  {receiptAmount > 0 && unpaidInvoices && unpaidInvoices.length > 0 && (
                    <button
                      type="button"
                      className="text-xs text-[#34d399] font-semibold hover:underline flex items-center gap-1 cursor-pointer"
                      onClick={() => handleAutoAllocate(receiptAmount)}
                    >
                      <Check className="w-3.5 h-3.5" />
                      Auto-Allocate Oldest Invoices First
                    </button>
                  )}
                </div>

                {loadingInvoices ? (
                  <div className="p-4 text-center text-xs text-[#7aa5a0]">
                    <RefreshCw className="w-4 h-4 animate-spin mx-auto mb-1 text-[#38d4c5]" />
                    Fetching unpaid invoices...
                  </div>
                ) : unpaidInvoices && unpaidInvoices.length > 0 ? (
                  <div className="border border-[#164e48] rounded-xl overflow-hidden max-h-48 overflow-y-auto">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead className="bg-[#021110] text-[#8fa89e] border-b border-[#164e48] sticky top-0">
                        <tr>
                          <th className="p-2.5">Invoice #</th>
                          <th className="p-2.5">Date</th>
                          <th className="p-2.5 text-right">Total (LKR)</th>
                          <th className="p-2.5 text-right">Balance Due</th>
                          <th className="p-2.5 text-right">Allocation (LKR)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#164e48]/30">
                        {unpaidInvoices.map((inv) => (
                          <tr key={inv.id} className="hover:bg-[#061e1c]">
                            <td className="p-2.5 font-mono font-semibold text-white">
                              {inv.invoice_number}
                            </td>
                            <td className="p-2.5 text-[#a0c4c0]">
                              {formatBusinessDate(inv.invoice_date)}
                            </td>
                            <td className="p-2.5 text-right text-[#a0c4c0] font-mono">
                              {formatLkr(inv.grand_total)}
                            </td>
                            <td className="p-2.5 text-right font-bold text-[#fb7185] font-mono">
                              {formatLkr(inv.balance_amount)}
                            </td>
                            <td className="p-2.5 text-right">
                              <input
                                type="number"
                                min="0"
                                max={inv.balance_amount}
                                step="0.01"
                                className="w-28 px-2 py-1 bg-[#021110] border border-[#164e48] rounded-lg text-right font-mono font-bold text-emerald-400 focus:outline-none focus:border-[#38d4c5]"
                                value={allocations[inv.id] ?? 0}
                                onChange={(e) => {
                                  const val = Math.min(inv.balance_amount, parseFloat(e.target.value) || 0)
                                  setAllocations((prev) => ({ ...prev, [inv.id]: val }))
                                }}
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="p-4 bg-[#061e1c] border border-[#164e48] rounded-xl text-center text-xs text-[#7aa5a0]">
                    No open invoices found. The full payment will be posted on-account as customer credit advance.
                  </div>
                )}

                {/* Allocation Summary Bar */}
                <div className="p-3 bg-[#061e1c] border border-[#164e48] rounded-xl text-xs flex justify-between font-mono">
                  <span className="text-[#a0c4c0]">
                    Allocated: <strong className="text-white">{formatLkr(allocatedTotal)}</strong>
                  </span>
                  <span className={unallocatedAmount > 0 ? 'text-amber-300 font-bold' : 'text-emerald-400'}>
                    On Account / Advance: {formatLkr(unallocatedAmount)}
                  </span>
                </div>
              </div>
            )}

            {/* Notes */}
            <div>
              <label className="block text-xs font-semibold text-[#8fa89e] mb-1">
                Receipt Remarks / Notes
              </label>
              <input
                type="text"
                className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:outline-none focus:border-[#38d4c5]"
                placeholder="Payment memo, counter details, or customer notes..."
                value={receiptNotes}
                onChange={(e) => setReceiptNotes(e.target.value)}
              />
            </div>

            {/* Modal Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#164e48]">
              <div className="text-[11px]">
                {paymentMethod === 'cheque' && !isAllChequesValid && (
                  <span className="text-amber-300">
                    Enter valid 13-digit cheque no (XXXXXX-XXXX-XXX) &amp; positive cheque amount.
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 ml-auto">
                <button
                  type="button"
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-white bg-[#061e1c] border border-[#164e48] transition cursor-pointer"
                  onClick={() => setIsReceiptModalOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="px-5 py-2 rounded-xl text-xs font-bold text-[#021110] bg-gradient-to-r from-[#10b981] to-[#059669] hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed shadow-md shadow-[#10b981]/20 flex items-center gap-2 transition cursor-pointer"
                  disabled={receiptMutation.isPending || isPostingCheques || !selectedCustomerId}
                  onClick={async () => {
                    const targetBranchId = branchId || activeBranchId || (branches?.[0]?.id ?? '')

                    if (paymentMethod === 'cheque') {
                      const validation = validateChequeLines(chequeLines, usedChequeNumbers)
                      if (!validation.valid) {
                        showToast(validation.error || 'Please check cheque details.', 'error')
                        return
                      }

                      const manualAlloc = Object.entries(allocations)
                        .filter(([, amt]) => amt > 0)
                        .map(([invId, amt]) => ({ invoice_id: invId, remaining: Number(amt) }))

                      const baseAlloc =
                        manualAlloc.length > 0
                          ? manualAlloc
                          : (unpaidInvoices || []).map((inv) => ({
                              invoice_id: inv.id,
                              remaining: Number(inv.balance_amount || 0),
                            }))

                      setIsPostingCheques(true)
                      try {
                        let lastReceiptNo = ''
                        let totalReceived = 0

                        for (const line of chequeLines) {
                          let chequeRemaining = Math.round(Number(line.amount) * 100) / 100
                          const chequeAllocs: Array<{ invoice_id: string; allocated_amount: number }> = []

                          for (const slot of baseAlloc) {
                            if (chequeRemaining <= 0.0001) break
                            if (slot.remaining <= 0.0001) continue
                            const part = Math.round(Math.min(chequeRemaining, slot.remaining) * 100) / 100
                            if (part > 0) {
                              chequeAllocs.push({ invoice_id: slot.invoice_id, allocated_amount: part })
                              slot.remaining = Math.round((slot.remaining - part) * 100) / 100
                              chequeRemaining = Math.round((chequeRemaining - part) * 100) / 100
                            }
                          }

                          const createdChq = await createCheque({
                            branch_id: targetBranchId,
                            direction: 'inbound',
                            bank_account_id: bankAccountId || undefined,
                            cheque_number: line.chequeNumber.trim(),
                            payee_payor_name: selectedCustomerObj?.customer_name || 'Customer',
                            bank_name: line.bankName.trim() || undefined,
                            amount: Number(line.amount),
                            issue_date: paymentDate,
                            due_date: line.chequeDate || paymentDate,
                            notes:
                              receiptNotes ||
                              `Customer cheque ${line.chequeNumber.trim()}${line.bankName ? ` (${line.bankName})` : ''}`,
                          }).catch(() => null)

                          const res = await createAndPostCustomerReceipt(
                            {
                              branch_id: targetBranchId,
                              customer_id: selectedCustomerId,
                              payment_method: 'cheque',
                              amount: Number(line.amount),
                              receipt_date: line.chequeDate || paymentDate,
                              bank_account_id: bankAccountId || undefined,
                              cheque_id: createdChq?.id,
                              skip_cheque_auto_register: true,
                              card_reference: line.chequeNumber.trim(),
                              notes:
                                receiptNotes ||
                                `Customer Cheque ${line.chequeNumber.trim()}${line.bankName ? ` (${line.bankName})` : ''}`,
                            },
                            chequeAllocs
                          )
                          lastReceiptNo = res.receipt_number
                          totalReceived += Number(line.amount)
                        }

                        queryClient.invalidateQueries({ queryKey: ['customer-receivables'] })
                        queryClient.invalidateQueries({ queryKey: ['customer-receipts'] })
                        queryClient.invalidateQueries({ queryKey: ['unpaid-invoices'] })
                        queryClient.invalidateQueries({ queryKey: ['customer-balances-list'] })
                        queryClient.invalidateQueries({ queryKey: ['customer-statement-ledger'] })
                        queryClient.invalidateQueries({ queryKey: ['inbound-cheques-lookup'] })
                        queryClient.invalidateQueries({ queryKey: ['cheques'] })
                        queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] })
                        void logSystemAction({
                          branchId: targetBranchId,
                          eventType: 'other',
                          severity: 'info',
                          targetTable: 'customer_receipts',
                          action: 'customer_receipt_posted',
                          title: `Customer Cheque Receipt ${lastReceiptNo} Posted`,
                          details: {
                            receipt_number: lastReceiptNo,
                            customer_id: selectedCustomerId,
                            amount: totalReceived,
                            payment_method: 'cheque',
                            cheque_numbers: chequeLines.map((c) => c.chequeNumber).filter(Boolean),
                          },
                        })
                        setIsReceiptModalOpen(false)
                        setSelectedCustomerId('')
                        setReceiptAmount(0)
                        setAllocations({})
                        showToast(
                          `${chequeLines.length > 1 ? `${chequeLines.length} cheque receipts` : `Payment Receipt #${lastReceiptNo}`} posted and ledger updated!`,
                          'success'
                        )
                      } catch (err) {
                        showToast(getErrorMessage(err), 'error')
                      } finally {
                        setIsPostingCheques(false)
                      }
                      return
                    }

                    if (receiptAmount <= 0) {
                      showToast('Please enter a valid payment amount greater than 0.', 'error')
                      return
                    }

                    if (paymentMethod === 'bank' && !bankAccountId) {
                      showToast('Please select a receiving bank account.', 'error')
                      return
                    }

                    const resolvedMethod: 'cash' | 'bank_transfer' | 'card' =
                      paymentMethod === 'bank'
                        ? 'bank_transfer'
                        : paymentMethod === 'other'
                          ? otherSubMethod === 'card'
                            ? 'card'
                            : 'bank_transfer'
                          : 'cash'
                    const otherTag =
                      paymentMethod === 'other' && otherSubMethod === 'other' ? '[Other] ' : ''

                    const manualArray = Object.entries(allocations)
                      .filter(([, amt]) => amt > 0)
                      .map(([invId, amt]) => ({ invoice_id: invId, allocated_amount: amt }))

                    let allocArray = manualArray
                    if (allocArray.length === 0 && unpaidInvoices && unpaidInvoices.length > 0) {
                      let rem = receiptAmount
                      allocArray = []
                      for (const inv of unpaidInvoices) {
                        if (rem <= 0) break
                        const slice = Math.min(rem, Number(inv.balance_amount || 0))
                        if (slice > 0) {
                          allocArray.push({ invoice_id: inv.id, allocated_amount: Number(slice.toFixed(2)) })
                          rem -= slice
                        }
                      }
                    }

                    const resolvedBankForReceipt =
                      paymentMethod === 'bank'
                        ? bankAccountId || bankAccounts?.[0]?.id || undefined
                        : paymentMethod === 'other'
                          ? bankAccountId || bankAccounts?.[0]?.id || undefined
                          : undefined

                    receiptMutation.mutate({
                      receipt: {
                        branch_id: targetBranchId,
                        customer_id: selectedCustomerId,
                        payment_method: resolvedMethod,
                        amount: receiptAmount,
                        receipt_date: paymentDate,
                        bank_account_id: resolvedBankForReceipt,
                        card_reference: cardReference || undefined,
                        notes: receiptNotes || (otherTag ? `${otherTag}Customer Receipt` : undefined),
                      },
                      allocations: allocArray,
                    })
                  }}
                >
                  {receiptMutation.isPending || isPostingCheques ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      Posting Receipt...
                    </>
                  ) : paymentMethod === 'cheque' ? (
                    'Save Cheque Receipt'
                  ) : (
                    'Confirm & Post Receipt'
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* MODAL: PRINTABLE OFFICIAL PAYMENT RECEIPT VOUCHER                   */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {printedReceipt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto no-print">
          <div
            id="customer-receipt-voucher-printable"
            className="bg-white text-slate-900 rounded-2xl max-w-2xl w-full p-8 shadow-2xl my-8 space-y-6 print:p-0 print:m-0 print:shadow-none print:w-full"
          >
            {/* Action Bar (Hidden in Print) */}
            <div className="flex items-center justify-between border-b pb-4 no-print">
              <div className="flex items-center gap-2 text-slate-700">
                <Receipt className="w-5 h-5 text-teal-700" />
                <span className="font-bold text-sm">Official Receipt Voucher Preview</span>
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
                  onClick={() => setPrintedReceipt(null)}
                  className="px-3 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>

            {/* Branded Receipt Header */}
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
                <div className="inline-block px-3 py-1 bg-emerald-50 border border-emerald-300 rounded text-emerald-900 text-xs font-bold uppercase tracking-wider">
                  Official Payment Receipt
                </div>
                <div className="text-xs text-slate-600 mt-2 space-y-0.5 font-mono">
                  <div>
                    Receipt #: <strong>{printedReceipt.receipt_number}</strong>
                  </div>
                  <div>
                    Date: <strong>{formatBusinessDate(printedReceipt.receipt_date)}</strong>
                  </div>
                </div>
              </div>
            </div>

            {/* Customer Details Box */}
            <div className="grid grid-cols-2 gap-4 bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-xs">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Received From:
                </div>
                <div className="text-sm font-bold text-slate-900 mt-0.5">
                  {printedReceipt.customer?.name || 'Customer'}
                </div>
                <div className="text-slate-600 font-mono text-[11px]">
                  Code: {printedReceipt.customer?.customer_code}
                </div>
                {printedReceipt.customer?.phone && (
                  <div className="text-slate-600 text-[11px]">Tel: {printedReceipt.customer.phone}</div>
                )}
              </div>

              <div className="text-right">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Payment Method:
                </div>
                <div className="text-sm font-bold text-teal-900 uppercase mt-0.5">
                  {printedReceipt.payment_method.replace(/_/g, ' ')}
                </div>
                {printedReceipt.card_reference && (
                  <div className="text-slate-600 text-[11px] font-mono">
                    Ref: {printedReceipt.card_reference}
                  </div>
                )}
                {printedReceipt.notes && (
                  <div className="text-slate-500 text-[11px] italic mt-0.5">
                    {printedReceipt.notes}
                  </div>
                )}
              </div>
            </div>

            {/* Invoice Settlement Breakdown */}
            <div className="border border-slate-200 rounded-lg overflow-hidden text-xs">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-200 font-bold text-slate-700">
                    <th className="py-2 px-3">Invoice #</th>
                    <th className="py-2 px-3">Date</th>
                    <th className="py-2 px-3 text-right">Invoice Total</th>
                    <th className="py-2 px-3 text-right">Settled Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                  {printedReceipt.allocations && printedReceipt.allocations.length > 0 ? (
                    printedReceipt.allocations.map((a) => (
                      <tr key={a.id || a.invoice_id}>
                        <td className="py-2 px-3 font-semibold text-slate-900">
                          {a.invoice?.invoice_number || a.invoice_id}
                        </td>
                        <td className="py-2 px-3 text-slate-600">
                          {a.invoice?.invoice_date ? formatBusinessDate(a.invoice.invoice_date) : '—'}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-600">
                          {a.invoice?.grand_total ? formatLkr(a.invoice.grand_total) : '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-bold text-emerald-800">
                          {formatLkr(a.allocated_amount)}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={4} className="py-3 px-3 text-center text-slate-500 italic">
                        General on-account customer deposit (unallocated credit).
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Amount Total Banner */}
            <div className="flex items-center justify-between bg-emerald-50 border border-emerald-300 rounded-xl p-4 font-mono">
              <span className="text-xs uppercase tracking-wider font-bold text-emerald-900">
                Total Amount Received:
              </span>
              <span className="text-2xl font-black text-emerald-900">
                {formatLkr(printedReceipt.amount)}
              </span>
            </div>

            {/* Amount in English Words */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs">
              <span className="font-bold text-slate-600 uppercase tracking-wider text-[10px] block mb-0.5">
                Amount in Words:
              </span>
              <span className="font-bold text-teal-950 italic text-sm">
                {numberToWords(printedReceipt.amount)}
              </span>
            </div>

            {/* Signature & Confirmation */}
            <div className="border-t border-slate-200 pt-6 flex items-center justify-between text-[11px] text-slate-500">
              <div className="space-y-1">
                <div>Customer Signature: _________________________</div>
                <div className="text-[10px] text-slate-400">Thank you for your payment!</div>
              </div>
              <div className="space-y-1 text-right">
                <div>Authorized Cashier: _________________________</div>
                <div className="text-[10px] text-slate-400">Baby Bloom Accounts Department</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── PRINTABLE LAYOUT 1: CUSTOMER RECEIVABLES & AGING REGISTER ─────── */}
      <div id="customer-receivables-register-printable" className="hidden">
        <div style={{ fontFamily: 'Arial, sans-serif', color: '#000', padding: '10mm', fontSize: '10px' }}>
          <div style={{ borderBottom: '2px solid #000', paddingBottom: '10px', marginBottom: '15px' }}>
            <h1 style={{ fontSize: '18px', fontWeight: 'bold', margin: 0 }}>BABY BLOOM (PVT) LTD</h1>
            <h2 style={{ fontSize: '13px', margin: '4px 0 0 0', textTransform: 'uppercase' }}>
              Customer Receivables &amp; Debtor Aging Schedule
            </h2>
            <div style={{ fontSize: '10px', color: '#555', marginTop: '2px' }}>
              Generated on {new Date().toLocaleString()} &bull; Total Debtors: {filteredReceivables.length}
            </div>
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '9px' }}>
            <thead>
              <tr style={{ background: '#f0f0f0', borderTop: '1px solid #000', borderBottom: '1px solid #000' }}>
                <th style={{ padding: '6px', textAlign: 'left' }}>Customer Name</th>
                <th style={{ padding: '6px', textAlign: 'left' }}>Code</th>
                <th style={{ padding: '6px', textAlign: 'left' }}>Phone</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Credit Limit</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Total Outstanding</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Overdue Amount</th>
                <th style={{ padding: '6px', textAlign: 'center' }}>Last Transaction</th>
              </tr>
            </thead>
            <tbody>
              {filteredReceivables.map((c) => (
                <tr key={c.customer_id} style={{ borderBottom: '1px solid #ddd' }}>
                  <td style={{ padding: '5px 6px', fontWeight: 'bold' }}>{c.customer_name}</td>
                  <td style={{ padding: '5px 6px', fontFamily: 'monospace' }}>{c.customer_code}</td>
                  <td style={{ padding: '5px 6px' }}>{c.phone || '—'}</td>
                  <td style={{ padding: '5px 6px', textAlign: 'right' }}>
                    {c.credit_limit ? formatLkr(c.credit_limit) : 'No Limit'}
                  </td>
                  <td style={{ padding: '5px 6px', textAlign: 'right', fontWeight: 'bold' }}>
                    {formatLkr(c.total_outstanding)}
                  </td>
                  <td style={{ padding: '5px 6px', textAlign: 'right', color: Number(c.overdue_amount || 0) > 0 ? '#b91c1c' : '#000' }}>
                    {Number(c.overdue_amount || 0) > 0 ? formatLkr(c.overdue_amount) : 'Nil'}
                  </td>
                  <td style={{ padding: '5px 6px', textAlign: 'center' }}>
                    {c.last_transaction_date ? formatBusinessDate(c.last_transaction_date) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr style={{ borderTop: '2px solid #000', borderBottom: '2px solid #000', background: '#fafafa', fontWeight: 'bold' }}>
                <td colSpan={4} style={{ padding: '8px', textAlign: 'right' }}>TOTAL RECEIVABLES:</td>
                <td style={{ padding: '8px', textAlign: 'right' }}>
                  {formatLkr(filteredReceivables.reduce((s, c) => s + (Number(c.total_outstanding) || 0), 0))}
                </td>
                <td style={{ padding: '8px', textAlign: 'right', color: '#b91c1c' }}>
                  {formatLkr(filteredReceivables.reduce((s, c) => s + (Number(c.overdue_amount) || 0), 0))}
                </td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* ── PRINTABLE LAYOUT 2: PAYMENT RECEIPTS LOG REGISTER ─────────────── */}
      <div id="customer-receipts-register-printable" className="hidden">
        <div style={{ fontFamily: 'Arial, sans-serif', color: '#000', padding: '10mm', fontSize: '10px' }}>
          <div style={{ borderBottom: '2px solid #000', paddingBottom: '10px', marginBottom: '15px' }}>
            <h1 style={{ fontSize: '18px', fontWeight: 'bold', margin: 0 }}>BABY BLOOM (PVT) LTD</h1>
            <h2 style={{ fontSize: '13px', margin: '4px 0 0 0', textTransform: 'uppercase' }}>
              Customer Payment Receipts Register &amp; Settlement Log
            </h2>
            <div style={{ fontSize: '10px', color: '#555', marginTop: '2px' }}>
              Generated on {new Date().toLocaleString()} &bull; Total Receipts: {filteredReceipts.length}
            </div>
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '9px' }}>
            <thead>
              <tr style={{ background: '#f0f0f0', borderTop: '1px solid #000', borderBottom: '1px solid #000' }}>
                <th style={{ padding: '6px', textAlign: 'left' }}>Receipt #</th>
                <th style={{ padding: '6px', textAlign: 'left' }}>Date</th>
                <th style={{ padding: '6px', textAlign: 'left' }}>Customer</th>
                <th style={{ padding: '6px', textAlign: 'left' }}>Tender</th>
                <th style={{ padding: '6px', textAlign: 'left' }}>Allocations / Reference</th>
                <th style={{ padding: '6px', textAlign: 'center' }}>Status</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Amount (LKR)</th>
              </tr>
            </thead>
            <tbody>
              {filteredReceipts.map((r) => (
                <tr key={r.id} style={{ borderBottom: '1px solid #ddd' }}>
                  <td style={{ padding: '5px 6px', fontFamily: 'monospace', fontWeight: 'bold' }}>{r.receipt_number}</td>
                  <td style={{ padding: '5px 6px' }}>{formatBusinessDate(r.receipt_date)}</td>
                  <td style={{ padding: '5px 6px', fontWeight: 'bold' }}>{r.customer?.name} ({r.customer?.customer_code})</td>
                  <td style={{ padding: '5px 6px', textTransform: 'uppercase' }}>{r.payment_method.replace(/_/g, ' ')}</td>
                  <td style={{ padding: '5px 6px' }}>
                    {r.allocations && r.allocations.length > 0
                      ? `${r.allocations.length} inv (${r.allocations.map(a => a.invoice?.invoice_number).filter(Boolean).join(', ')})`
                      : r.card_reference || r.notes || 'On-Account Advance'}
                  </td>
                  <td style={{ padding: '5px 6px', textAlign: 'center', textTransform: 'uppercase' }}>{r.status}</td>
                  <td style={{ padding: '5px 6px', textAlign: 'right', fontWeight: 'bold' }}>{formatLkr(r.amount)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr style={{ borderTop: '2px solid #000', borderBottom: '2px solid #000', background: '#fafafa', fontWeight: 'bold' }}>
                <td colSpan={6} style={{ padding: '8px', textAlign: 'right' }}>TOTAL RECEIPTS COLLECTED:</td>
                <td style={{ padding: '8px', textAlign: 'right' }}>
                  {formatLkr(filteredReceipts.reduce((s, r) => s + (Number(r.amount) || 0), 0))}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  )
}
export default CustomerReceivablesPage
