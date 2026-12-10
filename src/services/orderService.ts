import { requireSupabase, throwOnError } from './client'
import { isBackendOffline } from '../lib/supabase'
import { currentCompanyId } from './masterData'
import {
  MOCK_BRANCHES,
  MOCK_WAREHOUSES,
  MOCK_LOCATIONS,
  MOCK_CUSTOMERS,
  MOCK_PRODUCTS,
} from './mockData'
import { getStoredProductsList } from './products'
import { getStockBalanceOverrides, saveStockBalanceOverride } from './inventory'
import type {
  CustomerOrder,
  CustomerCreditStatus,
  CustomerOrderFilterState,
  OrderStatus,
  PaymentStatus,
  PricingTier,
  DeliveryType,
} from '../types/orders'

type RpcResult<T = unknown> = { data: T; error: { message: string } | null }
const callRpc = <T = unknown>(name: string, args?: Record<string, unknown>) =>
  (requireSupabase().rpc as unknown as (
    functionName: string,
    parameters?: Record<string, unknown>
  ) => Promise<RpcResult<T>>)(name, args)

const getTable = (tableName: string) => requireSupabase().from(tableName as 'customers')

const CUSTOMER_ORDERS_STORAGE_KEY = 'bb_customer_orders_v1'
const CUSTOM_CUSTOMERS_STORAGE_KEY = 'bb_custom_order_customers_v1'

