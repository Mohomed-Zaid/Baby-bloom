import { requireSupabase, throwOnError } from './client'
import { currentCompanyId } from './masterData'
import { useAuthStore } from '../stores/authStore'
import { recordActiveShiftTransactionIfCash } from './shiftService'
import { isBackendOffline } from '../lib/supabase'
import { getStoredProductsList } from './products'
import { getStockBalanceOverrides, saveStockBalanceOverride, type StockBalanceOverride } from './inventory'
import { MOCK_PRODUCTS, MOCK_CUSTOMERS, MOCK_INVOICES, MOCK_BRANCHES, type MockProductVariant } from './mockData'
import type {
  CustomerBalance, CustomerStatement, InvoicePaymentRow,
  PosProduct, SalesActionResult, SalesFilters, SalesInvoiceItemRow,
  SalesInvoiceRow, SalesReturnEligibility, SalesReturnRow,
  SalesReturnItemDetail, CustomerRefundRow,
  CreateSalesDraftHeader, CreateSalesDraftItem, CreateSalesDraftPayment,
  SalesDocumentStatus
} from '../types/sales'

type Page<T> = { rows: T[]; count: number }
type RpcResult = { data: unknown; error: { message: string } | null }
const db = () => requireSupabase() as unknown as ReturnType<typeof requireSupabase>
const rpc = (name: string, args: Record<string, unknown>) =>
  (requireSupabase().rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<RpcResult>)(name, args)
const safe = (v: string) => v.replaceAll(',', ' ').replaceAll('%', '\\%')
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isUuid = (v?: string | null): v is string => Boolean(v && UUID_RE.test(v))

async function ensureWalkInCustomerId(branchId: string): Promise<string> {
  const client = requireSupabase()
  const companyId = await currentCompanyId()
  const { data: existing, error: lookupErr } = await client
    .from('customers')
    .select('id')
    .eq('company_id', companyId)
    .is('deleted_at', null)
    .or('customer_code.eq.WALK-IN,name.ilike.%walk-in%')
    .limit(1)
    .maybeSingle()

  if (lookupErr) {
    console.error('Walk-in customer lookup failed:', lookupErr)
    throw new Error(lookupErr.message)
  }
  const existingId = (existing as { id?: string } | null)?.id
  if (existingId) return existingId

  if (!isUuid(branchId)) {
    throw new Error('Please select a valid Branch before creating an invoice.')
  }

  const { data: created, error: createErr } = await client
    .from('customers')
    .insert({
      company_id: companyId,
      branch_id: branchId,
      customer_code: 'WALK-IN',
      customer_type: 'retail',
      name: 'Walk-in Cash Customer',
      is_active: true,
    } as never)
    .select('id')
    .single()

  if (createErr) {
    console.error('Auto-creating Walk-in Cash Customer failed:', createErr)
    throw new Error(createErr.message)
  }
  return (created as unknown as { id: string }).id
}

const mapMockToPos = (p: MockProductVariant): PosProduct => ({
  product_variant_id: p.id,
  product_id: p.product_id,
  product_code: p.sku.split('-')[0] || 'PROD',
  product_name: p.product_name,
  variant_name: p.variant_name,
  sku: p.sku,
  barcode: p.barcode,
  base_unit_id: 'unit-pcs',
  unit_name: 'Pcs',
  retail_price: p.retail_price,
  wholesale_price: Math.round(p.retail_price * 0.85),
  special_price: p.retail_price,
  last_cost: p.cost_price,
  available_quantity: p.available_quantity,
  company_available_quantity: p.available_quantity,
  track_stock: true,
  allow_negative_stock: true,
  tax_rate: 0,
})

const mapMockInvoiceToRow = (inv: typeof MOCK_INVOICES[0]): SalesInvoiceRow => ({
  id: inv.id,
  company_id: 'company-babybloom',
  branch_id: inv.branch_id,
  warehouse_id: 'wh-colombo-main',
  stock_location_id: 'loc-floor-col',
  invoice_number: inv.invoice_number,
  customer_id: inv.customer_id,
  invoice_date: inv.invoice_date.split('T')[0] ?? inv.invoice_date,
  due_date: new Date(Date.now() + 14 * 86400 * 1000).toISOString().split('T')[0] ?? '',
  invoice_type: inv.payment_method === 'credit' ? 'credit' : 'cash',
  status: inv.status,
  subtotal: inv.total_amount,
  item_discount_total: 0,
  bill_discount_type: 'none',
  bill_discount_value: 0,
  bill_discount_amount: 0,
  tax_total: 0,
  grand_total: inv.total_amount,
  paid_amount: inv.paid_amount,
  balance_amount: inv.balance_amount,
  change_amount: 0,
  returned_amount: 0,
  payment_status: inv.balance_amount === 0 ? 'paid' : inv.paid_amount > 0 ? 'partial' : 'unpaid',
  rep_id: null,
  cashier_id: 'user-admin',
  notes: 'POS transaction',
  internal_reference: null,
  reversal_of_id: null,
  created_at: inv.invoice_date,
  created_by: 'user-admin',
  posted_at: inv.invoice_date,
  held_at: null,
  cancelled_at: null,
  customer_code: inv.customer_id === 'cust-walkin' ? 'WALK-IN' : 'CUST-001',
  customer_name: inv.customer_name,
  customer_phone: '+94 77 123 4567',
  customer_type: 'retail',
  credit_limit: 50000,
  branch_name: inv.branch_name,
  warehouse_name: 'Colombo Central Warehouse',
  location_name: 'Ground Floor Racks A & B',
  created_user: 'Zaid (System Administrator)',
})

export interface StoredSalesInvoice {
  header: SalesInvoiceRow
  items: SalesInvoiceItemRow[]
  payments: InvoicePaymentRow[]
}

export const STORAGE_KEY_INVOICES = 'bb_sales_invoices'

export function getStoredInvoices(): StoredSalesInvoice[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_INVOICES)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length > 0) return parsed as StoredSalesInvoice[]
    }
  } catch (err) {
    console.warn('Could not read stored invoices from localStorage:', err)
  }
  return MOCK_INVOICES.map((inv) => ({
    header: mapMockInvoiceToRow(inv),
    items: [
      {
        id: `item-${inv.id}-1`,
        company_id: 'company-babybloom',
        invoice_id: inv.id,
        product_variant_id: 'pv-001',
        product_id: 'prod-001',
        product_code: 'APP-ROM-01',
        product_name: 'Organic Cotton Newborn Romper',
        variant_name: 'Newborn / Mint Green',
        sku: 'ROM-NB-MNT',
        barcode: '88510001',
        quantity: Math.max(1, Math.floor(inv.total_amount / 2450)),
        unit_price: 2450,
        discount_type: 'none',
        discount_value: 0,
        discount_amount: 0,
        tax_rate: 0,
        tax_amount: 0,
        line_subtotal: inv.total_amount,
        line_total: inv.total_amount,
        cost_price: 1600,
        batch_reference: null,
        warranty_period: null,
        remarks: null,
        created_at: inv.invoice_date,
      },
    ],
    payments: [
      {
        id: `pay-${inv.id}`,
        company_id: 'company-babybloom',
        branch_id: inv.branch_id,
        invoice_id: inv.id,
        customer_id: inv.customer_id,
        payment_number: `PAY-${inv.id}`,
        payment_date: inv.invoice_date,
        payment_method: (inv.payment_method || 'cash') as StoredSalesInvoice['payments'][number]['payment_method'],
        amount: inv.paid_amount,
        bank_account_id: null,
        card_reference: null,
        cheque_number: null,
        cheque_date: null,
        cheque_status: 'cleared',
        notes: null,
        status: 'posted',
        clearing_status: 'cleared',
        created_at: inv.invoice_date,
        created_by: 'user-admin',
        posted_at: inv.invoice_date,
        reversed_at: null,
        reversal_reason: null,
        customer_code: inv.customer_id === 'cust-walkin' ? 'WALK-IN' : 'CUST-001',
        customer_name: inv.customer_name,
        branch_name: inv.branch_name,
        invoice_number: inv.invoice_number,
        bank_account_name: null,
        created_user: 'Admin',
      },
    ],
  }))
}

export function saveStoredInvoices(list: StoredSalesInvoice[]) {
  try {
    localStorage.setItem(STORAGE_KEY_INVOICES, JSON.stringify(list))
  } catch (err) {
    console.warn('Could not save stored invoices to localStorage:', err)
  }
}

// ─── Product lookup ───────────────────────────────────────────────────────────

function applyStockOverrideToPosProduct(
  p: PosProduct,
  overrides: Record<string, StockBalanceOverride>,
  locationId?: string
): PosProduct {
  const ov =
    (locationId ? overrides[`${locationId}:${p.product_variant_id}`] : undefined) ||
    overrides[`:${p.product_variant_id}`] ||
    overrides[p.product_variant_id] ||
    Object.entries(overrides).find(([k]) => k.endsWith(`:${p.product_variant_id}`))?.[1]

  if (!ov) return p

  const avail = Number(ov.available_quantity ?? Math.max(0, Number(ov.quantity_on_hand) - Number(ov.reserved_quantity ?? 0)))
  return {
    ...p,
    available_quantity: avail,
    company_available_quantity: avail,
    retail_price: ov.retail_price !== undefined ? Number(ov.retail_price) : p.retail_price,
    wholesale_price: ov.wholesale_price !== undefined ? Number(ov.wholesale_price) : p.wholesale_price,
    last_cost: ov.weighted_average_cost !== undefined ? Number(ov.weighted_average_cost) : p.last_cost,
  }
}

export async function listPosProducts(search = '', locationId?: string): Promise<PosProduct[]> {
  const overrides = getStockBalanceOverrides()
  if (!isBackendOffline()) {
    try {
      const trimmed = search.trim()
      let q = requireSupabase().from('pos_product_search').select('*').order('product_name').limit(200)

      if (trimmed) {
        const s = safe(trimmed)
        const { data: pbMatches } = await db()
          .from('product_barcodes')
          .select('product_variant_id')
          .ilike('barcode', `%${s}%`)
          .limit(30)

        const extraVariantIds = ((pbMatches ?? []) as unknown as Array<{ product_variant_id: string }>).map(m => m.product_variant_id)

        let orClause = `product_code.ilike.%${s}%,product_name.ilike.%${s}%,variant_name.ilike.%${s}%,sku.ilike.%${s}%,barcode.ilike.%${s}%`
        if (extraVariantIds.length > 0) {
          orClause += `,product_variant_id.in.(${extraVariantIds.join(',')})`
        }
        q = q.or(orClause)
      }

      const { data, error } = await q
      if (error) {
        console.error('listPosProducts failed:', error)
        throw new Error(error.message)
      }
      if (data) {
        if (data.length === 0) return []
        const products = (data ?? []) as unknown as PosProduct[]
        if (isUuid(locationId) && products.length > 0) {
          const variantIds = products.map(p => p.product_variant_id)
          const { data: stockData, error: stockError } = await requireSupabase()
            .from('current_stock')
            .select('product_variant_id, available_quantity')
            .eq('stock_location_id', locationId)
            .in('product_variant_id', variantIds)

          if (!stockError && stockData) {
            const map = new Map(
              (stockData as unknown as Array<{ product_variant_id: string; available_quantity: number }>).map(
                s => [s.product_variant_id, Number(s.available_quantity ?? 0)]
              )
            )
            return products.map(p => ({
              ...p,
              company_available_quantity: Number(p.available_quantity ?? 0),
              available_quantity: map.get(p.product_variant_id) ?? 0,
            }))
          }
          if (stockError) {
            console.error('listPosProducts current_stock lookup failed:', stockError)
          }
        }
        return products.map(p => ({
          ...p,
          company_available_quantity: Number(p.available_quantity ?? 0),
          available_quantity: Number(p.available_quantity ?? 0),
        }))
      }
    } catch (err) {
      console.error('listPosProducts failed:', err)
      throw err
    }
  }

  // Merge stored products with MOCK_PRODUCTS
  const storedProdRows = getStoredProductsList()
  const allPos: PosProduct[] = []

  for (const p of storedProdRows) {
    for (const v of p.variants || []) {
      allPos.push({
        product_variant_id: v.id,
        product_id: p.id,
        product_code: p.product_code,
        product_name: p.name,
        variant_name: v.colour || 'Default',
        sku: v.sku,
        barcode: v.barcode,
        base_unit_id: 'unit-pcs',
        unit_name: 'Pcs',
        retail_price: v.retail_price,
        wholesale_price: v.wholesale_price || Math.round(v.retail_price * 0.85),
        special_price: v.special_price || v.retail_price,
        last_cost: v.purchase_price,
        available_quantity: 50,
        company_available_quantity: 50,
        track_stock: true,
        allow_negative_stock: true,
        tax_rate: 0,
      })
    }
  }

  if (allPos.length === 0) {
    allPos.push(...MOCK_PRODUCTS.map(mapMockToPos))
  }

  const withOverrides = allPos.map(p => applyStockOverrideToPosProduct(p, overrides, locationId))

  if (search.trim()) {
    const s = search.toLowerCase().trim()
    return withOverrides.filter(
      p =>
        p.product_name.toLowerCase().includes(s) ||
        p.sku.toLowerCase().includes(s) ||
        (p.barcode && p.barcode.includes(s)) ||
        p.product_code.toLowerCase().includes(s)
    )
  }
  return withOverrides
}

