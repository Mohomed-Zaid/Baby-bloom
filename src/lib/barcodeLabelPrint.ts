import { jsPDF } from 'jspdf'
import { encodeCode128B, generateBarcodeSvg } from './barcodeGenerator'
import type { BarcodeLabelTemplate } from '../services/extrasService'

export const DEFAULT_BARCODE_SVG_HEIGHT = 42
export const DEFAULT_BARCODE_SVG_FONT_SIZE = 10
export const DEFAULT_BARCODE_SVG_MARGIN = 2

export const BARCODE_LABEL_PRESETS: BarcodeLabelTemplate[] = [
  {
    template_name: 'Single Thermal 40mm × 25mm (4×2.5 cm — XP-246B)',
    paper_width_mm: 40,
    paper_height_mm: 25,
    columns: 1,
    show_barcode: true,
    show_price: true,
    show_mfg_date: false,
    show_exp_date: false,
    is_default: true,
  },
  {
    template_name: 'Single Thermal 50mm × 25mm (Standard Retail)',
    paper_width_mm: 50,
    paper_height_mm: 25,
    columns: 1,
    show_barcode: true,
    show_price: true,
    show_mfg_date: false,
    show_exp_date: false,
    is_default: false,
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

export interface BarcodePrintLabelItem {
  title: string
  barcode: string
  sku: string
  price: number
  mfg_date?: string
  exp_date?: string
  batch_number?: string
}

export interface BarcodeLabelPrintOptions {
  template: Pick<BarcodeLabelTemplate, 'paper_width_mm' | 'paper_height_mm' | 'columns'>
  storeHeader?: string
  footerTagline?: string
  currencySymbol?: string
  borderStyle?: 'dashed' | 'solid' | 'none'
  showCompany?: boolean
  showBarcode?: boolean
  showPrice?: boolean
  showMfgExp?: boolean
  showBatch?: boolean
  showHumanReadable?: boolean
  barcodeHeight?: number
  barcodeFontSize?: number
}

const escapeHtml = (s: string) =>
  String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')

export function buildBarcodePrintHtml(
  labels: BarcodePrintLabelItem[],
  options: BarcodeLabelPrintOptions
): string {
  const {
    template,
    storeHeader = 'NEW BABY BLOOM',
    footerTagline = 'AUTHENTIC',
    currencySymbol = 'Rs.',
    borderStyle = 'dashed',
    showCompany = true,
    showBarcode = true,
    showPrice = true,
    showMfgExp = false,
    showBatch = false,
    showHumanReadable = true,
    barcodeHeight = DEFAULT_BARCODE_SVG_HEIGHT,
    barcodeFontSize = DEFAULT_BARCODE_SVG_FONT_SIZE,
  } = options

  const isMultiCol = template.columns > 1
  const wMm = template.paper_width_mm
  const hMm = template.paper_height_mm

  const labelsHtml = labels
    .map((lbl) => {
      const svg = generateBarcodeSvg(lbl.barcode, {
        height: barcodeHeight,
        fontSize: barcodeFontSize,
        showText: showHumanReadable,
        margin: DEFAULT_BARCODE_SVG_MARGIN,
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

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title></title>
  <style>
    @page {
      size: ${isMultiCol ? 'A4 portrait' : `${wMm}mm ${hMm}mm`};
      margin: ${isMultiCol ? '8mm' : '0'};
      @top-left { content: none; }
      @top-center { content: none; }
      @top-right { content: none; }
      @bottom-left { content: none; }
      @bottom-center { content: none; }
      @bottom-right { content: none; }
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      background: #fff !important;
      color: #000 !important;
      font-family: Arial, Helvetica, sans-serif;
      ${isMultiCol ? '' : `width: ${wMm}mm;`}
    }
    body {
      ${isMultiCol ? `display: grid; grid-template-columns: repeat(${template.columns}, ${wMm}mm); gap: 2mm; justify-content: center;` : ''}
    }
    .label-box {
      width: ${wMm}mm;
      height: ${hMm}mm;
      padding: 1.5mm 2mm;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      overflow: hidden;
      background: #fff;
      ${isMultiCol ? `border: 0.5px ${borderStyle === 'none' ? 'transparent' : borderStyle} #999; page-break-inside: avoid; break-inside: avoid;` : 'page-break-after: always; break-after: page;'}
    }
    .label-box:last-child { ${!isMultiCol ? 'page-break-after: auto; break-after: auto;' : ''} }
    .p-store { font-size: 6pt; font-weight: 800; letter-spacing: 0.06em; text-align: center; text-transform: uppercase; line-height: 1.1; }
    .p-title { font-size: 7pt; font-weight: 700; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.15; }
    .p-barcode { width: 100%; text-align: center; margin: 0.4mm 0; }
    .p-barcode svg { width: 100%; height: auto; max-height: 10mm; shape-rendering: crispEdges; }
    .p-footer { display: flex; justify-content: space-between; align-items: center; border-top: 0.5px solid #000; padding-top: 0.6mm; line-height: 1; }
    .p-dates { font-size: 5.5pt; font-weight: bold; }
    .p-sku { font-size: 6pt; font-weight: bold; font-family: 'Courier New', monospace; }
    .p-price { font-size: 12.5pt; font-weight: 900; letter-spacing: -0.02em; line-height: 1; }
  </style>
</head>
<body>${labelsHtml}</body>
</html>`
}

function fitPdfText(doc: jsPDF, text: string, maxWidthMm: number): string {
  const clean = String(text || '').trim()
  if (!clean) return ''
  if (doc.getTextWidth(clean) <= maxWidthMm) return clean
  let truncated = clean
  while (truncated.length > 1 && doc.getTextWidth(`${truncated}...`) > maxWidthMm) {
    truncated = truncated.slice(0, -1)
  }
  return `${truncated.trimEnd()}...`
}

/**
 * Generates a pure, exact-size vector PDF containing ONLY the barcode label(s)
 * with zero browser headers, dates, URLs, or page numbers.
 */
export function buildBarcodeLabelsPdf(
  labels: BarcodePrintLabelItem[],
  options: BarcodeLabelPrintOptions
): jsPDF {
  const {
    template,
    storeHeader = 'NEW BABY BLOOM',
    footerTagline = 'AUTHENTIC',
    currencySymbol = 'Rs.',
    borderStyle = 'dashed',
    showCompany = true,
    showBarcode = true,
    showPrice = true,
    showMfgExp = false,
    showBatch = false,
    showHumanReadable = true,
  } = options

  const wMm = template.paper_width_mm
  const hMm = template.paper_height_mm
  const isMultiCol = template.columns > 1

  const doc = isMultiCol
    ? new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
    : new jsPDF({
        orientation: wMm >= hMm ? 'landscape' : 'portrait',
        unit: 'mm',
        format: [Math.min(wMm, hMm), Math.max(wMm, hMm)],
      })

  const drawSingleLabel = (lbl: BarcodePrintLabelItem, x0: number, y0: number) => {
    const padX = 1.8
    const padY = 1.2
    const innerW = wMm - padX * 2
    const innerX = x0 + padX
    const centerX = x0 + wMm / 2
    let y = y0 + padY

    if (isMultiCol && borderStyle !== 'none') {
      doc.setDrawColor(150)
      doc.setLineWidth(0.15)
      if (borderStyle === 'dashed') {
        doc.setLineDashPattern([1, 1], 0)
      } else {
        doc.setLineDashPattern([], 0)
      }
      doc.rect(x0, y0, wMm, hMm)
      doc.setLineDashPattern([], 0)
    }

    doc.setTextColor(0, 0, 0)
    doc.setFillColor(0, 0, 0)

    if (showCompany && storeHeader.trim()) {
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(6)
      doc.text(fitPdfText(doc, storeHeader.toUpperCase(), innerW), centerX, y + 2, {
        align: 'center',
      })
      y += 2.8
    }

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7)
    doc.text(fitPdfText(doc, lbl.title || 'Product', innerW), centerX, y + 2.3, {
      align: 'center',
    })
    y += 3.2

    const footerAreaH = 5.6
    const hrH = showHumanReadable ? 2.6 : 0.4
    const maxBarH = Math.max(5, Math.min(10.5, y0 + hMm - padY - footerAreaH - hrH - y))

    if (showBarcode && lbl.barcode) {
      const encoded = encodeCode128B(lbl.barcode)
      if (encoded.valid && encoded.modules.length > 0) {
        const modCount = encoded.modules.length
        const modW = Math.min(0.45, innerW / modCount)
        const totalBarW = modCount * modW
        const barX0 = centerX - totalBarW / 2

        let runStart = -1
        for (let i = 0; i <= modCount; i++) {
          const isBar = i < modCount && encoded.modules[i] === '1'
          if (isBar && runStart === -1) {
            runStart = i
          } else if (!isBar && runStart !== -1) {
            doc.rect(barX0 + runStart * modW, y, (i - runStart) * modW, maxBarH, 'F')
            runStart = -1
          }
        }
        y += maxBarH

        if (showHumanReadable) {
          doc.setFont('courier', 'normal')
          doc.setFontSize(6.5)
          doc.text(lbl.barcode, centerX, y + 2.1, { align: 'center' })
        }
      }
    }

    const dividerY = y0 + hMm - padY - 4.8
    doc.setDrawColor(0)
    doc.setLineWidth(0.25)
    doc.line(innerX, dividerY, innerX + innerW, dividerY)

    const footerTextY = y0 + hMm - padY - 0.5
    const hasDates = showMfgExp && (lbl.mfg_date || lbl.exp_date)
    doc.setFont('courier', 'bold')
    doc.setFontSize(hasDates ? 5 : 6)
    const leftText = hasDates
      ? `${lbl.mfg_date ? `M:${lbl.mfg_date}` : ''} ${lbl.exp_date ? `E:${lbl.exp_date}` : ''}`.trim()
      : showBatch && lbl.batch_number
        ? `LOT:${lbl.batch_number}`
        : lbl.sku || footerTagline || lbl.barcode
    doc.text(fitPdfText(doc, leftText, showPrice ? innerW * 0.42 : innerW), innerX, footerTextY - 0.6)

    if (showPrice) {
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(12)
      doc.text(
        `${currencySymbol}${Number(lbl.price || 0).toFixed(2)}`,
        innerX + innerW,
        footerTextY,
        { align: 'right' }
      )
    }
  }

  if (!isMultiCol) {
    labels.forEach((lbl, idx) => {
      if (idx > 0) {
        doc.addPage(
          [Math.min(wMm, hMm), Math.max(wMm, hMm)],
          wMm >= hMm ? 'landscape' : 'portrait'
        )
      }
      drawSingleLabel(lbl, 0, 0)
    })
  } else {
    const gap = 2
    const cols = template.columns
    const pageW = doc.internal.pageSize.getWidth()
    const pageH = doc.internal.pageSize.getHeight()
    const gridW = cols * wMm + (cols - 1) * gap
    const startX = Math.max(4, (pageW - gridW) / 2)
    const startY = 8
    const rowsPerPage = Math.max(1, Math.floor((pageH - startY * 2 + gap) / (hMm + gap)))
    const perPage = cols * rowsPerPage

    labels.forEach((lbl, idx) => {
      if (idx > 0 && idx % perPage === 0) doc.addPage()
      const slot = idx % perPage
      const col = slot % cols
      const row = Math.floor(slot / cols)
      drawSingleLabel(lbl, startX + col * (wMm + gap), startY + row * (hMm + gap))
    })
  }

  return doc
}

/**
 * Opens a clean, exact-size vector PDF label preview (zero browser header/footer text).
 */
export function openBarcodeLabelsPdf(
  labels: BarcodePrintLabelItem[],
  options: BarcodeLabelPrintOptions
): void {
  if (labels.length === 0) return
  const doc = buildBarcodeLabelsPdf(labels, options)
  const blobUrl = doc.output('bloburl')
  window.open(String(blobUrl), '_blank', 'noopener,noreferrer')
}

export function printBarcodeLabelsIframe(
  labels: BarcodePrintLabelItem[],
  options: BarcodeLabelPrintOptions
): void {
  if (labels.length === 0) return

  const html = buildBarcodePrintHtml(labels, options)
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
