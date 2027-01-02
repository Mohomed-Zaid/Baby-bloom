import { useEffect, useMemo, useState } from 'react'
import {
  Barcode,
  CheckCircle2,
  FileDown,
  Printer,
  Settings2,
  TestTube2,
  Unplug,
  Usb,
  X,
  AlertTriangle,
} from 'lucide-react'
import { generateBarcodeSvg } from '../../lib/barcodeGenerator'
import {
  DEFAULT_BARCODE_SVG_FONT_SIZE,
  DEFAULT_BARCODE_SVG_HEIGHT,
  DEFAULT_BARCODE_SVG_MARGIN,
  openBarcodeLabelsPdf,
  printBarcodeLabelsIframe,
} from '../../lib/barcodeLabelPrint'
import {
  buildXprinterTspl,
  checkWindowsXprinterBridge,
  findAuthorizedXprinter,
  formatUsbDeviceLabel,
  formatXprinterError,
  isWebUsbSupported,
  loadXprinterSettings,
  requestXprinterDevice,
  saveXprinterSettings,
  sendTsplToWindowsBridge,
  sendTsplToXprinter,
  XPRINTER_XP246B_MAX_MEDIA_WIDTH_MM,
  XPRINTER_XP246B_PRESETS,
  type UsbDeviceLike,
  type WindowsBridgeStatus,
  type XprinterSettings,
} from '../../lib/xprinterTspl'
import type { CurrentStockRow } from '../../types/inventory'

interface BarcodePrintModalProps {
  row: CurrentStockRow | null
  onClose: () => void
  onNotify: (message: string, type?: 'success' | 'info' | 'error') => void
}

export function BarcodePrintModal({ row, onClose, onNotify }: BarcodePrintModalProps) {
  if (!row) return null
  return (
    <BarcodePrintModalInner
      key={`${row.stock_location_id}:${row.product_variant_id}:${row.barcode ?? ''}`}
      row={row}
      onClose={onClose}
      onNotify={onNotify}
    />
  )
}

