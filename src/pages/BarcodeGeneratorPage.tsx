import { useState, useMemo, useEffect } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Barcode as BarcodeIcon,
  Printer,
  Search,
  Plus,
  Trash2,
  Sparkles,
  Layers,
  Settings2,
  CheckCircle2,
  Sliders,
  Calendar,
  PlusCircle,
  FileText,
  Tag,
  Check,
  Download,
  Upload,
  Boxes,
  Eye,
  X,
  Copy,
  Hash,
  Save,
} from 'lucide-react'
import { generateBarcodeSvg } from '../lib/barcodeGenerator'
import { formatLkr } from '../lib/currency'
import {
  type BarcodeLabelTemplate,
  deleteBarcodeTemplate,
  fetchBarcodeTemplates,
  lookupPriceCheck,
  saveBarcodeTemplate,
  type PriceCheckResult,
} from '../services/extrasService'
import { listOpeningStockVariants, listCurrentStock } from '../services/inventory'
import { logSystemAction } from '../services/auditService'
import { useBranchStore } from '../stores/branchStore'

interface BatchItem {
  id: string
  product_name: string
  variant_name: string
  sku: string
  barcode: string
  retail_price: number
  copies: number
  mfg_date?: string
  exp_date?: string
  batch_number?: string
}

const BATCH_STORAGE_KEY = 'bb_barcode_batch_queue_v1'

const PRESET_TEMPLATES: BarcodeLabelTemplate[] = [
  {
    template_name: 'Single Thermal 50mm × 25mm (Standard Retail)',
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
    template_name: 'Single Thermal 40mm × 30mm (Baby Garment Tag)',
    paper_width_mm: 40,
    paper_height_mm: 30,
    columns: 1,
    show_barcode: true,
    show_price: true,
    show_mfg_date: false,
    show_exp_date: false,
    is_default: false,
  },
  {
    template_name: 'Single Thermal 38mm × 25mm (Compact Jewellery / Cosmetics)',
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
    template_name: 'Single Thermal 50mm × 30mm (Apparel Care & Price Tag)',
    paper_width_mm: 50,
    paper_height_mm: 30,
    columns: 1,
    show_barcode: true,
    show_price: true,
    show_mfg_date: true,
    show_exp_date: false,
    is_default: false,
  },
  {
    template_name: 'Warehouse / Shipping Carton 100mm × 50mm',
    paper_width_mm: 100,
    paper_height_mm: 50,
    columns: 1,
    show_barcode: true,
    show_price: false,
    show_mfg_date: true,
    show_exp_date: true,
    is_default: false,
  },
  {
    template_name: 'A4 Sheet 24-Up (3 Columns × 8 Rows, 70mm × 37mm)',
    paper_width_mm: 70,
    paper_height_mm: 37,
    columns: 3,
    show_barcode: true,
    show_price: true,
    show_mfg_date: true,
    show_exp_date: true,
    is_default: false,
  },
  {
    template_name: 'A4 Sheet 40-Up (4 Columns × 10 Rows, 52.5mm × 29.7mm)',
    paper_width_mm: 52.5,
    paper_height_mm: 29.7,
    columns: 4,
    show_barcode: true,
    show_price: true,
    show_mfg_date: false,
    show_exp_date: false,
    is_default: false,
  },
  {
    template_name: 'A4 Sheet 65-Up Mini (5 Columns × 13 Rows, 38.1mm × 21.2mm)',
    paper_width_mm: 38.1,
    paper_height_mm: 21.2,
    columns: 5,
    show_barcode: true,
    show_price: true,
    show_mfg_date: false,
    show_exp_date: false,
    is_default: false,
  },
]

