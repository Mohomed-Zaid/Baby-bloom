import { requireSupabase } from './client'
import { isBackendOffline } from '../lib/supabase'
import { currentCompanyId } from './masterData'
import { MOCK_PRODUCTS } from './mockData'
import { getStoredProductsList } from './products'

export interface BarcodeLabelTemplate {
  id?: string
  company_id?: string
  template_name: string
  paper_width_mm: number
  paper_height_mm: number
  columns: number
  show_barcode: boolean
  show_price: boolean
  show_mfg_date: boolean
  show_exp_date: boolean
  is_default: boolean
  created_at?: string
  updated_at?: string
}

export interface PosShortcutKey {
  id?: string
  company_id?: string
  branch_id?: string | null
  function_or_product_id: string
  key_combination: string
  target_type: 'product' | 'command'
  description?: string | null
  created_at?: string
  label?: string
}

export interface PriceCheckBranchStock {
  branch_id: string
  branch_name: string
  quantity_on_hand: number
  available_quantity: number
}

export interface PriceCheckResult {
  product_id: string
  variant_id: string
  product_name: string
  product_code: string
  variant_name?: string
  sku: string
  barcode: string | null
  size?: string | null
  colour?: string | null
  category_name?: string
  brand_name?: string
  unit_name?: string
  unit_symbol?: string
  retail_price: number
  wholesale_price: number
  special_price: number
  minimum_price: number
  purchase_price: number
  average_cost?: number
  discount_percentage?: number
  warranty_days?: number
  is_active: boolean
  current_stock: number
  available_stock?: number
  reorder_level: number
  minimum_stock: number
  branch_stocks?: PriceCheckBranchStock[]
}

// ── Default Barcode Templates ────────────────────────────────────────────────
const DEFAULT_TEMPLATES: BarcodeLabelTemplate[] = [
  {
    id: 'tmpl-1',
    template_name: 'Single Thermal 50mm x 25mm (Standard)',
    paper_width_mm: 50,
    paper_height_mm: 25,
    columns: 1,
    show_barcode: true,
    show_price: true,
    show_mfg_date: false,
    show_exp_date: false,
    is_default: true,
  },
  {
    id: 'tmpl-2',
    template_name: 'Single Thermal 38mm x 25mm (Compact Jewellery/Cosmetics)',
    paper_width_mm: 38,
    paper_height_mm: 25,
    columns: 1,
    show_barcode: true,
    show_price: true,
    show_mfg_date: false,
    show_exp_date: false,
    is_default: false,
  },
  {
    id: 'tmpl-3',
    template_name: 'A4 Sheet (3 x 8 = 24 Labels per page)',
    paper_width_mm: 70,
    paper_height_mm: 37,
    columns: 3,
    show_barcode: true,
    show_price: true,
    show_mfg_date: true,
    show_exp_date: true,
    is_default: false,
  },
]

// ── Default POS Shortcuts (Aligned with POS Terminal workflows) ──────────────
export const POS_SYSTEM_COMMANDS = [
  {
    id: 'CMD_PRODUCT_SEARCH',
    label: 'Product Search Catalog',
    defaultKey: 'F2',
    description: 'Open full product search and variant lookup dialog',
  },
  {
    id: 'CMD_CAMERA_SCANNER',
    label: 'Open Camera Barcode Scanner',
    defaultKey: 'F3',
    description: 'Toggle live webcam / device camera barcode scanner',
  },
  {
    id: 'CMD_CHECKOUT',
    label: 'Open Checkout / Process End',
    defaultKey: 'F4',
    description: 'Open payment settlement & bill finalization modal',
  },
  {
    id: 'CMD_FOCUS_SEARCH',
    label: 'Focus Product / Barcode Input',
    defaultKey: 'F6',
    description: 'Jump cursor directly into the POS item scanner box',
  },
  {
    id: 'CMD_NEW_BILL',
    label: 'New POS Bill / Clear Cart',
    defaultKey: 'F7',
    description: 'Clear active cart lines to start a fresh customer bill',
  },
  {
    id: 'CMD_HOLD_BILL',
    label: 'Hold Current Bill',
    defaultKey: 'F8',
    description: 'Park active transaction to serve the next customer',
  },
  {
    id: 'CMD_RECALL_HELD',
    label: 'Recall Held Bills',
    defaultKey: 'F9',
    description: 'Browse and resume previously parked bills into cart',
  },
  {
    id: 'CMD_QUICK_CASH',
    label: 'Quick Cash Checkout',
    defaultKey: 'F10',
    description: 'Open settlement pre-filled for immediate cash tender',
  },
  {
    id: 'CMD_QUICK_CARD',
    label: 'Quick Card Checkout',
    defaultKey: 'F11',
    description: 'Open settlement prepared for credit/debit card tender',
  },
  {
    id: 'CMD_PRICE_CHECK',
    label: 'Open Floor Price Checker',
    defaultKey: 'F12',
    description: 'Jump to Floor Price Checker & Rapid Scanner',
  },
] as const

export const DEFAULT_POS_SHORTCUTS: PosShortcutKey[] = POS_SYSTEM_COMMANDS.map((cmd, idx) => ({
  id: `sc-${idx + 1}`,
  key_combination: cmd.defaultKey,
  target_type: 'command',
  function_or_product_id: cmd.id,
  label: cmd.label,
  description: cmd.description,
}))

const SHORTCUTS_STORAGE_KEY = 'bb_pos_shortcuts_v1'
const SHORTCUTS_INIT_KEY = 'bb_pos_shortcuts_initialized_v1'

function loadStoredShortcuts(): PosShortcutKey[] {
  try {
    const initialized = localStorage.getItem(SHORTCUTS_INIT_KEY) === '1'
    const raw = localStorage.getItem(SHORTCUTS_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed as PosShortcutKey[]
    }
    if (!initialized) {
      localStorage.setItem(SHORTCUTS_STORAGE_KEY, JSON.stringify(DEFAULT_POS_SHORTCUTS))
      localStorage.setItem(SHORTCUTS_INIT_KEY, '1')
      return [...DEFAULT_POS_SHORTCUTS]
    }
    return []
  } catch {
    return [...DEFAULT_POS_SHORTCUTS]
  }
}

function saveStoredShortcuts(list: PosShortcutKey[]): void {
  try {
    localStorage.setItem(SHORTCUTS_STORAGE_KEY, JSON.stringify(list))
    localStorage.setItem(SHORTCUTS_INIT_KEY, '1')
  } catch {
    // ignore storage quota errors
  }
}