export async function findPosByBarcode(barcode: string, _locationId?: string): Promise<PosProduct | null> {
  const cleanCode = barcode.trim()
  if (!cleanCode) return null

  if (!isBackendOffline()) {
    try {
      // 1. Direct exact match on variant barcode in pos_product_search
      const { data: initialData, error: initialErr } = await requireSupabase()
        .from('pos_product_search')
        .select('*')
        .eq('barcode', cleanCode)
        .limit(1)
        .maybeSingle()

      let data = initialData

      // 2. Check secondary/pack barcodes in product_barcodes table
      if (!data && !initialErr) {
        const { data: pbData } = await db()
          .from('product_barcodes')
          .select('product_variant_id')
          .eq('barcode', cleanCode)
          .limit(1)
          .maybeSingle()

        const matchedVariantId = (pbData as { product_variant_id?: string } | null)?.product_variant_id
        if (matchedVariantId) {
          const { data: vData } = await requireSupabase()
            .from('pos_product_search')
            .select('*')
            .eq('product_variant_id', matchedVariantId)
            .limit(1)
            .maybeSingle()
          data = vData
        }
      }

      if (data) {
        const p = { ...(data as unknown as PosProduct) }
        p.company_available_quantity = Number(p.available_quantity ?? 0)
        if (isUuid(_locationId)) {
          const { data: locRow } = await requireSupabase()
            .from('current_stock')
            .select('available_quantity')
            .eq('stock_location_id', _locationId)
            .eq('product_variant_id', p.product_variant_id)
            .maybeSingle()
          p.available_quantity = Number((locRow as { available_quantity?: number } | null)?.available_quantity ?? 0)
        }
        return p
      }
      return null
    } catch (err) {
      console.error('findPosProductByBarcode failed:', err)
      throw err
    }
  }

  const all = await listPosProducts('', _locationId)
  const match = all.find(p => p.barcode === cleanCode || p.sku.toLowerCase() === cleanCode.toLowerCase())
  return match || null
}

// ─── Draft / hold / recall ───────────────────────────────────────────────────

export async function createSalesDraft(
  header: CreateSalesDraftHeader,
  items: CreateSalesDraftItem[],
  payments: CreateSalesDraftPayment[] = []
): Promise<SalesActionResult> {
  if (!isBackendOffline()) {
    if (!isUuid(header.branch_id) || !isUuid(header.warehouse_id) || !isUuid(header.stock_location_id)) {
      throw new Error('Please select a valid Branch, Warehouse, and Stock Location before saving an invoice.')
    }
    const resolvedCustomerId = isUuid(header.customer_id)
      ? header.customer_id
      : await ensureWalkInCustomerId(header.branch_id)

    const resolvedHeader = {
      ...header,
      customer_id: resolvedCustomerId,
    }

    const { data, error } = await rpc('create_sales_draft', {
      p_header: resolvedHeader,
      p_items: items,
      p_payments: payments,
    })
    if (error) {
      console.error('createSalesDraft RPC failed:', error)
      throw new Error(error.message)
    }
    if (!data) {
      throw new Error('create_sales_draft returned no data.')
    }
    return data as SalesActionResult
  }

  const docId = `inv-${Date.now()}`
  const docNum = `INV-2026-${Math.floor(10000 + Math.random() * 90000)}`
  const subtotal = items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0)

  const discVal = header.bill_discount_value ?? 0
  let billDiscAmount = 0
  if (header.bill_discount_type === 'percentage') {
    billDiscAmount = subtotal * (discVal / 100)
  } else if (header.bill_discount_type === 'fixed') {
    billDiscAmount = Math.min(discVal, subtotal)
  }
  const grandTotal = Math.max(0, subtotal - billDiscAmount)
  const paid = payments.reduce((sum, p) => sum + p.amount, 0)
  const balance = Math.max(0, grandTotal - paid)
  const change = Math.max(0, paid - grandTotal)

  let customer = MOCK_CUSTOMERS.find((c) => c.id === header.customer_id)
  if (!customer && header.customer_id && header.customer_id !== 'cust-walkin' && !isBackendOffline()) {
    try {
      const { data: remoteCust } = await requireSupabase()
        .from('customers')
        .select('id, customer_code, name, phone, email, credit_limit, address')
        .eq('id', header.customer_id)
        .maybeSingle()
      if (remoteCust) {
        const rc = remoteCust as unknown as {
          id: string
          customer_code?: string
          name?: string
          phone?: string
          email?: string
          credit_limit?: number
          address?: string
        }
        customer = {
          id: rc.id,
          customer_code: rc.customer_code || 'CUST',
          name: rc.name || 'Customer',
          phone: rc.phone || '',
          email: rc.email || '',
          credit_limit: Number(rc.credit_limit || 50000),
          current_balance: 0,
          is_active: true,
          address: rc.address || '',
        }
      }
    } catch (err) {
      console.error('Failed to look up customer for sales draft:', err)
    }
  }
  const extraHeader = header as unknown as { customer_name?: string; customer_code?: string }
  const custName =
    extraHeader.customer_name ||
    customer?.name ||
    (header.customer_id === 'cust-walkin' ? 'Walk-in Cash Customer' : 'Cash Customer')
  const custCode = extraHeader.customer_code || customer?.customer_code || 'CUST'
  const branch = MOCK_BRANCHES.find((b) => b.id === header.branch_id)
  const branchName = branch?.name || 'Main Flagship Store - Colombo 03'

  const allProducts = getStoredProductsList()
  const activeUser = useAuthStore.getState().user
  const actorId = header.cashier_id || activeUser?.id || 'user-admin'
  const actorName = activeUser?.displayName || activeUser?.email || 'Admin'

  const invoiceRow: SalesInvoiceRow = {
    id: docId,
    company_id: 'company-babybloom',
    branch_id: header.branch_id,
    warehouse_id: header.warehouse_id,
    stock_location_id: header.stock_location_id,
    invoice_number: docNum,
    customer_id: header.customer_id,
    invoice_date: header.invoice_date || new Date().toISOString().split('T')[0]!,
    due_date: header.due_date || header.invoice_date || new Date().toISOString().split('T')[0]!,
    invoice_type: header.invoice_type || 'cash',
    status: 'draft',
    subtotal,
    item_discount_total: 0,
    bill_discount_type: header.bill_discount_type || 'none',
    bill_discount_value: discVal,
    bill_discount_amount: billDiscAmount,
    tax_total: 0,
    grand_total: grandTotal,
    paid_amount: Math.min(paid, grandTotal),
    balance_amount: balance,
    change_amount: change,
    returned_amount: 0,
    payment_status: balance === 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid',
    rep_id: header.rep_id || null,
    cashier_id: actorId,
    notes: header.notes || null,
    internal_reference: header.internal_reference || null,
    reversal_of_id: null,
    created_at: new Date().toISOString(),
    created_by: actorId,
    posted_at: null,
    held_at: null,
    cancelled_at: null,
    customer_code: custCode,
    customer_name: custName,
    customer_phone: customer?.phone || '+94 77 123 4567',
    customer_type: 'retail',
    credit_limit: customer?.credit_limit || 50000,
    branch_name: branchName,
    warehouse_name: 'Colombo Central Warehouse',
    location_name: 'Ground Floor Racks A & B',
    created_user: actorName,
  }

  const invoiceItems: SalesInvoiceItemRow[] = items.map((it, idx) => {
    let pName = 'Product'
    let pCode = 'PRD'
    let vName = 'Standard'
    let sku = 'SKU'
    let barcode: string | null = null

    for (const p of allProducts) {
      const v = (p.variants || []).find((vr) => vr.id === it.product_variant_id)
      if (v) {
        pName = p.name
        pCode = p.product_code
        vName = v.colour || 'Default'
        sku = v.sku
        barcode = v.barcode
        break
      }
    }

    const itemDiscVal = it.discount_value ?? 0
    const lineBase = it.quantity * it.unit_price
    const da =
      it.discount_type === 'percentage'
        ? lineBase * (itemDiscVal / 100)
        : it.discount_type === 'fixed'
        ? Math.min(itemDiscVal, lineBase)
        : 0

    return {
      id: `item-${docId}-${idx + 1}`,
      company_id: 'company-babybloom',
      invoice_id: docId,
      product_variant_id: it.product_variant_id,
      product_id: 'prod-001',
      product_code: pCode,
      product_name: pName,
      variant_name: vName,
      sku,
      barcode,
      quantity: it.quantity,
      unit_price: it.unit_price,
      discount_type: it.discount_type ?? 'none',
      discount_value: itemDiscVal,
      discount_amount: da,
      tax_rate: it.tax_rate ?? 0,
      tax_amount: 0,
      line_subtotal: lineBase,
      line_total: lineBase - da,
      cost_price: it.unit_price * 0.7,
      batch_reference: null,
      warranty_period: null,
      created_at: new Date().toISOString(),
      remarks: it.remarks || null,
    }
  })

  const invoicePayments: InvoicePaymentRow[] = payments.map((pm, idx) => ({
    id: `pay-${docId}-${idx + 1}`,
    company_id: 'company-babybloom',
    branch_id: header.branch_id,
    invoice_id: docId,
    customer_id: header.customer_id,
    payment_number: `PAY-${docId}-${idx + 1}`,
    payment_date: invoiceRow.invoice_date,
    payment_method: pm.payment_method,
    amount: pm.amount,
    bank_account_id: pm.bank_account_id || null,
    card_reference: pm.card_reference || null,
    cheque_number: pm.cheque_number || null,
    cheque_date: pm.cheque_date || null,
    cheque_status: 'cleared',
    notes: pm.notes || null,
    status: 'posted',
    clearing_status: 'cleared',
    created_at: new Date().toISOString(),
    created_by: actorId,
    posted_at: new Date().toISOString(),
    reversed_at: null,
    reversal_reason: null,
    customer_code: custCode,
    customer_name: custName,
    branch_name: branchName,
    invoice_number: docNum,
    bank_account_name: null,
    created_user: actorName,
  }))

  const storedInvoices = getStoredInvoices()
  saveStoredInvoices([{ header: invoiceRow, items: invoiceItems, payments: invoicePayments }, ...storedInvoices])

  return {
    id: docId,
    document_number: docNum,
    status: 'draft',
    grand_total: grandTotal,
    paid_amount: paid,
    balance_amount: balance,
    change_amount: change,
  }
}

export async function holdInvoice(id: string): Promise<SalesActionResult> {
  const stored = getStoredInvoices()
  const found = stored.find((s) => s.header.id === id)
  if (found) {
    found.header.status = 'held'
    found.header.held_at = new Date().toISOString()
    saveStoredInvoices(stored)
  }

  if (!isBackendOffline()) {
    try {
      const { data, error } = await rpc('hold_sales_invoice', { p_invoice_id: id })
      if (!error && data) return data as SalesActionResult
    } catch (err) {
      console.error('holdSale RPC failed:', err)
    }
  }

  return {
    id,
    document_number: found?.header.invoice_number || `INV-HOLD-${Date.now()}`,
    status: 'held',
  }
}

export async function recallInvoice(id: string): Promise<SalesActionResult> {
  const stored = getStoredInvoices()
  const found = stored.find((s) => s.header.id === id)
  if (found) {
    found.header.status = 'draft'
    found.header.held_at = null
    saveStoredInvoices(stored)
  }

  if (!isBackendOffline()) {
    try {
      const { data, error } = await rpc('recall_sales_invoice', { p_invoice_id: id })
      if (!error && data) return data as SalesActionResult
    } catch (err) {
      console.error('recallSale RPC failed:', err)
    }
  }

  return {
    id,
    document_number: found?.header.invoice_number || `INV-RECALL-${Date.now()}`,
    status: 'draft',
  }
}

// ─── Invoice history ─────────────────────────────────────────────────────────

export async function listInvoices(filters: SalesFilters = {}): Promise<Page<SalesInvoiceRow>> {
  const client = requireSupabase()
  let remoteRows: SalesInvoiceRow[] = []
  let remoteCount = 0

  if (!isBackendOffline()) {
    try {
      let q = client
        .from('sales_invoice_history')
        .select('*', { count: 'exact' })
        .order('invoice_date', { ascending: false })
        .order('created_at', { ascending: false })
      if (filters.search)
        q = q.or(
          `invoice_number.ilike.%${safe(filters.search)}%,customer_name.ilike.%${safe(
            filters.search
          )}%,customer_code.ilike.%${safe(filters.search)}%`
        )
      if (filters.status && filters.status !== 'all') q = q.eq('status', filters.status)
      if (filters.paymentStatus && filters.paymentStatus !== 'all') q = q.eq('payment_status', filters.paymentStatus)
      if (filters.customerId) q = q.eq('customer_id', filters.customerId)
      if (filters.branchId) q = q.eq('branch_id', filters.branchId)
      if (filters.invoiceType) q = q.eq('invoice_type', filters.invoiceType)
      if (filters.dateFrom) q = q.gte('invoice_date', filters.dateFrom.slice(0, 10))
      if (filters.dateTo) q = q.lte('invoice_date', `${filters.dateTo.slice(0, 10)}T23:59:59.999`)
      const { data, error, count } = await q
      if (!error && data) {
        remoteRows = data as unknown as SalesInvoiceRow[]
        remoteCount = count ?? remoteRows.length
      }
    } catch (err) {
      console.error('listInvoices failed:', err)
    }
  }

  const stored = getStoredInvoices()
  let localList = stored.map((s) => s.header)

  if (filters.search) {
    const s = filters.search.toLowerCase()
    localList = localList.filter(
      (i) => (i.invoice_number || '').toLowerCase().includes(s) || (i.customer_name || '').toLowerCase().includes(s)
    )
  }
  if (filters.status && filters.status !== 'all') {
    localList = localList.filter((i) => i.status === filters.status)
  }
  if (filters.paymentStatus && filters.paymentStatus !== 'all') {
    localList = localList.filter((i) => i.payment_status === filters.paymentStatus)
  }
  if (filters.customerId) {
    localList = localList.filter((i) => i.customer_id === filters.customerId)
  }
  if (filters.branchId) {
    localList = localList.filter((i) => i.branch_id === filters.branchId)
  }
  if (filters.invoiceType) {
    localList = localList.filter((i) => i.invoice_type === filters.invoiceType)
  }
  if (filters.dateFrom) {
    const df = filters.dateFrom.slice(0, 10)
    localList = localList.filter((i) => (i.invoice_date || '').slice(0, 10) >= df)
  }
  if (filters.dateTo) {
    const dt = filters.dateTo.slice(0, 10)
    localList = localList.filter((i) => (i.invoice_date || '').slice(0, 10) <= dt)
  }

  if (!isBackendOffline()) {
    return { rows: remoteRows, count: remoteCount }
  }

  if (remoteRows.length > 0) {
    const seenIds = new Set(remoteRows.map((r) => r.id))
    const seenNums = new Set(remoteRows.map((r) => r.invoice_number))
    const extraLocal = localList.filter((l) => !seenIds.has(l.id) && !seenNums.has(l.invoice_number))
    const merged = [...extraLocal, ...remoteRows]
    return { rows: merged, count: remoteCount + extraLocal.length }
  }

  const page = filters.page ?? 1,
    size = filters.pageSize ?? 20
  const paged = localList.slice((page - 1) * size, page * size)
  return { rows: paged, count: localList.length }
}

