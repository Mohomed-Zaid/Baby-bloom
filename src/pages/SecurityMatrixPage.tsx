import React, { useState, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  ShieldCheck,
  UserCheck,
  RefreshCw,
  CheckCircle2,
  XCircle,
  MinusCircle,
  Search,
  ExternalLink,
  Download,
  Printer,
  RotateCcw,
  Lock,
  Unlock,
  AlertCircle,
  SlidersHorizontal,
  Building,
  Mail,
  User,
  BadgeCheck,
  Check,
  Sliders,
  FolderTree,
  BookOpen,
  FileText,
  Wallet,
  Landmark,
  Scale,
  Receipt,
  CreditCard,
  ArrowDownLeft,
  ArrowUpRight,
  Sparkles,
} from 'lucide-react'
import {
  fetchUserPrivilegeMatrix,
  toggleUserPermissionOverride,
  batchSetUserPermissionOverrides,
  fetchStaffUsersForPrivilegeMatrix,
} from '../services/adminService'
import type { PrivilegeMatrixRow } from '../types/admin'

export const SecurityMatrixPage: React.FC = () => {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  // ── Global Toast ──────────────────────────────────────────────────────────
  const [toast, setToast] = useState<{ message: string; isError?: boolean } | null>(null)
  const notify = (message: string, isError = false) => {
    setToast({ message, isError })
    setTimeout(() => setToast(null), 3500)
  }

  // ── State ─────────────────────────────────────────────────────────────────
  const [selectedUserId, setSelectedUserId] = useState<string>('')
  const [activeModuleFilter, setActiveModuleFilter] = useState<string>('all')
  const [statusFilter, setStatusFilter] = useState<'all' | 'overrides_only' | 'allowed_only' | 'denied_only'>('all')
  const [search, setSearch] = useState('')
  const [showResetConfirm, setShowResetConfirm] = useState(false)

  // ── Load Staff Users ──────────────────────────────────────────────────────
  const { data: staffUsers = [], isLoading: loadingStaff } = useQuery({
    queryKey: ['staff-privilege-users'],
    queryFn: () => fetchStaffUsersForPrivilegeMatrix(),
    staleTime: 0,
    refetchOnMount: 'always',
  })

  // Automatically select first staff member if none selected
  React.useEffect(() => {
    if (!selectedUserId && staffUsers.length > 0) {
      setSelectedUserId(staffUsers[0]?.value || '')
    }
  }, [staffUsers, selectedUserId])

  const selectedStaff = useMemo(() => {
    return staffUsers.find((u) => u.value === selectedUserId)
  }, [staffUsers, selectedUserId])

  // ── Load Privilege Matrix for Selected User ───────────────────────────────
  const {
    data: matrix = [],
    isLoading: loadingMatrix,
    isFetching: fetchingMatrix,
    refetch,
  } = useQuery({
    queryKey: ['security-matrix', selectedUserId, selectedStaff?.email || ''],
    queryFn: () => fetchUserPrivilegeMatrix(selectedUserId, selectedStaff?.email),
    enabled: !!selectedUserId,
    staleTime: 0,
    refetchOnMount: 'always',
  })

  // ── Single Toggle Mutation ────────────────────────────────────────────────
  const overrideMutation = useMutation({
    mutationFn: async ({ permissionId, isAllowed }: { permissionId: string; isAllowed: boolean | null }) => {
      await toggleUserPermissionOverride(selectedUserId, permissionId, isAllowed, selectedStaff?.email)
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['security-matrix', selectedUserId, selectedStaff?.email || ''] })
      queryClient.invalidateQueries({ queryKey: ['audit-trail'] })
      if (variables.isAllowed === true) notify('Override granted & applied live!')
      else if (variables.isAllowed === false) notify('Override revoked & applied live!')
      else notify('Reverted to role default.')
    },
    onError: (err: Error) => {
      notify(err.message || 'Failed to update privilege override', true)
    },
  })

  // ── Batch Toggle Mutation ─────────────────────────────────────────────────
  const batchOverrideMutation = useMutation({
    mutationFn: async ({ permissionIds, isAllowed }: { permissionIds: string[]; isAllowed: boolean | null }) => {
      await batchSetUserPermissionOverrides(selectedUserId, permissionIds, isAllowed, selectedStaff?.email)
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['security-matrix', selectedUserId, selectedStaff?.email || ''] })
      queryClient.invalidateQueries({ queryKey: ['audit-trail'] })
      setShowResetConfirm(false)
      if (variables.isAllowed === true) notify(`Granted ${variables.permissionIds.length} permissions in module!`)
      else if (variables.isAllowed === false) notify(`Revoked ${variables.permissionIds.length} permissions in module!`)
      else notify(`Reset ${variables.permissionIds.length} permissions to role defaults!`)
    },
    onError: (err: Error) => {
      notify(err.message || 'Batch update failed', true)
    },
  })

  // ── Modules List ──────────────────────────────────────────────────────────
  const modules = useMemo(() => {
    return Array.from(new Set(matrix.map((row) => row.module)))
  }, [matrix])

  // ── KPI Summary Calculations ──────────────────────────────────────────────
  const kpis = useMemo(() => {
    const total = matrix.length
    const allowed = matrix.filter((r) => r.effective_allowed).length
    const denied = total - allowed
    const grantedOverrides = matrix.filter((r) => r.user_override === true).length
    const revokedOverrides = matrix.filter((r) => r.user_override === false).length
    const totalOverrides = grantedOverrides + revokedOverrides
    const inherited = total - totalOverrides

    return {
      total,
      allowed,
      denied,
      grantedOverrides,
      revokedOverrides,
      totalOverrides,
      inherited,
    }
  }, [matrix])

  // ── Filtered Matrix Rows ──────────────────────────────────────────────────
  const filteredMatrix = useMemo(() => {
    return matrix.filter((row) => {
      // 1. Module filter
      if (activeModuleFilter !== 'all' && row.module !== activeModuleFilter) {
        return false
      }

      // 2. Status filter
      if (statusFilter === 'overrides_only' && row.user_override === null) {
        return false
      }
      if (statusFilter === 'allowed_only' && !row.effective_allowed) {
        return false
      }
      if (statusFilter === 'denied_only' && row.effective_allowed) {
        return false
      }

      // 3. Search filter
      if (search.trim()) {
        const q = search.toLowerCase()
        const matchName = row.name.toLowerCase().includes(q)
        const matchKey = row.permission_key.toLowerCase().includes(q)
        const matchDesc = row.description ? row.description.toLowerCase().includes(q) : false
        const matchModule = row.module.toLowerCase().includes(q)
        if (!matchName && !matchKey && !matchDesc && !matchModule) return false
      }

      return true
    })
  }, [matrix, activeModuleFilter, statusFilter, search])

  // ── Batch Action Handlers ─────────────────────────────────────────────────
  const activeModulePermissionIds = useMemo(() => {
    if (activeModuleFilter === 'all') {
      return filteredMatrix.map((r) => r.permission_id)
    }
    return matrix.filter((r) => r.module === activeModuleFilter).map((r) => r.permission_id)
  }, [matrix, filteredMatrix, activeModuleFilter])

  const handleGrantAllInModule = () => {
    if (activeModulePermissionIds.length === 0) return
    batchOverrideMutation.mutate({
      permissionIds: activeModulePermissionIds,
      isAllowed: true,
    })
  }

  const handleRevokeAllInModule = () => {
    if (activeModulePermissionIds.length === 0) return
    batchOverrideMutation.mutate({
      permissionIds: activeModulePermissionIds,
      isAllowed: false,
    })
  }

  const handleResetToDefaults = () => {
    const idsToReset = matrix.filter((r) => r.user_override !== null).map((r) => r.permission_id)
    if (idsToReset.length === 0) {
      notify('All permissions are already inheriting role defaults')
      setShowResetConfirm(false)
      return
    }
    batchOverrideMutation.mutate({
      permissionIds: idsToReset,
      isAllowed: null,
    })
  }

  // ── Export Matrix to CSV ──────────────────────────────────────────────────
  const handleExportCsv = () => {
    if (filteredMatrix.length === 0) {
      notify('No records to export', true)
      return
    }
    const staffName = selectedStaff?.fullName || 'Staff'
    const headers = [
      'Module',
      'Permission Name',
      'Permission Key',
      'Role Baseline',
      'User Override',
      'Effective Right',
      'Description',
    ]
    const rows = filteredMatrix.map((r) => [
      `"${r.module}"`,
      `"${r.name.replace(/"/g, '""')}"`,
      `"${r.permission_key}"`,
      r.role_allowed ? 'Allowed' : 'Denied',
      r.user_override === true ? 'Granted Override' : r.user_override === false ? 'Revoked Override' : 'Inherited',
      r.effective_allowed ? 'Active (Allowed)' : 'Inactive (Denied)',
      `"${(r.description || '').replace(/"/g, '""')}"`,
    ])

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((e) => e.join(','))].join('\n')
    const encodedUri = encodeURI(csvContent)
    const link = document.createElement('a')
    link.setAttribute('href', encodedUri)
    link.setAttribute('download', `privilege_matrix_${staffName.replace(/\s+/g, '_')}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    notify('Privilege matrix exported to CSV successfully.')
  }

  const handlePrint = () => {
    window.print()
  }

  return (
    <div className="min-h-screen text-[#e2f1ef] p-6 space-y-6">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-6 right-6 z-50 flex items-center gap-2 px-5 py-3 rounded-xl shadow-2xl backdrop-blur-md animate-fade-in text-sm font-medium border ${
            toast.isError
              ? 'bg-rose-950/90 border-rose-500/50 text-rose-300'
              : 'bg-[#082321] border-[#38d4c5]/40 text-[#38d4c5]'
          }`}
        >
          {toast.isError ? (
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
          ) : (
            <CheckCircle2 className="w-5 h-5 text-[#38d4c5] shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Top 10-Module Governance & Administration Navigation Hub */}
      <div className="bg-[#082321]/80 border border-[#164e48] rounded-2xl p-3 backdrop-blur-md shadow-xl flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium">
          <button
            onClick={() => navigate('/admin/security')}
            className="px-3 py-1.5 rounded-lg bg-[#164e48] text-[#38d4c5] font-semibold border border-[#38d4c5]/40 shadow-sm flex items-center gap-1.5"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            User Privilege Matrix
          </button>

          <button
            onClick={() => navigate('/admin/audit-trail')}
            className="px-3 py-1.5 rounded-lg text-[#9cbab6] hover:bg-[#0c2f2c] hover:text-[#e2f1ef] transition-all flex items-center gap-1.5"
          >
            <FileText className="w-3.5 h-3.5" />
            Security Audit Trail
          </button>

          <button
            onClick={() => navigate('/admin/staff')}
            className="px-3 py-1.5 rounded-lg text-[#9cbab6] hover:bg-[#0c2f2c] hover:text-[#e2f1ef] transition-all flex items-center gap-1.5"
          >
            <User className="w-3.5 h-3.5" />
            Staff Directory
          </button>

          <button
            onClick={() => navigate('/admin/counters')}
            className="px-3 py-1.5 rounded-lg text-[#9cbab6] hover:bg-[#0c2f2c] hover:text-[#e2f1ef] transition-all flex items-center gap-1.5"
          >
            <Building className="w-3.5 h-3.5" />
            Branch & Shift Admin
          </button>

          <button
            onClick={() => navigate('/chart-of-accounts')}
            className="px-3 py-1.5 rounded-lg text-[#9cbab6] hover:bg-[#0c2f2c] hover:text-[#e2f1ef] transition-all flex items-center gap-1.5"
          >
            <FolderTree className="w-3.5 h-3.5" />
            Chart of Accounts
          </button>

          <button
            onClick={() => navigate('/finance/general-ledger')}
            className="px-3 py-1.5 rounded-lg text-[#9cbab6] hover:bg-[#0c2f2c] hover:text-[#e2f1ef] transition-all flex items-center gap-1.5"
          >
            <BookOpen className="w-3.5 h-3.5" />
            General Ledger
          </button>

          <button
            onClick={() => navigate('/finance/journals')}
            className="px-3 py-1.5 rounded-lg text-[#9cbab6] hover:bg-[#0c2f2c] hover:text-[#e2f1ef] transition-all flex items-center gap-1.5"
          >
            <FileText className="w-3.5 h-3.5" />
            Journal Entries
          </button>

          <button
            onClick={() => navigate('/finance/cash-book')}
            className="px-3 py-1.5 rounded-lg text-[#9cbab6] hover:bg-[#0c2f2c] hover:text-[#e2f1ef] transition-all flex items-center gap-1.5"
          >
            <Wallet className="w-3.5 h-3.5" />
            Cash Book (GL 1010)
          </button>

          <button
            onClick={() => navigate('/finance/bank-book')}
            className="px-3 py-1.5 rounded-lg text-[#9cbab6] hover:bg-[#0c2f2c] hover:text-[#e2f1ef] transition-all flex items-center gap-1.5"
          >
            <Landmark className="w-3.5 h-3.5" />
            Bank Book (GL 1020)
          </button>

          <button
            onClick={() => navigate('/finance/bank-reconciliation')}
            className="px-3 py-1.5 rounded-lg text-[#9cbab6] hover:bg-[#0c2f2c] hover:text-[#e2f1ef] transition-all flex items-center gap-1.5"
          >
            <Scale className="w-3.5 h-3.5" />
            Bank Reconciliation
          </button>
        </div>

        <div className="flex items-center gap-3 text-xs border-l border-[#164e48] pl-3">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
            <span className="text-emerald-300 font-semibold">RBAC Access Control Policy Active</span>
          </div>
        </div>
      </div>

      {/* Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-gradient-to-r from-[#082321] via-[#0a2f2b] to-[#041a18] border border-[#164e48] rounded-2xl p-6 shadow-2xl relative overflow-hidden">
        <div className="absolute top-0 right-0 w-96 h-96 bg-[#38d4c5]/5 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20"></div>

        <div className="relative z-10 flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-[#0c2f2c] border border-[#38d4c5]/30 flex items-center justify-center text-[#38d4c5] shadow-lg shadow-[#38d4c5]/10 shrink-0">
            <ShieldCheck className="w-7 h-7" />
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-[#e2f1ef]">
                Granular User Privilege Matrix
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#164e48] text-[#38d4c5] border border-[#38d4c5]/30">
                Security Policy & Access Rights
              </span>
            </div>
            <p className="text-sm text-[#9cbab6] mt-1 max-w-xl">
              Configure user-level permission overrides for ERP Page Rights, POS Drawer Control Rights, and Financial Subledger Audits.
            </p>
          </div>
        </div>

        <div className="relative z-10 flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => refetch()}
            disabled={fetchingMatrix}
            className="px-3.5 py-2 rounded-xl bg-[#082321] hover:bg-[#0c2f2c] text-[#9cbab6] hover:text-[#38d4c5] border border-[#164e48] transition-all flex items-center gap-2 text-sm font-medium shadow-sm"
            title="Refresh Matrix"
          >
            <RefreshCw className={`w-4 h-4 ${fetchingMatrix ? 'animate-spin text-[#38d4c5]' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            onClick={handleExportCsv}
            className="px-3.5 py-2 rounded-xl bg-[#082321] hover:bg-[#0c2f2c] text-[#e2f1ef] border border-[#164e48] hover:border-[#38d4c5]/40 transition-all flex items-center gap-2 text-sm font-medium shadow-sm"
          >
            <Download className="w-4 h-4 text-[#38d4c5]" />
            <span>Export CSV</span>
          </button>

          <button
            onClick={handlePrint}
            className="px-3.5 py-2 rounded-xl bg-[#082321] hover:bg-[#0c2f2c] text-[#e2f1ef] border border-[#164e48] hover:border-[#38d4c5]/40 transition-all flex items-center gap-2 text-sm font-medium shadow-sm"
          >
            <Printer className="w-4 h-4 text-[#38d4c5]" />
            <span>Print Policy</span>
          </button>

          <button
            onClick={() => setShowResetConfirm(true)}
            disabled={kpis.totalOverrides === 0 || batchOverrideMutation.isPending}
            className="px-4 py-2 rounded-xl bg-[#061e1c] hover:bg-[#164e48] text-[#9cbab6] hover:text-[#e2f1ef] border border-[#164e48] transition-all flex items-center gap-2 text-sm font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <RotateCcw className="w-4 h-4 text-amber-400" />
            <span>Reset Overrides</span>
          </button>
        </div>
      </div>

      {/* Target Staff User Profile Banner */}
      <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl p-5 shadow-xl backdrop-blur-md space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#0c2f2c] border border-[#38d4c5]/30 text-[#38d4c5] flex items-center justify-center shrink-0">
              <UserCheck className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[11px] uppercase font-semibold text-[#9cbab6] tracking-wider block">
                Target Staff User
              </span>
              <span className="text-sm text-white font-medium">
                Select an employee to inspect their role-inherited baseline and configure custom overrides
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 w-full md:w-auto">
            <select
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
              className="w-full md:w-80 px-3.5 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-[#e2f1ef] font-semibold focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
            >
              {loadingStaff && <option value="">Loading staff members...</option>}
              {staffUsers.map((u) => (
                <option key={u.value} value={u.value} className="bg-[#082321]">
                  {u.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Selected Staff Badge Detail Strip */}
        {selectedStaff && (
          <div className="pt-3 border-t border-[#164e48]/60 flex flex-wrap items-center justify-between gap-3 text-xs text-[#9cbab6]">
            <div className="flex flex-wrap items-center gap-4">
              <span className="flex items-center gap-1.5 text-white font-semibold">
                <User className="w-3.5 h-3.5 text-[#38d4c5]" />
                {selectedStaff.fullName}
              </span>
              {selectedStaff.code && (
                <span className="font-mono text-[#38d4c5] bg-[#0c2f2c] px-2 py-0.5 rounded border border-[#164e48]">
                  ID: {selectedStaff.code}
                </span>
              )}
              <span className="flex items-center gap-1.5">
                <BadgeCheck className="w-3.5 h-3.5 text-amber-400" />
                Role: <span className="text-white font-medium">{selectedStaff.designation || 'Staff Member'}</span>
              </span>
              {selectedStaff.branchName && (
                <span className="flex items-center gap-1.5">
                  <Building className="w-3.5 h-3.5 text-[#9cbab6]" />
                  Branch: <span className="text-white font-medium">{selectedStaff.branchName}</span>
                </span>
              )}
              {selectedStaff.email && (
                <span className="flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-[#9cbab6]" />
                  {selectedStaff.email}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-xs font-mono bg-emerald-950/80 text-emerald-300 border border-emerald-500/40">
                {kpis.allowed} Active Rights
              </span>
              {kpis.totalOverrides > 0 && (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-mono bg-indigo-950/80 text-indigo-300 border border-indigo-500/40">
                  {kpis.totalOverrides} Custom Overrides
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 5 Executive KPI Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {/* 1. Catalog Rights */}
        <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl p-4 shadow-xl relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between text-xs text-[#9cbab6] font-semibold uppercase tracking-wider">
            <span>Catalog Rights</span>
            <ShieldCheck className="w-4 h-4 text-[#38d4c5]" />
          </div>
          <div className="mt-3">
            <p className="text-xs text-[#9cbab6]">Total permissions</p>
            <p className="text-xl font-bold font-mono text-white mt-0.5">
              {kpis.total} <span className="text-xs font-normal text-[#9cbab6]">Cataloged</span>
            </p>
          </div>
        </div>

        {/* 2. Active Rights */}
        <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl p-4 shadow-xl relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between text-xs text-emerald-400 font-semibold uppercase tracking-wider">
            <span>Active Rights</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="mt-3">
            <p className="text-xs text-[#9cbab6]">Effective operational access</p>
            <p className="text-xl font-bold font-mono text-emerald-400 mt-0.5">
              {kpis.allowed} <span className="text-xs font-normal text-[#9cbab6]">({Math.round((kpis.allowed / (kpis.total || 1)) * 100)}%)</span>
            </p>
          </div>
        </div>

        {/* 3. Restricted Rights */}
        <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl p-4 shadow-xl relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between text-xs text-rose-400 font-semibold uppercase tracking-wider">
            <span>Restricted Rights</span>
            <XCircle className="w-4 h-4 text-rose-400" />
          </div>
          <div className="mt-3">
            <p className="text-xs text-[#9cbab6]">Locked access points</p>
            <p className="text-xl font-bold font-mono text-rose-400 mt-0.5">
              {kpis.denied} <span className="text-xs font-normal text-[#9cbab6]">Locked</span>
            </p>
          </div>
        </div>

        {/* 4. Custom Overrides */}
        <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl p-4 shadow-xl relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between text-xs text-indigo-400 font-semibold uppercase tracking-wider">
            <span>User Overrides</span>
            <SlidersHorizontal className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="mt-3">
            <p className="text-xs text-[#9cbab6]">Divergence from role</p>
            <p className="text-xl font-bold font-mono text-indigo-300 mt-0.5 flex items-center gap-2">
              <span>{kpis.totalOverrides}</span>
              <span className="text-[11px] font-normal text-[#9cbab6]">
                (+{kpis.grantedOverrides} / -{kpis.revokedOverrides})
              </span>
            </p>
          </div>
        </div>

        {/* 5. Role Baseline Inherited */}
        <div className="bg-gradient-to-br from-[#0a2f2b] to-[#041a18] border border-[#38d4c5]/40 rounded-2xl p-4 shadow-2xl relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between text-xs text-[#38d4c5] font-semibold uppercase tracking-wider">
            <span>Role Baseline</span>
            <MinusCircle className="w-4 h-4 text-[#38d4c5]" />
          </div>
          <div className="mt-3">
            <p className="text-xs text-[#9cbab6]">Inheriting role defaults</p>
            <p className="text-xl font-bold font-mono text-[#38d4c5] mt-0.5">
              {kpis.inherited} <span className="text-xs font-normal text-[#9cbab6]">Standard</span>
            </p>
          </div>
        </div>
      </div>

      {/* Module Navigation Tabs */}
      <div className="flex items-center gap-1.5 border-b border-[#164e48] pb-1 overflow-x-auto">
        <button
          onClick={() => setActiveModuleFilter('all')}
          className={`px-3.5 py-2 text-xs font-semibold rounded-t-xl flex items-center gap-1.5 border-b-2 transition-all shrink-0 ${
            activeModuleFilter === 'all'
              ? 'border-[#38d4c5] text-[#38d4c5] bg-[#0c2f2c]'
              : 'border-transparent text-[#9cbab6] hover:text-white'
          }`}
        >
          All Modules
          <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-[#113e3a] text-[#38d4c5] font-mono">
            {matrix.length}
          </span>
        </button>

        {modules.map((mod) => {
          const count = matrix.filter((r) => r.module === mod).length
          const modOverrides = matrix.filter((r) => r.module === mod && r.user_override !== null).length
          return (
            <button
              key={mod}
              onClick={() => setActiveModuleFilter(mod)}
              className={`px-3.5 py-2 text-xs font-semibold rounded-t-xl capitalize flex items-center gap-1.5 border-b-2 transition-all shrink-0 ${
                activeModuleFilter === mod
                  ? 'border-[#38d4c5] text-[#38d4c5] bg-[#0c2f2c]'
                  : 'border-transparent text-[#9cbab6] hover:text-white'
              }`}
            >
              {mod}
              <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-[#113e3a] text-[#38d4c5] font-mono">
                {count}
              </span>
              {modOverrides > 0 && (
                <span className="w-1.5 h-1.5 rounded-full bg-indigo-400" title={`${modOverrides} custom overrides`} />
              )}
            </button>
          )
        })}
      </div>

      {/* Controls & Batch Action Bar */}
      <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4 backdrop-blur-md">
        {/* Search */}
        <div className="relative flex-1 min-w-[260px]">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#9cbab6]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search right name, key (e.g. pos.discount.apply), or description..."
            className="w-full pl-9 pr-4 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white placeholder-[#9cbab6]/50 focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
          />
        </div>

        {/* Status Filter */}
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-[#9cbab6] uppercase tracking-wider">Filter:</span>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="px-3 py-1.5 bg-[#061e1c] border border-[#164e48] rounded-xl text-xs text-white focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
          >
            <option value="all">All Permissions ({matrix.length})</option>
            <option value="overrides_only">Only Custom Overrides ({kpis.totalOverrides})</option>
            <option value="allowed_only">Effective Allowed ({kpis.allowed})</option>
            <option value="denied_only">Effective Denied ({kpis.denied})</option>
          </select>
        </div>

        {/* Batch Actions */}
        <div className="flex items-center gap-2">
          <button
            onClick={handleGrantAllInModule}
            disabled={batchOverrideMutation.isPending || activeModulePermissionIds.length === 0}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-950/80 hover:bg-emerald-900/80 text-emerald-300 border border-emerald-500/40 transition-colors disabled:opacity-40"
            title="Grant all permissions currently in view"
          >
            <Unlock className="w-3.5 h-3.5" />
            <span>Grant Module</span>
          </button>

          <button
            onClick={handleRevokeAllInModule}
            disabled={batchOverrideMutation.isPending || activeModulePermissionIds.length === 0}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-rose-950/80 hover:bg-rose-900/80 text-rose-300 border border-rose-500/40 transition-colors disabled:opacity-40"
            title="Revoke all permissions currently in view"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Revoke Module</span>
          </button>
        </div>
      </div>

      {/* Main Privilege Matrix Table */}
      <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl overflow-hidden shadow-xl backdrop-blur-md">
        {loadingMatrix ? (
          <div className="p-16 text-center text-[#9cbab6]">
            <RefreshCw className="w-8 h-8 animate-spin mx-auto text-[#38d4c5] mb-3" />
            <p className="text-sm">Loading security privilege matrix...</p>
          </div>
        ) : filteredMatrix.length === 0 ? (
          <div className="p-16 text-center text-[#9cbab6]">
            <ShieldCheck className="w-12 h-12 mx-auto text-[#164e48] mb-3" />
            <p className="text-base font-semibold text-white">No Permissions Match Your Criteria</p>
            <p className="text-xs text-[#9cbab6] mt-1">
              {search ? 'Try clearing your search query or adjusting filters.' : 'No permissions registered in this module.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="border-b border-[#164e48] text-xs font-semibold uppercase text-[#9cbab6] tracking-wider bg-[#0a2f2b]/80">
                  <th className="px-5 py-3.5">Module</th>
                  <th className="px-5 py-3.5">Permission Right / Key</th>
                  <th className="px-5 py-3.5 text-center">Role Baseline</th>
                  <th className="px-5 py-3.5 text-center">User Override</th>
                  <th className="px-5 py-3.5 text-center">Effective Right</th>
                  <th className="px-5 py-3.5 text-right">Granular Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#164e48]/50 text-[#e2f1ef]">
                {filteredMatrix.map((row) => (
                  <tr key={row.permission_id} className="hover:bg-[#0c2f2c]/50 transition-colors">
                    {/* Module */}
                    <td className="px-5 py-3.5 font-semibold text-[#38d4c5] capitalize text-xs whitespace-nowrap">
                      {row.module}
                    </td>

                    {/* Permission details */}
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-white text-sm">{row.name}</div>
                      <div className="text-xs text-[#9cbab6] mt-0.5">{row.description}</div>
                      <div className="font-mono text-[11px] text-[#38d4c5]/70 mt-1">{row.permission_key}</div>
                    </td>

                    {/* Role Baseline */}
                    <td className="px-5 py-3.5 text-center whitespace-nowrap">
                      {row.role_allowed ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-300 bg-emerald-950/80 px-2.5 py-1 rounded-full border border-emerald-500/30">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> Allowed
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 bg-slate-900 px-2.5 py-1 rounded-full border border-slate-700">
                          <XCircle className="w-3.5 h-3.5 text-slate-400" /> Denied
                        </span>
                      )}
                    </td>

                    {/* User Override */}
                    <td className="px-5 py-3.5 text-center whitespace-nowrap">
                      {row.user_override === true ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-300 bg-indigo-950/80 px-2.5 py-1 rounded-full border border-indigo-500/40">
                          <CheckCircle2 className="w-3.5 h-3.5 text-indigo-400" /> Granted
                        </span>
                      ) : row.user_override === false ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-300 bg-rose-950/80 px-2.5 py-1 rounded-full border border-rose-500/40">
                          <XCircle className="w-3.5 h-3.5 text-rose-400" /> Revoked
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs text-[#9cbab6]">
                          <MinusCircle className="w-3.5 h-3.5" /> Inherited
                        </span>
                      )}
                    </td>

                    {/* Effective Status */}
                    <td className="px-5 py-3.5 text-center whitespace-nowrap">
                      {row.effective_allowed ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-bold bg-emerald-950/80 text-emerald-300 border border-emerald-500/40">
                          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                          ACTIVE
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-semibold bg-rose-950/80 text-rose-300/80 border border-rose-500/30">
                          <span className="w-2 h-2 rounded-full bg-rose-400" />
                          LOCKED
                        </span>
                      )}
                    </td>

                    {/* Granular Action Buttons */}
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => overrideMutation.mutate({ permissionId: row.permission_id, isAllowed: true })}
                          disabled={overrideMutation.isPending || row.user_override === true}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                            row.user_override === true
                              ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-400 cursor-default'
                              : 'bg-[#061e1c] hover:bg-[#164e48] text-emerald-300 border border-emerald-500/40'
                          }`}
                          title="Explicitly grant this permission to the user"
                        >
                          Grant
                        </button>

                        <button
                          onClick={() => overrideMutation.mutate({ permissionId: row.permission_id, isAllowed: false })}
                          disabled={overrideMutation.isPending || row.user_override === false}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                            row.user_override === false
                              ? 'bg-rose-950/80 text-rose-300 border border-rose-400 cursor-default'
                              : 'bg-[#061e1c] hover:bg-[#164e48] text-rose-300 border border-rose-500/40'
                          }`}
                          title="Explicitly revoke this permission from the user"
                        >
                          Revoke
                        </button>

                        <button
                          onClick={() => overrideMutation.mutate({ permissionId: row.permission_id, isAllowed: null })}
                          disabled={overrideMutation.isPending || row.user_override === null}
                          className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                            row.user_override === null
                              ? 'opacity-40 cursor-not-allowed text-[#9cbab6]'
                              : 'bg-[#061e1c] hover:bg-[#12423c] text-[#9cbab6] hover:text-[#e2f1ef] border border-[#164e48]'
                          }`}
                          title="Revert override and inherit role default"
                        >
                          Inherit
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── MODAL: CONFIRM RESET ALL DEFAULTS ─────────────────────────────────── */}
      {showResetConfirm && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-fade-in">
          <div className="bg-[#082321] border border-[#164e48] rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl text-[#e2f1ef]">
            <div className="flex items-center gap-3 text-amber-400">
              <RotateCcw className="w-6 h-6" />
              <h3 className="text-lg font-bold text-white">Reset All Permission Overrides?</h3>
            </div>
            <p className="text-sm text-[#9cbab6]">
              This will remove all <span className="text-white font-bold">{kpis.totalOverrides} custom overrides</span> for{' '}
              <span className="text-white font-bold">{selectedStaff?.fullName}</span>. The user will immediately inherit
              default permissions from their assigned role.
            </p>
            <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#164e48]">
              <button
                onClick={() => setShowResetConfirm(false)}
                className="px-4 py-2 border border-[#164e48] rounded-xl text-sm font-medium text-[#9cbab6] hover:bg-[#061e1c] hover:text-white"
              >
                Cancel
              </button>
              <button
                onClick={handleResetToDefaults}
                disabled={batchOverrideMutation.isPending}
                className="px-4 py-2 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold rounded-xl text-sm shadow-md"
              >
                {batchOverrideMutation.isPending ? 'Resetting...' : 'Yes, Reset Overrides'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          PRINTABLE TEMPLATE: User Privilege Matrix Policy Document
      ───────────────────────────────────────────────────────────── */}
      <div id="user-privilege-matrix-printable" className="hidden">
        <div style={{ fontFamily: 'Arial, sans-serif', color: '#000', padding: '15mm' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '2px solid #000', paddingBottom: '12px', marginBottom: '16px' }}>
            <div>
              <h1 style={{ fontSize: '20px', fontWeight: 'bold', margin: 0, textTransform: 'uppercase' }}>
                Baby Bloom (Pvt) Ltd
              </h1>
              <p style={{ margin: '2px 0', fontSize: '11px', color: '#444' }}>
                45/A Galle Road, Colombo 03, Sri Lanka &bull; Tel: +94 11 234 5678
              </p>
              <h2 style={{ fontSize: '14px', fontWeight: 'bold', margin: '8px 0 0', textTransform: 'uppercase', letterSpacing: '1px' }}>
                Staff Security Privilege Matrix & Access Control Policy
              </h2>
            </div>
            <div style={{ textAlign: 'right', fontSize: '11px' }}>
              <p style={{ margin: '2px 0' }}><strong>Employee:</strong> {selectedStaff?.fullName}</p>
              <p style={{ margin: '2px 0' }}><strong>Staff ID:</strong> {selectedStaff?.code || 'N/A'}</p>
              <p style={{ margin: '2px 0' }}><strong>Designation:</strong> {selectedStaff?.designation || 'Staff'}</p>
              <p style={{ margin: '2px 0' }}><strong>Branch:</strong> {selectedStaff?.branchName || 'Head Office'}</p>
              <p style={{ margin: '2px 0' }}><strong>Date Generated:</strong> {new Date().toLocaleString()}</p>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', background: '#f5f5f5', border: '1px solid #ddd', padding: '8px 12px', marginBottom: '16px', fontSize: '11px' }}>
            <div><strong>Total Rights:</strong> {kpis.total}</div>
            <div><strong>Active Rights:</strong> {kpis.allowed}</div>
            <div><strong>Restricted Rights:</strong> {kpis.denied}</div>
            <div><strong>Explicit Overrides:</strong> {kpis.totalOverrides}</div>
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10px', marginBottom: '24px' }}>
            <thead>
              <tr style={{ background: '#e5e5e5', borderBottom: '1.5px solid #000' }}>
                <th style={{ padding: '6px 4px', textAlign: 'left', width: '15%' }}>Module</th>
                <th style={{ padding: '6px 4px', textAlign: 'left', width: '25%' }}>Permission Right</th>
                <th style={{ padding: '6px 4px', textAlign: 'left', width: '25%' }}>Permission Key</th>
                <th style={{ padding: '6px 4px', textAlign: 'center', width: '12%' }}>Role Baseline</th>
                <th style={{ padding: '6px 4px', textAlign: 'center', width: '12%' }}>Override</th>
                <th style={{ padding: '6px 4px', textAlign: 'center', width: '11%' }}>Effective</th>
              </tr>
            </thead>
            <tbody>
              {filteredMatrix.map((r) => (
                <tr key={r.permission_id} style={{ borderBottom: '1px solid #eee' }}>
                  <td style={{ padding: '5px 4px', textTransform: 'capitalize' }}>{r.module}</td>
                  <td style={{ padding: '5px 4px', fontWeight: 'bold' }}>{r.name}</td>
                  <td style={{ padding: '5px 4px', fontFamily: 'monospace' }}>{r.permission_key}</td>
                  <td style={{ padding: '5px 4px', textAlign: 'center' }}>{r.role_allowed ? 'ALLOWED' : 'DENIED'}</td>
                  <td style={{ padding: '5px 4px', textAlign: 'center' }}>
                    {r.user_override === true ? 'GRANTED' : r.user_override === false ? 'REVOKED' : 'INHERITED'}
                  </td>
                  <td style={{ padding: '5px 4px', textAlign: 'center', fontWeight: 'bold', color: r.effective_allowed ? '#047857' : '#b91c1c' }}>
                    {r.effective_allowed ? 'ACTIVE' : 'LOCKED'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '48px', paddingTop: '16px', fontSize: '11px' }}>
            <div style={{ textAlign: 'center', width: '28%', borderTop: '1px dashed #000', paddingTop: '4px' }}>
              Prepared By (IT Security Admin)
            </div>
            <div style={{ textAlign: 'center', width: '28%', borderTop: '1px dashed #000', paddingTop: '4px' }}>
              Approved By (Head of Operations / CFO)
            </div>
            <div style={{ textAlign: 'center', width: '28%', borderTop: '1px dashed #000', paddingTop: '4px' }}>
              Employee Signature & Date
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
export default SecurityMatrixPage