export function normalizeKeyCombo(raw: string): string {
  const tokens = raw
    .trim()
    .toUpperCase()
    .split('+')
    .map((t) => t.trim())
    .filter(Boolean)

  const mods: string[] = []
  let mainKey = ''
  for (const t of tokens) {
    if (t === 'CTRL' || t === 'CONTROL') {
      if (!mods.includes('CTRL')) mods.push('CTRL')
    } else if (t === 'ALT') {
      if (!mods.includes('ALT')) mods.push('ALT')
    } else if (t === 'SHIFT') {
      if (!mods.includes('SHIFT')) mods.push('SHIFT')
    } else {
      mainKey = t === ' ' ? 'SPACE' : t
    }
  }
  const modOrder = ['CTRL', 'ALT', 'SHIFT']
  mods.sort((a, b) => modOrder.indexOf(a) - modOrder.indexOf(b))
  return mainKey ? [...mods, mainKey].join('+') : mods.join('+')
}

export function formatKeyboardEventToCombo(e: KeyboardEvent): string | null {
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return null
  const parts: string[] = []
  if (e.ctrlKey) parts.push('CTRL')
  if (e.altKey) parts.push('ALT')
  if (e.shiftKey) parts.push('SHIFT')

  let keyName = e.key.toUpperCase()
  if (keyName === ' ') keyName = 'SPACE'
  parts.push(keyName)
  return normalizeKeyCombo(parts.join('+'))
}

export function eventMatchesShortcut(e: KeyboardEvent, keyCombination: string): boolean {
  const pressed = formatKeyboardEventToCombo(e)
  if (!pressed) return false
  return pressed === normalizeKeyCombo(keyCombination)
}

const getTable = (tableName: string) => requireSupabase().from(tableName as 'customers')

// ── Barcode Templates ────────────────────────────────────────────────────────

const TEMPLATES_STORAGE_KEY = 'bb_barcode_label_templates_v1'

function loadStoredTemplates(): BarcodeLabelTemplate[] {
  try {
    const raw = localStorage.getItem(TEMPLATES_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed as BarcodeLabelTemplate[]
    }
  } catch {
    // ignore storage errors
  }
  return []
}

function saveStoredTemplates(list: BarcodeLabelTemplate[]): void {
  try {
    localStorage.setItem(TEMPLATES_STORAGE_KEY, JSON.stringify(list))
  } catch {
    // ignore storage errors
  }
}

export async function fetchBarcodeTemplates(): Promise<BarcodeLabelTemplate[]> {
  const localCustom = loadStoredTemplates()
  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId().catch(() => '')
      if (isUuidValue(companyId)) {
        const { data, error } = await getTable('barcode_label_templates')
          .select('*')
          .eq('company_id', companyId)
          .order('is_default', { ascending: false })
          .order('template_name', { ascending: true })

        if (!error && data && data.length > 0) {
          return data as unknown as BarcodeLabelTemplate[]
        }
      }
    } catch {
      // fallback cleanly
    }
  }

  return localCustom.length > 0 ? localCustom : DEFAULT_TEMPLATES
}

export async function saveBarcodeTemplate(template: BarcodeLabelTemplate): Promise<BarcodeLabelTemplate> {
  const cleanedName = template.template_name.trim()
  if (!cleanedName) {
    throw new Error('Template name is required.')
  }

  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId().catch(() => '')
      if (isUuidValue(companyId)) {
        if (template.id && isUuidValue(template.id)) {
          const { data, error } = await getTable('barcode_label_templates')
            .update({
              template_name: cleanedName,
              paper_width_mm: template.paper_width_mm,
              paper_height_mm: template.paper_height_mm,
              columns: template.columns,
              show_barcode: template.show_barcode,
              show_price: template.show_price,
              show_mfg_date: template.show_mfg_date,
              show_exp_date: template.show_exp_date,
              is_default: template.is_default,
              updated_at: new Date().toISOString(),
            } as unknown as never)
            .eq('id', template.id)
            .eq('company_id', companyId)
            .select()
            .single()

          if (error) throw new Error(error.message)
          if (data) return data as unknown as BarcodeLabelTemplate
        } else {
          const { data, error } = await getTable('barcode_label_templates')
            .insert({
              company_id: companyId,
              template_name: cleanedName,
              paper_width_mm: template.paper_width_mm,
              paper_height_mm: template.paper_height_mm,
              columns: template.columns,
              show_barcode: template.show_barcode,
              show_price: template.show_price,
              show_mfg_date: template.show_mfg_date,
              show_exp_date: template.show_exp_date,
              is_default: template.is_default,
            } as unknown as never)
            .select()
            .single()

          if (error) throw new Error(error.message)
          if (data) return data as unknown as BarcodeLabelTemplate
        }
      }
    } catch (err) {
      if (err instanceof Error && /duplicate|unique/i.test(err.message)) {
        throw new Error(`A template named "${cleanedName}" already exists.`, { cause: err })
      }
      // fallback cleanly to localStorage
    }
  }

  const currentList = loadStoredTemplates()
  const existingIdx = currentList.findIndex(
    (t) =>
      (template.id && t.id === template.id) ||
      t.template_name.trim().toLowerCase() === cleanedName.toLowerCase()
  )
  const entry: BarcodeLabelTemplate = {
    ...template,
    id: template.id || `tmpl-${Date.now()}`,
    template_name: cleanedName,
    updated_at: new Date().toISOString(),
  }
  const nextList =
    existingIdx >= 0
      ? currentList.map((t, idx) => (idx === existingIdx ? entry : t))
      : [...currentList, entry]
  saveStoredTemplates(nextList)
  return entry
}

export async function deleteBarcodeTemplate(id: string): Promise<void> {
  if (!isBackendOffline() && isUuidValue(id)) {
    try {
      const companyId = await currentCompanyId().catch(() => '')
      if (isUuidValue(companyId)) {
        await getTable('barcode_label_templates')
          .delete()
          .eq('id', id)
          .eq('company_id', companyId)
      }
    } catch {
      // fallback
    }
  }
  const next = loadStoredTemplates().filter((t) => t.id !== id)
  saveStoredTemplates(next)
}

// ── POS Shortcut Keys ────────────────────────────────────────────────────────

const isUuidValue = (val?: string | null): boolean =>
  Boolean(val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val))

export async function fetchPosShortcuts(branchId?: string): Promise<PosShortcutKey[]> {
  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId().catch(() => '')
      if (isUuidValue(companyId)) {
        let query = getTable('pos_shortcut_keys').select('*').eq('company_id', companyId)
        if (branchId && isUuidValue(branchId)) {
          query = query.or(`branch_id.eq.${branchId},branch_id.is.null`)
        }
        const { data, error } = await query.order('key_combination', { ascending: true })
        if (!error && data) {
          const rows = data as unknown as PosShortcutKey[]
          if (rows.length > 0) {
            return rows
          }
        }
      }
    } catch {
      // fallback to localStorage store
    }
  }

  return loadStoredShortcuts().filter((s) => !branchId || !s.branch_id || s.branch_id === branchId)
}