export async function listHeldInvoices(branchId?: string): Promise<SalesInvoiceRow[]> {
  const client = requireSupabase()
  if (!isBackendOffline()) {
    try {
      let q = client.from('sales_invoice_history').select('*').eq('status', 'held').order('held_at', { ascending: false })
      if (branchId) q = q.eq('branch_id', branchId)
      const { data, error } = await q
      if (error) {
        console.error('listHeldInvoices failed:', error)
        throw new Error(error.message)
      }
      return (data ?? []) as unknown as SalesInvoiceRow[]
    } catch (err) {
      console.error('listHeldInvoices failed:', err)
      throw err
    }
  }

  const stored = getStoredInvoices()
  const held = stored.filter((s) => s.header.status === 'held').map((s) => s.header)
  return branchId ? held.filter((h) => h.branch_id === branchId) : held
}

export async function getInvoice(id: string) {
  const client = requireSupabase()
  if (!isBackendOffline()) {
    try {
      const headerRes = await client.from('sales_invoice_history').select('*').eq('id', id).maybeSingle()
      if (headerRes.data) {
        const itemsRes = await client.from('sales_invoice_item_details').select('*').eq('invoice_id', id).order('created_at')
        const paymentsRes = await client.from('invoice_payment_history').select('*').eq('invoice_id', id).order('payment_date')
        return {
          header: headerRes.data as unknown as SalesInvoiceRow,
          items: (itemsRes.data ?? []) as unknown as SalesInvoiceItemRow[],
          payments: (paymentsRes.data ?? []) as unknown as InvoicePaymentRow[],
        }
      }
    } catch (err) {
      console.error('getInvoice failed:', err)
    }
  }

  const stored = getStoredInvoices()
  const found = stored.find((s) => s.header.id === id)
  if (found) {
    return {
      header: found.header,
      items: found.items,
      payments: found.payments,
    }
  }

  throw new Error(`Invoice #${id} not found`)
}

// ─── Invoice actions ──────────────────────────────────────────────────────────

export async function invoiceAction(
  action: 'post' | 'cancel' | 'reverse',
  id: string,
  reason = ''
): Promise<SalesActionResult> {
  const statusMap = { post: 'posted', cancel: 'cancelled', reverse: 'reversed' } as const

  // 1. Update local storage & capture items for stock override synchronization
  const stored = getStoredInvoices()
  const found = stored.find((s) => s.header.id === id)
  const previousStatus = found?.header.status
  let invoiceItems: SalesInvoiceItemRow[] = found?.items ?? []

  if (found) {
    found.header.status = statusMap[action]
    if (action === 'post') {
      found.header.posted_at = new Date().toISOString()
    } else if (action === 'cancel') {
      found.header.cancelled_at = new Date().toISOString()
      found.header.notes = reason ? `Cancelled: ${reason}` : 'Cancelled'
    } else if (action === 'reverse') {
      found.header.notes = reason ? `Reversed: ${reason}` : 'Reversed'
    }
    saveStoredInvoices(stored)
  }

  // If invoice wasn't in localStorage, fetch items before RPC if needed for override sync
  if (invoiceItems.length === 0 && !isBackendOffline()) {
    try {
      const detail = await getInvoice(id)
      if (detail?.items) invoiceItems = detail.items
    } catch (err) {
      console.warn('Could not load invoice items before salesAction:', err)
    }
  }

  const syncOverridesForInvoice = (rpcSucceeded: boolean) => {
    if (invoiceItems.length === 0) return
    const shouldApply =
      (action === 'post' && previousStatus !== 'posted') ||
      ((action === 'reverse' || action === 'cancel') && previousStatus === 'posted')
    if (!shouldApply) return

    const overrides = getStockBalanceOverrides()
    const sign = action === 'post' ? -1 : 1

    for (const item of invoiceItems) {
      const variantId = item.product_variant_id
      if (!variantId) continue
      const qty = Number(item.quantity ?? 0)
      if (!qty) continue
      const extraItem = item as unknown as { line_type?: string; stock_location_id?: string }
      const isReturnLine = extraItem.line_type === 'return'
      const delta = (isReturnLine ? -sign : sign) * qty

      const locKey = extraItem.stock_location_id ? `${extraItem.stock_location_id}:${variantId}` : ''
      const matchedKey =
        (locKey && overrides[locKey] ? locKey : '') ||
        (overrides[`:${variantId}`] ? `:${variantId}` : '') ||
        (overrides[variantId] ? variantId : '') ||
        Object.keys(overrides).find((k) => k.endsWith(`:${variantId}`)) ||
        ''

      const existing = matchedKey ? overrides[matchedKey] : undefined
      // If Supabase RPC succeeded, only update if a local override already existed so we keep it in sync
      if (!existing && rpcSucceeded) continue

      const key = matchedKey || locKey || `:${variantId}`
      const curOnHand = Number(existing?.quantity_on_hand ?? 0)
      const curReserved = Number(existing?.reserved_quantity ?? 0)
      const nextOnHand = Math.max(0, curOnHand + delta)
      const nextAvail = Math.max(0, nextOnHand - curReserved)

      saveStockBalanceOverride({
        key,
        quantity_on_hand: nextOnHand,
        reserved_quantity: curReserved,
        available_quantity: nextAvail,
        weighted_average_cost: Number(existing?.weighted_average_cost ?? 0),
        retail_price: Number(existing?.retail_price ?? item.unit_price ?? 0),
        wholesale_price: existing?.wholesale_price,
        reorder_level: Number(existing?.reorder_level ?? 10),
        minimum_stock: Number(existing?.minimum_stock ?? 0),
        updated_at: new Date().toISOString(),
      })
    }
  }

  const syncArForInvoice = () => {
    if (!found) return
    const inv = found.header
    const arList = getStoredArInvoices()

    if (action === 'post') {
      const hasCredit = Number(inv.balance_amount || 0) > 0 || inv.invoice_type === 'credit' || inv.invoice_type === 'mixed'
      if (!hasCredit) return

      const arEntry: StoredArInvoice = {
        id: inv.id,
        customer_id: inv.customer_id,
        customer_code: inv.customer_code || 'CUST',
        customer_name: inv.customer_name || 'Credit Customer',
        invoice_number: inv.invoice_number,
        invoice_date: (inv.invoice_date || new Date().toISOString()).slice(0, 10),
        due_date: (inv.due_date || inv.invoice_date || new Date().toISOString()).slice(0, 10),
        branch_id: inv.branch_id,
        branch_name: inv.branch_name || 'Main Flagship Store - Colombo 03',
        grand_total: Number(inv.grand_total || 0),
        paid_amount: Number(inv.paid_amount || 0),
        balance_amount: Number(inv.balance_amount || 0),
        notes: inv.notes || 'POS Credit Sales Invoice',
        status: 'posted',
      }
      const existingIdx = arList.findIndex((a) => a.id === inv.id || a.invoice_number === inv.invoice_number)
      if (existingIdx >= 0) arList[existingIdx] = arEntry
      else arList.unshift(arEntry)
      saveStoredArInvoices(arList)

      // Ensure customer exists in Credit Profiles so they show in Customer Balances & Statement
      const profiles = getCustomerCreditProfiles()
      if (!profiles.some((p) => p.customer_id === inv.customer_id)) {
        profiles.push({
          customer_id: inv.customer_id,
          customer_code: inv.customer_code || 'CUST',
          customer_name: inv.customer_name || 'Credit Customer',
          phone: inv.customer_phone || '',
          email: '',
          customer_type: 'retail',
          credit_limit: Number(inv.credit_limit || 50000),
          credit_days: 30,
          credit_status: 'active',
          opening_balance: 0,
          return_balance: 0,
          cheque_return_balance: 0,
        })
        saveCustomerCreditProfiles(profiles)
      }
    } else if (action === 'reverse' || action === 'cancel') {
      const next = arList.filter((a) => a.id !== inv.id && a.invoice_number !== inv.invoice_number)
      if (next.length !== arList.length) saveStoredArInvoices(next)
    }
  }

  // 2. Online mode: always execute authoritative server RPC (deducts stock_movements & updates current_stock)
  const names = { post: 'post_sales_invoice', cancel: 'cancel_sales_invoice', reverse: 'reverse_sales_invoice' }
  const args =
    action === 'cancel'
      ? { p_invoice_id: id, p_reason: reason }
      : action === 'reverse'
      ? { p_invoice_id: id, p_reason: reason }
      : { p_invoice_id: id }

  if (!isBackendOffline()) {
    const { data, error } = await rpc(names[action], args)
    if (error) {
      console.error(`salesAction(${action}) RPC failed:`, error)
      throw new Error(error.message)
    }
    if (!data) {
      throw new Error(`${names[action]} returned no data.`)
    }
    return data as SalesActionResult
  }

  syncOverridesForInvoice(false)
  syncArForInvoice()

  return {
    id,
    document_number: found?.header.invoice_number || `INV-2026-${id.slice(-4)}`,
    status: statusMap[action] as SalesDocumentStatus,
  }
}


// ─── Sales returns ────────────────────────────────────────────────────────────

export const STORAGE_KEY_RETURNS = 'bb_sales_returns'

export interface StoredSalesReturn {
  header: SalesReturnRow
  items: SalesReturnItemDetail[]
  refunds: CustomerRefundRow[]
}

export function getStoredReturns(): StoredSalesReturn[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_RETURNS)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed as StoredSalesReturn[]
    }
  } catch (err) {
    console.warn('Could not read stored sales returns from localStorage:', err)
  }
  return []
}

export function saveStoredReturns(list: StoredSalesReturn[]) {
  try {
    localStorage.setItem(STORAGE_KEY_RETURNS, JSON.stringify(list))
  } catch (err) {
    console.warn('Could not save stored sales returns to localStorage:', err)
  }
}

export interface SalesReturnFilters {
  page?: number
  pageSize?: number
  search?: string
  settlementType?: string
  status?: string
  branchId?: string
  customerId?: string
  dateFrom?: string
  dateTo?: string
}

export async function listSalesReturns(filters: SalesReturnFilters = {}): Promise<Page<SalesReturnRow>> {
  const page = filters.page ?? 1, size = filters.pageSize ?? 20
  const client = requireSupabase()
  if (!isBackendOffline()) {
    try {
      let q = client.from('sales_return_history').select('*', { count: 'exact' })
        .order('return_date', { ascending: false }).range((page - 1) * size, page * size - 1)

      if (filters.search) {
        const term = safe(filters.search)
        q = q.or(`return_number.ilike.%${term}%,customer_name.ilike.%${term}%,customer_code.ilike.%${term}%,invoice_number.ilike.%${term}%`)
      }
      if (filters.settlementType && filters.settlementType !== 'all') {
        q = q.eq('settlement_type', filters.settlementType)
      }
      if (filters.status && filters.status !== 'all') {
        q = q.eq('status', filters.status)
      }
      if (filters.branchId) {
        q = q.eq('branch_id', filters.branchId)
      }
      if (filters.customerId) {
        q = q.eq('customer_id', filters.customerId)
      }
      if (filters.dateFrom) {
        q = q.gte('return_date', filters.dateFrom)
      }
      if (filters.dateTo) {
        q = q.lte('return_date', filters.dateTo)
      }

      const { data, error, count } = await q
      if (error) {
        console.error('Failed to load sales_return_history:', error)
        throw error
      }
      return { rows: (data ?? []) as unknown as SalesReturnRow[], count: count ?? 0 }
    } catch (err) {
      console.error('listSalesReturns failed:', err)
      throw err
    }

    // Direct sales_returns fallback removed (SELECT revoked; sales_return_history is canonical)
  }

  // Local storage fallback
  const stored = getStoredReturns()
  let filtered = stored.map(s => s.header)
  if (filters.search) {
    const t = filters.search.toLowerCase()
    filtered = filtered.filter(f =>
      f.return_number.toLowerCase().includes(t) ||
      (f.customer_name && f.customer_name.toLowerCase().includes(t)) ||
      (f.invoice_number && f.invoice_number.toLowerCase().includes(t)) ||
      (f.reason && f.reason.toLowerCase().includes(t))
    )
  }
  if (filters.settlementType && filters.settlementType !== 'all') {
    filtered = filtered.filter(f => f.settlement_type === filters.settlementType)
  }
  if (filters.status && filters.status !== 'all') {
    filtered = filtered.filter(f => f.status === filters.status)
  }
  if (filters.branchId) {
    filtered = filtered.filter(f => f.branch_id === filters.branchId)
  }
  if (filters.customerId) {
    filtered = filtered.filter(f => f.customer_id === filters.customerId)
  }
  if (filters.dateFrom) {
    filtered = filtered.filter(f => f.return_date >= filters.dateFrom!)
  }
  if (filters.dateTo) {
    filtered = filtered.filter(f => f.return_date <= filters.dateTo!)
  }
  return {
    rows: filtered.slice((page - 1) * size, page * size),
    count: filtered.length,
  }
}

