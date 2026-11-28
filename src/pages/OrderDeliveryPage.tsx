import { useState, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import {
  Truck,
  Package,
  CheckCircle2,
  Clock,
  Search,
  Eye,
  Send,
  FileText,
  MapPin,
  Phone,
  RefreshCw,
  X,
  AlertCircle,
  Printer,
  Download,
  Boxes,
  CreditCard,
  Layers,
  ShoppingCart,
  ArrowRightLeft,
  CheckCheck,
  DollarSign,
  ShieldCheck,
  CalendarClock,
  ClipboardList,
  Plus,
  CheckSquare,
  Square,
  Navigation,
} from 'lucide-react'
import {
  fetchCustomerOrders,
  updateCustomerOrderStatus,
  updateOrderLogistics,
  bulkDispatchCustomerOrders,
  recordOrderPayment,
  dispatchCustomerOrder,
  deliverCustomerOrder,
  fetchBranchesLookup,
} from '../services/orderService'
import type {
  CustomerOrder,
  CustomerOrderFilterState,
  OrderStatus,
} from '../types/orders'

const POPULAR_COURIERS = [
  'PromptX Courier',
  'Domex Express Logistics',
  'Koombiyo Delivery',
  'Certis Lanka Courier',
  'CityPak Logistics',
  'Baby-Bloom Direct Fleet (WP-CAB-4821)',
  'Fardar Express',
  'Pronto Lanka',
]

type DeliveryCommandTab = 'pipeline' | 'waybills' | 'couriers' | 'picklist'

const formatCurrency = (val: number) =>
  new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val || 0)