export async function savePosShortcut(shortcut: PosShortcutKey): Promise<PosShortcutKey> {
  const normalizedKey = normalizeKeyCombo(shortcut.key_combination)
  if (!normalizedKey) {
    throw new Error('Please specify or capture a valid hotkey combination.')
  }
  if (!shortcut.function_or_product_id || !shortcut.function_or_product_id.trim()) {
    throw new Error('Please choose a target command or product before saving.')
  }

  const branchValue = shortcut.branch_id && shortcut.branch_id.trim() ? shortcut.branch_id : null

  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId().catch(() => '')
      if (isUuidValue(companyId)) {
        // Check duplicate (company_id, branch_id, key_combination)
        let dupQuery = getTable('pos_shortcut_keys')
          .select('id')
          .eq('company_id', companyId)
          .eq('key_combination', normalizedKey)
        dupQuery = branchValue ? dupQuery.eq('branch_id', branchValue) : dupQuery.is('branch_id', null)
        const { data: dupRows } = await dupQuery
        const existingConflict = Array.isArray(dupRows)
          ? (dupRows as Array<{ id: string }>).find((r) => r.id !== shortcut.id)
          : undefined
        if (existingConflict) {
          throw new Error(
            `Hotkey "${normalizedKey}" is already mapped for this branch scope.`
          )
        }

        if (shortcut.id && isUuidValue(shortcut.id)) {
          const { data, error } = await getTable('pos_shortcut_keys')
            .update({
              branch_id: branchValue,
              function_or_product_id: shortcut.function_or_product_id.trim(),
              key_combination: normalizedKey,
              target_type: shortcut.target_type,
              description: shortcut.description?.trim() || null,
            } as unknown as never)
            .eq('id', shortcut.id)
            .eq('company_id', companyId)
            .select()
            .single()

          if (error) throw new Error(error.message)
          if (data) return data as unknown as PosShortcutKey
        } else {
          const { data, error } = await getTable('pos_shortcut_keys')
            .insert({
              company_id: companyId,
              branch_id: branchValue,
              function_or_product_id: shortcut.function_or_product_id.trim(),
              key_combination: normalizedKey,
              target_type: shortcut.target_type,
              description: shortcut.description?.trim() || null,
            } as unknown as never)
            .select()
            .single()

          if (error) throw new Error(error.message)
          if (data) return data as unknown as PosShortcutKey
        }
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('already mapped')) {
        throw err
      }
      // Fall back cleanly if offline or network issue
    }
  }

  const currentList = loadStoredShortcuts()
  const localConflict = currentList.find(
    (s) =>
      s.id !== shortcut.id &&
      normalizeKeyCombo(s.key_combination) === normalizedKey &&
      (s.branch_id || null) === branchValue
  )
  if (localConflict) {
    throw new Error(`Hotkey "${normalizedKey}" is already mapped for this branch scope.`)
  }

  if (shortcut.id) {
    const updated = currentList.map((s) =>
      s.id === shortcut.id
        ? {
            ...s,
            ...shortcut,
            branch_id: branchValue,
            key_combination: normalizedKey,
          }
        : s
    )
    saveStoredShortcuts(updated)
    return { ...shortcut, branch_id: branchValue, key_combination: normalizedKey }
  }

  const newEntry: PosShortcutKey = {
    ...shortcut,
    id: `sc-${Date.now()}`,
    branch_id: branchValue,
    key_combination: normalizedKey,
    created_at: new Date().toISOString(),
  }
  saveStoredShortcuts([...currentList, newEntry])
  return newEntry
}

export async function deletePosShortcut(id: string): Promise<void> {
  if (!isBackendOffline() && isUuidValue(id)) {
    try {
      const companyId = await currentCompanyId().catch(() => '')
      if (isUuidValue(companyId)) {
        await getTable('pos_shortcut_keys').delete().eq('id', id).eq('company_id', companyId)
      }
    } catch {
      // fallback
    }
  }
  const next = loadStoredShortcuts().filter((s) => s.id !== id)
  saveStoredShortcuts(next)
}

export async function restoreDefaultPosShortcuts(): Promise<PosShortcutKey[]> {
  saveStoredShortcuts([...DEFAULT_POS_SHORTCUTS])
  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId().catch(() => '')
      if (isUuidValue(companyId)) {
        const { data: existing } = await getTable('pos_shortcut_keys')
          .select('key_combination, branch_id')
          .eq('company_id', companyId)
          .is('branch_id', null)
        const existingKeys = new Set(
          Array.isArray(existing)
            ? (existing as Array<{ key_combination: string }>).map((r) =>
                normalizeKeyCombo(r.key_combination)
              )
            : []
        )
        const toInsert = DEFAULT_POS_SHORTCUTS.filter(
          (sc) => !existingKeys.has(normalizeKeyCombo(sc.key_combination))
        ).map((sc) => ({
          company_id: companyId,
          branch_id: null,
          function_or_product_id: sc.function_or_product_id,
          key_combination: normalizeKeyCombo(sc.key_combination),
          target_type: sc.target_type,
          description: sc.description || sc.label || null,
        }))
        if (toInsert.length > 0) {
          await getTable('pos_shortcut_keys').insert(toInsert as unknown as never)
        }
      }
    } catch {
      // fall back cleanly to restored local defaults
    }
  }
  return fetchPosShortcuts()
}

// ── Price Check Lookup ───────────────────────────────────────────────────────

function scorePriceCheckMatch(item: PriceCheckResult, cleanedLower: string): number {
  const barcode = (item.barcode || '').trim().toLowerCase()
  const sku = (item.sku || '').trim().toLowerCase()
  const code = (item.product_code || '').trim().toLowerCase()
  const name = (item.product_name || '').trim().toLowerCase()
  if (barcode && barcode === cleanedLower) return 100
  if (sku === cleanedLower) return 95
  if (code === cleanedLower) return 90
  if (barcode.startsWith(cleanedLower)) return 80
  if (sku.startsWith(cleanedLower)) return 75
  if (name.startsWith(cleanedLower)) return 70
  return 50
}