export async function getSalesReturn(id: string): Promise<{
  header: SalesReturnRow
  items: SalesReturnItemDetail[]
  refunds: CustomerRefundRow[]
}> {
  const client = requireSupabase()
  let headerData: SalesReturnRow | null = null
  let itemsData: SalesReturnItemDetail[] = []
  let refundsData: CustomerRefundRow[] = []

  if (!isBackendOffline()) {
    try {
      const [headerRes, itemsRes, refundsRes] = await Promise.all([
        client.from('sales_return_history').select('*').eq('id', id).single() as unknown as Promise<{ data: SalesReturnRow | null; error: { message: string } | null }>,
        client.from('sales_return_item_details').select('*').eq('sales_return_id', id).order('created_at') as unknown as Promise<{ data: SalesReturnItemDetail[] | null; error: { message: string } | null }>,
        client.from('customer_refund_history').select('*').eq('sales_return_id', id).order('created_at') as unknown as Promise<{ data: CustomerRefundRow[] | null; error: { message: string } | null }>,
      ])
      if (!headerRes.error && headerRes.data) {
        headerData = headerRes.data
        itemsData = itemsRes.data ?? []
        refundsData = refundsRes.data ?? []
      }
    } catch {
      // fallback
    }

    if (!headerData) {
      try {
        const { data: rawHeader, error: hErr } = await client.from('sales_returns' as 'customers').select('*').eq('id', id).single()
        if (!hErr && rawHeader) {
          const raw = rawHeader as unknown as {
            customer_id?: string | null
            branch_id?: string | null
            sales_invoice_id?: string | null
            [key: string]: unknown
          }
          const [custRes, branchRes, invRes] = await Promise.all([
            raw.customer_id
              ? client.from('customers').select('name, customer_code').eq('id', raw.customer_id).maybeSingle()
              : Promise.resolve({ data: null }),
            raw.branch_id
              ? client.from('branches').select('name').eq('id', raw.branch_id).maybeSingle()
              : Promise.resolve({ data: null }),
            raw.sales_invoice_id
              ? client.from('sales_invoices').select('invoice_number').eq('id', raw.sales_invoice_id).maybeSingle()
              : Promise.resolve({ data: null }),
          ])
          const custData = custRes.data as unknown as { name?: string; customer_code?: string } | null
          const branchData = branchRes.data as unknown as { name?: string } | null
          const invData = invRes.data as unknown as { invoice_number?: string } | null

          headerData = {
            ...raw,
            customer_name: custData?.name || 'Walk-in Customer',
            customer_code: custData?.customer_code || 'CUST',
            branch_name: branchData?.name || 'Main Branch',
            invoice_number: invData?.invoice_number || null,
            warehouse_name: '',
            location_name: '',
            created_user: null,
          } as unknown as SalesReturnRow

          const { data: rawItems } = await client.from('sales_return_items').select('*').eq('sales_return_id', id)
          if (rawItems && rawItems.length > 0) {
            const typedItems = rawItems as unknown as Array<{ product_variant_id: string; [key: string]: unknown }>
            const variantIds = typedItems.map(i => i.product_variant_id).filter(Boolean)
            const { data: variants } = variantIds.length > 0
              ? await client.from('pos_product_search').select('product_variant_id, product_name, variant_name, sku, barcode, product_code').in('product_variant_id', variantIds)
              : { data: [] }
            const typedVariants = (variants ?? []) as unknown as Array<{
              product_variant_id: string
              product_name?: string
              variant_name?: string
              sku?: string
              barcode?: string | null
              product_code?: string
            }>
            const varMap = new Map(typedVariants.map(v => [v.product_variant_id, v]))
            itemsData = typedItems.map(r => {
              const v = varMap.get(r.product_variant_id)
              return {
                ...r,
                product_name: v?.product_name || 'Product',
                variant_name: v?.variant_name || '',
                sku: v?.sku || '',
                barcode: v?.barcode || null,
                product_code: v?.product_code || '',
              }
            }) as SalesReturnItemDetail[]
          }
        }
      } catch {
        // fallback
      }
    }
  }

  if (!headerData) {
    const stored = getStoredReturns().find(s => s.header.id === id)
    if (stored) {
      return {
        header: stored.header,
        items: stored.items,
        refunds: stored.refunds || [],
      }
    }
    throw new Error(`Sales return #${id} not found`)
  }

  return {
    header: headerData,
    items: itemsData,
    refunds: refundsData,
  }
}

export interface CustomerRefundFilters {
  page?: number
  pageSize?: number
  search?: string
  paymentMethod?: string
  branchId?: string
  customerId?: string
  salesReturnId?: string
  dateFrom?: string
  dateTo?: string
}

export async function listCustomerRefunds(
  filtersOrReturnId?: string | CustomerRefundFilters,
  optionalCustomerId?: string
): Promise<{ rows: CustomerRefundRow[]; count: number }> {
  const client = requireSupabase()
  let filters: CustomerRefundFilters = {}

  if (typeof filtersOrReturnId === 'string') {
    filters = {
      salesReturnId: filtersOrReturnId,
      customerId: optionalCustomerId,
    }
  } else if (filtersOrReturnId) {
    filters = filtersOrReturnId
  }

  const page = filters.page ?? 1, size = filters.pageSize ?? 20

  try {
    let q = client.from('customer_refund_history').select('*', { count: 'exact' })
      .order('refund_date', { ascending: false }).order('created_at', { ascending: false })
      .range((page - 1) * size, page * size - 1)

    if (filters.search) {
      const term = safe(filters.search)
      q = q.or(`customer_name.ilike.%${term}%,customer_code.ilike.%${term}%,return_number.ilike.%${term}%,reference_number.ilike.%${term}%`)
    }
    if (filters.paymentMethod && filters.paymentMethod !== 'all') {
      q = q.eq('payment_method', filters.paymentMethod)
    }
    if (filters.branchId && filters.branchId !== 'all') {
      q = q.eq('branch_id', filters.branchId)
    }
    if (filters.customerId) {
      q = q.eq('customer_id', filters.customerId)
    }
    if (filters.salesReturnId) {
      q = q.eq('sales_return_id', filters.salesReturnId)
    }
    if (filters.dateFrom) {
      q = q.gte('refund_date', filters.dateFrom)
    }
    if (filters.dateTo) {
      q = q.lte('refund_date', filters.dateTo)
    }

    const { data, error, count } = await q
    if (!error && data) {
      return { rows: (data ?? []) as unknown as CustomerRefundRow[], count: count ?? 0 }
    }
  } catch {
    // fallback
  }

  // Resilient fallback to customer_refunds base table
  try {
    let fallbackQ = client.from('customer_refunds').select('*', { count: 'exact' })
      .order('refund_date', { ascending: false }).order('created_at', { ascending: false })
      .range((page - 1) * size, page * size - 1)

    if (filters.paymentMethod && filters.paymentMethod !== 'all') {
      fallbackQ = fallbackQ.eq('payment_method', filters.paymentMethod)
    }
    if (filters.branchId && filters.branchId !== 'all') {
      fallbackQ = fallbackQ.eq('branch_id', filters.branchId)
    }
    if (filters.customerId) {
      fallbackQ = fallbackQ.eq('customer_id', filters.customerId)
    }
    if (filters.salesReturnId) {
      fallbackQ = fallbackQ.eq('sales_return_id', filters.salesReturnId)
    }
    if (filters.dateFrom) {
      fallbackQ = fallbackQ.gte('refund_date', filters.dateFrom)
    }
    if (filters.dateTo) {
      fallbackQ = fallbackQ.lte('refund_date', filters.dateTo)
    }

    const { data: rfData, error: rfErr, count } = await fallbackQ
    throwOnError(rfErr)
    const rawRows = (rfData || []) as unknown as Array<CustomerRefundRow & { bank_account_id?: string | null }>
    if (rawRows.length > 0) {
      const custIds = [...new Set(rawRows.map(r => r.customer_id).filter(Boolean))]
      const branchIds = [...new Set(rawRows.map(r => r.branch_id).filter(Boolean))]
      const retIds = [...new Set(rawRows.map(r => r.sales_return_id).filter((v): v is string => Boolean(v)))]
      const bankIds = [...new Set(rawRows.map(r => r.bank_account_id).filter((v): v is string => Boolean(v)))]

      const [custRes, branchRes, retRes, bankRes] = await Promise.all([
        custIds.length > 0 ? client.from('customers').select('id, name, customer_code').in('id', custIds) : Promise.resolve({ data: [] }),
        branchIds.length > 0 ? client.from('branches').select('id, name').in('id', branchIds) : Promise.resolve({ data: [] }),
        retIds.length > 0 ? client.from('sales_returns').select('id, return_number').in('id', retIds) : Promise.resolve({ data: [] }),
        bankIds.length > 0 ? client.from('bank_accounts').select('id, account_name').in('id', bankIds) : Promise.resolve({ data: [] }),
      ])

      const custMap = new Map(((custRes.data || []) as unknown as Array<{ id: string; name?: string; customer_code?: string }>).map((c) => [c.id, c]))
      const branchMap = new Map(((branchRes.data || []) as unknown as Array<{ id: string; name?: string }>).map((b) => [b.id, b]))
      const retMap = new Map(((retRes.data || []) as unknown as Array<{ id: string; return_number?: string }>).map((r) => [r.id, r]))
      const bankMap = new Map(((bankRes.data || []) as unknown as Array<{ id: string; account_name?: string }>).map((ba) => [ba.id, ba]))

      const rows = rawRows.map(r => ({
        ...r,
        customer_name: custMap.get(r.customer_id)?.name || 'Walk-in Customer',
        customer_code: custMap.get(r.customer_id)?.customer_code || 'CUST',
        branch_name: branchMap.get(r.branch_id)?.name || 'Main Branch',
        return_number: r.sales_return_id ? (retMap.get(r.sales_return_id)?.return_number || null) : null,
        bank_account_name: r.bank_account_id ? (bankMap.get(r.bank_account_id)?.account_name || null) : null,
        created_user: null,
      })) as CustomerRefundRow[]

      return { rows, count: count ?? 0 }
    }
  } catch {
    // fallback to stored refunds
  }

  // Local storage fallback
  const storedReturns = getStoredReturns()
  let localRefunds: CustomerRefundRow[] = []
  for (const sr of storedReturns) {
    if (sr.refunds && sr.refunds.length > 0) {
      for (const rf of sr.refunds) {
        localRefunds.push({
          ...rf,
          customer_name: rf.customer_name || sr.header.customer_name || 'Walk-in Customer',
          customer_code: rf.customer_code || sr.header.customer_code || 'CUST',
          branch_name: rf.branch_name || sr.header.branch_name || 'Main Branch',
          return_number: rf.return_number || sr.header.return_number,
        })
      }
    }
  }

  if (filters.search) {
    const t = filters.search.toLowerCase()
    localRefunds = localRefunds.filter(
      (r) =>
        (r.customer_name && r.customer_name.toLowerCase().includes(t)) ||
        (r.customer_code && r.customer_code.toLowerCase().includes(t)) ||
        (r.return_number && r.return_number.toLowerCase().includes(t)) ||
        (r.reference_number && r.reference_number.toLowerCase().includes(t))
    )
  }
  if (filters.paymentMethod && filters.paymentMethod !== 'all') {
    localRefunds = localRefunds.filter((r) => r.payment_method === filters.paymentMethod)
  }
  if (filters.branchId && filters.branchId !== 'all') {
    localRefunds = localRefunds.filter((r) => r.branch_id === filters.branchId)
  }
  if (filters.customerId) {
    localRefunds = localRefunds.filter((r) => r.customer_id === filters.customerId)
  }
  if (filters.salesReturnId) {
    localRefunds = localRefunds.filter((r) => r.sales_return_id === filters.salesReturnId)
  }
  if (filters.dateFrom) {
    localRefunds = localRefunds.filter((r) => r.refund_date >= filters.dateFrom!)
  }
  if (filters.dateTo) {
    localRefunds = localRefunds.filter((r) => r.refund_date <= filters.dateTo!)
  }

  return {
    rows: localRefunds.slice((page - 1) * size, page * size),
    count: localRefunds.length,
  }
}


export async function returnEligibility(invoiceId: string): Promise<SalesReturnEligibility[]> {
  let list: SalesReturnEligibility[] = []
  if (!isBackendOffline()) {
    try {
      const { data, error } = await requireSupabase().from('sales_return_eligibility').select('*')
        .eq('invoice_id', invoiceId).gt('eligible_quantity', 0).order('product_name')
      if (!error && data && data.length > 0) {
        list = data as unknown as SalesReturnEligibility[]
      }
    } catch {
      // fallback
    }
  }

  // Fallback: calculate directly from invoice items
  if (list.length === 0) {
    try {
      const inv = await getInvoice(invoiceId)
      if (inv && inv.items.length > 0) {
        list = inv.items.map((item) => ({
          original_invoice_item_id: item.id,
          invoice_id: invoiceId,
          product_variant_id: item.product_variant_id,
          sold_quantity: item.quantity,
          returned_quantity: 0,
          eligible_quantity: item.quantity,
          historical_unit_price: item.unit_price,
          historical_cost_price: item.cost_price,
          batch_reference: item.batch_reference,
          product_code: item.product_code,
          product_name: item.product_name,
          variant_name: item.variant_name,
          sku: item.sku,
          barcode: item.barcode,
        }))
      }
    } catch {
      // ignore
    }
  }

  // Deduct any already active/posted returns for this invoice from local storage
  const storedReturns = getStoredReturns().filter(
    (r) => r.header.status !== 'reversed' && (r.header.sales_invoice_id === invoiceId || r.header.invoice_id === invoiceId)
  )

  if (storedReturns.length > 0) {
    const returnedMap = new Map<string, number>()
    for (const ret of storedReturns) {
      for (const it of ret.items) {
        const key = it.original_invoice_item_id || it.product_variant_id
        returnedMap.set(key, (returnedMap.get(key) || 0) + Number(it.quantity || 0))
      }
    }
    list = list.map((l) => {
      const priorReturned = returnedMap.get(l.original_invoice_item_id) || returnedMap.get(l.product_variant_id) || 0
      const remainingEligible = Math.max(0, l.sold_quantity - priorReturned)
      return {
        ...l,
        returned_quantity: priorReturned,
        eligible_quantity: remainingEligible,
      }
    }).filter((l) => l.eligible_quantity > 0)
  }

  return list
}