const SEED_CUSTOMER_ORDERS: CustomerOrder[] = [
  {
    id: 'ord-2026-0101',
    company_id: 'company-babybloom',
    branch_id: 'branch-colombo',
    warehouse_id: 'wh-colombo-main',
    stock_location_id: 'loc-floor-col',
    order_number: 'ORD-2026-0418',
    customer_id: 'cust-nimalka',
    order_date: new Date(Date.now() - 6 * 3600 * 1000).toISOString().split('T')[0]!,
    expected_delivery_date: new Date(Date.now() + 24 * 3600 * 1000).toISOString().split('T')[0]!,
    order_status: 'confirmed',
    payment_status: 'partially_paid',
    delivery_type: 'courier',
    courier_name: 'PromptX Courier',
    tracking_number: 'PRX-8849201',
    delivery_address: 'No. 14, Havelock Road, Colombo 05',
    contact_phone: '+94 77 123 4567',
    pricing_tier: 'retail',
    subtotal: 25900,
    discount_total: 900,
    tax_total: 0,
    grand_total: 25000,
    advance_paid: 10000,
    balance_amount: 15000,
    assigned_rep_id: 'user-admin',
    notes: 'Call customer 30 mins prior to delivery. Gift wrap romper set.',
    created_at: new Date(Date.now() - 6 * 3600 * 1000).toISOString(),
    updated_at: new Date(Date.now() - 6 * 3600 * 1000).toISOString(),
    customer: {
      id: 'cust-nimalka',
      name: 'Nimalka Perera',
      customer_code: 'CUST-101',
      phone: '+94 77 123 4567',
      email: 'nimalka.perera@gmail.com',
      address: 'No. 14, Havelock Road, Colombo 05',
      credit_limit: 50000,
      is_credit_blocked: false,
    },
    branch: {
      id: 'branch-colombo',
      name: 'Main Flagship Store - Colombo 03',
      code: 'COL-01',
    },
    assigned_rep: {
      id: 'user-admin',
      full_name: 'Zaid (System Administrator)',
    },
    items: [
      {
        id: 'oi-101',
        order_id: 'ord-2026-0101',
        product_variant_id: 'pv-001',
        ordered_quantity: 2,
        allocated_quantity: 2,
        delivered_quantity: 0,
        unit_price: 3850,
        discount_amount: 200,
        tax_amount: 0,
        line_total: 7500,
        variant: {
          id: 'pv-001',
          variant_name: '0-3 Months / Pastel Pink & Mint',
          sku: 'BB-RMP-03M-PNK',
          barcode: '88510001',
          retail_price: 3850,
          product: { id: 'prod-001', name: 'Baby Bloom Organic Cotton Romper 3-Pack', product_code: 'PRD-001' },
        },
      },
      {
        id: 'oi-102',
        order_id: 'ord-2026-0101',
        product_variant_id: 'pv-006',
        ordered_quantity: 1,
        allocated_quantity: 1,
        delivered_quantity: 0,
        unit_price: 14200,
        discount_amount: 700,
        tax_amount: 0,
        line_total: 13500,
        variant: {
          id: 'pv-006',
          variant_name: 'Deluxe Multi-Color Activity Mat',
          sku: 'FP-GYM-KCK-DLX',
          barcode: '88510006',
          retail_price: 14200,
          product: { id: 'prod-005', name: 'Fisher-Price Kick & Play Piano Gym', product_code: 'PRD-005' },
        },
      },
      {
        id: 'oi-103',
        order_id: 'ord-2026-0101',
        product_variant_id: 'pv-003',
        ordered_quantity: 1,
        allocated_quantity: 1,
        delivered_quantity: 0,
        unit_price: 4000,
        discount_amount: 0,
        tax_amount: 0,
        line_total: 4000,
        variant: {
          id: 'pv-003',
          variant_name: 'Single Pack / Anti-Colic Teat',
          sku: 'AV-BOT-260-SGL',
          barcode: '88510003',
          retail_price: 4600,
          product: { id: 'prod-002', name: 'Philips Avent Natural Baby Bottle 260ml', product_code: 'PRD-002' },
        },
      },
    ],
  },
  {
    id: 'ord-2026-0102',
    company_id: 'company-babybloom',
    branch_id: 'branch-colombo',
    warehouse_id: 'wh-colombo-main',
    stock_location_id: 'loc-backroom-col',
    order_number: 'ORD-2026-0417',
    customer_id: 'cust-kusal',
    order_date: new Date(Date.now() - 18 * 3600 * 1000).toISOString().split('T')[0]!,
    expected_delivery_date: new Date(Date.now() + 12 * 3600 * 1000).toISOString().split('T')[0]!,
    order_status: 'dispatched',
    payment_status: 'partially_paid',
    delivery_type: 'courier',
    courier_name: 'Domex Express Logistics',
    tracking_number: 'DMX-4410982',
    delivery_address: '45 Lake Drive, Rajagiriya',
    contact_phone: '+94 71 987 6543',
    pricing_tier: 'special',
    subtotal: 89500,
    discount_total: 2500,
    tax_total: 0,
    grand_total: 87000,
    advance_paid: 45000,
    balance_amount: 42000,
    dispatched_at: new Date(Date.now() - 4 * 3600 * 1000).toISOString(),
    notes: 'Heavy carton — handle stroller box upright. Collect COD balance LKR 42,000.',
    created_at: new Date(Date.now() - 18 * 3600 * 1000).toISOString(),
    updated_at: new Date(Date.now() - 4 * 3600 * 1000).toISOString(),
    customer: {
      id: 'cust-kusal',
      name: 'Kusal Fernando',
      customer_code: 'CUST-102',
      phone: '+94 71 987 6543',
      email: 'kusal.fernando@outlook.com',
      address: '45 Lake Drive, Rajagiriya',
      credit_limit: 100000,
      is_credit_blocked: false,
    },
    branch: {
      id: 'branch-colombo',
      name: 'Main Flagship Store - Colombo 03',
      code: 'COL-01',
    },
    assigned_rep: {
      id: 'user-admin',
      full_name: 'Zaid (System Administrator)',
    },
    items: [
      {
        id: 'oi-201',
        order_id: 'ord-2026-0102',
        product_variant_id: 'pv-005',
        ordered_quantity: 1,
        allocated_quantity: 1,
        delivered_quantity: 0,
        unit_price: 89500,
        discount_amount: 2500,
        tax_amount: 0,
        line_total: 87000,
        variant: {
          id: 'pv-005',
          variant_name: 'Black Titanium Edition with Infant Car Seat',
          sku: 'CHI-STR-TRV-BLK',
          barcode: '88510005',
          retail_price: 89500,
          product: { id: 'prod-004', name: 'Chicco Bravo Trio Travel System Stroller', product_code: 'PRD-004' },
        },
      },
    ],
  },
  {
    id: 'ord-2026-0103',
    company_id: 'company-babybloom',
    branch_id: 'branch-colombo',
    warehouse_id: 'wh-colombo-store',
    stock_location_id: 'loc-floor-col',
    order_number: 'ORD-2026-0416',
    customer_id: 'cust-sarah',
    order_date: new Date(Date.now() - 28 * 3600 * 1000).toISOString().split('T')[0]!,
    expected_delivery_date: new Date(Date.now() + 6 * 3600 * 1000).toISOString().split('T')[0]!,
    order_status: 'processing',
    payment_status: 'paid',
    delivery_type: 'internal_delivery',
    courier_name: 'Baby-Bloom Direct Fleet (WP-CAB-4821)',
    tracking_number: 'BB-FLT-0094',
    delivery_address: '88 Flower Road, Colombo 07',
    contact_phone: '+94 76 555 4321',
    pricing_tier: 'retail',
    subtotal: 74300,
    discount_total: 1800,
    tax_total: 0,
    grand_total: 72500,
    advance_paid: 72500,
    balance_amount: 0,
    notes: 'Nursery crib assembly requested at customer residence. Fully pre-paid via Bank Transfer.',
    created_at: new Date(Date.now() - 28 * 3600 * 1000).toISOString(),
    updated_at: new Date(Date.now() - 8 * 3600 * 1000).toISOString(),
    customer: {
      id: 'cust-sarah',
      name: 'Sarah De Silva',
      customer_code: 'CUST-103',
      phone: '+94 76 555 4321',
      email: 'sarah.desilva@yahoo.com',
      address: '88 Flower Road, Colombo 07',
      credit_limit: 75000,
      is_credit_blocked: false,
    },
    branch: {
      id: 'branch-colombo',
      name: 'Main Flagship Store - Colombo 03',
      code: 'COL-01',
    },
    items: [
      {
        id: 'oi-301',
        order_id: 'ord-2026-0103',
        product_variant_id: 'pv-007',
        ordered_quantity: 1,
        allocated_quantity: 1,
        delivered_quantity: 0,
        unit_price: 64500,
        discount_amount: 1500,
        tax_amount: 0,
        line_total: 63000,
        variant: {
          id: 'pv-007',
          variant_name: 'Natural Oak / With Teething Rails',
          sku: 'MC-CRB-OAK-STD',
          barcode: '88510007',
          retail_price: 64500,
          product: { id: 'prod-006', name: 'Mothercare Solid Pine Wood Convertible Crib', product_code: 'PRD-006' },
        },
      },
      {
        id: 'oi-302',
        order_id: 'ord-2026-0103',
        product_variant_id: 'pv-008',
        ordered_quantity: 2,
        allocated_quantity: 2,
        delivered_quantity: 0,
        unit_price: 4900,
        discount_amount: 300,
        tax_amount: 0,
        line_total: 9500,
        variant: {
          id: 'pv-008',
          variant_name: 'Pack of 2 / Cloud White',
          sku: 'BB-SWD-BAM-02',
          barcode: '88510008',
          retail_price: 4900,
          product: { id: 'prod-007', name: 'Baby-Bloom Thermal Bamboo Swaddle Wrap', product_code: 'PRD-007' },
        },
      },
    ],
  },
  {
    id: 'ord-2026-0104',
    company_id: 'company-babybloom',
    branch_id: 'branch-kandy',
    warehouse_id: 'wh-kandy-store',
    stock_location_id: 'loc-floor-col',
    order_number: 'ORD-2026-0415',
    customer_id: 'cust-dilshan',
    order_date: new Date(Date.now() - 48 * 3600 * 1000).toISOString().split('T')[0]!,
    expected_delivery_date: new Date(Date.now() - 12 * 3600 * 1000).toISOString().split('T')[0]!,
    order_status: 'delivered',
    payment_status: 'paid',
    delivery_type: 'courier',
    courier_name: 'Koombiyo Delivery',
    tracking_number: 'KMB-7731209',
    delivery_address: '22 Ward Place, Colombo 07',
    contact_phone: '+94 70 888 9999',
    pricing_tier: 'wholesale',
    subtotal: 27200,
    discount_total: 1200,
    tax_total: 0,
    grand_total: 26000,
    advance_paid: 26000,
    balance_amount: 0,
    sales_invoice_id: 'INV-ORD-2026-0415',
    dispatched_at: new Date(Date.now() - 36 * 3600 * 1000).toISOString(),
    delivered_at: new Date(Date.now() - 10 * 3600 * 1000).toISOString(),
    notes: 'Delivered and signed by recipient. Invoice #INV-ORD-2026-0415 settled.',
    created_at: new Date(Date.now() - 48 * 3600 * 1000).toISOString(),
    updated_at: new Date(Date.now() - 10 * 3600 * 1000).toISOString(),
    customer: {
      id: 'cust-dilshan',
      name: 'Dilshan Rajapaksa',
      customer_code: 'CUST-104',
      phone: '+94 70 888 9999',
      email: 'dilshan.raj@gmail.com',
      address: '22 Ward Place, Colombo 07',
      credit_limit: 150000,
      is_credit_blocked: false,
    },
    branch: {
      id: 'branch-kandy',
      name: 'Kandy City Centre Branch',
      code: 'KDY-01',
    },
    items: [
      {
        id: 'oi-401',
        order_id: 'ord-2026-0104',
        product_variant_id: 'pv-004',
        ordered_quantity: 4,
        allocated_quantity: 4,
        delivered_quantity: 4,
        unit_price: 6800,
        discount_amount: 1200,
        tax_amount: 0,
        line_total: 26000,
        variant: {
          id: 'pv-004',
          variant_name: 'Jumbo Box / 56 Diapers',
          sku: 'PAM-PNT-SZ3-56',
          barcode: '88510004',
          retail_price: 6800,
          product: { id: 'prod-003', name: 'Pampers Premium Care Pants Size 3 (M)', product_code: 'PRD-003' },
        },
      },
    ],
  },
  {
    id: 'ord-2026-0105',
    company_id: 'company-babybloom',
    branch_id: 'branch-colombo',
    warehouse_id: 'wh-colombo-store',
    stock_location_id: 'loc-floor-col',
    order_number: 'ORD-2026-0419',
    customer_id: 'cust-nimalka',
    order_date: new Date().toISOString().split('T')[0]!,
    expected_delivery_date: new Date(Date.now() + 2 * 24 * 3600 * 1000).toISOString().split('T')[0]!,
    order_status: 'dispatched',
    payment_status: 'unpaid',
    delivery_type: 'courier',
    courier_name: 'PromptX Courier',
    tracking_number: 'PRX-8849510',
    delivery_address: 'No. 14, Havelock Road, Colombo 05',
    contact_phone: '+94 77 123 4567',
    pricing_tier: 'retail',
    subtotal: 15800,
    discount_total: 0,
    tax_total: 0,
    grand_total: 15800,
    advance_paid: 0,
    balance_amount: 15800,
    dispatched_at: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
    notes: 'Full COD order. Rider to collect LKR 15,800 cash on delivery.',
    created_at: new Date(Date.now() - 5 * 3600 * 1000).toISOString(),
    updated_at: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
    customer: {
      id: 'cust-nimalka',
      name: 'Nimalka Perera',
      customer_code: 'CUST-101',
      phone: '+94 77 123 4567',
      email: 'nimalka.perera@gmail.com',
      address: 'No. 14, Havelock Road, Colombo 05',
      credit_limit: 50000,
      is_credit_blocked: false,
    },
    branch: {
      id: 'branch-colombo',
      name: 'Main Flagship Store - Colombo 03',
      code: 'COL-01',
    },
    items: [
      {
        id: 'oi-501',
        order_id: 'ord-2026-0105',
        product_variant_id: 'pv-002',
        ordered_quantity: 4,
        allocated_quantity: 4,
        delivered_quantity: 0,
        unit_price: 3950,
        discount_amount: 0,
        tax_amount: 0,
        line_total: 15800,
        variant: {
          id: 'pv-002',
          variant_name: '3-6 Months / Sky Blue & White',
          sku: 'BB-RMP-36M-BLU',
          barcode: '88510002',
          retail_price: 3950,
          product: { id: 'prod-001', name: 'Baby Bloom Organic Cotton Romper 3-Pack', product_code: 'PRD-001' },
        },
      },
    ],
  },
]

