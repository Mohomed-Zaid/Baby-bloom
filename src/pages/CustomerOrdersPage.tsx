import { useState, useEffect, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  Package,
  Truck,
  CheckCircle2,
  Clock,
  Plus,
  Search,
  Filter,
  Eye,
  Send,
  XCircle,
  FileText,
  MapPin,
  Phone,
  RefreshCw,
  X,
  AlertCircle,
  TrendingUp,
  Printer,
  Download,
  Boxes,
  CreditCard,
  Layers,
  ShoppingCart,
  ArrowRightLeft,
  CheckCheck,
  Sparkles,
  DollarSign,
  ShieldCheck,
  UserPlus,
} from 'lucide-react'
import {
  fetchCustomerOrders,
  createCustomerOrder,
  updateCustomerOrderStatus,
  recordOrderPayment,
  dispatchCustomerOrder,
  deliverCustomerOrder,
  cancelCustomerOrder,
  fetchBranchesLookup,
  fetchCustomersLookup,
  fetchVariantsLookup,
} from '../services/orderService'
import type {
  CustomerOrder,
  CustomerOrderFilterState,
  OrderStatus,
  DeliveryType,
  PricingTier,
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

type WorkspaceTab = 'orders' | 'delivery' | 'allocations' | 'cod-ledger'

const formatCurrency = (val: number) =>
  new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val || 0)

