import { requireSupabase, throwOnError } from './client'
import { currentCompanyId } from './masterData'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => requireSupabase() as any

export interface ProductBarcodeRow {
  id: string
  company_id: string
  product_variant_id: string
  barcode: string
  barcode_type: string
  pack_quantity: number
  is_primary: boolean
  created_at: string
  updated_at?: string
  // Joined fields
  product_id?: string
  product_code?: string
  product_name?: string
  variant_name?: string
  sku?: string
  retail_price?: number
}

export interface VariantOption {
  variant_id: string
  product_id: string
  product_code: string
  product_name: string
  variant_name: string
  sku: string
  current_barcode: string | null
  retail_price: number
}

export interface CreateBarcodePayload {
  product_variant_id: string
  barcode: string
  barcode_type?: string
  pack_quantity?: number
  is_primary?: boolean
}

export interface UpdateBarcodePayload {
  id: string
  product_variant_id?: string
  barcode?: string
  barcode_type?: string
  pack_quantity?: number
  is_primary?: boolean
}

export async function listProductBarcodes(params: {
  search?: string
  filterType?: 'all' | 'primary' | 'secondary'
  page?: number
  pageSize?: number
}): Promise<{ rows: ProductBarcodeRow[]; count: number }> {
  const supabase = db()
  const page = params.page ?? 1
  const pageSize = params.pageSize ?? 15

  const [barcodesRes, variantsRes, productsRes] = await Promise.all([
    supabase
      .from('product_barcodes')
      .select('id, company_id, product_variant_id, barcode, barcode_type, pack_quantity, is_primary, created_at')
      .order('created_at', { ascending: false })
      .limit(1000),
    supabase
      .from('product_variants_secure')
      .select('id, company_id, product_id, sku, variant_name, barcode, retail_price, created_at')
      .order('created_at', { ascending: false })
      .limit(1000),
    supabase
      .from('products')
      .select('id, product_code, name')
      .is('deleted_at', null)
      .limit(1000),
  ])

  throwOnError(barcodesRes.error)
  throwOnError(variantsRes.error)
  throwOnError(productsRes.error)

  type VariantMini = {
    id: string
    company_id: string
    product_id: string
    sku: string
    variant_name: string
    barcode: string | null
    retail_price: number
    created_at: string
  }
  type ProductMini = { id: string; product_code: string; name: string }
  type BarcodeMini = {
    id: string
    company_id: string
    product_variant_id: string
    barcode: string
    barcode_type?: string | null
    pack_quantity?: number | null
    is_primary?: boolean | null
    created_at: string
  }

  const productById = new Map<string, ProductMini>(
    ((productsRes.data ?? []) as ProductMini[]).map((p) => [p.id, p])
  )
  const variantList = (variantsRes.data ?? []) as VariantMini[]
  const variantById = new Map<string, VariantMini>(variantList.map((v) => [v.id, v]))

  const rows: ProductBarcodeRow[] = []
  const seenVariantBarcode = new Set<string>()

  for (const r of (barcodesRes.data ?? []) as BarcodeMini[]) {
    const pv = variantById.get(r.product_variant_id)
    const p = pv ? productById.get(pv.product_id) : undefined
    seenVariantBarcode.add(`${r.product_variant_id}:${r.barcode.trim().toLowerCase()}`)
    rows.push({
      id: r.id,
      company_id: r.company_id,
      product_variant_id: r.product_variant_id,
      barcode: r.barcode,
      barcode_type: r.barcode_type || 'CODE128',
      pack_quantity: Number(r.pack_quantity ?? 1),
      is_primary: Boolean(r.is_primary),
      created_at: r.created_at,
      product_id: p?.id ?? pv?.product_id,
      product_code: p?.product_code || '-',
      product_name: p?.name || 'Unnamed Product',
      variant_name: pv?.variant_name || 'Default',
      sku: pv?.sku || '-',
      retail_price: Number(pv?.retail_price ?? 0),
    })
  }

  // Also surface primary barcodes saved directly on product_variants (from Product Details)
  for (const v of variantList) {
    const cleanBc = (v.barcode || '').trim()
    if (!cleanBc) continue
    const key = `${v.id}:${cleanBc.toLowerCase()}`
    if (seenVariantBarcode.has(key)) continue
    seenVariantBarcode.add(key)
    const p = productById.get(v.product_id)
    rows.push({
      id: `var-bc-${v.id}`,
      company_id: v.company_id,
      product_variant_id: v.id,
      barcode: cleanBc,
      barcode_type: 'CODE128',
      pack_quantity: 1,
      is_primary: true,
      created_at: v.created_at,
      product_id: p?.id ?? v.product_id,
      product_code: p?.product_code || '-',
      product_name: p?.name || 'Unnamed Product',
      variant_name: v.variant_name || 'Default',
      sku: v.sku || '-',
      retail_price: Number(v.retail_price ?? 0),
    })
  }

  let finalRows = rows
  if (params.filterType === 'primary') {
    finalRows = finalRows.filter((row) => row.is_primary)
  } else if (params.filterType === 'secondary') {
    finalRows = finalRows.filter((row) => !row.is_primary)
  }

  if (params.search?.trim()) {
    const t = params.search.trim().toLowerCase()
    finalRows = finalRows.filter(
      (row) =>
        row.barcode.toLowerCase().includes(t) ||
        (row.product_code && row.product_code.toLowerCase().includes(t)) ||
        (row.product_name && row.product_name.toLowerCase().includes(t)) ||
        (row.sku && row.sku.toLowerCase().includes(t))
    )
  }

  const total = finalRows.length
  const start = (page - 1) * pageSize
  return {
    rows: finalRows.slice(start, start + pageSize),
    count: total,
  }
}

