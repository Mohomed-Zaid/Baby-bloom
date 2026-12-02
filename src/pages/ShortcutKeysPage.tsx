import React, { useState, useEffect, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  Keyboard,
  Plus,
  Trash2,
  Edit2,
  CheckCircle2,
  Command,
  Zap,
  Tag,
  Search,
  RotateCcw,
  AlertTriangle,
  ReceiptText,
  FlaskConical,
} from 'lucide-react'
import { PageHeader } from '../components/common/PageHeader'
import {
  POS_SYSTEM_COMMANDS,
  fetchPosShortcuts,
  formatKeyboardEventToCombo,
  normalizeKeyCombo,
  restoreDefaultPosShortcuts,
  savePosShortcut,
  deletePosShortcut,
  lookupPriceCheck,
  type PosShortcutKey,
  type PriceCheckResult,
} from '../services/extrasService'
import { listLookup } from '../services/masterData'
import { useBranchStore } from '../stores/branchStore'

const QUICK_KEY_PRESETS = [
  'F2',
  'F3',
  'F4',
  'F6',
  'F7',
  'F8',
  'F9',
  'F10',
  'F11',
  'F12',
  'ALT+1',
  'ALT+2',
  'CTRL+K',
]

export const ShortcutKeysPage: React.FC = () => {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const branchId = useBranchStore((state) => state.branchId)

  const [modalOpen, setModalOpen] = useState(false)
  const [editingShortcut, setEditingShortcut] = useState<PosShortcutKey | null>(null)
  const [searchFilter, setSearchFilter] = useState('')
  const [typeFilter, setTypeFilter] = useState<'all' | 'command' | 'product'>('all')
  const [isTestingKeys, setIsTestingKeys] = useState(false)
  const [lastTestedCombo, setLastTestedCombo] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  // Modal Form State
  const [keyCombo, setKeyCombo] = useState('F2')
  const [targetType, setTargetType] = useState<'product' | 'command'>('command')
  const [commandId, setCommandId] = useState<string>(
    POS_SYSTEM_COMMANDS[0]?.id || 'CMD_PRODUCT_SEARCH'
  )
  const [description, setDescription] = useState('')
  const [selectedBranch, setSelectedBranch] = useState<string>('')
  const [isCapturingKey, setIsCapturingKey] = useState(false)

  // Product search in modal
  const [productQuery, setProductQuery] = useState('')
  const [selectedProduct, setSelectedProduct] = useState<PriceCheckResult | null>(null)

  const { data: shortcuts = [], isLoading } = useQuery({
    queryKey: ['pos-shortcuts', branchId],
    queryFn: () => fetchPosShortcuts(branchId || undefined),
  })

  const { data: branchList = [] } = useQuery({
    queryKey: ['lookup', 'branches'],
    queryFn: async () => (await listLookup('branches', 'name')) || [],
  })

  const { data: productSearchResults = [] } = useQuery({
    queryKey: ['shortcut-prod-search', productQuery],
    queryFn: () => lookupPriceCheck(productQuery, branchId || undefined),
    enabled: productQuery.trim().length > 1,
  })

  const saveMutation = useMutation({
    mutationFn: (payload: PosShortcutKey) => savePosShortcut(payload),
    onSuccess: () => {
      setFormError(null)
      setModalOpen(false)
      setEditingShortcut(null)
      void queryClient.invalidateQueries({ queryKey: ['pos-shortcuts'] })
    },
    onError: (err: unknown) => {
      setFormError(err instanceof Error ? err.message : 'Unable to save shortcut key')
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deletePosShortcut(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['pos-shortcuts'] })
    },
  })

  const restoreMutation = useMutation({
    mutationFn: () => restoreDefaultPosShortcuts(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['pos-shortcuts'] })
    },
  })

  // Hotkey capture inside modal
  useEffect(() => {
    if (!isCapturingKey) return
    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      const combo = formatKeyboardEventToCombo(e)
      if (!combo) return
      setKeyCombo(combo)
      setIsCapturingKey(false)
      setFormError(null)
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [isCapturingKey])

  // Interactive key tester mode
  useEffect(() => {
    if (!isTestingKeys || modalOpen) return
    const handleTestKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsTestingKeys(false)
        setLastTestedCombo(null)
        return
      }
      const combo = formatKeyboardEventToCombo(e)
      if (!combo) return
      e.preventDefault()
      e.stopPropagation()
      setLastTestedCombo(combo)
    }
    window.addEventListener('keydown', handleTestKeyDown, true)
    return () => window.removeEventListener('keydown', handleTestKeyDown, true)
  }, [isTestingKeys, modalOpen])

  const filteredShortcuts = useMemo(() => {
    const q = searchFilter.trim().toLowerCase()
    return shortcuts.filter((sc) => {
      if (typeFilter !== 'all' && sc.target_type !== typeFilter) return false
      if (!q) return true
      const cmdLabel =
        POS_SYSTEM_COMMANDS.find((c) => c.id === sc.function_or_product_id)?.label || ''
      const hay = [
        sc.key_combination,
        sc.description || '',
        sc.label || '',
        sc.function_or_product_id,
        cmdLabel,
      ]
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
  }, [shortcuts, searchFilter, typeFilter])

  const conflictPairCount = useMemo(() => {
    const seen = new Set<string>()
    let dupes = 0
    for (const sc of shortcuts) {
      const k = `${sc.branch_id || 'global'}::${normalizeKeyCombo(sc.key_combination)}`
      if (seen.has(k)) dupes++
      seen.add(k)
    }
    return dupes
  }, [shortcuts])

  const testedMatchedShortcut = useMemo(() => {
    if (!lastTestedCombo) return null
    const branchMatch = shortcuts.find(
      (s) =>
        s.branch_id &&
        s.branch_id === branchId &&
        normalizeKeyCombo(s.key_combination) === lastTestedCombo
    )
    if (branchMatch) return branchMatch
    return (
      shortcuts.find((s) => normalizeKeyCombo(s.key_combination) === lastTestedCombo) || null
    )
  }, [lastTestedCombo, shortcuts, branchId])

  const modalConflictShortcut = useMemo(() => {
    const normalized = normalizeKeyCombo(keyCombo)
    if (!normalized) return null
    const targetBranch = selectedBranch || null
    return (
      shortcuts.find(
        (s) =>
          s.id !== editingShortcut?.id &&
          normalizeKeyCombo(s.key_combination) === normalized &&
          (s.branch_id || null) === targetBranch
      ) || null
    )
  }, [shortcuts, keyCombo, selectedBranch, editingShortcut])

  const openNewModal = () => {
    const firstCmd = POS_SYSTEM_COMMANDS[0]
    setEditingShortcut(null)
    setKeyCombo(firstCmd?.defaultKey || 'F2')
    setTargetType('command')
    setCommandId(firstCmd?.id || 'CMD_PRODUCT_SEARCH')
    setDescription(firstCmd?.label || '')
    setSelectedBranch('')
    setSelectedProduct(null)
    setProductQuery('')
    setIsCapturingKey(false)
    setFormError(null)
    setModalOpen(true)
  }

  const openEditModal = (item: PosShortcutKey) => {
    setEditingShortcut(item)
    setKeyCombo(normalizeKeyCombo(item.key_combination))
    setTargetType(item.target_type)
    setSelectedBranch(item.branch_id || '')
    setDescription(item.description || item.label || '')
    setFormError(null)
    if (item.target_type === 'command') {
      setCommandId(item.function_or_product_id)
      setSelectedProduct(null)
    } else {
      setCommandId(POS_SYSTEM_COMMANDS[0]?.id || 'CMD_PRODUCT_SEARCH')
      setSelectedProduct(null)
      setProductQuery('')
    }
    setIsCapturingKey(false)
    setModalOpen(true)
  }

  const handleSave = () => {
    const normalized = normalizeKeyCombo(keyCombo)
    if (!normalized) {
      setFormError('Please capture or enter a valid hotkey combination.')
      return
    }

    const function_or_product_id =
      targetType === 'command'
        ? commandId
        : selectedProduct
        ? selectedProduct.variant_id
        : editingShortcut?.target_type === 'product'
        ? editingShortcut.function_or_product_id
        : ''

    if (!function_or_product_id) {
      setFormError('Please search and select an express product variant.')
      return
    }

    if (modalConflictShortcut) {
      setFormError(
        `Conflict: "${normalized}" is already bound to "${modalConflictShortcut.description || modalConflictShortcut.function_or_product_id}" for this scope.`
      )
      return
    }

    const cmdMeta = POS_SYSTEM_COMMANDS.find((c) => c.id === commandId)
    const desc =
      description.trim() ||
      (targetType === 'command'
        ? cmdMeta?.label || commandId
        : selectedProduct
        ? `${selectedProduct.product_name} (${selectedProduct.sku})`
        : '')

    setFormError(null)
    saveMutation.mutate({
      id: editingShortcut?.id,
      branch_id: selectedBranch || null,
      function_or_product_id,
      key_combination: normalized,
      target_type: targetType,
      description: desc,
    })
  }

  const commandCount = shortcuts.filter((s) => s.target_type === 'command').length
  const productCount = shortcuts.filter((s) => s.target_type === 'product').length

  return (
    <div className="page-stack">
      <PageHeader
        title="POS Shortcut Keys Manager"
        description="Configure custom function keys and express product hotkeys synced live with the Baby Bloom POS Terminal."
        breadcrumbs={[{ label: 'Extras' }, { label: 'Shortcut Keys' }]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('/sales/pos')}
              className="button secondary inline-flex items-center gap-1.5"
            >
              <ReceiptText size={14} /> Open POS Terminal
            </button>
            <button
              type="button"
              onClick={() => restoreMutation.mutate()}
              disabled={restoreMutation.isPending}
              className="button secondary inline-flex items-center gap-1.5"
            >
              <RotateCcw size={14} />
              {restoreMutation.isPending ? 'Restoring...' : 'Restore Defaults'}
            </button>
            <button type="button" className="button primary" onClick={openNewModal}>
              <Plus size={15} /> Add Shortcut Key
            </button>
          </div>
        }
      />

      {/* OVERVIEW STATS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl bg-[#041b18] border border-[#0f3833] p-3.5">
          <span className="text-xs text-teal-300/80">Total Shortcuts</span>
          <div className="mt-1 text-xl font-bold text-white">{shortcuts.length}</div>
        </div>
        <div className="rounded-xl bg-[#041b18] border border-[#0f3833] p-3.5">
          <span className="text-xs text-teal-300/80">POS Commands</span>
          <div className="mt-1 text-xl font-bold text-cyan-300">{commandCount}</div>
        </div>
        <div className="rounded-xl bg-[#041b18] border border-[#0f3833] p-3.5">
          <span className="text-xs text-teal-300/80">Express Product Keys</span>
          <div className="mt-1 text-xl font-bold text-emerald-300">{productCount}</div>
        </div>
        <div className="rounded-xl bg-[#041b18] border border-[#0f3833] p-3.5">
          <span className="text-xs text-teal-300/80">Key Conflicts</span>
          <div
            className={`mt-1 text-xl font-bold ${
              conflictPairCount > 0 ? 'text-amber-400' : 'text-emerald-400'
            }`}
          >
            {conflictPairCount}
          </div>
        </div>
      </div>

      {/* FILTER & LIVE KEY TESTER TOOLBAR */}
      <section className="content-panel p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-teal-400"
              />
              <input
                type="text"
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#021210] border border-[#164e48] text-xs text-white focus:outline-none focus:border-emerald-500"
                placeholder="Search key combo, command, or product..."
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
              />
            </div>

            <div className="inline-flex p-0.5 rounded-lg bg-[#021210] border border-[#0f3833]">
              {(['all', 'command', 'product'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setTypeFilter(tab)}
                  className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer transition ${
                    typeFilter === tab
                      ? 'bg-emerald-600 text-white'
                      : 'text-teal-300/80 hover:text-white'
                  }`}
                >
                  {tab === 'all' ? 'All' : tab === 'command' ? 'Commands' : 'Express Products'}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setIsTestingKeys((v) => !v)
              setLastTestedCombo(null)
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition ${
              isTestingKeys
                ? 'bg-cyan-950/60 border-cyan-400 text-cyan-200'
                : 'bg-[#082622] border-[#164e48] text-teal-200 hover:text-white'
            }`}
          >
            <FlaskConical size={14} />
            {isTestingKeys ? 'Stop Testing (Esc)' : 'Test Hotkey Mapping'}
          </button>
        </div>

        {isTestingKeys && (
          <div className="rounded-lg bg-cyan-950/35 border border-cyan-500/40 px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-cyan-100">
              <Zap size={14} className="text-cyan-300 animate-pulse" />
              {lastTestedCombo ? (
                <span>
                  Pressed <kbd className="shortcut-key-badge mx-1">{lastTestedCombo}</kbd> &rarr;{' '}
                  {testedMatchedShortcut ? (
                    <strong className="text-emerald-300">
                      {testedMatchedShortcut.target_type === 'command' ? 'Command' : 'Express Product'}:{' '}
                      {testedMatchedShortcut.description ||
                        testedMatchedShortcut.label ||
                        testedMatchedShortcut.function_or_product_id}
                    </strong>
                  ) : (
                    <span className="text-amber-300">
                      Not mapped yet (click &quot;Add Shortcut Key&quot; to bind this hotkey)
                    </span>
                  )}
                </span>
              ) : (
                <span>Press any function or key combination on your keyboard to test its POS action...</span>
              )}
            </div>
            <span className="text-[11px] text-cyan-300/75">Press Esc to exit test mode</span>
          </div>
        )}
      </section>

      {/* SHORTCUTS TABLE */}
      <section className="content-panel shortcut-panel">
        <div className="panel-heading-bar">
          <div>
            <span className="eyebrow">Key Mappings</span>
            <h2 className="panel-title">Active POS Function &amp; Express Keys</h2>
          </div>
          <span className="badge-count">{filteredShortcuts.length} Shown</span>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th style={{ width: '170px' }}>Key Combination</th>
                <th style={{ width: '170px' }}>Type</th>
                <th>Target Action / Express Item</th>
                <th>Target Code</th>
                <th>Scope</th>
                <th className="align-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="panel-state">
                    Loading shortcut mappings...
                  </td>
                </tr>
              ) : filteredShortcuts.length === 0 ? (
                <tr>
                  <td colSpan={6} className="panel-state">
                    No matching shortcut keys found. Click <b>Add Shortcut Key</b> or{' '}
                    <b>Restore Defaults</b>.
                  </td>
                </tr>
              ) : (
                filteredShortcuts.map((sc) => {
                  const isCommand = sc.target_type === 'command'
                  const cmdInfo = POS_SYSTEM_COMMANDS.find(
                    (c) => c.id === sc.function_or_product_id
                  )
                  const isTestedHit =
                    testedMatchedShortcut &&
                    ((testedMatchedShortcut.id && testedMatchedShortcut.id === sc.id) ||
                      normalizeKeyCombo(testedMatchedShortcut.key_combination) ===
                        normalizeKeyCombo(sc.key_combination))

                  return (
                    <tr
                      key={sc.id || `${sc.branch_id || 'global'}-${sc.key_combination}`}
                      className={isTestedHit ? 'bg-cyan-950/35' : undefined}
                    >
                      <td>
                        <kbd className="shortcut-key-badge">
                          <Keyboard size={13} className="key-icon" />
                          {normalizeKeyCombo(sc.key_combination)}
                        </kbd>
                      </td>
                      <td>
                        <span
                          className={`status-pill ${
                            isCommand ? 'status-command' : 'status-product'
                          }`}
                        >
                          {isCommand ? 'Command / Workflow' : 'Express Product'}
                        </span>
                      </td>
                      <td>
                        <strong>{sc.description || sc.label || cmdInfo?.label || sc.function_or_product_id}</strong>
                      </td>
                      <td>
                        <code className="text-[11px] text-teal-300/80">
                          {sc.function_or_product_id}
                        </code>
                      </td>
                      <td>
                        <span className="text-muted">
                          {sc.branch_id
                            ? branchList.find((b) => b.value === sc.branch_id)?.label ||
                              'Branch Specific'
                            : 'All Branches (Global)'}
                        </span>
                      </td>
                      <td className="align-right">
                        <div className="table-actions-inline">
                          <button
                            type="button"
                            className="table-action"
                            onClick={() => openEditModal(sc)}
                            title="Edit shortcut"
                          >
                            <Edit2 size={14} />
                          </button>
                          {sc.id && (
                            <button
                              type="button"
                              className="table-action text-danger"
                              onClick={() => deleteMutation.mutate(sc.id!)}
                              title="Delete shortcut"
                            >
                              <Trash2 size={14} />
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
      </section>

      {/* MODAL: SHORTCUT CONFIGURATION & KEY CAPTURE */}
      {modalOpen && (
        <div className="modal-overlay">
          <div className="modal-box shortcut-modal-box">
            <div className="modal-header">
              <h3>{editingShortcut ? 'Edit POS Shortcut' : 'Create POS Shortcut Key'}</h3>
              <button
                type="button"
                className="modal-close"
                onClick={() => setModalOpen(false)}
              >
                &times;
              </button>
            </div>

            <div className="shortcut-modal-body">
              {formError && (
                <div className="mb-3 rounded-lg bg-rose-950/50 border border-rose-500/50 px-3 py-2 text-xs text-rose-200 flex items-center gap-2">
                  <AlertTriangle size={14} className="text-rose-400 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* KEY COMBINATION CAPTURE BOX */}
              <div className="key-capture-card">
                <div className="key-capture-display">
                  <span className="text-muted">Mapped Hotkey</span>
                  <div className="key-combo-current">
                    <kbd className="giant-key-badge">{keyCombo || 'None'}</kbd>
                  </div>
                </div>

                <button
                  type="button"
                  className={`button ${isCapturingKey ? 'danger' : 'secondary'}`}
                  onClick={() => setIsCapturingKey(!isCapturingKey)}
                >
                  <Command size={14} />
                  {isCapturingKey ? 'Press any key now...' : 'Capture Hotkey'}
                </button>
              </div>

              {/* QUICK PRESET KEY CHIPS */}
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {QUICK_KEY_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setKeyCombo(preset)
                      setIsCapturingKey(false)
                      setFormError(null)
                    }}
                    className={`px-2 py-0.5 rounded text-[11px] font-mono border cursor-pointer transition ${
                      normalizeKeyCombo(keyCombo) === preset
                        ? 'bg-emerald-600 border-emerald-400 text-white font-bold'
                        : 'bg-[#021210] border-[#164e48] text-teal-300/80 hover:text-white'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>

              {isCapturingKey && (
                <div className="capturing-pulse-banner mt-2">
                  <Zap size={15} className="animate-bounce" />
                  <span>
                    Listening... Press your desired key combination now (e.g. F4, Ctrl+K, Alt+1).
                  </span>
                </div>
              )}

              {modalConflictShortcut && !formError && (
                <div className="mt-2 rounded-lg bg-amber-950/40 border border-amber-500/40 px-3 py-2 text-xs text-amber-200 flex items-center gap-2">
                  <AlertTriangle size={14} className="text-amber-400 shrink-0" />
                  <span>
                    Warning: <b>{normalizeKeyCombo(keyCombo)}</b> is currently mapped to{' '}
                    <b>{modalConflictShortcut.description || modalConflictShortcut.function_or_product_id}</b>.
                  </span>
                </div>
              )}

              {/* TARGET TYPE SELECTOR */}
              <div className="form-group mt-3">
                <label className="field-label">Action Category</label>
                <div className="radio-pill-group">
                  <label className={`radio-pill ${targetType === 'command' ? 'active' : ''}`}>
                    <input
                      type="radio"
                      name="targetType"
                      checked={targetType === 'command'}
                      onChange={() => {
                        setTargetType('command')
                        setFormError(null)
                      }}
                    />
                    <span>POS System Command</span>
                  </label>
                  <label className={`radio-pill ${targetType === 'product' ? 'active' : ''}`}>
                    <input
                      type="radio"
                      name="targetType"
                      checked={targetType === 'product'}
                      onChange={() => {
                        setTargetType('product')
                        setFormError(null)
                      }}
                    />
                    <span>Express Fast-Moving Product</span>
                  </label>
                </div>
              </div>

              {targetType === 'command' ? (
                <div className="form-group">
                  <label className="field-label">Select System Command</label>
                  <select
                    className="text-input"
                    value={commandId}
                    onChange={(e) => {
                      const cmd = POS_SYSTEM_COMMANDS.find((c) => c.id === e.target.value)
                      setCommandId(e.target.value)
                      if (cmd) {
                        setDescription(cmd.label)
                        if (!editingShortcut) setKeyCombo(cmd.defaultKey)
                      }
                    }}
                  >
                    {POS_SYSTEM_COMMANDS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label} (Default: {c.defaultKey})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="form-group">
                  <label className="field-label">Search Express Product</label>
                  <input
                    type="text"
                    className="text-input"
                    placeholder="Search product name, SKU, or barcode..."
                    value={productQuery}
                    onChange={(e) => setProductQuery(e.target.value)}
                  />

                  {productQuery.trim().length > 1 && (
                    <div className="product-search-dropdown">
                      {productSearchResults.length === 0 ? (
                        <div className="dropdown-item text-muted">No matching products found</div>
                      ) : (
                        productSearchResults.map((p) => (
                          <div
                            key={p.variant_id}
                            className="dropdown-item"
                            onClick={() => {
                              setSelectedProduct(p)
                              setDescription(`${p.product_name} (Rs. ${p.retail_price.toFixed(2)})`)
                              setProductQuery('')
                              setFormError(null)
                            }}
                          >
                            <strong>{p.product_name}</strong> &bull; SKU: {p.sku} &bull; Rs.{' '}
                            {p.retail_price.toFixed(2)}
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {selectedProduct ? (
                    <div className="selected-product-alert mt-2">
                      <Tag size={15} />
                      <span className="flex-1 font-semibold">
                        {selectedProduct.product_name} ({selectedProduct.sku})
                      </span>
                      <span className="text-emerald-400 font-bold">
                        Rs. {selectedProduct.retail_price.toFixed(2)}
                      </span>
                    </div>
                  ) : editingShortcut?.target_type === 'product' ? (
                    <div className="selected-product-alert mt-2">
                      <Tag size={15} />
                      <span className="flex-1 font-semibold">
                        Current Variant ID: {editingShortcut.function_or_product_id}
                      </span>
                    </div>
                  ) : null}
                </div>
              )}

              <div className="form-group">
                <label className="field-label">Label / Description</label>
                <input
                  type="text"
                  className="text-input"
                  value={description}
                  placeholder="e.g. Quick Checkout or Express Item"
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label className="field-label">Branch Scope</label>
                <select
                  className="text-input"
                  value={selectedBranch}
                  onChange={(e) => setSelectedBranch(e.target.value)}
                >
                  <option value="">All Branches (Company Global)</option>
                  {branchList.map((b) => (
                    <option key={b.value} value={b.value}>
                      {b.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="dialog-actions mt-4">
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => setModalOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="button primary"
                  disabled={saveMutation.isPending}
                  onClick={handleSave}
                >
                  <CheckCircle2 size={15} />
                  {saveMutation.isPending ? 'Saving...' : 'Save Shortcut'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
