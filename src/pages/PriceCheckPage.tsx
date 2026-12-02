import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Scan,
  Search,
  AlertCircle,
  CheckCircle2,
  ReceiptText,
  Printer,
  Building2,
  TrendingDown,
  Sparkles,
  Camera,
  Volume2,
  VolumeX,
  Zap,
  History,
  Trash2,
  Eye,
  EyeOff,
  Plus,
  Minus,
  PackageCheck,
} from 'lucide-react'
import { PageHeader } from '../components/common/PageHeader'
import { BarcodeScannerModal, playBarcodeBeep } from '../components/common/BarcodeScannerModal'
import { lookupPriceCheck, type PriceCheckResult } from '../services/extrasService'
import { generateBarcodeSvg } from '../lib/barcodeGenerator'
import { useBranchStore } from '../stores/branchStore'
import { colomboNow } from '../lib/dates'

interface RapidScanHistoryEntry {
  variantId: string
  scannedCode: string
  scannedAt: string
  scanCount: number
  result: PriceCheckResult
}

const fmtCurrency = (val: number) =>
  `Rs. ${Number(val || 0).toLocaleString('en-LK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`

export const PriceCheckPage: React.FC = () => {
  const navigate = useNavigate()
  const branchId = useBranchStore((state) => state.branchId)
  const branchName = useBranchStore((state) => state.branchName)

  const [inputVal, setInputVal] = useState('')
  const [results, setResults] = useState<PriceCheckResult[]>([])
  const [lastQuery, setLastQuery] = useState('')
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null)
  const [isSearching, setIsSearching] = useState(false)
  const [rapidMode, setRapidMode] = useState(true)
  const [soundEnabled, setSoundEnabled] = useState(true)
  const [showCostMargin, setShowCostMargin] = useState(false)
  const [qtyMultiplier, setQtyMultiplier] = useState<number>(1)
  const [scannerModalOpen, setScannerModalOpen] = useState(false)
  const [scanHistory, setScanHistory] = useState<RapidScanHistoryEntry[]>([])

  const scannerInputRef = useRef<HTMLInputElement>(null)

  const focusScannerInput = useCallback(() => {
    window.setTimeout(() => {
      scannerInputRef.current?.focus()
    }, 20)
  }, [])

  // Auto-focus scanner input on mount and wire `/` / `Escape` quick refocus
  useEffect(() => {
    scannerInputRef.current?.focus()
    const handleGlobalKey = (e: KeyboardEvent) => {
      if (scannerModalOpen) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA') {
        e.preventDefault()
        scannerInputRef.current?.focus()
        scannerInputRef.current?.select()
      } else if (e.key === 'Escape' && document.activeElement !== scannerInputRef.current) {
        scannerInputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', handleGlobalKey)
    return () => window.removeEventListener('keydown', handleGlobalKey)
  }, [scannerModalOpen])

  const selectedResult: PriceCheckResult | null = useMemo(() => {
    if (results.length === 0) return null
    if (selectedVariantId) {
      const hit = results.find((r) => r.variant_id === selectedVariantId)
      if (hit) return hit
    }
    return results[0] ?? null
  }, [results, selectedVariantId])

  const pushToScanHistory = useCallback((code: string, item: PriceCheckResult) => {
    const timeStr = colomboNow().format('HH:mm:ss')
    setScanHistory((prev) => {
      const existingIdx = prev.findIndex((h) => h.variantId === item.variant_id)
      if (existingIdx >= 0) {
        const existing = prev[existingIdx]!
        const updated: RapidScanHistoryEntry = {
          variantId: item.variant_id,
          scannedCode: code,
          scannedAt: timeStr,
          scanCount: existing.scanCount + 1,
          result: item,
        }
        return [updated, ...prev.filter((_, idx) => idx !== existingIdx)].slice(0, 25)
      }
      return [
        {
          variantId: item.variant_id,
          scannedCode: code,
          scannedAt: timeStr,
          scanCount: 1,
          result: item,
        },
        ...prev,
      ].slice(0, 25)
    })
  }, [])

  const executeLookup = useCallback(
    async (rawCode: string, fromRapidScan: boolean): Promise<boolean> => {
      const cleaned = rawCode.trim()
      if (!cleaned) return false

      setIsSearching(true)
      setLastQuery(cleaned)
      setSelectedVariantId(null)

      try {
        const found = await lookupPriceCheck(cleaned, branchId || undefined)
        setResults(found)
        setQtyMultiplier(1)

        if (found.length > 0 && found[0]) {
          if (soundEnabled) playBarcodeBeep()
          pushToScanHistory(cleaned, found[0])
          if (fromRapidScan && rapidMode) {
            setInputVal('')
          }
          focusScannerInput()
          return true
        }
        if (fromRapidScan && rapidMode) {
          setInputVal('')
        }
        focusScannerInput()
        return false
      } finally {
        setIsSearching(false)
      }
    },
    [branchId, soundEnabled, pushToScanHistory, rapidMode, focusScannerInput]
  )

  const handleScanSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!inputVal.trim() || isSearching) return
    void executeLookup(inputVal, true)
  }

  const handleCameraScan = async (barcode: string): Promise<boolean> => {
    return executeLookup(barcode, true)
  }

  const handleSelectHistoryItem = (entry: RapidScanHistoryEntry) => {
    setResults([entry.result])
    setSelectedVariantId(entry.variantId)
    setLastQuery(entry.scannedCode)
    setQtyMultiplier(1)
    focusScannerInput()
  }

  const handleClear = () => {
    setInputVal('')
    setLastQuery('')
    setResults([])
    setSelectedVariantId(null)
    setQtyMultiplier(1)
    focusScannerInput()
  }

  const unitCostRef = selectedResult
    ? selectedResult.average_cost || selectedResult.purchase_price || 0
    : 0
  const unitMarginAmount = selectedResult ? selectedResult.retail_price - unitCostRef : 0
  const unitMarginPct =
    selectedResult && selectedResult.retail_price > 0
      ? (unitMarginAmount / selectedResult.retail_price) * 100
      : 0

  return (
    <div className="page-stack">
      <PageHeader
        title="Floor Price Checker & Rapid Scanner"
        description="Instant barcode, camera, and SKU lookup terminal for retail floor pricing, multi-quantity estimates, and live branch stock availability."
        breadcrumbs={[{ label: 'Extras' }, { label: 'Price Checker' }]}
        actions={
          <div className="flex flex-wrap items-center gap-2 no-print">
            <button
              type="button"
              onClick={() => setRapidMode((v) => !v)}
              title="Rapid Continuous Mode clears input & refocuses right after each scan"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition ${
                rapidMode
                  ? 'bg-emerald-950/60 border-emerald-500/50 text-emerald-300'
                  : 'bg-[#041917] border-[#164e48] text-teal-300/75'
              }`}
            >
              <Zap size={14} />
              Rapid Scan: {rapidMode ? 'ON' : 'OFF'}
            </button>

            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#041917] border border-[#164e48] text-teal-200 cursor-pointer transition"
            >
              {soundEnabled ? <Volume2 size={14} className="text-emerald-400" /> : <VolumeX size={14} className="text-rose-400" />}
              Beep
            </button>

            <div className="branch-indicator-badge">
              <Building2 size={15} />
              <span>
                Branch: <strong>{branchName || 'All Branches'}</strong>
              </span>
            </div>
          </div>
        }
      />

      {/* HIGH-SPEED HARDWARE + CAMERA SCANNER INPUT BAR */}
      <section className="content-panel price-check-hero no-print">
        <form onSubmit={handleScanSubmit} className="scanner-hero-form">
          <div className="scanner-hero-input-wrap">
            <Scan size={26} className="scanner-glow-icon animate-pulse" />
            <input
              ref={scannerInputRef}
              type="text"
              className="scanner-hero-input"
              placeholder="Scan barcode with USB/Bluetooth gun, press '/' to focus, or type SKU / product name..."
              aria-label="Scan barcode or search product"
              value={inputVal}
              onChange={(e) => setInputVal(e.target.value)}
              autoFocus
            />
            {inputVal && (
              <button
                type="button"
                className="button secondary scanner-clear-btn"
                onClick={handleClear}
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={() => setScannerModalOpen(true)}
              className="button secondary scanner-lookup-btn inline-flex items-center gap-1.5"
              title="Open Camera Barcode Scanner"
            >
              <Camera size={16} /> Camera
            </button>
            <button
              type="submit"
              className="button primary scanner-lookup-btn inline-flex items-center gap-1.5"
              disabled={!inputVal.trim() || isSearching}
            >
              <Search size={16} /> {isSearching ? 'Scanning...' : 'Lookup'}
            </button>
          </div>
        </form>
        <div className="flex flex-wrap items-center justify-between gap-2 mt-2.5 text-[11px] text-teal-300/75">
          <span>
            Supports primary &amp; pack barcodes, SKUs, product codes, and product names.
          </span>
          <span>
            {scanHistory.length > 0
              ? `${scanHistory.length} unique item(s) checked this session`
              : 'Press Enter after typing or scan directly'}
          </span>
        </div>
      </section>

      {/* MAIN RESULT AREA */}
      {isSearching && !selectedResult ? (
        <div className="panel-state">
          <div className="spinner mb-2" />
          <span>Searching Baby Bloom price &amp; inventory catalog...</span>
        </div>
      ) : lastQuery && results.length === 0 ? (
        <div className="content-panel empty-state p-6">
          <AlertCircle size={40} className="text-amber-500 mb-2 mx-auto" />
          <h2 className="text-lg font-bold text-white">No Matching Product Found</h2>
          <p className="text-muted mt-1">
            No active product matched barcode, SKU, or query <b>&quot;{lastQuery}&quot;</b>.
            Verify the label or check Product Master.
          </p>
          <div className="flex justify-center gap-2 mt-4">
            <button type="button" className="button secondary" onClick={handleClear}>
              Scan Another Item
            </button>
            <button
              type="button"
              className="button primary"
              onClick={() => setScannerModalOpen(true)}
            >
              <Camera size={15} /> Try Camera Scanner
            </button>
          </div>
        </div>
      ) : selectedResult ? (
        <div className="price-check-details-grid">
          {/* MAIN PRICE HERO PANEL */}
          <section className="content-panel price-display-main">
            <div>
              <div className="price-main-header">
                <span className="price-category-tag">
                  {selectedResult.category_name || 'General Inventory'} &bull;{' '}
                  {selectedResult.brand_name || 'Baby Bloom'}
                  {selectedResult.variant_name && selectedResult.variant_name !== 'Default'
                    ? ` • ${selectedResult.variant_name}`
                    : ''}
                </span>
                <h2 className="price-prod-name">{selectedResult.product_name}</h2>
                <div className="price-code-strip">
                  <span>
                    Code: <strong>{selectedResult.product_code}</strong>
                  </span>
                  <span>
                    SKU: <strong>{selectedResult.sku}</strong>
                  </span>
                  {selectedResult.barcode && (
                    <span>
                      Barcode: <code>{selectedResult.barcode}</code>
                    </span>
                  )}
                  {(selectedResult.size || selectedResult.colour) && (
                    <span>
                      Spec:{' '}
                      <strong>
                        {[selectedResult.size, selectedResult.colour].filter(Boolean).join(' / ')}
                      </strong>
                    </span>
                  )}
                </div>
              </div>

              {/* MULTI-MATCH PICKER */}
              {results.length > 1 && (
                <div className="multi-variant-bar my-3 no-print">
                  <span className="text-xs text-muted block mb-1.5">
                    {results.length} matching variants found — select one:
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {results.map((r) => (
                      <button
                        key={r.variant_id}
                        type="button"
                        className={`button extra-small-btn ${
                          r.variant_id === selectedResult.variant_id ? 'primary' : 'secondary'
                        }`}
                        onClick={() => {
                          setSelectedVariantId(r.variant_id)
                          setQtyMultiplier(1)
                          focusScannerInput()
                        }}
                      >
                        {r.variant_name && r.variant_name !== 'Default' ? `${r.variant_name} • ` : ''}
                        {r.sku} — {fmtCurrency(r.retail_price)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* GIANT RETAIL PRICE BANNER */}
              <div className="giant-price-banner">
                <span className="price-badge-label">
                  Retail Selling Price
                  {selectedResult.unit_symbol ? ` (per ${selectedResult.unit_symbol})` : ''}
                </span>
                <div className="giant-price-number">
                  <small>Rs.</small>
                  {selectedResult.retail_price.toLocaleString('en-LK', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </div>
                <span className="price-vat-note">
                  {selectedResult.discount_percentage && selectedResult.discount_percentage > 0
                    ? `Configured item discount: ${selectedResult.discount_percentage}%`
                    : 'Standard retail floor price'}
                </span>
              </div>

              {/* MULTI-QTY QUICK FLOOR CALCULATOR */}
              <div className="rounded-lg bg-[#041917] border border-[#164e48] p-3 mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-teal-200">Quick Qty Total:</span>
                  <div className="inline-flex items-center rounded-md border border-[#164e48] bg-[#021210]">
                    <button
                      type="button"
                      aria-label="Decrease quantity"
                      onClick={() => setQtyMultiplier((q) => Math.max(1, q - 1))}
                      className="px-2 py-1 text-teal-300 hover:text-white cursor-pointer"
                    >
                      <Minus size={13} />
                    </button>
                    <input
                      type="number"
                      min={1}
                      value={qtyMultiplier}
                      aria-label="Price check quantity"
                      onChange={(e) => setQtyMultiplier(Math.max(1, Number(e.target.value) || 1))}
                      className="w-12 text-center text-xs font-bold text-white bg-transparent focus:outline-none"
                    />
                    <button
                      type="button"
                      aria-label="Increase quantity"
                      onClick={() => setQtyMultiplier((q) => q + 1)}
                      className="px-2 py-1 text-teal-300 hover:text-white cursor-pointer"
                    >
                      <Plus size={13} />
                    </button>
                  </div>
                  <div className="hidden sm:flex gap-1 no-print">
                    {[1, 2, 5, 10].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setQtyMultiplier(preset)}
                        className={`px-2 py-1 rounded text-[11px] font-semibold cursor-pointer transition ${
                          qtyMultiplier === preset
                            ? 'bg-emerald-600 text-white'
                            : 'bg-[#082622] text-teal-300 hover:text-white'
                        }`}
                      >
                        {preset}x
                      </button>
                    ))}
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-teal-300/75 block">
                    {qtyMultiplier} &times; {fmtCurrency(selectedResult.retail_price)}
                  </span>
                  <strong className="text-base font-extrabold text-emerald-300">
                    {fmtCurrency(selectedResult.retail_price * qtyMultiplier)}
                  </strong>
                </div>
              </div>

              {/* SECONDARY TIERS */}
              <div className="price-tier-grid">
                <div className="tier-card">
                  <span className="tier-label">Wholesale Price</span>
                  <strong className="tier-val">{fmtCurrency(selectedResult.wholesale_price)}</strong>
                  {qtyMultiplier > 1 && (
                    <span className="text-[10px] text-teal-300/75 mt-0.5 block">
                      {qtyMultiplier}x: {fmtCurrency(selectedResult.wholesale_price * qtyMultiplier)}
                    </span>
                  )}
                </div>
                <div className="tier-card">
                  <span className="tier-label">Special Offer Price</span>
                  <strong className="tier-val">{fmtCurrency(selectedResult.special_price)}</strong>
                  {qtyMultiplier > 1 && (
                    <span className="text-[10px] text-teal-300/75 mt-0.5 block">
                      {qtyMultiplier}x: {fmtCurrency(selectedResult.special_price * qtyMultiplier)}
                    </span>
                  )}
                </div>
                <div className="tier-card">
                  <span className="tier-label">Minimum Floor Price</span>
                  <strong className="tier-val text-amber-300">
                    {fmtCurrency(selectedResult.minimum_price)}
                  </strong>
                  <span className="text-[10px] text-teal-300/70 mt-0.5 block">Lowest allowed</span>
                </div>
              </div>

              {/* STAFF-ONLY COST / MARGIN TOGGLE */}
              <div className="mb-4 no-print">
                <button
                  type="button"
                  onClick={() => setShowCostMargin((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-300/80 hover:text-white cursor-pointer"
                >
                  {showCostMargin ? <EyeOff size={14} /> : <Eye size={14} />}
                  {showCostMargin ? 'Hide Staff Cost & Margin' : 'Show Staff Cost & Margin'}
                </button>
                {showCostMargin && (
                  <div className="mt-2 grid grid-cols-3 gap-2 rounded-lg bg-[#021210] border border-[#0f3833] p-2.5 text-xs">
                    <div>
                      <span className="text-[10px] text-teal-300/70 block">Purchase / Avg Cost</span>
                      <strong className="text-white">{fmtCurrency(unitCostRef)}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] text-teal-300/70 block">Unit Retail Profit</span>
                      <strong className={unitMarginAmount >= 0 ? 'text-emerald-300' : 'text-rose-400'}>
                        {fmtCurrency(unitMarginAmount)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[10px] text-teal-300/70 block">Retail Margin</span>
                      <strong className="text-cyan-300">{unitMarginPct.toFixed(1)}%</strong>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* QUICK ACTIONS */}
            <div className="price-actions-toolbar no-print flex-wrap">
              <button
                type="button"
                className="button primary"
                onClick={() => navigate('/sales/pos')}
              >
                <ReceiptText size={16} /> Open POS Terminal
              </button>
              <button
                type="button"
                className="button secondary"
                onClick={() =>
                  navigate(
                    `/inventory/generate-barcode?barcode=${encodeURIComponent(
                      selectedResult.barcode || selectedResult.sku
                    )}`
                  )
                }
              >
                <Printer size={16} /> Barcode Labels
              </button>
              <button
                type="button"
                className="button secondary"
                onClick={() => window.print()}
              >
                <Printer size={16} /> Print Shelf Price Card
              </button>
            </div>
          </section>

          {/* SIDEBAR: STOCK & SPECS */}
          <section className="content-panel price-stock-sidebar">
            <div className="panel-heading-bar">
              <div>
                <span className="eyebrow">Inventory Status</span>
                <h2 className="panel-title">
                  {branchId ? 'Selected Branch Stock' : 'Consolidated Stock'}
                </h2>
              </div>
            </div>

            <div className="stock-level-card">
              <div className="stock-big-number">
                <strong>{selectedResult.current_stock.toLocaleString('en-LK', { maximumFractionDigits: 2 })}</strong>
                <span>
                  On Hand ({selectedResult.unit_symbol || 'Units'})
                  {selectedResult.available_stock !== undefined &&
                  selectedResult.available_stock !== selectedResult.current_stock
                    ? ` • ${selectedResult.available_stock} Available`
                    : ''}
                </span>
              </div>

              {selectedResult.current_stock <= 0 ? (
                <div className="stock-alert-pill danger">
                  <TrendingDown size={14} /> Out of Stock
                </div>
              ) : selectedResult.current_stock <= selectedResult.reorder_level ? (
                <div className="stock-alert-pill danger">
                  <TrendingDown size={14} /> Low Stock (Reorder at {selectedResult.reorder_level})
                </div>
              ) : (
                <div className="stock-alert-pill safe">
                  <CheckCircle2 size={14} /> In Stock &amp; Ready
                </div>
              )}
            </div>

            <div className="spec-info-list">
              <div className="spec-row">
                <span className="text-muted">Reorder Threshold</span>
                <strong>{selectedResult.reorder_level} units</strong>
              </div>
              <div className="spec-row">
                <span className="text-muted">Minimum Floor Stock</span>
                <strong>{selectedResult.minimum_stock} units</strong>
              </div>
              <div className="spec-row">
                <span className="text-muted">Standard Warranty</span>
                <strong>
                  {selectedResult.warranty_days ? `${selectedResult.warranty_days} Days` : 'No Warranty'}
                </strong>
              </div>
              <div className="spec-row">
                <span className="text-muted">Catalog Status</span>
                <span className={`status-pill ${selectedResult.is_active ? 'ready' : 'inactive'}`}>
                  {selectedResult.is_active ? 'Active' : 'Inactive'}
                </span>
              </div>
            </div>

            {/* MULTI-BRANCH STOCK BREAKDOWN */}
            {selectedResult.branch_stocks && selectedResult.branch_stocks.length > 0 && (
              <div className="px-5 py-3 border-t border-[#164e48]">
                <div className="text-[11px] font-bold uppercase tracking-wider text-teal-300/80 mb-2 flex items-center gap-1.5">
                  <PackageCheck size={13} /> Stock by Branch
                </div>
                <div className="space-y-1.5 text-xs">
                  {selectedResult.branch_stocks.map((bs) => (
                    <div
                      key={bs.branch_id || bs.branch_name}
                      className="flex items-center justify-between text-slate-200"
                    >
                      <span className="truncate pr-2">{bs.branch_name}</span>
                      <strong
                        className={`font-mono ${
                          bs.quantity_on_hand > 0 ? 'text-emerald-300' : 'text-rose-400'
                        }`}
                      >
                        {bs.quantity_on_hand.toLocaleString('en-LK', { maximumFractionDigits: 2 })}
                      </strong>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* VECTOR BARCODE PREVIEW */}
            <div className="sidebar-barcode-box">
              <span className="text-muted text-xs block mb-1">Scanned Barcode Stamp</span>
              <div
                dangerouslySetInnerHTML={{
                  __html: generateBarcodeSvg(selectedResult.barcode || selectedResult.sku, {
                    height: 42,
                    fontSize: 10,
                  }),
                }}
              />
            </div>
          </section>
        </div>
      ) : (
        /* INITIAL READY TO SCAN STATE */
        <div className="content-panel scanner-ready-state">
          <Sparkles size={48} className="text-emerald-500 mb-3 mx-auto" />
          <h2 className="text-xl font-bold text-white">Ready to Scan</h2>
          <p>
            Scan any product barcode with your handheld scanner or camera, or type a SKU / product name to view instant Baby Bloom retail pricing, tiers, and live stock availability.
          </p>
          <div className="mt-4 flex justify-center gap-2 no-print">
            <button
              type="button"
              className="button primary inline-flex items-center gap-1.5"
              onClick={() => setScannerModalOpen(true)}
            >
              <Camera size={16} /> Launch Camera Scanner
            </button>
          </div>
        </div>
      )}

      {/* RAPID SCAN HISTORY QUEUE */}
      {scanHistory.length > 0 && (
        <section className="content-panel p-4 no-print">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-[#0f3833]">
            <div className="flex items-center gap-2">
              <History size={16} className="text-emerald-400" />
              <h2 className="text-sm font-bold text-white m-0">
                Rapid Scan Session History ({scanHistory.length})
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setScanHistory([])}
              className="inline-flex items-center gap-1 text-xs text-rose-300 hover:text-rose-200 cursor-pointer"
            >
              <Trash2 size={13} /> Clear Session
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {scanHistory.map((entry) => {
              const isCurrent = selectedResult?.variant_id === entry.variantId
              return (
                <button
                  key={entry.variantId}
                  type="button"
                  onClick={() => handleSelectHistoryItem(entry)}
                  className={`text-left rounded-lg p-3 border transition cursor-pointer ${
                    isCurrent
                      ? 'bg-emerald-950/40 border-emerald-500/60'
                      : 'bg-[#041917] border-[#164e48] hover:border-emerald-500/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">
                        {entry.result.product_name}
                      </div>
                      <div className="text-[11px] text-teal-300/75 truncate">
                        {entry.result.sku}
                        {entry.result.barcode ? ` • ${entry.result.barcode}` : ''}
                      </div>
                    </div>
                    <span className="px-1.5 py-0.5 rounded bg-[#082622] border border-[#164e48] text-[10px] font-bold text-emerald-300 shrink-0">
                      {entry.scanCount > 1 ? `x${entry.scanCount}` : entry.scannedAt}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs">
                    <span className="font-mono font-bold text-emerald-300">
                      {fmtCurrency(entry.result.retail_price)}
                    </span>
                    <span
                      className={`text-[11px] font-semibold ${
                        entry.result.current_stock > 0 ? 'text-teal-200' : 'text-rose-400'
                      }`}
                    >
                      Stock: {entry.result.current_stock}
                    </span>
                  </div>
                </button>
              )
            })}
          </div>
        </section>
      )}

      {/* CAMERA BARCODE SCANNER MODAL */}
      <BarcodeScannerModal
        isOpen={scannerModalOpen}
        onClose={() => {
          setScannerModalOpen(false)
          focusScannerInput()
        }}
        onScan={handleCameraScan}
        title="Rapid Floor Barcode Scanner"
      />
    </div>
  )
}