export async function listVariantsForBarcode(): Promise<VariantOption[]> {
  const supabase = db()
  const [variantsRes, productsRes] = await Promise.all([
    supabase
      .from('product_variants_secure')
      .select('id, product_id, sku, variant_name, barcode, retail_price, created_at')
      .order('created_at', { ascending: false })
      .limit(300),
    supabase
      .from('products')
      .select('id, product_code, name')
      .is('deleted_at', null)
      .limit(1000),
  ])

  throwOnError(variantsRes.error)
  throwOnError(productsRes.error)

  const productById = new Map<string, { id: string; product_code: string; name: string }>(
    ((productsRes.data ?? []) as Array<{ id: string; product_code: string; name: string }>).map((p) => [p.id, p])
  )

  return ((variantsRes.data ?? []) as Array<{
    id: string
    product_id: string
    sku: string
    variant_name: string
    barcode: string | null
    retail_price: number
  }>).map((row) => {
    const p = productById.get(row.product_id)
    return {
      variant_id: row.id,
      product_id: p?.id || row.product_id,
      product_code: p?.product_code || '-',
      product_name: p?.name || 'Unnamed Product',
      variant_name: row.variant_name || 'Default',
      sku: row.sku || '-',
      current_barcode: row.barcode || null,
      retail_price: Number(row.retail_price ?? 0),
    }
  })
}

