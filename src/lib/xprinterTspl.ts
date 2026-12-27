/**
 * Direct WebUSB + TSPL driver for Xprinter XP-246B (203 DPI, 2-inch / max 48mm print head).
 * Zero external dependencies. Supports native Code 128 hardware barcodes with crisp thermal output.
 */

export const XPRINTER_DPI = 203
export const DOTS_PER_MM = 8 // 203 dpi ≈ 8 dots/mm
export const XPRINTER_XP246B_MAX_PRINT_WIDTH_MM = 48
export const XPRINTER_XP246B_MAX_MEDIA_WIDTH_MM = 60

export const XPRINTER_SETTINGS_KEY = 'bb_xprinter_settings_v6'

export interface XprinterLabelPreset {
  id: string
  label: string
  widthMm: number
  heightMm: number
  gapMm: number
}

export const XPRINTER_XP246B_PRESETS: XprinterLabelPreset[] = [
  { id: '40x25', label: '40 × 25 mm (4×2.5 cm — Your XP-246B Roll)', widthMm: 40, heightMm: 25, gapMm: 2 },
  { id: '40x30', label: '40 × 30 mm (Baby Garment Tag)', widthMm: 40, heightMm: 30, gapMm: 2 },
  { id: '50x25', label: '50 × 25 mm (Standard Retail)', widthMm: 50, heightMm: 25, gapMm: 2 },
  { id: '48x25', label: '48 × 25 mm (XP-246B Full Width)', widthMm: 48, heightMm: 25, gapMm: 2 },
  { id: '38x25', label: '38 × 25 mm (Compact Price Tag)', widthMm: 38, heightMm: 25, gapMm: 2 },
  { id: '40x20', label: '40 × 20 mm (Small Sticker)', widthMm: 40, heightMm: 20, gapMm: 2 },
  { id: '50x30', label: '50 × 30 mm (Apparel Care Tag)', widthMm: 50, heightMm: 30, gapMm: 2 },
  { id: '58x40', label: '58 × 40 mm (Large Thermal Label)', widthMm: 58, heightMm: 40, gapMm: 2 },
]

export interface XprinterSettings {
  widthMm: number
  heightMm: number
  gapMm: number
  xOffsetMm: number // fine-tune horizontal shift (-5..+5 mm)
  yOffsetMm: number // fine-tune vertical shift (-5..+5 mm)
  density: number // 1..15
  speed: number // 2..5
  storeHeader: string
  currencySymbol: string
  showStore: boolean
  showPrice: boolean
  showSku: boolean
  showHumanReadable: boolean
}

export const DEFAULT_XPRINTER_SETTINGS: XprinterSettings = {
  widthMm: 40,
  heightMm: 25,
  gapMm: 2,
  xOffsetMm: 0,
  yOffsetMm: 0,
  density: 15,
  speed: 2,
  storeHeader: 'NEW BABY BLOOM',
  currencySymbol: 'Rs.',
  showStore: true,
  showPrice: true,
  showSku: true,
  showHumanReadable: true,
}

export function loadXprinterSettings(): XprinterSettings {
  try {
    const raw = localStorage.getItem(XPRINTER_SETTINGS_KEY)
    if (!raw) return DEFAULT_XPRINTER_SETTINGS
    const parsed = JSON.parse(raw) as Partial<XprinterSettings>
    return {
      widthMm: clampNumber(parsed.widthMm, 20, XPRINTER_XP246B_MAX_MEDIA_WIDTH_MM, DEFAULT_XPRINTER_SETTINGS.widthMm),
      heightMm: clampNumber(parsed.heightMm, 15, 100, DEFAULT_XPRINTER_SETTINGS.heightMm),
      gapMm: clampNumber(parsed.gapMm, 0, 10, DEFAULT_XPRINTER_SETTINGS.gapMm),
      xOffsetMm: clampNumber(parsed.xOffsetMm, -5, 5, DEFAULT_XPRINTER_SETTINGS.xOffsetMm),
      yOffsetMm: clampNumber(parsed.yOffsetMm, -5, 5, DEFAULT_XPRINTER_SETTINGS.yOffsetMm),
      density: Math.round(clampNumber(parsed.density, 1, 15, DEFAULT_XPRINTER_SETTINGS.density)),
      speed: Math.round(clampNumber(parsed.speed, 2, 5, DEFAULT_XPRINTER_SETTINGS.speed)),
      storeHeader: typeof parsed.storeHeader === 'string' && parsed.storeHeader.trim() ? parsed.storeHeader : DEFAULT_XPRINTER_SETTINGS.storeHeader,
      currencySymbol: typeof parsed.currencySymbol === 'string' ? parsed.currencySymbol : DEFAULT_XPRINTER_SETTINGS.currencySymbol,
      showStore: typeof parsed.showStore === 'boolean' ? parsed.showStore : DEFAULT_XPRINTER_SETTINGS.showStore,
      showPrice: typeof parsed.showPrice === 'boolean' ? parsed.showPrice : DEFAULT_XPRINTER_SETTINGS.showPrice,
      showSku: typeof parsed.showSku === 'boolean' ? parsed.showSku : DEFAULT_XPRINTER_SETTINGS.showSku,
      showHumanReadable: typeof parsed.showHumanReadable === 'boolean' ? parsed.showHumanReadable : DEFAULT_XPRINTER_SETTINGS.showHumanReadable,
    }
  } catch (err) {
    console.warn('Could not read Xprinter settings from localStorage:', err)
    return DEFAULT_XPRINTER_SETTINGS
  }
}