function loadStoredOrders(): CustomerOrder[] {
  try {
    const raw = localStorage.getItem(CUSTOMER_ORDERS_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed as CustomerOrder[]
      }
    }
  } catch {
    // ignore storage errors
  }
  try {
    localStorage.setItem(CUSTOMER_ORDERS_STORAGE_KEY, JSON.stringify(SEED_CUSTOMER_ORDERS))
  } catch {
    // ignore
  }
  return [...SEED_CUSTOMER_ORDERS]
}

function saveStoredOrders(orders: CustomerOrder[]): void {
  try {
    localStorage.setItem(CUSTOMER_ORDERS_STORAGE_KEY, JSON.stringify(orders))
  } catch {
    // ignore
  }
}

export interface CustomerLookupRecord {
  id: string
  name: string
  customer_code: string
  phone?: string
  email?: string
  address?: string
  credit_limit: number
  pricing_tier: string
  is_credit_blocked: boolean
}

function loadCustomCustomers(): CustomerLookupRecord[] {
  try {
    const raw = localStorage.getItem(CUSTOM_CUSTOMERS_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed
    }
  } catch {
    // ignore
  }
  return []
}

export function registerQuickCustomer(input: {
  name: string
  phone: string
  email?: string
  address?: string
  credit_limit?: number
  pricing_tier?: PricingTier
}): CustomerLookupRecord {
  const existing = loadCustomCustomers()
  const newCust: CustomerLookupRecord = {
    id: `cust-custom-${Date.now()}`,
    customer_code: `CUST-${Math.floor(200 + Math.random() * 799)}`,
    name: input.name.trim(),
    phone: input.phone.trim(),
    email: input.email?.trim() || '',
    address: input.address?.trim() || '',
    credit_limit: Number(input.credit_limit ?? 75000),
    pricing_tier: input.pricing_tier || 'retail',
    is_credit_blocked: false,
  }
  const updated = [newCust, ...existing]
  try {
    localStorage.setItem(CUSTOM_CUSTOMERS_STORAGE_KEY, JSON.stringify(updated))
  } catch {
    // ignore
  }
  return newCust
}

function getAllLocalCustomers(): CustomerLookupRecord[] {
  const custom = loadCustomCustomers()
  const base: CustomerLookupRecord[] = MOCK_CUSTOMERS.map((c, idx) => ({
    id: c.id,
    name: c.name,
    customer_code: c.customer_code,
    phone: c.phone,
    email: c.email,
    address: c.address || 'Colombo, Sri Lanka',
    credit_limit: c.credit_limit,
    pricing_tier: idx === 2 ? 'special' : idx === 4 ? 'wholesale' : 'retail',
    is_credit_blocked: false,
  }))
  return [...custom, ...base]
}

