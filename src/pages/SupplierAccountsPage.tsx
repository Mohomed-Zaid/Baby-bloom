import React, { useState, useMemo, useEffect, useCallback } from 'react'
import { Link, useSearchParams, useLocation, useParams, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Truck,
  Search,
  DollarSign,
  Clock,
  Printer,
  FileText,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Plus,
  Eye,
  Receipt,
  Download,
  Building2,
  CreditCard,
  X,
  RefreshCw,
  Phone,
  Mail,
  Scale,
  AlertTriangle,
  FileSpreadsheet,
  Check,
  Send,
  Boxes,
  Banknote,
  Landmark,
  ArrowUpRight,
  TrendingDown,
  Layers,
} from 'lucide-react'
import {
  listSupplierBalances,
  listSupplierStatement,
  listSupplierPayments,
  paymentAction,
  getSupplierAgingBreakdown,
  type SupplierAgingRow,
} from '../services/purchasing'
import {
  fetchUnpaidVendorPurchases,
  createAndPostSupplierPayment,
  fetchBankAccountsLookup,
  fetchSupplierAccountDetail,
} from '../services/financeService'
import { createCheque, fetchCheques } from '../services/bankingService'
import { fetchBranchesLookup } from '../services/orderService'
import {
  ChequePayablesEditor,
  type ChequePayableLine,
} from '../components/purchasing/ChequePayablesEditor'
import { SupplierDetailView } from '../components/purchasing/SupplierDetailView'
import {
  findDuplicateChequeNumbers,
  isChequeLineValid,
  validateChequeLines,
} from '../lib/sriLankaBanks'
import { formatLkr } from '../lib/currency'
import { colomboNow, formatBusinessDate } from '../lib/dates'
import { getErrorMessage } from '../lib/errors'
import { useAuthStore } from '../stores/authStore'
import { useBranchStore } from '../stores/branchStore'
import { permissions } from '../config/permissions'
import type { PaymentMethod, PurchasePayment, SupplierBalance, SupplierStatement } from '../types/purchasing'

interface SupplierAccountsPageProps {
  mode?: 'balances' | 'statement' | 'payments'
}

type ActiveTabType = 'balances' | 'aging' | 'statement' | 'payments'
type PrintModeType = 'statement' | 'register' | 'voucher'