export async function createProductBarcode(input: CreateBarcodePayload): Promise<ProductBarcodeRow> {
  const supabase = db()

  // Resolve company context
  const { data: userData } = await supabase.auth.getUser()
  const currentUserId = userData?.user?.id ?? null
  let companyId: string | null = null

  if (currentUserId) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('company_id')
      .eq('id', currentUserId)
      .maybeSingle()
    companyId = profile?.company_id ?? null
  }

  if (!companyId) {
    companyId = await currentCompanyId()
  }

  // If this is set as primary, unmark other barcodes for the same variant
  if (input.is_primary) {
    await supabase
      .from('product_barcodes')
      .update({ is_primary: false })
      .eq('product_variant_id', input.product_variant_id)
      .eq('company_id', companyId)
  }

  const insertPayload: Record<string, unknown> = {
    company_id: companyId,
    product_variant_id: input.product_variant_id,
    barcode: input.barcode.trim(),
    barcode_type: input.barcode_type || 'CODE128',
    pack_quantity: input.pack_quantity ?? 1,
    is_primary: input.is_primary ?? false,
    created_by: currentUserId || null,
  }

  let { data, error } = await supabase
    .from('product_barcodes')
    .insert(insertPayload)
    .select()
    .single()

  // Gracefully handle if created_by column hasn't been migrated yet in schema cache
  if (error && error.message?.includes('created_by')) {
    delete insertPayload.created_by
    const retry = await supabase
      .from('product_barcodes')
      .insert(insertPayload)
      .select()
      .single()
    data = retry.data
    error = retry.error
  }

  throwOnError(error)

  // Keep product_variants.barcode in sync if primary OR if variant currently has no barcode
  if (input.is_primary) {
    await supabase
      .from('product_variants')
      .update({ barcode: input.barcode.trim() })
      .eq('id', input.product_variant_id)
  } else {
    const { data: existingVariant } = await supabase
      .from('product_variants')
      .select('barcode')
      .eq('id', input.product_variant_id)
      .maybeSingle()
    if (!existingVariant?.barcode) {
      await supabase
        .from('product_variants')
        .update({ barcode: input.barcode.trim() })
        .eq('id', input.product_variant_id)
    }
  }

  return data as ProductBarcodeRow
}

export async function updateProductBarcode(input: UpdateBarcodePayload): Promise<ProductBarcodeRow> {
  const supabase = db()

  // Fetch current barcode row to know previous variant & barcode values
  const { data: current } = await supabase
    .from('product_barcodes')
    .select('product_variant_id, is_primary, barcode')
    .eq('id', input.id)
    .maybeSingle()

  const targetVariantId = input.product_variant_id || current?.product_variant_id
  const targetBarcode = input.barcode !== undefined ? input.barcode.trim() : current?.barcode
  const isPrimary = input.is_primary !== undefined ? input.is_primary : current?.is_primary

  // If the product variant was changed, remove barcode from old variant if it matched
  if (current && input.product_variant_id && current.product_variant_id !== input.product_variant_id) {
    await supabase
      .from('product_variants')
      .update({ barcode: null })
      .eq('id', current.product_variant_id)
      .eq('barcode', current.barcode)
  }

  // If marking primary, unmark others for the target variant
  if (isPrimary && targetVariantId) {
    await supabase
      .from('product_barcodes')
      .update({ is_primary: false })
      .eq('product_variant_id', targetVariantId)
  }

  const payload: Record<string, unknown> = {}
  if (input.product_variant_id !== undefined) payload.product_variant_id = input.product_variant_id
  if (input.barcode !== undefined) payload.barcode = input.barcode.trim()
  if (input.barcode_type !== undefined) payload.barcode_type = input.barcode_type
  if (input.pack_quantity !== undefined) payload.pack_quantity = input.pack_quantity
  if (input.is_primary !== undefined) payload.is_primary = input.is_primary

  payload.updated_at = new Date().toISOString()

  let { data, error } = await supabase
    .from('product_barcodes')
    .update(payload)
    .eq('id', input.id)
    .select()
    .single()

  if (error && error.message?.includes('updated_at')) {
    delete payload.updated_at
    const retry = await supabase
      .from('product_barcodes')
      .update(payload)
      .eq('id', input.id)
      .select()
      .single()
    data = retry.data
    error = retry.error
  }

  throwOnError(error)

  // Keep target variant's barcode in sync if primary OR if the variant was using the previous barcode value
  if (targetVariantId && targetBarcode) {
    if (isPrimary) {
      await supabase
        .from('product_variants')
        .update({ barcode: targetBarcode })
        .eq('id', targetVariantId)
    } else if (current?.barcode && current.barcode !== targetBarcode) {
      await supabase
        .from('product_variants')
        .update({ barcode: targetBarcode })
        .eq('id', targetVariantId)
        .eq('barcode', current.barcode)
    }
  }

  return data as ProductBarcodeRow
}

export async function deleteProductBarcode(id: string): Promise<void> {
  const supabase = db()
  const { error } = await supabase
    .from('product_barcodes')
    .delete()
    .eq('id', id)

  throwOnError(error)
}