export async function lookupPriceCheck(query: string, branchId?: string): Promise<PriceCheckResult[]> {
  const cleaned = query.trim()
  if (!cleaned) return []
  const cleanedLower = cleaned.toLowerCase()
  const safe = cleaned.replaceAll(',', ' ').replaceAll('%', '\\%')

  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId().catch(() => 'company-babybloom')
      const variantSelect = `
        id,
        sku,
        barcode,
        variant_name,
        size,
        colour,
        retail_price,
        wholesale_price,
        special_price,
        minimum_price,
        purchase_price,
        average_cost,
        default_discount_percentage,
        is_active,
        product:products (
          id,
          name,
          product_code,
          minimum_stock,
          reorder_level,
          default_warranty_days,
          category:categories (name),
          brand:brands (name),
          base_unit:units (name, symbol)
        )
      `

      const [directVarRes, prodMatchRes, barcodeAliasRes] = await Promise.all([
        getTable('product_variants')
          .select(variantSelect)
          .eq('company_id', companyId)
          .is('deleted_at', null)
          .or(`sku.ilike.%${safe}%,barcode.ilike.%${safe}%,variant_name.ilike.%${safe}%`)
          .limit(20),
        getTable('products')
          .select('id')
          .eq('company_id', companyId)
          .is('deleted_at', null)
          .or(`name.ilike.%${safe}%,product_code.ilike.%${safe}%`)
          .limit(15),
        getTable('product_barcodes')
          .select('product_variant_id, barcode')
          .eq('company_id', companyId)
          .ilike('barcode', `%${safe}%`)
          .limit(15),
      ])

      const matchedProductIds = (
        (prodMatchRes.data || []) as unknown as Array<{ id: string }>
      ).map((p) => p.id)

      const aliasVariantIds = (
        (barcodeAliasRes.data || []) as unknown as Array<{ product_variant_id: string; barcode: string }>
      )
      const aliasBarcodeByVariantId = new Map(
        aliasVariantIds.map((a) => [a.product_variant_id, a.barcode])
      )

      const extraQueries: Array<Promise<{ data: unknown }>> = []
      if (matchedProductIds.length > 0) {
        extraQueries.push(
          getTable('product_variants')
            .select(variantSelect)
            .eq('company_id', companyId)
            .is('deleted_at', null)
            .in('product_id', matchedProductIds)
            .limit(25) as unknown as Promise<{ data: unknown }>
        )
      }
      if (aliasVariantIds.length > 0) {
        extraQueries.push(
          getTable('product_variants')
            .select(variantSelect)
            .eq('company_id', companyId)
            .is('deleted_at', null)
            .in(
              'id',
              aliasVariantIds.map((a) => a.product_variant_id)
            )
            .limit(20) as unknown as Promise<{ data: unknown }>
        )
      }

      const extraResults = await Promise.all(extraQueries)

      interface RawVariantRow {
        id: string
        sku: string
        barcode: string | null
        variant_name?: string | null
        size?: string | null
        colour?: string | null
        retail_price: number
        wholesale_price: number
        special_price: number
        minimum_price: number
        purchase_price: number
        average_cost?: number
        default_discount_percentage?: number
        is_active: boolean
        product: {
          id: string
          name: string
          product_code: string
          minimum_stock: number
          reorder_level: number
          default_warranty_days: number
          category?: { name: string } | null
          brand?: { name: string } | null
          base_unit?: { name?: string; symbol?: string } | null
        } | null
      }

      const dedupedVariants = new Map<string, RawVariantRow>()
      const addVariants = (rows: unknown) => {
        if (!Array.isArray(rows)) return
        for (const r of rows as RawVariantRow[]) {
          if (r && r.id && !dedupedVariants.has(r.id)) {
            dedupedVariants.set(r.id, r)
          }
        }
      }

      if (!directVarRes.error) addVariants(directVarRes.data)
      for (const res of extraResults) addVariants(res.data)

      if (dedupedVariants.size > 0) {
        const variantIds = Array.from(dedupedVariants.keys())
        const [{ data: stockRows }, { data: variantBarcodeRows }] = await Promise.all([
          getTable('current_stock')
            .select('product_variant_id, branch_id, branch_name, quantity_on_hand, available_quantity')
            .eq('company_id', companyId)
            .in('product_variant_id', variantIds),
          getTable('product_barcodes')
            .select('product_variant_id, barcode, is_primary, created_at')
            .eq('company_id', companyId)
            .in('product_variant_id', variantIds)
            .order('is_primary', { ascending: false })
            .order('created_at', { ascending: false }),
        ])

        const canonicalBarcodeByVariant = new Map<string, string>()
        if (Array.isArray(variantBarcodeRows)) {
          for (const br of variantBarcodeRows as Array<{
            product_variant_id: string
            barcode?: string | null
          }>) {
            if (br.product_variant_id && br.barcode && !canonicalBarcodeByVariant.has(br.product_variant_id)) {
              canonicalBarcodeByVariant.set(br.product_variant_id, br.barcode)
            }
          }
        }

        const stockByVariant = new Map<string, PriceCheckBranchStock[]>()
        if (Array.isArray(stockRows)) {
          for (const sr of stockRows as Array<{
            product_variant_id: string
            branch_id: string
            branch_name?: string | null
            quantity_on_hand?: number | null
            available_quantity?: number | null
          }>) {
            const list = stockByVariant.get(sr.product_variant_id) || []
            const bId = sr.branch_id || ''
            const existing = list.find((b) => b.branch_id === bId)
            const qoh = Number(sr.quantity_on_hand || 0)
            const avail = Number(sr.available_quantity || 0)
            if (existing) {
              existing.quantity_on_hand += qoh
              existing.available_quantity += avail
            } else {
              list.push({
                branch_id: bId,
                branch_name: sr.branch_name || 'Branch',
                quantity_on_hand: qoh,
                available_quantity: avail,
              })
            }
            stockByVariant.set(sr.product_variant_id, list)
          }
        }

        const results: PriceCheckResult[] = Array.from(dedupedVariants.values()).map((v) => {
          const branchList = stockByVariant.get(v.id) || []
          const scopedBranches =
            branchId && branchId !== 'all'
              ? branchList.filter((b) => b.branch_id === branchId)
              : branchList

          const totalQoh = scopedBranches.reduce((s, b) => s + b.quantity_on_hand, 0)
          const totalAvail = scopedBranches.reduce((s, b) => s + b.available_quantity, 0)

          return {
            product_id: v.product?.id || '',
            variant_id: v.id,
            product_name: v.product?.name || 'Item',
            product_code: v.product?.product_code || 'CODE',
            variant_name: v.variant_name || undefined,
            sku: v.sku,
            barcode:
              aliasBarcodeByVariantId.get(v.id) ||
              canonicalBarcodeByVariant.get(v.id) ||
              v.barcode ||
              null,
            size: v.size ?? null,
            colour: v.colour ?? null,
            category_name: v.product?.category?.name || 'General',
            brand_name: v.product?.brand?.name || 'Baby Bloom',
            unit_name: v.product?.base_unit?.name || 'Unit',
            unit_symbol: v.product?.base_unit?.symbol || 'pcs',
            retail_price: Number(v.retail_price || 0),
            wholesale_price: Number(v.wholesale_price || 0),
            special_price: Number(v.special_price || 0),
            minimum_price: Number(v.minimum_price || 0),
            purchase_price: Number(v.purchase_price || 0),
            average_cost: Number(v.average_cost || v.purchase_price || 0),
            discount_percentage: Number(v.default_discount_percentage || 0),
            warranty_days: v.product?.default_warranty_days,
            is_active: v.is_active,
            current_stock: totalQoh,
            available_stock: totalAvail,
            reorder_level: Number(v.product?.reorder_level || 0),
            minimum_stock: Number(v.product?.minimum_stock || 0),
            branch_stocks: branchList,
          }
        })

        return results.sort(
          (a, b) => scorePriceCheckMatch(b, cleanedLower) - scorePriceCheckMatch(a, cleanedLower)
        )
      }
    } catch {
      // Fall back to local catalog + mock variants
    }
  }

  // Fallback to locally stored products + MOCK_PRODUCTS variants
  const localItems: PriceCheckResult[] = []
  const seenVariantIds = new Set<string>()

  for (const sp of getStoredProductsList()) {
    for (const v of sp.variants || []) {
      const attrVariantName =
        typeof v.attributes?.variant_name === 'string' ? v.attributes.variant_name : undefined
      const attrSize = typeof v.attributes?.size === 'string' ? v.attributes.size : null
      const hay = [
        sp.name,
        sp.product_code,
        attrVariantName || '',
        v.sku,
        v.barcode || '',
      ]
        .join(' ')
        .toLowerCase()
      if (!hay.includes(cleanedLower)) continue
      if (seenVariantIds.has(v.id)) continue
      seenVariantIds.add(v.id)
      localItems.push({
        product_id: sp.id,
        variant_id: v.id,
        product_name: sp.name,
        product_code: sp.product_code,
        variant_name: attrVariantName,
        sku: v.sku,
        barcode: v.barcode ?? null,
        size: attrSize,
        colour: v.colour ?? null,
        category_name: sp.category?.name || 'General',
        brand_name: 'Baby Bloom',
        retail_price: Number(v.retail_price || 0),
        wholesale_price: Number(v.wholesale_price || 0),
        special_price: Number(v.special_price || 0),
        minimum_price: Number(v.minimum_price || 0),
        purchase_price: Number(v.purchase_price || 0),
        average_cost: Number(v.average_cost || v.purchase_price || 0),
        discount_percentage: Number(v.default_discount_percentage || 0),
        warranty_days: undefined,
        is_active: v.is_active !== false,
        current_stock: 0,
        available_stock: 0,
        reorder_level: Number(sp.reorder_level || 0),
        minimum_stock: Number(sp.minimum_stock || 0),
      })
    }
  }

  for (const p of MOCK_PRODUCTS) {
    if (seenVariantIds.has(p.id)) continue
    const matches =
      p.product_name.toLowerCase().includes(cleanedLower) ||
      p.variant_name.toLowerCase().includes(cleanedLower) ||
      p.sku.toLowerCase().includes(cleanedLower) ||
      (p.barcode && p.barcode.toLowerCase().includes(cleanedLower))
    if (!matches) continue

    const retail = p.retail_price || 3500
    const wholesale = Math.round(retail * 0.88)
    const special = Math.round(retail * 0.95)
    const minimum = Math.round(retail * 0.82)
    const purchase = p.cost_price || Math.round(retail * 0.65)

    localItems.push({
      product_id: p.product_id,
      variant_id: p.id,
      product_name: p.product_name,
      product_code: p.sku.split('-')[0] || 'BB-ITEM',
      variant_name: p.variant_name,
      sku: p.sku,
      barcode: p.barcode,
      category_name: p.category_name,
      brand_name: p.brand_name,
      retail_price: retail,
      wholesale_price: wholesale,
      special_price: special,
      minimum_price: minimum,
      purchase_price: purchase,
      average_cost: purchase,
      warranty_days: 180,
      is_active: true,
      current_stock: p.available_quantity || 45,
      available_stock: p.available_quantity || 45,
      reorder_level: 10,
      minimum_stock: 5,
    })
  }

  return localItems.sort(
    (a, b) => scorePriceCheckMatch(b, cleanedLower) - scorePriceCheckMatch(a, cleanedLower)
  )
}

