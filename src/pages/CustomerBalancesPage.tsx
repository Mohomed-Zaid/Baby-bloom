import React, { useEffect, useState, useMemo, useCallback } from 'react'
import { useLocation, Link, useParams, useNavigate } from 'react-router-dom'
import {
  Users,
  FileSpreadsheet,
  Search,
  RefreshCw,
  DollarSign,
  AlertTriangle,
  CheckCircle2,
  Printer,
  Plus,
  Filter,
  Calendar,
  CreditCard,
  Phone,
  Mail,
  FileText,
  Receipt,
  Check,
  X,
  Clock,
  ShieldAlert,
  TrendingUp,
  Wallet,
  Eye,
  Banknote,
  Landmark,
  Download,
  SlidersHorizontal,
  Scale,
  BadgeCheck,
  Ban,
  FilePlus2,
} from 'lucide-react'
import {
  listCustomerBalances,
  listCustomerStatement,
  getCustomerAgingBreakdown,
  getCustomerCreditProfiles,
  updateCustomerCreditProfile,
  postCustomerLedgerAdjustment,
  type CustomerAgingRow,
  type CustomerCreditProfileOverride,
} from '../services/sales'
import {
  fetchUnpaidCustomerInvoices,
  createAndPostCustomerReceipt,
  fetchBankAccountsLookup,
  fetchCustomerReceipts,
  fetchCustomerAccountDetail,
  type CustomerAccountDetailDataset,
} from '../services/financeService'
import { CustomerDetailView } from '../components/finance/CustomerDetailView'
import { createCheque, fetchCheques } from '../services/bankingService'
import { ChequeLinesSection, type ChequeLineItem } from '../components/finance/ChequeLinesSection'
import {
  findDuplicateChequeNumbers,
  isChequeLineValid,
  validateChequeLines,
} from '../lib/sriLankaBanks'
import { useBranchStore } from '../stores/branchStore'
import type { CustomerBalance, CustomerStatement } from '../types/sales'
import type { CustomerReceipt } from '../types/finance'

interface UnpaidInvoiceRow {
  id: string
  invoice_number: string
  invoice_date: string
  due_date: string
  grand_total: number
  paid_amount: number
  balance_amount: number
}

interface BankAccountOption {
  id: string
  bank_name: string
  account_number: string
  account_name: string
}

interface CustomerBalancesPageProps {
  mode?: 'balances' | 'statement'
}

type ActiveTabType = 'balances' | 'aging' | 'statement' | 'receipts'
type PrintModeType = 'statement' | 'register' | 'receipt'

const fmtLkr = (n: number | null | undefined) =>
  `LKR ${Number(n || 0).toLocaleString('en-LK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`