export async function createSalesReturnDraft(header: Record<string, unknown>, items: Record<string, unknown>[]): Promise<SalesActionResult> {
  let totalSum = 0
  for (const item of items) {
    const qty = Number(item.quantity || 0)
    const price = Number(item.unit_price || 0)
    totalSum += qty * price
  }

  const returnId = `sr-${Date.now()}`
  const returnNumber = `SR-${Date.now().toString().slice(-6)}`
  const returnDate = (header.return_date as string) || new Date().toISOString().slice(0, 10)
  const settlementType = (header.settlement_type as string) || 'customer_credit'

  const storedHeader: SalesReturnRow = {
    id: returnId,
    company_id: 'company-babybloom',
    branch_id: (header.branch_id as string) || 'branch-colombo-01',
    warehouse_id: (header.warehouse_id as string) || 'wh-colombo-main',
    stock_location_id: (header.stock_location_id as string) || 'loc-front-store',
    return_number: returnNumber,
    invoice_id: (header.sales_invoice_id as string) || (header.invoice_id as string) || null,
    sales_invoice_id: (header.sales_invoice_id as string) || (header.invoice_id as string) || null,
    customer_id: (header.customer_id as string) || 'cust-walkin',
    return_date: returnDate,
    status: 'draft',
    subtotal: totalSum,
    discount_total: 0,
    tax_total: 0,
    grand_total: totalSum,
    settlement_type: settlementType as SalesReturnRow['settlement_type'],
    refund_amount: settlementType === 'customer_refund' ? totalSum : 0,
    credit_note_amount: settlementType === 'customer_credit' ? totalSum : 0,
    balance_adjustment: totalSum,
    reason: (header.reason as string) || 'Customer Return',
    notes: (header.notes as string) || null,
    reversal_of_id: null,
    created_at: new Date().toISOString(),
    posted_at: null,
    customer_code: 'CUST-001',
    customer_name: 'Customer',
    branch_name: 'Main Branch',
    warehouse_name: 'Main Warehouse',
    location_name: 'Front Store',
    invoice_number: null,
    created_user: 'Cashier / Admin',
  }

  if (storedHeader.sales_invoice_id) {
    try {
      const inv = await getInvoice(storedHeader.sales_invoice_id)
      if (inv) {
        storedHeader.invoice_number = inv.header.invoice_number
        storedHeader.customer_name = inv.header.customer_name
        storedHeader.customer_code = inv.header.customer_code
        storedHeader.branch_name = inv.header.branch_name
      }
    } catch (err) {
      console.warn('Could not enrich return header from invoice:', err)
    }
  }

  const storedItems: SalesReturnItemDetail[] = items.map((it, idx) => ({
    id: `sri-${returnId}-${idx}`,
    company_id: 'company-babybloom',
    sales_return_id: returnId,
    original_invoice_item_id: (it.original_invoice_item_id as string) || null,
    product_variant_id: (it.product_variant_id as string) || `pv-${idx}`,
    quantity: Number(it.quantity || 0),
    unit_price: Number(it.unit_price || 0),
    cost_price: Number(it.cost_price || 0),
    discount_amount: 0,
    tax_amount: 0,
    line_total: Number(it.quantity || 0) * Number(it.unit_price || 0),
    batch_reference: null,
    reason: (it.reason as string) || storedHeader.reason,
    restock_condition: (it.restock_condition as SalesReturnItemDetail['restock_condition']) || 'good',
    remarks: (it.remarks as string) || null,
    product_code: (it.product_code as string) || 'PROD',
    product_name: (it.product_name as string) || 'Product',
    variant_name: (it.variant_name as string) || '',
    sku: (it.sku as string) || '',
    barcode: null,
  }))

  const storedRecord: StoredSalesReturn = {
    header: storedHeader,
    items: storedItems,
    refunds: [],
  }

  const currentReturns = getStoredReturns()
  saveStoredReturns([storedRecord, ...currentReturns])

  if (!isBackendOffline()) {
    try {
      const { data, error } = await rpc('create_sales_return_draft', { p_header: header, p_items: items })
      if (!error && data) {
        const res = data as SalesActionResult
        storedHeader.id = res.id
        storedHeader.return_number = res.document_number
        saveStoredReturns([storedRecord, ...currentReturns])
        return res
      }
    } catch (err) {
      console.error('create_sales_return_draft RPC failed:', err)
    }

    try {
      const client = requireSupabase()
      const { data: retData, error: retErr } = await client
        .from('sales_returns')
        .insert({
          branch_id: header.branch_id,
          warehouse_id: header.warehouse_id,
          stock_location_id: header.stock_location_id,
          sales_invoice_id: header.sales_invoice_id || header.invoice_id || null,
          customer_id: header.customer_id,
          return_date: returnDate,
          settlement_type: settlementType,
          reason: header.reason || 'Customer Return',
          notes: header.notes || null,
          return_number: returnNumber,
          status: 'draft',
          subtotal: totalSum,
          grand_total: totalSum,
        } as never)
        .select('id, return_number, status')
        .single()

      if (!retErr && retData) {
        const typedRet = retData as unknown as { id: string; return_number: string; status: string }
        storedHeader.id = typedRet.id
        storedHeader.return_number = typedRet.return_number
        saveStoredReturns([storedRecord, ...currentReturns])
        return {
          id: typedRet.id,
          document_number: typedRet.return_number,
          status: 'draft',
          grand_total: totalSum,
        }
      }
    } catch (err) {
      console.error('Direct sales_returns insert fallback failed:', err)
    }
  }

  return {
    id: returnId,
    document_number: returnNumber,
    status: 'draft',
    grand_total: totalSum,
  }
}

export async function salesReturnAction(action: 'post' | 'reverse', id: string, reason = ''): Promise<SalesActionResult> {
  const status = action === 'post' ? 'posted' : 'reversed'
  const current = getStoredReturns()
  const found = current.find(r => r.header.id === id)

  if (found) {
    found.header.status = status
    if (action === 'post') {
      found.header.posted_at = new Date().toISOString()
      if (found.header.settlement_type === 'customer_refund' && Number(found.header.refund_amount) > 0) {
        try {
          await recordActiveShiftTransactionIfCash({
            branch_id: found.header.branch_id,
            transaction_type: 'refund',
            direction: 'out',
            amount: Number(found.header.refund_amount),
            reason: `Cash Refund - ${found.header.return_number}`,
            reference_type: 'customer_refund',
            reference_id: id,
            notes: `Return ${found.header.return_number}`,
            payment_method: 'cash',
          })
        } catch (err) {
          console.warn('Could not record cash refund in active shift:', err)
        }
      }
    } else if (action === 'reverse') {
      found.header.notes = reason ? `Reversed: ${reason}` : 'Reversed'
    }
    saveStoredReturns(current)
  }

  if (!isBackendOffline()) {
    try {
      const { data, error } = await rpc(action === 'post' ? 'post_sales_return' : 'reverse_sales_return',
        action === 'reverse' ? { p_return_id: id, p_reason: reason } : { p_return_id: id })
      if (!error && data) {
        return data as SalesActionResult
      }
    } catch (err) {
      console.error(`salesReturnAction(${action}) RPC failed:`, err)
    }

    try {
      const client = requireSupabase()
      const updatePayload: Record<string, unknown> = { status }
      if (action === 'post') updatePayload.posted_at = new Date().toISOString()
      if (action === 'reverse') updatePayload.notes = reason ? `Reversed: ${reason}` : 'Reversed'

      const { data: retData } = await client
        .from('sales_returns')
        .update(updatePayload as never)
        .eq('id', id)
        .select('id, return_number, status')
        .single()

      if (retData) {
        const typedRet = retData as unknown as { id: string; return_number: string; status: SalesDocumentStatus }
        return {
          id: typedRet.id,
          document_number: typedRet.return_number,
          status: typedRet.status,
        }
      }
    } catch (err) {
      console.error(`Direct sales_returns ${action} update fallback failed:`, err)
    }
  }

  return {
    id,
    document_number: found?.header.return_number || `SR-${id.slice(-4)}`,
    status,
  }
}

// ─── Customer payments ────────────────────────────────────────────────────────

export async function createCustomerPayment(input: Record<string, unknown>): Promise<SalesActionResult> {
  const { data, error } = await rpc('create_customer_payment', { p_input: input })
  throwOnError(error)

  const res = data as SalesActionResult
  if (input.payment_method === 'cash' && Number(input.amount) > 0) {
    try {
      await recordActiveShiftTransactionIfCash({
        branch_id: input.branch_id as string,
        transaction_type: 'customer_payment',
        direction: 'in',
        amount: Number(input.amount),
        reason: `Customer Payment - ${res?.document_number || 'CP'}`,
        reference_type: 'customer_payment',
        reference_id: res?.id || (input.id as string),
        notes: (input.notes as string) || `Payment ${res?.document_number || ''}`,
        payment_method: 'cash',
      })
    } catch {
      // Non-blocking shift recording
    }
  }

  return res
}

export async function customerPaymentAction(action: 'post' | 'reverse', id: string, reason = ''): Promise<SalesActionResult> {
  if (!isBackendOffline()) {
    const { data, error } = await rpc(
      action === 'post' ? 'post_customer_payment' : 'reverse_customer_payment',
      action === 'post' ? { p_payment_id: id } : { p_payment_id: id, p_reason: reason }
    )
    throwOnError(error)
    return data as SalesActionResult
  }
  return { id, document_number: `CP-${id.slice(-4)}`, status: action === 'post' ? 'posted' : 'reversed' }
}

// ─── Customer AR Subledger & Persistent Storage ──────────────────────────────

const AR_INVOICES_STORAGE_KEY = 'bb_customer_ar_invoices_v1'
const AR_RECEIPTS_STORAGE_KEY = 'bb_customer_receipts_v1'
const AR_PROFILES_STORAGE_KEY = 'bb_customer_credit_profiles_v1'
const AR_ADJUSTMENTS_STORAGE_KEY = 'bb_customer_adjustments_v1'

export interface StoredArInvoice {
  id: string
  customer_id: string
  customer_code: string
  customer_name: string
  invoice_number: string
  invoice_date: string
  due_date: string
  branch_id: string
  branch_name: string
  grand_total: number
  paid_amount: number
  balance_amount: number
  notes: string
  status: 'posted'
}

export interface CustomerCreditProfileOverride {
  customer_id: string
  customer_code: string
  customer_name: string
  phone: string
  email: string
  customer_type: 'retail' | 'wholesale' | 'corporate' | 'vip'
  credit_limit: number
  credit_days: number
  credit_status: 'active' | 'watch' | 'hold'
  opening_balance: number
  return_balance: number
  cheque_return_balance: number
  notes?: string
}

export interface CustomerLedgerAdjustment {
  id: string
  customer_id: string
  entry_date: string
  entry_type: 'adjustment' | 'return' | 'cheque_return' | 'opening' | 'credit_note' | 'debit_note'
  direction: 'debit' | 'credit'
  reference_number: string
  amount: number
  branch_name: string
  notes: string
  created_user: string
  created_at: string
}

export interface CustomerAgingRow {
  customer_id: string
  customer_code: string
  customer_name: string
  customer_type: string
  phone: string | null
  credit_limit: number
  credit_days: number
  credit_status: 'active' | 'watch' | 'hold'
  bucket_0_30: number
  bucket_31_60: number
  bucket_61_90: number
  bucket_90_plus: number
  unapplied_credits: number
  total_outstanding: number
  overdue_amount: number
  oldest_invoice_days: number
  open_invoice_count: number
}

const daysAgoDate = (days: number): string =>
  new Date(Date.now() - days * 86400 * 1000).toISOString().split('T')[0] ?? ''

const daysFromNowDate = (days: number): string =>
  new Date(Date.now() + days * 86400 * 1000).toISOString().split('T')[0] ?? ''