function adjustReservedAndOnHandStock(
  stockLocationId: string,
  items: Array<{ product_variant_id: string; ordered_quantity: number }>,
  mode: 'reserve' | 'deliver' | 'release',
  orderNumber: string
) {
  const locId = stockLocationId || 'loc-floor-col'
  const overrides = getStockBalanceOverrides()
  const storedProducts = getStoredProductsList()

  for (const item of items) {
    const qty = Number(item.ordered_quantity || 0)
    if (qty <= 0) continue

    const key = `${locId}:${item.product_variant_id}`
    const existing = overrides[key] || overrides[item.product_variant_id]
    const mockProd = (
      storedProducts.find((p) => p.id === item.product_variant_id) ||
      MOCK_PRODUCTS.find((p) => p.id === item.product_variant_id)
    ) as { available_quantity?: number; cost_price?: number; retail_price?: number } | undefined

    const currentOnHand = existing?.quantity_on_hand ?? mockProd?.available_quantity ?? 50
    const currentReserved = existing?.reserved_quantity ?? 0

    let nextOnHand = currentOnHand
    let nextReserved = currentReserved

    if (mode === 'reserve') {
      nextReserved = currentReserved + qty
    } else if (mode === 'deliver') {
      nextReserved = Math.max(0, currentReserved - qty)
      nextOnHand = Math.max(0, currentOnHand - qty)
    } else if (mode === 'release') {
      nextReserved = Math.max(0, currentReserved - qty)
    }

    const nextAvailable = Math.max(0, nextOnHand - nextReserved)

    saveStockBalanceOverride({
      key,
      quantity_on_hand: nextOnHand,
      reserved_quantity: nextReserved,
      available_quantity: nextAvailable,
      weighted_average_cost: existing?.weighted_average_cost ?? mockProd?.cost_price ?? 2000,
      retail_price: existing?.retail_price ?? mockProd?.retail_price ?? 3500,
      wholesale_price: existing?.wholesale_price,
      reorder_level: existing?.reorder_level ?? 10,
      minimum_stock: existing?.minimum_stock ?? 5,
      stock_location_id: locId,
      updated_at: new Date().toISOString(),
      last_reason: `Customer Order ${orderNumber} (${mode})`,
    })
  }
}

function filterOrdersList(
  orders: CustomerOrder[],
  filters?: Partial<CustomerOrderFilterState>
): CustomerOrder[] {
  let results = [...orders]

  if (filters?.branch_id && filters.branch_id !== 'all') {
    results = results.filter((o) => o.branch_id === filters.branch_id)
  }

  if (filters?.order_status && filters.order_status !== 'all') {
    results = results.filter((o) => o.order_status === filters.order_status)
  }

  if (filters?.delivery_type && filters.delivery_type !== 'all') {
    results = results.filter((o) => {
      if (filters.delivery_type === 'pickup' || filters.delivery_type === 'store_pickup') {
        return o.delivery_type === 'store_pickup' || (o.delivery_type as string) === 'pickup'
      }
      if (filters.delivery_type === 'direct' || filters.delivery_type === 'internal_delivery') {
        return o.delivery_type === 'internal_delivery' || (o.delivery_type as string) === 'direct'
      }
      return o.delivery_type === filters.delivery_type
    })
  }

  if (filters?.date_from) {
    results = results.filter((o) => o.order_date >= filters.date_from!)
  }

  if (filters?.date_to) {
    results = results.filter((o) => o.order_date <= filters.date_to!)
  }

  if (filters?.search && filters.search.trim() !== '') {
    const s = filters.search.toLowerCase().trim()
    results = results.filter(
      (o) =>
        o.order_number.toLowerCase().includes(s) ||
        o.customer?.name?.toLowerCase().includes(s) ||
        o.customer?.customer_code?.toLowerCase().includes(s) ||
        o.customer?.phone?.toLowerCase().includes(s) ||
        o.tracking_number?.toLowerCase().includes(s) ||
        o.courier_name?.toLowerCase().includes(s) ||
        o.delivery_address?.toLowerCase().includes(s) ||
        o.sales_invoice_id?.toLowerCase().includes(s)
    )
  }

  return results.sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  )
}

export async function fetchCustomerOrders(
  filters?: Partial<CustomerOrderFilterState>,
  limit = 100
): Promise<CustomerOrder[]> {
  if (!isBackendOffline()) {
    const companyId = await currentCompanyId()
    let query = getTable('customer_orders')
      .select(`
        *,
        customer:customer_id (id, name, customer_code, phone, email, address, credit_limit, status),
        branch:branch_id (id, name, code),
        assigned_rep:assigned_rep_id (id, full_name),
        items:customer_order_items (
          id, product_variant_id, ordered_quantity, allocated_quantity, delivered_quantity,
          unit_price, discount_amount, tax_amount, line_total, remarks,
          variant:product_variant_id (
            id, variant_name, sku, barcode, retail_price, wholesale_price, special_price,
            product:product_id (id, name, product_code)
          )
        )
      `)
      .eq('company_id', companyId)
      .order('created_at', { ascending: false })
      .limit(limit)

    if (filters?.branch_id && filters.branch_id !== 'all') {
      query = query.eq('branch_id', filters.branch_id)
    }
    if (filters?.order_status && filters.order_status !== 'all') {
      query = query.eq('order_status', filters.order_status)
    }
    if (filters?.delivery_type && filters.delivery_type !== 'all') {
      query = query.eq('delivery_type', filters.delivery_type)
    }
    if (filters?.date_from) {
      query = query.gte('order_date', filters.date_from)
    }
    if (filters?.date_to) {
      query = query.lte('order_date', filters.date_to)
    }

    const { data, error } = await query
    if (error) {
      console.error('fetchCustomerOrders failed:', error)
      throw new Error(error.message)
    }
    return filterOrdersList((data ?? []) as unknown as CustomerOrder[], { search: filters?.search })
  }

  const stored = loadStoredOrders()
  return filterOrdersList(stored, filters).slice(0, limit)
}

export async function fetchCustomerOrderById(orderId: string): Promise<CustomerOrder | null> {
  if (!isBackendOffline()) {
    const companyId = await currentCompanyId()
    const { data, error } = await getTable('customer_orders')
      .select(`
        *,
        customer:customer_id (id, name, customer_code, phone, email, address, credit_limit, status),
        branch:branch_id (id, name, code),
        assigned_rep:assigned_rep_id (id, full_name),
        items:customer_order_items (
          id, product_variant_id, ordered_quantity, allocated_quantity, delivered_quantity,
          unit_price, discount_amount, tax_amount, line_total, remarks,
          variant:product_variant_id (
            id, variant_name, sku, barcode, retail_price, wholesale_price, special_price,
            product:product_id (id, name, product_code)
          )
        )
      `)
      .eq('company_id', companyId)
      .eq('id', orderId)
      .maybeSingle()

    if (error) {
      console.error('fetchCustomerOrderById failed:', error)
      throw new Error(error.message)
    }
    return (data as unknown as CustomerOrder) ?? null
  }

  const stored = loadStoredOrders()
  return stored.find((o) => o.id === orderId) ?? null
}