function BarcodePrintModalInner({
  row,
  onClose,
  onNotify,
}: {
  row: CurrentStockRow
  onClose: () => void
  onNotify: (message: string, type?: 'success' | 'info' | 'error') => void
}) {
  const [settings, setSettings] = useState<XprinterSettings>(() => loadXprinterSettings())
  const [barcodeValue, setBarcodeValue] = useState(() =>
    (row.barcode || row.sku || row.product_code || '').trim()
  )
  const [copies, setCopies] = useState(1)
  const [usbDevice, setUsbDevice] = useState<UsbDeviceLike | null>(null)
  const [winBridge, setWinBridge] = useState<WindowsBridgeStatus | null>(null)
  const [isConnecting, setIsConnecting] = useState(false)
  const [isPrintingUsb, setIsPrintingUsb] = useState(false)
  const [printerError, setPrinterError] = useState<string | null>(null)

  const webUsbAvailable = isWebUsbSupported()

  // Detect local Windows raw-TSPL spooler bridge (works with official Seagull XP-246B driver)
  // AND any previously paired WebUSB device.
  useEffect(() => {
    let active = true
    void checkWindowsXprinterBridge().then((status) => {
      if (active) setWinBridge(status)
    })
    if (webUsbAvailable) {
      void findAuthorizedXprinter().then((device) => {
        if (active && device) {
          setUsbDevice(device)
        }
      })
    }
    return () => {
      active = false
    }
  }, [webUsbAvailable])

  const updateSettings = (patch: Partial<XprinterSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch }
      saveXprinterSettings(next)
      return next
    })
  }

  const activePresetId = useMemo(() => {
    const match = XPRINTER_XP246B_PRESETS.find(
      (p) =>
        p.widthMm === settings.widthMm &&
        p.heightMm === settings.heightMm &&
        p.gapMm === settings.gapMm
    )
    return match?.id ?? 'custom'
  }, [settings.widthMm, settings.heightMm, settings.gapMm])

  const previewSvg = useMemo(() => {
    if (!barcodeValue.trim()) return ''
    try {
      return generateBarcodeSvg(barcodeValue.trim(), {
        height: 34,
        fontSize: 13,
        showText: settings.showHumanReadable,
        margin: DEFAULT_BARCODE_SVG_MARGIN,
      })
    } catch {
      return ''
    }
  }, [barcodeValue, settings.showHumanReadable])

  const labelTitle = row.variant_name && row.variant_name !== 'Default' && row.variant_name !== 'Standard'
    ? `${row.product_name} (${row.variant_name})`
    : row.product_name
  const labelSku = row.sku || row.product_code || barcodeValue
  const labelPrice = Number(row.retail_price || 0)
  const onHandQty = Math.max(1, Math.floor(Number(row.quantity_on_hand || 0)))
  const safeCopies = Math.max(1, Math.min(500, Number(copies) || 1))

  const handleConnectPrinter = async () => {
    setPrinterError(null)
    setIsConnecting(true)
    try {
      const device = await requestXprinterDevice()
      setUsbDevice(device)
      onNotify(`Connected to ${formatUsbDeviceLabel(device)}`, 'success')
    } catch (err) {
      const msg = formatXprinterError(err)
      if (msg !== 'No printer selected.') {
        setPrinterError(msg)
        onNotify(msg, 'error')
      }
    } finally {
      setIsConnecting(false)
    }
  }

  const handleDisconnectPrinter = async () => {
    try {
      if (usbDevice?.opened) {
        await usbDevice.close()
      }
    } catch (err) {
      console.warn('Error closing USB printer:', err)
    } finally {
      setUsbDevice(null)
      setPrinterError(null)
    }
  }

  const handleUsbPrint = async (isTestLabel = false) => {
    const cleanBarcode = barcodeValue.trim()
    if (!cleanBarcode && !isTestLabel) {
      onNotify('Please enter a valid barcode value before printing.', 'error')
      return
    }

    setPrinterError(null)
    setIsPrintingUsb(true)
    try {
      const tspl = buildXprinterTspl(
        [
          isTestLabel
            ? {
                title: 'Baby Bloom XP-246B',
                barcode: '88510001',
                sku: `${settings.widthMm}x${settings.heightMm}mm`,
                price: 0,
                copies: 1,
              }
            : {
                title: labelTitle,
                barcode: cleanBarcode,
                sku: labelSku,
                price: labelPrice,
                copies: safeCopies,
              },
        ],
        settings
      )

      // Prefer local Windows raw TSPL spooler bridge (no dialog, no Zadig, exact 40x25mm alignment)
      if (winBridge?.available) {
        await sendTsplToWindowsBridge(tspl, winBridge.name)
        onNotify(
          isTestLabel
            ? `Test label (${settings.widthMm}×${settings.heightMm}mm) printed on ${winBridge.name ?? 'Xprinter XP-246B'}!`
            : `Printed ${safeCopies} label${safeCopies > 1 ? 's' : ''} (${settings.widthMm}×${settings.heightMm}mm) on ${winBridge.name ?? 'Xprinter XP-246B'}!`,
          'success'
        )
        return
      }

      let device = usbDevice
      if (!device) {
        device = await requestXprinterDevice()
        setUsbDevice(device)
      }

      await sendTsplToXprinter(device, tspl)
      onNotify(
        isTestLabel
          ? 'Test label sent to Xprinter XP-246B!'
          : `Sent ${safeCopies} barcode label${safeCopies > 1 ? 's' : ''} to Xprinter XP-246B!`,
        'success'
      )
    } catch (err) {
      const msg = formatXprinterError(err)
      if (msg !== 'No printer selected.') {
        setPrinterError(msg)
        onNotify(msg, 'error')
      }
    } finally {
      setIsPrintingUsb(false)
    }
  }

  const handleDriverPrint = () => {
    const cleanBarcode = barcodeValue.trim()
    if (!cleanBarcode) {
      onNotify('Please enter a valid barcode value before printing.', 'error')
      return
    }
    const labels = Array.from({ length: safeCopies }, () => ({
      title: labelTitle,
      barcode: cleanBarcode,
      sku: labelSku,
      price: labelPrice,
    }))
    printBarcodeLabelsIframe(labels, {
      template: {
        paper_width_mm: settings.widthMm,
        paper_height_mm: settings.heightMm,
        columns: 1,
      },
      storeHeader: settings.storeHeader,
      footerTagline: 'AUTHENTIC',
      currencySymbol: settings.currencySymbol,
      borderStyle: 'none',
      showCompany: settings.showStore,
      showBarcode: true,
      showPrice: settings.showPrice,
      showHumanReadable: settings.showHumanReadable,
      barcodeHeight: DEFAULT_BARCODE_SVG_HEIGHT,
      barcodeFontSize: DEFAULT_BARCODE_SVG_FONT_SIZE,
    })
    onNotify(`Opened system print dialog for ${safeCopies} label${safeCopies > 1 ? 's' : ''} (${settings.widthMm}×${settings.heightMm}mm).`, 'info')
  }

  const handleOpenCleanPdf = () => {
    const cleanBarcode = barcodeValue.trim()
    if (!cleanBarcode) {
      onNotify('Please enter a valid barcode value before generating PDF.', 'error')
      return
    }
    const labels = Array.from({ length: safeCopies }, () => ({
      title: labelTitle,
      barcode: cleanBarcode,
      sku: labelSku,
      price: labelPrice,
    }))
    openBarcodeLabelsPdf(labels, {
      template: {
        paper_width_mm: settings.widthMm,
        paper_height_mm: settings.heightMm,
        columns: 1,
      },
      storeHeader: settings.storeHeader,
      footerTagline: 'AUTHENTIC',
      currencySymbol: settings.currencySymbol,
      borderStyle: 'none',
      showCompany: settings.showStore,
      showBarcode: true,
      showPrice: settings.showPrice,
      showHumanReadable: settings.showHumanReadable,
    })
    onNotify(`Opened clean ${settings.widthMm}×${settings.heightMm}mm label PDF (zero headers/footers).`, 'success')
  }

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-2 sm:p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[94dvh] flex flex-col rounded-2xl border border-[#164e48] bg-[#061e1c] text-[#e2f1ef] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[#164e48] bg-[#041816] px-3.5 py-3 sm:px-5 sm:py-4 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl border border-[#38d4c5]/30 bg-[#0c2f2c] text-[#38d4c5]">
              <Barcode className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-white flex flex-wrap items-center gap-1.5 sm:gap-2">
                Print Barcode Label
                <span className="rounded-md border border-[#38d4c5]/30 bg-[#0d332e] px-2 py-0.5 text-[10px] font-mono font-semibold text-[#38d4c5]">
                  Xprinter XP-246B
                </span>
              </h2>
              <p className="text-xs text-[#8fa89e] truncate max-w-[220px] sm:max-w-md">
                {labelTitle} · On Hand: {row.quantity_on_hand}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#8fa89e] hover:bg-[#0c2f2c] hover:text-white transition cursor-pointer"
            title="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 space-y-4 sm:space-y-5">
          {/* Xprinter XP-246B Connection Card */}
          <div className="rounded-xl border border-[#164e48] bg-[#041816] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div
                className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                  winBridge?.available || usbDevice
                    ? 'border-emerald-500/40 bg-emerald-950/60 text-emerald-400'
                    : 'border-amber-500/40 bg-amber-950/40 text-amber-300'
                }`}
              >
                <Usb className="h-4 w-4" />
              </div>
              <div>
                <div className="flex items-center gap-2 text-xs font-bold">
                  {winBridge?.available ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                      <span className="text-emerald-300">Ready — Direct Windows TSPL ({winBridge.port || 'USB'})</span>
                    </>
                  ) : usbDevice ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                      <span className="text-emerald-300">Connected (Direct WebUSB / TSPL)</span>
                    </>
                  ) : (
                    <span className="text-amber-300">Xprinter XP-246B Not Connected</span>
                  )}
                </div>
                <p className="text-[11px] text-[#8fa89e] mt-0.5">
                  {winBridge?.available
                    ? `${winBridge.name} · Silent raw ${settings.widthMm}×${settings.heightMm}mm TSPL (no print dialog, exact sticker alignment)`
                    : usbDevice
                      ? formatUsbDeviceLabel(usbDevice)
                      : webUsbAvailable
                        ? 'Click "Connect USB" for instant silent printing, or use "Clean PDF" / "Driver Print".'
                        : 'Use Chrome/Edge for direct USB, or click "Clean PDF" / "Driver Print" below.'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {winBridge?.available ? (
                <button
                  type="button"
                  disabled={isPrintingUsb}
                  onClick={() => void handleUsbPrint(true)}
                  className="flex items-center gap-1.5 rounded-lg border border-[#164e48] bg-[#082321] px-2.5 py-1.5 text-xs font-semibold text-[#38d4c5] hover:bg-[#0d332e] transition cursor-pointer disabled:opacity-50"
                >
                  <TestTube2 className="h-3.5 w-3.5" />
                  Test {settings.widthMm}×{settings.heightMm}
                </button>
              ) : usbDevice ? (
                <>
                  <button
                    type="button"
                    disabled={isPrintingUsb}
                    onClick={() => void handleUsbPrint(true)}
                    className="flex items-center gap-1.5 rounded-lg border border-[#164e48] bg-[#082321] px-2.5 py-1.5 text-xs font-semibold text-[#38d4c5] hover:bg-[#0d332e] transition cursor-pointer disabled:opacity-50"
                  >
                    <TestTube2 className="h-3.5 w-3.5" />
                    Test
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDisconnectPrinter()}
                    className="flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-950/40 px-2.5 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-950/70 transition cursor-pointer"
                  >
                    <Unplug className="h-3.5 w-3.5" />
                    Disconnect
                  </button>
                </>
              ) : (
                webUsbAvailable && (
                  <button
                    type="button"
                    disabled={isConnecting}
                    onClick={() => void handleConnectPrinter()}
                    className="flex items-center gap-1.5 rounded-lg bg-[#0d9488] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0f766e] transition cursor-pointer disabled:opacity-50"
                  >
                    <Usb className="h-3.5 w-3.5" />
                    {isConnecting ? 'Pairing...' : 'Connect USB'}
                  </button>
                )
              )}
            </div>
          </div>

          {printerError && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-200 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
              <span>{printerError}</span>
            </div>
          )}

          {/* Label Preview + Inputs */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Live Preview */}
            <div className="rounded-xl border border-[#164e48] bg-[#041816] p-4 flex flex-col items-center justify-center gap-3">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#8fa89e]">
                Live Preview · {settings.widthMm}mm × {settings.heightMm}mm (203 DPI)
              </div>
              <div
                className="bg-white text-black rounded border border-dashed border-slate-400 flex flex-col justify-between overflow-hidden shadow-inner"
                style={{
                  width: `${Math.min(260, Math.round(settings.widthMm * 4.2))}px`,
                  height: `${Math.max(105, Math.round(settings.heightMm * 4.2))}px`,
                  padding: '8px 10px',
                  fontFamily: 'Arial, Helvetica, sans-serif',
                }}
              >
                {settings.showStore && (
                  <div className="text-center text-[8px] font-semibold uppercase tracking-wider leading-tight">
                    {settings.storeHeader || 'NEW BABY BLOOM'}
                  </div>
                )}
                <div className="text-center text-[9px] font-extrabold leading-tight truncate">
                  {labelTitle}
                </div>
                <div className="flex items-center justify-center my-0.5 min-h-[34px]">
                  {previewSvg ? (
                    <div
                      className="w-full [&_svg]:w-full [&_svg]:h-auto [&_svg]:max-h-[38px]"
                      dangerouslySetInnerHTML={{ __html: previewSvg }}
                    />
                  ) : (
                    <span className="text-[10px] text-slate-400">Enter barcode value</span>
                  )}
                </div>
                {(settings.showSku || settings.showPrice) && (
                  <div className="flex items-center justify-between border-t border-black pt-1 leading-none">
                    <span className="text-[8px] font-semibold font-mono truncate max-w-[42%]">
                      {settings.showSku ? labelSku : ''}
                    </span>
                    {settings.showPrice && (
                      <span className="text-[18px] font-black font-mono tracking-tight leading-none">
                        {settings.currencySymbol}
                        {labelPrice.toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </span>
                    )}
                  </div>
                )}
              </div>
              {settings.widthMm > 48 && (
                <div className="text-[10px] text-amber-300/90 text-center">
                  XP-246B print head max width is 48 mm — TSPL centers automatically.
                </div>
              )}
            </div>

            {/* Settings */}
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-[#8fa89e] mb-1">Barcode Value</label>
                <input
                  type="text"
                  value={barcodeValue}
                  onChange={(e) => setBarcodeValue(e.target.value)}
                  placeholder="Scan or enter barcode"
                  className="w-full rounded-lg border border-[#164e48] bg-[#041816] px-3 py-2 font-mono text-sm text-white focus:border-[#38d4c5] focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-semibold text-[#8fa89e]">Copies</label>
                  <div className="flex items-center gap-1">
                    {[1, 5, 10].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setCopies(n)}
                        className="rounded border border-[#164e48] bg-[#082321] px-1.5 py-0.5 text-[10px] font-semibold text-[#38d4c5] hover:bg-[#0d332e] cursor-pointer"
                      >
                        {n}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setCopies(onHandQty)}
                      className="rounded border border-[#164e48] bg-[#082321] px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300 hover:bg-[#0d332e] cursor-pointer"
                    >
                      = Stock ({onHandQty})
                    </button>
                  </div>
                </div>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={copies}
                  onChange={(e) => setCopies(Math.max(1, Math.min(500, Number(e.target.value) || 1)))}
                  className="w-full rounded-lg border border-[#164e48] bg-[#041816] px-3 py-2 font-mono text-sm font-bold text-white focus:border-[#38d4c5] focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#8fa89e] mb-1">
                  Label Roll Size (XP-246B)
                </label>
                <select
                  value={activePresetId}
                  onChange={(e) => {
                    const preset = XPRINTER_XP246B_PRESETS.find((p) => p.id === e.target.value)
                    if (preset) {
                      updateSettings({
                        widthMm: preset.widthMm,
                        heightMm: preset.heightMm,
                        gapMm: preset.gapMm,
                      })
                    }
                  }}
                  className="w-full rounded-lg border border-[#164e48] bg-[#041816] px-3 py-2 text-xs text-white focus:border-[#38d4c5] focus:outline-none"
                >
                  {XPRINTER_XP246B_PRESETS.map((p) => (
                    <option key={p.id} value={p.id} className="bg-[#061e1c]">
                      {p.label}
                    </option>
                  ))}
                  {activePresetId === 'custom' && (
                    <option value="custom" className="bg-[#061e1c]">
                      Custom ({settings.widthMm} × {settings.heightMm} mm)
                    </option>
                  )}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] font-semibold text-[#8fa89e] mb-1">Width (mm)</label>
                  <input
                    type="number"
                    min={20}
                    max={XPRINTER_XP246B_MAX_MEDIA_WIDTH_MM}
                    value={settings.widthMm}
                    onChange={(e) =>
                      updateSettings({
                        widthMm: Math.max(20, Math.min(XPRINTER_XP246B_MAX_MEDIA_WIDTH_MM, Number(e.target.value) || 50)),
                      })
                    }
                    className="w-full rounded-lg border border-[#164e48] bg-[#041816] px-2.5 py-1.5 font-mono text-white focus:border-[#38d4c5] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-[#8fa89e] mb-1">Height (mm)</label>
                  <input
                    type="number"
                    min={15}
                    max={100}
                    value={settings.heightMm}
                    onChange={(e) =>
                      updateSettings({ heightMm: Math.max(15, Math.min(100, Number(e.target.value) || 25)) })
                    }
                    className="w-full rounded-lg border border-[#164e48] bg-[#041816] px-2.5 py-1.5 font-mono text-white focus:border-[#38d4c5] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-[#8fa89e] mb-1">Gap (mm)</label>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={settings.gapMm}
                    onChange={(e) =>
                      updateSettings({ gapMm: Math.max(0, Math.min(10, Number(e.target.value) || 0)) })
                    }
                    className="w-full rounded-lg border border-[#164e48] bg-[#041816] px-2.5 py-1.5 font-mono text-white focus:border-[#38d4c5] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-semibold text-[#8fa89e] mb-1">
                    X Shift (mm) <span className="font-normal text-[#6d8a81]">(-5 to +5)</span>
                  </label>
                  <input
                    type="number"
                    min={-5}
                    max={5}
                    step={0.5}
                    value={settings.xOffsetMm}
                    onChange={(e) => {
                      const val = Number(e.target.value)
                      updateSettings({
                        xOffsetMm: Number.isFinite(val) ? Math.max(-5, Math.min(5, val)) : 0,
                      })
                    }}
                    className="w-full rounded-lg border border-[#164e48] bg-[#041816] px-2.5 py-1.5 font-mono text-white focus:border-[#38d4c5] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-[#8fa89e] mb-1">
                    Y Shift (mm) <span className="font-normal text-[#6d8a81]">(-5 to +5)</span>
                  </label>
                  <input
                    type="number"
                    min={-5}
                    max={5}
                    step={0.5}
                    value={settings.yOffsetMm}
                    onChange={(e) => {
                      const val = Number(e.target.value)
                      updateSettings({
                        yOffsetMm: Number.isFinite(val) ? Math.max(-5, Math.min(5, val)) : 0,
                      })
                    }}
                    className="w-full rounded-lg border border-[#164e48] bg-[#041816] px-2.5 py-1.5 font-mono text-white focus:border-[#38d4c5] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <div className="flex items-center justify-between text-[10px] font-semibold text-[#8fa89e] mb-1">
                    <span className="flex items-center gap-1">
                      <Settings2 className="h-3 w-3" /> Darkness
                    </span>
                    <span className="font-mono text-[#38d4c5]">{settings.density} / 15</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={15}
                    value={settings.density}
                    onChange={(e) => updateSettings({ density: Number(e.target.value) })}
                    className="w-full accent-[#10b981]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-[#8fa89e] mb-1">
                    Speed (lower = darker)
                  </label>
                  <select
                    value={settings.speed}
                    onChange={(e) => updateSettings({ speed: Number(e.target.value) })}
                    className="w-full rounded-lg border border-[#164e48] bg-[#041816] px-2 py-1 text-[11px] font-mono text-white focus:border-[#38d4c5] focus:outline-none"
                  >
                    <option value={2} className="bg-[#061e1c]">2 — Darkest (Best)</option>
                    <option value={3} className="bg-[#061e1c]">3 — Balanced</option>
                    <option value={4} className="bg-[#061e1c]">4 — Fast</option>
                    <option value={5} className="bg-[#061e1c]">5 — Fastest</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <label className="flex items-center gap-2 cursor-pointer text-[#cbd5e1]">
                  <input
                    type="checkbox"
                    checked={settings.showStore}
                    onChange={(e) => updateSettings({ showStore: e.target.checked })}
                    className="accent-[#10b981]"
                  />
                  Store Header
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-[#cbd5e1]">
                  <input
                    type="checkbox"
                    checked={settings.showPrice}
                    onChange={(e) => updateSettings({ showPrice: e.target.checked })}
                    className="accent-[#10b981]"
                  />
                  Retail Price
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-[#cbd5e1]">
                  <input
                    type="checkbox"
                    checked={settings.showSku}
                    onChange={(e) => updateSettings({ showSku: e.target.checked })}
                    className="accent-[#10b981]"
                  />
                  SKU Text
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-[#cbd5e1]">
                  <input
                    type="checkbox"
                    checked={settings.showHumanReadable}
                    onChange={(e) => updateSettings({ showHumanReadable: e.target.checked })}
                    className="accent-[#10b981]"
                  />
                  Barcode Digits
                </label>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-col-reverse sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5 sm:gap-3 border-t border-[#164e48] bg-[#041816] px-3.5 py-3 sm:px-5 sm:py-3.5 shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto rounded-xl border border-[#164e48] bg-[#061e1c] px-4 py-2.5 sm:py-2 text-xs font-semibold text-[#8fa89e] hover:text-white transition cursor-pointer"
          >
            Close
          </button>

          <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={handleOpenCleanPdf}
              className="flex w-full sm:w-auto items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/50 px-4 py-2.5 sm:py-2 text-xs font-bold text-emerald-300 hover:bg-emerald-900/50 transition cursor-pointer"
            >
              <FileDown className="h-4 w-4" />
              Clean PDF (Label Only)
            </button>

            <button
              type="button"
              onClick={handleDriverPrint}
              className="flex w-full sm:w-auto items-center justify-center gap-2 rounded-xl border border-[#38d4c5]/40 bg-[#0c2f2c] px-4 py-2.5 sm:py-2 text-xs font-bold text-[#38d4c5] hover:bg-[#13423e] transition cursor-pointer"
            >
              <Printer className="h-4 w-4" />
              Driver / System Print
            </button>

            {(winBridge?.available || webUsbAvailable) && (
              <button
                type="button"
                disabled={isPrintingUsb}
                onClick={() => void handleUsbPrint(false)}
                className="flex w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#10b981] to-[#059669] px-5 py-2.5 sm:py-2 text-xs font-bold text-white shadow-lg shadow-emerald-950/50 hover:from-[#059669] hover:to-[#047857] transition cursor-pointer disabled:opacity-50"
              >
                <Printer className="h-4 w-4" />
                {isPrintingUsb
                  ? 'Printing...'
                  : winBridge?.available
                    ? `Print Direct XP-246B (${safeCopies})`
                    : usbDevice
                      ? `Print via USB (${safeCopies})`
                      : 'Connect & Print XP-246B'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
