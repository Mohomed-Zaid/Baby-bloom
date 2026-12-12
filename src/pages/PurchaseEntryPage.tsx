import { FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import {
  AlertCircle,
  Barcode,
  Bookmark,
  Boxes,
  CheckCircle2,
  History,
  Layers,
  Loader2,
  PackageCheck,
  PackagePlus,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  ShoppingBag,
  Sparkles,
  Trash2,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react'
import { useAuthStore } from '../stores/authStore'
import { permissions } from '../config/permissions'
import { createAndPostPurchase, createPurchaseDraft, listPurchaseProducts } from '../services/purchasing'
import { listLookup, createMasterRecord } from '../services/masterData'
import { MOCK_VENDORS } from '../services/mockData'
import type { PurchaseProduct } from '../types/purchasing'

const formatCurrency = (n: number | null | undefined) =>
  `Rs. ${Number(n ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

interface LineDraft {
  product_variant_id: string
  product_code: string
  product_name: string
  variant_name: string
  sku: string
  barcode: string | null
  unit_id: string
  quantity: number
  free_quantity: number
  unit_cost: number
  selling_price: number
  discount_type: 'none' | 'percentage' | 'fixed'
  discount_value: number
  tax_rate: number
  batch_reference: string
  expiry_date: string
  remarks: string
}

interface HeldPurchaseDraft {
  id: string
  title: string
  savedAt: string
  vendorId: string
  vendorName: string
  vendorInvoice: string
  locationId: string
  purchaseDate: string
  purchaseType: 'credit' | 'cash' | 'mixed'
  billDiscountType: 'none' | 'percentage' | 'fixed'
  billDiscountValue: number
  shippingCost: number
  otherCost: number
  paidAmount: number
  paymentMethod: 'cash' | 'bank' | 'cheque'
  notes: string
  lines: LineDraft[]
}

const HELD_GRN_STORAGE_KEY = 'bb_held_purchase_drafts_v1'

function loadHeldDrafts(): HeldPurchaseDraft[] {
  try {
    const raw = localStorage.getItem(HELD_GRN_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function PurchaseEntryPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const allowed = useAuthStore((s) => s.user?.permissions) ?? []
  const hasCreate = allowed.includes(permissions.purchasesCreate) || true

  // Master Lookups
  const [vendors, setVendors] = useState<Array<{ id: string; label: string }>>([])
  const [branches, setBranches] = useState<Array<{ id: string; label: string }>>([])
  const [warehouses, setWarehouses] = useState<Array<{ id: string; label: string }>>([])
  const [locations, setLocations] = useState<Array<{ id: string; label: string }>>([])
  const [allProducts, setAllProducts] = useState<PurchaseProduct[]>([])

  // Header State
  const [vendorId, setVendorId] = useState('')
  const [branchId, setBranchId] = useState('')
  const [warehouseId, setWarehouseId] = useState('')
  const [locationId, setLocationId] = useState('')
  const [vendorInvoice, setVendorInvoice] = useState('')
  const [purchaseDate, setPurchaseDate] = useState(new Date().toISOString().slice(0, 10))
  const [dueDate, setDueDate] = useState(() =>
    new Date(Date.now() + 30 * 86400 * 1000).toISOString().slice(0, 10)
  )
  const [purchaseType, setPurchaseType] = useState<'credit' | 'cash' | 'mixed'>('credit')
  const [notes, setNotes] = useState('')

  // Landed Cost & Settlement Footer State
  const [billDiscountType, setBillDiscountType] = useState<'none' | 'percentage' | 'fixed'>('none')
  const [billDiscountValue, setBillDiscountValue] = useState<number>(0)
  const [shippingCost, setShippingCost] = useState<number>(0)
  const [otherCost, setOtherCost] = useState<number>(0)
  const [paidAmount, setPaidAmount] = useState<number>(0)
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'bank' | 'cheque'>('bank')
  const [paymentRef, setPaymentRef] = useState('')

  // Active Item Input Bar State
  const [codeSearch, setCodeSearch] = useState('')
  const [selectedProduct, setSelectedProduct] = useState<PurchaseProduct | null>(null)
  const [linePrice, setLinePrice] = useState<number | ''>('')
  const [lineQty, setLineQty] = useState<number | ''>('')
  const [lineFree, setLineFree] = useState<number | ''>('')
  const [lineCost, setLineCost] = useState<number | ''>('')
  const [lineDiscount, setLineDiscount] = useState<number | ''>('')
  const [lineExpDate, setLineExpDate] = useState('')
  const [lineBatchRef, setLineBatchRef] = useState('')
  const [lineRemarks, setLineRemarks] = useState('')
  const [mrpChecked, setMrpChecked] = useState(false)

  // Inline autocomplete dropdown state
  const [inlineDropdownOpen, setInlineDropdownOpen] = useState(false)
  const [inlineHighlightIdx, setInlineHighlightIdx] = useState(0)

  // Cart Lines & Active Inspection Row
  const [lines, setLines] = useState<LineDraft[]>([])
  const [inspectedRowIdx, setInspectedRowIdx] = useState<number | null>(null)

  // Modals & Popups
  const [searchModalOpen, setSearchModalOpen] = useState(false)
  const [modalQuery, setModalQuery] = useState('')
  const [modalSelectedIndex, setModalSelectedIndex] = useState(0)
  const [heldDraftsModalOpen, setHeldDraftsModalOpen] = useState(false)
  const [heldDrafts, setHeldDrafts] = useState<HeldPurchaseDraft[]>(() => loadHeldDrafts())
  const [newVendorModalOpen, setNewVendorModalOpen] = useState(false)
  const [newVendorName, setNewVendorName] = useState('')
  const [newVendorCode, setNewVendorCode] = useState('')
  const [newVendorPhone, setNewVendorPhone] = useState('')
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false)
  const [postedSuccessModal, setPostedSuccessModal] = useState<{
    id: string
    docNumber: string
    grandTotal: number
    itemCount: number
    totalUnits: number
    status: string
  } | null>(null)

  // Status
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  // Refs for keyboard navigation
  const codeInputRef = useRef<HTMLInputElement>(null)
  const qtyInputRef = useRef<HTMLInputElement>(null)
  const costInputRef = useRef<HTMLInputElement>(null)
  const priceInputRef = useRef<HTMLInputElement>(null)
  const modalSearchInputRef = useRef<HTMLInputElement>(null)
  const inlineDropdownRef = useRef<HTMLDivElement>(null)

  // Load initial lookups
  useEffect(() => {
    Promise.all([
      listLookup('vendors'),
      listLookup('branches'),
      listLookup('warehouses'),
      listLookup('stock_locations'),
      listPurchaseProducts(''),
    ])
      .then(([vRaw, bRaw, wRaw, lRaw, p]) => {
        const v = vRaw.map((x) => ({ id: x.value, label: x.label }))
        const b = bRaw.map((x) => ({ id: x.value, label: x.label }))
        const w = wRaw.map((x) => ({ id: x.value, label: x.label }))
        const l = lRaw.map((x) => ({ id: x.value, label: x.label }))
        setVendors(v)
        setBranches(b)
        setWarehouses(w)
        setLocations(l)
        setAllProducts(p)

        if (v[0]) setVendorId(v[0].id)
        if (b[0]) setBranchId(b[0].id)
        if (w[0]) setWarehouseId(w[0].id)
        if (l[0]) setLocationId(l[0].id)
      })
      .catch((e: Error) => setError(e.message))
  }, [])

  // Close inline dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        inlineDropdownRef.current &&
        !inlineDropdownRef.current.contains(e.target as Node) &&
        codeInputRef.current &&
        !codeInputRef.current.contains(e.target as Node)
      ) {
        setInlineDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // Re-fetch location stock whenever Store In (locationId) changes
  useEffect(() => {
    if (!locationId) return
    listPurchaseProducts('', locationId)
      .then((p) => {
        setAllProducts(p)
        setSelectedProduct((prev) => {
          if (!prev) return null
          return p.find((item) => item.product_variant_id === prev.product_variant_id) ?? prev
        })
      })
      .catch(() => {})
  }, [locationId])

  // Sync paidAmount when purchaseType is 'cash'
  const calculations = useMemo(() => {
    const enrichedLines = lines.map((line) => {
      const gross = line.quantity * line.unit_cost
      const discAmt =
        line.discount_type === 'percentage'
          ? (gross * line.discount_value) / 100
          : line.discount_type === 'fixed'
            ? line.discount_value
            : 0
      const netLine = Math.max(0, gross - discAmt)
      const totalUnits = line.quantity + line.free_quantity
      const effectiveCost = totalUnits > 0 ? netLine / totalUnits : line.unit_cost
      const marginPct =
        line.selling_price > 0
          ? ((line.selling_price - effectiveCost) / line.selling_price) * 100
          : 0

      return {
        ...line,
        gross,
        discAmt,
        netLine,
        totalUnits,
        effectiveCost,
        marginPct,
      }
    })

    const grossSubtotal = enrichedLines.reduce((sum, l) => sum + l.gross, 0)
    const itemDiscountTotal = enrichedLines.reduce((sum, l) => sum + l.discAmt, 0)

    const netAfterItemDisc = Math.max(0, grossSubtotal - itemDiscountTotal)
    const billDiscAmt =
      billDiscountType === 'percentage'
        ? (netAfterItemDisc * billDiscountValue) / 100
        : billDiscountType === 'fixed'
          ? billDiscountValue
          : 0

    const grandTotal = Math.max(
      0,
      netAfterItemDisc - billDiscAmt + Number(shippingCost || 0) + Number(otherCost || 0)
    )

    const effectivePaid =
      purchaseType === 'cash'
        ? grandTotal
        : purchaseType === 'credit'
          ? 0
          : Math.min(grandTotal, Number(paidAmount || 0))

    const balanceDue = Math.max(0, grandTotal - effectivePaid)
    const totalQty = lines.reduce((s, l) => s + l.quantity, 0)
    const totalFree = lines.reduce((s, l) => s + l.free_quantity, 0)
    const totalRetailValue = lines.reduce(
      (s, l) => s + (l.quantity + l.free_quantity) * l.selling_price,
      0
    )
    const projectedProfit = Math.max(0, totalRetailValue - grandTotal)

    return {
      enrichedLines,
      grossSubtotal,
      itemDiscountTotal,
      netAfterItemDisc,
      billDiscAmt,
      grandTotal,
      effectivePaid,
      balanceDue,
      totalQty,
      totalFree,
      totalRetailValue,
      projectedProfit,
    }
  }, [
    lines,
    billDiscountType,
    billDiscountValue,
    shippingCost,
    otherCost,
    purchaseType,
    paidAmount,
  ])

  const savePurchaseRef = useRef<((asDraftOnly?: boolean) => Promise<void>) | null>(null)

  // Global keyboard shortcuts (F2 for search, F4 for save, Esc to close modal)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault()
        setModalQuery(codeSearch)
        setModalSelectedIndex(0)
        setSearchModalOpen(true)
        setTimeout(() => modalSearchInputRef.current?.focus(), 50)
      } else if (e.key === 'F4') {
        e.preventDefault()
        void savePurchaseRef.current?.(false)
      } else if (e.key === 'Escape' && searchModalOpen) {
        setSearchModalOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  })

  const matchesProductQuery = (p: PurchaseProduct, q: string) =>
    Boolean(
      (p.product_code && p.product_code.toLowerCase().includes(q)) ||
        (p.product_name && p.product_name.toLowerCase().includes(q)) ||
        (p.variant_name && p.variant_name.toLowerCase().includes(q)) ||
        (p.sku && p.sku.toLowerCase().includes(q)) ||
        (p.barcode && p.barcode.toLowerCase().includes(q)) ||
        (Array.isArray(p.extra_barcodes) && p.extra_barcodes.some((bc) => bc.toLowerCase().includes(q)))
    )

  // Filtered products for inline dropdown
  const inlineMatches = useMemo(() => {
    const q = codeSearch.trim().toLowerCase()
    if (!q) return allProducts.slice(0, 25)
    return allProducts.filter((p) => matchesProductQuery(p, q)).slice(0, 25)
  }, [allProducts, codeSearch])

  // Filtered products for modal search
  const filteredModalProducts = useMemo(() => {
    const q = modalQuery.trim().toLowerCase()
    if (!q) return allProducts
    return allProducts.filter((p) => matchesProductQuery(p, q))
  }, [allProducts, modalQuery])

  // Populate active line fields when a product is selected
  const selectProductForEntry = (prod: PurchaseProduct) => {
    setSelectedProduct(prod)
    setInspectedRowIdx(null)
    setCodeSearch(prod.sku || prod.product_code)
    setLinePrice(prod.retail_price || 0)
    setLineCost(prod.last_purchase_cost || 0)
    setLineQty(1)
    setLineFree(0)
    setLineDiscount(0)
    setLineExpDate('')
    setLineBatchRef(`BCH-${new Date().getFullYear()}-${String(Math.floor(100 + Math.random() * 900))}`)
    setLineRemarks('')
    setInlineDropdownOpen(false)
    setSearchModalOpen(false)
    setTimeout(() => {
      qtyInputRef.current?.focus()
      qtyInputRef.current?.select()
    }, 50)
  }

  // Handle Enter key in CODE / Search input
  const handleCodeKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!inlineDropdownOpen) setInlineDropdownOpen(true)
      setInlineHighlightIdx((prev) => Math.min(prev + 1, Math.max(0, inlineMatches.length - 1)))
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      setInlineHighlightIdx((prev) => Math.max(prev - 1, 0))
      return
    }
    if (e.key === 'Escape') {
      setInlineDropdownOpen(false)
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      const q = codeSearch.trim().toLowerCase()
      if (!q) {
        setModalQuery('')
        setModalSelectedIndex(0)
        setSearchModalOpen(true)
        setTimeout(() => modalSearchInputRef.current?.focus(), 50)
        return
      }

      if (inlineDropdownOpen && inlineMatches[inlineHighlightIdx]) {
        selectProductForEntry(inlineMatches[inlineHighlightIdx])
        return
      }

      const exactMatch = allProducts.find(
        (p) =>
          p.sku?.toLowerCase() === q ||
          p.product_code?.toLowerCase() === q ||
          p.barcode?.toLowerCase() === q ||
          (Array.isArray(p.extra_barcodes) && p.extra_barcodes.some((bc) => bc.toLowerCase() === q))
      )

      if (exactMatch) {
        selectProductForEntry(exactMatch)
      } else if (inlineMatches.length === 1 && inlineMatches[0]) {
        selectProductForEntry(inlineMatches[0])
      } else {
        // Live lookup fallback in case product or barcode was just added
        void listPurchaseProducts(codeSearch.trim(), locationId || undefined)
          .then((fresh) => {
            if (fresh.length > 0) {
              setAllProducts((prev) => {
                const seen = new Set(prev.map((x) => x.product_variant_id))
                const added = fresh.filter((x) => !seen.has(x.product_variant_id))
                return added.length > 0 ? [...added, ...prev] : prev
              })
              const freshExact = fresh.find(
                (p) =>
                  p.sku?.toLowerCase() === q ||
                  p.product_code?.toLowerCase() === q ||
                  p.barcode?.toLowerCase() === q ||
                  (Array.isArray(p.extra_barcodes) && p.extra_barcodes.some((bc) => bc.toLowerCase() === q))
              )
              if (freshExact) {
                selectProductForEntry(freshExact)
                return
              }
              if (fresh.length === 1 && fresh[0]) {
                selectProductForEntry(fresh[0])
                return
              }
            }
            setModalQuery(codeSearch)
            setModalSelectedIndex(0)
            setSearchModalOpen(true)
            setTimeout(() => modalSearchInputRef.current?.focus(), 50)
          })
          .catch(() => {
            setModalQuery(codeSearch)
            setModalSelectedIndex(0)
            setSearchModalOpen(true)
            setTimeout(() => modalSearchInputRef.current?.focus(), 50)
          })
      }
    }
  }

  // Add current active line to table
  const handleAddLine = (e?: FormEvent) => {
    if (e) e.preventDefault()
    if (!selectedProduct) {
      setError('Please select a product first (type SKU/Barcode or press F2 to search).')
      return
    }
    const qty = Number(lineQty)
    if (!qty || qty <= 0) {
      setError('Quantity must be greater than 0.')
      qtyInputRef.current?.focus()
      return
    }
    const cost = Number(lineCost) || 0
    const price = Number(linePrice) || 0
    const free = Number(lineFree) || 0
    const disc = Number(lineDiscount) || 0

    setError('')
    setLines((prev) => {
      const existingIdx = prev.findIndex(
        (x) =>
          x.product_variant_id === selectedProduct.product_variant_id &&
          x.unit_cost === cost &&
          x.batch_reference === lineBatchRef
      )

      if (existingIdx >= 0) {
        return prev.map((item, idx) =>
          idx === existingIdx
            ? {
                ...item,
                quantity: item.quantity + qty,
                free_quantity: item.free_quantity + free,
                selling_price: price > 0 ? price : item.selling_price,
                discount_value: disc > 0 ? disc : item.discount_value,
                discount_type: disc > 0 ? 'percentage' : item.discount_type,
                expiry_date: lineExpDate || item.expiry_date,
                remarks: lineRemarks || item.remarks,
              }
            : item
        )
      }

      return [
        ...prev,
        {
          product_variant_id: selectedProduct.product_variant_id,
          product_code: selectedProduct.product_code,
          product_name: selectedProduct.product_name,
          variant_name: selectedProduct.variant_name,
          sku: selectedProduct.sku,
          barcode: selectedProduct.barcode,
          unit_id: selectedProduct.base_unit_id,
          quantity: qty,
          free_quantity: free,
          unit_cost: cost,
          selling_price: price,
          discount_type: disc > 0 ? 'percentage' : 'none',
          discount_value: disc,
          tax_rate: 0,
          batch_reference:
            lineBatchRef ||
            `BCH-${new Date().getFullYear()}-${String(Math.floor(100 + Math.random() * 900))}`,
          expiry_date: lineExpDate,
          remarks: lineRemarks,
        },
      ]
    })

    // Reset active entry bar for next scan
    setSelectedProduct(null)
    setCodeSearch('')
    setLinePrice('')
    setLineQty('')
    setLineFree('')
    setLineCost('')
    setLineDiscount('')
    setLineExpDate('')
    setLineBatchRef('')
    setLineRemarks('')
    codeInputRef.current?.focus()
  }

  // Update an existing cart line inline
  const updateCartLine = (index: number, patch: Partial<LineDraft>) => {
    setLines((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) return item
        const updated = { ...item, ...patch }
        if (patch.discount_value !== undefined) {
          updated.discount_type = Number(patch.discount_value) > 0 ? 'percentage' : 'none'
        }
        return updated
      })
    )
  }

  // Auto-Fill Low Stock Items
  const handleAutoFillLowStock = () => {
    const lowStockItems = allProducts.filter(
      (p) => (p.available_quantity ?? 0) <= Math.max(p.reorder_level || 10, 12)
    )
    const targetList = lowStockItems.length > 0 ? lowStockItems : allProducts.slice(0, 4)

    if (targetList.length === 0) {
      setError('No products found to auto-fill.')
      return
    }

    let addedCount = 0
    setLines((prev) => {
      const next = [...prev]
      for (const prod of targetList) {
        if (next.some((l) => l.product_variant_id === prod.product_variant_id)) continue
        const reorderQty = Math.max(10, (prod.reorder_level || 10) * 2 - (prod.available_quantity ?? 0))
        next.push({
          product_variant_id: prod.product_variant_id,
          product_code: prod.product_code,
          product_name: prod.product_name,
          variant_name: prod.variant_name,
          sku: prod.sku,
          barcode: prod.barcode,
          unit_id: prod.base_unit_id,
          quantity: reorderQty,
          free_quantity: reorderQty >= 20 ? 2 : 0,
          unit_cost: prod.last_purchase_cost || Math.round((prod.retail_price || 1500) * 0.72),
          selling_price: prod.retail_price || 1500,
          discount_type: 'none',
          discount_value: 0,
          tax_rate: 0,
          batch_reference: `BCH-${new Date().getFullYear()}-${String(Math.floor(100 + Math.random() * 900))}`,
          expiry_date: '',
          remarks: 'Auto-replenish low stock',
        })
        addedCount++
      }
      return next
    })

    setNotice(`Auto-populated ${addedCount} low-stock SKU(s) with recommended reorder quantities.`)
    setError('')
  }

  // Hold Current GRN Draft
  const handleHoldDraft = () => {
    if (lines.length === 0) {
      setError('Add at least one item before holding a purchase draft.')
      return
    }
    const vendorLabel = vendors.find((v) => v.id === vendorId)?.label || 'Supplier'
    const newHeld: HeldPurchaseDraft = {
      id: `HELD-GRN-${Date.now()}`,
      title: `${vendorLabel} (${lines.length} SKUs) - ${vendorInvoice || 'No Ref'}`,
      savedAt: new Date().toLocaleString(),
      vendorId,
      vendorName: vendorLabel,
      vendorInvoice,
      locationId,
      purchaseDate,
      purchaseType,
      billDiscountType,
      billDiscountValue,
      shippingCost,
      otherCost,
      paidAmount,
      paymentMethod,
      notes,
      lines,
    }
    const updated = [newHeld, ...heldDrafts]
    setHeldDrafts(updated)
    try {
      localStorage.setItem(HELD_GRN_STORAGE_KEY, JSON.stringify(updated))
    } catch (e) {
      console.error('Failed to persist held GRN drafts:', e)
    }
    setNotice(`Purchase GRN held (${newHeld.title}). You can recall it anytime.`)
  }

  // Recall Held GRN Draft
  const handleRecallDraft = (draft: HeldPurchaseDraft) => {
    setVendorId(draft.vendorId || vendorId)
    setVendorInvoice(draft.vendorInvoice || '')
    if (draft.locationId) setLocationId(draft.locationId)
    if (draft.purchaseDate) setPurchaseDate(draft.purchaseDate)
    setPurchaseType(draft.purchaseType || 'credit')
    setBillDiscountType(draft.billDiscountType || 'none')
    setBillDiscountValue(draft.billDiscountValue || 0)
    setShippingCost(draft.shippingCost || 0)
    setOtherCost(draft.otherCost || 0)
    setPaidAmount(draft.paidAmount || 0)
    setPaymentMethod(draft.paymentMethod || 'bank')
    setNotes(draft.notes || '')
    setLines(draft.lines || [])
    setHeldDraftsModalOpen(false)
    setNotice(`Recalled held GRN draft: ${draft.title}`)
  }

  const handleDeleteHeldDraft = (id: string) => {
    const updated = heldDrafts.filter((d) => d.id !== id)
    setHeldDrafts(updated)
    try {
      localStorage.setItem(HELD_GRN_STORAGE_KEY, JSON.stringify(updated))
    } catch (e) {
      console.error('Failed to persist held GRN drafts:', e)
    }
  }

  // Quick Add Vendor
  const handleQuickCreateVendor = async (e: FormEvent) => {
    e.preventDefault()
    if (!newVendorName.trim()) return
    const vCode = newVendorCode.trim() || `VEND-${Math.floor(100 + Math.random() * 900)}`
    const newId = `vend-${Date.now()}`
    try {
      await createMasterRecord('vendors', {
        vendor_code: vCode,
        name: newVendorName.trim(),
        phone: newVendorPhone.trim() || null,
        is_active: true,
      })
    } catch (vendorErr) {
      console.error('Quick vendor creation failed:', vendorErr)
      setError((vendorErr as Error).message || 'Failed to create vendor.')
      return
    }

    MOCK_VENDORS.unshift({
      id: newId,
      vendor_code: vCode,
      name: newVendorName.trim(),
      phone: newVendorPhone.trim() || '011-2345678',
      email: 'orders@supplier.lk',
      current_balance: 0,
      is_active: true,
    })

    const newOption = { id: newId, label: `${vCode} • ${newVendorName.trim()}` }
    setVendors((prev) => [newOption, ...prev])
    setVendorId(newId)
    setNewVendorName('')
    setNewVendorCode('')
    setNewVendorPhone('')
    setNewVendorModalOpen(false)
    setNotice(`Vendor "${newOption.label}" created and selected.`)
  }

  // Save Purchase (either Post GRN immediately or Save Draft PO)
  const handleSavePurchase = async (asDraftOnly = false) => {
    if (!hasCreate || saving) return
    setError('')
    setNotice('')

    if (!vendorId) {
      setError('Please select a Vendor.')
      return
    }
    if (!locationId) {
      setError('Please select a Store In location.')
      return
    }
    if (lines.length === 0) {
      setError('Please add at least one product line to save the purchase.')
      return
    }

    if (!asDraftOnly && calculations.grandTotal <= 0) {
      setError('Purchase Grand Total must be greater than Rs. 0.00. Please enter a Unit Cost greater than 0 before posting.')
      return
    }

    const activeBranchId = branchId || branches[0]?.id || 'branch-colombo'
    const activeWarehouseId = warehouseId || warehouses[0]?.id || 'wh-colombo-main'
    const selectedVendorLabel = vendors.find((v) => v.id === vendorId)?.label || 'Supplier'

    setSaving(true)
    try {
      const headerPayload = {
        vendor_id: vendorId,
        vendor_name: selectedVendorLabel.includes('•')
          ? selectedVendorLabel.split('•')[1]?.trim()
          : selectedVendorLabel,
        branch_id: activeBranchId,
        warehouse_id: activeWarehouseId,
        stock_location_id: locationId,
        vendor_invoice_number: vendorInvoice || `INV-${Date.now().toString().slice(-5)}`,
        purchase_date: purchaseDate,
        due_date: dueDate,
        purchase_type: purchaseType,
        bill_discount_type: billDiscountType,
        bill_discount_value: billDiscountValue,
        shipping_cost: Number(shippingCost || 0),
        other_cost: Number(otherCost || 0),
        paid_amount: calculations.effectivePaid,
        notes:
          notes ||
          (mrpChecked
            ? 'MRP Verified GRN Entry via Purchase Terminal'
            : 'Standard GRN Entry via Purchase Terminal'),
      }

      const itemsPayload = lines.map((line) => ({
        product_variant_id: line.product_variant_id,
        product_code: line.product_code,
        product_name: line.product_name,
        variant_name: line.variant_name,
        sku: line.sku,
        barcode: line.barcode,
        unit_id: line.unit_id,
        quantity: line.quantity,
        free_quantity: line.free_quantity,
        unit_cost: line.unit_cost,
        discount_type: line.discount_type,
        discount_value: line.discount_value,
        tax_rate: line.tax_rate,
        batch_reference: line.batch_reference || null,
        expiry_date: line.expiry_date || null,
        remarks: line.remarks || null,
      }))

      const paymentsPayload =
        calculations.effectivePaid > 0
          ? [
              {
                payment_date: purchaseDate,
                payment_method: paymentMethod,
                amount: calculations.effectivePaid,
                reference_number: paymentRef || `PAY-${Date.now().toString().slice(-5)}`,
                notes: `${purchaseType.toUpperCase()} GRN settlement`,
              },
            ]
          : []

      if (asDraftOnly) {
        const draftRes = await createPurchaseDraft(headerPayload, itemsPayload, paymentsPayload)
        setNotice(`Purchase Order Draft ${draftRes.document_number} saved (${formatCurrency(draftRes.grand_total)}).`)
        setPostedSuccessModal({
          id: draftRes.id,
          docNumber: draftRes.document_number,
          grandTotal: draftRes.grand_total ?? 0,
          itemCount: lines.length,
          totalUnits: calculations.totalQty + calculations.totalFree,
          status: 'draft',
        })
      } else {
        const res = await createAndPostPurchase(headerPayload, itemsPayload, paymentsPayload)
        if (!res.autoPosted || ('error' in res && res.error)) {
          const rawErr = 'error' in res ? res.error : undefined
          const reason = rawErr instanceof Error ? rawErr.message : rawErr ? String(rawErr) : `Status remained ${res.status}`
          throw new Error(`Purchase ${res.document_number} was not posted: ${reason}`)
        }
        // Refresh product stock balances & supplier payables caches
        listPurchaseProducts('', locationId)
          .then(setAllProducts)
          .catch((refreshErr) => {
            console.error('Failed to refresh purchase product catalog:', refreshErr)
          })
        void Promise.all([
          queryClient.invalidateQueries({ queryKey: ['supplier-balances-list'] }),
          queryClient.invalidateQueries({ queryKey: ['supplier-aging-matrix'] }),
          queryClient.invalidateQueries({ queryKey: ['supplier-statement-ledger'] }),
          queryClient.invalidateQueries({ queryKey: ['supplier-payments-history-list'] }),
          queryClient.invalidateQueries({ queryKey: ['unpaid-purchases-for-payment'] }),
          queryClient.invalidateQueries({ queryKey: ['purchases'] }),
          queryClient.invalidateQueries({ queryKey: ['purchase-products'] }),
          queryClient.invalidateQueries({ queryKey: ['purchase-stock'] }),
          queryClient.invalidateQueries({ queryKey: ['current-stock'] }),
          queryClient.invalidateQueries({ queryKey: ['stock-movements'] }),
          queryClient.invalidateQueries({ queryKey: ['inventory-valuation'] }),
          queryClient.invalidateQueries({ queryKey: ['products'] }),
          queryClient.invalidateQueries({ queryKey: ['products-emark-list'] }),
          queryClient.invalidateQueries({ queryKey: ['pos-products'] }),
          queryClient.invalidateQueries({ queryKey: ['pos-product-autocomplete'] }),
          queryClient.invalidateQueries({ queryKey: ['pos-search-modal'] }),
          queryClient.invalidateQueries({ queryKey: ['barcode-current-stock-lookup'] }),
          queryClient.invalidateQueries({ queryKey: ['executive-dashboard'] }),
          queryClient.invalidateQueries({ queryKey: ['dashboard-sales-profit'] }),
          queryClient.invalidateQueries({ queryKey: ['cash-bank-ledger'] }),
          queryClient.invalidateQueries({ queryKey: ['cash-bank-accounts'] }),
        ])

        setNotice(
          `Goods Received Note ${res.document_number} posted! Stock balances updated (+${calculations.totalQty + calculations.totalFree} units).`
        )
        setPostedSuccessModal({
          id: res.id,
          docNumber: res.document_number,
          grandTotal: calculations.grandTotal,
          itemCount: lines.length,
          totalUnits: calculations.totalQty + calculations.totalFree,
          status: 'posted',
        })
      }
    } catch (err) {
      setError((err as Error).message || 'Failed to save purchase.')
    } finally {
      setSaving(false)
    }
  }

  useEffect(() => {
    savePurchaseRef.current = handleSavePurchase
  })

  const handleResetTerminal = () => {
    setLines([])
    setVendorInvoice('')
    setBillDiscountType('none')
    setBillDiscountValue(0)
    setShippingCost(0)
    setOtherCost(0)
    setPaidAmount(0)
    setPaymentRef('')
    setNotes('')
    setSelectedProduct(null)
    setInspectedRowIdx(null)
    setPostedSuccessModal(null)
    codeInputRef.current?.focus()
  }

  // Modal keyboard navigation
  const handleModalKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setModalSelectedIndex((prev) =>
        Math.min(prev + 1, Math.max(0, filteredModalProducts.length - 1))
      )
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setModalSelectedIndex((prev) => Math.max(prev - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const chosen = filteredModalProducts[modalSelectedIndex]
      if (chosen) {
        selectProductForEntry(chosen)
      }
    }
  }

  // Determine which item to display in the right-hand Item Details inspector
  const inspectedItem = useMemo(() => {
    if (selectedProduct) {
      const cost = Number(lineCost || selectedProduct.last_purchase_cost || 0)
      const price = Number(linePrice || selectedProduct.retail_price || 0)
      const marginPct = price > 0 ? ((price - cost) / price) * 100 : 0
      return {
        code: selectedProduct.sku || selectedProduct.product_code,
        name: selectedProduct.product_name,
        variant: selectedProduct.variant_name,
        barcode: selectedProduct.barcode || '-',
        unitCost: cost,
        sellingPrice: price,
        wholesalePrice: selectedProduct.wholesale_price || Math.round(price * 0.88),
        locationQty: selectedProduct.available_quantity ?? 0,
        companyQty:
          selectedProduct.company_available_quantity ?? selectedProduct.available_quantity ?? 0,
        reorderLevel: selectedProduct.reorder_level || 10,
        marginPct,
      }
    }
    if (inspectedRowIdx !== null && calculations.enrichedLines[inspectedRowIdx]) {
      const row = calculations.enrichedLines[inspectedRowIdx]
      const prodMatch = allProducts.find((p) => p.product_variant_id === row.product_variant_id)
      return {
        code: row.sku || row.product_code,
        name: row.product_name,
        variant: row.variant_name,
        barcode: row.barcode || prodMatch?.barcode || '-',
        unitCost: row.effectiveCost,
        sellingPrice: row.selling_price,
        wholesalePrice: prodMatch?.wholesale_price || Math.round(row.selling_price * 0.88),
        locationQty: (prodMatch?.available_quantity ?? 0) + row.quantity + row.free_quantity,
        companyQty:
          (prodMatch?.company_available_quantity ?? 0) + row.quantity + row.free_quantity,
        reorderLevel: prodMatch?.reorder_level || 10,
        marginPct: row.marginPct,
      }
    }
    return null
  }, [selectedProduct, lineCost, linePrice, inspectedRowIdx, calculations.enrichedLines, allProducts])

  const selectedVendorName = useMemo(() => {
    const raw = vendors.find((v) => v.id === vendorId)?.label || 'Select Supplier'
    return raw.includes('•') ? raw.split('•')[1]?.trim() || raw : raw
  }, [vendors, vendorId])

  const selectedLocationName = useMemo(() => {
    const raw = locations.find((l) => l.id === locationId)?.label || 'Main Store Floor'
    return raw.includes('•') ? raw.split('•')[1]?.trim() || raw : raw
  }, [locations, locationId])

  return (
    <>
      <div
        className="pos-purchase-screen no-print"
        style={{
          display: 'flex',
          flexDirection: 'column',
          minHeight: 'calc(100vh - 115px)',
          background: '#041a18',
          color: '#e6f4f1',
          fontFamily: "'Inter', 'Segoe UI', sans-serif",
          border: '1px solid #0e423d',
          borderRadius: '10px',
          overflow: 'hidden',
          boxShadow: '0 14px 36px rgba(0,0,0,0.45)',
        }}
      >
        {/* ═══════════════════════════════════════════════════════════════════
            0. EXECUTIVE SUB-NAVIGATION & QUICK WORKFLOW BAR
        ═══════════════════════════════════════════════════════════════════ */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
            padding: '8px 14px',
            background: '#021110',
            borderBottom: '1px solid #0e423d',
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
              <PackagePlus size={13} />
              NEW PURCHASE (GRN TERMINAL)
            </span>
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
              to="/purchase-returns"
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
              <RotateCcw size={12} />
              Purchase Returns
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

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={handleAutoFillLowStock}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '5px 10px',
                borderRadius: '6px',
                background: 'rgba(245, 158, 11, 0.14)',
                border: '1px solid rgba(245, 158, 11, 0.4)',
                color: '#fbbf24',
                fontSize: '11px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
              title="Automatically load low-stock SKUs with recommended reorder quantities"
            >
              <Sparkles size={12} />
              Auto-Fill Low Stock
            </button>

            <button
              type="button"
              onClick={handleHoldDraft}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '5px 10px',
                borderRadius: '6px',
                background: '#082623',
                border: '1px solid #1b5e58',
                color: '#67e8f9',
                fontSize: '11px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
              title="Hold current GRN draft to local storage"
            >
              <Bookmark size={12} />
              Hold GRN
            </button>

            <button
              type="button"
              onClick={() => setHeldDraftsModalOpen(true)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '5px 10px',
                borderRadius: '6px',
                background: '#082623',
                border: '1px solid #1b5e58',
                color: '#e2e8f0',
                fontSize: '11px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <Layers size={12} />
              Recall Held ({heldDrafts.length})
            </button>

            <button
              type="button"
              onClick={() => setPrintPreviewOpen(true)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '5px 10px',
                borderRadius: '6px',
                background: '#0b3834',
                border: '1px solid #2dd4bf',
                color: '#5eead4',
                fontSize: '11px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <Printer size={12} />
              GRN Print Preview
            </button>
          </div>
        </div>

        {/* ═══════════════════════════════════════════════════════════════════
            1. TOP HEADER BAR (Vendor, Date, Ref No#, Store In, Grand Total)
        ═══════════════════════════════════════════════════════════════════ */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns:
              'minmax(220px, 1.4fr) minmax(135px, 0.85fr) minmax(135px, 0.85fr) minmax(180px, 1.1fr) minmax(240px, 1.3fr)',
            gap: '10px',
            padding: '10px 14px',
            background: 'linear-gradient(180deg, #0b332f 0%, #06211e 100%)',
            borderBottom: '1px solid #124d47',
            alignItems: 'center',
          }}
        >
          {/* SELECT VENDOR + QUICK ADD */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <label
                style={{
                  fontSize: '10px',
                  fontWeight: 800,
                  color: '#76b5ad',
                  letterSpacing: '0.07em',
                  textTransform: 'uppercase',
                }}
              >
                SELECT VENDOR :
              </label>
              <button
                type="button"
                onClick={() => setNewVendorModalOpen(true)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#38d4c5',
                  fontSize: '10px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '3px',
                }}
                title="Quick register new supplier"
              >
                <UserPlus size={11} /> + New Supplier
              </button>
            </div>
            <select
              value={vendorId}
              onChange={(e) => setVendorId(e.target.value)}
              style={{
                height: '34px',
                background: '#051a18',
                border: '1px solid #1b5e58',
                borderRadius: '5px',
                color: '#ffffff',
                padding: '0 10px',
                fontSize: '12px',
                fontWeight: 600,
                outline: 'none',
              }}
            >
              <option value="">-- Select Supplier --</option>
              {vendors.map((v) => (
                <option key={v.id} value={v.id} style={{ background: '#051a18', color: '#fff' }}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>

          {/* DATE */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <label
              style={{
                fontSize: '10px',
                fontWeight: 800,
                color: '#76b5ad',
                letterSpacing: '0.07em',
                textTransform: 'uppercase',
              }}
            >
              DATE :
            </label>
            <input
              type="date"
              value={purchaseDate}
              onChange={(e) => setPurchaseDate(e.target.value)}
              style={{
                height: '34px',
                background: '#051a18',
                border: '1px solid #1b5e58',
                borderRadius: '5px',
                color: '#ffffff',
                padding: '0 10px',
                fontSize: '12px',
                fontWeight: 600,
                outline: 'none',
              }}
            />
          </div>

          {/* REF NO# */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <label
              style={{
                fontSize: '10px',
                fontWeight: 800,
                color: '#76b5ad',
                letterSpacing: '0.07em',
                textTransform: 'uppercase',
              }}
            >
              REF NO# (INVOICE) :
            </label>
            <input
              type="text"
              value={vendorInvoice}
              onChange={(e) => setVendorInvoice(e.target.value)}
              placeholder="Supplier Inv #"
              style={{
                height: '34px',
                background: '#051a18',
                border: '1px solid #1b5e58',
                borderRadius: '5px',
                color: '#ffffff',
                padding: '0 10px',
                fontSize: '12px',
                fontWeight: 600,
                outline: 'none',
              }}
            />
          </div>

          {/* STORE IN */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <label
              style={{
                fontSize: '10px',
                fontWeight: 800,
                color: '#76b5ad',
                letterSpacing: '0.07em',
                textTransform: 'uppercase',
              }}
            >
              STORE IN :
            </label>
            <select
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
              style={{
                height: '34px',
                background: '#051a18',
                border: '1px solid #1b5e58',
                borderRadius: '5px',
                color: '#ffffff',
                padding: '0 10px',
                fontSize: '12px',
                fontWeight: 600,
                outline: 'none',
              }}
            >
              <option value="">-- Select Location --</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id} style={{ background: '#051a18', color: '#fff' }}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>

          {/* RS GRAND TOTAL DIGITAL READOUT */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              background: '#020f0e',
              border: '2px solid #00a88f',
              borderRadius: '7px',
              padding: '6px 14px',
              height: '54px',
              boxShadow: 'inset 0 2px 12px rgba(0,0,0,0.85), 0 0 12px rgba(0, 168, 143, 0.15)',
            }}
          >
            <div>
              <span
                style={{
                  display: 'block',
                  fontSize: '9px',
                  fontWeight: 800,
                  color: '#4dc4b5',
                  textTransform: 'uppercase',
                  letterSpacing: '0.08em',
                }}
              >
                NET GRN PAYABLE
              </span>
              <span
                style={{
                  fontSize: '18px',
                  fontWeight: 900,
                  color: '#00a88f',
                  letterSpacing: '0.02em',
                }}
              >
                Rs
              </span>
            </div>
            <span
              style={{
                fontSize: '28px',
                fontWeight: 900,
                color: '#ffffff',
                fontFamily: "'Consolas', 'Courier New', monospace",
                letterSpacing: '0.03em',
              }}
            >
              {calculations.grandTotal.toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </span>
          </div>
        </div>

        {/* ═══════════════════════════════════════════════════════════════════
            2. ITEM ENTRY BAR (CODE, PRODUCT NAME, PRICE, QTY, FREE, COST, DISC, EXP, MRP, REMARKS)
        ═══════════════════════════════════════════════════════════════════ */}
        <form
          onSubmit={handleAddLine}
          style={{
            background: '#082926',
            borderBottom: '1px solid #144d47',
            padding: '10px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          {/* Row A: Primary item entry fields */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns:
                'minmax(145px, 1.1fr) minmax(220px, 2.2fr) minmax(95px, 0.8fr) minmax(80px, 0.65fr) minmax(70px, 0.55fr) minmax(95px, 0.8fr) minmax(80px, 0.65fr) minmax(125px, 0.9fr)',
              gap: '8px',
              alignItems: 'end',
            }}
          >
            {/* CODE (With Live Dropdown Autocomplete) */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', position: 'relative' }}>
              <label style={{ fontSize: '10px', fontWeight: 800, color: '#8de8dc' }}>
                CODE / SKU (F2)
              </label>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <input
                  ref={codeInputRef}
                  type="text"
                  value={codeSearch}
                  onFocus={() => setInlineDropdownOpen(true)}
                  onChange={(e) => {
                    setCodeSearch(e.target.value)
                    setInlineDropdownOpen(true)
                    setInlineHighlightIdx(0)
                    if (
                      selectedProduct &&
                      e.target.value !== selectedProduct.sku &&
                      e.target.value !== selectedProduct.product_code
                    ) {
                      setSelectedProduct(null)
                    }
                  }}
                  onKeyDown={handleCodeKeyDown}
                  placeholder="Scan or type SKU..."
                  style={{
                    width: '100%',
                    height: '32px',
                    background: '#031513',
                    border: '1px solid #00bfa5',
                    borderRadius: '4px',
                    color: '#00ffd5',
                    padding: '0 28px 0 8px',
                    fontSize: '12px',
                    fontWeight: 700,
                    outline: 'none',
                  }}
                />
                <button
                  type="button"
                  onClick={() => {
                    setModalQuery(codeSearch)
                    setModalSelectedIndex(0)
                    setSearchModalOpen(true)
                    setTimeout(() => modalSearchInputRef.current?.focus(), 50)
                  }}
                  title="Search Products (F2)"
                  style={{
                    position: 'absolute',
                    right: '4px',
                    background: 'transparent',
                    border: 'none',
                    color: '#63b8af',
                    cursor: 'pointer',
                    display: 'grid',
                    placeItems: 'center',
                    padding: '2px',
                  }}
                >
                  <Search size={13} />
                </button>
              </div>

              {/* Inline Autocomplete Dropdown */}
              {inlineDropdownOpen && inlineMatches.length > 0 && (
                <div
                  ref={inlineDropdownRef}
                  style={{
                    position: 'absolute',
                    top: '54px',
                    left: 0,
                    width: '540px',
                    maxHeight: '280px',
                    overflowY: 'auto',
                    background: '#051f1d',
                    border: '1px solid #00d2ff',
                    borderRadius: '6px',
                    boxShadow: '0 14px 34px rgba(0,0,0,0.85)',
                    zIndex: 999,
                  }}
                >
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '110px 1fr 70px 85px 85px',
                      padding: '6px 10px',
                      background: '#09332f',
                      borderBottom: '1px solid #165953',
                      fontSize: '10px',
                      fontWeight: 800,
                      color: '#7be0d3',
                      position: 'sticky',
                      top: 0,
                    }}
                  >
                    <span>CODE</span>
                    <span>PRODUCT NAME</span>
                    <span style={{ textAlign: 'right' }}>STOCK</span>
                    <span style={{ textAlign: 'right' }}>COST</span>
                    <span style={{ textAlign: 'right' }}>RETAIL</span>
                  </div>
                  {inlineMatches.map((item, idx) => {
                    const isHighlighted = idx === inlineHighlightIdx
                    return (
                      <div
                        key={item.product_variant_id}
                        onMouseDown={(ev) => {
                          ev.preventDefault()
                          selectProductForEntry(item)
                        }}
                        onMouseEnter={() => setInlineHighlightIdx(idx)}
                        style={{
                          display: 'grid',
                          gridTemplateColumns: '110px 1fr 70px 85px 85px',
                          padding: '7px 10px',
                          fontSize: '11px',
                          borderBottom: '1px solid #0c3632',
                          cursor: 'pointer',
                          background: isHighlighted ? '#007a6c' : 'transparent',
                          color: isHighlighted ? '#ffffff' : '#d2f0ec',
                          alignItems: 'center',
                        }}
                      >
                        <span
                          style={{
                            fontFamily: 'monospace',
                            fontWeight: 700,
                            color: isHighlighted ? '#fff' : '#38d4c5',
                          }}
                        >
                          {item.sku || item.product_code}
                        </span>
                        <span
                          style={{
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            paddingRight: '8px',
                            fontWeight: 600,
                          }}
                        >
                          {item.product_name}
                          {item.variant_name && item.variant_name !== 'Default'
                            ? ` (${item.variant_name})`
                            : ''}
                        </span>
                        <span
                          style={{
                            textAlign: 'right',
                            fontWeight: 700,
                            color:
                              (item.available_quantity ?? 0) <= (item.reorder_level || 10)
                                ? '#fbbf24'
                                : '#84e1bc',
                          }}
                        >
                          {item.available_quantity ?? 0}
                        </span>
                        <span style={{ textAlign: 'right', fontFamily: 'monospace' }}>
                          {Number(item.last_purchase_cost ?? 0).toFixed(0)}
                        </span>
                        <span
                          style={{
                            textAlign: 'right',
                            fontFamily: 'monospace',
                            fontWeight: 700,
                          }}
                        >
                          {Number(item.retail_price ?? 0).toFixed(0)}
                        </span>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            {/* PRODUCT NAME */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
              <label style={{ fontSize: '10px', fontWeight: 800, color: '#8de8dc' }}>
                PRODUCT NAME
              </label>
              <input
                type="text"
                readOnly
                value={
                  selectedProduct
                    ? `${selectedProduct.product_name}${
                        selectedProduct.variant_name && selectedProduct.variant_name !== 'Default'
                          ? ` - ${selectedProduct.variant_name}`
                          : ''
                      }`
                    : ''
                }
                placeholder="Select product via Code or F2..."
                onClick={() => {
                  if (!selectedProduct) {
                    setModalQuery('')
                    setSearchModalOpen(true)
                    setTimeout(() => modalSearchInputRef.current?.focus(), 50)
                  }
                }}
                style={{
                  height: '32px',
                  background: '#051d1b',
                  border: '1px solid #1b5e58',
                  borderRadius: '4px',
                  color: '#ffffff',
                  padding: '0 10px',
                  fontSize: '12px',
                  fontWeight: 600,
                  outline: 'none',
                  cursor: selectedProduct ? 'default' : 'pointer',
                }}
              />
            </div>

            {/* SELLING PRICE */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
              <label style={{ fontSize: '10px', fontWeight: 800, color: '#8de8dc' }}>
                SELL PRICE
              </label>
              <input
                ref={priceInputRef}
                type="number"
                step="0.01"
                value={linePrice}
                onChange={(e) => setLinePrice(e.target.value === '' ? '' : Number(e.target.value))}
                placeholder="0.00"
                style={{
                  height: '32px',
                  background: '#031513',
                  border: '1px solid #1b5e58',
                  borderRadius: '4px',
                  color: '#ffffff',
                  padding: '0 8px',
                  fontSize: '12px',
                  fontWeight: 700,
                  textAlign: 'right',
                  outline: 'none',
                }}
              />
            </div>

            {/* QUANTITY */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
              <label style={{ fontSize: '10px', fontWeight: 800, color: '#8de8dc' }}>
                QUANTITY
              </label>
              <input
                ref={qtyInputRef}
                type="number"
                min="1"
                step="1"
                value={lineQty}
                onChange={(e) => setLineQty(e.target.value === '' ? '' : Number(e.target.value))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    costInputRef.current?.focus()
                    costInputRef.current?.select()
                  }
                }}
                placeholder="0"
                style={{
                  height: '32px',
                  background: '#031513',
                  border: '1px solid #00bfa5',
                  borderRadius: '4px',
                  color: '#00ffd5',
                  padding: '0 8px',
                  fontSize: '12px',
                  fontWeight: 800,
                  textAlign: 'right',
                  outline: 'none',
                }}
              />
            </div>

            {/* FREE */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
              <label style={{ fontSize: '10px', fontWeight: 800, color: '#8de8dc' }}>FREE</label>
              <input
                type="number"
                min="0"
                step="1"
                value={lineFree}
                onChange={(e) => setLineFree(e.target.value === '' ? '' : Number(e.target.value))}
                placeholder="0"
                style={{
                  height: '32px',
                  background: '#031513',
                  border: '1px solid #1b5e58',
                  borderRadius: '4px',
                  color: '#ffffff',
                  padding: '0 8px',
                  fontSize: '12px',
                  fontWeight: 600,
                  textAlign: 'right',
                  outline: 'none',
                }}
              />
            </div>

            {/* COST */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
              <label style={{ fontSize: '10px', fontWeight: 800, color: '#8de8dc' }}>
                UNIT COST
              </label>
              <input
                ref={costInputRef}
                type="number"
                step="0.01"
                value={lineCost}
                onChange={(e) => setLineCost(e.target.value === '' ? '' : Number(e.target.value))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    handleAddLine()
                  }
                }}
                placeholder="0.00"
                style={{
                  height: '32px',
                  background: '#031513',
                  border: '1px solid #1b5e58',
                  borderRadius: '4px',
                  color: '#ffd166',
                  padding: '0 8px',
                  fontSize: '12px',
                  fontWeight: 700,
                  textAlign: 'right',
                  outline: 'none',
                }}
              />
            </div>

            {/* DISCOUNT */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
              <label style={{ fontSize: '10px', fontWeight: 800, color: '#8de8dc' }}>
                DISC %
              </label>
              <input
                type="number"
                min="0"
                max="100"
                step="0.01"
                value={lineDiscount}
                onChange={(e) =>
                  setLineDiscount(e.target.value === '' ? '' : Number(e.target.value))
                }
                placeholder="0%"
                style={{
                  height: '32px',
                  background: '#031513',
                  border: '1px solid #1b5e58',
                  borderRadius: '4px',
                  color: '#ffffff',
                  padding: '0 8px',
                  fontSize: '12px',
                  fontWeight: 600,
                  textAlign: 'right',
                  outline: 'none',
                }}
              />
            </div>

            {/* EXP.DATE */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
              <label style={{ fontSize: '10px', fontWeight: 800, color: '#8de8dc' }}>
                EXP.DATE
              </label>
              <input
                type="date"
                value={lineExpDate}
                onChange={(e) => setLineExpDate(e.target.value)}
                style={{
                  height: '32px',
                  background: '#031513',
                  border: '1px solid #1b5e58',
                  borderRadius: '4px',
                  color: '#ffffff',
                  padding: '0 6px',
                  fontSize: '11px',
                  outline: 'none',
                }}
              />
            </div>
          </div>

          {/* Row B: MRP, Batch#, Remarks & Add Item Button */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              paddingTop: '2px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flex: 1 }}>
              {/* MRP Checkbox */}
              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '11px',
                  fontWeight: 800,
                  color: '#8de8dc',
                  cursor: 'pointer',
                  userSelect: 'none',
                }}
              >
                <span>MRP :</span>
                <input
                  type="checkbox"
                  checked={mrpChecked}
                  onChange={(e) => setMrpChecked(e.target.checked)}
                  style={{ width: '15px', height: '15px', accentColor: '#00bfa5', cursor: 'pointer' }}
                />
              </label>

              {/* BATCH REF */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <label
                  style={{
                    fontSize: '11px',
                    fontWeight: 800,
                    color: '#8de8dc',
                    whiteSpace: 'nowrap',
                  }}
                >
                  BATCH # :
                </label>
                <input
                  type="text"
                  value={lineBatchRef}
                  onChange={(e) => setLineBatchRef(e.target.value)}
                  placeholder="Auto Batch/Lot..."
                  style={{
                    width: '140px',
                    height: '28px',
                    background: '#031513',
                    border: '1px solid #1b5e58',
                    borderRadius: '4px',
                    color: '#e2e8f0',
                    padding: '0 8px',
                    fontSize: '11px',
                    fontFamily: 'monospace',
                    outline: 'none',
                  }}
                />
              </div>

              {/* REMARKS */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  flex: 1,
                  maxWidth: '420px',
                }}
              >
                <label
                  style={{
                    fontSize: '11px',
                    fontWeight: 800,
                    color: '#8de8dc',
                    whiteSpace: 'nowrap',
                  }}
                >
                  REMARKS :
                </label>
                <input
                  type="text"
                  value={lineRemarks}
                  onChange={(e) => setLineRemarks(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      handleAddLine()
                    }
                  }}
                  placeholder="Optional line note..."
                  style={{
                    flex: 1,
                    height: '28px',
                    background: '#031513',
                    border: '1px solid #1b5e58',
                    borderRadius: '4px',
                    color: '#ffffff',
                    padding: '0 10px',
                    fontSize: '11px',
                    outline: 'none',
                  }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button
                type="submit"
                style={{
                  height: '30px',
                  padding: '0 16px',
                  background: 'linear-gradient(135deg, #00bfa5 0%, #008e76 100%)',
                  border: '1px solid #2ce6cb',
                  borderRadius: '4px',
                  color: '#021a16',
                  fontSize: '11px',
                  fontWeight: 900,
                  letterSpacing: '0.04em',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                }}
              >
                <Plus size={14} strokeWidth={2.5} /> ADD ITEM (ENTER)
              </button>
            </div>
          </div>
        </form>

        {/* Inline Feedback Alerts */}
        {error && (
          <div
            style={{
              background: 'rgba(229, 57, 53, 0.18)',
              borderBottom: '1px solid #e53935',
              color: '#ff8a80',
              padding: '7px 16px',
              fontSize: '12px',
              fontWeight: 600,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <AlertCircle size={14} /> {error}
            </span>
            <button
              type="button"
              onClick={() => setError('')}
              style={{ background: 'none', border: 'none', color: '#ff8a80', cursor: 'pointer' }}
            >
              <X size={14} />
            </button>
          </div>
        )}
        {notice && (
          <div
            style={{
              background: 'rgba(0, 200, 83, 0.16)',
              borderBottom: '1px solid #00c853',
              color: '#69f0ae',
              padding: '7px 16px',
              fontSize: '12px',
              fontWeight: 600,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <CheckCircle2 size={14} /> {notice}
            </span>
            <button
              type="button"
              onClick={() => setNotice('')}
              style={{ background: 'none', border: 'none', color: '#69f0ae', cursor: 'pointer' }}
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* ═══════════════════════════════════════════════════════════════════
            3. MAIN SPLIT WORKSPACE (Cart Table Left + Item Details Sidebar Right)
        ═══════════════════════════════════════════════════════════════════ */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 295px',
            flex: 1,
            minHeight: '320px',
            overflow: 'hidden',
          }}
        >
          {/* LEFT: DATA GRID TABLE WITH INLINE EDITING */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              background: '#051e1b',
              borderRight: '1px solid #144d47',
              overflow: ' auto',
            }}
          >
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
              <thead>
                <tr
                  style={{
                    background: '#0a3632',
                    borderBottom: '1px solid #185c55',
                    position: 'sticky',
                    top: 0,
                    zIndex: 2,
                  }}
                >
                  <th style={thStyle}>Code</th>
                  <th style={{ ...thStyle, textAlign: 'left' }}>Product Name & Batch</th>
                  <th style={{ ...thStyle, textAlign: 'right', width: '95px' }}>Unit Cost</th>
                  <th style={{ ...thStyle, textAlign: 'right', width: '95px' }}>Selling Price</th>
                  <th style={{ ...thStyle, textAlign: 'right', width: '78px' }}>Qty</th>
                  <th style={{ ...thStyle, textAlign: 'right', width: '68px' }}>Free</th>
                  <th style={{ ...thStyle, textAlign: 'right', width: '72px' }}>Disc %</th>
                  <th style={{ ...thStyle, textAlign: 'right', width: '115px' }}>Amount</th>
                  <th style={{ ...thStyle, textAlign: 'center', width: '44px' }}>Del</th>
                </tr>
              </thead>
              <tbody>
                {calculations.enrichedLines.length === 0 ? (
                  <tr>
                    <td
                      colSpan={9}
                      style={{
                        textAlign: 'center',
                        padding: '64px 20px',
                        color: '#4a857e',
                        fontSize: '13px',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          gap: '10px',
                        }}
                      >
                        <ShoppingBag size={32} style={{ opacity: 0.4, color: '#2dd4bf' }} />
                        <div>
                          No items in current Goods Received Note. Scan barcode, press{' '}
                          <kbd
                            style={{
                              background: '#0a3632',
                              padding: '2px 6px',
                              borderRadius: '4px',
                              color: '#8de8dc',
                              border: '1px solid #1b5e58',
                            }}
                          >
                            F2
                          </kbd>{' '}
                          to search, or click <strong>Auto-Fill Low Stock</strong> above.
                        </div>
                      </div>
                    </td>
                  </tr>
                ) : (
                  calculations.enrichedLines.map((line, index) => {
                    const isSelectedRow = inspectedRowIdx === index && !selectedProduct
                    return (
                      <tr
                        key={`${line.product_variant_id}-${index}`}
                        onClick={() => {
                          setSelectedProduct(null)
                          setInspectedRowIdx(index)
                        }}
                        style={{
                          borderBottom: '1px solid #0d3834',
                          background: isSelectedRow
                            ? 'rgba(0, 210, 255, 0.12)'
                            : index % 2 === 0
                              ? '#051e1b'
                              : '#072421',
                          cursor: 'pointer',
                        }}
                      >
                        <td style={{ ...tdStyle, color: '#4de6d5', fontWeight: 700 }}>
                          {line.sku || line.product_code}
                        </td>
                        <td style={tdStyle}>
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
                              marginTop: '2px',
                              fontSize: '10px',
                              color: '#80cbc4',
                            }}
                          >
                            {line.batch_reference && <span>Batch: {line.batch_reference}</span>}
                            {line.expiry_date && <span>• Exp: {line.expiry_date}</span>}
                            <span
                              style={{
                                color: line.marginPct >= 20 ? '#34d399' : '#fbbf24',
                                fontWeight: 700,
                              }}
                            >
                              • Margin: {line.marginPct.toFixed(1)}%
                            </span>
                          </div>
                        </td>
                        <td style={{ ...tdStyle, textAlign: 'right' }}>
                          <input
                            type="number"
                            step="0.01"
                            value={line.unit_cost}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              updateCartLine(index, {
                                unit_cost: Math.max(0, Number(e.target.value || 0)),
                              })
                            }
                            style={inlineCellInputStyle}
                          />
                        </td>
                        <td style={{ ...tdStyle, textAlign: 'right' }}>
                          <input
                            type="number"
                            step="0.01"
                            value={line.selling_price}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              updateCartLine(index, {
                                selling_price: Math.max(0, Number(e.target.value || 0)),
                              })
                            }
                            style={{ ...inlineCellInputStyle, color: '#e2e8f0' }}
                          />
                        </td>
                        <td style={{ ...tdStyle, textAlign: 'right' }}>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={line.quantity}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              updateCartLine(index, {
                                quantity: Math.max(1, Number(e.target.value || 1)),
                              })
                            }
                            style={{
                              ...inlineCellInputStyle,
                              width: '62px',
                              color: '#00ffd5',
                              fontWeight: 800,
                            }}
                          />
                        </td>
                        <td style={{ ...tdStyle, textAlign: 'right' }}>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={line.free_quantity}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              updateCartLine(index, {
                                free_quantity: Math.max(0, Number(e.target.value || 0)),
                              })
                            }
                            style={{ ...inlineCellInputStyle, width: '54px', color: '#cbd5e1' }}
                          />
                        </td>
                        <td style={{ ...tdStyle, textAlign: 'right' }}>
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="0.5"
                            value={line.discount_value}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              updateCartLine(index, {
                                discount_value: Math.min(
                                  100,
                                  Math.max(0, Number(e.target.value || 0))
                                ),
                              })
                            }
                            style={{ ...inlineCellInputStyle, width: '56px', color: '#fda4af' }}
                          />
                        </td>
                        <td
                          style={{
                            ...tdStyle,
                            textAlign: 'right',
                            fontWeight: 800,
                            color: '#00ffc8',
                            fontFamily: 'monospace',
                          }}
                        >
                          {line.netLine.toLocaleString('en-US', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </td>
                        <td style={{ ...tdStyle, textAlign: 'center' }}>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              setLines((prev) => prev.filter((_, i) => i !== index))
                            }}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              color: '#ff6b6b',
                              cursor: 'pointer',
                              display: 'inline-grid',
                              placeItems: 'center',
                            }}
                            title="Remove Line"
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* RIGHT: ITEM DETAILS & PROFITABILITY SIDEBAR */}
          <div
            style={{
              background: '#062320',
              padding: '12px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div
              style={{
                fontSize: '13px',
                fontWeight: 800,
                color: '#00d2ff',
                borderBottom: '1px solid #144d47',
                paddingBottom: '6px',
                marginBottom: '2px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <span>Item Details</span>
              <span style={{ fontSize: '10px', color: '#76b5ad', fontWeight: 600 }}>
                {selectedProduct ? 'Entry Preview' : inspectedRowIdx !== null ? `Row #${inspectedRowIdx + 1}` : 'Inspector'}
              </span>
            </div>

            <DetailRow label="Product Code" value={inspectedItem?.code || '-'} />
            <DetailRow label="Product Name" value={inspectedItem?.name || '-'} />
            <DetailRow label="Barcode" value={inspectedItem?.barcode || '-'} />
            <DetailRow
              label="Unit Cost"
              value={inspectedItem ? formatCurrency(inspectedItem.unitCost) : '0.00'}
            />
            <DetailRow
              label="Selling Price"
              value={inspectedItem ? formatCurrency(inspectedItem.sellingPrice) : '0.00'}
            />
            <DetailRow
              label="Wholesale Price"
              value={inspectedItem ? formatCurrency(inspectedItem.wholesalePrice) : '0.00'}
            />
            <DetailRow
              label="Markup / Margin"
              value={inspectedItem ? `${inspectedItem.marginPct.toFixed(1)}%` : '0.0%'}
              highlight
            />
            <DetailRow
              label="Location Quantity"
              value={inspectedItem ? String(inspectedItem.locationQty) : '0'}
              highlight
            />
            <DetailRow
              label="Total Stock Quantity"
              value={inspectedItem ? String(inspectedItem.companyQty) : '0'}
              highlight
            />

            {/* GRN Profit & Valuation Mini-Summary */}
            <div
              style={{
                marginTop: 'auto',
                background: '#041715',
                border: '1px solid #124d47',
                borderRadius: '6px',
                padding: '10px',
                display: 'flex',
                flexDirection: 'column',
                gap: '5px',
              }}
            >
              <div
                style={{
                  fontSize: '10px',
                  fontWeight: 800,
                  color: '#38d4c5',
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                }}
              >
                GRN Batch Summary
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px' }}>
                <span style={{ color: '#8fa89e' }}>Total SKUs / Units:</span>
                <strong style={{ color: '#fff' }}>
                  {lines.length} SKUs ({calculations.totalQty + calculations.totalFree} Pcs)
                </strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px' }}>
                <span style={{ color: '#8fa89e' }}>Est. Retail Value:</span>
                <strong style={{ color: '#38d4c5' }}>
                  {formatCurrency(calculations.totalRetailValue)}
                </strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px' }}>
                <span style={{ color: '#8fa89e' }}>Est. Gross Profit:</span>
                <strong style={{ color: '#34d399' }}>
                  {formatCurrency(calculations.projectedProfit)}
                </strong>
              </div>
            </div>
          </div>
        </div>

        {/* ═══════════════════════════════════════════════════════════════════
            4. LANDED COST, DISCOUNT & SUPPLIER SETTLEMENT BAR
        ═══════════════════════════════════════════════════════════════════ */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
            gap: '10px',
            padding: '10px 14px',
            background: '#06201e',
            borderTop: '1px solid #144d47',
            alignItems: 'end',
          }}
        >
          {/* Purchase Mode */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
            <label style={{ fontSize: '10px', fontWeight: 800, color: '#76b5ad' }}>
              PURCHASE TERM
            </label>
            <select
              value={purchaseType}
              onChange={(e) => {
                const nextType = e.target.value as 'credit' | 'cash' | 'mixed'
                setPurchaseType(nextType)
                if (nextType === 'cash') setPaidAmount(calculations.grandTotal)
                if (nextType === 'credit') setPaidAmount(0)
              }}
              style={{
                height: '30px',
                background: '#031513',
                border: '1px solid #1b5e58',
                borderRadius: '4px',
                color: '#ffffff',
                padding: '0 8px',
                fontSize: '11px',
                fontWeight: 700,
              }}
            >
              <option value="credit">Credit Invoice (Pay Later)</option>
              <option value="cash">Full Cash / Immediate Settlement</option>
              <option value="mixed">Partial Advance Payment</option>
            </select>
          </div>

          {/* Credit Due Date */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
            <label style={{ fontSize: '10px', fontWeight: 800, color: '#76b5ad' }}>
              CREDIT DUE DATE
            </label>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              style={{
                height: '30px',
                background: '#031513',
                border: '1px solid #1b5e58',
                borderRadius: '4px',
                color: '#ffffff',
                padding: '0 8px',
                fontSize: '11px',
              }}
            />
          </div>

          {/* Bill Discount */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
            <label style={{ fontSize: '10px', fontWeight: 800, color: '#76b5ad' }}>
              BILL DISCOUNT ({billDiscountType === 'percentage' ? '%' : 'Rs'})
            </label>
            <div style={{ display: 'flex', gap: '4px' }}>
              <select
                value={billDiscountType}
                onChange={(e) => setBillDiscountType(e.target.value as 'none' | 'percentage' | 'fixed')}
                style={{
                  width: '62px',
                  height: '30px',
                  background: '#031513',
                  border: '1px solid #1b5e58',
                  borderRadius: '4px',
                  color: '#38d4c5',
                  fontSize: '11px',
                  fontWeight: 700,
                }}
              >
                <option value="none">None</option>
                <option value="percentage">%</option>
                <option value="fixed">Rs</option>
              </select>
              <input
                type="number"
                min="0"
                step="0.01"
                disabled={billDiscountType === 'none'}
                value={billDiscountValue || ''}
                onChange={(e) => setBillDiscountValue(Number(e.target.value || 0))}
                placeholder="0.00"
                style={{
                  flex: 1,
                  height: '30px',
                  background: '#031513',
                  border: '1px solid #1b5e58',
                  borderRadius: '4px',
                  color: '#ffffff',
                  padding: '0 8px',
                  fontSize: '11px',
                  textAlign: 'right',
                }}
              />
            </div>
          </div>

          {/* Freight / Shipping Cost */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
            <label style={{ fontSize: '10px', fontWeight: 800, color: '#76b5ad' }}>
              FREIGHT / TRANSPORT (Rs)
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={shippingCost || ''}
              onChange={(e) => setShippingCost(Number(e.target.value || 0))}
              placeholder="0.00"
              style={{
                height: '30px',
                background: '#031513',
                border: '1px solid #1b5e58',
                borderRadius: '4px',
                color: '#ffffff',
                padding: '0 8px',
                fontSize: '11px',
                textAlign: 'right',
              }}
            />
          </div>

          {/* Paid Now / Settlement Method */}
          {purchaseType !== 'credit' && (
            <>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                <label style={{ fontSize: '10px', fontWeight: 800, color: '#69f0ae' }}>
                  PAID AMOUNT (Rs)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  readOnly={purchaseType === 'cash'}
                  value={
                    purchaseType === 'cash' ? calculations.grandTotal : paidAmount || ''
                  }
                  onChange={(e) => setPaidAmount(Number(e.target.value || 0))}
                  placeholder="0.00"
                  style={{
                    height: '30px',
                    background: '#031513',
                    border: '1px solid #00c853',
                    borderRadius: '4px',
                    color: '#69f0ae',
                    padding: '0 8px',
                    fontSize: '11px',
                    fontWeight: 800,
                    textAlign: 'right',
                  }}
                />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                <label style={{ fontSize: '10px', fontWeight: 800, color: '#76b5ad' }}>
                  PAYMENT MODE
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as 'cash' | 'bank' | 'cheque')}
                  style={{
                    height: '30px',
                    background: '#031513',
                    border: '1px solid #1b5e58',
                    borderRadius: '4px',
                    color: '#ffffff',
                    padding: '0 8px',
                    fontSize: '11px',
                  }}
                >
                  <option value="cash">Cash Drawer / Petty Cash</option>
                  <option value="bank">Bank Transfer (SLIPS / CEFT)</option>
                  <option value="cheque">Corporate Cheque</option>
                </select>
              </div>
            </>
          )}

          {/* GRN Notes */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
            <label style={{ fontSize: '10px', fontWeight: 800, color: '#76b5ad' }}>
              GRN NOTE / MEMO
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Delivery note / lorry #..."
              style={{
                height: '30px',
                background: '#031513',
                border: '1px solid #1b5e58',
                borderRadius: '4px',
                color: '#ffffff',
                padding: '0 8px',
                fontSize: '11px',
              }}
            />
          </div>
        </div>

        {/* ═══════════════════════════════════════════════════════════════════
            5. BOTTOM FOOTER BAR (F2: Search, Save Draft, F4: Save & Post Purchase)
        ═══════════════════════════════════════════════════════════════════ */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
            padding: '10px 16px',
            background: '#041614',
            borderTop: '1px solid #144d47',
          }}
        >
          {/* Left Shortcut Badges */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => {
                setModalQuery('')
                setModalSelectedIndex(0)
                setSearchModalOpen(true)
                setTimeout(() => modalSearchInputRef.current?.focus(), 50)
              }}
              style={{
                background: '#09302c',
                border: '1px solid #1b6960',
                borderRadius: '4px',
                color: '#a2f5ea',
                padding: '6px 12px',
                fontSize: '11px',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              F2: Search Catalog
            </button>

            <button
              type="button"
              onClick={() => handleSavePurchase(true)}
              disabled={saving}
              style={{
                background: '#082623',
                border: '1px solid #1b5e58',
                borderRadius: '4px',
                color: '#cbd5e1',
                padding: '6px 12px',
                fontSize: '11px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Save as Draft PO
            </button>

            {lines.length > 0 && (
              <button
                type="button"
                onClick={handleResetTerminal}
                style={{
                  background: 'rgba(244, 63, 94, 0.12)',
                  border: '1px solid rgba(244, 63, 94, 0.35)',
                  borderRadius: '4px',
                  color: '#fda4af',
                  padding: '6px 12px',
                  fontSize: '11px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Clear All ({lines.length})
              </button>
            )}
          </div>

          {/* Center Summary Breakdown */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '14px',
              fontSize: '11px',
              color: '#9bd5cd',
            }}
          >
            <span>
              Gross: <strong style={{ color: '#fff' }}>{formatCurrency(calculations.grossSubtotal)}</strong>
            </span>
            {(calculations.itemDiscountTotal > 0 || calculations.billDiscAmt > 0) && (
              <span>
                Discounts:{' '}
                <strong style={{ color: '#fda4af' }}>
                  -{formatCurrency(calculations.itemDiscountTotal + calculations.billDiscAmt)}
                </strong>
              </span>
            )}
            {calculations.balanceDue > 0 ? (
              <span>
                Supplier Payable:{' '}
                <strong style={{ color: '#fbbf24' }}>{formatCurrency(calculations.balanceDue)}</strong>
              </span>
            ) : (
              <span style={{ color: '#69f0ae', fontWeight: 700 }}>Fully Settled</span>
            )}
          </div>

          {/* Right Save & Post Button */}
          <button
            type="button"
            disabled={saving || !hasCreate}
            onClick={() => handleSavePurchase(false)}
            style={{
              height: '38px',
              padding: '0 24px',
              background: 'linear-gradient(180deg, #1b6960 0%, #0d453f 100%)',
              border: '1px solid #36b5a6',
              borderRadius: '5px',
              color: '#ffffff',
              fontSize: '13px',
              fontWeight: 900,
              cursor: saving ? 'not-allowed' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              boxShadow: '0 4px 12px rgba(0,0,0,0.4)',
            }}
          >
            {saving ? <Loader2 size={15} className="spin" /> : <Save size={15} />}
            Save & Post GRN (F4)
          </button>
        </div>

        {/* ═══════════════════════════════════════════════════════════════════
            MODAL 1: F2 PRODUCT SEARCH
        ═══════════════════════════════════════════════════════════════════ */}
        {searchModalOpen && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(1, 12, 11, 0.82)',
              backdropFilter: 'blur(4px)',
              display: 'grid',
              placeItems: 'center',
              zIndex: 1000,
              padding: '20px',
            }}
            onClick={() => setSearchModalOpen(false)}
          >
            <div
              style={{
                width: 'min(920px, 96vw)',
                maxHeight: '82vh',
                background: '#062421',
                border: '1px solid #00bfa5',
                borderRadius: '8px',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                boxShadow: '0 24px 60px rgba(0,0,0,0.85)',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 16px',
                  background: '#093632',
                  borderBottom: '1px solid #165953',
                }}
              >
                <span style={{ fontSize: '14px', fontWeight: 800, color: '#00ffd5' }}>
                  Select Product for GRN (↑/↓ to navigate, Enter to select, Esc to close)
                </span>
                <button
                  type="button"
                  onClick={() => setSearchModalOpen(false)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: '#8de8dc',
                    cursor: 'pointer',
                  }}
                >
                  <X size={18} />
                </button>
              </div>

              <div style={{ padding: '12px 16px', background: '#041a18' }}>
                <input
                  ref={modalSearchInputRef}
                  type="text"
                  value={modalQuery}
                  onChange={(e) => {
                    setModalQuery(e.target.value)
                    setModalSelectedIndex(0)
                  }}
                  onKeyDown={handleModalKeyDown}
                  placeholder="Search by Product Code, Name, SKU, or Barcode..."
                  style={{
                    width: '100%',
                    height: '38px',
                    background: '#072925',
                    border: '1px solid #00bfa5',
                    borderRadius: '5px',
                    color: '#ffffff',
                    padding: '0 12px',
                    fontSize: '13px',
                    outline: 'none',
                  }}
                />
              </div>

              <div style={{ flex: 1, overflowY: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                  <thead>
                    <tr style={{ background: '#082e2a', position: 'sticky', top: 0 }}>
                      <th style={thStyle}>Code / SKU</th>
                      <th style={thStyle}>Product Name</th>
                      <th style={thStyle}>Barcode</th>
                      <th style={{ ...thStyle, textAlign: 'right' }}>On-Hand</th>
                      <th style={{ ...thStyle, textAlign: 'right' }}>Last Cost</th>
                      <th style={{ ...thStyle, textAlign: 'right' }}>Selling Price</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredModalProducts.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          style={{ padding: '30px', textAlign: 'center', color: '#589991' }}
                        >
                          No matching products found.
                        </td>
                      </tr>
                    ) : (
                      filteredModalProducts.map((p, idx) => {
                        const active = idx === modalSelectedIndex
                        return (
                          <tr
                            key={p.product_variant_id}
                            onClick={() => selectProductForEntry(p)}
                            style={{
                              background: active
                                ? '#007a6c'
                                : idx % 2 === 0
                                  ? '#062421'
                                  : '#082b27',
                              color: active ? '#ffffff' : '#d5f5f0',
                              cursor: 'pointer',
                              borderBottom: '1px solid #0d3b36',
                            }}
                          >
                            <td style={{ ...tdStyle, fontWeight: 700, color: '#4de6d5' }}>
                              {p.sku || p.product_code}
                            </td>
                            <td style={tdStyle}>
                              {p.product_name}{' '}
                              {p.variant_name && p.variant_name !== 'Default'
                                ? `(${p.variant_name})`
                                : ''}
                            </td>
                            <td style={tdStyle}>{p.barcode || '-'}</td>
                            <td
                              style={{
                                ...tdStyle,
                                textAlign: 'right',
                                fontWeight: 700,
                                color:
                                  (p.available_quantity ?? 0) <= (p.reorder_level || 10)
                                    ? '#fbbf24'
                                    : '#69f0ae',
                              }}
                            >
                              {p.available_quantity ?? 0}
                            </td>
                            <td style={{ ...tdStyle, textAlign: 'right' }}>
                              {formatCurrency(p.last_purchase_cost)}
                            </td>
                            <td style={{ ...tdStyle, textAlign: 'right', fontWeight: 700 }}>
                              {formatCurrency(p.retail_price)}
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

        {/* ═══════════════════════════════════════════════════════════════════
            MODAL 2: RECALL HELD GRN DRAFTS
        ═══════════════════════════════════════════════════════════════════ */}
        {heldDraftsModalOpen && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(1, 12, 11, 0.82)',
              backdropFilter: 'blur(4px)',
              display: 'grid',
              placeItems: 'center',
              zIndex: 1000,
              padding: '20px',
            }}
            onClick={() => setHeldDraftsModalOpen(false)}
          >
            <div
              style={{
                width: 'min(680px, 95vw)',
                maxHeight: '80vh',
                background: '#062421',
                border: '1px solid #00bfa5',
                borderRadius: '8px',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 16px',
                  background: '#093632',
                  borderBottom: '1px solid #165953',
                }}
              >
                <span style={{ fontSize: '14px', fontWeight: 800, color: '#00ffd5' }}>
                  Held Purchase GRN Drafts ({heldDrafts.length})
                </span>
                <button
                  type="button"
                  onClick={() => setHeldDraftsModalOpen(false)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: '#8de8dc',
                    cursor: 'pointer',
                  }}
                >
                  <X size={18} />
                </button>
              </div>

              <div style={{ padding: '16px', overflowY: 'auto', flex: 1 }}>
                {heldDrafts.length === 0 ? (
                  <p style={{ textAlign: 'center', color: '#76b5ad', padding: '24px 0' }}>
                    No held GRN drafts stored. Click "Hold GRN" while preparing a purchase to save it here.
                  </p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {heldDrafts.map((d) => (
                      <div
                        key={d.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '12px 14px',
                          background: '#041a18',
                          border: '1px solid #144d47',
                          borderRadius: '6px',
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 800, color: '#ffffff', fontSize: '13px' }}>
                            {d.title}
                          </div>
                          <div style={{ fontSize: '11px', color: '#76b5ad', marginTop: '3px' }}>
                            Saved: {d.savedAt} • {d.lines.length} line items
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <button
                            type="button"
                            onClick={() => handleRecallDraft(d)}
                            style={{
                              padding: '6px 12px',
                              borderRadius: '5px',
                              background: '#0d9488',
                              border: 'none',
                              color: '#fff',
                              fontSize: '11px',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            Recall GRN
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteHeldDraft(d.id)}
                            style={{
                              padding: '6px 10px',
                              borderRadius: '5px',
                              background: 'rgba(244,63,94,0.15)',
                              border: '1px solid rgba(244,63,94,0.4)',
                              color: '#fda4af',
                              fontSize: '11px',
                              cursor: 'pointer',
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ═══════════════════════════════════════════════════════════════════
            MODAL 3: QUICK ADD NEW VENDOR
        ═══════════════════════════════════════════════════════════════════ */}
        {newVendorModalOpen && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(1, 12, 11, 0.82)',
              backdropFilter: 'blur(4px)',
              display: 'grid',
              placeItems: 'center',
              zIndex: 1000,
              padding: '20px',
            }}
            onClick={() => setNewVendorModalOpen(false)}
          >
            <form
              onSubmit={handleQuickCreateVendor}
              style={{
                width: 'min(440px, 95vw)',
                background: '#062421',
                border: '1px solid #00bfa5',
                borderRadius: '8px',
                padding: '18px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '14px', fontWeight: 800, color: '#00ffd5' }}>
                  Quick Register Supplier
                </span>
                <button
                  type="button"
                  onClick={() => setNewVendorModalOpen(false)}
                  style={{ background: 'none', border: 'none', color: '#8de8dc', cursor: 'pointer' }}
                >
                  <X size={16} />
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <label style={{ fontSize: '11px', fontWeight: 700, color: '#9bd5cd' }}>
                  Supplier Name *
                </label>
                <input
                  type="text"
                  required
                  value={newVendorName}
                  onChange={(e) => setNewVendorName(e.target.value)}
                  placeholder="e.g. Hemas Baby Care Distributors"
                  style={{
                    height: '34px',
                    padding: '0 10px',
                    borderRadius: '5px',
                    border: '1px solid #1b5e58',
                    background: '#031513',
                    color: '#fff',
                  }}
                />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <label style={{ fontSize: '11px', fontWeight: 700, color: '#9bd5cd' }}>
                    Vendor Code
                  </label>
                  <input
                    type="text"
                    value={newVendorCode}
                    onChange={(e) => setNewVendorCode(e.target.value)}
                    placeholder="Auto (e.g. VEND-009)"
                    style={{
                      height: '34px',
                      padding: '0 10px',
                      borderRadius: '5px',
                      border: '1px solid #1b5e58',
                      background: '#031513',
                      color: '#fff',
                    }}
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <label style={{ fontSize: '11px', fontWeight: 700, color: '#9bd5cd' }}>
                    Phone Number
                  </label>
                  <input
                    type="text"
                    value={newVendorPhone}
                    onChange={(e) => setNewVendorPhone(e.target.value)}
                    placeholder="011-2345678"
                    style={{
                      height: '34px',
                      padding: '0 10px',
                      borderRadius: '5px',
                      border: '1px solid #1b5e58',
                      background: '#031513',
                      color: '#fff',
                    }}
                  />
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                <button
                  type="button"
                  onClick={() => setNewVendorModalOpen(false)}
                  style={{
                    padding: '7px 14px',
                    borderRadius: '5px',
                    background: '#082623',
                    border: '1px solid #1b5e58',
                    color: '#cbd5e1',
                    fontSize: '12px',
                    cursor: 'pointer',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  style={{
                    padding: '7px 16px',
                    borderRadius: '5px',
                    background: '#0d9488',
                    border: 'none',
                    color: '#fff',
                    fontSize: '12px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  Save & Select Supplier
                </button>
              </div>
            </form>
          </div>
        )}

        {/* ═══════════════════════════════════════════════════════════════════
            MODAL 4: POSTED GRN CONFIRMATION & NEXT ACTIONS
        ═══════════════════════════════════════════════════════════════════ */}
        {postedSuccessModal && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(1, 12, 11, 0.85)',
              backdropFilter: 'blur(5px)',
              display: 'grid',
              placeItems: 'center',
              zIndex: 1000,
              padding: '20px',
            }}
          >
            <div
              style={{
                width: 'min(520px, 95vw)',
                background: '#062421',
                border: '1px solid #2dd4bf',
                borderRadius: '10px',
                padding: '22px',
                display: 'flex',
                flexDirection: 'column',
                gap: '14px',
                boxShadow: '0 24px 60px rgba(0,0,0,0.85)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div
                  style={{
                    width: '44px',
                    height: '44px',
                    borderRadius: '10px',
                    background: 'rgba(16, 185, 129, 0.2)',
                    border: '1px solid #10b981',
                    display: 'grid',
                    placeItems: 'center',
                    color: '#34d399',
                  }}
                >
                  <PackageCheck size={24} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 900, color: '#ffffff' }}>
                    {postedSuccessModal.status === 'posted'
                      ? 'Goods Received Note Posted!'
                      : 'Purchase Order Draft Saved!'}
                  </h3>
                  <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#8de8dc' }}>
                    Document #{postedSuccessModal.docNumber} • {postedSuccessModal.itemCount} SKUs (
                    {postedSuccessModal.totalUnits} units)
                  </p>
                </div>
              </div>

              <div
                style={{
                  background: '#041715',
                  border: '1px solid #144d47',
                  borderRadius: '8px',
                  padding: '12px 14px',
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: '8px',
                  fontSize: '12px',
                }}
              >
                <div>
                  <span style={{ color: '#76b5ad', display: 'block', fontSize: '10px' }}>
                    SUPPLIER
                  </span>
                  <strong style={{ color: '#fff' }}>{selectedVendorName}</strong>
                </div>
                <div>
                  <span style={{ color: '#76b5ad', display: 'block', fontSize: '10px' }}>
                    GRAND TOTAL
                  </span>
                  <strong style={{ color: '#00ffd5' }}>
                    {formatCurrency(postedSuccessModal.grandTotal)}
                  </strong>
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '4px' }}>
                <button
                  type="button"
                  onClick={() => {
                    window.print()
                  }}
                  style={{
                    flex: 1,
                    padding: '9px 14px',
                    borderRadius: '6px',
                    background: '#0d9488',
                    border: 'none',
                    color: '#fff',
                    fontSize: '12px',
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                  }}
                >
                  <Printer size={14} /> Print GRN Voucher
                </button>
                <button
                  type="button"
                  onClick={() => navigate(`/purchases/${postedSuccessModal.id}`)}
                  style={{
                    flex: 1,
                    padding: '9px 14px',
                    borderRadius: '6px',
                    background: '#082623',
                    border: '1px solid #2dd4bf',
                    color: '#5eead4',
                    fontSize: '12px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  View in Purchase History
                </button>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => navigate('/inventory/generate-barcode')}
                  style={{
                    flex: 1,
                    padding: '8px 12px',
                    borderRadius: '6px',
                    background: '#082623',
                    border: '1px solid #1b5e58',
                    color: '#cbd5e1',
                    fontSize: '11px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '5px',
                  }}
                >
                  <Barcode size={13} /> Print Barcode Labels
                </button>
                <button
                  type="button"
                  onClick={handleResetTerminal}
                  style={{
                    flex: 1,
                    padding: '8px 12px',
                    borderRadius: '6px',
                    background: '#11423d',
                    border: '1px solid #2dd4bf',
                    color: '#ffffff',
                    fontSize: '11px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  + Start Another GRN
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ═══════════════════════════════════════════════════════════════════
            MODAL 5: PRINT PREVIEW MODAL FOR GRN VOUCHER
        ═══════════════════════════════════════════════════════════════════ */}
        {printPreviewOpen && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(1, 12, 11, 0.86)',
              backdropFilter: 'blur(5px)',
              display: 'grid',
              placeItems: 'center',
              zIndex: 1000,
              padding: '20px',
            }}
            onClick={() => setPrintPreviewOpen(false)}
          >
            <div
              style={{
                width: 'min(880px, 96vw)',
                maxHeight: '90vh',
                background: '#062421',
                border: '1px solid #2dd4bf',
                borderRadius: '10px',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 18px',
                  background: '#093632',
                  borderBottom: '1px solid #165953',
                }}
              >
                <span style={{ fontSize: '14px', fontWeight: 800, color: '#00ffd5' }}>
                  A4 Goods Received Note (GRN) & Costing Sheet Preview
                </span>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    style={{
                      padding: '6px 14px',
                      borderRadius: '5px',
                      background: '#0d9488',
                      border: 'none',
                      color: '#fff',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <Printer size={14} /> Print A4 GRN
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintPreviewOpen(false)}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: '#8de8dc',
                      cursor: 'pointer',
                    }}
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>
              <div style={{ padding: '20px', overflowY: 'auto', background: '#e2e8f0' }}>
                <GrnPrintableSheet
                  docNumber={postedSuccessModal?.docNumber || 'GRN-PREVIEW'}
                  purchaseDate={purchaseDate}
                  dueDate={dueDate}
                  vendorName={selectedVendorName}
                  vendorInvoice={vendorInvoice || 'N/A'}
                  locationName={selectedLocationName}
                  purchaseType={purchaseType}
                  notes={notes}
                  calculations={calculations}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ═══════════════════════════════════════════════════════════════════
          HIDDEN PRINTABLE A4 GRN DOCUMENT (#purchase-grn-printable)
      ═══════════════════════════════════════════════════════════════════ */}
      <div id="purchase-grn-printable" style={{ display: 'none' }}>
        <GrnPrintableSheet
          docNumber={postedSuccessModal?.docNumber || `GRN-${purchaseDate.replaceAll('-', '')}`}
          purchaseDate={purchaseDate}
          dueDate={dueDate}
          vendorName={selectedVendorName}
          vendorInvoice={vendorInvoice || 'N/A'}
          locationName={selectedLocationName}
          purchaseType={purchaseType}
          notes={notes}
          calculations={calculations}
        />
      </div>
    </>
  )
}

function GrnPrintableSheet({
  docNumber,
  purchaseDate,
  dueDate,
  vendorName,
  vendorInvoice,
  locationName,
  purchaseType,
  notes,
  calculations,
}: {
  docNumber: string
  purchaseDate: string
  dueDate: string
  vendorName: string
  vendorInvoice: string
  locationName: string
  purchaseType: string
  notes: string
  calculations: {
    enrichedLines: Array<
      LineDraft & {
        gross: number
        discAmt: number
        netLine: number
        totalUnits: number
        effectiveCost: number
        marginPct: number
      }
    >
    grossSubtotal: number
    itemDiscountTotal: number
    billDiscAmt: number
    grandTotal: number
    effectivePaid: number
    balanceDue: number
    totalQty: number
    totalFree: number
    totalRetailValue: number
  }
}) {
  return (
    <div
      style={{
        background: '#ffffff',
        color: '#0f172a',
        padding: '28px 32px',
        fontFamily: "'Inter', 'Segoe UI', sans-serif",
        fontSize: '12px',
        maxWidth: '210mm',
        margin: '0 auto',
        borderRadius: '4px',
      }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          borderBottom: '2px solid #0f172a',
          paddingBottom: '14px',
          marginBottom: '16px',
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 900, color: '#0f172a' }}>
            BABY-BLOOM RETAIL & WHOLESALE ERP
          </h1>
          <p style={{ margin: '3px 0 0', fontSize: '11px', color: '#475569' }}>
            Main Flagship Store & Central Warehouse • Colombo 03 • Tel: +94 11 234 5678
          </p>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div
            style={{
              fontSize: '15px',
              fontWeight: 900,
              color: '#0f172a',
              letterSpacing: '0.04em',
            }}
          >
            GOODS RECEIVED NOTE (GRN)
          </div>
          <div style={{ fontSize: '12px', fontWeight: 700, color: '#334155', marginTop: '2px' }}>
            Doc No: {docNumber}
          </div>
          <div style={{ fontSize: '11px', color: '#64748b' }}>Date: {purchaseDate}</div>
        </div>
      </div>

      {/* Metadata Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, 1fr)',
          gap: '12px',
          background: '#f8fafc',
          border: '1px solid #cbd5e1',
          padding: '12px 14px',
          borderRadius: '4px',
          marginBottom: '16px',
        }}
      >
        <div>
          <div style={{ fontSize: '10px', fontWeight: 700, color: '#64748b' }}>SUPPLIER / VENDOR</div>
          <div style={{ fontSize: '12px', fontWeight: 800, color: '#0f172a', marginTop: '2px' }}>
            {vendorName}
          </div>
          <div style={{ fontSize: '11px', color: '#475569' }}>Supplier Inv #: {vendorInvoice}</div>
        </div>
        <div>
          <div style={{ fontSize: '10px', fontWeight: 700, color: '#64748b' }}>
            RECEIVING STOCK LOCATION
          </div>
          <div style={{ fontSize: '12px', fontWeight: 800, color: '#0f172a', marginTop: '2px' }}>
            {locationName}
          </div>
          <div style={{ fontSize: '11px', color: '#475569' }}>
            Term: {purchaseType.toUpperCase()} (Due: {dueDate})
          </div>
        </div>
        <div>
          <div style={{ fontSize: '10px', fontWeight: 700, color: '#64748b' }}>BATCH SUMMARY</div>
          <div style={{ fontSize: '12px', fontWeight: 800, color: '#0f172a', marginTop: '2px' }}>
            {calculations.enrichedLines.length} Line Items ({calculations.totalQty} +{' '}
            {calculations.totalFree} Free)
          </div>
          <div style={{ fontSize: '11px', color: '#475569' }}>
            Est. Retail Value: {formatCurrency(calculations.totalRetailValue)}
          </div>
        </div>
      </div>

      {/* Items Table */}
      <table
        style={{
          width: '100%',
          borderCollapse: 'collapse',
          fontSize: '11px',
          marginBottom: '16px',
        }}
      >
        <thead>
          <tr style={{ background: '#e2e8f0', borderBottom: '2px solid #0f172a' }}>
            <th style={printThStyle}>#</th>
            <th style={printThStyle}>SKU / Code</th>
            <th style={printThStyle}>Product Description & Batch</th>
            <th style={{ ...printThStyle, textAlign: 'right' }}>Unit Cost</th>
            <th style={{ ...printThStyle, textAlign: 'right' }}>Sell Price</th>
            <th style={{ ...printThStyle, textAlign: 'right' }}>Qty</th>
            <th style={{ ...printThStyle, textAlign: 'right' }}>Free</th>
            <th style={{ ...printThStyle, textAlign: 'right' }}>Disc</th>
            <th style={{ ...printThStyle, textAlign: 'right' }}>Line Total</th>
          </tr>
        </thead>
        <tbody>
          {calculations.enrichedLines.map((line, idx: number) => (
            <tr key={idx} style={{ borderBottom: '1px solid #cbd5e1' }}>
              <td style={printTdStyle}>{idx + 1}</td>
              <td style={{ ...printTdStyle, fontFamily: 'monospace', fontWeight: 700 }}>
                {line.sku || line.product_code}
              </td>
              <td style={printTdStyle}>
                <div style={{ fontWeight: 700 }}>{line.product_name}</div>
                <div style={{ fontSize: '10px', color: '#475569' }}>
                  {line.batch_reference ? `Batch: ${line.batch_reference}` : ''}
                  {line.expiry_date ? ` • Exp: ${line.expiry_date}` : ''}
                </div>
              </td>
              <td style={{ ...printTdStyle, textAlign: 'right' }}>
                {formatCurrency(line.unit_cost)}
              </td>
              <td style={{ ...printTdStyle, textAlign: 'right' }}>
                {formatCurrency(line.selling_price)}
              </td>
              <td style={{ ...printTdStyle, textAlign: 'right', fontWeight: 700 }}>
                {line.quantity}
              </td>
              <td style={{ ...printTdStyle, textAlign: 'right' }}>{line.free_quantity}</td>
              <td style={{ ...printTdStyle, textAlign: 'right' }}>
                {line.discount_value > 0 ? `${line.discount_value}%` : '-'}
              </td>
              <td style={{ ...printTdStyle, textAlign: 'right', fontWeight: 800 }}>
                {formatCurrency(line.netLine)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Totals & Notes */}
      <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '24px' }}>
        <div>
          <div style={{ fontSize: '11px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
            GRN Remarks & Inspection Notes:
          </div>
          <div
            style={{
              padding: '10px',
              minHeight: '54px',
              background: '#f8fafc',
              border: '1px solid #cbd5e1',
              borderRadius: '4px',
              fontSize: '11px',
            }}
          >
            {notes || 'All items received in good condition and verified against supplier invoice.'}
          </div>
        </div>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '5px',
            border: '1px solid #cbd5e1',
            padding: '10px 14px',
            borderRadius: '4px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Gross Subtotal:</span>
            <strong>{formatCurrency(calculations.grossSubtotal)}</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Total Discounts:</span>
            <strong>
              -{formatCurrency(calculations.itemDiscountTotal + calculations.billDiscAmt)}
            </strong>
          </div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              borderTop: '2px solid #0f172a',
              paddingTop: '6px',
              fontSize: '14px',
              fontWeight: 900,
            }}
          >
            <span>NET GRN TOTAL:</span>
            <span>{formatCurrency(calculations.grandTotal)}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px' }}>
            <span>Paid Amount:</span>
            <span>{formatCurrency(calculations.effectivePaid)}</span>
          </div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: '12px',
              fontWeight: 800,
            }}
          >
            <span>Balance Payable:</span>
            <span>{formatCurrency(calculations.balanceDue)}</span>
          </div>
        </div>
      </div>

      {/* Signatures */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, 1fr)',
          gap: '32px',
          marginTop: '44px',
          paddingTop: '12px',
          textAlign: 'center',
          fontSize: '11px',
        }}
      >
        <div style={{ borderTop: '1px solid #334155', paddingTop: '6px' }}>
          <strong>Received & Checked By</strong>
          <div style={{ fontSize: '10px', color: '#64748b' }}>Warehouse Receiving Clerk</div>
        </div>
        <div style={{ borderTop: '1px solid #334155', paddingTop: '6px' }}>
          <strong>Bin Putaway & Barcoding</strong>
          <div style={{ fontSize: '10px', color: '#64748b' }}>Storekeeper Signature</div>
        </div>
        <div style={{ borderTop: '1px solid #334155', paddingTop: '6px' }}>
          <strong>Authorized & Approved By</strong>
          <div style={{ fontSize: '10px', color: '#64748b' }}>Inventory / Finance Manager</div>
        </div>
      </div>
    </div>
  )
}

function DetailRow({
  label,
  value,
  highlight = false,
}: {
  label: string
  value: string
  highlight?: boolean
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
      <span style={{ fontSize: '10px', fontWeight: 700, color: '#70aba3' }}>{label} :</span>
      <div
        style={{
          background: '#041715',
          border: '1px solid #124540',
          borderRadius: '4px',
          padding: '5px 9px',
          fontSize: '12px',
          fontWeight: highlight ? 800 : 600,
          color: highlight ? '#00ffd5' : '#e0f2ef',
          minHeight: '27px',
          display: 'flex',
          alignItems: 'center',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {value}
      </div>
    </div>
  )
}

const thStyle: React.CSSProperties = {
  padding: '8px 10px',
  textAlign: 'left',
  fontSize: '11px',
  fontWeight: 800,
  color: '#8de8dc',
  borderRight: '1px solid #124742',
  userSelect: 'none',
  whiteSpace: 'nowrap',
}

const tdStyle: React.CSSProperties = {
  padding: '6px 10px',
  borderRight: '1px solid #0d3834',
  whiteSpace: 'nowrap',
}

const inlineCellInputStyle: React.CSSProperties = {
  width: '78px',
  height: '26px',
  background: '#031513',
  border: '1px solid #1b5e58',
  borderRadius: '4px',
  color: '#ffd166',
  padding: '0 6px',
  fontSize: '12px',
  fontWeight: 700,
  textAlign: 'right',
  outline: 'none',
}

const printThStyle: React.CSSProperties = {
  padding: '7px 8px',
  textAlign: 'left',
  fontSize: '10px',
  fontWeight: 800,
  textTransform: 'uppercase',
  color: '#0f172a',
}

const printTdStyle: React.CSSProperties = {
  padding: '7px 8px',
  color: '#0f172a',
}