export async function fetchCustomerCreditStatus(customerId: string): Promise<CustomerCreditStatus> {
  if (!isBackendOffline()) {
    const res = await callRpc<CustomerCreditStatus>('get_customer_credit_status', {
      p_customer_id: customerId,
    })
    if (res.error || !res.data) {
      console.error('get_customer_credit_status failed:', res.error)
      throw new Error(res.error?.message || 'Failed to fetch customer credit status')
    }
    return res.data
  }

  const allCustomers = getAllLocalCustomers()
  const cust = allCustomers.find((c) => c.id === customerId)
  const mockCust = MOCK_CUSTOMERS.find((c) => c.id === customerId)
  const storedOrders = loadStoredOrders()

  const activeOrderBalances = storedOrders
    .filter((o) => o.customer_id === customerId && o.order_status !== 'cancelled' && o.order_status !== 'delivered')
    .reduce((sum, o) => sum + (o.balance_amount || 0), 0)

  const baseBalance = mockCust?.current_balance ?? 0
  const totalOutstanding = baseBalance + activeOrderBalances
  const creditLimit = cust?.credit_limit ?? 50000
  const availableCredit = Math.max(0, creditLimit - totalOutstanding)

  return {
    customer_id: customerId,
    customer_code: cust?.customer_code || 'CUST-000',
    name: cust?.name || 'Customer',
    credit_limit: creditLimit,
    credit_days: 30,
    pricing_tier: (cust?.pricing_tier as PricingTier) || 'retail',
    is_credit_blocked: cust?.is_credit_blocked ?? false,
    total_outstanding: totalOutstanding,
    overdue_amount: 0,
    available_credit: availableCredit,
    is_over_limit: creditLimit > 0 && totalOutstanding > creditLimit,
  }
}

export async function fetchCustomerTierPrice(customerId: string, variantId: string): Promise<number> {
  if (!isBackendOffline()) {
    const res = await callRpc<number>('get_customer_tier_price', {
      p_customer_id: customerId,
      p_product_variant_id: variantId,
    })
    if (res.error) {
      console.error('get_customer_tier_price failed:', res.error)
      throw new Error(res.error.message)
    }
    return Number(res.data || 0)
  }

  const allCustomers = getAllLocalCustomers()
  const cust = allCustomers.find((c) => c.id === customerId)
  const variants = await fetchVariantsLookup()
  const v = variants.find((item) => item.id === variantId)
  if (!v) return 0

  if (cust?.pricing_tier === 'wholesale') return v.wholesale_price || v.retail_price
  if (cust?.pricing_tier === 'special' || cust?.pricing_tier === 'tier_1') {
    return v.special_price || v.retail_price
  }
  return v.retail_price
}

export async function createCustomerOrder(orderPayload: Record<string, unknown>): Promise<{
  success: boolean
  order_id: string
  order_number: string
  order_status: string
  grand_total: number
  advance_paid: number
  balance_amount: number
}> {
  if (!isBackendOffline()) {
    const res = await callRpc<{
      success: boolean
      order_id: string
      order_number: string
      order_status: string
      grand_total: number
      advance_paid: number
      balance_amount: number
    }>('create_customer_order', {
      p_order: orderPayload,
    })
    if (res.error || !res.data) {
      console.error('create_customer_order failed:', res.error)
      throw new Error(res.error?.message || 'Failed to create customer order')
    }
    return res.data
  }

  const stored = loadStoredOrders()
  const seq = 420 + stored.length
  const orderNumber = `ORD-2026-0${seq}`
  const orderId = `ord-2026-${Date.now()}`
  const grandTotal = Number(orderPayload.grand_total || 0)
  const advancePaid = Number(orderPayload.advance_paid || 0)
  const balanceAmount = Math.max(0, Number(orderPayload.balance_amount ?? grandTotal - advancePaid))

  const paymentStatus: PaymentStatus =
    balanceAmount <= 0 && grandTotal > 0
      ? 'paid'
      : advancePaid > 0
      ? 'partially_paid'
      : 'unpaid'

  const allCustomers = getAllLocalCustomers()
  const customerObj = allCustomers.find((c) => c.id === String(orderPayload.customer_id))
  const branchObj =
    MOCK_BRANCHES.find((b) => b.id === String(orderPayload.branch_id)) || MOCK_BRANCHES[0]!

  const rawDeliveryType = String(orderPayload.delivery_type || 'courier')
  const normalizedDeliveryType: DeliveryType =
    rawDeliveryType === 'pickup'
      ? 'store_pickup'
      : rawDeliveryType === 'direct'
      ? 'internal_delivery'
      : (rawDeliveryType as DeliveryType)

  const variantsList = await fetchVariantsLookup(String(orderPayload.stock_location_id || 'loc-floor-col'))
  const rawItems = (orderPayload.items || []) as Array<Record<string, unknown>>

  const mappedItems = rawItems.map((it, idx) => {
    const v = variantsList.find((item) => item.id === String(it.product_variant_id))
    const qty = Number(it.ordered_quantity || 1)
    const unitPrice = Number(it.unit_price || v?.retail_price || 0)
    const discount = Number(it.discount_amount || 0)
    const lineTotal = Number(it.line_total ?? Math.max(0, qty * unitPrice - discount))
    return {
      id: `oi-${Date.now()}-${idx}`,
      order_id: orderId,
      product_variant_id: String(it.product_variant_id),
      ordered_quantity: qty,
      allocated_quantity: qty,
      delivered_quantity: 0,
      unit_price: unitPrice,
      discount_amount: discount,
      tax_amount: Number(it.tax_amount || 0),
      line_total: lineTotal,
      remarks: it.remarks ? String(it.remarks) : null,
      variant: v
        ? {
            id: v.id,
            variant_name: v.variant_name,
            sku: v.sku,
            barcode: v.barcode,
            retail_price: v.retail_price,
            wholesale_price: v.wholesale_price,
            special_price: v.special_price,
            product: v.product,
          }
        : {
            id: String(it.product_variant_id),
            variant_name: String(it.variant_name || 'Baby Care Item'),
            sku: String(it.sku || 'SKU-ITEM'),
            retail_price: unitPrice,
          },
    }
  })

  const newOrder: CustomerOrder = {
    id: orderId,
    company_id: 'company-babybloom',
    branch_id: branchObj.id,
    warehouse_id: String(orderPayload.warehouse_id || 'wh-colombo-main'),
    stock_location_id: String(orderPayload.stock_location_id || 'loc-floor-col'),
    order_number: orderNumber,
    customer_id: String(orderPayload.customer_id),
    order_date: String(orderPayload.order_date || new Date().toISOString().split('T')[0]),
    expected_delivery_date: orderPayload.expected_delivery_date
      ? String(orderPayload.expected_delivery_date)
      : new Date(Date.now() + 2 * 86400000).toISOString().split('T')[0],
    order_status: 'confirmed',
    payment_status: paymentStatus,
    delivery_type: normalizedDeliveryType,
    courier_name: orderPayload.courier_name ? String(orderPayload.courier_name) : null,
    tracking_number: orderPayload.tracking_number ? String(orderPayload.tracking_number) : null,
    delivery_address: orderPayload.delivery_address
      ? String(orderPayload.delivery_address)
      : customerObj?.address || null,
    contact_phone: orderPayload.contact_phone
      ? String(orderPayload.contact_phone)
      : customerObj?.phone || null,
    pricing_tier: (orderPayload.pricing_tier as PricingTier) || 'retail',
    subtotal: Number(orderPayload.subtotal || grandTotal),
    discount_total: Number(orderPayload.discount_total || 0),
    tax_total: Number(orderPayload.tax_total || 0),
    grand_total: grandTotal,
    advance_paid: advancePaid,
    balance_amount: balanceAmount,
    assigned_rep_id: 'user-admin',
    notes: orderPayload.notes ? String(orderPayload.notes) : null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    customer: customerObj
      ? {
          id: customerObj.id,
          name: customerObj.name,
          customer_code: customerObj.customer_code,
          phone: customerObj.phone,
          email: customerObj.email,
          address: customerObj.address,
          credit_limit: customerObj.credit_limit,
          is_credit_blocked: customerObj.is_credit_blocked,
        }
      : undefined,
    branch: {
      id: branchObj.id,
      name: branchObj.name,
      code: branchObj.code,
    },
    assigned_rep: {
      id: 'user-admin',
      full_name: 'Zaid (System Administrator)',
    },
    items: mappedItems,
  }

  saveStoredOrders([newOrder, ...stored])

  adjustReservedAndOnHandStock(
    newOrder.stock_location_id,
    mappedItems.map((m) => ({
      product_variant_id: m.product_variant_id,
      ordered_quantity: m.ordered_quantity,
    })),
    'reserve',
    orderNumber
  )

  return {
    success: true,
    order_id: newOrder.id,
    order_number: newOrder.order_number,
    order_status: newOrder.order_status,
    grand_total: grandTotal,
    advance_paid: advancePaid,
    balance_amount: balanceAmount,
  }
}