export function CustomerBalancesPage({ mode = 'balances' }: CustomerBalancesPageProps) {
  const location = useLocation()
  const navigate = useNavigate()
  const { customerId: routeCustomerId } = useParams<{ customerId?: string }>()
  const selectedBranchId = useBranchStore((s) => s.branchId) || 'branch-colombo'

  // Detailed Single-Customer View State
  const viewingCustomerId = routeCustomerId || ''
  const [customerDetailData, setCustomerDetailData] = useState<CustomerAccountDetailDataset | null>(null)
  const [loadingDetail, setLoadingDetail] = useState(false)

  // Determine initial tab from route or mode prop
  const resolveTabFromRoute = useCallback((): ActiveTabType => {
    if (location.pathname.includes('/statement') || mode === 'statement') {
      return 'statement'
    }
    return 'balances'
  }, [location.pathname, mode])

  const [tabOverride, setTabOverride] = useState<{ path: string; tab: ActiveTabType } | null>(null)
  const activeTab = tabOverride && tabOverride.path === location.pathname ? tabOverride.tab : resolveTabFromRoute()
  const setActiveTab = useCallback(
    (tab: ActiveTabType) => setTabOverride({ path: location.pathname, tab }),
    [location.pathname]
  )

  // Master Data State
  const [balances, setBalances] = useState<CustomerBalance[]>([])
  const [agingRows, setAgingRows] = useState<CustomerAgingRow[]>([])
  const [creditProfiles, setCreditProfiles] = useState<CustomerCreditProfileOverride[]>([])
  const [receiptsHistory, setReceiptsHistory] = useState<CustomerReceipt[]>([])
  const [bankAccounts, setBankAccounts] = useState<BankAccountOption[]>([])
  const [loading, setLoading] = useState(true)

  // Balances Tab Filter State
  const [searchQuery, setSearchQuery] = useState('')
  const [balanceFilter, setBalanceFilter] = useState<'all' | 'owing' | 'overdue' | 'watch_hold' | 'credit_bal'>('all')
  const [tierFilter, setTierFilter] = useState<'all' | 'vip' | 'corporate' | 'wholesale' | 'retail'>('all')

  // Statement Tab State
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('')
  const [customerDirectorySearch, setCustomerDirectorySearch] = useState('')
  const [statementEntries, setStatementEntries] = useState<CustomerStatement[]>([])
  const [stmtLoading, setStmtLoading] = useState(false)
  const [dateFrom, setDateFrom] = useState<string>('')
  const [dateTo, setDateTo] = useState<string>('')
  const [entryTypeFilter, setEntryTypeFilter] = useState<string>('')
  const [outstandingOnly, setOutstandingOnly] = useState(false)

  // Receipts Tab Filter State
  const [receiptSearch, setReceiptSearch] = useState('')
  const [receiptMethodFilter, setReceiptMethodFilter] = useState<'all' | 'cash' | 'bank_transfer' | 'card' | 'cheque'>('all')

  // Print Mode Controller
  const [printMode, setPrintMode] = useState<PrintModeType>('statement')

  // Drawer Inspector States
  const [inspectingReceipt, setInspectingReceipt] = useState<CustomerReceipt | null>(null)
  const [inspectingStatementEntry, setInspectingStatementEntry] = useState<CustomerStatement | null>(null)

  // Receive Payment & Allocation Modal State
  const [showReceiptModal, setShowReceiptModal] = useState(false)
  const [receiptCustomerId, setReceiptCustomerId] = useState<string>('')
  const [unpaidInvoices, setUnpaidInvoices] = useState<UnpaidInvoiceRow[]>([])
  const [loadingInvoices, setLoadingInvoices] = useState(false)
  const [paymentDate, setPaymentDate] = useState<string>(() => new Date().toISOString().split('T')[0] ?? '')
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'cheque' | 'bank' | 'other'>('cash')
  const [otherSubMethod, setOtherSubMethod] = useState<'other' | 'card'>('other')
  const [paymentAmount, setPaymentAmount] = useState<string>('')
  const [selectedBankId, setSelectedBankId] = useState<string>('')
  const [paymentReference, setPaymentReference] = useState<string>('')
  const [paymentNotes, setPaymentNotes] = useState<string>('')
  const [allocations, setAllocations] = useState<Record<string, number>>({})
  const [chequeLines, setChequeLines] = useState<ChequeLineItem[]>([])
  const [usedChequeNumbers, setUsedChequeNumbers] = useState<Set<string>>(() => new Set())
  const [submittingPayment, setSubmittingPayment] = useState(false)

  // Post Debit / Credit Adjustment Modal State
  const [showAdjustmentModal, setShowAdjustmentModal] = useState(false)
  const [adjCustomerId, setAdjCustomerId] = useState<string>('')
  const [adjEntryType, setAdjEntryType] = useState<'adjustment' | 'return' | 'cheque_return' | 'opening'>('adjustment')
  const [adjDirection, setAdjDirection] = useState<'debit' | 'credit'>('credit')
  const [adjAmount, setAdjAmount] = useState<string>('')
  const [adjDate, setAdjDate] = useState<string>(() => new Date().toISOString().split('T')[0] ?? '')
  const [adjRefNumber, setAdjRefNumber] = useState<string>('')
  const [adjNotes, setAdjNotes] = useState<string>('')
  const [submittingAdj, setSubmittingAdj] = useState(false)

  // Credit Limit & Hold Control Modal State
  const [showCreditControlModal, setShowCreditControlModal] = useState(false)
  const [ccCustomerId, setCcCustomerId] = useState<string>('')
  const [ccLimit, setCcLimit] = useState<string>('')
  const [ccDays, setCcDays] = useState<string>('30')
  const [ccStatus, setCcStatus] = useState<'active' | 'watch' | 'hold'>('active')
  const [ccTier, setCcTier] = useState<'retail' | 'wholesale' | 'corporate' | 'vip'>('retail')
  const [ccNotes, setCcNotes] = useState<string>('')
  const [submittingCc, setSubmittingCc] = useState(false)

  // Toast Notification
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  const triggerToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message })
    setTimeout(() => setToast(null), 4500)
  }, [])

  // Load All Customer Subledger Data
  const loadBalancesData = useCallback(async () => {
    await Promise.resolve()
    setLoading(true)
    try {
      const [balData, agingData, recData, banksData, inboundChequesData] = await Promise.all([
        listCustomerBalances(searchQuery),
        getCustomerAgingBreakdown(searchQuery),
        fetchCustomerReceipts(100),
        fetchBankAccountsLookup(),
        fetchCheques({ direction: 'inbound' }).catch(() => []),
      ])

      const used = new Set<string>()
      for (const chq of inboundChequesData || []) {
        if (chq.cheque_number && chq.status !== 'cancelled') {
          used.add(String(chq.cheque_number).trim())
        }
      }
      for (const rec of recData || []) {
        if (rec.payment_method === 'cheque' && rec.status !== 'reversed' && rec.card_reference) {
          used.add(String(rec.card_reference).trim())
        }
      }
      setUsedChequeNumbers(used)

      const profiles = getCustomerCreditProfiles()
      setCreditProfiles(profiles)
      setBalances(balData)
      setAgingRows(agingData)
      setReceiptsHistory(recData)
      setBankAccounts(banksData)

      if (banksData.length > 0 && !selectedBankId) {
        setSelectedBankId(banksData[0]?.id || '')
      }

      if (!selectedCustomerId && balData.length > 0) {
        const firstDebtor =
          balData.find((c) => c.customer_id !== 'cust-walkin' && Number(c.total_outstanding) > 0) ||
          balData.find((c) => c.customer_id !== 'cust-walkin') ||
          balData[0]
        if (firstDebtor) {
          setSelectedCustomerId(firstDebtor.customer_id)
        }
      }
    } catch (err: unknown) {
      triggerToast('error', err instanceof Error ? err.message : 'Failed to load customer subledger')
    } finally {
      setLoading(false)
    }
  }, [searchQuery, selectedBankId, selectedCustomerId, triggerToast])

  useEffect(() => {
    void Promise.resolve().then(() => loadBalancesData())
  }, [loadBalancesData])

  const loadCustomerDetailData = useCallback(
    async (custId: string) => {
      if (!custId) {
        setCustomerDetailData(null)
        return
      }
      await Promise.resolve()
      setLoadingDetail(true)
      try {
        const detail = await fetchCustomerAccountDetail(custId)
        setCustomerDetailData(detail)
      } catch (err: unknown) {
        triggerToast('error', err instanceof Error ? err.message : 'Failed to load customer detail view')
      } finally {
        setLoadingDetail(false)
      }
    },
    [triggerToast]
  )

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (!active) return
      if (viewingCustomerId) {
        void loadCustomerDetailData(viewingCustomerId)
      } else {
        setCustomerDetailData(null)
      }
    })
    return () => {
      active = false
    }
  }, [viewingCustomerId, loadCustomerDetailData])

  const balancesBasePath = location.pathname.includes('/finance/customer-balances')
    ? '/finance/customer-balances'
    : '/customers/balances'

  const openCustomerDetailView = (custId: string) => {
    navigate(`${balancesBasePath}/${custId}`)
  }

  const closeCustomerDetailView = () => {
    navigate(balancesBasePath)
  }

  // Load Customer Statement when selectedCustomerId or statement filters change
  const loadStatementData = useCallback(
    async (custId: string) => {
      if (!custId) return
      await Promise.resolve()
      setStmtLoading(true)
      try {
        const rows = await listCustomerStatement(
          custId,
          dateFrom || undefined,
          dateTo || undefined,
          undefined,
          entryTypeFilter || undefined,
          outstandingOnly
        )
        setStatementEntries(rows)
      } catch (err: unknown) {
        triggerToast('error', err instanceof Error ? err.message : 'Failed to load customer statement')
      } finally {
        setStmtLoading(false)
      }
    },
    [dateFrom, dateTo, entryTypeFilter, outstandingOnly, triggerToast]
  )

  useEffect(() => {
    if (selectedCustomerId) {
      void Promise.resolve().then(() => loadStatementData(selectedCustomerId))
    }
  }, [selectedCustomerId, loadStatementData])

  // Profile Lookup Map
  const profileMap = useMemo(() => {
    const map = new Map<string, CustomerCreditProfileOverride>()
    for (const p of creditProfiles) {
      map.set(p.customer_id, p)
    }
    return map
  }, [creditProfiles])

  // Filtered Balances List
  const filteredBalances = useMemo(() => {
    return balances.filter((c) => {
      const prof = profileMap.get(c.customer_id)
      if (balanceFilter === 'owing' && Number(c.total_outstanding) <= 0) return false
      if (balanceFilter === 'overdue' && Number(c.overdue_amount) <= 0) return false
      if (balanceFilter === 'watch_hold' && (!prof || prof.credit_status === 'active')) return false
      if (balanceFilter === 'credit_bal' && Number(c.return_balance) <= 0) return false
      if (tierFilter !== 'all' && (c.customer_type || 'retail') !== tierFilter) return false
      return true
    })
  }, [balances, balanceFilter, tierFilter, profileMap])

  // Filtered Customer Directory for Statement Sidebar
  const filteredDirectoryCustomers = useMemo(() => {
    const list = balances.filter((c) => c.customer_id !== 'cust-walkin')
    if (!customerDirectorySearch.trim()) return list
    const q = customerDirectorySearch.toLowerCase()
    return list.filter(
      (c) =>
        c.customer_name.toLowerCase().includes(q) ||
        c.customer_code.toLowerCase().includes(q) ||
        (c.phone && c.phone.toLowerCase().includes(q))
    )
  }, [balances, customerDirectorySearch])

  // Filtered Receipts History
  const filteredReceipts = useMemo(() => {
    return receiptsHistory.filter((r) => {
      if (receiptMethodFilter !== 'all' && r.payment_method !== receiptMethodFilter) return false
      if (receiptSearch.trim()) {
        const q = receiptSearch.toLowerCase()
        const matchNum = r.receipt_number.toLowerCase().includes(q)
        const matchCust = r.customer?.name?.toLowerCase().includes(q) || r.customer?.customer_code?.toLowerCase().includes(q)
        const matchNotes = r.notes?.toLowerCase().includes(q)
        if (!matchNum && !matchCust && !matchNotes) return false
      }
      return true
    })
  }, [receiptsHistory, receiptMethodFilter, receiptSearch])

  // Executive KPIs
  const kpis = useMemo(() => {
    const activeCustomers = balances.filter((b) => b.customer_id !== 'cust-walkin')
    const totalReceivable = activeCustomers.reduce((s, b) => s + Math.max(0, Number(b.total_outstanding || 0)), 0)
    const totalOverdue = activeCustomers.reduce((s, b) => s + Math.max(0, Number(b.overdue_amount || 0)), 0)
    const totalCollected = activeCustomers.reduce((s, b) => s + Math.max(0, Number(b.payment_balance || 0)), 0)
    const totalCreditIssued = activeCustomers.reduce((s, b) => s + Math.max(0, Number(b.credit_limit || 0)), 0)
    const totalUnappliedCredits = activeCustomers.reduce((s, b) => s + Math.max(0, Number(b.return_balance || 0)), 0)

    const debtorsCount = activeCustomers.filter((b) => Number(b.total_outstanding) > 0).length
    const overdueCustomersCount = activeCustomers.filter((b) => Number(b.overdue_amount) > 0).length
    const holdOrWatchCount = creditProfiles.filter(
      (p) => p.customer_id !== 'cust-walkin' && (p.credit_status === 'hold' || p.credit_status === 'watch')
    ).length

    const b0_30 = agingRows.reduce((s, r) => s + r.bucket_0_30, 0)
    const b31_60 = agingRows.reduce((s, r) => s + r.bucket_31_60, 0)
    const b61_90 = agingRows.reduce((s, r) => s + r.bucket_61_90, 0)
    const b90_plus = agingRows.reduce((s, r) => s + r.bucket_90_plus, 0)
    const grossAgingSum = Math.max(1, b0_30 + b31_60 + b61_90 + b90_plus)

    const creditUtilizationPct =
      totalCreditIssued > 0 ? Math.min(100, Math.round((totalReceivable / totalCreditIssued) * 100)) : 0

    return {
      totalReceivable,
      totalOverdue,
      totalCollected,
      totalCreditIssued,
      totalUnappliedCredits,
      debtorsCount,
      overdueCustomersCount,
      holdOrWatchCount,
      creditUtilizationPct,
      b0_30,
      b31_60,
      b61_90,
      b90_plus,
      grossAgingSum,
      totalAccounts: activeCustomers.length,
    }
  }, [balances, agingRows, creditProfiles])

  const selectedCustomer = useMemo(
    () => balances.find((b) => b.customer_id === selectedCustomerId) || null,
    [balances, selectedCustomerId]
  )

  const selectedCustomerProfile = useMemo(
    () => (selectedCustomerId ? profileMap.get(selectedCustomerId) || null : null),
    [profileMap, selectedCustomerId]
  )

  const selectedCustomerAging = useMemo(
    () => agingRows.find((r) => r.customer_id === selectedCustomerId) || null,
    [agingRows, selectedCustomerId]
  )

  // Statement Summary Totals
  const statementTotals = useMemo(() => {
    const totalDebit = statementEntries.reduce((s, e) => s + Number(e.debit_amount || 0), 0)
    const totalCredit = statementEntries.reduce((s, e) => s + Number(e.credit_amount || 0), 0)
    const closingBalance =
      statementEntries.length > 0
        ? Number(statementEntries[statementEntries.length - 1]?.running_balance || 0)
        : Number(selectedCustomer?.total_outstanding || 0)
    return { totalDebit, totalCredit, closingBalance }
  }, [statementEntries, selectedCustomer])

  const isAllChequesValid = useMemo(() => {
    if (chequeLines.length === 0) return false
    const dupes = findDuplicateChequeNumbers(chequeLines.map((c) => c.chequeNumber))
    if (dupes.size > 0) return false
    return chequeLines.every((c) => isChequeLineValid(c, usedChequeNumbers))
  }, [chequeLines, usedChequeNumbers])

  // Open Receive Payment Modal for a Customer
  const openReceivePaymentModal = async (customerId: string) => {
    const today = new Date().toISOString().split('T')[0] ?? ''
    setReceiptCustomerId(customerId)
    setShowReceiptModal(true)
    setLoadingInvoices(true)
    setAllocations({})
    setPaymentDate(today)
    setPaymentMethod('cash')
    setOtherSubMethod('other')
    setPaymentReference('')
    setPaymentNotes('')

    const cust = balances.find((b) => b.customer_id === customerId)
    const defaultAmt = cust && Number(cust.total_outstanding) > 0 ? Number(cust.total_outstanding) : 0
    setPaymentAmount(defaultAmt > 0 ? String(defaultAmt) : '')
    setChequeLines([
      {
        id: `chq-ar-${Date.now()}`,
        chequeDate: today,
        chequeNumber: '',
        amount: defaultAmt,
        bankCode: '',
        bankName: '',
      },
    ])

    try {
      const [invs, inboundCheques] = await Promise.all([
        fetchUnpaidCustomerInvoices(customerId),
        fetchCheques({ direction: 'inbound' }).catch(() => []),
      ])
      setUnpaidInvoices(invs)

      if (inboundCheques && inboundCheques.length > 0) {
        setUsedChequeNumbers((prev) => {
          const next = new Set(prev)
          for (const c of inboundCheques) {
            if (c.cheque_number && c.status !== 'cancelled') {
              next.add(String(c.cheque_number).trim())
            }
          }
          return next
        })
      }

      let rem = defaultAmt
      const nextAlloc: Record<string, number> = {}
      for (const inv of invs) {
        if (rem <= 0) break
        const alloc = Math.min(rem, Number(inv.balance_amount || 0))
        if (alloc > 0) {
          nextAlloc[inv.id] = alloc
          rem -= alloc
        }
      }
      setAllocations(nextAlloc)
    } catch {
      setUnpaidInvoices([])
    } finally {
      setLoadingInvoices(false)
    }
  }

  // Handle FIFO Auto-Allocation
  const handleAutoAllocateFifo = (amtStr: string) => {
    setPaymentAmount(amtStr)
    let rem = Number(amtStr) || 0
    const nextAlloc: Record<string, number> = {}
    for (const inv of unpaidInvoices) {
      if (rem <= 0) break
      const alloc = Math.min(rem, Number(inv.balance_amount || 0))
      if (alloc > 0) {
        nextAlloc[inv.id] = Number(alloc.toFixed(2))
        rem -= alloc
      }
    }
    setAllocations(nextAlloc)
  }

  const handleChequeLinesChange = (nextLines: ChequeLineItem[]) => {
    setChequeLines(nextLines)
    const chequeTotal = nextLines.reduce((sum, l) => sum + Number(l.amount || 0), 0)
    handleAutoAllocateFifo(chequeTotal > 0 ? String(Number(chequeTotal.toFixed(2))) : '')
  }

  const totalAllocatedAmount = useMemo(
    () => Object.values(allocations).reduce((s, v) => s + Number(v || 0), 0),
    [allocations]
  )

  const handlePostCustomerReceipt = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!receiptCustomerId) {
      triggerToast('error', 'Please select a customer account')
      return
    }

    const cust = balances.find((b) => b.customer_id === receiptCustomerId)
    const customerName = cust?.customer_name || 'Customer'

    if (paymentMethod === 'cheque') {
      const validation = validateChequeLines(chequeLines, usedChequeNumbers)
      if (!validation.valid) {
        triggerToast('error', validation.error || 'Please check cheque details.')
        return
      }

      setSubmittingPayment(true)
      try {
        // Prepare remaining invoice allocation queue (honoring manual allocation edits or FIFO)
        const manualAlloc = Object.entries(allocations)
          .filter(([, val]) => Number(val) > 0)
          .map(([invoice_id, allocated_amount]) => ({
            invoice_id,
            remaining: Number(allocated_amount),
          }))

        const baseAlloc =
          manualAlloc.length > 0
            ? manualAlloc
            : unpaidInvoices.map((inv) => ({
                invoice_id: inv.id,
                remaining: Number(inv.balance_amount || 0),
              }))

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
            branch_id: selectedBranchId,
            direction: 'inbound',
            bank_account_id: selectedBankId || undefined,
            cheque_number: line.chequeNumber.trim(),
            payee_payor_name: customerName,
            bank_name: line.bankName.trim() || undefined,
            amount: Number(line.amount),
            issue_date: paymentDate,
            due_date: line.chequeDate || paymentDate,
            notes:
              paymentNotes ||
              `Customer cheque ${line.chequeNumber.trim()}${line.bankName ? ` (${line.bankName})` : ''}`,
          }).catch(() => null)

          const res = await createAndPostCustomerReceipt(
            {
              branch_id: selectedBranchId,
              customer_id: receiptCustomerId,
              payment_method: 'cheque',
              amount: Number(line.amount),
              receipt_date: line.chequeDate || paymentDate,
              bank_account_id: selectedBankId || undefined,
              cheque_id: createdChq?.id,
              skip_cheque_auto_register: true,
              card_reference: line.chequeNumber.trim(),
              notes:
                paymentNotes ||
                `Customer Cheque ${line.chequeNumber.trim()}${line.bankName ? ` (${line.bankName})` : ''}`,
            },
            chequeAllocs
          )
          lastReceiptNo = res.receipt_number
          totalReceived += Number(line.amount)
        }

        triggerToast(
          'success',
          `${chequeLines.length > 1 ? `${chequeLines.length} cheque receipts` : `Official Receipt ${lastReceiptNo}`} posted (${fmtLkr(totalReceived)})`
        )
        setShowReceiptModal(false)
        await loadBalancesData()
        if (selectedCustomerId === receiptCustomerId) {
          await loadStatementData(receiptCustomerId)
        }
        if (viewingCustomerId === receiptCustomerId) {
          await loadCustomerDetailData(receiptCustomerId)
        }
      } catch (err: unknown) {
        triggerToast('error', err instanceof Error ? err.message : 'Failed to post cheque receipt')
      } finally {
        setSubmittingPayment(false)
      }
      return
    }

    const amt = Number(paymentAmount)
    if (!amt || amt <= 0) {
      triggerToast('error', 'Enter a valid payment receipt amount greater than 0')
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
    const otherTag = paymentMethod === 'other' && otherSubMethod === 'other' ? '[Other] ' : ''

    setSubmittingPayment(true)
    try {
      const manualAlloc = Object.entries(allocations)
        .filter(([, val]) => Number(val) > 0)
        .map(([invoice_id, allocated_amount]) => ({
          invoice_id,
          allocated_amount: Number(allocated_amount),
        }))

      let allocPayload = manualAlloc
      if (allocPayload.length === 0 && unpaidInvoices.length > 0) {
        let rem = amt
        allocPayload = []
        for (const inv of unpaidInvoices) {
          if (rem <= 0) break
          const slice = Math.min(rem, Number(inv.balance_amount || 0))
          if (slice > 0) {
            allocPayload.push({ invoice_id: inv.id, allocated_amount: Number(slice.toFixed(2)) })
            rem -= slice
          }
        }
      }

      const resolvedBankForReceipt =
        paymentMethod === 'bank'
          ? selectedBankId || bankAccounts[0]?.id || undefined
          : paymentMethod === 'other'
            ? selectedBankId || bankAccounts[0]?.id || undefined
            : undefined

      const res = await createAndPostCustomerReceipt(
        {
          branch_id: selectedBranchId,
          customer_id: receiptCustomerId,
          payment_method: resolvedMethod,
          amount: amt,
          receipt_date: paymentDate,
          bank_account_id: resolvedBankForReceipt,
          card_reference: paymentReference || undefined,
          notes:
            paymentNotes ||
            `${otherTag}Customer Receipt Allocation (${paymentMethod.toUpperCase()})`,
        },
        allocPayload
      )

      triggerToast('success', `Official Receipt ${res.receipt_number} posted & allocated (${fmtLkr(amt)})`)
      setShowReceiptModal(false)
      await loadBalancesData()
      if (selectedCustomerId === receiptCustomerId) {
        await loadStatementData(receiptCustomerId)
      }
      if (viewingCustomerId === receiptCustomerId) {
        await loadCustomerDetailData(receiptCustomerId)
      }
    } catch (err: unknown) {
      triggerToast('error', err instanceof Error ? err.message : 'Failed to post customer receipt')
    } finally {
      setSubmittingPayment(false)
    }
  }

  // Open Post Debit / Credit Adjustment Modal
  const openAdjustmentModal = (customerId?: string) => {
    const targetId = customerId || selectedCustomerId || balances.find((b) => b.customer_id !== 'cust-walkin')?.customer_id || ''
    setAdjCustomerId(targetId)
    setAdjEntryType('return')
    setAdjDirection('credit')
    setAdjAmount('')
    setAdjDate(new Date().toISOString().split('T')[0] ?? '')
    setAdjRefNumber('')
    setAdjNotes('')
    setShowAdjustmentModal(true)
  }

  const handlePostAdjustment = async (e: React.FormEvent) => {
    e.preventDefault()
    const amt = Number(adjAmount)
    if (!adjCustomerId) {
      triggerToast('error', 'Please select a customer account')
      return
    }
    if (!amt || amt <= 0) {
      triggerToast('error', 'Please enter a valid adjustment amount greater than 0')
      return
    }
    if (!adjNotes.trim()) {
      triggerToast('error', 'Please provide an audit reason / narration for this subledger adjustment')
      return
    }

    setSubmittingAdj(true)
    try {
      const created = await postCustomerLedgerAdjustment({
        customer_id: adjCustomerId,
        entry_date: adjDate,
        entry_type: adjEntryType,
        direction: adjDirection,
        amount: amt,
        reference_number: adjRefNumber || undefined,
        notes: adjNotes.trim(),
      })

      triggerToast(
        'success',
        `${adjDirection === 'debit' ? 'Debit' : 'Credit'} Note ${created.reference_number} (${fmtLkr(amt)}) posted to customer ledger`
      )
      setShowAdjustmentModal(false)
      await loadBalancesData()
      if (selectedCustomerId === adjCustomerId) {
        await loadStatementData(adjCustomerId)
      }
    } catch (err: unknown) {
      triggerToast('error', err instanceof Error ? err.message : 'Failed to post customer ledger adjustment')
    } finally {
      setSubmittingAdj(false)
    }
  }

  // Open Credit Limit & Hold Control Modal
  const openCreditControlModal = (customerId: string) => {
    const prof = profileMap.get(customerId)
    const bal = balances.find((b) => b.customer_id === customerId)
    setCcCustomerId(customerId)
    setCcLimit(String(prof?.credit_limit ?? bal?.credit_limit ?? 50000))
    setCcDays(String(prof?.credit_days ?? 30))
    setCcStatus(prof?.credit_status ?? 'active')
    setCcTier((prof?.customer_type ?? bal?.customer_type ?? 'retail') as 'retail' | 'wholesale' | 'vip' | 'corporate')
    setCcNotes(prof?.notes ?? '')
    setShowCreditControlModal(true)
  }

  const handleSaveCreditControl = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!ccCustomerId) return
    setSubmittingCc(true)
    try {
      await updateCustomerCreditProfile({
        customer_id: ccCustomerId,
        credit_limit: Number(ccLimit) || 0,
        credit_days: Number(ccDays) || 30,
        credit_status: ccStatus,
        customer_type: ccTier,
        notes: ccNotes.trim(),
      })
      triggerToast('success', 'Customer credit policy & account status updated')
      setShowCreditControlModal(false)
      await loadBalancesData()
    } catch (err: unknown) {
      triggerToast('error', err instanceof Error ? err.message : 'Failed to update credit policy')
    } finally {
      setSubmittingCc(false)
    }
  }

  // Dedicated Print Helpers
  const handlePrintStatement = () => {
    setPrintMode('statement')
    setTimeout(() => window.print(), 120)
  }

  const handlePrintBalancesRegister = () => {
    setPrintMode('register')
    setTimeout(() => window.print(), 120)
  }

  const handlePrintReceiptVoucher = (rec: CustomerReceipt) => {
    setInspectingReceipt(rec)
    setPrintMode('receipt')
    setTimeout(() => window.print(), 140)
  }

  // CSV Exports
  const handleExportBalancesCsv = () => {
    const headers = [
      'Customer Code',
      'Customer Name',
      'Tier',
      'Credit Status',
      'Phone',
      'Credit Limit (LKR)',
      'Opening Balance (LKR)',
      'Gross Invoiced (LKR)',
      'Returns & Credits (LKR)',
      'Payments Collected (LKR)',
      'Cheque Returns (LKR)',
      'Net Outstanding (LKR)',
      'Overdue Amount (LKR)',
      'Next Due Date',
    ]
    const rows = filteredBalances.map((b) => {
      const prof = profileMap.get(b.customer_id)
      return [
        b.customer_code,
        `"${(b.customer_name || '').replace(/"/g, '""')}"`,
        (b.customer_type || 'retail').toUpperCase(),
        (prof?.credit_status || 'active').toUpperCase(),
        b.phone || '',
        Number(b.credit_limit || 0).toFixed(2),
        Number(b.opening_balance || 0).toFixed(2),
        Number(b.invoice_balance || 0).toFixed(2),
        Number(b.return_balance || 0).toFixed(2),
        Number(b.payment_balance || 0).toFixed(2),
        Number(b.cheque_return_balance || 0).toFixed(2),
        Number(b.total_outstanding || 0).toFixed(2),
        Number(b.overdue_amount || 0).toFixed(2),
        b.next_due_date || '',
      ].join(',')
    })
    const csvContent = [headers.join(','), ...rows].join('\n')
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `BabyBloom_Customer_Balances_${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
    triggerToast('success', `Exported ${filteredBalances.length} customer balance records to CSV`)
  }

  const handleExportStatementCsv = () => {
    if (!selectedCustomer) return
    const headers = [
      'Entry Date',
      'Entry Type',
      'Reference Number',
      'Narration / Particulars',
      'Branch',
      'Due Date',
      'Debit (LKR)',
      'Credit (LKR)',
      'Running Balance (LKR)',
    ]
    const rows = statementEntries.map((e) =>
      [
        e.entry_date,
        e.entry_type.toUpperCase(),
        e.reference_number || '',
        `"${(e.notes || '').replace(/"/g, '""')}"`,
        `"${(e.branch_name || '').replace(/"/g, '""')}"`,
        e.due_date || '',
        Number(e.debit_amount || 0).toFixed(2),
        Number(e.credit_amount || 0).toFixed(2),
        Number(e.running_balance || 0).toFixed(2),
      ].join(',')
    )
    const csvContent = [headers.join(','), ...rows].join('\n')
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `Statement_${selectedCustomer.customer_code}_${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
    triggerToast('success', `Exported Statement of Account for ${selectedCustomer.customer_name}`)
  }

  const applyDatePreset = (days: number | null) => {
    if (days === null) {
      setDateFrom('')
      setDateTo('')
      return
    }
    const end = new Date().toISOString().split('T')[0] ?? ''
    const start = new Date(Date.now() - days * 86400 * 1000).toISOString().split('T')[0] ?? ''
    setDateFrom(start)
    setDateTo(end)
  }

  const getEntryBadge = (type: CustomerStatement['entry_type']) => {
    switch (type) {
      case 'invoice':
        return {
          label: 'Sales Invoice',
          cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
        }
      case 'payment':
        return {
          label: 'Payment Receipt',
          cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
        }
      case 'return':
        return {
          label: 'Sales Return / CN',
          cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
        }
      case 'cheque_return':
        return {
          label: 'Cheque Dishonoured',
          cls: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
        }
      case 'opening':
        return {
          label: 'Opening Balance',
          cls: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
        }
      default:
        return {
          label: 'Ledger Adjustment',
          cls: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
        }
    }
  }

  const getCreditStatusBadge = (status?: 'active' | 'watch' | 'hold') => {
    if (status === 'hold') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-rose-500/20 text-rose-300 border border-rose-500/40">
          <Ban size={10} /> Credit Hold
        </span>
      )
    }
    if (status === 'watch') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-500/20 text-amber-300 border border-amber-500/40">
          <AlertTriangle size={10} /> Watchlist
        </span>
      )
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
        <BadgeCheck size={10} /> Good Standing
      </span>
    )
  }

  return (
    <div
      className="min-h-screen text-[#e2f1ef] p-6 space-y-6"
      style={{
        background: 'radial-gradient(circle at 50% 20%, #0e3b37 0%, #082321 55%, #031413 100%)',
      }}
    >
      {/* ── TOAST NOTIFICATION ──────────────────────────────────────────────── */}
      {toast && (
        <div
          className={`fixed top-4 right-4 z-50 px-4 py-3 rounded-xl border shadow-2xl flex items-center gap-3 transition-all duration-300 no-print ${
            toast.type === 'error'
              ? 'bg-[#1e0a0f] border-[#5e1624] text-[#f43f5e]'
              : 'bg-[#062320] border-[#164e48] text-[#38d4c5]'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 shrink-0" />
          ) : (
            <AlertTriangle className="w-5 h-5 shrink-0" />
          )}
          <span className="text-sm font-medium">{toast.message}</span>
          <button onClick={() => setToast(null)} className="ml-2 text-[#7aa5a0] hover:text-white">
            <X size={14} />
          </button>
        </div>
      )}

      {/* ── SUB-NAVIGATION BAR ─────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#041917]/90 border border-[#164e48] rounded-xl px-4 py-2.5 backdrop-blur-md no-print">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/customers/balances"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs transition-all ${
              activeTab !== 'statement'
                ? 'font-bold bg-[#10b981] text-[#021110] shadow-sm'
                : 'font-medium text-[#8fa89e] hover:text-white hover:bg-[#0c2e2a]'
            }`}
          >
            <Users size={14} /> Customer Balances
          </Link>
          <Link
            to="/customers/statement"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs transition-all ${
              activeTab === 'statement'
                ? 'font-bold bg-[#10b981] text-[#021110] shadow-sm'
                : 'font-medium text-[#8fa89e] hover:text-white hover:bg-[#0c2e2a]'
            }`}
          >
            <FileSpreadsheet size={14} /> Customer Statement
          </Link>
          <Link
            to="/inventory/customer-orders"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#8fa89e] hover:text-white hover:bg-[#0c2e2a] transition-all"
          >
            <FileText size={14} /> Customer Orders
          </Link>
          <Link
            to="/sales/pos"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#8fa89e] hover:text-white hover:bg-[#0c2e2a] transition-all"
          >
            <CreditCard size={14} /> POS Terminal
          </Link>
        </div>

        <div className="flex items-center gap-2 text-[11px] font-mono">
          <span className="px-2.5 py-0.5 rounded bg-[#082824] border border-[#164e48] text-amber-300">
            Net Receivable: {fmtLkr(kpis.totalReceivable)}
          </span>
          <span className="px-2.5 py-0.5 rounded bg-[#1e0a0f] border border-[#5e1624] text-[#fb7185]">
            Overdue: {fmtLkr(kpis.totalOverdue)}
          </span>
        </div>
      </div>

      {viewingCustomerId ? (
        <CustomerDetailView
          detail={customerDetailData}
          loading={loadingDetail}
          onBack={closeCustomerDetailView}
          onAddPayment={(cid) => void openReceivePaymentModal(cid)}
          onOpenStatement={(cid) => {
            setSelectedCustomerId(cid)
            setActiveTab('statement')
            navigate('/customers/balances')
          }}
          onInspectReceipt={(rec) => setInspectingReceipt(rec)}
        />
      ) : (
        <>
          {/* ── PAGE HEADER ────────────────────────────────────────────────────── */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#164e48] pb-6 no-print">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-[#0a2f2b] border border-[#164e48] rounded-xl text-[#38d4c5] shadow-inner">
            {activeTab === 'statement' ? <FileSpreadsheet className="w-8 h-8" /> : <Users className="w-8 h-8" />}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-white">
                {activeTab === 'statement' ? 'Customer Statement of Account' : 'Customer Balances & Credit Control'}
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#0a2f2b] text-[#38d4c5] border border-[#164e48]">
                Accounts Receivable Subledger
              </span>
            </div>
            <p className="text-sm text-[#7aa5a0] mt-0.5">
              Debtor balances, 30/60/90+ day aging, chronological statements, credit limits & FIFO receipt allocation
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadBalancesData()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#164e48] rounded-xl text-xs font-semibold text-[#a0c4c0] bg-[#0c2e2a] hover:bg-[#12423c] hover:text-white transition-colors"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin text-[#38d4c5]' : ''} />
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
            onClick={activeTab === 'statement' ? handlePrintStatement : handlePrintBalancesRegister}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#164e48] rounded-xl text-xs font-semibold text-[#a0c4c0] bg-[#0c2e2a] hover:bg-[#12423c] hover:text-white transition-colors"
          >
            <Printer size={14} className="text-[#38d4c5]" />
            {activeTab === 'statement' ? 'Print Statement' : 'Print Aging Register'}
          </button>

          <button
            type="button"
            onClick={() => openAdjustmentModal(selectedCustomerId)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#164e48] rounded-xl text-xs font-semibold text-[#38d4c5] bg-[#0a2e2a] hover:bg-[#12423c] transition-colors"
          >
            <FilePlus2 size={14} />
            Post Dr / Cr Note
          </button>

          <button
            type="button"
            onClick={() => {
              const defaultCust =
                selectedCustomerId ||
                balances.find((b) => b.customer_id !== 'cust-walkin' && b.total_outstanding > 0)?.customer_id ||
                balances[0]?.customer_id ||
                ''
              if (defaultCust) void openReceivePaymentModal(defaultCust)
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#00b4d8] hover:bg-[#0096c7] text-[#031413] rounded-xl text-xs font-bold shadow-lg shadow-[#00b4d8]/20 transition-all"
          >
            <Plus size={15} />
            Receive Payment
          </button>
        </div>
      </div>

      {/* ── 5 RECEIVABLES KPI CARDS ────────────────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 no-print">
        <div
          onClick={() => setActiveTab('balances')}
          className="cursor-pointer bg-[#061e1c]/90 p-4 rounded-xl border border-[#164e48] hover:border-amber-400/50 shadow-lg flex items-center justify-between backdrop-blur-md transition-all"
        >
          <div>
            <p className="text-[11px] font-semibold text-[#7aa5a0] uppercase tracking-wider">1. Net Receivable</p>
            <p className="text-xl font-bold font-mono text-amber-300 mt-1">{fmtLkr(kpis.totalReceivable)}</p>
            <span className="text-[11px] text-[#7aa5a0] mt-0.5 block">{kpis.debtorsCount} debtor accounts</span>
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
            <p className="text-xl font-bold font-mono text-[#fb7185] mt-1">{fmtLkr(kpis.totalOverdue)}</p>
            <span className="text-[11px] text-[#fb7185] mt-0.5 block">
              {kpis.overdueCustomersCount} past due • 90+d {fmtLkr(kpis.b90_plus)}
            </span>
          </div>
          <div className="p-3 bg-[#1e0a0f] border border-[#5e1624] rounded-xl text-[#fb7185]">
            <ShieldAlert size={22} />
          </div>
        </div>

        <div
          onClick={() => setActiveTab('receipts')}
          className="cursor-pointer bg-[#061e1c]/90 p-4 rounded-xl border border-[#164e48] hover:border-[#34d399]/50 shadow-lg flex items-center justify-between backdrop-blur-md transition-all"
        >
          <div>
            <p className="text-[11px] font-semibold text-[#7aa5a0] uppercase tracking-wider">3. Receipts Collected</p>
            <p className="text-xl font-bold font-mono text-[#34d399] mt-1">{fmtLkr(kpis.totalCollected)}</p>
            <span className="text-[11px] text-[#34d399] mt-0.5 block">{receiptsHistory.length} posted vouchers</span>
          </div>
          <div className="p-3 bg-[#092920] border border-[#059669]/30 rounded-xl text-[#34d399]">
            <Wallet size={22} />
          </div>
        </div>

        <div
          onClick={() => setActiveTab('balances')}
          className="cursor-pointer bg-[#061e1c]/90 p-4 rounded-xl border border-[#164e48] hover:border-[#38bdf8]/50 shadow-lg flex items-center justify-between backdrop-blur-md transition-all"
        >
          <div className="flex-1 mr-3">
            <p className="text-[11px] font-semibold text-[#7aa5a0] uppercase tracking-wider">4. Credit Utilization</p>
            <p className="text-2xl font-bold font-mono text-[#38bdf8] mt-1">{kpis.creditUtilizationPct}%</p>
            <div className="w-full h-1.5 bg-[#0c2e2a] rounded-full overflow-hidden mt-1.5">
              <div
                className={`h-full rounded-full ${
                  kpis.creditUtilizationPct > 80 ? 'bg-rose-500' : kpis.creditUtilizationPct > 55 ? 'bg-amber-400' : 'bg-[#38bdf8]'
                }`}
                style={{ width: `${kpis.creditUtilizationPct}%` }}
              />
            </div>
          </div>
          <div className="p-3 bg-[#0d2f40] border border-[#0284c7]/30 rounded-xl text-[#38bdf8]">
            <TrendingUp size={22} />
          </div>
        </div>

        <div
          onClick={() => setActiveTab('balances')}
          className="cursor-pointer bg-[#061e1c]/90 p-4 rounded-xl border border-[#164e48] hover:border-[#c084fc]/50 shadow-lg flex items-center justify-between backdrop-blur-md transition-all"
        >
          <div>
            <p className="text-[11px] font-semibold text-[#7aa5a0] uppercase tracking-wider">5. Credit Governance</p>
            <p className="text-2xl font-bold font-mono text-[#c084fc] mt-1">{kpis.holdOrWatchCount}</p>
            <span className="text-[11px] text-[#c084fc] mt-0.5 block">
              On hold / watch of {kpis.totalAccounts} accounts
            </span>
          </div>
          <div className="p-3 bg-[#26153b] border border-[#9333ea]/30 rounded-xl text-[#c084fc]">
            <Scale size={22} />
          </div>
        </div>
      </div>

      {/* ── WORKSPACE TABS ────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#164e48] pb-3 no-print">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'balances', icon: Users, label: `1. Customer Balances Ledger (${balances.length})` },
              { id: 'aging', icon: Clock, label: '2. Receivables Aging (30/60/90+)' },
              { id: 'statement', icon: FileSpreadsheet, label: '3. Statement of Account' },
              { id: 'receipts', icon: Receipt, label: `4. Payment Receipts & Allocations (${receiptsHistory.length})` },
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
          TAB 1: CUSTOMER BALANCES LEDGER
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
                placeholder="Search customer name, code (CUST-101), phone or email..."
                className="w-full pl-10 pr-4 py-2.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-sm text-white placeholder-[#527d78] focus:outline-none focus:border-[#38d4c5]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-[#7aa5a0] flex items-center gap-1 mr-1">
                <Filter size={13} /> Status:
              </span>
              {(
                [
                  { id: 'all', label: 'All Accounts' },
                  { id: 'owing', label: 'Has Receivable (> 0)' },
                  { id: 'overdue', label: 'Overdue Risk' },
                  { id: 'watch_hold', label: 'Credit Watch / Hold' },
                  { id: 'credit_bal', label: 'Has Return Credit' },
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

              <select
                value={tierFilter}
                onChange={(e) => setTierFilter(e.target.value as 'all' | 'retail' | 'wholesale' | 'vip' | 'corporate')}
                className="ml-1 px-3 py-1.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-xs text-white"
              >
                <option value="all">All Customer Tiers</option>
                <option value="vip">VIP Nursery Club</option>
                <option value="corporate">Corporate / Institutional</option>
                <option value="wholesale">Wholesale Partner</option>
                <option value="retail">Retail Counter</option>
              </select>
            </div>
          </div>

          {/* Customer Balances Table */}
          <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl overflow-hidden shadow-lg backdrop-blur-md">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#0a2f2b] border-b border-[#164e48] text-[11px] font-bold uppercase tracking-wider text-[#7aa5a0]">
                    <th className="py-3.5 px-4">Customer Account</th>
                    <th className="py-3.5 px-3">Governance</th>
                    <th className="py-3.5 px-3 text-right">Credit Limit</th>
                    <th className="py-3.5 px-3 text-right">Invoiced (+Open)</th>
                    <th className="py-3.5 px-3 text-right">Returns / CN</th>
                    <th className="py-3.5 px-3 text-right">Receipts Paid</th>
                    <th className="py-3.5 px-3 text-right">Net Receivable</th>
                    <th className="py-3.5 px-3 text-right">Overdue</th>
                    <th className="py-3.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#0c3830]/70 text-sm">
                  {loading ? (
                    <tr>
                      <td colSpan={9} className="py-12 text-center text-[#7aa5a0]">
                        Loading customer subledger balances...
                      </td>
                    </tr>
                  ) : filteredBalances.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-12 text-center text-[#7aa5a0]">
                        No customer accounts match the selected filter criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredBalances.map((c) => {
                      const prof = profileMap.get(c.customer_id)
                      const creditLimit = Number(c.credit_limit || 0)
                      const outstanding = Number(c.total_outstanding || 0)
                      const overdue = Number(c.overdue_amount || 0)
                      const utilPct =
                        creditLimit > 0 ? Math.min(100, Math.round((outstanding / creditLimit) * 100)) : 0
                      const grossDebit = Number(c.opening_balance || 0) + Number(c.invoice_balance || 0)

                      return (
                        <tr
                          key={c.customer_id}
                          className="hover:bg-[#0c2e2a]/60 transition group"
                        >
                          <td className="py-3.5 px-4">
                            <div className="flex items-start gap-2.5">
                              <div className="w-9 h-9 rounded-xl bg-[#041917] border border-[#164e48] flex items-center justify-center text-xs font-extrabold text-[#38d4c5] shrink-0">
                                {c.customer_name.slice(0, 2).toUpperCase()}
                              </div>
                              <div>
                                <div className="font-bold text-white flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => openCustomerDetailView(c.customer_id)}
                                    className="hover:text-[#38d4c5] transition text-left cursor-pointer"
                                    title="Open detailed customer invoices & payment activity"
                                  >
                                    {c.customer_name}
                                  </button>
                                  <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-[#041917] text-[#38d4c5] border border-[#164e48]">
                                    {c.customer_code}
                                  </span>
                                  <span className="px-2 py-0.5 rounded text-[10px] uppercase font-bold bg-teal-500/10 text-teal-300 border border-teal-500/25">
                                    {c.customer_type || 'retail'}
                                  </span>
                                </div>
                                <div className="text-xs text-[#7aa5a0] flex flex-wrap items-center gap-3 mt-0.5">
                                  {c.phone && (
                                    <span className="flex items-center gap-1">
                                      <Phone size={11} /> {c.phone}
                                    </span>
                                  )}
                                  {prof?.credit_days ? (
                                    <span className="text-[11px] text-[#7aa5a0]">
                                      Terms: Net {prof.credit_days}d
                                    </span>
                                  ) : null}
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="py-3.5 px-3">
                            <div className="flex flex-col items-start gap-1">
                              {getCreditStatusBadge(prof?.credit_status)}
                              {Number(c.cheque_return_balance) > 0 && (
                                <span className="text-[10px] text-rose-400 font-semibold">
                                  Chq Return: {fmtLkr(c.cheque_return_balance)}
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="py-3.5 px-3 text-right">
                            <div className="font-semibold text-[#cfe5e2]">{fmtLkr(creditLimit)}</div>
                            {creditLimit > 0 && (
                              <div className="w-24 ml-auto mt-1">
                                <div className="flex justify-between text-[10px] text-[#7aa5a0] mb-0.5">
                                  <span>Used</span>
                                  <span
                                    className={
                                      utilPct >= 90
                                        ? 'text-rose-400 font-bold'
                                        : utilPct >= 70
                                          ? 'text-amber-300 font-bold'
                                          : 'text-emerald-300'
                                    }
                                  >
                                    {utilPct}%
                                  </span>
                                </div>
                                <div className="w-full h-1.5 bg-[#041917] rounded-full overflow-hidden">
                                  <div
                                    className={`h-full ${
                                      utilPct >= 90
                                        ? 'bg-rose-500'
                                        : utilPct >= 70
                                          ? 'bg-amber-400'
                                          : 'bg-emerald-400'
                                    }`}
                                    style={{ width: `${utilPct}%` }}
                                  />
                                </div>
                              </div>
                            )}
                          </td>

                          <td className="py-3.5 px-3 text-right">
                            <div className="font-medium text-[#cfe5e2]">{fmtLkr(grossDebit)}</div>
                            {Number(c.opening_balance) > 0 && (
                              <div className="text-[10px] text-[#7aa5a0]">
                                Open: {fmtLkr(c.opening_balance)}
                              </div>
                            )}
                          </td>

                          <td className="py-3.5 px-3 text-right">
                            {Number(c.return_balance) > 0 ? (
                              <span className="font-semibold text-cyan-300">-{fmtLkr(c.return_balance)}</span>
                            ) : (
                              <span className="text-[#527d78]">—</span>
                            )}
                          </td>

                          <td className="py-3.5 px-3 text-right">
                            {Number(c.payment_balance) > 0 ? (
                              <span className="font-semibold text-emerald-400">{fmtLkr(c.payment_balance)}</span>
                            ) : (
                              <span className="text-[#527d78]">LKR 0.00</span>
                            )}
                          </td>

                          <td className="py-3.5 px-3 text-right">
                            <span
                              className={`font-extrabold text-base ${
                                outstanding > 0 ? 'text-amber-300' : 'text-emerald-400'
                              }`}
                            >
                              {fmtLkr(outstanding)}
                            </span>
                            {c.next_due_date && outstanding > 0 && (
                              <div className="text-[10px] text-[#7aa5a0]">Due: {c.next_due_date}</div>
                            )}
                          </td>

                          <td className="py-3.5 px-3 text-right">
                            {overdue > 0 ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-300 font-bold text-xs">
                                <AlertTriangle size={12} />
                                {fmtLkr(overdue)}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-300 text-xs font-medium">
                                <Check size={12} /> Current
                              </span>
                            )}
                          </td>

                          <td className="py-3.5 px-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {c.customer_id !== 'cust-walkin' && (
                                <button
                                  onClick={() => void openReceivePaymentModal(c.customer_id)}
                                  title="Receive & Allocate Customer Payment"
                                  className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 text-xs font-bold flex items-center gap-1 transition cursor-pointer"
                                >
                                  <DollarSign size={13} /> Collect
                                </button>
                              )}
                              <button
                                onClick={() => openCustomerDetailView(c.customer_id)}
                                title="View Customer Invoices, Payments & Activity"
                                className="px-2.5 py-1.5 rounded-lg bg-[#0b3530] hover:bg-[#124d45] text-white border border-[#38d4c5]/40 text-xs font-bold flex items-center gap-1 transition cursor-pointer"
                              >
                                <Eye size={13} /> View
                              </button>
                              <button
                                onClick={() => {
                                  setSelectedCustomerId(c.customer_id)
                                  setActiveTab('statement')
                                }}
                                title="Open Chronological Statement of Account"
                                className="px-2.5 py-1.5 rounded-lg bg-[#041917] hover:bg-[#0c3830] text-[#38d4c5] border border-[#164e48] text-xs font-semibold flex items-center gap-1 transition cursor-pointer"
                              >
                                <FileText size={13} /> Statement
                              </button>
                              {c.customer_id !== 'cust-walkin' && (
                                <button
                                  onClick={() => openCreditControlModal(c.customer_id)}
                                  title="Configure Credit Limit & Account Hold"
                                  className="p-1.5 rounded-lg bg-[#041917] hover:bg-[#0c3830] text-[#a0c4c0] border border-[#164e48] transition"
                                >
                                  <SlidersHorizontal size={13} />
                                </button>
                              )}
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
          TAB 2: RECEIVABLES AGING SCHEDULE (0-30 / 31-60 / 61-90 / 90+ DAYS)
      ═══════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'aging' && (
        <div className="space-y-5 no-print">
          {/* 4-Bucket Visual Aging Portfolio Breakdown */}
          <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl p-5 shadow-lg backdrop-blur-md space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold text-white flex items-center gap-2">
                  <Clock size={18} className="text-[#38d4c5]" />
                  Accounts Receivable Aging Distribution (Portfolio Exposure)
                </h2>
                <p className="text-xs text-[#7aa5a0]">
                  Breakdown of open invoice balances across standard 30-day delinquency buckets
                </p>
              </div>
              <button
                onClick={handlePrintBalancesRegister}
                className="px-3.5 py-2 rounded-xl bg-[#041917] hover:bg-[#082d29] border border-[#164e48] text-xs font-bold text-[#38d4c5] flex items-center gap-2 self-start"
              >
                <Printer size={14} /> Print Aging Schedule Report
              </button>
            </div>

            {/* Stacked Progress Bar */}
            <div className="w-full h-3.5 rounded-full bg-[#041917] overflow-hidden flex border border-[#164e48]">
              <div
                className="bg-emerald-400 h-full transition-all"
                style={{ width: `${Math.round((kpis.b0_30 / kpis.grossAgingSum) * 100)}%` }}
                title={`0–30 Days: ${fmtLkr(kpis.b0_30)}`}
              />
              <div
                className="bg-amber-400 h-full transition-all"
                style={{ width: `${Math.round((kpis.b31_60 / kpis.grossAgingSum) * 100)}%` }}
                title={`31–60 Days: ${fmtLkr(kpis.b31_60)}`}
              />
              <div
                className="bg-orange-500 h-full transition-all"
                style={{ width: `${Math.round((kpis.b61_90 / kpis.grossAgingSum) * 100)}%` }}
                title={`61–90 Days: ${fmtLkr(kpis.b61_90)}`}
              />
              <div
                className="bg-rose-500 h-full transition-all"
                style={{ width: `${Math.round((kpis.b90_plus / kpis.grossAgingSum) * 100)}%` }}
                title={`90+ Days: ${fmtLkr(kpis.b90_plus)}`}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-xl bg-[#041917] border border-emerald-500/30">
                <div className="flex items-center justify-between text-xs font-bold text-emerald-300">
                  <span>0 – 30 DAYS (CURRENT)</span>
                  <span>{Math.round((kpis.b0_30 / kpis.grossAgingSum) * 100)}%</span>
                </div>
                <div className="text-lg font-extrabold text-white mt-1">{fmtLkr(kpis.b0_30)}</div>
                <div className="text-[11px] text-[#7aa5a0] mt-0.5">Within standard credit terms</div>
              </div>

              <div className="p-3.5 rounded-xl bg-[#041917] border border-amber-500/30">
                <div className="flex items-center justify-between text-xs font-bold text-amber-300">
                  <span>31 – 60 DAYS PAST DUE</span>
                  <span>{Math.round((kpis.b31_60 / kpis.grossAgingSum) * 100)}%</span>
                </div>
                <div className="text-lg font-extrabold text-amber-300 mt-1">{fmtLkr(kpis.b31_60)}</div>
                <div className="text-[11px] text-[#7aa5a0] mt-0.5">Soft reminder follow-up stage</div>
              </div>

              <div className="p-3.5 rounded-xl bg-[#041917] border border-orange-500/30">
                <div className="flex items-center justify-between text-xs font-bold text-orange-300">
                  <span>61 – 90 DAYS DELINQUENT</span>
                  <span>{Math.round((kpis.b61_90 / kpis.grossAgingSum) * 100)}%</span>
                </div>
                <div className="text-lg font-extrabold text-orange-300 mt-1">{fmtLkr(kpis.b61_90)}</div>
                <div className="text-[11px] text-[#7aa5a0] mt-0.5">Escalate to credit watchlist</div>
              </div>

              <div className="p-3.5 rounded-xl bg-[#041917] border border-rose-500/40">
                <div className="flex items-center justify-between text-xs font-bold text-rose-300">
                  <span>90+ DAYS CRITICAL</span>
                  <span>{Math.round((kpis.b90_plus / kpis.grossAgingSum) * 100)}%</span>
                </div>
                <div className="text-lg font-extrabold text-rose-400 mt-1">{fmtLkr(kpis.b90_plus)}</div>
                <div className="text-[11px] text-[#7aa5a0] mt-0.5">Requires credit hold / settlement</div>
              </div>
            </div>
          </div>

          {/* Aging Schedule Matrix Table */}
          <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl overflow-hidden shadow-lg backdrop-blur-md">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#0a2f2b] border-b border-[#164e48] text-[11px] font-bold uppercase tracking-wider text-[#7aa5a0]">
                    <th className="py-3.5 px-4">Debtor Account</th>
                    <th className="py-3.5 px-3">Status</th>
                    <th className="py-3.5 px-3 text-right">0–30 Days</th>
                    <th className="py-3.5 px-3 text-right">31–60 Days</th>
                    <th className="py-3.5 px-3 text-right">61–90 Days</th>
                    <th className="py-3.5 px-3 text-right">90+ Days</th>
                    <th className="py-3.5 px-3 text-right">Unapplied CN</th>
                    <th className="py-3.5 px-3 text-right">Net Balance</th>
                    <th className="py-3.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#0c3830]/70 text-sm">
                  {agingRows.map((row) => (
                    <tr key={row.customer_id} className="hover:bg-[#0c2e2a]/60 transition">
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-white flex items-center gap-2">
                          {row.customer_name}
                          <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-[#041917] text-[#38d4c5] border border-[#164e48]">
                            {row.customer_code}
                          </span>
                        </div>
                        <div className="text-xs text-[#7aa5a0] mt-0.5">
                          {row.open_invoice_count} open invoice(s) • Oldest: {row.oldest_invoice_days} days
                        </div>
                      </td>
                      <td className="py-3.5 px-3">{getCreditStatusBadge(row.credit_status)}</td>
                      <td className="py-3.5 px-3 text-right font-medium text-emerald-300">
                        {row.bucket_0_30 > 0 ? fmtLkr(row.bucket_0_30) : '—'}
                      </td>
                      <td className="py-3.5 px-3 text-right font-medium text-amber-300">
                        {row.bucket_31_60 > 0 ? fmtLkr(row.bucket_31_60) : '—'}
                      </td>
                      <td className="py-3.5 px-3 text-right font-semibold text-orange-300">
                        {row.bucket_61_90 > 0 ? fmtLkr(row.bucket_61_90) : '—'}
                      </td>
                      <td className="py-3.5 px-3 text-right font-bold text-rose-400">
                        {row.bucket_90_plus > 0 ? fmtLkr(row.bucket_90_plus) : '—'}
                      </td>
                      <td className="py-3.5 px-3 text-right text-cyan-300">
                        {row.unapplied_credits > 0 ? `-${fmtLkr(row.unapplied_credits)}` : '—'}
                      </td>
                      <td className="py-3.5 px-3 text-right font-extrabold text-white">
                        {fmtLkr(row.total_outstanding)}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => void openReceivePaymentModal(row.customer_id)}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 text-xs font-bold"
                          >
                            Collect
                          </button>
                          <button
                            onClick={() => {
                              setSelectedCustomerId(row.customer_id)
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
          TAB 3: CHRONOLOGICAL STATEMENT OF ACCOUNT
      ═══════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'statement' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 no-print">
          {/* Left Column: Customer Directory Selector */}
          <div className="lg:col-span-3 bg-[#061e1c]/90 border border-[#164e48] rounded-xl p-4 shadow-lg backdrop-blur-md flex flex-col h-fit max-h-[760px]">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#38d4c5] flex items-center gap-1.5">
                <Users size={14} /> Select Customer Account
              </h3>
              <span className="text-[11px] text-[#7aa5a0]">{filteredDirectoryCustomers.length} accounts</span>
            </div>

            <div className="relative mb-3">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#7aa5a0]" />
              <input
                type="text"
                value={customerDirectorySearch}
                onChange={(e) => setCustomerDirectorySearch(e.target.value)}
                placeholder="Filter customer directory..."
                className="w-full pl-8 pr-3 py-2 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-xs text-white"
              />
            </div>

            <div className="space-y-2 overflow-y-auto pr-1">
              {filteredDirectoryCustomers.map((c) => {
                const isSelected = c.customer_id === selectedCustomerId
                const prof = profileMap.get(c.customer_id)
                return (
                  <button
                    key={c.customer_id}
                    onClick={() => setSelectedCustomerId(c.customer_id)}
                    className={`w-full text-left p-3 rounded-xl border transition ${
                      isSelected
                        ? 'bg-[#0b3530] border-[#38d4c5] shadow-md'
                        : 'bg-[#041917] border-[#164e48] hover:bg-[#082926]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-sm text-white truncate">{c.customer_name}</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#031413] text-[#38d4c5] border border-[#164e48]">
                        {c.customer_code}
                      </span>
                    </div>
                    <div className="flex items-center justify-between mt-2 text-xs">
                      <span className="text-[#7aa5a0]">Net Balance:</span>
                      <span
                        className={`font-extrabold ${
                          Number(c.total_outstanding) > 0 ? 'text-amber-300' : 'text-emerald-400'
                        }`}
                      >
                        {fmtLkr(c.total_outstanding)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between mt-1.5">
                      {getCreditStatusBadge(prof?.credit_status)}
                      {Number(c.overdue_amount) > 0 && (
                        <span className="text-[10px] text-rose-400 font-semibold">
                          Overdue: {fmtLkr(c.overdue_amount)}
                        </span>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Right Column: Chronological Statement View */}
          <div className="lg:col-span-9 space-y-4">
            {/* Customer Statement Executive Summary Banner */}
            {selectedCustomer && (
              <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl p-5 shadow-lg backdrop-blur-md space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#164e48] pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-xl font-extrabold text-white">{selectedCustomer.customer_name}</h2>
                      <span className="px-2 py-0.5 rounded text-xs font-mono bg-[#041917] text-[#38d4c5] border border-[#164e48]">
                        {selectedCustomer.customer_code}
                      </span>
                      {getCreditStatusBadge(selectedCustomerProfile?.credit_status)}
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-xs text-[#a0c4c0] mt-1.5">
                      {selectedCustomer.phone && (
                        <span className="flex items-center gap-1">
                          <Phone size={12} className="text-[#38d4c5]" /> {selectedCustomer.phone}
                        </span>
                      )}
                      {selectedCustomer.email && (
                        <span className="flex items-center gap-1">
                          <Mail size={12} className="text-[#38d4c5]" /> {selectedCustomer.email}
                        </span>
                      )}
                      <span className="flex items-center gap-1">
                        <CreditCard size={12} className="text-[#38d4c5]" /> Credit Limit:{' '}
                        <strong>{fmtLkr(selectedCustomer.credit_limit)}</strong> (Net{' '}
                        {selectedCustomerProfile?.credit_days ?? 30} Days)
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={handlePrintStatement}
                      className="px-3.5 py-2 rounded-xl bg-[#041917] hover:bg-[#0c3830] border border-[#164e48] text-xs font-bold text-[#38d4c5] flex items-center gap-1.5 transition"
                    >
                      <Printer size={14} /> Print Official Statement
                    </button>
                    <button
                      onClick={() => openAdjustmentModal(selectedCustomer.customer_id)}
                      className="px-3.5 py-2 rounded-xl bg-[#041917] hover:bg-[#0c3830] border border-[#164e48] text-xs font-bold text-[#cfe5e2] flex items-center gap-1.5 transition"
                    >
                      <FilePlus2 size={14} className="text-[#38d4c5]" /> Post Dr/Cr Note
                    </button>
                    {selectedCustomer.customer_id !== 'cust-walkin' && (
                      <button
                        onClick={() => void openReceivePaymentModal(selectedCustomer.customer_id)}
                        className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 transition"
                      >
                        <DollarSign size={14} /> Receive Payment
                      </button>
                    )}
                  </div>
                </div>

                {/* Statement Summary Metrics */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="p-3 rounded-xl bg-[#041917] border border-[#164e48]">
                    <div className="text-[11px] text-[#7aa5a0] uppercase font-semibold">Total Debits (Invoiced)</div>
                    <div className="text-base font-extrabold text-amber-300 mt-1">
                      {fmtLkr(statementTotals.totalDebit)}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-[#041917] border border-[#164e48]">
                    <div className="text-[11px] text-[#7aa5a0] uppercase font-semibold">
                      Total Credits (Paid / CN)
                    </div>
                    <div className="text-base font-extrabold text-emerald-400 mt-1">
                      {fmtLkr(statementTotals.totalCredit)}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-[#041917] border border-[#164e48]">
                    <div className="text-[11px] text-[#7aa5a0] uppercase font-semibold">Overdue Balance</div>
                    <div className="text-base font-extrabold text-rose-400 mt-1">
                      {fmtLkr(selectedCustomer.overdue_amount)}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-[#041917] border border-[#38d4c5]/40">
                    <div className="text-[11px] text-[#38d4c5] uppercase font-bold">Closing Running Balance</div>
                    <div className="text-lg font-extrabold text-white mt-0.5">
                      {fmtLkr(statementTotals.closingBalance)}
                    </div>
                  </div>
                </div>

                {/* Statement Filters & Date Presets */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1.5">
                      <Calendar size={13} className="text-[#7aa5a0]" />
                      <input
                        type="date"
                        value={dateFrom}
                        onChange={(e) => setDateFrom(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-xs text-white"
                      />
                      <span className="text-xs text-[#7aa5a0]">to</span>
                      <input
                        type="date"
                        value={dateTo}
                        onChange={(e) => setDateTo(e.target.value)}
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
                      value={entryTypeFilter}
                      onChange={(e) => setEntryTypeFilter(e.target.value)}
                      className="px-3 py-1.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-xs text-white"
                    >
                      <option value="">All Ledger Entry Types</option>
                      <option value="opening">Opening Balance</option>
                      <option value="invoice">Sales Invoices</option>
                      <option value="payment">Payment Receipts</option>
                      <option value="return">Sales Returns / Credit Notes</option>
                      <option value="cheque_return">Dishonoured Cheques</option>
                      <option value="adjustment">Adjustments</option>
                    </select>

                    <label className="flex items-center gap-1.5 text-xs text-[#a0c4c0] cursor-pointer select-none px-2.5 py-1.5 rounded-lg bg-[#041917] border border-[#164e48]">
                      <input
                        type="checkbox"
                        checked={outstandingOnly}
                        onChange={(e) => setOutstandingOnly(e.target.checked)}
                        className="rounded border-[#164e48]"
                      />
                      Positive Running Balance Only
                    </label>
                  </div>
                </div>
              </div>
            )}

            {/* Statement Chronological Running Ledger Table */}
            <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl overflow-hidden shadow-lg backdrop-blur-md">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#0a2f2b] border-b border-[#164e48] text-[11px] font-bold uppercase tracking-wider text-[#7aa5a0]">
                      <th className="py-3.5 px-4">Date</th>
                      <th className="py-3.5 px-3">Voucher Type</th>
                      <th className="py-3.5 px-3">Reference #</th>
                      <th className="py-3.5 px-3">Particulars / Narration</th>
                      <th className="py-3.5 px-3 text-right">Debit (+)</th>
                      <th className="py-3.5 px-3 text-right">Credit (-)</th>
                      <th className="py-3.5 px-4 text-right">Running Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#0c3830]/70 text-sm">
                    {stmtLoading ? (
                      <tr>
                        <td colSpan={7} className="py-12 text-center text-[#7aa5a0]">
                          Loading chronological statement of account...
                        </td>
                      </tr>
                    ) : statementEntries.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-12 text-center text-[#7aa5a0]">
                          No ledger entries found for the selected customer and filter range.
                        </td>
                      </tr>
                    ) : (
                      statementEntries.map((entry) => {
                        const badge = getEntryBadge(entry.entry_type)
                        return (
                          <tr
                            key={entry.id}
                            onClick={() => setInspectingStatementEntry(entry)}
                            className="hover:bg-[#0c2e2a]/60 cursor-pointer transition"
                          >
                            <td className="py-3.5 px-4 whitespace-nowrap font-mono text-xs text-[#a0c4c0]">
                              {entry.entry_date}
                            </td>
                            <td className="py-3.5 px-3">
                              <span
                                className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${badge.cls}`}
                              >
                                {badge.label}
                              </span>
                            </td>
                            <td className="py-3.5 px-3 font-mono text-xs font-bold text-[#38d4c5]">
                              {entry.reference_number || '—'}
                            </td>
                            <td className="py-3.5 px-3">
                              <div className="text-[#cfe5e2] text-xs">{entry.notes || 'Ledger transaction'}</div>
                              <div className="text-[10px] text-[#7aa5a0] mt-0.5">
                                {entry.branch_name || 'Main Flagship Store'}
                                {entry.due_date ? ` • Due: ${entry.due_date}` : ''}
                              </div>
                            </td>
                            <td className="py-3.5 px-3 text-right font-semibold text-amber-300">
                              {Number(entry.debit_amount) > 0 ? fmtLkr(entry.debit_amount) : '—'}
                            </td>
                            <td className="py-3.5 px-3 text-right font-semibold text-emerald-400">
                              {Number(entry.credit_amount) > 0 ? fmtLkr(entry.credit_amount) : '—'}
                            </td>
                            <td className="py-3.5 px-4 text-right font-extrabold text-white">
                              {fmtLkr(entry.running_balance)}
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
          TAB 4: PAYMENT RECEIPTS & ALLOCATIONS
      ═══════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'receipts' && (
        <div className="space-y-4 no-print">
          <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl p-4 shadow-lg backdrop-blur-md flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="relative flex-1 max-w-md">
              <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#7aa5a0]" />
              <input
                type="text"
                value={receiptSearch}
                onChange={(e) => setReceiptSearch(e.target.value)}
                placeholder="Search receipt number (REC-2026-0084), customer or notes..."
                className="w-full pl-10 pr-4 py-2.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-sm text-white"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'all', label: 'All Channels' },
                  { id: 'cash', label: 'Cash' },
                  { id: 'bank_transfer', label: 'Bank Transfer' },
                  { id: 'card', label: 'Card' },
                  { id: 'cheque', label: 'Cheque' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  onClick={() => setReceiptMethodFilter(m.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                    receiptMethodFilter === m.id
                      ? 'bg-gradient-to-r from-[#10b981] to-[#059669] text-white font-bold'
                      : 'bg-[#041917] text-[#a0c4c0] hover:bg-[#082d29] border border-[#164e48]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-xl overflow-hidden shadow-lg backdrop-blur-md">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#0a2f2b] border-b border-[#164e48] text-[11px] font-bold uppercase tracking-wider text-[#7aa5a0]">
                    <th className="py-3.5 px-4">Receipt Number</th>
                    <th className="py-3.5 px-3">Receipt Date</th>
                    <th className="py-3.5 px-3">Customer Account</th>
                    <th className="py-3.5 px-3">Payment Channel</th>
                    <th className="py-3.5 px-3">Invoice Allocations</th>
                    <th className="py-3.5 px-3 text-right">Amount Received</th>
                    <th className="py-3.5 px-3 text-center">Status</th>
                    <th className="py-3.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#0c3830]/70 text-sm">
                  {filteredReceipts.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-[#7aa5a0]">
                        No customer payment receipts match your search criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredReceipts.map((rec) => (
                      <tr key={rec.id} className="hover:bg-[#0c2e2a]/60 transition">
                        <td className="py-3.5 px-4 font-mono font-bold text-[#38d4c5]">
                          {rec.receipt_number}
                        </td>
                        <td className="py-3.5 px-3 text-xs text-[#a0c4c0]">
                          {new Date(rec.receipt_date || rec.created_at).toLocaleDateString('en-GB', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="font-bold text-white">{rec.customer?.name || 'Customer'}</div>
                          <div className="text-xs text-[#7aa5a0]">{rec.customer?.customer_code || ''}</div>
                        </td>
                        <td className="py-3.5 px-3">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#041917] border border-[#164e48] text-xs font-semibold text-[#cfe5e2] uppercase">
                            {rec.payment_method === 'cash' && <Banknote size={13} className="text-emerald-400" />}
                            {rec.payment_method === 'bank_transfer' && <Landmark size={13} className="text-cyan-400" />}
                            {rec.payment_method === 'card' && <CreditCard size={13} className="text-amber-400" />}
                            {rec.payment_method === 'cheque' && <FileText size={13} className="text-purple-400" />}
                            {rec.payment_method.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="py-3.5 px-3">
                          {rec.allocations && rec.allocations.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {rec.allocations.map((a) => (
                                <span
                                  key={a.id}
                                  className="px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-300 font-mono"
                                >
                                  {a.invoice?.invoice_number || 'INV'}: {fmtLkr(a.allocated_amount)}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-xs text-[#7aa5a0]">On-Account / Advance Receipt</span>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-right font-extrabold text-emerald-400">
                          {fmtLkr(rec.amount)}
                        </td>
                        <td className="py-3.5 px-3 text-center">
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                            {rec.status}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => setInspectingReceipt(rec)}
                              className="px-2.5 py-1.5 rounded-lg bg-[#041917] hover:bg-[#0c3830] text-[#cfe5e2] border border-[#164e48] text-xs font-semibold flex items-center gap-1"
                            >
                              <Eye size={13} /> Voucher
                            </button>
                            <button
                              onClick={() => handlePrintReceiptVoucher(rec)}
                              className="px-2.5 py-1.5 rounded-lg bg-[#041917] hover:bg-[#0c3830] text-[#38d4c5] border border-[#164e48] text-xs font-semibold flex items-center gap-1"
                            >
                              <Printer size={13} /> Print
                            </button>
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
          MODAL 1: RECEIVE CUSTOMER PAYMENT & FIFO INVOICE ALLOCATION
      ═══════════════════════════════════════════════════════════════════════ */}
      {showReceiptModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 no-print">
          <div className="bg-[#061e1c] border border-[#164e48] rounded-xl w-full max-w-3xl max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="p-5 border-b border-[#164e48] flex items-center justify-between sticky top-0 bg-[#061e1c] z-10">
              <div>
                <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
                  <Receipt className="text-[#38d4c5]" size={20} />
                  Receive Customer Payment & Allocate Invoices
                </h2>
                <p className="text-xs text-[#7aa5a0]">
                  Post an official payment receipt and settle open customer invoices using FIFO or custom allocation
                </p>
              </div>
              <button
                onClick={() => setShowReceiptModal(false)}
                className="p-2 rounded-lg bg-[#041917] text-[#7aa5a0] hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            <form noValidate onSubmit={handlePostCustomerReceipt} className="p-5 space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase text-[#a0c4c0] mb-1.5">
                    Customer Account *
                  </label>
                  <select
                    value={receiptCustomerId}
                    onChange={(e) => void openReceivePaymentModal(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-sm text-white"
                    required
                  >
                    {balances
                      .filter((b) => b.customer_id !== 'cust-walkin')
                      .map((b) => (
                        <option key={b.customer_id} value={b.customer_id}>
                          {b.customer_name} ({b.customer_code}) — Bal: {fmtLkr(b.total_outstanding)}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase text-[#a0c4c0] mb-1.5">
                    Payment Date *
                  </label>
                  <input
                    type="date"
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-sm text-white"
                    required
                  />
                </div>
              </div>

              {/* Method Segmented Buttons (Matching Shayan Kids Care Receivables) */}
              <div>
                <label className="block text-xs font-bold uppercase text-[#a0c4c0] mb-1.5">
                  Method *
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
                            const custAmt =
                              Number(paymentAmount) ||
                              Math.max(
                                0,
                                Number(
                                  balances.find((b) => b.customer_id === receiptCustomerId)
                                    ?.total_outstanding || 0
                                )
                              )
                            if (chequeLines.length === 0) {
                              setChequeLines([
                                {
                                  id: `chq-ar-${Date.now()}`,
                                  chequeDate: paymentDate,
                                  chequeNumber: '',
                                  amount: custAmt,
                                  bankCode: '',
                                  bankName: '',
                                },
                              ])
                            } else if (
                              chequeLines.length === 1 &&
                              chequeLines[0] &&
                              !chequeLines[0].chequeNumber &&
                              Number(chequeLines[0].amount || 0) <= 0 &&
                              custAmt > 0
                            ) {
                              setChequeLines([{ ...chequeLines[0], amount: custAmt }])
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

              {/* OTHER Type Sub-Method Selector (Matching Shayan Kids Care) */}
              {paymentMethod === 'other' && (
                <div>
                  <label className="block text-xs font-bold uppercase text-[#a0c4c0] mb-1.5">
                    Type
                  </label>
                  <select
                    value={otherSubMethod}
                    onChange={(e) => setOtherSubMethod(e.target.value as 'other' | 'card')}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-sm text-white"
                  >
                    <option value="other">Other</option>
                    <option value="card">Card</option>
                  </select>
                </div>
              )}

              {/* BANK Account Selector */}
              {paymentMethod === 'bank' && (
                <div>
                  <label className="block text-xs font-bold uppercase text-[#a0c4c0] mb-1.5">
                    Bank Account *
                  </label>
                  <select
                    value={selectedBankId}
                    onChange={(e) => setSelectedBankId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-sm text-white"
                  >
                    <option value="">Select bank</option>
                    {bankAccounts.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.bank_name} — {b.account_number}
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
                    Number(
                      balances.find((b) => b.customer_id === receiptCustomerId)
                        ?.total_outstanding || 0
                    )
                  )}
                  bankAccounts={bankAccounts}
                  selectedBankAccountId={selectedBankId}
                  onSelectBankAccountId={setSelectedBankId}
                  usedChequeNumbers={usedChequeNumbers}
                  duplicateUsedLabel="Cheque number already recorded in customer payments"
                  bankSelectLabel="Deposit Bank Account (Optional)"
                  bankSelectPlaceholder="-- Select deposit bank account --"
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold uppercase text-[#a0c4c0] mb-1.5">
                      Amount (LKR) *
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        step="any"
                        min="0.01"
                        value={paymentAmount}
                        onChange={(e) => handleAutoAllocateFifo(e.target.value)}
                        placeholder="0.00"
                        className="w-full px-3.5 py-2.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-sm font-bold text-white"
                      />
                      <button
                        type="button"
                        onClick={() => handleAutoAllocateFifo(paymentAmount)}
                        className="px-3 py-2 rounded-xl bg-[#0b3530] border border-[#38d4c5]/40 text-xs font-bold text-[#38d4c5] whitespace-nowrap"
                      >
                        Auto-FIFO
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold uppercase text-[#a0c4c0] mb-1.5">
                      Reference
                    </label>
                    <input
                      type="text"
                      value={paymentReference}
                      onChange={(e) => setPaymentReference(e.target.value)}
                      placeholder={
                        paymentMethod === 'bank'
                          ? 'Bank reference / transfer ID'
                          : paymentMethod === 'other' && otherSubMethod === 'card'
                            ? 'Card approval code'
                            : 'Reference'
                      }
                      className="w-full px-3.5 py-2.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-sm text-white"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold uppercase text-[#a0c4c0] mb-1.5">
                  Note
                </label>
                <input
                  type="text"
                  value={paymentNotes}
                  onChange={(e) => setPaymentNotes(e.target.value)}
                  placeholder="Optional settlement notes..."
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-sm text-white"
                />
              </div>

              {/* Open Invoices Allocation Table */}
              <div className="border border-[#164e48] rounded-xl overflow-hidden">
                <div className="bg-[#041917] px-4 py-2.5 border-b border-[#164e48] flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#38d4c5]">
                    Unpaid Customer Invoices ({unpaidInvoices.length})
                  </span>
                  <span className="text-xs text-[#a0c4c0]">
                    Allocated: <strong className="text-emerald-400">{fmtLkr(totalAllocatedAmount)}</strong> /{' '}
                    {fmtLkr(Number(paymentAmount) || 0)}
                  </span>
                </div>

                {loadingInvoices ? (
                  <div className="p-6 text-center text-xs text-[#7aa5a0]">Loading unpaid invoices...</div>
                ) : unpaidInvoices.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#7aa5a0]">
                    No open invoices found for this customer. Full payment will be recorded as an On-Account Credit / Opening Balance settlement.
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#031413] text-[#7aa5a0] border-b border-[#164e48]">
                        <th className="py-2.5 px-3">Invoice #</th>
                        <th className="py-2.5 px-3">Invoice Date</th>
                        <th className="py-2.5 px-3">Due Date</th>
                        <th className="py-2.5 px-3 text-right">Grand Total</th>
                        <th className="py-2.5 px-3 text-right">Open Balance</th>
                        <th className="py-2.5 px-3 text-right">Allocate Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#0c3830]/70">
                      {unpaidInvoices.map((inv) => (
                        <tr key={inv.id}>
                          <td className="py-2.5 px-3 font-mono font-bold text-[#38d4c5]">{inv.invoice_number}</td>
                          <td className="py-2.5 px-3 text-[#a0c4c0]">{inv.invoice_date}</td>
                          <td className="py-2.5 px-3 text-[#a0c4c0]">{inv.due_date}</td>
                          <td className="py-2.5 px-3 text-right text-[#a0c4c0]">{fmtLkr(inv.grand_total)}</td>
                          <td className="py-2.5 px-3 text-right font-bold text-amber-300">
                            {fmtLkr(inv.balance_amount)}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                max={inv.balance_amount}
                                value={allocations[inv.id] ?? ''}
                                onChange={(e) => {
                                  const v = Math.min(Number(inv.balance_amount), Math.max(0, Number(e.target.value) || 0))
                                  setAllocations((prev) => ({ ...prev, [inv.id]: v }))
                                }}
                                className="w-28 px-2.5 py-1 rounded-lg bg-[#041917] border border-[#164e48] text-right font-bold text-white"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setAllocations((prev) => ({
                                    ...prev,
                                    [inv.id]: Number(inv.balance_amount),
                                  }))
                                }
                                className="px-2 py-1 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold"
                              >
                                Full
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#164e48]">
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
                    onClick={() => setShowReceiptModal(false)}
                    className="px-4 py-2 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-xs font-semibold text-[#a0c4c0] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submittingPayment || !receiptCustomerId}
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#10b981] to-[#0d9488] text-white text-xs font-bold shadow-lg disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {submittingPayment
                      ? 'Posting Receipt...'
                      : paymentMethod === 'cheque'
                        ? 'Save Cheque Receipt'
                        : 'Post Official Receipt & Allocate'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          MODAL 2: POST DEBIT / CREDIT SUBLEDGER ADJUSTMENT NOTE
      ═══════════════════════════════════════════════════════════════════════ */}
      {showAdjustmentModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 no-print">
          <div className="bg-[#061e1c] border border-[#164e48] rounded-xl w-full max-w-lg shadow-2xl">
            <div className="p-5 border-b border-[#164e48] flex items-center justify-between">
              <div>
                <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
                  <FilePlus2 className="text-[#38d4c5]" size={20} />
                  Post Customer Debit / Credit Adjustment Note
                </h2>
                <p className="text-xs text-[#7aa5a0]">
                  Record a credit rebate, return credit note, dishonoured cheque debit, or balance adjustment
                </p>
              </div>
              <button
                onClick={() => setShowAdjustmentModal(false)}
                className="p-2 rounded-lg bg-[#041917] text-[#7aa5a0] hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handlePostAdjustment} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase text-[#a0c4c0] mb-1.5">
                  Customer Account *
                </label>
                <select
                  value={adjCustomerId}
                  onChange={(e) => setAdjCustomerId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-sm text-white"
                  required
                >
                  {balances
                    .filter((b) => b.customer_id !== 'cust-walkin')
                    .map((b) => (
                      <option key={b.customer_id} value={b.customer_id}>
                        {b.customer_name} ({b.customer_code}) — Bal: {fmtLkr(b.total_outstanding)}
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase text-[#a0c4c0] mb-1.5">
                    Adjustment Category
                  </label>
                  <select
                    value={adjEntryType}
                    onChange={(e) => {
                      const val = e.target.value as 'return' | 'cheque_return' | 'adjustment' | 'opening'
                      setAdjEntryType(val)
                      if (val === 'return') setAdjDirection('credit')
                      if (val === 'cheque_return') setAdjDirection('debit')
                    }}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-sm text-white"
                  >
                    <option value="return">Credit Note / Rebate</option>
                    <option value="cheque_return">Dishonoured Cheque Debit</option>
                    <option value="adjustment">General Ledger Adjustment</option>
                    <option value="opening">Opening Balance Revision</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase text-[#a0c4c0] mb-1.5">
                    Ledger Impact
                  </label>
                  <select
                    value={adjDirection}
                    onChange={(e) => setAdjDirection(e.target.value as 'debit' | 'credit')}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-sm text-white"
                  >
                    <option value="credit">Credit (-) Reduces Customer Balance</option>
                    <option value="debit">Debit (+) Increases Customer Balance</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase text-[#a0c4c0] mb-1.5">
                    Amount (LKR) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    value={adjAmount}
                    onChange={(e) => setAdjAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-sm font-bold text-white"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase text-[#a0c4c0] mb-1.5">
                    Effective Date *
                  </label>
                  <input
                    type="date"
                    value={adjDate}
                    onChange={(e) => setAdjDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-sm text-white"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-[#a0c4c0] mb-1.5">
                  Document Reference # (Auto-generated if blank)
                </label>
                <input
                  type="text"
                  value={adjRefNumber}
                  onChange={(e) => setAdjRefNumber(e.target.value)}
                  placeholder="e.g., CN-2026-0045 or CHQ-RET-0912"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-sm text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-[#a0c4c0] mb-1.5">
                  Audit Reason / Narration *
                </label>
                <textarea
                  rows={3}
                  value={adjNotes}
                  onChange={(e) => setAdjNotes(e.target.value)}
                  placeholder="Describe the reason for this debit/credit note..."
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-sm text-white"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-[#164e48]">
                <button
                  type="button"
                  onClick={() => setShowAdjustmentModal(false)}
                  className="px-4 py-2 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-xs font-semibold text-[#a0c4c0]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingAdj}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#10b981] to-[#0d9488] text-white text-xs font-bold shadow-lg"
                >
                  {submittingAdj ? 'Posting...' : 'Post Subledger Adjustment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          MODAL 3: CREDIT LIMIT & ACCOUNT HOLD CONTROL
      ═══════════════════════════════════════════════════════════════════════ */}
      {showCreditControlModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 no-print">
          <div className="bg-[#061e1c] border border-[#164e48] rounded-xl w-full max-w-md shadow-2xl">
            <div className="p-5 border-b border-[#164e48] flex items-center justify-between">
              <div>
                <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
                  <SlidersHorizontal className="text-[#38d4c5]" size={18} />
                  Credit Policy & Account Hold Governance
                </h2>
                <p className="text-xs text-[#7aa5a0]">
                  Configure customer credit ceiling, payment terms, and credit block status
                </p>
              </div>
              <button
                onClick={() => setShowCreditControlModal(false)}
                className="p-2 rounded-lg bg-[#041917] text-[#7aa5a0] hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveCreditControl} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase text-[#a0c4c0] mb-1.5">
                    Credit Limit (LKR)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1000"
                    value={ccLimit}
                    onChange={(e) => setCcLimit(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-sm font-bold text-white"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase text-[#a0c4c0] mb-1.5">
                    Credit Terms (Days)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="180"
                    value={ccDays}
                    onChange={(e) => setCcDays(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-sm font-bold text-white"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase text-[#a0c4c0] mb-1.5">
                    Credit Control Status
                  </label>
                  <select
                    value={ccStatus}
                    onChange={(e) => setCcStatus(e.target.value as 'active' | 'watch' | 'hold')}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-sm text-white"
                  >
                    <option value="active">Active (Good Standing)</option>
                    <option value="watch">Credit Watchlist</option>
                    <option value="hold">Credit Hold (Block Credit Sales)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase text-[#a0c4c0] mb-1.5">
                    Customer Tier
                  </label>
                  <select
                    value={ccTier}
                    onChange={(e) => setCcTier(e.target.value as 'retail' | 'wholesale' | 'vip' | 'corporate')}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-sm text-white"
                  >
                    <option value="vip">VIP Nursery Club</option>
                    <option value="corporate">Corporate / Institutional</option>
                    <option value="wholesale">Wholesale Partner</option>
                    <option value="retail">Retail Counter</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-[#a0c4c0] mb-1.5">
                  Credit Control Notes
                </label>
                <textarea
                  rows={3}
                  value={ccNotes}
                  onChange={(e) => setCcNotes(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-sm text-white"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-[#164e48]">
                <button
                  type="button"
                  onClick={() => setShowCreditControlModal(false)}
                  className="px-4 py-2 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-xs font-semibold text-[#a0c4c0]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingCc}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#10b981] to-[#0d9488] text-white text-xs font-bold"
                >
                  Save Credit Policy
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          MODAL 4: RECEIPT VOUCHER INSPECTOR & STATEMENT ENTRY DRAWER
      ═══════════════════════════════════════════════════════════════════════ */}
      {inspectingReceipt && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 no-print">
          <div className="bg-[#061e1c] border border-[#164e48] rounded-xl w-full max-w-lg p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#164e48] pb-3">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#38d4c5]">
                  Official Customer Receipt Voucher
                </span>
                <h3 className="text-xl font-extrabold text-white font-mono">
                  {inspectingReceipt.receipt_number}
                </h3>
              </div>
              <button
                onClick={() => setInspectingReceipt(null)}
                className="p-1.5 rounded-lg bg-[#041917] text-[#7aa5a0] hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-[#041917] border border-[#164e48]">
                <div className="text-[#7aa5a0]">Received From</div>
                <div className="font-bold text-white mt-0.5">{inspectingReceipt.customer?.name}</div>
                <div className="text-[#7aa5a0] font-mono">{inspectingReceipt.customer?.customer_code}</div>
              </div>
              <div className="p-3 rounded-xl bg-[#041917] border border-[#164e48]">
                <div className="text-[#7aa5a0]">Amount Received</div>
                <div className="text-base font-extrabold text-emerald-400 mt-0.5">
                  {fmtLkr(inspectingReceipt.amount)}
                </div>
                <div className="text-[#7aa5a0] uppercase">{inspectingReceipt.payment_method.replace('_', ' ')}</div>
              </div>
            </div>

            {inspectingReceipt.allocations && inspectingReceipt.allocations.length > 0 && (
              <div className="border border-[#164e48] rounded-xl p-3 bg-[#041917]">
                <div className="text-xs font-bold text-[#38d4c5] mb-2">Settled Invoice Allocations</div>
                <div className="space-y-1.5 text-xs">
                  {inspectingReceipt.allocations.map((a) => (
                    <div key={a.id} className="flex justify-between">
                      <span className="font-mono text-[#cfe5e2]">{a.invoice?.invoice_number}</span>
                      <span className="font-bold text-emerald-400">{fmtLkr(a.allocated_amount)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setInspectingReceipt(null)}
                className="px-4 py-2 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-xs font-semibold text-[#a0c4c0]"
              >
                Close
              </button>
              <button
                onClick={() => handlePrintReceiptVoucher(inspectingReceipt)}
                className="px-4 py-2 rounded-xl bg-[#38d4c5] text-[#031413] text-xs font-bold flex items-center gap-1.5"
              >
                <Printer size={14} /> Print Receipt Voucher
              </button>
            </div>
          </div>
        </div>
      )}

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
                <span className="text-[#7aa5a0]">Debit Amount (+)</span>
                <span className="font-bold text-amber-300">{fmtLkr(inspectingStatementEntry.debit_amount)}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[#164e48]">
                <span className="text-[#7aa5a0]">Credit Amount (-)</span>
                <span className="font-bold text-emerald-400">{fmtLkr(inspectingStatementEntry.credit_amount)}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[#164e48]">
                <span className="text-[#7aa5a0]">Running Balance After Entry</span>
                <span className="font-extrabold text-white">{fmtLkr(inspectingStatementEntry.running_balance)}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[#164e48]">
                <span className="text-[#7aa5a0]">Branch</span>
                <span className="text-white">{inspectingStatementEntry.branch_name || 'Main Flagship Store'}</span>
              </div>
              <div className="pt-1">
                <span className="text-[#7aa5a0] block mb-1">Particulars / Narration</span>
                <div className="p-3 rounded-xl bg-[#041917] border border-[#164e48] text-[#cfe5e2]">
                  {inspectingStatementEntry.notes || 'Standard subledger entry'}
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                onClick={() => setInspectingStatementEntry(null)}
                className="px-4 py-2 rounded-lg bg-[#0c2e2a] border border-[#164e48] text-xs font-semibold text-[#a0c4c0]"
              >
                Close Inspector
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          DEDICATED PRINT LAYOUT 1: OFFICIAL A4 CUSTOMER STATEMENT OF ACCOUNT
      ═══════════════════════════════════════════════════════════════════════ */}
      {printMode === 'statement' && selectedCustomer && (
        <div id="customer-statement-printable" className="hidden">
          <div style={{ borderBottom: '2px solid #0f172a', paddingBottom: '12px', marginBottom: '16px', display: 'flex', justifyContent: 'space-between' }}>
            <div>
              <h1 style={{ fontSize: '20pt', fontWeight: 900, margin: 0 }}>BABY-BLOOM RETAIL ERP</h1>
              <p style={{ fontSize: '9pt', margin: '2px 0 0 0' }}>
                124 Galle Road, Colombo 03 • Tel: +94 11 234 5678 • accounts@babybloom.lk
              </p>
            </div>
            <div style={{ textAlign: 'right' }}>
              <h2 style={{ fontSize: '14pt', fontWeight: 800, margin: 0 }}>STATEMENT OF ACCOUNT</h2>
              <p style={{ fontSize: '9pt', margin: '2px 0 0 0' }}>
                Generated: {new Date().toLocaleDateString('en-GB')}
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '16px', padding: '10px', border: '1px solid #cbd5e1' }}>
            <div>
              <div style={{ fontSize: '8pt', fontWeight: 700, textTransform: 'uppercase' }}>Customer Account</div>
              <div style={{ fontSize: '12pt', fontWeight: 800 }}>
                {selectedCustomer.customer_name} ({selectedCustomer.customer_code})
              </div>
              <div style={{ fontSize: '9pt' }}>
                Phone: {selectedCustomer.phone || 'N/A'} • Email: {selectedCustomer.email || 'N/A'}
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '9pt' }}>Credit Limit: {fmtLkr(selectedCustomer.credit_limit)}</div>
              <div style={{ fontSize: '9pt' }}>Overdue Balance: {fmtLkr(selectedCustomer.overdue_amount)}</div>
              <div style={{ fontSize: '12pt', fontWeight: 900 }}>
                Closing Balance: {fmtLkr(statementTotals.closingBalance)}
              </div>
            </div>
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '9.5pt', marginBottom: '20px' }}>
            <thead>
              <tr style={{ borderBottom: '2px solid #0f172a', textAlign: 'left' }}>
                <th style={{ padding: '6px' }}>Date</th>
                <th style={{ padding: '6px' }}>Type</th>
                <th style={{ padding: '6px' }}>Reference #</th>
                <th style={{ padding: '6px' }}>Narration</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Debit (LKR)</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Credit (LKR)</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Running Balance</th>
              </tr>
            </thead>
            <tbody>
              {statementEntries.map((e) => (
                <tr key={e.id} style={{ borderBottom: '1px solid #e2e8f0' }}>
                  <td style={{ padding: '6px' }}>{e.entry_date}</td>
                  <td style={{ padding: '6px', textTransform: 'uppercase' }}>{e.entry_type}</td>
                  <td style={{ padding: '6px', fontWeight: 700 }}>{e.reference_number}</td>
                  <td style={{ padding: '6px' }}>{e.notes}</td>
                  <td style={{ padding: '6px', textAlign: 'right' }}>
                    {Number(e.debit_amount) > 0 ? fmtLkr(e.debit_amount) : '—'}
                  </td>
                  <td style={{ padding: '6px', textAlign: 'right' }}>
                    {Number(e.credit_amount) > 0 ? fmtLkr(e.credit_amount) : '—'}
                  </td>
                  <td style={{ padding: '6px', textAlign: 'right', fontWeight: 700 }}>
                    {fmtLkr(e.running_balance)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {selectedCustomerAging && (
            <div style={{ border: '1px solid #0f172a', padding: '8px', marginTop: '12px', fontSize: '9pt' }}>
              <strong>AGING SUMMARY: </strong>
              0–30 Days: {fmtLkr(selectedCustomerAging.bucket_0_30)} | 31–60 Days:{' '}
              {fmtLkr(selectedCustomerAging.bucket_31_60)} | 61–90 Days:{' '}
              {fmtLkr(selectedCustomerAging.bucket_61_90)} | 90+ Days:{' '}
              {fmtLkr(selectedCustomerAging.bucket_90_plus)}
            </div>
          )}
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          DEDICATED PRINT LAYOUT 2: CUSTOMER BALANCES & AGING REGISTER
      ═══════════════════════════════════════════════════════════════════════ */}
      {printMode === 'register' && (
        <div id="customer-balances-register-printable" className="hidden">
          <div style={{ borderBottom: '2px solid #0f172a', paddingBottom: '10px', marginBottom: '14px', display: 'flex', justifyContent: 'space-between' }}>
            <div>
              <h1 style={{ fontSize: '18pt', fontWeight: 900, margin: 0 }}>
                BABY-BLOOM — ACCOUNTS RECEIVABLE & AGING REGISTER
              </h1>
              <p style={{ fontSize: '9pt', margin: '2px 0 0 0' }}>
                Total Net Receivable: {fmtLkr(kpis.totalReceivable)} • Overdue Exposure: {fmtLkr(kpis.totalOverdue)}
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
                <th style={{ padding: '6px' }}>Customer Name</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Credit Limit</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Invoiced (+Open)</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Returns / CN</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Receipts Paid</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Net Receivable</th>
                <th style={{ padding: '6px', textAlign: 'right' }}>Overdue</th>
              </tr>
            </thead>
            <tbody>
              {filteredBalances.map((c) => (
                <tr key={c.customer_id} style={{ borderBottom: '1px solid #cbd5e1' }}>
                  <td style={{ padding: '5px', fontWeight: 700 }}>{c.customer_code}</td>
                  <td style={{ padding: '5px' }}>{c.customer_name}</td>
                  <td style={{ padding: '5px', textAlign: 'right' }}>{fmtLkr(c.credit_limit)}</td>
                  <td style={{ padding: '5px', textAlign: 'right' }}>
                    {fmtLkr(Number(c.opening_balance || 0) + Number(c.invoice_balance || 0))}
                  </td>
                  <td style={{ padding: '5px', textAlign: 'right' }}>{fmtLkr(c.return_balance)}</td>
                  <td style={{ padding: '5px', textAlign: 'right' }}>{fmtLkr(c.payment_balance)}</td>
                  <td style={{ padding: '5px', textAlign: 'right', fontWeight: 800 }}>
                    {fmtLkr(c.total_outstanding)}
                  </td>
                  <td style={{ padding: '5px', textAlign: 'right' }}>{fmtLkr(c.overdue_amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          DEDICATED PRINT LAYOUT 3: OFFICIAL PAYMENT RECEIPT VOUCHER
      ═══════════════════════════════════════════════════════════════════════ */}
      {printMode === 'receipt' && inspectingReceipt && (
        <div id="customer-receipt-voucher-printable" className="hidden">
          <div style={{ border: '2px solid #0f172a', padding: '16px' }}>
            <div style={{ borderBottom: '2px solid #0f172a', paddingBottom: '10px', marginBottom: '14px', display: 'flex', justifyContent: 'space-between' }}>
              <div>
                <h1 style={{ fontSize: '18pt', fontWeight: 900, margin: 0 }}>BABY-BLOOM RETAIL PVT LTD</h1>
                <p style={{ fontSize: '9pt', margin: 0 }}>Official Customer Payment Receipt Voucher</p>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '14pt', fontWeight: 900 }}>{inspectingReceipt.receipt_number}</div>
                <div style={{ fontSize: '9pt' }}>
                  Date: {new Date(inspectingReceipt.receipt_date || inspectingReceipt.created_at).toLocaleDateString('en-GB')}
                </div>
              </div>
            </div>

            <p style={{ fontSize: '10.5pt', margin: '8px 0' }}>
              Received with thanks from <strong>{inspectingReceipt.customer?.name}</strong> (
              {inspectingReceipt.customer?.customer_code}) the sum of{' '}
              <strong>{fmtLkr(inspectingReceipt.amount)}</strong> via{' '}
              <strong>{inspectingReceipt.payment_method.replace('_', ' ').toUpperCase()}</strong>.
            </p>

            {inspectingReceipt.allocations && inspectingReceipt.allocations.length > 0 && (
              <div style={{ marginTop: '12px' }}>
                <div style={{ fontSize: '9.5pt', fontWeight: 700, marginBottom: '4px' }}>
                  Allocated Against Invoices:
                </div>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '9pt' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid #0f172a', textAlign: 'left' }}>
                      <th style={{ padding: '4px' }}>Invoice Number</th>
                      <th style={{ padding: '4px', textAlign: 'right' }}>Allocated Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {inspectingReceipt.allocations.map((a) => (
                      <tr key={a.id} style={{ borderBottom: '1px solid #e2e8f0' }}>
                        <td style={{ padding: '4px' }}>{a.invoice?.invoice_number}</td>
                        <td style={{ padding: '4px', textAlign: 'right', fontWeight: 700 }}>
                          {fmtLkr(a.allocated_amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default CustomerBalancesPage
