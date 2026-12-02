import React, { useMemo, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Save,
  RotateCcw,
  CheckCircle2,
  Building2,
  Receipt,
  Barcode,
  Printer,
  ShieldCheck,
  X,
  AlertTriangle,
} from 'lucide-react'
import { PageHeader } from '../components/common/PageHeader'
import {
  getSystemSettings,
  saveSystemSettings,
  resetSystemSettings,
  type SystemSettings,
} from '../services/extrasService'
import { useBranchStore } from '../stores/branchStore'
import { logSystemAction } from '../services/auditService'

type SettingsTab = 'company' | 'pos' | 'inventory' | 'hardware' | 'security'

export const SystemSettingsPage: React.FC = () => {
  const queryClient = useQueryClient()
  const branchId = useBranchStore((s) => s.branchId)

  const [activeTab, setActiveTab] = useState<SettingsTab>('company')
  const [draftEdits, setDraftEdits] = useState<Partial<SystemSettings>>({})
  const [saveBanner, setSaveBanner] = useState<{
    message: string
    type: 'success' | 'error' | 'info'
  } | null>(null)

  const { data: settings, isLoading } = useQuery({
    queryKey: ['system-settings'],
    queryFn: () => getSystemSettings(),
  })

  const formData: SystemSettings | null = useMemo(() => {
    if (!settings) return null
    return { ...settings, ...draftEdits }
  }, [settings, draftEdits])

  const hasUnsavedChanges = Object.keys(draftEdits).length > 0

  const showBanner = (message: string, type: 'success' | 'error' | 'info' = 'success') => {
    setSaveBanner({ message, type })
    window.setTimeout(() => setSaveBanner(null), 5000)
  }

  const saveMutation = useMutation({
    mutationFn: (newSettings: Partial<SystemSettings>) => saveSystemSettings(newSettings),
    onSuccess: (updated) => {
      setDraftEdits({})
      void queryClient.setQueryData(['system-settings'], updated)
      void queryClient.invalidateQueries({ queryKey: ['system-settings'] })
      void logSystemAction({
        branchId: branchId || undefined,
        eventType: 'other',
        severity: 'info',
        targetTable: 'business_settings',
        action: 'system_settings_updated',
        title: `Updated System Settings (${activeTab} tab)`,
        details: {
          company_name: updated.company_name,
          negative_stock_allowed: updated.enable_negative_stock_sale,
          bill_rounding: updated.pos_bill_rounding,
        },
      })
      showBanner('System settings saved to Baby Bloom configuration & Supabase.', 'success')
    },
    onError: (err: unknown) => {
      showBanner(
        err instanceof Error ? err.message : 'Unable to save system settings.',
        'error'
      )
    },
  })

  const resetMutation = useMutation({
    mutationFn: () => resetSystemSettings(),
    onSuccess: (defaults) => {
      setDraftEdits({})
      void queryClient.setQueryData(['system-settings'], defaults)
      void queryClient.invalidateQueries({ queryKey: ['system-settings'] })
      void logSystemAction({
        branchId: branchId || undefined,
        eventType: 'other',
        severity: 'warning',
        targetTable: 'business_settings',
        action: 'system_settings_reset',
        title: 'Restored System Settings to factory defaults',
      })
      showBanner('Settings restored to factory defaults.', 'info')
    },
  })

  if (isLoading || !formData) {
    return (
      <div className="page-stack">
        <PageHeader
          title="System Settings & Store Preferences"
          description="Global company configuration, POS cashier behavior, barcode parameters, and peripheral hardware setup."
          breadcrumbs={[{ label: 'Extras' }, { label: 'System Settings' }]}
        />
        <div className="rounded-xl bg-[#041b18] border border-[#0f3833] p-12 text-center text-teal-200 text-xs">
          Loading system preferences and configuration...
        </div>
      </div>
    )
  }

  const handleChange = <K extends keyof SystemSettings>(key: K, value: SystemSettings[K]) => {
    setDraftEdits((prev) => ({ ...prev, [key]: value }))
  }

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault()
    saveMutation.mutate(formData)
  }

  const tabs: Array<{ key: SettingsTab; label: string; icon: React.ReactNode }> = [
    { key: 'company', label: 'Company & Store Profile', icon: <Building2 size={15} /> },
    { key: 'pos', label: 'POS & Checkout Rules', icon: <Receipt size={15} /> },
    { key: 'inventory', label: 'Inventory & Barcodes', icon: <Barcode size={15} /> },
    { key: 'hardware', label: 'Printers & Receipts', icon: <Printer size={15} /> },
    { key: 'security', label: 'Security & Auditing', icon: <ShieldCheck size={15} /> },
  ]

  return (
    <div className="page-stack">
      <PageHeader
        title="System Settings & Store Preferences"
        description="Company profile synced with Supabase, POS cashier rules, inventory policy, receipt templates, and security parameters."
        breadcrumbs={[{ label: 'Extras' }, { label: 'System Settings' }]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {hasUnsavedChanges && (
              <span className="px-2.5 py-1 rounded-full bg-amber-950/60 border border-amber-500/40 text-amber-300 text-[11px] font-semibold">
                Unsaved Edits
              </span>
            )}
            <button
              type="button"
              className="button secondary text-xs flex items-center gap-1.5"
              disabled={resetMutation.isPending}
              onClick={() => {
                if (window.confirm('Reset all settings to Baby Bloom default values?')) {
                  resetMutation.mutate()
                }
              }}
            >
              <RotateCcw size={14} /> Restore Defaults
            </button>
            <button
              type="button"
              className="button primary text-xs flex items-center gap-1.5"
              disabled={saveMutation.isPending}
              onClick={handleSave}
            >
              <Save size={14} /> {saveMutation.isPending ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        }
      />

      {saveBanner && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
            saveBanner.type === 'error'
              ? 'bg-rose-950/40 border-rose-500/50 text-rose-200'
              : saveBanner.type === 'info'
              ? 'bg-cyan-950/40 border-cyan-500/40 text-cyan-200'
              : 'bg-emerald-950/40 border-emerald-500/50 text-emerald-200'
          }`}
        >
          <span className="flex items-center gap-2 font-medium">
            {saveBanner.type === 'error' ? (
              <AlertTriangle size={15} className="text-rose-400 shrink-0" />
            ) : (
              <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
            )}
            {saveBanner.message}
          </span>
          <button type="button" onClick={() => setSaveBanner(null)} className="cursor-pointer">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Main Settings Container */}
      <section className="rounded-xl bg-[#041b18] border border-[#0f3833] overflow-hidden">
        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 p-3.5 border-b border-[#0f3833] bg-[#021210] overflow-x-auto">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={`px-4 py-2 text-xs font-semibold rounded-xl flex items-center gap-2 transition-all cursor-pointer shrink-0 ${
                activeTab === tab.key
                  ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-sm border border-emerald-400/40'
                  : 'bg-[#061e1c] text-teal-300/75 border border-[#164e48] hover:bg-[#0c312e] hover:text-white'
              }`}
              onClick={() => setActiveTab(tab.key)}
            >
              {tab.icon} {tab.label}
            </button>
          ))}
        </div>

        {/* Tab 1: Company Profile */}
        {activeTab === 'company' && (
          <form onSubmit={handleSave} className="p-6 space-y-5 text-xs max-w-4xl">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="font-semibold text-teal-200 block mb-1">
                  Company Registered Name
                </label>
                <input
                  type="text"
                  className="w-full px-3 py-2 rounded-lg bg-[#021210] border border-[#164e48] text-white text-xs focus:outline-none focus:border-emerald-500"
                  value={formData.company_name}
                  onChange={(e) => handleChange('company_name', e.target.value)}
                />
              </div>

              <div>
                <label className="font-semibold text-teal-200 block mb-1">
                  Store Slogan / Tagline
                </label>
                <input
                  type="text"
                  className="w-full px-3 py-2 rounded-lg bg-[#021210] border border-[#164e48] text-white text-xs focus:outline-none focus:border-emerald-500"
                  value={formData.store_tagline}
                  onChange={(e) => handleChange('store_tagline', e.target.value)}
                />
              </div>

              <div>
                <label className="font-semibold text-teal-200 block mb-1">
                  Business Registration (BRN)
                </label>
                <input
                  type="text"
                  className="w-full px-3 py-2 rounded-lg bg-[#021210] border border-[#164e48] text-white text-xs focus:outline-none focus:border-emerald-500"
                  value={formData.registration_number}
                  onChange={(e) => handleChange('registration_number', e.target.value)}
                />
              </div>

              <div>
                <label className="font-semibold text-teal-200 block mb-1">
                  VAT / SVAT TIN Number
                </label>
                <input
                  type="text"
                  className="w-full px-3 py-2 rounded-lg bg-[#021210] border border-[#164e48] text-white text-xs focus:outline-none focus:border-emerald-500"
                  value={formData.vat_tin_number}
                  onChange={(e) => handleChange('vat_tin_number', e.target.value)}
                />
              </div>

              <div>
                <label className="font-semibold text-teal-200 block mb-1">
                  Currency Symbol &amp; ISO Code
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    aria-label="Currency symbol"
                    className="w-full px-3 py-2 rounded-lg bg-[#021210] border border-[#164e48] text-white text-xs focus:outline-none focus:border-emerald-500"
                    value={formData.currency_symbol}
                    onChange={(e) => handleChange('currency_symbol', e.target.value)}
                  />
                  <input
                    type="text"
                    maxLength={3}
                    aria-label="Currency ISO code"
                    className="w-full px-3 py-2 rounded-lg bg-[#021210] border border-[#164e48] text-white text-xs uppercase font-mono focus:outline-none focus:border-emerald-500"
                    value={formData.currency_code}
                    onChange={(e) => handleChange('currency_code', e.target.value.toUpperCase())}
                  />
                </div>
              </div>

              <div>
                <label className="font-semibold text-teal-200 block mb-1">Timezone</label>
                <select
                  className="w-full px-3 py-2 rounded-lg bg-[#021210] border border-[#164e48] text-white text-xs focus:outline-none focus:border-emerald-500"
                  value={formData.timezone}
                  onChange={(e) => handleChange('timezone', e.target.value)}
                >
                  <option value="Asia/Colombo">Asia/Colombo (Sri Lanka Standard Time UTC+05:30)</option>
                  <option value="UTC">UTC (Universal Coordinated Time)</option>
                </select>
              </div>

              <div>
                <label className="font-semibold text-teal-200 block mb-1">Customer Care Phone</label>
                <input
                  type="text"
                  className="w-full px-3 py-2 rounded-lg bg-[#021210] border border-[#164e48] text-white text-xs focus:outline-none focus:border-emerald-500"
                  value={formData.contact_phone}
                  onChange={(e) => handleChange('contact_phone', e.target.value)}
                />
              </div>

              <div>
                <label className="font-semibold text-teal-200 block mb-1">Inquiry Email</label>
                <input
                  type="email"
                  className="w-full px-3 py-2 rounded-lg bg-[#021210] border border-[#164e48] text-white text-xs focus:outline-none focus:border-emerald-500"
                  value={formData.contact_email}
                  onChange={(e) => handleChange('contact_email', e.target.value)}
                />
              </div>

              <div>
                <label className="font-semibold text-teal-200 block mb-1">Store Address Line</label>
                <input
                  type="text"
                  className="w-full px-3 py-2 rounded-lg bg-[#021210] border border-[#164e48] text-white text-xs focus:outline-none focus:border-emerald-500"
                  value={formData.address_line1}
                  onChange={(e) => handleChange('address_line1', e.target.value)}
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-semibold text-teal-200 block mb-1">City</label>
                  <input
                    type="text"
                    className="w-full px-3 py-2 rounded-lg bg-[#021210] border border-[#164e48] text-white text-xs focus:outline-none focus:border-emerald-500"
                    value={formData.city}
                    onChange={(e) => handleChange('city', e.target.value)}
                  />
                </div>
                <div>
                  <label className="font-semibold text-teal-200 block mb-1">Country</label>
                  <input
                    type="text"
                    className="w-full px-3 py-2 rounded-lg bg-[#021210] border border-[#164e48] text-white text-xs focus:outline-none focus:border-emerald-500"
                    value={formData.country}
                    onChange={(e) => handleChange('country', e.target.value)}
                  />
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-[#0f3833] flex justify-end">
              <button type="submit" disabled={saveMutation.isPending} className="button primary text-xs">
                Save Company Profile
              </button>
            </div>
          </form>
        )}

        {/* Tab 2: POS & Checkout Rules */}
        {activeTab === 'pos' && (
          <form onSubmit={handleSave} className="p-6 space-y-4 text-xs max-w-4xl">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 bg-[#021210] border border-[#0f3833] rounded-xl flex items-center justify-between gap-3">
                <div>
                  <strong className="text-white block font-semibold">Bill Rounding Rule</strong>
                  <span className="text-teal-300/75">
                    Apply cash denomination rounding on invoice totals.
                  </span>
                </div>
                <select
                  className="px-3 py-2 rounded-lg bg-[#041b18] border border-[#164e48] text-white text-xs w-44"
                  value={formData.pos_bill_rounding}
                  onChange={(e) =>
                    handleChange(
                      'pos_bill_rounding',
                      e.target.value as SystemSettings['pos_bill_rounding']
                    )
                  }
                >
                  <option value="nearest_1.00">Nearest Rs. 1.00</option>
                  <option value="nearest_0.50">Nearest Rs. 0.50</option>
                  <option value="none">Exact Cents</option>
                </select>
              </div>

              <div className="p-4 bg-[#021210] border border-[#0f3833] rounded-xl flex items-center justify-between gap-3">
                <div>
                  <strong className="text-white block font-semibold">Default POS Tax Rate (%)</strong>
                  <span className="text-teal-300/75">Applied when item tax rate is unspecified.</span>
                </div>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  className="w-24 px-3 py-2 rounded-lg bg-[#041b18] border border-[#164e48] text-white text-xs text-right font-mono"
                  value={formData.default_tax_rate}
                  onChange={(e) => handleChange('default_tax_rate', Math.max(0, Number(e.target.value)))}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {[
                {
                  key: 'enable_negative_stock_sale' as const,
                  title: 'Negative Stock Selling (Synced to Inventory Policy)',
                  desc: 'Allow billing when system stock reaches 0.',
                },
                {
                  key: 'require_customer_phone_pos' as const,
                  title: 'Prompt for Customer Phone',
                  desc: 'Require mobile number for loyalty & SMS receipts.',
                },
                {
                  key: 'auto_print_receipt_on_settle' as const,
                  title: 'Auto-Print Receipt on Settlement',
                  desc: 'Launch thermal receipt print immediately on sale post.',
                },
                {
                  key: 'print_dual_copy_for_card' as const,
                  title: 'Dual Copy for Card Payments',
                  desc: 'Print merchant & customer copies on card checkout.',
                },
                {
                  key: 'enable_pos_audio_beeps' as const,
                  title: 'POS Scanner Audio Beeps',
                  desc: 'Play confirmation sound on barcode scan matches.',
                },
                {
                  key: 'cash_drawer_auto_kick' as const,
                  title: 'Cash Drawer Kick on Cash Settle',
                  desc: 'Trigger drawer pulse when settling cash invoices.',
                },
              ].map((toggle) => (
                <label
                  key={toggle.key}
                  className="p-4 bg-[#021210] border border-[#0f3833] hover:border-[#164e48] rounded-xl flex items-center justify-between gap-3 cursor-pointer transition"
                >
                  <div>
                    <strong className="text-white block font-semibold">{toggle.title}</strong>
                    <span className="text-teal-300/75">{toggle.desc}</span>
                  </div>
                  <input
                    type="checkbox"
                    className="w-4 h-4 accent-emerald-500 cursor-pointer shrink-0"
                    checked={Boolean(formData[toggle.key])}
                    onChange={(e) => handleChange(toggle.key, e.target.checked)}
                  />
                </label>
              ))}
            </div>

            <div className="pt-4 border-t border-[#0f3833] flex justify-end">
              <button type="submit" disabled={saveMutation.isPending} className="button primary text-xs">
                Save POS Settings
              </button>
            </div>
          </form>
        )}

        {/* Tab 3: Inventory & Barcodes */}
        {activeTab === 'inventory' && (
          <form onSubmit={handleSave} className="p-6 space-y-5 text-xs max-w-4xl">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="font-semibold text-teal-200 block mb-1">
                  Barcode Standard Format
                </label>
                <select
                  className="w-full px-3 py-2 rounded-lg bg-[#021210] border border-[#164e48] text-white text-xs"
                  value={formData.default_barcode_standard}
                  onChange={(e) =>
                    handleChange(
                      'default_barcode_standard',
                      e.target.value as SystemSettings['default_barcode_standard']
                    )
                  }
                >
                  <option value="CODE128">Code 128 (High Density Alphanumeric)</option>
                  <option value="EAN13">EAN-13 (Standard Retail 13-Digit)</option>
                </select>
              </div>

              <div>
                <label className="font-semibold text-teal-200 block mb-1">
                  Internal Barcode Prefix
                </label>
                <input
                  type="text"
                  className="w-full px-3 py-2 rounded-lg bg-[#021210] border border-[#164e48] text-white text-xs font-mono"
                  value={formData.barcode_prefix}
                  onChange={(e) => handleChange('barcode_prefix', e.target.value)}
                />
              </div>

              <div>
                <label className="font-semibold text-teal-200 block mb-1">
                  Default Low Stock Alert Threshold
                </label>
                <input
                  type="number"
                  min={0}
                  className="w-full px-3 py-2 rounded-lg bg-[#021210] border border-[#164e48] text-white text-xs font-mono"
                  value={formData.default_reorder_level_alert}
                  onChange={(e) =>
                    handleChange('default_reorder_level_alert', Math.max(0, Number(e.target.value)))
                  }
                />
              </div>

              <label className="p-3.5 bg-[#021210] border border-[#0f3833] rounded-xl flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <strong className="text-white block font-semibold">Auto-Generate SKU Codes</strong>
                  <span className="text-teal-300/75">
                    Suggest sequential SKUs when adding new product variants.
                  </span>
                </div>
                <input
                  type="checkbox"
                  className="w-4 h-4 accent-emerald-500 cursor-pointer shrink-0"
                  checked={formData.auto_generate_sku}
                  onChange={(e) => handleChange('auto_generate_sku', e.target.checked)}
                />
              </label>

              <label className="md:col-span-2 p-3.5 bg-[#021210] border border-[#0f3833] rounded-xl flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <strong className="text-white block font-semibold">
                    Enforce Batch &amp; Expiry Verification at Checkout
                  </strong>
                  <span className="text-teal-300/75">
                    Alert or prevent cashiers from billing expired baby formula or care batches.
                  </span>
                </div>
                <input
                  type="checkbox"
                  className="w-4 h-4 accent-emerald-500 cursor-pointer shrink-0"
                  checked={formData.enforce_batch_expiry_pos}
                  onChange={(e) => handleChange('enforce_batch_expiry_pos', e.target.checked)}
                />
              </label>
            </div>

            <div className="pt-4 border-t border-[#0f3833] flex justify-end">
              <button type="submit" disabled={saveMutation.isPending} className="button primary text-xs">
                Save Inventory Settings
              </button>
            </div>
          </form>
        )}

        {/* Tab 4: Hardware & Printers (with Live Receipt Preview) */}
        {activeTab === 'hardware' && (
          <form onSubmit={handleSave} className="p-6 text-xs grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 space-y-4">
              <div>
                <label className="font-semibold text-teal-200 block mb-1">
                  Thermal Receipt Printer Format
                </label>
                <select
                  className="w-full px-3 py-2 rounded-lg bg-[#021210] border border-[#164e48] text-white text-xs"
                  value={formData.receipt_printer_type}
                  onChange={(e) =>
                    handleChange(
                      'receipt_printer_type',
                      e.target.value as SystemSettings['receipt_printer_type']
                    )
                  }
                >
                  <option value="thermal_80mm">80mm Wide Thermal Roll (Standard POS)</option>
                  <option value="thermal_58mm">58mm Compact Thermal Roll</option>
                  <option value="laser_a4">Standard A4 / Letter Laser Printer</option>
                </select>
              </div>

              <div>
                <label className="font-semibold text-teal-200 block mb-1">
                  Receipt Header Greeting Note
                </label>
                <textarea
                  className="w-full px-3 py-2 rounded-lg bg-[#021210] border border-[#164e48] text-white text-xs h-20 focus:outline-none focus:border-emerald-500"
                  value={formData.receipt_header_text}
                  onChange={(e) => handleChange('receipt_header_text', e.target.value)}
                />
              </div>

              <div>
                <label className="font-semibold text-teal-200 block mb-1">
                  Receipt Footer &amp; Return Policy
                </label>
                <textarea
                  className="w-full px-3 py-2 rounded-lg bg-[#021210] border border-[#164e48] text-white text-xs h-24 focus:outline-none focus:border-emerald-500"
                  value={formData.receipt_footer_text}
                  onChange={(e) => handleChange('receipt_footer_text', e.target.value)}
                />
              </div>

              <div>
                <label className="font-semibold text-teal-200 block mb-1">
                  Customer Pole Display Welcome Greeting
                </label>
                <input
                  type="text"
                  className="w-full px-3 py-2 rounded-lg bg-[#021210] border border-[#164e48] text-white text-xs focus:outline-none focus:border-emerald-500"
                  value={formData.customer_display_welcome}
                  onChange={(e) => handleChange('customer_display_welcome', e.target.value)}
                />
              </div>

              <div className="pt-3 border-t border-[#0f3833] flex justify-end">
                <button type="submit" disabled={saveMutation.isPending} className="button primary text-xs">
                  Save Hardware Preferences
                </button>
              </div>
            </div>

            {/* Live Thermal Paper Preview */}
            <div className="lg:col-span-5 flex flex-col items-center justify-start">
              <span className="text-[11px] font-bold uppercase tracking-wider text-teal-300/80 mb-2">
                Live Receipt Preview ({formData.receipt_printer_type.replace('_', ' ')})
              </span>
              <div
                className="bg-white text-slate-900 rounded-lg p-4 shadow-xl font-mono text-[10px] leading-snug space-y-2 border-4 border-[#0f3833]"
                style={{
                  width:
                    formData.receipt_printer_type === 'thermal_58mm'
                      ? '220px'
                      : formData.receipt_printer_type === 'thermal_80mm'
                      ? '290px'
                      : '320px',
                }}
              >
                <div className="text-center border-b border-dashed border-slate-400 pb-2">
                  <div className="font-extrabold text-xs uppercase">{formData.company_name}</div>
                  <div className="text-[9px] text-slate-600">{formData.address_line1}, {formData.city}</div>
                  <div className="text-[9px] text-slate-600">Tel: {formData.contact_phone}</div>
                  {formData.vat_tin_number && (
                    <div className="text-[9px] text-slate-600">TIN: {formData.vat_tin_number}</div>
                  )}
                  <div className="whitespace-pre-line font-semibold mt-1">
                    {formData.receipt_header_text}
                  </div>
                </div>
                <div className="space-y-1 py-1 border-b border-dashed border-slate-400">
                  <div className="flex justify-between">
                    <span>Organic Romper 3pk</span>
                    <span>{formData.currency_symbol} 3,850.00</span>
                  </div>
                  <div className="flex justify-between font-bold text-[11px] pt-1 border-t border-slate-300">
                    <span>TOTAL</span>
                    <span>{formData.currency_symbol} 3,850.00</span>
                  </div>
                </div>
                <div className="text-center text-[9px] text-slate-700 whitespace-pre-line">
                  {formData.receipt_footer_text}
                </div>
              </div>
            </div>
          </form>
        )}

        {/* Tab 5: Security & Auditing */}
        {activeTab === 'security' && (
          <form onSubmit={handleSave} className="p-6 space-y-5 text-xs max-w-4xl">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="font-semibold text-teal-200 block mb-1">
                  Cashier Idle Timeout (Minutes)
                </label>
                <input
                  type="number"
                  min={1}
                  className="w-full px-3 py-2 rounded-lg bg-[#021210] border border-[#164e48] text-white text-xs font-mono"
                  value={formData.session_idle_timeout_mins}
                  onChange={(e) =>
                    handleChange('session_idle_timeout_mins', Math.max(1, Number(e.target.value)))
                  }
                />
                <span className="text-[11px] text-teal-300/70 mt-1 block">
                  Locks screen automatically after inactivity
                </span>
              </div>

              <div>
                <label className="font-semibold text-teal-200 block mb-1">
                  Maximum Failed PIN / Login Attempts
                </label>
                <input
                  type="number"
                  min={1}
                  className="w-full px-3 py-2 rounded-lg bg-[#021210] border border-[#164e48] text-white text-xs font-mono"
                  value={formData.max_failed_login_attempts}
                  onChange={(e) =>
                    handleChange('max_failed_login_attempts', Math.max(1, Number(e.target.value)))
                  }
                />
                <span className="text-[11px] text-teal-300/70 mt-1 block">
                  Temporarily locks terminal account on brute-force attempts
                </span>
              </div>

              <div>
                <label className="font-semibold text-teal-200 block mb-1">
                  Audit Log Retention Period (Days)
                </label>
                <input
                  type="number"
                  min={30}
                  className="w-full px-3 py-2 rounded-lg bg-[#021210] border border-[#164e48] text-white text-xs font-mono"
                  value={formData.audit_trail_retention_days}
                  onChange={(e) =>
                    handleChange('audit_trail_retention_days', Math.max(30, Number(e.target.value)))
                  }
                />
                <span className="text-[11px] text-teal-300/70 mt-1 block">
                  Minimum days to preserve security &amp; ledger logs
                </span>
              </div>

              <div>
                <label className="font-semibold text-teal-200 block mb-1">
                  Staff Password Expiry (Days)
                </label>
                <input
                  type="number"
                  min={0}
                  className="w-full px-3 py-2 rounded-lg bg-[#021210] border border-[#164e48] text-white text-xs font-mono"
                  value={formData.enforce_password_expiry_days}
                  onChange={(e) =>
                    handleChange('enforce_password_expiry_days', Math.max(0, Number(e.target.value)))
                  }
                />
                <span className="text-[11px] text-teal-300/70 mt-1 block">
                  Prompt staff to rotate passwords periodically (0 = never)
                </span>
              </div>
            </div>

            <div className="pt-4 border-t border-[#0f3833] flex justify-end">
              <button type="submit" disabled={saveMutation.isPending} className="button primary text-xs">
                Save Security Configuration
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  )
}
