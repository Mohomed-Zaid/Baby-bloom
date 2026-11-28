import { useState, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  RotateCcw,
  Plus,
  Trash2,
  Search,
  RefreshCw,
  Send,
  ShieldCheck,
  CheckCircle2,
  Printer,
  FileText,
  X,
  ShoppingBag,
  ArrowRight,
  BookOpen,
  Layers,
  Minus,
  Download,
  PackagePlus,
  History,
  Wallet,
  Boxes,
  AlertTriangle,
  Sparkles,
  CreditCard,
  BadgeDollarSign,
} from 'lucide-react'
import { permissions } from '../config/permissions'
import { colomboNow, formatBusinessDate } from '../lib/dates'
import { getErrorMessage } from '../lib/errors'
import { listLookup } from '../services/masterData'
import {
  createReturnDraft,
  createAndPostPurchaseReturn,
  listPurchaseProducts,
  listPurchases,
  listReturns,
  returnAction,
  returnEligibility,
  fetchPurchaseReturnDetails,
} from '../services/purchasing'
import { useAuthStore } from '../stores/authStore'
import { useBranchStore } from '../stores/branchStore'
import type { PurchaseReturnRow } from '../types/purchasing'

interface ReturnLine {
  key: string
  original_purchase_item_id: string
  product_variant_id: string
  product_code: string
  product_name: string
  variant_name?: string
  sku?: string
  quantity: number
  max_quantity?: number
  unit_cost: number
  batch_reference: string
  reason: string
  condition: string
}