const DEFAULT_CREDIT_PROFILES: CustomerCreditProfileOverride[] = [
  {
    customer_id: 'cust-nimalka',
    customer_code: 'CUST-101',
    customer_name: 'Nimalka Perera',
    phone: '+94 77 123 4567',
    email: 'nimalka.perera@gmail.com',
    customer_type: 'vip',
    credit_limit: 75000,
    credit_days: 30,
    credit_status: 'active',
    opening_balance: 5000,
    return_balance: 3500,
    cheque_return_balance: 0,
    notes: 'Platinum Nursery Club member — prompt bank transfer settlement',
  },
  {
    customer_id: 'cust-kusal',
    customer_code: 'CUST-102',
    customer_name: 'Kusal Fernando',
    phone: '+94 71 987 6543',
    email: 'kusal.fernando@outlook.com',
    customer_type: 'wholesale',
    credit_limit: 120000,
    credit_days: 30,
    credit_status: 'active',
    opening_balance: 12000,
    return_balance: 0,
    cheque_return_balance: 0,
    notes: 'Suburban Baby Care Boutique reseller account',
  },
  {
    customer_id: 'cust-dilshan',
    customer_code: 'CUST-104',
    customer_name: 'Dilshan Rajapaksa',
    phone: '+94 70 888 9999',
    email: 'dilshan.raj@gmail.com',
    customer_type: 'corporate',
    credit_limit: 150000,
    credit_days: 45,
    credit_status: 'watch',
    opening_balance: 15000,
    return_balance: 4500,
    cheque_return_balance: 12500,
    notes: 'High-volume nursery furniture & stroller account — 1 returned cheque under follow-up',
  },
  {
    customer_id: 'cust-sarah',
    customer_code: 'CUST-103',
    customer_name: 'Sarah De Silva',
    phone: '+94 76 555 4321',
    email: 'sarah.desilva@yahoo.com',
    customer_type: 'vip',
    credit_limit: 75000,
    credit_days: 30,
    credit_status: 'active',
    opening_balance: 0,
    return_balance: 2400,
    cheque_return_balance: 0,
    notes: 'Zero overdue balance — holds LKR 2,400 unapplied return credit',
  },
  {
    customer_id: 'cust-little-stars',
    customer_code: 'CUST-105',
    customer_name: 'Little Stars Montessori & Daycare Pvt Ltd',
    phone: '+94 11 269 4488',
    email: 'accounts@littlestars.lk',
    customer_type: 'corporate',
    credit_limit: 250000,
    credit_days: 45,
    credit_status: 'active',
    opening_balance: 25000,
    return_balance: 0,
    cheque_return_balance: 0,
    notes: 'Institutional bulk supply contract for diapers, wipes, and activity gyms',
  },
  {
    customer_id: 'cust-ninewells-gift',
    customer_code: 'CUST-106',
    customer_name: 'Ninewells Maternity Gift Lounge',
    phone: '+94 11 204 9900',
    email: 'procurement@ninewellsgifts.lk',
    customer_type: 'wholesale',
    credit_limit: 200000,
    credit_days: 30,
    credit_status: 'hold',
    opening_balance: 30000,
    return_balance: 6000,
    cheque_return_balance: 0,
    notes: 'Consignment partner — 90+ day invoice requires clearance before next dispatch',
  },
  {
    customer_id: 'cust-walkin',
    customer_code: 'CUST-000',
    customer_name: 'Walk-in Cash Customer',
    phone: '+94 77 000 0000',
    email: 'cash@babybloom.lk',
    customer_type: 'retail',
    credit_limit: 0,
    credit_days: 0,
    credit_status: 'active',
    opening_balance: 0,
    return_balance: 0,
    cheque_return_balance: 0,
    notes: 'Default counter cash customer',
  },
]

const DEFAULT_AR_INVOICES: StoredArInvoice[] = [
  {
    id: 'inv-ar-101',
    customer_id: 'cust-nimalka',
    customer_code: 'CUST-101',
    customer_name: 'Nimalka Perera',
    invoice_number: 'INV-2026-0034',
    invoice_date: daysAgoDate(22),
    due_date: daysFromNowDate(8),
    branch_id: 'branch-colombo',
    branch_name: 'Main Flagship Store - Colombo 03',
    grand_total: 32000,
    paid_amount: 15000,
    balance_amount: 17000,
    notes: 'Philips Avent Natural Feeding Starter Kit & Bamboo Swaddles',
    status: 'posted',
  },
  {
    id: 'inv-ar-102',
    customer_id: 'cust-kusal',
    customer_code: 'CUST-102',
    customer_name: 'Kusal Fernando',
    invoice_number: 'INV-2026-0029',
    invoice_date: daysAgoDate(41),
    due_date: daysAgoDate(11),
    branch_id: 'branch-colombo',
    branch_name: 'Main Flagship Store - Colombo 03',
    grand_total: 38000,
    paid_amount: 8000,
    balance_amount: 30000,
    notes: 'Wholesale carton — Pampers Premium Care Size 3 & Baby Rompers',
    status: 'posted',
  },
  {
    id: 'inv-ar-103',
    customer_id: 'cust-kusal',
    customer_code: 'CUST-102',
    customer_name: 'Kusal Fernando',
    invoice_number: 'INV-2026-0040',
    invoice_date: daysAgoDate(8),
    due_date: daysFromNowDate(22),
    branch_id: 'branch-colombo',
    branch_name: 'Main Flagship Store - Colombo 03',
    grand_total: 24500,
    paid_amount: 0,
    balance_amount: 24500,
    notes: 'Fisher-Price Kick & Play Piano Gyms (x2) + Teething Sets',
    status: 'posted',
  },
  {
    id: 'inv-ar-104',
    customer_id: 'cust-dilshan',
    customer_code: 'CUST-104',
    customer_name: 'Dilshan Rajapaksa',
    invoice_number: 'INV-2026-0019',
    invoice_date: daysAgoDate(68),
    due_date: daysAgoDate(23),
    branch_id: 'branch-kandy',
    branch_name: 'Kandy City Centre Branch',
    grand_total: 89500,
    paid_amount: 25000,
    balance_amount: 64500,
    notes: 'Chicco Bravo Trio Travel System Stroller — Black Titanium Edition',
    status: 'posted',
  },
  {
    id: 'inv-ar-105',
    customer_id: 'cust-dilshan',
    customer_code: 'CUST-104',
    customer_name: 'Dilshan Rajapaksa',
    invoice_number: 'INV-2026-0039',
    invoice_date: daysAgoDate(14),
    due_date: daysFromNowDate(31),
    branch_id: 'branch-kandy',
    branch_name: 'Kandy City Centre Branch',
    grand_total: 34000,
    paid_amount: 0,
    balance_amount: 34000,
    notes: 'Mothercare Nursery Bedding Bundle & Ultrasonic Humidifier',
    status: 'posted',
  },
  {
    id: 'inv-ar-106',
    customer_id: 'cust-little-stars',
    customer_code: 'CUST-105',
    customer_name: 'Little Stars Montessori & Daycare Pvt Ltd',
    invoice_number: 'INV-2026-0031',
    invoice_date: daysAgoDate(35),
    due_date: daysFromNowDate(10),
    branch_id: 'branch-colombo',
    branch_name: 'Main Flagship Store - Colombo 03',
    grand_total: 96000,
    paid_amount: 36000,
    balance_amount: 60000,
    notes: 'Monthly institutional hygiene & sensory toy supply order',
    status: 'posted',
  },
  {
    id: 'inv-ar-107',
    customer_id: 'cust-little-stars',
    customer_code: 'CUST-105',
    customer_name: 'Little Stars Montessori & Daycare Pvt Ltd',
    invoice_number: 'INV-2026-0044',
    invoice_date: daysAgoDate(5),
    due_date: daysFromNowDate(40),
    branch_id: 'branch-colombo',
    branch_name: 'Main Flagship Store - Colombo 03',
    grand_total: 48500,
    paid_amount: 0,
    balance_amount: 48500,
    notes: 'Convertible Pine Wood Cribs & Anti-Colic Bottle Sterilizers',
    status: 'posted',
  },
  {
    id: 'inv-ar-108',
    customer_id: 'cust-ninewells-gift',
    customer_code: 'CUST-106',
    customer_name: 'Ninewells Maternity Gift Lounge',
    invoice_number: 'INV-2026-0008',
    invoice_date: daysAgoDate(96),
    due_date: daysAgoDate(66),
    branch_id: 'branch-colombo',
    branch_name: 'Main Flagship Store - Colombo 03',
    grand_total: 145000,
    paid_amount: 40000,
    balance_amount: 105000,
    notes: 'Newborn Luxury Hamper Consignment Batch #Q3-12',
    status: 'posted',
  },
  {
    id: 'inv-ar-109',
    customer_id: 'cust-ninewells-gift',
    customer_code: 'CUST-106',
    customer_name: 'Ninewells Maternity Gift Lounge',
    invoice_number: 'INV-2026-0027',
    invoice_date: daysAgoDate(48),
    due_date: daysAgoDate(18),
    branch_id: 'branch-colombo',
    branch_name: 'Main Flagship Store - Colombo 03',
    grand_total: 52000,
    paid_amount: 0,
    balance_amount: 52000,
    notes: 'Organic Cotton Romper 3-Packs (20 Sets) & Bamboo Swaddles',
    status: 'posted',
  },
]

const DEFAULT_AR_ADJUSTMENTS: CustomerLedgerAdjustment[] = [
  {
    id: 'adj-ar-01',
    customer_id: 'cust-nimalka',
    entry_date: daysAgoDate(15),
    entry_type: 'return',
    direction: 'credit',
    reference_number: 'CN-2026-0014',
    amount: 3500,
    branch_name: 'Main Flagship Store - Colombo 03',
    notes: 'Sales return credit note — size exchange on Organic Cotton Romper',
    created_user: 'Zaid (System Administrator)',
    created_at: new Date(Date.now() - 15 * 86400 * 1000).toISOString(),
  },
  {
    id: 'adj-ar-02',
    customer_id: 'cust-dilshan',
    entry_date: daysAgoDate(25),
    entry_type: 'cheque_return',
    direction: 'debit',
    reference_number: 'CHQ-RET-0891',
    amount: 12500,
    branch_name: 'Kandy City Centre Branch',
    notes: 'Dishonoured cheque #449102 + bank return handling charge',
    created_user: 'Kamal Perera (Store Manager)',
    created_at: new Date(Date.now() - 25 * 86400 * 1000).toISOString(),
  },
  {
    id: 'adj-ar-03',
    customer_id: 'cust-dilshan',
    entry_date: daysAgoDate(19),
    entry_type: 'return',
    direction: 'credit',
    reference_number: 'CN-2026-0018',
    amount: 4500,
    branch_name: 'Kandy City Centre Branch',
    notes: 'Damaged outer box rebate on Chicco travel system',
    created_user: 'Zaid (System Administrator)',
    created_at: new Date(Date.now() - 19 * 86400 * 1000).toISOString(),
  },
  {
    id: 'adj-ar-04',
    customer_id: 'cust-sarah',
    entry_date: daysAgoDate(6),
    entry_type: 'return',
    direction: 'credit',
    reference_number: 'CN-2026-0022',
    amount: 2400,
    branch_name: 'Main Flagship Store - Colombo 03',
    notes: 'Unapplied store credit from bottle warmer return',
    created_user: 'Zaid (System Administrator)',
    created_at: new Date(Date.now() - 6 * 86400 * 1000).toISOString(),
  },
  {
    id: 'adj-ar-05',
    customer_id: 'cust-ninewells-gift',
    entry_date: daysAgoDate(30),
    entry_type: 'return',
    direction: 'credit',
    reference_number: 'CN-2026-0011',
    amount: 6000,
    branch_name: 'Main Flagship Store - Colombo 03',
    notes: 'Quarterly volume display credit note',
    created_user: 'Zaid (System Administrator)',
    created_at: new Date(Date.now() - 30 * 86400 * 1000).toISOString(),
  },
]

export function getCustomerCreditProfiles(): CustomerCreditProfileOverride[] {
  try {
    const raw = localStorage.getItem(AR_PROFILES_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as CustomerCreditProfileOverride[]
      if (Array.isArray(parsed) && parsed.length > 0) return parsed
    }
  } catch (err) {
    console.warn('Could not read AR credit profiles from localStorage:', err)
  }
  try {
    localStorage.setItem(AR_PROFILES_STORAGE_KEY, JSON.stringify(DEFAULT_CREDIT_PROFILES))
  } catch (err) {
    console.warn('Could not seed AR credit profiles in localStorage:', err)
  }
  return DEFAULT_CREDIT_PROFILES
}

export function saveCustomerCreditProfiles(profiles: CustomerCreditProfileOverride[]) {
  try {
    localStorage.setItem(AR_PROFILES_STORAGE_KEY, JSON.stringify(profiles))
  } catch (err) {
    console.warn('Could not save AR credit profiles to localStorage:', err)
  }
}

export function getStoredArInvoices(): StoredArInvoice[] {
  try {
    const raw = localStorage.getItem(AR_INVOICES_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as StoredArInvoice[]
      if (Array.isArray(parsed) && parsed.length > 0) return parsed
    }
  } catch (err) {
    console.warn('Could not read AR invoices from localStorage:', err)
  }
  try {
    localStorage.setItem(AR_INVOICES_STORAGE_KEY, JSON.stringify(DEFAULT_AR_INVOICES))
  } catch (err) {
    console.warn('Could not seed AR invoices in localStorage:', err)
  }
  return DEFAULT_AR_INVOICES
}

export function saveStoredArInvoices(invoices: StoredArInvoice[]) {
  try {
    localStorage.setItem(AR_INVOICES_STORAGE_KEY, JSON.stringify(invoices))
  } catch (err) {
    console.warn('Could not save AR invoices to localStorage:', err)
  }
}

export function getStoredArAdjustments(): CustomerLedgerAdjustment[] {
  try {
    const raw = localStorage.getItem(AR_ADJUSTMENTS_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as CustomerLedgerAdjustment[]
      if (Array.isArray(parsed)) return parsed
    }
  } catch (err) {
    console.warn('Could not read AR adjustments from localStorage:', err)
  }
  try {
    localStorage.setItem(AR_ADJUSTMENTS_STORAGE_KEY, JSON.stringify(DEFAULT_AR_ADJUSTMENTS))
  } catch (err) {
    console.warn('Could not seed AR adjustments in localStorage:', err)
  }
  return DEFAULT_AR_ADJUSTMENTS
}

export function saveStoredArAdjustments(adjustments: CustomerLedgerAdjustment[]) {
  try {
    localStorage.setItem(AR_ADJUSTMENTS_STORAGE_KEY, JSON.stringify(adjustments))
  } catch (err) {
    console.warn('Could not save AR adjustments to localStorage:', err)
  }
}

export interface StoredCustomerReceiptRecord {
  id: string
  company_id: string
  branch_id: string
  receipt_number: string
  created_at: string
  receipt_date: string
  customer_id: string
  payment_method: 'cash' | 'card' | 'bank_transfer' | 'cheque' | 'wallet'
  amount: number
  reference_number?: string
  notes?: string
  status: 'posted' | 'draft' | 'voided'
  customer?: {
    id: string
    name: string
    customer_code: string
    phone?: string
  }
  allocations?: Array<{
    id: string
    allocated_amount: number
    invoice_id: string
    invoice?: {
      id: string
      invoice_number: string
      invoice_date: string
      grand_total: number
      paid_amount: number
      balance_amount: number
    }
  }>
}