// ── Backup & Restore Service ─────────────────────────────────────────────────

export type BackupScopeType = 'full' | 'master_data' | 'transactions' | 'settings'

export interface BackupSnapshot {
  id: string
  filename: string
  created_at: string
  type: BackupScopeType
  size_bytes: number
  record_count: number
  status: 'completed' | 'in_progress' | 'failed'
  checksum: string
  created_by: string
  notes?: string
  table_counts?: Record<string, number>
  backend_online?: boolean
}

export interface BackupArchivePayload {
  app: string
  schema_version: string
  company_id: string
  backup_id: string
  type: BackupScopeType
  created_at: string
  created_by: string
  notes?: string
  checksum: string
  table_counts: Record<string, number>
  tables: Record<string, Array<Record<string, unknown>>>
  local_storage: Record<string, string>
}

export interface InspectedBackupResult {
  valid: boolean
  checksumVerified: boolean
  expectedChecksum: string
  computedChecksum: string
  payload: BackupArchivePayload | null
  totalRecords: number
  tableSummaries: Array<{ table: string; count: number; restorable: boolean }>
  localStorageKeyCount: number
  errors: string[]
}

export interface RestoreExecutionResult {
  restoredLocalKeys: number
  restoredDbTables: string[]
  skippedTables: Array<{ table: string; reason: string }>
  restoredDbRows: number
}

const BACKUP_CATALOG_KEY = 'bb_backup_snapshots_catalog_v1'
const BACKUP_IDB_NAME = 'bb_backup_archives_db'
const BACKUP_IDB_STORE = 'archives'

const MASTER_DATA_TABLES = [
  'branches',
  'warehouses',
  'stock_locations',
  'categories',
  'brands',
  'units',
  'products',
  'product_variants',
  'product_barcodes',
  'customers',
  'vendors',
  'bank_accounts',
  'chart_of_accounts',
] as const

const TRANSACTION_ARCHIVE_TABLES = [
  'sales_invoices',
  'sales_returns',
  'customer_refunds',
  'purchases',
  'purchase_returns',
  'inventory_documents',
  'stock_movements',
  'journal_entries',
  'journal_entry_lines',
  'income_and_expense_entries',
  'petty_cash_vouchers',
  'cheques',
  'debit_credit_notes',
] as const

const SETTINGS_TABLES = [
  'business_settings',
  'barcode_label_templates',
  'pos_shortcut_keys',
] as const

const RESTORABLE_DB_TABLES = new Set<string>([
  'categories',
  'brands',
  'units',
  'customers',
  'vendors',
  'barcode_label_templates',
  'pos_shortcut_keys',
])