export function saveXprinterSettings(settings: XprinterSettings): void {
  try {
    localStorage.setItem(XPRINTER_SETTINGS_KEY, JSON.stringify(settings))
  } catch (err) {
    console.warn('Could not save Xprinter settings to localStorage:', err)
  }
}

export interface XprinterLabelItem {
  title: string
  barcode: string
  sku: string
  price: number
  copies?: number
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.min(max, Math.max(min, num))
}

/**
 * Sanitizes text for TSPL quoted strings (ASCII printable, no double quotes or backslashes).
 */
function sanitizeTsplText(value: string, maxChars?: number): string {
  const cleaned = Array.from(String(value || ''))
    .map((ch) => {
      const code = ch.charCodeAt(0)
      if (ch === '"') return "'"
      if (ch === '\\') return '/'
      if (code >= 32 && code <= 126) return ch
      return ' '
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim()

  if (!maxChars || cleaned.length <= maxChars) return cleaned
  return `${cleaned.slice(0, Math.max(1, maxChars - 1)).trim()}.`
}

/**
 * Estimates exact TSPL Code 128 AUTO module count (accounts for Code 128-C digit-pair compression
 * used automatically by Xprinter XP-246B firmware on numeric barcodes like "1002" or "88510001").
 */
function estimateCode128AutoModules(value: string): number {
  const len = value.length
  if (len === 0) return 35
  const isAllDigits = /^\d+$/.test(value)
  if (isAllDigits && len >= 4) {
    // START_C(11) + pairs*11 + (odd leftover -> CODE_B(11)+char(11)) + CHK(11) + STOP(13)
    const pairs = Math.floor(len / 2)
    const hasOdd = len % 2 === 1
    return 11 + pairs * 11 + (hasOdd ? 22 : 0) + 11 + 13
  }
  // Subset B fallback: START_B(11) + chars*11 + CHK(11) + STOP(13)
  return 11 + len * 11 + 11 + 13
}

function formatPriceText(currencySymbol: string, price: number): string {
  const formatted = Number(price || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  return sanitizeTsplText(`${currencySymbol}${formatted}`)
}

/**
 * Builds raw TSPL commands for one or more barcode labels sized for the Xprinter XP-246B.
 */
export function buildXprinterTspl(
  items: XprinterLabelItem[],
  settings: XprinterSettings
): string {
  const widthMm = clampNumber(settings.widthMm, 20, XPRINTER_XP246B_MAX_MEDIA_WIDTH_MM, 40)
  const heightMm = clampNumber(settings.heightMm, 15, 100, 25)
  const gapMm = clampNumber(settings.gapMm, 0, 10, 2)
  const xOffsetDots = Math.round(clampNumber(settings.xOffsetMm, -5, 5, 0) * DOTS_PER_MM)
  const yOffsetDots = Math.round(clampNumber(settings.yOffsetMm, -5, 5, 0) * DOTS_PER_MM)
  const density = Math.round(clampNumber(settings.density, 1, 15, 15))
  const speed = Math.round(clampNumber(settings.speed, 2, 5, 2))

  // XP-246B physical print head is 48 mm wide (384 dots at 203 dpi).
  // If media is wider (e.g. 50mm), center inside the physical printable width.
  const printableWidthMm = Math.min(widthMm, XPRINTER_XP246B_MAX_PRINT_WIDTH_MM)
  const widthDots = Math.round(printableWidthMm * DOTS_PER_MM)
  const heightDots = Math.round(heightMm * DOTS_PER_MM)
  const padX = 20 // 2.5 mm safe margin on both sides so text/price never clips sticker edges

  // Measured directly from physical Xprinter XP-246B 40×25 mm prints:
  //   Font "1" ≈ 11 dots/char (actual glyph + spacing on XP-246B firmware)
  //   Font "2" ≈ 16 dots/char (large; only used on wider/taller labels where it cannot clip)
  const FONT1_CHAR_W = 11
  const FONT2_CHAR_W = 16
  const isCompactLabel = widthDots <= 360 || heightDots <= 220

  const headerLines = [
    `SIZE ${widthMm} mm, ${heightMm} mm`,
    `GAP ${gapMm} mm, 0 mm`,
    'DIRECTION 1,0',
    'REFERENCE 0,0',
    'OFFSET 0 mm',
    'SET PEEL OFF',
    'SET CUTTER OFF',
    'SET TEAR ON',
    `SPEED ${speed}`,
    `DENSITY ${density}`,
  ]

  // Apply X/Y shift directly to coordinates (safer than negative REFERENCE on XP-246B firmware)
  const sx = (x: number): number => Math.max(0, Math.min(widthDots - 4, Math.round(x + xOffsetDots)))
  const sy = (y: number): number => Math.max(0, Math.min(heightDots - 4, Math.round(y + yOffsetDots)))

  // Helper for darker/bolder thermal text (optional 1-dot horizontal overstrike, always 1,1 for XP-246B safety)
  const pushText = (
    lines: string[],
    x: number,
    y: number,
    font: string,
    text: string,
    bold = false
  ) => {
    lines.push(`TEXT ${sx(x)},${sy(y)},"${font}",0,1,1,"${text}"`)
    if (bold) {
      lines.push(`TEXT ${sx(x + 1)},${sy(y)},"${font}",0,1,1,"${text}"`)
    }
  }

  const blocks: string[] = []

  for (const item of items) {
    const copies = Math.max(1, Math.min(500, Math.round(item.copies ?? 1)))
    const lines: string[] = ['CLS']

    const usableW = Math.max(100, widthDots - padX * 2)
    let cursorY = isCompactLabel ? 12 : 12

    // 1. Store header (Font "1", centered, single-strike crisp)
    if (settings.showStore && settings.storeHeader.trim()) {
      const maxStoreChars = Math.max(6, Math.floor(usableW / FONT1_CHAR_W))
      const storeText = sanitizeTsplText(settings.storeHeader.toUpperCase(), maxStoreChars)
      const storeX = Math.max(padX, Math.round((widthDots - storeText.length * FONT1_CHAR_W) / 2))
      pushText(lines, storeX, cursorY, '1', storeText, false)
      cursorY += isCompactLabel ? 16 : 18
    }

    // 2. Product title (Font "1" bold on compact labels so it is small, dark, centered & never clips;
    //    Font "2" on larger labels only if it fits comfortably with measured 16-dot pitch)
    const maxTitleFont2 = Math.floor(usableW / FONT2_CHAR_W)
    const rawTitleLen = sanitizeTsplText(item.title || 'Product').length
    const useSmallTitle = isCompactLabel || rawTitleLen > maxTitleFont2
    const titleCharW = useSmallTitle ? FONT1_CHAR_W : FONT2_CHAR_W
    const titleFont = useSmallTitle ? '1' : '2'
    const titleBold = useSmallTitle
    const titleLineH = useSmallTitle ? 12 : 22
    const maxTitleChars = Math.max(6, Math.floor((usableW - (titleBold ? 1 : 0)) / titleCharW))
    const titleText = sanitizeTsplText(item.title || 'Product', maxTitleChars)
    const titleVisualW = titleText.length * titleCharW + (titleBold ? 1 : 0)
    const titleX = Math.max(padX, Math.round((widthDots - titleVisualW) / 2))
    pushText(lines, titleX, cursorY, titleFont, titleText, titleBold)
    cursorY += titleLineH + 6

    // 3. Barcode value & font selection (bigger Font "2" digits under the bars when they fit)
    const barcodeValue = sanitizeTsplText(item.barcode || item.sku || '000000')
    const useBigDigits = barcodeValue.length * FONT2_CHAR_W <= usableW
    const digitsFont = useBigDigits ? '2' : '1'
    const digitsCharW = useBigDigits ? FONT2_CHAR_W : FONT1_CHAR_W
    const digitsBold = !useBigDigits
    const digitsH = settings.showHumanReadable ? (useBigDigits ? 24 : 16) : 4

    // Price font: proven 1,1 bold Font "2" (thick, dark, large, zero firmware quirks)
    const hasFooter = settings.showSku || settings.showPrice
    const priceText = formatPriceText(settings.currencySymbol, item.price)
    const skuSpaceReserve = settings.showSku ? 56 : 0
    const useSmallPrice = priceText.length * FONT2_CHAR_W + 1 > usableW - skuSpaceReserve
    const priceFont = useSmallPrice ? '1' : '2'
    const priceCharW = useSmallPrice ? FONT1_CHAR_W : FONT2_CHAR_W
    const priceBold = true
    const priceTextH = useSmallPrice ? 12 : 20
    const priceEstimatedW = settings.showPrice
      ? priceText.length * priceCharW + 1
      : 0

    // Balanced margins around barcode and footer
    const bottomSafeMargin = isCompactLabel ? 22 : 18
    const footerContentH = settings.showPrice ? priceTextH + 10 : 22
    const footerAreaH = hasFooter ? footerContentH + bottomSafeMargin : bottomSafeMargin
    const availableBarcodeH = Math.max(
      40,
      Math.min(isCompactLabel ? 68 : 92, heightDots - cursorY - footerAreaH - digitsH - 4)
    )

    // Hardware Code 128 barcode (humanReadable = 0; we draw centered digits ourselves
    // because XP-246B ignores alignment=2 and leaves alignment=1 flush left).
    const modules = estimateCode128AutoModules(barcodeValue)
    // Choose the boldest narrow bar width (1..3 dots) that stays nicely inside the sticker margins
    const targetMaxBarcodeW = usableW - 16
    const narrow =
      modules * 3 <= targetMaxBarcodeW
        ? 3
        : modules * 2 <= targetMaxBarcodeW
          ? 2
          : 1
    const actualBarcodeW = modules * narrow
    const barcodeX = Math.max(padX, Math.round((widthDots - actualBarcodeW) / 2))

    lines.push(
      `BARCODE ${sx(barcodeX)},${sy(cursorY)},"128",${availableBarcodeH},0,0,${narrow},${narrow},"${barcodeValue}"`
    )

    if (settings.showHumanReadable) {
      const maxDigitsChars = Math.max(6, Math.floor((usableW - (digitsBold ? 1 : 0)) / digitsCharW))
      const digitsText = sanitizeTsplText(barcodeValue, maxDigitsChars)
      const digitsVisualW = digitsText.length * digitsCharW + (digitsBold ? 1 : 0)
      const digitsX = Math.max(padX, Math.round((widthDots - digitsVisualW) / 2))
      pushText(lines, digitsX, cursorY + availableBarcodeH + 4, digitsFont, digitsText, digitsBold)
    }

    // 4. Footer divider + SKU (left, centered vertically) + Large bold Price (right, Font "2" 1,1)
    if (hasFooter) {
      const dividerY = Math.min(
        heightDots - bottomSafeMargin - footerContentH,
        cursorY + availableBarcodeH + digitsH + 6
      )
      lines.push(`BAR ${sx(padX)},${sy(dividerY)},${usableW},2`)
      const footerY = dividerY + 10

      if (settings.showSku) {
        const availSkuW = settings.showPrice ? Math.max(40, usableW - priceEstimatedW - 10) : usableW
        const skuMax = Math.max(4, Math.floor(availSkuW / FONT1_CHAR_W))
        const skuText = sanitizeTsplText(item.sku || barcodeValue, skuMax)
        const skuY = settings.showPrice ? footerY + Math.max(0, Math.round((priceTextH - 12) / 2)) : footerY
        pushText(lines, padX, skuY, '1', skuText, false)
      }

      if (settings.showPrice) {
        const priceX = Math.max(padX, widthDots - padX - priceEstimatedW)
        pushText(lines, priceX, footerY, priceFont, priceText, priceBold)
      }
    }

    lines.push(`PRINT ${copies},1`)
    blocks.push(lines.join('\r\n'))
  }

  return `${headerLines.join('\r\n')}\r\n${blocks.join('\r\n')}\r\n`
}

// ── Minimal WebUSB typings (avoids requiring @types/w3c-web-usb) ──────────────

interface UsbEndpointLike {
  endpointNumber: number
  direction: 'in' | 'out'
  type: 'bulk' | 'interrupt' | 'isochronous'
}

interface UsbAlternateInterfaceLike {
  interfaceClass: number
  endpoints: UsbEndpointLike[]
}

interface UsbInterfaceLike {
  interfaceNumber: number
  alternate: UsbAlternateInterfaceLike
  alternates: UsbAlternateInterfaceLike[]
}

interface UsbConfigurationLike {
  configurationValue: number
  interfaces: UsbInterfaceLike[]
}

export interface UsbDeviceLike {
  vendorId: number
  productId: number
  productName?: string
  manufacturerName?: string
  serialNumber?: string
  opened: boolean
  configuration: UsbConfigurationLike | null
  configurations: UsbConfigurationLike[]
  open(): Promise<void>
  close(): Promise<void>
  selectConfiguration(configurationValue: number): Promise<void>
  claimInterface(interfaceNumber: number): Promise<void>
  releaseInterface(interfaceNumber: number): Promise<void>
  transferOut(endpointNumber: number, data: BufferSource): Promise<{ status: string; bytesWritten: number }>
}

interface NavigatorUsbLike {
  getDevices(): Promise<UsbDeviceLike[]>
  requestDevice(options: { filters: Array<{ vendorId?: number; productId?: number; classCode?: number }> }): Promise<UsbDeviceLike>
}

function getUsbApi(): NavigatorUsbLike | null {
  if (typeof navigator === 'undefined') return null
  const nav = navigator as Navigator & { usb?: NavigatorUsbLike }
  return nav.usb ?? null
}

export function isWebUsbSupported(): boolean {
  return getUsbApi() !== null
}

export function formatUsbDeviceLabel(device: UsbDeviceLike): string {
  const name = device.productName?.trim() || 'Thermal Label Printer'
  const mfg = device.manufacturerName?.trim()
  const vid = device.vendorId.toString(16).padStart(4, '0').toUpperCase()
  const pid = device.productId.toString(16).padStart(4, '0').toUpperCase()
  return mfg && !name.toLowerCase().includes(mfg.toLowerCase())
    ? `${mfg} ${name} (${vid}:${pid})`
    : `${name} (${vid}:${pid})`
}

/**
 * Checks if the user previously paired an Xprinter / USB printer in this browser.
 */
export async function findAuthorizedXprinter(): Promise<UsbDeviceLike | null> {
  const usb = getUsbApi()
  if (!usb) return null
  try {
    const devices = await usb.getDevices()
    if (devices.length === 0) return null
    const preferred =
      devices.find((d) => {
        const label = `${d.manufacturerName ?? ''} ${d.productName ?? ''}`.toLowerCase()
        return label.includes('xprinter') || label.includes('xp-') || label.includes('printer') || label.includes('pos')
      }) ??
      devices.find((d) =>
        d.configurations.some((cfg) =>
          cfg.interfaces.some((ifc) => ifc.alternates.some((alt) => alt.interfaceClass === 7))
        )
      ) ??
      devices[0]
    return preferred ?? null
  } catch (err) {
    console.warn('Could not enumerate authorized USB devices:', err)
    return null
  }
}

/**
 * Opens the browser USB device picker so the user can connect their Xprinter XP-246B.
 */
export async function requestXprinterDevice(): Promise<UsbDeviceLike> {
  const usb = getUsbApi()
  if (!usb) {
    throw new Error(
      'Direct WebUSB printing is only supported in Google Chrome, Microsoft Edge, or Opera over localhost/HTTPS. Use "Driver / System Print" instead.'
    )
  }
  // Empty filter list ensures every Xprinter XP-246B chipset revision is selectable.
  return usb.requestDevice({ filters: [] })
}

function findPrinterOutEndpoint(device: UsbDeviceLike): { interfaceNumber: number; endpointNumber: number } | null {
  const cfg = device.configuration
  if (!cfg) return null

  // Prefer USB Printer Class (7) with a bulk OUT endpoint
  for (const ifc of cfg.interfaces) {
    const isPrinterClass = ifc.alternate.interfaceClass === 7
    if (!isPrinterClass) continue
    const outEp =
      ifc.alternate.endpoints.find((ep) => ep.direction === 'out' && ep.type === 'bulk') ??
      ifc.alternate.endpoints.find((ep) => ep.direction === 'out')
    if (outEp) {
      return { interfaceNumber: ifc.interfaceNumber, endpointNumber: outEp.endpointNumber }
    }
  }

  // Fallback: any interface with a bulk OUT endpoint
  for (const ifc of cfg.interfaces) {
    const outEp = ifc.alternate.endpoints.find((ep) => ep.direction === 'out' && ep.type === 'bulk')
    if (outEp) {
      return { interfaceNumber: ifc.interfaceNumber, endpointNumber: outEp.endpointNumber }
    }
  }

  return null
}

/**
 * Sends raw TSPL commands directly to the connected Xprinter XP-246B over WebUSB.
 */
export async function sendTsplToXprinter(device: UsbDeviceLike, tspl: string): Promise<void> {
  if (!device.opened) {
    await device.open()
  }

  if (!device.configuration) {
    const firstConfig = device.configurations[0]?.configurationValue ?? 1
    await device.selectConfiguration(firstConfig)
  }

  const target = findPrinterOutEndpoint(device)
  if (!target) {
    throw new Error(
      'No USB printer output endpoint found on the selected device. Make sure you selected the Xprinter XP-246B.'
    )
  }

  await device.claimInterface(target.interfaceNumber)
  try {
    const encoder = new TextEncoder()
    const bytes = encoder.encode(tspl)
    const chunkSize = 512

    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      const chunk = bytes.slice(offset, offset + chunkSize)
      const result = await device.transferOut(target.endpointNumber, chunk)
      if (result.status !== 'ok') {
        throw new Error(`USB transfer failed with status: ${result.status}`)
      }
    }
  } finally {
    try {
      await device.releaseInterface(target.interfaceNumber)
    } catch (releaseErr) {
      console.warn('Could not release USB interface:', releaseErr)
    }
  }
}

export interface WindowsBridgeStatus {
  available: boolean
  name?: string
  port?: string
  driver?: string
  status?: string
  reason?: string
}

/**
 * Checks if the local Windows raw-spooler bridge (Vite dev server) sees Xprinter XP-246B.
 */
export async function checkWindowsXprinterBridge(): Promise<WindowsBridgeStatus> {
  try {
    const res = await fetch('/api/xprinter/status', { cache: 'no-store' })
    if (!res.ok) return { available: false, reason: `HTTP ${res.status}` }
    const contentType = res.headers.get('content-type') || ''
    if (!contentType.includes('application/json')) {
      return { available: false, reason: 'Local print bridge not active.' }
    }
    return (await res.json()) as WindowsBridgeStatus
  } catch {
    return { available: false, reason: 'Local print bridge unreachable.' }
  }
}

/**
 * Sends raw TSPL commands directly to the installed Windows Xprinter XP-246B spooler (no dialog, no Zadig needed).
 */
export async function sendTsplToWindowsBridge(
  tspl: string,
  printerName = 'Xprinter XP-246B'
): Promise<{ printer: string }> {
  const res = await fetch('/api/xprinter/print', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ printerName, tspl }),
  })
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; printer?: string }
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Direct printer request failed (HTTP ${res.status})`)
  }
  return { printer: data.printer || printerName }
}

export function formatXprinterError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err || 'Unknown printer error')
  const lower = message.toLowerCase()

  if (lower.includes('no device selected') || lower.includes('cancelled')) {
    return 'No printer selected.'
  }
  if (lower.includes('access denied') || lower.includes('claim') || lower.includes('unable to claim')) {
    return 'Windows printer driver is currently holding the USB port. Click "Driver / System Print" to print directly through your installed Xprinter XP-246B Windows driver (or switch the XP-246B driver to WinUSB with Zadig for direct silent USB printing).'
  }
  return message
}