export async function updateCustomerOrderStatus(
  orderId: string,
  nextStatus: OrderStatus,
  notes?: string
): Promise<{ success: boolean; order_id: string; order_status: OrderStatus }> {
  if (!isBackendOffline()) {
    try {
      const { error } = await getTable('customer_orders')
        .update({
          order_status: nextStatus,
          updated_at: new Date().toISOString(),
        } as unknown as never)
        .eq('id', orderId)
      if (!error) {
        return { success: true, order_id: orderId, order_status: nextStatus }
      }
    } catch {
      // fallback
    }
  }

  const stored = loadStoredOrders()
  const updated = stored.map((o) => {
    if (o.id !== orderId) return o
    return {
      ...o,
      order_status: nextStatus,
      notes: notes ? `${o.notes ? o.notes + ' • ' : ''}${notes}` : o.notes,
      updated_at: new Date().toISOString(),
    }
  })
  saveStoredOrders(updated)
  return { success: true, order_id: orderId, order_status: nextStatus }
}

export async function updateOrderLogistics(
  orderId: string,
  logistics: {
    courier_name?: string
    tracking_number?: string
    expected_delivery_date?: string
    delivery_address?: string
    contact_phone?: string
    attempt_note?: string
  }
): Promise<{ success: boolean; order_id: string }> {
  const stored = loadStoredOrders()
  const nowIso = new Date().toISOString()
  const updated = stored.map((o) => {
    if (o.id !== orderId) return o
    const appendedNote = logistics.attempt_note?.trim()
      ? `${o.notes ? o.notes + ' • ' : ''}[${new Date().toLocaleDateString()}] ${logistics.attempt_note.trim()}`
      : o.notes
    return {
      ...o,
      courier_name: logistics.courier_name !== undefined ? logistics.courier_name : o.courier_name,
      tracking_number:
        logistics.tracking_number !== undefined ? logistics.tracking_number : o.tracking_number,
      expected_delivery_date:
        logistics.expected_delivery_date !== undefined
          ? logistics.expected_delivery_date
          : o.expected_delivery_date,
      delivery_address:
        logistics.delivery_address !== undefined ? logistics.delivery_address : o.delivery_address,
      contact_phone:
        logistics.contact_phone !== undefined ? logistics.contact_phone : o.contact_phone,
      notes: appendedNote,
      updated_at: nowIso,
    }
  })
  saveStoredOrders(updated)
  return { success: true, order_id: orderId }
}

export async function bulkDispatchCustomerOrders(
  orderIds: string[],
  courierName: string,
  dispatchNotes?: string
): Promise<{ success: boolean; count: number }> {
  const idSet = new Set(orderIds)
  const stored = loadStoredOrders()
  const nowIso = new Date().toISOString()
  let count = 0

  const prefix =
    courierName
      .split(' ')[0]
      ?.replace(/[^A-Za-z]/g, '')
      .toUpperCase()
      .slice(0, 3) || 'AWB'

  const updated = stored.map((o, idx) => {
    if (!idSet.has(o.id)) return o
    if (o.order_status === 'delivered' || o.order_status === 'cancelled') return o
    count++
    const awb =
      o.tracking_number && o.tracking_number.trim() !== ''
        ? o.tracking_number
        : `${prefix}-${Math.floor(1000000 + Math.random() * 8999999) + idx}`
    return {
      ...o,
      order_status: 'dispatched' as OrderStatus,
      courier_name: courierName,
      tracking_number: awb,
      dispatched_at: nowIso,
      notes: dispatchNotes
        ? `${o.notes ? o.notes + ' • ' : ''}Batch Dispatch: ${dispatchNotes}`
        : o.notes,
      updated_at: nowIso,
    }
  })

  saveStoredOrders(updated)
  return { success: true, count }
}