const DEFAULT_STORED_RECEIPTS: StoredCustomerReceiptRecord[] = [
  {
    id: 'rec-mock-01',
    company_id: 'company-babybloom',
    branch_id: 'branch-colombo',
    receipt_number: 'REC-2026-0084',
    created_at: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
    receipt_date: daysAgoDate(2),
    customer_id: 'cust-nimalka',
    payment_method: 'bank_transfer',
    amount: 15000,
    reference_number: 'CEFT-COMBANK-99104',
    notes: 'Part-settlement via Commercial Bank online transfer',
    status: 'posted',
    customer: { id: 'cust-nimalka', name: 'Nimalka Perera', customer_code: 'CUST-101', phone: '+94 77 123 4567' },
    allocations: [
      {
        id: 'alloc-01',
        allocated_amount: 15000,
        invoice_id: 'inv-ar-101',
        invoice: { id: 'inv-ar-101', invoice_number: 'INV-2026-0034', invoice_date: daysAgoDate(22), grand_total: 32000, paid_amount: 15000, balance_amount: 17000 },
      },
    ],
  },
  {
    id: 'rec-mock-02',
    company_id: 'company-babybloom',
    branch_id: 'branch-kandy',
    receipt_number: 'REC-2026-0083',
    created_at: new Date(Date.now() - 5 * 86400 * 1000).toISOString(),
    receipt_date: daysAgoDate(5),
    customer_id: 'cust-dilshan',
    payment_method: 'card',
    amount: 25000,
    reference_number: 'VISA-AUTH-48291',
    notes: 'Installment collection on Chicco Travel System',
    status: 'posted',
    customer: { id: 'cust-dilshan', name: 'Dilshan Rajapaksa', customer_code: 'CUST-104', phone: '+94 70 888 9999' },
    allocations: [
      {
        id: 'alloc-02',
        allocated_amount: 25000,
        invoice_id: 'inv-ar-104',
        invoice: { id: 'inv-ar-104', invoice_number: 'INV-2026-0019', invoice_date: daysAgoDate(68), grand_total: 89500, paid_amount: 25000, balance_amount: 64500 },
      },
    ],
  },
  {
    id: 'rec-mock-03',
    company_id: 'company-babybloom',
    branch_id: 'branch-colombo',
    receipt_number: 'REC-2026-0082',
    created_at: new Date(Date.now() - 9 * 86400 * 1000).toISOString(),
    receipt_date: daysAgoDate(9),
    customer_id: 'cust-little-stars',
    payment_method: 'cheque',
    amount: 36000,
    reference_number: 'HNB-CHQ-774120',
    notes: 'Institutional monthly check clearance',
    status: 'posted',
    customer: { id: 'cust-little-stars', name: 'Little Stars Montessori & Daycare Pvt Ltd', customer_code: 'CUST-105', phone: '+94 11 269 4488' },
    allocations: [
      {
        id: 'alloc-03',
        allocated_amount: 36000,
        invoice_id: 'inv-ar-106',
        invoice: { id: 'inv-ar-106', invoice_number: 'INV-2026-0031', invoice_date: daysAgoDate(35), grand_total: 96000, paid_amount: 36000, balance_amount: 60000 },
      },
    ],
  },
  {
    id: 'rec-mock-04',
    company_id: 'company-babybloom',
    branch_id: 'branch-colombo',
    receipt_number: 'REC-2026-0081',
    created_at: new Date(Date.now() - 12 * 86400 * 1000).toISOString(),
    receipt_date: daysAgoDate(12),
    customer_id: 'cust-kusal',
    payment_method: 'cash',
    amount: 8000,
    reference_number: 'POS-CASH-102',
    notes: 'Counter cash deposit against INV-2026-0029',
    status: 'posted',
    customer: { id: 'cust-kusal', name: 'Kusal Fernando', customer_code: 'CUST-102', phone: '+94 71 987 6543' },
    allocations: [
      {
        id: 'alloc-04',
        allocated_amount: 8000,
        invoice_id: 'inv-ar-102',
        invoice: { id: 'inv-ar-102', invoice_number: 'INV-2026-0029', invoice_date: daysAgoDate(41), grand_total: 38000, paid_amount: 8000, balance_amount: 30000 },
      },
    ],
  },
]

export function getStoredCustomerReceipts(): StoredCustomerReceiptRecord[] {
  try {
    const raw = localStorage.getItem(AR_RECEIPTS_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as StoredCustomerReceiptRecord[]
      if (Array.isArray(parsed) && parsed.length > 0) return parsed
    }
  } catch (err) {
    console.warn('Could not read AR receipts from localStorage:', err)
  }
  try {
    localStorage.setItem(AR_RECEIPTS_STORAGE_KEY, JSON.stringify(DEFAULT_STORED_RECEIPTS))
  } catch (err) {
    console.warn('Could not seed AR receipts in localStorage:', err)
  }
  return DEFAULT_STORED_RECEIPTS
}

export function saveStoredCustomerReceipts(receipts: StoredCustomerReceiptRecord[]) {
  try {
    localStorage.setItem(AR_RECEIPTS_STORAGE_KEY, JSON.stringify(receipts))
  } catch (err) {
    console.warn('Could not save AR receipts to localStorage:', err)
  }
}

export async function updateCustomerCreditProfile(input: {
  customer_id: string
  credit_limit: number
  credit_days: number
  credit_status: 'active' | 'watch' | 'hold'
  customer_type: 'retail' | 'wholesale' | 'corporate' | 'vip'
  notes?: string
}): Promise<CustomerCreditProfileOverride | null> {
  const profiles = getCustomerCreditProfiles()
  const idx = profiles.findIndex((p) => p.customer_id === input.customer_id)
  if (idx === -1) return null
  const updated: CustomerCreditProfileOverride = {
    ...profiles[idx]!,
    credit_limit: Math.max(0, Number(input.credit_limit) || 0),
    credit_days: Math.max(0, Number(input.credit_days) || 0),
    credit_status: input.credit_status,
    customer_type: input.customer_type,
    notes: input.notes ?? profiles[idx]!.notes,
  }
  profiles[idx] = updated
  saveCustomerCreditProfiles(profiles)
  return updated
}

export async function postCustomerLedgerAdjustment(input: {
  customer_id: string
  entry_date: string
  entry_type: 'adjustment' | 'return' | 'cheque_return' | 'opening' | 'credit_note' | 'debit_note'
  direction: 'debit' | 'credit'
  amount: number
  reference_number?: string
  branch_name?: string
  notes: string
}): Promise<CustomerLedgerAdjustment> {
  const profiles = getCustomerCreditProfiles()
  const profile = profiles.find((p) => p.customer_id === input.customer_id)
  const amt = Math.max(0, Number(input.amount) || 0)

  const prefix =
    input.entry_type === 'cheque_return'
      ? 'CHQ-RET-'
      : input.entry_type === 'return'
        ? 'CN-'
        : input.direction === 'debit'
          ? 'DN-'
          : 'ADJ-'
  const refNum = input.reference_number?.trim() || `${prefix}2026-${Math.floor(1000 + Math.random() * 9000)}`

  const newAdj: CustomerLedgerAdjustment = {
    id: `adj-ar-${Date.now()}`,
    customer_id: input.customer_id,
    entry_date: input.entry_date || new Date().toISOString().split('T')[0] || '',
    entry_type: input.entry_type,
    direction: input.direction,
    reference_number: refNum,
    amount: amt,
    branch_name: input.branch_name || 'Main Flagship Store - Colombo 03',
    notes: input.notes || 'Manual subledger balance adjustment',
    created_user: 'Zaid (System Administrator)',
    created_at: new Date().toISOString(),
  }

  const adjustments = getStoredArAdjustments()
  saveStoredArAdjustments([newAdj, ...adjustments])

  if (profile) {
    if (input.entry_type === 'cheque_return' && input.direction === 'debit') {
      profile.cheque_return_balance = (profile.cheque_return_balance || 0) + amt
    } else if (input.entry_type === 'return' && input.direction === 'credit') {
      profile.return_balance = (profile.return_balance || 0) + amt
    } else if (input.entry_type === 'opening') {
      profile.opening_balance = (profile.opening_balance || 0) + (input.direction === 'debit' ? amt : -amt)
    }
    saveCustomerCreditProfiles(profiles)
  }

  // If it's a debit adjustment / cheque return, also create an open collectible debit document so it can be settled via receipt allocation
  if (input.direction === 'debit' && amt > 0) {
    const invoices = getStoredArInvoices()
    invoices.unshift({
      id: `inv-adj-${Date.now()}`,
      customer_id: input.customer_id,
      customer_code: profile?.customer_code || 'CUST',
      customer_name: profile?.customer_name || 'Customer',
      invoice_number: refNum,
      invoice_date: newAdj.entry_date,
      due_date: daysFromNowDate(profile?.credit_days || 14),
      branch_id: 'branch-colombo',
      branch_name: newAdj.branch_name,
      grand_total: amt,
      paid_amount: 0,
      balance_amount: amt,
      notes: newAdj.notes,
      status: 'posted',
    })
    saveStoredArInvoices(invoices)
  }

  return newAdj
}

function getMergedArInvoices(): StoredArInvoice[] {
  const arInvoices = [...getStoredArInvoices()]
  const seenIds = new Set(arInvoices.map((a) => a.id))
  const seenNums = new Set(arInvoices.map((a) => a.invoice_number))

  for (const s of getStoredInvoices()) {
    const inv = s.header
    if (inv.status !== 'posted') continue
    const hasCredit = Number(inv.balance_amount || 0) > 0 || inv.invoice_type === 'credit' || inv.invoice_type === 'mixed'
    if (!hasCredit) continue
    if (seenIds.has(inv.id) || seenNums.has(inv.invoice_number)) continue
    arInvoices.push({
      id: inv.id,
      customer_id: inv.customer_id,
      customer_code: inv.customer_code || 'CUST',
      customer_name: inv.customer_name || 'Credit Customer',
      invoice_number: inv.invoice_number,
      invoice_date: (inv.invoice_date || '').slice(0, 10),
      due_date: (inv.due_date || inv.invoice_date || '').slice(0, 10),
      branch_id: inv.branch_id,
      branch_name: inv.branch_name || 'Main Flagship Store - Colombo 03',
      grand_total: Number(inv.grand_total || 0),
      paid_amount: Number(inv.paid_amount || 0),
      balance_amount: Number(inv.balance_amount || 0),
      notes: inv.notes || 'POS Credit Sales Invoice',
      status: 'posted',
    })
  }
  return arInvoices
}

function getMergedCreditProfiles(invoices: StoredArInvoice[]): CustomerCreditProfileOverride[] {
  const profiles = [...getCustomerCreditProfiles()]
  const seen = new Set(profiles.map((p) => p.customer_id))
  for (const inv of invoices) {
    if (!inv.customer_id || seen.has(inv.customer_id)) continue
    seen.add(inv.customer_id)
    profiles.push({
      customer_id: inv.customer_id,
      customer_code: inv.customer_code || 'CUST',
      customer_name: inv.customer_name || 'Credit Customer',
      phone: '',
      email: '',
      customer_type: 'retail',
      credit_limit: 50000,
      credit_days: 30,
      credit_status: 'active',
      opening_balance: 0,
      return_balance: 0,
      cheque_return_balance: 0,
    })
  }
  return profiles
}