export const BarcodeGeneratorPage: React.FC = () => {
  const branchId = useBranchStore((state) => state.branchId)
  const queryClient = useQueryClient()
  const [searchParams] = useSearchParams()

  // ── Navigation Tabs ──────────────────────────────────────────────────────────
  const [activeTab, setActiveTab] = useState<'single' | 'batch' | 'templates'>('single')

  // ── Pre-filled Form Values (prevents blank/overlapping defaults) ─────────────
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedProduct, setSelectedProduct] = useState<PriceCheckResult | null>(null)
  const [customTitle, setCustomTitle] = useState('Baby Bloom Organic Cotton Romper 3-Pack')
  const [customBarcode, setCustomBarcode] = useState('88510001')
  const [customPrice, setCustomPrice] = useState<number | ''>(3850)
  const [mfgDate, setMfgDate] = useState('')
  const [expDate, setExpDate] = useState('')
  const [batchNo, setBatchNo] = useState('LOT-26B')
  const [singleCopies, setSingleCopies] = useState<number>(1)

  // ── Label Layout & Elements Options ──────────────────────────────────────────
  const [storeHeader, setStoreHeader] = useState('BABY BLOOM')
  const [footerTagline, setFooterTagline] = useState('AUTHENTIC')
  const [currencySymbol, setCurrencySymbol] = useState<'Rs.' | 'LKR ' | '$' | ''>('Rs.')
  const [borderStyle, setBorderStyle] = useState<'dashed' | 'solid' | 'none'>('dashed')
  const [showCompany, setShowCompany] = useState(true)
  const [showBarcode] = useState(true)
  const [showPrice, setShowPrice] = useState(true)
  const [showMfgExp, setShowMfgExp] = useState(false)
  const [showBatch, setShowBatch] = useState(false)
  const [showHumanReadable, setShowHumanReadable] = useState(true)
  const [barcodeHeight, setBarcodeHeight] = useState<number>(42)
  const [barcodeFontSize, setBarcodeFontSize] = useState<number>(10)
  const [previewScale, setPreviewScale] = useState<number>(1.0)

  // ── Template State ───────────────────────────────────────────────────────────
  const [selectedPresetIndex, setSelectedPresetIndex] = useState(0)
  const [selectedSavedTemplate, setSelectedSavedTemplate] = useState<BarcodeLabelTemplate | null>(null)
  const [customTemplateName, setCustomTemplateName] = useState('Baby Bloom Custom Label')
  const [customWidthMm, setCustomWidthMm] = useState<number>(50)
  const [customHeightMm, setCustomHeightMm] = useState<number>(25)
  const [customColumns, setCustomColumns] = useState<number>(1)
  const [isCustomTemplate, setIsCustomTemplate] = useState(false)

  // ── Batch Queue State (Persisted in localStorage) ────────────────────────────
  const [batchQueue, setBatchQueue] = useState<BatchItem[]>(() => {
    try {
      const saved = localStorage.getItem(BATCH_STORAGE_KEY)
      if (saved) {
        const parsed = JSON.parse(saved)
        if (Array.isArray(parsed)) return parsed as BatchItem[]
      }
    } catch {}
    return []
  })

  useEffect(() => {
    try {
      localStorage.setItem(BATCH_STORAGE_KEY, JSON.stringify(batchQueue))
    } catch {}
  }, [batchQueue])

  const [batchSearchSelected, setBatchSearchSelected] = useState('')
  const [batchInitialCopies, setBatchInitialCopies] = useState<number>(5)

  // ── Modals State ─────────────────────────────────────────────────────────────
  const [bulkModalOpen, setBulkModalOpen] = useState(false)
  const [bulkSearch, setBulkSearch] = useState('')
  const [bulkSelectedIds, setBulkSelectedIds] = useState<string[]>([])
  const [bulkCopyMode, setBulkCopyMode] = useState<'fixed' | 'stock'>('fixed')
  const [bulkFixedCopies, setBulkFixedCopies] = useState<number>(4)

  const [seqModalOpen, setSeqModalOpen] = useState(false)
  const [seqPrefix, setSeqPrefix] = useState('20088')
  const [seqStart, setSeqStart] = useState<number>(1001)
  const [seqCount, setSeqCount] = useState<number>(10)
  const [seqTitle, setSeqTitle] = useState('Baby Bloom Assorted Apparel Tag')
  const [seqPrice, setSeqPrice] = useState<number>(2450)
  const [seqCopiesEach, setSeqCopiesEach] = useState<number>(1)

  const [csvModalOpen, setCsvModalOpen] = useState(false)
  const [csvText, setCsvText] = useState('')

  const [sheetPreviewModalOpen, setSheetPreviewModalOpen] = useState(false)
  const [sheetPreviewMode, setSheetPreviewMode] = useState<'single' | 'batch'>('batch')

  // ── Notifications / Toast ────────────────────────────────────────────────────
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'info' | 'error' } | null>(null)
  const showToast = (text: string, type: 'success' | 'info' | 'error' = 'success') => {
    setToastMessage({ text, type })
    setTimeout(() => setToastMessage(null), 3500)
  }

  // ── Active Template Calculation ──────────────────────────────────────────────
  const { data: savedTemplates = [] } = useQuery({
    queryKey: ['barcode-saved-templates'],
    queryFn: fetchBarcodeTemplates,
    staleTime: 30_000,
  })

  const saveTemplateMutation = useMutation({
    mutationFn: (tpl: BarcodeLabelTemplate) => saveBarcodeTemplate(tpl),
    onSuccess: (saved) => {
      setSelectedSavedTemplate(saved)
      setIsCustomTemplate(false)
      void queryClient.invalidateQueries({ queryKey: ['barcode-saved-templates'] })
      showToast(`Saved template "${saved.template_name}"`, 'success')
    },
    onError: (err: unknown) => {
      showToast(err instanceof Error ? err.message : 'Unable to save template', 'error')
    },
  })

  const deleteTemplateMutation = useMutation({
    mutationFn: (id: string) => deleteBarcodeTemplate(id),
    onSuccess: (_res, deletedId) => {
      if (selectedSavedTemplate?.id === deletedId) {
        setSelectedSavedTemplate(null)
      }
      void queryClient.invalidateQueries({ queryKey: ['barcode-saved-templates'] })
      showToast('Deleted custom template', 'info')
    },
  })

  // Preload item cleanly if navigated from Price Checker / Product catalog (?barcode=...)
  useEffect(() => {
    const paramCode = (
      searchParams.get('barcode') ||
      searchParams.get('sku') ||
      searchParams.get('q') ||
      ''
    ).trim()
    if (!paramCode) return
    let cancelled = false
    void lookupPriceCheck(paramCode, branchId || undefined).then((matches) => {
      if (cancelled || !matches || matches.length === 0) return
      const prod = matches[0]
      if (!prod) return
      setSelectedProduct(prod)
      setCustomTitle(prod.product_name)
      setCustomBarcode(prod.barcode || prod.sku)
      setCustomPrice(prod.retail_price)
      showToast(`Loaded "${prod.product_name}" (${prod.sku}) for label design`, 'info')
    })
    return () => {
      cancelled = true
    }
  }, [searchParams, branchId])

  const currentTemplate: BarcodeLabelTemplate = useMemo(() => {
    if (selectedSavedTemplate) {
      return selectedSavedTemplate
    }
    if (isCustomTemplate) {
      return {
        template_name: customTemplateName.trim() || `Custom ${customWidthMm}mm × ${customHeightMm}mm`,
        paper_width_mm: customWidthMm,
        paper_height_mm: customHeightMm,
        columns: customColumns,
        show_barcode: showBarcode,
        show_price: showPrice,
        show_mfg_date: showMfgExp,
        show_exp_date: showMfgExp,
        is_default: false,
      }
    }
    return (PRESET_TEMPLATES[selectedPresetIndex] ?? PRESET_TEMPLATES[0])!
  }, [
    selectedSavedTemplate,
    isCustomTemplate,
    customTemplateName,
    customWidthMm,
    customHeightMm,
    customColumns,
    showBarcode,
    showPrice,
    showMfgExp,
    selectedPresetIndex,
  ])

  // ── Product Searches ─────────────────────────────────────────────────────────
  const { data: searchResults = [], isLoading: isSearching } = useQuery({
    queryKey: ['barcode-live-search', searchQuery, branchId],
    queryFn: () => lookupPriceCheck(searchQuery, branchId || undefined),
    enabled: searchQuery.trim().length > 1,
    staleTime: 0,
    refetchOnMount: 'always',
  })

  const { data: allCatalogVariants = [] } = useQuery({
    queryKey: ['barcode-catalog-variants'],
    queryFn: () => listOpeningStockVariants(),
    staleTime: 0,
    refetchOnMount: 'always',
  })

  const { data: currentStockPage } = useQuery({
    queryKey: ['barcode-current-stock-lookup'],
    queryFn: () => listCurrentStock({ page: 1, pageSize: 500 }),
    staleTime: 0,
    refetchOnMount: 'always',
  })

  const stockByVariantMap = useMemo(() => {
    const map = new Map<string, number>()
    for (const r of currentStockPage?.rows ?? []) {
      const prev = map.get(r.product_variant_id) ?? 0
      map.set(r.product_variant_id, prev + Number(r.quantity_on_hand || 0))
    }
    return map
  }, [currentStockPage])

  const filteredBulkVariants = useMemo(() => {
    if (!bulkSearch.trim()) return allCatalogVariants
    const q = bulkSearch.trim().toLowerCase()
    return allCatalogVariants.filter(
      v =>
        v.product_name.toLowerCase().includes(q) ||
        v.sku.toLowerCase().includes(q) ||
        (v.barcode && v.barcode.toLowerCase().includes(q)) ||
        v.variant_name.toLowerCase().includes(q)
    )
  }, [allCatalogVariants, bulkSearch])

  // Set selected product from live search
  const handleSelectProduct = (prod: PriceCheckResult) => {
    setSelectedProduct(prod)
    setCustomTitle(prod.product_name)
    setCustomBarcode(prod.barcode || prod.sku)
    setCustomPrice(prod.retail_price)
    setSearchQuery('')
    showToast(`Loaded "${prod.product_name}" (${prod.sku})`, 'info')
  }

  // Generate unique barcode number
  const handleGenerateRandomBarcode = () => {
    const randomSuffix = Math.floor(100000 + Math.random() * 900000)
    const gen = `200${randomSuffix}`
    setCustomBarcode(gen)
    showToast(`Generated Barcode: ${gen}`, 'info')
  }

  // Active Barcode & Title & Price
  const activeBarcode = useMemo(() => {
    if (customBarcode.trim()) return customBarcode.trim()
    if (selectedProduct) return selectedProduct.barcode || selectedProduct.sku
    return '88510001'
  }, [customBarcode, selectedProduct])

  const activeTitle = useMemo(() => {
    if (customTitle.trim()) return customTitle.trim()
    if (selectedProduct) return selectedProduct.product_name
    return 'Baby Bloom Organic Cotton Romper'
  }, [customTitle, selectedProduct])

  const activePrice = useMemo(() => {
    if (customPrice !== '') return Number(customPrice)
    if (selectedProduct) return selectedProduct.retail_price
    return 3850
  }, [customPrice, selectedProduct])

  // Single SVG generation
  const singleSvgMarkup = useMemo(() => {
    return generateBarcodeSvg(activeBarcode, {
      height: barcodeHeight,
      fontSize: barcodeFontSize,
      showText: showHumanReadable,
      margin: 2,
    })
  }, [activeBarcode, barcodeHeight, barcodeFontSize, showHumanReadable])

  // Download Single SVG File
  const handleDownloadSvg = () => {
    const blob = new Blob([singleSvgMarkup], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `barcode-${activeBarcode}.svg`
    a.click()
    URL.revokeObjectURL(url)
    showToast(`Downloaded vector barcode-${activeBarcode}.svg`, 'success')
  }

  // Download High-DPI PNG Barcode Sticker
  const handleDownloadPng = () => {
    const svgBlob = new Blob([singleSvgMarkup], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(svgBlob)
    const img = new Image()
    img.onload = () => {
      const paddingX = 28
      const topHeight = showCompany ? 52 : 34
      const bottomHeight = showPrice ? 34 : 18
      const width = Math.max(380, img.width * 2 + paddingX * 2)
      const height = topHeight + barcodeHeight * 2 + bottomHeight
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (ctx) {
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, width, height)
        ctx.fillStyle = '#0f172a'
        ctx.textAlign = 'center'
        let cursorY = 18
        if (showCompany) {
          ctx.font = 'bold 12px Arial, sans-serif'
          ctx.fillText(storeHeader.toUpperCase(), width / 2, cursorY)
          cursorY += 18
        }
        ctx.font = 'bold 14px Arial, sans-serif'
        ctx.fillText(activeTitle.slice(0, 46), width / 2, cursorY)
        ctx.drawImage(img, paddingX, topHeight - 4, width - paddingX * 2, barcodeHeight * 2)
        if (showPrice) {
          ctx.font = '900 15px Arial, sans-serif'
          ctx.fillText(`${currencySymbol}${activePrice.toFixed(2)}`, width / 2, height - 10)
        }
        const pngUrl = canvas.toDataURL('image/png')
        const a = document.createElement('a')
        a.href = pngUrl
        a.download = `barcode-${activeBarcode}.png`
        a.click()
        showToast(`Downloaded raster barcode-${activeBarcode}.png`, 'success')
      }
      URL.revokeObjectURL(url)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      showToast('Unable to rasterize PNG barcode image', 'error')
    }
    img.src = url
  }

  // ── Batch Operations ─────────────────────────────────────────────────────────
  const handleAddToBatch = (prod?: PriceCheckResult | null, copiesCount: number = singleCopies) => {
    const title = prod ? prod.product_name : activeTitle
    const sku = prod ? prod.sku : selectedProduct?.sku || activeBarcode
    const barcode = prod ? prod.barcode || prod.sku : activeBarcode
    const price = prod ? prod.retail_price : activePrice

    const existingIdx = batchQueue.findIndex((b) => b.sku === sku && b.barcode === barcode)
    if (existingIdx >= 0) {
      setBatchQueue((prev) =>
        prev.map((item, idx) => (idx === existingIdx ? { ...item, copies: item.copies + copiesCount } : item))
      )
      showToast(`Updated batch copies for ${sku} (+${copiesCount})`, 'info')
    } else {
      const newItem: BatchItem = {
        id: crypto.randomUUID(),
        product_name: title,
        variant_name: '',
        sku,
        barcode,
        retail_price: price,
        copies: copiesCount,
        mfg_date: mfgDate || undefined,
        exp_date: expDate || undefined,
        batch_number: batchNo || undefined,
      }
      setBatchQueue((prev) => [...prev, newItem])
      showToast(`Added ${sku} to Batch Queue (${copiesCount} copies)`, 'success')
    }
  }

  const handleAddCatalogVariantToBatch = (variantId: string, copiesCount: number) => {
    const found = allCatalogVariants.find((v) => v.id === variantId)
    if (!found) return
    const existingIdx = batchQueue.findIndex((b) => b.sku === found.sku)
    if (existingIdx >= 0) {
      setBatchQueue((prev) =>
        prev.map((item, idx) => (idx === existingIdx ? { ...item, copies: item.copies + copiesCount } : item))
      )
    } else {
      const newItem: BatchItem = {
        id: crypto.randomUUID(),
        product_name: found.product_name,
        variant_name: found.variant_name,
        sku: found.sku,
        barcode: found.barcode || found.sku,
        retail_price: found.retail_price,
        copies: copiesCount,
      }
      setBatchQueue((prev) => [...prev, newItem])
    }
    setBatchSearchSelected('')
    showToast(`Added ${found.sku} (${copiesCount} labels) to queue`, 'success')
  }

  // Bulk stage selected catalog items
  const handleStageBulkSelected = () => {
    if (bulkSelectedIds.length === 0) {
      showToast('Select at least one product to stage', 'error')
      return
    }
    let stagedLabels = 0
    const additions: BatchItem[] = []
    for (const id of bulkSelectedIds) {
      const v = allCatalogVariants.find(item => item.id === id)
      if (!v) continue
      const stockQty = stockByVariantMap.get(v.id) ?? 10
      const copies = bulkCopyMode === 'stock' ? Math.max(1, stockQty) : Math.max(1, bulkFixedCopies)
      stagedLabels += copies
      additions.push({
        id: crypto.randomUUID(),
        product_name: v.product_name,
        variant_name: v.variant_name,
        sku: v.sku,
        barcode: v.barcode || v.sku,
        retail_price: v.retail_price,
        copies,
      })
    }
    setBatchQueue(prev => [...prev, ...additions])
    setBulkModalOpen(false)
    setBulkSelectedIds([])
    setActiveTab('batch')
    showToast(`Staged ${additions.length} SKUs (${stagedLabels} total labels) into Batch Queue`, 'success')
  }

  // Generate Sequential Series into Batch Queue
  const handleGenerateSequentialSeries = () => {
    const count = Math.min(200, Math.max(1, seqCount))
    const newItems: BatchItem[] = []
    for (let i = 0; i < count; i++) {
      const num = seqStart + i
      const code = `${seqPrefix}${num}`
      newItems.push({
        id: crypto.randomUUID(),
        product_name: `${seqTitle} #${num}`,
        variant_name: 'Sequential Batch',
        sku: `SEQ-${num}`,
        barcode: code,
        retail_price: Number(seqPrice || 0),
        copies: Math.max(1, seqCopiesEach),
        batch_number: batchNo || undefined,
      })
    }
    setBatchQueue(prev => [...prev, ...newItems])
    setSeqModalOpen(false)
    setActiveTab('batch')
    showToast(`Generated ${count} sequential barcodes (${seqPrefix}${seqStart} – ${seqPrefix}${seqStart + count - 1})`, 'success')
  }

  // Import CSV into Batch Queue
  const handleImportCsv = () => {
    const lines = csvText
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(Boolean)
    if (lines.length === 0) {
      showToast('No CSV rows found to import', 'error')
      return
    }
    const imported: BatchItem[] = []
    for (const line of lines) {
      const parts = line.split(',').map(p => p.trim())
      if (parts.length < 2) continue
      const [sku, name, barcode, priceStr, copiesStr] = parts
      if (sku?.toLowerCase() === 'sku') continue
      imported.push({
        id: crypto.randomUUID(),
        sku: sku || 'SKU-01',
        product_name: name || sku || 'Product',
        variant_name: 'CSV Import',
        barcode: barcode || sku || '2001001',
        retail_price: Number(priceStr) || 0,
        copies: Math.max(1, Number(copiesStr) || 1),
      })
    }
    if (imported.length === 0) {
      showToast('Could not parse valid CSV rows', 'error')
      return
    }
    setBatchQueue(prev => [...prev, ...imported])
    setCsvModalOpen(false)
    setActiveTab('batch')
    showToast(`Imported ${imported.length} products into Batch Queue`, 'success')
  }

  // Export Batch Queue to CSV
  const handleExportBatchCsv = () => {
    if (batchQueue.length === 0) {
      showToast('Batch queue is empty', 'error')
      return
    }
    const headers = ['SKU', 'Product Name', 'Variant', 'Barcode', 'Retail Price', 'Copies', 'Batch No', 'MFD', 'EXP']
    const csv = [
      headers.join(','),
      ...batchQueue.map(it =>
        [
          JSON.stringify(it.sku),
          JSON.stringify(it.product_name),
          JSON.stringify(it.variant_name || ''),
          JSON.stringify(it.barcode),
          it.retail_price,
          it.copies,
          JSON.stringify(it.batch_number || ''),
          JSON.stringify(it.mfg_date || ''),
          JSON.stringify(it.exp_date || ''),
        ].join(',')
      ),
    ].join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `barcode-batch-queue-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
    showToast(`Exported ${batchQueue.length} queued items to CSV`, 'success')
  }

  const handleUpdateBatchCopies = (id: string, copies: number) => {
    if (copies <= 0) {
      setBatchQueue((prev) => prev.filter((b) => b.id !== id))
    } else {
      setBatchQueue((prev) => prev.map((b) => (b.id === id ? { ...b, copies } : b)))
    }
  }

  const handleRemoveBatchItem = (id: string) => {
    setBatchQueue((prev) => prev.filter((b) => b.id !== id))
  }

  // Total batch labels count
  const totalBatchLabelsCount = useMemo(() => {
    return batchQueue.reduce((acc, it) => acc + it.copies, 0)
  }, [batchQueue])

  // Calculated Sheet requirement for multi-column layouts
  const calculatedSheets = useMemo(() => {
    if (currentTemplate.columns <= 1) return null
    const rowsPerSheet = currentTemplate.columns === 3 ? 8 : currentTemplate.columns === 4 ? 10 : 13
    const labelsPerSheet = currentTemplate.columns * rowsPerSheet
    const sheets = Math.ceil(totalBatchLabelsCount / labelsPerSheet)
    return { labelsPerSheet, sheets }
  }, [totalBatchLabelsCount, currentTemplate])

  // ── Print Triggers ───────────────────────────────────────────────────────────
  const [printMode, setPrintMode] = useState<'single' | 'batch'>('single')

  const printLabelsInIframe = (labels: Array<{
    title: string
    barcode: string
    sku: string
    price: number
    mfg_date?: string
    exp_date?: string
    batch_number?: string
  }>) => {
    if (labels.length === 0) return
    const isMultiCol = currentTemplate.columns > 1
    const wMm = currentTemplate.paper_width_mm
    const hMm = currentTemplate.paper_height_mm
    const escapeHtml = (s: string) =>
      String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

    const labelsHtml = labels
      .map((lbl) => {
        const svg = generateBarcodeSvg(lbl.barcode, {
          height: barcodeHeight,
          fontSize: barcodeFontSize,
          showText: showHumanReadable,
          margin: 2,
        })
        const footerLeft =
          showMfgExp && (lbl.mfg_date || lbl.exp_date)
            ? `<div class="p-dates">${lbl.mfg_date ? `<div>M:${escapeHtml(lbl.mfg_date)}</div>` : ''}${lbl.exp_date ? `<div>E:${escapeHtml(lbl.exp_date)}</div>` : ''}</div>`
            : `<span class="p-sku">${escapeHtml(showBatch && lbl.batch_number ? `LOT:${lbl.batch_number}` : lbl.sku || footerTagline || lbl.barcode)}</span>`

        return `
          <div class="label-box">
            ${showCompany ? `<div class="p-store">${escapeHtml(storeHeader)}</div>` : ''}
            <div class="p-title">${escapeHtml(lbl.title)}</div>
            ${showBarcode ? `<div class="p-barcode">${svg}</div>` : ''}
            <div class="p-footer">
              ${footerLeft}
              ${showPrice ? `<div class="p-price">${escapeHtml(currencySymbol)}${Number(lbl.price || 0).toFixed(2)}</div>` : ''}
            </div>
          </div>
        `
      })
      .join('')

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Print Barcode Labels</title>
  <style>
    @page {
      size: ${isMultiCol ? 'A4 portrait' : `${wMm}mm ${hMm}mm`};
      margin: ${isMultiCol ? '8mm' : '0'};
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: Arial, Helvetica, sans-serif;
      color: #000;
      background: #fff;
      ${isMultiCol ? `display: grid; grid-template-columns: repeat(${currentTemplate.columns}, ${wMm}mm); gap: 2mm; justify-content: center;` : ''}
    }
    .label-box {
      width: ${wMm}mm;
      height: ${hMm}mm;
      padding: 1.5mm 2mm;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      overflow: hidden;
      ${isMultiCol ? `border: 0.5px ${borderStyle === 'none' ? 'transparent' : borderStyle} #999; page-break-inside: avoid;` : 'page-break-after: always;'}
    }
    .label-box:last-child { ${!isMultiCol ? 'page-break-after: auto;' : ''} }
    .p-store { font-size: 6pt; font-weight: 800; letter-spacing: 0.06em; text-align: center; text-transform: uppercase; }
    .p-title { font-size: 7pt; font-weight: 700; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .p-barcode { width: 100%; text-align: center; margin: 0.5mm 0; }
    .p-barcode svg { width: 100%; height: auto; max-height: 12mm; }
    .p-footer { display: flex; justify-content: space-between; align-items: center; border-top: 0.5px solid #000; padding-top: 0.5mm; line-height: 1; }
    .p-dates { font-size: 5.5pt; font-weight: bold; }
    .p-sku { font-size: 6pt; font-weight: bold; font-family: 'Courier New', monospace; }
    .p-price { font-size: 9pt; font-weight: 900; }
  </style>
</head>
<body>${labelsHtml}</body>
</html>`

    const iframe = document.createElement('iframe')
    iframe.style.position = 'fixed'
    iframe.style.right = '0'
    iframe.style.bottom = '0'
    iframe.style.width = '0'
    iframe.style.height = '0'
    iframe.style.border = '0'
    document.body.appendChild(iframe)

    const doc = iframe.contentWindow?.document
    if (!doc) {
      document.body.removeChild(iframe)
      return
    }
    doc.open()
    doc.write(html)
    doc.close()

    setTimeout(() => {
      iframe.contentWindow?.focus()
      iframe.contentWindow?.print()
      setTimeout(() => {
        if (document.body.contains(iframe)) document.body.removeChild(iframe)
      }, 1500)
    }, 150)
  }

  const handlePrintSingle = () => {
    const count = Math.max(1, Number(singleCopies) || 1)
    setPrintMode('single')
    void logSystemAction({
      branchId: branchId || undefined,
      eventType: 'other',
      severity: 'info',
      targetTable: 'product_barcodes',
      action: 'barcode_single_printed',
      title: `Barcode Label Printed (${count} copies)`,
      details: {
        barcode: activeBarcode,
        product: activeTitle,
        variant: (selectedProduct as { variant_name?: string } | null)?.variant_name || '',
        price: activePrice || 0,
        copies: count,
        template: currentTemplate.template_name,
      },
    })
    printLabelsInIframe(
      Array.from({ length: count }).map(() => ({
        title: activeTitle,
        barcode: activeBarcode,
        sku: selectedProduct?.sku || activeBarcode,
        price: activePrice,
        mfg_date: mfgDate || undefined,
        exp_date: expDate || undefined,
        batch_number: batchNo || undefined,
      }))
    )
  }

  const handlePrintBatch = () => {
    if (batchQueue.length === 0) {
      showToast('Batch queue is empty. Please add products first.', 'error')
      return
    }
    setPrintMode('batch')
    void logSystemAction({
      branchId: branchId || undefined,
      eventType: 'other',
      severity: 'info',
      targetTable: 'product_barcodes',
      action: 'barcode_batch_printed',
      title: `Batch Barcodes Printed (${totalBatchLabelsCount} labels)`,
      details: {
        total_labels: totalBatchLabelsCount,
        products_count: batchQueue.length,
        template: currentTemplate.template_name,
      },
    })
    const expanded = batchQueue.flatMap((item) =>
      Array.from({ length: Math.max(1, Number(item.copies) || 1) }).map(() => ({
        title: item.product_name,
        barcode: item.barcode,
        sku: item.sku || item.barcode,
        price: item.retail_price,
        mfg_date: item.mfg_date,
        exp_date: item.exp_date,
        batch_number: item.batch_number,
      }))
    )
    printLabelsInIframe(expanded)
  }

  // Calculate proportional preview dimensions (crisp, high-DPI display size)
  const previewCardStyle = useMemo(() => {
    const baseWidth = 320
    const ratio = currentTemplate.paper_height_mm / currentTemplate.paper_width_mm
    const calculatedHeight = Math.round(baseWidth * ratio)
    const height = Math.max(145, Math.min(260, calculatedHeight))
    return {
      width: `${baseWidth}px`,
      minHeight: `${height}px`,
    }
  }, [currentTemplate])

  return (
    <div
      className="min-h-screen text-slate-100 p-4 md:p-6"
      style={{
        background: 'radial-gradient(circle at 50% 20%, #0e3b37 0%, #082321 55%, #031413 100%)',
      }}
    >
      {/* Toast Alert */}
      {toastMessage && (
        <div
          className={`no-print fixed bottom-6 right-6 z-50 px-4 py-3 rounded-xl border shadow-2xl flex items-center gap-3 backdrop-blur-md transition-all duration-300 ${
            toastMessage.type === 'error'
              ? 'bg-rose-950/90 border-rose-500/50 text-rose-200'
              : toastMessage.type === 'info'
              ? 'bg-cyan-950/90 border-cyan-500/50 text-cyan-200'
              : 'bg-emerald-950/90 border-emerald-500/50 text-emerald-200'
          }`}
        >
          <CheckCircle2 className="w-5 h-5 text-emerald-400" />
          <span className="text-sm font-medium">{toastMessage.text}</span>
        </div>
      )}

      <div className="max-w-7xl mx-auto space-y-6 no-print">
        {/* Main Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-teal-900/40 pb-5">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-gradient-to-br from-teal-500/20 to-emerald-500/20 border border-teal-500/30 rounded-2xl shadow-lg shadow-teal-950/30">
              <BarcodeIcon className="w-8 h-8 text-teal-300" />
            </div>
            <div>
              <nav className="breadcrumbs mb-1" aria-label="Breadcrumb">
                <Link to="/dashboard">Home</Link>
                <span>/</span>
                <span>Extras</span>
                <span>/</span>
                <span aria-current="page">Barcode Labels</span>
              </nav>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-2xl font-bold tracking-tight text-white">
                  Barcode Generator &amp; Batch Label Designer
                </h1>
                <span className="px-2.5 py-0.5 text-xs font-semibold rounded-full bg-teal-500/20 border border-teal-500/40 text-teal-300">
                  Thermal &amp; A4 Multi-Sheet Ready
                </span>
              </div>
              <p className="text-sm text-teal-200/70 mt-0.5">
                Generate high-density Code-128 vector barcodes, customize label dimensions, and batch-print sticker rolls.
              </p>
            </div>
          </div>

          {/* Sub-nav pills & Quick Modal Triggers */}
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setBulkModalOpen(true)}
              className="px-3 py-1.5 rounded-lg text-xs font-bold text-white bg-cyan-600 hover:bg-cyan-500 border border-cyan-400/40 flex items-center gap-1.5 shadow-sm transition"
            >
              <Boxes className="w-3.5 h-3.5" />
              Bulk Add SKUs
            </button>
            <button
              type="button"
              onClick={() => setSeqModalOpen(true)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-amber-200 bg-amber-950/60 border border-amber-700/50 hover:bg-amber-900/60 flex items-center gap-1.5 transition"
            >
              <Hash className="w-3.5 h-3.5 text-amber-400" />
              Sequential Series
            </button>
            <button
              type="button"
              onClick={() => {
                setSheetPreviewMode(activeTab === 'batch' ? 'batch' : 'single')
                setSheetPreviewModalOpen(true)
              }}
              className="px-3 py-1.5 rounded-lg text-xs font-bold text-emerald-200 bg-emerald-950/60 border border-emerald-600/50 hover:bg-emerald-900/60 flex items-center gap-1.5 transition"
            >
              <Eye className="w-3.5 h-3.5 text-emerald-400" />
              Sheet Print Preview
            </button>
            <Link
              to="/inventory/current-stock"
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-teal-300 bg-teal-950/40 border border-teal-800/40 hover:bg-teal-900/50 hover:text-white transition"
            >
              Current Stock
            </Link>
            <Link
              to="/inventory/products"
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-teal-300 bg-teal-950/40 border border-teal-800/40 hover:bg-teal-900/50 hover:text-white transition"
            >
              Product Details
            </Link>
            <Link
              to="/product-barcodes"
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-teal-300 bg-teal-950/40 border border-teal-800/40 hover:bg-teal-900/50 hover:text-white transition"
            >
              Product Barcodes
            </Link>
          </div>
        </div>

        {/* ── KPI Summary Cards ───────────────────────────────────────────────── */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Card 1: Active Template Spec */}
          <div
            onClick={() => setActiveTab('templates')}
            className="cursor-pointer bg-gradient-to-br from-[#123834]/60 to-[#0a2321]/80 border border-teal-800/40 hover:border-teal-500/60 rounded-2xl p-4 shadow-xl backdrop-blur-md transition"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-teal-300/80 uppercase tracking-wider">
                Active Label Spec
              </span>
              <div className="p-2 bg-teal-500/10 rounded-xl border border-teal-500/20 text-teal-400">
                <Tag className="w-4 h-4" />
              </div>
            </div>
            <div className="text-xl font-bold text-white mt-2 truncate">
              {currentTemplate.paper_width_mm}mm × {currentTemplate.paper_height_mm}mm
            </div>
            <div className="text-xs text-teal-300/60 mt-1 truncate">
              {currentTemplate.columns > 1 ? `${currentTemplate.columns} Columns Sheet` : 'Continuous Thermal Roll'}
            </div>
          </div>

          {/* Card 2: Batch Queue Count */}
          <div
            onClick={() => setActiveTab('batch')}
            className="cursor-pointer bg-gradient-to-br from-[#123834]/60 to-[#0a2321]/80 border border-teal-800/40 hover:border-emerald-500/60 rounded-2xl p-4 shadow-xl backdrop-blur-md transition"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-emerald-300/80 uppercase tracking-wider">
                Staged Batch Labels
              </span>
              <div className="p-2 bg-emerald-500/10 rounded-xl border border-emerald-500/20 text-emerald-400">
                <Layers className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl font-black text-emerald-300 mt-2">
              {totalBatchLabelsCount}
            </div>
            <div className="text-xs text-emerald-400/70 mt-1 flex items-center gap-1">
              <span>{batchQueue.length} unique products staged</span>
            </div>
          </div>

          {/* Card 3: Catalog Variants Ready */}
          <div
            onClick={() => setBulkModalOpen(true)}
            className="cursor-pointer bg-gradient-to-br from-[#123834]/60 to-[#0a2321]/80 border border-teal-800/40 hover:border-cyan-500/60 rounded-2xl p-4 shadow-xl backdrop-blur-md transition"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-cyan-300/80 uppercase tracking-wider">
                Catalog Ready SKUs
              </span>
              <div className="p-2 bg-cyan-500/10 rounded-xl border border-cyan-500/20 text-cyan-400">
                <BarcodeIcon className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl font-black text-cyan-300 mt-2">
              {allCatalogVariants.length}
            </div>
            <div className="text-xs text-cyan-300/60 mt-1">
              <span>Click to bulk stage from inventory</span>
            </div>
          </div>

          {/* Card 4: Output Destination Mode */}
          <div
            onClick={() => {
              setSheetPreviewMode(activeTab === 'batch' ? 'batch' : 'single')
              setSheetPreviewModalOpen(true)
            }}
            className="cursor-pointer bg-gradient-to-br from-[#123834]/60 to-[#0a2321]/80 border border-teal-800/40 hover:border-amber-500/60 rounded-2xl p-4 shadow-xl backdrop-blur-md transition"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-amber-300/80 uppercase tracking-wider">
                Print Mode &amp; Preview
              </span>
              <div className="p-2 bg-amber-500/10 rounded-xl border border-amber-500/20 text-amber-400">
                <Printer className="w-4 h-4" />
              </div>
            </div>
            <div className="text-xl font-bold text-amber-300 mt-2 truncate">
              {currentTemplate.columns > 1 ? 'A4 Multi-Column Grid' : 'Thermal Label Roll'}
            </div>
            <div className="text-xs text-amber-300/60 mt-1">
              <span>Click to open sheet print preview</span>
            </div>
          </div>
        </div>

        {/* ── Mode Navigation Tabs ────────────────────────────────────────────── */}
        <div className="flex border-b border-teal-900/60 gap-2 flex-wrap">
          <button
            onClick={() => setActiveTab('single')}
            className={`px-5 py-3 text-sm font-semibold border-b-2 flex items-center gap-2 transition ${
              activeTab === 'single'
                ? 'border-teal-400 text-teal-300 bg-teal-500/10 rounded-t-xl'
                : 'border-transparent text-teal-300/60 hover:text-white hover:bg-teal-900/20 rounded-t-xl'
            }`}
          >
            <Tag className="w-4 h-4" />
            Single Label Studio &amp; Quick Print
          </button>

          <button
            onClick={() => setActiveTab('batch')}
            className={`px-5 py-3 text-sm font-semibold border-b-2 flex items-center gap-2 transition ${
              activeTab === 'batch'
                ? 'border-teal-400 text-teal-300 bg-teal-500/10 rounded-t-xl'
                : 'border-transparent text-teal-300/60 hover:text-white hover:bg-teal-900/20 rounded-t-xl'
            }`}
          >
            <Layers className="w-4 h-4" />
            Batch Printing Queue
            {totalBatchLabelsCount > 0 && (
              <span className="px-2 py-0.5 text-xs bg-emerald-600 rounded-full text-white font-bold">
                {totalBatchLabelsCount}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('templates')}
            className={`px-5 py-3 text-sm font-semibold border-b-2 flex items-center gap-2 transition ${
              activeTab === 'templates'
                ? 'border-teal-400 text-teal-300 bg-teal-500/10 rounded-t-xl'
                : 'border-transparent text-teal-300/60 hover:text-white hover:bg-teal-900/20 rounded-t-xl'
            }`}
          >
            <Settings2 className="w-4 h-4" />
            Label Format &amp; Template Standards ({PRESET_TEMPLATES.length})
          </button>
        </div>

        {/* ══════════════════════════════════════════════════════════════════════════
            TAB 1: SINGLE LABEL STUDIO & QUICK GENERATOR
           ══════════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'single' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Column: Form Controls (7 cols) */}
            <div className="lg:col-span-7 space-y-5">
              {/* Product Live Search Card */}
              <div className="bg-[#0b2926]/70 border border-teal-800/40 rounded-2xl p-5 shadow-xl backdrop-blur-md space-y-3">
                <div className="flex items-center justify-between border-b border-teal-900/60 pb-3">
                  <div className="flex items-center gap-2">
                    <Search className="w-5 h-5 text-teal-400" />
                    <h3 className="font-bold text-white text-base">Lookup Product from Inventory</h3>
                  </div>
                  <span className="text-xs text-teal-300/60">Type SKU, barcode or name</span>
                </div>

                <div className="relative">
                  <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-teal-400/60" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search by product name, barcode (e.g. 88510001), or SKU..."
                    className="w-full pl-10 pr-4 py-2.5 text-sm bg-teal-950/70 border border-teal-800/70 rounded-xl text-white placeholder-teal-400/40 focus:outline-none focus:border-teal-400 transition"
                  />

                  {/* Search Results Dropdown */}
                  {searchQuery.trim().length > 1 && (
                    <div className="absolute left-0 right-0 top-full mt-1.5 z-40 bg-[#0a2321] border border-teal-700/60 rounded-xl shadow-2xl max-h-60 overflow-y-auto divide-y divide-teal-900/50">
                      {isSearching ? (
                        <div className="p-3 text-center text-xs text-teal-300/60">
                          Searching catalog...
                        </div>
                      ) : searchResults.length === 0 ? (
                        <div className="p-3 text-center text-xs text-teal-400/60">
                          No matching products found.
                        </div>
                      ) : (
                        searchResults.map((prod) => (
                          <button
                            key={prod.variant_id}
                            type="button"
                            onClick={() => handleSelectProduct(prod)}
                            className="w-full text-left p-3 hover:bg-teal-900/40 flex items-center justify-between transition"
                          >
                            <div>
                              <div className="text-sm font-semibold text-white">{prod.product_name}</div>
                              <div className="text-xs text-teal-300/70 font-mono">
                                SKU: {prod.sku} {prod.barcode ? `· Barcode: ${prod.barcode}` : ''}
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="text-sm font-bold text-emerald-300 font-mono">
                                {formatLkr(prod.retail_price)}
                              </div>
                              <div className="text-[11px] text-teal-400/60">
                                Stock: {prod.current_stock}
                              </div>
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>

                {/* Quick select chips for catalog variants */}
                {allCatalogVariants.length > 0 && !searchQuery && (
                  <div className="flex items-center gap-1.5 overflow-x-auto pt-1 pb-1">
                    <span className="text-[11px] text-teal-400/60 whitespace-nowrap mr-1">Quick Picks:</span>
                    {allCatalogVariants.slice(0, 6).map((variant) => (
                      <button
                        key={variant.id}
                        type="button"
                        onClick={() => {
                          setCustomTitle(variant.product_name)
                          setCustomBarcode(variant.barcode || variant.sku)
                          setCustomPrice(variant.retail_price)
                          showToast(`Selected ${variant.sku} (${variant.product_name})`, 'info')
                        }}
                        className="px-2.5 py-1 rounded-lg bg-teal-950/60 border border-teal-800/60 text-[11px] text-teal-300 hover:text-white hover:bg-teal-900 transition whitespace-nowrap"
                      >
                        {variant.sku}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Label Content Form */}
              <div className="bg-[#0b2926]/70 border border-teal-800/40 rounded-2xl p-5 shadow-xl backdrop-blur-md space-y-4">
                <div className="flex items-center justify-between border-b border-teal-900/60 pb-3">
                  <div className="flex items-center gap-2">
                    <FileText className="w-5 h-5 text-teal-400" />
                    <h3 className="font-bold text-white text-base">Label Content &amp; Attributes</h3>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setSeqModalOpen(true)}
                      className="text-xs text-amber-300 hover:text-amber-200 font-semibold flex items-center gap-1"
                    >
                      <Hash className="w-3.5 h-3.5" />
                      Sequential Batch
                    </button>
                    {selectedProduct && (
                      <button
                        onClick={() => {
                          setSelectedProduct(null)
                          setCustomTitle('Baby Bloom Organic Cotton Romper 3-Pack')
                          setCustomBarcode('88510001')
                          setCustomPrice(3850)
                        }}
                        className="text-xs text-teal-400 hover:text-white"
                      >
                        Reset Default
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-3">
                  {/* Product Title */}
                  <div>
                    <label className="block text-xs font-semibold text-teal-300/80 mb-1">
                      Label Product Title *
                    </label>
                    <input
                      type="text"
                      value={customTitle}
                      onChange={(e) => setCustomTitle(e.target.value)}
                      placeholder="e.g. Baby Bloom Organic Cotton Baby Romper"
                      className="w-full px-3 py-2 text-sm bg-teal-950/70 border border-teal-800/70 rounded-xl text-white placeholder-teal-400/40 focus:outline-none focus:border-teal-400 transition"
                    />
                  </div>

                  {/* Barcode & Auto Generate */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                    <div className="sm:col-span-8">
                      <label className="block text-xs font-semibold text-teal-300/80 mb-1">
                        Barcode Encoded String (Code 128) *
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={customBarcode}
                          onChange={(e) => setCustomBarcode(e.target.value)}
                          placeholder="e.g. 88510001 or SKU-BABY-001"
                          className="w-full px-3 py-2 text-sm font-mono bg-teal-950/70 border border-teal-800/70 rounded-xl text-white placeholder-teal-400/40 focus:outline-none focus:border-teal-400 transition"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(activeBarcode)
                            showToast(`Copied barcode ${activeBarcode}`, 'info')
                          }}
                          className="px-3 py-2 bg-teal-950 border border-teal-800 rounded-xl text-teal-300 hover:text-white"
                          title="Copy Barcode"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    <div className="sm:col-span-4 flex items-end">
                      <button
                        type="button"
                        onClick={handleGenerateRandomBarcode}
                        className="w-full px-3 py-2 bg-teal-800/50 hover:bg-teal-700/60 border border-teal-600/50 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                        Auto Generate
                      </button>
                    </div>
                  </div>

                  {/* Price, Batch & Copies */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-teal-300/80 mb-1">
                        Retail Price ({currencySymbol || 'LKR'})
                      </label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={customPrice}
                        onChange={(e) => setCustomPrice(e.target.value === '' ? '' : Number(e.target.value))}
                        placeholder="3850.00"
                        className="w-full px-3 py-2 text-sm font-mono font-bold bg-teal-950/70 border border-teal-800/70 rounded-xl text-white placeholder-teal-400/40 focus:outline-none focus:border-teal-400 transition"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-teal-300/80 mb-1">
                        Batch / Lot Number
                      </label>
                      <input
                        type="text"
                        value={batchNo}
                        onChange={(e) => setBatchNo(e.target.value)}
                        placeholder="e.g. LOT-26B"
                        className="w-full px-3 py-2 text-sm bg-teal-950/70 border border-teal-800/70 rounded-xl text-white placeholder-teal-400/40 focus:outline-none focus:border-teal-400 transition"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-teal-300/80 mb-1">
                        Copies to Print
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={500}
                        value={singleCopies}
                        onChange={(e) => setSingleCopies(Math.max(1, Number(e.target.value)))}
                        className="w-full px-3 py-2 text-sm font-bold bg-teal-950/70 border border-teal-800/70 rounded-xl text-white focus:outline-none focus:border-teal-400 transition"
                      />
                    </div>
                  </div>

                  {/* Traceability: MFD & EXP */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="block text-xs font-semibold text-teal-300/80 mb-1 flex items-center gap-1">
                        <Calendar className="w-3 h-3 text-teal-400" />
                        Manufacturing Date (MFD)
                      </label>
                      <input
                        type="date"
                        value={mfgDate}
                        onChange={(e) => setMfgDate(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-teal-950/70 border border-teal-800/70 rounded-xl text-white focus:outline-none focus:border-teal-400 transition"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-teal-300/80 mb-1 flex items-center gap-1">
                        <Calendar className="w-3 h-3 text-teal-400" />
                        Expiry Date (EXP)
                      </label>
                      <input
                        type="date"
                        value={expDate}
                        onChange={(e) => setExpDate(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-teal-950/70 border border-teal-800/70 rounded-xl text-white focus:outline-none focus:border-teal-400 transition"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Design Toggles & Sliders Card */}
              <div className="bg-[#0b2926]/70 border border-teal-800/40 rounded-2xl p-5 shadow-xl backdrop-blur-md space-y-4">
                <div className="flex items-center justify-between border-b border-teal-900/60 pb-3">
                  <div className="flex items-center gap-2">
                    <Sliders className="w-5 h-5 text-teal-400" />
                    <h3 className="font-bold text-white text-base">Visual Layout &amp; Geometry Customizer</h3>
                  </div>
                  <span className="text-xs text-teal-300/70">Live vector calibration</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-teal-950/40 border border-teal-800/40 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showCompany}
                      onChange={(e) => setShowCompany(e.target.checked)}
                      className="w-4 h-4 rounded text-teal-500 bg-teal-950 border-teal-700"
                    />
                    <span className="text-xs font-medium text-teal-200">Show Brand Header</span>
                  </label>

                  <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-teal-950/40 border border-teal-800/40 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showPrice}
                      onChange={(e) => setShowPrice(e.target.checked)}
                      className="w-4 h-4 rounded text-teal-500 bg-teal-950 border-teal-700"
                    />
                    <span className="text-xs font-medium text-teal-200">Show Retail Price</span>
                  </label>

                  <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-teal-950/40 border border-teal-800/40 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showHumanReadable}
                      onChange={(e) => setShowHumanReadable(e.target.checked)}
                      className="w-4 h-4 rounded text-teal-500 bg-teal-950 border-teal-700"
                    />
                    <span className="text-xs font-medium text-teal-200">Barcode Text Digits</span>
                  </label>

                  <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-teal-950/40 border border-teal-800/40 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showMfgExp}
                      onChange={(e) => setShowMfgExp(e.target.checked)}
                      className="w-4 h-4 rounded text-teal-500 bg-teal-950 border-teal-700"
                    />
                    <span className="text-xs font-medium text-teal-200">Show MFD / EXP Dates</span>
                  </label>

                  <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-teal-950/40 border border-teal-800/40 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showBatch}
                      onChange={(e) => setShowBatch(e.target.checked)}
                      className="w-4 h-4 rounded text-teal-500 bg-teal-950 border-teal-700"
                    />
                    <span className="text-xs font-medium text-teal-200">Show Batch / Lot #</span>
                  </label>
                </div>

                {/* Barcode Bar Height & Font Size Sliders */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  <div>
                    <div className="flex justify-between text-xs text-teal-300/80 mb-1">
                      <span>Barcode Bar Height</span>
                      <span className="font-mono font-bold text-white">{barcodeHeight}px</span>
                    </div>
                    <input
                      type="range"
                      min={24}
                      max={64}
                      value={barcodeHeight}
                      onChange={e => setBarcodeHeight(Number(e.target.value))}
                      className="w-full accent-teal-400"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-xs text-teal-300/80 mb-1">
                      <span>Digits Font Size</span>
                      <span className="font-mono font-bold text-white">{barcodeFontSize}pt</span>
                    </div>
                    <input
                      type="range"
                      min={8}
                      max={14}
                      value={barcodeFontSize}
                      onChange={e => setBarcodeFontSize(Number(e.target.value))}
                      className="w-full accent-teal-400"
                    />
                  </div>
                </div>

                {/* Branding, Tagline, Currency & Border Guide */}
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 pt-2">
                  <div>
                    <label className="block text-xs font-semibold text-teal-300/80 mb-1">
                      Header Brand Text
                    </label>
                    <input
                      type="text"
                      value={storeHeader}
                      onChange={(e) => setStoreHeader(e.target.value)}
                      placeholder="BABY BLOOM"
                      className="w-full px-3 py-1.5 text-xs bg-teal-950/70 border border-teal-800/70 rounded-xl text-white focus:outline-none focus:border-teal-400"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-teal-300/80 mb-1">
                      Footer Tagline
                    </label>
                    <input
                      type="text"
                      value={footerTagline}
                      onChange={(e) => setFooterTagline(e.target.value)}
                      placeholder="AUTHENTIC"
                      className="w-full px-3 py-1.5 text-xs bg-teal-950/70 border border-teal-800/70 rounded-xl text-white focus:outline-none focus:border-teal-400"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-teal-300/80 mb-1">
                      Currency Prefix
                    </label>
                    <select
                      value={currencySymbol}
                      onChange={e => setCurrencySymbol(e.target.value as any)}
                      className="w-full px-2.5 py-1.5 text-xs bg-teal-950/70 border border-teal-800/70 rounded-xl text-white"
                    >
                      <option value="Rs.">Rs.</option>
                      <option value="LKR ">LKR</option>
                      <option value="$">$</option>
                      <option value="">None</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-teal-300/80 mb-1">
                      Cut Line Border
                    </label>
                    <select
                      value={borderStyle}
                      onChange={e => setBorderStyle(e.target.value as any)}
                      className="w-full px-2.5 py-1.5 text-xs bg-teal-950/70 border border-teal-800/70 rounded-xl text-white"
                    >
                      <option value="dashed">Dashed Cut Guide</option>
                      <option value="solid">Solid Frame</option>
                      <option value="none">Clean Borderless</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Column: Live WYSIWYG Canvas Preview (5 cols) */}
            <div className="lg:col-span-5 space-y-5">
              <div className="bg-[#0b2926]/70 border border-teal-800/40 rounded-2xl p-5 shadow-xl backdrop-blur-md space-y-4 sticky top-6">
                <div className="flex items-center justify-between border-b border-teal-900/60 pb-3">
                  <div>
                    <h3 className="font-bold text-white text-base">Real-Time Canvas Preview</h3>
                    <p className="text-xs text-teal-300/60">
                      Standard Dimension: {currentTemplate.paper_width_mm}mm × {currentTemplate.paper_height_mm}mm
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-teal-950 border border-teal-700 text-teal-300">
                    WYSIWYG
                  </span>
                </div>

                {/* Zoom Controls */}
                <div className="flex items-center justify-between text-xs text-teal-300/70 px-1">
                  <span>Preview Zoom:</span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setPreviewScale((s) => Math.max(0.7, Number((s - 0.1).toFixed(1))))}
                      className="px-2.5 py-0.5 bg-teal-950 border border-teal-800 rounded text-teal-300 hover:text-white"
                    >
                      -
                    </button>
                    <span className="font-mono w-12 text-center">{Math.round(previewScale * 100)}%</span>
                    <button
                      onClick={() => setPreviewScale((s) => Math.min(1.5, Number((s + 0.1).toFixed(1))))}
                      className="px-2.5 py-0.5 bg-teal-950 border border-teal-800 rounded text-teal-300 hover:text-white"
                    >
                      +
                    </button>
                    <button
                      onClick={() => setPreviewScale(1.0)}
                      className="text-[11px] text-teal-400 hover:text-white underline ml-1"
                    >
                      Reset
                    </button>
                  </div>
                </div>

                {/* THE PHYSICAL LABEL CANVAS CONTAINER */}
                <div className="p-6 bg-slate-950/80 rounded-2xl border border-teal-900/80 flex items-center justify-center overflow-hidden min-h-[220px]">
                  <div
                    style={{
                      transform: `scale(${previewScale})`,
                      transformOrigin: 'center center',
                      transition: 'transform 0.15s ease-out',
                    }}
                  >
                    {/* The Label Element */}
                    <div
                      className="bg-white text-slate-900 shadow-2xl rounded-md p-3.5 flex flex-col justify-between select-none"
                      style={{
                        ...previewCardStyle,
                        boxSizing: 'border-box',
                        border:
                          borderStyle === 'dashed'
                            ? '1.5px dashed #94a3b8'
                            : borderStyle === 'solid'
                              ? '1.5px solid #0f172a'
                              : '1px solid #e2e8f0',
                      }}
                    >
                      {/* Top Header */}
                      {showCompany && (
                        <div className="text-center font-extrabold text-[11px] tracking-widest uppercase text-slate-800 border-b border-slate-200 pb-1 mb-1">
                          {storeHeader}
                        </div>
                      )}

                      {/* Product Title */}
                      <div className="text-center font-bold text-xs leading-snug text-slate-950 line-clamp-1 px-1 my-1">
                        {activeTitle}
                      </div>

                      {/* Barcode SVG */}
                      {showBarcode && (
                        <div
                          className="w-full flex justify-center my-1.5"
                          dangerouslySetInnerHTML={{ __html: singleSvgMarkup }}
                        />
                      )}

                      {/* Bottom Info Row */}
                      <div className="mt-auto pt-1.5 border-t border-slate-300 flex items-center justify-between text-xs">
                        <div className="truncate max-w-[65%]">
                          {showMfgExp && (mfgDate || expDate) ? (
                            <div className="text-[9px] text-slate-700 leading-tight">
                              {mfgDate && <div>MFD: {mfgDate}</div>}
                              {expDate && <div>EXP: {expDate}</div>}
                            </div>
                          ) : showBatch && batchNo ? (
                            <div className="text-[10px] text-slate-700 font-mono">
                              LOT: {batchNo}
                            </div>
                          ) : (
                            <span className="text-[10px] font-mono text-slate-600 font-semibold tracking-wider">
                              {footerTagline || activeBarcode}
                            </span>
                          )}
                        </div>

                        {showPrice && (
                          <div className="text-right font-black text-sm text-slate-950 font-mono whitespace-nowrap">
                            {currencySymbol && (
                              <span className="text-[10px] font-semibold mr-0.5">{currencySymbol}</span>
                            )}
                            {activePrice.toFixed(2)}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Print, Queue & Export SVG Buttons */}
                <div className="space-y-2 pt-2">
                  <button
                    type="button"
                    onClick={handlePrintSingle}
                    className="w-full py-3 bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white rounded-xl text-sm font-bold shadow-xl shadow-teal-950/60 flex items-center justify-center gap-2 transition"
                  >
                    <Printer className="w-4 h-4" />
                    Print {singleCopies} {singleCopies === 1 ? 'Label' : 'Labels'} Now
                  </button>

                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => handleAddToBatch()}
                      className="py-2.5 bg-teal-900/60 hover:bg-teal-800/80 border border-teal-700/60 text-teal-200 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition"
                    >
                      <PlusCircle className="w-4 h-4 text-teal-400" />
                      Add ({singleCopies})
                    </button>

                    <button
                      type="button"
                      onClick={handleDownloadSvg}
                      className="py-2.5 bg-teal-950/80 hover:bg-teal-900 border border-teal-800 text-cyan-300 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition"
                    >
                      <Download className="w-4 h-4" />
                      SVG
                    </button>

                    <button
                      type="button"
                      onClick={handleDownloadPng}
                      className="py-2.5 bg-teal-950/80 hover:bg-teal-900 border border-teal-800 text-emerald-300 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition"
                    >
                      <Download className="w-4 h-4" />
                      PNG
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════════════
            TAB 2: BATCH LABEL PRINTING QUEUE
           ══════════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'batch' && (
          <div className="space-y-6">
            {/* Quick Catalog Adder Bar */}
            <div className="bg-[#0b2926]/70 border border-teal-800/40 rounded-2xl p-5 shadow-xl backdrop-blur-md space-y-4">
              <div className="flex items-center justify-between border-b border-teal-900/60 pb-3 flex-wrap gap-3">
                <div className="flex items-center gap-2">
                  <PlusCircle className="w-5 h-5 text-teal-400" />
                  <h3 className="font-bold text-white text-base">Stage Products into Batch Queue</h3>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setBulkModalOpen(true)}
                    className="px-3 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition"
                  >
                    <Boxes className="w-3.5 h-3.5" />
                    Bulk Select from Inventory
                  </button>
                  <button
                    type="button"
                    onClick={() => setCsvModalOpen(true)}
                    className="px-3 py-1.5 bg-teal-900/70 hover:bg-teal-800 border border-teal-700 text-teal-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Import CSV
                  </button>
                  <button
                    type="button"
                    onClick={handleExportBatchCsv}
                    className="px-3 py-1.5 bg-teal-900/70 hover:bg-teal-800 border border-teal-700 text-teal-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export CSV
                  </button>
                  <div className="flex items-center gap-1.5 ml-2">
                    <span className="text-xs text-teal-300/80">Default Copies:</span>
                    <input
                      type="number"
                      min={1}
                      value={batchInitialCopies}
                      onChange={(e) => setBatchInitialCopies(Math.max(1, Number(e.target.value)))}
                      className="w-16 px-2 py-1 text-xs bg-teal-950 border border-teal-700 rounded-lg text-white font-bold"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <div className="md:col-span-8">
                  <select
                    value={batchSearchSelected}
                    onChange={(e) => setBatchSearchSelected(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm bg-teal-950/70 border border-teal-800/70 rounded-xl text-white focus:outline-none focus:border-teal-400 transition"
                  >
                    <option value="">-- Choose Product from Catalog to Add to Batch --</option>
                    {allCatalogVariants.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.sku} · {v.product_name} ({v.variant_name}) — Rs. {v.retail_price.toFixed(2)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-4 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (batchSearchSelected) {
                        handleAddCatalogVariantToBatch(batchSearchSelected, batchInitialCopies)
                      }
                    }}
                    disabled={!batchSearchSelected}
                    className="flex-1 py-2.5 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold shadow-lg shadow-teal-950/50 flex items-center justify-center gap-1.5 disabled:opacity-40 transition"
                  >
                    <Plus className="w-4 h-4" />
                    Add Product to Batch
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (selectedProduct) {
                        handleAddToBatch(selectedProduct, batchInitialCopies)
                      } else {
                        handleAddToBatch(null, batchInitialCopies)
                      }
                    }}
                    className="px-3 py-2.5 bg-teal-900/60 hover:bg-teal-800/80 border border-teal-700/60 text-teal-200 rounded-xl text-xs font-semibold whitespace-nowrap transition"
                    title="Add current Single Studio product"
                  >
                    Add Studio Item
                  </button>
                </div>
              </div>
            </div>

            {/* Batch Table & Sheet Calculation */}
            <div className="bg-[#0b2926]/70 border border-teal-800/40 rounded-2xl shadow-xl backdrop-blur-md overflow-hidden">
              <div className="p-4 border-b border-teal-900/60 flex items-center justify-between flex-wrap gap-4">
                <div className="flex items-center gap-2">
                  <Layers className="w-5 h-5 text-teal-400" />
                  <h3 className="font-bold text-white text-base">
                    Queued Labels ({batchQueue.length} Products · {totalBatchLabelsCount} Total Stickers)
                  </h3>
                </div>

                <div className="flex items-center gap-3">
                  {batchQueue.length > 0 && (
                    <button
                      onClick={() => {
                        setBatchQueue([])
                        showToast('Cleared batch printing queue', 'info')
                      }}
                      className="text-xs text-rose-300 hover:text-rose-100 flex items-center gap-1 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear Queue
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setSheetPreviewMode('batch')
                      setSheetPreviewModalOpen(true)
                    }}
                    disabled={batchQueue.length === 0}
                    className="px-4 py-2 bg-teal-900/70 hover:bg-teal-800 border border-teal-600/50 text-teal-200 rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-40 transition"
                  >
                    <Eye className="w-4 h-4" />
                    Preview Sheet
                  </button>

                  <button
                    type="button"
                    onClick={handlePrintBatch}
                    disabled={batchQueue.length === 0}
                    className="px-5 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-xl text-xs font-bold shadow-xl shadow-teal-950/60 flex items-center gap-2 disabled:opacity-40 transition"
                  >
                    <Printer className="w-4 h-4" />
                    Print Entire Batch ({totalBatchLabelsCount} Labels)
                  </button>
                </div>
              </div>

              {/* Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-teal-950/80 text-teal-300/80 uppercase text-xs tracking-wider border-b border-teal-800/50">
                    <tr>
                      <th className="px-4 py-3">Product Name &amp; SKU</th>
                      <th className="px-4 py-3">Barcode String</th>
                      <th className="px-4 py-3 text-right">Retail Price</th>
                      <th className="px-4 py-3 text-center">Copies to Print</th>
                      <th className="px-4 py-3 text-center">Preview Barcode</th>
                      <th className="px-4 py-3 text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-teal-900/40 text-slate-200">
                    {batchQueue.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="text-center py-12 text-teal-400/60">
                          <Layers className="w-10 h-10 mx-auto mb-2 text-teal-700/60" />
                          <div>Batch queue is empty.</div>
                          <button
                            type="button"
                            onClick={() => setBulkModalOpen(true)}
                            className="mt-3 px-4 py-2 bg-teal-700 hover:bg-teal-600 text-white rounded-xl text-xs font-bold transition"
                          >
                            Bulk Add Products from Inventory
                          </button>
                        </td>
                      </tr>
                    ) : (
                      batchQueue.map((item) => {
                        const svg = generateBarcodeSvg(item.barcode, {
                          height: 32,
                          fontSize: 9,
                          showText: false,
                          margin: 1,
                        })

                        return (
                          <tr key={item.id} className="hover:bg-teal-900/20 transition">
                            <td className="px-4 py-3">
                              <div className="font-semibold text-white">{item.product_name}</div>
                              <div className="text-xs text-cyan-300 font-mono">
                                {item.sku} {item.variant_name ? `· ${item.variant_name}` : ''}
                              </div>
                            </td>

                            <td className="px-4 py-3 font-mono text-xs text-teal-200">
                              {item.barcode}
                            </td>

                            <td className="px-4 py-3 text-right font-mono font-bold text-emerald-300 text-xs">
                              {formatLkr(item.retail_price)}
                            </td>

                            <td className="px-4 py-3 text-center">
                              <div className="inline-flex items-center gap-1.5 bg-teal-950/80 px-2 py-1 rounded-xl border border-teal-800/60">
                                <button
                                  type="button"
                                  onClick={() => handleUpdateBatchCopies(item.id, item.copies - 1)}
                                  className="w-5 h-5 flex items-center justify-center text-teal-400 hover:text-white font-bold"
                                >
                                  -
                                </button>
                                <input
                                  type="number"
                                  min={1}
                                  value={item.copies}
                                  onChange={(e) =>
                                    handleUpdateBatchCopies(item.id, Math.max(1, Number(e.target.value)))
                                  }
                                  className="w-12 text-center bg-transparent text-white font-bold text-xs focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleUpdateBatchCopies(item.id, item.copies + 1)}
                                  className="w-5 h-5 flex items-center justify-center text-teal-400 hover:text-white font-bold"
                                >
                                  +
                                </button>
                              </div>
                            </td>

                            <td className="px-4 py-3 text-center">
                              <div
                                className="max-w-[120px] mx-auto opacity-85 bg-white p-1 rounded"
                                dangerouslySetInnerHTML={{ __html: svg }}
                              />
                            </td>

                            <td className="px-4 py-3 text-center">
                              <button
                                onClick={() => handleRemoveBatchItem(item.id)}
                                className="p-1.5 rounded-lg text-rose-400 hover:text-white hover:bg-rose-900/60 transition"
                                title="Remove from batch"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </td>
                          </tr>
                        )
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Bottom Batch Info & Sheet Calculation */}
              {batchQueue.length > 0 && (
                <div className="p-4 bg-teal-950/90 border-t border-teal-800/60 flex flex-col md:flex-row items-center justify-between gap-4 text-xs">
                  <div className="flex items-center gap-6 flex-wrap">
                    <div>
                      <span className="text-teal-400/60">Selected Spec:</span>{' '}
                      <strong className="text-white">
                        {currentTemplate.paper_width_mm}mm × {currentTemplate.paper_height_mm}mm
                      </strong>
                    </div>

                    <div>
                      <span className="text-teal-400/60">Total Stickers to Print:</span>{' '}
                      <strong className="text-emerald-300 font-bold text-sm">
                        {totalBatchLabelsCount} Labels
                      </strong>
                    </div>

                    {calculatedSheets && (
                      <div>
                        <span className="text-teal-400/60">Sheet Estimation:</span>{' '}
                        <strong className="text-cyan-300 font-bold text-sm">
                          {calculatedSheets.sheets} A4 Pages ({calculatedSheets.labelsPerSheet} labels/sheet)
                        </strong>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={handlePrintBatch}
                    className="px-6 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-xl text-xs font-bold shadow-xl shadow-teal-950/60 flex items-center gap-2 transition"
                  >
                    <Printer className="w-4 h-4" />
                    Print All {totalBatchLabelsCount} Labels
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════════════
            TAB 3: LABEL TEMPLATE DESIGNER & STANDARDS
           ══════════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'templates' && (
          <div className="space-y-6">
            {/* Presets Grid */}
            <div className="bg-[#0b2926]/70 border border-teal-800/40 rounded-2xl p-5 shadow-xl backdrop-blur-md space-y-4">
              <div className="flex items-center justify-between border-b border-teal-900/60 pb-3">
                <div className="flex items-center gap-2">
                  <Tag className="w-5 h-5 text-teal-400" />
                  <h3 className="font-bold text-white text-base">Standard Label Presets</h3>
                </div>
                <span className="text-xs text-teal-300/60">Choose thermal roll or A4 sheet template</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {PRESET_TEMPLATES.map((preset, idx) => {
                  const isSelected = !isCustomTemplate && !selectedSavedTemplate && selectedPresetIndex === idx
                  return (
                    <button
                      key={preset.template_name}
                      type="button"
                      onClick={() => {
                        setSelectedSavedTemplate(null)
                        setSelectedPresetIndex(idx)
                        setIsCustomTemplate(false)
                        showToast(`Activated template: ${preset.template_name}`, 'info')
                      }}
                      className={`text-left p-4 rounded-xl border transition ${
                        isSelected
                          ? 'bg-teal-500/20 border-teal-400 text-white shadow-lg shadow-teal-950/60 font-semibold'
                          : 'bg-teal-950/40 border-teal-800/40 text-teal-200/80 hover:bg-teal-900/40 hover:text-white'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold uppercase tracking-wider text-teal-300">
                          {preset.columns > 1 ? `A4 Sheet (${preset.columns} Cols)` : 'Direct Thermal Roll'}
                        </span>
                        {isSelected && <Check className="w-4 h-4 text-teal-300" />}
                      </div>

                      <div className="text-sm font-bold text-white mt-1.5">
                        {preset.template_name}
                      </div>

                      <div className="text-xs text-teal-300/60 mt-2 font-mono">
                        Size: {preset.paper_width_mm}mm × {preset.paper_height_mm}mm
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Custom Dimension Designer */}
            <div className="bg-[#0b2926]/70 border border-teal-800/40 rounded-2xl p-5 shadow-xl backdrop-blur-md space-y-4">
              <div className="flex items-center justify-between border-b border-teal-900/60 pb-3">
                <div className="flex items-center gap-2">
                  <Sliders className="w-5 h-5 text-teal-400" />
                  <h3 className="font-bold text-white text-base">Custom Dimension Designer</h3>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      setIsCustomTemplate(true)
                      showToast('Switched to Custom Label Dimension Builder', 'info')
                    }}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                      isCustomTemplate
                        ? 'bg-teal-500 text-slate-950'
                        : 'bg-teal-950 border border-teal-800 text-teal-300'
                    }`}
                  >
                    {isCustomTemplate ? 'Custom Active' : 'Enable Custom'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-teal-300/80 mb-1">
                    Template Name
                  </label>
                  <input
                    type="text"
                    value={customTemplateName}
                    onChange={(e) => {
                      setCustomTemplateName(e.target.value)
                      setSelectedSavedTemplate(null)
                      setIsCustomTemplate(true)
                    }}
                    placeholder="e.g. Rack Hang Tag 45x25mm"
                    className="w-full px-3 py-2 text-sm bg-teal-950/70 border border-teal-800/70 rounded-xl text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-teal-300/80 mb-1">
                    Label Width (mm)
                  </label>
                  <input
                    type="number"
                    min={20}
                    max={210}
                    value={customWidthMm}
                    onChange={(e) => {
                      setCustomWidthMm(Number(e.target.value))
                      setSelectedSavedTemplate(null)
                      setIsCustomTemplate(true)
                    }}
                    className="w-full px-3 py-2 text-sm bg-teal-950/70 border border-teal-800/70 rounded-xl text-white font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-teal-300/80 mb-1">
                    Label Height (mm)
                  </label>
                  <input
                    type="number"
                    min={15}
                    max={297}
                    value={customHeightMm}
                    onChange={(e) => {
                      setCustomHeightMm(Number(e.target.value))
                      setSelectedSavedTemplate(null)
                      setIsCustomTemplate(true)
                    }}
                    className="w-full px-3 py-2 text-sm bg-teal-950/70 border border-teal-800/70 rounded-xl text-white font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-teal-300/80 mb-1">
                    Columns per Page (1 for Roll, 2-5 for Sheet)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={5}
                    value={customColumns}
                    onChange={(e) => {
                      setCustomColumns(Number(e.target.value))
                      setSelectedSavedTemplate(null)
                      setIsCustomTemplate(true)
                    }}
                    className="w-full px-3 py-2 text-sm bg-teal-950/70 border border-teal-800/70 rounded-xl text-white font-mono"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-teal-900/60">
                <span className="text-xs text-teal-300/75">
                  Save custom dimensions and toggles to Baby Bloom Company Templates ({savedTemplates.length} stored).
                </span>
                <button
                  type="button"
                  disabled={saveTemplateMutation.isPending}
                  onClick={() =>
                    saveTemplateMutation.mutate({
                      template_name:
                        customTemplateName.trim() || `Custom ${customWidthMm}x${customHeightMm}mm`,
                      paper_width_mm: Math.max(20, customWidthMm || 50),
                      paper_height_mm: Math.max(15, customHeightMm || 25),
                      columns: Math.max(1, Math.min(5, customColumns || 1)),
                      show_barcode: showBarcode,
                      show_price: showPrice,
                      show_mfg_date: showMfgExp,
                      show_exp_date: showMfgExp,
                      is_default: false,
                    })
                  }
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saveTemplateMutation.isPending ? 'Saving...' : 'Save Company Template'}
                </button>
              </div>
            </div>

            {/* Saved Company Templates */}
            <div className="bg-[#0b2926]/70 border border-teal-800/40 rounded-2xl p-5 shadow-xl backdrop-blur-md space-y-4">
              <div className="flex items-center justify-between border-b border-teal-900/60 pb-3">
                <div className="flex items-center gap-2">
                  <Settings2 className="w-5 h-5 text-emerald-400" />
                  <h3 className="font-bold text-white text-base">
                    Saved Company Label Templates ({savedTemplates.length})
                  </h3>
                </div>
                <span className="text-xs text-teal-300/60">Persisted in Supabase / local store</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {savedTemplates.map((tpl) => {
                  const isActive =
                    selectedSavedTemplate &&
                    (selectedSavedTemplate.id
                      ? selectedSavedTemplate.id === tpl.id
                      : selectedSavedTemplate.template_name === tpl.template_name)
                  return (
                    <div
                      key={tpl.id || tpl.template_name}
                      className={`p-4 rounded-xl border flex flex-col justify-between gap-3 transition ${
                        isActive
                          ? 'bg-emerald-500/15 border-emerald-400 text-white'
                          : 'bg-teal-950/40 border-teal-800/40 text-teal-100'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                            {tpl.columns > 1 ? `Sheet (${tpl.columns} Cols)` : 'Thermal Roll'}
                          </span>
                          {tpl.is_default && (
                            <span className="px-1.5 py-0.5 rounded bg-teal-900 text-[10px] text-teal-200 font-semibold">
                              Default
                            </span>
                          )}
                        </div>
                        <div className="text-sm font-bold text-white mt-1">{tpl.template_name}</div>
                        <div className="text-xs text-teal-300/70 mt-1 font-mono">
                          {tpl.paper_width_mm}mm &times; {tpl.paper_height_mm}mm
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-teal-900/50">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedSavedTemplate(tpl)
                            setIsCustomTemplate(false)
                            showToast(`Activated "${tpl.template_name}"`, 'success')
                          }}
                          className="px-3 py-1 rounded-lg bg-teal-700/70 hover:bg-teal-600 text-white text-xs font-semibold cursor-pointer"
                        >
                          {isActive ? 'Active' : 'Use Template'}
                        </button>
                        {tpl.id && !['tmpl-1', 'tmpl-2', 'tmpl-3'].includes(tpl.id) && (
                          <button
                            type="button"
                            onClick={() => deleteTemplateMutation.mutate(tpl.id!)}
                            className="p-1.5 text-rose-300 hover:text-rose-200 cursor-pointer"
                            title="Delete saved template"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ══════════════════════════════════════════════════════════════════════════
          MODAL 1: BULK ADD FROM INVENTORY (Multi-SKU Selector)
         ══════════════════════════════════════════════════════════════════════════ */}
      {bulkModalOpen && (
        <div
          className="no-print fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setBulkModalOpen(false)}
        >
          <div
            className="bg-[#072421] border border-teal-700/60 rounded-2xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="p-4 border-b border-teal-800/60 flex items-center justify-between bg-[#051b19]">
              <div className="flex items-center gap-2.5">
                <Boxes className="w-5 h-5 text-cyan-400" />
                <div>
                  <h3 className="text-base font-bold text-white">Bulk Stage Products from Inventory</h3>
                  <p className="text-xs text-teal-300/70">Select multiple SKUs to populate your barcode batch queue</p>
                </div>
              </div>
              <button onClick={() => setBulkModalOpen(false)} className="text-teal-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 space-y-3 border-b border-teal-900/60 bg-teal-950/40">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-teal-400/60" />
                  <input
                    type="text"
                    value={bulkSearch}
                    onChange={e => setBulkSearch(e.target.value)}
                    placeholder="Filter by SKU, barcode, or product name..."
                    className="w-full pl-9 pr-3 py-2 text-xs bg-teal-950 border border-teal-800 rounded-xl text-white"
                  />
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <select
                    value={bulkCopyMode}
                    onChange={e => setBulkCopyMode(e.target.value as 'fixed' | 'stock')}
                    className="px-2.5 py-2 bg-teal-950 border border-teal-800 rounded-xl text-white font-semibold"
                  >
                    <option value="fixed">Fixed Copies per SKU</option>
                    <option value="stock">Match Current On-Hand Stock</option>
                  </select>
                  {bulkCopyMode === 'fixed' && (
                    <input
                      type="number"
                      min={1}
                      max={200}
                      value={bulkFixedCopies}
                      onChange={e => setBulkFixedCopies(Math.max(1, Number(e.target.value)))}
                      className="w-16 px-2.5 py-2 bg-teal-950 border border-teal-700 rounded-xl text-white font-bold text-center"
                    />
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-teal-300">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={
                      filteredBulkVariants.length > 0 &&
                      filteredBulkVariants.every(v => bulkSelectedIds.includes(v.id))
                    }
                    onChange={e => {
                      if (e.target.checked) {
                        setBulkSelectedIds(filteredBulkVariants.map(v => v.id))
                      } else {
                        setBulkSelectedIds([])
                      }
                    }}
                    className="w-4 h-4 rounded"
                  />
                  <span>Select All ({filteredBulkVariants.length} SKUs)</span>
                </label>
                <span className="font-bold text-emerald-300">{bulkSelectedIds.length} SKUs Selected</span>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-teal-900/40">
              {filteredBulkVariants.map(v => {
                const checked = bulkSelectedIds.includes(v.id)
                const stockQty = stockByVariantMap.get(v.id) ?? 10
                return (
                  <label
                    key={v.id}
                    className={`flex items-center justify-between px-4 py-3 cursor-pointer transition ${
                      checked ? 'bg-teal-900/40' : 'hover:bg-teal-950/60'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={e => {
                          if (e.target.checked) setBulkSelectedIds(prev => [...prev, v.id])
                          else setBulkSelectedIds(prev => prev.filter(id => id !== v.id))
                        }}
                        className="w-4 h-4 rounded"
                      />
                      <div>
                        <div className="text-sm font-semibold text-white">{v.product_name}</div>
                        <div className="text-xs text-teal-300/70 font-mono">
                          SKU: {v.sku} {v.barcode ? `· Barcode: ${v.barcode}` : ''} · {v.variant_name}
                        </div>
                      </div>
                    </div>
                    <div className="text-right text-xs">
                      <div className="font-bold text-emerald-300 font-mono">{formatLkr(v.retail_price)}</div>
                      <div className="text-teal-400/70">On Hand: {stockQty}</div>
                    </div>
                  </label>
                )
              })}
            </div>

            <div className="p-4 border-t border-teal-800/60 bg-[#051b19] flex items-center justify-between">
              <button
                type="button"
                onClick={() => setBulkModalOpen(false)}
                className="px-4 py-2 bg-slate-800 text-slate-300 rounded-xl text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleStageBulkSelected}
                className="px-5 py-2.5 bg-gradient-to-r from-cyan-600 to-teal-600 hover:from-cyan-500 hover:to-teal-500 text-white rounded-xl text-xs font-bold shadow-lg"
              >
                Stage Selected ({bulkSelectedIds.length} SKUs) into Batch Queue
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════════
          MODAL 2: SEQUENTIAL BARCODE SERIES GENERATOR
         ══════════════════════════════════════════════════════════════════════════ */}
      {seqModalOpen && (
        <div
          className="no-print fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setSeqModalOpen(false)}
        >
          <div
            className="bg-[#072421] border border-teal-700/60 rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="p-4 border-b border-teal-800/60 flex items-center justify-between bg-[#051b19]">
              <div className="flex items-center gap-2">
                <Hash className="w-5 h-5 text-amber-400" />
                <h3 className="text-base font-bold text-white">Sequential Barcode Series Generator</h3>
              </div>
              <button onClick={() => setSeqModalOpen(false)} className="text-teal-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-teal-300 mb-1">Base Product Title</label>
                <input
                  type="text"
                  value={seqTitle}
                  onChange={e => setSeqTitle(e.target.value)}
                  className="w-full px-3 py-2 bg-teal-950 border border-teal-800 rounded-xl text-white text-sm"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-teal-300 mb-1">Barcode Prefix</label>
                  <input
                    type="text"
                    value={seqPrefix}
                    onChange={e => setSeqPrefix(e.target.value)}
                    className="w-full px-3 py-2 bg-teal-950 border border-teal-800 rounded-xl text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-teal-300 mb-1">Start Number</label>
                  <input
                    type="number"
                    value={seqStart}
                    onChange={e => setSeqStart(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-teal-950 border border-teal-800 rounded-xl text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-teal-300 mb-1">Total Barcodes</label>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={seqCount}
                    onChange={e => setSeqCount(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-teal-950 border border-teal-800 rounded-xl text-white font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-teal-300 mb-1">Retail Price (LKR)</label>
                  <input
                    type="number"
                    value={seqPrice}
                    onChange={e => setSeqPrice(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-teal-950 border border-teal-800 rounded-xl text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-teal-300 mb-1">Copies per Barcode</label>
                  <input
                    type="number"
                    min={1}
                    value={seqCopiesEach}
                    onChange={e => setSeqCopiesEach(Math.max(1, Number(e.target.value)))}
                    className="w-full px-3 py-2 bg-teal-950 border border-teal-800 rounded-xl text-white font-bold"
                  />
                </div>
              </div>

              <div className="p-3 rounded-xl bg-teal-950/80 border border-teal-800/60 text-teal-200 font-mono">
                Preview Range: <strong>{seqPrefix}{seqStart}</strong> →{' '}
                <strong>{seqPrefix}{seqStart + Math.max(1, seqCount) - 1}</strong> ({seqCount * seqCopiesEach} total labels)
              </div>
            </div>

            <div className="p-4 border-t border-teal-800/60 bg-[#051b19] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSeqModalOpen(false)}
                className="px-4 py-2 bg-slate-800 text-slate-300 rounded-xl text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleGenerateSequentialSeries}
                className="px-5 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold"
              >
                Generate &amp; Stage Series
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════════
          MODAL 3: CSV BULK IMPORT
         ══════════════════════════════════════════════════════════════════════════ */}
      {csvModalOpen && (
        <div
          className="no-print fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setCsvModalOpen(false)}
        >
          <div
            className="bg-[#072421] border border-teal-700/60 rounded-2xl w-full max-w-xl overflow-hidden shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="p-4 border-b border-teal-800/60 flex items-center justify-between bg-[#051b19]">
              <div className="flex items-center gap-2">
                <Upload className="w-5 h-5 text-teal-400" />
                <h3 className="text-base font-bold text-white">Import Batch Labels from CSV</h3>
              </div>
              <button onClick={() => setCsvModalOpen(false)} className="text-teal-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <p className="text-teal-300/80">
                Paste comma-separated lines in format: <code className="text-white">SKU, Product Name, Barcode, Price, Copies</code>
              </p>
              <textarea
                rows={6}
                value={csvText}
                onChange={e => setCsvText(e.target.value)}
                className="w-full p-3 bg-teal-950 border border-teal-800 rounded-xl text-white font-mono text-xs"
              />
            </div>
            <div className="p-4 border-t border-teal-800/60 bg-[#051b19] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCsvModalOpen(false)}
                className="px-4 py-2 bg-slate-800 text-slate-300 rounded-xl text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleImportCsv}
                className="px-5 py-2 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold"
              >
                Import Rows to Queue
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════════
          MODAL 4: FULL-SCREEN SHEET & ROLL PRINT PREVIEW
         ══════════════════════════════════════════════════════════════════════════ */}
      {sheetPreviewModalOpen && (
        <div
          className="no-print fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex flex-col items-center p-4 overflow-y-auto"
          onClick={() => setSheetPreviewModalOpen(false)}
        >
          <div
            className="w-full max-w-5xl bg-[#072421] border border-teal-700/60 rounded-xl p-4 mb-4 flex items-center justify-between flex-wrap gap-3"
            onClick={e => e.stopPropagation()}
          >
            <div>
              <h3 className="text-base font-bold text-white">
                Physical Sheet &amp; Thermal Roll Print Preview ({currentTemplate.template_name})
              </h3>
              <p className="text-xs text-teal-300/70">
                {sheetPreviewMode === 'single'
                  ? `Showing ${singleCopies} copies of Single Studio Label`
                  : `Showing ${totalBatchLabelsCount} labels from Batch Queue`}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSheetPreviewMode('single')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                  sheetPreviewMode === 'single' ? 'bg-teal-500 text-slate-950' : 'bg-teal-950 text-teal-300'
                }`}
              >
                Single ({singleCopies})
              </button>
              <button
                type="button"
                onClick={() => setSheetPreviewMode('batch')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                  sheetPreviewMode === 'batch' ? 'bg-teal-500 text-slate-950' : 'bg-teal-950 text-teal-300'
                }`}
              >
                Batch ({totalBatchLabelsCount})
              </button>
              <button
                type="button"
                onClick={() => {
                  if (sheetPreviewMode === 'single') handlePrintSingle()
                  else handlePrintBatch()
                }}
                className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold flex items-center gap-1.5"
              >
                <Printer className="w-4 h-4" />
                Print Now
              </button>
              <button
                type="button"
                onClick={() => setSheetPreviewModalOpen(false)}
                className="px-3 py-1.5 bg-slate-800 text-slate-300 rounded-lg text-xs font-semibold"
              >
                Close
              </button>
            </div>
          </div>

          <div
            className="w-full max-w-5xl bg-white text-black p-6 rounded-xl shadow-2xl flex flex-wrap gap-2 justify-start items-start"
            onClick={e => e.stopPropagation()}
          >
            {sheetPreviewMode === 'single'
              ? Array.from({ length: singleCopies }).map((_, i) => (
                  <div
                    key={`prev-s-${i}`}
                    style={{
                      width: `${currentTemplate.paper_width_mm}mm`,
                      height: `${currentTemplate.paper_height_mm}mm`,
                      border:
                        borderStyle === 'dashed'
                          ? '1px dashed #94a3b8'
                          : borderStyle === 'solid'
                            ? '1px solid #000'
                            : '1px solid #e2e8f0',
                      padding: '1.5mm 2mm',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      boxSizing: 'border-box',
                      overflow: 'hidden',
                    }}
                  >
                    {showCompany && (
                      <div style={{ fontSize: '7pt', fontWeight: 900, textAlign: 'center', textTransform: 'uppercase' }}>
                        {storeHeader}
                      </div>
                    )}
                    <div style={{ fontSize: '7.5pt', fontWeight: 700, textAlign: 'center', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
                      {activeTitle}
                    </div>
                    <div
                      style={{ width: '100%', textAlign: 'center' }}
                      dangerouslySetInnerHTML={{ __html: singleSvgMarkup }}
                    />
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '0.5px solid #000', paddingTop: '0.5mm', fontSize: '6.5pt', fontWeight: 700 }}>
                      <span>{showBatch && batchNo ? `LOT:${batchNo}` : footerTagline || activeBarcode}</span>
                      {showPrice && (
                        <span style={{ fontSize: '8.5pt', fontWeight: 900 }}>
                          {currencySymbol}{activePrice.toFixed(2)}
                        </span>
                      )}
                    </div>
                  </div>
                ))
              : batchQueue.flatMap(item => {
                  const svg = generateBarcodeSvg(item.barcode, {
                    height: barcodeHeight,
                    fontSize: barcodeFontSize,
                    showText: showHumanReadable,
                    margin: 2,
                  })
                  return Array.from({ length: item.copies }).map((_, i) => (
                    <div
                      key={`prev-b-${item.id}-${i}`}
                      style={{
                        width: `${currentTemplate.paper_width_mm}mm`,
                        height: `${currentTemplate.paper_height_mm}mm`,
                        border:
                          borderStyle === 'dashed'
                            ? '1px dashed #94a3b8'
                            : borderStyle === 'solid'
                              ? '1px solid #000'
                              : '1px solid #e2e8f0',
                        padding: '1.5mm 2mm',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        boxSizing: 'border-box',
                        overflow: 'hidden',
                      }}
                    >
                      {showCompany && (
                        <div style={{ fontSize: '7pt', fontWeight: 900, textAlign: 'center', textTransform: 'uppercase' }}>
                          {storeHeader}
                        </div>
                      )}
                      <div style={{ fontSize: '7.5pt', fontWeight: 700, textAlign: 'center', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
                        {item.product_name}
                      </div>
                      <div
                        style={{ width: '100%', textAlign: 'center' }}
                        dangerouslySetInnerHTML={{ __html: svg }}
                      />
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '0.5px solid #000', paddingTop: '0.5mm', fontSize: '6.5pt', fontWeight: 700 }}>
                        <span>{item.sku || item.barcode}</span>
                        {showPrice && (
                          <span style={{ fontSize: '8.5pt', fontWeight: 900 }}>
                            {currencySymbol}{item.retail_price.toFixed(2)}
                          </span>
                        )}
                      </div>
                    </div>
                  ))
                })}
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════════
          PRINT-ONLY RENDER CONTAINER (Triggered on window.print())
         ══════════════════════════════════════════════════════════════════════════ */}
      <div
        id="barcode-print-container"
        className="barcode-print-sheet"
        style={{
          display: 'none',
        }}
      >
        <style dangerouslySetInnerHTML={{ __html: `
          @media print {
            body {
              background: #fff !important;
              color: #000 !important;
              margin: 0 !important;
              padding: 0 !important;
            }
            .no-print, header, aside, nav, .app-header, .sidebar, .app-footer, .page-stack > header {
              display: none !important;
            }
            .barcode-print-sheet {
              display: flex !important;
              flex-wrap: wrap !important;
              gap: 1.5mm !important;
              margin: 0 !important;
              padding: 0 !important;
              justify-content: flex-start !important;
              align-items: flex-start !important;
            }
            .print-single-label {
              box-sizing: border-box !important;
              border: ${borderStyle === 'dashed' ? '0.5px dashed #ccc' : borderStyle === 'solid' ? '0.5px solid #000' : 'none'} !important;
              padding: 1.5mm 2mm !important;
              display: flex !important;
              flex-direction: column !important;
              justify-content: space-between !important;
              page-break-inside: avoid !important;
              break-inside: avoid !important;
              overflow: hidden !important;
              font-family: Arial, Helvetica, sans-serif !important;
              background: #fff !important;
              color: #000 !important;
            }
            .p-store {
              font-size: 7pt !important;
              font-weight: 900 !important;
              text-align: center !important;
              text-transform: uppercase !important;
              line-height: 1 !important;
              margin-bottom: 0.5mm !important;
            }
            .p-title {
              font-size: 7.5pt !important;
              font-weight: bold !important;
              text-align: center !important;
              line-height: 1.1 !important;
              max-height: 4.5mm !important;
              overflow: hidden !important;
            }
            .p-barcode {
              width: 100% !important;
              text-align: center !important;
              margin: 0.5mm 0 !important;
            }
            .p-barcode svg {
              width: 100% !important;
              height: auto !important;
              max-height: 12mm !important;
            }
            .p-footer {
              display: flex !important;
              justify-content: space-between !important;
              align-items: center !important;
              border-top: 0.5px solid #000 !important;
              padding-top: 0.5mm !important;
              line-height: 1 !important;
            }
            .p-dates {
              font-size: 5.5pt !important;
              font-weight: bold !important;
            }
            .p-sku {
              font-size: 6pt !important;
              font-weight: bold !important;
              font-family: 'Courier New', monospace !important;
            }
            .p-price {
              font-size: 9pt !important;
              font-weight: 900 !important;
            }
          }
        ` }} />

        {/* PRINT MODE 1: SINGLE ITEM COPIES */}
        {printMode === 'single' &&
          Array.from({ length: singleCopies }).map((_, i) => (
            <div
              key={`single-print-${i}`}
              className="print-single-label"
              style={{
                width: `${currentTemplate.paper_width_mm}mm`,
                height: `${currentTemplate.paper_height_mm}mm`,
              }}
            >
              {showCompany && <div className="p-store">{storeHeader}</div>}
              <div className="p-title">{activeTitle}</div>
              {showBarcode && (
                <div
                  className="p-barcode"
                  dangerouslySetInnerHTML={{ __html: singleSvgMarkup }}
                />
              )}
              <div className="p-footer">
                {showMfgExp && (mfgDate || expDate) ? (
                  <div className="p-dates">
                    {mfgDate && <div>M:{mfgDate}</div>}
                    {expDate && <div>E:{expDate}</div>}
                  </div>
                ) : (
                  <span className="p-sku">
                    {showBatch && batchNo ? `LOT:${batchNo}` : footerTagline || activeBarcode}
                  </span>
                )}
                {showPrice && (
                  <div className="p-price">{currencySymbol}{activePrice.toFixed(2)}</div>
                )}
              </div>
            </div>
          ))}

        {/* PRINT MODE 2: BATCH QUEUE ITEMS */}
        {printMode === 'batch' &&
          batchQueue.flatMap((item) => {
            const svg = generateBarcodeSvg(item.barcode, {
              height: barcodeHeight,
              fontSize: barcodeFontSize,
              showText: showHumanReadable,
              margin: 2,
            })

            return Array.from({ length: item.copies }).map((_, i) => (
              <div
                key={`batch-print-${item.id}-${i}`}
                className="print-single-label"
                style={{
                  width: `${currentTemplate.paper_width_mm}mm`,
                  height: `${currentTemplate.paper_height_mm}mm`,
                }}
              >
                {showCompany && <div className="p-store">{storeHeader}</div>}
                <div className="p-title">{item.product_name}</div>
                {showBarcode && (
                  <div
                    className="p-barcode"
                    dangerouslySetInnerHTML={{ __html: svg }}
                  />
                )}
                <div className="p-footer">
                  {showMfgExp && (item.mfg_date || item.exp_date) ? (
                    <div className="p-dates">
                      {item.mfg_date && <div>M:{item.mfg_date}</div>}
                      {item.exp_date && <div>E:{item.exp_date}</div>}
                    </div>
                  ) : (
                    <span className="p-sku">{item.sku || item.barcode}</span>
                  )}
                  {showPrice && (
                    <div className="p-price">{currencySymbol}{item.retail_price.toFixed(2)}</div>
                  )}
                </div>
              </div>
            ))
          })}
      </div>
    </div>
  )
}
export default BarcodeGeneratorPage