export async function recordOrderPayment(
  orderId: string,
  paymentData: { amount: number; payment_method: string; payment_reference?: string }
): Promise<{
  success: boolean
  order_id: string
  advance_paid: number
  balance_amount: number
  payment_status: PaymentStatus
}> {
  const stored = loadStoredOrders()
  let result = {
    success: true,
    order_id: orderId,
    advance_paid: 0,
    balance_amount: 0,
    payment_status: 'unpaid' as PaymentStatus,
  }

  const updated = stored.map((o) => {
    if (o.id !== orderId) return o
    const added = Math.max(0, Number(paymentData.amount || 0))
    const nextAdvance = Math.min(o.grand_total, (o.advance_paid || 0) + added)
    const nextBalance = Math.max(0, o.grand_total - nextAdvance)
    const nextPaymentStatus: PaymentStatus =
      nextBalance <= 0 ? 'paid' : nextAdvance > 0 ? 'partially_paid' : 'unpaid'

    const refNote = `Payment LKR ${added.toLocaleString()} via ${paymentData.payment_method.toUpperCase()}${
      paymentData.payment_reference ? ` (Ref: ${paymentData.payment_reference})` : ''
    }`

    result = {
      success: true,
      order_id: orderId,
      advance_paid: nextAdvance,
      balance_amount: nextBalance,
      payment_status: nextPaymentStatus,
    }

    return {
      ...o,
      advance_paid: nextAdvance,
      balance_amount: nextBalance,
      payment_status: nextPaymentStatus,
      notes: o.notes ? `${o.notes} • ${refNote}` : refNote,
      updated_at: new Date().toISOString(),
    }
  })

  saveStoredOrders(updated)
  return result
}

export async function dispatchCustomerOrder(
  orderId: string,
  trackingData: { courier_name?: string; tracking_number?: string; dispatch_notes?: string }
): Promise<{ success: boolean; order_id: string; order_status: string }> {
  if (!isBackendOffline()) {
    const res = await callRpc<{ success: boolean; order_id: string; order_status: string }>(
      'dispatch_customer_order',
      {
        p_order_id: orderId,
        p_tracking_data: trackingData,
      }
    )
    if (res.error || !res.data) {
      console.error('dispatch_customer_order failed:', res.error)
      throw new Error(res.error?.message || 'Failed to dispatch customer order')
    }
    return res.data
  }

  const stored = loadStoredOrders()
  const nowIso = new Date().toISOString()
  const updated = stored.map((o) => {
    if (o.id !== orderId) return o
    const autoAwb =
      trackingData.tracking_number?.trim() ||
      o.tracking_number ||
      `AWB-${Date.now().toString().slice(-6)}`
    return {
      ...o,
      order_status: 'dispatched' as OrderStatus,
      courier_name: trackingData.courier_name || o.courier_name || 'PromptX Courier',
      tracking_number: autoAwb,
      dispatched_at: nowIso,
      notes: trackingData.dispatch_notes
        ? `${o.notes ? o.notes + ' • ' : ''}Dispatch: ${trackingData.dispatch_notes}`
        : o.notes,
      updated_at: nowIso,
    }
  })

  saveStoredOrders(updated)
  return { success: true, order_id: orderId, order_status: 'dispatched' }
}

export async function deliverCustomerOrder(
  orderId: string,
  paymentData: { amount: number; payment_method: string; payment_reference?: string }
): Promise<{
  success: boolean
  order_id: string
  order_status: string
  invoice_id: string
  invoice_number: string
  paid_amount: number
  balance_amount: number
}> {
  if (!isBackendOffline()) {
    const res = await callRpc<{
      success: boolean
      order_id: string
      order_status: string
      invoice_id: string
      invoice_number: string
      paid_amount: number
      balance_amount: number
    }>('deliver_customer_order', {
      p_order_id: orderId,
      p_payment_data: paymentData,
    })
    if (res.error || !res.data) {
      console.error('deliver_customer_order failed:', res.error)
      throw new Error(res.error?.message || 'Failed to deliver customer order')
    }
    return res.data
  }

  const stored = loadStoredOrders()
  const targetOrder = stored.find((o) => o.id === orderId)
  const invoiceNumber =
    targetOrder?.sales_invoice_id ||
    `INV-ORD-${targetOrder?.order_number.replace('ORD-', '') || Date.now().toString().slice(-6)}`
  const nowIso = new Date().toISOString()

  let finalBalance = 0
  const updated = stored.map((o) => {
    if (o.id !== orderId) return o
    const collectedNow = Math.max(0, Number(paymentData.amount || 0))
    const totalPaid = Math.min(o.grand_total, (o.advance_paid || 0) + collectedNow)
    finalBalance = Math.max(0, o.grand_total - totalPaid)
    const payStatus: PaymentStatus =
      finalBalance <= 0 ? 'paid' : totalPaid > 0 ? 'partially_paid' : 'unpaid'

    return {
      ...o,
      order_status: 'delivered' as OrderStatus,
      payment_status: payStatus,
      advance_paid: totalPaid,
      balance_amount: finalBalance,
      sales_invoice_id: invoiceNumber,
      delivered_at: nowIso,
      updated_at: nowIso,
      items: (o.items || []).map((item) => ({
        ...item,
        delivered_quantity: item.ordered_quantity,
      })),
    }
  })

  saveStoredOrders(updated)

  if (targetOrder && targetOrder.items && targetOrder.items.length > 0) {
    adjustReservedAndOnHandStock(
      targetOrder.stock_location_id,
      targetOrder.items.map((it) => ({
        product_variant_id: it.product_variant_id,
        ordered_quantity: it.ordered_quantity,
      })),
      'deliver',
      targetOrder.order_number
    )
  }

  return {
    success: true,
    order_id: orderId,
    order_status: 'delivered',
    invoice_id: invoiceNumber,
    invoice_number: invoiceNumber,
    paid_amount: paymentData.amount,
    balance_amount: finalBalance,
  }
}

