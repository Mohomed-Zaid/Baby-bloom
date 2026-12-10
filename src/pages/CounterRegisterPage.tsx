import React, { useState, useMemo, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  Building2,
  Store,
  Monitor,
  PlusCircle,
  Lock,
  Unlock,
  Play,
  SquareCheck,
  DollarSign,
  RefreshCw,
  ExternalLink,
  Download,
  AlertCircle,
  CheckCircle2,
  Clock,
  History,
  X,
  User,
  Receipt,
  Printer,
  Eye,
  Edit2,
  Trash2,
  Search,
  Filter,
  Sparkles,
  MapPin,
  Phone,
  Mail,
  LayoutGrid,
  List,
} from 'lucide-react'
import {
  listBranches,
  createBranch,
  updateBranch,
  deleteBranch,
  toggleBranchActive,
} from '../services/branches'
import {
  fetchPosRegisters,
  createPosRegister,
  updatePosRegister,
  deletePosRegister,
  fetchActiveShift,
  openPosShift,
  closePosShiftService,
  toggleRegisterLock,
  fetchRecentShifts,
  fetchStaffUsersForPrivilegeMatrix,
} from '../services/adminService'
import type { Branch } from '../types/domain'
import type { PosRegister } from '../types/admin'

const formatCurrency = (val: number) => {
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val || 0)
}