export function OrderDeliveryPage() {
  const queryClient = useQueryClient()
  const [activeTab, setActiveTab] = useState<DeliveryCommandTab>('pipeline')
  const [courierFilter, setCourierFilter] = useState<string>('all')

  const [filters, setFilters] = useState<CustomerOrderFilterState>({
    search: '',
    order_status: 'all',
    delivery_type: 'all',
    branch_id: 'all',
    date_from: '',
    date_to: '',
  })

  // Toast notifications
  const [toast, setToast] = useState<{ message: string; isError?: boolean } | null>(null)
  const notify = (message: string, isError = false) => {
    setToast({ message, isError })
    setTimeout(() => setToast(null), 4000)
  }

  // Multi-select for Batch Courier Dispatch
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([])
  const [batchDispatchModal, setBatchDispatchModal] = useState(false)
  const [batchCourierName, setBatchCourierName] = useState('PromptX Courier')
  const [batchDispatchNotes, setBatchDispatchNotes] = useState('')

  // Single Order Modals & Print State
  const [selectedOrder, setSelectedOrder] = useState<CustomerOrder | null>(null)
  const [printOrder, setPrintOrder] = useState<CustomerOrder | null>(null)
  const [manifestCourierFilter, setManifestCourierFilter] = useState<string | null>(null)
  const [viewDetailsModal, setViewDetailsModal] = useState(false)
  const [dispatchModal, setDispatchModal] = useState(false)
  const [deliverModal, setDeliverModal] = useState(false)
  const [logisticsModal, setLogisticsModal] = useState(false)
  const [paymentModal, setPaymentModal] = useState(false)

  // Dispatch modal state
  const [courierName, setCourierName] = useState('PromptX Courier')
  const [trackingNumber, setTrackingNumber] = useState('')
  const [dispatchNotes, setDispatchNotes] = useState('')

  // Logistics / Reschedule / Delivery Attempt modal state
  const [logCourierName, setLogCourierName] = useState('')
  const [logTrackingNumber, setLogTrackingNumber] = useState('')
  const [logEtaDate, setLogEtaDate] = useState('')
  const [logAddress, setLogAddress] = useState('')
  const [logPhone, setLogPhone] = useState('')
  const [logAttemptNote, setLogAttemptNote] = useState('')

  // Deliver / POD modal state
  const [deliveryPaymentAmount, setDeliveryPaymentAmount] = useState<number>(0)
  const [deliveryPaymentMethod, setDeliveryPaymentMethod] = useState('cash')
  const [deliveryPaymentRef, setDeliveryPaymentRef] = useState('')

  // Record payment modal state
  const [extraPaymentAmount, setExtraPaymentAmount] = useState<number>(0)
  const [extraPaymentMethod, setExtraPaymentMethod] = useState('cash')
  const [extraPaymentRef, setExtraPaymentRef] = useState('')

  // Lookups & Orders
  const { data: branches = [] } = useQuery({
    queryKey: ['lookup', 'branches'],
    queryFn: fetchBranchesLookup,
  })

  const {
    data: rawOrders = [],
    isLoading,
    refetch,
    isRefetching,
  } = useQuery({
    queryKey: ['customer-orders', filters],
    queryFn: () => fetchCustomerOrders(filters),
  })

  const orders = useMemo(() => {
    const active = rawOrders.filter((o) => o.order_status !== 'cancelled')
    if (courierFilter === 'all') return active
    return active.filter(
      (o) =>
        (o.courier_name || o.delivery_type).toLowerCase() === courierFilter.toLowerCase()
    )
  }, [rawOrders, courierFilter])

  // Mutations
  const statusMutation = useMutation({
    mutationFn: ({
      orderId,
      status,
      notes,
    }: {
      orderId: string
      status: OrderStatus
      notes?: string
    }) => updateCustomerOrderStatus(orderId, status, notes),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['customer-orders'] })
      notify(
        vars.status === 'processing'
          ? 'Order pick-list verified & marked Packed at Dispatch Bay!'
          : `Order updated to ${vars.status.toUpperCase()}!`
      )
    },
    onError: (err: Error) => notify('Update failed: ' + err.message, true),
  })

  const dispatchMutation = useMutation({
    mutationFn: ({
      orderId,
      tracking,
    }: {
      orderId: string
      tracking: { courier_name: string; tracking_number: string; dispatch_notes?: string }
    }) => dispatchCustomerOrder(orderId, tracking),
    onSuccess: () => {
      const orderNum = selectedOrder?.order_number ? ` #${selectedOrder.order_number}` : ''
      queryClient.invalidateQueries({ queryKey: ['customer-orders'] })
      setDispatchModal(false)
      setSelectedOrder(null)
      notify(`Order${orderNum} dispatched with ${courierName} (AWB: ${trackingNumber})!`)
    },
    onError: (err: Error) => notify('Dispatch failed: ' + err.message, true),
  })

  const batchDispatchMutation = useMutation({
    mutationFn: ({
      orderIds,
      courier,
      notes,
    }: {
      orderIds: string[]
      courier: string
      notes?: string
    }) => bulkDispatchCustomerOrders(orderIds, courier, notes),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['customer-orders'] })
      setBatchDispatchModal(false)
      setSelectedOrderIds([])
      setBatchDispatchNotes('')
      notify(
        `Batch dispatched ${res.count} orders to ${batchCourierName} with auto-generated AWB numbers!`
      )
    },
    onError: (err: Error) => notify('Batch dispatch failed: ' + err.message, true),
  })

  const logisticsMutation = useMutation({
    mutationFn: ({
      orderId,
      data,
    }: {
      orderId: string
      data: {
        courier_name?: string
        tracking_number?: string
        expected_delivery_date?: string
        delivery_address?: string
        contact_phone?: string
        attempt_note?: string
      }
    }) => updateOrderLogistics(orderId, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customer-orders'] })
      setLogisticsModal(false)
      setSelectedOrder(null)
      notify('Delivery logistics, AWB tracking & attempt notes updated!')
    },
    onError: (err: Error) => notify('Failed to update logistics: ' + err.message, true),
  })

  const deliverMutation = useMutation({
    mutationFn: ({
      orderId,
      payment,
    }: {
      orderId: string
      payment: { amount: number; payment_method: string; payment_reference?: string }
    }) => deliverCustomerOrder(orderId, payment),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['customer-orders'] })
      queryClient.invalidateQueries({ queryKey: ['current-stock'] })
      setDeliverModal(false)
      setSelectedOrder(null)
      notify(
        `Proof of Delivery confirmed! Sales Invoice #${data.invoice_number} posted & stock deducted.`
      )
    },
    onError: (err: Error) => notify('Delivery confirmation failed: ' + err.message, true),
  })

  const paymentMutation = useMutation({
    mutationFn: ({
      orderId,
      payment,
    }: {
      orderId: string
      payment: { amount: number; payment_method: string; payment_reference?: string }
    }) => recordOrderPayment(orderId, payment),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['customer-orders'] })
      setPaymentModal(false)
      setSelectedOrder(null)
      notify(
        `COD / Advance payment recorded! Remaining Balance: LKR ${formatCurrency(data.balance_amount)}`
      )
    },
    onError: (err: Error) => notify('Payment failed: ' + err.message, true),
  })

  // Handlers
  const toggleSelectOrder = (id: string) => {
    setSelectedOrderIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
  }

  const handleOpenDispatch = (order: CustomerOrder) => {
    setSelectedOrder(order)
    setCourierName(order.courier_name || 'PromptX Courier')
    setTrackingNumber(
      order.tracking_number || `PRX-${Math.floor(1000000 + Math.random() * 8999999)}`
    )
    setDispatchNotes('')
    setDispatchModal(true)
  }

  const handleOpenLogistics = (order: CustomerOrder) => {
    setSelectedOrder(order)
    setLogCourierName(order.courier_name || 'PromptX Courier')
    setLogTrackingNumber(order.tracking_number || '')
    setLogEtaDate(order.expected_delivery_date || '')
    setLogAddress(order.delivery_address || '')
    setLogPhone(order.contact_phone || order.customer?.phone || '')
    setLogAttemptNote('')
    setLogisticsModal(true)
  }

  const handleOpenDeliver = (order: CustomerOrder) => {
    setSelectedOrder(order)
    setDeliveryPaymentAmount(order.balance_amount)
    setDeliveryPaymentMethod('cash')
    setDeliveryPaymentRef(`POD-${order.order_number.replace('ORD-', '')}`)
    setDeliverModal(true)
  }

  const handleOpenPayment = (order: CustomerOrder) => {
    setSelectedOrder(order)
    setExtraPaymentAmount(order.balance_amount > 0 ? order.balance_amount : 5000)
    setExtraPaymentMethod('cash')
    setExtraPaymentRef(`COD-${Date.now().toString().slice(-5)}`)
    setPaymentModal(true)
  }

  const handlePrintWaybill = (order: CustomerOrder) => {
    setManifestCourierFilter(null)
    setPrintOrder(order)
    setTimeout(() => {
      window.print()
    }, 120)
  }

  const handlePrintCourierManifest = (courierNameOrAll?: string) => {
    setPrintOrder(null)
    setManifestCourierFilter(courierNameOrAll || null)
    setTimeout(() => {
      window.print()
    }, 120)
  }

  const handleExportDispatchCsv = () => {
    if (orders.length === 0) {
      notify('No delivery records to export.', true)
      return
    }
    const headers = [
      'AWB / Tracking #',
      'Order Number',
      'Order Date',
      'ETA Delivery Date',
      'Courier Partner',
      'Delivery Mode',
      'Status',
      'Customer Name',
      'Phone',
      'Delivery Address',
      'Total Units',
      'Order Value (LKR)',
      'Advance Paid (LKR)',
      'COD Collectible (LKR)',
      'Sales Invoice #',
    ]
    const rows = orders.map((o) => [
      o.tracking_number || 'UNASSIGNED',
      o.order_number,
      o.order_date,
      o.expected_delivery_date || '',
      `"${(o.courier_name || 'Unassigned').replace(/"/g, '""')}"`,
      o.delivery_type,
      o.order_status,
      `"${(o.customer?.name || 'Walk-in').replace(/"/g, '""')}"`,
      o.contact_phone || o.customer?.phone || '',
      `"${(o.delivery_address || '').replace(/"/g, '""')}"`,
      (o.items || []).reduce((s, i) => s + (i.ordered_quantity || 0), 0),
      o.grand_total.toFixed(2),
      o.advance_paid.toFixed(2),
      o.balance_amount.toFixed(2),
      o.sales_invoice_id || '',
    ])
    const csvContent =
      'data:text/csv;charset=utf-8,' +
      [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const link = document.createElement('a')
    link.setAttribute('href', encodeURI(csvContent))
    link.setAttribute(
      'download',
      `baby-bloom-courier-dispatch-manifest-${new Date().toISOString().slice(0, 10)}.csv`
    )
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    notify(`Exported ${orders.length} courier waybill records to CSV.`)
  }

  // Categorized Lists & Metrics
  const awaitingPickOrders = useMemo(
    () =>
      orders.filter(
        (o) => o.order_status === 'pending' || o.order_status === 'confirmed'
      ),
    [orders]
  )
  const packedStagedOrders = useMemo(
    () => orders.filter((o) => o.order_status === 'processing'),
    [orders]
  )
  const stageOneOrders = useMemo(
    () => [...awaitingPickOrders, ...packedStagedOrders],
    [awaitingPickOrders, packedStagedOrders]
  )
  const inTransitOrders = useMemo(
    () => orders.filter((o) => o.order_status === 'dispatched'),
    [orders]
  )
  const deliveredOrders = useMemo(
    () => orders.filter((o) => o.order_status === 'delivered'),
    [orders]
  )

  const activeCodFloat = useMemo(
    () =>
      [...stageOneOrders, ...inTransitOrders].reduce(
        (sum, o) => sum + (o.balance_amount || 0),
        0
      ),
    [stageOneOrders, inTransitOrders]
  )

  // Courier Partner Aggregation for Tab 3
  const courierPartnerSummaries = useMemo(() => {
    const map = new Map<
      string,
      {
        courier_name: string
        staged_count: number
        in_transit_count: number
        delivered_count: number
        total_parcels: number
        total_order_value: number
        pending_cod: number
        settled_amount: number
        orders: CustomerOrder[]
      }
    >()

    for (const o of rawOrders) {
      if (o.order_status === 'cancelled') continue
      const key =
        o.courier_name?.trim() ||
        (o.delivery_type === 'store_pickup'
          ? 'Store Pickup Counter'
          : o.delivery_type === 'internal_delivery'
          ? 'Baby-Bloom Direct Fleet (WP-CAB-4821)'
          : 'PromptX Courier')

      const curr = map.get(key) || {
        courier_name: key,
        staged_count: 0,
        in_transit_count: 0,
        delivered_count: 0,
        total_parcels: 0,
        total_order_value: 0,
        pending_cod: 0,
        settled_amount: 0,
        orders: [],
      }

      curr.total_parcels += 1
      curr.total_order_value += o.grand_total || 0
      curr.settled_amount += o.advance_paid || 0
      if (o.order_status === 'delivered') {
        curr.delivered_count += 1
      } else if (o.order_status === 'dispatched') {
        curr.in_transit_count += 1
        curr.pending_cod += o.balance_amount || 0
      } else {
        curr.staged_count += 1
        curr.pending_cod += o.balance_amount || 0
      }
      curr.orders.push(o)
      map.set(key, curr)
    }

    return Array.from(map.values()).sort((a, b) => b.total_parcels - a.total_parcels)
  }, [rawOrders])

  // Warehouse Pick-List Lines for Tab 4
  const pickListLines = useMemo(() => {
    const lines: Array<{
      order_id: string
      order_number: string
      order_status: OrderStatus
      customer_name: string
      courier_name: string
      sku: string
      barcode: string
      product_name: string
      variant_name: string
      qty_to_pick: number
      order_ref: CustomerOrder
    }> = []

    for (const o of stageOneOrders) {
      for (const item of o.items || []) {
        lines.push({
          order_id: o.id,
          order_number: o.order_number,
          order_status: o.order_status,
          customer_name: o.customer?.name || 'Walk-in',
          courier_name: o.courier_name || o.delivery_type,
          sku: item.variant?.sku || 'SKU-N/A',
          barcode: item.variant?.barcode || '—',
          product_name: item.variant?.product?.name || 'Baby Care Item',
          variant_name: item.variant?.variant_name || 'Standard',
          qty_to_pick: item.ordered_quantity,
          order_ref: o,
        })
      }
    }
    return lines
  }, [stageOneOrders])

  const manifestOrdersToPrint = useMemo(() => {
    if (!manifestCourierFilter) return orders
    return rawOrders.filter(
      (o) =>
        o.order_status !== 'cancelled' &&
        (o.courier_name || o.delivery_type) === manifestCourierFilter
    )
  }, [orders, rawOrders, manifestCourierFilter])

  const getStatusBadge = (status: OrderStatus) => {
    switch (status) {
      case 'confirmed':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#0d2f40] text-[#38bdf8] border border-[#0284c7]/40 shadow-sm">
            <span className="w-1.5 h-1.5 rounded-full bg-[#38bdf8] animate-pulse" />
            Awaiting Pick
          </span>
        )
      case 'processing':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#2a240c] text-[#facc15] border border-[#ca8a04]/40 shadow-sm">
            <CheckCheck size={12} /> Packed & Staged
          </span>
        )
      case 'dispatched':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#26153b] text-[#c084fc] border border-[#9333ea]/40 shadow-sm">
            <Truck size={12} /> Out with Courier
          </span>
        )
      case 'delivered':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#092920] text-[#34d399] border border-[#059669]/40 shadow-sm">
            <CheckCircle2 size={12} /> POD Verified
          </span>
        )
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#241f0b] text-[#fbbf24] border border-[#d97706]/40 shadow-sm">
            <Clock size={12} /> Pending
          </span>
        )
    }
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
            toast.isError
              ? 'bg-[#1e0a0f] border-[#5e1624] text-[#f43f5e]'
              : 'bg-[#062320] border-[#164e48] text-[#38d4c5]'
          }`}
        >
          {toast.isError ? (
            <AlertCircle className="w-5 h-5 shrink-0" />
          ) : (
            <CheckCircle2 className="w-5 h-5 shrink-0" />
          )}
          <span className="text-sm font-medium">{toast.message}</span>
        </div>
      )}

      {/* ── SUB-NAVIGATION BAR ─────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#041917]/90 border border-[#164e48] rounded-xl px-4 py-2.5 backdrop-blur-md no-print">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/inventory/customer-orders"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#8fa89e] hover:text-white hover:bg-[#0c2e2a] transition-all"
          >
            <Package size={14} /> Customer Orders Register
          </Link>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#10b981] text-[#021110] shadow-sm">
            <Truck size={14} /> Order Delivery & Courier Dispatch Command
          </span>
          <Link
            to="/sales/new-order"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#38d4c5] bg-[#0a2e2a] border border-[#164e48] hover:bg-[#12423c] transition-all"
          >
            <Plus size={14} /> Book New Delivery Order
          </Link>
          <Link
            to="/inventory/current-stock"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#8fa89e] hover:text-white hover:bg-[#0c2e2a] transition-all"
          >
            <Boxes size={14} /> Current Stock
          </Link>
          <Link
            to="/inventory/in-transit"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#8fa89e] hover:text-white hover:bg-[#0c2e2a] transition-all"
          >
            <ArrowRightLeft size={14} /> Branch In-Transit
          </Link>
          <Link
            to="/sales/pos"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#8fa89e] hover:text-white hover:bg-[#0c2e2a] transition-all"
          >
            <ShoppingCart size={14} /> POS Terminal
          </Link>
        </div>

        <div className="flex items-center gap-2 text-[11px] font-mono">
          <span className="px-2.5 py-0.5 rounded bg-[#26153b] border border-[#9333ea]/40 text-[#c084fc]">
            Out with Couriers: {inTransitOrders.length} AWB
          </span>
          <span className="px-2.5 py-0.5 rounded bg-[#082824] border border-[#164e48] text-amber-300">
            Active COD Float: LKR {formatCurrency(activeCodFloat)}
          </span>
        </div>
      </div>

      {/* ── PAGE HEADER ────────────────────────────────────────────────────── */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#164e48] pb-6 no-print">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-[#0a2f2b] border border-[#164e48] rounded-xl text-[#38d4c5] shadow-inner">
            <Truck className="w-8 h-8" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-white">
                Order Delivery & Courier Dispatch Command
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#26153b] text-[#c084fc] border border-[#9333ea]/40">
                Courier & COD Logistics Hub
              </span>
            </div>
            <p className="text-sm text-[#7aa5a0] mt-0.5">
              Warehouse pick-and-pack verification, batch AWB courier dispatch, driver handover run sheets & COD proof-of-delivery settlement
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {selectedOrderIds.length > 0 && (
            <button
              type="button"
              onClick={() => setBatchDispatchModal(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-[#9333ea] to-[#7e22ce] text-white shadow-lg shadow-[#9333ea]/30 animate-pulse"
            >
              <Send size={14} />
              Batch Dispatch Selected ({selectedOrderIds.length})
            </button>
          )}

          <button
            type="button"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#164e48] rounded-xl text-xs font-semibold text-[#a0c4c0] bg-[#0c2e2a] hover:bg-[#12423c] hover:text-white transition-colors"
            disabled={isRefetching}
            onClick={() => refetch()}
          >
            <RefreshCw size={14} className={isRefetching ? 'animate-spin text-[#38d4c5]' : ''} />
            Refresh
          </button>

          <button
            type="button"
            onClick={handleExportDispatchCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#164e48] rounded-xl text-xs font-semibold text-[#a0c4c0] bg-[#0c2e2a] hover:bg-[#12423c] hover:text-white transition-colors"
          >
            <Download size={14} className="text-[#38d4c5]" />
            Export Dispatch CSV
          </button>

          <button
            type="button"
            onClick={() => handlePrintCourierManifest()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#164e48] rounded-xl text-xs font-semibold text-[#a0c4c0] bg-[#0c2e2a] hover:bg-[#12423c] hover:text-white transition-colors"
          >
            <Printer size={14} className="text-[#38d4c5]" />
            Print Courier Run Sheet
          </button>

          <Link
            to="/sales/new-order"
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#00b4d8] hover:bg-[#0096c7] text-[#031413] rounded-xl text-xs font-bold shadow-lg shadow-[#00b4d8]/20 transition-all"
          >
            <Plus size={15} />
            Book Delivery Order
          </Link>
        </div>
      </div>

      {/* ── 5 LOGISTICS KPI CARDS ──────────────────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 no-print">
        <div
          onClick={() => setActiveTab('picklist')}
          className="cursor-pointer bg-[#061e1c]/90 p-4 rounded-xl border border-[#164e48] hover:border-[#38bdf8]/50 shadow-lg flex items-center justify-between backdrop-blur-md transition-all"
        >
          <div>
            <p className="text-[11px] font-semibold text-[#7aa5a0] uppercase tracking-wider">
              1. Awaiting Pick & Pack
            </p>
            <p className="text-2xl font-bold font-mono text-[#38bdf8] mt-1">
              {awaitingPickOrders.length}
            </p>
            <span className="text-[11px] text-[#7aa5a0] mt-0.5 block">
              {pickListLines.length} SKU lines to pick
            </span>
          </div>
          <div className="p-3 bg-[#0d2f40] border border-[#0284c7]/30 rounded-xl text-[#38bdf8]">
            <ClipboardList size={22} />
          </div>
        </div>

        <div
          onClick={() => setActiveTab('pipeline')}
          className="cursor-pointer bg-[#061e1c]/90 p-4 rounded-xl border border-[#164e48] hover:border-[#facc15]/50 shadow-lg flex items-center justify-between backdrop-blur-md transition-all"
        >
          <div>
            <p className="text-[11px] font-semibold text-[#7aa5a0] uppercase tracking-wider">
              2. Packed at Dispatch Bay
            </p>
            <p className="text-2xl font-bold font-mono text-[#facc15] mt-1">
              {packedStagedOrders.length}
            </p>
            <span className="text-[11px] text-[#facc15] mt-0.5 block">
              Ready for courier pickup
            </span>
          </div>
          <div className="p-3 bg-[#2a240c] border border-[#ca8a04]/30 rounded-xl text-[#facc15]">
            <CheckCheck size={22} />
          </div>
        </div>

        <div
          onClick={() => setActiveTab('waybills')}
          className="cursor-pointer bg-[#061e1c]/90 p-4 rounded-xl border border-[#164e48] hover:border-[#c084fc]/50 shadow-lg flex items-center justify-between backdrop-blur-md transition-all"
        >
          <div>
            <p className="text-[11px] font-semibold text-[#7aa5a0] uppercase tracking-wider">
              3. Active In-Transit AWB
            </p>
            <p className="text-2xl font-bold font-mono text-[#c084fc] mt-1">
              {inTransitOrders.length}
            </p>
            <span className="text-[11px] text-[#c084fc] mt-0.5 block">
              Out with courier partners
            </span>
          </div>
          <div className="p-3 bg-[#26153b] border border-[#9333ea]/30 rounded-xl text-[#c084fc]">
            <Truck size={22} />
          </div>
        </div>

        <div
          onClick={() => setActiveTab('pipeline')}
          className="cursor-pointer bg-[#061e1c]/90 p-4 rounded-xl border border-[#164e48] hover:border-[#34d399]/50 shadow-lg flex items-center justify-between backdrop-blur-md transition-all"
        >
          <div>
            <p className="text-[11px] font-semibold text-[#7aa5a0] uppercase tracking-wider">
              4. POD Verified & Invoiced
            </p>
            <p className="text-2xl font-bold font-mono text-[#34d399] mt-1">
              {deliveredOrders.length}
            </p>
            <span className="text-[11px] text-[#34d399] mt-0.5 block">
              Stock deducted & settled
            </span>
          </div>
          <div className="p-3 bg-[#092920] border border-[#059669]/30 rounded-xl text-[#34d399]">
            <CheckCircle2 size={22} />
          </div>
        </div>

        <div
          onClick={() => setActiveTab('couriers')}
          className="cursor-pointer bg-[#061e1c]/90 p-4 rounded-xl border border-[#164e48] hover:border-amber-400/50 shadow-lg flex items-center justify-between backdrop-blur-md transition-all"
        >
          <div>
            <p className="text-[11px] font-semibold text-[#7aa5a0] uppercase tracking-wider">
              5. Active Courier COD Float
            </p>
            <p className="text-xl font-bold font-mono text-amber-300 mt-1">
              LKR {formatCurrency(activeCodFloat)}
            </p>
            <span className="text-[11px] text-[#38d4c5] mt-0.5 block">
              Across { courierPartnerSummaries.length } courier routes
            </span>
          </div>
          <div className="p-3 bg-[#0a2f2b] border border-[#164e48] rounded-xl text-amber-300">
            <DollarSign size={22} />
          </div>
        </div>
      </div>

      {/* ── WORKSPACE TABS ────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#164e48] pb-3 no-print">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('pipeline')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'pipeline'
                ? 'bg-gradient-to-r from-[#10b981] to-[#059669] text-white shadow-lg shadow-[#10b981]/20'
                : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
            }`}
          >
            <Truck size={15} />
            1. 3-Stage Dispatch & Delivery Pipeline ({orders.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('waybills')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'waybills'
                ? 'bg-gradient-to-r from-[#10b981] to-[#059669] text-white shadow-lg shadow-[#10b981]/20'
                : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
            }`}
          >
            <Navigation size={15} />
            2. Active Courier Waybills & AWB Register ({inTransitOrders.length + stageOneOrders.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('couriers')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'couriers'
                ? 'bg-gradient-to-r from-[#10b981] to-[#059669] text-white shadow-lg shadow-[#10b981]/20'
                : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
            }`}
          >
            <CreditCard size={15} />
            3. Courier Partner Load & COD Remittance ({courierPartnerSummaries.length} Partners)
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('picklist')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'picklist'
                ? 'bg-gradient-to-r from-[#10b981] to-[#059669] text-white shadow-lg shadow-[#10b981]/20'
                : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
            }`}
          >
            <Layers size={15} />
            4. Warehouse Pick-List & Carton Packing ({pickListLines.length} SKU lines)
          </button>
        </div>
      </div>

      {/* ── FILTERS & COURIER PARTNER PILL BAR ────────────────────────────── */}
      <div className="bg-[#061e1c]/90 p-4 rounded-xl border border-[#164e48] shadow-lg space-y-3 backdrop-blur-md no-print">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="relative lg:col-span-2">
            <Search size={16} className="absolute left-3.5 top-3 text-[#7aa5a0]" />
            <input
              type="text"
              placeholder="Search by AWB tracking #, order #, customer, phone, destination address..."
              className="w-full pl-10 pr-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm text-white placeholder-[#527d78] focus:outline-none focus:border-[#38d4c5]"
              value={filters.search}
              onChange={(e) => setFilters({ ...filters, search: e.target.value })}
            />
          </div>

          <div>
            <select
              className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm text-white focus:outline-none focus:border-[#38d4c5]"
              value={courierFilter}
              onChange={(e) => setCourierFilter(e.target.value)}
            >
              <option value="all">All Courier Partners & Fleets</option>
              {POPULAR_COURIERS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <select
              className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm text-white focus:outline-none focus:border-[#38d4c5]"
              value={filters.branch_id}
              onChange={(e) => setFilters({ ...filters, branch_id: e.target.value })}
            >
              <option value="all">All Dispatch Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <select
              className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm text-white focus:outline-none focus:border-[#38d4c5]"
              value={filters.delivery_type}
              onChange={(e) => setFilters({ ...filters, delivery_type: e.target.value })}
            >
              <option value="all">All Modes</option>
              <option value="courier">Courier Parcel</option>
              <option value="internal_delivery">Direct Fleet</option>
              <option value="store_pickup">Store Pickup</option>
            </select>
            <button
              type="button"
              onClick={() => {
                setCourierFilter('all')
                setFilters({
                  search: '',
                  order_status: 'all',
                  delivery_type: 'all',
                  branch_id: 'all',
                  date_from: '',
                  date_to: '',
                })
              }}
              className="px-3 py-2 text-xs text-[#a0c4c0] hover:text-white border border-[#164e48] rounded-lg bg-[#0c2e2a] hover:bg-[#12423c] shrink-0"
            >
              Reset
            </button>
          </div>
        </div>
      </div>

      {/* ═══════════════════════════════════════════════════════════════════
          TAB 1: 3-STAGE DISPATCH & DELIVERY PIPELINE
      ═══════════════════════════════════════════════════════════════════ */}
      {activeTab === 'pipeline' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 no-print">
          {/* STAGE 1: PICK, PACK & DISPATCH BAY */}
          <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-2xl overflow-hidden flex flex-col shadow-xl">
            <div className="px-4 py-3.5 bg-[#082824] border-b border-[#164e48] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#38bdf8] animate-pulse" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                  Stage 1: Pick, Pack & Dispatch Queue
                </h3>
              </div>
              <div className="flex items-center gap-2">
                {stageOneOrders.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedOrderIds.length === stageOneOrders.length) {
                        setSelectedOrderIds([])
                      } else {
                        setSelectedOrderIds(stageOneOrders.map((o) => o.id))
                      }
                    }}
                    className="text-[11px] text-[#38d4c5] hover:underline"
                  >
                    {selectedOrderIds.length === stageOneOrders.length
                      ? 'Unselect All'
                      : 'Select All'}
                  </button>
                )}
                <span className="px-2 py-0.5 rounded-full text-xs font-mono font-bold bg-[#0d2f40] text-[#38bdf8] border border-[#0284c7]/40">
                  {stageOneOrders.length}
                </span>
              </div>
            </div>

            <div className="p-3.5 space-y-3 flex-1 max-h-[700px] overflow-y-auto">
              {isLoading ? (
                <div className="py-12 text-center text-xs text-[#7aa5a0]">
                  Loading dispatch queue...
                </div>
              ) : stageOneOrders.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#7aa5a0]">
                  All confirmed orders have been dispatched to couriers!
                </div>
              ) : (
                stageOneOrders.map((order) => {
                  const isChecked = selectedOrderIds.includes(order.id)
                  const totalUnits = (order.items || []).reduce(
                    (s, i) => s + (i.ordered_quantity || 0),
                    0
                  )
                  return (
                    <div
                      key={order.id}
                      className={`p-4 rounded-xl bg-[#041917] border transition-all space-y-3 ${
                        isChecked
                          ? 'border-[#38d4c5] ring-1 ring-[#38d4c5]/40'
                          : 'border-[#164e48] hover:border-[#38bdf8]/50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5">
                          <button
                            type="button"
                            onClick={() => toggleSelectOrder(order.id)}
                            className="mt-0.5 text-[#38d4c5]"
                            title="Select for Batch Courier Dispatch"
                          >
                            {isChecked ? (
                              <CheckSquare size={16} />
                            ) : (
                              <Square size={16} className="text-[#527d78]" />
                            )}
                          </button>
                          <div>
                            <div className="font-mono font-bold text-white text-sm flex items-center gap-2">
                              {order.order_number}
                              <span className="text-[10px] px-2 py-0.5 rounded bg-[#0c2e2a] text-[#38d4c5] border border-[#164e48] uppercase">
                                {order.courier_name || order.delivery_type.replace('_', ' ')}
                              </span>
                            </div>
                            <div className="text-xs font-semibold text-[#e2f1ef] mt-0.5">
                              {order.customer?.name}
                            </div>
                          </div>
                        </div>
                        {getStatusBadge(order.order_status)}
                      </div>

                      <div className="text-xs text-[#8fa89e] space-y-1 bg-[#06221f] p-2.5 rounded-lg border border-[#164e48]/60">
                        <div className="flex items-start gap-1.5">
                          <MapPin size={13} className="text-[#38d4c5] shrink-0 mt-0.5" />
                          <span>{order.delivery_address || 'Store Pickup Counter'}</span>
                        </div>
                        <div className="flex items-center justify-between pt-1 text-[11px] font-mono">
                          <span>Tel: {order.contact_phone || order.customer?.phone}</span>
                          <span className="text-[#38d4c5]">
                            {(order.items || []).length} SKUs • {totalUnits} pcs
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-xs font-mono">
                        <span className="text-[#7aa5a0]">
                          Value:{' '}
                          <strong className="text-white">
                            LKR {formatCurrency(order.grand_total)}
                          </strong>
                        </span>
                        <span className="text-amber-300 font-bold">
                          COD: LKR {formatCurrency(order.balance_amount)}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 pt-2 border-t border-[#164e48]">
                        {order.order_status !== 'processing' && (
                          <button
                            type="button"
                            onClick={() =>
                              statusMutation.mutate({
                                orderId: order.id,
                                status: 'processing',
                                notes: 'Picked & packed at dispatch station',
                              })
                            }
                            className="flex-1 py-1.5 px-2.5 rounded-lg text-xs font-semibold bg-[#2a240c] text-[#facc15] hover:bg-[#3d3410] border border-[#ca8a04]/40 flex items-center justify-center gap-1"
                          >
                            <CheckCheck size={13} /> Mark Packed
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleOpenDispatch(order)}
                          className="flex-1 py-1.5 px-3 rounded-lg text-xs font-bold bg-[#9333ea] hover:bg-[#7e22ce] text-white flex items-center justify-center gap-1.5 shadow-sm"
                        >
                          <Send size={13} /> Dispatch AWB
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePrintWaybill(order)}
                          className="p-1.5 rounded-lg bg-[#0c2e2a] hover:bg-[#12423c] text-[#38d4c5] border border-[#164e48]"
                          title="Print Packing Slip / Waybill"
                        >
                          <Printer size={14} />
                        </button>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>

          {/* STAGE 2: ACTIVE IN-TRANSIT COURIER SHIPMENTS */}
          <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-2xl overflow-hidden flex flex-col shadow-xl">
            <div className="px-4 py-3.5 bg-[#082824] border-b border-[#164e48] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Truck size={15} className="text-[#c084fc]" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                  Stage 2: Out with Courier (In-Transit)
                </h3>
              </div>
              <span className="px-2 py-0.5 rounded-full text-xs font-mono font-bold bg-[#26153b] text-[#c084fc] border border-[#9333ea]/40">
                {inTransitOrders.length}
              </span>
            </div>

            <div className="p-3.5 space-y-3 flex-1 max-h-[700px] overflow-y-auto">
              {inTransitOrders.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#7aa5a0]">
                  No courier shipments currently in transit.
                </div>
              ) : (
                inTransitOrders.map((order) => (
                  <div
                    key={order.id}
                    className="p-4 rounded-xl bg-[#041917] border border-[#9333ea]/40 hover:border-[#c084fc] space-y-3 transition-all"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-mono font-bold text-white text-sm">
                          {order.order_number}
                        </div>
                        <div className="text-xs font-semibold text-[#e2f1ef] mt-0.5">
                          {order.customer?.name}
                        </div>
                      </div>
                      {getStatusBadge(order.order_status)}
                    </div>

                    <div className="p-2.5 rounded-lg bg-[#26153b]/40 border border-[#9333ea]/30 text-xs space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[#c084fc] font-bold">
                          {order.courier_name || 'PromptX Courier'}
                        </span>
                        <span className="font-mono text-white font-semibold bg-[#041917] px-2 py-0.5 rounded border border-[#9333ea]/40">
                          {order.tracking_number || 'AWB-ASSIGNED'}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#a0c4c0] flex items-start gap-1.5">
                        <MapPin size={12} className="text-[#38d4c5] shrink-0 mt-0.5" />
                        <span>{order.delivery_address}</span>
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-[#7aa5a0] font-mono pt-0.5">
                        <span>Tel: {order.contact_phone || order.customer?.phone}</span>
                        {order.dispatched_at && (
                          <span>
                            Sent: {new Date(order.dispatched_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs font-mono">
                      <span className="text-[#34d399]">
                        Adv: LKR {formatCurrency(order.advance_paid)}
                      </span>
                      <span className="text-amber-300 font-bold">
                        Collect COD: LKR {formatCurrency(order.balance_amount)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t border-[#164e48]">
                      <button
                        type="button"
                        onClick={() => handleOpenDeliver(order)}
                        className="flex-1 py-2 px-3 rounded-lg text-xs font-bold bg-gradient-to-r from-[#10b981] to-[#059669] hover:from-[#059669] hover:to-[#047857] text-white flex items-center justify-center gap-1.5 shadow-md"
                      >
                        <CheckCircle2 size={14} /> Confirm POD & Settle
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenLogistics(order)}
                        className="p-2 rounded-lg bg-[#0c2e2a] hover:bg-[#12423c] text-amber-300 border border-[#164e48]"
                        title="Log Delivery Attempt / Reschedule / Edit AWB"
                      >
                        <CalendarClock size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePrintWaybill(order)}
                        className="p-2 rounded-lg bg-[#0c2e2a] hover:bg-[#12423c] text-[#38d4c5] border border-[#164e48]"
                        title="Print Courier Waybill"
                      >
                        <Printer size={14} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* STAGE 3: COMPLETED DELIVERIES & POD VERIFIED */}
          <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-2xl overflow-hidden flex flex-col shadow-xl">
            <div className="px-4 py-3.5 bg-[#082824] border-b border-[#164e48] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 size={15} className="text-[#34d399]" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                  Stage 3: POD Verified & Invoiced
                </h3>
              </div>
              <span className="px-2 py-0.5 rounded-full text-xs font-mono font-bold bg-[#092920] text-[#34d399] border border-[#059669]/40">
                {deliveredOrders.length}
              </span>
            </div>

            <div className="p-3.5 space-y-3 flex-1 max-h-[700px] overflow-y-auto">
              {deliveredOrders.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#7aa5a0]">
                  No completed deliveries recorded yet.
                </div>
              ) : (
                deliveredOrders.map((order) => (
                  <div
                    key={order.id}
                    className="p-4 rounded-xl bg-[#041917] border border-[#059669]/40 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-mono font-bold text-white text-sm">
                          {order.order_number}
                        </div>
                        <div className="text-xs font-semibold text-[#e2f1ef]">
                          {order.customer?.name}
                        </div>
                      </div>
                      {getStatusBadge(order.order_status)}
                    </div>

                    <div className="p-2.5 rounded-lg bg-[#092920]/50 border border-[#059669]/30 text-xs font-mono space-y-1">
                      <div className="flex justify-between">
                        <span className="text-[#a0c4c0]">Sales Invoice #:</span>
                        <span className="text-[#34d399] font-bold">
                          {order.sales_invoice_id || `INV-${order.order_number}`}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#a0c4c0]">Courier / AWB:</span>
                        <span className="text-white">
                          {order.courier_name} ({order.tracking_number || 'POD'})
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#a0c4c0]">Settled Amount:</span>
                        <span className="text-white font-bold">
                          LKR {formatCurrency(order.grand_total)}
                        </span>
                      </div>
                      {order.delivered_at && (
                        <div className="text-[10px] text-[#7aa5a0]">
                          POD Timestamp: {new Date(order.delivered_at).toLocaleString()}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedOrder(order)
                          setViewDetailsModal(true)
                        }}
                        className="px-2.5 py-1 rounded-lg text-xs font-medium bg-[#0c2e2a] hover:bg-[#12423c] text-[#a0c4c0] hover:text-white border border-[#164e48] flex items-center gap-1"
                      >
                        <Eye size={13} /> Inspect
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePrintWaybill(order)}
                        className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-[#0c2e2a] hover:bg-[#12423c] text-[#38d4c5] border border-[#164e48] flex items-center gap-1"
                      >
                        <Printer size={13} /> POD Slip
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════
          TAB 2: ACTIVE COURIER WAYBILLS & AWB TRACKING REGISTER
      ═══════════════════════════════════════════════════════════════════ */}
      {activeTab === 'waybills' && (
        <div className="bg-[#061e1c]/90 rounded-xl border border-[#164e48] shadow-xl overflow-hidden backdrop-blur-md no-print">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#082824] border-b border-[#164e48] text-[11px] font-semibold text-[#7aa5a0] uppercase tracking-wider">
                  <th className="py-3.5 px-4">AWB / Tracking #</th>
                  <th className="py-3.5 px-4">Order # & ETA</th>
                  <th className="py-3.5 px-4">Courier Partner</th>
                  <th className="py-3.5 px-4">Recipient & Destination</th>
                  <th className="py-3.5 px-4 text-center">Units</th>
                  <th className="py-3.5 px-4 text-right">COD Collectible</th>
                  <th className="py-3.5 px-4 text-center">Delivery Status</th>
                  <th className="py-3.5 px-4 text-right">Dispatch & POD Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#164e48]/60 text-sm">
                {orders.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-[#7aa5a0]">
                      No courier waybills match your active filters.
                    </td>
                  </tr>
                ) : (
                  orders.map((order) => {
                    const units = (order.items || []).reduce(
                      (s, i) => s + (i.ordered_quantity || 0),
                      0
                    )
                    return (
                      <tr
                        key={order.id}
                        className="hover:bg-[#0a2e2a]/60 transition-colors"
                      >
                        <td className="py-3.5 px-4">
                          <span className="font-mono font-bold text-white bg-[#041917] px-2.5 py-1 rounded-lg border border-[#164e48] inline-block">
                            {order.tracking_number || 'UNASSIGNED'}
                          </span>
                          {order.dispatched_at && (
                            <div className="text-[10px] text-[#7aa5a0] mt-1 font-mono">
                              Sent: {new Date(order.dispatched_at).toLocaleDateString()}
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="font-mono font-bold text-[#38d4c5]">
                            {order.order_number}
                          </div>
                          <div className="text-xs text-[#7aa5a0]">
                            ETA:{' '}
                            {order.expected_delivery_date
                              ? new Date(order.expected_delivery_date).toLocaleDateString()
                              : 'Standard'}
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-[#c084fc] text-xs">
                            {order.courier_name || 'Unassigned'}
                          </div>
                          <div className="text-[11px] text-[#7aa5a0] capitalize">
                            {order.delivery_type.replace('_', ' ')}
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-white">
                            {order.customer?.name}
                          </div>
                          <div className="text-xs text-[#38d4c5] font-mono">
                            {order.contact_phone || order.customer?.phone}
                          </div>
                          <div
                            className="text-xs text-[#7aa5a0] truncate max-w-[230px]"
                            title={order.delivery_address || ''}
                          >
                            {order.delivery_address || 'Store Pickup'}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 text-center font-mono text-xs text-white">
                          {units} pcs
                        </td>

                        <td className="py-3.5 px-4 text-right font-mono">
                          <div
                            className={`font-bold ${
                              order.balance_amount > 0 ? 'text-amber-300' : 'text-[#34d399]'
                            }`}
                          >
                            LKR {formatCurrency(order.balance_amount)}
                          </div>
                          <div className="text-[11px] text-[#7aa5a0]">
                            Total: LKR {formatCurrency(order.grand_total)}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 text-center">
                          {getStatusBadge(order.order_status)}
                        </td>

                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handlePrintWaybill(order)}
                              className="p-1.5 rounded-lg text-[#38d4c5] hover:bg-[#12423c]"
                              title="Print A4 Courier Waybill"
                            >
                              <Printer size={15} />
                            </button>

                            <button
                              type="button"
                              onClick={() => handleOpenLogistics(order)}
                              className="p-1.5 rounded-lg text-amber-300 hover:bg-[#12423c]"
                              title="Update Courier / AWB / Reschedule / Log Delivery Attempt"
                            >
                              <CalendarClock size={15} />
                            </button>

                            {(order.order_status === 'confirmed' ||
                              order.order_status === 'processing') && (
                              <button
                                type="button"
                                onClick={() => handleOpenDispatch(order)}
                                className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-[#26153b] text-[#c084fc] border border-[#9333ea]/40 hover:bg-[#341d52]"
                              >
                                Dispatch
                              </button>
                            )}

                            {order.order_status !== 'delivered' && (
                              <button
                                type="button"
                                onClick={() => handleOpenDeliver(order)}
                                className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-[#092920] text-[#34d399] border border-[#059669]/40 hover:bg-[#0d3b2e]"
                              >
                                Confirm POD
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
      )}

      {/* ═══════════════════════════════════════════════════════════════════
          TAB 3: COURIER PARTNER LOAD & COD REMITTANCE HUB
      ═══════════════════════════════════════════════════════════════════ */}
      {activeTab === 'couriers' && (
        <div className="space-y-5 no-print">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {courierPartnerSummaries.map((partner) => (
              <div
                key={partner.courier_name}
                className="bg-[#061e1c]/90 border border-[#164e48] hover:border-[#38d4c5]/50 rounded-2xl p-5 shadow-xl space-y-4 flex flex-col justify-between"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2 border-b border-[#164e48] pb-3">
                    <div className="flex items-center gap-2.5">
                      <div className="p-2.5 rounded-xl bg-[#26153b] text-[#c084fc] border border-[#9333ea]/40">
                        <Truck size={20} />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-white">
                          {partner.courier_name}
                        </h3>
                        <p className="text-xs text-[#7aa5a0]">
                          {partner.total_parcels} total shipments assigned
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center font-mono text-xs">
                    <div className="p-2 rounded-lg bg-[#041917] border border-[#164e48]">
                      <span className="block text-[10px] text-[#7aa5a0] font-sans uppercase">
                        Staged
                      </span>
                      <strong className="text-[#38bdf8] text-sm">
                        {partner.staged_count}
                      </strong>
                    </div>
                    <div className="p-2 rounded-lg bg-[#041917] border border-[#164e48]">
                      <span className="block text-[10px] text-[#7aa5a0] font-sans uppercase">
                        In Transit
                      </span>
                      <strong className="text-[#c084fc] text-sm">
                        {partner.in_transit_count}
                      </strong>
                    </div>
                    <div className="p-2 rounded-lg bg-[#041917] border border-[#164e48]">
                      <span className="block text-[10px] text-[#7aa5a0] font-sans uppercase">
                        Delivered
                      </span>
                      <strong className="text-[#34d399] text-sm">
                        {partner.delivered_count}
                      </strong>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-[#041917] border border-[#164e48] space-y-1.5 text-xs font-mono">
                    <div className="flex justify-between text-[#a0c4c0]">
                      <span className="font-sans">Total Parcel Value:</span>
                      <span className="text-white font-semibold">
                        LKR {formatCurrency(partner.total_order_value)}
                      </span>
                    </div>
                    <div className="flex justify-between text-[#34d399]">
                      <span className="font-sans">Settled / Advance:</span>
                      <span>LKR {formatCurrency(partner.settled_amount)}</span>
                    </div>
                    <div className="flex justify-between text-amber-300 font-bold pt-1 border-t border-[#164e48]">
                      <span className="font-sans">Active COD to Collect:</span>
                      <span>LKR {formatCurrency(partner.pending_cod)}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCourierFilter(partner.courier_name)
                      setActiveTab('waybills')
                    }}
                    className="flex-1 py-2 px-3 rounded-xl text-xs font-semibold bg-[#0c2e2a] hover:bg-[#12423c] text-white border border-[#164e48]"
                  >
                    Filter Waybills ({partner.total_parcels})
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePrintCourierManifest(partner.courier_name)}
                    className="py-2 px-3 rounded-xl text-xs font-bold bg-[#10b981] hover:bg-[#059669] text-[#021110] flex items-center gap-1.5"
                    title="Print Driver Handover Run Sheet for this Courier"
                  >
                    <Printer size={14} /> Run Sheet
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════
          TAB 4: WAREHOUSE PICK-LIST & CARTON PACKING STATION
      ═══════════════════════════════════════════════════════════════════ */}
      {activeTab === 'picklist' && (
        <div className="bg-[#061e1c]/90 rounded-xl border border-[#164e48] shadow-xl overflow-hidden backdrop-blur-md no-print">
          <div className="px-5 py-4 bg-[#082824] border-b border-[#164e48] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
                <ShieldCheck size={16} className="text-[#38d4c5]" />
                Warehouse SKU Pick-List & Carton Packing Verification
              </h3>
              <p className="text-xs text-[#7aa5a0] mt-0.5">
                Pick reserved items from shelves, verify barcode/SKU, and mark orders Packed & Staged for courier pickup.
              </p>
            </div>
            <span className="px-3 py-1 rounded-xl bg-[#041917] border border-[#164e48] text-xs font-mono text-[#38d4c5]">
              Active Pick Lines: <strong>{pickListLines.length}</strong>
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#041917] border-b border-[#164e48] text-[11px] font-semibold text-[#7aa5a0] uppercase tracking-wider">
                  <th className="py-3 px-4">SKU & Barcode</th>
                  <th className="py-3 px-4">Product / Variant to Pick</th>
                  <th className="py-3 px-4 text-center">Qty to Pick</th>
                  <th className="py-3 px-4">Order # & Customer</th>
                  <th className="py-3 px-4">Assigned Courier</th>
                  <th className="py-3 px-4 text-center">Packing Status</th>
                  <th className="py-3 px-4 text-right">Station Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#164e48]/60 text-sm">
                {pickListLines.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-[#7aa5a0]">
                      No pending pick-list items! All open orders have already been dispatched.
                    </td>
                  </tr>
                ) : (
                  pickListLines.map((line, idx) => (
                    <tr
                      key={`${line.order_id}-${line.sku}-${idx}`}
                      className="hover:bg-[#0a2e2a]/50 transition-colors"
                    >
                      <td className="py-3 px-4 font-mono">
                        <div className="text-xs font-bold text-[#38d4c5]">{line.sku}</div>
                        <div className="text-[11px] text-[#7aa5a0]">BC: {line.barcode}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-white">{line.product_name}</div>
                        <div className="text-xs text-[#7aa5a0]">{line.variant_name}</div>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span className="px-2.5 py-1 rounded-full text-xs font-mono font-bold bg-[#0d2f40] text-[#38bdf8] border border-[#0284c7]/40">
                          {line.qty_to_pick} pcs
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-mono font-bold text-white">
                          {line.order_number}
                        </div>
                        <div className="text-xs text-[#a0c4c0]">{line.customer_name}</div>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#c084fc] font-medium">
                        {line.courier_name}
                      </td>
                      <td className="py-3 px-4 text-center">
                        {getStatusBadge(line.order_status)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-2">
                          {line.order_status !== 'processing' && (
                            <button
                              type="button"
                              onClick={() =>
                                statusMutation.mutate({
                                  orderId: line.order_id,
                                  status: 'processing',
                                  notes: `SKU ${line.sku} picked & carton sealed`,
                                })
                              }
                              className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-[#2a240c] text-[#facc15] border border-[#ca8a04]/40 hover:bg-[#3d3410]"
                            >
                              Verify & Pack
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenDispatch(line.order_ref)}
                            className="px-2.5 py-1 rounded-lg text-xs font-bold bg-[#9333ea] hover:bg-[#7e22ce] text-white"
                          >
                            Dispatch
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
      )}

      {/* ── MODAL: Batch Courier Dispatch ────────────────────────────────── */}
      {batchDispatchModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-md z-50 flex items-center justify-center p-4 no-print">
          <div className="bg-[#082321] rounded-2xl shadow-2xl border border-[#164e48] max-w-md w-full overflow-hidden text-white">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#164e48] bg-[#0c2e2a]">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-[#26153b] border border-[#9333ea]/40 rounded-xl text-[#c084fc]">
                  <Send size={20} />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white">
                    Batch Dispatch {selectedOrderIds.length} Orders
                  </h3>
                  <p className="text-xs text-[#7aa5a0]">
                    Assign courier partner & auto-generate AWB tracking numbers
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBatchDispatchModal(false)}
                className="text-[#7aa5a0] hover:text-white p-1"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#a0c4c0] mb-1.5">
                  Select Courier Partner / Fleet Vehicle
                </label>
                <select
                  value={batchCourierName}
                  onChange={(e) => setBatchCourierName(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-[#031413] border border-[#164e48] rounded-xl text-sm text-white"
                >
                  {POPULAR_COURIERS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#a0c4c0] mb-1.5">
                  Driver / Run Sheet Handover Notes
                </label>
                <input
                  type="text"
                  value={batchDispatchNotes}
                  onChange={(e) => setBatchDispatchNotes(e.target.value)}
                  placeholder="e.g. Handed over to evening pickup van..."
                  className="w-full px-3.5 py-2 bg-[#031413] border border-[#164e48] rounded-xl text-xs text-white"
                />
              </div>

              <div className="p-3 bg-[#26153b]/50 rounded-xl border border-[#9333ea]/40 text-xs text-[#e9d5ff]">
                All <strong>{selectedOrderIds.length}</strong> selected orders will be marked <strong>In-Transit</strong> and assigned sequential AWB waybill numbers if not already set.
              </div>
            </div>

            <div className="flex justify-end gap-3 px-6 py-4 border-t border-[#164e48] bg-[#0c2e2a]">
              <button
                type="button"
                onClick={() => setBatchDispatchModal(false)}
                className="px-4 py-2 border border-[#164e48] rounded-xl text-xs text-[#a0c4c0]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={batchDispatchMutation.isPending}
                onClick={() =>
                  batchDispatchMutation.mutate({
                    orderIds: selectedOrderIds,
                    courier: batchCourierName,
                    notes: batchDispatchNotes,
                  })
                }
                className="px-4 py-2 bg-gradient-to-r from-[#9333ea] to-[#7e22ce] text-white rounded-xl text-xs font-bold shadow-lg"
              >
                {batchDispatchMutation.isPending
                  ? 'Dispatching...'
                  : `Dispatch ${selectedOrderIds.length} Orders Now`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: Single Order Courier Dispatch ─────────────────────────── */}
      {dispatchModal && selectedOrder && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-md z-50 flex items-center justify-center p-4 no-print">
          <div className="bg-[#082321] rounded-2xl shadow-2xl border border-[#164e48] max-w-md w-full overflow-hidden text-white">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#164e48] bg-[#0c2e2a]">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-[#26153b] border border-[#9333ea]/40 rounded-xl text-[#c084fc]">
                  <Truck size={20} />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white">
                    Dispatch Order #{selectedOrder.order_number}
                  </h3>
                  <p className="text-xs text-[#7aa5a0]">
                    Assign courier service & AWB tracking number
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="text-[#7aa5a0] hover:text-white p-1.5 rounded-lg hover:bg-[#12423c]"
                onClick={() => setDispatchModal(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#a0c4c0] mb-1.5">
                  Courier Partner / Vehicle Fleet
                </label>
                <select
                  className="w-full px-3.5 py-2.5 bg-[#031413] border border-[#164e48] rounded-xl text-sm text-white"
                  value={courierName}
                  onChange={(e) => setCourierName(e.target.value)}
                >
                  {POPULAR_COURIERS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-[#a0c4c0]">
                    Tracking / Waybill Number (AWB)
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setTrackingNumber(
                        `AWB-${Math.floor(1000000 + Math.random() * 8999999)}`
                      )
                    }
                    className="text-[11px] text-[#38d4c5] hover:underline"
                  >
                    Auto-Generate AWB
                  </button>
                </div>
                <input
                  type="text"
                  className="w-full px-3.5 py-2.5 bg-[#031413] border border-[#164e48] rounded-xl text-sm text-white font-mono"
                  placeholder="e.g. PRX-8849201"
                  value={trackingNumber}
                  onChange={(e) => setTrackingNumber(e.target.value)}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#a0c4c0] mb-1.5">
                  Rider / Carton Handover Notes
                </label>
                <input
                  type="text"
                  className="w-full px-3.5 py-2 bg-[#031413] border border-[#164e48] rounded-xl text-xs text-white"
                  placeholder="Optional rider name, vehicle # or carton count..."
                  value={dispatchNotes}
                  onChange={(e) => setDispatchNotes(e.target.value)}
                />
              </div>
            </div>

            <div className="flex justify-end gap-3 px-6 py-4 border-t border-[#164e48] bg-[#0c2e2a]">
              <button
                type="button"
                className="px-4 py-2 border border-[#164e48] rounded-xl text-sm font-medium text-[#a0c4c0] bg-[#082321]"
                onClick={() => setDispatchModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="px-4 py-2 bg-gradient-to-r from-[#9333ea] to-[#7e22ce] text-white rounded-xl text-sm font-semibold shadow-lg"
                disabled={dispatchMutation.isPending}
                onClick={() =>
                  dispatchMutation.mutate({
                    orderId: selectedOrder.id,
                    tracking: {
                      courier_name: courierName,
                      tracking_number: trackingNumber,
                      dispatch_notes: dispatchNotes,
                    },
                  })
                }
              >
                {dispatchMutation.isPending ? 'Dispatching...' : 'Confirm Courier Dispatch'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: Update Logistics / Reschedule / Delivery Attempt ──────── */}
      {logisticsModal && selectedOrder && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-md z-50 flex items-center justify-center p-4 no-print">
          <div className="bg-[#082321] rounded-2xl shadow-2xl border border-[#164e48] max-w-md w-full overflow-hidden text-white">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#164e48] bg-[#0c2e2a]">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-[#2a240c] border border-amber-400/40 rounded-xl text-amber-300">
                  <CalendarClock size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">
                    Logistics & Delivery Attempt Log
                  </h3>
                  <p className="text-xs text-[#7aa5a0]">
                    Order #{selectedOrder.order_number} • {selectedOrder.customer?.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLogisticsModal(false)}
                className="text-[#7aa5a0] hover:text-white p-1"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                    Courier Partner
                  </label>
                  <select
                    value={logCourierName}
                    onChange={(e) => setLogCourierName(e.target.value)}
                    className="w-full px-3 py-2 bg-[#031413] border border-[#164e48] rounded-xl text-xs text-white"
                  >
                    {POPULAR_COURIERS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                    AWB / Tracking #
                  </label>
                  <input
                    type="text"
                    value={logTrackingNumber}
                    onChange={(e) => setLogTrackingNumber(e.target.value)}
                    className="w-full px-3 py-2 bg-[#031413] border border-[#164e48] rounded-xl text-xs text-white font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                    Expected Delivery Date
                  </label>
                  <input
                    type="date"
                    value={logEtaDate}
                    onChange={(e) => setLogEtaDate(e.target.value)}
                    className="w-full px-3 py-2 bg-[#031413] border border-[#164e48] rounded-xl text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                    Recipient Phone
                  </label>
                  <input
                    type="text"
                    value={logPhone}
                    onChange={(e) => setLogPhone(e.target.value)}
                    className="w-full px-3 py-2 bg-[#031413] border border-[#164e48] rounded-xl text-xs text-white font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                  Destination Address
                </label>
                <input
                  type="text"
                  value={logAddress}
                  onChange={(e) => setLogAddress(e.target.value)}
                  className="w-full px-3 py-2 bg-[#031413] border border-[#164e48] rounded-xl text-xs text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                  Delivery Attempt / Rider Status Note
                </label>
                <textarea
                  rows={2}
                  value={logAttemptNote}
                  onChange={(e) => setLogAttemptNote(e.target.value)}
                  placeholder="e.g. Rider called customer — requested delivery after 3:00 PM..."
                  className="w-full px-3 py-2 bg-[#031413] border border-[#164e48] rounded-xl text-xs text-white"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 px-6 py-4 border-t border-[#164e48] bg-[#0c2e2a]">
              <button
                type="button"
                onClick={() => setLogisticsModal(false)}
                className="px-4 py-2 border border-[#164e48] rounded-xl text-xs text-[#a0c4c0]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={logisticsMutation.isPending}
                onClick={() =>
                  logisticsMutation.mutate({
                    orderId: selectedOrder.id,
                    data: {
                      courier_name: logCourierName,
                      tracking_number: logTrackingNumber,
                      expected_delivery_date: logEtaDate,
                      delivery_address: logAddress,
                      contact_phone: logPhone,
                      attempt_note: logAttemptNote,
                    },
                  })
                }
                className="px-4 py-2 bg-[#10b981] hover:bg-[#059669] text-[#021110] rounded-xl text-xs font-bold"
              >
                Save Logistics Update
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: Confirm Proof of Delivery (POD) & Settle Invoice ──────── */}
      {deliverModal && selectedOrder && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-md z-50 flex items-center justify-center p-4 no-print">
          <div className="bg-[#082321] rounded-2xl shadow-2xl border border-[#164e48] max-w-md w-full overflow-hidden text-white">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#164e48] bg-[#0c2e2a]">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-[#092920] border border-[#059669]/40 rounded-xl text-[#34d399]">
                  <FileText size={20} />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white">
                    Confirm POD & Settle Invoice
                  </h3>
                  <p className="text-xs text-[#7aa5a0]">
                    Order #{selectedOrder.order_number} • {selectedOrder.customer?.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="text-[#7aa5a0] hover:text-white p-1.5 rounded-lg hover:bg-[#12423c]"
                onClick={() => setDeliverModal(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="p-4 bg-[#061e1c] rounded-xl border border-[#164e48] space-y-1.5 text-xs font-mono">
                <div className="flex justify-between text-[#a0c4c0]">
                  <span className="font-sans">Order Grand Total:</span>
                  <span className="font-semibold text-white">
                    LKR {formatCurrency(selectedOrder.grand_total)}
                  </span>
                </div>
                <div className="flex justify-between text-[#34d399]">
                  <span className="font-sans">Advance Paid Already:</span>
                  <span className="font-semibold">
                    LKR {formatCurrency(selectedOrder.advance_paid)}
                  </span>
                </div>
                <div className="flex justify-between text-[#fbbf24] text-sm font-bold pt-2 border-t border-[#164e48]">
                  <span className="font-sans">COD Balance to Remit:</span>
                  <span>LKR {formatCurrency(selectedOrder.balance_amount)}</span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                  COD / Final Payment Collected (LKR)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max={selectedOrder.balance_amount}
                  className="w-full px-3.5 py-2.5 bg-[#031413] border border-[#164e48] rounded-xl text-sm font-bold font-mono text-[#38d4c5]"
                  value={deliveryPaymentAmount}
                  onChange={(e) => setDeliveryPaymentAmount(Number(e.target.value))}
                />
              </div>

              {deliveryPaymentAmount > 0 && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                      Settlement Mode
                    </label>
                    <select
                      className="w-full px-3 py-2 bg-[#031413] border border-[#164e48] rounded-xl text-xs text-white"
                      value={deliveryPaymentMethod}
                      onChange={(e) => setDeliveryPaymentMethod(e.target.value)}
                    >
                      <option value="cash">Courier COD Cash</option>
                      <option value="bank_transfer">Courier Bank Remittance</option>
                      <option value="card">Card POS</option>
                      <option value="cheque">Cheque</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                      POD / Receipt Ref #
                    </label>
                    <input
                      type="text"
                      className="w-full px-3 py-2 bg-[#031413] border border-[#164e48] rounded-xl text-xs text-white font-mono"
                      value={deliveryPaymentRef}
                      onChange={(e) => setDeliveryPaymentRef(e.target.value)}
                    />
                  </div>
                </div>
              )}

              <div className="p-3 bg-[#092920] rounded-xl text-xs text-[#a7f3d0] border border-[#059669]/40">
                Confirming POD deducts physical warehouse stock, releases reserved allocation, and posts an official Sales Invoice.
              </div>
            </div>

            <div className="flex justify-end gap-3 px-6 py-4 border-t border-[#164e48] bg-[#0c2e2a]">
              <button
                type="button"
                className="px-4 py-2 border border-[#164e48] rounded-xl text-sm font-medium text-[#a0c4c0] bg-[#082321]"
                onClick={() => setDeliverModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="px-4 py-2 bg-gradient-to-r from-[#10b981] to-[#059669] text-white rounded-xl text-sm font-semibold shadow-lg"
                disabled={deliverMutation.isPending}
                onClick={() =>
                  deliverMutation.mutate({
                    orderId: selectedOrder.id,
                    payment: {
                      amount: deliveryPaymentAmount,
                      payment_method: deliveryPaymentMethod,
                      payment_reference: deliveryPaymentRef,
                    },
                  })
                }
              >
                {deliverMutation.isPending ? 'Posting POD...' : 'Confirm POD & Post Invoice'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: Inspect Order & Waybill Details ───────────────────────── */}
      {viewDetailsModal && selectedOrder && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-md z-50 flex items-center justify-center p-4 no-print">
          <div className="bg-[#082321] rounded-2xl shadow-2xl border border-[#164e48] max-w-2xl w-full max-h-[90vh] overflow-y-auto text-white">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#164e48] bg-[#0c2e2a]">
              <div>
                <h3 className="text-lg font-bold font-mono">
                  {selectedOrder.order_number} • {selectedOrder.tracking_number || 'NO-AWB'}
                </h3>
                <p className="text-xs text-[#7aa5a0]">
                  {selectedOrder.customer?.name} • {selectedOrder.courier_name}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handlePrintWaybill(selectedOrder)}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[#0a2f2b] text-[#38d4c5] border border-[#164e48] flex items-center gap-1"
                >
                  <Printer size={13} /> Print Waybill
                </button>
                <button
                  type="button"
                  onClick={() => setViewDetailsModal(false)}
                  className="text-[#7aa5a0] hover:text-white p-1"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-4 p-4 rounded-xl bg-[#041917] border border-[#164e48] text-xs">
                <div>
                  <span className="text-[#7aa5a0] block">Recipient:</span>
                  <strong className="text-white text-sm">{selectedOrder.customer?.name}</strong>
                  <div className="text-[#38d4c5] font-mono mt-0.5">
                    {selectedOrder.contact_phone || selectedOrder.customer?.phone}
                  </div>
                  <div className="text-[#a0c4c0] mt-1">{selectedOrder.delivery_address}</div>
                </div>
                <div>
                  <span className="text-[#7aa5a0] block">Courier & Invoice:</span>
                  <strong className="text-[#c084fc]">{selectedOrder.courier_name}</strong>
                  <div className="font-mono text-white mt-0.5">
                    AWB: {selectedOrder.tracking_number || 'N/A'}
                  </div>
                  {selectedOrder.sales_invoice_id && (
                    <div className="font-mono text-[#34d399] font-bold mt-1">
                      Invoice: {selectedOrder.sales_invoice_id}
                    </div>
                  )}
                </div>
              </div>

              <div className="border border-[#164e48] rounded-xl overflow-hidden">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#041917] text-[#7aa5a0] uppercase">
                    <tr>
                      <th className="p-2.5">SKU</th>
                      <th className="p-2.5">Product</th>
                      <th className="p-2.5 text-center">Qty</th>
                      <th className="p-2.5 text-right">Line Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#164e48]/50">
                    {(selectedOrder.items || []).map((it, idx) => (
                      <tr key={idx}>
                        <td className="p-2.5 font-mono text-[#38d4c5]">{it.variant?.sku}</td>
                        <td className="p-2.5">
                          {it.variant?.product?.name} — {it.variant?.variant_name}
                        </td>
                        <td className="p-2.5 text-center font-mono font-bold">
                          {it.ordered_quantity}
                        </td>
                        <td className="p-2.5 text-right font-mono">
                          LKR {formatCurrency(it.line_total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {selectedOrder.notes && (
                <div className="p-3 rounded-xl bg-[#041917] border border-[#164e48] text-xs text-[#a0c4c0]">
                  <strong className="text-[#38d4c5] block mb-0.5">Delivery & Audit Log:</strong>
                  {selectedOrder.notes}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: Record Payment ────────────────────────────────────────── */}
      {paymentModal && selectedOrder && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-md z-50 flex items-center justify-center p-4 no-print">
          <div className="bg-[#082321] rounded-2xl shadow-2xl border border-[#164e48] max-w-md w-full overflow-hidden text-white">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#164e48] bg-[#0c2e2a]">
              <h3 className="text-base font-bold">
                Record COD / Advance Payment ({selectedOrder.order_number})
              </h3>
              <button
                type="button"
                onClick={() => setPaymentModal(false)}
                className="text-[#7aa5a0] hover:text-white p-1"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                  Amount (LKR)
                </label>
                <input
                  type="number"
                  value={extraPaymentAmount}
                  onChange={(e) => setExtraPaymentAmount(Number(e.target.value))}
                  className="w-full px-3.5 py-2 bg-[#031413] border border-[#164e48] rounded-xl text-sm font-mono font-bold text-[#38d4c5]"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 px-6 py-4 border-t border-[#164e48] bg-[#0c2e2a]">
              <button
                type="button"
                onClick={() => setPaymentModal(false)}
                className="px-4 py-2 border border-[#164e48] rounded-xl text-xs text-[#a0c4c0]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() =>
                  paymentMutation.mutate({
                    orderId: selectedOrder.id,
                    payment: {
                      amount: extraPaymentAmount,
                      payment_method: extraPaymentMethod,
                      payment_reference: extraPaymentRef,
                    },
                  })
                }
                className="px-4 py-2 bg-[#10b981] text-[#021110] rounded-xl text-xs font-bold"
              >
                Save Payment
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════
          PRINTABLE 1: SINGLE ORDER COURIER WAYBILL & POD SLIP
      ═══════════════════════════════════════════════════════════════════ */}
      {printOrder && (
        <div id="customer-order-waybill-printable" className="hidden">
          <div style={{ fontFamily: 'Inter, sans-serif', color: '#000', padding: '8px' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                borderBottom: '2px solid #000',
                paddingBottom: '12px',
                marginBottom: '16px',
              }}
            >
              <div>
                <h1 style={{ fontSize: '22px', fontWeight: 800, margin: 0 }}>
                  BABY BLOOM ERP — COURIER WAYBILL & POD SLIP
                </h1>
                <p style={{ fontSize: '12px', margin: '4px 0 0' }}>
                  Dispatch Branch: {printOrder.branch?.name || 'Main Flagship Store - Colombo 03'}
                </p>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '18px', fontWeight: 800, fontFamily: 'monospace' }}>
                  AWB: {printOrder.tracking_number || printOrder.order_number}
                </div>
                <div style={{ fontSize: '12px', fontFamily: 'monospace' }}>
                  Order: {printOrder.order_number}
                </div>
              </div>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '16px',
                marginBottom: '16px',
                border: '1px solid #000',
                padding: '12px',
              }}
            >
              <div>
                <strong style={{ fontSize: '11px', textTransform: 'uppercase' }}>
                  RECIPIENT DETAILS:
                </strong>
                <div style={{ fontSize: '15px', fontWeight: 700, marginTop: '4px' }}>
                  {printOrder.customer?.name}
                </div>
                <div style={{ fontSize: '12px', marginTop: '2px' }}>
                  Address: {printOrder.delivery_address || 'Store Pickup'}
                </div>
                <div style={{ fontSize: '12px', fontWeight: 700, marginTop: '2px' }}>
                  Phone: {printOrder.contact_phone || printOrder.customer?.phone}
                </div>
              </div>
              <div>
                <strong style={{ fontSize: '11px', textTransform: 'uppercase' }}>
                  COURIER & COD COLLECTION:
                </strong>
                <div style={{ fontSize: '13px', marginTop: '4px' }}>
                  Courier Partner: <strong>{printOrder.courier_name || printOrder.delivery_type}</strong>
                </div>
                <div
                  style={{
                    marginTop: '8px',
                    padding: '6px 10px',
                    border: '2px solid #000',
                    fontSize: '14px',
                    fontWeight: 800,
                  }}
                >
                  COD TO COLLECT: LKR {formatCurrency(printOrder.balance_amount)}
                </div>
              </div>
            </div>

            <table
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                fontSize: '12px',
                marginBottom: '16px',
              }}
            >
              <thead>
                <tr style={{ borderBottom: '2px solid #000', textAlign: 'left' }}>
                  <th style={{ padding: '6px' }}>SKU</th>
                  <th style={{ padding: '6px' }}>Item Description</th>
                  <th style={{ padding: '6px', textAlign: 'right' }}>Qty</th>
                  <th style={{ padding: '6px', textAlign: 'right' }}>Line Total</th>
                </tr>
              </thead>
              <tbody>
                {(printOrder.items || []).map((item, idx) => (
                  <tr key={idx} style={{ borderBottom: '1px solid #ccc' }}>
                    <td style={{ padding: '6px', fontFamily: 'monospace' }}>
                      {item.variant?.sku}
                    </td>
                    <td style={{ padding: '6px' }}>
                      {item.variant?.product?.name} — {item.variant?.variant_name}
                    </td>
                    <td style={{ padding: '6px', textAlign: 'right', fontWeight: 700 }}>
                      {item.ordered_quantity}
                    </td>
                    <td style={{ padding: '6px', textAlign: 'right' }}>
                      {formatCurrency(item.line_total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div style={{ marginTop: '28px', fontSize: '12px' }}>
              <p>
                Recipient Name & Signature: ____________________________________ &nbsp;&nbsp; Date/Time: ___________________
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════
          PRINTABLE 2: COURIER DRIVER HANDOVER RUN SHEET / DISPATCH MANIFEST
      ═══════════════════════════════════════════════════════════════════ */}
      {!printOrder && (
        <div id="customer-orders-register-printable" className="hidden">
          <div style={{ fontFamily: 'Inter, sans-serif', color: '#000', padding: '8px' }}>
            <h1 style={{ fontSize: '20px', fontWeight: 800, margin: '0 0 4px' }}>
              BABY BLOOM ERP — COURIER HANDOVER RUN SHEET & DISPATCH MANIFEST
            </h1>
            <p style={{ fontSize: '12px', margin: '0 0 12px' }}>
              Courier Filter: <strong>{manifestCourierFilter || 'All Courier Partners'}</strong> • Generated:{' '}
              {new Date().toLocaleString()} • Total Shipments: {manifestOrdersToPrint.length}
            </p>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
              <thead>
                <tr style={{ borderBottom: '2px solid #000', textAlign: 'left' }}>
                  <th style={{ padding: '5px' }}>AWB #</th>
                  <th style={{ padding: '5px' }}>Order #</th>
                  <th style={{ padding: '5px' }}>Courier</th>
                  <th style={{ padding: '5px' }}>Recipient & Phone</th>
                  <th style={{ padding: '5px' }}>Delivery Address</th>
                  <th style={{ padding: '5px' }}>Status</th>
                  <th style={{ padding: '5px', textAlign: 'right' }}>COD Collectible</th>
                </tr>
              </thead>
              <tbody>
                {manifestOrdersToPrint.map((o) => (
                  <tr key={o.id} style={{ borderBottom: '1px solid #ccc' }}>
                    <td style={{ padding: '5px', fontFamily: 'monospace', fontWeight: 700 }}>
                      {o.tracking_number || 'PENDING'}
                    </td>
                    <td style={{ padding: '5px', fontFamily: 'monospace' }}>
                      {o.order_number}
                    </td>
                    <td style={{ padding: '5px' }}>
                      {o.courier_name || o.delivery_type}
                    </td>
                    <td style={{ padding: '5px' }}>
                      {o.customer?.name} ({o.contact_phone || o.customer?.phone})
                    </td>
                    <td style={{ padding: '5px' }}>{o.delivery_address || 'Store Pickup'}</td>
                    <td style={{ padding: '5px', textTransform: 'uppercase' }}>
                      {o.order_status}
                    </td>
                    <td style={{ padding: '5px', textAlign: 'right', fontWeight: 700 }}>
                      LKR {formatCurrency(o.balance_amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ marginTop: '28px', fontSize: '12px' }}>
              <p>
                Dispatch Officer Signature: ___________________________ &nbsp;&nbsp; Courier Driver / Rider Signature: ___________________________
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default OrderDeliveryPage