export function CustomerOrdersPage() {
  const queryClient = useQueryClient()
  const location = useLocation()
  const navigate = useNavigate()

  const isDeliveryRoute = location.pathname.includes('order-delivery')
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(
    isDeliveryRoute ? 'delivery' : 'orders'
  )

  useEffect(() => {
    if (location.pathname.includes('order-delivery')) {
      setActiveTab('delivery')
    } else if (location.pathname.includes('customer-orders')) {
      setActiveTab('orders')
    }
  }, [location.pathname])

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

  // Selected order state for modals & printing
  const [selectedOrder, setSelectedOrder] = useState<CustomerOrder | null>(null)
  const [printOrder, setPrintOrder] = useState<CustomerOrder | null>(null)
  const [viewDetailsModal, setViewDetailsModal] = useState(false)
  const [dispatchModal, setDispatchModal] = useState(false)
  const [deliverModal, setDeliverModal] = useState(false)
  const [cancelModal, setCancelModal] = useState(false)
  const [paymentModal, setPaymentModal] = useState(false)
  const [quickOrderModal, setQuickOrderModal] = useState(false)

  // Dispatch modal form
  const [courierName, setCourierName] = useState('PromptX Courier')
  const [trackingNumber, setTrackingNumber] = useState('')
  const [dispatchNotes, setDispatchNotes] = useState('')

  // Deliver modal form
  const [deliveryPaymentAmount, setDeliveryPaymentAmount] = useState<number>(0)
  const [deliveryPaymentMethod, setDeliveryPaymentMethod] = useState('cash')
  const [deliveryPaymentRef, setDeliveryPaymentRef] = useState('')

  // Record Advance / Balance Payment modal form
  const [extraPaymentAmount, setExtraPaymentAmount] = useState<number>(0)
  const [extraPaymentMethod, setExtraPaymentMethod] = useState('cash')
  const [extraPaymentRef, setExtraPaymentRef] = useState('')

  // Cancel modal form
  const [cancelReason, setCancelReason] = useState('')

  // Quick Create Order modal form
  const [qoCustomerId, setQoCustomerId] = useState('')
  const [qoBranchId, setQoBranchId] = useState('branch-colombo')
  const [qoDeliveryType, setQoDeliveryType] = useState<DeliveryType>('courier')
  const [qoCourierName, setQoCourierName] = useState('PromptX Courier')
  const [qoTrackingNumber, setQoTrackingNumber] = useState('')
  const [qoAddress, setQoAddress] = useState('')
  const [qoPhone, setQoPhone] = useState('')
  const [qoExpectedDate, setQoExpectedDate] = useState(() =>
    new Date(Date.now() + 2 * 86400000).toISOString().split('T')[0]!
  )
  const [qoAdvancePaid, setQoAdvancePaid] = useState<number>(0)
  const [qoNotes, setQoNotes] = useState('')
  const [qoSelectedVariantId, setQoSelectedVariantId] = useState('')
  const [qoLines, setQoLines] = useState<
    Array<{
      product_variant_id: string
      variant_name: string
      sku: string
      ordered_quantity: number
      unit_price: number
      discount_amount: number
      line_total: number
    }>
  >([])

  // Lookups
  const { data: branches = [] } = useQuery({
    queryKey: ['lookup', 'branches'],
    queryFn: fetchBranchesLookup,
  })

  const { data: customers = [] } = useQuery({
    queryKey: ['lookup', 'customers'],
    queryFn: fetchCustomersLookup,
  })

  const { data: variants = [] } = useQuery({
    queryKey: ['lookup', 'variants', 'loc-floor-col'],
    queryFn: () => fetchVariantsLookup('loc-floor-col'),
  })

  // Fetch orders
  const {
    data: orders = [],
    isLoading,
    refetch,
    isRefetching,
  } = useQuery({
    queryKey: ['customer-orders', filters],
    queryFn: () => fetchCustomerOrders(filters),
  })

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
      notify(`Order updated to ${vars.status.toUpperCase()}!`)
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
      notify(`Order${orderNum} dispatched & marked In-Transit with ${courierName}!`)
    },
    onError: (err: Error) => notify('Dispatch failed: ' + err.message, true),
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
        `Order delivered & stock deducted! Sales Invoice #${data.invoice_number} generated.`
      )
    },
    onError: (err: Error) => notify('Delivery failed: ' + err.message, true),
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
        `Payment recorded! New Advance Total: LKR ${formatCurrency(data.advance_paid)} (Balance: LKR ${formatCurrency(data.balance_amount)})`
      )
    },
    onError: (err: Error) => notify('Payment failed: ' + err.message, true),
  })

  const cancelMutation = useMutation({
    mutationFn: ({ orderId, reason }: { orderId: string; reason: string }) =>
      cancelCustomerOrder(orderId, reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customer-orders'] })
      queryClient.invalidateQueries({ queryKey: ['current-stock'] })
      setCancelModal(false)
      setSelectedOrder(null)
      notify('Customer order cancelled and reserved inventory released.')
    },
    onError: (err: Error) => notify('Cancellation failed: ' + err.message, true),
  })

  const quickCreateMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) => createCustomerOrder(payload),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['customer-orders'] })
      queryClient.invalidateQueries({ queryKey: ['current-stock'] })
      setQuickOrderModal(false)
      setQoLines([])
      setQoAdvancePaid(0)
      setQoNotes('')
      notify(`Order #${data.order_number} booked & stock reserved!`)
    },
    onError: (err: Error) => notify('Failed to book order: ' + err.message, true),
  })

  const handleOpenDispatch = (order: CustomerOrder) => {
    setSelectedOrder(order)
    setCourierName(order.courier_name || 'PromptX Courier')
    setTrackingNumber(
      order.tracking_number || `PRX-${Math.floor(1000000 + Math.random() * 8999999)}`
    )
    setDispatchNotes('')
    setDispatchModal(true)
  }

  const handleOpenDeliver = (order: CustomerOrder) => {
    setSelectedOrder(order)
    setDeliveryPaymentAmount(order.balance_amount)
    setDeliveryPaymentMethod('cash')
    setDeliveryPaymentRef(`RCP-${order.order_number.replace('ORD-', '')}`)
    setDeliverModal(true)
  }

  const handleOpenPayment = (order: CustomerOrder) => {
    setSelectedOrder(order)
    setExtraPaymentAmount(order.balance_amount > 0 ? order.balance_amount : 5000)
    setExtraPaymentMethod('cash')
    setExtraPaymentRef(`ADV-${Date.now().toString().slice(-5)}`)
    setPaymentModal(true)
  }

  const handleOpenCancel = (order: CustomerOrder) => {
    setSelectedOrder(order)
    setCancelReason('')
    setCancelModal(true)
  }

  const handlePrintWaybill = (order: CustomerOrder) => {
    setPrintOrder(order)
    setTimeout(() => {
      window.print()
    }, 120)
  }

  const handlePrintRegister = () => {
    setPrintOrder(null)
    setTimeout(() => {
      window.print()
    }, 120)
  }

  const handleExportCsv = () => {
    if (!orders || orders.length === 0) {
      notify('No customer orders to export.', true)
      return
    }
    const headers = [
      'Order Number',
      'Order Date',
      'Expected Delivery',
      'Customer Name',
      'Customer Code',
      'Phone',
      'Branch',
      'Status',
      'Delivery Mode',
      'Courier Partner',
      'Tracking / AWB #',
      'Items Count',
      'Grand Total (LKR)',
      'Advance Paid (LKR)',
      'COD Balance (LKR)',
      'Sales Invoice #',
    ]
    const rows = orders.map((o) => [
      o.order_number,
      o.order_date,
      o.expected_delivery_date || '',
      `"${(o.customer?.name || 'Walk-in').replace(/"/g, '""')}"`,
      o.customer?.customer_code || '',
      o.contact_phone || o.customer?.phone || '',
      `"${(o.branch?.name || '').replace(/"/g, '""')}"`,
      o.order_status,
      o.delivery_type,
      `"${(o.courier_name || '').replace(/"/g, '""')}"`,
      o.tracking_number || '',
      (o.items || []).reduce((sum, i) => sum + (i.ordered_quantity || 0), 0),
      o.grand_total.toFixed(2),
      o.advance_paid.toFixed(2),
      o.balance_amount.toFixed(2),
      o.sales_invoice_id || '',
    ])
    const csvContent =
      'data:text/csv;charset=utf-8,' +
      [headers.join(','), ...rows.map((e) => e.join(','))].join('\n')
    const encodedUri = encodeURI(csvContent)
    const link = document.createElement('a')
    link.setAttribute('href', encodedUri)
    link.setAttribute(
      'download',
      `baby-bloom-customer-orders-${new Date().toISOString().slice(0, 10)}.csv`
    )
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    notify(`Exported ${orders.length} customer orders to CSV.`)
  }

  // Quick Order helpers
  const handleQoCustomerSelect = (cid: string) => {
    setQoCustomerId(cid)
    const cust = customers.find((c) => c.id === cid)
    if (cust) {
      setQoAddress(cust.address || '')
      setQoPhone(cust.phone || '')
    }
  }

  const handleQoAddVariant = () => {
    if (!qoSelectedVariantId) {
      notify('Select a product to add to the booking', true)
      return
    }
    const v = variants.find((item) => item.id === qoSelectedVariantId)
    if (!v) return
    const existingIdx = qoLines.findIndex((l) => l.product_variant_id === v.id)
    if (existingIdx >= 0) {
      const updated = [...qoLines]
      const item = updated[existingIdx]!
      const nextQty = item.ordered_quantity + 1
      updated[existingIdx] = {
        ...item,
        ordered_quantity: nextQty,
        line_total: Math.max(0, nextQty * item.unit_price - item.discount_amount),
      }
      setQoLines(updated)
    } else {
      setQoLines([
        ...qoLines,
        {
          product_variant_id: v.id,
          variant_name: `${v.product?.name ? v.product.name + ' — ' : ''}${v.variant_name}`,
          sku: v.sku,
          ordered_quantity: 1,
          unit_price: v.retail_price,
          discount_amount: 0,
          line_total: v.retail_price,
        },
      ])
    }
    setQoSelectedVariantId('')
  }

  const qoSubtotal = useMemo(
    () => qoLines.reduce((acc, l) => acc + l.ordered_quantity * l.unit_price, 0),
    [qoLines]
  )
  const qoDiscount = useMemo(
    () => qoLines.reduce((acc, l) => acc + l.discount_amount, 0),
    [qoLines]
  )
  const qoGrandTotal = Math.max(0, qoSubtotal - qoDiscount)
  const qoBalance = Math.max(0, qoGrandTotal - qoAdvancePaid)

  const handleSubmitQuickOrder = () => {
    if (!qoCustomerId) {
      notify('Please select a customer', true)
      return
    }
    if (qoLines.length === 0) {
      notify('Please add at least one product line', true)
      return
    }
    quickCreateMutation.mutate({
      branch_id: qoBranchId,
      warehouse_id: 'wh-colombo-main',
      stock_location_id: 'loc-floor-col',
      customer_id: qoCustomerId,
      delivery_type: qoDeliveryType,
      courier_name: qoDeliveryType === 'courier' ? qoCourierName : null,
      tracking_number:
        qoDeliveryType === 'courier'
          ? qoTrackingNumber || `PRX-${Math.floor(1000000 + Math.random() * 8999999)}`
          : null,
      delivery_address: qoAddress,
      contact_phone: qoPhone,
      expected_delivery_date: qoExpectedDate,
      pricing_tier: 'retail' as PricingTier,
      subtotal: qoSubtotal,
      discount_total: qoDiscount,
      grand_total: qoGrandTotal,
      advance_paid: qoAdvancePaid,
      balance_amount: qoBalance,
      notes: qoNotes,
      items: qoLines,
    })
  }

  // Summary Metrics
  const totalCount = orders.length
  const readyForDispatchOrders = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.order_status === 'pending' ||
          o.order_status === 'confirmed' ||
          o.order_status === 'processing'
      ),
    [orders]
  )
  const inTransitOrders = useMemo(
    () => orders.filter((o) => o.order_status === 'dispatched'),
    [orders]
  )
  const deliveredOrders = useMemo(
    () => orders.filter((o) => o.order_status === 'delivered'),
    [orders]
  )

  const pendingCount = readyForDispatchOrders.length
  const inTransitCount = inTransitOrders.length
  const deliveredCount = deliveredOrders.length
  const totalValue = orders
    .filter((o) => o.order_status !== 'cancelled')
    .reduce((acc, o) => acc + (o.grand_total || 0), 0)
  const totalAdvanceCollected = orders
    .filter((o) => o.order_status !== 'cancelled')
    .reduce((acc, o) => acc + (o.advance_paid || 0), 0)
  const totalCodReceivable = orders
    .filter((o) => o.order_status !== 'cancelled' && o.order_status !== 'delivered')
    .reduce((acc, o) => acc + (o.balance_amount || 0), 0)

  // Flattened Reserved Stock Allocations for Tab 3
  const reservedAllocations = useMemo(() => {
    const list: Array<{
      order_id: string
      order_number: string
      order_date: string
      order_status: OrderStatus
      customer_name: string
      branch_name: string
      product_name: string
      variant_name: string
      sku: string
      reserved_qty: number
      unit_price: number
      line_total: number
      order_ref: CustomerOrder
    }> = []

    for (const o of orders) {
      if (o.order_status === 'cancelled' || o.order_status === 'delivered') continue
      for (const item of o.items || []) {
        list.push({
          order_id: o.id,
          order_number: o.order_number,
          order_date: o.order_date,
          order_status: o.order_status,
          customer_name: o.customer?.name || 'Walk-in Customer',
          branch_name: o.branch?.name || 'Main Flagship Store',
          product_name: item.variant?.product?.name || 'Baby Care Item',
          variant_name: item.variant?.variant_name || 'Standard Variant',
          sku: item.variant?.sku || 'SKU-N/A',
          reserved_qty: item.allocated_quantity ?? item.ordered_quantity,
          unit_price: item.unit_price,
          line_total: item.line_total,
          order_ref: o,
        })
      }
    }
    return list
  }, [orders])

  const totalReservedUnits = useMemo(
    () => reservedAllocations.reduce((sum, r) => sum + r.reserved_qty, 0),
    [reservedAllocations]
  )

  const getStatusBadge = (status: OrderStatus) => {
    switch (status) {
      case 'confirmed':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#0d2f40] text-[#38bdf8] border border-[#0284c7]/40 shadow-sm">
            <span className="w-1.5 h-1.5 rounded-full bg-[#38bdf8] animate-pulse" />
            Confirmed
          </span>
        )
      case 'processing':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#2a240c] text-[#facc15] border border-[#ca8a04]/40 shadow-sm">
            <Clock size={12} /> Packed & Ready
          </span>
        )
      case 'dispatched':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#26153b] text-[#c084fc] border border-[#9333ea]/40 shadow-sm">
            <Truck size={12} /> In Transit
          </span>
        )
      case 'delivered':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#092920] text-[#34d399] border border-[#059669]/40 shadow-sm">
            <CheckCircle2 size={12} /> Delivered
          </span>
        )
      case 'cancelled':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#290d13] text-[#f87171] border border-[#dc2626]/40 shadow-sm">
            <XCircle size={12} /> Cancelled
          </span>
        )
      case 'pending':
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
            onClick={() => setActiveTab('orders')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              activeTab === 'orders'
                ? 'bg-[#10b981] text-[#021110] shadow-sm'
                : 'text-[#8fa89e] hover:text-white hover:bg-[#0c2e2a]'
            }`}
          >
            <Package size={14} /> Customer Orders Register
          </Link>
          <Link
            to="/inventory/order-delivery"
            onClick={() => setActiveTab('delivery')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              activeTab === 'delivery'
                ? 'bg-[#10b981] text-[#021110] shadow-sm'
                : 'text-[#8fa89e] hover:text-white hover:bg-[#0c2e2a]'
            }`}
          >
            <Truck size={14} /> Order Delivery & Dispatch Board
          </Link>
          <Link
            to="/sales/new-order"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#38d4c5] bg-[#0a2e2a] border border-[#164e48] hover:bg-[#12423c] transition-all"
          >
            <Plus size={14} /> Full Order Booking Terminal
          </Link>
          <Link
            to="/inventory/current-stock"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#8fa89e] hover:text-white hover:bg-[#0c2e2a] transition-all"
          >
            <Boxes size={14} /> Current Stock & Reservations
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

        <div className="flex items-center gap-2 text-[11px] font-mono text-[#7aa5a0]">
          <span className="px-2 py-0.5 rounded bg-[#082824] border border-[#164e48] text-[#38d4c5]">
            Reserved Units: {totalReservedUnits}
          </span>
          <span className="px-2 py-0.5 rounded bg-[#082824] border border-[#164e48] text-amber-300">
            Active COD: LKR {formatCurrency(totalCodReceivable)}
          </span>
        </div>
      </div>

      {/* ── Page Header ─────────────────────────────────────────────────── */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#164e48] pb-6 no-print">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-[#0a2f2b] border border-[#164e48] rounded-xl text-[#38d4c5] shadow-inner">
            {activeTab === 'delivery' ? (
              <Truck className="w-8 h-8" />
            ) : (
              <Package className="w-8 h-8" />
            )}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-white">
                {activeTab === 'delivery'
                  ? 'Order Delivery & Courier Dispatch Command'
                  : 'Customer Orders & Delivery Management'}
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#113e3a] text-[#38d4c5] border border-[#164e48]">
                {activeTab === 'delivery' ? 'Courier & COD Hub' : 'Fulfillment Hub'}
              </span>
            </div>
            <p className="text-sm text-[#7aa5a0] mt-0.5">
              Manage advance customer bookings, reserved warehouse stock, courier AWB waybills, and COD invoice settlement
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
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
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#164e48] rounded-xl text-xs font-semibold text-[#a0c4c0] bg-[#0c2e2a] hover:bg-[#12423c] hover:text-white transition-colors"
          >
            <Download size={14} className="text-[#38d4c5]" />
            Export CSV
          </button>

          <button
            type="button"
            onClick={handlePrintRegister}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#164e48] rounded-xl text-xs font-semibold text-[#a0c4c0] bg-[#0c2e2a] hover:bg-[#12423c] hover:text-white transition-colors"
          >
            <Printer size={14} className="text-[#38d4c5]" />
            Print Register
          </button>

          <button
            type="button"
            onClick={() => setQuickOrderModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0c2e2a] hover:bg-[#144742] text-[#38d4c5] border border-[#2dd4bf]/40 rounded-xl text-xs font-bold transition-all"
          >
            <Sparkles size={15} />
            Quick Book Order
          </button>

          <Link
            to="/sales/new-order"
            className="inline-flex items-center gap-2 px-4 py-2 bg-[#00b4d8] hover:bg-[#0096c7] text-[#031413] rounded-xl text-xs font-bold shadow-lg shadow-[#00b4d8]/20 transition-all"
          >
            <Plus size={16} />
            New Customer Order
          </Link>
        </div>
      </div>

      {/* ── KPI Summary Cards ───────────────────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 no-print">
        <div
          onClick={() => setActiveTab('orders')}
          className="cursor-pointer bg-[#061e1c]/90 p-4 rounded-xl border border-[#164e48] hover:border-[#38d4c5]/50 shadow-lg flex items-center justify-between backdrop-blur-md transition-all"
        >
          <div>
            <p className="text-[11px] font-semibold text-[#7aa5a0] uppercase tracking-wider">
              Total Bookings
            </p>
            <p className="text-2xl font-bold font-mono text-white mt-1">{totalCount}</p>
            <span className="text-[11px] text-[#38d4c5] mt-0.5 block">
              {totalReservedUnits} units reserved
            </span>
          </div>
          <div className="p-3 bg-[#0a2f2b] border border-[#164e48] rounded-xl text-[#38d4c5]">
            <Package size={22} />
          </div>
        </div>

        <div
          onClick={() => setActiveTab('delivery')}
          className="cursor-pointer bg-[#061e1c]/90 p-4 rounded-xl border border-[#164e48] hover:border-[#38bdf8]/50 shadow-lg flex items-center justify-between backdrop-blur-md transition-all"
        >
          <div>
            <p className="text-[11px] font-semibold text-[#7aa5a0] uppercase tracking-wider">
              Ready to Dispatch
            </p>
            <p className="text-2xl font-bold font-mono text-[#38bdf8] mt-1">{pendingCount}</p>
            <span className="text-[11px] text-[#7aa5a0] mt-0.5 block">
              Confirmed & packed orders
            </span>
          </div>
          <div className="p-3 bg-[#0d2f40] border border-[#0284c7]/30 rounded-xl text-[#38bdf8]">
            <Clock size={22} />
          </div>
        </div>

        <div
          onClick={() => setActiveTab('delivery')}
          className="cursor-pointer bg-[#061e1c]/90 p-4 rounded-xl border border-[#164e48] hover:border-[#c084fc]/50 shadow-lg flex items-center justify-between backdrop-blur-md transition-all"
        >
          <div>
            <p className="text-[11px] font-semibold text-[#7aa5a0] uppercase tracking-wider">
              In-Transit Couriers
            </p>
            <p className="text-2xl font-bold font-mono text-[#c084fc] mt-1">{inTransitCount}</p>
            <span className="text-[11px] text-[#c084fc] mt-0.5 block">
              Active AWB shipments
            </span>
          </div>
          <div className="p-3 bg-[#26153b] border border-[#9333ea]/30 rounded-xl text-[#c084fc]">
            <Truck size={22} />
          </div>
        </div>

        <div
          onClick={() => setActiveTab('delivery')}
          className="cursor-pointer bg-[#061e1c]/90 p-4 rounded-xl border border-[#164e48] hover:border-[#34d399]/50 shadow-lg flex items-center justify-between backdrop-blur-md transition-all"
        >
          <div>
            <p className="text-[11px] font-semibold text-[#7aa5a0] uppercase tracking-wider">
              Delivered & Invoiced
            </p>
            <p className="text-2xl font-bold font-mono text-[#34d399] mt-1">{deliveredCount}</p>
            <span className="text-[11px] text-[#34d399] mt-0.5 block">
              Stock deducted & settled
            </span>
          </div>
          <div className="p-3 bg-[#092920] border border-[#059669]/30 rounded-xl text-[#34d399]">
            <CheckCircle2 size={22} />
          </div>
        </div>

        <div
          onClick={() => setActiveTab('cod-ledger')}
          className="cursor-pointer bg-[#061e1c]/90 p-4 rounded-xl border border-[#164e48] hover:border-amber-400/50 shadow-lg flex items-center justify-between backdrop-blur-md transition-all"
        >
          <div>
            <p className="text-[11px] font-semibold text-[#7aa5a0] uppercase tracking-wider">
              Active Order Value
            </p>
            <p className="text-xl font-bold font-mono text-[#38d4c5] mt-1">
              LKR {formatCurrency(totalValue)}
            </p>
            <span className="text-[11px] text-amber-300 mt-0.5 block font-mono">
              COD Due: LKR {formatCurrency(totalCodReceivable)}
            </span>
          </div>
          <div className="p-3 bg-[#0a2f2b] border border-[#164e48] rounded-xl text-[#38d4c5]">
            <TrendingUp size={22} />
          </div>
        </div>
      </div>

      {/* ── WORKSPACE TABS ──────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#164e48] pb-3 no-print">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'orders'
                ? 'bg-gradient-to-r from-[#10b981] to-[#059669] text-white shadow-lg shadow-[#10b981]/20'
                : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
            }`}
          >
            <Package size={15} />
            1. All Customer Orders Register ({totalCount})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('delivery')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'delivery'
                ? 'bg-gradient-to-r from-[#10b981] to-[#059669] text-white shadow-lg shadow-[#10b981]/20'
                : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
            }`}
          >
            <Truck size={15} />
            2. Delivery & Courier Dispatch Board ({pendingCount + inTransitCount})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('allocations')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'allocations'
                ? 'bg-gradient-to-r from-[#10b981] to-[#059669] text-white shadow-lg shadow-[#10b981]/20'
                : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
            }`}
          >
            <Layers size={15} />
            3. Reserved Stock Allocations ({reservedAllocations.length} lines)
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('cod-ledger')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'cod-ledger'
                ? 'bg-gradient-to-r from-[#10b981] to-[#059669] text-white shadow-lg shadow-[#10b981]/20'
                : 'bg-[#061e1c] text-[#8fa89e] border border-[#164e48] hover:text-white hover:bg-[#0c2e2a]'
            }`}
          >
            <CreditCard size={15} />
            4. Courier COD & Settlement Ledger
          </button>
        </div>
      </div>

      {/* ── Filters Toolbar ─────────────────────────────────────────────── */}
      <div className="bg-[#061e1c]/90 p-4 rounded-xl border border-[#164e48] shadow-lg space-y-3 backdrop-blur-md no-print">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="relative lg:col-span-2">
            <Search size={16} className="absolute left-3.5 top-3 text-[#7aa5a0]" />
            <input
              type="text"
              placeholder="Search order #, customer, phone, courier, AWB tracking #..."
              className="w-full pl-10 pr-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm text-white placeholder-[#527d78] focus:outline-none focus:border-[#38d4c5]"
              value={filters.search}
              onChange={(e) => setFilters({ ...filters, search: e.target.value })}
            />
          </div>

          <div>
            <select
              className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm text-white focus:outline-none focus:border-[#38d4c5]"
              value={filters.order_status}
              onChange={(e) => setFilters({ ...filters, order_status: e.target.value })}
            >
              <option value="all">All Order Statuses</option>
              <option value="confirmed">Confirmed (Reserved)</option>
              <option value="processing">Packed & Processing</option>
              <option value="dispatched">In Transit (Dispatched)</option>
              <option value="delivered">Delivered & Invoiced</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>

          <div>
            <select
              className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm text-white focus:outline-none focus:border-[#38d4c5]"
              value={filters.delivery_type}
              onChange={(e) => setFilters({ ...filters, delivery_type: e.target.value })}
            >
              <option value="all">All Fulfillment Modes</option>
              <option value="courier">Courier Delivery</option>
              <option value="store_pickup">Store Pickup</option>
              <option value="internal_delivery">Direct Fleet Delivery</option>
            </select>
          </div>

          <div>
            <select
              className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm text-white focus:outline-none focus:border-[#38d4c5]"
              value={filters.branch_id}
              onChange={(e) => setFilters({ ...filters, branch_id: e.target.value })}
            >
              <option value="all">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="date"
              className="w-full px-2.5 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-xs text-white focus:outline-none focus:border-[#38d4c5]"
              value={filters.date_from}
              onChange={(e) => setFilters({ ...filters, date_from: e.target.value })}
              title="From Order Date"
            />
            <button
              type="button"
              className="px-3 py-2 text-xs text-[#a0c4c0] hover:text-white border border-[#164e48] rounded-lg bg-[#0c2e2a] hover:bg-[#12423c] shrink-0"
              onClick={() =>
                setFilters({
                  search: '',
                  order_status: 'all',
                  delivery_type: 'all',
                  branch_id: 'all',
                  date_from: '',
                  date_to: '',
                })
              }
            >
              Reset
            </button>
          </div>
        </div>
      </div>

      {/* ═══════════════════════════════════════════════════════════════════
          TAB 1: ALL CUSTOMER ORDERS REGISTER
      ═══════════════════════════════════════════════════════════════════ */}
      {activeTab === 'orders' && (
        <div className="bg-[#061e1c]/90 rounded-xl border border-[#164e48] shadow-xl overflow-hidden backdrop-blur-md no-print">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#082824] border-b border-[#164e48] text-[11px] font-semibold text-[#7aa5a0] uppercase tracking-wider">
                  <th className="py-3.5 px-4">Order # & Date</th>
                  <th className="py-3.5 px-4">Customer & Tier</th>
                  <th className="py-3.5 px-4">Branch & Items</th>
                  <th className="py-3.5 px-4">Delivery & Courier</th>
                  <th className="py-3.5 px-4 text-right">Order Value</th>
                  <th className="py-3.5 px-4 text-right">Advance / COD Balance</th>
                  <th className="py-3.5 px-4 text-center">Status</th>
                  <th className="py-3.5 px-4 text-right">Fulfillment Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#164e48]/60 text-sm">
                {isLoading ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-[#7aa5a0]">
                      Loading customer orders...
                    </td>
                  </tr>
                ) : orders.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-[#7aa5a0]">
                      <div className="flex flex-col items-center gap-2">
                        <Filter size={28} className="text-[#38d4c5]/50" />
                        <p className="font-medium text-white">
                          No customer orders found matching your filter criteria.
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  orders.map((order) => {
                    const totalUnits = (order.items || []).reduce(
                      (s, i) => s + (i.ordered_quantity || 0),
                      0
                    )
                    return (
                      <tr
                        key={order.id}
                        className="hover:bg-[#0a2e2a]/60 transition-colors"
                      >
                        <td className="py-3.5 px-4">
                          <div className="font-bold text-white font-mono">
                            {order.order_number}
                          </div>
                          <div className="text-xs text-[#7aa5a0] mt-0.5">
                            Booked: {new Date(order.order_date).toLocaleDateString()}
                          </div>
                          {order.expected_delivery_date && (
                            <div className="text-[11px] text-[#38d4c5] font-medium">
                              ETA: {new Date(order.expected_delivery_date).toLocaleDateString()}
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-white">
                            {order.customer?.name || 'Walk-in Customer'}
                          </div>
                          <div className="text-xs text-[#7aa5a0] flex items-center gap-2 mt-0.5">
                            <span className="font-mono">
                              {order.contact_phone || order.customer?.phone || 'No phone'}
                            </span>
                            <span className="px-1.5 py-0.2 rounded bg-[#0c2e2a] text-[#38d4c5] border border-[#164e48] uppercase text-[10px] font-semibold">
                              {order.pricing_tier}
                            </span>
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="text-xs font-medium text-[#e2f1ef]">
                            {order.branch?.name || 'Main Store'}
                          </div>
                          <div className="text-[11px] text-[#38d4c5] font-mono mt-0.5">
                            {(order.items || []).length} SKU lines • {totalUnits} units
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-1.5">
                            <span className="capitalize font-medium text-white text-xs">
                              {order.delivery_type.replace('_', ' ')}
                            </span>
                            {order.courier_name && (
                              <span className="text-xs font-semibold text-[#c084fc]">
                                ({order.courier_name})
                              </span>
                            )}
                          </div>
                          {order.tracking_number && (
                            <div className="text-xs text-[#7aa5a0] font-mono mt-0.5">
                              AWB: <span className="text-white">{order.tracking_number}</span>
                            </div>
                          )}
                          {order.delivery_address && (
                            <div
                              className="text-xs text-[#7aa5a0] truncate max-w-[210px] mt-0.5"
                              title={order.delivery_address}
                            >
                              {order.delivery_address}
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-4 text-right">
                          <div className="font-bold text-white font-mono">
                            LKR {formatCurrency(order.grand_total)}
                          </div>
                          {order.discount_total > 0 && (
                            <div className="text-[11px] text-[#38d4c5] font-mono">
                              Disc: -LKR {formatCurrency(order.discount_total)}
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-4 text-right font-mono">
                          <div className="text-xs text-[#34d399]">
                            Adv: LKR {formatCurrency(order.advance_paid)}
                          </div>
                          <div
                            className={`text-xs font-bold mt-0.5 ${
                              order.balance_amount > 0 ? 'text-[#fbbf24]' : 'text-[#7aa5a0]'
                            }`}
                          >
                            COD: LKR {formatCurrency(order.balance_amount)}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 text-center">
                          {getStatusBadge(order.order_status)}
                          {order.sales_invoice_id && (
                            <div className="text-[10px] font-mono text-emerald-300 mt-1">
                              {order.sales_invoice_id}
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5 flex-wrap">
                            <button
                              type="button"
                              className="p-1.5 text-[#a0c4c0] hover:text-white hover:bg-[#12423c] rounded-lg border border-transparent hover:border-[#164e48] transition-colors"
                              title="View Order & Packing Slip"
                              onClick={() => {
                                setSelectedOrder(order)
                                setViewDetailsModal(true)
                              }}
                            >
                              <Eye size={15} />
                            </button>

                            <button
                              type="button"
                              className="p-1.5 text-[#38d4c5] hover:text-white hover:bg-[#12423c] rounded-lg border border-transparent hover:border-[#164e48] transition-colors"
                              title="Print Courier Waybill / Packing Slip"
                              onClick={() => handlePrintWaybill(order)}
                            >
                              <Printer size={15} />
                            </button>

                            {order.order_status === 'confirmed' && (
                              <button
                                type="button"
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-[#2a240c] text-[#facc15] hover:bg-[#3d3410] rounded-lg border border-[#ca8a04]/40 transition-colors"
                                title="Mark Picked & Packed"
                                onClick={() =>
                                  statusMutation.mutate({
                                    orderId: order.id,
                                    status: 'processing',
                                    notes: 'Warehouse pick-list verified & packed',
                                  })
                                }
                              >
                                <CheckCheck size={12} /> Pack
                              </button>
                            )}

                            {(order.order_status === 'confirmed' ||
                              order.order_status === 'processing') && (
                              <button
                                type="button"
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-[#26153b] text-[#c084fc] hover:bg-[#341d52] rounded-lg border border-[#9333ea]/40 transition-colors"
                                title="Assign Courier & Dispatch"
                                onClick={() => handleOpenDispatch(order)}
                              >
                                <Send size={12} /> Dispatch
                              </button>
                            )}

                            {(order.order_status === 'confirmed' ||
                              order.order_status === 'processing' ||
                              order.order_status === 'dispatched') && (
                              <button
                                type="button"
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-[#092920] text-[#34d399] hover:bg-[#0d3b2e] rounded-lg border border-[#059669]/40 transition-colors"
                                title="Confirm Delivery & Generate Invoice"
                                onClick={() => handleOpenDeliver(order)}
                              >
                                <CheckCircle2 size={12} /> Deliver
                              </button>
                            )}

                            {order.balance_amount > 0 &&
                              order.order_status !== 'cancelled' && (
                                <button
                                  type="button"
                                  className="p-1.5 text-amber-300 hover:text-white hover:bg-[#2a240c] rounded-lg transition-colors"
                                  title="Record Advance / Balance Payment"
                                  onClick={() => handleOpenPayment(order)}
                                >
                                  <DollarSign size={15} />
                                </button>
                              )}

                            {(order.order_status === 'pending' ||
                              order.order_status === 'confirmed' ||
                              order.order_status === 'processing') && (
                              <button
                                type="button"
                                className="p-1.5 text-[#f87171] hover:bg-[#290d13] rounded-lg transition-colors"
                                title="Cancel Order & Release Reserved Stock"
                                onClick={() => handleOpenCancel(order)}
                              >
                                <XCircle size={15} />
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
          TAB 2: DELIVERY & COURIER DISPATCH BOARD (3 FULFILLMENT LANES)
      ═══════════════════════════════════════════════════════════════════ */}
      {activeTab === 'delivery' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 no-print">
          {/* LANE 1: READY FOR PICK, PACK & DISPATCH */}
          <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-2xl overflow-hidden flex flex-col shadow-xl">
            <div className="px-4 py-3.5 bg-[#082824] border-b border-[#164e48] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#38bdf8] animate-pulse" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                  1. Ready for Pick, Pack & Dispatch
                </h3>
              </div>
              <span className="px-2 py-0.5 rounded-full text-xs font-mono font-bold bg-[#0d2f40] text-[#38bdf8] border border-[#0284c7]/40">
                {readyForDispatchOrders.length}
              </span>
            </div>

            <div className="p-3.5 space-y-3 flex-1 max-h-[680px] overflow-y-auto">
              {readyForDispatchOrders.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#7aa5a0]">
                  No pending or packed orders awaiting courier dispatch.
                </div>
              ) : (
                readyForDispatchOrders.map((order) => (
                  <div
                    key={order.id}
                    className="p-4 rounded-xl bg-[#041917] border border-[#164e48] hover:border-[#38bdf8]/50 space-y-3 transition-all"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-mono font-bold text-white text-sm flex items-center gap-2">
                          {order.order_number}
                          <span className="text-[10px] px-2 py-0.5 rounded bg-[#0c2e2a] text-[#38d4c5] border border-[#164e48] uppercase">
                            {order.delivery_type.replace('_', ' ')}
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-[#e2f1ef] mt-0.5">
                          {order.customer?.name}
                        </div>
                      </div>
                      {getStatusBadge(order.order_status)}
                    </div>

                    <div className="text-xs text-[#8fa89e] space-y-1 bg-[#06221f] p-2.5 rounded-lg border border-[#164e48]/60">
                      <div className="flex items-start gap-1.5">
                        <MapPin size={13} className="text-[#38d4c5] shrink-0 mt-0.5" />
                        <span>{order.delivery_address || 'Store Pickup / Counter'}</span>
                      </div>
                      <div className="flex items-center justify-between pt-1 text-[11px] font-mono">
                        <span>Phone: {order.contact_phone || order.customer?.phone}</span>
                        <span className="text-[#38d4c5]">
                          {(order.items || []).reduce((s, i) => s + i.ordered_quantity, 0)} pcs
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs font-mono pt-1">
                      <span className="text-[#7aa5a0]">
                        Total: <strong className="text-white">LKR {formatCurrency(order.grand_total)}</strong>
                      </span>
                      <span className="text-amber-300 font-bold">
                        COD: LKR {formatCurrency(order.balance_amount)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t border-[#164e48]">
                      {order.order_status === 'confirmed' && (
                        <button
                          type="button"
                          onClick={() =>
                            statusMutation.mutate({
                              orderId: order.id,
                              status: 'processing',
                              notes: 'Packed & ready for courier handover',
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
                        <Send size={13} /> Dispatch Courier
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
                ))
              )}
            </div>
          </div>

          {/* LANE 2: IN-TRANSIT COURIER SHIPMENTS */}
          <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-2xl overflow-hidden flex flex-col shadow-xl">
            <div className="px-4 py-3.5 bg-[#082824] border-b border-[#164e48] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Truck size={15} className="text-[#c084fc]" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                  2. Active In-Transit Shipments
                </h3>
              </div>
              <span className="px-2 py-0.5 rounded-full text-xs font-mono font-bold bg-[#26153b] text-[#c084fc] border border-[#9333ea]/40">
                {inTransitOrders.length}
              </span>
            </div>

            <div className="p-3.5 space-y-3 flex-1 max-h-[680px] overflow-y-auto">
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

                    <div className="p-2.5 rounded-lg bg-[#26153b]/40 border border-[#9333ea]/30 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[#c084fc] font-bold">
                          {order.courier_name || 'PromptX Courier'}
                        </span>
                        <span className="font-mono text-white font-semibold bg-[#041917] px-2 py-0.5 rounded border border-[#9333ea]/40">
                          {order.tracking_number || 'AWB-PENDING'}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#a0c4c0] flex items-center gap-1 pt-1">
                        <MapPin size={12} className="text-[#38d4c5] shrink-0" />
                        <span className="truncate">{order.delivery_address}</span>
                      </div>
                      {order.dispatched_at && (
                        <div className="text-[10px] text-[#7aa5a0] font-mono">
                          Dispatched: {new Date(order.dispatched_at).toLocaleString()}
                        </div>
                      )}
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
                        <CheckCircle2 size={14} /> Confirm Delivery & Settle COD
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

          {/* LANE 3: DELIVERED & INVOICED */}
          <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-2xl overflow-hidden flex flex-col shadow-xl">
            <div className="px-4 py-3.5 bg-[#082824] border-b border-[#164e48] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 size={15} className="text-[#34d399]" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                  3. Completed Deliveries & Invoiced
                </h3>
              </div>
              <span className="px-2 py-0.5 rounded-full text-xs font-mono font-bold bg-[#092920] text-[#34d399] border border-[#059669]/40">
                {deliveredOrders.length}
              </span>
            </div>

            <div className="p-3.5 space-y-3 flex-1 max-h-[680px] overflow-y-auto">
              {deliveredOrders.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#7aa5a0]">
                  No delivered orders recorded yet.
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
                        <span className="text-[#a0c4c0]">Sales Invoice:</span>
                        <span className="text-[#34d399] font-bold">
                          {order.sales_invoice_id || `INV-${order.order_number}`}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#a0c4c0]">Settled Total:</span>
                        <span className="text-white font-bold">
                          LKR {formatCurrency(order.grand_total)}
                        </span>
                      </div>
                      {order.delivered_at && (
                        <div className="text-[10px] text-[#7aa5a0]">
                          Delivered: {new Date(order.delivered_at).toLocaleString()}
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
                        <Printer size={13} /> Delivery Note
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
          TAB 3: RESERVED STOCK ALLOCATIONS
      ═══════════════════════════════════════════════════════════════════ */}
      {activeTab === 'allocations' && (
        <div className="bg-[#061e1c]/90 rounded-xl border border-[#164e48] shadow-xl overflow-hidden backdrop-blur-md no-print">
          <div className="px-5 py-4 bg-[#082824] border-b border-[#164e48] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
                <ShieldCheck size={16} className="text-[#38d4c5]" />
                Active Inventory Stock Reservations Held by Customer Orders
              </h3>
              <p className="text-xs text-[#7aa5a0] mt-0.5">
                These units are locked in warehouse stock until the customer order is either Delivered (deducted) or Cancelled (released).
              </p>
            </div>
            <div className="px-3 py-1.5 rounded-xl bg-[#041917] border border-[#164e48] text-xs font-mono text-[#38d4c5]">
              Total Locked Units: <strong>{totalReservedUnits} pcs</strong> across{' '}
              <strong>{reservedAllocations.length}</strong> lines
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#041917] border-b border-[#164e48] text-[11px] font-semibold text-[#7aa5a0] uppercase tracking-wider">
                  <th className="py-3 px-4">Product / Variant</th>
                  <th className="py-3 px-4">SKU</th>
                  <th className="py-3 px-4">Order # & Date</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Fulfillment Branch</th>
                  <th className="py-3 px-4 text-center">Order Status</th>
                  <th className="py-3 px-4 text-center">Reserved Qty</th>
                  <th className="py-3 px-4 text-right">Reserved Value</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#164e48]/60 text-sm">
                {reservedAllocations.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-12 text-center text-[#7aa5a0]">
                      No active stock reservations found. All orders have been delivered or cancelled.
                    </td>
                  </tr>
                ) : (
                  reservedAllocations.map((row, idx) => (
                    <tr
                      key={`${row.order_id}-${row.sku}-${idx}`}
                      className="hover:bg-[#0a2e2a]/50 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="font-semibold text-white">{row.product_name}</div>
                        <div className="text-xs text-[#7aa5a0]">{row.variant_name}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-[#38d4c5]">
                        {row.sku}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-mono font-bold text-white">
                          {row.order_number}
                        </div>
                        <div className="text-xs text-[#7aa5a0]">{row.order_date}</div>
                      </td>
                      <td className="py-3 px-4 text-white font-medium">
                        {row.customer_name}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#a0c4c0]">
                        {row.branch_name}
                      </td>
                      <td className="py-3 px-4 text-center">
                        {getStatusBadge(row.order_status)}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span className="px-2.5 py-1 rounded-full text-xs font-mono font-bold bg-[#0d2f40] text-[#38bdf8] border border-[#0284c7]/40">
                          {row.reserved_qty} pcs
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-white">
                        LKR {formatCurrency(row.line_total)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedOrder(row.order_ref)
                            setViewDetailsModal(true)
                          }}
                          className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-[#0c2e2a] hover:bg-[#12423c] text-[#38d4c5] border border-[#164e48]"
                        >
                          Manage Order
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

      {/* ═══════════════════════════════════════════════════════════════════
          TAB 4: COURIER COD & ADVANCE SETTLEMENT LEDGER
      ═══════════════════════════════════════════════════════════════════ */}
      {activeTab === 'cod-ledger' && (
        <div className="space-y-5 no-print">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-[#061e1c]/90 p-5 rounded-xl border border-[#164e48] shadow-lg">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#7aa5a0]">
                Total Active Bookings Value
              </span>
              <div className="text-2xl font-mono font-bold text-white mt-1">
                LKR {formatCurrency(totalValue)}
              </div>
              <p className="text-xs text-[#7aa5a0] mt-1">
                Gross value of all non-cancelled customer orders
              </p>
            </div>

            <div className="bg-[#061e1c]/90 p-5 rounded-xl border border-[#164e48] shadow-lg">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#7aa5a0]">
                Advance & Settled Receipts
              </span>
              <div className="text-2xl font-mono font-bold text-[#34d399] mt-1">
                LKR {formatCurrency(totalAdvanceCollected)}
              </div>
              <p className="text-xs text-[#7aa5a0] mt-1">
                Collected via advance deposits and completed deliveries
              </p>
            </div>

            <div className="bg-[#061e1c]/90 p-5 rounded-xl border border-[#164e48] shadow-lg">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#7aa5a0]">
                Pending COD & Delivery Balance
              </span>
              <div className="text-2xl font-mono font-bold text-amber-300 mt-1">
                LKR {formatCurrency(totalCodReceivable)}
              </div>
              <p className="text-xs text-[#7aa5a0] mt-1">
                To be collected by courier or upon store handover
              </p>
            </div>
          </div>

          <div className="bg-[#061e1c]/90 rounded-xl border border-[#164e48] shadow-xl overflow-hidden">
            <div className="px-5 py-4 bg-[#082824] border-b border-[#164e48] flex items-center justify-between">
              <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                Customer Order Payment & COD Collection Schedule
              </h3>
              <span className="text-xs text-[#7aa5a0]">
                Click &ldquo;Record Payment&rdquo; or &ldquo;Settle COD&rdquo; to update balances
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#041917] border-b border-[#164e48] text-[11px] font-semibold text-[#7aa5a0] uppercase tracking-wider">
                    <th className="py-3 px-4">Order #</th>
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4">Courier / AWB</th>
                    <th className="py-3 px-4 text-center">Payment Status</th>
                    <th className="py-3 px-4 text-right">Order Total</th>
                    <th className="py-3 px-4 text-right">Paid / Advance</th>
                    <th className="py-3 px-4 text-right">COD Balance Due</th>
                    <th className="py-3 px-4 text-right">Settlement Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#164e48]/60 text-sm">
                  {orders
                    .filter((o) => o.order_status !== 'cancelled')
                    .map((order) => (
                      <tr
                        key={order.id}
                        className="hover:bg-[#0a2e2a]/50 transition-colors"
                      >
                        <td className="py-3 px-4 font-mono font-bold text-white">
                          {order.order_number}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-white">
                            {order.customer?.name}
                          </div>
                          <div className="text-xs text-[#7aa5a0]">
                            {order.contact_phone || order.customer?.phone}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <div className="text-white font-medium">
                            {order.courier_name || order.delivery_type.replace('_', ' ')}
                          </div>
                          {order.tracking_number && (
                            <div className="font-mono text-[#38d4c5]">
                              {order.tracking_number}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-xs font-semibold uppercase ${
                              order.payment_status === 'paid'
                                ? 'bg-[#092920] text-[#34d399] border border-[#059669]/40'
                                : order.payment_status === 'partially_paid'
                                ? 'bg-[#0d2f40] text-[#38bdf8] border border-[#0284c7]/40'
                                : 'bg-[#241f0b] text-[#fbbf24] border border-[#d97706]/40'
                            }`}
                          >
                            {order.payment_status.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-white">
                          LKR {formatCurrency(order.grand_total)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-[#34d399]">
                          LKR {formatCurrency(order.advance_paid)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-amber-300">
                          LKR {formatCurrency(order.balance_amount)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            {order.balance_amount > 0 && (
                              <button
                                type="button"
                                onClick={() => handleOpenPayment(order)}
                                className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-[#0c2e2a] hover:bg-[#12423c] text-amber-300 border border-amber-400/30"
                              >
                                + Record Payment
                              </button>
                            )}
                            {order.order_status !== 'delivered' && (
                              <button
                                type="button"
                                onClick={() => handleOpenDeliver(order)}
                                className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-[#092920] hover:bg-[#0d3b2e] text-[#34d399] border border-[#059669]/40"
                              >
                                Settle & Deliver
                              </button>
                            )}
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

      {/* ── MODAL: View Order Details & Packing Slip ─────────────────────── */}
      {viewDetailsModal && selectedOrder && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-md z-50 flex items-center justify-center p-4 no-print">
          <div className="bg-[#082321] rounded-2xl shadow-2xl border border-[#164e48] max-w-3xl w-full max-h-[90vh] overflow-y-auto text-[#e2f1ef] animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#164e48] bg-[#0c2e2a]">
              <div>
                <div className="flex items-center gap-2.5">
                  <h2 className="text-lg font-bold text-white font-mono">
                    Order #{selectedOrder.order_number}
                  </h2>
                  {getStatusBadge(selectedOrder.order_status)}
                </div>
                <p className="text-xs text-[#7aa5a0] mt-0.5">
                  Booked on {new Date(selectedOrder.order_date).toLocaleDateString()} •{' '}
                  {selectedOrder.branch?.name}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handlePrintWaybill(selectedOrder)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#0a2f2b] hover:bg-[#12423c] text-[#38d4c5] border border-[#164e48]"
                >
                  <Printer size={14} /> Print Waybill / Packing Slip
                </button>
                <button
                  type="button"
                  className="text-[#7aa5a0] hover:text-white p-1.5 rounded-lg hover:bg-[#12423c] transition-colors"
                  onClick={() => setViewDetailsModal(false)}
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            <div className="p-6 space-y-6">
              {/* Customer & Logistics Info Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-[#061e1c] p-4 rounded-xl border border-[#164e48]">
                <div>
                  <h4 className="text-xs font-semibold text-[#38d4c5] uppercase tracking-wider mb-2">
                    Customer Details
                  </h4>
                  <p className="text-sm font-bold text-white">
                    {selectedOrder.customer?.name}
                  </p>
                  <p className="text-xs text-[#a0c4c0] font-mono mt-0.5">
                    Code: {selectedOrder.customer?.customer_code}
                  </p>
                  {selectedOrder.contact_phone && (
                    <p className="text-xs text-[#a0c4c0] flex items-center gap-1.5 mt-1.5 font-mono">
                      <Phone size={12} className="text-[#38d4c5]" />{' '}
                      {selectedOrder.contact_phone}
                    </p>
                  )}
                  {selectedOrder.delivery_address && (
                    <p className="text-xs text-[#a0c4c0] flex items-start gap-1.5 mt-1">
                      <MapPin size={12} className="mt-0.5 shrink-0 text-[#38d4c5]" />{' '}
                      {selectedOrder.delivery_address}
                    </p>
                  )}
                </div>

                <div>
                  <h4 className="text-xs font-semibold text-[#38d4c5] uppercase tracking-wider mb-2">
                    Fulfillment & Courier Logistics
                  </h4>
                  <div className="text-xs space-y-1.5 text-[#a0c4c0]">
                    <div>
                      <span className="text-[#7aa5a0]">Delivery Type:</span>{' '}
                      <span className="font-semibold text-white capitalize">
                        {selectedOrder.delivery_type.replace('_', ' ')}
                      </span>
                    </div>
                    {selectedOrder.courier_name && (
                      <div>
                        <span className="text-[#7aa5a0]">Courier Partner:</span>{' '}
                        <span className="font-semibold text-[#c084fc]">
                          {selectedOrder.courier_name}
                        </span>
                      </div>
                    )}
                    {selectedOrder.tracking_number && (
                      <div>
                        <span className="text-[#7aa5a0]">Tracking / AWB #:</span>{' '}
                        <span className="font-mono font-semibold text-white">
                          {selectedOrder.tracking_number}
                        </span>
                      </div>
                    )}
                    {selectedOrder.sales_invoice_id && (
                      <div>
                        <span className="text-[#7aa5a0]">Sales Invoice #:</span>{' '}
                        <span className="font-mono font-bold text-[#34d399]">
                          {selectedOrder.sales_invoice_id}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Order Line Items */}
              <div>
                <h4 className="text-xs font-semibold text-[#38d4c5] uppercase tracking-wider mb-2.5">
                  Reserved & Allocated Order Items
                </h4>
                <div className="border border-[#164e48] rounded-xl overflow-hidden bg-[#061e1c]">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#082824] border-b border-[#164e48] text-[#7aa5a0] uppercase">
                      <tr>
                        <th className="py-2.5 px-3">Product / Variant</th>
                        <th className="py-2.5 px-3">SKU</th>
                        <th className="py-2.5 px-3 text-right">Qty</th>
                        <th className="py-2.5 px-3 text-right">Unit Price</th>
                        <th className="py-2.5 px-3 text-right">Discount</th>
                        <th className="py-2.5 px-3 text-right">Line Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#164e48]/60">
                      {selectedOrder.items?.map((item, idx) => (
                        <tr key={item.id || idx} className="hover:bg-[#0a2e2a]/40">
                          <td className="py-2.5 px-3 font-medium text-white">
                            {item.variant?.product?.name} — {item.variant?.variant_name}
                          </td>
                          <td className="py-2.5 px-3 text-[#7aa5a0] font-mono">
                            {item.variant?.sku}
                          </td>
                          <td className="py-2.5 px-3 text-right font-semibold text-[#38d4c5] font-mono">
                            {item.ordered_quantity}
                          </td>
                          <td className="py-2.5 px-3 text-right text-[#a0c4c0] font-mono">
                            {formatCurrency(item.unit_price)}
                          </td>
                          <td className="py-2.5 px-3 text-right text-[#7aa5a0] font-mono">
                            {formatCurrency(item.discount_amount || 0)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-white font-mono">
                            LKR {formatCurrency(item.line_total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Financial Summary */}
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4 pt-3 border-t border-[#164e48]">
                <div className="text-xs text-[#a0c4c0] max-w-sm">
                  {selectedOrder.notes && (
                    <div className="p-3 bg-[#061e1c] rounded-xl border border-[#164e48]">
                      <span className="font-semibold text-[#38d4c5] block mb-0.5">
                        Order Instructions / Notes:
                      </span>
                      {selectedOrder.notes}
                    </div>
                  )}
                </div>

                <div className="w-full sm:w-72 space-y-1.5 text-sm bg-[#061e1c] p-4 rounded-xl border border-[#164e48] font-mono">
                  <div className="flex justify-between text-[#a0c4c0] text-xs">
                    <span className="font-sans">Subtotal:</span>
                    <span>LKR {formatCurrency(selectedOrder.subtotal)}</span>
                  </div>
                  <div className="flex justify-between text-[#a0c4c0] text-xs">
                    <span className="font-sans">Total Discount:</span>
                    <span className="text-[#38d4c5]">
                      -LKR {formatCurrency(selectedOrder.discount_total)}
                    </span>
                  </div>
                  <div className="flex justify-between font-bold text-white text-base pt-2 border-t border-[#164e48]">
                    <span className="font-sans">Grand Total:</span>
                    <span>LKR {formatCurrency(selectedOrder.grand_total)}</span>
                  </div>
                  <div className="flex justify-between text-[#34d399] font-medium text-xs pt-1">
                    <span className="font-sans">Advance Paid:</span>
                    <span>LKR {formatCurrency(selectedOrder.advance_paid)}</span>
                  </div>
                  <div className="flex justify-between text-[#fbbf24] font-bold pt-1 border-t border-[#164e48]/60 text-xs">
                    <span className="font-sans">Balance (COD):</span>
                    <span>LKR {formatCurrency(selectedOrder.balance_amount)}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap justify-between items-center gap-2 px-6 py-4 border-t border-[#164e48] bg-[#0c2e2a]">
              <div className="flex items-center gap-2">
                {(selectedOrder.order_status === 'confirmed' ||
                  selectedOrder.order_status === 'processing') && (
                  <button
                    type="button"
                    onClick={() => {
                      setViewDetailsModal(false)
                      handleOpenDispatch(selectedOrder)
                    }}
                    className="px-3.5 py-2 rounded-xl text-xs font-bold bg-[#9333ea] hover:bg-[#7e22ce] text-white flex items-center gap-1.5"
                  >
                    <Send size={14} /> Dispatch Order
                  </button>
                )}
                {selectedOrder.order_status !== 'delivered' &&
                  selectedOrder.order_status !== 'cancelled' && (
                    <button
                      type="button"
                      onClick={() => {
                        setViewDetailsModal(false)
                        handleOpenDeliver(selectedOrder)
                      }}
                      className="px-3.5 py-2 rounded-xl text-xs font-bold bg-[#10b981] hover:bg-[#059669] text-[#021110] flex items-center gap-1.5"
                    >
                      <CheckCircle2 size={14} /> Confirm Delivery & Invoice
                    </button>
                  )}
              </div>
              <button
                type="button"
                className="px-5 py-2 border border-[#164e48] rounded-xl text-sm font-medium text-[#a0c4c0] bg-[#082321] hover:bg-[#12423c] hover:text-white transition-colors"
                onClick={() => setViewDetailsModal(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: Dispatch Order (Courier Tracking) ─────────────────────── */}
      {dispatchModal && selectedOrder && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-md z-50 flex items-center justify-center p-4 no-print">
          <div className="bg-[#082321] rounded-2xl shadow-2xl border border-[#164e48] max-w-md w-full overflow-hidden text-white animate-in fade-in zoom-in-95 duration-150">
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
                  className="w-full px-3.5 py-2.5 bg-[#031413] border border-[#164e48] rounded-xl text-sm text-white focus:outline-none focus:border-[#38d4c5]"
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
                  className="w-full px-3.5 py-2.5 bg-[#031413] border border-[#164e48] rounded-xl text-sm text-white placeholder-[#527d78] font-mono focus:outline-none focus:border-[#38d4c5]"
                  placeholder="e.g. AWB-98234122"
                  value={trackingNumber}
                  onChange={(e) => setTrackingNumber(e.target.value)}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#a0c4c0] mb-1.5">
                  Dispatch Rider / Handover Notes
                </label>
                <input
                  type="text"
                  className="w-full px-3.5 py-2 bg-[#031413] border border-[#164e48] rounded-xl text-xs text-white placeholder-[#527d78] focus:outline-none focus:border-[#38d4c5]"
                  placeholder="Optional carton count or rider contact..."
                  value={dispatchNotes}
                  onChange={(e) => setDispatchNotes(e.target.value)}
                />
              </div>

              <div className="p-3.5 bg-[#26153b]/60 rounded-xl text-xs text-[#e9d5ff] border border-[#9333ea]/40">
                Marking this order as <strong>Dispatched</strong> places it into the active In-Transit Courier Board while keeping the items reserved until final delivery confirmation.
              </div>
            </div>

            <div className="flex justify-end gap-3 px-6 py-4 border-t border-[#164e48] bg-[#0c2e2a]">
              <button
                type="button"
                className="px-4 py-2 border border-[#164e48] rounded-xl text-sm font-medium text-[#a0c4c0] bg-[#082321] hover:bg-[#12423c] hover:text-white"
                onClick={() => setDispatchModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="px-4 py-2 bg-gradient-to-r from-[#9333ea] to-[#7e22ce] hover:from-[#7e22ce] hover:to-[#6b21a8] text-white rounded-xl text-sm font-semibold shadow-lg shadow-[#9333ea]/25 transition-all disabled:opacity-50"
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

      {/* ── MODAL: Deliver & Settle Order (Convert to Sales Invoice) ──────── */}
      {deliverModal && selectedOrder && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-md z-50 flex items-center justify-center p-4 no-print">
          <div className="bg-[#082321] rounded-2xl shadow-2xl border border-[#164e48] max-w-md w-full overflow-hidden text-white animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#164e48] bg-[#0c2e2a]">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-[#092920] border border-[#059669]/40 rounded-xl text-[#34d399]">
                  <FileText size={20} />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white">
                    Confirm Delivery & Generate Invoice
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
                  <span className="font-sans">Balance Due on Delivery:</span>
                  <span>LKR {formatCurrency(selectedOrder.balance_amount)}</span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                  Final Payment Collected on Delivery (LKR)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max={selectedOrder.balance_amount}
                  className="w-full px-3.5 py-2.5 bg-[#031413] border border-[#164e48] rounded-xl text-sm font-bold font-mono text-[#38d4c5] focus:outline-none focus:border-[#38d4c5]"
                  value={deliveryPaymentAmount}
                  onChange={(e) => setDeliveryPaymentAmount(Number(e.target.value))}
                />
                <span className="text-[11px] text-[#527d78] mt-1 block">
                  Any uncollected balance will remain on the customer&apos;s credit ledger.
                </span>
              </div>

              {deliveryPaymentAmount > 0 && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                      Payment Method
                    </label>
                    <select
                      className="w-full px-3 py-2 bg-[#031413] border border-[#164e48] rounded-xl text-xs text-white focus:outline-none focus:border-[#38d4c5]"
                      value={deliveryPaymentMethod}
                      onChange={(e) => setDeliveryPaymentMethod(e.target.value)}
                    >
                      <option value="cash">Cash (COD Settlement)</option>
                      <option value="card">Card POS</option>
                      <option value="bank_transfer">Bank Transfer</option>
                      <option value="cheque">Cheque</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                      Ref / Receipt #
                    </label>
                    <input
                      type="text"
                      className="w-full px-3 py-2 bg-[#031413] border border-[#164e48] rounded-xl text-xs text-white focus:outline-none focus:border-[#38d4c5]"
                      placeholder="Receipt reference..."
                      value={deliveryPaymentRef}
                      onChange={(e) => setDeliveryPaymentRef(e.target.value)}
                    />
                  </div>
                </div>
              )}

              <div className="p-3 bg-[#092920] rounded-xl text-xs text-[#a7f3d0] border border-[#059669]/40">
                Confirming delivery releases reserved inventory, deducts physical on-hand stock, and generates an official Sales Invoice.
              </div>
            </div>

            <div className="flex justify-end gap-3 px-6 py-4 border-t border-[#164e48] bg-[#0c2e2a]">
              <button
                type="button"
                className="px-4 py-2 border border-[#164e48] rounded-xl text-sm font-medium text-[#a0c4c0] bg-[#082321] hover:bg-[#12423c] hover:text-white"
                onClick={() => setDeliverModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="px-4 py-2 bg-gradient-to-r from-[#10b981] to-[#059669] hover:from-[#059669] hover:to-[#047857] text-white rounded-xl text-sm font-semibold shadow-lg shadow-[#059669]/20 transition-all disabled:opacity-50"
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
                {deliverMutation.isPending
                  ? 'Invoicing...'
                  : 'Confirm Delivery & Post Invoice'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: Record Additional Advance / Balance Payment ─────────────── */}
      {paymentModal && selectedOrder && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-md z-50 flex items-center justify-center p-4 no-print">
          <div className="bg-[#082321] rounded-2xl shadow-2xl border border-[#164e48] max-w-md w-full overflow-hidden text-white">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#164e48] bg-[#0c2e2a]">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-[#2a240c] border border-amber-400/40 rounded-xl text-amber-300">
                  <DollarSign size={20} />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white">
                    Record Order Payment
                  </h3>
                  <p className="text-xs text-[#7aa5a0]">
                    Order #{selectedOrder.order_number} • Balance Due: LKR{' '}
                    {formatCurrency(selectedOrder.balance_amount)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="text-[#7aa5a0] hover:text-white p-1.5 rounded-lg hover:bg-[#12423c]"
                onClick={() => setPaymentModal(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                  Amount Received Now (LKR)
                </label>
                <input
                  type="number"
                  min="1"
                  max={selectedOrder.balance_amount}
                  step="0.01"
                  value={extraPaymentAmount}
                  onChange={(e) => setExtraPaymentAmount(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 bg-[#031413] border border-[#164e48] rounded-xl text-sm font-mono font-bold text-[#38d4c5]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                    Payment Mode
                  </label>
                  <select
                    value={extraPaymentMethod}
                    onChange={(e) => setExtraPaymentMethod(e.target.value)}
                    className="w-full px-3 py-2 bg-[#031413] border border-[#164e48] rounded-xl text-xs text-white"
                  >
                    <option value="cash">Cash</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="card">Card</option>
                    <option value="cheque">Cheque</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                    Reference #
                  </label>
                  <input
                    type="text"
                    value={extraPaymentRef}
                    onChange={(e) => setExtraPaymentRef(e.target.value)}
                    className="w-full px-3 py-2 bg-[#031413] border border-[#164e48] rounded-xl text-xs text-white font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-3 px-6 py-4 border-t border-[#164e48] bg-[#0c2e2a]">
              <button
                type="button"
                className="px-4 py-2 border border-[#164e48] rounded-xl text-sm font-medium text-[#a0c4c0] bg-[#082321]"
                onClick={() => setPaymentModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={paymentMutation.isPending || extraPaymentAmount <= 0}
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
                className="px-4 py-2 bg-[#10b981] hover:bg-[#059669] text-[#021110] rounded-xl text-sm font-bold"
              >
                {paymentMutation.isPending ? 'Saving...' : 'Post Payment'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: Cancel Customer Order ─────────────────────────────────── */}
      {cancelModal && selectedOrder && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-md z-50 flex items-center justify-center p-4 no-print">
          <div className="bg-[#082321] rounded-2xl shadow-2xl border border-[#164e48] max-w-md w-full overflow-hidden text-white animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#164e48] bg-[#0c2e2a]">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-[#290d13] border border-[#dc2626]/40 rounded-xl text-[#f87171]">
                  <XCircle size={20} />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white">
                    Cancel Order #{selectedOrder.order_number}
                  </h3>
                  <p className="text-xs text-[#7aa5a0]">
                    Release reserved inventory back to available stock.
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="text-[#7aa5a0] hover:text-white p-1.5 rounded-lg hover:bg-[#12423c]"
                onClick={() => setCancelModal(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                  Reason for Cancellation
                </label>
                <textarea
                  className="w-full px-3.5 py-2.5 bg-[#031413] border border-[#164e48] rounded-xl text-sm text-white focus:outline-none focus:border-[#f87171]"
                  rows={3}
                  placeholder="Customer requested cancellation, item out of stock, payment rejected..."
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                />
              </div>

              <div className="p-3 bg-[#290d13] rounded-xl text-xs text-[#fca5a5] border border-[#dc2626]/40">
                Warning: Cancelling this order will release all active stock reservations. This action is permanently logged to the audit trail.
              </div>
            </div>

            <div className="flex justify-end gap-3 px-6 py-4 border-t border-[#164e48] bg-[#0c2e2a]">
              <button
                type="button"
                className="px-4 py-2 border border-[#164e48] rounded-xl text-sm font-medium text-[#a0c4c0] bg-[#082321] hover:bg-[#12423c] hover:text-white"
                onClick={() => setCancelModal(false)}
              >
                Go Back
              </button>
              <button
                type="button"
                className="px-4 py-2 bg-gradient-to-r from-[#e11d48] to-[#be123c] hover:from-[#be123c] hover:to-[#9f1239] text-white rounded-xl text-sm font-semibold shadow-lg shadow-[#e11d48]/20 transition-all disabled:opacity-50"
                disabled={cancelMutation.isPending || !cancelReason.trim()}
                onClick={() =>
                  cancelMutation.mutate({
                    orderId: selectedOrder.id,
                    reason: cancelReason,
                  })
                }
              >
                {cancelMutation.isPending ? 'Cancelling...' : 'Confirm Cancellation'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: Quick Book Customer Order ─────────────────────────────── */}
      {quickOrderModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-md z-50 flex items-center justify-center p-4 no-print">
          <div className="bg-[#082321] rounded-2xl shadow-2xl border border-[#164e48] max-w-3xl w-full max-h-[92vh] overflow-y-auto text-white">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#164e48] bg-[#0c2e2a]">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-[#0a2f2b] border border-[#164e48] rounded-xl text-[#38d4c5]">
                  <Sparkles size={20} />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white">
                    Quick Customer Order & Courier Booking
                  </h3>
                  <p className="text-xs text-[#7aa5a0]">
                    Instant order intake with automatic warehouse stock reservation
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setQuickOrderModal(false)
                    navigate('/sales/new-order')
                  }}
                  className="text-xs text-[#38d4c5] hover:underline px-2 py-1"
                >
                  Open Full Terminal →
                </button>
                <button
                  type="button"
                  className="text-[#7aa5a0] hover:text-white p-1.5 rounded-lg hover:bg-[#12423c]"
                  onClick={() => setQuickOrderModal(false)}
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                    Customer *
                  </label>
                  <select
                    value={qoCustomerId}
                    onChange={(e) => handleQoCustomerSelect(e.target.value)}
                    className="w-full px-3 py-2 bg-[#031413] border border-[#164e48] rounded-xl text-sm text-white"
                  >
                    <option value="">-- Select Customer --</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.customer_code}) • {c.phone}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                    Fulfillment Branch
                  </label>
                  <select
                    value={qoBranchId}
                    onChange={(e) => setQoBranchId(e.target.value)}
                    className="w-full px-3 py-2 bg-[#031413] border border-[#164e48] rounded-xl text-sm text-white"
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                    Delivery Mode
                  </label>
                  <select
                    value={qoDeliveryType}
                    onChange={(e) => setQoDeliveryType(e.target.value as DeliveryType)}
                    className="w-full px-3 py-2 bg-[#031413] border border-[#164e48] rounded-xl text-xs text-white"
                  >
                    <option value="courier">Courier Parcel Delivery</option>
                    <option value="store_pickup">Store Pickup</option>
                    <option value="internal_delivery">Direct Fleet Vehicle</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                    Courier Partner
                  </label>
                  <select
                    value={qoCourierName}
                    onChange={(e) => setQoCourierName(e.target.value)}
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
                    Expected Delivery Date
                  </label>
                  <input
                    type="date"
                    value={qoExpectedDate}
                    onChange={(e) => setQoExpectedDate(e.target.value)}
                    className="w-full px-3 py-2 bg-[#031413] border border-[#164e48] rounded-xl text-xs text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                    Delivery Address
                  </label>
                  <input
                    type="text"
                    value={qoAddress}
                    onChange={(e) => setQoAddress(e.target.value)}
                    placeholder="Street, City..."
                    className="w-full px-3 py-2 bg-[#031413] border border-[#164e48] rounded-xl text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                    Recipient Phone & Tracking # (Optional)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={qoPhone}
                      onChange={(e) => setQoPhone(e.target.value)}
                      placeholder="Phone"
                      className="w-1/2 px-3 py-2 bg-[#031413] border border-[#164e48] rounded-xl text-xs text-white font-mono"
                    />
                    <input
                      type="text"
                      value={qoTrackingNumber}
                      onChange={(e) => setQoTrackingNumber(e.target.value)}
                      placeholder="Auto AWB if blank"
                      className="w-1/2 px-3 py-2 bg-[#031413] border border-[#164e48] rounded-xl text-xs text-white font-mono"
                    />
                  </div>
                </div>
              </div>

              {/* Add Item Bar */}
              <div className="pt-2 border-t border-[#164e48]">
                <label className="block text-xs font-semibold text-[#38d4c5] uppercase tracking-wider mb-1.5">
                  Add Products to Reserve
                </label>
                <div className="flex gap-2">
                  <select
                    value={qoSelectedVariantId}
                    onChange={(e) => setQoSelectedVariantId(e.target.value)}
                    className="flex-1 px-3 py-2 bg-[#031413] border border-[#164e48] rounded-xl text-xs text-white"
                  >
                    <option value="">-- Select Product Variant --</option>
                    {variants.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.product?.name} — {v.variant_name} ({v.sku}) • LKR{' '}
                        {formatCurrency(v.retail_price)} • Avail: {v.available_quantity}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleQoAddVariant}
                    className="px-4 py-2 bg-[#00b4d8] hover:bg-[#0096c7] text-[#031413] rounded-xl text-xs font-bold"
                  >
                    + Add Line
                  </button>
                </div>
              </div>

              {qoLines.length > 0 && (
                <div className="border border-[#164e48] rounded-xl overflow-hidden">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-[#041917] text-[#7aa5a0] uppercase">
                      <tr>
                        <th className="p-2.5">Item</th>
                        <th className="p-2.5 text-center">Qty</th>
                        <th className="p-2.5 text-right">Price</th>
                        <th className="p-2.5 text-right">Total</th>
                        <th className="p-2.5"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#164e48]/50">
                      {qoLines.map((l, idx) => (
                        <tr key={l.product_variant_id}>
                          <td className="p-2.5">
                            <div className="font-semibold text-white">{l.variant_name}</div>
                            <div className="font-mono text-[10px] text-[#7aa5a0]">{l.sku}</div>
                          </td>
                          <td className="p-2.5 text-center">
                            <input
                              type="number"
                              min="1"
                              value={l.ordered_quantity}
                              onChange={(e) => {
                                const next = [...qoLines]
                                const q = Math.max(1, Number(e.target.value) || 1)
                                next[idx] = {
                                  ...l,
                                  ordered_quantity: q,
                                  line_total: q * l.unit_price,
                                }
                                setQoLines(next)
                              }}
                              className="w-14 px-1.5 py-1 text-center font-mono rounded bg-[#031413] border border-[#164e48]"
                            />
                          </td>
                          <td className="p-2.5 text-right font-mono">
                            {formatCurrency(l.unit_price)}
                          </td>
                          <td className="p-2.5 text-right font-mono font-bold text-[#38d4c5]">
                            {formatCurrency(l.line_total)}
                          </td>
                          <td className="p-2.5 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                setQoLines(qoLines.filter((_, i) => i !== idx))
                              }
                              className="text-rose-400 hover:text-rose-300"
                            >
                              <X size={14} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[#164e48]">
                <div>
                  <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                    Advance Deposit Paid (LKR)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max={qoGrandTotal}
                    value={qoAdvancePaid}
                    onChange={(e) => setQoAdvancePaid(Number(e.target.value) || 0)}
                    className="w-full px-3 py-2 bg-[#031413] border border-[#164e48] rounded-xl text-sm font-mono font-bold text-[#34d399]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                    Order Notes
                  </label>
                  <input
                    type="text"
                    value={qoNotes}
                    onChange={(e) => setQoNotes(e.target.value)}
                    placeholder="Delivery instructions..."
                    className="w-full px-3 py-2 bg-[#031413] border border-[#164e48] rounded-xl text-xs text-white"
                  />
                </div>
                <div className="bg-[#041917] p-3 rounded-xl border border-[#164e48] font-mono text-xs flex flex-col justify-center">
                  <div className="flex justify-between">
                    <span>Grand Total:</span>
                    <strong className="text-white">LKR {formatCurrency(qoGrandTotal)}</strong>
                  </div>
                  <div className="flex justify-between text-amber-300 font-bold mt-1">
                    <span>COD Balance:</span>
                    <span>LKR {formatCurrency(qoBalance)}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-3 px-6 py-4 border-t border-[#164e48] bg-[#0c2e2a]">
              <button
                type="button"
                onClick={() => setQuickOrderModal(false)}
                className="px-4 py-2 border border-[#164e48] rounded-xl text-sm font-medium text-[#a0c4c0] bg-[#082321]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={quickCreateMutation.isPending}
                onClick={handleSubmitQuickOrder}
                className="px-5 py-2 bg-[#00b4d8] hover:bg-[#0096c7] text-[#031413] rounded-xl text-sm font-bold shadow-lg"
              >
                {quickCreateMutation.isPending
                  ? 'Booking...'
                  : 'Confirm Order & Reserve Stock'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════
          PRINTABLE 1: SINGLE ORDER COURIER WAYBILL & PACKING SLIP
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
                  BABY BLOOM ERP — COURIER WAYBILL & PACKING SLIP
                </h1>
                <p style={{ fontSize: '12px', margin: '4px 0 0' }}>
                  Fulfillment Branch: {printOrder.branch?.name || 'Main Flagship Store - Colombo 03'}
                </p>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '18px', fontWeight: 800, fontFamily: 'monospace' }}>
                  {printOrder.order_number}
                </div>
                <div style={{ fontSize: '12px', fontFamily: 'monospace' }}>
                  AWB: {printOrder.tracking_number || 'STANDARD-DISPATCH'}
                </div>
                <div style={{ fontSize: '11px' }}>
                  Date: {new Date(printOrder.order_date).toLocaleDateString()}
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
                  DELIVER TO (RECIPIENT):
                </strong>
                <div style={{ fontSize: '15px', fontWeight: 700, marginTop: '4px' }}>
                  {printOrder.customer?.name} ({printOrder.customer?.customer_code})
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
                  LOGISTICS & COD INSTRUCTION:
                </strong>
                <div style={{ fontSize: '13px', marginTop: '4px' }}>
                  Courier Partner: <strong>{printOrder.courier_name || printOrder.delivery_type}</strong>
                </div>
                <div style={{ fontSize: '13px', marginTop: '2px' }}>
                  Order Status: <strong style={{ textTransform: 'uppercase' }}>{printOrder.order_status}</strong>
                </div>
                <div
                  style={{
                    marginTop: '6px',
                    padding: '6px 10px',
                    border: '2px solid #000',
                    fontSize: '14px',
                    fontWeight: 800,
                  }}
                >
                  COLLECT COD ON DELIVERY: LKR {formatCurrency(printOrder.balance_amount)}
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
                  <th style={{ padding: '6px' }}>Pick [✓]</th>
                  <th style={{ padding: '6px' }}>SKU</th>
                  <th style={{ padding: '6px' }}>Product Description</th>
                  <th style={{ padding: '6px', textAlign: 'right' }}>Qty</th>
                  <th style={{ padding: '6px', textAlign: 'right' }}>Unit Price</th>
                  <th style={{ padding: '6px', textAlign: 'right' }}>Line Total</th>
                </tr>
              </thead>
              <tbody>
                {(printOrder.items || []).map((item, idx) => (
                  <tr key={idx} style={{ borderBottom: '1px solid #ccc' }}>
                    <td style={{ padding: '6px', fontFamily: 'monospace' }}>[ &nbsp; ]</td>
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
                      {formatCurrency(item.unit_price)}
                    </td>
                    <td style={{ padding: '6px', textAlign: 'right', fontWeight: 700 }}>
                      {formatCurrency(item.line_total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                marginTop: '20px',
                paddingTop: '12px',
                borderTop: '2px solid #000',
                fontSize: '12px',
              }}
            >
              <div>
                <p>Notes: {printOrder.notes || 'Handle with care.'}</p>
                <p style={{ marginTop: '28px' }}>
                  Packed By: _______________________ &nbsp;&nbsp; Courier Rider Sign: _______________________
                </p>
                <p style={{ marginTop: '20px' }}>
                  Customer Signature & Date: ____________________________________________
                </p>
              </div>
              <div style={{ textAlign: 'right', minWidth: '220px' }}>
                <div>Grand Total: LKR {formatCurrency(printOrder.grand_total)}</div>
                <div>Advance Paid: LKR {formatCurrency(printOrder.advance_paid)}</div>
                <div style={{ fontSize: '15px', fontWeight: 800, marginTop: '4px' }}>
                  COD Balance Due: LKR {formatCurrency(printOrder.balance_amount)}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════
          PRINTABLE 2: FULL CUSTOMER ORDERS & DELIVERY REGISTER
      ═══════════════════════════════════════════════════════════════════ */}
      {!printOrder && (
        <div id="customer-orders-register-printable" className="hidden">
          <div style={{ fontFamily: 'Inter, sans-serif', color: '#000', padding: '8px' }}>
            <h1 style={{ fontSize: '20px', fontWeight: 800, margin: '0 0 4px' }}>
              BABY BLOOM ERP — CUSTOMER ORDERS & DELIVERY REGISTER
            </h1>
            <p style={{ fontSize: '11px', margin: '0 0 12px' }}>
              Generated: {new Date().toLocaleString()} • Total Orders: {orders.length} • Active Order Value: LKR {formatCurrency(totalValue)}
            </p>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
              <thead>
                <tr style={{ borderBottom: '2px solid #000', textAlign: 'left' }}>
                  <th style={{ padding: '5px' }}>Order #</th>
                  <th style={{ padding: '5px' }}>Date</th>
                  <th style={{ padding: '5px' }}>Customer</th>
                  <th style={{ padding: '5px' }}>Courier / Mode</th>
                  <th style={{ padding: '5px' }}>AWB #</th>
                  <th style={{ padding: '5px' }}>Status</th>
                  <th style={{ padding: '5px', textAlign: 'right' }}>Total (LKR)</th>
                  <th style={{ padding: '5px', textAlign: 'right' }}>Advance</th>
                  <th style={{ padding: '5px', textAlign: 'right' }}>COD Balance</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id} style={{ borderBottom: '1px solid #ccc' }}>
                    <td style={{ padding: '5px', fontFamily: 'monospace', fontWeight: 700 }}>
                      {o.order_number}
                    </td>
                    <td style={{ padding: '5px' }}>{o.order_date}</td>
                    <td style={{ padding: '5px' }}>{o.customer?.name}</td>
                    <td style={{ padding: '5px' }}>
                      {o.courier_name || o.delivery_type}
                    </td>
                    <td style={{ padding: '5px', fontFamily: 'monospace' }}>
                      {o.tracking_number || '-'}
                    </td>
                    <td style={{ padding: '5px', textTransform: 'uppercase' }}>
                      {o.order_status}
                    </td>
                    <td style={{ padding: '5px', textAlign: 'right' }}>
                      {formatCurrency(o.grand_total)}
                    </td>
                    <td style={{ padding: '5px', textAlign: 'right' }}>
                      {formatCurrency(o.advance_paid)}
                    </td>
                    <td style={{ padding: '5px', textAlign: 'right', fontWeight: 700 }}>
                      {formatCurrency(o.balance_amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
export default CustomerOrdersPage