const formatDateTime = (iso?: string | null) => {
  if (!iso) return '—'
  const d = new Date(iso)
  return isNaN(d.getTime())
    ? iso
    : d.toLocaleString('en-US', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
}

// ── Top Governance & Administration Sub-Navigation Hub (10 Modules) ───────────
const SUB_MODULES = [
  { label: 'Staff Details & Directory', path: '/admin/staff' },
  { label: 'User Privilege Matrix', path: '/admin/security' },
  { label: 'Security Audit Trail', path: '/admin/audit-trail' },
  { label: 'Branch & Shift Admin', path: '/admin/counters', active: true },
  { label: 'Chart of Accounts', path: '/chart-of-accounts' },
  { label: 'General Ledger', path: '/finance/general-ledger' },
  { label: 'Journal Entries', path: '/finance/journals' },
  { label: 'Cash Book (GL 1010)', path: '/finance/cash-book' },
  { label: 'Bank Book (GL 1020)', path: '/finance/bank-book' },
  { label: 'Bank Reconciliation', path: '/finance/bank-reconciliation' },
]

export const CounterRegisterPage: React.FC = () => {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  // ── Global Toast ────────────────────────────────────────────────────────────
  const [toast, setToast] = useState<{ message: string; isError?: boolean } | null>(null)
  const notify = (message: string, isError = false) => {
    setToast({ message, isError })
    setTimeout(() => setToast(null), 3500)
  }

  // ── Tab Management ──────────────────────────────────────────────────────────
  const [activeTab, setActiveTab] = useState<'branches' | 'terminals' | 'history'>('branches')

  // ── Tab 1: Branches State ───────────────────────────────────────────────────
  const [branchSearch, setBranchSearch] = useState('')
  const [branchStatusFilter, setBranchStatusFilter] = useState<'all' | 'active' | 'inactive'>('all')
  const [branchViewMode, setBranchViewMode] = useState<'table' | 'cards'>('cards')
  const [selectedBranchDossier, setSelectedBranchDossier] = useState<Branch | null>(null)
  const [isBranchModalOpen, setIsBranchModalOpen] = useState(false)
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null)
  const [branchToDelete, setBranchToDelete] = useState<Branch | null>(null)

  // Branch Form Fields
  const [branchCode, setBranchCode] = useState('')
  const [branchName, setBranchName] = useState('')
  const [branchCity, setBranchCity] = useState('')
  const [branchAddress, setBranchAddress] = useState('')
  const [branchPhone, setBranchPhone] = useState('')
  const [branchEmail, setBranchEmail] = useState('')
  const [branchInvoicePrefix, setBranchInvoicePrefix] = useState('')
  const [branchIsHeadOffice, setBranchIsHeadOffice] = useState(false)
  const [branchIsActive, setBranchIsActive] = useState(true)

  // ── Tab 2: POS Terminals & Live Shift State ──────────────────────────────────
  const [terminalBranchFilter, setTerminalBranchFilter] = useState<string>('')
  const [terminalSearch, setTerminalSearch] = useState('')
  const [selectedRegister, setSelectedRegister] = useState<PosRegister | null>(null)
  const [isCreatingRegister, setIsCreatingRegister] = useState(false)
  const [editingRegister, setEditingRegister] = useState<PosRegister | null>(null)
  const [registerToDelete, setRegisterToDelete] = useState<PosRegister | null>(null)

  // Open Shift Form States
  const [openingBalance, setOpeningBalance] = useState<number>(5000)
  const [selectedCashierId, setSelectedCashierId] = useState<string>('')
  const [openShiftNotes, setOpenShiftNotes] = useState('')

  // Close Shift Form States
  const [closingActual, setClosingActual] = useState<string>('')
  const [closeShiftNotes, setCloseShiftNotes] = useState('')

  // Create/Edit Register Form States
  const [regBranchId, setRegBranchId] = useState('')
  const [regCode, setRegCode] = useState('')
  const [regName, setRegName] = useState('')

  // ── Tab 3: Shift History State ──────────────────────────────────────────────
  const [historySearch, setHistorySearch] = useState('')
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'all' | 'open' | 'closed' | 'balanced' | 'variance'>('all')

  // ── Queries ─────────────────────────────────────────────────────────────────
  const {
    data: branches = [],
    isLoading: loadingBranches,
    isFetching: fetchingBranches,
    refetch: refetchBranches,
  } = useQuery({
    queryKey: ['branches-register'],
    queryFn: () => listBranches(),
    staleTime: 0,
    refetchOnMount: 'always',
  })

  const { data: staffList = [] } = useQuery({
    queryKey: ['staff-lookup-for-shifts'],
    queryFn: () => fetchStaffUsersForPrivilegeMatrix(),
    staleTime: 0,
    refetchOnMount: 'always',
  })

  const {
    data: registers = [],
    isLoading: loadingRegisters,
    isFetching: fetchingRegisters,
    refetch: refetchRegisters,
  } = useQuery({
    queryKey: ['pos-registers', terminalBranchFilter],
    queryFn: () => fetchPosRegisters(terminalBranchFilter || undefined),
    staleTime: 0,
    refetchOnMount: 'always',
  })

  // Automatically pick cashier if empty
  useEffect(() => {
    if (!selectedCashierId && staffList.length > 0) {
      const nextCashier = staffList[0]?.value || ''
      if (nextCashier) {
        void Promise.resolve().then(() => setSelectedCashierId(nextCashier))
      }
    }
  }, [staffList, selectedCashierId])

  // Automatically select first register if none selected
  useEffect(() => {
    if (!selectedRegister && registers.length > 0) {
      const nextReg = registers[0] || null
      void Promise.resolve().then(() => setSelectedRegister(nextReg))
    } else if (selectedRegister) {
      const refreshed = registers.find((r) => r.id === selectedRegister.id)
      if (refreshed && refreshed !== selectedRegister) {
        void Promise.resolve().then(() => setSelectedRegister(refreshed))
      }
    }
  }, [registers, selectedRegister])

  // ── Load Active Shift for Selected Register ─────────────────────────────────
  const {
    data: activeShift,
    isLoading: loadingShift,
    refetch: refetchShift,
  } = useQuery({
    queryKey: ['pos-shift-active', selectedRegister?.id],
    queryFn: () => fetchActiveShift(selectedRegister!.id),
    enabled: !!selectedRegister,
    staleTime: 0,
    refetchOnMount: 'always',
  })

  // Pre-fill closing balance with expected whenever shift loads
  useEffect(() => {
    void Promise.resolve().then(() => {
      if (activeShift) {
        const expected = (activeShift.opening_balance || 0) + (activeShift.cash_sales || 0)
        setClosingActual(expected.toFixed(2))
      } else {
        setClosingActual('')
      }
    })
  }, [activeShift])

  // ── Load Shift History ──────────────────────────────────────────────────────
  const {
    data: recentShifts = [],
    isLoading: loadingHistory,
    refetch: refetchHistory,
  } = useQuery({
    queryKey: ['pos-shift-history', terminalBranchFilter],
    queryFn: () => fetchRecentShifts(terminalBranchFilter || undefined, 60),
    staleTime: 0,
    refetchOnMount: 'always',
  })

  // ── Live Calculation: Expected & Variance ───────────────────────────────────
  const expectedDrawerBalance = useMemo(() => {
    if (!activeShift) return 0
    return (activeShift.opening_balance || 0) + (activeShift.cash_sales || 0)
  }, [activeShift])

  const countedVariance = useMemo(() => {
    const act = parseFloat(closingActual)
    if (isNaN(act)) return 0
    return act - expectedDrawerBalance
  }, [closingActual, expectedDrawerBalance])

  // ── Mutations: Branches ─────────────────────────────────────────────────────
  const branchSaveMutation = useMutation({
    mutationFn: async () => {
      if (!branchCode.trim() || !branchName.trim()) {
        throw new Error('Branch Code and Branch Name are required')
      }
      if (editingBranch) {
        return await updateBranch(editingBranch.id, {
          code: branchCode,
          name: branchName,
          city: branchCity,
          address: branchAddress,
          phone: branchPhone,
          email: branchEmail,
          invoice_prefix: branchInvoicePrefix,
          is_head_office: branchIsHeadOffice,
          is_active: branchIsActive,
        })
      } else {
        return await createBranch({
          code: branchCode,
          name: branchName,
          city: branchCity,
          address: branchAddress,
          phone: branchPhone,
          email: branchEmail,
          invoice_prefix: branchInvoicePrefix,
          is_head_office: branchIsHeadOffice,
          is_active: branchIsActive,
        })
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['branches-register'] })
      setIsBranchModalOpen(false)
      setEditingBranch(null)
      notify(editingBranch ? 'Branch profile updated successfully' : 'New branch outlet created successfully')
    },
    onError: (err: Error) => {
      notify(err.message || 'Failed to save branch profile', true)
    },
  })

  const branchToggleMutation = useMutation({
    mutationFn: toggleBranchActive,
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['branches-register'] })
      notify(`Branch ${updated.name} is now ${updated.is_active ? 'Active' : 'Inactive'}`)
    },
    onError: (err: Error) => notify(err.message || 'Failed to toggle branch status', true),
  })

  const branchDeleteMutation = useMutation({
    mutationFn: deleteBranch,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['branches-register'] })
      setBranchToDelete(null)
      notify('Branch outlet removed successfully')
    },
    onError: (err: Error) => notify(err.message || 'Failed to delete branch', true),
  })

  // ── Mutations: POS Registers ────────────────────────────────────────────────
  const createRegisterMutation = useMutation({
    mutationFn: createPosRegister,
    onSuccess: (newReg) => {
      queryClient.invalidateQueries({ queryKey: ['pos-registers'] })
      setIsCreatingRegister(false)
      setRegCode('')
      setRegName('')
      setSelectedRegister(newReg)
      notify('Counter register terminal created successfully!')
    },
    onError: (err: Error) => notify(err.message || 'Failed to create register', true),
  })

  const updateRegisterMutation = useMutation({
    mutationFn: async () => {
      if (!editingRegister) return
      return await updatePosRegister(editingRegister.id, {
        name: regName.trim(),
        register_code: regCode.trim().toUpperCase(),
        branch_id: regBranchId,
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pos-registers'] })
      setEditingRegister(null)
      notify('Register terminal updated successfully')
    },
    onError: (err: Error) => notify(err.message || 'Failed to update register', true),
  })

  const deleteRegisterMutation = useMutation({
    mutationFn: deletePosRegister,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pos-registers'] })
      if (selectedRegister?.id === registerToDelete?.id) {
        setSelectedRegister(null)
      }
      setRegisterToDelete(null)
      notify('Counter register deleted')
    },
    onError: (err: Error) => notify(err.message || 'Failed to delete register', true),
  })

  const lockToggleMutation = useMutation({
    mutationFn: async ({ registerId, isLocked }: { registerId: string; isLocked: boolean }) => {
      await toggleRegisterLock(registerId, isLocked)
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['pos-registers'] })
      notify(variables.isLocked ? 'Counter locked.' : 'Counter unlocked and available!')
    },
    onError: (err: Error) => notify(err.message || 'Failed to toggle register lock', true),
  })

  // ── Mutations: Shifts ───────────────────────────────────────────────────────
  const openShiftMutation = useMutation({
    mutationFn: async () => {
      if (!selectedRegister) return
      const cashierId = selectedCashierId || staffList[0]?.value || '00000000-0000-0000-0000-000000000000'
      await openPosShift(
        { register_id: selectedRegister.id, opening_balance: openingBalance, notes: openShiftNotes || undefined },
        cashierId,
        selectedRegister.branch_id
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pos-shift-active', selectedRegister?.id] })
      queryClient.invalidateQueries({ queryKey: ['pos-registers'] })
      queryClient.invalidateQueries({ queryKey: ['pos-shift-history'] })
      queryClient.invalidateQueries({ queryKey: ['audit-trail'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] })
      setOpenShiftNotes('')
      queryClient.invalidateQueries({ queryKey: ['cashier-open-shift'] })
      queryClient.invalidateQueries({ queryKey: ['active-pos-shift'] })
      notify('Register shift session opened successfully!')
    },
    onError: (err: Error) => notify(err.message || 'Failed to open shift', true),
  })

  const closeShiftMutation = useMutation({
    mutationFn: async () => {
      if (!activeShift) return
      const actualVal = parseFloat(closingActual)
      if (isNaN(actualVal) || actualVal < 0) {
        throw new Error('Please enter a valid closing drawer cash count')
      }
      return await closePosShiftService({
        shift_id: activeShift.id,
        closing_balance_actual: actualVal,
        notes: closeShiftNotes || undefined,
      })
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['pos-shift-active', selectedRegister?.id] })
      queryClient.invalidateQueries({ queryKey: ['pos-registers'] })
      queryClient.invalidateQueries({ queryKey: ['pos-shift-history'] })
      queryClient.invalidateQueries({ queryKey: ['audit-trail'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] })
      setCloseShiftNotes('')
      queryClient.invalidateQueries({ queryKey: ['cashier-open-shift'] })
      queryClient.invalidateQueries({ queryKey: ['active-pos-shift'] })
      setClosingActual('')
      if (res) {
        notify(
          `Shift closed! Expected: LKR ${formatCurrency(res.expected)} | Actual: LKR ${formatCurrency(
            res.actual
          )} | Variance: LKR ${formatCurrency(res.variance)}`
        )
      } else {
        notify('Shift session closed and drawer reconciled!')
      }
    },
    onError: (err: Error) => notify(err.message || 'Failed to close shift session', true),
  })

  // ── KPI Summary Calculations ────────────────────────────────────────────────
  const kpis = useMemo(() => {
    const totalBranches = branches.length
    const headOfficeCount = branches.filter((b) => b.is_head_office).length
    const activeBranches = branches.filter((b) => b.is_active).length

    const totalRegisters = registers.length
    const activeRegisters = registers.filter((r) => !r.is_locked && r.is_active).length
    const lockedRegisters = registers.filter((r) => r.is_locked).length

    const openShifts = recentShifts.filter((s) => s.status === 'open')
    const activeFloat = openShifts.reduce((sum, s) => sum + (s.opening_balance || 0), 0)
    const todayCashSales = openShifts.reduce((sum, s) => sum + (s.cash_sales || 0), 0)
    const todayCardSales = openShifts.reduce((sum, s) => sum + (s.card_sales || 0), 0)
    const todayChequeSales = openShifts.reduce((sum, s) => sum + (s.cheque_sales || 0), 0)
    const todayTotalCollections = todayCashSales + todayCardSales + todayChequeSales

    return {
      totalBranches,
      headOfficeCount,
      activeBranches,
      totalRegisters,
      activeRegisters,
      lockedRegisters,
      openShiftCount: openShifts.length,
      activeFloat,
      todayTotalCollections,
      todayCashSales,
      todayCardSales,
      todayChequeSales,
    }
  }, [branches, registers, recentShifts])

  // ── Filtered Branches ───────────────────────────────────────────────────────
  const filteredBranches = useMemo(() => {
    return branches.filter((b) => {
      const matchSearch =
        !branchSearch.trim() ||
        b.name.toLowerCase().includes(branchSearch.toLowerCase()) ||
        b.code.toLowerCase().includes(branchSearch.toLowerCase()) ||
        (b.city && b.city.toLowerCase().includes(branchSearch.toLowerCase())) ||
        (b.address && b.address.toLowerCase().includes(branchSearch.toLowerCase()))
      const matchStatus =
        branchStatusFilter === 'all' ||
        (branchStatusFilter === 'active' && b.is_active) ||
        (branchStatusFilter === 'inactive' && !b.is_active)
      return matchSearch && matchStatus
    })
  }, [branches, branchSearch, branchStatusFilter])

  // ── Filtered Registers ──────────────────────────────────────────────────────
  const filteredRegisters = useMemo(() => {
    return registers.filter((r) => {
      const matchSearch =
        !terminalSearch.trim() ||
        r.name.toLowerCase().includes(terminalSearch.toLowerCase()) ||
        r.register_code.toLowerCase().includes(terminalSearch.toLowerCase())
      return matchSearch
    })
  }, [registers, terminalSearch])

  // ── Filtered Shift History ──────────────────────────────────────────────────
  const filteredHistory = useMemo(() => {
    return recentShifts.filter((s) => {
      const q = historySearch.toLowerCase()
      const matchSearch =
        !historySearch.trim() ||
        (s.register_name && s.register_name.toLowerCase().includes(q)) ||
        (s.cashier_name && s.cashier_name.toLowerCase().includes(q)) ||
        (s.notes && s.notes.toLowerCase().includes(q))

      const variance = s.closing_balance_actual - s.closing_balance_expected
      const matchStatus =
        historyStatusFilter === 'all' ||
        (historyStatusFilter === 'open' && s.status === 'open') ||
        (historyStatusFilter === 'closed' && s.status === 'closed') ||
        (historyStatusFilter === 'balanced' && s.status === 'closed' && variance === 0) ||
        (historyStatusFilter === 'variance' && s.status === 'closed' && variance !== 0)

      return matchSearch && matchStatus
    })
  }, [recentShifts, historySearch, historyStatusFilter])

  // ── Export Branches to CSV ──────────────────────────────────────────────────
  const handleExportBranchesCsv = () => {
    if (filteredBranches.length === 0) {
      notify('No branches to export', true)
      return
    }
    const headers = [
      'Branch Code',
      'Branch Name',
      'City',
      'Address',
      'Phone',
      'Email',
      'Invoice Prefix',
      'Head Office',
      'Status',
      'Created At',
    ]
    const rows = filteredBranches.map((b) => [
      `"${b.code}"`,
      `"${b.name.replace(/"/g, '""')}"`,
      `"${b.city || ''}"`,
      `"${(b.address || '').replace(/"/g, '""')}"`,
      `"${b.phone || ''}"`,
      `"${b.email || ''}"`,
      `"${b.invoice_prefix || ''}"`,
      b.is_head_office ? 'YES' : 'NO',
      b.is_active ? 'ACTIVE' : 'INACTIVE',
      b.created_at || '',
    ])
    const csvContent =
      'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((e) => e.join(','))].join('\n')
    const encodedUri = encodeURI(csvContent)
    const link = document.createElement('a')
    link.setAttribute('href', encodedUri)
    link.setAttribute('download', `branch_network_registry_${new Date().toISOString().slice(0, 10)}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    notify('Branch network registry exported to CSV')
  }

  // ── Export Shift History to CSV ─────────────────────────────────────────────
  const handleExportHistoryCsv = () => {
    if (filteredHistory.length === 0) {
      notify('No shift history to export', true)
      return
    }
    const headers = [
      'Register',
      'Cashier',
      'Opened At',
      'Closed At',
      'Opening Float (LKR)',
      'Cash Sales (LKR)',
      'Card Sales (LKR)',
      'Cheque Sales (LKR)',
      'Expected (LKR)',
      'Actual Counted (LKR)',
      'Variance (LKR)',
      'Status',
      'Notes',
    ]
    const rows = filteredHistory.map((s) => [
      `"${s.register_name || ''}"`,
      `"${s.cashier_name || ''}"`,
      s.opened_at,
      s.closed_at || '',
      s.opening_balance.toFixed(2),
      s.cash_sales.toFixed(2),
      s.card_sales.toFixed(2),
      (s.cheque_sales || 0).toFixed(2),
      s.closing_balance_expected.toFixed(2),
      s.closing_balance_actual.toFixed(2),
      (s.closing_balance_actual - s.closing_balance_expected).toFixed(2),
      s.status,
      `"${(s.notes || '').replace(/"/g, '""')}"`,
    ])

    const csvContent =
      'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((e) => e.join(','))].join('\n')
    const encodedUri = encodeURI(csvContent)
    const link = document.createElement('a')
    link.setAttribute('href', encodedUri)
    link.setAttribute('download', `pos_shift_audit_register_${new Date().toISOString().slice(0, 10)}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    notify('Shift reconciliation history exported to CSV')
  }

  // ── Print Triggers ──────────────────────────────────────────────────────────
  const handlePrintBranches = () => {
    window.print()
  }

  const handlePrintShifts = () => {
    window.print()
  }

  // ── Modal Open Handlers ─────────────────────────────────────────────────────
  const handleOpenNewBranchModal = () => {
    setEditingBranch(null)
    setBranchCode(`BR-0${branches.length + 1}`)
    setBranchName('')
    setBranchCity('')
    setBranchAddress('')
    setBranchPhone('+94 ')
    setBranchEmail('')
    setBranchInvoicePrefix(`INV-BR0${branches.length + 1}`)
    setBranchIsHeadOffice(branches.length === 0)
    setBranchIsActive(true)
    setIsBranchModalOpen(true)
  }

  const handleOpenEditBranchModal = (b: Branch) => {
    setEditingBranch(b)
    setBranchCode(b.code)
    setBranchName(b.name)
    setBranchCity(b.city || '')
    setBranchAddress(b.address || '')
    setBranchPhone(b.phone || '')
    setBranchEmail(b.email || '')
    setBranchInvoicePrefix(b.invoice_prefix || '')
    setBranchIsHeadOffice(b.is_head_office)
    setBranchIsActive(b.is_active)
    setIsBranchModalOpen(true)
  }

  const handleOpenNewRegisterModal = () => {
    setEditingRegister(null)
    setRegBranchId(terminalBranchFilter || branches[0]?.id || '')
    setRegCode(`REG-0${registers.length + 1}`)
    setRegName(`Checkout Terminal #${registers.length + 1}`)
    setIsCreatingRegister(true)
  }

  const handleOpenEditRegisterModal = (r: PosRegister) => {
    setEditingRegister(r)
    setRegBranchId(r.branch_id)
    setRegCode(r.register_code)
    setRegName(r.name)
  }

  return (
    <div
      className="min-h-screen text-[#e2f1ef] p-6 space-y-6"
      style={{
        background: 'radial-gradient(circle at 50% 20%, #0e3b37 0%, #082321 55%, #031413 100%)',
      }}
    >
      {/* ── TOAST NOTIFICATION ──────────────────────────────────────────────── */}
      {toast && (
        <div
          className={`fixed top-4 right-4 z-50 px-4 py-3 rounded-xl border shadow-xl flex items-center gap-3 transition-all duration-300 ${
            toast.isError
              ? 'bg-[#1e0a0f] border-[#5e1624] text-[#f43f5e]'
              : 'bg-[#062320] border-[#164e48] text-[#38d4c5]'
          }`}
        >
          {toast.isError ? <AlertCircle className="w-5 h-5 shrink-0" /> : <CheckCircle2 className="w-5 h-5 shrink-0" />}
          <span className="text-sm font-medium">{toast.message}</span>
        </div>
      )}

      {/* ── TOP GOVERNANCE SUB-NAVIGATION HUB (10 MODULES) ──────────────────── */}
      <div className="no-print bg-[#061e1c]/90 border border-[#164e48] rounded-xl p-2.5 backdrop-blur-md shadow-md">
        <div className="flex items-center justify-between gap-3 overflow-x-auto scrollbar-thin scrollbar-thumb-[#164e48]">
          <div className="flex items-center gap-1.5 shrink-0">
            <Sparkles className="w-4 h-4 text-[#38d4c5] ml-2" />
            <span className="text-xs uppercase tracking-wider font-bold text-[#7aa5a0] mr-2">
              Governance & Admin Hub
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {SUB_MODULES.map((mod) => (
              <button
                key={mod.path}
                onClick={() => navigate(mod.path)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all flex items-center gap-1.5 ${
                  mod.active
                    ? 'bg-[#12423c] text-[#38d4c5] border border-[#38d4c5]/40 shadow-sm shadow-[#38d4c5]/20'
                    : 'text-[#a0c4c0] hover:text-white hover:bg-[#0a2e2a] border border-transparent'
                }`}
              >
                {mod.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ── TOP HEADER ──────────────────────────────────────────────────────── */}
      <div className="no-print flex flex-col md:flex-row items-start md:items-center justify-between gap-4 border-b border-[#164e48] pb-6">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-[#0a2f2b] border border-[#164e48] rounded-xl text-[#38d4c5] shadow-inner">
            <Building2 className="w-8 h-8" />
          </div>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold tracking-tight text-white">
                Branch Register & Shift Administration
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#113e3a] text-[#38d4c5] border border-[#164e48]">
                Store Outlets & Shift Governance
              </span>
            </div>
            <p className="text-sm text-[#7aa5a0] mt-0.5">
              Multi-outlet retail branch network, POS counter terminal registry, cashier shift floats, and real-time cash drawer reconciliation
            </p>
          </div>
        </div>

        {/* Global Action Buttons */}
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => {
              refetchBranches()
              refetchRegisters()
              refetchShift()
              refetchHistory()
            }}
            disabled={fetchingBranches || fetchingRegisters}
            className="flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium rounded-lg bg-[#0c2e2a] hover:bg-[#12423c] border border-[#164e48] text-[#a0c4c0] transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${fetchingBranches || fetchingRegisters ? 'animate-spin text-[#38d4c5]' : ''}`} />
            Refresh
          </button>

          <button
            onClick={() => navigate('/sales/pos')}
            className="flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium rounded-lg bg-[#0c2e2a] hover:bg-[#12423c] border border-[#164e48] text-[#38d4c5] transition-colors"
          >
            <ExternalLink className="w-4 h-4" />
            POS Invoice
          </button>

          <button
            onClick={() => navigate('/pos/shift')}
            className="flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium rounded-lg bg-[#0c2e2a] hover:bg-[#12423c] border border-[#164e48] text-[#38d4c5] transition-colors"
          >
            <ExternalLink className="w-4 h-4" />
            Cash Drawer
          </button>

          {activeTab === 'branches' ? (
            <button
              onClick={handleOpenNewBranchModal}
              className="flex items-center gap-1.5 px-4 py-2 text-sm font-bold rounded-lg bg-[#38d4c5] hover:bg-[#2bc4b5] text-[#031413] transition-all shadow-md shadow-[#38d4c5]/20"
            >
              <PlusCircle className="w-4 h-4" />
              Add Branch Outlet
            </button>
          ) : (
            <button
              onClick={handleOpenNewRegisterModal}
              className="flex items-center gap-1.5 px-4 py-2 text-sm font-bold rounded-lg bg-[#38d4c5] hover:bg-[#2bc4b5] text-[#031413] transition-all shadow-md shadow-[#38d4c5]/20"
            >
              <PlusCircle className="w-4 h-4" />
              Add POS Counter
            </button>
          )}
        </div>
      </div>

      {/* ── KPI METRICS CARDS (5 EXECUTIVE TILES) ───────────────────────────── */}
      <div className="no-print grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {/* 1. Branch Network Outlets */}
        <div className="bg-[#061e1c]/80 border border-[#164e48] rounded-xl p-4 shadow-sm backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-wider font-semibold text-[#7aa5a0]">Branch Network</span>
            <div className="p-2 rounded-lg bg-[#0a2f2b] text-[#38d4c5]">
              <Store className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <span className="text-2xl font-mono font-bold text-white tracking-tight">
              {kpis.totalBranches}
            </span>
          </div>
          <div className="text-xs text-[#7aa5a0] mt-1.5 flex justify-between">
            <span className="text-emerald-400 font-semibold">{kpis.activeBranches} Active</span>
            <span className="text-amber-300 font-mono">{kpis.headOfficeCount} HQ</span>
          </div>
        </div>

        {/* 2. POS Terminals */}
        <div className="bg-[#061e1c]/80 border border-[#164e48] rounded-xl p-4 shadow-sm backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-wider font-semibold text-[#7aa5a0]">POS Counters</span>
            <div className="p-2 rounded-lg bg-[#0a2f2b] text-[#38d4c5]">
              <Monitor className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <span className="text-2xl font-mono font-bold text-white tracking-tight">
              {kpis.totalRegisters}
            </span>
          </div>
          <div className="text-xs text-[#7aa5a0] mt-1.5 flex justify-between">
            <span className="text-emerald-400 font-semibold">{kpis.activeRegisters} Online</span>
            <span className="text-rose-400">{kpis.lockedRegisters} Locked</span>
          </div>
        </div>

        {/* 3. Active Shift Sessions */}
        <div className="bg-[#061e1c]/80 border border-[#164e48] rounded-xl p-4 shadow-sm backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-wider font-semibold text-[#7aa5a0]">Active Shifts</span>
            <div className="p-2 rounded-lg bg-[#0a2f2b] text-emerald-400">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <span className="text-2xl font-mono font-bold text-emerald-400 tracking-tight flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
              {kpis.openShiftCount} Live
            </span>
          </div>
          <div className="text-xs text-[#7aa5a0] mt-1.5">
            Drawers unsealed & operating
          </div>
        </div>

        {/* 4. Deployed Vault Float */}
        <div className="bg-[#061e1c]/80 border border-[#164e48] rounded-xl p-4 shadow-sm backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-wider font-semibold text-[#7aa5a0]">Deployed Float</span>
            <div className="p-2 rounded-lg bg-[#0a2f2b] text-amber-400">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <span className="text-xl font-mono font-bold text-white tracking-tight">
              LKR {formatCurrency(kpis.activeFloat)}
            </span>
          </div>
          <div className="text-xs text-[#7aa5a0] mt-1.5">
            Issued opening drawer cash
          </div>
        </div>

        {/* 5. Live Collections */}
        <div className="bg-[#061e1c]/80 border border-[#164e48] rounded-xl p-4 shadow-sm backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-wider font-semibold text-[#7aa5a0]">Live Collections</span>
            <div className="p-2 rounded-lg bg-[#0a2f2b] text-[#38d4c5]">
              <Receipt className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <span className="text-xl font-mono font-bold text-[#38d4c5] tracking-tight">
              LKR {formatCurrency(kpis.todayTotalCollections)}
            </span>
          </div>
          <div className="text-xs text-[#7aa5a0] mt-1.5 flex justify-between">
            <span>Cash: {formatCurrency(kpis.todayCashSales)}</span>
            <span>Card: {formatCurrency(kpis.todayCardSales)}</span>
          </div>
        </div>
      </div>

      {/* ── TABS NAVIGATION (3 COMPREHENSIVE TABS) ───────────────────────────── */}
      <div className="no-print flex items-center justify-between border-b border-[#164e48] pb-1">
        <div className="flex items-center gap-2">
          {/* Tab 1: Store Branches */}
          <button
            onClick={() => setActiveTab('branches')}
            className={`px-4 py-2.5 text-sm font-semibold rounded-t-lg flex items-center gap-2 border-b-2 transition-all ${
              activeTab === 'branches'
                ? 'border-[#38d4c5] text-[#38d4c5] bg-[#0c2e2a]/50'
                : 'border-transparent text-[#7aa5a0] hover:text-white'
            }`}
          >
            <Store className="w-4 h-4" />
            Branch Network Register
            <span className="px-2 py-0.5 text-xs rounded-full bg-[#113e3a] text-[#38d4c5] font-mono">
              {branches.length}
            </span>
          </button>

          {/* Tab 2: POS Terminals & Live Shifts */}
          <button
            onClick={() => setActiveTab('terminals')}
            className={`px-4 py-2.5 text-sm font-semibold rounded-t-lg flex items-center gap-2 border-b-2 transition-all ${
              activeTab === 'terminals'
                ? 'border-[#38d4c5] text-[#38d4c5] bg-[#0c2e2a]/50'
                : 'border-transparent text-[#7aa5a0] hover:text-white'
            }`}
          >
            <Monitor className="w-4 h-4" />
            POS Counters & Live Shift
            <span className="px-2 py-0.5 text-xs rounded-full bg-[#113e3a] text-[#38d4c5] font-mono">
              {registers.length}
            </span>
          </button>

          {/* Tab 3: Shift History */}
          <button
            onClick={() => setActiveTab('history')}
            className={`px-4 py-2.5 text-sm font-semibold rounded-t-lg flex items-center gap-2 border-b-2 transition-all ${
              activeTab === 'history'
                ? 'border-[#38d4c5] text-[#38d4c5] bg-[#0c2e2a]/50'
                : 'border-transparent text-[#7aa5a0] hover:text-white'
            }`}
          >
            <History className="w-4 h-4" />
            Shift Reconciliation Audit
            <span className="px-2 py-0.5 text-xs rounded-full bg-[#113e3a] text-[#38d4c5] font-mono">
              {recentShifts.length}
            </span>
          </button>
        </div>

        {/* Secondary context buttons based on active tab */}
        <div className="flex items-center gap-2">
          {activeTab === 'branches' && (
            <>
              <button
                onClick={handleExportBranchesCsv}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#0c2e2a] hover:bg-[#12423c] border border-[#164e48] text-[#a0c4c0] transition-colors"
                title="Export Branches to CSV"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
              <button
                onClick={handlePrintBranches}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#0c2e2a] hover:bg-[#12423c] border border-[#164e48] text-[#a0c4c0] transition-colors"
                title="Print Branch Directory"
              >
                <Printer className="w-3.5 h-3.5" />
                Print A4
              </button>
            </>
          )}

          {activeTab === 'history' && (
            <>
              <button
                onClick={handleExportHistoryCsv}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#0c2e2a] hover:bg-[#12423c] border border-[#164e48] text-[#a0c4c0] transition-colors"
                title="Export Shift Audit to CSV"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
              <button
                onClick={handlePrintShifts}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#0c2e2a] hover:bg-[#12423c] border border-[#164e48] text-[#a0c4c0] transition-colors"
                title="Print Shift Reconciliation Sheet"
              >
                <Printer className="w-3.5 h-3.5" />
                Print A4
              </button>
            </>
          )}
        </div>
      </div>

      {/* ═══════════════════════════════════════════════════════════════════════
          TAB 1: STORE BRANCHES & OUTLETS REGISTER
          ═══════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'branches' && (
        <div className="no-print space-y-4">
          {/* Sub-Header & Filters */}
          <div className="bg-[#061e1c]/80 border border-[#164e48] rounded-xl p-4 flex flex-wrap items-center justify-between gap-4 backdrop-blur-md">
            <div className="flex flex-wrap items-center gap-3">
              {/* Search Bar */}
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#7aa5a0]" />
                <input
                  type="text"
                  value={branchSearch}
                  onChange={(e) => setBranchSearch(e.target.value)}
                  placeholder="Search by code, branch name, or city..."
                  className="pl-9 pr-3.5 py-1.5 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-xs text-white placeholder-[#7aa5a0] focus:outline-none focus:ring-1 focus:ring-[#38d4c5] w-72"
                />
              </div>

              {/* Status Filter */}
              <div className="flex items-center gap-1.5 text-xs">
                <Filter className="w-3.5 h-3.5 text-[#7aa5a0]" />
                <select
                  value={branchStatusFilter}
                  onChange={(e) => setBranchStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
                  className="px-2.5 py-1.5 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#38d4c5]"
                >
                  <option value="all">All Outlets</option>
                  <option value="active">Active Only</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            </div>

            {/* View Mode Toggle */}
            <div className="flex items-center gap-2">
              <span className="text-xs text-[#7aa5a0]">View:</span>
              <div className="flex items-center bg-[#0c2e2a] p-1 rounded-lg border border-[#164e48]">
                <button
                  onClick={() => setBranchViewMode('cards')}
                  className={`p-1.5 rounded ${
                    branchViewMode === 'cards'
                      ? 'bg-[#12423c] text-[#38d4c5] shadow'
                      : 'text-[#7aa5a0] hover:text-white'
                  }`}
                  title="Card Grid View"
                >
                  <LayoutGrid className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setBranchViewMode('table')}
                  className={`p-1.5 rounded ${
                    branchViewMode === 'table'
                      ? 'bg-[#12423c] text-[#38d4c5] shadow'
                      : 'text-[#7aa5a0] hover:text-white'
                  }`}
                  title="Table Register View"
                >
                  <List className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {loadingBranches ? (
            <div className="p-16 text-center text-[#7aa5a0] bg-[#061e1c]/80 border border-[#164e48] rounded-xl">
              <RefreshCw className="w-8 h-8 animate-spin mx-auto text-[#38d4c5] mb-2" />
              <p className="text-sm font-medium">Loading retail branch outlets...</p>
            </div>
          ) : filteredBranches.length === 0 ? (
            <div className="p-16 text-center text-[#7aa5a0] bg-[#061e1c]/80 border border-[#164e48] rounded-xl">
              <Store className="w-12 h-12 mx-auto text-[#164e48] mb-3" />
              <p className="text-base font-semibold text-white">No Branches Found</p>
              <p className="text-xs text-[#7aa5a0] mt-1 max-w-md mx-auto">
                No branch outlets match your search or filter criteria. Click "Add Branch Outlet" to register a new retail location.
              </p>
            </div>
          ) : branchViewMode === 'cards' ? (
            /* ── CARDS GRID VIEW ── */
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredBranches.map((b) => {
                const branchRegisters = registers.filter((r) => r.branch_id === b.id)
                return (
                  <div
                    key={b.id}
                    className={`bg-[#061e1c]/85 border rounded-xl p-5 space-y-4 transition-all duration-200 hover:shadow-lg hover:shadow-[#38d4c5]/5 backdrop-blur-md relative overflow-hidden ${
                      b.is_head_office
                        ? 'border-amber-500/40 bg-gradient-to-br from-[#0c2e2a]/90 to-[#082321]'
                        : 'border-[#164e48] hover:border-[#38d4c5]/60'
                    }`}
                  >
                    {/* Top badges */}
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded bg-[#113e3a] text-[#38d4c5] border border-[#164e48]">
                            {b.code}
                          </span>
                          {b.is_head_office && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-500/15 text-amber-300 border border-amber-500/30 flex items-center gap-1">
                              <Sparkles className="w-3 h-3 text-amber-400" />
                              Head Office HQ
                            </span>
                          )}
                        </div>
                        <h3 className="text-base font-bold text-white mt-2 leading-snug">{b.name}</h3>
                      </div>

                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                          b.is_active
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                            : 'bg-slate-500/15 text-slate-400 border border-slate-500/30'
                        }`}
                      >
                        {b.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </div>

                    {/* Metadata details */}
                    <div className="space-y-1.5 text-xs text-[#a0c4c0] border-t border-[#164e48]/60 pt-3">
                      {b.city && (
                        <div className="flex items-center gap-2">
                          <MapPin className="w-3.5 h-3.5 text-[#38d4c5] shrink-0" />
                          <span className="text-white font-medium">{b.city}</span>
                          {b.address && <span className="text-[#7aa5a0] truncate">({b.address})</span>}
                        </div>
                      )}
                      {b.phone && (
                        <div className="flex items-center gap-2">
                          <Phone className="w-3.5 h-3.5 text-[#7aa5a0] shrink-0" />
                          <span className="font-mono text-[#e2f1ef]">{b.phone}</span>
                        </div>
                      )}
                      {b.email && (
                        <div className="flex items-center gap-2">
                          <Mail className="w-3.5 h-3.5 text-[#7aa5a0] shrink-0" />
                          <span className="truncate">{b.email}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between text-[11px] pt-1">
                        <span className="text-[#7aa5a0]">
                          Invoice Prefix: <strong className="text-white font-mono">{b.invoice_prefix || 'INV'}</strong>
                        </span>
                        <span className="text-[#38d4c5] font-semibold">
                          {branchRegisters.length} Terminals
                        </span>
                      </div>
                    </div>

                    {/* Card Actions */}
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#164e48]/60">
                      <button
                        onClick={() => setSelectedBranchDossier(b)}
                        className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-[#0c2e2a] hover:bg-[#12423c] text-[#38d4c5] border border-[#164e48] transition-colors"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Dossier
                      </button>

                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => {
                            setTerminalBranchFilter(b.id)
                            setActiveTab('terminals')
                          }}
                          className="px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-[#0c2e2a] hover:bg-[#12423c] text-white border border-[#164e48] transition-colors flex items-center gap-1"
                          title="View Branch Terminals"
                        >
                          <Monitor className="w-3.5 h-3.5 text-[#38d4c5]" />
                          Counters
                        </button>

                        <button
                          onClick={() => handleOpenEditBranchModal(b)}
                          className="p-1.5 rounded-lg bg-[#0c2e2a] hover:bg-[#12423c] text-[#a0c4c0] hover:text-white border border-[#164e48] transition-colors"
                          title="Edit Branch"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>

                        <button
                          onClick={() => branchToggleMutation.mutate(b.id)}
                          className="p-1.5 rounded-lg bg-[#0c2e2a] hover:bg-[#12423c] text-[#a0c4c0] hover:text-white border border-[#164e48] transition-colors"
                          title={b.is_active ? 'Deactivate Branch' : 'Activate Branch'}
                        >
                          {b.is_active ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                        </button>

                        {!b.is_head_office && (
                          <button
                            onClick={() => setBranchToDelete(b)}
                            className="p-1.5 rounded-lg bg-[#0c2e2a] hover:bg-rose-950/40 text-rose-400 border border-[#164e48] hover:border-rose-800 transition-colors"
                            title="Delete Branch"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            /* ── TABLE REGISTER VIEW ── */
            <div className="bg-[#061e1c]/80 border border-[#164e48] rounded-xl overflow-hidden shadow-sm backdrop-blur-md">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm border-collapse">
                  <thead className="bg-[#082824] text-[#7aa5a0] text-xs uppercase tracking-wider font-semibold border-b border-[#164e48]">
                    <tr>
                      <th className="px-5 py-3.5">Code</th>
                      <th className="px-5 py-3.5">Outlet Name</th>
                      <th className="px-5 py-3.5">City & Address</th>
                      <th className="px-5 py-3.5">Contact</th>
                      <th className="px-5 py-3.5">Invoice Prefix</th>
                      <th className="px-5 py-3.5 text-center">Counters</th>
                      <th className="px-5 py-3.5 text-center">Status</th>
                      <th className="px-5 py-3.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#164e48]/50 text-[#e2f1ef]">
                    {filteredBranches.map((b) => {
                      const branchRegisters = registers.filter((r) => r.branch_id === b.id)
                      return (
                        <tr key={b.id} className="hover:bg-[#0a2e2a]/50 transition-colors">
                          <td className="px-5 py-3.5 font-mono font-bold text-[#38d4c5]">
                            {b.code}
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="font-bold text-white flex items-center gap-2">
                              {b.name}
                              {b.is_head_office && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                  HQ
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-5 py-3.5 text-xs text-[#a0c4c0]">
                            <div className="font-medium text-white">{b.city || '—'}</div>
                            <div className="text-[11px] text-[#7aa5a0] truncate max-w-xs">{b.address || '—'}</div>
                          </td>
                          <td className="px-5 py-3.5 text-xs">
                            <div className="font-mono text-white">{b.phone || '—'}</div>
                            <div className="text-[#7aa5a0] text-[11px] truncate max-w-[160px]">{b.email || '—'}</div>
                          </td>
                          <td className="px-5 py-3.5 font-mono text-xs text-[#a0c4c0]">
                            {b.invoice_prefix || 'INV'}
                          </td>
                          <td className="px-5 py-3.5 text-center font-mono font-semibold text-[#38d4c5]">
                            {branchRegisters.length}
                          </td>
                          <td className="px-5 py-3.5 text-center">
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                                b.is_active
                                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                  : 'bg-slate-500/15 text-slate-400 border border-slate-500/30'
                              }`}
                            >
                              {b.is_active ? 'Active' : 'Inactive'}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                onClick={() => setSelectedBranchDossier(b)}
                                className="p-1.5 rounded-lg bg-[#0c2e2a] hover:bg-[#12423c] text-[#38d4c5] border border-[#164e48]"
                                title="View Dossier"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleOpenEditBranchModal(b)}
                                className="p-1.5 rounded-lg bg-[#0c2e2a] hover:bg-[#12423c] text-[#a0c4c0] hover:text-white border border-[#164e48]"
                                title="Edit Branch"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => branchToggleMutation.mutate(b.id)}
                                className="p-1.5 rounded-lg bg-[#0c2e2a] hover:bg-[#12423c] text-[#a0c4c0] hover:text-white border border-[#164e48]"
                                title={b.is_active ? 'Deactivate' : 'Activate'}
                              >
                                {b.is_active ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                              </button>
                              {!b.is_head_office && (
                                <button
                                  onClick={() => setBranchToDelete(b)}
                                  className="p-1.5 rounded-lg bg-[#0c2e2a] hover:bg-rose-950/40 text-rose-400 border border-[#164e48] hover:border-rose-800"
                                  title="Delete Branch"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          TAB 2: POS COUNTER TERMINALS & LIVE SHIFT OPERATIONS
          ═══════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'terminals' && (
        <div className="no-print grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left Column: Register Terminals List */}
          <div className="lg:col-span-1 bg-[#061e1c]/80 border border-[#164e48] rounded-xl p-5 space-y-4 shadow-sm backdrop-blur-md">
            <div className="flex items-center justify-between pb-3 border-b border-[#164e48]">
              <div className="flex items-center gap-2">
                <Monitor className="w-4 h-4 text-[#38d4c5]" />
                <h2 className="text-sm font-bold text-white uppercase tracking-wider">
                  POS Counters ({filteredRegisters.length})
                </h2>
              </div>

              {/* Branch Filter dropdown */}
              <select
                value={terminalBranchFilter}
                onChange={(e) => setTerminalBranchFilter(e.target.value)}
                className="px-2.5 py-1 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#38d4c5]"
              >
                <option value="">All Branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Quick search for terminals */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#7aa5a0]" />
              <input
                type="text"
                value={terminalSearch}
                onChange={(e) => setTerminalSearch(e.target.value)}
                placeholder="Search counter or code..."
                className="w-full pl-8 pr-3 py-1.5 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-xs text-white placeholder-[#7aa5a0] focus:outline-none focus:ring-1 focus:ring-[#38d4c5]"
              />
            </div>

            {loadingRegisters ? (
              <div className="p-8 text-center text-[#7aa5a0]">
                <RefreshCw className="w-6 h-6 animate-spin mx-auto text-[#38d4c5] mb-2" />
                <p className="text-xs">Loading registers...</p>
              </div>
            ) : filteredRegisters.length === 0 ? (
              <div className="p-8 text-center text-[#7aa5a0]">
                <Monitor className="w-8 h-8 mx-auto text-[#164e48] mb-2" />
                <p className="text-sm font-medium text-white">No Counters Defined</p>
                <p className="text-xs mt-1">Click "Add POS Counter" to register your first station.</p>
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[600px] overflow-y-auto pr-1">
                {filteredRegisters.map((reg) => {
                  const isSelected = selectedRegister?.id === reg.id
                  return (
                    <div
                      key={reg.id}
                      onClick={() => setSelectedRegister(reg)}
                      className={`p-4 rounded-xl border cursor-pointer transition-all ${
                        isSelected
                          ? 'border-[#38d4c5] bg-[#0c2e2a] shadow-md shadow-[#38d4c5]/10'
                          : 'border-[#164e48]/70 hover:border-[#164e48] bg-[#082824]/60 hover:bg-[#0a2e2a]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-white text-sm">{reg.name}</span>
                        <span className="text-xs font-mono bg-[#113e3a] text-[#38d4c5] px-2 py-0.5 rounded border border-[#164e48]">
                          {reg.register_code}
                        </span>
                      </div>

                      <div className="mt-2.5 flex items-center justify-between text-xs text-[#7aa5a0]">
                        <span className="flex items-center gap-1 truncate max-w-[150px]">
                          <Building2 className="w-3 h-3 text-[#7aa5a0] shrink-0" />
                          {reg.branch_name || 'Main Branch'}
                        </span>

                        <div className="flex items-center gap-1.5">
                          {reg.is_locked ? (
                            <span className="inline-flex items-center gap-1 text-rose-400 font-medium text-[11px]">
                              <Lock className="w-3 h-3" /> Locked
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-emerald-400 font-medium text-[11px]">
                              <Unlock className="w-3 h-3" /> Available
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              lockToggleMutation.mutate({
                                registerId: reg.id,
                                isLocked: !reg.is_locked,
                              })
                            }}
                            className="p-1 rounded text-[#7aa5a0] hover:text-white hover:bg-[#12423c] transition-colors"
                            title={reg.is_locked ? 'Unlock Counter' : 'Lock Counter'}
                          >
                            {reg.is_locked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              handleOpenEditRegisterModal(reg)
                            }}
                            className="p-1 rounded text-[#7aa5a0] hover:text-white hover:bg-[#12423c] transition-colors"
                            title="Edit Register"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              setRegisterToDelete(reg)
                            }}
                            className="p-1 rounded text-[#7aa5a0] hover:text-rose-400 hover:bg-rose-950/40 transition-colors"
                            title="Delete Register"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* Right Column: Selected Terminal & Live Drawer Operations */}
          <div className="lg:col-span-2 bg-[#061e1c]/80 border border-[#164e48] rounded-xl p-6 shadow-sm backdrop-blur-md">
            {!selectedRegister ? (
              <div className="h-full min-h-[360px] flex flex-col items-center justify-center text-center p-6 text-[#7aa5a0]">
                <Monitor className="w-12 h-12 mb-3 text-[#164e48]" />
                <p className="text-base font-semibold text-white">Select a POS Counter Terminal</p>
                <p className="text-xs text-[#7aa5a0] max-w-sm mt-1">
                  Choose a register from the left panel to inspect live drawer sales, launch shift sessions, or execute cash drop reconciliations.
                </p>
              </div>
            ) : (
              <div className="space-y-6">
                {/* Register Header Strip */}
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#164e48]">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <h2 className="text-lg font-bold text-white">{selectedRegister.name}</h2>
                      <span className="text-xs font-mono px-2 py-0.5 rounded bg-[#113e3a] text-[#38d4c5] border border-[#164e48]">
                        {selectedRegister.register_code}
                      </span>
                    </div>
                    <p className="text-xs text-[#7aa5a0] mt-0.5">
                      Branch: <span className="text-white font-medium">{selectedRegister.branch_name || 'Main Branch'}</span>
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => navigate('/sales/pos')}
                      className="px-3 py-1.5 rounded-lg bg-[#0c2e2a] hover:bg-[#12423c] border border-[#164e48] text-xs font-semibold text-[#38d4c5] flex items-center gap-1.5"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Open in POS
                    </button>

                    {activeShift ? (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-xs font-bold rounded-full uppercase tracking-wider">
                        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                        Shift LIVE (OPEN)
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-slate-500/15 text-slate-300 border border-slate-500/30 text-xs font-bold rounded-full uppercase tracking-wider">
                        <span className="w-2 h-2 rounded-full bg-slate-400" />
                        Shift CLOSED
                      </span>
                    )}
                  </div>
                </div>

                {/* Active Shift or Open Shift Form */}
                {loadingShift ? (
                  <div className="p-12 text-center text-[#7aa5a0]">
                    <RefreshCw className="w-6 h-6 animate-spin mx-auto text-[#38d4c5] mb-2" />
                    <p className="text-xs">Checking register shift session...</p>
                  </div>
                ) : activeShift ? (
                  /* ── LIVE OPEN SHIFT PANEL ── */
                  <div className="space-y-6">
                    {/* Shift Metadata Banner */}
                    <div className="p-3.5 bg-[#0a2724] border border-[#164e48] rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2 text-white">
                        <User className="w-3.5 h-3.5 text-[#38d4c5]" />
                        <span>
                          Cashier: <strong className="text-[#38d4c5]">{activeShift.cashier_name || 'Authorized Cashier'}</strong>
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-[#7aa5a0]">
                        <Clock className="w-3.5 h-3.5" />
                        <span>
                          Opened: <strong className="text-white font-mono">{formatDateTime(activeShift.opened_at)}</strong>
                        </span>
                      </div>
                    </div>

                    {/* Financial Metrics Tiles */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                      <div className="p-3.5 bg-[#082824] rounded-xl border border-[#164e48]">
                        <div className="text-[11px] font-semibold text-[#7aa5a0] uppercase tracking-wider">Opening Float</div>
                        <div className="text-base font-mono font-bold text-white mt-1">
                          LKR {formatCurrency(activeShift.opening_balance)}
                        </div>
                      </div>

                      <div className="p-3.5 bg-[#082824] rounded-xl border border-[#164e48]">
                        <div className="text-[11px] font-semibold text-emerald-400 uppercase tracking-wider">Cash Sales</div>
                        <div className="text-base font-mono font-bold text-emerald-300 mt-1">
                          LKR {formatCurrency(activeShift.cash_sales)}
                        </div>
                      </div>

                      <div className="p-3.5 bg-[#082824] rounded-xl border border-[#164e48]">
                        <div className="text-[11px] font-semibold text-blue-400 uppercase tracking-wider">Card Sales</div>
                        <div className="text-base font-mono font-bold text-blue-300 mt-1">
                          LKR {formatCurrency(activeShift.card_sales)}
                        </div>
                      </div>

                      <div className="p-3.5 bg-[#082824] rounded-xl border border-[#164e48]">
                        <div className="text-[11px] font-semibold text-amber-400 uppercase tracking-wider">Cheque Sales</div>
                        <div className="text-base font-mono font-bold text-amber-300 mt-1">
                          LKR {formatCurrency(activeShift.cheque_sales)}
                        </div>
                      </div>
                    </div>

                    {/* Drawer Reconciliation & Closing Box */}
                    <div className="p-5 bg-[#0a2f2b]/70 border border-[#164e48] rounded-xl space-y-4">
                      <div className="flex items-center justify-between border-b border-[#164e48] pb-3">
                        <div>
                          <span className="text-xs uppercase font-semibold text-[#7aa5a0] tracking-wider block">
                            Expected Cash Drawer Total
                          </span>
                          <span className="text-[11px] text-[#7aa5a0]">Opening Float + Cash Sales</span>
                        </div>
                        <span className="text-xl font-mono font-bold text-emerald-400">
                          LKR {formatCurrency(expectedDrawerBalance)}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-semibold text-white mb-1.5">
                            Actual Cash Counted in Drawer (LKR) *
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={closingActual}
                            onChange={(e) => setClosingActual(e.target.value)}
                            placeholder="Enter actual physical cash..."
                            className="w-full px-3.5 py-2.5 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-white font-mono text-base font-bold focus:outline-none focus:ring-1 focus:ring-[#38d4c5]"
                          />
                        </div>

                        {/* Calculated Variance */}
                        <div>
                          <label className="block text-xs font-semibold text-[#7aa5a0] mb-1.5">
                            Reconciliation Variance
                          </label>
                          <div
                            className={`w-full px-3.5 py-2.5 rounded-lg border font-mono text-base font-bold flex items-center justify-between ${
                              countedVariance === 0
                                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                                : countedVariance > 0
                                ? 'bg-blue-500/10 border-blue-500/30 text-blue-400'
                                : 'bg-rose-500/10 border-rose-500/30 text-rose-400'
                            }`}
                          >
                            <span>
                              {countedVariance === 0
                                ? 'BALANCED'
                                : countedVariance > 0
                                ? 'SURPLUS'
                                : 'SHORTAGE'}
                            </span>
                            <span>{formatCurrency(countedVariance)}</span>
                          </div>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[#7aa5a0] mb-1.5">
                          Shift Closing Notes / Handover Memo:
                        </label>
                        <input
                          type="text"
                          value={closeShiftNotes}
                          onChange={(e) => setCloseShiftNotes(e.target.value)}
                          placeholder="e.g. Cash count verified by shift manager. Excess coins deposited to vault."
                          className="w-full px-3.5 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#38d4c5]"
                        />
                      </div>

                      <button
                        onClick={() => closeShiftMutation.mutate()}
                        disabled={closeShiftMutation.isPending || !closingActual}
                        className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm rounded-lg flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20 disabled:opacity-50 transition-all"
                      >
                        <SquareCheck className="w-5 h-5" />
                        {closeShiftMutation.isPending ? 'Reconciling & Closing...' : 'Close Shift & Reconcile Cash Drawer'}
                      </button>
                    </div>
                  </div>
                ) : (
                  /* ── START SHIFT FORM ── */
                  <div className="p-6 bg-[#082824] rounded-xl border border-[#164e48] space-y-5">
                    <div className="flex items-center gap-2.5 pb-3 border-b border-[#164e48]">
                      <div className="p-2 rounded-lg bg-[#0a2f2b] text-[#38d4c5]">
                        <Play className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-base font-bold text-white">Open New Register Shift Session</h3>
                        <p className="text-xs text-[#7aa5a0]">Assign an authorized cashier and initialize the opening cash float</p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {/* Cashier Assignment */}
                      <div>
                        <label className="block text-xs font-semibold text-[#a0c4c0] mb-1.5">
                          Assigned Cashier / Staff *
                        </label>
                        <select
                          value={selectedCashierId}
                          onChange={(e) => setSelectedCashierId(e.target.value)}
                          className="w-full px-3.5 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm text-white focus:outline-none focus:ring-1 focus:ring-[#38d4c5]"
                        >
                          {staffList.map((s) => (
                            <option key={s.value} value={s.value}>
                              {s.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Opening Balance Float */}
                      <div>
                        <label className="block text-xs font-semibold text-[#a0c4c0] mb-1.5">
                          Opening Float / Initial Drawer Cash (LKR) *
                        </label>
                        <input
                          type="number"
                          step="100"
                          min="0"
                          value={openingBalance}
                          onChange={(e) => setOpeningBalance(parseFloat(e.target.value) || 0)}
                          className="w-full px-3.5 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm font-mono text-white focus:outline-none focus:ring-1 focus:ring-[#38d4c5]"
                        />

                        {/* Quick Float Presets */}
                        <div className="flex items-center gap-1.5 mt-2">
                          {[2000, 5000, 10000, 20000].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setOpeningBalance(preset)}
                              className="px-2 py-0.5 rounded text-[10px] font-mono bg-[#0c2e2a] hover:bg-[#12423c] border border-[#164e48] text-[#38d4c5] transition-colors"
                            >
                              +{preset / 1000}k
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Shift Notes */}
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-[#a0c4c0] mb-1.5">
                          Shift Identification Notes
                        </label>
                        <input
                          type="text"
                          value={openShiftNotes}
                          onChange={(e) => setOpenShiftNotes(e.target.value)}
                          placeholder="e.g. Morning Shift - Floor Counter Float verified"
                          className="w-full px-3.5 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm text-white focus:outline-none focus:ring-1 focus:ring-[#38d4c5]"
                        />
                      </div>
                    </div>

                    <button
                      onClick={() => openShiftMutation.mutate()}
                      disabled={openShiftMutation.isPending || openingBalance < 0}
                      className="w-full py-3 bg-[#38d4c5] hover:bg-[#2bc4b5] text-[#031413] font-bold text-sm rounded-lg flex items-center justify-center gap-2 shadow-md shadow-[#38d4c5]/20 disabled:opacity-50 transition-all"
                    >
                      <DollarSign className="w-5 h-5" />
                      {openShiftMutation.isPending ? 'Opening Register...' : 'Open Register Shift'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          TAB 3: SHIFT SESSION AUDIT HISTORY & DRAWER RECONCILIATION
          ═══════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'history' && (
        <div className="no-print space-y-4">
          {/* Controls Bar */}
          <div className="bg-[#061e1c]/80 border border-[#164e48] rounded-xl p-4 flex flex-wrap items-center justify-between gap-4 backdrop-blur-md">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#7aa5a0]" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Search history by cashier, terminal, or memo..."
                  className="pl-9 pr-3.5 py-1.5 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-xs text-white placeholder-[#7aa5a0] focus:outline-none focus:ring-1 focus:ring-[#38d4c5] w-72"
                />
              </div>

              {/* Status Filter */}
              <select
                value={historyStatusFilter}
                onChange={(e) => setHistoryStatusFilter(e.target.value as 'all' | 'open' | 'closed' | 'balanced' | 'variance')}
                className="px-3 py-1.5 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#38d4c5]"
              >
                <option value="all">All Sessions</option>
                <option value="open">Live (Open)</option>
                <option value="closed">Closed</option>
                <option value="balanced">Balanced (0.00)</option>
                <option value="variance">With Discrepancy</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs text-[#7aa5a0]">
                Showing <strong className="text-white font-mono">{filteredHistory.length}</strong> audited shifts
              </span>
            </div>
          </div>

          {/* History Table */}
          <div className="bg-[#061e1c]/80 border border-[#164e48] rounded-xl overflow-hidden shadow-sm backdrop-blur-md">
            {loadingHistory ? (
              <div className="p-12 text-center text-[#7aa5a0]">
                <RefreshCw className="w-8 h-8 animate-spin mx-auto text-[#38d4c5] mb-2" />
                <p className="text-sm">Loading shift session audits...</p>
              </div>
            ) : filteredHistory.length === 0 ? (
              <div className="p-12 text-center text-[#7aa5a0]">
                <History className="w-10 h-10 mx-auto text-[#164e48] mb-3" />
                <p className="text-base font-semibold text-white">No Shift Sessions Found</p>
                <p className="text-xs text-[#7aa5a0] mt-1">
                  Completed register shift sessions and cash reconciliations will appear here.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm border-collapse">
                  <thead className="bg-[#082824] text-[#7aa5a0] text-xs uppercase tracking-wider font-semibold border-b border-[#164e48]">
                    <tr>
                      <th className="px-5 py-3">Register</th>
                      <th className="px-5 py-3">Cashier</th>
                      <th className="px-5 py-3">Session Window</th>
                      <th className="px-5 py-3 text-right">Opening Float</th>
                      <th className="px-5 py-3 text-right">Cash Collections</th>
                      <th className="px-5 py-3 text-right">Card Collections</th>
                      <th className="px-5 py-3 text-right">Expected Drawer</th>
                      <th className="px-5 py-3 text-right">Actual Counted</th>
                      <th className="px-5 py-3 text-center">Variance</th>
                      <th className="px-5 py-3 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#164e48]/50 text-[#e2f1ef]">
                    {filteredHistory.map((s) => {
                      const variance = s.closing_balance_actual - s.closing_balance_expected
                      return (
                        <tr key={s.id} className="hover:bg-[#0a2e2a]/50 transition-colors">
                          <td className="px-5 py-3.5">
                            <span className="font-bold text-white">{s.register_name || 'Counter'}</span>
                          </td>

                          <td className="px-5 py-3.5 font-medium text-[#38d4c5]">
                            {s.cashier_name || 'Staff User'}
                          </td>

                          <td className="px-5 py-3.5 font-mono text-xs text-[#7aa5a0] whitespace-nowrap">
                            <div>{formatDateTime(s.opened_at)}</div>
                            {s.closed_at && <div className="text-[11px] text-white">to {formatDateTime(s.closed_at)}</div>}
                          </td>

                          <td className="px-5 py-3.5 text-right font-mono text-white whitespace-nowrap">
                            {formatCurrency(s.opening_balance)}
                          </td>

                          <td className="px-5 py-3.5 text-right font-mono text-emerald-400 whitespace-nowrap">
                            {formatCurrency(s.cash_sales)}
                          </td>

                          <td className="px-5 py-3.5 text-right font-mono text-blue-400 whitespace-nowrap">
                            {formatCurrency(s.card_sales)}
                          </td>

                          <td className="px-5 py-3.5 text-right font-mono text-white whitespace-nowrap font-semibold">
                            {formatCurrency(s.closing_balance_expected || s.opening_balance + s.cash_sales)}
                          </td>

                          <td className="px-5 py-3.5 text-right font-mono text-white whitespace-nowrap font-bold">
                            {s.status === 'open' ? 'In Session' : formatCurrency(s.closing_balance_actual)}
                          </td>

                          <td className="px-5 py-3.5 text-center whitespace-nowrap">
                            {s.status === 'open' ? (
                              <span className="text-xs text-[#7aa5a0]">—</span>
                            ) : variance === 0 ? (
                              <span className="px-2 py-0.5 rounded text-xs font-mono font-bold bg-emerald-500/10 text-emerald-300 border border-emerald-500/30">
                                0.00
                              </span>
                            ) : variance > 0 ? (
                              <span className="px-2 py-0.5 rounded text-xs font-mono font-bold bg-blue-500/10 text-blue-300 border border-blue-500/30">
                                +{formatCurrency(variance)}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded text-xs font-mono font-bold bg-rose-500/10 text-rose-300 border border-rose-500/30">
                                {formatCurrency(variance)}
                              </span>
                            )}
                          </td>

                          <td className="px-5 py-3.5 text-center whitespace-nowrap">
                            {s.status === 'open' ? (
                              <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-300 bg-emerald-500/10 px-2.5 py-0.5 rounded-full border border-emerald-500/30">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                                OPEN
                              </span>
                            ) : (
                              <span className="text-xs font-medium text-slate-400 bg-slate-500/10 px-2.5 py-0.5 rounded-full border border-slate-500/30">
                                CLOSED
                              </span>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          MODAL: ADD / EDIT BRANCH OUTLET
          ═══════════════════════════════════════════════════════════════════════ */}
      {isBranchModalOpen && (
        <div className="no-print fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-[#082321] border border-[#164e48] rounded-2xl max-w-lg w-full p-6 space-y-5 shadow-2xl text-[#e2f1ef]">
            <div className="flex items-center justify-between border-b border-[#164e48] pb-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-[#0a2f2b] text-[#38d4c5] border border-[#164e48]">
                  <Store className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white">
                    {editingBranch ? 'Edit Branch Outlet' : 'Add New Branch Outlet'}
                  </h3>
                  <p className="text-xs text-[#7aa5a0]">
                    Configure store profile, billing prefix, and contact details
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsBranchModalOpen(false)}
                className="p-1 rounded-lg text-[#7aa5a0] hover:text-white hover:bg-[#0c2e2a]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#a0c4c0] mb-1.5">Branch Code *</label>
                  <input
                    type="text"
                    value={branchCode}
                    onChange={(e) => setBranchCode(e.target.value.toUpperCase())}
                    placeholder="e.g. COL-01"
                    className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm font-mono text-white focus:outline-none focus:ring-1 focus:ring-[#38d4c5]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#a0c4c0] mb-1.5">Invoice Prefix</label>
                  <input
                    type="text"
                    value={branchInvoicePrefix}
                    onChange={(e) => setBranchInvoicePrefix(e.target.value.toUpperCase())}
                    placeholder="e.g. INV-COL"
                    className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm font-mono text-white focus:outline-none focus:ring-1 focus:ring-[#38d4c5]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#a0c4c0] mb-1.5">Branch Name *</label>
                <input
                  type="text"
                  value={branchName}
                  onChange={(e) => setBranchName(e.target.value)}
                  placeholder="e.g. Main Flagship Store - Colombo 03"
                  className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm text-white focus:outline-none focus:ring-1 focus:ring-[#38d4c5]"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#a0c4c0] mb-1.5">City / Town</label>
                  <input
                    type="text"
                    value={branchCity}
                    onChange={(e) => setBranchCity(e.target.value)}
                    placeholder="e.g. Colombo"
                    className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm text-white focus:outline-none focus:ring-1 focus:ring-[#38d4c5]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#a0c4c0] mb-1.5">Contact Phone</label>
                  <input
                    type="text"
                    value={branchPhone}
                    onChange={(e) => setBranchPhone(e.target.value)}
                    placeholder="+94 11 234 5678"
                    className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm font-mono text-white focus:outline-none focus:ring-1 focus:ring-[#38d4c5]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#a0c4c0] mb-1.5">Official Email</label>
                <input
                  type="email"
                  value={branchEmail}
                  onChange={(e) => setBranchEmail(e.target.value)}
                  placeholder="e.g. colombo.flagship@babybloom.lk"
                  className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm text-white focus:outline-none focus:ring-1 focus:ring-[#38d4c5]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#a0c4c0] mb-1.5">Physical Address</label>
                <textarea
                  rows={2}
                  value={branchAddress}
                  onChange={(e) => setBranchAddress(e.target.value)}
                  placeholder="e.g. 124 Galle Road, Kollupitiya, Colombo 03"
                  className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm text-white focus:outline-none focus:ring-1 focus:ring-[#38d4c5]"
                />
              </div>

              <div className="flex items-center justify-between p-3 bg-[#0a2f2b]/60 rounded-xl border border-[#164e48]">
                <div>
                  <div className="text-xs font-bold text-white">Designate as Head Office (HQ)</div>
                  <div className="text-[11px] text-[#7aa5a0]">Primary corporate office and main warehouse hub</div>
                </div>
                <input
                  type="checkbox"
                  checked={branchIsHeadOffice}
                  onChange={(e) => setBranchIsHeadOffice(e.target.checked)}
                  className="w-4 h-4 rounded text-[#38d4c5] focus:ring-0 bg-[#0c2e2a] border-[#164e48]"
                />
              </div>

              <div className="flex items-center justify-between p-3 bg-[#0a2f2b]/60 rounded-xl border border-[#164e48]">
                <div>
                  <div className="text-xs font-bold text-white">Branch Status</div>
                  <div className="text-[11px] text-[#7aa5a0]">Enable or suspend retail operations for this location</div>
                </div>
                <input
                  type="checkbox"
                  checked={branchIsActive}
                  onChange={(e) => setBranchIsActive(e.target.checked)}
                  className="w-4 h-4 rounded text-[#38d4c5] focus:ring-0 bg-[#0c2e2a] border-[#164e48]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#164e48]">
              <button
                onClick={() => setIsBranchModalOpen(false)}
                className="px-4 py-2 border border-[#164e48] rounded-lg text-sm font-medium text-[#7aa5a0] hover:bg-[#0c2e2a] hover:text-white"
              >
                Cancel
              </button>
              <button
                onClick={() => branchSaveMutation.mutate()}
                disabled={branchSaveMutation.isPending}
                className="px-5 py-2 bg-[#38d4c5] hover:bg-[#2bc4b5] text-[#031413] rounded-lg text-sm font-bold shadow-md shadow-[#38d4c5]/20 disabled:opacity-50"
              >
                {branchSaveMutation.isPending ? 'Saving...' : editingBranch ? 'Update Branch' : 'Create Branch'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          MODAL: BRANCH DETAILS DOSSIER
          ═══════════════════════════════════════════════════════════════════════ */}
      {selectedBranchDossier && (
        <div className="no-print fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-[#082321] border border-[#164e48] rounded-2xl max-w-xl w-full p-6 space-y-5 shadow-2xl text-[#e2f1ef]">
            <div className="flex items-center justify-between border-b border-[#164e48] pb-4">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-[#0a2f2b] text-[#38d4c5] border border-[#164e48]">
                  <Store className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-lg font-bold text-white">{selectedBranchDossier.name}</h3>
                    {selectedBranchDossier.is_head_office && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                        HQ
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-xs text-[#38d4c5]">{selectedBranchDossier.code}</span>
                </div>
              </div>
              <button
                onClick={() => setSelectedBranchDossier(null)}
                className="p-1 rounded-lg text-[#7aa5a0] hover:text-white hover:bg-[#0c2e2a]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3 p-4 bg-[#061e1c] rounded-xl border border-[#164e48]">
                <div>
                  <span className="text-[#7aa5a0] block">City Location</span>
                  <strong className="text-white text-sm">{selectedBranchDossier.city || '—'}</strong>
                </div>
                <div>
                  <span className="text-[#7aa5a0] block">Invoice Prefix</span>
                  <strong className="text-white text-sm font-mono">{selectedBranchDossier.invoice_prefix || 'INV'}</strong>
                </div>
                <div>
                  <span className="text-[#7aa5a0] block">Contact Phone</span>
                  <strong className="text-white font-mono">{selectedBranchDossier.phone || '—'}</strong>
                </div>
                <div>
                  <span className="text-[#7aa5a0] block">Official Email</span>
                  <strong className="text-white">{selectedBranchDossier.email || '—'}</strong>
                </div>
                <div className="col-span-2">
                  <span className="text-[#7aa5a0] block">Full Address</span>
                  <span className="text-white">{selectedBranchDossier.address || '—'}</span>
                </div>
              </div>

              {/* Linked Terminals */}
              <div className="p-4 bg-[#061e1c] rounded-xl border border-[#164e48]">
                <div className="flex items-center justify-between mb-2">
                  <span className="font-semibold text-white uppercase tracking-wider text-[11px]">
                    Registered POS Terminals
                  </span>
                  <span className="font-mono text-[#38d4c5]">
                    {registers.filter((r) => r.branch_id === selectedBranchDossier.id).length} Stations
                  </span>
                </div>

                <div className="space-y-1.5 max-h-32 overflow-y-auto">
                  {registers
                    .filter((r) => r.branch_id === selectedBranchDossier.id)
                    .map((r) => (
                      <div
                        key={r.id}
                        className="flex items-center justify-between p-2 rounded-lg bg-[#0a2f2b]/50 border border-[#164e48]/50"
                      >
                        <span className="font-semibold text-white">{r.name}</span>
                        <span className="font-mono text-[11px] text-[#38d4c5]">{r.register_code}</span>
                      </div>
                    ))}
                  {registers.filter((r) => r.branch_id === selectedBranchDossier.id).length === 0 && (
                    <p className="text-[#7aa5a0] italic">No POS terminals mapped to this branch outlet yet.</p>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between pt-4 border-t border-[#164e48]">
              <button
                onClick={() => {
                  setTerminalBranchFilter(selectedBranchDossier.id)
                  setSelectedBranchDossier(null)
                  setActiveTab('terminals')
                }}
                className="px-4 py-2 rounded-lg bg-[#0c2e2a] hover:bg-[#12423c] text-xs font-semibold text-[#38d4c5] border border-[#164e48] flex items-center gap-1.5"
              >
                <Monitor className="w-3.5 h-3.5" />
                Manage Terminals
              </button>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    const target = selectedBranchDossier
                    setSelectedBranchDossier(null)
                    handleOpenEditBranchModal(target)
                  }}
                  className="px-4 py-2 rounded-lg bg-[#0c2e2a] hover:bg-[#12423c] text-xs font-semibold text-white border border-[#164e48] flex items-center gap-1.5"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  Edit Profile
                </button>
                <button
                  onClick={() => setSelectedBranchDossier(null)}
                  className="px-4 py-2 rounded-lg bg-[#38d4c5] text-[#031413] text-xs font-bold"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          MODAL: ADD / EDIT REGISTER COUNTER
          ═══════════════════════════════════════════════════════════════════════ */}
      {(isCreatingRegister || editingRegister) && (
        <div className="no-print fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-[#082321] border border-[#164e48] rounded-2xl max-w-md w-full p-6 space-y-5 shadow-2xl text-[#e2f1ef]">
            <div className="flex items-center justify-between border-b border-[#164e48] pb-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-[#0a2f2b] text-[#38d4c5] border border-[#164e48]">
                  <Monitor className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white">
                    {editingRegister ? 'Edit Counter Terminal' : 'Create POS Counter Terminal'}
                  </h3>
                  <p className="text-xs text-[#7aa5a0]">Define physical cashier station or checkout counter</p>
                </div>
              </div>
              <button
                onClick={() => {
                  setIsCreatingRegister(false)
                  setEditingRegister(null)
                }}
                className="p-1 rounded-lg text-[#7aa5a0] hover:text-white hover:bg-[#0c2e2a]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#a0c4c0] mb-1.5">Target Branch *</label>
                <select
                  value={regBranchId}
                  onChange={(e) => setRegBranchId(e.target.value)}
                  className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm text-white focus:outline-none focus:ring-1 focus:ring-[#38d4c5]"
                >
                  <option value="">Select Branch</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#a0c4c0] mb-1.5">Register Code *</label>
                <input
                  type="text"
                  value={regCode}
                  onChange={(e) => setRegCode(e.target.value)}
                  placeholder="e.g. REG-01 or POS-COUNTER-A"
                  className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm font-mono text-white focus:outline-none focus:ring-1 focus:ring-[#38d4c5]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#a0c4c0] mb-1.5">Counter Name *</label>
                <input
                  type="text"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="e.g. Main Ground Floor Checkout #1"
                  className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-sm text-white focus:outline-none focus:ring-1 focus:ring-[#38d4c5]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#164e48]">
              <button
                onClick={() => {
                  setIsCreatingRegister(false)
                  setEditingRegister(null)
                }}
                className="px-4 py-2 border border-[#164e48] rounded-lg text-sm font-medium text-[#7aa5a0] hover:bg-[#0c2e2a] hover:text-white"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  const targetBranch = regBranchId || branches[0]?.id || '00000000-0000-0000-0000-000000000000'
                  if (!regCode.trim() || !regName.trim()) {
                    notify('Please provide Register Code and Counter Name', true)
                    return
                  }
                  if (editingRegister) {
                    updateRegisterMutation.mutate()
                  } else {
                    createRegisterMutation.mutate({
                      branch_id: targetBranch,
                      register_code: regCode.trim(),
                      name: regName.trim(),
                      is_active: true,
                    })
                  }
                }}
                disabled={createRegisterMutation.isPending || updateRegisterMutation.isPending}
                className="px-5 py-2 bg-[#38d4c5] hover:bg-[#2bc4b5] text-[#031413] rounded-lg text-sm font-bold shadow-md shadow-[#38d4c5]/20 disabled:opacity-50"
              >
                {createRegisterMutation.isPending || updateRegisterMutation.isPending
                  ? 'Saving...'
                  : editingRegister
                  ? 'Update Counter'
                  : 'Create Counter'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          DELETE CONFIRMATION MODALS
          ═══════════════════════════════════════════════════════════════════════ */}
      {branchToDelete && (
        <div className="no-print fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-[#1e0a0f] border border-[#5e1624] rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl text-[#f43f5e]">
            <h3 className="text-lg font-bold text-white">Delete Branch Outlet?</h3>
            <p className="text-xs text-[#fda4af]">
              Are you sure you want to remove <strong className="text-white">{branchToDelete.name}</strong> ({branchToDelete.code})? This action cannot be undone.
            </p>
            <div className="flex justify-end gap-3 pt-3 border-t border-[#5e1624]">
              <button
                onClick={() => setBranchToDelete(null)}
                className="px-4 py-2 border border-[#5e1624] rounded-lg text-sm text-[#fda4af]"
              >
                Cancel
              </button>
              <button
                onClick={() => branchDeleteMutation.mutate(branchToDelete.id)}
                disabled={branchDeleteMutation.isPending}
                className="px-5 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-sm font-bold"
              >
                {branchDeleteMutation.isPending ? 'Deleting...' : 'Delete Branch'}
              </button>
            </div>
          </div>
        </div>
      )}

      {registerToDelete && (
        <div className="no-print fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-[#1e0a0f] border border-[#5e1624] rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl text-[#f43f5e]">
            <h3 className="text-lg font-bold text-white">Delete Counter Terminal?</h3>
            <p className="text-xs text-[#fda4af]">
              Are you sure you want to remove <strong className="text-white">{registerToDelete.name}</strong> ({registerToDelete.register_code})?
            </p>
            <div className="flex justify-end gap-3 pt-3 border-t border-[#5e1624]">
              <button
                onClick={() => setRegisterToDelete(null)}
                className="px-4 py-2 border border-[#5e1624] rounded-lg text-sm text-[#fda4af]"
              >
                Cancel
              </button>
              <button
                onClick={() => deleteRegisterMutation.mutate(registerToDelete.id)}
                disabled={deleteRegisterMutation.isPending}
                className="px-5 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-sm font-bold"
              >
                {deleteRegisterMutation.isPending ? 'Deleting...' : 'Delete Counter'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          A4 PRINTABLE TEMPLATES
          ═══════════════════════════════════════════════════════════════════════ */}
      {/* 1. Branch Directory Printable */}
      <div id="branch-directory-printable" className="hidden">
        <div className="p-8 font-sans text-black bg-white">
          <div className="border-b-2 border-black pb-4 mb-6 flex justify-between items-start">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">BABY BLOOM RETAIL PRIVATE LIMITED</h1>
              <h2 className="text-base font-semibold text-gray-700 mt-1">Multi-Outlet Retail Branch Network Directory</h2>
              <p className="text-xs text-gray-500 mt-0.5">Corporate Governance & Administrative Registry</p>
            </div>
            <div className="text-right text-xs">
              <div>Printed: {new Date().toLocaleString()}</div>
              <div>Total Outlets: {branches.length}</div>
            </div>
          </div>

          <table className="w-full text-left text-xs border border-gray-300 border-collapse mb-8">
            <thead>
              <tr className="bg-gray-100 border-b border-gray-300">
                <th className="p-2 font-bold border-r border-gray-300">Code</th>
                <th className="p-2 font-bold border-r border-gray-300">Branch Name</th>
                <th className="p-2 font-bold border-r border-gray-300">City / Location</th>
                <th className="p-2 font-bold border-r border-gray-300">Phone</th>
                <th className="p-2 font-bold border-r border-gray-300">Email</th>
                <th className="p-2 font-bold border-r border-gray-300">Invoice Prefix</th>
                <th className="p-2 font-bold text-center border-r border-gray-300">HQ Status</th>
                <th className="p-2 font-bold text-center">Active</th>
              </tr>
            </thead>
            <tbody>
              {branches.map((b) => (
                <tr key={b.id} className="border-b border-gray-200">
                  <td className="p-2 font-mono font-bold border-r border-gray-200">{b.code}</td>
                  <td className="p-2 font-semibold border-r border-gray-200">{b.name}</td>
                  <td className="p-2 border-r border-gray-200">{b.city || '—'}</td>
                  <td className="p-2 font-mono border-r border-gray-200">{b.phone || '—'}</td>
                  <td className="p-2 border-r border-gray-200">{b.email || '—'}</td>
                  <td className="p-2 font-mono border-r border-gray-200">{b.invoice_prefix || 'INV'}</td>
                  <td className="p-2 text-center border-r border-gray-200">{b.is_head_office ? 'YES' : 'NO'}</td>
                  <td className="p-2 text-center">{b.is_active ? 'ACTIVE' : 'INACTIVE'}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="grid grid-cols-3 gap-6 pt-12 text-center text-xs">
            <div>
              <div className="border-b border-black w-40 mx-auto mb-1"></div>
              <div>Prepared By: Administrator</div>
            </div>
            <div>
              <div className="border-b border-black w-40 mx-auto mb-1"></div>
              <div>Operations Director</div>
            </div>
            <div>
              <div className="border-b border-black w-40 mx-auto mb-1"></div>
              <div>Managing Director Sign & Stamp</div>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Shift Reconciliation Audit Register Printable */}
      <div id="shift-register-printable" className="hidden">
        <div className="p-8 font-sans text-black bg-white">
          <div className="border-b-2 border-black pb-4 mb-6 flex justify-between items-start">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">BABY BLOOM RETAIL PRIVATE LIMITED</h1>
              <h2 className="text-base font-semibold text-gray-700 mt-1">POS Shift Session & Cash Drawer Reconciliation Register</h2>
              <p className="text-xs text-gray-500 mt-0.5">End-of-Shift Audits & Float Settlement Record</p>
            </div>
            <div className="text-right text-xs">
              <div>Printed: {new Date().toLocaleString()}</div>
              <div>Audited Sessions: {recentShifts.length}</div>
            </div>
          </div>

          <table className="w-full text-left text-xs border border-gray-300 border-collapse mb-8">
            <thead>
              <tr className="bg-gray-100 border-b border-gray-300">
                <th className="p-2 font-bold border-r border-gray-300">Register</th>
                <th className="p-2 font-bold border-r border-gray-300">Cashier</th>
                <th className="p-2 font-bold border-r border-gray-300">Opened At</th>
                <th className="p-2 font-bold text-right border-r border-gray-300">Float (LKR)</th>
                <th className="p-2 font-bold text-right border-r border-gray-300">Cash Sales</th>
                <th className="p-2 font-bold text-right border-r border-gray-300">Expected</th>
                <th className="p-2 font-bold text-right border-r border-gray-300">Actual Counted</th>
                <th className="p-2 font-bold text-center border-r border-gray-300">Variance</th>
                <th className="p-2 font-bold text-center">Status</th>
              </tr>
            </thead>
            <tbody>
              {recentShifts.map((s) => {
                const variance = s.closing_balance_actual - s.closing_balance_expected
                return (
                  <tr key={s.id} className="border-b border-gray-200">
                    <td className="p-2 font-bold border-r border-gray-200">{s.register_name || 'Counter'}</td>
                    <td className="p-2 border-r border-gray-200">{s.cashier_name || 'Staff User'}</td>
                    <td className="p-2 font-mono text-[10px] border-r border-gray-200">{formatDateTime(s.opened_at)}</td>
                    <td className="p-2 text-right font-mono border-r border-gray-200">{formatCurrency(s.opening_balance)}</td>
                    <td className="p-2 text-right font-mono border-r border-gray-200">{formatCurrency(s.cash_sales)}</td>
                    <td className="p-2 text-right font-mono border-r border-gray-200">
                      {formatCurrency(s.closing_balance_expected || s.opening_balance + s.cash_sales)}
                    </td>
                    <td className="p-2 text-right font-mono font-bold border-r border-gray-200">
                      {s.status === 'open' ? 'In Session' : formatCurrency(s.closing_balance_actual)}
                    </td>
                    <td className="p-2 text-center font-mono font-bold border-r border-gray-200">
                      {s.status === 'open' ? '—' : formatCurrency(variance)}
                    </td>
                    <td className="p-2 text-center uppercase font-bold text-[10px]">{s.status}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>

          <div className="grid grid-cols-3 gap-6 pt-12 text-center text-xs">
            <div>
              <div className="border-b border-black w-40 mx-auto mb-1"></div>
              <div>Duty Shift Supervisor</div>
            </div>
            <div>
              <div className="border-b border-black w-40 mx-auto mb-1"></div>
              <div>Internal Auditor</div>
            </div>
            <div>
              <div className="border-b border-black w-40 mx-auto mb-1"></div>
              <div>Head of Finance Sign</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default CounterRegisterPage