export function SupplierAccountsPage({ mode = 'balances' }: SupplierAccountsPageProps) {
  const queryClient = useQueryClient()
  const location = useLocation()
  const navigate = useNavigate()
  const { vendorId: routeVendorId } = useParams<{ vendorId?: string }>()
  const [searchParams] = useSearchParams()
  const activeBranchId = useBranchStore((s) => s.branchId)
  const userPermissions = useAuthStore((s) => s.user?.permissions)

  // Detailed Single-Supplier View State
  const [viewingVendorId, setViewingVendorId] = useState<string>(() => routeVendorId || '')
  useEffect(() => {
    setViewingVendorId(routeVendorId || '')
  }, [routeVendorId])

  const supplierDetailQuery = useQuery({
    queryKey: ['supplier-account-detail', viewingVendorId],
    queryFn: () => fetchSupplierAccountDetail(viewingVendorId),
    enabled: !!viewingVendorId,
  })

  const supplierBalancesBasePath = location.pathname.includes('/finance/supplier-balances')
    ? '/finance/supplier-balances'
    : '/suppliers/balances'

  const openSupplierDetailView = (vid: string) => {
    setViewingVendorId(vid)
    navigate(`${supplierBalancesBasePath}/${vid}`)
  }

  const closeSupplierDetailView = () => {
    setViewingVendorId('')
    navigate(supplierBalancesBasePath)
  }

  const canCreatePayment = userPermissions?.includes(permissions.supplierPaymentsCreate) ?? true
  const canPostPayment = userPermissions?.includes(permissions.supplierPaymentsPost) ?? true
  const canReversePayment = userPermissions?.includes(permissions.supplierPaymentsReverse) ?? true

  // URL Query Sync
  const urlVendor = searchParams.get('vendor') || searchParams.get('id')

  // ── Route-Aware Active Tab ───────────────────────────────────────────────────
  const resolveTabFromRoute = useCallback((): ActiveTabType => {
    if (location.pathname.includes('/statement') || mode === 'statement') {
      return 'statement'
    }
    if (location.pathname.includes('/supplier-payments') || mode === 'payments') {
      return 'payments'
    }
    return 'balances'
  }, [location.pathname, mode])

  const [activeTab, setActiveTab] = useState<ActiveTabType>(resolveTabFromRoute)

  useEffect(() => {
    setActiveTab(resolveTabFromRoute())
  }, [resolveTabFromRoute])

  // ── Filter States for Balances (Tab 1) ────────────────────────────────────────
  const [searchQuery, setSearchQuery] = useState('')
  const [balanceFilter, setBalanceFilter] = useState<'all' | 'outstanding' | 'overdue' | 'settled' | 'advance'>('all')

  // ── Filter States for Statement (Tab 3) ──────────────────────────────────────
  const [selectedVendorId, setSelectedVendorId] = useState<string>(urlVendor || '')
  const [vendorDirectorySearch, setVendorDirectorySearch] = useState('')
  const [statementDateFrom, setStatementDateFrom] = useState(colomboNow().subtract(30, 'day').format('YYYY-MM-DD'))
  const [statementDateTo, setStatementDateTo] = useState(colomboNow().format('YYYY-MM-DD'))
  const [statementBranchId, setStatementBranchId] = useState<string>('')
  const [statementEntryType, setStatementEntryType] = useState<string>('')
  const [statementOutstandingOnly, setStatementOutstandingOnly] = useState<boolean>(false)

  // ── Filter States for Payments (Tab 4) ───────────────────────────────────────
  const [paymentSearch, setPaymentSearch] = useState('')
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<string>('all')

  // ── Modals & Quick Actions ───────────────────────────────────────────────────
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false)
  const [paymentVendor, setPaymentVendor] = useState<SupplierBalance | null>(null)
  const [paymentBranchId, setPaymentBranchId] = useState(activeBranchId || '')
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'cheque' | 'bank' | 'other'>('cash')
  const [otherSubMethod, setOtherSubMethod] = useState<'other' | 'card' | 'online'>('other')
  const [paymentDate, setPaymentDate] = useState(colomboNow().format('YYYY-MM-DD'))
  const [paymentAmount, setPaymentAmount] = useState<number>(0)
  const [paymentBankAccountId, setPaymentBankAccountId] = useState('')
  const [paymentReferenceNumber, setPaymentReferenceNumber] = useState('')
  const [paymentNotes, setPaymentNotes] = useState('')
  const [selectedPurchaseId, setSelectedPurchaseId] = useState<string>('')
  const [chequeLines, setChequeLines] = useState<ChequePayableLine[]>([])

  // Printable Modes & Drawers
  const [printMode, setPrintMode] = useState<PrintModeType>('statement')
  const [printStatementVendor, setPrintStatementVendor] = useState<SupplierBalance | null>(null)
  const [inspectingPayment, setInspectingPayment] = useState<PurchasePayment | null>(null)
  const [inspectingStatementEntry, setInspectingStatementEntry] = useState<SupplierStatement | null>(null)

  // Toast
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null)
  const showToast = (text: string, type: 'success' | 'error' | 'info' = 'success') => {
    setToastMessage({ text, type })
    setTimeout(() => setToastMessage(null), 3500)
  }

  // ── Queries ──────────────────────────────────────────────────────────────────
  const branchesQuery = useQuery({
    queryKey: ['lookup', 'branches'],
    queryFn: fetchBranchesLookup,
  })

  const bankAccountsQuery = useQuery({
    queryKey: ['lookup', 'bank-accounts'],
    queryFn: fetchBankAccountsLookup,
  })

  // Supplier Balances Main List
  const balancesQuery = useQuery({
    queryKey: ['supplier-balances-list', searchQuery],
    queryFn: () => listSupplierBalances(searchQuery),
  })

  // Supplier Aging Matrix
  const agingQuery = useQuery({
    queryKey: ['supplier-aging-matrix', searchQuery],
    queryFn: () => getSupplierAgingBreakdown(searchQuery),
  })

  // Auto-select first supplier when none selected
  useEffect(() => {
    if (!selectedVendorId && balancesQuery.data && balancesQuery.data.length > 0) {
      const firstWithBalance = balancesQuery.data.find((v) => Number(v.total_outstanding) > 0) || balancesQuery.data[0]
      if (firstWithBalance) {
        setSelectedVendorId(firstWithBalance.vendor_id)
      }
    }
  }, [balancesQuery.data, selectedVendorId])

  // Selected Vendor Statement List
  const statementQuery = useQuery({
    queryKey: [
      'supplier-statement-ledger',
      selectedVendorId,
      statementDateFrom,
      statementDateTo,
      statementBranchId,
      statementEntryType,
      statementOutstandingOnly,
    ],
    queryFn: () =>
      selectedVendorId
        ? listSupplierStatement(
            selectedVendorId,
            statementDateFrom || undefined,
            statementDateTo || undefined,
            statementBranchId || undefined,
            statementEntryType || undefined,
            statementOutstandingOnly
          )
        : [],
    enabled: !!selectedVendorId,
  })

  // Unpaid Purchases for Payment Allocation
  const unpaidPurchasesQuery = useQuery({
    queryKey: ['unpaid-purchases-for-payment', paymentVendor?.vendor_id],
    queryFn: () => (paymentVendor ? fetchUnpaidVendorPurchases(paymentVendor.vendor_id) : []),
    enabled: !!paymentVendor && isPaymentModalOpen,
  })

  // Supplier Payments History (Tab 4)
  const paymentsQuery = useQuery({
    queryKey: ['supplier-payments-history-list'],
    queryFn: listSupplierPayments,
  })

  // Existing Outbound Cheques (for duplicate cheque prevention matching Shayan Kids Care)
  const outboundChequesQuery = useQuery({
    queryKey: ['outbound-cheques-lookup'],
    queryFn: () => fetchCheques({ direction: 'outbound' }),
    enabled: isPaymentModalOpen,
  })

  const usedChequeNumbers = useMemo(() => {
    const used = new Set<string>()
    for (const c of outboundChequesQuery.data || []) {
      if (c.cheque_number && c.status !== 'cancelled') {
        used.add(String(c.cheque_number).trim())
      }
    }
    for (const p of paymentsQuery.data || []) {
      if (p.payment_method === 'cheque' && p.status !== 'reversed' && p.reference_number) {
        used.add(String(p.reference_number).trim())
      }
    }
    return used
  }, [outboundChequesQuery.data, paymentsQuery.data])

  const isAllChequesValid = useMemo(() => {
    if (chequeLines.length === 0) return false
    const dupes = findDuplicateChequeNumbers(chequeLines.map((c) => c.chequeNumber))
    if (dupes.size > 0) return false
    return chequeLines.every((c) => isChequeLineValid(c, usedChequeNumbers))
  }, [chequeLines, usedChequeNumbers])

  // ── Filtered Balances ────────────────────────────────────────────────────────
  const filteredBalances = useMemo(() => {
    if (!balancesQuery.data) return []
    return balancesQuery.data.filter((v) => {
      if (balanceFilter === 'outstanding' && Number(v.total_outstanding) <= 0) return false
      if (balanceFilter === 'overdue' && Number(v.overdue_amount) <= 0) return false
      if (balanceFilter === 'settled' && Number(v.total_outstanding) !== 0) return false
      if (balanceFilter === 'advance' && Number(v.total_outstanding) >= 0) return false
      return true
    })
  }, [balancesQuery.data, balanceFilter])

  // ── Filtered Payments ────────────────────────────────────────────────────────
  const filteredPayments = useMemo(() => {
    if (!paymentsQuery.data) return []
    return paymentsQuery.data.filter((p) => {
      if (paymentStatusFilter !== 'all' && p.status !== paymentStatusFilter) return false
      if (paymentSearch.trim()) {
        const s = paymentSearch.toLowerCase().trim()
        const matchesNo = p.payment_number?.toLowerCase().includes(s)
        const matchesVendor = p.vendor_name?.toLowerCase().includes(s) || p.vendor_code?.toLowerCase().includes(s)
        const matchesRef = p.reference_number?.toLowerCase().includes(s)
        if (!matchesNo && !matchesVendor && !matchesRef) return false
      }
      return true
    })
  }, [paymentsQuery.data, paymentStatusFilter, paymentSearch])

  // ── Filtered Supplier Directory (for Statement Tab left bar) ─────────────────
  const filteredDirectorySuppliers = useMemo(() => {
    const list = balancesQuery.data || []
    if (!vendorDirectorySearch.trim()) return list
    const q = vendorDirectorySearch.toLowerCase().trim()
    return list.filter(
      (v) =>
        v.vendor_name.toLowerCase().includes(q) ||
        v.vendor_code.toLowerCase().includes(q) ||
        (v.phone && v.phone.toLowerCase().includes(q))
    )
  }, [balancesQuery.data, vendorDirectorySearch])

  // ── KPI Metrics ──────────────────────────────────────────────────────────────
  const metrics = useMemo(() => {
    const list = balancesQuery.data || []
    let totalOutstanding = 0
    let totalOverdue = 0
    let suppliersWithBalance = 0
    let totalAdvance = 0
    let totalPurchases = 0
    let totalPaymentsDisbursed = 0

    for (const v of list) {
      const out = Number(v.total_outstanding || 0)
      const ov = Number(v.overdue_amount || 0)
      totalPurchases += Number(v.purchase_balance || 0)
      totalPaymentsDisbursed += Number(v.payment_balance || 0)
      if (out > 0) {
        totalOutstanding += out
        suppliersWithBalance++
      } else if (out < 0) {
        totalAdvance += Math.abs(out)
      }
      if (ov > 0) {
        totalOverdue += ov
      }
    }

    const agingList = agingQuery.data || []
    const b0_30 = agingList.reduce((s, r) => s + r.bucket_0_30, 0)
    const b31_60 = agingList.reduce((s, r) => s + r.bucket_31_60, 0)
    const b61_90 = agingList.reduce((s, r) => s + r.bucket_61_90, 0)
    const b90_plus = agingList.reduce((s, r) => s + r.bucket_90_plus, 0)
    const grossAgingSum = Math.max(1, b0_30 + b31_60 + b61_90 + b90_plus)

    return {
      totalOutstanding,
      totalOverdue,
      suppliersWithBalance,
      totalAdvance,
      totalPurchases,
      totalPaymentsDisbursed,
      totalSuppliers: list.length,
      b0_30,
      b31_60,
      b61_90,
      b90_plus,
      grossAgingSum,
    }
  }, [balancesQuery.data, agingQuery.data])

  // ── Active Selected Vendor for Statement ─────────────────────────────────────
  const currentStatementVendor = useMemo(() => {
    return balancesQuery.data?.find((v) => v.vendor_id === selectedVendorId) || null
  }, [balancesQuery.data, selectedVendorId])

  const currentStatementAging = useMemo(() => {
    return agingQuery.data?.find((r) => r.vendor_id === selectedVendorId) || null
  }, [agingQuery.data, selectedVendorId])

  // ── Statement Summary ────────────────────────────────────────────────────────
  const statementSummary = useMemo(() => {
    const list = statementQuery.data || []
    let totalDebit = 0
    let totalCredit = 0
    let closingBalance = 0

    for (const row of list) {
      totalDebit += Number(row.debit_amount || 0)
      totalCredit += Number(row.credit_amount || 0)
      closingBalance = Number(row.running_balance || 0)
    }

    return { totalDebit, totalCredit, closingBalance, entryCount: list.length }
  }, [statementQuery.data])

  // ── Open Payment Settlement Modal ────────────────────────────────────────────
  const handleOpenPaymentModal = (vendor?: SupplierBalance) => {
    const today = colomboNow().format('YYYY-MM-DD')
    const initialAmt = vendor ? Math.max(0, Number(vendor.total_outstanding)) : 0
    if (vendor) {
      setPaymentVendor(vendor)
      setPaymentAmount(initialAmt)
    } else {
      setPaymentVendor(null)
      setPaymentAmount(0)
    }
    setPaymentBranchId(activeBranchId || (branchesQuery.data?.[0]?.id ?? 'branch-colombo'))
    setPaymentMethod('cash')
    setOtherSubMethod('other')
    setPaymentDate(today)
    setPaymentBankAccountId('')
    setPaymentReferenceNumber('')
    setPaymentNotes('')
    setSelectedPurchaseId('')
    setChequeLines([
      {
        id: `chq-init-${Date.now()}`,
        chequeDate: today,
        chequeNumber: '',
        amount: initialAmt,
        bankCode: '',
        bankName: '',
      },
    ])
    setIsPaymentModalOpen(true)
  }

  // ── Post Supplier Payment Mutation ───────────────────────────────────────────
  const postPaymentMutation = useMutation({
    mutationFn: async () => {
      if (!paymentVendor) throw new Error('Please select a supplier.')
      if (!paymentBranchId) throw new Error('Please select a branch.')

      if (paymentMethod === 'cheque') {
        const validation = validateChequeLines(chequeLines, usedChequeNumbers)
        if (!validation.valid) {
          throw new Error(validation.error || 'Please check cheque details.')
        }

        let lastRes: Awaited<ReturnType<typeof createAndPostSupplierPayment>> | null = null
        for (const line of chequeLines) {
          // Register each issued cheque first as Outbound so Banking & Payable Cheques keep exact bank name & maturity date
          const createdCheque = await createCheque({
            branch_id: paymentBranchId,
            direction: 'outbound',
            bank_account_id: paymentBankAccountId || undefined,
            cheque_number: line.chequeNumber.trim(),
            payee_payor_name: paymentVendor.vendor_name,
            bank_name: line.bankName.trim() || undefined,
            amount: Number(line.amount),
            issue_date: paymentDate,
            due_date: line.chequeDate || paymentDate,
            notes:
              paymentNotes ||
              `Supplier settlement (${line.bankCode ? `Bank ${line.bankCode}` : 'Cheque'})`,
          }).catch(() => null)

          lastRes = await createAndPostSupplierPayment({
            branch_id: paymentBranchId,
            vendor_id: paymentVendor.vendor_id,
            purchase_id: selectedPurchaseId || undefined,
            payment_date: line.chequeDate || paymentDate,
            payment_method: 'cheque',
            amount: Number(line.amount),
            bank_account_id: paymentBankAccountId || undefined,
            cheque_id: createdCheque?.id,
            reference_number: line.chequeNumber.trim(),
            notes:
              paymentNotes ||
              `Payable cheque ${line.chequeNumber.trim()}${line.bankName ? ` (${line.bankName})` : ''} for ${paymentVendor.vendor_name}`,
          })
        }

        return lastRes
      }

      if (paymentAmount <= 0) throw new Error('Payment amount must be greater than zero.')
      if (paymentMethod === 'bank' && !paymentBankAccountId) {
        throw new Error('Please select a bank account for bank transfer.')
      }

      const resolvedMethod: PaymentMethod =
        paymentMethod === 'other'
          ? otherSubMethod === 'card'
            ? 'card'
            : 'online'
          : paymentMethod
      const methodLabel =
        paymentMethod === 'other' && otherSubMethod === 'other' ? '[Other] ' : ''

      return await createAndPostSupplierPayment({
        branch_id: paymentBranchId,
        vendor_id: paymentVendor.vendor_id,
        purchase_id: selectedPurchaseId || undefined,
        payment_date: paymentDate,
        payment_method: resolvedMethod,
        amount: paymentAmount,
        bank_account_id: paymentBankAccountId || undefined,
        reference_number: paymentReferenceNumber || undefined,
        notes:
          paymentNotes ||
          `${methodLabel}Supplier settlement for ${paymentVendor.vendor_name}`,
      })
    },
    onSuccess: (res) => {
      showToast(`Supplier payment ${res?.document_number || 'posted'} successfully!`, 'success')
      setIsPaymentModalOpen(false)
      setPaymentVendor(null)
      queryClient.invalidateQueries({ queryKey: ['supplier-balances-list'] })
      queryClient.invalidateQueries({ queryKey: ['supplier-aging-matrix'] })
      queryClient.invalidateQueries({ queryKey: ['supplier-statement-ledger'] })
      queryClient.invalidateQueries({ queryKey: ['supplier-payments-history-list'] })
      queryClient.invalidateQueries({ queryKey: ['supplier-account-detail'] })
      queryClient.invalidateQueries({ queryKey: ['outbound-cheques-lookup'] })
      queryClient.invalidateQueries({ queryKey: ['cheques'] })
      queryClient.invalidateQueries({ queryKey: ['executive-dashboard'] })
    },
    onError: (err) => showToast(getErrorMessage(err), 'error'),
  })

  // ── Payment Action (Post / Reverse) Mutation ─────────────────────────────────
  const paymentActionMutation = useMutation({
    mutationFn: async ({ action, row }: { action: 'post' | 'reverse'; row: PurchasePayment }) => {
      let reason = ''
      if (action === 'reverse') {
        const inputReason = window.prompt('Please enter a mandatory reversal reason:')
        if (!inputReason || !inputReason.trim()) {
          throw new Error('Reversal reason is required.')
        }
        reason = inputReason.trim()
      }
      return await paymentAction(action, row.id, reason)
    },
    onSuccess: (res, variables) => {
      showToast(
        variables.action === 'reverse'
          ? `Payment reversed. Reversal entry ${res.document_number} posted.`
          : `Payment ${res.document_number} posted to ledger.`,
        'success'
      )
      queryClient.invalidateQueries({ queryKey: ['supplier-payments-history-list'] })
      queryClient.invalidateQueries({ queryKey: ['supplier-balances-list'] })
      queryClient.invalidateQueries({ queryKey: ['supplier-aging-matrix'] })
      queryClient.invalidateQueries({ queryKey: ['supplier-statement-ledger'] })
      queryClient.invalidateQueries({ queryKey: ['supplier-account-detail'] })
    },
    onError: (err) => showToast(getErrorMessage(err), 'error'),
  })

  // ── Quick View Statement for a vendor ────────────────────────────────────────
  const handleViewVendorStatement = (vendor: SupplierBalance) => {
    setSelectedVendorId(vendor.vendor_id)
    setActiveTab('statement')
  }

  // ── Print Handlers ───────────────────────────────────────────────────────────
  const handlePrintStatement = (vendor?: SupplierBalance) => {
    if (vendor) {
      setPrintStatementVendor(vendor)
    } else if (currentStatementVendor) {
      setPrintStatementVendor(currentStatementVendor)
    }
    setPrintMode('statement')
    setTimeout(() => window.print(), 120)
  }

  const handlePrintBalancesRegister = () => {
    setPrintMode('register')
    setTimeout(() => window.print(), 120)
  }

  const handlePrintPaymentVoucher = (p: PurchasePayment) => {
    setInspectingPayment(p)
    setPrintMode('voucher')
    setTimeout(() => window.print(), 140)
  }

  // ── Export CSV for Statement ─────────────────────────────────────────────────
  const handleExportStatementCsv = () => {
    const rows = statementQuery.data || []
    if (rows.length === 0) return

    const venName = currentStatementVendor ? currentStatementVendor.vendor_name : 'Supplier'
    const headers = [
      'Date',
      'Reference Number',
      'Transaction Type',
      'Debit (Payments / Returns)',
      'Credit (Purchases / Invoices)',
      'Running Balance',
      'Due Date',
      'Overdue',
      'Branch',
      'User',
      'Remarks',
    ]

    const csvRows = rows.map((r) => [
      r.entry_date,
      `"${r.reference_number || ''}"`,
      r.entry_type,
      Number(r.debit_amount || 0).toFixed(2),
      Number(r.credit_amount || 0).toFixed(2),
      Number(r.running_balance || 0).toFixed(2),
      r.due_date || '',
      r.overdue ? 'YES' : 'NO',
      `"${r.branch_name || ''}"`,
      `"${r.created_user || ''}"`,
      `"${(r.notes || '').replace(/"/g, '""')}"`,
    ])

    const csvContent = [headers.join(','), ...csvRows.map((r) => r.join(','))].join('\n')
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `Supplier_Statement_${venName.replace(/\s+/g, '_')}_${colomboNow().format('YYYYMMDD')}.csv`
    a.click()
    URL.revokeObjectURL(url)
    showToast(`Exported statement for ${venName}`, 'success')
  }

  const handleExportBalancesCsv = () => {
    const rows = filteredBalances
    if (rows.length === 0) return

    const headers = [
      'Supplier Code',
      'Supplier Name',
      'Phone',
      'Email',
      'Opening Balance (LKR)',
      'Purchases (LKR)',
      'Returns (LKR)',
      'Payments (LKR)',
      'Net Outstanding Payable (LKR)',
      'Overdue (LKR)',
      'Advance (LKR)',
      'Next Due Date',
    ]

    const csvRows = rows.map((v) => [
      v.vendor_code,
      `"${v.vendor_name.replace(/"/g, '""')}"`,
      v.phone || '',
      v.email || '',
      Number(v.opening_balance || 0).toFixed(2),
      Number(v.purchase_balance || 0).toFixed(2),
      Number(v.purchase_return_balance || 0).toFixed(2),
      Number(v.payment_balance || 0).toFixed(2),
      Number(v.total_outstanding || 0).toFixed(2),
      Number(v.overdue_amount || 0).toFixed(2),
      Number(v.supplier_advance || 0).toFixed(2),
      v.next_due_date || '',
    ])

    const csvContent = [headers.join(','), ...csvRows.map((r) => r.join(','))].join('\n')
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `BabyBloom_Supplier_Balances_${colomboNow().format('YYYYMMDD')}.csv`
    a.click()
    URL.revokeObjectURL(url)
    showToast(`Exported ${rows.length} supplier balance records`, 'success')
  }

  const applyDatePreset = (days: number | null) => {
    if (days === null) {
      setStatementDateFrom('')
      setStatementDateTo('')
      return
    }
    setStatementDateFrom(colomboNow().subtract(days, 'day').format('YYYY-MM-DD'))
    setStatementDateTo(colomboNow().format('YYYY-MM-DD'))
  }

  return (
    <div
      className="min-h-screen text-[#e2f1ef] p-6 space-y-6"
      style={{
        background: 'radial-gradient(circle at 50% 20%, #0e3b37 0%, #082321 55%, #031413 100%)',
      }}
    >
      {/* ── TOAST ALERT ──────────────────────────────────────────────────────── */}
      {toastMessage && (
        <div
          className={`fixed top-4 right-4 z-50 px-4 py-3 rounded-xl border shadow-2xl flex items-center gap-3 transition-all duration-300 no-print ${
            toastMessage.type === 'error'
              ? 'bg-[#1e0a0f] border-[#5e1624] text-[#f43f5e]'
              : toastMessage.type === 'info'
              ? 'bg-[#062320] border-[#164e48] text-[#38d4c5]'
              : 'bg-[#062320] border-[#164e48] text-[#34d399]'
          }`}
        >
          {toastMessage.type === 'error' ? (
            <AlertCircle className="w-5 h-5 shrink-0" />
          ) : (
            <CheckCircle2 className="w-5 h-5 shrink-0" />
          )}
          <span className="text-sm font-medium">{toastMessage.text}</span>
          <button onClick={() => setToastMessage(null)} className="ml-2 text-[#7aa5a0] hover:text-white">
            <X size={14} />
          </button>
        </div>
      )}

      {/* ── SUB-NAVIGATION BAR ─────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#041917]/90 border border-[#164e48] rounded-xl px-4 py-2.5 backdrop-blur-md no-print">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/suppliers/balances"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs transition-all ${
              activeTab === 'balances'
                ? 'font-bold bg-[#10b981] text-[#021110] shadow-sm'
                : 'font-medium text-[#8fa89e] hover:text-white hover:bg-[#0c2e2a]'
            }`}
          >
            <Scale size={14} /> Supplier Balances
          </Link>
          <Link
            to="/suppliers/statement"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs transition-all ${
              activeTab === 'statement'
                ? 'font-bold bg-[#10b981] text-[#021110] shadow-sm'
                : 'font-medium text-[#8fa89e] hover:text-white hover:bg-[#0c2e2a]'
            }`}
          >
            <FileSpreadsheet size={14} /> Supplier Statement
          </Link>
          <Link
            to="/supplier-payments"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs transition-all ${
              activeTab === 'payments'
                ? 'font-bold bg-[#10b981] text-[#021110] shadow-sm'
                : 'font-medium text-[#8fa89e] hover:text-white hover:bg-[#0c2e2a]'
            }`}
          >
            <Receipt size={14} /> Supplier Payments
          </Link>
          <Link
            to="/purchases"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#8fa89e] hover:text-white hover:bg-[#0c2e2a] transition-all"
          >
            <Boxes size={14} /> Purchase History
          </Link>
          <Link
            to="/purchase-returns"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#8fa89e] hover:text-white hover:bg-[#0c2e2a] transition-all"
          >
            <RotateCcw size={14} /> Purchase Returns
          </Link>
          <Link
            to="/customers/balances"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#8fa89e] hover:text-white hover:bg-[#0c2e2a] transition-all"
          >
            <Building2 size={14} /> Customer AR Subledger
          </Link>
        </div>

        <div className="flex items-center gap-2 text-[11px] font-mono">
          <span className="px-2.5 py-0.5 rounded bg-[#082824] border border-[#164e48] text-amber-300">
            Total Payables: {formatLkr(metrics.totalOutstanding)}
          </span>
          <span className="px-2.5 py-0.5 rounded bg-[#1e0a0f] border border-[#5e1624] text-[#fb7185]">
            Overdue: {formatLkr(metrics.totalOverdue)}
          </span>
        </div>
      </div>

      {viewingVendorId ? (
        <SupplierDetailView
          detail={supplierDetailQuery.data ?? null}
          loading={supplierDetailQuery.isLoading}
          onBack={closeSupplierDetailView}
          onMakePayment={(vid) => {
            const matchedVendor = balancesQuery.data?.find((b) => b.vendor_id === vid)
            if (matchedVendor) {
              handleOpenPaymentModal(matchedVendor)
            } else if (supplierDetailQuery.data) {
              handleOpenPaymentModal({
                vendor_id: supplierDetailQuery.data.vendorId,
                vendor_code: supplierDetailQuery.data.vendorCode,
                vendor_name: supplierDetailQuery.data.vendorName,
                phone: supplierDetailQuery.data.phone,
                email: supplierDetailQuery.data.email,
                opening_balance: supplierDetailQuery.data.openingBalance,
                purchase_balance: supplierDetailQuery.data.totalPurchased,
                purchase_return_balance: supplierDetailQuery.data.totalReturned,
                payment_balance: supplierDetailQuery.data.totalPaid,
                cheque_return_balance: 0,
                supplier_advance: supplierDetailQuery.data.supplierAdvance,
                total_outstanding: supplierDetailQuery.data.totalOutstanding,
                overdue_amount: supplierDetailQuery.data.overdueAmount,
                next_due_date: null,
                last_transaction_date: null,
              })
            } else {
              handleOpenPaymentModal()
            }
          }}
          onOpenStatement={(vid) => {
            setViewingVendorId('')
            setSelectedVendorId(vid)
            setActiveTab('statement')
            navigate('/suppliers/balances')
          }}
          onInspectPayment={(pay) => setInspectingPayment(pay)}
        />
      ) : (
        <>
          {/* ── PAGE HEADER ────────────────────────────────────────────────────── */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#164e48] pb-6 no-print">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-[#0a2f2b] border border-[#164e48] rounded-xl text-[#38d4c5] shadow-inner">
            {activeTab === 'statement' ? (
              <FileSpreadsheet className="w-8 h-8" />
            ) : activeTab === 'payments' ? (
              <Receipt className="w-8 h-8" />
            ) : (
              <Truck className="w-8 h-8" />
            )}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-white">
                {activeTab === 'statement'
                  ? 'Supplier Statement of Account'
                  : activeTab === 'payments'
                  ? 'Supplier Payment Settlements Ledger'
                  : 'Supplier Balances & Accounts Payable'}
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#0a2f2b] text-[#38d4c5] border border-[#164e48]">
                Accounts Payable Subledger
              </span>
            </div>
            <p className="text-sm text-[#7aa5a0] mt-0.5">
              Creditor balances, 30/60/90+ day aging, chronological statements, bill settlements &amp; payment disbursement tracking.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              queryClient.invalidateQueries({ queryKey: ['supplier-balances-list'] })
              queryClient.invalidateQueries({ queryKey: ['supplier-aging-matrix'] })
              queryClient.invalidateQueries({ queryKey: ['supplier-statement-ledger'] })
              queryClient.invalidateQueries({ queryKey: ['supplier-payments-history-list'] })
              showToast('Supplier accounts refreshed!', 'info')
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#164e48] rounded-xl text-xs font-semibold text-[#a0c4c0] bg-[#0c2e2a] hover:bg-[#12423c] hover:text-white transition-colors"
          >
            <RefreshCw size={14} className={balancesQuery.isFetching ? 'animate-spin text-[#38d4c5]' : ''} />
            Refresh
          </button>

          <button
            type="button"
            onClick={activeTab === 'statement' ? handleExportStatementCsv : handleExportBalancesCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#164e48] rounded-xl text-xs font-semibold text-[#a0c4c0] bg-[#0c2e2a] hover:bg-[#12423c] hover:text-white transition-colors"
          >
            <Download size={14} className="text-[#38d4c5]" />
            {activeTab === 'statement' ? 'Export Statement CSV' : 'Export Balances CSV'}
          </button>

          <button
            type="button"
            onClick={activeTab === 'statement' ? () => handlePrintStatement() : handlePrintBalancesRegister}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#164e48] rounded-xl text-xs font-semibold text-[#a0c4c0] bg-[#0c2e2a] hover:bg-[#12423c] hover:text-white transition-colors"
          >
            <Printer size={14} className="text-[#38d4c5]" />
            {activeTab === 'statement' ? 'Print Statement' : 'Print Aging Register'}
          </button>

          {canCreatePayment && (
            <button
              type="button"
              onClick={() => handleOpenPaymentModal()}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#00b4d8] hover:bg-[#0096c7] text-[#031413] rounded-xl text-xs font-bold shadow-lg shadow-[#00b4d8]/20 transition-all"
            >
              <Plus size={15} />
              Pay Supplier
            </button>
          )}
        </div>
      </div>

      {/* ── 5 EXECUTIVE KPI CARDS ────────────────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 no-print">
        <div
          onClick={() => setActiveTab('balances')}
          className="cursor-pointer bg-[#061e1c]/90 p-4 rounded-xl border border-[#164e48] hover:border-amber-400/50 shadow-lg flex items-center justify-between backdrop-blur-md transition-all"
        >
          <div>
            <p className="text-[11px] font-semibold text-[#7aa5a0] uppercase tracking-wider">1. Total Net Payable</p>
            <p className="text-xl font-bold font-mono text-amber-300 mt-1">{formatLkr(metrics.totalOutstanding)}</p>
            <span className="text-[11px] text-[#7aa5a0] mt-0.5 block">{metrics.suppliersWithBalance} active creditors</span>
          </div>
          <div className="p-3 bg-[#2a240c] border border-[#ca8a04]/30 rounded-xl text-amber-300">
            <DollarSign size={22} />
          </div>
        </div>

        <div
          onClick={() => setActiveTab('aging')}
          className="cursor-pointer bg-[#061e1c]/90 p-4 rounded-xl border border-[#164e48] hover:border-[#fb7185]/50 shadow-lg flex items-center justify-between backdrop-blur-md transition-all"
        >
          <div>
            <p className="text-[11px] font-semibold text-[#7aa5a0] uppercase tracking-wider">2. Overdue Exposure</p>
            <p className="text-xl font-bold font-mono text-[#fb7185] mt-1">{formatLkr(metrics.totalOverdue)}</p>
            <span className="text-[11px] text-[#fb7185] mt-0.5 block">
              90+ Days: {formatLkr(metrics.b90_plus)}
            </span>
          </div>
          <div className="p-3 bg-[#1e0a0f] border border-[#5e1624] rounded-xl text-[#fb7185]">
            <Clock size={22} />
          </div>
        </div>

        <div
          onClick={() => setActiveTab('payments')}
          className="cursor-pointer bg-[#061e1c]/90 p-4 rounded-xl border border-[#164e48] hover:border-[#34d399]/50 shadow-lg flex items-center justify-between backdrop-blur-md transition-all"
        >
          <div>
            <p className="text-[11px] font-semibold text-[#7aa5a0] uppercase tracking-wider">3. Payments Disbursed</p>
            <p className="text-xl font-bold font-mono text-[#34d399] mt-1">{formatLkr(metrics.totalPaymentsDisbursed)}</p>
            <span className="text-[11px] text-[#34d399] mt-0.5 block">{filteredPayments.length} posted vouchers</span>
          </div>
          <div className="p-3 bg-[#092920] border border-[#059669]/30 rounded-xl text-[#34d399]">
            <Receipt size={22} />
          </div>
        </div>

        <div
          onClick={() => setActiveTab('balances')}
          className="cursor-pointer bg-[#061e1c]/90 p-4 rounded-xl border border-[#164e48] hover:border-[#38bdf8]/50 shadow-lg flex items-center justify-between backdrop-blur-md transition-all"
        >
          <div>
            <p className="text-[11px] font-semibold text-[#7aa5a0] uppercase tracking-wider">4. Supplier Advances</p>
            <p className="text-xl font-bold font-mono text-[#38bdf8] mt-1">{formatLkr(metrics.totalAdvance)}</p>
            <span className="text-[11px] text-[#38bdf8] mt-0.5 block">Unapplied credits / prepayments</span>
          </div>
          <div className="p-3 bg-[#0d2f40] border border-[#0284c7]/30 rounded-xl text-[#38bdf8]">
            <CreditCard size={22} />
          </div>
        </div>

        <div
          onClick={() => setActiveTab('balances')}
          className="cursor-pointer bg-[#061e1c]/90 p-4 rounded-xl border border-[#164e48] hover:border-[#c084fc]/50 shadow-lg flex items-center justify-between backdrop-blur-md transition-all"
        >
          <div>
            <p className="text-[11px] font-semibold text-[#7aa5a0] uppercase tracking-wider">5. Total Creditors</p>
            <p className="text-2xl font-bold font-mono text-[#c084fc] mt-1">{metrics.totalSuppliers}</p>
            <span className="text-[11px] text-[#c084fc] mt-0.5 block">
              Purchases: {formatLkr(metrics.totalPurchases)}
            </span>
          </div>
          <div className="p-3 bg-[#26153b] border border-[#9333ea]/30 rounded-xl text-[#c084fc]">
            <Building2 size={22} />
          </div>
        </div>
      </div>

      {/* ── WORKSPACE TABS ────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#164e48] pb-3 no-print">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'balances', icon: Scale, label: `1. Supplier Balances Ledger (${balancesQuery.data?.length || 0})` },
              { id: 'aging', icon: Clock, label: '2. Payables Aging (30/60/90+)' },
              { id: 'statement', icon: FileSpreadsheet, label: '3. Statement of Account' },
              { id: 'payments', icon: Receipt, label: `4. Payment Settlements (${filteredPayments.length})` },
            ] as const
          ).map((t) => {
            const Icon = t.icon
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all ${
                  activeTab === t.id
                    ? 'bg-gradient-to-r from-[#10b981] to-[#059669] text-white shadow-lg shadow-[#10b981]/20'
                    : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
                }`}
              >
                <Icon size={15} />
                {t.label}
              </button>
            )
          })}
        </div>
      </div>

      {/* ═══════════════════════════════════════════════════════════════════════
          TAB 1: SUPPLIER BALANCES LEDGER
      ═══════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'balances' && (
        <div className="space-y-4 no-print">
          {/* Search & Filter Toolbar */}
          <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl p-4 shadow-lg backdrop-blur-md flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            <div className="relative flex-1 max-w-md">
              <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#7aa5a0]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search supplier name, code (VEND-001), phone or email..."
                className="w-full pl-10 pr-4 py-2.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-sm text-white placeholder-[#527d78] focus:outline-none focus:border-[#38d4c5]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'all', label: `All Suppliers (${balancesQuery.data?.length || 0})` },
                  { id: 'outstanding', label: `Has Payable (${metrics.suppliersWithBalance})` },
                  { id: 'overdue', label: 'Overdue Risk' },
                  { id: 'settled', label: 'Fully Settled' },
                  { id: 'advance', label: 'In Advance' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  onClick={() => setBalanceFilter(f.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                    balanceFilter === f.id
                      ? 'bg-gradient-to-r from-[#10b981] to-[#059669] text-white font-bold'
                      : 'bg-[#041917] text-[#a0c4c0] hover:bg-[#082d29] border border-[#164e48]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* Supplier Balances Table */}
          <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl overflow-hidden shadow-lg backdrop-blur-md">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#0a2f2b] border-b border-[#164e48] text-[11px] font-bold uppercase tracking-wider text-[#7aa5a0]">
                    <th className="py-3.5 px-4">Supplier Creditor</th>
                    <th className="py-3.5 px-3 text-right">Opening Balance</th>
                    <th className="py-3.5 px-3 text-right">Purchases (Bills)</th>
                    <th className="py-3.5 px-3 text-right">Returns / Credit</th>
                    <th className="py-3.5 px-3 text-right">Payments Settled</th>
                    <th className="py-3.5 px-3 text-right">Net Payable</th>
                    <th className="py-3.5 px-3 text-right">Overdue</th>
                    <th className="py-3.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#0c3830]/70 text-sm">
                  {balancesQuery.isLoading ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-[#7aa5a0]">
                        <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-[#38d4c5]" />
                        Loading supplier balance subledgers...
                      </td>
                    </tr>
                  ) : filteredBalances.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-[#7aa5a0]">
                        No supplier accounts match the selected filter criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredBalances.map((vendor) => {
                      const outstanding = Number(vendor.total_outstanding || 0)
                      const overdue = Number(vendor.overdue_amount || 0)

                      return (
                        <tr key={vendor.vendor_id} className="hover:bg-[#0c2e2a]/60 transition group">
                          {/* Supplier Info */}
                          <td className="py-3.5 px-4">
                            <div className="flex items-start gap-2.5">
                              <div className="w-9 h-9 rounded-xl bg-[#041917] border border-[#164e48] flex items-center justify-center text-xs font-extrabold text-[#38d4c5] shrink-0">
                                {vendor.vendor_name.slice(0, 2).toUpperCase()}
                              </div>
                              <div>
                                <div className="font-bold text-white flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => openSupplierDetailView(vendor.vendor_id)}
                                    className="hover:text-[#38d4c5] transition text-left cursor-pointer"
                                    title="Open detailed supplier purchases & payment activity"
                                  >
                                    {vendor.vendor_name}
                                  </button>
                                  <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-[#041917] text-[#38d4c5] border border-[#164e48]">
                                    {vendor.vendor_code}
                                  </span>
                                </div>
                                <div className="text-xs text-[#7aa5a0] flex flex-wrap items-center gap-3 mt-0.5">
                                  {vendor.phone && (
                                    <span className="flex items-center gap-1">
                                      <Phone size={11} /> {vendor.phone}
                                    </span>
                                  )}
                                  {vendor.email && (
                                    <span className="flex items-center gap-1">
                                      <Mail size={11} /> {vendor.email}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* Opening Balance */}
                          <td className="py-3.5 px-3 text-right font-mono text-[#cfe5e2]">
                            {Number(vendor.opening_balance || 0) !== 0 ? formatLkr(vendor.opening_balance) : '—'}
                          </td>

                          {/* Purchases */}
                          <td className="py-3.5 px-3 text-right font-mono text-white">
                            {formatLkr(vendor.purchase_balance || 0)}
                          </td>

                          {/* Returns */}
                          <td className="py-3.5 px-3 text-right font-mono text-cyan-300">
                            {Number(vendor.purchase_return_balance || 0) > 0
                              ? `-${formatLkr(vendor.purchase_return_balance)}`
                              : '—'}
                          </td>

                          {/* Payments */}
                          <td className="py-3.5 px-3 text-right font-mono text-emerald-400">
                            {Number(vendor.payment_balance || 0) > 0
                              ? formatLkr(vendor.payment_balance)
                              : '—'}
                          </td>

                          {/* Net Outstanding Payable */}
                          <td className="py-3.5 px-3 text-right font-mono font-extrabold">
                            {outstanding > 0 ? (
                              <span className="text-amber-300 text-base">{formatLkr(outstanding)}</span>
                            ) : outstanding < 0 ? (
                              <span className="text-cyan-300 text-sm">
                                {formatLkr(Math.abs(outstanding))} (Adv)
                              </span>
                            ) : (
                              <span className="text-emerald-400 flex items-center justify-end gap-1 text-sm font-bold">
                                <CheckCircle2 size={13} />
                                Settled
                              </span>
                            )}
                          </td>

                          {/* Overdue */}
                          <td className="py-3.5 px-3 text-right">
                            {overdue > 0 ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-300 font-bold text-xs">
                                <AlertTriangle size={12} />
                                {formatLkr(overdue)}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-300 text-xs font-medium">
                                <Check size={12} /> Current
                              </span>
                            )}
                          </td>

                          {/* Actions */}
                          <td className="py-3.5 px-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {canCreatePayment && outstanding > 0 && (
                                <button
                                  onClick={() => handleOpenPaymentModal(vendor)}
                                  className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 text-xs font-bold flex items-center gap-1 transition cursor-pointer"
                                  title="Disburse Supplier Payment"
                                >
                                  <DollarSign size={13} /> Pay
                                </button>
                              )}
                              <button
                                onClick={() => openSupplierDetailView(vendor.vendor_id)}
                                className="px-2.5 py-1.5 rounded-lg bg-[#0b3530] hover:bg-[#124d45] text-white border border-[#38d4c5]/40 text-xs font-bold flex items-center gap-1 transition cursor-pointer"
                                title="View Supplier Purchases, Payments & Activity"
                              >
                                <Eye size={13} /> View
                              </button>
                              <button
                                onClick={() => handleViewVendorStatement(vendor)}
                                className="px-2.5 py-1.5 rounded-lg bg-[#041917] hover:bg-[#0c3830] text-[#38d4c5] border border-[#164e48] text-xs font-semibold flex items-center gap-1 transition cursor-pointer"
                                title="View Statement of Account"
                              >
                                <FileText size={13} /> Statement
                              </button>
                              <button
                                onClick={() => handlePrintStatement(vendor)}
                                className="p-1.5 rounded-lg bg-[#041917] hover:bg-[#0c3830] text-[#38d4c5] border border-[#164e48] transition"
                                title="Print Statement of Account"
                              >
                                <Printer size={13} />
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
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          TAB 2: PAYABLES AGING SCHEDULE (0-30 / 31-60 / 61-90 / 90+ DAYS)
      ═══════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'aging' && (
        <div className="space-y-5 no-print">
          {/* Portfolio Exposure Bar */}
          <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl p-5 shadow-lg backdrop-blur-md space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold text-white flex items-center gap-2">
                  <Clock size={18} className="text-[#38d4c5]" />
                  Accounts Payable Aging Schedule &amp; Liquidity Horizon
                </h2>
                <p className="text-xs text-[#7aa5a0]">
                  Creditor aging breakdown across standard 30-day buckets for treasury cash-flow planning
                </p>
              </div>
              <button
                onClick={handlePrintBalancesRegister}
                className="px-3.5 py-2 rounded-xl bg-[#041917] hover:bg-[#082d29] border border-[#164e48] text-xs font-bold text-[#38d4c5] flex items-center gap-2 self-start"
              >
                <Printer size={14} /> Print Payables Aging Report
              </button>
            </div>

            {/* Stacked Progress Bar */}
            <div className="w-full h-3.5 rounded-full bg-[#041917] overflow-hidden flex border border-[#164e48]">
              <div
                className="bg-emerald-400 h-full transition-all"
                style={{ width: `${Math.round((metrics.b0_30 / metrics.grossAgingSum) * 100)}%` }}
                title={`0–30 Days: ${formatLkr(metrics.b0_30)}`}
              />
              <div
                className="bg-amber-400 h-full transition-all"
                style={{ width: `${Math.round((metrics.b31_60 / metrics.grossAgingSum) * 100)}%` }}
                title={`31–60 Days: ${formatLkr(metrics.b31_60)}`}
              />
              <div
                className="bg-orange-500 h-full transition-all"
                style={{ width: `${Math.round((metrics.b61_90 / metrics.grossAgingSum) * 100)}%` }}
                title={`61–90 Days: ${formatLkr(metrics.b61_90)}`}
              />
              <div
                className="bg-rose-500 h-full transition-all"
                style={{ width: `${Math.round((metrics.b90_plus / metrics.grossAgingSum) * 100)}%` }}
                title={`90+ Days: ${formatLkr(metrics.b90_plus)}`}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-xl bg-[#041917] border border-emerald-500/30">
                <div className="flex items-center justify-between text-xs font-bold text-emerald-300">
                  <span>0 – 30 DAYS (CURRENT)</span>
                  <span>{Math.round((metrics.b0_30 / metrics.grossAgingSum) * 100)}%</span>
                </div>
                <div className="text-lg font-extrabold text-white mt-1">{formatLkr(metrics.b0_30)}</div>
                <div className="text-[11px] text-[#7aa5a0] mt-0.5">Normal credit terms window</div>
              </div>

              <div className="p-3.5 rounded-xl bg-[#041917] border border-amber-500/30">
                <div className="flex items-center justify-between text-xs font-bold text-amber-300">
                  <span>31 – 60 DAYS DUE</span>
                  <span>{Math.round((metrics.b31_60 / metrics.grossAgingSum) * 100)}%</span>
                </div>
                <div className="text-lg font-extrabold text-amber-300 mt-1">{formatLkr(metrics.b31_60)}</div>
                <div className="text-[11px] text-[#7aa5a0] mt-0.5">Scheduled settlement queue</div>
              </div>

              <div className="p-3.5 rounded-xl bg-[#041917] border border-orange-500/30">
                <div className="flex items-center justify-between text-xs font-bold text-orange-300">
                  <span>61 – 90 DAYS OVERDUE</span>
                  <span>{Math.round((metrics.b61_90 / metrics.grossAgingSum) * 100)}%</span>
                </div>
                <div className="text-lg font-extrabold text-orange-300 mt-1">{formatLkr(metrics.b61_90)}</div>
                <div className="text-[11px] text-[#7aa5a0] mt-0.5">Vendor follow-up priority</div>
              </div>

              <div className="p-3.5 rounded-xl bg-[#041917] border border-rose-500/40">
                <div className="flex items-center justify-between text-xs font-bold text-rose-300">
                  <span>90+ DAYS DELINQUENT</span>
                  <span>{Math.round((metrics.b90_plus / metrics.grossAgingSum) * 100)}%</span>
                </div>
                <div className="text-lg font-extrabold text-rose-400 mt-1">{formatLkr(metrics.b90_plus)}</div>
                <div className="text-[11px] text-[#7aa5a0] mt-0.5">Supply-hold risk invoices</div>
              </div>
            </div>
          </div>

          {/* Aging Schedule Matrix Table */}
          <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl overflow-hidden shadow-lg backdrop-blur-md">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#0a2f2b] border-b border-[#164e48] text-[11px] font-bold uppercase tracking-wider text-[#7aa5a0]">
                    <th className="py-3.5 px-4">Supplier Creditor</th>
                    <th className="py-3.5 px-3 text-right">0–30 Days</th>
                    <th className="py-3.5 px-3 text-right">31–60 Days</th>
                    <th className="py-3.5 px-3 text-right">61–90 Days</th>
                    <th className="py-3.5 px-3 text-right">90+ Days</th>
                    <th className="py-3.5 px-3 text-right">Unapplied Returns</th>
                    <th className="py-3.5 px-3 text-right">Net Payable</th>
                    <th className="py-3.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#0c3830]/70 text-sm">
                  {agingQuery.data?.map((row) => (
                    <tr key={row.vendor_id} className="hover:bg-[#0c2e2a]/60 transition">
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-white flex items-center gap-2">
                          {row.vendor_name}
                          <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-[#041917] text-[#38d4c5] border border-[#164e48]">
                            {row.vendor_code}
                          </span>
                        </div>
                        <div className="text-xs text-[#7aa5a0] mt-0.5">
                          {row.open_bill_count} open bill(s) • Oldest: {row.oldest_bill_days} days
                        </div>
                      </td>
                      <td className="py-3.5 px-3 text-right font-medium text-emerald-300">
                        {row.bucket_0_30 > 0 ? formatLkr(row.bucket_0_30) : '—'}
                      </td>
                      <td className="py-3.5 px-3 text-right font-medium text-amber-300">
                        {row.bucket_31_60 > 0 ? formatLkr(row.bucket_31_60) : '—'}
                      </td>
                      <td className="py-3.5 px-3 text-right font-semibold text-orange-300">
                        {row.bucket_61_90 > 0 ? formatLkr(row.bucket_61_90) : '—'}
                      </td>
                      <td className="py-3.5 px-3 text-right font-bold text-rose-400">
                        {row.bucket_90_plus > 0 ? formatLkr(row.bucket_90_plus) : '—'}
                      </td>
                      <td className="py-3.5 px-3 text-right text-cyan-300">
                        {row.unapplied_returns > 0 ? `-${formatLkr(row.unapplied_returns)}` : '—'}
                      </td>
                      <td className="py-3.5 px-3 text-right font-extrabold text-white">
                        {formatLkr(row.total_outstanding)}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {canCreatePayment && row.total_outstanding > 0 && (
                            <button
                              onClick={() => {
                                const v = balancesQuery.data?.find((b) => b.vendor_id === row.vendor_id)
                                handleOpenPaymentModal(v || undefined)
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 text-xs font-bold"
                            >
                              Pay
                            </button>
                          )}
                          <button
                            onClick={() => {
                              setSelectedVendorId(row.vendor_id)
                              setActiveTab('statement')
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-[#041917] hover:bg-[#0c3830] text-[#38d4c5] border border-[#164e48] text-xs font-semibold"
                          >
                            Statement
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          TAB 3: SUPPLIER STATEMENT & CHRONOLOGICAL RUNNING LEDGER
      ═══════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'statement' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 no-print">
          {/* Left Column: Supplier Directory Selector */}
          <div className="lg:col-span-3 bg-[#061e1c]/90 border border-[#164e48] rounded-xl p-4 shadow-lg backdrop-blur-md flex flex-col h-fit max-h-[760px]">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#38d4c5] flex items-center gap-1.5">
                <Building2 size={14} /> Select Supplier Account
              </h3>
              <span className="text-[11px] text-[#7aa5a0]">{filteredDirectorySuppliers.length} suppliers</span>
            </div>

            <div className="relative mb-3">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#7aa5a0]" />
              <input
                type="text"
                value={vendorDirectorySearch}
                onChange={(e) => setVendorDirectorySearch(e.target.value)}
                placeholder="Filter suppliers..."
                className="w-full pl-8 pr-3 py-2 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-xs text-white placeholder-[#527d78] focus:outline-none focus:border-[#38d4c5]"
              />
            </div>

            <div className="space-y-2 overflow-y-auto pr-1">
              {filteredDirectorySuppliers.map((v) => {
                const isSelected = v.vendor_id === selectedVendorId
                const out = Number(v.total_outstanding || 0)
                return (
                  <button
                    key={v.vendor_id}
                    onClick={() => setSelectedVendorId(v.vendor_id)}
                    className={`w-full text-left p-3 rounded-xl border transition ${
                      isSelected
                        ? 'bg-[#0b3530] border-[#38d4c5] shadow-md'
                        : 'bg-[#041917] border-[#164e48] hover:bg-[#082926]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-sm text-white truncate">{v.vendor_name}</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#031413] text-[#38d4c5] border border-[#164e48]">
                        {v.vendor_code}
                      </span>
                    </div>
                    <div className="flex items-center justify-between mt-2 text-xs">
                      <span className="text-[#7aa5a0]">Payable:</span>
                      <span
                        className={`font-extrabold font-mono ${
                          out > 0 ? 'text-amber-300' : out < 0 ? 'text-cyan-300' : 'text-emerald-400'
                        }`}
                      >
                        {formatLkr(out)}
                      </span>
                    </div>
                    {Number(v.overdue_amount) > 0 && (
                      <div className="text-[10px] text-rose-400 font-semibold mt-1">
                        Overdue: {formatLkr(v.overdue_amount)}
                      </div>
                    )}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Right Column: Statement Running Ledger */}
          <div className="lg:col-span-9 space-y-4">
            {/* Executive Statement Summary Banner */}
            {currentStatementVendor && (
              <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl p-5 shadow-lg backdrop-blur-md space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#164e48] pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-xl font-extrabold text-white">{currentStatementVendor.vendor_name}</h2>
                      <span className="px-2 py-0.5 rounded text-xs font-mono bg-[#041917] text-[#38d4c5] border border-[#164e48]">
                        {currentStatementVendor.vendor_code}
                      </span>
                      {Number(currentStatementVendor.overdue_amount) > 0 && (
                        <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30">
                          Overdue Balance
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-xs text-[#a0c4c0] mt-1.5">
                      {currentStatementVendor.phone && (
                        <span className="flex items-center gap-1">
                          <Phone size={12} className="text-[#38d4c5]" /> {currentStatementVendor.phone}
                        </span>
                      )}
                      {currentStatementVendor.email && (
                        <span className="flex items-center gap-1">
                          <Mail size={12} className="text-[#38d4c5]" /> {currentStatementVendor.email}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => handlePrintStatement(currentStatementVendor)}
                      className="px-3.5 py-2 rounded-xl bg-[#041917] hover:bg-[#0c3830] border border-[#164e48] text-xs font-bold text-[#38d4c5] flex items-center gap-1.5 transition"
                    >
                      <Printer size={14} /> Print Statement
                    </button>
                    {canCreatePayment && (
                      <button
                        onClick={() => handleOpenPaymentModal(currentStatementVendor)}
                        className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 transition"
                      >
                        <DollarSign size={14} /> Record Payment
                      </button>
                    )}
                  </div>
                </div>

                {/* Statement Summary Metrics */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="p-3 rounded-xl bg-[#041917] border border-[#164e48]">
                    <div className="text-[11px] text-[#7aa5a0] uppercase font-semibold">Opening Balance</div>
                    <div className="text-base font-extrabold text-[#cfe5e2] font-mono mt-1">
                      {formatLkr(currentStatementVendor.opening_balance)}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-[#041917] border border-[#164e48]">
                    <div className="text-[11px] text-[#7aa5a0] uppercase font-semibold">Total Credits (Bills)</div>
                    <div className="text-base font-extrabold text-white font-mono mt-1">
                      {formatLkr(statementSummary.totalCredit)}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-[#041917] border border-[#164e48]">
                    <div className="text-[11px] text-[#7aa5a0] uppercase font-semibold">Total Debits (Paid / Ret)</div>
                    <div className="text-base font-extrabold text-emerald-400 font-mono mt-1">
                      {formatLkr(statementSummary.totalDebit)}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-[#041917] border border-[#38d4c5]/40">
                    <div className="text-[11px] text-[#38d4c5] uppercase font-bold">Closing Payable Balance</div>
                    <div className="text-lg font-extrabold text-amber-300 font-mono mt-0.5">
                      {formatLkr(
                        statementSummary.entryCount > 0
                          ? statementSummary.closingBalance
                          : currentStatementVendor.total_outstanding
                      )}
                    </div>
                  </div>
                </div>

                {/* Filters Row */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1.5">
                      <Clock size={13} className="text-[#7aa5a0]" />
                      <input
                        type="date"
                        value={statementDateFrom}
                        onChange={(e) => setStatementDateFrom(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-xs text-white"
                      />
                      <span className="text-xs text-[#7aa5a0]">to</span>
                      <input
                        type="date"
                        value={statementDateTo}
                        onChange={(e) => setStatementDateTo(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-xs text-white"
                      />
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => applyDatePreset(30)}
                        className="px-2 py-1 rounded bg-[#041917] hover:bg-[#0c3830] border border-[#164e48] text-[11px] text-[#a0c4c0]"
                      >
                        30d
                      </button>
                      <button
                        onClick={() => applyDatePreset(90)}
                        className="px-2 py-1 rounded bg-[#041917] hover:bg-[#0c3830] border border-[#164e48] text-[11px] text-[#a0c4c0]"
                      >
                        90d
                      </button>
                      <button
                        onClick={() => applyDatePreset(null)}
                        className="px-2 py-1 rounded bg-[#041917] hover:bg-[#0c3830] border border-[#164e48] text-[11px] text-[#a0c4c0]"
                      >
                        All Dates
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={statementEntryType}
                      onChange={(e) => setStatementEntryType(e.target.value)}
                      className="px-3 py-1.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-xs text-white"
                    >
                      <option value="">All Transaction Types</option>
                      <option value="purchase">Purchases (Bills)</option>
                      <option value="payment">Payments Settled</option>
                      <option value="purchase_return">Purchase Returns</option>
                      <option value="opening_balance">Opening Balance</option>
                    </select>

                    <label className="flex items-center gap-1.5 text-xs text-[#a0c4c0] cursor-pointer select-none px-2.5 py-1.5 rounded-lg bg-[#041917] border border-[#164e48]">
                      <input
                        type="checkbox"
                        checked={statementOutstandingOnly}
                        onChange={(e) => setStatementOutstandingOnly(e.target.checked)}
                        className="rounded border-[#164e48]"
                      />
                      Positive Balances Only
                    </label>
                  </div>
                </div>
              </div>
            )}

            {/* Statement Running Ledger Table */}
            <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl overflow-hidden shadow-lg backdrop-blur-md">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#0a2f2b] border-b border-[#164e48] text-[11px] font-bold uppercase tracking-wider text-[#7aa5a0]">
                      <th className="py-3.5 px-4">Date</th>
                      <th className="py-3.5 px-3">Voucher Type</th>
                      <th className="py-3.5 px-3">Reference #</th>
                      <th className="py-3.5 px-3">Particulars / Remarks</th>
                      <th className="py-3.5 px-3 text-right">Debit (-) Paid / Ret</th>
                      <th className="py-3.5 px-3 text-right">Credit (+) Purchases</th>
                      <th className="py-3.5 px-4 text-right">Running Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#0c3830]/70 text-sm">
                    {!selectedVendorId ? (
                      <tr>
                        <td colSpan={7} className="py-12 text-center text-[#7aa5a0]">
                          Select a supplier from the directory on the left.
                        </td>
                      </tr>
                    ) : statementQuery.isLoading ? (
                      <tr>
                        <td colSpan={7} className="py-12 text-center text-[#7aa5a0]">
                          Loading chronological statement entries...
                        </td>
                      </tr>
                    ) : (statementQuery.data?.length || 0) === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-12 text-center text-[#7aa5a0]">
                          No ledger activity found for this supplier within the selected period.
                        </td>
                      </tr>
                    ) : (
                      statementQuery.data?.map((entry) => {
                        const debit = Number(entry.debit_amount || 0)
                        const credit = Number(entry.credit_amount || 0)
                        const balance = Number(entry.running_balance || 0)

                        const typeBadgeCls =
                          entry.entry_type === 'purchase'
                            ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                            : entry.entry_type === 'payment'
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : entry.entry_type === 'purchase_return'
                            ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                            : 'bg-purple-500/15 text-purple-300 border-purple-500/30'

                        return (
                          <tr
                            key={entry.id}
                            onClick={() => setInspectingStatementEntry(entry)}
                            className="hover:bg-[#0c2e2a]/60 cursor-pointer transition"
                          >
                            <td className="py-3.5 px-4 whitespace-nowrap font-mono text-xs text-[#cfe5e2]">
                              {entry.entry_date}
                            </td>
                            <td className="py-3.5 px-3">
                              <span
                                className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${typeBadgeCls}`}
                              >
                                {entry.entry_type.replace(/_/g, ' ')}
                              </span>
                            </td>
                            <td className="py-3.5 px-3 font-mono text-xs font-bold text-[#38d4c5]">
                              {entry.reference_number || '—'}
                            </td>
                            <td className="py-3.5 px-3">
                              <div className="text-white text-xs">{entry.notes || 'Ledger transaction'}</div>
                              <div className="text-[10px] text-[#7aa5a0] mt-0.5">
                                {entry.branch_name || 'Main Flagship Store'}
                                {entry.due_date ? ` • Due: ${entry.due_date}` : ''}
                              </div>
                            </td>
                            <td className="py-3.5 px-3 text-right font-semibold font-mono text-emerald-400">
                              {debit > 0 ? formatLkr(debit) : '—'}
                            </td>
                            <td className="py-3.5 px-3 text-right font-semibold font-mono text-white">
                              {credit > 0 ? formatLkr(credit) : '—'}
                            </td>
                            <td className="py-3.5 px-4 text-right font-extrabold font-mono text-amber-300">
                              {formatLkr(balance)}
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
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          TAB 4: SUPPLIER PAYMENT HISTORY & SETTLEMENTS
      ═══════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'payments' && (
        <div className="space-y-4 no-print">
          <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl p-4 shadow-lg backdrop-blur-md flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="relative flex-1 max-w-md">
              <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#7aa5a0]" />
              <input
                type="text"
                value={paymentSearch}
                onChange={(e) => setPaymentSearch(e.target.value)}
                placeholder="Search payment number (SP-2026-0012), supplier or reference..."
                className="w-full pl-10 pr-4 py-2.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-sm text-white placeholder-[#527d78] focus:outline-none focus:border-[#38d4c5]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'all', label: 'All Statuses' },
                  { id: 'posted', label: 'Posted' },
                  { id: 'draft', label: 'Draft' },
                  { id: 'reversed', label: 'Reversed' },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  onClick={() => setPaymentStatusFilter(s.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                    paymentStatusFilter === s.id
                      ? 'bg-gradient-to-r from-[#10b981] to-[#059669] text-white font-bold'
                      : 'bg-[#041917] text-[#a0c4c0] hover:bg-[#082d29] border border-[#164e48]'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl overflow-hidden shadow-lg backdrop-blur-md">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#0a2f2b] border-b border-[#164e48] text-[11px] font-bold uppercase tracking-wider text-[#7aa5a0]">
                    <th className="py-3.5 px-4">Payment Voucher</th>
                    <th className="py-3.5 px-3">Date</th>
                    <th className="py-3.5 px-3">Supplier Creditor</th>
                    <th className="py-3.5 px-3">Method</th>
                    <th className="py-3.5 px-3">Bank / Reference</th>
                    <th className="py-3.5 px-3 text-right">Amount Disbursed</th>
                    <th className="py-3.5 px-3 text-center">Status</th>
                    <th className="py-3.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#0c3830]/70 text-sm">
                  {filteredPayments.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-[#7aa5a0]">
                        No supplier payment records match your search criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredPayments.map((p) => (
                      <tr key={p.id} className="hover:bg-[#0c2e2a]/60 transition">
                        <td className="py-3.5 px-4 font-mono font-bold text-[#38d4c5]">
                          {p.payment_number}
                        </td>
                        <td className="py-3.5 px-3 text-xs text-[#cfe5e2] font-mono">
                          {formatBusinessDate(p.payment_date)}
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="font-bold text-white">{p.vendor_name}</div>
                          <div className="text-xs text-[#7aa5a0] font-mono">{p.vendor_code}</div>
                        </td>
                        <td className="py-3.5 px-3">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#041917] border border-[#164e48] text-xs font-semibold text-white uppercase">
                            {p.payment_method === 'cash' && <Banknote size={13} className="text-emerald-400" />}
                            {p.payment_method === 'bank' && <Landmark size={13} className="text-cyan-400" />}
                            {p.payment_method === 'card' && <CreditCard size={13} className="text-amber-400" />}
                            {p.payment_method === 'cheque' && <FileText size={13} className="text-purple-400" />}
                            {p.payment_method}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-xs text-[#a0c4c0]">
                          {p.bank_account_name && <div className="text-white font-medium">{p.bank_account_name}</div>}
                          {p.reference_number ? (
                            <span className="font-mono text-[#38d4c5]">Ref: {p.reference_number}</span>
                          ) : (
                            <span className="text-[#527d78]">—</span>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-right font-extrabold font-mono text-emerald-400">
                          {formatLkr(p.amount)}
                        </td>
                        <td className="py-3.5 px-3 text-center">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                              p.status === 'posted'
                                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                                : p.status === 'draft'
                                ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                                : 'bg-rose-500/20 text-rose-300 border-rose-500/30'
                            }`}
                          >
                            {p.status}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => setInspectingPayment(p)}
                              className="px-2.5 py-1.5 rounded-lg bg-[#041917] hover:bg-[#0c3830] text-[#cfe5e2] border border-[#164e48] text-xs font-semibold flex items-center gap-1"
                            >
                              <Eye size={13} /> Voucher
                            </button>
                            <button
                              onClick={() => handlePrintPaymentVoucher(p)}
                              className="px-2.5 py-1.5 rounded-lg bg-[#041917] hover:bg-[#0c3830] text-[#38d4c5] border border-[#164e48] text-xs font-semibold flex items-center gap-1"
                            >
                              <Printer size={13} /> Print
                            </button>
                            {p.status === 'posted' && canReversePayment && (
                              <button
                                onClick={() => paymentActionMutation.mutate({ action: 'reverse', row: p })}
                                disabled={paymentActionMutation.isPending}
                                className="p-1.5 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 rounded-lg text-xs transition"
                                title="Reverse Payment"
                              >
                                <RotateCcw size={13} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
        </>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          MODAL: RECORD SUPPLIER PAYMENT
      ═══════════════════════════════════════════════════════════════════════ */}
      {isPaymentModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm overflow-y-auto no-print">
          <div className="bg-[#061e1c] border border-[#164e48] rounded-xl max-w-2xl w-full p-6 shadow-2xl space-y-5 text-white my-8">
            <div className="flex items-center justify-between border-b border-[#164e48] pb-4">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-emerald-500/20 border border-emerald-500/40 rounded-xl text-emerald-300">
                  <CreditCard className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white">Record Supplier Payment</h3>
                  <p className="text-xs text-[#7aa5a0]">
                    Settle creditor accounts, allocate against unpaid purchases, and update cash books.
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsPaymentModalOpen(false)}
                className="p-1.5 rounded-lg text-[#7aa5a0] hover:text-white hover:bg-[#0c2e2a] transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Supplier Selector */}
            <div>
              <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                Supplier Account <span className="text-rose-400">*</span>
              </label>
              <select
                value={paymentVendor?.vendor_id || ''}
                onChange={(e) => {
                  const ven = balancesQuery.data?.find((v) => v.vendor_id === e.target.value) || null
                  setPaymentVendor(ven)
                  const nextAmt = ven ? Math.max(0, Number(ven.total_outstanding)) : 0
                  setPaymentAmount(nextAmt)
                  setSelectedPurchaseId('')
                  setChequeLines([
                    {
                      id: `chq-ven-${Date.now()}`,
                      chequeDate: paymentDate,
                      chequeNumber: '',
                      amount: nextAmt,
                      bankCode: '',
                      bankName: '',
                    },
                  ])
                }}
                className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm text-white focus:outline-none focus:border-[#38d4c5]"
              >
                <option value="">-- Choose Supplier --</option>
                {balancesQuery.data?.map((v) => (
                  <option key={v.vendor_id} value={v.vendor_id}>
                    {v.vendor_name} ({v.vendor_code}) — Balance: {formatLkr(v.total_outstanding)}
                  </option>
                ))}
              </select>
            </div>

            {/* Supplier Live Stats Banner */}
            {paymentVendor && (
              <div className="bg-[#041917] border border-[#164e48] rounded-xl p-3 flex items-center justify-between text-xs">
                <div>
                  <span className="text-[#7aa5a0]">Total Outstanding:</span>{' '}
                  <strong className="text-amber-300 font-mono text-sm">
                    {formatLkr(paymentVendor.total_outstanding)}
                  </strong>
                </div>
                <div>
                  <span className="text-[#7aa5a0]">Overdue Amount:</span>{' '}
                  <strong className="text-rose-300 font-mono text-sm">
                    {formatLkr(paymentVendor.overdue_amount)}
                  </strong>
                </div>
              </div>
            )}

            {/* Branch + Date */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                  Disbursing Branch <span className="text-rose-400">*</span>
                </label>
                <select
                  value={paymentBranchId}
                  onChange={(e) => setPaymentBranchId(e.target.value)}
                  className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm text-white focus:outline-none focus:border-[#38d4c5]"
                >
                  <option value="">Select Branch</option>
                  {branchesQuery.data?.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                  Payment Date <span className="text-rose-400">*</span>
                </label>
                <input
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm text-white focus:outline-none focus:border-[#38d4c5]"
                />
              </div>
            </div>

            {/* Method Segmented Buttons */}
            <div>
              <label className="block text-xs font-semibold text-[#a0c4c0] mb-1.5">
                Method <span className="text-rose-400">*</span>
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
                              id: `chq-init-${Date.now()}`,
                              chequeDate: paymentDate,
                              chequeNumber: '',
                              amount: paymentAmount || Math.max(0, Number(paymentVendor?.total_outstanding || 0)),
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

            {/* OTHER Type Sub-Method Selector (Matching Shayan Kids Care) */}
            {paymentMethod === 'other' && (
              <div>
                <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                  Type
                </label>
                <select
                  value={otherSubMethod}
                  onChange={(e) => setOtherSubMethod(e.target.value as 'other' | 'card' | 'online')}
                  className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm text-white focus:outline-none focus:border-[#38d4c5]"
                >
                  <option value="other">Other</option>
                  <option value="card">Card</option>
                  <option value="online">Online Transfer</option>
                </select>
              </div>
            )}

            {/* BANK Selector (Matching Shayan Kids Care) */}
            {paymentMethod === 'bank' && (
              <div>
                <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                  Bank Account <span className="text-rose-400">*</span>
                </label>
                <select
                  value={paymentBankAccountId}
                  onChange={(e) => setPaymentBankAccountId(e.target.value)}
                  className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm text-white focus:outline-none focus:border-[#38d4c5]"
                >
                  <option value="">Select bank</option>
                  {bankAccountsQuery.data?.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bank_name ? `${b.bank_name} - ` : ''}
                      {b.account_name} ({b.account_number})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Multi-Cheque Payables Editor OR Non-Cheque Inputs */}
            {paymentMethod === 'cheque' ? (
              <ChequePayablesEditor
                cheques={chequeLines}
                onChange={setChequeLines}
                defaultDate={paymentDate}
                totalOutstandingTarget={Math.max(0, Number(paymentVendor?.total_outstanding || 0))}
                outstandingPurchases={(unpaidPurchasesQuery.data || []).map((p) => ({
                  id: p.id,
                  purchase_number: p.purchase_number,
                  purchase_date: p.purchase_date,
                  grand_total: Number(p.grand_total || 0),
                  paid_amount: Math.max(0, Number(p.grand_total || 0) - Number(p.balance_amount || 0)),
                  balance_amount: Number(p.balance_amount || 0),
                }))}
                selectedPurchaseId={selectedPurchaseId}
                onSelectPurchaseId={(pid) => {
                  setSelectedPurchaseId(pid)
                  if (pid) {
                    const pur = unpaidPurchasesQuery.data?.find((p) => p.id === pid)
                    if (pur && chequeLines.length === 1 && chequeLines[0]) {
                      setChequeLines([{ ...chequeLines[0], amount: Number(pur.balance_amount) }])
                    }
                  }
                }}
                bankAccounts={bankAccountsQuery.data || []}
                selectedBankAccountId={paymentBankAccountId}
                onSelectBankAccountId={setPaymentBankAccountId}
                usedChequeNumbers={usedChequeNumbers}
              />
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-[#a0c4c0]">
                        Amount (LKR) <span className="text-rose-400">*</span>
                      </label>
                      {paymentVendor && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPaymentAmount(Math.max(0, Number(paymentVendor.total_outstanding)))}
                            className="text-[10px] text-[#38d4c5] hover:text-white underline"
                          >
                            Full Balance
                          </button>
                          {Number(paymentVendor.overdue_amount) > 0 && (
                            <button
                              type="button"
                              onClick={() => setPaymentAmount(Number(paymentVendor.overdue_amount))}
                              className="text-[10px] text-rose-300 hover:text-white underline"
                            >
                              Overdue Only
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={paymentAmount || ''}
                      onChange={(e) => setPaymentAmount(Number(e.target.value))}
                      placeholder="0.00"
                      className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm text-white font-mono focus:outline-none focus:border-[#38d4c5]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                      Reference
                    </label>
                    <input
                      type="text"
                      value={paymentReferenceNumber}
                      onChange={(e) => setPaymentReferenceNumber(e.target.value)}
                      placeholder={
                        paymentMethod === 'bank'
                          ? 'Transfer / deposit slip reference'
                          : paymentMethod === 'other' && otherSubMethod === 'card'
                            ? 'Card slip / auth code'
                            : paymentMethod === 'other'
                              ? 'Payment reference / ID'
                              : 'Voucher or receipt memo'
                      }
                      className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm text-white focus:outline-none focus:border-[#38d4c5]"
                    />
                  </div>
                </div>

                {/* Unpaid Purchases Bill Allocation (Optional) */}
                {paymentVendor && (
                  <div className="space-y-2 border-t border-[#164e48] pt-3">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-[#a0c4c0]">
                        Allocate to Specific Purchase Bill (Optional)
                      </label>
                      <span className="text-[11px] text-[#7aa5a0]">
                        Leave unselected for on-account settlement
                      </span>
                    </div>
                    <select
                      value={selectedPurchaseId}
                      onChange={(e) => {
                        setSelectedPurchaseId(e.target.value)
                        if (e.target.value) {
                          const pur = unpaidPurchasesQuery.data?.find((p) => p.id === e.target.value)
                          if (pur) {
                            setPaymentAmount(pur.balance_amount)
                          }
                        }
                      }}
                      className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm text-white focus:outline-none focus:border-[#38d4c5]"
                    >
                      <option value="">-- Apply to General Account (Oldest invoices settled first) --</option>
                      {unpaidPurchasesQuery.data?.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.purchase_number} ({formatBusinessDate(p.purchase_date)}) — Due:{' '}
                          {formatLkr(p.balance_amount)} (Total: {formatLkr(p.grand_total)})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                Internal Remarks / Notes
              </label>
              <input
                type="text"
                value={paymentNotes}
                onChange={(e) => setPaymentNotes(e.target.value)}
                placeholder="Optional note or settlement remarks"
                className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm text-white focus:outline-none focus:border-[#38d4c5]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#164e48] pt-4">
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
                  onClick={() => setIsPaymentModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-[#a0c4c0] bg-[#041917] border border-[#164e48] hover:text-white transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={postPaymentMutation.isPending || !paymentVendor}
                  onClick={() => postPaymentMutation.mutate()}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-40 disabled:cursor-not-allowed shadow-lg flex items-center gap-2 transition cursor-pointer"
                >
                  {postPaymentMutation.isPending && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  {paymentMethod === 'cheque' ? 'Save Cheque Payment' : 'Post Supplier Payment'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          MODAL: PAYMENT VOUCHER INSPECTOR DRAWER
      ═══════════════════════════════════════════════════════════════════════ */}
      {inspectingPayment && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 no-print">
          <div className="bg-[#061e1c] border border-[#164e48] rounded-xl w-full max-w-lg p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#164e48] pb-3">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#38d4c5]">
                  Supplier Payment Voucher
                </span>
                <h3 className="text-xl font-extrabold text-white font-mono">
                  {inspectingPayment.payment_number}
                </h3>
              </div>
              <button
                onClick={() => setInspectingPayment(null)}
                className="p-1.5 rounded-lg bg-[#041917] text-[#7aa5a0] hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-[#041917] border border-[#164e48]">
                <div className="text-[#7aa5a0]">Paid To</div>
                <div className="font-bold text-white mt-0.5">{inspectingPayment.vendor_name}</div>
                <div className="text-[#7aa5a0] font-mono">{inspectingPayment.vendor_code}</div>
              </div>
              <div className="p-3 rounded-xl bg-[#041917] border border-[#164e48]">
                <div className="text-[#7aa5a0]">Amount Disbursed</div>
                <div className="text-base font-extrabold text-emerald-400 font-mono mt-0.5">
                  {formatLkr(inspectingPayment.amount)}
                </div>
                <div className="text-[#7aa5a0] uppercase">{inspectingPayment.payment_method}</div>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-1 border-b border-[#164e48]">
                <span className="text-[#7aa5a0]">Disbursement Date</span>
                <span className="font-mono text-white">{formatBusinessDate(inspectingPayment.payment_date)}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-[#164e48]">
                <span className="text-[#7aa5a0]">Branch</span>
                <span className="text-white">{inspectingPayment.branch_name || 'Main Flagship Store'}</span>
              </div>
              {inspectingPayment.bank_account_name && (
                <div className="flex justify-between py-1 border-b border-[#164e48]">
                  <span className="text-[#7aa5a0]">Bank Account</span>
                  <span className="text-white font-medium">{inspectingPayment.bank_account_name}</span>
                </div>
              )}
              {inspectingPayment.reference_number && (
                <div className="flex justify-between py-1 border-b border-[#164e48]">
                  <span className="text-[#7aa5a0]">Reference / Cheque</span>
                  <span className="font-mono text-[#38d4c5]">{inspectingPayment.reference_number}</span>
                </div>
              )}
              {inspectingPayment.notes && (
                <div className="pt-2">
                  <span className="text-[#7aa5a0] block mb-1">Remarks</span>
                  <div className="p-2.5 rounded-lg bg-[#041917] border border-[#164e48] text-white">
                    {inspectingPayment.notes}
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#164e48]">
              <button
                onClick={() => setInspectingPayment(null)}
                className="px-4 py-2 rounded-xl bg-[#041917] border border-[#164e48] text-xs font-semibold text-[#a0c4c0]"
              >
                Close
              </button>
              <button
                onClick={() => handlePrintPaymentVoucher(inspectingPayment)}
                className="px-4 py-2 rounded-xl bg-[#38d4c5] text-[#031413] text-xs font-bold flex items-center gap-1.5"
              >
                <Printer size={14} /> Print Payment Voucher
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          MODAL: STATEMENT ENTRY AUDIT DETAIL
      ═══════════════════════════════════════════════════════════════════════ */}
      {inspectingStatementEntry && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 no-print">
          <div className="bg-[#061e1c] border border-[#164e48] rounded-xl w-full max-w-md p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#164e48] pb-3">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#38d4c5]">
                  Subledger Entry Audit Detail
                </span>
                <h3 className="text-lg font-extrabold text-white font-mono">
                  {inspectingStatementEntry.reference_number || inspectingStatementEntry.id}
                </h3>
              </div>
              <button
                onClick={() => setInspectingStatementEntry(null)}
                className="p-1.5 rounded-lg bg-[#041917] text-[#7aa5a0] hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between py-1.5 border-b border-[#164e48]">
                <span className="text-[#7aa5a0]">Posting Date</span>
                <span className="font-mono text-white">{inspectingStatementEntry.entry_date}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[#164e48]">
                <span className="text-[#7aa5a0]">Entry Classification</span>
                <span className="uppercase font-bold text-[#38d4c5]">{inspectingStatementEntry.entry_type}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[#164e48]">
                <span className="text-[#7aa5a0]">Debit Amount (Paid / Ret)</span>
                <span className="font-bold font-mono text-emerald-400">{formatLkr(inspectingStatementEntry.debit_amount)}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[#164e48]">
                <span className="text-[#7aa5a0]">Credit Amount (Bills)</span>
                <span className="font-bold font-mono text-white">{formatLkr(inspectingStatementEntry.credit_amount)}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[#164e48]">
                <span className="text-[#7aa5a0]">Running Balance After Entry</span>
                <span className="font-extrabold font-mono text-amber-300">{formatLkr(inspectingStatementEntry.running_balance)}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[#164e48]">
                <span className="text-[#7aa5a0]">Branch</span>
                <span className="text-white">{inspectingStatementEntry.branch_name || 'Main Flagship Store'}</span>
              </div>
              <div className="pt-1">
                <span className="text-[#7aa5a0] block mb-1">Particulars / Remarks</span>
                <div className="p-3 rounded-xl bg-[#041917] border border-[#164e48] text-white">
                  {inspectingStatementEntry.notes || 'Standard subledger entry'}
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                onClick={() => setInspectingStatementEntry(null)}
                className="px-4 py-2 rounded-xl bg-[#041917] border border-[#164e48] text-xs font-semibold text-[#a0c4c0]"
              >
                Close Inspector
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          DEDICATED PRINT LAYOUT 1: A4 SUPPLIER STATEMENT OF ACCOUNT
      ═══════════════════════════════════════════════════════════════════════ */}
      {printMode === 'statement' && printStatementVendor && (
        <div id="supplier-statement-printable" className="hidden">
          <div style={{ borderBottom: '2px solid #0f172a', paddingBottom: '12px', marginBottom: '16px', display: 'flex', justifyContent: 'space-between' }}>
            <div>
              <h1 style={{ fontSize: '20pt', fontWeight: 900, margin: 0 }}>BABY-BLOOM RETAIL ERP</h1>
              <p style={{ fontSize: '9pt', margin: '2px 0 0 0' }}>
                124 Galle Road, Colombo 03 • Tel: +94 11 234 5678 • accounts@babybloom.lk
              </p>
            </div>
            <div style={{ textAlign: 'right' }}>
              <h2 style={{ fontSize: '14pt', fontWeight: 800, margin: 0 }}>SUPPLIER STATEMENT OF ACCOUNT</h2>
              <p style={{ fontSize: '9pt', margin: '2px 0 0 0' }}>
                Generated: {new Date().toLocaleDateString('en-GB')}
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '16px', padding: '10px', border: '1px solid #cbd5e1' }}>
            <div>
              <div style={{ fontSize: '8pt', fontWeight: 700, textTransform: 'uppercase' }}>Supplier / Creditor Details</div>
              <div style={{ fontSize: '12pt', fontWeight: 800 }}>
                {printStatementVendor.vendor_name} ({printStatementVendor.vendor_code})
              </div>
              <div style={{ fontSize: '9pt' }}>
                Phone: {printStatementVendor.phone || 'N/A'} • Email: {printStatementVendor.email || 'N/A'}
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '9pt' }}>Opening Balance: {formatLkr(printStatementVendor.opening_balance)}</div>
              <div style={{ fontSize: '9pt' }}>Overdue Balance: {formatLkr(printStatementVendor.overdue_amount)}</div>
              <div style={{ fontSize: '12pt', fontWeight: 900 }}>
                Closing Net Payable: {formatLkr(printStatementVendor.total_outstanding)}
              </div>
            </div>
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '9.5pt', marginBottom: '20px' }}>
            <thead>
              <tr style={{ borderBottom: '2px solid #0f172a', textAlign: 'left' }}>
                <th style={{ padding: '6px' }}>Date</th>
                <th style={{ padding: '6px' }}>Type</th>
                <th style={{ padding: '6px' }}>Reference #</th>
                <th style={{ padding: '6px' }}>Particulars</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Debit (Paid/Ret)</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Credit (Purchases)</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Running Balance</th>
              </tr>
            </thead>
            <tbody>
              {statementQuery.data?.map((e) => (
                <tr key={e.id} style={{ borderBottom: '1px solid #e2e8f0' }}>
                  <td style={{ padding: '6px' }}>{e.entry_date}</td>
                  <td style={{ padding: '6px', textTransform: 'uppercase' }}>{e.entry_type}</td>
                  <td style={{ padding: '6px', fontWeight: 700 }}>{e.reference_number}</td>
                  <td style={{ padding: '6px' }}>{e.notes}</td>
                  <td style={{ padding: '6px', textAlign: 'right' }}>
                    {Number(e.debit_amount) > 0 ? formatLkr(e.debit_amount) : '—'}
                  </td>
                  <td style={{ padding: '6px', textAlign: 'right' }}>
                    {Number(e.credit_amount) > 0 ? formatLkr(e.credit_amount) : '—'}
                  </td>
                  <td style={{ padding: '6px', textAlign: 'right', fontWeight: 700 }}>
                    {formatLkr(e.running_balance)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {currentStatementAging && (
            <div style={{ border: '1px solid #0f172a', padding: '8px', marginTop: '12px', fontSize: '9pt' }}>
              <strong>PAYABLES AGING BREAKDOWN: </strong>
              0–30 Days: {formatLkr(currentStatementAging.bucket_0_30)} | 31–60 Days:{' '}
              {formatLkr(currentStatementAging.bucket_31_60)} | 61–90 Days:{' '}
              {formatLkr(currentStatementAging.bucket_61_90)} | 90+ Days:{' '}
              {formatLkr(currentStatementAging.bucket_90_plus)}
            </div>
          )}
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          DEDICATED PRINT LAYOUT 2: SUPPLIER BALANCES & AGING REGISTER
      ═══════════════════════════════════════════════════════════════════════ */}
      {printMode === 'register' && (
        <div id="supplier-balances-register-printable" className="hidden">
          <div style={{ borderBottom: '2px solid #0f172a', paddingBottom: '10px', marginBottom: '14px', display: 'flex', justifyContent: 'space-between' }}>
            <div>
              <h1 style={{ fontSize: '18pt', fontWeight: 900, margin: 0 }}>
                BABY-BLOOM — SUPPLIER ACCOUNTS PAYABLE &amp; AGING REGISTER
              </h1>
              <p style={{ fontSize: '9pt', margin: '2px 0 0 0' }}>
                Total Net Payable: {formatLkr(metrics.totalOutstanding)} • Overdue Exposure: {formatLkr(metrics.totalOverdue)}
              </p>
            </div>
            <div style={{ textAlign: 'right', fontSize: '9pt' }}>
              Printed: {new Date().toLocaleString('en-GB')}
            </div>
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '9pt' }}>
            <thead>
              <tr style={{ borderBottom: '2px solid #0f172a', textAlign: 'left' }}>
                <th style={{ padding: '6px' }}>Code</th>
                <th style={{ padding: '6px' }}>Supplier Name</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Opening</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Purchases (Bills)</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Returns / Credit</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Payments</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Net Payable</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Overdue</th>
              </tr>
            </thead>
            <tbody>
              {filteredBalances.map((v) => (
                <tr key={v.vendor_id} style={{ borderBottom: '1px solid #cbd5e1' }}>
                  <td style={{ padding: '5px', fontWeight: 700 }}>{v.vendor_code}</td>
                  <td style={{ padding: '5px' }}>{v.vendor_name}</td>
                  <td style={{ padding: '5px', textAlign: 'right' }}>{formatLkr(v.opening_balance)}</td>
                  <td style={{ padding: '5px', textAlign: 'right' }}>{formatLkr(v.purchase_balance)}</td>
                  <td style={{ padding: '5px', textAlign: 'right' }}>{formatLkr(v.purchase_return_balance)}</td>
                  <td style={{ padding: '5px', textAlign: 'right' }}>{formatLkr(v.payment_balance)}</td>
                  <td style={{ padding: '5px', textAlign: 'right', fontWeight: 800 }}>{formatLkr(v.total_outstanding)}</td>
                  <td style={{ padding: '5px', textAlign: 'right' }}>{formatLkr(v.overdue_amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          DEDICATED PRINT LAYOUT 3: SUPPLIER PAYMENT DISBURSEMENT VOUCHER
      ═══════════════════════════════════════════════════════════════════════ */}
      {printMode === 'voucher' && inspectingPayment && (
        <div id="supplier-payment-voucher-printable" className="hidden">
          <div style={{ border: '2px solid #0f172a', padding: '16px' }}>
            <div style={{ borderBottom: '2px solid #0f172a', paddingBottom: '10px', marginBottom: '14px', display: 'flex', justifyContent: 'space-between' }}>
              <div>
                <h1 style={{ fontSize: '18pt', fontWeight: 900, margin: 0 }}>BABY-BLOOM RETAIL PVT LTD</h1>
                <p style={{ fontSize: '9pt', margin: 0 }}>Official Supplier Payment Disbursement Voucher</p>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '14pt', fontWeight: 900 }}>{inspectingPayment.payment_number}</div>
                <div style={{ fontSize: '9pt' }}>
                  Date: {new Date(inspectingPayment.payment_date || inspectingPayment.created_at || '').toLocaleDateString('en-GB')}
                </div>
              </div>
            </div>

            <p style={{ fontSize: '10.5pt', margin: '8px 0' }}>
              Paid to <strong>{inspectingPayment.vendor_name}</strong> ({inspectingPayment.vendor_code}) the sum of{' '}
              <strong>{formatLkr(inspectingPayment.amount)}</strong> via{' '}
              <strong>{inspectingPayment.payment_method.toUpperCase()}</strong>.
            </p>

            <div style={{ marginTop: '12px', fontSize: '9.5pt' }}>
              <div>Disbursing Branch: <strong>{inspectingPayment.branch_name || 'Main Flagship Store - Colombo 03'}</strong></div>
              {inspectingPayment.bank_account_name && (
                <div>Drawn on Bank Account: <strong>{inspectingPayment.bank_account_name}</strong></div>
              )}
              {inspectingPayment.reference_number && (
                <div>Reference / Cheque #: <strong>{inspectingPayment.reference_number}</strong></div>
              )}
              {inspectingPayment.notes && (
                <div>Payment Remarks: <em>{inspectingPayment.notes}</em></div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '36px', paddingTop: '10px', borderTop: '1px solid #cbd5e1', fontSize: '9pt' }}>
              <div>Prepared By: {inspectingPayment.created_user || 'Accounts Officer'}</div>
              <div>Checked By: ___________________</div>
              <div>Authorized Signatory: ___________________</div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default SupplierAccountsPage