export async function listCustomerBalances(search = ''): Promise<CustomerBalance[]> {
  const invoices = getMergedArInvoices()
  const profiles = getMergedCreditProfiles(invoices)
  const receipts = getStoredCustomerReceipts()
  const adjustments = getStoredArAdjustments()
  const todayStr = new Date().toISOString().split('T')[0] ?? ''

  if (!isBackendOffline()) {
    let q = requireSupabase().from('customer_balance').select('*').order('customer_name')
    if (search) q = q.or(`customer_code.ilike.%${safe(search)}%,customer_name.ilike.%${safe(search)}%`)
    const { data, error } = await q
    if (error) {
      console.error('listCustomerBalances failed:', error)
      throw new Error(error.message)
    }
    return (data ?? []) as unknown as CustomerBalance[]
  }
  const remoteBalances: CustomerBalance[] = []

  let list: CustomerBalance[] = profiles.map((p) => {
    const custInvoices = invoices.filter((inv) => inv.customer_id === p.customer_id)
    const custReceipts = receipts.filter((rec) => rec.customer_id === p.customer_id && rec.status === 'posted')
    const custAdjustments = adjustments.filter((adj) => adj.customer_id === p.customer_id)

    const grossInvoiceTotal = custInvoices.reduce((s, inv) => s + Number(inv.grand_total || 0), 0)
    const totalPayments = custReceipts.reduce((s, rec) => s + Number(rec.amount || 0), 0)

    const creditAdjTotal = custAdjustments
      .filter((a) => a.direction === 'credit')
      .reduce((s, a) => s + Number(a.amount || 0), 0)

    const debitNoteTotal = custAdjustments
      .filter((a) => a.entry_type === 'debit_note' && a.direction === 'debit')
      .reduce((s, a) => s + Number(a.amount || 0), 0)

    const chequeReturnTotal = custAdjustments
      .filter((a) => a.entry_type === 'cheque_return' && a.direction === 'debit')
      .reduce((s, a) => s + Number(a.amount || 0), 0)

    const openInvoiceBalance = custInvoices.reduce((s, inv) => s + Number(inv.balance_amount || 0), 0)
    const netOutstanding = Math.max(0, p.opening_balance + openInvoiceBalance + debitNoteTotal - creditAdjTotal)

    const overdueInvoices = custInvoices.filter(
      (inv) => inv.balance_amount > 0 && inv.due_date && inv.due_date < todayStr
    )
    const overdueAmount = overdueInvoices.reduce((s, inv) => s + Number(inv.balance_amount || 0), 0)

    const upcomingInvoices = custInvoices
      .filter((inv) => inv.balance_amount > 0 && inv.due_date)
      .sort((a, b) => a.due_date.localeCompare(b.due_date))

    const allDates = [
      ...custInvoices.map((i) => i.invoice_date),
      ...custReceipts.map((r) => r.receipt_date),
      ...custAdjustments.map((a) => a.entry_date),
    ].filter(Boolean).sort()

    return {
      customer_id: p.customer_id,
      customer_code: p.customer_code,
      customer_name: p.customer_name,
      phone: p.phone,
      email: p.email,
      customer_type: p.customer_type,
      credit_limit: p.credit_limit,
      opening_balance: p.opening_balance,
      invoice_balance: grossInvoiceTotal,
      return_balance: creditAdjTotal,
      payment_balance: totalPayments,
      cheque_return_balance: chequeReturnTotal,
      total_outstanding: netOutstanding,
      overdue_amount: Math.min(netOutstanding, overdueAmount),
      next_due_date: upcomingInvoices[0]?.due_date ?? null,
      last_transaction_date: allDates[allDates.length - 1] ?? daysAgoDate(3),
    }
  })

  if (remoteBalances.length > 0) {
    const localMap = new Map(list.map((c) => [c.customer_id, c]))
    const merged: CustomerBalance[] = remoteBalances.map((rb) => {
      const lb = localMap.get(rb.customer_id)
      if (!lb) return rb

      const extraLocalPaid = Math.max(0, Number(lb.payment_balance || 0) - Number(rb.payment_balance || 0))
      const hasNewerInvoices =
        lb.total_outstanding > rb.total_outstanding && lb.invoice_balance > rb.invoice_balance

      if (hasNewerInvoices) {
        return {
          ...rb,
          invoice_balance: lb.invoice_balance,
          payment_balance: Math.max(Number(rb.payment_balance || 0), Number(lb.payment_balance || 0)),
          total_outstanding: lb.total_outstanding,
          overdue_amount: lb.overdue_amount,
          next_due_date: lb.next_due_date || rb.next_due_date,
          last_transaction_date: lb.last_transaction_date || rb.last_transaction_date,
        }
      }

      if (extraLocalPaid > 0.005) {
        return {
          ...rb,
          payment_balance: Number(lb.payment_balance || 0),
          total_outstanding: Math.max(0, Number(rb.total_outstanding || 0) - extraLocalPaid),
          overdue_amount: Math.max(0, Number(rb.overdue_amount || 0) - extraLocalPaid),
          last_transaction_date: lb.last_transaction_date || rb.last_transaction_date,
        }
      }

      return rb
    })
    const seen = new Set(remoteBalances.map((rb) => rb.customer_id))
    for (const lb of list) {
      if (!seen.has(lb.customer_id) && (lb.total_outstanding > 0 || lb.invoice_balance > 0)) {
        merged.push(lb)
      }
    }
    list = merged
  }

  if (search) {
    const s = search.toLowerCase()
    list = list.filter(
      (c) =>
        c.customer_name.toLowerCase().includes(s) ||
        c.customer_code.toLowerCase().includes(s) ||
        (c.phone && c.phone.toLowerCase().includes(s)) ||
        (c.email && c.email.toLowerCase().includes(s))
    )
  }
  return list
}

export async function getCustomerAgingBreakdown(search = ''): Promise<CustomerAgingRow[]> {
  const invoices = getMergedArInvoices()
  const profiles = getMergedCreditProfiles(invoices)
  const adjustments = getStoredArAdjustments()
  const nowMs = Date.now()
  const todayStr = new Date().toISOString().split('T')[0] ?? ''

  let rows: CustomerAgingRow[] = profiles
    .filter((p) => p.customer_id !== 'cust-walkin')
    .map((p) => {
      const custInvoices = invoices.filter((inv) => inv.customer_id === p.customer_id && inv.balance_amount > 0)
      const custCreditAdjs = adjustments
        .filter((a) => a.customer_id === p.customer_id && a.direction === 'credit')
        .reduce((s, a) => s + Number(a.amount || 0), 0)

      let b0_30 = p.opening_balance > 0 ? p.opening_balance : 0
      let b31_60 = 0
      let b61_90 = 0
      let b90_plus = 0
      let overdue = 0
      let oldestDays = 0

      for (const inv of custInvoices) {
        const invMs = new Date(inv.invoice_date).getTime()
        const ageDays = Math.max(0, Math.floor((nowMs - invMs) / (86400 * 1000)))
        if (ageDays > oldestDays) oldestDays = ageDays
        const bal = Number(inv.balance_amount || 0)

        if (ageDays <= 30) b0_30 += bal
        else if (ageDays <= 60) b31_60 += bal
        else if (ageDays <= 90) b61_90 += bal
        else b90_plus += bal

        if (inv.due_date && inv.due_date < todayStr) {
          overdue += bal
        }
      }

      const grossOpen = b0_30 + b31_60 + b61_90 + b90_plus
      const totalOutstanding = Math.max(0, grossOpen - custCreditAdjs)

      return {
        customer_id: p.customer_id,
        customer_code: p.customer_code,
        customer_name: p.customer_name,
        customer_type: p.customer_type,
        phone: p.phone,
        credit_limit: p.credit_limit,
        credit_days: p.credit_days,
        credit_status: p.credit_status,
        bucket_0_30: b0_30,
        bucket_31_60: b31_60,
        bucket_61_90: b61_90,
        bucket_90_plus: b90_plus,
        unapplied_credits: custCreditAdjs,
        total_outstanding: totalOutstanding,
        overdue_amount: Math.min(totalOutstanding, overdue),
        oldest_invoice_days: oldestDays,
        open_invoice_count: custInvoices.length,
      }
    })

  if (search) {
    const s = search.toLowerCase()
    rows = rows.filter(
      (r) =>
        r.customer_name.toLowerCase().includes(s) ||
        r.customer_code.toLowerCase().includes(s) ||
        (r.phone && r.phone.toLowerCase().includes(s))
    )
  }

  return rows.sort((a, b) => b.total_outstanding - a.total_outstanding)
}

export async function listCustomerStatement(
  customerId: string,
  dateFrom?: string, dateTo?: string,
  branchId?: string, entryType?: string,
  outstandingOnly = false
): Promise<CustomerStatement[]> {
  const remoteStatements: CustomerStatement[] = []
  if (!isBackendOffline()) {
    try {
      let q = requireSupabase().from('customer_statement').select('*').eq('customer_id', customerId)
        .order('entry_date').order('created_at').order('id')
      if (dateFrom) q = q.gte('entry_date', dateFrom)
      if (dateTo) q = q.lte('entry_date', dateTo)
      if (branchId) q = q.eq('branch_id', branchId)
      if (entryType) q = q.eq('entry_type', entryType)
      if (outstandingOnly) q = q.gt('running_balance', 0)
      const { data, error } = await q
      if (error) {
        console.error('listCustomerStatement failed:', error)
        throw new Error(error.message)
      }
      return (data ?? []) as unknown as CustomerStatement[]
    } catch (err) {
      console.error('listCustomerStatement failed:', err)
      throw err
    }
  }

  const allMergedInvoices = getMergedArInvoices()
  const profiles = getMergedCreditProfiles(allMergedInvoices)
  const profile = profiles.find((p) => p.customer_id === customerId)
  const invoices = allMergedInvoices.filter((i) => i.customer_id === customerId)
  const receipts = getStoredCustomerReceipts().filter((r) => r.customer_id === customerId && r.status === 'posted')
  const adjustments = getStoredArAdjustments().filter((a) => a.customer_id === customerId)

  if (remoteStatements.length > 0) {
    const seenRefs = new Set(remoteStatements.map((s) => s.reference_number))
    const extraLocalInvoices = invoices.filter((inv) => !seenRefs.has(inv.invoice_number))
    if (extraLocalInvoices.length === 0) return remoteStatements

    let running = remoteStatements[remoteStatements.length - 1]?.running_balance ?? 0
    const extraEntries: CustomerStatement[] = extraLocalInvoices.map((inv) => {
      const debit = Number(inv.grand_total || 0)
      const credit = Number(inv.paid_amount || 0)
      running += debit - credit
      return {
        id: `stmt-inv-${inv.id}`,
        customer_id: customerId,
        entry_date: inv.invoice_date,
        entry_type: 'invoice',
        reference_type: 'sales_invoice',
        reference_id: inv.id,
        reference_number: inv.invoice_number,
        debit_amount: debit,
        credit_amount: credit,
        due_date: inv.due_date || null,
        notes: inv.notes || 'Credit Sales Invoice',
        branch_name: inv.branch_name || 'Main Flagship Store - Colombo 03',
        created_user: 'babybloom',
        overdue: false,
        running_balance: running,
      }
    })
    return [...remoteStatements, ...extraEntries]
  }
  const todayStr = new Date().toISOString().split('T')[0] ?? ''

  const rawEntries: Array<Omit<CustomerStatement, 'running_balance'> & { sortKey: string }> = []

  // 1. Opening Balance
  if (profile && profile.opening_balance > 0) {
    const openDate = daysAgoDate(90)
    rawEntries.push({
      id: `stmt-open-${customerId}`,
      customer_id: customerId,
      entry_date: openDate,
      entry_type: 'opening',
      reference_type: 'opening_balance',
      reference_id: `open-${customerId}`,
      reference_number: 'OPEN-BAL-2026',
      debit_amount: profile.opening_balance,
      credit_amount: 0,
      due_date: null,
      notes: 'Brought forward opening receivable balance',
      branch_name: 'Main Flagship Store - Colombo 03',
      created_user: 'System Ledger',
      overdue: false,
      sortKey: `${openDate}-00`,
    })
  }

  // 2. Invoices (excluding duplicate debit adjustment invoices already in adjustments)
  for (const inv of invoices) {
    if (inv.id.startsWith('inv-adj-')) continue
    const isOverdue = inv.balance_amount > 0 && Boolean(inv.due_date && inv.due_date < todayStr)
    rawEntries.push({
      id: `stmt-inv-${inv.id}`,
      customer_id: customerId,
      entry_date: inv.invoice_date,
      entry_type: 'invoice',
      reference_type: 'sales_invoice',
      reference_id: inv.id,
      reference_number: inv.invoice_number,
      debit_amount: Number(inv.grand_total || 0),
      credit_amount: 0,
      due_date: inv.due_date || null,
      notes: inv.notes || 'Credit Sales Invoice',
      branch_name: inv.branch_name || 'Main Flagship Store - Colombo 03',
      created_user: 'Zaid (System Administrator)',
      overdue: isOverdue,
      sortKey: `${inv.invoice_date}-10-${inv.id}`,
    })
  }

  // 3. Adjustments, Credit Notes & Cheque Returns
  for (const adj of adjustments) {
    rawEntries.push({
      id: `stmt-adj-${adj.id}`,
      customer_id: customerId,
      entry_date: adj.entry_date,
      entry_type: adj.entry_type,
      reference_type: adj.entry_type,
      reference_id: adj.id,
      reference_number: adj.reference_number,
      debit_amount: adj.direction === 'debit' ? Number(adj.amount || 0) : 0,
      credit_amount: adj.direction === 'credit' ? Number(adj.amount || 0) : 0,
      due_date: null,
      notes: adj.notes,
      branch_name: adj.branch_name,
      created_user: adj.created_user,
      overdue: adj.entry_type === 'cheque_return',
      sortKey: `${adj.entry_date}-20-${adj.id}`,
    })
  }

  // 4. Posted Payment Receipts
  for (const rec of receipts) {
    const allocNums = (rec.allocations || [])
      .map((a) => a.invoice?.invoice_number)
      .filter(Boolean)
      .join(', ')
    const noteStr = [
      rec.notes || `Payment via ${rec.payment_method.replace('_', ' ').toUpperCase()}`,
      allocNums ? `(Allocated: ${allocNums})` : '',
    ]
      .filter(Boolean)
      .join(' ')

    rawEntries.push({
      id: `stmt-rec-${rec.id}`,
      customer_id: customerId,
      entry_date: (rec.receipt_date || rec.created_at).slice(0, 10),
      entry_type: 'payment',
      reference_type: 'customer_receipt',
      reference_id: rec.id,
      reference_number: rec.receipt_number,
      debit_amount: 0,
      credit_amount: Number(rec.amount || 0),
      due_date: null,
      notes: noteStr,
      branch_name: rec.branch_id === 'branch-kandy' ? 'Kandy City Centre Branch' : 'Main Flagship Store - Colombo 03',
      created_user: 'Zaid (System Administrator)',
      overdue: false,
      sortKey: `${(rec.receipt_date || rec.created_at).slice(0, 10)}-30-${rec.id}`,
    })
  }

  rawEntries.sort((a, b) => a.sortKey.localeCompare(b.sortKey))

  let running = 0
  let statements: CustomerStatement[] = rawEntries.map((entry) => {
    const ext = entry as typeof entry & { branch_id?: string }
    running += Number(ext.debit_amount || 0) - Number(ext.credit_amount || 0)
    return {
      id: ext.id,
      customer_id: ext.customer_id,
      entry_date: ext.entry_date,
      entry_type: ext.entry_type,
      reference_type: ext.reference_type,
      reference_id: ext.reference_id,
      reference_number: ext.reference_number,
      debit_amount: ext.debit_amount,
      credit_amount: ext.credit_amount,
      branch_id: ext.branch_id || '',
      due_date: ext.due_date,
      notes: ext.notes,
      branch_name: ext.branch_name,
      created_user: ext.created_user,
      overdue: ext.overdue,
      running_balance: running,
    }
  })

  if (dateFrom) statements = statements.filter((s) => s.entry_date >= dateFrom)
  if (dateTo) statements = statements.filter((s) => s.entry_date <= dateTo)
  if (entryType) statements = statements.filter((s) => s.entry_type === entryType)
  if (outstandingOnly) statements = statements.filter((s) => s.running_balance > 0)

  return statements
}
