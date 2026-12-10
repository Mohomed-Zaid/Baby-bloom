import { generateBarcodeSvg } from './barcodeGenerator'
import type { BarcodeLabelTemplate } from '../services/extrasService'

export const DEFAULT_BARCODE_SVG_HEIGHT = 42
export const DEFAULT_BARCODE_SVG_FONT_SIZE = 10
export const DEFAULT_BARCODE_SVG_MARGIN = 2

export const BARCODE_LABEL_PRESETS: BarcodeLabelTemplate[] = [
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
    storeHeader = 'BABY BLOOM',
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