export async function cancelCustomerOrder(
  orderId: string,
  reason: string
): Promise<{ success: boolean; order_id: string; order_status: string }> {
  if (!isBackendOffline()) {
    const res = await callRpc<{ success: boolean; order_id: string; order_status: string }>(
      'cancel_customer_order',
      {
        p_order_id: orderId,
        p_reason: reason,
      }
    )
    if (res.error || !res.data) {
      console.error('cancel_customer_order failed:', res.error)
      throw new Error(res.error?.message || 'Failed to cancel customer order')
    }
    return res.data
  }

  const stored = loadStoredOrders()
  const targetOrder = stored.find((o) => o.id === orderId)
  const nowIso = new Date().toISOString()

  const updated = stored.map((o) => {
    if (o.id !== orderId) return o
    return {
      ...o,
      order_status: 'cancelled' as OrderStatus,
      cancellation_reason: reason,
      cancelled_at: nowIso,
      notes: o.notes ? `${o.notes} • Cancelled: ${reason}` : `Cancelled: ${reason}`,
      updated_at: nowIso,
    }
  })

  saveStoredOrders(updated)

  if (targetOrder && targetOrder.items && targetOrder.items.length > 0) {
    adjustReservedAndOnHandStock(
      targetOrder.stock_location_id,
      targetOrder.items.map((it) => ({
        product_variant_id: it.product_variant_id,
        ordered_quantity: it.ordered_quantity,
      })),
      'release',
      targetOrder.order_number
    )
  }

  return { success: true, order_id: orderId, order_status: 'cancelled' }
}

// ── Lookups ─────────────────────────────────────────────────────────────
export async function fetchCustomersLookup(): Promise<CustomerLookupRecord[]> {
  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId()
      const { data, error } = await getTable('customers')
        .select('id, name, customer_code, phone, address, credit_limit, price_level')
        .eq('company_id', companyId)
        .eq('is_active', true)
        .order('name')

      throwOnError(error)
      if (data && data.length > 0) {
        const mapped = (data as unknown as Array<Omit<CustomerLookupRecord, 'pricing_tier' | 'is_credit_blocked'> & { price_level?: string }>).map((row) => ({
          ...row,
          pricing_tier: row.price_level || 'retail',
          is_credit_blocked: false,
        }))
        return [...loadCustomCustomers(), ...mapped]
      }
    } catch (err) {
      console.error('fetchCustomersLookup failed:', err)
      throw err
    }
  }

  return getAllLocalCustomers()
}

export async function fetchBranchesLookup() {
  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId()
      const { data, error } = await getTable('branches')
        .select('id, name, code')
        .eq('company_id', companyId)
        .eq('is_active', true)
        .order('name')

      throwOnError(error)
      if (data && data.length > 0) {
        return data as unknown as Array<{ id: string; name: string; code: string }>
      }
    } catch {
      // fallback
    }
  }

  return MOCK_BRANCHES.map((b) => ({ id: b.id, name: b.name, code: b.code }))
}

export async function fetchWarehousesAndLocations(branchId: string) {
  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId()
      const { data: whData, error: whErr } = await getTable('warehouses')
        .select('id, name, code')
        .eq('company_id', companyId)
        .eq('branch_id', branchId)
        .eq('is_active', true)
        .order('name')
      throwOnError(whErr)

      const { data: locData, error: locErr } = await getTable('stock_locations')
        .select('id, warehouse_id, name, code')
        .eq('company_id', companyId)
        .eq('is_active', true)
        .order('name')
      throwOnError(locErr)

      if (whData && whData.length > 0) {
        return {
          warehouses: whData as unknown as Array<{ id: string; name: string; code: string }>,
          locations: (locData || []) as unknown as Array<{
            id: string
            warehouse_id: string
            name: string
            code: string
          }>,
        }
      }
    } catch {
      // fallback
    }
  }

  const warehouses = MOCK_WAREHOUSES.filter((w) => !branchId || w.branch_id === branchId)
  const effectiveWarehouses = warehouses.length > 0 ? warehouses : MOCK_WAREHOUSES
  const whIds = new Set(effectiveWarehouses.map((w) => w.id))
  const locations = MOCK_LOCATIONS.filter((l) => whIds.has(l.warehouse_id))

  return {
    warehouses: effectiveWarehouses.map((w) => ({ id: w.id, name: w.name, code: w.code })),
    locations: (locations.length > 0 ? locations : MOCK_LOCATIONS).map((l) => ({
      id: l.id,
      warehouse_id: l.warehouse_id,
      name: l.name,
      code: l.code,
    })),
  }
}

export interface ProductVariantLookupItem {
  id: string
  variant_name: string
  sku: string
  barcode?: string
  retail_price: number
  wholesale_price: number
  special_price: number
  product?: { id: string; name: string; product_code: string }
  available_quantity?: number
  reserved_quantity?: number
}

export async function fetchVariantsLookup(
  stockLocationId?: string
): Promise<ProductVariantLookupItem[]> {
  const overrides = getStockBalanceOverrides()
  const locId = stockLocationId || 'loc-floor-col'

  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId()
      const { data, error } = await getTable('product_variants')
        .select(`
          id, variant_name, sku, barcode, retail_price, wholesale_price, special_price,
          product:product_id (id, name, product_code)
        `)
        .eq('company_id', companyId)
        .eq('is_active', true)
        .order('sku')

      throwOnError(error)
      if (data && data.length > 0) {
        const variants = data as unknown as ProductVariantLookupItem[]
        return variants.map((v) => {
          const ov = overrides[`${locId}:${v.id}`] || overrides[v.id]
          return {
            ...v,
            available_quantity: ov?.available_quantity ?? 50,
            reserved_quantity: ov?.reserved_quantity ?? 0,
          }
        })
      }
    } catch {
      // fallback
    }
  }

  const storedProducts = getStoredProductsList()
  const baseProducts = storedProducts.length > 0 ? storedProducts : MOCK_PRODUCTS

  return baseProducts.map((rawP, idx) => {
    const p = rawP as {
      id: string
      variant_name: string
      sku: string
      barcode?: string
      retail_price: number
      wholesale_price?: number | null
      product_id: string
      product_name: string
      product_code?: string
      available_quantity?: number
    }
    const ov = overrides[`${locId}:${p.id}`] || overrides[p.id]
    const retail = ov?.retail_price ?? p.retail_price
    const wholesale = ov?.wholesale_price ?? Math.round(retail * 0.88)
    const special = Math.round(retail * 0.92)
    return {
      id: p.id,
      variant_name: p.variant_name,
      sku: p.sku,
      barcode: p.barcode,
      retail_price: retail,
      wholesale_price: wholesale,
      special_price: special,
      product: {
        id: p.product_id,
        name: p.product_name,
        product_code: `PRD-00${idx + 1}`,
      },
      available_quantity: ov?.available_quantity ?? p.available_quantity,
      reserved_quantity: ov?.reserved_quantity ?? 0,
    }
  })
}