const inMemoryArchiveStore = new Map<string, BackupArchivePayload>()

function loadBackupCatalog(): BackupSnapshot[] {
  try {
    const raw = localStorage.getItem(BACKUP_CATALOG_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed as BackupSnapshot[]
    }
  } catch {
    // ignore storage failures
  }
  return []
}

function saveBackupCatalog(list: BackupSnapshot[]): void {
  try {
    localStorage.setItem(BACKUP_CATALOG_KEY, JSON.stringify(list))
  } catch {
    // ignore quota errors
  }
}

async function openArchiveDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return null
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(BACKUP_IDB_NAME, 1)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(BACKUP_IDB_STORE)) {
          db.createObjectStore(BACKUP_IDB_STORE)
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

async function storeArchivePayload(id: string, payload: BackupArchivePayload): Promise<void> {
  inMemoryArchiveStore.set(id, payload)
  const db = await openArchiveDb()
  if (!db) return
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(BACKUP_IDB_STORE, 'readwrite')
      tx.objectStore(BACKUP_IDB_STORE).put(payload, id)
      tx.oncomplete = () => {
        db.close()
        resolve()
      }
      tx.onerror = () => {
        db.close()
        resolve()
      }
    } catch {
      resolve()
    }
  })
}

export async function getArchivePayload(id: string): Promise<BackupArchivePayload | null> {
  const mem = inMemoryArchiveStore.get(id)
  if (mem) return mem
  const db = await openArchiveDb()
  if (!db) return null
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(BACKUP_IDB_STORE, 'readonly')
      const req = tx.objectStore(BACKUP_IDB_STORE).get(id)
      req.onsuccess = () => {
        const result = (req.result as BackupArchivePayload | undefined) ?? null
        if (result) inMemoryArchiveStore.set(id, result)
        db.close()
        resolve(result)
      }
      req.onerror = () => {
        db.close()
        resolve(null)
      }
    } catch {
      resolve(null)
    }
  })
}

async function removeArchivePayload(id: string): Promise<void> {
  inMemoryArchiveStore.delete(id)
  const db = await openArchiveDb()
  if (!db) return
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(BACKUP_IDB_STORE, 'readwrite')
      tx.objectStore(BACKUP_IDB_STORE).delete(id)
      tx.oncomplete = () => {
        db.close()
        resolve()
      }
      tx.onerror = () => {
        db.close()
        resolve()
      }
    } catch {
      resolve()
    }
  })
}

export async function computeSha256Checksum(text: string): Promise<string> {
  try {
    if (globalThis.crypto?.subtle) {
      const bytes = new TextEncoder().encode(text)
      const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
      const hex = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
      return `sha256-${hex}`
    }
  } catch {
    // fallback below
  }
  let h1 = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h1 ^= text.charCodeAt(i)
    h1 = Math.imul(h1, 0x01000193)
  }
  return `fnv1a-${(h1 >>> 0).toString(16).padStart(8, '0')}`
}

function collectSafeLocalStorage(): Record<string, string> {
  const collected: Record<string, string> = {}
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (!key) continue
      // Only include Baby Bloom domain stores; exclude auth tokens and the backup catalog itself
      if (!key.startsWith('bb_')) continue
      if (key === BACKUP_CATALOG_KEY || key.includes('auth') || key.includes('token')) continue
      const val = localStorage.getItem(key)
      if (val !== null) collected[key] = val
    }
  } catch {
    // ignore
  }
  return collected
}

function resolveTablesForScope(type: BackupScopeType): string[] {
  if (type === 'master_data') return [...MASTER_DATA_TABLES]
  if (type === 'transactions') return [...TRANSACTION_ARCHIVE_TABLES]
  if (type === 'settings') return [...SETTINGS_TABLES]
  return [...MASTER_DATA_TABLES, ...SETTINGS_TABLES, ...TRANSACTION_ARCHIVE_TABLES]
}

export async function listBackupSnapshots(): Promise<BackupSnapshot[]> {
  return loadBackupCatalog().sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  )
}

export async function createBackupSnapshot(
  type: BackupScopeType,
  notes = '',
  createdBy = 'System Administrator'
): Promise<BackupSnapshot> {
  const createdAt = new Date().toISOString()
  const dateStr = createdAt.replace(/[-:T.]/g, '').slice(0, 14)
  const backupId = `bkp-${Date.now()}`
  const filename = `babybloom_${type}_${dateStr}.json`
  const online = !isBackendOffline()
  const companyId = await currentCompanyId().catch(() => 'company-babybloom')

  const tableList = resolveTablesForScope(type)
  const tables: Record<string, Array<Record<string, unknown>>> = {}
  const tableCounts: Record<string, number> = {}

  if (online && isUuidValue(companyId)) {
    await Promise.all(
      tableList.map(async (tableName) => {
        try {
          const { data, error } = await getTable(tableName)
            .select('*')
            .eq('company_id', companyId)
            .limit(5000)
          if (!error && Array.isArray(data)) {
            const rows = data as Array<Record<string, unknown>>
            tables[tableName] = rows
            tableCounts[tableName] = rows.length
          } else {
            tables[tableName] = []
            tableCounts[tableName] = 0
          }
        } catch {
          tables[tableName] = []
          tableCounts[tableName] = 0
        }
      })
    )
  }

  const localSnapshot = type === 'transactions' ? {} : collectSafeLocalStorage()
  const bodyForDigest = JSON.stringify({ tables, local_storage: localSnapshot })
  const checksum = await computeSha256Checksum(bodyForDigest)

  const dbRecordCount = Object.values(tableCounts).reduce((sum, n) => sum + n, 0)
  const localKeyCount = Object.keys(localSnapshot).length
  const totalRecords = dbRecordCount + localKeyCount

  const archivePayload: BackupArchivePayload = {
    app: 'Baby Bloom Business Suite',
    schema_version: '2026.1',
    company_id: companyId,
    backup_id: backupId,
    type,
    created_at: createdAt,
    created_by: createdBy,
    notes: notes.trim() || undefined,
    checksum,
    table_counts: tableCounts,
    tables,
    local_storage: localSnapshot,
  }

  const serialized = JSON.stringify(archivePayload, null, 2)
  const sizeBytes = new Blob([serialized]).size

  await storeArchivePayload(backupId, archivePayload)

  const snapshot: BackupSnapshot = {
    id: backupId,
    filename,
    created_at: createdAt,
    type,
    size_bytes: sizeBytes,
    record_count: totalRecords,
    status: 'completed',
    checksum,
    created_by: createdBy,
    notes: notes.trim() || `Manual ${type.replace('_', ' ')} archive`,
    table_counts: tableCounts,
    backend_online: online,
  }

  const nextCatalog = [snapshot, ...loadBackupCatalog()]
  saveBackupCatalog(nextCatalog)
  return snapshot
}