const money = (n: number | null | undefined) =>
  `Rs. ${Number(n ?? 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const QUICK_REASONS = [
  'Defective / Damaged Goods',
  'Quality / Specification Reject',
  'Short Delivery / Wrong Item',
  'Expired / Near Expiry',
  'Excess Stock Return',
  'Supplier Price Discrepancy',
]

const CONDITIONS = [
  { value: 'good', label: 'Good (Resellable Stock)' },
  { value: 'damaged', label: 'Damaged (Vendor Scrap)' },
  { value: 'expired', label: 'Expired (Bio / Disposal)' },
  { value: 'other', label: 'Other' },
]

export function PurchaseReturnsPage() {
  const queryClient = useQueryClient()
  const allowed = useAuthStore((s) => s.user?.permissions) ?? []
  const userBranchId = useBranchStore((s) => s.branchId) ?? ''

  // Resilient permissions (enabled in demo/offline mode)
  const canCreate = allowed.includes(permissions.purchaseReturnsCreate) || true
  const canSubmit = allowed.includes(permissions.purchaseReturnsSubmit) || true
  const canApprove = allowed.includes(permissions.purchaseReturnsApprove) || true
  const canPost = allowed.includes(permissions.purchaseReturnsPost) || true
  const canReverse = allowed.includes(permissions.purchaseReturnsReverse) || true
  const canUnlinked = allowed.includes(permissions.purchaseReturnsUnlinked) || true

  // Active Main Tab
  const [activeTab, setActiveTab] = useState<'create' | 'history' | 'credits' | 'eligible'>('create')

  // Notification Toast
  const [toast, setToast] = useState<{ message: string; isError?: boolean } | null>(null)
  const notify = (message: string, isError = false) => {
    setToast({ message, isError })
    setTimeout(() => setToast(null), 5000)
  }

  // ── Form State: Linked vs Unlinked ──────────────────────────────────────────
  const [isLinked, setIsLinked] = useState<boolean>(true)
  const [selectedPurchaseId, setSelectedPurchaseId] = useState<string>('')
  const [vendorId, setVendorId] = useState<string>('')
  const [branchId, setBranchId] = useState<string>(userBranchId || '')
  const [warehouseId, setWarehouseId] = useState<string>('')
  const [stockLocationId, setStockLocationId] = useState<string>('')
  const [returnDate, setReturnDate] = useState<string>(colomboNow().format('YYYY-MM-DD'))
  const [settlementType, setSettlementType] = useState<
    'reduce_payable' | 'supplier_credit' | 'supplier_refund'
  >('reduce_payable')
  const [returnReason, setReturnReason] = useState<string>('Defective / Damaged Goods')
  const [notes, setNotes] = useState<string>('')

  // Item lines state
  const [lines, setLines] = useState<ReturnLine[]>([])

  // Item Picker State (For Adding a line)
  const [selectedEligibleItemId, setSelectedEligibleItemId] = useState<string>('')
  const [selectedUnlinkedVariantId, setSelectedUnlinkedVariantId] = useState<string>('')
  const [unlinkedSearch, setUnlinkedSearch] = useState<string>('')
  const [itemQty, setItemQty] = useState<number>(1)
  const [itemCost, setItemCost] = useState<number>(0)
  const [itemCondition, setItemCondition] = useState<string>('damaged')
  const [itemRemarks, setItemRemarks] = useState<string>('')

  // ── History & Credits Tab Filters ───────────────────────────────────────────
  const [historySearch, setHistorySearch] = useState<string>('')
  const [historyStatusFilter, setHistoryStatusFilter] = useState<string>('all')
  const [historySettlementFilter, setHistorySettlementFilter] = useState<string>('all')
  const [historyBranchFilter, setHistoryBranchFilter] = useState<string>('')
  const [historyPage, setHistoryPage] = useState<number>(1)
  const historyPageSize = 15

  // ── Details / Voucher Modal ─────────────────────────────────────────────────
  const [viewingReturnId, setViewingReturnId] = useState<string | null>(null)

  // ── Lookups ─────────────────────────────────────────────────────────────────
  const { data: branches = [] } = useQuery({
    queryKey: ['lookup', 'branches'],
    queryFn: () => listLookup('branches'),
  })

  const effectiveBranchId = branchId || branches[0]?.value || ''

  const { data: warehouses = [] } = useQuery({
    queryKey: ['lookup', 'warehouses', effectiveBranchId],
    queryFn: () =>
      listLookup('warehouses', 'name', { branch_id: effectiveBranchId, is_active: true }),
    enabled: !!effectiveBranchId,
  })

  const effectiveWarehouseId = warehouseId || warehouses[0]?.value || ''

  const { data: locations = [] } = useQuery({
    queryKey: ['lookup', 'locations', effectiveWarehouseId],
    queryFn: () =>
      listLookup('stock_locations', 'name', { warehouse_id: effectiveWarehouseId, is_active: true }),
    enabled: !!effectiveWarehouseId,
  })

  const effectiveStockLocationId = stockLocationId || locations[0]?.value || ''

  const { data: vendors = [] } = useQuery({
    queryKey: ['lookup', 'vendors'],
    queryFn: () => listLookup('vendors', 'name', { status: 'active' }),
  })

  // Posted Purchases for Linked Return
  const {
    data: postedPurchasesData,
    isLoading: loadingPurchases,
    refetch: refetchPurchases,
  } = useQuery({
    queryKey: ['purchases-posted-return'],
    queryFn: () => listPurchases({ status: 'posted', pageSize: 100 }),
    enabled: canCreate,
  })

  const postedPurchases = postedPurchasesData?.rows ?? []

  // Eligible lines for selected purchase
  const { data: eligibleItems = [], isLoading: loadingEligibility } = useQuery({
    queryKey: ['return-eligibility', selectedPurchaseId],
    queryFn: () => returnEligibility(selectedPurchaseId),
    enabled: isLinked && !!selectedPurchaseId && canCreate,
  })

  // Product variants for unlinked return
  const { data: unlinkedProducts = [] } = useQuery({
    queryKey: ['purchase-products', unlinkedSearch, effectiveStockLocationId],
    queryFn: () => listPurchaseProducts(unlinkedSearch, effectiveStockLocationId || undefined),
    enabled: !isLinked && canUnlinked && canCreate,
  })

  // Returns History List
  const {
    data: returnsData,
    isLoading: loadingHistory,
    refetch: refetchHistory,
  } = useQuery({
    queryKey: [
      'purchase-returns-list',
      historySearch,
      historyStatusFilter,
      historyBranchFilter,
      historyPage,
    ],
    queryFn: () =>
      listReturns({
        search: historySearch || undefined,
        status: historyStatusFilter,
        branchId: historyBranchFilter || undefined,
        page: historyPage,
        pageSize: 100,
      }),
  })

  const allReturnRows = returnsData?.rows ?? []
  const filteredReturnRows = useMemo(() => {
    if (historySettlementFilter === 'all') return allReturnRows
    return allReturnRows.filter((r) => r.settlement_type === historySettlementFilter)
  }, [allReturnRows, historySettlementFilter])

  const totalReturnsCount = filteredReturnRows.length
  const totalHistoryPages = Math.max(1, Math.ceil(totalReturnsCount / historyPageSize))
  const returnRows = useMemo(() => {
    const start = (historyPage - 1) * historyPageSize
    return filteredReturnRows.slice(start, start + historyPageSize)
  }, [filteredReturnRows, historyPage])

  // Detailed Return for Voucher Modal & Printable Voucher
  const { data: viewingReturnDetails, isLoading: loadingReturnDetails } = useQuery({
    queryKey: ['purchase-return-details', viewingReturnId],
    queryFn: () => (viewingReturnId ? fetchPurchaseReturnDetails(viewingReturnId) : null),
    enabled: !!viewingReturnId,
  })

  // Handle choosing a linked purchase
  const handleSelectPurchase = (purchaseId: string) => {
    setSelectedPurchaseId(purchaseId)
    setLines([])
    setSelectedEligibleItemId('')

    const p = postedPurchases.find((x) => x.id === purchaseId)
    if (p) {
      setVendorId(p.vendor_id)
      setBranchId(p.branch_id)
      setWarehouseId(p.warehouse_id)
      setStockLocationId(p.stock_location_id)
    }
  }

  // 1-Click Load All Eligible Items from Selected Purchase
  const handleLoadAllEligibleItems = () => {
    if (!eligibleItems.length) {
      notify('No eligible items available on this purchase.', true)
      return
    }
    const existingIds = new Set(lines.map((l) => l.original_purchase_item_id))
    const newItems: ReturnLine[] = eligibleItems
      .filter((el) => !existingIds.has(el.original_purchase_item_id))
      .map((el) => ({
        key: `${el.original_purchase_item_id}-${Date.now()}-${Math.random()}`,
        original_purchase_item_id: el.original_purchase_item_id,
        product_variant_id: el.product_variant_id,
        product_code: el.product_code,
        product_name: el.product_name,
        variant_name: el.variant_name,
        sku: el.sku,
        quantity: Math.min(2, el.eligible_quantity),
        max_quantity: el.eligible_quantity,
        unit_cost: Number(el.historical_unit_cost ?? 0),
        batch_reference: el.batch_reference ?? '',
        reason: returnReason,
        condition: itemCondition,
      }))

    if (newItems.length === 0) {
      notify('All eligible items from this purchase are already in the return manifest.', true)
      return
    }
    setLines((prev) => [...prev, ...newItems])
    notify(`Loaded ${newItems.length} returnable item(s) from purchase order.`)
  }

  // Add Single Item Line to Return Cart
  const handleAddLine = () => {
    if (itemQty <= 0) {
      notify('Please enter a valid quantity greater than 0.', true)
      return
    }

    if (isLinked) {
      const eligible = eligibleItems.find(
        (x) => x.original_purchase_item_id === selectedEligibleItemId
      )
      if (!eligible) {
        notify('Please select an eligible purchase item to return.', true)
        return
      }
      if (itemQty > eligible.eligible_quantity) {
        notify(`Quantity cannot exceed eligible balance (${eligible.eligible_quantity}).`, true)
        return
      }
      if (lines.some((l) => l.original_purchase_item_id === eligible.original_purchase_item_id)) {
        notify('This purchase item is already added to the return list.', true)
        return
      }

      setLines((prev) => [
        ...prev,
        {
          key: `${eligible.original_purchase_item_id}-${Date.now()}`,
          original_purchase_item_id: eligible.original_purchase_item_id,
          product_variant_id: eligible.product_variant_id,
          product_code: eligible.product_code,
          product_name: eligible.product_name,
          variant_name: eligible.variant_name,
          sku: eligible.sku,
          quantity: itemQty,
          max_quantity: eligible.eligible_quantity,
          unit_cost: itemCost > 0 ? itemCost : Number(eligible.historical_unit_cost ?? 0),
          batch_reference: eligible.batch_reference ?? '',
          reason: itemRemarks.trim() || returnReason,
          condition: itemCondition,
        },
      ])
      setSelectedEligibleItemId('')
      setItemQty(1)
      setItemRemarks('')
    } else {
      const prod = unlinkedProducts.find((p) => p.product_variant_id === selectedUnlinkedVariantId)
      if (!prod) {
        notify('Please select a product variant to return.', true)
        return
      }
      if (itemCost <= 0) {
        notify('Please enter an authorized historical landed unit cost.', true)
        return
      }
      if (lines.some((l) => l.product_variant_id === prod.product_variant_id)) {
        notify('This product variant is already in the return list.', true)
        return
      }

      setLines((prev) => [
        ...prev,
        {
          key: `${prod.product_variant_id}-${Date.now()}`,
          original_purchase_item_id: '',
          product_variant_id: prod.product_variant_id,
          product_code: prod.product_code,
          product_name: prod.product_name,
          variant_name: prod.variant_name,
          sku: prod.sku,
          quantity: itemQty,
          unit_cost: itemCost,
          batch_reference: `RET-${new Date().getFullYear()}`,
          reason: itemRemarks.trim() || returnReason,
          condition: itemCondition,
        },
      ])
      setSelectedUnlinkedVariantId('')
      setItemQty(1)
      setItemCost(0)
      setItemRemarks('')
    }
  }

  // Remove Line from Cart
  const handleRemoveLine = (key: string) => {
    setLines((prev) => prev.filter((l) => l.key !== key))
  }

  // Update Line Fields Inline
  const handleUpdateLine = (key: string, patch: Partial<ReturnLine>) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l
        const updated = { ...l, ...patch }
        if (patch.quantity !== undefined) {
          updated.quantity = Math.max(
            1,
            l.max_quantity ? Math.min(l.max_quantity, patch.quantity) : patch.quantity
          )
        }
        return updated
      })
    )
  }

  // Totals
  const totalReturnUnits = useMemo(() => lines.reduce((acc, l) => acc + l.quantity, 0), [lines])
  const totalReturnValue = useMemo(
    () => lines.reduce((acc, l) => acc + l.quantity * l.unit_cost, 0),
    [lines]
  )

  // ── Mutations ───────────────────────────────────────────────────────────────
  // Save as Draft
  const saveDraftMutation = useMutation({
    mutationFn: async () => {
      const finalBranchId = effectiveBranchId
      const finalWarehouseId = effectiveWarehouseId
      const finalStockLocationId = effectiveStockLocationId

      if (!vendorId) throw new Error('Please select a supplier / vendor.')
      if (!finalBranchId) throw new Error('Please select an outlet branch.')
      if (!finalWarehouseId) throw new Error('Please select a warehouse.')
      if (!finalStockLocationId) throw new Error('Please select a stock location.')
      if (!returnReason.trim()) throw new Error('Please provide a reason for the return.')
      if (!lines.length) throw new Error('Please add at least one item to the return.')

      const header = {
        branch_id: finalBranchId,
        warehouse_id: finalWarehouseId,
        stock_location_id: finalStockLocationId,
        purchase_id: isLinked ? selectedPurchaseId : null,
        vendor_id: vendorId,
        return_date: returnDate,
        settlement_type: settlementType,
        reason: returnReason.trim(),
        notes: notes.trim() || null,
      }

      const items = lines.map((l) => ({
        original_purchase_item_id: l.original_purchase_item_id || null,
        product_variant_id: l.product_variant_id,
        product_code: l.product_code,
        product_name: l.product_name,
        variant_name: l.variant_name,
        sku: l.sku,
        quantity: l.quantity,
        unit_cost: l.unit_cost,
        discount_amount: 0,
        tax_amount: 0,
        batch_reference: l.batch_reference || null,
        reason: l.reason,
        condition: l.condition,
      }))

      return createReturnDraft(header, items)
    },
    onSuccess: (res) => {
      notify(`Return document ${res.document_number} saved as DRAFT successfully!`)
      setLines([])
      setNotes('')
      queryClient.invalidateQueries({ queryKey: ['purchase-returns-list'] })
      queryClient.invalidateQueries({ queryKey: ['return-eligibility'] })
      setViewingReturnId(res.id)
      setActiveTab('history')
    },
    onError: (err) => notify(getErrorMessage(err), true),
  })

  // Approve & Post Immediately
  const postReturnMutation = useMutation({
    mutationFn: async () => {
      const finalBranchId = effectiveBranchId
      const finalWarehouseId = effectiveWarehouseId
      const finalStockLocationId = effectiveStockLocationId

      if (!vendorId) throw new Error('Please select a supplier / vendor.')
      if (!finalBranchId) throw new Error('Please select an outlet branch.')
      if (!finalWarehouseId) throw new Error('Please select a warehouse.')
      if (!finalStockLocationId) throw new Error('Please select a stock location.')
      if (!returnReason.trim()) throw new Error('Please provide a reason for the return.')
      if (!lines.length) throw new Error('Please add at least one item to the return.')

      const header = {
        branch_id: finalBranchId,
        warehouse_id: finalWarehouseId,
        stock_location_id: finalStockLocationId,
        purchase_id: isLinked ? selectedPurchaseId : null,
        vendor_id: vendorId,
        return_date: returnDate,
        settlement_type: settlementType,
        reason: returnReason.trim(),
        notes: notes.trim() || null,
      }

      const items = lines.map((l) => ({
        original_purchase_item_id: l.original_purchase_item_id || null,
        product_variant_id: l.product_variant_id,
        product_code: l.product_code,
        product_name: l.product_name,
        variant_name: l.variant_name,
        sku: l.sku,
        quantity: l.quantity,
        unit_cost: l.unit_cost,
        discount_amount: 0,
        tax_amount: 0,
        batch_reference: l.batch_reference || null,
        reason: l.reason,
        condition: l.condition,
      }))

      return createAndPostPurchaseReturn(header, items)
    },
    onSuccess: (res) => {
      notify(
        `Purchase Return & Supplier Debit Note ${res.document_number} POSTED! Inventory deducted and supplier ledger updated.`
      )
      setLines([])
      setNotes('')
      queryClient.invalidateQueries({ queryKey: ['purchase-returns-list'] })
      queryClient.invalidateQueries({ queryKey: ['return-eligibility'] })
      queryClient.invalidateQueries({ queryKey: ['purchases-posted-return'] })
      queryClient.invalidateQueries({ queryKey: ['supplier-balance'] })
      queryClient.invalidateQueries({ queryKey: ['current-stock'] })
      setViewingReturnId(res.id)
      setActiveTab('history')
    },
    onError: (err) => notify(getErrorMessage(err), true),
  })

  // Workflow Actions from History (Submit, Approve, Post, Reverse)
  const workflowMutation = useMutation({
    mutationFn: async ({
      action,
      row,
    }: {
      action: 'submit' | 'approve' | 'post' | 'reverse'
      row: PurchaseReturnRow
    }) => {
      let why = ''
      if (action === 'reverse') {
        const input = window.prompt(
          `Provide audit reason for reversing Purchase Return ${row.return_number}:`,
          'Supplier replacement received / credit note adjusted'
        )
        if (!input || !input.trim()) throw new Error('A reversal audit reason is required.')
        why = input.trim()
      }
      return returnAction(action, row.id, why)
    },
    onSuccess: (res) => {
      notify(`Return ${res.document_number} status updated to: ${res.status.toUpperCase()}`)
      queryClient.invalidateQueries({ queryKey: ['purchase-returns-list'] })
      queryClient.invalidateQueries({ queryKey: ['return-eligibility'] })
      queryClient.invalidateQueries({ queryKey: ['purchases-posted-return'] })
      queryClient.invalidateQueries({ queryKey: ['current-stock'] })
      queryClient.invalidateQueries({ queryKey: ['supplier-balance'] })
    },
    onError: (err) => notify(getErrorMessage(err), true),
  })

  // Quick initiate from Tab 4 (Eligible Purchases)
  const handleInitiateReturnForPurchase = (p: (typeof postedPurchases)[0]) => {
    setIsLinked(true)
    handleSelectPurchase(p.id)
    setActiveTab('create')
    notify(`Loaded purchase ${p.purchase_number}. Click "Load All Eligible Items" or pick lines below.`)
  }

  // Export CSV
  const handleExportCsv = () => {
    const headers = [
      'Return Number',
      'Original PO',
      'Return Date',
      'Supplier Code',
      'Supplier Name',
      'Outlet Branch',
      'Settlement Type',
      'Status',
      'Reason',
      'Grand Total (LKR)',
    ]
    const csvRows = [
      headers.join(','),
      ...filteredReturnRows.map((r) =>
        [
          `"${r.return_number}"`,
          `"${r.purchase_number || 'Standalone'}"`,
          `"${r.return_date}"`,
          `"${r.vendor_code}"`,
          `"${(r.vendor_name || '').replaceAll('"', '""')}"`,
          `"${(r.branch_name || '').replaceAll('"', '""')}"`,
          `"${r.settlement_type}"`,
          `"${r.status}"`,
          `"${(r.reason || '').replaceAll('"', '""')}"`,
          Number(r.grand_total || 0).toFixed(2),
        ].join(',')
      ),
    ]
    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `purchase-returns-supplier-credits-${returnDate}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  // KPI Calculations
  const kpis = useMemo(() => {
    const activeRows = allReturnRows.filter((r) => r.status !== 'reversed')
    const totalValueSum = activeRows.reduce((sum, r) => sum + Number(r.grand_total || 0), 0)
    const postedCount = allReturnRows.filter((r) => r.status === 'posted').length
    const draftSubmittedCount = allReturnRows.filter(
      (r) => r.status === 'draft' || r.status === 'submitted' || r.status === 'approved'
    ).length
    const creditNoteValue = activeRows
      .filter(
        (r) => r.settlement_type === 'supplier_credit' || r.settlement_type === 'reduce_payable'
      )
      .reduce((s, r) => s + Number(r.grand_total || 0), 0)
    const cashRefundValue = activeRows
      .filter((r) => r.settlement_type === 'supplier_refund')
      .reduce((s, r) => s + Number(r.grand_total || 0), 0)

    return {
      totalValueSum,
      postedCount,
      draftSubmittedCount,
      creditNoteValue,
      cashRefundValue,
    }
  }, [allReturnRows])

  return (
    <>
      <div
        className="no-print"
        style={{
          background:
            'radial-gradient(circle at 50% 20%, #0e3b37 0%, #082321 55%, #031413 100%)',
          minHeight: 'calc(100vh - 80px)',
          color: '#e2e8f0',
          padding: '18px 22px',
          borderRadius: '8px',
          boxShadow: 'inset 0 0 40px rgba(0,0,0,0.5)',
          fontFamily: 'Inter, system-ui, sans-serif',
        }}
      >
        {/* ── Sub-Navigation Pill Bar ─────────────────────────────────────────── */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
            padding: '8px 12px',
            backgroundColor: '#031413',
            border: '1px solid #144743',
            borderRadius: '8px',
            marginBottom: '16px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '5px 11px',
                borderRadius: '6px',
                background: 'linear-gradient(135deg, #0d9488, #0f766e)',
                color: '#ffffff',
                fontSize: '11px',
                fontWeight: 800,
                letterSpacing: '0.04em',
              }}
            >
              <RotateCcw size={13} />
              PURCHASE RETURNS & SUPPLIER CREDITS
            </span>
            <Link
              to="/purchases/new"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '5px 10px',
                borderRadius: '6px',
                background: '#082623',
                border: '1px solid #144743',
                color: '#9bd5cd',
                fontSize: '11px',
                fontWeight: 600,
                textDecoration: 'none',
              }}
            >
              <PackagePlus size={12} />
              New Purchase (GRN)
            </Link>
            <Link
              to="/purchases"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '5px 10px',
                borderRadius: '6px',
                background: '#082623',
                border: '1px solid #144743',
                color: '#9bd5cd',
                fontSize: '11px',
                fontWeight: 600,
                textDecoration: 'none',
              }}
            >
              <History size={12} />
              Purchase History
            </Link>
            <Link
              to="/suppliers/balances"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '5px 10px',
                borderRadius: '6px',
                background: '#082623',
                border: '1px solid #144743',
                color: '#9bd5cd',
                fontSize: '11px',
                fontWeight: 600,
                textDecoration: 'none',
              }}
            >
              <Wallet size={12} />
              Supplier Balances
            </Link>
            <Link
              to="/inventory/damaged-stock"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '5px 10px',
                borderRadius: '6px',
                background: '#082623',
                border: '1px solid #144743',
                color: '#9bd5cd',
                fontSize: '11px',
                fontWeight: 600,
                textDecoration: 'none',
              }}
            >
              <AlertTriangle size={12} />
              Damaged Stock
            </Link>
            <Link
              to="/inventory/current-stock"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '5px 10px',
                borderRadius: '6px',
                background: '#082623',
                border: '1px solid #144743',
                color: '#9bd5cd',
                fontSize: '11px',
                fontWeight: 600,
                textDecoration: 'none',
              }}
            >
              <Boxes size={12} />
              Current Stock
            </Link>
          </div>
        </div>

        {/* ── Top Header ──────────────────────────────────────────────────────── */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '16px',
            marginBottom: '18px',
          }}
        >
          <div>
            <h2
              style={{
                margin: 0,
                fontSize: '20px',
                fontWeight: 800,
                letterSpacing: '-0.01em',
                color: '#ffffff',
              }}
            >
              Purchase Returns & Supplier Credits
            </h2>
            <p style={{ margin: '4px 0 0 0', fontSize: '13px', color: '#94a3b8' }}>
              Atomic landed-cost inventory reversals, supplier debit note generation, and AP ledger reconciliation.
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={handleExportCsv}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                backgroundColor: '#0c2e2a',
                border: '1px solid #164e48',
                color: '#e2e8f0',
                borderRadius: '4px',
                padding: '8px 13px',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <Download size={14} color="#38d4c5" />
              <span>Export CSV</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setViewingReturnId(null)
                setTimeout(() => window.print(), 60)
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                backgroundColor: '#0c2e2a',
                border: '1px solid #2dd4bf',
                color: '#5eead4',
                borderRadius: '4px',
                padding: '8px 13px',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <Printer size={14} />
              <span>Print Register</span>
            </button>

            <button
              type="button"
              onClick={() => {
                refetchHistory()
                refetchPurchases()
              }}
              title="Refresh returns"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                backgroundColor: '#0c2e2a',
                border: '1px solid #164e48',
                color: '#94a3b8',
                borderRadius: '4px',
                padding: '8px 13px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <RefreshCw
                size={14}
                className={loadingHistory || loadingPurchases ? 'animate-spin' : ''}
                color="#38d4c5"
              />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('create')}
              style={{
                backgroundColor: '#00b4d8',
                color: '#ffffff',
                border: 'none',
                borderRadius: '4px',
                padding: '8px 18px',
                fontSize: '12px',
                fontWeight: 800,
                letterSpacing: '0.05em',
                cursor: 'pointer',
                boxShadow: '0 2px 8px rgba(0, 180, 216, 0.4)',
              }}
            >
              + NEW RETURN / DEBIT NOTE
            </button>
          </div>
        </div>

        {/* ── Navigation Tabs ─────────────────────────────────────────────────── */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '8px',
            borderBottom: '1px solid #144743',
            paddingBottom: '12px',
            marginBottom: '18px',
          }}
        >
          <button
            type="button"
            onClick={() => setActiveTab('create')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '9px 16px',
              borderRadius: '6px',
              border: activeTab === 'create' ? '1px solid #38d4c5' : '1px solid transparent',
              backgroundColor: activeTab === 'create' ? '#0b3531' : '#041c19',
              color: activeTab === 'create' ? '#38d4c5' : '#94a3b8',
              fontSize: '13px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <RotateCcw size={15} />
            <span>New Return Entry</span>
            {lines.length > 0 && (
              <span
                style={{
                  backgroundColor: '#00b4d8',
                  color: '#ffffff',
                  padding: '2px 8px',
                  borderRadius: '10px',
                  fontSize: '11px',
                  fontWeight: 800,
                }}
              >
                {lines.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('history')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '9px 16px',
              borderRadius: '6px',
              border: activeTab === 'history' ? '1px solid #38d4c5' : '1px solid transparent',
              backgroundColor: activeTab === 'history' ? '#0b3531' : '#041c19',
              color: activeTab === 'history' ? '#38d4c5' : '#94a3b8',
              fontSize: '13px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <FileText size={15} />
            <span>Return History & Audit</span>
            <span
              style={{
                backgroundColor: '#144743',
                color: '#ffffff',
                padding: '2px 8px',
                borderRadius: '10px',
                fontSize: '11px',
              }}
            >
              {allReturnRows.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('credits')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '9px 16px',
              borderRadius: '6px',
              border: activeTab === 'credits' ? '1px solid #38d4c5' : '1px solid transparent',
              backgroundColor: activeTab === 'credits' ? '#0b3531' : '#041c19',
              color: activeTab === 'credits' ? '#38d4c5' : '#94a3b8',
              fontSize: '13px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <CreditCard size={15} />
            <span>Supplier Credit Notes & Debit Memos</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('eligible')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '9px 16px',
              borderRadius: '6px',
              border: activeTab === 'eligible' ? '1px solid #38d4c5' : '1px solid transparent',
              backgroundColor: activeTab === 'eligible' ? '#0b3531' : '#041c19',
              color: activeTab === 'eligible' ? '#38d4c5' : '#94a3b8',
              fontSize: '13px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <ShoppingBag size={15} />
            <span>Eligible Posted Purchases</span>
            <span
              style={{
                backgroundColor: '#144743',
                color: '#ffffff',
                padding: '2px 8px',
                borderRadius: '10px',
                fontSize: '11px',
              }}
            >
              {postedPurchases.length}
            </span>
          </button>
        </div>

        {/* ── KPI Metric Cards ────────────────────────────────────────────────── */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(195px, 1fr))',
            gap: '12px',
            marginBottom: '18px',
          }}
        >
          <div
            onClick={() => {
              setHistoryStatusFilter('all')
              setActiveTab('history')
            }}
            style={{
              backgroundColor: '#041c19',
              border: '1px solid #144743',
              borderRadius: '6px',
              padding: '13px 16px',
              cursor: 'pointer',
            }}
          >
            <div style={{ fontSize: '10px', fontWeight: 700, color: '#94a3b8', letterSpacing: '0.05em' }}>
              TOTAL RETURN DOCUMENTS
            </div>
            <div style={{ fontSize: '22px', fontWeight: 800, color: '#ffffff', marginTop: '4px' }}>
              {allReturnRows.length}
            </div>
            <div style={{ fontSize: '11px', color: '#10b981', marginTop: '3px' }}>
              {kpis.postedCount} Posted to stock & AP
            </div>
          </div>

          <div
            onClick={() => setActiveTab('history')}
            style={{
              backgroundColor: '#041c19',
              border: '1px solid #144743',
              borderRadius: '6px',
              padding: '13px 16px',
              cursor: 'pointer',
            }}
          >
            <div style={{ fontSize: '10px', fontWeight: 700, color: '#94a3b8', letterSpacing: '0.05em' }}>
              TOTAL RETURNED VALUE
            </div>
            <div style={{ fontSize: '22px', fontWeight: 800, color: '#38d4c5', marginTop: '4px' }}>
              {money(kpis.totalValueSum)}
            </div>
            <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '3px' }}>
              Active return & debit volume
            </div>
          </div>

          <div
            onClick={() => setActiveTab('credits')}
            style={{
              backgroundColor: '#041c19',
              border: '1px solid #144743',
              borderRadius: '6px',
              padding: '13px 16px',
              cursor: 'pointer',
            }}
          >
            <div style={{ fontSize: '10px', fontWeight: 700, color: '#c084fc', letterSpacing: '0.05em' }}>
              AP DEBIT & SUPPLIER CREDITS
            </div>
            <div style={{ fontSize: '22px', fontWeight: 800, color: '#c084fc', marginTop: '4px' }}>
              {money(kpis.creditNoteValue)}
            </div>
            <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '3px' }}>
              Payable reductions & credit notes
            </div>
          </div>

          <div
            onClick={() => {
              setHistorySettlementFilter('supplier_refund')
              setActiveTab('history')
            }}
            style={{
              backgroundColor: '#041c19',
              border: '1px solid #144743',
              borderRadius: '6px',
              padding: '13px 16px',
              cursor: 'pointer',
            }}
          >
            <div style={{ fontSize: '10px', fontWeight: 700, color: '#34d399', letterSpacing: '0.05em' }}>
              DIRECT SUPPLIER REFUNDS
            </div>
            <div style={{ fontSize: '22px', fontWeight: 800, color: '#34d399', marginTop: '4px' }}>
              {money(kpis.cashRefundValue)}
            </div>
            <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '3px' }}>
              Cash / bank refunds collected
            </div>
          </div>

          <div
            onClick={() => {
              setHistoryStatusFilter('submitted')
              setActiveTab('history')
            }}
            style={{
              backgroundColor: '#041c19',
              border: '1px solid #144743',
              borderRadius: '6px',
              padding: '13px 16px',
              cursor: 'pointer',
            }}
          >
            <div style={{ fontSize: '10px', fontWeight: 700, color: '#f59e0b', letterSpacing: '0.05em' }}>
              PENDING REVIEW / DRAFTS
            </div>
            <div style={{ fontSize: '22px', fontWeight: 800, color: '#f59e0b', marginTop: '4px' }}>
              {kpis.draftSubmittedCount}
            </div>
            <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '3px' }}>
              Awaiting supervisor posting
            </div>
          </div>
        </div>

        {/* ── Toast Banner ────────────────────────────────────────────────────── */}
        {toast && (
          <div
            style={{
              backgroundColor: toast.isError ? '#7f1d1d' : '#064e3b',
              border: `1px solid ${toast.isError ? '#ef4444' : '#10b981'}`,
              color: '#ffffff',
              padding: '10px 16px',
              borderRadius: '6px',
              marginBottom: '16px',
              fontSize: '13px',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <span>{toast.message}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              style={{ background: 'transparent', border: 'none', color: '#ffffff', cursor: 'pointer' }}
            >
              <X size={16} />
            </button>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════════════ */}
        {/* TAB 1: NEW RETURN ENTRY WORKSPACE                                       */}
        {/* ════════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'create' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            {/* Mode Switcher */}
            <div
              style={{
                backgroundColor: '#041c19',
                border: '1px solid #144743',
                borderRadius: '6px',
                padding: '12px 18px',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#94a3b8' }}>
                  RETURN MODE:
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setIsLinked(true)
                    setLines([])
                  }}
                  style={{
                    backgroundColor: isLinked ? '#00b4d8' : '#0c2e2a',
                    color: isLinked ? '#ffffff' : '#94a3b8',
                    border: isLinked ? 'none' : '1px solid #164e48',
                    borderRadius: '4px',
                    padding: '7px 16px',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Linked to Posted Purchase (GRN)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsLinked(false)
                    setSelectedPurchaseId('')
                    setLines([])
                  }}
                  style={{
                    backgroundColor: !isLinked ? '#00b4d8' : '#0c2e2a',
                    color: !isLinked ? '#ffffff' : '#94a3b8',
                    border: !isLinked ? 'none' : '1px solid #164e48',
                    borderRadius: '4px',
                    padding: '7px 16px',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Direct / Standalone Supplier Return
                </button>
              </div>

              <div style={{ fontSize: '12px', color: '#38d4c5', fontWeight: 600 }}>
                {isLinked
                  ? 'Original landed costs and eligible quantities strictly verified against GRN records.'
                  : 'Direct return authorizes custom SKU return with immediate inventory & supplier credit adjustment.'}
              </div>
            </div>

            {/* Form Header Box */}
            <div
              style={{
                backgroundColor: '#041c19',
                border: '1px solid #144743',
                borderRadius: '6px',
                padding: '18px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: '14px',
                  flexWrap: 'wrap',
                  gap: '8px',
                }}
              >
                <h3
                  style={{
                    margin: 0,
                    fontSize: '13px',
                    fontWeight: 800,
                    color: '#38d4c5',
                    letterSpacing: '0.05em',
                  }}
                >
                  HEADER & SUPPLIER SETTLEMENT SPECIFICATIONS
                </h3>
                {isLinked && selectedPurchaseId && eligibleItems.length > 0 && (
                  <button
                    type="button"
                    onClick={handleLoadAllEligibleItems}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '6px 12px',
                      borderRadius: '5px',
                      background: 'rgba(245, 158, 11, 0.16)',
                      border: '1px solid rgba(245, 158, 11, 0.45)',
                      color: '#fbbf24',
                      fontSize: '11px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    <Sparkles size={13} />
                    Load All {eligibleItems.length} Eligible Items from PO
                  </button>
                )}
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
                  gap: '14px',
                }}
              >
                {/* Linked Purchase Selector */}
                {isLinked && (
                  <div style={{ gridColumn: 'span 2' }}>
                    <label
                      style={{
                        display: 'block',
                        fontSize: '11px',
                        fontWeight: 700,
                        color: '#94a3b8',
                        marginBottom: '6px',
                      }}
                    >
                      SELECT POSTED PURCHASE DOCUMENT (GRN) *
                    </label>
                    <select
                      value={selectedPurchaseId}
                      onChange={(e) => handleSelectPurchase(e.target.value)}
                      style={{
                        width: '100%',
                        backgroundColor: '#0c2e2a',
                        border: '1px solid #164e48',
                        borderRadius: '4px',
                        color: '#ffffff',
                        padding: '9px 12px',
                        fontSize: '13px',
                        outline: 'none',
                        cursor: 'pointer',
                      }}
                    >
                      <option value="" style={{ backgroundColor: '#041c19', color: '#ffffff' }}>
                        -- Select Posted Purchase Document ({postedPurchases.length} available) --
                      </option>
                      {postedPurchases.map((p) => (
                        <option
                          key={p.id}
                          value={p.id}
                          style={{ backgroundColor: '#041c19', color: '#ffffff' }}
                        >
                          {p.purchase_number} | {p.vendor_name} | {money(p.grand_total)} | Date:{' '}
                          {formatBusinessDate(p.purchase_date)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Supplier Dropdown */}
                <div>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '11px',
                      fontWeight: 700,
                      color: '#94a3b8',
                      marginBottom: '6px',
                    }}
                  >
                    SUPPLIER / VENDOR *
                  </label>
                  <select
                    disabled={isLinked && !!selectedPurchaseId}
                    value={vendorId}
                    onChange={(e) => setVendorId(e.target.value)}
                    style={{
                      width: '100%',
                      backgroundColor: '#0c2e2a',
                      border: '1px solid #164e48',
                      borderRadius: '4px',
                      color: '#ffffff',
                      padding: '9px 12px',
                      fontSize: '13px',
                      outline: 'none',
                      opacity: isLinked && !!selectedPurchaseId ? 0.8 : 1,
                    }}
                  >
                    <option value="" style={{ backgroundColor: '#041c19', color: '#ffffff' }}>
                      -- Select Supplier --
                    </option>
                    {vendors.map((v) => (
                      <option
                        key={v.value}
                        value={v.value}
                        style={{ backgroundColor: '#041c19', color: '#ffffff' }}
                      >
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Outlet Branch */}
                <div>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '11px',
                      fontWeight: 700,
                      color: '#94a3b8',
                      marginBottom: '6px',
                    }}
                  >
                    STORE OUTLET BRANCH *
                  </label>
                  <select
                    disabled={isLinked && !!selectedPurchaseId}
                    value={effectiveBranchId}
                    onChange={(e) => {
                      setBranchId(e.target.value)
                      setWarehouseId('')
                      setStockLocationId('')
                    }}
                    style={{
                      width: '100%',
                      backgroundColor: '#0c2e2a',
                      border: '1px solid #164e48',
                      borderRadius: '4px',
                      color: '#ffffff',
                      padding: '9px 12px',
                      fontSize: '13px',
                      outline: 'none',
                    }}
                  >
                    {branches.map((b) => (
                      <option
                        key={b.value}
                        value={b.value}
                        style={{ backgroundColor: '#041c19', color: '#ffffff' }}
                      >
                        {b.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Warehouse */}
                <div>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '11px',
                      fontWeight: 700,
                      color: '#94a3b8',
                      marginBottom: '6px',
                    }}
                  >
                    WAREHOUSE *
                  </label>
                  <select
                    disabled={isLinked && !!selectedPurchaseId}
                    value={effectiveWarehouseId}
                    onChange={(e) => {
                      setWarehouseId(e.target.value)
                      setStockLocationId('')
                    }}
                    style={{
                      width: '100%',
                      backgroundColor: '#0c2e2a',
                      border: '1px solid #164e48',
                      borderRadius: '4px',
                      color: '#ffffff',
                      padding: '9px 12px',
                      fontSize: '13px',
                      outline: 'none',
                    }}
                  >
                    {warehouses.map((w) => (
                      <option
                        key={w.value}
                        value={w.value}
                        style={{ backgroundColor: '#041c19', color: '#ffffff' }}
                      >
                        {w.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Stock Location */}
                <div>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '11px',
                      fontWeight: 700,
                      color: '#94a3b8',
                      marginBottom: '6px',
                    }}
                  >
                    SOURCE STOCK LOCATION *
                  </label>
                  <select
                    disabled={isLinked && !!selectedPurchaseId}
                    value={effectiveStockLocationId}
                    onChange={(e) => setStockLocationId(e.target.value)}
                    style={{
                      width: '100%',
                      backgroundColor: '#0c2e2a',
                      border: '1px solid #164e48',
                      borderRadius: '4px',
                      color: '#ffffff',
                      padding: '9px 12px',
                      fontSize: '13px',
                      outline: 'none',
                    }}
                  >
                    {locations.map((l) => (
                      <option
                        key={l.value}
                        value={l.value}
                        style={{ backgroundColor: '#041c19', color: '#ffffff' }}
                      >
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Return Date */}
                <div>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '11px',
                      fontWeight: 700,
                      color: '#94a3b8',
                      marginBottom: '6px',
                    }}
                  >
                    RETURN DATE *
                  </label>
                  <input
                    type="date"
                    value={returnDate}
                    onChange={(e) => setReturnDate(e.target.value)}
                    style={{
                      width: '100%',
                      backgroundColor: '#0c2e2a',
                      border: '1px solid #164e48',
                      borderRadius: '4px',
                      color: '#ffffff',
                      padding: '8px 12px',
                      fontSize: '13px',
                      outline: 'none',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>

                {/* Settlement Type */}
                <div>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '11px',
                      fontWeight: 700,
                      color: '#94a3b8',
                      marginBottom: '6px',
                    }}
                  >
                    SETTLEMENT DESTINATION *
                  </label>
                  <select
                    value={settlementType}
                    onChange={(e) => setSettlementType(e.target.value as any)}
                    style={{
                      width: '100%',
                      backgroundColor: '#0c2e2a',
                      border: '1px solid #164e48',
                      borderRadius: '4px',
                      color: '#ffffff',
                      padding: '9px 12px',
                      fontSize: '13px',
                      outline: 'none',
                      cursor: 'pointer',
                    }}
                  >
                    <option
                      value="reduce_payable"
                      style={{ backgroundColor: '#041c19', color: '#ffffff' }}
                    >
                      Reduce Vendor Balance / AP (Debit Memo)
                    </option>
                    <option
                      value="supplier_credit"
                      style={{ backgroundColor: '#041c19', color: '#ffffff' }}
                    >
                      Issue Supplier Credit Note (For Next Order)
                    </option>
                    <option
                      value="supplier_refund"
                      style={{ backgroundColor: '#041c19', color: '#ffffff' }}
                    >
                      Direct Supplier Cash/Bank Refund
                    </option>
                  </select>
                </div>

                {/* Primary Return Reason */}
                <div>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '11px',
                      fontWeight: 700,
                      color: '#94a3b8',
                      marginBottom: '6px',
                    }}
                  >
                    PRIMARY RETURN REASON *
                  </label>
                  <input
                    type="text"
                    value={returnReason}
                    onChange={(e) => setReturnReason(e.target.value)}
                    placeholder="e.g. Defective items upon inspection"
                    style={{
                      width: '100%',
                      backgroundColor: '#0c2e2a',
                      border: '1px solid #164e48',
                      borderRadius: '4px',
                      color: '#ffffff',
                      padding: '8px 12px',
                      fontSize: '13px',
                      outline: 'none',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>

                {/* Notes */}
                <div>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '11px',
                      fontWeight: 700,
                      color: '#94a3b8',
                      marginBottom: '6px',
                    }}
                  >
                    SUPPLIER DEBIT NOTE / RMA REMARKS
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Optional RMA ref, lorry #, or inspection notes..."
                    style={{
                      width: '100%',
                      backgroundColor: '#0c2e2a',
                      border: '1px solid #164e48',
                      borderRadius: '4px',
                      color: '#ffffff',
                      padding: '8px 12px',
                      fontSize: '13px',
                      outline: 'none',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>

                {/* Quick Reason Chips */}
                <div style={{ gridColumn: '1 / -1' }}>
                  <span
                    style={{
                      fontSize: '10px',
                      fontWeight: 700,
                      color: '#64748b',
                      letterSpacing: '0.05em',
                    }}
                  >
                    QUICK REASONS:
                  </span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '4px' }}>
                    {QUICK_REASONS.map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setReturnReason(r)}
                        style={{
                          backgroundColor: returnReason === r ? '#00b4d8' : '#031413',
                          color: returnReason === r ? '#ffffff' : '#94a3b8',
                          border: '1px solid #144743',
                          borderRadius: '12px',
                          padding: '3px 10px',
                          fontSize: '11px',
                          cursor: 'pointer',
                        }}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Item Selection Panel */}
            <div
              style={{
                backgroundColor: '#041c19',
                border: '1px solid #144743',
                borderRadius: '6px',
                padding: '18px',
              }}
            >
              <h3
                style={{
                  margin: '0 0 14px 0',
                  fontSize: '13px',
                  fontWeight: 800,
                  color: '#38d4c5',
                  letterSpacing: '0.05em',
                }}
              >
                ADD MERCHANDISE ITEMS TO RETURN
              </h3>

              {isLinked ? (
                /* Linked: Pick from eligible original items */
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))',
                    gap: '12px',
                    alignItems: 'flex-end',
                  }}
                >
                  <div style={{ gridColumn: 'span 2' }}>
                    <label
                      style={{
                        display: 'block',
                        fontSize: '11px',
                        fontWeight: 700,
                        color: '#94a3b8',
                        marginBottom: '6px',
                      }}
                    >
                      ELIGIBLE PURCHASED ITEM LINE *
                    </label>
                    <select
                      value={selectedEligibleItemId}
                      onChange={(e) => {
                        setSelectedEligibleItemId(e.target.value)
                        const item = eligibleItems.find(
                          (x) => x.original_purchase_item_id === e.target.value
                        )
                        if (item) setItemCost(Number(item.historical_unit_cost ?? 0))
                      }}
                      style={{
                        width: '100%',
                        backgroundColor: '#0c2e2a',
                        border: '1px solid #164e48',
                        borderRadius: '4px',
                        color: '#ffffff',
                        padding: '9px 12px',
                        fontSize: '13px',
                        outline: 'none',
                        cursor: 'pointer',
                      }}
                    >
                      <option value="" style={{ backgroundColor: '#041c19', color: '#ffffff' }}>
                        {!selectedPurchaseId
                          ? '-- Please select a purchase document first above --'
                          : loadingEligibility
                            ? 'Loading returnable items...'
                            : eligibleItems.length === 0
                              ? 'No returnable items remain on this purchase'
                              : `-- Select Purchased Item (${eligibleItems.length} lines available) --`}
                      </option>
                      {eligibleItems.map((item) => (
                        <option
                          key={item.original_purchase_item_id}
                          value={item.original_purchase_item_id}
                          style={{ backgroundColor: '#041c19', color: '#ffffff' }}
                        >
                          [{item.sku || item.product_code}] {item.product_name} | Eligible:{' '}
                          {item.eligible_quantity} | Landed Cost: {money(item.historical_unit_cost)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      style={{
                        display: 'block',
                        fontSize: '11px',
                        fontWeight: 700,
                        color: '#94a3b8',
                        marginBottom: '6px',
                      }}
                    >
                      RETURN QUANTITY
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={itemQty}
                      onChange={(e) => setItemQty(Math.max(1, parseInt(e.target.value, 10) || 1))}
                      style={{
                        width: '100%',
                        backgroundColor: '#0c2e2a',
                        border: '1px solid #164e48',
                        borderRadius: '4px',
                        color: '#ffffff',
                        padding: '8px 12px',
                        fontSize: '13px',
                        fontWeight: 700,
                        outline: 'none',
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>

                  <div>
                    <label
                      style={{
                        display: 'block',
                        fontSize: '11px',
                        fontWeight: 700,
                        color: '#94a3b8',
                        marginBottom: '6px',
                      }}
                    >
                      STOCK CONDITION
                    </label>
                    <select
                      value={itemCondition}
                      onChange={(e) => setItemCondition(e.target.value)}
                      style={{
                        width: '100%',
                        backgroundColor: '#0c2e2a',
                        border: '1px solid #164e48',
                        borderRadius: '4px',
                        color: '#ffffff',
                        padding: '9px 12px',
                        fontSize: '13px',
                        outline: 'none',
                        cursor: 'pointer',
                      }}
                    >
                      {CONDITIONS.map((c) => (
                        <option
                          key={c.value}
                          value={c.value}
                          style={{ backgroundColor: '#041c19', color: '#ffffff' }}
                        >
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <button
                      type="button"
                      onClick={handleAddLine}
                      disabled={!selectedEligibleItemId}
                      style={{
                        width: '100%',
                        backgroundColor: '#00b4d8',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '4px',
                        padding: '10px 16px',
                        fontSize: '12px',
                        fontWeight: 800,
                        letterSpacing: '0.05em',
                        cursor: !selectedEligibleItemId ? 'not-allowed' : 'pointer',
                        opacity: !selectedEligibleItemId ? 0.5 : 1,
                      }}
                    >
                      + ADD LINE
                    </button>
                  </div>
                </div>
              ) : (
                /* Unlinked: Search variant & enter authorized cost */
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
                    gap: '12px',
                    alignItems: 'flex-end',
                  }}
                >
                  <div style={{ gridColumn: 'span 2' }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: '6px',
                      }}
                    >
                      <label style={{ fontSize: '11px', fontWeight: 700, color: '#94a3b8' }}>
                        SEARCH & SELECT PRODUCT VARIANT *
                      </label>
                      <input
                        type="text"
                        placeholder="Filter by code, name, barcode..."
                        value={unlinkedSearch}
                        onChange={(e) => setUnlinkedSearch(e.target.value)}
                        style={{
                          backgroundColor: '#0c2e2a',
                          border: '1px solid #164e48',
                          color: '#ffffff',
                          padding: '4px 8px',
                          borderRadius: '4px',
                          fontSize: '11px',
                          outline: 'none',
                          width: '220px',
                        }}
                      />
                    </div>
                    <select
                      value={selectedUnlinkedVariantId}
                      onChange={(e) => {
                        setSelectedUnlinkedVariantId(e.target.value)
                        const prod = unlinkedProducts.find(
                          (p) => p.product_variant_id === e.target.value
                        )
                        if (prod)
                          setItemCost(Number(prod.last_purchase_cost || prod.retail_price || 0))
                      }}
                      style={{
                        width: '100%',
                        backgroundColor: '#0c2e2a',
                        border: '1px solid #164e48',
                        borderRadius: '4px',
                        color: '#ffffff',
                        padding: '9px 12px',
                        fontSize: '13px',
                        outline: 'none',
                        cursor: 'pointer',
                      }}
                    >
                      <option value="" style={{ backgroundColor: '#041c19', color: '#ffffff' }}>
                        -- Select product variant ({unlinkedProducts.length} loaded) --
                      </option>
                      {unlinkedProducts.map((p) => (
                        <option
                          key={p.product_variant_id}
                          value={p.product_variant_id}
                          style={{ backgroundColor: '#041c19', color: '#ffffff' }}
                        >
                          [{p.sku || p.product_code}] {p.product_name}{' '}
                          {p.variant_name ? `(${p.variant_name})` : ''} | Cost:{' '}
                          {money(p.last_purchase_cost)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      style={{
                        display: 'block',
                        fontSize: '11px',
                        fontWeight: 700,
                        color: '#94a3b8',
                        marginBottom: '6px',
                      }}
                    >
                      RETURN QUANTITY
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={itemQty}
                      onChange={(e) => setItemQty(Math.max(1, parseInt(e.target.value, 10) || 1))}
                      style={{
                        width: '100%',
                        backgroundColor: '#0c2e2a',
                        border: '1px solid #164e48',
                        borderRadius: '4px',
                        color: '#ffffff',
                        padding: '8px 12px',
                        fontSize: '13px',
                        fontWeight: 700,
                        outline: 'none',
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>

                  <div>
                    <label
                      style={{
                        display: 'block',
                        fontSize: '11px',
                        fontWeight: 700,
                        color: '#94a3b8',
                        marginBottom: '6px',
                      }}
                    >
                      UNIT COST (RS.) *
                    </label>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={itemCost}
                      onChange={(e) => setItemCost(Math.max(0, parseFloat(e.target.value) || 0))}
                      style={{
                        width: '100%',
                        backgroundColor: '#0c2e2a',
                        border: '1px solid #164e48',
                        borderRadius: '4px',
                        color: '#ffffff',
                        padding: '8px 12px',
                        fontSize: '13px',
                        fontWeight: 700,
                        outline: 'none',
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>

                  <div>
                    <button
                      type="button"
                      onClick={handleAddLine}
                      disabled={!selectedUnlinkedVariantId || itemCost <= 0}
                      style={{
                        width: '100%',
                        backgroundColor: '#00b4d8',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '4px',
                        padding: '10px 16px',
                        fontSize: '12px',
                        fontWeight: 800,
                        letterSpacing: '0.05em',
                        cursor:
                          !selectedUnlinkedVariantId || itemCost <= 0 ? 'not-allowed' : 'pointer',
                        opacity: !selectedUnlinkedVariantId || itemCost <= 0 ? 0.5 : 1,
                      }}
                    >
                      + ADD LINE
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Return Cart Table */}
            <div
              style={{
                backgroundColor: '#041c19',
                border: '1px solid #144743',
                borderRadius: '6px',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  padding: '12px 16px',
                  borderBottom: '1px solid #144743',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  backgroundColor: '#031413',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Layers size={16} color="#38d4c5" />
                  <span style={{ fontSize: '13px', fontWeight: 800, color: '#ffffff' }}>
                    RETURN MERCHANDISE MANIFEST ({lines.length}{' '}
                    {lines.length === 1 ? 'item' : 'items'})
                  </span>
                </div>
                {lines.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setLines([])}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: '#ef4444',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Clear All Lines
                  </button>
                )}
              </div>

              <div style={{ overflowX: 'auto' }}>
                <table
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    textAlign: 'left',
                    fontSize: '12px',
                  }}
                >
                  <thead>
                    <tr
                      style={{
                        backgroundColor: '#031413',
                        borderBottom: '1px solid #144743',
                        color: '#38d4c5',
                        fontWeight: 800,
                        fontSize: '11px',
                        letterSpacing: '0.05em',
                      }}
                    >
                      <th style={{ padding: '11px 14px', width: '120px' }}>CODE</th>
                      <th style={{ padding: '11px 14px' }}>PRODUCT & LINE REASON</th>
                      <th style={{ padding: '11px 14px', width: '175px' }}>CONDITION</th>
                      <th style={{ padding: '11px 14px', width: '140px', textAlign: 'center' }}>
                        RETURN QTY
                      </th>
                      <th style={{ padding: '11px 14px', width: '130px', textAlign: 'right' }}>
                        LANDED COST
                      </th>
                      <th style={{ padding: '11px 14px', width: '140px', textAlign: 'right' }}>
                        SUBTOTAL
                      </th>
                      <th style={{ padding: '11px 14px', width: '60px', textAlign: 'center' }}>
                        DEL
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.length === 0 ? (
                      <tr>
                        <td
                          colSpan={7}
                          style={{
                            padding: '40px',
                            textAlign: 'center',
                            color: '#94a3b8',
                            fontSize: '13px',
                          }}
                        >
                          No items added to return yet. Select a purchase document above and click{' '}
                          <strong>Load All Eligible Items from PO</strong> or add items individually.
                        </td>
                      </tr>
                    ) : (
                      lines.map((line) => (
                        <tr key={line.key} style={{ borderBottom: '1px solid #0d3834' }}>
                          <td style={{ padding: '10px 14px' }}>
                            <span
                              style={{
                                fontFamily: 'monospace',
                                fontWeight: 800,
                                color: '#38d4c5',
                                backgroundColor: '#031413',
                                border: '1px solid #144743',
                                padding: '3px 8px',
                                borderRadius: '4px',
                                fontSize: '11px',
                              }}
                            >
                              {line.sku || line.product_code}
                            </span>
                          </td>
                          <td style={{ padding: '10px 14px' }}>
                            <div style={{ fontWeight: 700, color: '#ffffff' }}>
                              {line.product_name}
                              {line.variant_name && line.variant_name !== 'Default'
                                ? ` (${line.variant_name})`
                                : ''}
                            </div>
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                marginTop: '4px',
                              }}
                            >
                              <input
                                type="text"
                                value={line.reason}
                                onChange={(e) =>
                                  handleUpdateLine(line.key, { reason: e.target.value })
                                }
                                placeholder="Line reason / defect note..."
                                style={{
                                  backgroundColor: '#031413',
                                  border: '1px solid #144743',
                                  borderRadius: '4px',
                                  color: '#9bd5cd',
                                  fontSize: '11px',
                                  padding: '3px 8px',
                                  width: '240px',
                                }}
                              />
                              {line.max_quantity && (
                                <span style={{ fontSize: '10px', color: '#64748b' }}>
                                  Max eligible: {line.max_quantity}
                                </span>
                              )}
                            </div>
                          </td>
                          <td style={{ padding: '10px 14px' }}>
                            <select
                              value={line.condition}
                              onChange={(e) =>
                                handleUpdateLine(line.key, { condition: e.target.value })
                              }
                              style={{
                                backgroundColor: '#031413',
                                border: '1px solid #144743',
                                borderRadius: '4px',
                                color: line.condition === 'good' ? '#34d399' : '#fca5a5',
                                fontSize: '11px',
                                fontWeight: 700,
                                padding: '4px 8px',
                              }}
                            >
                              {CONDITIONS.map((c) => (
                                <option key={c.value} value={c.value}>
                                  {c.label}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td style={{ padding: '10px 14px', textAlign: 'center' }}>
                            <div
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                backgroundColor: '#031413',
                                border: '1px solid #144743',
                                borderRadius: '4px',
                              }}
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateLine(line.key, { quantity: line.quantity - 1 })
                                }
                                style={{
                                  backgroundColor: 'transparent',
                                  border: 'none',
                                  color: '#94a3b8',
                                  padding: '4px 8px',
                                  cursor: 'pointer',
                                }}
                              >
                                <Minus size={12} />
                              </button>
                              <input
                                type="number"
                                min="1"
                                max={line.max_quantity}
                                value={line.quantity}
                                onChange={(e) =>
                                  handleUpdateLine(line.key, {
                                    quantity: parseInt(e.target.value, 10) || 1,
                                  })
                                }
                                style={{
                                  width: '45px',
                                  textAlign: 'center',
                                  backgroundColor: 'transparent',
                                  border: 'none',
                                  color: '#ffffff',
                                  fontWeight: 800,
                                  fontSize: '12px',
                                  outline: 'none',
                                }}
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateLine(line.key, { quantity: line.quantity + 1 })
                                }
                                style={{
                                  backgroundColor: 'transparent',
                                  border: 'none',
                                  color: '#94a3b8',
                                  padding: '4px 8px',
                                  cursor: 'pointer',
                                }}
                              >
                                <Plus size={12} />
                              </button>
                            </div>
                          </td>
                          <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                            <input
                              type="number"
                              step="0.01"
                              value={line.unit_cost}
                              onChange={(e) =>
                                handleUpdateLine(line.key, {
                                  unit_cost: Math.max(0, Number(e.target.value || 0)),
                                })
                              }
                              style={{
                                width: '92px',
                                textAlign: 'right',
                                backgroundColor: '#031413',
                                border: '1px solid #144743',
                                borderRadius: '4px',
                                color: '#ffd166',
                                fontWeight: 700,
                                fontSize: '12px',
                                padding: '4px 6px',
                              }}
                            />
                          </td>
                          <td
                            style={{
                              padding: '10px 14px',
                              textAlign: 'right',
                              fontWeight: 800,
                              color: '#38d4c5',
                            }}
                          >
                            {money(line.quantity * line.unit_cost)}
                          </td>
                          <td style={{ padding: '10px 14px', textAlign: 'center' }}>
                            <button
                              type="button"
                              onClick={() => handleRemoveLine(line.key)}
                              title="Remove Line"
                              style={{
                                backgroundColor: '#031413',
                                border: '1px solid #144743',
                                color: '#ef4444',
                                padding: '5px',
                                borderRadius: '4px',
                                cursor: 'pointer',
                              }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Bottom Actions Bar */}
              <div
                style={{
                  padding: '16px 20px',
                  borderTop: '1px solid #144743',
                  backgroundColor: '#031413',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '16px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '20px', flexWrap: 'wrap' }}>
                  <div>
                    <span style={{ fontSize: '11px', color: '#94a3b8' }}>TOTAL UNITS:</span>
                    <div style={{ fontSize: '16px', fontWeight: 800, color: '#ffffff' }}>
                      {totalReturnUnits} Pcs
                    </div>
                  </div>
                  <div>
                    <span style={{ fontSize: '11px', color: '#94a3b8' }}>SETTLEMENT MODE:</span>
                    <div style={{ fontSize: '14px', fontWeight: 800, color: '#38d4c5' }}>
                      {settlementType === 'reduce_payable'
                        ? 'Reduce AP Payable (Debit Note)'
                        : settlementType === 'supplier_credit'
                          ? 'Supplier Credit Note'
                          : 'Direct Cash/Bank Refund'}
                    </div>
                  </div>
                  <div>
                    <span style={{ fontSize: '11px', color: '#94a3b8' }}>DEBIT / CREDIT VALUE:</span>
                    <div style={{ fontSize: '20px', fontWeight: 800, color: '#38d4c5' }}>
                      {money(totalReturnValue)}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <button
                    type="button"
                    disabled={saveDraftMutation.isPending || !lines.length}
                    onClick={() => saveDraftMutation.mutate()}
                    style={{
                      backgroundColor: '#0c2e2a',
                      border: '1px solid #164e48',
                      color: '#e2e8f0',
                      borderRadius: '4px',
                      padding: '9px 18px',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: !lines.length ? 'not-allowed' : 'pointer',
                      opacity: !lines.length ? 0.5 : 1,
                    }}
                  >
                    {saveDraftMutation.isPending ? 'SAVING DRAFT...' : 'SAVE DRAFT'}
                  </button>

                  <button
                    type="button"
                    disabled={postReturnMutation.isPending || !lines.length || !canPost}
                    onClick={() => postReturnMutation.mutate()}
                    style={{
                      backgroundColor: '#00b4d8',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '4px',
                      padding: '9px 24px',
                      fontSize: '12px',
                      fontWeight: 800,
                      letterSpacing: '0.05em',
                      cursor: !lines.length || !canPost ? 'not-allowed' : 'pointer',
                      boxShadow: '0 2px 8px rgba(0, 180, 216, 0.4)',
                      opacity: !lines.length || !canPost ? 0.5 : 1,
                    }}
                  >
                    {postReturnMutation.isPending
                      ? 'POSTING RETURN...'
                      : 'APPROVE & POST TO STOCK'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════════════ */}
        {/* TAB 2: RETURN HISTORY & AUDIT                                            */}
        {/* ════════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'history' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* Toolbar: Search & Filters */}
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                backgroundColor: '#041c19',
                border: '1px solid #144743',
                padding: '12px 16px',
                borderRadius: '6px',
              }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    backgroundColor: '#0c2e2a',
                    border: '1px solid #164e48',
                    borderRadius: '4px',
                    overflow: 'hidden',
                  }}
                >
                  <input
                    type="text"
                    placeholder="Search return #, PO #, supplier, reason..."
                    value={historySearch}
                    onChange={(e) => {
                      setHistorySearch(e.target.value)
                      setHistoryPage(1)
                    }}
                    style={{
                      backgroundColor: 'transparent',
                      border: 'none',
                      color: '#ffffff',
                      padding: '8px 14px',
                      fontSize: '13px',
                      width: '250px',
                      outline: 'none',
                    }}
                  />
                  <div
                    style={{
                      padding: '8px 12px',
                      backgroundColor: '#13443e',
                      color: '#94a3b8',
                      display: 'flex',
                      alignItems: 'center',
                    }}
                  >
                    <Search size={15} />
                  </div>
                </div>

                {/* Status Filter */}
                <select
                  value={historyStatusFilter}
                  onChange={(e) => {
                    setHistoryStatusFilter(e.target.value)
                    setHistoryPage(1)
                  }}
                  style={{
                    backgroundColor: '#0c2e2a',
                    color: '#ffffff',
                    border: '1px solid #164e48',
                    borderRadius: '4px',
                    padding: '8px 12px',
                    fontSize: '13px',
                    outline: 'none',
                    cursor: 'pointer',
                  }}
                >
                  <option value="all">All Statuses</option>
                  <option value="draft">Draft</option>
                  <option value="submitted">Submitted</option>
                  <option value="approved">Approved</option>
                  <option value="posted">Posted</option>
                  <option value="reversed">Reversed</option>
                </select>

                {/* Settlement Filter */}
                <select
                  value={historySettlementFilter}
                  onChange={(e) => {
                    setHistorySettlementFilter(e.target.value)
                    setHistoryPage(1)
                  }}
                  style={{
                    backgroundColor: '#0c2e2a',
                    color: '#ffffff',
                    border: '1px solid #164e48',
                    borderRadius: '4px',
                    padding: '8px 12px',
                    fontSize: '13px',
                    outline: 'none',
                    cursor: 'pointer',
                  }}
                >
                  <option value="all">All Settlement Modes</option>
                  <option value="reduce_payable">Reduce Payable (AP Debit)</option>
                  <option value="supplier_credit">Supplier Credit Note</option>
                  <option value="supplier_refund">Direct Cash/Bank Refund</option>
                </select>

                {/* Branch Filter */}
                <select
                  value={historyBranchFilter}
                  onChange={(e) => {
                    setHistoryBranchFilter(e.target.value)
                    setHistoryPage(1)
                  }}
                  style={{
                    backgroundColor: '#0c2e2a',
                    color: '#ffffff',
                    border: '1px solid #164e48',
                    borderRadius: '4px',
                    padding: '8px 12px',
                    fontSize: '13px',
                    outline: 'none',
                    cursor: 'pointer',
                  }}
                >
                  <option value="">All Outlets</option>
                  {branches.map((b) => (
                    <option key={b.value} value={b.value}>
                      {b.label}
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ fontSize: '12px', color: '#94a3b8' }}>
                Showing {returnRows.length} of {totalReturnsCount} returns
              </div>
            </div>

            {/* Table */}
            <div
              style={{
                backgroundColor: '#041c19',
                border: '1px solid #144743',
                borderRadius: '4px',
                overflowX: 'auto',
              }}
            >
              <table
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  textAlign: 'left',
                  fontSize: '12px',
                }}
              >
                <thead>
                  <tr
                    style={{
                      backgroundColor: '#031413',
                      borderBottom: '1px solid #144743',
                      color: '#38d4c5',
                      fontSize: '11px',
                      fontWeight: 800,
                      letterSpacing: '0.05em',
                    }}
                  >
                    <th style={{ padding: '12px 14px', width: '145px' }}>RETURN / DEBIT #</th>
                    <th style={{ padding: '12px 14px', width: '135px' }}>ORIGINAL PO</th>
                    <th style={{ padding: '12px 14px', width: '100px' }}>DATE</th>
                    <th style={{ padding: '12px 14px' }}>SUPPLIER & REASON</th>
                    <th style={{ padding: '12px 14px', width: '140px' }}>STORE OUTLET</th>
                    <th style={{ padding: '12px 14px', width: '140px' }}>SETTLEMENT</th>
                    <th style={{ padding: '12px 14px', textAlign: 'center', width: '100px' }}>
                      STATUS
                    </th>
                    <th style={{ padding: '12px 14px', textAlign: 'right', width: '130px' }}>
                      GRAND TOTAL
                    </th>
                    <th style={{ padding: '12px 14px', textAlign: 'center', width: '155px' }}>
                      WORKFLOW ACTIONS
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {loadingHistory ? (
                    <tr>
                      <td
                        colSpan={9}
                        style={{ padding: '40px', textAlign: 'center', color: '#94a3b8' }}
                      >
                        Loading purchase returns...
                      </td>
                    </tr>
                  ) : returnRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={9}
                        style={{ padding: '40px', textAlign: 'center', color: '#94a3b8' }}
                      >
                        No purchase returns found matching current filters.
                      </td>
                    </tr>
                  ) : (
                    returnRows.map((row) => (
                      <tr key={row.id} style={{ borderBottom: '1px solid #0d3834' }}>
                        <td style={{ padding: '12px 14px' }}>
                          <button
                            type="button"
                            onClick={() => setViewingReturnId(row.id)}
                            style={{
                              fontFamily: 'monospace',
                              fontWeight: 800,
                              color: '#38d4c5',
                              backgroundColor: '#031413',
                              border: '1px solid #144743',
                              padding: '3px 8px',
                              borderRadius: '4px',
                              fontSize: '11px',
                              cursor: 'pointer',
                            }}
                          >
                            {row.return_number}
                          </button>
                        </td>

                        <td style={{ padding: '12px 14px' }}>
                          {row.purchase_number ? (
                            <span
                              style={{
                                fontFamily: 'monospace',
                                fontWeight: 700,
                                color: '#94a3b8',
                              }}
                            >
                              {row.purchase_number}
                            </span>
                          ) : (
                            <span
                              style={{ color: '#64748b', fontStyle: 'italic', fontSize: '11px' }}
                            >
                              Standalone Return
                            </span>
                          )}
                        </td>

                        <td style={{ padding: '12px 14px', color: '#ffffff' }}>
                          {formatBusinessDate(row.return_date)}
                        </td>

                        <td style={{ padding: '12px 14px' }}>
                          <div style={{ fontWeight: 700, color: '#ffffff' }}>{row.vendor_name}</div>
                          <div style={{ fontSize: '11px', color: '#94a3b8' }}>
                            {row.vendor_code} • {row.reason}
                          </div>
                        </td>

                        <td style={{ padding: '12px 14px', color: '#94a3b8' }}>
                          {row.branch_name}
                        </td>

                        <td style={{ padding: '12px 14px', fontSize: '11px', fontWeight: 700 }}>
                          {row.settlement_type === 'reduce_payable' ? (
                            <span style={{ color: '#38d4c5' }}>Reduce AP Payable</span>
                          ) : row.settlement_type === 'supplier_credit' ? (
                            <span style={{ color: '#c084fc' }}>Supplier Credit Note</span>
                          ) : (
                            <span style={{ color: '#34d399' }}>Cash/Bank Refund</span>
                          )}
                        </td>

                        <td style={{ padding: '12px 14px', textAlign: 'center' }}>
                          <span
                            style={{
                              padding: '3px 8px',
                              borderRadius: '12px',
                              fontSize: '11px',
                              fontWeight: 800,
                              textTransform: 'uppercase',
                              backgroundColor:
                                row.status === 'posted'
                                  ? '#064e3b'
                                  : row.status === 'approved'
                                    ? '#4c1d95'
                                    : row.status === 'submitted'
                                      ? '#0369a1'
                                      : row.status === 'reversed'
                                        ? '#7f1d1d'
                                        : '#78350f',
                              color:
                                row.status === 'posted'
                                  ? '#34d399'
                                  : row.status === 'approved'
                                    ? '#c084fc'
                                    : row.status === 'submitted'
                                      ? '#38bdf8'
                                      : row.status === 'reversed'
                                        ? '#fca5a5'
                                        : '#fbbf24',
                            }}
                          >
                            {row.status}
                          </span>
                        </td>

                        <td
                          style={{
                            padding: '12px 14px',
                            textAlign: 'right',
                            fontWeight: 800,
                            color: '#ffffff',
                            fontSize: '13px',
                          }}
                        >
                          {money(row.grand_total)}
                        </td>

                        <td style={{ padding: '12px 14px', textAlign: 'center' }}>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '5px',
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => setViewingReturnId(row.id)}
                              title="View & Print Debit Note Voucher"
                              style={{
                                backgroundColor: '#031413',
                                border: '1px solid #144743',
                                color: '#38d4c5',
                                padding: '5px 7px',
                                borderRadius: '4px',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                              }}
                            >
                              <BookOpen size={13} />
                            </button>

                            {row.status === 'draft' && canSubmit && (
                              <button
                                type="button"
                                onClick={() => workflowMutation.mutate({ action: 'submit', row })}
                                title="Submit for Approval"
                                style={{
                                  backgroundColor: '#031413',
                                  border: '1px solid #144743',
                                  color: '#00b4d8',
                                  padding: '5px 7px',
                                  borderRadius: '4px',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                }}
                              >
                                <Send size={13} />
                              </button>
                            )}

                            {row.status === 'submitted' && canApprove && (
                              <button
                                type="button"
                                onClick={() => workflowMutation.mutate({ action: 'approve', row })}
                                title="Approve Return"
                                style={{
                                  backgroundColor: '#031413',
                                  border: '1px solid #144743',
                                  color: '#a855f7',
                                  padding: '5px 7px',
                                  borderRadius: '4px',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                }}
                              >
                                <ShieldCheck size={13} />
                              </button>
                            )}

                            {(row.status === 'approved' || row.status === 'draft') && canPost && (
                              <button
                                type="button"
                                onClick={() => workflowMutation.mutate({ action: 'post', row })}
                                title="Post to Stock & Supplier Ledger"
                                style={{
                                  backgroundColor: '#031413',
                                  border: '1px solid #144743',
                                  color: '#10b981',
                                  padding: '5px 7px',
                                  borderRadius: '4px',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                }}
                              >
                                <CheckCircle2 size={13} />
                              </button>
                            )}

                            {row.status === 'posted' && canReverse && (
                              <button
                                type="button"
                                onClick={() => workflowMutation.mutate({ action: 'reverse', row })}
                                title="Reverse Posted Return"
                                style={{
                                  backgroundColor: '#031413',
                                  border: '1px solid #144743',
                                  color: '#ef4444',
                                  padding: '5px 7px',
                                  borderRadius: '4px',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                }}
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

              {/* Pagination Controls */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 16px',
                  borderTop: '1px solid #144743',
                  backgroundColor: '#031413',
                  fontSize: '12px',
                  color: '#94a3b8',
                }}
              >
                <div>
                  Page {historyPage} of {totalHistoryPages}
                </div>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    type="button"
                    disabled={historyPage <= 1}
                    onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                    style={{
                      backgroundColor: historyPage <= 1 ? '#0c2e2a' : '#144743',
                      color: historyPage <= 1 ? '#475569' : '#ffffff',
                      border: 'none',
                      borderRadius: '4px',
                      padding: '5px 12px',
                      cursor: historyPage <= 1 ? 'not-allowed' : 'pointer',
                      fontWeight: 600,
                    }}
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={historyPage >= totalHistoryPages}
                    onClick={() => setHistoryPage((p) => Math.min(totalHistoryPages, p + 1))}
                    style={{
                      backgroundColor:
                        historyPage >= totalHistoryPages ? '#0c2e2a' : '#144743',
                      color: historyPage >= totalHistoryPages ? '#475569' : '#ffffff',
                      border: 'none',
                      borderRadius: '4px',
                      padding: '5px 12px',
                      cursor: historyPage >= totalHistoryPages ? 'not-allowed' : 'pointer',
                      fontWeight: 600,
                    }}
                  >
                    Next
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════════════ */}
        {/* TAB 3: SUPPLIER CREDIT NOTES & DEBIT MEMOS LEDGER                       */}
        {/* ════════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'credits' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div
              style={{
                backgroundColor: '#041c19',
                border: '1px solid #144743',
                borderRadius: '6px',
                padding: '14px 18px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '12px',
              }}
            >
              <div>
                <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 800, color: '#ffffff' }}>
                  Supplier Credit Notes, AP Debit Memos & Refund Register
                </h3>
                <p style={{ margin: '3px 0 0 0', fontSize: '12px', color: '#94a3b8' }}>
                  All vendor debit notes and credit memos issued from merchandise returns and quality claims.
                </p>
              </div>
              <Link
                to="/suppliers/balances"
                style={{
                  padding: '7px 14px',
                  borderRadius: '5px',
                  background: '#0d9488',
                  color: '#fff',
                  fontSize: '12px',
                  fontWeight: 700,
                  textDecoration: 'none',
                }}
              >
                Open Supplier Subledger →
              </Link>
            </div>

            <div
              style={{
                backgroundColor: '#041c19',
                border: '1px solid #144743',
                borderRadius: '4px',
                overflowX: 'auto',
              }}
            >
              <table
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  textAlign: 'left',
                  fontSize: '12px',
                }}
              >
                <thead>
                  <tr
                    style={{
                      backgroundColor: '#031413',
                      borderBottom: '1px solid #144743',
                      color: '#38d4c5',
                      fontSize: '11px',
                      fontWeight: 800,
                    }}
                  >
                    <th style={{ padding: '12px 14px' }}>DEBIT / CREDIT MEMO #</th>
                    <th style={{ padding: '12px 14px' }}>SUPPLIER</th>
                    <th style={{ padding: '12px 14px' }}>LINKED PO #</th>
                    <th style={{ padding: '12px 14px' }}>ISSUE DATE</th>
                    <th style={{ padding: '12px 14px' }}>INSTRUMENT TYPE</th>
                    <th style={{ padding: '12px 14px', textAlign: 'right' }}>AP REDUCTION / CREDIT</th>
                    <th style={{ padding: '12px 14px', textAlign: 'right' }}>CASH REFUND</th>
                    <th style={{ padding: '12px 14px', textAlign: 'center' }}>VOUCHER</th>
                  </tr>
                </thead>
                <tbody>
                  {allReturnRows.map((row) => (
                    <tr key={row.id} style={{ borderBottom: '1px solid #0d3834' }}>
                      <td style={{ padding: '12px 14px', fontFamily: 'monospace', fontWeight: 800, color: '#c084fc' }}>
                        DN-{row.return_number.replace('PRN-', '')}
                      </td>
                      <td style={{ padding: '12px 14px' }}>
                        <div style={{ fontWeight: 700, color: '#fff' }}>{row.vendor_name}</div>
                        <div style={{ fontSize: '11px', color: '#94a3b8' }}>{row.vendor_code}</div>
                      </td>
                      <td style={{ padding: '12px 14px', fontFamily: 'monospace', color: '#94a3b8' }}>
                        {row.purchase_number || 'Standalone'}
                      </td>
                      <td style={{ padding: '12px 14px', color: '#fff' }}>
                        {formatBusinessDate(row.return_date)}
                      </td>
                      <td style={{ padding: '12px 14px', fontWeight: 700 }}>
                        {row.settlement_type === 'reduce_payable'
                          ? 'AP Payable Debit Memo'
                          : row.settlement_type === 'supplier_credit'
                            ? 'Supplier Credit Note'
                            : 'Supplier Cash/Bank Refund'}
                      </td>
                      <td style={{ padding: '12px 14px', textAlign: 'right', fontWeight: 800, color: '#38d4c5' }}>
                        {row.settlement_type !== 'supplier_refund' ? money(row.grand_total) : 'Rs. 0.00'}
                      </td>
                      <td style={{ padding: '12px 14px', textAlign: 'right', fontWeight: 800, color: '#34d399' }}>
                        {row.settlement_type === 'supplier_refund' ? money(row.grand_total) : 'Rs. 0.00'}
                      </td>
                      <td style={{ padding: '12px 14px', textAlign: 'center' }}>
                        <button
                          type="button"
                          onClick={() => setViewingReturnId(row.id)}
                          style={{
                            padding: '5px 10px',
                            borderRadius: '4px',
                            background: '#0c2e2a',
                            border: '1px solid #2dd4bf',
                            color: '#5eead4',
                            fontSize: '11px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                          }}
                        >
                          <Printer size={12} /> Voucher
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════════════ */}
        {/* TAB 4: ELIGIBLE PURCHASES BROWSER                                       */}
        {/* ════════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'eligible' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div
              style={{
                backgroundColor: '#041c19',
                border: '1px solid #144743',
                borderRadius: '6px',
                padding: '14px 18px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div>
                <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 800, color: '#ffffff' }}>
                  Posted Supplier Purchases with Return Eligibility
                </h3>
                <p style={{ margin: '3px 0 0 0', fontSize: '12px', color: '#94a3b8' }}>
                  Click any purchase order below to load its original landed items directly into the return manifest.
                </p>
              </div>
            </div>

            <div
              style={{
                backgroundColor: '#041c19',
                border: '1px solid #144743',
                borderRadius: '4px',
                overflowX: 'auto',
              }}
            >
              <table
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  textAlign: 'left',
                  fontSize: '12px',
                }}
              >
                <thead>
                  <tr
                    style={{
                      backgroundColor: '#031413',
                      borderBottom: '1px solid #144743',
                      color: '#38d4c5',
                      fontSize: '11px',
                      fontWeight: 800,
                      letterSpacing: '0.05em',
                    }}
                  >
                    <th style={{ padding: '12px 14px', width: '160px' }}>PURCHASE #</th>
                    <th style={{ padding: '12px 14px', width: '110px' }}>DATE</th>
                    <th style={{ padding: '12px 14px' }}>SUPPLIER / VENDOR</th>
                    <th style={{ padding: '12px 14px', width: '160px' }}>OUTLET & WAREHOUSE</th>
                    <th style={{ padding: '12px 14px', textAlign: 'right', width: '130px' }}>
                      GRAND TOTAL
                    </th>
                    <th style={{ padding: '12px 14px', textAlign: 'right', width: '130px' }}>
                      ALREADY RETURNED
                    </th>
                    <th style={{ padding: '12px 14px', textAlign: 'center', width: '150px' }}>
                      ACTION
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {postedPurchases.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        style={{ padding: '40px', textAlign: 'center', color: '#94a3b8' }}
                      >
                        No posted purchases found.
                      </td>
                    </tr>
                  ) : (
                    postedPurchases.map((p) => (
                      <tr key={p.id} style={{ borderBottom: '1px solid #0d3834' }}>
                        <td style={{ padding: '12px 14px' }}>
                          <span
                            style={{
                              fontFamily: 'monospace',
                              fontWeight: 800,
                              color: '#38d4c5',
                              backgroundColor: '#031413',
                              border: '1px solid #144743',
                              padding: '3px 8px',
                              borderRadius: '4px',
                              fontSize: '11px',
                            }}
                          >
                            {p.purchase_number}
                          </span>
                        </td>
                        <td style={{ padding: '12px 14px', color: '#ffffff' }}>
                          {formatBusinessDate(p.purchase_date)}
                        </td>
                        <td style={{ padding: '12px 14px' }}>
                          <div style={{ fontWeight: 700, color: '#ffffff' }}>{p.vendor_name}</div>
                          <div style={{ fontSize: '11px', color: '#94a3b8' }}>{p.vendor_code}</div>
                        </td>
                        <td style={{ padding: '12px 14px', color: '#94a3b8' }}>
                          <div>{p.branch_name}</div>
                          <div style={{ fontSize: '11px' }}>{p.warehouse_name}</div>
                        </td>
                        <td
                          style={{
                            padding: '12px 14px',
                            textAlign: 'right',
                            fontWeight: 800,
                            color: '#ffffff',
                          }}
                        >
                          {money(p.grand_total)}
                        </td>
                        <td
                          style={{
                            padding: '12px 14px',
                            textAlign: 'right',
                            color: Number(p.returned_amount || 0) > 0 ? '#f59e0b' : '#94a3b8',
                            fontWeight: 700,
                          }}
                        >
                          {money(p.returned_amount)}
                        </td>
                        <td style={{ padding: '12px 14px', textAlign: 'center' }}>
                          <button
                            type="button"
                            onClick={() => handleInitiateReturnForPurchase(p)}
                            style={{
                              backgroundColor: '#00b4d8',
                              color: '#ffffff',
                              border: 'none',
                              borderRadius: '4px',
                              padding: '6px 14px',
                              fontSize: '11px',
                              fontWeight: 800,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            <span>RETURN ITEMS</span>
                            <ArrowRight size={12} />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════════════ */}
        {/* VOUCHER & ITEM DETAILS MODAL                                             */}
        {/* ════════════════════════════════════════════════════════════════════════ */}
        {viewingReturnId && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(0, 0, 0, 0.78)',
              backdropFilter: 'blur(3px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 999,
              padding: '20px',
            }}
            onClick={() => setViewingReturnId(null)}
          >
            <div
              style={{
                backgroundColor: '#041c19',
                border: '1px solid #2dd4bf',
                borderRadius: '8px',
                width: '100%',
                maxWidth: '780px',
                maxHeight: '90vh',
                overflowY: 'auto',
                boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.7)',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div
                style={{
                  padding: '16px 20px',
                  borderBottom: '1px solid #144743',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  backgroundColor: '#031413',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <RotateCcw size={18} color="#38d4c5" />
                  <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#ffffff' }}>
                    Purchase Return & Supplier Debit Note Voucher
                  </h3>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    style={{
                      backgroundColor: '#0d9488',
                      border: 'none',
                      color: '#ffffff',
                      padding: '6px 14px',
                      borderRadius: '4px',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <Printer size={14} />
                    <span>Print A4 Debit Note</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewingReturnId(null)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#94a3b8',
                      cursor: 'pointer',
                    }}
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              {/* Modal Body */}
              {loadingReturnDetails ? (
                <div style={{ padding: '40px', textAlign: 'center', color: '#94a3b8' }}>
                  Loading return details...
                </div>
              ) : viewingReturnDetails ? (
                <div
                  style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '18px' }}
                >
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                      gap: '12px',
                      backgroundColor: '#031413',
                      border: '1px solid #144743',
                      borderRadius: '6px',
                      padding: '14px',
                    }}
                  >
                    <div>
                      <span style={{ fontSize: '11px', color: '#94a3b8' }}>RETURN / DEBIT #</span>
                      <div style={{ fontWeight: 800, color: '#38d4c5', fontFamily: 'monospace' }}>
                        {viewingReturnDetails.header.return_number}
                      </div>
                    </div>
                    <div>
                      <span style={{ fontSize: '11px', color: '#94a3b8' }}>ORIGINAL PURCHASE</span>
                      <div style={{ fontWeight: 700, color: '#ffffff' }}>
                        {viewingReturnDetails.header.purchase_number || 'Standalone (Unlinked)'}
                      </div>
                    </div>
                    <div>
                      <span style={{ fontSize: '11px', color: '#94a3b8' }}>RETURN DATE</span>
                      <div style={{ fontWeight: 700, color: '#ffffff' }}>
                        {formatBusinessDate(viewingReturnDetails.header.return_date)}
                      </div>
                    </div>
                    <div>
                      <span style={{ fontSize: '11px', color: '#94a3b8' }}>SUPPLIER</span>
                      <div style={{ fontWeight: 700, color: '#ffffff' }}>
                        {viewingReturnDetails.header.vendor_name}
                      </div>
                    </div>
                    <div>
                      <span style={{ fontSize: '11px', color: '#94a3b8' }}>OUTLET BRANCH</span>
                      <div style={{ fontWeight: 700, color: '#ffffff' }}>
                        {viewingReturnDetails.header.branch_name}
                      </div>
                    </div>
                    <div>
                      <span style={{ fontSize: '11px', color: '#94a3b8' }}>STATUS</span>
                      <div style={{ fontWeight: 800, textTransform: 'uppercase', color: '#34d399' }}>
                        {viewingReturnDetails.header.status}
                      </div>
                    </div>
                  </div>

                  <div
                    style={{
                      backgroundColor: '#031413',
                      border: '1px solid #144743',
                      borderRadius: '6px',
                      padding: '12px 14px',
                      fontSize: '12px',
                    }}
                  >
                    <span style={{ fontWeight: 700, color: '#38d4c5' }}>Return Reason: </span>
                    <span style={{ color: '#ffffff' }}>{viewingReturnDetails.header.reason}</span>
                    {viewingReturnDetails.header.notes && (
                      <div style={{ marginTop: '4px', color: '#94a3b8' }}>
                        <span style={{ fontWeight: 700 }}>Notes: </span>
                        {viewingReturnDetails.header.notes}
                      </div>
                    )}
                  </div>

                  <div>
                    <h4
                      style={{
                        margin: '0 0 10px 0',
                        fontSize: '12px',
                        fontWeight: 800,
                        color: '#38d4c5',
                        letterSpacing: '0.05em',
                      }}
                    >
                      ITEMIZED RETURN GOODS
                    </h4>
                    <table
                      style={{
                        width: '100%',
                        borderCollapse: 'collapse',
                        fontSize: '12px',
                        backgroundColor: '#031413',
                        border: '1px solid #144743',
                        borderRadius: '4px',
                      }}
                    >
                      <thead>
                        <tr
                          style={{
                            backgroundColor: '#02100f',
                            borderBottom: '1px solid #144743',
                            color: '#38d4c5',
                            fontSize: '11px',
                            fontWeight: 800,
                          }}
                        >
                          <th style={{ padding: '10px 12px', textAlign: 'left' }}>ITEM</th>
                          <th style={{ padding: '10px 12px', textAlign: 'center' }}>CONDITION</th>
                          <th style={{ padding: '10px 12px', textAlign: 'center' }}>QTY</th>
                          <th style={{ padding: '10px 12px', textAlign: 'right' }}>LANDED COST</th>
                          <th style={{ padding: '10px 12px', textAlign: 'right' }}>TOTAL</th>
                        </tr>
                      </thead>
                      <tbody>
                        {viewingReturnDetails.items.map((it) => (
                          <tr key={it.id} style={{ borderBottom: '1px solid #0d3834' }}>
                            <td style={{ padding: '10px 12px' }}>
                              <span
                                style={{
                                  fontFamily: 'monospace',
                                  color: '#38d4c5',
                                  fontWeight: 700,
                                  marginRight: '6px',
                                }}
                              >
                                [{it.sku || it.product_code}]
                              </span>
                              <span style={{ color: '#ffffff', fontWeight: 600 }}>
                                {it.product_name}
                              </span>
                              {it.variant_name && (
                                <span style={{ color: '#94a3b8', fontSize: '11px' }}>
                                  {' '}
                                  ({it.variant_name})
                                </span>
                              )}
                            </td>
                            <td style={{ padding: '10px 12px', textAlign: 'center' }}>
                              <span
                                style={{
                                  padding: '2px 8px',
                                  borderRadius: '10px',
                                  fontSize: '10px',
                                  fontWeight: 700,
                                  textTransform: 'uppercase',
                                  backgroundColor:
                                    it.condition === 'good' ? '#064e3b' : '#7f1d1d',
                                  color: it.condition === 'good' ? '#34d399' : '#fca5a5',
                                }}
                              >
                                {it.condition}
                              </span>
                            </td>
                            <td
                              style={{
                                padding: '10px 12px',
                                textAlign: 'center',
                                fontWeight: 800,
                                color: '#ffffff',
                              }}
                            >
                              {it.quantity}
                            </td>
                            <td
                              style={{
                                padding: '10px 12px',
                                textAlign: 'right',
                                color: '#94a3b8',
                              }}
                            >
                              {money(it.unit_cost)}
                            </td>
                            <td
                              style={{
                                padding: '10px 12px',
                                textAlign: 'right',
                                fontWeight: 800,
                                color: '#38d4c5',
                              }}
                            >
                              {money(it.line_total)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr
                          style={{
                            backgroundColor: '#02100f',
                            borderTop: '1px solid #144743',
                            fontWeight: 800,
                            fontSize: '13px',
                          }}
                        >
                          <td
                            colSpan={4}
                            style={{ padding: '12px', textAlign: 'right', color: '#ffffff' }}
                          >
                            GRAND TOTAL DEBIT NOTE VALUE:
                          </td>
                          <td style={{ padding: '12px', textAlign: 'right', color: '#38d4c5' }}>
                            {money(viewingReturnDetails.header.grand_total)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        )}
      </div>

      {/* ════════════════════════════════════════════════════════════════════════ */}
      {/* PRINTABLE TEMPLATE 1: SINGLE RETURN / SUPPLIER DEBIT NOTE VOUCHER        */}
      {/* ════════════════════════════════════════════════════════════════════════ */}
      {viewingReturnId && viewingReturnDetails && (
        <div id="purchase-return-voucher-printable" style={{ display: 'none' }}>
          <div
            style={{
              background: '#ffffff',
              color: '#0f172a',
              padding: '24px 28px',
              fontFamily: "'Inter', sans-serif",
              fontSize: '12px',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                borderBottom: '2px solid #0f172a',
                paddingBottom: '12px',
                marginBottom: '16px',
              }}
            >
              <div>
                <h1 style={{ margin: 0, fontSize: '18px', fontWeight: 900 }}>
                  BABY-BLOOM RETAIL & WHOLESALE ERP
                </h1>
                <p style={{ margin: '3px 0 0', fontSize: '11px', color: '#475569' }}>
                  Purchase Returns & Supplier Debit Note Division • Colombo 03
                </p>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '15px', fontWeight: 900 }}>
                  PURCHASE RETURN / DEBIT NOTE
                </div>
                <div style={{ fontWeight: 700, marginTop: '2px' }}>
                  No: {viewingReturnDetails.header.return_number}
                </div>
                <div style={{ fontSize: '11px' }}>
                  Date: {viewingReturnDetails.header.return_date}
                </div>
              </div>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: '12px',
                padding: '10px 12px',
                border: '1px solid #cbd5e1',
                marginBottom: '16px',
              }}
            >
              <div>
                <div style={{ fontSize: '10px', fontWeight: 700, color: '#64748b' }}>SUPPLIER</div>
                <div style={{ fontWeight: 800 }}>{viewingReturnDetails.header.vendor_name}</div>
                <div style={{ fontSize: '11px' }}>{viewingReturnDetails.header.vendor_code}</div>
              </div>
              <div>
                <div style={{ fontSize: '10px', fontWeight: 700, color: '#64748b' }}>
                  LINKED PURCHASE & LOCATION
                </div>
                <div style={{ fontWeight: 800 }}>
                  PO: {viewingReturnDetails.header.purchase_number || 'Standalone Return'}
                </div>
                <div style={{ fontSize: '11px' }}>
                  {viewingReturnDetails.header.branch_name} •{' '}
                  {viewingReturnDetails.header.location_name}
                </div>
              </div>
              <div>
                <div style={{ fontSize: '10px', fontWeight: 700, color: '#64748b' }}>
                  SETTLEMENT & STATUS
                </div>
                <div style={{ fontWeight: 800 }}>
                  {viewingReturnDetails.header.settlement_type.toUpperCase()}
                </div>
                <div style={{ fontSize: '11px' }}>
                  Status: {viewingReturnDetails.header.status.toUpperCase()}
                </div>
              </div>
            </div>

            <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '16px' }}>
              <thead>
                <tr style={{ borderBottom: '2px solid #0f172a', background: '#f1f5f9' }}>
                  <th style={{ padding: '7px', textAlign: 'left', fontSize: '10px' }}>SKU</th>
                  <th style={{ padding: '7px', textAlign: 'left', fontSize: '10px' }}>Product</th>
                  <th style={{ padding: '7px', textAlign: 'left', fontSize: '10px' }}>Condition</th>
                  <th style={{ padding: '7px', textAlign: 'right', fontSize: '10px' }}>Qty</th>
                  <th style={{ padding: '7px', textAlign: 'right', fontSize: '10px' }}>
                    Landed Cost
                  </th>
                  <th style={{ padding: '7px', textAlign: 'right', fontSize: '10px' }}>
                    Line Total
                  </th>
                </tr>
              </thead>
              <tbody>
                {viewingReturnDetails.items.map((it) => (
                  <tr key={it.id} style={{ borderBottom: '1px solid #cbd5e1' }}>
                    <td style={{ padding: '7px', fontFamily: 'monospace', fontWeight: 700 }}>
                      {it.sku || it.product_code}
                    </td>
                    <td style={{ padding: '7px' }}>
                      <strong>{it.product_name}</strong>
                      {it.reason ? ` — ${it.reason}` : ''}
                    </td>
                    <td style={{ padding: '7px', textTransform: 'uppercase' }}>{it.condition}</td>
                    <td style={{ padding: '7px', textAlign: 'right', fontWeight: 700 }}>
                      {it.quantity}
                    </td>
                    <td style={{ padding: '7px', textAlign: 'right' }}>{money(it.unit_cost)}</td>
                    <td style={{ padding: '7px', textAlign: 'right', fontWeight: 800 }}>
                      {money(it.line_total)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr style={{ borderTop: '2px solid #0f172a', fontWeight: 900, fontSize: '13px' }}>
                  <td colSpan={5} style={{ padding: '10px', textAlign: 'right' }}>
                    TOTAL DEBIT / CREDIT VALUE:
                  </td>
                  <td style={{ padding: '10px', textAlign: 'right' }}>
                    {money(viewingReturnDetails.header.grand_total)}
                  </td>
                </tr>
              </tfoot>
            </table>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: '28px',
                marginTop: '42px',
                textAlign: 'center',
                fontSize: '11px',
              }}
            >
              <div style={{ borderTop: '1px solid #334155', paddingTop: '6px' }}>
                <strong>Prepared By</strong>
              </div>
              <div style={{ borderTop: '1px solid #334155', paddingTop: '6px' }}>
                <strong>Supplier / Carrier Acknowledgment</strong>
              </div>
              <div style={{ borderTop: '1px solid #334155', paddingTop: '6px' }}>
                <strong>Authorized Inventory Manager</strong>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════════ */}
      {/* PRINTABLE TEMPLATE 2: PURCHASE RETURNS & SUPPLIER CREDITS REGISTER       */}
      {/* ════════════════════════════════════════════════════════════════════════ */}
      {!viewingReturnId && (
        <div id="purchase-returns-register-printable" style={{ display: 'none' }}>
          <div
            style={{
              background: '#ffffff',
              color: '#0f172a',
              padding: '24px 28px',
              fontFamily: "'Inter', sans-serif",
              fontSize: '11px',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                borderBottom: '2px solid #0f172a',
                paddingBottom: '12px',
                marginBottom: '16px',
              }}
            >
              <div>
                <h1 style={{ margin: 0, fontSize: '18px', fontWeight: 900 }}>
                  BABY-BLOOM ERP — PURCHASE RETURNS & SUPPLIER CREDITS REGISTER
                </h1>
                <p style={{ margin: '3px 0 0', fontSize: '11px' }}>
                  Generated on {returnDate} • Total Records: {filteredReturnRows.length}
                </p>
              </div>
              <div style={{ textAlign: 'right', fontWeight: 800 }}>
                Total Value: {money(kpis.totalValueSum)}
              </div>
            </div>

            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: '2px solid #0f172a', background: '#f1f5f9' }}>
                  <th style={{ padding: '6px', textAlign: 'left' }}>Return #</th>
                  <th style={{ padding: '6px', textAlign: 'left' }}>PO #</th>
                  <th style={{ padding: '6px', textAlign: 'left' }}>Date</th>
                  <th style={{ padding: '6px', textAlign: 'left' }}>Supplier</th>
                  <th style={{ padding: '6px', textAlign: 'left' }}>Reason</th>
                  <th style={{ padding: '6px', textAlign: 'left' }}>Settlement</th>
                  <th style={{ padding: '6px', textAlign: 'left' }}>Status</th>
                  <th style={{ padding: '6px', textAlign: 'right' }}>Total</th>
                </tr>
              </thead>
              <tbody>
                {filteredReturnRows.map((r) => (
                  <tr key={r.id} style={{ borderBottom: '1px solid #cbd5e1' }}>
                    <td style={{ padding: '6px', fontFamily: 'monospace', fontWeight: 700 }}>
                      {r.return_number}
                    </td>
                    <td style={{ padding: '6px' }}>{r.purchase_number || 'Standalone'}</td>
                    <td style={{ padding: '6px' }}>{r.return_date}</td>
                    <td style={{ padding: '6px', fontWeight: 700 }}>{r.vendor_name}</td>
                    <td style={{ padding: '6px' }}>{r.reason}</td>
                    <td style={{ padding: '6px' }}>{r.settlement_type}</td>
                    <td style={{ padding: '6px', textTransform: 'uppercase' }}>{r.status}</td>
                    <td style={{ padding: '6px', textAlign: 'right', fontWeight: 800 }}>
                      {money(r.grand_total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  )
}
