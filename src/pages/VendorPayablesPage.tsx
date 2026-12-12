import React, { useState, useMemo, useEffect } from 'react'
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
  Truck,
  Phone,
  Printer,
  Clock,
  Eye,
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
  Calendar,
} from 'lucide-react'
import {
  fetchVendorPayablesSummary,
  fetchUnpaidVendorPurchases,
  createAndPostSupplierPayment,
  fetchSupplierPaymentsHistory,
  fetchBankAccountsLookup,
} from '../services/financeService'
import { createCheque, fetchCheques } from '../services/bankingService'
import { fetchBranchesLookup } from '../services/orderService'
import { requireSupabase } from '../services/client'
import {
  ChequePayablesEditor,
  type ChequePayableLine,
} from '../components/purchasing/ChequePayablesEditor'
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

// Convert numbers to Sri Lankan English words for official voucher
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

type SupplierPaymentHistoryItem = {
  id: string
  payment_number: string
  payment_date?: string
  payment_method: string
  amount: number
  status: string
  reference_number?: string
  notes?: string
  vendor?: { id: string; name: string; vendor_code: string; phone?: string }
  branch?: { id: string; name: string }
  purchase?: { id: string; purchase_number: string; grand_total: number }
}

export function VendorPayablesPage() {
  const queryClient = useQueryClient()
  const [searchParams] = useSearchParams()
  const activeBranchId = useBranchStore((s) => s.branchId)
  const userPermissions = useAuthStore((s) => s.user?.permissions)

  const canCreatePayment = userPermissions?.includes(permissions.supplierPaymentsCreate) ?? true

  // URL query sync
  const initialVendor = searchParams.get('vendor') || searchParams.get('id') || ''

  const [activeTab, setActiveTab] = useState<'payables' | 'payments'>('payables')
  const [search, setSearch] = useState('')
  const [payablesFilter, setPayablesFilter] = useState<'all' | 'overdue' | 'high' | 'imminent'>('all')

  // Payments History search & filter
  const [paymentSearch, setPaymentSearch] = useState('')
  const [paymentMethodFilter, setPaymentMethodFilter] = useState<string>('all')

  // Payment Settlement Modal State
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false)
  const [selectedVendorId, setSelectedVendorId] = useState(initialVendor)
  const [branchId, setBranchId] = useState(activeBranchId || '')
  const [selectedPurchaseId, setSelectedPurchaseId] = useState('')
  const [paymentDate, setPaymentDate] = useState(colomboNow().format('YYYY-MM-DD'))
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'cheque' | 'bank' | 'other'>('cash')
  const [otherSubMethod, setOtherSubMethod] = useState<'other' | 'card' | 'online'>('other')
  const [amount, setAmount] = useState<number>(0)
  const [bankAccountId, setBankAccountId] = useState('')
  const [referenceNumber, setReferenceNumber] = useState('')
  const [notes, setNotes] = useState('')
  const [chequeLines, setChequeLines] = useState<ChequePayableLine[]>([])

  // Printable Payment Voucher Modal
  const [printedVoucher, setPrintedVoucher] = useState<SupplierPaymentHistoryItem | null>(null)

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

  // Live Supabase Realtime subscription for Vendor Payables & Payment Settlements
  useEffect(() => {
    let client: ReturnType<typeof requireSupabase>
    try {
      client = requireSupabase()
    } catch (err) {
      console.error('Realtime vendor-payables init failed:', err)
      return
    }
    const channel = client
      .channel('vendor-payables-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'purchase_payments' },
        () => {
          void queryClient.invalidateQueries({ queryKey: ['vendor-payables'] })
          void queryClient.invalidateQueries({ queryKey: ['supplier-payments-history'] })
          void queryClient.invalidateQueries({ queryKey: ['unpaid-purchases'] })
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'purchases' },
        () => {
          void queryClient.invalidateQueries({ queryKey: ['vendor-payables'] })
          void queryClient.invalidateQueries({ queryKey: ['unpaid-purchases'] })
        }
      )
      .subscribe()

    return () => {
      void client.removeChannel(channel)
    }
  }, [queryClient])

  // Vendor Payables Summary
  const {
    data: payables,
    isLoading: loadingPayables,
    refetch,
    isRefetching,
  } = useQuery({
    queryKey: ['vendor-payables'],
    queryFn: fetchVendorPayablesSummary,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  })

  // Supplier Payments History
  const { data: paymentsHistory, isLoading: loadingHistory } = useQuery({
    queryKey: ['supplier-payments-history'],
    queryFn: () => fetchSupplierPaymentsHistory(50),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  })

  // Unpaid Purchases for Selected Vendor
  const { data: unpaidPurchases } = useQuery({
    queryKey: ['unpaid-purchases', selectedVendorId],
    queryFn: () => (selectedVendorId ? fetchUnpaidVendorPurchases(selectedVendorId) : []),
    enabled: !!selectedVendorId && isPaymentModalOpen,
    staleTime: 0,
    refetchOnMount: 'always',
  })

  // Existing Outbound Cheques (for duplicate cheque validation matching Shayan Kids Care)
  const { data: outboundCheques } = useQuery({
    queryKey: ['outbound-cheques-lookup'],
    queryFn: () => fetchCheques({ direction: 'outbound' }),
    enabled: isPaymentModalOpen,
  })

  const usedChequeNumbers = useMemo(() => {
    const used = new Set<string>()
    for (const c of outboundCheques || []) {
      if (c.cheque_number && c.status !== 'cancelled') {
        used.add(String(c.cheque_number).trim())
      }
    }
    return used
  }, [outboundCheques])

  const isAllChequesValid = useMemo(() => {
    if (chequeLines.length === 0) return false
    const dupes = findDuplicateChequeNumbers(chequeLines.map((c) => c.chequeNumber))
    if (dupes.size > 0) return false
    return chequeLines.every((c) => isChequeLineValid(c, usedChequeNumbers))
  }, [chequeLines, usedChequeNumbers])

  const selectedVendor = useMemo(() => {
    return payables?.find((v) => v.vendor_id === selectedVendorId) || null
  }, [payables, selectedVendorId])

  // Mutation to post supplier payment
  const paymentMutation = useMutation({
    mutationFn: (payload: {
      branch_id: string
      vendor_id: string
      purchase_id?: string
      payment_date: string
      payment_method: 'cash' | 'bank' | 'card' | 'cheque' | 'online'
      amount: number
      bank_account_id?: string
      cheque_id?: string
      reference_number?: string
      notes?: string
    }) => createAndPostSupplierPayment(payload),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['vendor-payables'] })
      queryClient.invalidateQueries({ queryKey: ['supplier-payments-history'] })
      queryClient.invalidateQueries({ queryKey: ['unpaid-purchases'] })
      queryClient.invalidateQueries({ queryKey: ['supplier-balances-list'] })
      queryClient.invalidateQueries({ queryKey: ['supplier-statement-ledger'] })
      queryClient.invalidateQueries({ queryKey: ['general-ledger-report'] })
      queryClient.invalidateQueries({ queryKey: ['gl-summary-by-account'] })
      queryClient.invalidateQueries({ queryKey: ['chart-of-accounts'] })
      queryClient.invalidateQueries({ queryKey: ['coa-accounts'] })
      queryClient.invalidateQueries({ queryKey: ['report-trial-balance'] })
      queryClient.invalidateQueries({ queryKey: ['cash-bank-ledger'] })
      queryClient.invalidateQueries({ queryKey: ['day-book-balance-report'] })
      queryClient.invalidateQueries({ queryKey: ['outbound-cheques-lookup'] })
      queryClient.invalidateQueries({ queryKey: ['cheques'] })
      queryClient.invalidateQueries({ queryKey: ['audit-trail'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] })
      queryClient.invalidateQueries({ queryKey: ['executive-dashboard'] })
      void logSystemAction({
        branchId: branchId || activeBranchId,
        eventType: 'other',
        severity: 'info',
        targetTable: 'supplier_payments',
        targetId: res?.id || undefined,
        action: 'vendor_payment_posted',
        title: `Supplier Payment #${res?.document_number || 'Posted'}`,
        details: {
          document_number: res?.document_number,
          vendor_id: selectedVendorId,
          vendor_name: selectedVendor?.vendor_name,
          amount: amount,
          payment_method: paymentMethod,
          reference_number: referenceNumber || undefined,
        },
      })
      setIsPaymentModalOpen(false)
      setSelectedVendorId('')
      setSelectedPurchaseId('')
      setAmount(0)
      setReferenceNumber('')
      setNotes('')
      showToast(`Supplier Payment #${res?.document_number || 'posted'} successfully recorded!`, 'success')
    },
    onError: (err: unknown) => showToast(getErrorMessage(err), 'error'),
  })

  // KPI Calculations
  const totalPayables = useMemo(
    () => payables?.reduce((sum, v) => sum + Number(v.total_outstanding || 0), 0) || 0,
    [payables]
  )
  const totalOverdue = useMemo(
    () => payables?.reduce((sum, v) => sum + Number(v.overdue_amount || 0), 0) || 0,
    [payables]
  )
  const vendorCount = payables?.length || 0

  const imminentDueAmount = useMemo(() => {
    if (!payables) return 0
    return payables
      .filter((v) => {
        if (!v.next_due_date) return false
        const diffDays = Math.ceil(
          (new Date(v.next_due_date).getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24)
        )
        return diffDays >= 0 && diffDays <= 7
      })
      .reduce((sum, v) => sum + Number(v.total_outstanding || 0), 0)
  }, [payables])

  const totalPaymentsDisbursed = useMemo(
    () => paymentsHistory?.reduce((sum, p) => sum + Number(p.amount || 0), 0) || 0,
    [paymentsHistory]
  )

  // Filtered Payables
  const filteredPayables = useMemo(() => {
    if (!payables) return []
    return payables.filter((v) => {
      // Search
      if (search.trim()) {
        const term = search.toLowerCase()
        const matchName = v.vendor_name.toLowerCase().includes(term)
        const matchCode = v.vendor_code.toLowerCase().includes(term)
        const matchPhone = v.phone && v.phone.includes(term)
        if (!matchName && !matchCode && !matchPhone) return false
      }

      // Filter tag
      if (payablesFilter === 'overdue' && Number(v.overdue_amount || 0) <= 0) return false
      if (payablesFilter === 'high' && Number(v.total_outstanding || 0) < 100000) return false
      if (payablesFilter === 'imminent') {
        if (!v.next_due_date) return false
        const diffDays = Math.ceil(
          (new Date(v.next_due_date).getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24)
        )
        if (diffDays < 0 || diffDays > 7) return false
      }

      return true
    })
  }, [payables, search, payablesFilter])

  // Filtered Payments History
  const filteredPayments = useMemo(() => {
    if (!paymentsHistory) return []
    return paymentsHistory.filter((p) => {
      if (paymentMethodFilter !== 'all' && p.payment_method !== paymentMethodFilter) return false
      if (paymentSearch.trim()) {
        const q = paymentSearch.toLowerCase()
        const matchNo = p.payment_number.toLowerCase().includes(q)
        const matchVendor =
          p.vendor?.name.toLowerCase().includes(q) || p.vendor?.vendor_code.toLowerCase().includes(q)
        const matchRef = p.reference_number?.toLowerCase().includes(q) || p.notes?.toLowerCase().includes(q)
        if (!matchNo && !matchVendor && !matchRef) return false
      }
      return true
    })
  }, [paymentsHistory, paymentMethodFilter, paymentSearch])

  const handleOpenPaymentModal = (vendorId?: string) => {
    const today = colomboNow().format('YYYY-MM-DD')
    const vid = vendorId || ''
    setSelectedVendorId(vid)
    setBranchId(activeBranchId || (branches?.[0]?.id ?? ''))
    setSelectedPurchaseId('')
    setPaymentDate(today)
    setPaymentMethod('cash')
    setOtherSubMethod('other')
    setBankAccountId('')
    setReferenceNumber('')
    setNotes('')

    const targetVendor = vid && payables ? payables.find((v) => v.vendor_id === vid) : undefined
    const initAmt = targetVendor ? Math.max(0, Number(targetVendor.total_outstanding)) : 0
    setAmount(initAmt)
    setChequeLines([
      {
        id: `chq-vp-${Date.now()}`,
        chequeDate: today,
        chequeNumber: '',
        amount: initAmt,
        bankCode: '',
        bankName: '',
      },
    ])

    setIsPaymentModalOpen(true)
  }

  const handlePurchaseSelect = (purchaseId: string) => {
    setSelectedPurchaseId(purchaseId)
    if (purchaseId && unpaidPurchases) {
      const match = unpaidPurchases.find((p) => p.id === purchaseId)
      if (match) {
        setAmount(Number(match.balance_amount))
        if (chequeLines.length === 1 && chequeLines[0]) {
          setChequeLines([{ ...chequeLines[0], amount: Number(match.balance_amount) }])
        }
      }
    }
  }

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedVendorId) {
      showToast('Please select a supplier.', 'error')
      return
    }
    const targetBranchId = branchId || activeBranchId || branches?.[0]?.id || ''
    if (!targetBranchId) {
      showToast('No active branch found. Please select a branch from the top bar.', 'error')
      return
    }

    if (paymentMethod === 'cheque') {
      const validation = validateChequeLines(chequeLines, usedChequeNumbers)
      if (!validation.valid) {
        showToast(validation.error || 'Please check cheque details.', 'error')
        return
      }

      try {
        for (const line of chequeLines) {
          const createdCheque = await createCheque({
            branch_id: targetBranchId,
            direction: 'outbound',
            bank_account_id: bankAccountId || undefined,
            cheque_number: line.chequeNumber.trim(),
            payee_payor_name: selectedVendor?.vendor_name || 'Supplier',
            bank_name: line.bankName.trim() || undefined,
            amount: Number(line.amount),
            issue_date: paymentDate,
            due_date: line.chequeDate || paymentDate,
            notes: notes || `Supplier cheque payment (${line.bankCode || 'Outward'})`,
          }).catch(() => null)

          await paymentMutation.mutateAsync({
            branch_id: targetBranchId,
            vendor_id: selectedVendorId,
            purchase_id: selectedPurchaseId || undefined,
            payment_date: line.chequeDate || paymentDate,
            payment_method: 'cheque',
            amount: Number(line.amount),
            bank_account_id: bankAccountId || undefined,
            cheque_id: createdCheque?.id,
            reference_number: line.chequeNumber.trim(),
            notes:
              notes ||
              `Payable cheque ${line.chequeNumber.trim()}${line.bankName ? ` (${line.bankName})` : ''}`,
          })
        }
      } catch {
        // Error handled by mutation onError toast
      }
      return
    }

    if (amount <= 0) {
      showToast('Payment amount must be greater than 0.', 'error')
      return
    }
    if (paymentMethod === 'bank' && !bankAccountId) {
      showToast('Please select a company bank account.', 'error')
      return
    }

    const resolvedMethod: 'cash' | 'bank' | 'card' | 'cheque' | 'online' =
      paymentMethod === 'other'
        ? otherSubMethod === 'card'
          ? 'card'
          : 'online'
        : paymentMethod
    const methodLabel =
      paymentMethod === 'other' && otherSubMethod === 'other' ? '[Other] ' : ''

    paymentMutation.mutate({
      branch_id: targetBranchId,
      vendor_id: selectedVendorId,
      purchase_id: selectedPurchaseId || undefined,
      payment_date: paymentDate,
      payment_method: resolvedMethod,
      amount,
      bank_account_id: bankAccountId || undefined,
      reference_number: referenceNumber || undefined,
      notes: notes ? notes : methodLabel ? `${methodLabel}Supplier settlement` : undefined,
    })
  }

  // Export to CSV Handlers
  const handleExportPayablesCsv = () => {
    if (!filteredPayables || filteredPayables.length === 0) {
      showToast('No supplier payables to export', 'error')
      return
    }
    const headers = ['Supplier Name', 'Supplier Code', 'Phone', 'Total Outstanding', 'Overdue Amount', 'Next Due Date', 'Last Transaction']
    const rows = filteredPayables.map((v) => [
      `"${v.vendor_name.replace(/"/g, '""')}"`,
      `"${v.vendor_code}"`,
      `"${v.phone || ''}"`,
      v.total_outstanding || 0,
      v.overdue_amount || 0,
      v.next_due_date || '',
      v.last_transaction_date || '',
    ])
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `Vendor_Payables_${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
    showToast('Vendor payables exported to CSV')
  }

  const handleExportPaymentsCsv = () => {
    if (!filteredPayments || filteredPayments.length === 0) {
      showToast('No supplier payments to export', 'error')
      return
    }
    const headers = ['Payment #', 'Date', 'Supplier Name', 'Supplier Code', 'Branch', 'Method', 'Linked Bill', 'Amount (LKR)', 'Status']
    const rows = filteredPayments.map((p) => [
      `"${p.payment_number}"`,
      p.payment_date || '',
      `"${(p.vendor?.name || '').replace(/"/g, '""')}"`,
      `"${p.vendor?.vendor_code || ''}"`,
      `"${p.branch?.name || ''}"`,
      p.payment_method,
      `"${p.purchase?.purchase_number || 'On Account'}"`,
      p.amount || 0,
      p.status,
    ])
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `Supplier_Payments_${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
    showToast('Supplier payments exported to CSV')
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
            to="/finance/payables"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all bg-[#0d332e] text-[#38d4c5] border border-[#1b5e56] shadow-sm"
          >
            <Truck className="w-3.5 h-3.5 text-[#38d4c5]" />
            Vendor Payables (AP)
          </Link>

          <Link
            to="/suppliers/balances"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <Building2 className="w-3.5 h-3.5 text-[#fbbf24]" />
            Supplier Balances
          </Link>

          <Link
            to="/suppliers/statement"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#38bdf8]" />
            Supplier Statement
          </Link>

          <Link
            to="/supplier-payments"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <Receipt className="w-3.5 h-3.5 text-[#34d399]" />
            Supplier Payments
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
            to="/finance/receivables"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-[#d1ede6] hover:bg-[#072421] transition-all"
          >
            <DollarSign className="w-3.5 h-3.5 text-[#38d4c5]" />
            Customer Receivables (AR)
          </Link>
        </div>

        {/* Right side quick balance pill */}
        <div className="flex items-center gap-2 text-[11px] font-mono">
          <span className="px-2.5 py-1 rounded-xl bg-[#082824] border border-[#164e48] text-amber-300 font-bold">
            Total Payable: {formatLkr(totalPayables)}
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
            <Truck className="w-8 h-8" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-white">
                Vendor Payables (Accounts Payable)
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#113e3a] text-[#38d4c5] border border-[#164e48]">
                Accounts Payable Subledger
              </span>
            </div>
            <p className="text-sm text-[#7aa5a0] mt-0.5">
              Track supplier outstanding balances, bill aging analysis, and record multi-tender vendor settlements
            </p>
          </div>
        </div>

        {/* Global Actions */}
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              refetch()
              queryClient.invalidateQueries({ queryKey: ['supplier-payments-history'] })
              showToast('Vendor payables synchronized!', 'info')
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
            onClick={activeTab === 'payables' ? handleExportPayablesCsv : handleExportPaymentsCsv}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-[#0c2e2a] hover:bg-[#12423c] border border-[#164e48] text-[#a0c4c0] hover:text-[#38d4c5] transition-all cursor-pointer"
            title="Export to CSV"
          >
            <Download className="w-3.5 h-3.5 text-[#38d4c5]" />
            {activeTab === 'payables' ? 'Export Payables CSV' : 'Export Payments CSV'}
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-[#0c2e2a] hover:bg-[#12423c] border border-[#164e48] text-[#a0c4c0] hover:text-white transition-all cursor-pointer"
            title="Print Document"
          >
            <Printer className="w-3.5 h-3.5 text-[#38d4c5]" />
            {activeTab === 'payables' ? 'Print Payables Schedule' : 'Print Payments Log'}
          </button>

          {canCreatePayment && (
            <button
              type="button"
              onClick={() => handleOpenPaymentModal()}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#00b4d8] hover:bg-[#0096c7] text-[#031413] rounded-xl text-xs font-bold shadow-lg shadow-[#00b4d8]/20 transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Make Supplier Payment
            </button>
          )}
        </div>
      </div>

      {/* ── 5 EXECUTIVE KPI METRIC CARDS ─────────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 no-print">
        {/* 1. Total Payables */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">Total Payables</span>
            <div className="p-2 rounded-xl bg-[#021110] border border-[#164e48] text-[#38d4c5]">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-amber-300 font-mono tracking-tight">
              {loadingPayables ? '...' : formatLkr(totalPayables)}
            </div>
            <div className="text-[11px] text-[#8fa89e] mt-1">
              Outstanding bills across supplier subledgers
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-[#38d4c5]/5 rounded-full blur-xl pointer-events-none" />
        </div>

        {/* 2. Overdue Payables */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#fb7185] uppercase tracking-wider">Overdue Bills</span>
            <div className="p-2 rounded-xl bg-[#1e0a0f] border border-[#5e1624] text-[#fb7185]">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-[#fb7185] font-mono tracking-tight">
              {loadingPayables ? '...' : formatLkr(totalOverdue)}
            </div>
            <div className="text-[11px] text-[#fb7185]/80 mt-1 flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5" />
              Past agreed credit terms
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-[#fb7185]/5 rounded-full blur-xl pointer-events-none" />
        </div>

        {/* 3. Active Creditors */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">Active Creditors</span>
            <div className="p-2 rounded-xl bg-[#021110] border border-[#164e48] text-[#34d399]">
              <Building2 className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-white font-mono tracking-tight">
              {loadingPayables ? '...' : vendorCount}
            </div>
            <div className="text-[11px] text-[#8fa89e] mt-1">
              Suppliers with outstanding balances
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-[#34d399]/5 rounded-full blur-xl pointer-events-none" />
        </div>

        {/* 4. Due This Week */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">Due This Week</span>
            <div className="p-2 rounded-xl bg-[#021110] border border-[#164e48] text-[#38bdf8]">
              <Calendar className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-[#38bdf8] font-mono tracking-tight">
              {loadingPayables ? '...' : formatLkr(imminentDueAmount)}
            </div>
            <div className="text-[11px] text-[#8fa89e] mt-1">
              Bills maturing within 7 calendar days
            </div>
          </div>
          <div className="absolute -bottom-8 -right-8 w-24 h-24 bg-[#38bdf8]/5 rounded-full blur-xl pointer-events-none" />
        </div>

        {/* 5. Recent Disbursements */}
        <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#8fa89e] uppercase tracking-wider">Disbursed (LKR)</span>
            <div className="p-2 rounded-xl bg-[#021110] border border-[#164e48] text-[#38d4c5]">
              <Receipt className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-[#38d4c5] font-mono tracking-tight">
              {loadingHistory && activeTab === 'payments' ? '...' : formatLkr(totalPaymentsDisbursed)}
            </div>
            <div className="text-[11px] text-[#8fa89e] mt-1">
              Disbursed across recent payment vouchers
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
            onClick={() => setActiveTab('payables')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'payables'
                ? 'bg-[#10b981] text-[#021110] shadow-sm'
                : 'text-[#8fa89e] hover:text-white hover:bg-[#0c2e2a]'
            }`}
          >
            <Truck className="w-4 h-4" />
            Outstanding Subledger
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono ${
              activeTab === 'payables' ? 'bg-[#021110] text-[#10b981]' : 'bg-[#061e1c] text-[#8fa89e]'
            }`}>
              {payables?.length || 0}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('payments')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'payments'
                ? 'bg-[#10b981] text-[#021110] shadow-sm'
                : 'text-[#8fa89e] hover:text-white hover:bg-[#0c2e2a]'
            }`}
          >
            <Receipt className="w-4 h-4" />
            Payment Settlements Log
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono ${
              activeTab === 'payments' ? 'bg-[#021110] text-[#10b981]' : 'bg-[#061e1c] text-[#8fa89e]'
            }`}>
              {paymentsHistory?.length || 0}
            </span>
          </button>
        </div>
      </div>

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* TAB 1: OUTSTANDING SUBLEDGER                                        */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {activeTab === 'payables' && (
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
                  placeholder="Search supplier name, code, or phone..."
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
                  onClick={() => setPayablesFilter('all')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                    payablesFilter === 'all'
                      ? 'bg-[#0d332e] text-[#38d4c5] border border-[#1b5e56]'
                      : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
                  }`}
                >
                  All Creditors ({payables?.length || 0})
                </button>
                <button
                  type="button"
                  onClick={() => setPayablesFilter('overdue')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                    payablesFilter === 'overdue'
                      ? 'bg-[#1e0a0f] text-[#fb7185] border border-[#5e1624]'
                      : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
                  }`}
                >
                  Overdue Only
                </button>
                <button
                  type="button"
                  onClick={() => setPayablesFilter('high')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                    payablesFilter === 'high'
                      ? 'bg-[#2a240c] text-amber-300 border border-[#ca8a04]/40'
                      : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
                  }`}
                >
                  High Due (&gt; 100k)
                </button>
                <button
                  type="button"
                  onClick={() => setPayablesFilter('imminent')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                    payablesFilter === 'imminent'
                      ? 'bg-[#042028] text-[#38bdf8] border border-[#0c4a6e]'
                      : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
                  }`}
                >
                  Due This Week
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2 self-end md:self-auto">
              <span className="text-xs text-[#7aa5a0]">
                Showing <strong>{filteredPayables.length}</strong> of{' '}
                <strong>{payables?.length || 0}</strong> creditors
              </span>
            </div>
          </div>

          {/* Payables Table */}
          <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl shadow-xl overflow-hidden backdrop-blur-md">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#031413] border-b border-[#164e48] text-[#8fa89e] uppercase tracking-wider font-semibold">
                    <th className="py-3.5 px-4">Supplier</th>
                    <th className="py-3.5 px-4">Contact</th>
                    <th className="py-3.5 px-4 text-right">Total Outstanding</th>
                    <th className="py-3.5 px-4 text-right">Overdue</th>
                    <th className="py-3.5 px-4 text-center">Next Due Date</th>
                    <th className="py-3.5 px-4 text-center">Last Transaction</th>
                    <th className="py-3.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#164e48]/30">
                  {loadingPayables ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-[#7aa5a0]">
                        <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-[#38d4c5]" />
                        Loading payables subledger...
                      </td>
                    </tr>
                  ) : filteredPayables.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-16 text-center">
                        <CheckCircle2 className="w-10 h-10 text-emerald-400/40 mx-auto mb-2" />
                        <p className="text-base font-semibold text-white">All vendor payables cleared!</p>
                        <p className="text-xs text-[#7aa5a0] mt-1">
                          No supplier bills currently have outstanding or overdue balances.
                        </p>
                      </td>
                    </tr>
                  ) : (
                    filteredPayables.map((v) => {
                      const outstanding = Number(v.total_outstanding || 0)
                      const overdue = Number(v.overdue_amount || 0)

                      return (
                        <tr key={v.vendor_id} className="hover:bg-[#0a2e2a]/50 transition-colors group">
                          {/* Supplier Code & Name */}
                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-white group-hover:text-[#38d4c5] transition">
                              {v.vendor_name}
                            </div>
                            <div className="text-[11px] text-[#38d4c5] font-mono mt-0.5">
                              {v.vendor_code}
                            </div>
                          </td>

                          {/* Contact */}
                          <td className="py-3.5 px-4 text-xs text-[#a0c4c0]">
                            {v.phone ? (
                              <div className="flex items-center gap-1.5 text-slate-300">
                                <Phone className="w-3 h-3 text-[#38d4c5]" />
                                <span>{v.phone}</span>
                              </div>
                            ) : (
                              <span className="text-[#164e48]">—</span>
                            )}
                          </td>

                          {/* Total Outstanding */}
                          <td className="py-3.5 px-4 text-right font-mono font-bold text-amber-300 text-sm">
                            {formatLkr(outstanding)}
                          </td>

                          {/* Overdue */}
                          <td className="py-3.5 px-4 text-right font-mono">
                            {overdue > 0 ? (
                              <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-[#1e0a0f] text-[#fb7185] border border-[#5e1624]">
                                {formatLkr(overdue)}
                              </span>
                            ) : (
                              <span className="text-[#7aa5a0] text-xs">Nil</span>
                            )}
                          </td>

                          {/* Next Due Date */}
                          <td className="py-3.5 px-4 text-center text-xs">
                            {v.next_due_date ? (
                              <span className="font-mono text-[#fb7185] font-semibold">
                                {formatBusinessDate(v.next_due_date)}
                              </span>
                            ) : (
                              <span className="text-[#164e48]">—</span>
                            )}
                          </td>

                          {/* Last Transaction */}
                          <td className="py-3.5 px-4 text-center text-xs text-[#a0c4c0]">
                            {v.last_transaction_date ? formatBusinessDate(v.last_transaction_date) : '—'}
                          </td>

                          {/* Actions */}
                          <td className="py-3.5 px-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {canCreatePayment && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenPaymentModal(v.vendor_id)}
                                  className="px-2.5 py-1 bg-[#10b981]/15 hover:bg-[#10b981]/25 border border-[#10b981]/30 text-[#34d399] rounded-lg text-xs font-semibold transition flex items-center gap-1 shadow-sm cursor-pointer"
                                  title="Settle Supplier Bill"
                                >
                                  <Receipt className="w-3 h-3" />
                                  Settle
                                </button>
                              )}
                              <Link
                                to={`/suppliers/statement?vendor=${v.vendor_id}`}
                                className="px-2.5 py-1 bg-[#0c2e2a] hover:bg-[#12423c] border border-[#164e48] text-[#38d4c5] rounded-lg text-xs font-medium transition flex items-center gap-1"
                                title="View Supplier Statement"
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
      {/* TAB 2: PAYMENT SETTLEMENTS LOG                                      */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {activeTab === 'payments' && (
        <div className="space-y-4">
          {/* Filter Toolbar */}
          <div className="bg-[#031413]/85 backdrop-blur-md border border-[#164e48] rounded-2xl p-4 shadow-lg flex flex-col md:flex-row items-center justify-between gap-4 no-print">
            <div className="flex items-center gap-3 w-full md:w-auto flex-1">
              <div className="relative w-full md:max-w-md">
                <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#7aa5a0]" />
                <input
                  type="text"
                  value={paymentSearch}
                  onChange={(e) => setPaymentSearch(e.target.value)}
                  placeholder="Search payment #, supplier, or reference..."
                  className="w-full pl-10 pr-4 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-xs text-white placeholder-[#7aa5a0]/50 focus:outline-none focus:border-[#38d4c5]"
                />
                {paymentSearch && (
                  <button
                    onClick={() => setPaymentSearch('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#7aa5a0] hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setPaymentMethodFilter('all')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                    paymentMethodFilter === 'all'
                      ? 'bg-[#0d332e] text-[#38d4c5] border border-[#1b5e56]'
                      : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
                  }`}
                >
                  All Methods
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethodFilter('cash')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                    paymentMethodFilter === 'cash'
                      ? 'bg-[#0d332e] text-[#34d399] border border-[#1b5e56]'
                      : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
                  }`}
                >
                  Cash
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethodFilter('bank')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                    paymentMethodFilter === 'bank'
                      ? 'bg-[#042028] text-[#38bdf8] border border-[#0c4a6e]'
                      : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
                  }`}
                >
                  Bank
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethodFilter('cheque')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                    paymentMethodFilter === 'cheque'
                      ? 'bg-[#25103a] text-purple-300 border border-purple-500/40'
                      : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
                  }`}
                >
                  Cheque
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethodFilter('card')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                    paymentMethodFilter === 'card'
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
                Total Records: <strong>{filteredPayments.length}</strong>
              </span>
            </div>
          </div>

          {/* Payments Table */}
          <div className="bg-[#061e1c]/85 border border-[#164e48] rounded-2xl shadow-xl overflow-hidden backdrop-blur-md">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#031413] border-b border-[#164e48] text-[#8fa89e] uppercase tracking-wider font-semibold">
                    <th className="py-3.5 px-4">Payment #</th>
                    <th className="py-3.5 px-4">Date</th>
                    <th className="py-3.5 px-4">Supplier</th>
                    <th className="py-3.5 px-4">Branch</th>
                    <th className="py-3.5 px-4">Method</th>
                    <th className="py-3.5 px-4">Linked Bill</th>
                    <th className="py-3.5 px-4 text-right">Amount (LKR)</th>
                    <th className="py-3.5 px-4 text-center">Status</th>
                    <th className="py-3.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#164e48]/30">
                  {loadingHistory ? (
                    <tr>
                      <td colSpan={9} className="py-12 text-center text-[#7aa5a0]">
                        <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-[#38d4c5]" />
                        Loading supplier payment history...
                      </td>
                    </tr>
                  ) : filteredPayments.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-16 text-center">
                        <Receipt className="w-10 h-10 text-[#38d4c5]/40 mx-auto mb-2" />
                        <p className="text-base font-semibold text-white">No payment records found</p>
                        <p className="text-xs text-[#7aa5a0] mt-1">
                          Disbursed supplier settlements will appear here with complete audit trail.
                        </p>
                      </td>
                    </tr>
                  ) : (
                    filteredPayments.map((p) => {
                      const methodBadgeColor =
                        p.payment_method === 'cash'
                          ? 'bg-[#0d332e] text-[#34d399] border-[#1b5e56]'
                          : p.payment_method === 'bank'
                          ? 'bg-[#042028] text-[#38bdf8] border-[#0c4a6e]'
                          : p.payment_method === 'card'
                          ? 'bg-[#08232c] text-[#38d4c5] border-[#164e48]'
                          : 'bg-[#25103a] text-purple-300 border-purple-500/40'

                      return (
                        <tr key={p.id} className="hover:bg-[#0a2e2a]/50 transition-colors">
                          {/* Payment # */}
                          <td className="py-3.5 px-4 font-mono font-bold text-[#38d4c5] text-xs">
                            {p.payment_number}
                          </td>

                          {/* Date */}
                          <td className="py-3.5 px-4 font-mono text-xs text-[#a0c4c0]">
                            {formatBusinessDate(p.payment_date)}
                          </td>

                          {/* Supplier */}
                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-white">{p.vendor?.name || 'Supplier'}</div>
                            <div className="text-[11px] text-[#38d4c5] font-mono">
                              {p.vendor?.vendor_code}
                            </div>
                          </td>

                          {/* Branch */}
                          <td className="py-3.5 px-4 text-xs text-[#a0c4c0]">
                            {p.branch?.name || 'Main Branch'}
                          </td>

                          {/* Method */}
                          <td className="py-3.5 px-4">
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-semibold uppercase border ${methodBadgeColor}`}
                            >
                              {p.payment_method}
                            </span>
                          </td>

                          {/* Linked Bill */}
                          <td className="py-3.5 px-4 font-mono text-xs text-[#a0c4c0]">
                            {p.purchase?.purchase_number ? (
                              <span className="font-semibold text-white">{p.purchase.purchase_number}</span>
                            ) : (
                              <span className="italic text-[#7aa5a0]">On Account / Advance</span>
                            )}
                          </td>

                          {/* Amount */}
                          <td className="py-3.5 px-4 text-right font-mono font-bold text-emerald-400 text-sm">
                            {formatLkr(p.amount)}
                          </td>

                          {/* Status */}
                          <td className="py-3.5 px-4 text-center">
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                                p.status === 'posted'
                                  ? 'bg-[#0d332e] text-[#34d399] border-[#1b5e56]'
                                  : p.status === 'draft'
                                  ? 'bg-[#2a240c] text-amber-300 border-[#ca8a04]/40'
                                  : 'bg-[#1e0a0f] text-[#fb7185] border-[#5e1624]'
                              }`}
                            >
                              {p.status}
                            </span>
                          </td>

                          {/* Actions */}
                          <td className="py-3.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => setPrintedVoucher(p as unknown as SupplierPaymentHistoryItem)}
                              className="px-2.5 py-1 bg-[#0c2e2a] hover:bg-[#12423c] border border-[#164e48] text-[#38d4c5] rounded-lg text-xs font-semibold transition inline-flex items-center gap-1 shadow-sm cursor-pointer"
                              title="Print Payment Voucher"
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
      {/* MODAL: SETTLE SUPPLIER BILL DIALOG                                  */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {isPaymentModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto no-print">
          <div className="bg-[#031413] border border-[#164e48] rounded-2xl max-w-2xl w-full p-6 shadow-2xl space-y-5 text-white my-8">
            <div className="flex items-center justify-between border-b border-[#164e48] pb-4">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-[#0a2f2b] border border-[#164e48] rounded-xl text-[#38d4c5]">
                  <Receipt className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold">Settle Supplier Bill</h3>
                  <p className="text-xs text-[#7aa5a0]">
                    Disburse payment, record bank or cash transaction, and settle creditor balances
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsPaymentModalOpen(false)}
                className="p-1.5 rounded-lg text-[#7aa5a0] hover:text-white hover:bg-[#0c2e2a] transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleFormSubmit} className="space-y-4">
              {/* Supplier */}
              <div>
                <label className="block text-xs font-semibold text-[#8fa89e] mb-1">
                  Supplier Account <span className="text-[#fb7185]">*</span>
                </label>
                <select
                  value={selectedVendorId}
                  onChange={(e) => {
                    const vid = e.target.value
                    setSelectedVendorId(vid)
                    setSelectedPurchaseId('')
                    const v = payables?.find((item) => item.vendor_id === vid)
                    const nextAmt = v ? Math.max(0, Number(v.total_outstanding)) : 0
                    setAmount(nextAmt)
                    setChequeLines([
                      {
                        id: `chq-vp-${Date.now()}`,
                        chequeDate: paymentDate,
                        chequeNumber: '',
                        amount: nextAmt,
                        bankCode: '',
                        bankName: '',
                      },
                    ])
                  }}
                  className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:outline-none focus:border-[#38d4c5]"
                  required
                >
                  <option value="">-- Choose Supplier --</option>
                  {payables?.map((v) => (
                    <option key={v.vendor_id} value={v.vendor_id}>
                      {v.vendor_name} ({v.vendor_code}) — Due: {formatLkr(v.total_outstanding)}
                    </option>
                  ))}
                </select>
              </div>

              {/* Supplier Live Stats Banner */}
              {selectedVendor && (
                <div className="bg-[#061e1c] border border-[#164e48] rounded-xl p-3 flex items-center justify-between text-xs">
                  <div>
                    <span className="text-[#7aa5a0]">Total Outstanding:</span>{' '}
                    <strong className="text-amber-300 font-mono text-sm ml-1">
                      {formatLkr(selectedVendor.total_outstanding)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[#7aa5a0]">Overdue Amount:</span>{' '}
                    <strong className="text-[#fb7185] font-mono text-sm ml-1">
                      {formatLkr(selectedVendor.overdue_amount)}
                    </strong>
                  </div>
                </div>
              )}

              {/* Linked Purchase (Optional for non-cheque; cheque editor shows table directly) */}
              {selectedVendorId && paymentMethod !== 'cheque' && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-[#8fa89e]">
                      Apply to Specific Purchase Bill (Optional)
                    </label>
                    <span className="text-[11px] text-[#7aa5a0]">
                      Or leave for on-account general settlement
                    </span>
                  </div>
                  <select
                    value={selectedPurchaseId}
                    onChange={(e) => handlePurchaseSelect(e.target.value)}
                    className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:outline-none focus:border-[#38d4c5]"
                  >
                    <option value="">-- On Account / General Settlement (Oldest bills first) --</option>
                    {unpaidPurchases?.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.purchase_number} ({formatBusinessDate(p.purchase_date)}) — Due:{' '}
                        {formatLkr(p.balance_amount)} (Total: {formatLkr(p.grand_total)})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Payment Date & Method */}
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
                            if (mKey === 'cheque' && chequeLines.length === 0) {
                              setChequeLines([
                                {
                                  id: `chq-vp-${Date.now()}`,
                                  chequeDate: paymentDate,
                                  chequeNumber: '',
                                  amount: amount || Math.max(0, Number(selectedVendor?.total_outstanding || 0)),
                                  bankCode: '',
                                  bankName: '',
                                },
                              ])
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

              {/* OTHER Type Sub-Method Selector (Matching Shayan Kids Care) */}
              {paymentMethod === 'other' && (
                <div>
                  <label className="block text-xs font-semibold text-[#8fa89e] mb-1">
                    Type
                  </label>
                  <select
                    value={otherSubMethod}
                    onChange={(e) => setOtherSubMethod(e.target.value as 'other' | 'card' | 'online')}
                    className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:outline-none focus:border-[#38d4c5]"
                  >
                    <option value="other">Other</option>
                    <option value="card">Card</option>
                    <option value="online">Online Transfer</option>
                  </select>
                </div>
              )}

              {/* BANK Account Selector (Matching Shayan Kids Care) */}
              {paymentMethod === 'bank' && (
                <div>
                  <label className="block text-xs font-semibold text-[#8fa89e] mb-1">
                    Paying Bank Account <span className="text-[#fb7185]">*</span>
                  </label>
                  <select
                    value={bankAccountId}
                    onChange={(e) => setBankAccountId(e.target.value)}
                    className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:outline-none focus:border-[#38d4c5]"
                    required
                  >
                    <option value="">Select bank</option>
                    {bankAccounts?.map((ba) => (
                      <option key={ba.id} value={ba.id}>
                        {ba.bank_name ? `${ba.bank_name} - ` : ''}
                        {ba.account_name} ({ba.account_number})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Multi-Cheque Editor OR Standard Amount & Reference Inputs */}
              {paymentMethod === 'cheque' ? (
                <ChequePayablesEditor
                  cheques={chequeLines}
                  onChange={setChequeLines}
                  defaultDate={paymentDate}
                  totalOutstandingTarget={Math.max(0, Number(selectedVendor?.total_outstanding || 0))}
                  outstandingPurchases={(unpaidPurchases || []).map((p) => ({
                    id: p.id,
                    purchase_number: p.purchase_number,
                    purchase_date: p.purchase_date,
                    grand_total: Number(p.grand_total || 0),
                    paid_amount: Math.max(0, Number(p.grand_total || 0) - Number(p.balance_amount || 0)),
                    balance_amount: Number(p.balance_amount || 0),
                  }))}
                  selectedPurchaseId={selectedPurchaseId}
                  onSelectPurchaseId={(pid) => handlePurchaseSelect(pid)}
                  bankAccounts={bankAccounts || []}
                  selectedBankAccountId={bankAccountId}
                  onSelectBankAccountId={setBankAccountId}
                  usedChequeNumbers={usedChequeNumbers}
                />
              ) : (
                <>
                  {/* Amount & Reference */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-semibold text-[#8fa89e]">
                          Amount (LKR) <span className="text-[#fb7185]">*</span>
                        </label>
                        {selectedVendor && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setAmount(Math.max(0, Number(selectedVendor.total_outstanding)))}
                              className="text-[10px] text-[#38d4c5] hover:underline cursor-pointer"
                            >
                              Full Balance
                            </button>
                            {Number(selectedVendor.overdue_amount) > 0 && (
                              <button
                                type="button"
                                onClick={() => setAmount(Number(selectedVendor.overdue_amount))}
                                className="text-[10px] text-[#fb7185] hover:underline cursor-pointer"
                              >
                                Overdue Only
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={amount || ''}
                        onChange={(e) => setAmount(Number(e.target.value))}
                        placeholder="0.00"
                        className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white font-mono font-bold focus:outline-none focus:border-[#38d4c5]"
                        required
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#8fa89e] mb-1">
                        Reference
                      </label>
                      <input
                        type="text"
                        placeholder={
                          paymentMethod === 'bank'
                            ? 'Transfer / deposit slip ref'
                            : paymentMethod === 'other' && otherSubMethod === 'card'
                              ? 'Card slip / auth code'
                              : paymentMethod === 'other'
                                ? 'Payment reference / ID'
                                : 'Voucher or receipt memo'
                        }
                        value={referenceNumber}
                        onChange={(e) => setReferenceNumber(e.target.value)}
                        className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:outline-none focus:border-[#38d4c5]"
                      />
                    </div>
                  </div>
                </>
              )}

              {/* Notes */}
              <div>
                <label className="block text-xs font-semibold text-[#8fa89e] mb-1">
                  Settlement Remarks / Notes
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional payment notes..."
                  className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:outline-none focus:border-[#38d4c5]"
                />
              </div>

              {/* Modal Actions */}
              <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#164e48]">
                <button
                  type="button"
                  onClick={() => setIsPaymentModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-[#8fa89e] hover:text-white bg-[#061e1c] border border-[#164e48] transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    paymentMutation.isPending ||
                    !selectedVendorId ||
                    (paymentMethod === 'cheque' ? !isAllChequesValid : amount <= 0)
                  }
                  className="px-5 py-2 rounded-xl text-xs font-bold text-[#021110] bg-gradient-to-r from-[#10b981] to-[#059669] hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed shadow-md shadow-[#10b981]/20 flex items-center gap-2 transition cursor-pointer"
                >
                  {paymentMutation.isPending ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      Posting...
                    </>
                  ) : paymentMethod === 'cheque' ? (
                    'Save Cheque Payment'
                  ) : (
                    'Post Supplier Settlement'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* MODAL: PRINTABLE OFFICIAL VENDOR PAYMENT VOUCHER                    */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {printedVoucher && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto no-print">
          <div
            id="supplier-payment-voucher-printable"
            className="bg-white text-slate-900 rounded-2xl max-w-2xl w-full p-8 shadow-2xl my-8 space-y-6 print:p-0 print:m-0 print:shadow-none print:w-full"
          >
            {/* Action Bar (Hidden in Print) */}
            <div className="flex items-center justify-between border-b pb-4 no-print">
              <div className="flex items-center gap-2 text-slate-700">
                <Receipt className="w-5 h-5 text-teal-700" />
                <span className="font-bold text-sm">Vendor Payment Voucher Preview</span>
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
                <div className="inline-block px-3 py-1 bg-amber-50 border border-amber-300 rounded text-amber-900 text-xs font-bold uppercase tracking-wider">
                  Payment Voucher
                </div>
                <div className="text-xs text-slate-600 mt-2 space-y-0.5 font-mono">
                  <div>
                    Voucher #: <strong>{printedVoucher.payment_number}</strong>
                  </div>
                  <div>
                    Date: <strong>{formatBusinessDate(printedVoucher.payment_date)}</strong>
                  </div>
                </div>
              </div>
            </div>

            {/* Vendor Details Box */}
            <div className="grid grid-cols-2 gap-4 bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-xs">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Paid To (Supplier):
                </div>
                <div className="text-sm font-bold text-slate-900 mt-0.5">
                  {printedVoucher.vendor?.name || 'Supplier'}
                </div>
                <div className="text-slate-600 font-mono text-[11px]">
                  Code: {printedVoucher.vendor?.vendor_code}
                </div>
                {printedVoucher.vendor?.phone && (
                  <div className="text-slate-600 text-[11px]">Tel: {printedVoucher.vendor.phone}</div>
                )}
              </div>

              <div className="text-right">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Payment Details:
                </div>
                <div className="text-sm font-bold text-teal-900 uppercase mt-0.5">
                  {printedVoucher.payment_method}
                </div>
                {printedVoucher.reference_number && (
                  <div className="text-slate-600 text-[11px] font-mono">
                    Ref: {printedVoucher.reference_number}
                  </div>
                )}
                {printedVoucher.notes && (
                  <div className="text-slate-500 text-[11px] italic mt-0.5">
                    {printedVoucher.notes}
                  </div>
                )}
              </div>
            </div>

            {/* Bill Settlement Breakdown */}
            <div className="border border-slate-200 rounded-lg overflow-hidden text-xs">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-200 font-bold text-slate-700">
                    <th className="py-2 px-3">Linked Document</th>
                    <th className="py-2 px-3">Type</th>
                    <th className="py-2 px-3 text-right">Disbursed Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                  <tr>
                    <td className="py-2.5 px-3 font-semibold text-slate-900">
                      {printedVoucher.purchase?.purchase_number || 'General Supplier Account'}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">
                      {printedVoucher.purchase?.purchase_number ? 'Purchase Bill' : 'On-Account Advance'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold text-emerald-800">
                      {formatLkr(printedVoucher.amount)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Total Banner */}
            <div className="flex items-center justify-between bg-emerald-50 border border-emerald-300 rounded-xl p-4 font-mono">
              <span className="text-xs uppercase tracking-wider font-bold text-emerald-900">
                Total Amount Paid:
              </span>
              <span className="text-2xl font-black text-emerald-900">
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
                <div className="text-[10px] text-slate-400">Accounts Payable Officer</div>
              </div>
              <div className="space-y-1 text-center">
                <div>Approved By: _________________________</div>
                <div className="text-[10px] text-slate-400">Finance Manager</div>
              </div>
              <div className="space-y-1 text-right">
                <div>Receiver Signature: _________________________</div>
                <div className="text-[10px] text-slate-400">Supplier Acknowledgement</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── PRINTABLE LAYOUT 1: VENDOR PAYABLES SCHEDULE ─────────────────── */}
      <div id="vendor-payables-register-printable" className="hidden">
        <div style={{ fontFamily: 'Arial, sans-serif', color: '#000', padding: '10mm', fontSize: '10px' }}>
          <div style={{ borderBottom: '2px solid #000', paddingBottom: '10px', marginBottom: '15px' }}>
            <h1 style={{ fontSize: '18px', fontWeight: 'bold', margin: 0 }}>BABY BLOOM (PVT) LTD</h1>
            <h2 style={{ fontSize: '13px', margin: '4px 0 0 0', textTransform: 'uppercase' }}>
              Vendor Payables &amp; Creditor Aging Schedule
            </h2>
            <div style={{ fontSize: '10px', color: '#555', marginTop: '2px' }}>
              Generated on {new Date().toLocaleString()} &bull; Total Creditors: {filteredPayables.length}
            </div>
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '9px' }}>
            <thead>
              <tr style={{ background: '#f0f0f0', borderTop: '1px solid #000', borderBottom: '1px solid #000' }}>
                <th style={{ padding: '6px', textAlign: 'left' }}>Supplier Name</th>
                <th style={{ padding: '6px', textAlign: 'left' }}>Code</th>
                <th style={{ padding: '6px', textAlign: 'left' }}>Phone</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Total Outstanding</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Overdue Amount</th>
                <th style={{ padding: '6px', textAlign: 'center' }}>Next Due Date</th>
                <th style={{ padding: '6px', textAlign: 'center' }}>Last Transaction</th>
              </tr>
            </thead>
            <tbody>
              {filteredPayables.map((v) => (
                <tr key={v.vendor_id} style={{ borderBottom: '1px solid #ddd' }}>
                  <td style={{ padding: '5px 6px', fontWeight: 'bold' }}>{v.vendor_name}</td>
                  <td style={{ padding: '5px 6px', fontFamily: 'monospace' }}>{v.vendor_code}</td>
                  <td style={{ padding: '5px 6px' }}>{v.phone || '—'}</td>
                  <td style={{ padding: '5px 6px', textAlign: 'right', fontWeight: 'bold' }}>
                    {formatLkr(v.total_outstanding)}
                  </td>
                  <td style={{ padding: '5px 6px', textAlign: 'right', color: Number(v.overdue_amount || 0) > 0 ? '#b91c1c' : '#000' }}>
                    {Number(v.overdue_amount || 0) > 0 ? formatLkr(v.overdue_amount) : 'Nil'}
                  </td>
                  <td style={{ padding: '5px 6px', textAlign: 'center' }}>
                    {v.next_due_date ? formatBusinessDate(v.next_due_date) : '—'}
                  </td>
                  <td style={{ padding: '5px 6px', textAlign: 'center' }}>
                    {v.last_transaction_date ? formatBusinessDate(v.last_transaction_date) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr style={{ borderTop: '2px solid #000', borderBottom: '2px solid #000', background: '#fafafa', fontWeight: 'bold' }}>
                <td colSpan={3} style={{ padding: '8px', textAlign: 'right' }}>TOTAL PAYABLES:</td>
                <td style={{ padding: '8px', textAlign: 'right' }}>
                  {formatLkr(filteredPayables.reduce((s, v) => s + (Number(v.total_outstanding) || 0), 0))}
                </td>
                <td style={{ padding: '8px', textAlign: 'right', color: '#b91c1c' }}>
                  {formatLkr(filteredPayables.reduce((s, v) => s + (Number(v.overdue_amount) || 0), 0))}
                </td>
                <td colSpan={2}></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* ── PRINTABLE LAYOUT 2: SUPPLIER PAYMENTS REGISTER ────────────────── */}
      <div id="supplier-payments-register-printable" className="hidden">
        <div style={{ fontFamily: 'Arial, sans-serif', color: '#000', padding: '10mm', fontSize: '10px' }}>
          <div style={{ borderBottom: '2px solid #000', paddingBottom: '10px', marginBottom: '15px' }}>
            <h1 style={{ fontSize: '18px', fontWeight: 'bold', margin: 0 }}>BABY BLOOM (PVT) LTD</h1>
            <h2 style={{ fontSize: '13px', margin: '4px 0 0 0', textTransform: 'uppercase' }}>
              Supplier Payments Register &amp; Disbursement Log
            </h2>
            <div style={{ fontSize: '10px', color: '#555', marginTop: '2px' }}>
              Generated on {new Date().toLocaleString()} &bull; Total Disbursements: {filteredPayments.length}
            </div>
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '9px' }}>
            <thead>
              <tr style={{ background: '#f0f0f0', borderTop: '1px solid #000', borderBottom: '1px solid #000' }}>
                <th style={{ padding: '6px', textAlign: 'left' }}>Payment #</th>
                <th style={{ padding: '6px', textAlign: 'left' }}>Date</th>
                <th style={{ padding: '6px', textAlign: 'left' }}>Supplier</th>
                <th style={{ padding: '6px', textAlign: 'left' }}>Branch</th>
                <th style={{ padding: '6px', textAlign: 'left' }}>Method</th>
                <th style={{ padding: '6px', textAlign: 'left' }}>Linked Bill</th>
                <th style={{ padding: '6px', textAlign: 'center' }}>Status</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Amount (LKR)</th>
              </tr>
            </thead>
            <tbody>
              {filteredPayments.map((p) => (
                <tr key={p.id} style={{ borderBottom: '1px solid #ddd' }}>
                  <td style={{ padding: '5px 6px', fontFamily: 'monospace', fontWeight: 'bold' }}>{p.payment_number}</td>
                  <td style={{ padding: '5px 6px' }}>{formatBusinessDate(p.payment_date)}</td>
                  <td style={{ padding: '5px 6px', fontWeight: 'bold' }}>{p.vendor?.name} ({p.vendor?.vendor_code})</td>
                  <td style={{ padding: '5px 6px' }}>{p.branch?.name || 'Main Branch'}</td>
                  <td style={{ padding: '5px 6px', textTransform: 'uppercase' }}>{p.payment_method}</td>
                  <td style={{ padding: '5px 6px' }}>{p.purchase?.purchase_number || 'On Account'}</td>
                  <td style={{ padding: '5px 6px', textAlign: 'center', textTransform: 'uppercase' }}>{p.status}</td>
                  <td style={{ padding: '5px 6px', textAlign: 'right', fontWeight: 'bold' }}>{formatLkr(p.amount)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr style={{ borderTop: '2px solid #000', borderBottom: '2px solid #000', background: '#fafafa', fontWeight: 'bold' }}>
                <td colSpan={7} style={{ padding: '8px', textAlign: 'right' }}>TOTAL DISBURSEMENTS:</td>
                <td style={{ padding: '8px', textAlign: 'right' }}>
                  {formatLkr(filteredPayments.reduce((s, p) => s + (Number(p.amount) || 0), 0))}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  )
}
export default VendorPayablesPage