export async function downloadBackupFile(snapshot: BackupSnapshot): Promise<boolean> {
  const payload = await getArchivePayload(snapshot.id)
  if (!payload) return false

  const jsonStr = JSON.stringify(payload, null, 2)
  const blob = new Blob([jsonStr], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = snapshot.filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
  return true
}

export async function inspectBackupArchive(rawJsonOrPayload: string | BackupArchivePayload): Promise<InspectedBackupResult> {
  const errors: string[] = []
  let parsed: BackupArchivePayload | null

  try {
    parsed =
      typeof rawJsonOrPayload === 'string'
        ? (JSON.parse(rawJsonOrPayload) as BackupArchivePayload)
        : rawJsonOrPayload
  } catch {
    return {
      valid: false,
      checksumVerified: false,
      expectedChecksum: '',
      computedChecksum: '',
      payload: null,
      totalRecords: 0,
      tableSummaries: [],
      localStorageKeyCount: 0,
      errors: ['File is not valid JSON.'],
    }
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    !parsed.app ||
    typeof parsed.tables !== 'object' ||
    typeof parsed.local_storage !== 'object'
  ) {
    return {
      valid: false,
      checksumVerified: false,
      expectedChecksum: '',
      computedChecksum: '',
      payload: null,
      totalRecords: 0,
      tableSummaries: [],
      localStorageKeyCount: 0,
      errors: ['Missing Baby Bloom backup envelope fields (app, tables, local_storage).'],
    }
  }

  const canonical = JSON.stringify({
    tables: parsed.tables || {},
    local_storage: parsed.local_storage || {},
  })
  const computedChecksum = await computeSha256Checksum(canonical)
  const expectedChecksum = parsed.checksum || ''
  const checksumVerified = Boolean(expectedChecksum) && expectedChecksum === computedChecksum

  if (!checksumVerified) {
    errors.push('Checksum mismatch: archive contents do not match stored SHA-256 digest.')
  }

  const tableSummaries = Object.entries(parsed.tables || {}).map(([table, rows]) => ({
    table,
    count: Array.isArray(rows) ? rows.length : 0,
    restorable: RESTORABLE_DB_TABLES.has(table),
  }))

  const dbTotal = tableSummaries.reduce((sum, t) => sum + t.count, 0)
  const localKeyCount = Object.keys(parsed.local_storage || {}).length

  return {
    valid: true,
    checksumVerified,
    expectedChecksum,
    computedChecksum,
    payload: parsed,
    totalRecords: dbTotal + localKeyCount,
    tableSummaries,
    localStorageKeyCount: localKeyCount,
    errors,
  }
}

export async function executeBackupRestore(
  payload: BackupArchivePayload,
  options: { restoreLocalSettings: boolean; restoreDatabaseTables: boolean } = {
    restoreLocalSettings: true,
    restoreDatabaseTables: true,
  }
): Promise<RestoreExecutionResult> {
  let restoredLocalKeys = 0
  const restoredDbTables: string[] = []
  const skippedTables: Array<{ table: string; reason: string }> = []
  let restoredDbRows = 0

  if (options.restoreLocalSettings && payload.local_storage) {
    for (const [key, val] of Object.entries(payload.local_storage)) {
      if (!key.startsWith('bb_')) continue
      if (key === BACKUP_CATALOG_KEY || key.includes('auth') || key.includes('token')) continue
      try {
        localStorage.setItem(key, String(val))
        restoredLocalKeys++
      } catch {
        // ignore quota errors per key
      }
    }
  }

  const online = !isBackendOffline()
  const companyId = await currentCompanyId().catch(() => '')

  for (const [tableName, rows] of Object.entries(payload.tables || {})) {
    if (!Array.isArray(rows) || rows.length === 0) continue

    if (!RESTORABLE_DB_TABLES.has(tableName)) {
      skippedTables.push({
        table: tableName,
        reason: 'Protected transactional / append-only ledger table (archived read-only)',
      })
      continue
    }

    if (!options.restoreDatabaseTables || !online || !isUuidValue(companyId)) {
      skippedTables.push({
        table: tableName,
        reason: options.restoreDatabaseTables
          ? 'Supabase connection unavailable in offline mode'
          : 'Database table restore unchecked',
      })
      continue
    }

    try {
      const normalizedRows = rows.map((r) => ({ ...r, company_id: companyId }))
      const client = requireSupabase()
      const upsertTarget = client.from(tableName as 'customers') as unknown as {
        upsert: (
          vals: unknown,
          opts?: { onConflict?: string }
        ) => Promise<{ error: { message: string } | null }>
      }
      const { error } = await upsertTarget.upsert(normalizedRows, { onConflict: 'id' })
      if (error) {
        skippedTables.push({ table: tableName, reason: error.message })
      } else {
        restoredDbTables.push(tableName)
        restoredDbRows += normalizedRows.length
      }
    } catch (err) {
      skippedTables.push({
        table: tableName,
        reason: err instanceof Error ? err.message : 'Upsert failed',
      })
    }
  }

  return {
    restoredLocalKeys,
    restoredDbTables,
    skippedTables,
    restoredDbRows,
  }
}

export async function deleteBackupSnapshot(id: string): Promise<void> {
  const next = loadBackupCatalog().filter((b) => b.id !== id)
  saveBackupCatalog(next)
  await removeArchivePayload(id)
}

// ── System Settings Service ──────────────────────────────────────────────────

export interface SystemSettings {
  // Company & Store Profile
  company_name: string
  store_tagline: string
  registration_number: string
  vat_tin_number: string
  currency_symbol: string
  currency_code: string
  country: string
  timezone: string
  contact_phone: string
  contact_email: string
  address_line1: string
  city: string

  // POS & Billing Preferences
  default_tax_rate: number
  enable_negative_stock_sale: boolean
  require_customer_phone_pos: boolean
  pos_bill_rounding: 'none' | 'nearest_0.50' | 'nearest_1.00'
  auto_print_receipt_on_settle: boolean
  print_dual_copy_for_card: boolean
  enable_pos_audio_beeps: boolean
  cash_drawer_auto_kick: boolean

  // Inventory & Barcodes
  auto_generate_sku: boolean
  barcode_prefix: string
  default_reorder_level_alert: number
  enforce_batch_expiry_pos: boolean
  default_barcode_standard: 'CODE128' | 'EAN13'

  // Hardware & Printers
  receipt_printer_type: 'thermal_58mm' | 'thermal_80mm' | 'laser_a4'
  receipt_header_text: string
  receipt_footer_text: string
  customer_display_welcome: string

  // Security & Audit
  session_idle_timeout_mins: number
  enforce_password_expiry_days: number
  max_failed_login_attempts: number
  audit_trail_retention_days: number
}

const DEFAULT_SYSTEM_SETTINGS: SystemSettings = {
  company_name: 'Baby Bloom (Pvt) Ltd',
  store_tagline: 'Premium Baby, Toddler & Maternity Essentials',
  registration_number: 'PV-00289182',
  vat_tin_number: '104928172-7000',
  currency_symbol: 'Rs.',
  currency_code: 'LKR',
  country: 'Sri Lanka',
  timezone: 'Asia/Colombo',
  contact_phone: '+94 11 259 8800',
  contact_email: 'care@babybloom.lk',
  address_line1: 'No. 142 Galle Road, Bambalapitiya',
  city: 'Colombo 04',

  default_tax_rate: 0,
  enable_negative_stock_sale: false,
  require_customer_phone_pos: false,
  pos_bill_rounding: 'nearest_1.00',
  auto_print_receipt_on_settle: true,
  print_dual_copy_for_card: true,
  enable_pos_audio_beeps: true,
  cash_drawer_auto_kick: true,

  auto_generate_sku: true,
  barcode_prefix: 'BB-',
  default_reorder_level_alert: 10,
  enforce_batch_expiry_pos: true,
  default_barcode_standard: 'CODE128',

  receipt_printer_type: 'thermal_80mm',
  receipt_header_text: 'BABY BLOOM RETAIL STORE\nThank you for choosing the best for your baby!',
  receipt_footer_text:
    'Exchange within 7 days with original receipt and tags intact.\nHygiene products, breast pumps and diapers are non-returnable.',
  customer_display_welcome: 'WELCOME TO BABY BLOOM',

  session_idle_timeout_mins: 30,
  enforce_password_expiry_days: 90,
  max_failed_login_attempts: 5,
  audit_trail_retention_days: 365,
}

const SETTINGS_STORAGE_KEY = 'baby_bloom_system_settings_v1'

function loadLocalSystemSettings(): SystemSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY)
    if (raw) {
      return { ...DEFAULT_SYSTEM_SETTINGS, ...(JSON.parse(raw) as Partial<SystemSettings>) }
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_SYSTEM_SETTINGS }
}

