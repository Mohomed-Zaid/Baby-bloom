import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Download,
  Package,
  Layers,
  AlertTriangle,
  ShoppingCart,
  PlusCircle,
  History,
  RefreshCw,
  Search,
  CheckCircle2,
  Printer,
  Eye,
  X,
  SlidersHorizontal,
  Clock,
  TrendingUp,
  Boxes,
  Barcode,
  Warehouse,
  Copy,
  Check,
  RotateCcw,
  FileText,
  DollarSign,
  ArrowUpRight,
  ArrowDownRight,
  ShieldCheck,
} from 'lucide-react'
import { useMemo, useState, useEffect } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { permissions } from '../config/permissions'
import { formatLkr } from '../lib/currency'
import {
  listCurrentStock,
  listLowStock,
  saveStockBalanceOverride,
  postStockAdjustmentImmediate,
} from '../services/inventory'
import { listLookup } from '../services/masterData'
import { requireSupabase } from '../services/client'
import { logSystemAction } from '../services/auditService'
import { useAuthStore } from '../stores/authStore'
import { useBranchStore } from '../stores/branchStore'
import { BarcodePrintModal } from '../components/inventory/BarcodePrintModal'
import type { CurrentStockRow } from '../types/inventory'

export function CurrentStockPage({ mode = 'current' }: { mode?: 'current' | 'low' | 'valuation' }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [searchParams] = useSearchParams()
  const currentBranchId = useBranchStore(s => s.branchId) ?? ''

  const urlBranch = searchParams.get('branch')
  const urlWarehouse = searchParams.get('warehouse')
  const urlLocation = searchParams.get('location')
  const urlSearch = searchParams.get('search') || searchParams.get('sku') || ''

  // ── View Mode & Filter State ───────────────────────────────────────────────
  const [activeViewTab, setActiveViewTab] = useState<'register' | 'locations' | 'valuation'>(
    mode === 'valuation' ? 'valuation' : 'register'
  )
  const [page, setPage] = useState(1)
  const [searchTerm, setSearchTerm] = useState(urlSearch)
  const [appliedSearch, setAppliedSearch] = useState(urlSearch)
  const [branch, setBranch] = useState(urlBranch || '')
  const [warehouse, setWarehouse] = useState(urlWarehouse || '')
  const [location, setLocation] = useState(urlLocation || '')
  const [category, setCategory] = useState('')
  const [brand, setBrand] = useState('')
  const [status, setStatus] = useState('')
  const [stockLevelTab, setStockLevelTab] = useState<'all' | 'in_stock' | 'low_stock' | 'out_of_stock' | 'reserved'>(
    mode === 'low' ? 'low_stock' : 'all'
  )
  const [sort, setSort] = useState('product_name:asc')
  const [showCostColumns, setShowCostColumns] = useState(true)

  // ── Modals & Toast State ───────────────────────────────────────────────────
  const [selectedStockRow, setSelectedStockRow] = useState<CurrentStockRow | null>(null)
  const [binCardPrintRow, setBinCardPrintRow] = useState<CurrentStockRow | null>(null)
  const [barcodePrintRow, setBarcodePrintRow] = useState<CurrentStockRow | null>(null)
  const [printModalOpen, setPrintModalOpen] = useState(false)
  const [copiedSku, setCopiedSku] = useState<string | null>(null)
  const [toast, setToast] = useState<{ text: string; type: 'success' | 'info' | 'error' } | null>(null)

  // ── Quick Stock Adjustment Modal State ─────────────────────────────────────
  const [quickAdjustRow, setQuickAdjustRow] = useState<CurrentStockRow | null>(null)
  const [adjustMode, setAdjustMode] = useState<'add' | 'deduct' | 'set'>('add')
  const [adjustQty, setAdjustQty] = useState<number>(10)
  const [adjustReserved, setAdjustReserved] = useState<number>(0)
  const [adjustCost, setAdjustCost] = useState<number>(0)
  const [adjustRetail, setAdjustRetail] = useState<number>(0)
  const [adjustReorder, setAdjustReorder] = useState<number>(15)
  const [adjustMinStock, setAdjustMinStock] = useState<number>(10)
  const [adjustReason, setAdjustReason] = useState('Physical Shelf Count Verification')
  const [isSavingAdjust, setIsSavingAdjust] = useState(false)

  const showToast = (text: string, type: 'success' | 'info' | 'error' = 'success') => {
    setToast({ text, type })
    setTimeout(() => setToast(null), 3500)
  }

  useEffect(() => {
    void Promise.resolve().then(() => {
      if (mode === 'low') {
        setStockLevelTab('low_stock')
        setActiveViewTab('register')
      } else if (mode === 'valuation') {
        setActiveViewTab('valuation')
      }
    })
  }, [mode])

  useEffect(() => {
    void Promise.resolve().then(() => {
      if (urlBranch) setBranch(urlBranch)
      if (urlWarehouse) setWarehouse(urlWarehouse)
      if (urlLocation) setLocation(urlLocation)
    })
  }, [urlBranch, urlWarehouse, urlLocation])

  // Debounce search input so typing filters automatically
  useEffect(() => {
    const timer = setTimeout(() => {
      setAppliedSearch(searchTerm)
      setPage(1)
    }, 250)
    return () => clearTimeout(timer)
  }, [searchTerm])

  // ── Permissions ────────────────────────────────────────────────────────────
  const userPermissions = useAuthStore(s => s.user?.permissions)
  const canCost = showCostColumns
  const canExport = userPermissions?.includes(permissions.inventoryExport) ?? true
  const canPurchase = userPermissions?.includes(permissions.purchasesCreate) ?? true
  const canSale = userPermissions?.includes(permissions.salesCreate) ?? true

  // ── Lookups ────────────────────────────────────────────────────────────────
  const branches = useQuery({
    queryKey: ['lookup', 'branches'],
    queryFn: () => listLookup('branches'),
  })

  const effectiveBranch = branch || currentBranchId || branches.data?.[0]?.value || ''

  const warehouses = useQuery({
    queryKey: ['lookup', 'warehouses', effectiveBranch],
    queryFn: () => listLookup('warehouses', 'name', effectiveBranch ? { branch_id: effectiveBranch, is_active: true } : { is_active: true }),
  })

  const locations = useQuery({
    queryKey: ['lookup', 'locations', warehouse],
    queryFn: () => listLookup('stock_locations', 'name', warehouse ? { warehouse_id: warehouse, is_active: true } : { is_active: true }),
  })

  const categories = useQuery({
    queryKey: ['lookup', 'categories'],
    queryFn: () => listLookup('categories', 'name', { is_active: true }),
  })

  const brands = useQuery({
    queryKey: ['lookup', 'brands'],
    queryFn: () => listLookup('brands', 'name', { is_active: true }),
  })

  // ── Stock Query ────────────────────────────────────────────────────────────
  const pageSize = 40
  const [sortBy, sortDirection] = sort.split(':')
  const isLowStockQuery = mode === 'low' && stockLevelTab === 'low_stock'

  const filters = {
    search: appliedSearch,
    branchId: branch || undefined,
    warehouseId: warehouse || undefined,
    locationId: location || undefined,
    categoryId: category || undefined,
    brandId: brand || undefined,
    status: status || undefined,
    lowStock: isLowStockQuery,
    sortBy,
    sortAscending: sortDirection === 'asc',
    page,
    pageSize,
  }

  // Live Supabase Realtime subscription for stock_movements & stock_reservations
  useEffect(() => {
    let client: ReturnType<typeof requireSupabase>
    try {
      client = requireSupabase()
    } catch (err) {
      console.error('Realtime current-stock init failed:', err)
      return
    }
    const channel = client
      .channel('current-stock-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'stock_movements' },
        () => {
          void queryClient.invalidateQueries({ queryKey: ['current-stock'] })
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'stock_reservations' },
        () => {
          void queryClient.invalidateQueries({ queryKey: ['current-stock'] })
        }
      )
      .subscribe()

    return () => {
      void client.removeChannel(channel)
    }
  }, [queryClient])

  const stock = useQuery({
    queryKey: ['current-stock', mode, filters],
    queryFn: () => (isLowStockQuery ? listLowStock(filters) : listCurrentStock(filters)),
    staleTime: 0,
    refetchOnWindowFocus: true,
  })

  const allRows = useMemo(() => stock.data?.rows ?? [], [stock.data?.rows])

  // ── KPI Summary Totals (Computed over all fetched rows) ────────────────────
  const summary = useMemo(() => {
    let onHand = 0
    let available = 0
    let reserved = 0
    let valuation = 0
    let retailValuation = 0
    let inStockCount = 0
    let lowCount = 0
    let outCount = 0
    let reservedItemCount = 0

    for (const r of allRows) {
      const oh = Number(r.quantity_on_hand || 0)
      const av = Number(r.available_quantity || 0)
      const res = Number(r.reserved_quantity ?? (oh - av > 0 ? oh - av : 0))
      const reorder = Number(r.reorder_level || 15)
      onHand += oh
      available += av
      reserved += res
      valuation += Number(r.inventory_value ?? oh * Number(r.weighted_average_cost || 0))
      retailValuation += oh * Number(r.retail_price || 0)

      if (av > 0) inStockCount++
      if (av <= 0) outCount++
      if (r.low_stock || (r.shortage_quantity && Number(r.shortage_quantity) > 0) || (reorder > 0 && av <= reorder)) {
        lowCount++
      }
      if (res > 0) reservedItemCount++
    }

    const unrealizedProfit = Math.max(0, retailValuation - valuation)
    const overallMarginPct = retailValuation > 0 ? ((unrealizedProfit / retailValuation) * 100).toFixed(1) : '0.0'

    return {
      totalRecords: stock.data?.count ?? allRows.length,
      onHand,
      available,
      reserved,
      valuation,
      retailValuation,
      unrealizedProfit,
      overallMarginPct,
      inStockCount,
      lowCount,
      outCount,
      reservedItemCount,
    }
  }, [allRows, stock.data?.count])

  // Filter rows locally by selected Stock Level Tab
  const displayedRows = useMemo(() => {
    if (stockLevelTab === 'in_stock') {
      return allRows.filter(r => Number(r.available_quantity) > 0)
    }
    if (stockLevelTab === 'low_stock') {
      return allRows.filter(r => {
        const av = Number(r.available_quantity || 0)
        const reorder = Number(r.reorder_level || 15)
        return r.low_stock || (reorder > 0 && av <= reorder)
      })
    }
    if (stockLevelTab === 'out_of_stock') {
      return allRows.filter(r => Number(r.available_quantity) <= 0)
    }
    if (stockLevelTab === 'reserved') {
      return allRows.filter(r => {
        const oh = Number(r.quantity_on_hand || 0)
        const av = Number(r.available_quantity || 0)
        const res = Number(r.reserved_quantity ?? (oh - av > 0 ? oh - av : 0))
        return res > 0
      })
    }
    return allRows
  }, [allRows, stockLevelTab])

  // ── Warehouse & Location Breakdown Aggregation ─────────────────────────────
  const locationBreakdown = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string
        branch_id: string
        branch_name: string
        warehouse_id: string
        warehouse_name: string
        stock_location_id: string
        location_name: string
        skuCount: number
        onHand: number
        reserved: number
        available: number
        lowCount: number
        costValue: number
        retailValue: number
      }
    >()

    for (const r of allRows) {
      const key = `${r.branch_id}:${r.warehouse_id}:${r.stock_location_id}`
      const oh = Number(r.quantity_on_hand || 0)
      const av = Number(r.available_quantity || 0)
      const res = Number(r.reserved_quantity ?? (oh - av > 0 ? oh - av : 0))
      const reorder = Number(r.reorder_level || 15)
      const isLow = r.low_stock || (reorder > 0 && av <= reorder)
      const costVal = Number(r.inventory_value ?? oh * Number(r.weighted_average_cost || 0))
      const retVal = oh * Number(r.retail_price || 0)

      const existing = map.get(key)
      if (existing) {
        existing.skuCount += 1
        existing.onHand += oh
        existing.reserved += res
        existing.available += av
        if (isLow) existing.lowCount += 1
        existing.costValue += costVal
        existing.retailValue += retVal
      } else {
        map.set(key, {
          key,
          branch_id: r.branch_id,
          branch_name: r.branch_name,
          warehouse_id: r.warehouse_id,
          warehouse_name: r.warehouse_name,
          stock_location_id: r.stock_location_id,
          location_name: r.location_name,
          skuCount: 1,
          onHand: oh,
          reserved: res,
          available: av,
          lowCount: isLow ? 1 : 0,
          costValue: costVal,
          retailValue: retVal,
        })
      }
    }
    return Array.from(map.values())
  }, [allRows])

  // ── Category Valuation Breakdown ───────────────────────────────────────────
  const categoryBreakdown = useMemo(() => {
    const map = new Map<
      string,
      {
        category_name: string
        skuCount: number
        onHand: number
        costValue: number
        retailValue: number
      }
    >()
    for (const r of allRows) {
      const cat = r.category_name || 'General Merchandise'
      const oh = Number(r.quantity_on_hand || 0)
      const costVal = Number(r.inventory_value ?? oh * Number(r.weighted_average_cost || 0))
      const retVal = oh * Number(r.retail_price || 0)
      const ex = map.get(cat)
      if (ex) {
        ex.skuCount += 1
        ex.onHand += oh
        ex.costValue += costVal
        ex.retailValue += retVal
      } else {
        map.set(cat, {
          category_name: cat,
          skuCount: 1,
          onHand: oh,
          costValue: costVal,
          retailValue: retVal,
        })
      }
    }
    return Array.from(map.values()).sort((a, b) => b.costValue - a.costValue)
  }, [allRows])

  // ── Open Quick Stock Adjust Modal ──────────────────────────────────────────
  const openQuickAdjust = (row: CurrentStockRow, initialMode: 'add' | 'deduct' | 'set' = 'add') => {
    const oh = Number(row.quantity_on_hand || 0)
    const av = Number(row.available_quantity || 0)
    const res = Number(row.reserved_quantity ?? (oh - av > 0 ? oh - av : 0))
    setQuickAdjustRow(row)
    setAdjustMode(initialMode)
    setAdjustQty(initialMode === 'set' ? oh : 5)
    setAdjustReserved(res)
    setAdjustCost(Number(row.weighted_average_cost || 0))
    setAdjustRetail(Number(row.retail_price || 0))
    setAdjustReorder(Number(row.reorder_level || 15))
    setAdjustMinStock(Number(row.minimum_stock || 10))
    setAdjustReason('Physical Shelf Count Verification')
  }

  const handleSaveQuickAdjust = async () => {
    if (!quickAdjustRow) return
    setIsSavingAdjust(true)
    try {
      const currentOh = Number(quickAdjustRow.quantity_on_hand || 0)
      let newOnHand = currentOh
      if (adjustMode === 'add') newOnHand = currentOh + Math.max(0, Number(adjustQty || 0))
      else if (adjustMode === 'deduct') newOnHand = Math.max(0, currentOh - Math.max(0, Number(adjustQty || 0)))
      else newOnHand = Math.max(0, Number(adjustQty || 0))

      const newReserved = Math.max(0, Number(adjustReserved || 0))
      const newAvailable = Math.max(0, newOnHand - newReserved)
      const newCost = Math.max(0, Number(adjustCost || 0))
      const newRetail = Math.max(0, Number(adjustRetail || 0))
      const newReorder = Math.max(0, Number(adjustReorder || 0))
      const newMin = Math.max(0, Number(adjustMinStock || 0))

      const key = `${quickAdjustRow.stock_location_id}:${quickAdjustRow.product_variant_id}`
      saveStockBalanceOverride({
        key,
        quantity_on_hand: newOnHand,
        reserved_quantity: newReserved,
        available_quantity: newAvailable,
        weighted_average_cost: newCost,
        retail_price: newRetail,
        reorder_level: newReorder,
        minimum_stock: newMin,
        branch_id: quickAdjustRow.branch_id,
        branch_name: quickAdjustRow.branch_name,
        warehouse_id: quickAdjustRow.warehouse_id,
        warehouse_name: quickAdjustRow.warehouse_name,
        stock_location_id: quickAdjustRow.stock_location_id,
        location_name: quickAdjustRow.location_name,
        updated_at: new Date().toISOString(),
        last_reason: adjustReason,
      })

      const delta = Math.abs(newOnHand - currentOh)
      if (delta > 0) {
        const docType =
          adjustMode === 'set'
            ? 'stock_count'
            : newOnHand > currentOh
              ? 'stock_adjustment_in'
              : 'stock_adjustment_out'
        void postStockAdjustmentImmediate({
          branch_id: quickAdjustRow.branch_id,
          warehouse_id: quickAdjustRow.warehouse_id,
          document_type: docType,
          document_date: new Date().toISOString().slice(0, 10),
          reason: adjustReason || 'Quick Stock Adjustment from Current Stock Register',
          notes: `Updated ${quickAdjustRow.sku} (${currentOh} -> ${newOnHand} units)`,
          items: [
            {
              product_variant_id: quickAdjustRow.product_variant_id,
              source_location_id: quickAdjustRow.stock_location_id,
              quantity: delta,
              unit_cost: newCost,
              expected_quantity: currentOh,
              counted_quantity: newOnHand,
              remarks: adjustReason,
            },
          ],
        }).catch(() => {})
      }

      void logSystemAction({
        branchId: quickAdjustRow.branch_id,
        eventType: 'other',
        severity: 'info',
        targetTable: 'current_stock',
        action: 'quick_stock_adjusted',
        title: `Stock Updated: ${quickAdjustRow.product_name} (${quickAdjustRow.sku})`,
        details: {
          sku: quickAdjustRow.sku,
          previous_on_hand: currentOh,
          new_on_hand: newOnHand,
          new_available: newAvailable,
          reason: adjustReason,
        },
      })

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['current-stock'] }),
        queryClient.invalidateQueries({ queryKey: ['pos-products'] }),
        queryClient.invalidateQueries({ queryKey: ['pos-product-autocomplete'] }),
        queryClient.invalidateQueries({ queryKey: ['pos-search-modal'] }),
        queryClient.invalidateQueries({ queryKey: ['products-emark-list'] }),
        queryClient.invalidateQueries({ queryKey: ['products'] }),
        queryClient.invalidateQueries({ queryKey: ['purchase-products'] }),
        queryClient.invalidateQueries({ queryKey: ['purchase-stock'] }),
      ])
      showToast(
        `Updated ${quickAdjustRow.product_name} (${quickAdjustRow.sku}): On-Hand ${newOnHand} | Available ${newAvailable}`,
        'success'
      )
      setQuickAdjustRow(null)
    } finally {
      setIsSavingAdjust(false)
    }
  }

  const handleCopyCode = (code: string) => {
    void navigator.clipboard?.writeText(code)
    setCopiedSku(code)
    showToast(`Copied "${code}" to clipboard`, 'info')
    setTimeout(() => setCopiedSku(null), 2000)
  }

  const resetAllFilters = () => {
    setSearchTerm('')
    setAppliedSearch('')
    setBranch('')
    setWarehouse('')
    setLocation('')
    setCategory('')
    setBrand('')
    setStatus('')
    setStockLevelTab('all')
    setSort('product_name:asc')
    setPage(1)
    showToast('Reset all stock filters', 'info')
  }

  // ── CSV Export ─────────────────────────────────────────────────────────────
  const exportPage = () => {
    const rows = displayedRows
    const keys = [
      'product_code',
      'product_name',
      'category_name',
      'variant_name',
      'sku',
      'barcode',
      'branch_name',
      'warehouse_name',
      'location_name',
      'quantity_on_hand',
      'reserved_quantity',
      'available_quantity',
      'reorder_level',
      'retail_price',
      'weighted_average_cost',
      'inventory_value',
    ]
    const header = [
      'Product Code',
      'Product Name',
      'Category',
      'Variant',
      'SKU',
      'Barcode',
      'Branch',
      'Warehouse',
      'Location',
      'On Hand',
      'Reserved',
      'Available',
      'Reorder Level',
      'Retail Price (LKR)',
      'Weighted Avg Cost (LKR)',
      'Inventory Value (LKR)',
    ]
    const csv = [
      header.join(','),
      ...rows.map(row => keys.map(key => JSON.stringify(row[key as keyof CurrentStockRow] ?? '')).join(',')),
    ].join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `current-stock-details-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
    showToast(`Exported ${rows.length} stock records to CSV`, 'success')
  }

  const totalCount = stock.data?.count ?? displayedRows.length
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize))

  const hasActiveFilters = Boolean(
    appliedSearch || branch || warehouse || location || category || brand || status || stockLevelTab !== 'all'
  )

  return (
    <div
      style={{
        background: 'radial-gradient(circle at 50% 20%, #0e3b37 0%, #082321 55%, #031413 100%)',
        minHeight: 'calc(100vh - 80px)',
        color: '#e2e8f0',
        padding: '20px 24px',
        borderRadius: '8px',
        boxShadow: 'inset 0 0 40px rgba(0,0,0,0.5)',
        fontFamily: 'Inter, system-ui, sans-serif',
      }}
    >
      {/* ── Toast Notification ──────────────────────────────────────────────── */}
      {toast && (
        <div
          className="no-print"
          style={{
            position: 'fixed',
            bottom: '24px',
            right: '24px',
            zIndex: 10000,
            backgroundColor: toast.type === 'error' ? '#4c0519' : toast.type === 'info' ? '#083344' : '#064e3b',
            border: `1px solid ${toast.type === 'error' ? '#e11d48' : toast.type === 'info' ? '#06b6d4' : '#10b981'}`,
            color: '#ffffff',
            padding: '12px 18px',
            borderRadius: '10px',
            boxShadow: '0 12px 30px rgba(0,0,0,0.5)',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            fontSize: '13px',
            fontWeight: 600,
          }}
        >
          <CheckCircle2 size={16} color="#34d399" />
          <span>{toast.text}</span>
        </div>
      )}

      {/* ── Top Header & Inventory Sub-Nav ──────────────────────────────────── */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          marginBottom: '16px',
          flexWrap: 'wrap',
          gap: '16px',
          borderBottom: '1px solid #144743',
          paddingBottom: '16px',
        }}
        className="no-print"
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0, fontSize: '23px', fontWeight: 800, color: '#ffffff', letterSpacing: '-0.01em' }}>
              {mode === 'low'
                ? 'Low Stock & Reorder Alert Register'
                : mode === 'valuation'
                  ? 'Inventory Valuation & Margin Analysis'
                  : 'Current Stock Details'}
            </h2>
            <span
              style={{
                fontSize: '11px',
                fontWeight: 700,
                padding: '3px 10px',
                borderRadius: '12px',
                backgroundColor: '#0e3b37',
                color: '#38d4c5',
                border: '1px solid #164e48',
              }}
            >
              Live Multi-Warehouse Ledger
            </span>
          </div>
          <p style={{ margin: '4px 0 0', fontSize: '12.5px', color: '#7aa5a0' }}>
            Real-time physical on-hand quantities, reserved allocations, weighted average cost valuation, and automated reorder triggers
          </p>

          {/* Primary Action Toolbar */}
          <div style={{ marginTop: '12px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => {
                const target = displayedRows[0] || allRows[0]
                if (target) openQuickAdjust(target, 'add')
                else navigate('/inventory/opening-stock')
              }}
              style={{
                backgroundColor: '#00b4d8',
                color: '#ffffff',
                border: 'none',
                borderRadius: '6px',
                padding: '8px 15px',
                fontWeight: 800,
                fontSize: '12px',
                letterSpacing: '0.03em',
                cursor: 'pointer',
                boxShadow: '0 2px 8px rgba(0, 180, 216, 0.35)',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <PlusCircle size={14} />
              QUICK STOCK UPDATE
            </button>

            {canPurchase && (
              <button
                type="button"
                onClick={() => navigate('/purchases/new')}
                style={{
                  backgroundColor: '#0d9488',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '6px',
                  padding: '8px 14px',
                  fontWeight: 700,
                  fontSize: '12px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <Package size={14} />
                New Purchase (GRN)
              </button>
            )}

            <button
              type="button"
              onClick={() => navigate('/inventory/stock-adjustment')}
              style={{
                backgroundColor: '#7c3aed',
                color: '#ffffff',
                border: 'none',
                borderRadius: '6px',
                padding: '8px 14px',
                fontWeight: 700,
                fontSize: '12px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                boxShadow: '0 2px 8px rgba(124, 58, 237, 0.3)',
              }}
            >
              <SlidersHorizontal size={14} />
              Count Reconciliation
            </button>

            <button
              type="button"
              onClick={() => navigate('/inventory/stock-movement')}
              style={{
                backgroundColor: '#0c2e2a',
                border: '1px solid #164e48',
                color: '#38d4c5',
                borderRadius: '6px',
                padding: '8px 14px',
                fontWeight: 600,
                fontSize: '12px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <History size={14} />
              Movement History
            </button>

            {canSale && (
              <button
                type="button"
                onClick={() => navigate('/sales/pos')}
                style={{
                  backgroundColor: '#0e7472',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '6px',
                  padding: '8px 14px',
                  fontWeight: 700,
                  fontSize: '12px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <ShoppingCart size={14} />
                POS Sale
              </button>
            )}

            {canExport && (
              <button
                type="button"
                onClick={exportPage}
                disabled={!displayedRows.length}
                style={{
                  backgroundColor: '#0c2e2a',
                  border: '1px solid #164e48',
                  color: '#ffffff',
                  borderRadius: '6px',
                  padding: '8px 14px',
                  fontWeight: 600,
                  fontSize: '12px',
                  cursor: !displayedRows.length ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  opacity: !displayedRows.length ? 0.5 : 1,
                }}
              >
                <Download size={14} />
                Export CSV
              </button>
            )}

            <button
              type="button"
              onClick={() => setPrintModalOpen(true)}
              style={{
                backgroundColor: '#059669',
                color: '#ffffff',
                border: 'none',
                borderRadius: '6px',
                padding: '8px 16px',
                fontWeight: 700,
                fontSize: '12px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                boxShadow: '0 2px 8px rgba(5, 150, 105, 0.3)',
              }}
            >
              <Printer size={14} />
              PRINT STOCK REPORT
            </button>
          </div>
        </div>

        {/* Module Sub-Navigation Pills */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          <Link
            to="/inventory/products"
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              fontSize: '11.5px',
              fontWeight: 600,
              color: '#5eead4',
              backgroundColor: 'rgba(4, 28, 25, 0.7)',
              border: '1px solid #164e48',
              textDecoration: 'none',
            }}
          >
            Product Details
          </Link>
          <span
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              fontSize: '11.5px',
              fontWeight: 800,
              color: '#ffffff',
              backgroundColor: '#0d9488',
              border: '1px solid #2dd4bf',
            }}
          >
            Current Stock
          </span>
          <Link
            to="/inventory/stock-locations"
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              fontSize: '11.5px',
              fontWeight: 600,
              color: '#5eead4',
              backgroundColor: 'rgba(4, 28, 25, 0.7)',
              border: '1px solid #164e48',
              textDecoration: 'none',
            }}
          >
            Locations
          </Link>
          <Link
            to="/inventory/opening-stock"
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              fontSize: '11.5px',
              fontWeight: 600,
              color: '#5eead4',
              backgroundColor: 'rgba(4, 28, 25, 0.7)',
              border: '1px solid #164e48',
              textDecoration: 'none',
            }}
          >
            Opening Stock
          </Link>
          <Link
            to="/inventory/stock-transfer"
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              fontSize: '11.5px',
              fontWeight: 600,
              color: '#5eead4',
              backgroundColor: 'rgba(4, 28, 25, 0.7)',
              border: '1px solid #164e48',
              textDecoration: 'none',
            }}
          >
            Stock Transfer
          </Link>
          <Link
            to="/inventory/generate-barcode"
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              fontSize: '11.5px',
              fontWeight: 600,
              color: '#5eead4',
              backgroundColor: 'rgba(4, 28, 25, 0.7)',
              border: '1px solid #164e48',
              textDecoration: 'none',
            }}
          >
            Label Designer
          </Link>
        </div>
      </div>

      {/* ── 6 Executive KPI Cards (Click to Filter) ─────────────────────────── */}
      <div
        className="no-print"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))',
          gap: '12px',
          marginBottom: '18px',
        }}
      >
        <div
          onClick={() => {
            setStockLevelTab('all')
            setActiveViewTab('register')
          }}
          style={{
            backgroundColor: '#041c19',
            border: stockLevelTab === 'all' ? '1px solid #2dd4bf' : '1px solid #144743',
            borderRadius: '8px',
            padding: '13px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            cursor: 'pointer',
            boxShadow: '0 4px 12px rgba(0,0,0,0.25)',
          }}
        >
          <div style={{ padding: '10px', borderRadius: '8px', backgroundColor: '#09332e', color: '#38d4c5' }}>
            <Package size={20} />
          </div>
          <div>
            <div style={{ fontSize: '10px', color: '#38d4c5', fontWeight: 800, letterSpacing: '0.05em', textTransform: 'uppercase' }}>
              Total Active SKUs
            </div>
            <div style={{ fontSize: '20px', fontWeight: 900, color: '#ffffff', marginTop: '2px' }}>
              {summary.totalRecords}
            </div>
            <div style={{ fontSize: '10px', color: '#7aa5a0' }}>{locationBreakdown.length} Storage Bins</div>
          </div>
        </div>

        <div
          onClick={() => {
            setStockLevelTab('all')
            setActiveViewTab('locations')
          }}
          style={{
            backgroundColor: '#041c19',
            border: activeViewTab === 'locations' ? '1px solid #00b4d8' : '1px solid #144743',
            borderRadius: '8px',
            padding: '13px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            cursor: 'pointer',
            boxShadow: '0 4px 12px rgba(0,0,0,0.25)',
          }}
        >
          <div style={{ padding: '10px', borderRadius: '8px', backgroundColor: '#082f49', color: '#38bdf8' }}>
            <Layers size={20} />
          </div>
          <div>
            <div style={{ fontSize: '10px', color: '#38bdf8', fontWeight: 800, letterSpacing: '0.05em', textTransform: 'uppercase' }}>
              Physical On Hand
            </div>
            <div style={{ fontSize: '20px', fontWeight: 900, color: '#ffffff', marginTop: '2px' }}>
              {summary.onHand.toLocaleString()}
            </div>
            <div style={{ fontSize: '10px', color: '#7aa5a0' }}>Total physical units</div>
          </div>
        </div>

        <div
          onClick={() => {
            setStockLevelTab('in_stock')
            setActiveViewTab('register')
          }}
          style={{
            backgroundColor: '#041c19',
            border: stockLevelTab === 'in_stock' ? '1px solid #34d399' : '1px solid #144743',
            borderRadius: '8px',
            padding: '13px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            cursor: 'pointer',
            boxShadow: '0 4px 12px rgba(0,0,0,0.25)',
          }}
        >
          <div style={{ padding: '10px', borderRadius: '8px', backgroundColor: '#064e3b', color: '#34d399' }}>
            <CheckCircle2 size={20} />
          </div>
          <div>
            <div style={{ fontSize: '10px', color: '#34d399', fontWeight: 800, letterSpacing: '0.05em', textTransform: 'uppercase' }}>
              Available for Sale
            </div>
            <div style={{ fontSize: '20px', fontWeight: 900, color: '#34d399', marginTop: '2px' }}>
              {summary.available.toLocaleString()}
            </div>
            <div style={{ fontSize: '10px', color: '#7aa5a0' }}>{summary.inStockCount} SKUs ready to sell</div>
          </div>
        </div>

        <div
          onClick={() => {
            setStockLevelTab('reserved')
            setActiveViewTab('register')
          }}
          style={{
            backgroundColor: '#041c19',
            border: stockLevelTab === 'reserved' ? '1px solid #fb923c' : '1px solid #144743',
            borderRadius: '8px',
            padding: '13px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            cursor: 'pointer',
            boxShadow: '0 4px 12px rgba(0,0,0,0.25)',
          }}
        >
          <div style={{ padding: '10px', borderRadius: '8px', backgroundColor: '#431407', color: '#fb923c' }}>
            <Clock size={20} />
          </div>
          <div>
            <div style={{ fontSize: '10px', color: '#fb923c', fontWeight: 800, letterSpacing: '0.05em', textTransform: 'uppercase' }}>
              Reserved / Committed
            </div>
            <div style={{ fontSize: '20px', fontWeight: 900, color: '#fb923c', marginTop: '2px' }}>
              {summary.reserved.toLocaleString()}
            </div>
            <div style={{ fontSize: '10px', color: '#7aa5a0' }}>{summary.reservedItemCount} SKUs with holds</div>
          </div>
        </div>

        <div
          onClick={() => {
            setStockLevelTab('low_stock')
            setActiveViewTab('register')
          }}
          style={{
            backgroundColor: '#041c19',
            border: stockLevelTab === 'low_stock' ? '1px solid #fcd34d' : '1px solid #144743',
            borderRadius: '8px',
            padding: '13px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            cursor: 'pointer',
            boxShadow: '0 4px 12px rgba(0,0,0,0.25)',
          }}
        >
          <div style={{ padding: '10px', borderRadius: '8px', backgroundColor: '#451a03', color: '#fcd34d' }}>
            <AlertTriangle size={20} />
          </div>
          <div>
            <div style={{ fontSize: '10px', color: '#fcd34d', fontWeight: 800, letterSpacing: '0.05em', textTransform: 'uppercase' }}>
              Low / Depleted Alerts
            </div>
            <div style={{ fontSize: '20px', fontWeight: 900, color: '#fcd34d', marginTop: '2px' }}>
              {summary.lowCount} <span style={{ fontSize: '12px', color: '#f87171' }}>({summary.outCount} Out)</span>
            </div>
            <div style={{ fontSize: '10px', color: '#7aa5a0' }}>Below reorder threshold</div>
          </div>
        </div>

        <div
          onClick={() => setActiveViewTab('valuation')}
          style={{
            backgroundColor: '#041c19',
            border: activeViewTab === 'valuation' ? '1px solid #38d4c5' : '1px solid #144743',
            borderRadius: '8px',
            padding: '13px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            cursor: 'pointer',
            boxShadow: '0 4px 12px rgba(0,0,0,0.25)',
          }}
        >
          <div style={{ padding: '10px', borderRadius: '8px', backgroundColor: '#09332e', color: '#38d4c5' }}>
            <TrendingUp size={20} />
          </div>
          <div>
            <div style={{ fontSize: '10px', color: '#38d4c5', fontWeight: 800, letterSpacing: '0.05em', textTransform: 'uppercase' }}>
              Stock Cost Valuation
            </div>
            <div style={{ fontSize: '15px', fontWeight: 900, color: '#ffffff', marginTop: '2px' }}>
              {canCost ? formatLkr(summary.valuation) : formatLkr(summary.retailValuation)}
            </div>
            <div style={{ fontSize: '10px', color: '#34d399', fontWeight: 600 }}>
              Retail: {formatLkr(summary.retailValuation)} ({summary.overallMarginPct}% Margin)
            </div>
          </div>
        </div>
      </div>

      {/* ── View Mode Tabs + Stock Level Filter Pills ───────────────────────── */}
      <div
        className="no-print"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
          marginBottom: '14px',
          backgroundColor: '#041c19',
          border: '1px solid #144743',
          borderRadius: '8px',
          padding: '10px 14px',
        }}
      >
        {/* Left: View Mode Tabs */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => setActiveViewTab('register')}
            style={{
              backgroundColor: activeViewTab === 'register' ? '#0d9488' : '#082925',
              color: activeViewTab === 'register' ? '#ffffff' : '#94a3b8',
              border: `1px solid ${activeViewTab === 'register' ? '#2dd4bf' : '#164e48'}`,
              borderRadius: '6px',
              padding: '7px 14px',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <Boxes size={14} />
            Master Stock Register ({displayedRows.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveViewTab('locations')}
            style={{
              backgroundColor: activeViewTab === 'locations' ? '#0d9488' : '#082925',
              color: activeViewTab === 'locations' ? '#ffffff' : '#94a3b8',
              border: `1px solid ${activeViewTab === 'locations' ? '#2dd4bf' : '#164e48'}`,
              borderRadius: '6px',
              padding: '7px 14px',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <Warehouse size={14} />
            Warehouse & Bin Breakdown ({locationBreakdown.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveViewTab('valuation')}
            style={{
              backgroundColor: activeViewTab === 'valuation' ? '#0d9488' : '#082925',
              color: activeViewTab === 'valuation' ? '#ffffff' : '#94a3b8',
              border: `1px solid ${activeViewTab === 'valuation' ? '#2dd4bf' : '#164e48'}`,
              borderRadius: '6px',
              padding: '7px 14px',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <DollarSign size={14} />
            Valuation & Margin Analysis
          </button>
        </div>

        {/* Right: Quick Stock Level Filter Pills */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          {[
            { id: 'all', label: `All (${allRows.length})`, color: '#38d4c5' },
            { id: 'in_stock', label: `In Stock (${summary.inStockCount})`, color: '#34d399' },
            { id: 'low_stock', label: `Low Stock (${summary.lowCount})`, color: '#fcd34d' },
            { id: 'out_of_stock', label: `Out of Stock (${summary.outCount})`, color: '#f87171' },
            { id: 'reserved', label: `Reserved (${summary.reservedItemCount})`, color: '#fb923c' },
          ].map(pill => {
            const active = stockLevelTab === pill.id
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => {
                  setStockLevelTab(pill.id as Parameters<typeof setStockLevelTab>[0])
                  setPage(1)
                }}
                style={{
                  backgroundColor: active ? 'rgba(20, 184, 166, 0.22)' : '#072421',
                  color: active ? '#ffffff' : pill.color,
                  border: `1px solid ${active ? pill.color : '#164e48'}`,
                  borderRadius: '20px',
                  padding: '5px 12px',
                  fontSize: '11px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {pill.label}
              </button>
            )
          })}

          <button
            type="button"
            onClick={() => setShowCostColumns(v => !v)}
            style={{
              backgroundColor: showCostColumns ? '#09332e' : '#1e293b',
              color: showCostColumns ? '#5eead4' : '#94a3b8',
              border: '1px solid #164e48',
              borderRadius: '6px',
              padding: '5px 10px',
              fontSize: '11px',
              fontWeight: 700,
              cursor: 'pointer',
              marginLeft: '4px',
            }}
            title="Toggle Cost & Margin Valuation Columns"
          >
            {showCostColumns ? 'Cost & Margin: ON' : 'Cost & Margin: OFF'}
          </button>
        </div>
      </div>

      {/* ── Filter Bar (Dropdowns + Search) ─────────────────────────────────── */}
      <div
        className="no-print"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          flexWrap: 'wrap',
          marginBottom: '16px',
          backgroundColor: '#041c19',
          border: '1px solid #144743',
          borderRadius: '8px',
          padding: '12px 14px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {/* Branch Dropdown */}
          <select
            value={branch}
            onChange={(e) => {
              setBranch(e.target.value)
              setWarehouse('')
              setLocation('')
              setPage(1)
            }}
            style={{
              backgroundColor: '#0c2e2a',
              border: '1px solid #164e48',
              borderRadius: '6px',
              color: '#ffffff',
              padding: '7px 11px',
              fontSize: '12.5px',
              outline: 'none',
              cursor: 'pointer',
            }}
          >
            <option value="" style={{ backgroundColor: '#041c19', color: '#ffffff' }}>All Branches</option>
            {branches.data?.map((b) => (
              <option key={b.value} value={b.value} style={{ backgroundColor: '#041c19', color: '#ffffff' }}>
                {b.label}
              </option>
            ))}
          </select>

          {/* Warehouse Dropdown */}
          <select
            value={warehouse}
            onChange={(e) => {
              setWarehouse(e.target.value)
              setLocation('')
              setPage(1)
            }}
            style={{
              backgroundColor: '#0c2e2a',
              border: '1px solid #164e48',
              borderRadius: '6px',
              color: '#ffffff',
              padding: '7px 11px',
              fontSize: '12.5px',
              outline: 'none',
              cursor: 'pointer',
            }}
          >
            <option value="" style={{ backgroundColor: '#041c19', color: '#ffffff' }}>All Warehouses</option>
            {warehouses.data?.map((w) => (
              <option key={w.value} value={w.value} style={{ backgroundColor: '#041c19', color: '#ffffff' }}>
                {w.label}
              </option>
            ))}
          </select>

          {/* Location Dropdown */}
          <select
            value={location}
            onChange={(e) => {
              setLocation(e.target.value)
              setPage(1)
            }}
            style={{
              backgroundColor: '#0c2e2a',
              border: '1px solid #164e48',
              borderRadius: '6px',
              color: '#ffffff',
              padding: '7px 11px',
              fontSize: '12.5px',
              outline: 'none',
              cursor: 'pointer',
            }}
          >
            <option value="" style={{ backgroundColor: '#041c19', color: '#ffffff' }}>All Bin Locations</option>
            {locations.data?.map((l) => (
              <option key={l.value} value={l.value} style={{ backgroundColor: '#041c19', color: '#ffffff' }}>
                {l.label}
              </option>
            ))}
          </select>

          {/* Category Dropdown */}
          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value)
              setPage(1)
            }}
            style={{
              backgroundColor: '#0c2e2a',
              border: '1px solid #164e48',
              borderRadius: '6px',
              color: '#ffffff',
              padding: '7px 11px',
              fontSize: '12.5px',
              outline: 'none',
              cursor: 'pointer',
            }}
          >
            <option value="" style={{ backgroundColor: '#041c19', color: '#ffffff' }}>All Categories</option>
            {categories.data?.map((c) => (
              <option key={c.value} value={c.value} style={{ backgroundColor: '#041c19', color: '#ffffff' }}>
                {c.label}
              </option>
            ))}
          </select>

          {/* Brand Dropdown */}
          <select
            value={brand}
            onChange={(e) => {
              setBrand(e.target.value)
              setPage(1)
            }}
            style={{
              backgroundColor: '#0c2e2a',
              border: '1px solid #164e48',
              borderRadius: '6px',
              color: '#ffffff',
              padding: '7px 11px',
              fontSize: '12.5px',
              outline: 'none',
              cursor: 'pointer',
            }}
          >
            <option value="" style={{ backgroundColor: '#041c19', color: '#ffffff' }}>All Brands</option>
            {brands.data?.map((b) => (
              <option key={b.value} value={b.value} style={{ backgroundColor: '#041c19', color: '#ffffff' }}>
                {b.label}
              </option>
            ))}
          </select>

          {/* Status Dropdown */}
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value)
              setPage(1)
            }}
            style={{
              backgroundColor: '#0c2e2a',
              border: '1px solid #164e48',
              borderRadius: '6px',
              color: '#ffffff',
              padding: '7px 11px',
              fontSize: '12.5px',
              outline: 'none',
              cursor: 'pointer',
            }}
          >
            <option value="" style={{ backgroundColor: '#041c19', color: '#ffffff' }}>All Product Statuses</option>
            <option value="active" style={{ backgroundColor: '#041c19', color: '#ffffff' }}>Active</option>
            <option value="inactive" style={{ backgroundColor: '#041c19', color: '#ffffff' }}>Inactive</option>
            <option value="discontinued" style={{ backgroundColor: '#041c19', color: '#ffffff' }}>Discontinued</option>
          </select>

          {/* Sort Dropdown */}
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value)
              setPage(1)
            }}
            style={{
              backgroundColor: '#0c2e2a',
              border: '1px solid #164e48',
              borderRadius: '6px',
              color: '#ffffff',
              padding: '7px 11px',
              fontSize: '12.5px',
              outline: 'none',
              cursor: 'pointer',
            }}
          >
            <option value="product_name:asc" style={{ backgroundColor: '#041c19', color: '#ffffff' }}>Sort: Product A–Z</option>
            <option value="product_name:desc" style={{ backgroundColor: '#041c19', color: '#ffffff' }}>Sort: Product Z–A</option>
            <option value="quantity_on_hand:desc" style={{ backgroundColor: '#041c19', color: '#ffffff' }}>On Hand: High → Low</option>
            <option value="available_quantity:desc" style={{ backgroundColor: '#041c19', color: '#ffffff' }}>Available: High → Low</option>
            <option value="available_quantity:asc" style={{ backgroundColor: '#041c19', color: '#ffffff' }}>Available: Low → High</option>
            <option value="retail_price:desc" style={{ backgroundColor: '#041c19', color: '#ffffff' }}>Retail Price: High → Low</option>
            <option value="inventory_value:desc" style={{ backgroundColor: '#041c19', color: '#ffffff' }}>Valuation: High → Low</option>
          </select>
        </div>

        {/* Right: Search + Reset + Refresh */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetAllFilters}
              style={{
                backgroundColor: '#1e293b',
                border: '1px solid #334155',
                color: '#cbd5e1',
                borderRadius: '6px',
                padding: '7px 11px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
              }}
            >
              <RotateCcw size={13} />
              Clear Filters
            </button>
          )}

          <button
            type="button"
            onClick={() => stock.refetch()}
            style={{
              backgroundColor: '#0c2e2a',
              border: '1px solid #164e48',
              color: '#38d4c5',
              borderRadius: '6px',
              padding: '7px 11px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            title="Refresh Live Stock"
          >
            <RefreshCw size={15} className={stock.isFetching ? 'animate-spin' : ''} />
          </button>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              backgroundColor: '#0c2e2a',
              border: '1px solid #164e48',
              borderRadius: '6px',
              overflow: 'hidden',
            }}
          >
            <input
              type="text"
              placeholder="Search code, SKU, barcode, name..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              style={{
                backgroundColor: 'transparent',
                border: 'none',
                color: '#ffffff',
                padding: '7px 12px',
                fontSize: '12.5px',
                width: '220px',
                outline: 'none',
              }}
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                style={{
                  backgroundColor: 'transparent',
                  border: 'none',
                  color: '#94a3b8',
                  padding: '0 6px',
                  cursor: 'pointer',
                }}
              >
                <X size={14} />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setAppliedSearch(searchTerm)
                setPage(1)
              }}
              style={{
                backgroundColor: '#13443e',
                border: 'none',
                color: '#38d4c5',
                padding: '7px 12px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Search size={15} />
            </button>
          </div>
        </div>
      </div>

      {/* ════════════════════════════════════════════════════════════════════════
          VIEW TAB 2: WAREHOUSE & BIN LOCATION BREAKDOWN
         ════════════════════════════════════════════════════════════════════════ */}
      {activeViewTab === 'locations' && (
        <div
          className="no-print"
          style={{
            border: '1px solid #144743',
            borderRadius: '8px',
            overflow: 'hidden',
            backgroundColor: '#041c19',
            marginBottom: '20px',
          }}
        >
          <div
            style={{
              padding: '14px 18px',
              backgroundColor: '#031413',
              borderBottom: '1px solid #144743',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: '#ffffff' }}>
                Multi-Warehouse & Storage Bin Stock Distribution
              </h3>
              <span style={{ fontSize: '11.5px', color: '#7aa5a0' }}>
                Aggregated physical balances, committed allocations, and valuation across active storage locations
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveViewTab('register')}
              style={{
                backgroundColor: '#0d9488',
                color: '#ffffff',
                border: 'none',
                borderRadius: '6px',
                padding: '6px 12px',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Back to SKU Register
            </button>
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '12px' }}>
            <thead>
              <tr
                style={{
                  borderBottom: '1px solid #144743',
                  backgroundColor: '#06211e',
                  color: '#38d4c5',
                  fontWeight: 800,
                  fontSize: '11px',
                  letterSpacing: '0.05em',
                }}
              >
                <th style={{ padding: '12px 14px' }}>BRANCH</th>
                <th style={{ padding: '12px 14px' }}>WAREHOUSE</th>
                <th style={{ padding: '12px 14px' }}>STORAGE BIN LOCATION</th>
                <th style={{ padding: '12px 14px', textAlign: 'right' }}>ACTIVE SKUS</th>
                <th style={{ padding: '12px 14px', textAlign: 'right' }}>ON HAND UNITS</th>
                <th style={{ padding: '12px 14px', textAlign: 'right' }}>RESERVED</th>
                <th style={{ padding: '12px 14px', textAlign: 'right' }}>AVAILABLE</th>
                <th style={{ padding: '12px 14px', textAlign: 'right' }}>LOW STOCK ALERTS</th>
                {canCost && <th style={{ padding: '12px 14px', textAlign: 'right' }}>COST VALUATION</th>}
                <th style={{ padding: '12px 14px', textAlign: 'right' }}>RETAIL VALUE</th>
                <th style={{ padding: '12px 14px', textAlign: 'center' }}>ACTION</th>
              </tr>
            </thead>
            <tbody>
              {locationBreakdown.map((loc) => (
                <tr key={loc.key} style={{ borderBottom: '1px solid #092f2b' }}>
                  <td style={{ padding: '12px 14px', fontWeight: 700, color: '#ffffff' }}>{loc.branch_name}</td>
                  <td style={{ padding: '12px 14px', color: '#cbd5e1' }}>{loc.warehouse_name}</td>
                  <td style={{ padding: '12px 14px' }}>
                    <span
                      style={{
                        backgroundColor: '#09332e',
                        border: '1px solid #164e48',
                        color: '#5eead4',
                        padding: '3px 8px',
                        borderRadius: '6px',
                        fontWeight: 700,
                        fontSize: '11px',
                      }}
                    >
                      {loc.location_name}
                    </span>
                  </td>
                  <td style={{ padding: '12px 14px', textAlign: 'right', fontWeight: 700, fontFamily: 'monospace' }}>
                    {loc.skuCount}
                  </td>
                  <td style={{ padding: '12px 14px', textAlign: 'right', fontWeight: 700, color: '#ffffff', fontFamily: 'monospace' }}>
                    {loc.onHand.toLocaleString()}
                  </td>
                  <td style={{ padding: '12px 14px', textAlign: 'right', color: loc.reserved > 0 ? '#fb923c' : '#64748b', fontWeight: 700, fontFamily: 'monospace' }}>
                    {loc.reserved.toLocaleString()}
                  </td>
                  <td style={{ padding: '12px 14px', textAlign: 'right', color: '#34d399', fontWeight: 800, fontFamily: 'monospace' }}>
                    {loc.available.toLocaleString()}
                  </td>
                  <td style={{ padding: '12px 14px', textAlign: 'right', color: loc.lowCount > 0 ? '#fcd34d' : '#64748b', fontWeight: 700 }}>
                    {loc.lowCount} SKUs
                  </td>
                  {canCost && (
                    <td style={{ padding: '12px 14px', textAlign: 'right', color: '#38d4c5', fontWeight: 700, fontFamily: 'monospace' }}>
                      {formatLkr(loc.costValue)}
                    </td>
                  )}
                  <td style={{ padding: '12px 14px', textAlign: 'right', color: '#ffffff', fontWeight: 700, fontFamily: 'monospace' }}>
                    {formatLkr(loc.retailValue)}
                  </td>
                  <td style={{ padding: '12px 14px', textAlign: 'center' }}>
                    <button
                      type="button"
                      onClick={() => {
                        setAppliedSearch(loc.location_name)
                        setSearchTerm(loc.location_name)
                        setActiveViewTab('register')
                      }}
                      style={{
                        backgroundColor: '#0f766e',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '4px',
                        padding: '5px 10px',
                        fontSize: '11px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      Inspect Bin SKUs
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════════
          VIEW TAB 3: VALUATION & MARGIN ANALYSIS
         ════════════════════════════════════════════════════════════════════════ */}
      {activeViewTab === 'valuation' && (
        <div className="no-print" style={{ display: 'flex', flexDirection: 'column', gap: '16px', marginBottom: '20px' }}>
          {/* Valuation Summary Banner */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: '14px',
            }}
          >
            <div style={{ backgroundColor: '#041c19', border: '1px solid #144743', borderRadius: '8px', padding: '16px' }}>
              <span style={{ fontSize: '11px', color: '#38d4c5', fontWeight: 800, textTransform: 'uppercase' }}>
                Weighted Average Cost Value
              </span>
              <div style={{ fontSize: '22px', fontWeight: 900, color: '#ffffff', marginTop: '6px', fontFamily: 'monospace' }}>
                {formatLkr(summary.valuation)}
              </div>
              <div style={{ fontSize: '11px', color: '#7aa5a0', marginTop: '4px' }}>
                Asset holding cost across {summary.onHand.toLocaleString()} units
              </div>
            </div>

            <div style={{ backgroundColor: '#041c19', border: '1px solid #144743', borderRadius: '8px', padding: '16px' }}>
              <span style={{ fontSize: '11px', color: '#34d399', fontWeight: 800, textTransform: 'uppercase' }}>
                Projected Gross Retail Value
              </span>
              <div style={{ fontSize: '22px', fontWeight: 900, color: '#34d399', marginTop: '6px', fontFamily: 'monospace' }}>
                {formatLkr(summary.retailValuation)}
              </div>
              <div style={{ fontSize: '11px', color: '#7aa5a0', marginTop: '4px' }}>
                Total revenue at current retail price
              </div>
            </div>

            <div style={{ backgroundColor: '#041c19', border: '1px solid #144743', borderRadius: '8px', padding: '16px' }}>
              <span style={{ fontSize: '11px', color: '#fcd34d', fontWeight: 800, textTransform: 'uppercase' }}>
                Unrealized Gross Profit
              </span>
              <div style={{ fontSize: '22px', fontWeight: 900, color: '#fcd34d', marginTop: '6px', fontFamily: 'monospace' }}>
                {formatLkr(summary.unrealizedProfit)}
              </div>
              <div style={{ fontSize: '11px', color: '#7aa5a0', marginTop: '4px' }}>
                Net spread between retail and holding cost
              </div>
            </div>

            <div style={{ backgroundColor: '#041c19', border: '1px solid #144743', borderRadius: '8px', padding: '16px' }}>
              <span style={{ fontSize: '11px', color: '#38bdf8', fontWeight: 800, textTransform: 'uppercase' }}>
                Portfolio Gross Margin %
              </span>
              <div style={{ fontSize: '22px', fontWeight: 900, color: '#38bdf8', marginTop: '6px', fontFamily: 'monospace' }}>
                {summary.overallMarginPct}%
              </div>
              <div style={{ fontSize: '11px', color: '#7aa5a0', marginTop: '4px' }}>
                Weighted portfolio profitability ratio
              </div>
            </div>
          </div>

          {/* Category Valuation Table */}
          <div style={{ border: '1px solid #144743', borderRadius: '8px', overflow: 'hidden', backgroundColor: '#041c19' }}>
            <div style={{ padding: '12px 16px', backgroundColor: '#031413', borderBottom: '1px solid #144743', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 800, color: '#ffffff' }}>
                Valuation & Profitability by Product Category
              </h4>
              <span style={{ fontSize: '11px', color: '#7aa5a0' }}>{categoryBreakdown.length} Categories</span>
            </div>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '12px' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid #144743', backgroundColor: '#06211e', color: '#38d4c5', fontWeight: 800, fontSize: '11px' }}>
                  <th style={{ padding: '10px 14px' }}>CATEGORY</th>
                  <th style={{ padding: '10px 14px', textAlign: 'right' }}>SKUS</th>
                  <th style={{ padding: '10px 14px', textAlign: 'right' }}>ON HAND UNITS</th>
                  <th style={{ padding: '10px 14px', textAlign: 'right' }}>HOLDING COST VALUE</th>
                  <th style={{ padding: '10px 14px', textAlign: 'right' }}>RETAIL VALUATION</th>
                  <th style={{ padding: '10px 14px', textAlign: 'right' }}>UNREALIZED PROFIT</th>
                  <th style={{ padding: '10px 14px', textAlign: 'right' }}>GROSS MARGIN %</th>
                  <th style={{ padding: '10px 14px', textAlign: 'right' }}>PORTFOLIO SHARE</th>
                </tr>
              </thead>
              <tbody>
                {categoryBreakdown.map((cat) => {
                  const profit = Math.max(0, cat.retailValue - cat.costValue)
                  const margin = cat.retailValue > 0 ? ((profit / cat.retailValue) * 100).toFixed(1) : '0.0'
                  const share = summary.valuation > 0 ? ((cat.costValue / summary.valuation) * 100).toFixed(1) : '0.0'
                  return (
                    <tr key={cat.category_name} style={{ borderBottom: '1px solid #092f2b' }}>
                      <td style={{ padding: '10px 14px', fontWeight: 700, color: '#ffffff' }}>{cat.category_name}</td>
                      <td style={{ padding: '10px 14px', textAlign: 'right', fontFamily: 'monospace' }}>{cat.skuCount}</td>
                      <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 700, fontFamily: 'monospace' }}>
                        {cat.onHand.toLocaleString()}
                      </td>
                      <td style={{ padding: '10px 14px', textAlign: 'right', color: '#38d4c5', fontWeight: 700, fontFamily: 'monospace' }}>
                        {formatLkr(cat.costValue)}
                      </td>
                      <td style={{ padding: '10px 14px', textAlign: 'right', color: '#ffffff', fontWeight: 700, fontFamily: 'monospace' }}>
                        {formatLkr(cat.retailValue)}
                      </td>
                      <td style={{ padding: '10px 14px', textAlign: 'right', color: '#34d399', fontWeight: 700, fontFamily: 'monospace' }}>
                        {formatLkr(profit)}
                      </td>
                      <td style={{ padding: '10px 14px', textAlign: 'right', color: '#fcd34d', fontWeight: 800, fontFamily: 'monospace' }}>
                        {margin}%
                      </td>
                      <td style={{ padding: '10px 14px', textAlign: 'right', color: '#94a3b8', fontFamily: 'monospace' }}>
                        {share}%
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════════
          MAIN MASTER STOCK TABLE
         ════════════════════════════════════════════════════════════════════════ */}
      {activeViewTab !== 'locations' && (
        <div
          className="no-print"
          style={{
            border: '1px solid #144743',
            borderRadius: '8px',
            overflow: 'hidden',
            backgroundColor: '#041c19',
          }}
        >
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '12px' }}>
              <thead>
                <tr
                  style={{
                    borderBottom: '1px solid #144743',
                    backgroundColor: '#031413',
                    color: '#38d4c5',
                    fontWeight: 800,
                    letterSpacing: '0.05em',
                    fontSize: '11px',
                  }}
                >
                  <th style={{ padding: '12px 14px', width: '105px' }}>CODE</th>
                  <th style={{ padding: '12px 14px' }}>PRODUCT &amp; CATEGORY</th>
                  <th style={{ padding: '12px 14px' }}>VARIANT / SKU</th>
                  <th style={{ padding: '12px 14px' }}>WAREHOUSE &amp; BIN</th>
                  <th style={{ padding: '12px 14px', textAlign: 'right' }}>ON HAND</th>
                  <th style={{ padding: '12px 14px', textAlign: 'right' }}>RESERVED</th>
                  <th style={{ padding: '12px 14px', textAlign: 'right' }}>AVAILABLE</th>
                  <th style={{ padding: '12px 14px', textAlign: 'right' }}>RETAIL PRICE</th>
                  {canCost && <th style={{ padding: '12px 14px', textAlign: 'right' }}>AVG COST</th>}
                  {canCost && <th style={{ padding: '12px 14px', textAlign: 'right' }}>STOCK VALUE</th>}
                  <th style={{ padding: '12px 14px', width: '110px', textAlign: 'center' }}>STATUS</th>
                  <th style={{ padding: '12px 14px', width: '175px', textAlign: 'center' }}>ACTION</th>
                </tr>
              </thead>
              <tbody>
                {stock.isLoading ? (
                  <tr>
                    <td colSpan={canCost ? 12 : 10} style={{ padding: '40px', textAlign: 'center', color: '#94a3b8' }}>
                      Loading live stock balances...
                    </td>
                  </tr>
                ) : stock.isError ? (
                  <tr>
                    <td colSpan={canCost ? 12 : 10} style={{ padding: '40px', textAlign: 'center', color: '#fda4af' }}>
                      <div style={{ fontWeight: 700, marginBottom: '4px' }}>Failed to load live stock balances</div>
                      <div style={{ fontSize: '12px', opacity: 0.85 }}>
                        {stock.error instanceof Error ? stock.error.message : 'Unexpected database error'}
                      </div>
                    </td>
                  </tr>
                ) : displayedRows.length === 0 ? (
                  <tr>
                    <td colSpan={canCost ? 12 : 10} style={{ padding: '40px', textAlign: 'center', color: '#94a3b8' }}>
                      <div>No stock records found matching current filters.</div>
                      {hasActiveFilters && (
                        <button
                          type="button"
                          onClick={resetAllFilters}
                          style={{
                            marginTop: '10px',
                            backgroundColor: '#0d9488',
                            color: '#ffffff',
                            border: 'none',
                            borderRadius: '6px',
                            padding: '6px 14px',
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          Reset All Filters
                        </button>
                      )}
                    </td>
                  </tr>
                ) : (
                  displayedRows.map((row) => {
                    const available = Number(row.available_quantity || 0)
                    const onHand = Number(row.quantity_on_hand || 0)
                    const reserved = Number(row.reserved_quantity ?? (onHand - available > 0 ? onHand - available : 0))
                    const reorder = Number(row.reorder_level || 15)
                    const isLow = row.low_stock || (reorder > 0 && available <= reorder)
                    const isOut = available <= 0
                    const costPrice = Number(row.weighted_average_cost || 0)
                    const retailPrice = Number(row.retail_price || 0)
                    const rowValuation = Number(row.inventory_value ?? onHand * costPrice)
                    const marginPct =
                      costPrice > 0 && retailPrice > costPrice
                        ? (((retailPrice - costPrice) / retailPrice) * 100).toFixed(0)
                        : null
                    const healthPct = Math.min(100, Math.max(5, Math.round((available / Math.max(1, reorder * 2)) * 100)))

                    return (
                      <tr
                        key={`${row.stock_location_id}-${row.product_variant_id}`}
                        style={{
                          borderBottom: '1px solid #092f2b',
                          transition: 'background-color 0.15s',
                        }}
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#082d29')}
                        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                      >
                        {/* Code */}
                        <td style={{ padding: '12px 14px', fontWeight: 700, color: '#00b4d8', fontFamily: 'monospace' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                            <span
                              onClick={() => setSelectedStockRow(row)}
                              style={{
                                cursor: 'pointer',
                                textDecoration: 'underline',
                                textDecorationColor: 'rgba(0,180,216,0.4)',
                              }}
                              title="Click to inspect live stock specifications"
                            >
                              {row.product_code}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopyCode(row.sku || row.product_code)}
                              style={{
                                background: 'transparent',
                                border: 'none',
                                color: '#64748b',
                                cursor: 'pointer',
                                padding: '2px',
                              }}
                              title="Copy SKU"
                            >
                              {copiedSku === (row.sku || row.product_code) ? (
                                <Check size={11} color="#34d399" />
                              ) : (
                                <Copy size={11} />
                              )}
                            </button>
                          </div>
                        </td>

                        {/* Product Name & Category */}
                        <td style={{ padding: '12px 14px', color: '#ffffff', fontWeight: 600 }}>
                          <div
                            onClick={() => setSelectedStockRow(row)}
                            style={{ cursor: 'pointer' }}
                            title="Click to inspect live stock specifications"
                          >
                            <span style={{ color: '#ffffff' }}>{row.product_name}</span>
                            <div style={{ fontSize: '10.5px', color: '#7aa5a0', marginTop: '2px' }}>
                              {row.category_name || 'General'}
                              {row.brand_name ? ` • ${row.brand_name}` : ''}
                            </div>
                          </div>
                        </td>

                        {/* Variant / SKU */}
                        <td style={{ padding: '12px 14px', color: '#e2e8f0' }}>
                          <div style={{ fontWeight: 500, fontSize: '11.5px' }}>{row.variant_name || 'Standard'}</div>
                          <div style={{ fontSize: '10.5px', color: '#38d4c5', fontFamily: 'monospace', marginTop: '2px' }}>
                            {row.sku}
                            {row.barcode ? ` · ${row.barcode}` : ''}
                          </div>
                        </td>

                        {/* Location */}
                        <td style={{ padding: '12px 14px', color: '#e2e8f0' }}>
                          <div style={{ fontWeight: 600, fontSize: '11.5px' }}>{row.branch_name}</div>
                          <div style={{ fontSize: '10.5px', color: '#94a3b8', marginTop: '2px' }}>
                            {row.warehouse_name} · <span style={{ color: '#5eead4' }}>{row.location_name}</span>
                          </div>
                        </td>

                        {/* On Hand */}
                        <td
                          style={{
                            padding: '12px 14px',
                            textAlign: 'right',
                            fontWeight: 700,
                            color: '#ffffff',
                            fontFamily: 'monospace',
                            fontSize: '13px',
                          }}
                        >
                          {onHand.toFixed(row.decimal_places ?? 0)}
                        </td>

                        {/* Reserved */}
                        <td style={{ padding: '12px 14px', textAlign: 'right', fontFamily: 'monospace' }}>
                          <span
                            style={{
                              fontWeight: 700,
                              fontSize: '12px',
                              color: reserved > 0 ? '#fb923c' : '#64748b',
                            }}
                          >
                            {reserved.toFixed(row.decimal_places ?? 0)}
                          </span>
                        </td>

                        {/* Available + Health Bar */}
                        <td style={{ padding: '12px 14px', textAlign: 'right', fontFamily: 'monospace' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '3px' }}>
                            <span
                              style={{
                                fontWeight: 900,
                                fontSize: '13.5px',
                                color: isOut ? '#f87171' : isLow ? '#fcd34d' : '#34d399',
                              }}
                            >
                              {available.toFixed(row.decimal_places ?? 0)}
                            </span>
                            <div
                              style={{
                                width: '56px',
                                height: '4px',
                                backgroundColor: '#092f2b',
                                borderRadius: '2px',
                                overflow: 'hidden',
                              }}
                              title={`Reorder Level: ${reorder} units`}
                            >
                              <div
                                style={{
                                  width: `${isOut ? 0 : healthPct}%`,
                                  height: '100%',
                                  backgroundColor: isOut ? '#ef4444' : isLow ? '#f59e0b' : '#10b981',
                                }}
                              />
                            </div>
                          </div>
                        </td>

                        {/* Retail Price */}
                        <td
                          style={{
                            padding: '12px 14px',
                            textAlign: 'right',
                            color: '#ffffff',
                            fontWeight: 700,
                            fontFamily: 'monospace',
                          }}
                        >
                          <div>{formatLkr(retailPrice)}</div>
                          {row.wholesale_price && (
                            <div style={{ fontSize: '9.5px', color: '#7aa5a0' }}>
                              WL: {formatLkr(row.wholesale_price)}
                            </div>
                          )}
                        </td>

                        {/* Weighted Avg Cost */}
                        {canCost && (
                          <td
                            style={{
                              padding: '12px 14px',
                              textAlign: 'right',
                              color: '#cbd5e1',
                              fontWeight: 600,
                              fontFamily: 'monospace',
                            }}
                          >
                            <div>{formatLkr(costPrice)}</div>
                            {marginPct && (
                              <div style={{ fontSize: '9.5px', color: '#34d399', fontWeight: 700 }}>
                                {marginPct}% Margin
                              </div>
                            )}
                          </td>
                        )}

                        {/* Stock Value */}
                        {canCost && (
                          <td
                            style={{
                              padding: '12px 14px',
                              textAlign: 'right',
                              color: '#38d4c5',
                              fontWeight: 700,
                              fontFamily: 'monospace',
                            }}
                          >
                            {formatLkr(rowValuation)}
                          </td>
                        )}

                        {/* Status Capsule */}
                        <td style={{ padding: '12px 14px', textAlign: 'center' }}>
                          <span
                            style={{
                              display: 'inline-block',
                              padding: '3px 9px',
                              borderRadius: '12px',
                              fontSize: '10px',
                              fontWeight: 800,
                              letterSpacing: '0.04em',
                              backgroundColor: isOut ? '#7f1d1d' : isLow ? '#78350f' : '#065f46',
                              color: isOut ? '#f87171' : isLow ? '#fcd34d' : '#34d399',
                              border: `1px solid ${isOut ? '#b91c1c' : isLow ? '#b45309' : '#059669'}`,
                            }}
                          >
                            {isOut ? 'OUT OF STOCK' : isLow ? 'LOW STOCK' : 'IN STOCK'}
                          </span>
                          <div style={{ fontSize: '9.5px', color: '#64748b', marginTop: '2px' }}>
                            Min/Reorder: {reorder}
                          </div>
                        </td>

                        {/* Action Buttons */}
                        <td style={{ padding: '12px 14px', textAlign: 'center' }}>
                          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '4px' }}>
                            {/* Quick View Button */}
                            <button
                              type="button"
                              title="Inspect Live Stock Specifications"
                              onClick={() => setSelectedStockRow(row)}
                              style={{
                                backgroundColor: '#0f766e',
                                color: '#ffffff',
                                border: 'none',
                                borderRadius: '4px',
                                padding: '5px 7px',
                                display: 'grid',
                                placeItems: 'center',
                                cursor: 'pointer',
                              }}
                            >
                              <Eye size={13} />
                            </button>

                            {/* Direct Quick Stock Adjustment Modal Trigger */}
                            <button
                              type="button"
                              title="Quick Adjust Stock / Reorder Level"
                              onClick={() => openQuickAdjust(row, 'add')}
                              style={{
                                backgroundColor: '#0284c7',
                                color: '#ffffff',
                                border: 'none',
                                borderRadius: '4px',
                                padding: '5px 7px',
                                display: 'grid',
                                placeItems: 'center',
                                cursor: 'pointer',
                              }}
                            >
                              <SlidersHorizontal size={13} />
                            </button>

                            {/* Print Single SKU Bin Card */}
                            <button
                              type="button"
                              title="Print SKU Bin Card & Valuation Sheet"
                              onClick={() => setBinCardPrintRow(row)}
                              style={{
                                backgroundColor: '#0d9488',
                                color: '#ffffff',
                                border: 'none',
                                borderRadius: '4px',
                                padding: '5px 7px',
                                display: 'grid',
                                placeItems: 'center',
                                cursor: 'pointer',
                              }}
                            >
                              <Printer size={13} />
                            </button>

                            {/* Stock Movement History */}
                            <button
                              type="button"
                              title="View Stock Movement Ledger"
                              onClick={() =>
                                navigate(`/inventory/stock-movement?search=${encodeURIComponent(row.sku || row.product_code)}`)
                              }
                              style={{
                                backgroundColor: '#7c3aed',
                                color: '#ffffff',
                                border: 'none',
                                borderRadius: '4px',
                                padding: '5px 7px',
                                display: 'grid',
                                placeItems: 'center',
                                cursor: 'pointer',
                              }}
                            >
                              <History size={13} />
                            </button>

                            {/* Print Barcode Label (Xprinter XP-246B) */}
                            <button
                              type="button"
                              title="Print Barcode Label (Xprinter XP-246B)"
                              onClick={() => setBarcodePrintRow(row)}
                              style={{
                                backgroundColor: '#0f766e',
                                color: '#ffffff',
                                border: '1px solid #14b8a6',
                                borderRadius: '4px',
                                padding: '5px 7px',
                                display: 'grid',
                                placeItems: 'center',
                                cursor: 'pointer',
                              }}
                            >
                              <Barcode size={13} />
                            </button>

                            {/* Sell in POS */}
                            {canSale && (
                              <button
                                type="button"
                                title="Sell in POS Terminal"
                                onClick={() => navigate('/sales/pos')}
                                style={{
                                  backgroundColor: '#059669',
                                  color: '#ffffff',
                                  border: 'none',
                                  borderRadius: '4px',
                                  padding: '5px 7px',
                                  display: 'grid',
                                  placeItems: 'center',
                                  cursor: 'pointer',
                                }}
                              >
                                <ShoppingCart size={13} />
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

          {/* ── Pagination ────────────────────────────────────────────────────── */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '10px 16px',
              backgroundColor: '#031413',
              borderTop: '1px solid #144743',
              fontSize: '12px',
              color: '#94a3b8',
            }}
          >
            <div>
              Showing <strong>{displayedRows.length}</strong> of <strong>{totalCount}</strong> stock records
            </div>
            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                style={{
                  backgroundColor: page <= 1 ? '#0c2e2a' : '#144743',
                  color: page <= 1 ? '#475569' : '#ffffff',
                  border: 'none',
                  borderRadius: '4px',
                  padding: '5px 12px',
                  cursor: page <= 1 ? 'not-allowed' : 'pointer',
                  fontWeight: 600,
                }}
              >
                Prev
              </button>
              <span style={{ padding: '4px 10px', color: '#38d4c5', fontWeight: 700 }}>
                Page {page} of {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                style={{
                  backgroundColor: page >= totalPages ? '#0c2e2a' : '#144743',
                  color: page >= totalPages ? '#475569' : '#ffffff',
                  border: 'none',
                  borderRadius: '4px',
                  padding: '5px 12px',
                  cursor: page >= totalPages ? 'not-allowed' : 'pointer',
                  fontWeight: 600,
                }}
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════════
          QUICK STOCK ADJUSTMENT & REORDER CONFIGURATION MODAL
         ════════════════════════════════════════════════════════════════════════ */}
      {quickAdjustRow && (() => {
        const currentOh = Number(quickAdjustRow.quantity_on_hand || 0)
        const projectedOh =
          adjustMode === 'add'
            ? currentOh + Math.max(0, Number(adjustQty || 0))
            : adjustMode === 'deduct'
              ? Math.max(0, currentOh - Math.max(0, Number(adjustQty || 0)))
              : Math.max(0, Number(adjustQty || 0))
        const projectedAv = Math.max(0, projectedOh - Math.max(0, Number(adjustReserved || 0)))
        const projectedValue = projectedOh * Math.max(0, Number(adjustCost || 0))

        return (
          <div
            className="no-print"
            style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(0, 0, 0, 0.78)',
              zIndex: 9999,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px',
            }}
            onClick={() => setQuickAdjustRow(null)}
          >
            <div
              style={{
                backgroundColor: '#072421',
                border: '1px solid #164e48',
                borderRadius: '12px',
                width: '660px',
                maxWidth: '96vw',
                maxHeight: '90vh',
                overflowY: 'auto',
                color: '#ffffff',
                boxShadow: '0 20px 50px rgba(0,0,0,0.7)',
              }}
              onClick={e => e.stopPropagation()}
            >
              {/* Header */}
              <div
                style={{
                  padding: '16px 20px',
                  borderBottom: '1px solid #164e48',
                  backgroundColor: '#051b19',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <SlidersHorizontal size={18} color="#38d4c5" />
                    <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>
                      Quick Stock Adjustment &amp; Bin Configuration
                    </h3>
                  </div>
                  <div style={{ fontSize: '12px', color: '#7aa5a0', marginTop: '3px' }}>
                    {quickAdjustRow.product_name} ({quickAdjustRow.sku}) • {quickAdjustRow.location_name}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setQuickAdjustRow(null)}
                  style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer' }}
                >
                  <X size={20} />
                </button>
              </div>

              {/* Body */}
              <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {/* Selector to switch SKU if opened from header */}
                <div>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#38d4c5', marginBottom: '6px', textTransform: 'uppercase' }}>
                    Target SKU &amp; Bin Location
                  </label>
                  <select
                    value={`${quickAdjustRow.stock_location_id}:${quickAdjustRow.product_variant_id}`}
                    onChange={(e) => {
                      const found = allRows.find(
                        r => `${r.stock_location_id}:${r.product_variant_id}` === e.target.value
                      )
                      if (found) openQuickAdjust(found, adjustMode)
                    }}
                    style={{
                      width: '100%',
                      backgroundColor: '#041c19',
                      border: '1px solid #164e48',
                      borderRadius: '6px',
                      color: '#ffffff',
                      padding: '9px 12px',
                      fontSize: '13px',
                    }}
                  >
                    {allRows.map(r => (
                      <option
                        key={`${r.stock_location_id}:${r.product_variant_id}`}
                        value={`${r.stock_location_id}:${r.product_variant_id}`}
                        style={{ backgroundColor: '#041c19' }}
                      >
                        [{r.sku}] {r.product_name} ({r.variant_name}) — On Hand: {r.quantity_on_hand} ({r.location_name})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Mode Buttons */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px' }}>
                  {[
                    { id: 'add', label: 'Add Stock (+)', desc: 'Receive / Surplus In', icon: ArrowUpRight, color: '#10b981' },
                    { id: 'deduct', label: 'Deduct Stock (-)', desc: 'Issue / Shrinkage Out', icon: ArrowDownRight, color: '#f59e0b' },
                    { id: 'set', label: 'Set Exact Count (=)', desc: 'Physical Audit Count', icon: ShieldCheck, color: '#0ea5e9' },
                  ].map(m => {
                    const Icon = m.icon
                    const active = adjustMode === m.id
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setAdjustMode(m.id as Parameters<typeof setAdjustMode>[0])
                          if (m.id === 'set') setAdjustQty(currentOh)
                          else setAdjustQty(5)
                        }}
                        style={{
                          backgroundColor: active ? 'rgba(13, 148, 136, 0.22)' : '#041c19',
                          border: `1.5px solid ${active ? m.color : '#144743'}`,
                          borderRadius: '8px',
                          padding: '10px 12px',
                          color: '#ffffff',
                          textAlign: 'left',
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 800, fontSize: '12.5px', color: active ? m.color : '#ffffff' }}>
                          <Icon size={15} />
                          {m.label}
                        </div>
                        <div style={{ fontSize: '10.5px', color: '#7aa5a0', marginTop: '3px' }}>{m.desc}</div>
                      </button>
                    )
                  })}
                </div>

                {/* Live Balance Comparison */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, 1fr)',
                    gap: '12px',
                    backgroundColor: '#041c19',
                    border: '1px solid #144743',
                    borderRadius: '8px',
                    padding: '12px 14px',
                  }}
                >
                  <div>
                    <span style={{ fontSize: '10px', color: '#7aa5a0', textTransform: 'uppercase', fontWeight: 700 }}>
                      Current On-Hand
                    </span>
                    <div style={{ fontSize: '20px', fontWeight: 900, color: '#cbd5e1', fontFamily: 'monospace' }}>
                      {currentOh}
                    </div>
                  </div>
                  <div>
                    <span style={{ fontSize: '10px', color: '#38d4c5', textTransform: 'uppercase', fontWeight: 700 }}>
                      New On-Hand Balance
                    </span>
                    <div style={{ fontSize: '20px', fontWeight: 900, color: '#ffffff', fontFamily: 'monospace' }}>
                      {projectedOh}
                    </div>
                  </div>
                  <div>
                    <span style={{ fontSize: '10px', color: '#34d399', textTransform: 'uppercase', fontWeight: 700 }}>
                      New Available (Sellable)
                    </span>
                    <div style={{ fontSize: '20px', fontWeight: 900, color: '#34d399', fontFamily: 'monospace' }}>
                      {projectedAv}
                    </div>
                  </div>
                </div>

                {/* Inputs Grid */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#cbd5e1', marginBottom: '5px' }}>
                      {adjustMode === 'set' ? 'Counted Physical Qty' : adjustMode === 'add' ? 'Quantity to Add (+)' : 'Quantity to Deduct (-)'}
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={adjustQty}
                      onChange={e => setAdjustQty(Number(e.target.value))}
                      style={{
                        width: '100%',
                        backgroundColor: '#041c19',
                        border: '1px solid #2dd4bf',
                        borderRadius: '6px',
                        color: '#ffffff',
                        padding: '8px 10px',
                        fontSize: '14px',
                        fontWeight: 800,
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#cbd5e1', marginBottom: '5px' }}>
                      Reserved / Committed Qty
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={adjustReserved}
                      onChange={e => setAdjustReserved(Number(e.target.value))}
                      style={{
                        width: '100%',
                        backgroundColor: '#041c19',
                        border: '1px solid #164e48',
                        borderRadius: '6px',
                        color: '#fb923c',
                        padding: '8px 10px',
                        fontSize: '14px',
                        fontWeight: 700,
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#cbd5e1', marginBottom: '5px' }}>
                      Reorder Alert Threshold
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={adjustReorder}
                      onChange={e => setAdjustReorder(Number(e.target.value))}
                      style={{
                        width: '100%',
                        backgroundColor: '#041c19',
                        border: '1px solid #164e48',
                        borderRadius: '6px',
                        color: '#fcd34d',
                        padding: '8px 10px',
                        fontSize: '14px',
                        fontWeight: 700,
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#cbd5e1', marginBottom: '5px' }}>
                      Weighted Avg Cost (LKR)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={adjustCost}
                      onChange={e => setAdjustCost(Number(e.target.value))}
                      style={{
                        width: '100%',
                        backgroundColor: '#041c19',
                        border: '1px solid #164e48',
                        borderRadius: '6px',
                        color: '#ffffff',
                        padding: '8px 10px',
                        fontSize: '13px',
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#cbd5e1', marginBottom: '5px' }}>
                      Retail Sales Price (LKR)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={adjustRetail}
                      onChange={e => setAdjustRetail(Number(e.target.value))}
                      style={{
                        width: '100%',
                        backgroundColor: '#041c19',
                        border: '1px solid #164e48',
                        borderRadius: '6px',
                        color: '#ffffff',
                        padding: '8px 10px',
                        fontSize: '13px',
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#cbd5e1', marginBottom: '5px' }}>
                      Minimum Safety Stock
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={adjustMinStock}
                      onChange={e => setAdjustMinStock(Number(e.target.value))}
                      style={{
                        width: '100%',
                        backgroundColor: '#041c19',
                        border: '1px solid #164e48',
                        borderRadius: '6px',
                        color: '#ffffff',
                        padding: '8px 10px',
                        fontSize: '13px',
                      }}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#cbd5e1', marginBottom: '5px' }}>
                    Adjustment Reason / Audit Reference
                  </label>
                  <input
                    type="text"
                    value={adjustReason}
                    onChange={e => setAdjustReason(e.target.value)}
                    placeholder="e.g., Physical Shelf Count Verification / Replenishment"
                    style={{
                      width: '100%',
                      backgroundColor: '#041c19',
                      border: '1px solid #164e48',
                      borderRadius: '6px',
                      color: '#ffffff',
                      padding: '8px 12px',
                      fontSize: '13px',
                    }}
                  />
                </div>
              </div>

              {/* Footer */}
              <div
                style={{
                  padding: '14px 20px',
                  borderTop: '1px solid #164e48',
                  backgroundColor: '#051b19',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <div style={{ fontSize: '12px', color: '#7aa5a0' }}>
                  Projected Holding Value: <strong style={{ color: '#38d4c5' }}>{formatLkr(projectedValue)}</strong>
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setQuickAdjustRow(null)}
                    style={{
                      backgroundColor: '#1e293b',
                      color: '#cbd5e1',
                      border: 'none',
                      borderRadius: '6px',
                      padding: '8px 16px',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={isSavingAdjust}
                    onClick={handleSaveQuickAdjust}
                    style={{
                      backgroundColor: '#059669',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '6px',
                      padding: '8px 18px',
                      fontSize: '12.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                      boxShadow: '0 2px 10px rgba(5, 150, 105, 0.4)',
                    }}
                  >
                    {isSavingAdjust ? 'Saving...' : 'Apply & Post Stock Update'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )
      })()}

      {/* ════════════════════════════════════════════════════════════════════════
          QUICK STOCK DETAILS INSPECTOR MODAL
         ════════════════════════════════════════════════════════════════════════ */}
      {selectedStockRow && (() => {
        const available = Number(selectedStockRow.available_quantity || 0)
        const onHand = Number(selectedStockRow.quantity_on_hand || 0)
        const reserved = Number(selectedStockRow.reserved_quantity ?? (onHand - available > 0 ? onHand - available : 0))
        const reorder = Number(selectedStockRow.reorder_level || 15)
        const isLow = selectedStockRow.low_stock || (reorder > 0 && available <= reorder)
        const isOut = available <= 0
        const costPrice = Number(selectedStockRow.weighted_average_cost || 0)
        const retailPrice = Number(selectedStockRow.retail_price || 0)
        const holdingValue = Number(selectedStockRow.inventory_value ?? onHand * costPrice)
        const marginPct =
          costPrice > 0 && retailPrice > costPrice
            ? (((retailPrice - costPrice) / retailPrice) * 100).toFixed(1)
            : null

        return (
          <div
            className="no-print"
            style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(0, 0, 0, 0.75)',
              zIndex: 9999,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px',
            }}
            onClick={() => setSelectedStockRow(null)}
          >
            <div
              style={{
                backgroundColor: '#072421',
                border: '1px solid #164e48',
                borderRadius: '10px',
                width: '760px',
                maxWidth: '96vw',
                maxHeight: '90vh',
                overflowY: 'auto',
                color: '#ffffff',
                boxShadow: '0 20px 40px rgba(0, 0, 0, 0.6)',
                display: 'flex',
                flexDirection: 'column',
              }}
              onClick={e => e.stopPropagation()}
            >
              {/* Header */}
              <div
                style={{
                  padding: '16px 20px',
                  borderBottom: '1px solid #164e48',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  backgroundColor: '#051b19',
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span
                      style={{
                        backgroundColor: '#09332e',
                        border: '1px solid #164e48',
                        color: '#5eead4',
                        fontSize: '11px',
                        padding: '2px 8px',
                        borderRadius: '4px',
                        fontFamily: 'monospace',
                        fontWeight: 700,
                      }}
                    >
                      {selectedStockRow.product_code}
                    </span>
                    <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: '#ffffff' }}>
                      {selectedStockRow.product_name}
                    </h3>
                    <span
                      style={{
                        backgroundColor: isOut ? '#7f1d1d' : isLow ? '#78350f' : '#065f46',
                        color: isOut ? '#f87171' : isLow ? '#fcd34d' : '#34d399',
                        padding: '2px 8px',
                        borderRadius: '12px',
                        fontSize: '10px',
                        fontWeight: 800,
                        textTransform: 'uppercase',
                        letterSpacing: '0.05em',
                        border: `1px solid ${isOut ? '#b91c1c' : isLow ? '#b45309' : '#059669'}`,
                      }}
                    >
                      {isOut ? 'OUT OF STOCK' : isLow ? 'LOW STOCK' : 'IN STOCK'}
                    </span>
                  </div>
                  <div style={{ fontSize: '12px', color: '#7aa5a0', marginTop: '5px', display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                    <span>Category: <strong style={{ color: '#ffffff' }}>{selectedStockRow.category_name || 'General'}</strong></span>
                    <span>•</span>
                    <span>Variant: <strong style={{ color: '#ffffff' }}>{selectedStockRow.variant_name || 'Standard'}</strong></span>
                    <span>•</span>
                    <span>SKU: <code style={{ color: '#38d4c5' }}>{selectedStockRow.sku || '-'}</code></span>
                    {selectedStockRow.barcode && (
                      <>
                        <span>•</span>
                        <span>Barcode: <code style={{ color: '#38d4c5' }}>{selectedStockRow.barcode}</code></span>
                      </>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedStockRow(null)}
                  style={{
                    backgroundColor: 'transparent',
                    border: 'none',
                    color: '#7aa5a0',
                    cursor: 'pointer',
                    padding: '4px',
                    display: 'grid',
                    placeItems: 'center',
                    borderRadius: '4px',
                  }}
                >
                  <X size={20} />
                </button>
              </div>

              {/* Body */}
              <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {/* Row 1: Stock Counters */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px' }}>
                  <div style={{ backgroundColor: '#041c19', border: '1px solid #144743', borderRadius: '8px', padding: '12px 14px' }}>
                    <span style={{ fontSize: '10px', color: '#34d399', textTransform: 'uppercase', fontWeight: 800, letterSpacing: '0.05em' }}>
                      Available for Sale
                    </span>
                    <div style={{ fontSize: '24px', fontWeight: 900, color: '#34d399', marginTop: '4px', fontFamily: 'monospace' }}>
                      {available.toFixed(selectedStockRow.decimal_places ?? 0)}
                    </div>
                    <div style={{ fontSize: '10px', color: '#7aa5a0', marginTop: '2px' }}>Free to issue or sell</div>
                  </div>

                  <div style={{ backgroundColor: '#041c19', border: '1px solid #144743', borderRadius: '8px', padding: '12px 14px' }}>
                    <span style={{ fontSize: '10px', color: '#00b4d8', textTransform: 'uppercase', fontWeight: 800, letterSpacing: '0.05em' }}>
                      Physical On Hand
                    </span>
                    <div style={{ fontSize: '24px', fontWeight: 900, color: '#ffffff', marginTop: '4px', fontFamily: 'monospace' }}>
                      {onHand.toFixed(selectedStockRow.decimal_places ?? 0)}
                    </div>
                    <div style={{ fontSize: '10px', color: '#7aa5a0', marginTop: '2px' }}>Physical inventory count</div>
                  </div>

                  <div style={{ backgroundColor: '#041c19', border: '1px solid #144743', borderRadius: '8px', padding: '12px 14px' }}>
                    <span style={{ fontSize: '10px', color: '#fb923c', textTransform: 'uppercase', fontWeight: 800, letterSpacing: '0.05em' }}>
                      Reserved / Committed
                    </span>
                    <div style={{ fontSize: '24px', fontWeight: 900, color: '#fb923c', marginTop: '4px', fontFamily: 'monospace' }}>
                      {reserved.toFixed(selectedStockRow.decimal_places ?? 0)}
                    </div>
                    <div style={{ fontSize: '10px', color: '#7aa5a0', marginTop: '2px' }}>Orders &amp; in-transit transfers</div>
                  </div>
                </div>

                {/* Row 2: Price Matrix & Valuation */}
                <div style={{ backgroundColor: '#051b19', border: '1px solid #144743', borderRadius: '8px', padding: '14px 16px' }}>
                  <h4 style={{ margin: '0 0 10px', fontSize: '12px', fontWeight: 800, color: '#38d4c5', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    Valuation &amp; Pricing Metrics
                  </h4>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '12px', fontSize: '12px' }}>
                    <div>
                      <span style={{ color: '#7aa5a0', display: 'block', fontSize: '11px' }}>Retail Sales Price</span>
                      <strong style={{ color: '#ffffff', fontSize: '14px' }}>{formatLkr(retailPrice)}</strong>
                    </div>
                    <div>
                      <span style={{ color: '#7aa5a0', display: 'block', fontSize: '11px' }}>Wholesale Price</span>
                      <strong style={{ color: '#ffffff', fontSize: '14px' }}>
                        {selectedStockRow.wholesale_price ? formatLkr(selectedStockRow.wholesale_price) : 'N/A'}
                      </strong>
                    </div>
                    <div>
                      <span style={{ color: '#7aa5a0', display: 'block', fontSize: '11px' }}>Weighted Avg Cost</span>
                      <strong style={{ color: '#cbd5e1', fontSize: '14px' }}>
                        {canCost ? (costPrice > 0 ? formatLkr(costPrice) : 'LKR 0.00') : '***'}
                      </strong>
                    </div>
                    <div>
                      <span style={{ color: '#7aa5a0', display: 'block', fontSize: '11px' }}>Profit Margin</span>
                      <strong style={{ color: marginPct ? '#34d399' : '#94a3b8', fontSize: '14px' }}>
                        {marginPct ? `${marginPct}%` : 'N/A'}
                      </strong>
                    </div>
                  </div>

                  <div style={{ borderTop: '1px dashed #144743', marginTop: '12px', paddingTop: '10px', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px' }}>
                    <div>
                      <span style={{ color: '#7aa5a0', fontSize: '11px', display: 'block' }}>Holding Cost Value</span>
                      <strong style={{ color: '#38d4c5', fontSize: '13.5px' }}>
                        {canCost ? formatLkr(holdingValue) : '***'}
                      </strong>
                    </div>
                    <div>
                      <span style={{ color: '#7aa5a0', fontSize: '11px', display: 'block' }}>Potential Retail Value</span>
                      <strong style={{ color: '#34d399', fontSize: '13.5px' }}>
                        {formatLkr(onHand * retailPrice)}
                      </strong>
                    </div>
                    <div>
                      <span style={{ color: '#7aa5a0', fontSize: '11px', display: 'block' }}>Unrealized Gross Profit</span>
                      <strong style={{ color: '#fcd34d', fontSize: '13.5px' }}>
                        {formatLkr(Math.max(0, onHand * retailPrice - holdingValue))}
                      </strong>
                    </div>
                  </div>
                </div>

                {/* Row 3: Location & Reorder Controls */}
                <div style={{ backgroundColor: '#051b19', border: '1px solid #144743', borderRadius: '8px', padding: '14px 16px' }}>
                  <h4 style={{ margin: '0 0 10px', fontSize: '12px', fontWeight: 800, color: '#38d4c5', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    Warehouse &amp; Reorder Parameters
                  </h4>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '12px', fontSize: '12px' }}>
                    <div>
                      <span style={{ color: '#7aa5a0', display: 'block', fontSize: '11px' }}>Branch</span>
                      <strong style={{ color: '#ffffff', fontSize: '13px' }}>{selectedStockRow.branch_name}</strong>
                    </div>
                    <div>
                      <span style={{ color: '#7aa5a0', display: 'block', fontSize: '11px' }}>Warehouse</span>
                      <strong style={{ color: '#ffffff', fontSize: '13px' }}>{selectedStockRow.warehouse_name}</strong>
                    </div>
                    <div>
                      <span style={{ color: '#7aa5a0', display: 'block', fontSize: '11px' }}>Bin Location</span>
                      <strong style={{ color: '#5eead4', fontSize: '13px' }}>{selectedStockRow.location_name}</strong>
                    </div>
                    <div>
                      <span style={{ color: '#7aa5a0', display: 'block', fontSize: '11px' }}>Reorder Level</span>
                      <strong style={{ color: isLow ? '#fcd34d' : '#ffffff', fontSize: '13px' }}>
                        {reorder} units
                      </strong>
                    </div>
                  </div>

                  <div style={{ marginTop: '10px', display: 'flex', gap: '16px', fontSize: '11px', color: '#7aa5a0', flexWrap: 'wrap' }}>
                    <span>Minimum Stock: <strong style={{ color: '#ffffff' }}>{selectedStockRow.minimum_stock ?? 0}</strong></span>
                    <span>•</span>
                    <span>Preferred Supplier: <strong style={{ color: '#ffffff' }}>{selectedStockRow.preferred_vendor_name || 'Direct Procurement'}</strong></span>
                    {available < reorder && (
                      <>
                        <span>•</span>
                        <span style={{ color: '#f87171', fontWeight: 700 }}>
                          Replenishment Deficit: {Math.max(0, reorder - available)} units below reorder threshold
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div
                style={{
                  padding: '14px 20px',
                  borderTop: '1px solid #164e48',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  backgroundColor: '#051b19',
                  flexWrap: 'wrap',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => {
                      const row = selectedStockRow
                      setSelectedStockRow(null)
                      openQuickAdjust(row, 'add')
                    }}
                    style={{
                      backgroundColor: '#0284c7',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '6px',
                      padding: '8px 14px',
                      fontWeight: 700,
                      fontSize: '12px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <SlidersHorizontal size={14} /> Quick Adjust Stock
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const row = selectedStockRow
                      setSelectedStockRow(null)
                      setBinCardPrintRow(row)
                    }}
                    style={{
                      backgroundColor: '#0d9488',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '6px',
                      padding: '8px 14px',
                      fontWeight: 700,
                      fontSize: '12px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <FileText size={14} /> Print SKU Bin Card
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const row = selectedStockRow
                      setSelectedStockRow(null)
                      setBarcodePrintRow(row)
                    }}
                    style={{
                      backgroundColor: '#0f766e',
                      color: '#ffffff',
                      border: '1px solid #14b8a6',
                      borderRadius: '6px',
                      padding: '8px 14px',
                      fontWeight: 700,
                      fontSize: '12px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <Barcode size={14} /> Print Barcode (XP-246B)
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const code = selectedStockRow.sku || selectedStockRow.product_code
                      setSelectedStockRow(null)
                      navigate(`/inventory/stock-movement?search=${encodeURIComponent(code)}`)
                    }}
                    style={{
                      backgroundColor: '#7c3aed',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '6px',
                      padding: '8px 14px',
                      fontWeight: 700,
                      fontSize: '12px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <History size={14} /> Movement Ledger
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const pid = selectedStockRow.product_id
                      setSelectedStockRow(null)
                      navigate(`/inventory/products/${pid}`)
                    }}
                    style={{
                      backgroundColor: '#0f766e',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '6px',
                      padding: '8px 14px',
                      fontWeight: 700,
                      fontSize: '12px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <Boxes size={14} /> Product Specs
                  </button>
                </div>

                <div style={{ display: 'flex', gap: '8px' }}>
                  {canSale && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedStockRow(null)
                        navigate('/sales/pos')
                      }}
                      style={{
                        backgroundColor: '#059669',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '6px',
                        padding: '8px 14px',
                        fontWeight: 700,
                        fontSize: '12px',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      <ShoppingCart size={14} /> Sell in POS
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setSelectedStockRow(null)}
                    style={{
                      backgroundColor: '#1e293b',
                      color: '#cbd5e1',
                      border: 'none',
                      borderRadius: '6px',
                      padding: '8px 16px',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        )
      })()}

      {/* ════════════════════════════════════════════════════════════════════════
          BARCODE LABEL PRINT MODAL (Xprinter XP-246B Direct USB / Driver)
         ════════════════════════════════════════════════════════════════════════ */}
      <BarcodePrintModal
        row={barcodePrintRow}
        onClose={() => setBarcodePrintRow(null)}
        onNotify={showToast}
      />

      {/* ════════════════════════════════════════════════════════════════════════
          SINGLE SKU BIN CARD PRINTABLE MODAL (#single-stock-card-printable)
         ════════════════════════════════════════════════════════════════════════ */}
      {binCardPrintRow && (() => {
        const oh = Number(binCardPrintRow.quantity_on_hand || 0)
        const av = Number(binCardPrintRow.available_quantity || 0)
        const res = Number(binCardPrintRow.reserved_quantity ?? (oh - av > 0 ? oh - av : 0))
        const cost = Number(binCardPrintRow.weighted_average_cost || 0)
        const retail = Number(binCardPrintRow.retail_price || 0)
        const val = Number(binCardPrintRow.inventory_value ?? oh * cost)

        return (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(0, 0, 0, 0.82)',
              zIndex: 9999,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              padding: '20px',
              overflowY: 'auto',
            }}
          >
            <div
              className="no-print"
              style={{
                width: '210mm',
                maxWidth: '96vw',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                backgroundColor: '#072421',
                border: '1px solid #164e48',
                borderRadius: '8px',
                padding: '12px 18px',
                marginBottom: '16px',
                color: '#ffffff',
              }}
            >
              <div>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>
                  SKU Inventory Bin Card &amp; Valuation Certificate
                </h3>
                <span style={{ fontSize: '11px', color: '#7aa5a0' }}>
                  {binCardPrintRow.product_name} ({binCardPrintRow.sku})
                </span>
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => window.print()}
                  style={{
                    backgroundColor: '#00c853',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '6px',
                    padding: '8px 16px',
                    fontWeight: 700,
                    fontSize: '13px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <Printer size={15} /> Print Bin Card
                </button>
                <button
                  type="button"
                  onClick={() => setBinCardPrintRow(null)}
                  style={{
                    backgroundColor: '#1e293b',
                    color: '#cbd5e1',
                    border: 'none',
                    borderRadius: '6px',
                    padding: '8px 16px',
                    fontWeight: 600,
                    fontSize: '13px',
                    cursor: 'pointer',
                  }}
                >
                  Close
                </button>
              </div>
            </div>

            <div
              id="single-stock-card-printable"
              style={{
                width: '210mm',
                maxWidth: '96vw',
                backgroundColor: '#ffffff',
                color: '#000000',
                padding: '15mm',
                boxShadow: '0 8px 30px rgba(0,0,0,0.5)',
                borderRadius: '4px',
                fontFamily: "'Segoe UI', Tahoma, Geneva, Verdana, sans-serif",
              }}
            >
              <div style={{ borderBottom: '2px solid #000000', paddingBottom: '12px', marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <h1 style={{ margin: 0, fontSize: '24px', fontWeight: 900, color: '#042f2e' }}>BABY BLOOM</h1>
                  <div style={{ fontSize: '11px', color: '#475569' }}>Warehouse Bin Card &amp; SKU Stock Verification Certificate</div>
                  <div style={{ fontSize: '10px', color: '#64748b' }}>No. 123 Galle Road, Colombo 03 • +94 11 234 5678</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: '14px', fontWeight: 800, color: '#0f766e', textTransform: 'uppercase' }}>
                    OFFICIAL SKU BIN CARD
                  </div>
                  <div style={{ fontSize: '10px', color: '#64748b', marginTop: '3px' }}>
                    SKU: <strong>{binCardPrintRow.sku}</strong>
                  </div>
                  <div style={{ fontSize: '10px', color: '#64748b' }}>
                    Printed: {new Date().toLocaleDateString('en-GB')} {new Date().toLocaleTimeString('en-GB')}
                  </div>
                </div>
              </div>

              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px', marginBottom: '18px' }}>
                <tbody>
                  <tr>
                    <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 700, backgroundColor: '#f8fafc', width: '25%' }}>Product Name</td>
                    <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 700 }}>{binCardPrintRow.product_name}</td>
                    <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 700, backgroundColor: '#f8fafc', width: '20%' }}>Product Code</td>
                    <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontFamily: 'monospace' }}>{binCardPrintRow.product_code}</td>
                  </tr>
                  <tr>
                    <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 700, backgroundColor: '#f8fafc' }}>Variant / Spec</td>
                    <td style={{ padding: '8px', border: '1px solid #cbd5e1' }}>{binCardPrintRow.variant_name || 'Standard'}</td>
                    <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 700, backgroundColor: '#f8fafc' }}>Barcode</td>
                    <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontFamily: 'monospace' }}>{binCardPrintRow.barcode || '-'}</td>
                  </tr>
                  <tr>
                    <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 700, backgroundColor: '#f8fafc' }}>Branch &amp; Warehouse</td>
                    <td style={{ padding: '8px', border: '1px solid #cbd5e1' }}>{binCardPrintRow.branch_name} — {binCardPrintRow.warehouse_name}</td>
                    <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 700, backgroundColor: '#f8fafc' }}>Bin Location</td>
                    <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 700 }}>{binCardPrintRow.location_name}</td>
                  </tr>
                </tbody>
              </table>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '12px', marginBottom: '20px' }}>
                <div style={{ border: '1px solid #cbd5e1', padding: '12px', borderRadius: '4px', backgroundColor: '#f8fafc' }}>
                  <div style={{ fontSize: '10px', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>Physical On Hand</div>
                  <div style={{ fontSize: '20px', fontWeight: 900, marginTop: '4px' }}>{oh} Units</div>
                </div>
                <div style={{ border: '1px solid #cbd5e1', padding: '12px', borderRadius: '4px', backgroundColor: '#f8fafc' }}>
                  <div style={{ fontSize: '10px', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>Reserved / Hold</div>
                  <div style={{ fontSize: '20px', fontWeight: 900, marginTop: '4px' }}>{res} Units</div>
                </div>
                <div style={{ border: '1px solid #cbd5e1', padding: '12px', borderRadius: '4px', backgroundColor: '#f0fdf4' }}>
                  <div style={{ fontSize: '10px', color: '#166534', fontWeight: 700, textTransform: 'uppercase' }}>Available to Sell</div>
                  <div style={{ fontSize: '20px', fontWeight: 900, color: '#15803d', marginTop: '4px' }}>{av} Units</div>
                </div>
                <div style={{ border: '1px solid #cbd5e1', padding: '12px', borderRadius: '4px', backgroundColor: '#f8fafc' }}>
                  <div style={{ fontSize: '10px', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>Holding Valuation</div>
                  <div style={{ fontSize: '15px', fontWeight: 900, marginTop: '6px' }}>{formatLkr(val)}</div>
                  <div style={{ fontSize: '9.5px', color: '#64748b' }}>Retail: {formatLkr(retail)}/unit</div>
                </div>
              </div>

              <h4 style={{ margin: '0 0 8px', fontSize: '11px', textTransform: 'uppercase', color: '#334155' }}>
                Physical Shelf Count Verification Log
              </h4>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10px', marginBottom: '28px' }}>
                <thead>
                  <tr style={{ backgroundColor: '#0f766e', color: '#ffffff' }}>
                    <th style={{ padding: '6px', border: '1px solid #0f766e', textAlign: 'left' }}>AUDIT DATE</th>
                    <th style={{ padding: '6px', border: '1px solid #0f766e', textAlign: 'right' }}>SYSTEM QTY</th>
                    <th style={{ padding: '6px', border: '1px solid #0f766e', textAlign: 'right' }}>PHYSICAL COUNT</th>
                    <th style={{ padding: '6px', border: '1px solid #0f766e', textAlign: 'right' }}>VARIANCE</th>
                    <th style={{ padding: '6px', border: '1px solid #0f766e', textAlign: 'left' }}>AUDITOR INITIALS &amp; REMARKS</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td style={{ padding: '10px 6px', border: '1px solid #cbd5e1' }}>{new Date().toLocaleDateString('en-GB')}</td>
                    <td style={{ padding: '10px 6px', border: '1px solid #cbd5e1', textAlign: 'right', fontWeight: 700 }}>{oh}</td>
                    <td style={{ padding: '10px 6px', border: '1px solid #cbd5e1' }}></td>
                    <td style={{ padding: '10px 6px', border: '1px solid #cbd5e1' }}></td>
                    <td style={{ padding: '10px 6px', border: '1px solid #cbd5e1' }}></td>
                  </tr>
                  <tr>
                    <td style={{ padding: '12px 6px', border: '1px solid #cbd5e1' }}>&nbsp;</td>
                    <td style={{ padding: '12px 6px', border: '1px solid #cbd5e1' }}></td>
                    <td style={{ padding: '12px 6px', border: '1px solid #cbd5e1' }}></td>
                    <td style={{ padding: '12px 6px', border: '1px solid #cbd5e1' }}></td>
                    <td style={{ padding: '12px 6px', border: '1px solid #cbd5e1' }}></td>
                  </tr>
                </tbody>
              </table>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '40px', fontSize: '10px', color: '#475569' }}>
                <div>
                  <div style={{ height: '35px', borderBottom: '1px solid #94a3b8', marginBottom: '4px' }}></div>
                  <strong>Warehouse Storekeeper</strong>
                </div>
                <div>
                  <div style={{ height: '35px', borderBottom: '1px solid #94a3b8', marginBottom: '4px' }}></div>
                  <strong>Inventory Audit Supervisor</strong>
                </div>
              </div>
            </div>
          </div>
        )
      })()}

      {/* ════════════════════════════════════════════════════════════════════════
          PRINTABLE MASTER STOCK AUDIT REPORT MODAL (#current-stock-printable)
         ════════════════════════════════════════════════════════════════════════ */}
      {printModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.8)',
            zIndex: 9999,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            padding: '20px',
            overflowY: 'auto',
          }}
        >
          {/* Top screen-only toolbar */}
          <div
            className="no-print"
            style={{
              width: '210mm',
              maxWidth: '96vw',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              backgroundColor: '#072421',
              border: '1px solid #164e48',
              borderRadius: '8px',
              padding: '12px 18px',
              marginBottom: '16px',
              color: '#ffffff',
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>Master Current Stock Audit Report</h3>
              <span style={{ fontSize: '11px', color: '#7aa5a0' }}>
                A4 Layout Preview ({displayedRows.length} Items Listed)
              </span>
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                onClick={() => window.print()}
                style={{
                  backgroundColor: '#00c853',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '6px',
                  padding: '8px 16px',
                  fontWeight: 700,
                  fontSize: '13px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <Printer size={15} /> Print / Save PDF
              </button>
              <button
                type="button"
                onClick={() => setPrintModalOpen(false)}
                style={{
                  backgroundColor: '#1e293b',
                  color: '#cbd5e1',
                  border: 'none',
                  borderRadius: '6px',
                  padding: '8px 16px',
                  fontWeight: 600,
                  fontSize: '13px',
                  cursor: 'pointer',
                }}
              >
                Close Preview
              </button>
            </div>
          </div>

          {/* Printable Document Container */}
          <div
            id="current-stock-printable"
            style={{
              width: '210mm',
              maxWidth: '96vw',
              backgroundColor: '#ffffff',
              color: '#000000',
              padding: '15mm',
              boxShadow: '0 8px 30px rgba(0,0,0,0.5)',
              borderRadius: '4px',
              fontFamily: "'Segoe UI', Tahoma, Geneva, Verdana, sans-serif",
            }}
          >
            {/* Header Letterhead */}
            <div style={{ borderBottom: '2px solid #000000', paddingBottom: '12px', marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <h1 style={{ margin: 0, fontSize: '24px', fontWeight: 900, letterSpacing: '-0.02em', color: '#042f2e' }}>
                  BABY BLOOM
                </h1>
                <div style={{ fontSize: '11px', color: '#475569', marginTop: '2px' }}>
                  Premium Infant &amp; Children Apparel &amp; Nursery Equipment
                </div>
                <div style={{ fontSize: '10px', color: '#64748b' }}>
                  No. 123 Galle Road, Colombo 03, Sri Lanka • Hotline: +94 11 234 5678 • info@babybloom.lk
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '14px', fontWeight: 800, color: '#0f766e', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Current Stock Audit Report
                </div>
                <div style={{ fontSize: '10px', color: '#64748b', marginTop: '3px' }}>
                  Ref: STK-AUD-{new Date().getFullYear()}-{String(new Date().getMonth() + 1).padStart(2, '0')}{String(new Date().getDate()).padStart(2, '0')}
                </div>
                <div style={{ fontSize: '10px', color: '#64748b' }}>
                  Date: {new Date().toLocaleDateString('en-GB')} {new Date().toLocaleTimeString('en-GB')}
                </div>
                <div style={{ fontSize: '10px', color: '#64748b' }}>
                  Branch: {branch ? (branches.data?.find(b => b.value === branch)?.label || branch) : 'All Branches'}
                </div>
              </div>
            </div>

            {/* Executive Summary Metrics */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '10px', marginBottom: '16px', backgroundColor: '#f8fafc', padding: '10px', borderRadius: '4px', border: '1px solid #e2e8f0' }}>
              <div>
                <span style={{ fontSize: '9px', textTransform: 'uppercase', color: '#64748b', fontWeight: 700 }}>Total Items</span>
                <div style={{ fontSize: '14px', fontWeight: 800, color: '#0f172a' }}>{displayedRows.length}</div>
              </div>
              <div>
                <span style={{ fontSize: '9px', textTransform: 'uppercase', color: '#64748b', fontWeight: 700 }}>On Hand</span>
                <div style={{ fontSize: '14px', fontWeight: 800, color: '#0f172a' }}>{summary.onHand.toLocaleString()}</div>
              </div>
              <div>
                <span style={{ fontSize: '9px', textTransform: 'uppercase', color: '#64748b', fontWeight: 700 }}>Available</span>
                <div style={{ fontSize: '14px', fontWeight: 800, color: '#16a34a' }}>{summary.available.toLocaleString()}</div>
              </div>
              <div>
                <span style={{ fontSize: '9px', textTransform: 'uppercase', color: '#64748b', fontWeight: 700 }}>Reserved</span>
                <div style={{ fontSize: '14px', fontWeight: 800, color: '#ea580c' }}>{summary.reserved.toLocaleString()}</div>
              </div>
              <div>
                <span style={{ fontSize: '9px', textTransform: 'uppercase', color: '#64748b', fontWeight: 700 }}>Valuation</span>
                <div style={{ fontSize: '14px', fontWeight: 800, color: '#0284c7' }}>
                  {canCost ? formatLkr(summary.valuation) : formatLkr(summary.retailValuation)}
                </div>
              </div>
            </div>

            {/* Stock Table */}
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10px', marginBottom: '20px' }}>
              <thead>
                <tr style={{ backgroundColor: '#0f766e', color: '#ffffff' }}>
                  <th style={{ padding: '6px 6px', textAlign: 'center', width: '25px' }}>#</th>
                  <th style={{ padding: '6px 6px', textAlign: 'left', width: '65px' }}>CODE</th>
                  <th style={{ padding: '6px 6px', textAlign: 'left' }}>PRODUCT NAME &amp; VARIANT</th>
                  <th style={{ padding: '6px 6px', textAlign: 'left', width: '90px' }}>SKU / BARCODE</th>
                  <th style={{ padding: '6px 6px', textAlign: 'left', width: '95px' }}>LOCATION</th>
                  <th style={{ padding: '6px 6px', textAlign: 'right', width: '50px' }}>ON HAND</th>
                  <th style={{ padding: '6px 6px', textAlign: 'right', width: '50px' }}>RESERVED</th>
                  <th style={{ padding: '6px 6px', textAlign: 'right', width: '55px' }}>AVAILABLE</th>
                  <th style={{ padding: '6px 6px', textAlign: 'right', width: '65px' }}>RETAIL (LKR)</th>
                  {canCost && <th style={{ padding: '6px 6px', textAlign: 'right', width: '70px' }}>VALUE (LKR)</th>}
                  <th style={{ padding: '6px 6px', textAlign: 'center', width: '60px' }}>STATUS</th>
                </tr>
              </thead>
              <tbody>
                {displayedRows.length === 0 ? (
                  <tr>
                    <td colSpan={canCost ? 11 : 10} style={{ padding: '20px', textAlign: 'center', color: '#64748b' }}>
                      No current stock records matching query.
                    </td>
                  </tr>
                ) : (
                  displayedRows.map((r, idx) => {
                    const av = Number(r.available_quantity || 0)
                    const oh = Number(r.quantity_on_hand || 0)
                    const res = Number(r.reserved_quantity ?? (oh - av > 0 ? oh - av : 0))
                    const reorder = Number(r.reorder_level || 15)
                    const isLow = r.low_stock || (reorder > 0 && av <= reorder)
                    const isOut = av <= 0

                    return (
                      <tr key={`${r.stock_location_id}-${r.product_variant_id}`} style={{ borderBottom: '1px solid #e2e8f0', backgroundColor: idx % 2 === 0 ? '#ffffff' : '#f8fafc' }}>
                        <td style={{ padding: '5px 6px', textAlign: 'center', color: '#64748b' }}>{idx + 1}</td>
                        <td style={{ padding: '5px 6px', fontFamily: 'monospace', fontWeight: 700 }}>{r.product_code}</td>
                        <td style={{ padding: '5px 6px' }}>
                          <span style={{ fontWeight: 600 }}>{r.product_name}</span>
                          {r.variant_name && r.variant_name !== 'Standard' && (
                            <span style={{ display: 'block', fontSize: '9px', color: '#64748b' }}>{r.variant_name}</span>
                          )}
                        </td>
                        <td style={{ padding: '5px 6px', fontFamily: 'monospace', fontSize: '9px', color: '#475569' }}>
                          {r.sku || r.barcode || '-'}
                        </td>
                        <td style={{ padding: '5px 6px', color: '#475569', fontSize: '9px' }}>
                          <div>{r.branch_name}</div>
                          <div style={{ color: '#64748b' }}>{r.warehouse_name} · {r.location_name}</div>
                        </td>
                        <td style={{ padding: '5px 6px', textAlign: 'right', fontWeight: 700 }}>{oh.toFixed(r.decimal_places ?? 0)}</td>
                        <td style={{ padding: '5px 6px', textAlign: 'right', color: res > 0 ? '#ea580c' : '#64748b' }}>{res.toFixed(r.decimal_places ?? 0)}</td>
                        <td style={{ padding: '5px 6px', textAlign: 'right', fontWeight: 700, color: isOut ? '#dc2626' : isLow ? '#d97706' : '#15803d' }}>
                          {av.toFixed(r.decimal_places ?? 0)}
                        </td>
                        <td style={{ padding: '5px 6px', textAlign: 'right', color: '#475569' }}>{Number(r.retail_price || 0).toFixed(2)}</td>
                        {canCost && (
                          <td style={{ padding: '5px 6px', textAlign: 'right', fontWeight: 600, color: '#0f172a' }}>
                            {Number(r.inventory_value ?? oh * Number(r.weighted_average_cost || 0)).toFixed(2)}
                          </td>
                        )}
                        <td style={{ padding: '5px 6px', textAlign: 'center' }}>
                          <span
                            style={{
                              fontSize: '8px',
                              fontWeight: 700,
                              padding: '1px 5px',
                              borderRadius: '3px',
                              backgroundColor: isOut ? '#fee2e2' : isLow ? '#fef3c7' : '#dcfce7',
                              color: isOut ? '#b91c1c' : isLow ? '#b45309' : '#15803d',
                            }}
                          >
                            {isOut ? 'OUT' : isLow ? 'LOW' : 'IN STOCK'}
                          </span>
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>

            {/* Verification Signatures */}
            <div style={{ marginTop: '24px', paddingTop: '16px', borderTop: '1px dashed #cbd5e1', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '20px', fontSize: '10px', color: '#475569' }}>
              <div>
                <div style={{ height: '35px', borderBottom: '1px solid #94a3b8', marginBottom: '4px' }}></div>
                <strong>Stock Auditor / Warehouse Officer</strong>
                <div>Physical Balance Verification</div>
              </div>
              <div>
                <div style={{ height: '35px', borderBottom: '1px solid #94a3b8', marginBottom: '4px' }}></div>
                <strong>Inventory Control Manager</strong>
                <div>Stock Reconciled &amp; Approved</div>
              </div>
              <div>
                <div style={{ height: '35px', borderBottom: '1px solid #94a3b8', marginBottom: '4px' }}></div>
                <strong>Chief Financial Officer</strong>
                <div>Executive Sign-off &amp; Valuation</div>
              </div>
            </div>

            <div style={{ marginTop: '14px', fontSize: '9px', color: '#94a3b8', textAlign: 'center' }}>
              This is a system generated Current Stock Audit &amp; Valuation Report. Confidential &amp; Proprietary to Baby Bloom (Pvt) Ltd.
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
