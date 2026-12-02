import React, { useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Database,
  Download,
  RotateCcw,
  Trash2,
  Plus,
  Upload,
  CheckCircle2,
  HardDrive,
  FileJson,
  X,
  FileText,
  Lock,
  AlertTriangle,
  ShieldCheck,
} from 'lucide-react'
import { PageHeader } from '../components/common/PageHeader'
import {
  createBackupSnapshot,
  deleteBackupSnapshot,
  downloadBackupFile,
  executeBackupRestore,
  getArchivePayload,
  inspectBackupArchive,
  listBackupSnapshots,
  type BackupScopeType,
  type BackupSnapshot,
  type InspectedBackupResult,
} from '../services/extrasService'
import { useAuthStore } from '../stores/authStore'
import { useBranchStore } from '../stores/branchStore'
import { logSystemAction } from '../services/auditService'

const formatBytes = (bytes: number) => {
  if (!bytes || bytes <= 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)))
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`
}

export const BackupAndRestorePage: React.FC = () => {
  const queryClient = useQueryClient()
  const user = useAuthStore((s) => s.user)
  const branchId = useBranchStore((s) => s.branchId)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [createModalOpen, setCreateModalOpen] = useState(false)
  const [restoreModalOpen, setRestoreModalOpen] = useState(false)
  const [selectedSnapshot, setSelectedSnapshot] = useState<BackupSnapshot | null>(null)
  const [backupType, setBackupType] = useState<BackupScopeType>('full')
  const [backupNotes, setBackupNotes] = useState('')
  const [downloadImmediately, setDownloadImmediately] = useState(true)

  const [inspected, setInspected] = useState<InspectedBackupResult | null>(null)
  const [uploadedFilename, setUploadedFilename] = useState<string>('')
  const [restoreLocalSettings, setRestoreLocalSettings] = useState(true)
  const [restoreDbTables, setRestoreDbTables] = useState(false)
  const [confirmRestoreChecked, setConfirmRestoreChecked] = useState(false)
  const [isInspecting, setIsInspecting] = useState(false)
  const [isRestoring, setIsRestoring] = useState(false)

  const [statusBanner, setStatusBanner] = useState<{
    message: string
    type: 'success' | 'error' | 'info'
  } | null>(null)

  const showBanner = (message: string, type: 'success' | 'error' | 'info' = 'success') => {
    setStatusBanner({ message, type })
    window.setTimeout(() => setStatusBanner(null), 6500)
  }

  const { data: snapshots = [], isLoading } = useQuery({
    queryKey: ['backup-snapshots'],
    queryFn: () => listBackupSnapshots(),
  })

  const createMutation = useMutation({
    mutationFn: () =>
      createBackupSnapshot(
        backupType,
        backupNotes,
        user?.displayName || user?.email || 'System Administrator'
      ),
    onSuccess: async (newSnapshot) => {
      setCreateModalOpen(false)
      setBackupNotes('')
      void queryClient.invalidateQueries({ queryKey: ['backup-snapshots'] })
      void logSystemAction({
        branchId: branchId || undefined,
        eventType: 'other',
        severity: 'info',
        targetTable: 'backup_snapshots',
        action: 'backup_snapshot_created',
        title: `Created ${newSnapshot.type} backup snapshot (${newSnapshot.record_count} records)`,
        details: {
          filename: newSnapshot.filename,
          checksum: newSnapshot.checksum,
          size_bytes: newSnapshot.size_bytes,
        },
      })
      if (downloadImmediately) {
        await downloadBackupFile(newSnapshot)
      }
      showBanner(
        `Snapshot "${newSnapshot.filename}" generated (${newSnapshot.record_count} records, ${formatBytes(newSnapshot.size_bytes)}).`,
        'success'
      )
    },
    onError: (err: unknown) => {
      showBanner(
        err instanceof Error ? err.message : 'Failed to create backup snapshot.',
        'error'
      )
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteBackupSnapshot(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['backup-snapshots'] })
      showBanner('Deleted backup snapshot from local archive catalog.', 'info')
    },
  })

  const handleDownloadSnapshot = async (snapshot: BackupSnapshot) => {
    const ok = await downloadBackupFile(snapshot)
    if (!ok) {
      showBanner(
        `Archive payload for "${snapshot.filename}" is no longer cached in browser IndexedDB.`,
        'error'
      )
    }
  }

  const openRestoreFromFile = () => {
    setSelectedSnapshot(null)
    setInspected(null)
    setUploadedFilename('')
    setConfirmRestoreChecked(false)
    setRestoreLocalSettings(true)
    setRestoreDbTables(false)
    setRestoreModalOpen(true)
  }

  const openRestoreFromSnapshot = async (snapshot: BackupSnapshot) => {
    setSelectedSnapshot(snapshot)
    setUploadedFilename(snapshot.filename)
    setInspected(null)
    setConfirmRestoreChecked(false)
    setRestoreLocalSettings(true)
    setRestoreDbTables(false)
    setRestoreModalOpen(true)
    setIsInspecting(true)
    try {
      const payload = await getArchivePayload(snapshot.id)
      if (!payload) {
        setInspected({
          valid: false,
          checksumVerified: false,
          expectedChecksum: snapshot.checksum,
          computedChecksum: '',
          payload: null,
          totalRecords: 0,
          tableSummaries: [],
          localStorageKeyCount: 0,
          errors: [
            'Archive payload was cleared from IndexedDB. Upload the downloaded .json file instead.',
          ],
        })
      } else {
        const result = await inspectBackupArchive(payload)
        setInspected(result)
      }
    } finally {
      setIsInspecting(false)
    }
  }

  const handleFileChosen = async (file: File) => {
    setIsInspecting(true)
    setSelectedSnapshot(null)
    setUploadedFilename(file.name)
    setConfirmRestoreChecked(false)
    try {
      const text = await file.text()
      const result = await inspectBackupArchive(text)
      setInspected(result)
    } catch {
      setInspected({
        valid: false,
        checksumVerified: false,
        expectedChecksum: '',
        computedChecksum: '',
        payload: null,
        totalRecords: 0,
        tableSummaries: [],
        localStorageKeyCount: 0,
        errors: ['Unable to read selected file.'],
      })
    } finally {
      setIsInspecting(false)
    }
  }

  const handleExecuteRestore = async () => {
    if (!inspected?.payload || !inspected.valid || !confirmRestoreChecked) return
    setIsRestoring(true)
    try {
      const outcome = await executeBackupRestore(inspected.payload, {
        restoreLocalSettings,
        restoreDatabaseTables: restoreDbTables,
      })
      void logSystemAction({
        branchId: branchId || undefined,
        eventType: 'other',
        severity: 'warning',
        targetTable: 'backup_snapshots',
        action: 'backup_snapshot_restored',
        title: `Restored backup "${uploadedFilename || inspected.payload.backup_id}"`,
        details: {
          restoredLocalKeys: outcome.restoredLocalKeys,
          restoredDbTables: outcome.restoredDbTables,
          restoredDbRows: outcome.restoredDbRows,
          skippedTablesCount: outcome.skippedTables.length,
        },
      })
      void queryClient.invalidateQueries()
      setRestoreModalOpen(false)
      setSelectedSnapshot(null)
      setInspected(null)
      showBanner(
        `Restore finished: ${outcome.restoredLocalKeys} local configuration store(s) & ${outcome.restoredDbRows} database row(s) across ${outcome.restoredDbTables.length} table(s) restored (${outcome.skippedTables.length} protected/skipped).`,
        'success'
      )
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Restore failed.', 'error')
    } finally {
      setIsRestoring(false)
    }
  }

  const closeRestoreModal = () => {
    setRestoreModalOpen(false)
    setSelectedSnapshot(null)
    setInspected(null)
    setConfirmRestoreChecked(false)
  }

  const latestSnapshot = snapshots[0]
  const totalBytes = snapshots.reduce((acc, s) => acc + s.size_bytes, 0)

  return (
    <div className="page-stack">
      <PageHeader
        title="Backup & Restore Console"
        description="Generate verifiable SHA-256 database & configuration archives, inspect backup JSON manifests, and safely restore Baby Bloom state."
        breadcrumbs={[{ label: 'Extras' }, { label: 'Backup & Restore' }]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="button secondary text-xs flex items-center gap-1.5"
              onClick={openRestoreFromFile}
            >
              <Upload size={14} /> Restore from File
            </button>
            <button
              type="button"
              className="button primary text-xs flex items-center gap-1.5"
              onClick={() => setCreateModalOpen(true)}
            >
              <Plus size={14} /> Create Backup Now
            </button>
          </div>
        }
      />

      {statusBanner && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
            statusBanner.type === 'error'
              ? 'bg-rose-950/40 border-rose-500/50 text-rose-200'
              : statusBanner.type === 'info'
              ? 'bg-cyan-950/40 border-cyan-500/40 text-cyan-200'
              : 'bg-emerald-950/40 border-emerald-500/50 text-emerald-200'
          }`}
        >
          <span className="flex items-center gap-2 font-medium">
            {statusBanner.type === 'error' ? (
              <AlertTriangle size={15} className="text-rose-400 shrink-0" />
            ) : (
              <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
            )}
            {statusBanner.message}
          </span>
          <button type="button" onClick={() => setStatusBanner(null)} className="cursor-pointer">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl bg-[#041b18] border border-[#0f3833] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-teal-300/80 uppercase tracking-wider">
              Last Snapshot
            </span>
            <CheckCircle2 size={16} className="text-emerald-400" />
          </div>
          <p className="text-xl font-bold text-white mt-2">
            {latestSnapshot
              ? new Date(latestSnapshot.created_at).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : 'None Yet'}
          </p>
          <span className="text-[11px] text-teal-300/70 mt-1 block">
            {latestSnapshot
              ? `${new Date(latestSnapshot.created_at).toLocaleDateString()} • ${latestSnapshot.type.replace('_', ' ')}`
              : 'Create your first live snapshot'}
          </span>
        </div>

        <div className="rounded-xl bg-[#041b18] border border-[#0f3833] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-teal-300/80 uppercase tracking-wider">
              Archive Storage
            </span>
            <HardDrive size={16} className="text-cyan-400" />
          </div>
          <p className="text-xl font-bold text-white mt-2">{formatBytes(totalBytes)}</p>
          <span className="text-[11px] text-teal-300/70 mt-1 block">
            {snapshots.length} snapshot(s) in browser IndexedDB
          </span>
        </div>

        <div className="rounded-xl bg-[#041b18] border border-[#0f3833] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-teal-300/80 uppercase tracking-wider">
              Latest Record Count
            </span>
            <Database size={16} className="text-emerald-400" />
          </div>
          <p className="text-xl font-bold text-white mt-2">
            {latestSnapshot ? latestSnapshot.record_count.toLocaleString() : '0'}
          </p>
          <span className="text-[11px] text-teal-300/70 mt-1 block">
            DB rows + local app configuration stores
          </span>
        </div>

        <div className="rounded-xl bg-[#041b18] border border-[#0f3833] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-teal-300/80 uppercase tracking-wider">
              Integrity Engine
            </span>
            <ShieldCheck size={16} className="text-emerald-400" />
          </div>
          <p className="text-xl font-bold text-emerald-300 mt-2">SHA-256</p>
          <span className="text-[11px] text-teal-300/70 mt-1 block">
            Cryptographic digest verified before restore
          </span>
        </div>
      </div>

      {/* Snapshots Table */}
      <section className="rounded-xl bg-[#041b18] border border-[#0f3833] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#0f3833] bg-[#062420] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database size={16} className="text-emerald-400" />
            <h2 className="text-sm font-bold text-white m-0">
              Snapshot Archive Catalog ({snapshots.length})
            </h2>
          </div>
          <span className="text-[11px] text-teal-300/75">
            Real JSON table &amp; configuration exports with Web Crypto SHA-256 checksums
          </span>
        </div>

        {isLoading ? (
          <div className="p-10 text-center text-xs text-teal-200">
            Loading archive catalog...
          </div>
        ) : snapshots.length === 0 ? (
          <div className="p-10 text-center space-y-2 text-xs text-teal-300/75">
            <FileJson size={34} className="mx-auto text-teal-500/60" />
            <p className="text-sm font-semibold text-white">No Snapshots Created Yet</p>
            <p>
              Click <b>Create Backup Now</b> to export live Supabase tables &amp; Baby Bloom settings with a verifiable SHA-256 digest, or click <b>Restore from File</b> to verify and load an existing archive.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-[#0f3833] bg-[#021210] text-teal-300/85 uppercase tracking-wider text-[11px]">
                  <th className="py-3 px-4">Snapshot File &amp; Scope</th>
                  <th className="py-3 px-4">Created</th>
                  <th className="py-3 px-4">Created By</th>
                  <th className="py-3 px-4 text-right">Records</th>
                  <th className="py-3 px-4 text-right">Size</th>
                  <th className="py-3 px-4">Checksum</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#0b2b27] text-slate-200">
                {snapshots.map((s) => (
                  <tr key={s.id} className="hover:bg-[#082622]/60 transition">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-emerald-950 border border-emerald-500/30 text-emerald-300 flex items-center justify-center shrink-0">
                          <FileJson size={15} />
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold text-white truncate">{s.filename}</p>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#021210] text-cyan-300 border border-[#164e48]">
                              {s.type.replace('_', ' ')}
                            </span>
                            {s.notes && (
                              <span className="text-[11px] text-teal-300/70 truncate max-w-xs">
                                {s.notes}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-white">
                        {new Date(s.created_at).toLocaleDateString()}
                      </div>
                      <div className="text-[11px] text-teal-300/70">
                        {new Date(s.created_at).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-teal-100">{s.created_by}</td>
                    <td className="py-3 px-4 text-right font-mono text-white">
                      {s.record_count.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-emerald-300">
                      {formatBytes(s.size_bytes)}
                    </td>
                    <td className="py-3 px-4">
                      <code className="text-[10px] text-teal-300/80 font-mono">
                        {s.checksum.slice(0, 18)}...
                      </code>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          className="p-1.5 rounded-md hover:bg-[#0d3b35] text-cyan-300 cursor-pointer transition"
                          title="Download Snapshot JSON"
                          onClick={() => void handleDownloadSnapshot(s)}
                        >
                          <Download size={15} />
                        </button>
                        <button
                          type="button"
                          className="p-1.5 rounded-md hover:bg-amber-950/60 text-amber-300 cursor-pointer transition"
                          title="Verify & Restore Snapshot"
                          onClick={() => void openRestoreFromSnapshot(s)}
                        >
                          <RotateCcw size={15} />
                        </button>
                        <button
                          type="button"
                          className="p-1.5 rounded-md hover:bg-rose-950/60 text-rose-400 cursor-pointer transition"
                          title="Delete Snapshot"
                          onClick={() => {
                            if (window.confirm(`Delete backup snapshot "${s.filename}"?`)) {
                              deleteMutation.mutate(s.id)
                            }
                          }}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* CREATE BACKUP MODAL */}
      {createModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4">
          <div className="bg-[#062420] border border-[#164e48] rounded-xl shadow-2xl max-w-md w-full overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#0f3833] flex items-center justify-between bg-[#041b18]">
              <div className="flex items-center gap-2">
                <Database size={17} className="text-emerald-400" />
                <h3 className="font-bold text-white text-sm m-0">Generate Backup Snapshot</h3>
              </div>
              <button
                type="button"
                className="text-teal-300 hover:text-white cursor-pointer"
                onClick={() => setCreateModalOpen(false)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs text-slate-200">
              <div>
                <label className="font-semibold text-teal-200 block mb-1">
                  Backup Scope / Dataset
                </label>
                <select
                  className="w-full px-3 py-2 rounded-lg bg-[#021210] border border-[#164e48] text-white text-xs focus:outline-none focus:border-emerald-500"
                  value={backupType}
                  onChange={(e) => setBackupType(e.target.value as BackupScopeType)}
                >
                  <option value="full">Full Export (Master Data + Settings + Ledger Archive)</option>
                  <option value="master_data">Master Data Only (Products, Variants, Customers, Vendors, COA)</option>
                  <option value="transactions">Sales, Purchases &amp; Ledger Archive (Read-Only Records)</option>
                  <option value="settings">System Settings, POS Shortcuts &amp; Barcode Templates</option>
                </select>
              </div>

              <div>
                <label className="font-semibold text-teal-200 block mb-1">
                  Notes / Description (Optional)
                </label>
                <input
                  type="text"
                  className="w-full px-3 py-2 rounded-lg bg-[#021210] border border-[#164e48] text-white text-xs focus:outline-none focus:border-emerald-500"
                  placeholder="e.g. Month-end closing snapshot"
                  value={backupNotes}
                  onChange={(e) => setBackupNotes(e.target.value)}
                />
              </div>

              <label className="flex items-center gap-2 cursor-pointer text-teal-100">
                <input
                  type="checkbox"
                  checked={downloadImmediately}
                  onChange={(e) => setDownloadImmediately(e.target.checked)}
                />
                <span>Download `.json` archive file immediately after generation</span>
              </label>

              <div className="p-3 bg-[#021210] border border-[#0f3833] rounded-lg space-y-1 text-teal-200/80">
                <div className="flex items-center gap-1.5 font-semibold text-white">
                  <Lock size={13} className="text-emerald-400" />
                  <span>Cryptographic Verification</span>
                </div>
                <p className="text-[11px] leading-relaxed">
                  Queries active Supabase tables and Baby Bloom local stores, then seals the archive with a SHA-256 digest for restore validation. Auth tokens are excluded.
                </p>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-[#0f3833] bg-[#041b18] flex items-center justify-end gap-2">
              <button
                type="button"
                className="button secondary text-xs"
                onClick={() => setCreateModalOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="button primary text-xs"
                disabled={createMutation.isPending}
                onClick={() => createMutation.mutate()}
              >
                {createMutation.isPending ? 'Exporting...' : 'Generate Snapshot'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RESTORE & INSPECTOR MODAL */}
      {restoreModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4">
          <div className="bg-[#062420] border border-[#164e48] rounded-xl shadow-2xl max-w-lg w-full overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-3.5 border-b border-[#0f3833] flex items-center justify-between bg-[#041b18]">
              <div className="flex items-center gap-2">
                <RotateCcw size={17} className="text-amber-400" />
                <h3 className="font-bold text-white text-sm m-0">
                  Inspect &amp; Restore Backup Archive
                </h3>
              </div>
              <button
                type="button"
                className="text-teal-300 hover:text-white cursor-pointer"
                onClick={closeRestoreModal}
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs text-slate-200 overflow-y-auto">
              {selectedSnapshot ? (
                <div className="p-3 bg-[#041b18] border border-amber-500/40 rounded-lg space-y-1">
                  <strong className="block text-amber-300">{selectedSnapshot.filename}</strong>
                  <p className="text-[11px] text-teal-200/80">
                    Created {new Date(selectedSnapshot.created_at).toLocaleString()} by{' '}
                    {selectedSnapshot.created_by}
                  </p>
                </div>
              ) : (
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault()
                    const f = e.dataTransfer.files?.[0]
                    if (f) void handleFileChosen(f)
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className="border-2 border-dashed border-[#164e48] hover:border-emerald-500/60 bg-[#021210] rounded-lg p-5 text-center space-y-1.5 cursor-pointer transition"
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      if (f) void handleFileChosen(f)
                    }}
                  />
                  <FileText size={26} className="mx-auto text-emerald-400" />
                  <p className="font-semibold text-white">
                    {uploadedFilename || 'Click to choose or drag & drop a Baby Bloom .json backup'}
                  </p>
                  <p className="text-[11px] text-teal-300/70">
                    SHA-256 digest &amp; schema compatibility are verified before restoring
                  </p>
                </div>
              )}

              {isInspecting && (
                <div className="py-4 text-center text-teal-200">
                  Verifying JSON structure and SHA-256 checksum...
                </div>
              )}

              {inspected && (
                <div className="space-y-3">
                  {/* Verification Banner */}
                  <div
                    className={`p-3 rounded-lg border space-y-1 ${
                      inspected.valid && inspected.checksumVerified
                        ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
                        : inspected.valid
                        ? 'bg-amber-950/40 border-amber-500/40 text-amber-200'
                        : 'bg-rose-950/40 border-rose-500/40 text-rose-200'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold">
                      {inspected.valid && inspected.checksumVerified ? (
                        <>
                          <CheckCircle2 size={14} className="text-emerald-400" />
                          <span>Verified Authentic Backup ({inspected.totalRecords} total items)</span>
                        </>
                      ) : (
                        <>
                          <AlertTriangle size={14} className="text-amber-400" />
                          <span>{inspected.valid ? 'Checksum Mismatch Warning' : 'Invalid Archive'}</span>
                        </>
                      )}
                    </div>
                    {inspected.errors.map((err, i) => (
                      <p key={i} className="text-[11px]">
                        • {err}
                      </p>
                    ))}
                  </div>

                  {inspected.valid && (
                    <>
                      {/* Contents Summary */}
                      <div className="p-3 bg-[#021210] border border-[#0f3833] rounded-lg space-y-2">
                        <div className="flex justify-between font-semibold text-white">
                          <span>Archive Contents Breakdown</span>
                          <span className="text-teal-300">
                            {inspected.localStorageKeyCount} local config key(s)
                          </span>
                        </div>
                        <div className="max-h-32 overflow-y-auto divide-y divide-[#0b2b27] text-[11px]">
                          {inspected.tableSummaries
                            .filter((t) => t.count > 0)
                            .map((t) => (
                              <div key={t.table} className="py-1 flex justify-between">
                                <span className="font-mono text-teal-200">
                                  {t.table}
                                  {!t.restorable && (
                                    <span className="ml-1.5 text-[10px] text-teal-400/60">
                                      (ledger/read-only)
                                    </span>
                                  )}
                                </span>
                                <span className="font-mono text-white">{t.count} rows</span>
                              </div>
                            ))}
                        </div>
                      </div>

                      {/* Restore Scope Controls */}
                      <div className="space-y-2 p-3 bg-[#041b18] border border-[#0f3833] rounded-lg">
                        <label className="flex items-center gap-2 cursor-pointer text-white">
                          <input
                            type="checkbox"
                            checked={restoreLocalSettings}
                            onChange={(e) => setRestoreLocalSettings(e.target.checked)}
                          />
                          <span>
                            Restore POS Shortcuts, Templates &amp; App Configuration ({inspected.localStorageKeyCount} keys)
                          </span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer text-white">
                          <input
                            type="checkbox"
                            checked={restoreDbTables}
                            onChange={(e) => setRestoreDbTables(e.target.checked)}
                          />
                          <span>
                            Upsert Restorable Master Data &amp; Settings Tables in Supabase
                          </span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer text-amber-200 pt-1 border-t border-[#0f3833]">
                          <input
                            type="checkbox"
                            checked={confirmRestoreChecked}
                            onChange={(e) => setConfirmRestoreChecked(e.target.checked)}
                          />
                          <span>
                            I confirm restoring this snapshot (immutable ledger tables remain protected).
                          </span>
                        </label>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="px-5 py-3 border-t border-[#0f3833] bg-[#041b18] flex items-center justify-end gap-2">
              <button
                type="button"
                className="button secondary text-xs"
                onClick={closeRestoreModal}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  !inspected?.valid ||
                  !confirmRestoreChecked ||
                  (!restoreLocalSettings && !restoreDbTables) ||
                  isRestoring
                }
                className="button primary text-xs disabled:opacity-40"
                onClick={() => void handleExecuteRestore()}
              >
                {isRestoring ? 'Restoring...' : 'Execute Verified Restore'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