function saveLocalSystemSettings(settings: SystemSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // ignore quota errors
  }
}

export async function getSystemSettings(): Promise<SystemSettings> {
  const localSettings = loadLocalSystemSettings()
  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId().catch(() => '')
      if (isUuidValue(companyId)) {
        const [compRes, bsRes] = await Promise.all([
          getTable('companies')
            .select(
              'name, registration_number, tax_number, email, phone, address_line_1, city, country, currency_code, timezone'
            )
            .eq('id', companyId)
            .single() as unknown as Promise<{
            data: Record<string, string | null | undefined> | null
            error: unknown
          }>,
          getTable('business_settings')
            .select('setting_key, setting_value')
            .eq('company_id', companyId)
            .in('setting_key', ['system_preferences', 'inventory_policy']) as unknown as Promise<{
            data: Array<{ setting_key: string; setting_value: Record<string, unknown> }> | null
            error: unknown
          }>,
        ])

        const merged: SystemSettings = { ...localSettings }

        if (!compRes.error && compRes.data) {
          const c = compRes.data
          if (c.name) merged.company_name = c.name
          if (c.registration_number) merged.registration_number = c.registration_number
          if (c.tax_number) merged.vat_tin_number = c.tax_number
          if (c.email) merged.contact_email = c.email
          if (c.phone) merged.contact_phone = c.phone
          if (c.address_line_1) merged.address_line1 = c.address_line_1
          if (c.city) merged.city = c.city
          if (c.country) merged.country = c.country
          if (c.currency_code) merged.currency_code = c.currency_code
          if (c.timezone) merged.timezone = c.timezone
        }

        if (!bsRes.error && Array.isArray(bsRes.data)) {
          for (const row of bsRes.data as Array<{
            setting_key: string
            setting_value: Record<string, unknown>
          }>) {
            if (row.setting_key === 'system_preferences' && row.setting_value) {
              Object.assign(merged, row.setting_value)
            }
            if (
              row.setting_key === 'inventory_policy' &&
              row.setting_value &&
              typeof row.setting_value.allow_negative_stock === 'boolean'
            ) {
              merged.enable_negative_stock_sale = row.setting_value.allow_negative_stock
            }
          }
        }

        saveLocalSystemSettings(merged)
        return merged
      }
    } catch {
      // fall back cleanly to localStorage
    }
  }

  return localSettings
}

export async function saveSystemSettings(settings: Partial<SystemSettings>): Promise<SystemSettings> {
  const current = loadLocalSystemSettings()
  const updated: SystemSettings = { ...current, ...settings }
  saveLocalSystemSettings(updated)

  if (!isBackendOffline()) {
    try {
      const companyId = await currentCompanyId().catch(() => '')
      if (isUuidValue(companyId)) {
        const client = requireSupabase()
        const bsTable = client.from('business_settings') as unknown as {
          upsert: (
            vals: unknown,
            opts?: { onConflict?: string }
          ) => Promise<{ error: { message: string } | null }>
        }
        await bsTable.upsert(
          [
            {
              company_id: companyId,
              setting_key: 'system_preferences',
              setting_value: updated,
              updated_at: new Date().toISOString(),
            },
            {
              company_id: companyId,
              setting_key: 'inventory_policy',
              setting_value: { allow_negative_stock: updated.enable_negative_stock_sale },
              updated_at: new Date().toISOString(),
            },
          ],
          { onConflict: 'company_id,setting_key' }
        )

        const normalizedCurrency = (updated.currency_code || 'LKR')
          .trim()
          .toUpperCase()
          .slice(0, 3)
        await getTable('companies')
          .update({
            name: updated.company_name.trim() || DEFAULT_SYSTEM_SETTINGS.company_name,
            registration_number: updated.registration_number.trim() || null,
            tax_number: updated.vat_tin_number.trim() || null,
            email: updated.contact_email.trim() || null,
            phone: updated.contact_phone.trim() || null,
            address_line_1: updated.address_line1.trim() || null,
            city: updated.city.trim() || null,
            country: updated.country.trim() || 'Sri Lanka',
            currency_code: /^[A-Z]{3}$/.test(normalizedCurrency) ? normalizedCurrency : 'LKR',
            timezone: updated.timezone || 'Asia/Colombo',
            updated_at: new Date().toISOString(),
          } as unknown as never)
          .eq('id', companyId)
      }
    } catch {
      // local cache already updated safely
    }
  }

  return updated
}

export async function resetSystemSettings(): Promise<SystemSettings> {
  try {
    localStorage.removeItem(SETTINGS_STORAGE_KEY)
  } catch {
    // ignore
  }
  return saveSystemSettings(DEFAULT_SYSTEM_SETTINGS)
}
