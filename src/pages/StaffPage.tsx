import React, { useState, useMemo, useEffect } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Search,
  Edit2,
  X,
  FileText,
  User,
  Users,
  CreditCard,
  AlertTriangle,
  Plus,
  RefreshCw,
  Download,
  Printer,
  ShieldCheck,
  Building,
  Mail,
  Phone,
  Calendar,
  CheckCircle2,
  XCircle,
  Eye,
  SlidersHorizontal,
  LayoutGrid,
  List,
  BadgeCheck,
  Award,
  Truck,
  Key,
  FolderTree,
  BookOpen,
  Wallet,
  Landmark,
  Scale,
  Receipt,
  UserCheck,
} from 'lucide-react'
import { listStaff, createStaff, updateStaff, toggleStaffStatus } from '../services/staffService'
import { listLookup } from '../services/masterData'
import type { StaffProfile } from '../types/staff'
import { getErrorMessage } from '../lib/errors'

interface StaffFormData {
  id?: string
  staff_code: string
  first_name: string
  nick_name: string
  nic: string
  dob: string
  gender: 'MALE' | 'FEMALE'
  address: string
  area: string
  mobile_number: string
  telephone_no: string
  email: string
  is_active: boolean
  sales_in: boolean
  sales_target: boolean
  branches: string[]
  joined_date: string
  department_name: string
  role_level: string
  salary_type: string
  commission_rate: number
  vehicle_no: string
  staff_short_key: string
}

const defaultStaffFormData: StaffFormData = {
  staff_code: '',
  first_name: '',
  nick_name: '',
  nic: '',
  dob: '',
  gender: 'MALE',
  address: '',
  area: '',
  mobile_number: '',
  telephone_no: '',
  email: '',
  is_active: true,
  sales_in: true,
  sales_target: false,
  branches: ['EASY BABY - STORE'],
  joined_date: new Date().toISOString().split('T')[0] ?? '',
  department_name: 'Sales',
  role_level: 'LEVEL 1',
  salary_type: 'Monthly',
  commission_rate: 0,
  vehicle_no: '',
  staff_short_key: '',
}

const DEFAULT_BRANCH_OPTIONS = [
  'Colombo Main Branch',
  'EASY BABY - STORE',
  'EASY BABY - BUTTALA',
  'EASY BABY - MOUNT LAVINIA',
  'Kandy Central Branch',
]

const DEPARTMENT_OPTIONS = [
  'Sales',
  'Management',
  'Store & Warehouse',
  'Accounts & Finance',
  'Cashier Counter',
  'Customer Care',
  'Operations',
]

const ROLE_OPTIONS = [
  'LEVEL 1',
  'LEVEL 2',
  'Sales Manager',
  'Cashier',
  'Sales Rep',
  'Store Keeper',
  'Accountant',
  'Other',
]

const SALARY_TYPE_OPTIONS = [
  'Monthly',
  'Daily',
  'Commission Based',
  'Hourly',
]

export const StaffPage: React.FC = () => {
  const navigate = useNavigate()
  const params = useParams()
  const queryClient = useQueryClient()

  // Filters & State
  const [searchTerm, setSearchTerm] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'active' | 'all' | 'inactive'>('active')
  const [departmentFilter, setDepartmentFilter] = useState<string>('all')
  const [roleFilter, setRoleFilter] = useState<string>('all')
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table')
  const [page, setPage] = useState(1)
  const pageSize = 15

  // Modal State
  const [showModal, setShowModal] = useState(false)
  const [activeTab, setActiveTab] = useState<'general' | 'compensation' | 'branches'>('general')
  const [formData, setFormData] = useState<StaffFormData>(defaultStaffFormData)
  const [isEditing, setIsEditing] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)

  // Details Modal
  const [detailsModalStaff, setDetailsModalStaff] = useState<StaffProfile | null>(null)
  const [statusConfirmStaff, setStatusConfirmStaff] = useState<StaffProfile | null>(null)

  // Notification Toast
  const [toast, setToast] = useState<{ message: string; isError?: boolean } | null>(null)
  const notify = (message: string, isError = false) => {
    setToast({ message, isError })
    setTimeout(() => setToast(null), 3500)
  }

  // Load Branches Lookup
  const { data: dbBranches = [] } = useQuery({
    queryKey: ['lookup', 'branches'],
    queryFn: () => listLookup('branches', 'name'),
  })

  const availableBranches = dbBranches.length > 0
    ? dbBranches.map((b) => b.label)
    : DEFAULT_BRANCH_OPTIONS

  // Load Staff List
  const staffQuery = useQuery({
    queryKey: ['staff-profiles-list', statusFilter, appliedSearch],
    queryFn: () =>
      listStaff({
        status: statusFilter,
        search: appliedSearch || undefined,
      }),
    staleTime: 0,
    refetchOnMount: 'always',
  })

  const staffList = staffQuery.data ?? []

  // Check URL param to open details drawer automatically
  useEffect(() => {
    const staffIdParam = params.id
    if (staffIdParam && staffList.length > 0 && !detailsModalStaff) {
      const match = staffList.find(
        (s) => s.id === staffIdParam || s.staff_code === staffIdParam
      )
      if (match) {
        setDetailsModalStaff(match)
      }
    }
  }, [params.id, staffList])

  // Filtered staff based on departmental and role selectors
  const filteredStaff = useMemo(() => {
    return staffList.filter((s) => {
      const matchDept = departmentFilter === 'all' || s.department_name === departmentFilter
      const matchRole = roleFilter === 'all' || s.role_level === roleFilter || s.designation === roleFilter
      return matchDept && matchRole
    })
  }, [staffList, departmentFilter, roleFilter])

  const totalPages = Math.max(1, Math.ceil(filteredStaff.length / pageSize))
  const paginatedStaff = filteredStaff.slice((page - 1) * pageSize, page * pageSize)

  // KPI Calculations
  const kpis = useMemo(() => {
    const total = staffList.length
    const active = staffList.filter((s) => s.is_active).length
    const cashiers = staffList.filter((s) => s.role_level === 'Cashier' || s.department_name === 'Cashier Counter').length
    const management = staffList.filter((s) => s.role_level === 'LEVEL 1' || s.role_level === 'Sales Manager' || s.department_name === 'Management').length
    const salesReps = staffList.filter((s) => s.role_level === 'Sales Rep' || s.sales_in).length
    const multiBranch = staffList.filter((s) => Array.isArray(s.branches) && s.branches.length > 1).length

    return {
      total,
      active,
      cashiers,
      management,
      salesReps,
      multiBranch,
    }
  }, [staffList])

  // Auto-generate code
  const getNextStaffCode = () => {
    if (staffList.length === 0) return '001'
    const numericCodes = staffList
      .map((s) => parseInt(s.staff_code.replace(/\D/g, ''), 10))
      .filter((n) => !isNaN(n))
    const maxNum = numericCodes.length > 0 ? Math.max(...numericCodes) : 0
    return String(maxNum + 1).padStart(3, '0')
  }

  const handleOpenAdd = () => {
    setIsEditing(false)
    setFormData({
      ...defaultStaffFormData,
      staff_code: getNextStaffCode(),
    })
    setActiveTab('general')
    setModalError(null)
    setShowModal(true)
  }

  const handleOpenEdit = (staff: StaffProfile) => {
    setIsEditing(true)
    setFormData({
      id: staff.id,
      staff_code: staff.staff_code || '',
      first_name: staff.first_name || '',
      nick_name: staff.nick_name || staff.first_name || '',
      nic: staff.nic || '',
      dob: staff.dob || '',
      gender: (staff.gender === 'FEMALE' ? 'FEMALE' : 'MALE'),
      address: staff.address || '',
      area: staff.area || '',
      mobile_number: staff.mobile_number || '',
      telephone_no: staff.telephone_no || '',
      email: staff.email || '',
      is_active: staff.is_active,
      sales_in: staff.sales_in ?? true,
      sales_target: staff.sales_target ?? false,
      branches: Array.isArray(staff.branches) && staff.branches.length > 0 ? staff.branches : ['Colombo Main Branch'],
      joined_date: staff.joined_date || '',
      department_name: staff.department_name || 'Sales',
      role_level: staff.role_level || 'LEVEL 1',
      salary_type: staff.salary_type || 'Monthly',
      commission_rate: staff.commission_rate ?? 0,
      vehicle_no: staff.vehicle_no || '',
      staff_short_key: staff.staff_short_key || '',
    })
    setActiveTab('general')
    setModalError(null)
    setShowModal(true)
  }

  // Save Mutation
  const saveStaffMutation = useMutation({
    mutationFn: async () => {
      if (!formData.first_name.trim()) {
        throw new Error('Staff Name is required.')
      }
      if (!formData.mobile_number.trim()) {
        throw new Error('Mobile No is required.')
      }

      if (isEditing && formData.id) {
        return updateStaff(formData.id, {
          first_name: formData.first_name.trim(),
          nick_name: formData.nick_name.trim() || undefined,
          nic: formData.nic.trim() || undefined,
          dob: formData.dob || undefined,
          gender: formData.gender,
          address: formData.address.trim(),
          area: formData.area.trim(),
          mobile_number: formData.mobile_number.trim(),
          telephone_no: formData.telephone_no.trim(),
          email: formData.email.trim(),
          is_active: formData.is_active,
          sales_in: formData.sales_in,
          sales_target: formData.sales_target,
          branches: formData.branches,
          joined_date: formData.joined_date || undefined,
          department_name: formData.department_name,
          role_level: formData.role_level,
          designation: formData.role_level,
          salary_type: formData.salary_type,
          commission_rate: Number(formData.commission_rate) || 0,
          vehicle_no: formData.vehicle_no.trim(),
          staff_short_key: formData.staff_short_key.trim(),
        })
      } else {
        return createStaff({
          staff_code: formData.staff_code.trim() || undefined,
          first_name: formData.first_name.trim(),
          nick_name: formData.nick_name.trim() || undefined,
          nic: formData.nic.trim() || undefined,
          dob: formData.dob || undefined,
          gender: formData.gender,
          address: formData.address.trim(),
          area: formData.area.trim(),
          mobile_number: formData.mobile_number.trim(),
          telephone_no: formData.telephone_no.trim(),
          email: formData.email.trim(),
          is_active: formData.is_active,
          sales_in: formData.sales_in,
          sales_target: formData.sales_target,
          branches: formData.branches,
          joined_date: formData.joined_date || undefined,
          department_name: formData.department_name,
          role_level: formData.role_level,
          designation: formData.role_level,
          salary_type: formData.salary_type,
          commission_rate: Number(formData.commission_rate) || 0,
          vehicle_no: formData.vehicle_no.trim(),
          staff_short_key: formData.staff_short_key.trim(),
        })
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['staff-profiles-list'] })
      queryClient.invalidateQueries({ queryKey: ['staff-profiles'] })
      queryClient.invalidateQueries({ queryKey: ['staff-list'] })
      queryClient.invalidateQueries({ queryKey: ['staff-privilege-users'] })
      queryClient.invalidateQueries({ queryKey: ['audit-trail'] })
      notify(isEditing ? 'Staff details updated successfully' : 'Staff registered successfully')
      setShowModal(false)
    },
    onError: (err) => {
      setModalError(getErrorMessage(err))
    },
  })

  // Toggle Status Mutation
  const toggleStatusMutation = useMutation({
    mutationFn: async ({ id, is_active }: { id: string; is_active: boolean }) => {
      return toggleStaffStatus(id, is_active)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['staff-profiles-list'] })
      queryClient.invalidateQueries({ queryKey: ['staff-profiles'] })
      queryClient.invalidateQueries({ queryKey: ['staff-list'] })
      queryClient.invalidateQueries({ queryKey: ['staff-privilege-users'] })
      queryClient.invalidateQueries({ queryKey: ['audit-trail'] })
      setStatusConfirmStaff(null)
      notify('Staff status updated successfully')
    },
    onError: (err) => {
      notify(getErrorMessage(err), true)
    },
  })

  const handleToggleBranch = (branchName: string) => {
    setFormData((prev) => {
      const exists = prev.branches.includes(branchName)
      const newBranches = exists
        ? prev.branches.filter((b) => b !== branchName)
        : [...prev.branches, branchName]
      return { ...prev, branches: newBranches }
    })
  }

  // Export CSV
  const handleExportCSV = () => {
    if (!filteredStaff.length) {
      notify('No staff records to export', true)
      return
    }

    const headers = [
      'Staff Code',
      'Full Name',
      'NIC',
      'Mobile Number',
      'Email',
      'Department',
      'Role / Designation',
      'Branches',
      'Joined Date',
      'Salary Type',
      'Commission Rate %',
      'Status',
    ]

    const csvRows = [headers.join(',')]
    filteredStaff.forEach((s) => {
      const row = [
        `"${s.staff_code}"`,
        `"${s.first_name} ${s.last_name || ''}"`,
        `"${s.nic || ''}"`,
        `"${s.mobile_number}"`,
        `"${s.email || ''}"`,
        `"${s.department_name || ''}"`,
        `"${s.role_level || s.designation || ''}"`,
        `"${(Array.isArray(s.branches) ? s.branches.join('; ') : s.branch_name || '').replace(/"/g, '""')}"`,
        `"${s.joined_date || ''}"`,
        `"${s.salary_type || ''}"`,
        Number(s.commission_rate || 0).toFixed(2),
        `"${s.is_active ? 'ACTIVE' : 'INACTIVE'}"`,
      ]
      csvRows.push(row.join(','))
    })

    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.setAttribute('download', `staff_directory_${new Date().toISOString().split('T')[0]}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    notify('Staff directory exported to CSV successfully.')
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
            <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0" />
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
            onClick={() => navigate('/admin/staff')}
            className="px-3 py-1.5 rounded-lg bg-[#164e48] text-[#38d4c5] font-semibold border border-[#38d4c5]/40 shadow-sm flex items-center gap-1.5"
          >
            <UserCheck className="w-3.5 h-3.5" />
            Staff Details & Directory
          </button>

          <button
            onClick={() => navigate('/admin/security')}
            className="px-3 py-1.5 rounded-lg text-[#9cbab6] hover:bg-[#0c2f2c] hover:text-[#e2f1ef] transition-all flex items-center gap-1.5"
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
            <span className="text-emerald-300 font-semibold">{kpis.active} Active Personnel</span>
          </div>
        </div>
      </div>

      {/* Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-gradient-to-r from-[#082321] via-[#0a2f2b] to-[#041a18] border border-[#164e48] rounded-2xl p-6 shadow-2xl relative overflow-hidden">
        <div className="absolute top-0 right-0 w-96 h-96 bg-[#38d4c5]/5 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20"></div>

        <div className="relative z-10 flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-[#0c2f2c] border border-[#38d4c5]/30 flex items-center justify-center text-[#38d4c5] shadow-lg shadow-[#38d4c5]/10 shrink-0">
            <Users className="w-7 h-7" />
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-[#e2f1ef]">
                Staff Details & Personnel Directory
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#164e48] text-[#38d4c5] border border-[#38d4c5]/30">
                HR & Operations
              </span>
            </div>
            <p className="text-sm text-[#9cbab6] mt-1 max-w-xl">
              Employee profiles, branch authorizations, compensation structures, sales parameters, and security clearance tracking.
            </p>
          </div>
        </div>

        <div className="relative z-10 flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => staffQuery.refetch()}
            disabled={staffQuery.isRefetching}
            className="px-3.5 py-2 rounded-xl bg-[#082321] hover:bg-[#0c2f2c] text-[#9cbab6] hover:text-[#38d4c5] border border-[#164e48] transition-all flex items-center gap-2 text-sm font-medium shadow-sm"
            title="Refresh Directory"
          >
            <RefreshCw className={`w-4 h-4 ${staffQuery.isRefetching ? 'animate-spin text-[#38d4c5]' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            onClick={handleExportCSV}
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
            <span>Print Directory</span>
          </button>

          <button
            onClick={handleOpenAdd}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white font-semibold shadow-lg shadow-teal-900/40 hover:shadow-teal-800/60 transition-all flex items-center gap-2 text-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Register Staff</span>
          </button>
        </div>
      </div>

      {/* 5 Executive KPI Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {/* 1. Active Headcount */}
        <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl p-4 shadow-xl relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between text-xs text-[#9cbab6] font-semibold uppercase tracking-wider">
            <span>Staff Headcount</span>
            <Users className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="mt-3">
            <p className="text-xs text-[#9cbab6]">Active workforce</p>
            <p className="text-xl font-bold font-mono text-emerald-400 mt-0.5">
              {kpis.active} <span className="text-xs font-normal text-[#9cbab6]">/ {kpis.total} Total</span>
            </p>
          </div>
        </div>

        {/* 2. Cashiers & Retail */}
        <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl p-4 shadow-xl relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between text-xs text-sky-400 font-semibold uppercase tracking-wider">
            <span>POS Cashiers</span>
            <CreditCard className="w-4 h-4 text-sky-400" />
          </div>
          <div className="mt-3">
            <p className="text-xs text-[#9cbab6]">Counter till operators</p>
            <p className="text-xl font-bold font-mono text-sky-400 mt-0.5">
              {kpis.cashiers} <span className="text-xs font-normal text-[#9cbab6]">Cashiers</span>
            </p>
          </div>
        </div>

        {/* 3. Management & Admin */}
        <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl p-4 shadow-xl relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between text-xs text-amber-400 font-semibold uppercase tracking-wider">
            <span>Management</span>
            <BadgeCheck className="w-4 h-4 text-amber-400" />
          </div>
          <div className="mt-3">
            <p className="text-xs text-[#9cbab6]">Supervisors & Leads</p>
            <p className="text-xl font-bold font-mono text-amber-400 mt-0.5">
              {kpis.management} <span className="text-xs font-normal text-[#9cbab6]">Officers</span>
            </p>
          </div>
        </div>

        {/* 4. Sales Reps */}
        <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl p-4 shadow-xl relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between text-xs text-indigo-400 font-semibold uppercase tracking-wider">
            <span>Sales Force</span>
            <Award className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="mt-3">
            <p className="text-xs text-[#9cbab6]">Commission enabled</p>
            <p className="text-xl font-bold font-mono text-indigo-300 mt-0.5">
              {kpis.salesReps} <span className="text-xs font-normal text-[#9cbab6]">Reps</span>
            </p>
          </div>
        </div>

        {/* 5. Multi-Branch Authorized */}
        <div className="bg-gradient-to-br from-[#0a2f2b] to-[#041a18] border border-[#38d4c5]/40 rounded-2xl p-4 shadow-2xl relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between text-xs text-[#38d4c5] font-semibold uppercase tracking-wider">
            <span>Cross-Branch Staff</span>
            <Building className="w-4 h-4 text-[#38d4c5]" />
          </div>
          <div className="mt-3">
            <p className="text-xs text-[#9cbab6]">Multi-store clearance</p>
            <p className="text-xl font-bold font-mono text-[#38d4c5] mt-0.5">
              {kpis.multiBranch} <span className="text-xs font-normal text-[#9cbab6]">Authorized</span>
            </p>
          </div>
        </div>
      </div>

      {/* Control Filter Toolbar */}
      <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl p-4 shadow-xl space-y-4 backdrop-blur-md">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Search */}
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#9cbab6] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search staff name, code (e.g. 001), mobile, or NIC..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  setAppliedSearch(searchTerm)
                  setPage(1)
                }
              }}
              className="w-full pl-9 pr-4 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-[#e2f1ef] placeholder-[#9cbab6]/50 focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
            />
          </div>

          {/* Quick Filters */}
          <div className="flex flex-wrap items-center gap-3">
            {/* Department Filter */}
            <select
              value={departmentFilter}
              onChange={(e) => {
                setDepartmentFilter(e.target.value)
                setPage(1)
              }}
              className="px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-xs text-[#e2f1ef] font-semibold focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
            >
              <option value="all" className="bg-[#082321]">All Departments</option>
              {DEPARTMENT_OPTIONS.map((d) => (
                <option key={d} value={d} className="bg-[#082321]">{d}</option>
              ))}
            </select>

            {/* Role Filter */}
            <select
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value)
                setPage(1)
              }}
              className="px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-xs text-[#e2f1ef] font-semibold focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
            >
              <option value="all" className="bg-[#082321]">All Roles</option>
              {ROLE_OPTIONS.map((r) => (
                <option key={r} value={r} className="bg-[#082321]">{r}</option>
              ))}
            </select>

            {/* Status Filter */}
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as any)
                setPage(1)
              }}
              className="px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-xs text-[#e2f1ef] font-semibold focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
            >
              <option value="active" className="bg-[#082321]">Active Only</option>
              <option value="all" className="bg-[#082321]">All Statuses</option>
              <option value="inactive" className="bg-[#082321]">Inactive Only</option>
            </select>

            {/* View Mode Toggle */}
            <div className="flex items-center bg-[#061e1c] border border-[#164e48] rounded-xl p-1">
              <button
                onClick={() => setViewMode('table')}
                className={`p-1.5 rounded-lg transition-colors ${
                  viewMode === 'table' ? 'bg-[#164e48] text-[#38d4c5]' : 'text-[#9cbab6] hover:text-white'
                }`}
                title="Table View"
              >
                <List className="w-4 h-4" />
              </button>
              <button
                onClick={() => setViewMode('grid')}
                className={`p-1.5 rounded-lg transition-colors ${
                  viewMode === 'grid' ? 'bg-[#164e48] text-[#38d4c5]' : 'text-[#9cbab6] hover:text-white'
                }`}
                title="Profile Cards Grid"
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Staff Content View */}
      {viewMode === 'table' ? (
        /* Table View */
        <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl shadow-xl overflow-hidden backdrop-blur-md">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="border-b border-[#164e48] text-xs font-semibold uppercase text-[#9cbab6] tracking-wider bg-[#0a2f2b]/80">
                  <th className="py-3.5 px-4 w-20">Code</th>
                  <th className="py-3.5 px-4">Staff Member</th>
                  <th className="py-3.5 px-4">Mobile & Contact</th>
                  <th className="py-3.5 px-4">Department & Role</th>
                  <th className="py-3.5 px-4">Assigned Branches</th>
                  <th className="py-3.5 px-4 text-center">Status</th>
                  <th className="py-3.5 px-4 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#164e48]/60">
                {staffQuery.isLoading ? (
                  <tr>
                    <td colSpan={7} className="py-16 text-center text-[#9cbab6]">
                      <RefreshCw className="w-6 h-6 animate-spin mx-auto text-[#38d4c5] mb-2" />
                      <span>Loading staff directory...</span>
                    </td>
                  </tr>
                ) : paginatedStaff.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-16 text-center text-[#9cbab6]">
                      <Users className="w-10 h-10 mx-auto text-[#164e48] mb-2" />
                      <p className="text-base font-semibold text-white">No Staff Members Found</p>
                      <p className="text-xs text-[#9cbab6] mt-1">Try adjusting your search query or department filters.</p>
                    </td>
                  </tr>
                ) : (
                  paginatedStaff.map((staff) => (
                    <tr
                      key={staff.id}
                      onClick={() => setDetailsModalStaff(staff)}
                      className="hover:bg-[#0c2f2c]/50 transition-colors cursor-pointer"
                    >
                      {/* Code */}
                      <td className="py-3.5 px-4 font-mono font-bold text-[#38d4c5] whitespace-nowrap">
                        {staff.staff_code}
                      </td>

                      {/* Name & NIC */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-xl bg-[#0c2f2c] border border-[#164e48] text-[#38d4c5] font-bold text-xs flex items-center justify-center shrink-0">
                            {staff.first_name.charAt(0)}{staff.last_name ? staff.last_name.charAt(0) : ''}
                          </div>
                          <div>
                            <div className="font-bold text-white text-sm">
                              {staff.first_name} {staff.last_name || ''}
                            </div>
                            <div className="text-xs text-[#9cbab6]">
                              {staff.nic ? `NIC: ${staff.nic}` : (staff.area || 'Colombo')}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Contact */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="text-xs text-[#e2f1ef] font-mono flex items-center gap-1.5">
                          <Phone className="w-3 h-3 text-[#38d4c5]" />
                          <span>{staff.mobile_number}</span>
                        </div>
                        {staff.email && (
                          <div className="text-[11px] text-[#9cbab6] truncate max-w-[180px]">
                            {staff.email}
                          </div>
                        )}
                      </td>

                      {/* Department & Role */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className="text-xs font-semibold text-[#e2f1ef] block">
                          {staff.role_level || staff.designation || 'LEVEL 1'}
                        </span>
                        <span className="text-[11px] text-[#9cbab6]">
                          {staff.department_name || 'Sales Department'}
                        </span>
                      </td>

                      {/* Branches */}
                      <td className="py-3.5 px-4 max-w-xs">
                        <div className="flex flex-wrap gap-1">
                          {Array.isArray(staff.branches) && staff.branches.length > 0 ? (
                            staff.branches.slice(0, 2).map((b, i) => (
                              <span key={i} className="text-[10px] bg-[#0c2f2c] text-[#38d4c5] px-2 py-0.5 rounded border border-[#164e48] truncate max-w-[120px]">
                                {b}
                              </span>
                            ))
                          ) : (
                            <span className="text-[10px] bg-[#0c2f2c] text-[#38d4c5] px-2 py-0.5 rounded border border-[#164e48]">
                              {staff.branch_name || 'Colombo Main Branch'}
                            </span>
                          )}
                          {Array.isArray(staff.branches) && staff.branches.length > 2 && (
                            <span className="text-[10px] text-[#9cbab6]">+{staff.branches.length - 2} more</span>
                          )}
                        </div>
                      </td>

                      {/* Status */}
                      <td className="py-3.5 px-4 text-center whitespace-nowrap">
                        <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                          staff.is_active
                            ? 'bg-emerald-950/80 text-emerald-300 border-emerald-500/40'
                            : 'bg-rose-950/80 text-rose-300 border-rose-500/40'
                        }`}>
                          {staff.is_active ? 'ACTIVE' : 'INACTIVE'}
                        </span>
                      </td>

                      {/* Actions */}
                      <td className="py-3.5 px-4 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDetailsModalStaff(staff)}
                            title="View Full Staff Dossier"
                            className="px-2.5 py-1 rounded-lg bg-[#061e1c] hover:bg-[#164e48] text-[#38d4c5] border border-[#164e48] text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Details</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleOpenEdit(staff)}
                            title="Edit Staff Member"
                            className="p-1.5 rounded-lg bg-[#061e1c] hover:bg-[#164e48] text-[#9cbab6] hover:text-[#e2f1ef] border border-[#164e48]"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => setStatusConfirmStaff(staff)}
                            title={staff.is_active ? 'Deactivate Staff' : 'Activate Staff'}
                            className={`p-1.5 rounded-lg border transition-colors ${
                              staff.is_active
                                ? 'bg-rose-950/40 hover:bg-rose-900/60 text-rose-400 border-rose-800/40'
                                : 'bg-emerald-950/40 hover:bg-emerald-900/60 text-emerald-400 border-emerald-800/40'
                            }`}
                          >
                            {staff.is_active ? <X className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="p-4 border-t border-[#164e48] flex items-center justify-between text-xs text-[#9cbab6]">
            <div>
              Showing {paginatedStaff.length} of {filteredStaff.length} staff members
            </div>
            <div className="flex items-center gap-2">
              <button
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1 bg-[#061e1c] border border-[#164e48] rounded-lg disabled:opacity-40"
              >
                Previous
              </button>
              <span className="font-mono font-bold text-[#38d4c5] px-2">
                {page} / {totalPages}
              </span>
              <button
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-3 py-1 bg-[#061e1c] border border-[#164e48] rounded-lg disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* Grid Profile Cards View */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {paginatedStaff.map((staff) => (
            <div
              key={staff.id}
              onClick={() => setDetailsModalStaff(staff)}
              className="bg-[#082321]/90 border border-[#164e48] hover:border-[#38d4c5]/50 rounded-2xl p-5 shadow-xl space-y-4 backdrop-blur-md cursor-pointer transition-all hover:bg-[#0c2f2c]/50 relative"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-[#0c2f2c] border border-[#38d4c5]/30 text-[#38d4c5] font-bold text-base flex items-center justify-center shadow-lg shrink-0">
                    {staff.first_name.charAt(0)}{staff.last_name ? staff.last_name.charAt(0) : ''}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-bold text-white text-base">{staff.first_name} {staff.last_name || ''}</h3>
                      <span className="font-mono text-xs font-bold text-[#38d4c5]">#{staff.staff_code}</span>
                    </div>
                    <p className="text-xs text-[#9cbab6] mt-0.5">{staff.role_level || staff.designation || 'Staff Member'}</p>
                  </div>
                </div>

                <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                  staff.is_active
                    ? 'bg-emerald-950/80 text-emerald-300 border-emerald-500/40'
                    : 'bg-rose-950/80 text-rose-300 border-rose-500/40'
                }`}>
                  {staff.is_active ? 'ACTIVE' : 'INACTIVE'}
                </span>
              </div>

              <div className="space-y-1.5 text-xs text-[#9cbab6] border-y border-[#164e48]/50 py-3">
                <div className="flex items-center justify-between">
                  <span>Department:</span>
                  <span className="text-white font-medium">{staff.department_name || 'Sales'}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Mobile:</span>
                  <span className="font-mono text-[#38d4c5]">{staff.mobile_number}</span>
                </div>
                {staff.nic && (
                  <div className="flex items-center justify-between">
                    <span>NIC:</span>
                    <span className="font-mono text-[#e2f1ef]">{staff.nic}</span>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span>Commission:</span>
                  <span className="text-emerald-400 font-mono font-bold">{Number(staff.commission_rate || 0)}%</span>
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    setDetailsModalStaff(staff)
                  }}
                  className="px-3 py-1.5 bg-[#061e1c] hover:bg-[#164e48] text-[#38d4c5] border border-[#164e48] rounded-xl text-xs font-semibold flex items-center gap-1.5"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>View Details</span>
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    handleOpenEdit(staff)
                  }}
                  className="px-3 py-1.5 bg-[#061e1c] hover:bg-[#164e48] text-[#9cbab6] hover:text-white border border-[#164e48] rounded-xl text-xs font-medium flex items-center gap-1.5"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          MODAL 1: Full Staff Profile / Dossier Inspection
      ───────────────────────────────────────────────────────────── */}
      {detailsModalStaff && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#082321] border border-[#164e48] w-full max-w-2xl max-h-[90vh] rounded-2xl shadow-2xl space-y-4 text-[#e2f1ef] relative overflow-hidden flex flex-col">
            {/* Header */}
            <div className="p-5 border-b border-[#164e48] flex items-center justify-between shrink-0 bg-[#0a2f2b]/80">
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-2xl bg-[#0c2f2c] border border-[#38d4c5]/40 text-[#38d4c5] font-bold text-lg flex items-center justify-center shadow-lg">
                  {detailsModalStaff.first_name.charAt(0)}{detailsModalStaff.last_name ? detailsModalStaff.last_name.charAt(0) : ''}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-lg font-bold text-white">
                      {detailsModalStaff.first_name} {detailsModalStaff.last_name || ''}
                    </h3>
                    <span className="font-mono text-xs font-bold text-[#38d4c5] bg-[#031413] px-2 py-0.5 rounded border border-[#164e48]">
                      #{detailsModalStaff.staff_code}
                    </span>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                      detailsModalStaff.is_active
                        ? 'bg-emerald-950/80 text-emerald-300 border-emerald-500/40'
                        : 'bg-rose-950/80 text-rose-300 border-rose-500/40'
                    }`}>
                      {detailsModalStaff.is_active ? 'ACTIVE' : 'INACTIVE'}
                    </span>
                  </div>
                  <p className="text-xs text-[#9cbab6] mt-0.5">
                    {detailsModalStaff.role_level || detailsModalStaff.designation || 'Staff Member'} &bull; {detailsModalStaff.department_name || 'General Operations'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 py-1.5 rounded-lg bg-[#061e1c] hover:bg-[#164e48] text-[#38d4c5] border border-[#164e48] text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Dossier</span>
                </button>
                <button
                  onClick={() => setDetailsModalStaff(null)}
                  className="p-1.5 text-[#9cbab6] hover:text-[#e2f1ef] rounded-lg hover:bg-[#0c2f2c] transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {/* Section 1: Personal Credentials */}
              <div className="bg-[#061e1c] p-4 rounded-xl border border-[#164e48] space-y-3">
                <h4 className="font-bold text-[#38d4c5] uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                  <User className="w-4 h-4" />
                  Personal Credentials & Identity
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-1">
                  <div>
                    <span className="text-[#9cbab6] block">Full Legal Name</span>
                    <span className="font-semibold text-white">{detailsModalStaff.first_name} {detailsModalStaff.last_name || '—'}</span>
                  </div>
                  <div>
                    <span className="text-[#9cbab6] block">Nickname / Call Name</span>
                    <span className="font-semibold text-white">{detailsModalStaff.nick_name || '—'}</span>
                  </div>
                  <div>
                    <span className="text-[#9cbab6] block">National Identity Card (NIC)</span>
                    <span className="font-mono font-semibold text-[#38d4c5]">{detailsModalStaff.nic || '—'}</span>
                  </div>
                  <div>
                    <span className="text-[#9cbab6] block">Date of Birth</span>
                    <span className="font-mono text-white">{detailsModalStaff.dob || '—'}</span>
                  </div>
                  <div>
                    <span className="text-[#9cbab6] block">Gender</span>
                    <span className="font-semibold text-white capitalize">{detailsModalStaff.gender || 'MALE'}</span>
                  </div>
                  <div>
                    <span className="text-[#9cbab6] block">Territory / Area</span>
                    <span className="font-semibold text-white">{detailsModalStaff.area || 'Colombo'}</span>
                  </div>
                </div>
              </div>

              {/* Section 2: Contact Information */}
              <div className="bg-[#061e1c] p-4 rounded-xl border border-[#164e48] space-y-3">
                <h4 className="font-bold text-[#38d4c5] uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                  <Phone className="w-4 h-4" />
                  Contact & Residential Information
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <span className="text-[#9cbab6] block">Primary Mobile</span>
                    <span className="font-mono font-bold text-emerald-400">{detailsModalStaff.mobile_number}</span>
                  </div>
                  <div>
                    <span className="text-[#9cbab6] block">Fixed Telephone</span>
                    <span className="font-mono text-white">{detailsModalStaff.telephone_no || '—'}</span>
                  </div>
                  <div>
                    <span className="text-[#9cbab6] block">Corporate Email</span>
                    <span className="text-[#38d4c5]">{detailsModalStaff.email || '—'}</span>
                  </div>
                  <div>
                    <span className="text-[#9cbab6] block">Residential Address</span>
                    <span className="text-white">{detailsModalStaff.address || '—'}</span>
                  </div>
                </div>
              </div>

              {/* Section 3: Employment, Compensation & Clearance */}
              <div className="bg-[#061e1c] p-4 rounded-xl border border-[#164e48] space-y-3">
                <h4 className="font-bold text-[#38d4c5] uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                  <BadgeCheck className="w-4 h-4" />
                  Employment, Compensation & Operational Clearance
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-1">
                  <div>
                    <span className="text-[#9cbab6] block">Department</span>
                    <span className="font-semibold text-white">{detailsModalStaff.department_name || 'Sales'}</span>
                  </div>
                  <div>
                    <span className="text-[#9cbab6] block">Role Designation</span>
                    <span className="font-semibold text-[#38d4c5]">{detailsModalStaff.role_level || detailsModalStaff.designation}</span>
                  </div>
                  <div>
                    <span className="text-[#9cbab6] block">Date Joined</span>
                    <span className="font-mono text-white">{detailsModalStaff.joined_date || '—'}</span>
                  </div>
                  <div>
                    <span className="text-[#9cbab6] block">Salary Remuneration</span>
                    <span className="font-semibold text-white">{detailsModalStaff.salary_type || 'Monthly'}</span>
                  </div>
                  <div>
                    <span className="text-[#9cbab6] block">Sales Commission</span>
                    <span className="font-mono font-bold text-emerald-400">{Number(detailsModalStaff.commission_rate || 0)}%</span>
                  </div>
                  <div>
                    <span className="text-[#9cbab6] block">Vehicle Number</span>
                    <span className="font-mono text-white">{detailsModalStaff.vehicle_no || '—'}</span>
                  </div>
                  <div>
                    <span className="text-[#9cbab6] block">POS Sales Allowed</span>
                    <span className={`font-bold ${detailsModalStaff.sales_in ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {detailsModalStaff.sales_in ? 'Authorized' : 'Restricted'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#9cbab6] block">Sales Target Enforced</span>
                    <span className="font-bold text-white">{detailsModalStaff.sales_target ? 'Active Target' : 'None'}</span>
                  </div>
                  <div>
                    <span className="text-[#9cbab6] block">POS Terminal Short Key</span>
                    <span className="font-mono font-bold text-[#38d4c5]">{detailsModalStaff.staff_short_key || '—'}</span>
                  </div>
                </div>
              </div>

              {/* Section 4: Authorized Operating Branches */}
              <div className="bg-[#061e1c] p-4 rounded-xl border border-[#164e48] space-y-2.5">
                <h4 className="font-bold text-[#38d4c5] uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                  <Building className="w-4 h-4" />
                  Authorized Operating Branches
                </h4>
                <div className="flex flex-wrap gap-2 pt-1">
                  {Array.isArray(detailsModalStaff.branches) && detailsModalStaff.branches.length > 0 ? (
                    detailsModalStaff.branches.map((b, i) => (
                      <span key={i} className="px-3 py-1 bg-[#0c2f2c] border border-[#38d4c5]/40 text-[#38d4c5] font-semibold text-xs rounded-lg flex items-center gap-1.5">
                        <Building className="w-3.5 h-3.5" />
                        {b}
                      </span>
                    ))
                  ) : (
                    <span className="px-3 py-1 bg-[#0c2f2c] border border-[#164e48] text-[#e2f1ef] text-xs rounded-lg">
                      {detailsModalStaff.branch_name || 'Colombo Main Branch'}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-[#164e48] flex items-center justify-between shrink-0 bg-[#0a2f2b]/80">
              <button
                type="button"
                onClick={() => {
                  const staff = detailsModalStaff
                  setDetailsModalStaff(null)
                  navigate('/admin/security')
                }}
                className="px-3.5 py-2 rounded-xl bg-[#061e1c] text-[#38d4c5] hover:text-white border border-[#164e48] hover:border-[#38d4c5]/40 text-xs font-semibold flex items-center gap-1.5 transition-all"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>Configure User Privilege Matrix</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const staff = detailsModalStaff
                    setDetailsModalStaff(null)
                    handleOpenEdit(staff)
                  }}
                  className="px-4 py-2 rounded-xl bg-[#061e1c] text-[#9cbab6] hover:text-white border border-[#164e48] text-xs font-semibold flex items-center gap-1.5"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  <span>Edit Profile</span>
                </button>

                <button
                  type="button"
                  onClick={() => setDetailsModalStaff(null)}
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white font-semibold text-xs shadow-lg shadow-teal-950/50"
                >
                  Close Dossier
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          MODAL 2: Create / Edit Staff Modal
      ───────────────────────────────────────────────────────────── */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#082321] border border-[#164e48] w-full max-w-2xl max-h-[90vh] rounded-2xl shadow-2xl space-y-4 text-[#e2f1ef] relative overflow-hidden flex flex-col">
            {/* Header */}
            <div className="p-5 border-b border-[#164e48] flex items-center justify-between shrink-0 bg-[#0a2f2b]/80">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#0c2f2c] border border-[#38d4c5]/40 text-[#38d4c5] flex items-center justify-center">
                  <UserCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">
                    {isEditing ? 'Edit Staff Profile' : 'Register New Staff Member'}
                  </h3>
                  <p className="text-xs text-[#9cbab6]">
                    Employee credentials, branch assignments & compensation
                  </p>
                </div>
              </div>

              <button
                onClick={() => setShowModal(false)}
                className="p-1.5 text-[#9cbab6] hover:text-[#e2f1ef] rounded-lg hover:bg-[#0c2f2c] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {modalError && (
              <div className="mx-5 p-3 bg-rose-950/80 border border-rose-500/50 rounded-xl text-rose-300 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            {/* Tabs */}
            <div className="px-5 border-b border-[#164e48] flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab('general')}
                className={`py-2 px-3 text-xs font-semibold border-b-2 transition-all ${
                  activeTab === 'general'
                    ? 'border-[#38d4c5] text-[#38d4c5]'
                    : 'border-transparent text-[#9cbab6] hover:text-white'
                }`}
              >
                General Identity
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('compensation')}
                className={`py-2 px-3 text-xs font-semibold border-b-2 transition-all ${
                  activeTab === 'compensation'
                    ? 'border-[#38d4c5] text-[#38d4c5]'
                    : 'border-transparent text-[#9cbab6] hover:text-white'
                }`}
              >
                Role & Compensation
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('branches')}
                className={`py-2 px-3 text-xs font-semibold border-b-2 transition-all ${
                  activeTab === 'branches'
                    ? 'border-[#38d4c5] text-[#38d4c5]'
                    : 'border-transparent text-[#9cbab6] hover:text-white'
                }`}
              >
                Branch Clearances ({formData.branches.length})
              </button>
            </div>

            {/* Tab Forms */}
            <form
              onSubmit={(e) => {
                e.preventDefault()
                saveStaffMutation.mutate()
              }}
              className="p-5 overflow-y-auto space-y-4 text-xs flex-1"
            >
              {activeTab === 'general' && (
                <div className="space-y-3.5">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                        Staff Code *
                      </label>
                      <input
                        type="text"
                        required
                        value={formData.staff_code}
                        onChange={(e) => setFormData({ ...formData, staff_code: e.target.value })}
                        className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm font-mono text-[#38d4c5] focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                        Staff Short Key
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. ZD"
                        value={formData.staff_short_key}
                        onChange={(e) => setFormData({ ...formData, staff_short_key: e.target.value })}
                        className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm font-mono text-white focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                        First / Full Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={formData.first_name}
                        onChange={(e) => setFormData({ ...formData, first_name: e.target.value })}
                        className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                        Nickname / Call Name
                      </label>
                      <input
                        type="text"
                        value={formData.nick_name}
                        onChange={(e) => setFormData({ ...formData, nick_name: e.target.value })}
                        className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                        NIC Number
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. 981234567V"
                        value={formData.nic}
                        onChange={(e) => setFormData({ ...formData, nic: e.target.value })}
                        className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm font-mono text-white focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                        Date of Birth
                      </label>
                      <input
                        type="date"
                        value={formData.dob}
                        onChange={(e) => setFormData({ ...formData, dob: e.target.value })}
                        className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                        Gender
                      </label>
                      <select
                        value={formData.gender}
                        onChange={(e) => setFormData({ ...formData, gender: e.target.value as any })}
                        className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                      >
                        <option value="MALE" className="bg-[#082321]">Male</option>
                        <option value="FEMALE" className="bg-[#082321]">Female</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                        Mobile Number *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="+94 77 123 4567"
                        value={formData.mobile_number}
                        onChange={(e) => setFormData({ ...formData, mobile_number: e.target.value })}
                        className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm font-mono text-white focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                        Telephone (Landline)
                      </label>
                      <input
                        type="text"
                        placeholder="+94 11 234 5678"
                        value={formData.telephone_no}
                        onChange={(e) => setFormData({ ...formData, telephone_no: e.target.value })}
                        className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm font-mono text-white focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                        Corporate Email
                      </label>
                      <input
                        type="email"
                        placeholder="staff@babybloom.lk"
                        value={formData.email}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                        className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                        Territory / Area
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Colombo Central"
                        value={formData.area}
                        onChange={(e) => setFormData({ ...formData, area: e.target.value })}
                        className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                      Residential Address
                    </label>
                    <textarea
                      rows={2}
                      placeholder="Street, Town, Province"
                      value={formData.address}
                      onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                      className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {activeTab === 'compensation' && (
                <div className="space-y-3.5">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                        Department
                      </label>
                      <select
                        value={formData.department_name}
                        onChange={(e) => setFormData({ ...formData, department_name: e.target.value })}
                        className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                      >
                        {DEPARTMENT_OPTIONS.map((d) => (
                          <option key={d} value={d} className="bg-[#082321]">{d}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                        Role Level / Designation
                      </label>
                      <select
                        value={formData.role_level}
                        onChange={(e) => setFormData({ ...formData, role_level: e.target.value })}
                        className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                      >
                        {ROLE_OPTIONS.map((r) => (
                          <option key={r} value={r} className="bg-[#082321]">{r}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                        Joined Date
                      </label>
                      <input
                        type="date"
                        value={formData.joined_date}
                        onChange={(e) => setFormData({ ...formData, joined_date: e.target.value })}
                        className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                        Salary Type
                      </label>
                      <select
                        value={formData.salary_type}
                        onChange={(e) => setFormData({ ...formData, salary_type: e.target.value })}
                        className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-white focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                      >
                        {SALARY_TYPE_OPTIONS.map((s) => (
                          <option key={s} value={s} className="bg-[#082321]">{s}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                        Commission Rate (%)
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="100"
                        value={formData.commission_rate}
                        onChange={(e) => setFormData({ ...formData, commission_rate: Number(e.target.value) })}
                        className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm font-mono text-emerald-400 focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                      Assigned Vehicle Number
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. WP-CAD-1234"
                      value={formData.vehicle_no}
                      onChange={(e) => setFormData({ ...formData, vehicle_no: e.target.value })}
                      className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm font-mono text-white focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                    />
                  </div>

                  <div className="pt-2 border-t border-[#164e48] space-y-2">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formData.sales_in}
                        onChange={(e) => setFormData({ ...formData, sales_in: e.target.checked })}
                        className="rounded border-[#164e48] text-[#38d4c5] focus:ring-0 bg-[#061e1c]"
                      />
                      <span>Authorized to perform Point of Sale (POS) and Counter Billing</span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formData.sales_target}
                        onChange={(e) => setFormData({ ...formData, sales_target: e.target.checked })}
                        className="rounded border-[#164e48] text-[#38d4c5] focus:ring-0 bg-[#061e1c]"
                      />
                      <span>Enforce Monthly Retail Sales Revenue Targets</span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formData.is_active}
                        onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
                        className="rounded border-[#164e48] text-[#38d4c5] focus:ring-0 bg-[#061e1c]"
                      />
                      <span>Staff Account is Active</span>
                    </label>
                  </div>
                </div>
              )}

              {activeTab === 'branches' && (
                <div className="space-y-3">
                  <p className="text-[#9cbab6]">
                    Select all branch stores where this staff member is authorized to access records and operate POS cash tills.
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
                    {availableBranches.map((branchName) => {
                      const isSelected = formData.branches.includes(branchName)
                      return (
                        <div
                          key={branchName}
                          onClick={() => handleToggleBranch(branchName)}
                          className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                            isSelected
                              ? 'bg-[#164e48] border-[#38d4c5] text-white shadow-sm'
                              : 'bg-[#061e1c] border-[#164e48] text-[#9cbab6] hover:text-white'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <Building className="w-4 h-4 text-[#38d4c5]" />
                            <span className="font-semibold">{branchName}</span>
                          </div>
                          <span className={`w-5 h-5 rounded-md flex items-center justify-center border ${
                            isSelected ? 'bg-[#38d4c5] border-[#38d4c5] text-slate-950' : 'border-[#164e48]'
                          }`}>
                            {isSelected && <CheckCircle2 className="w-4 h-4" />}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Submit Buttons */}
              <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#164e48]">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded-xl bg-[#061e1c] text-[#9cbab6] hover:text-white border border-[#164e48]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saveStaffMutation.isPending}
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white font-semibold flex items-center gap-2 shadow-lg shadow-teal-950/50"
                >
                  {saveStaffMutation.isPending && <RefreshCw className="w-4 h-4 animate-spin" />}
                  <span>{isEditing ? 'Update Staff Profile' : 'Save Staff Member'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          MODAL 3: Confirm Activate / Deactivate Modal
      ───────────────────────────────────────────────────────────── */}
      {statusConfirmStaff && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#082321] border border-[#164e48] w-full max-w-md rounded-2xl p-6 shadow-2xl space-y-4 text-[#e2f1ef] relative">
            <div className="flex items-center gap-3 text-amber-400">
              <AlertTriangle className="w-6 h-6" />
              <h3 className="text-lg font-bold text-white">
                {statusConfirmStaff.is_active ? 'Deactivate Staff Member?' : 'Activate Staff Member?'}
              </h3>
            </div>
            <p className="text-sm text-[#9cbab6]">
              Are you sure you want to {statusConfirmStaff.is_active ? 'deactivate' : 'activate'} staff member{' '}
              <strong className="text-white">{statusConfirmStaff.first_name} {statusConfirmStaff.last_name || ''}</strong> (Code: {statusConfirmStaff.staff_code})?
            </p>
            <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#164e48]">
              <button
                type="button"
                onClick={() => setStatusConfirmStaff(null)}
                className="px-4 py-2 rounded-xl bg-[#061e1c] text-[#9cbab6] hover:text-white border border-[#164e48] text-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() =>
                  toggleStatusMutation.mutate({
                    id: statusConfirmStaff.id,
                    is_active: !statusConfirmStaff.is_active,
                  })
                }
                disabled={toggleStatusMutation.isPending}
                className={`px-4 py-2 rounded-xl font-bold text-sm shadow-md ${
                  statusConfirmStaff.is_active
                    ? 'bg-rose-600 hover:bg-rose-500 text-white'
                    : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                }`}
              >
                {toggleStatusMutation.isPending ? 'Updating...' : statusConfirmStaff.is_active ? 'Yes, Deactivate' : 'Yes, Activate'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          PRINTABLE TEMPLATE: Staff Directory Register
      ───────────────────────────────────────────────────────────── */}
      <div id="staff-directory-printable" className="hidden">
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
                Official Staff Personnel Directory
              </h2>
            </div>
            <div style={{ textAlign: 'right', fontSize: '11px' }}>
              <p style={{ margin: '2px 0' }}><strong>Total Employees:</strong> {filteredStaff.length}</p>
              <p style={{ margin: '2px 0' }}><strong>Active:</strong> {filteredStaff.filter((s) => s.is_active).length}</p>
              <p style={{ margin: '2px 0' }}><strong>Generated On:</strong> {new Date().toLocaleDateString()}</p>
            </div>
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10px' }}>
            <thead>
              <tr style={{ background: '#f5f5f5', borderBottom: '1.5px solid #000' }}>
                <th style={{ padding: '6px 4px', textAlign: 'left', width: '8%' }}>Code</th>
                <th style={{ padding: '6px 4px', textAlign: 'left', width: '22%' }}>Full Name</th>
                <th style={{ padding: '6px 4px', textAlign: 'left', width: '15%' }}>Mobile</th>
                <th style={{ padding: '6px 4px', textAlign: 'left', width: '15%' }}>Department</th>
                <th style={{ padding: '6px 4px', textAlign: 'left', width: '15%' }}>Role</th>
                <th style={{ padding: '6px 4px', textAlign: 'left', width: '15%' }}>Branches</th>
                <th style={{ padding: '6px 4px', textAlign: 'center', width: '10%' }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {filteredStaff.map((s) => (
                <tr key={s.id} style={{ borderBottom: '1px solid #eee' }}>
                  <td style={{ padding: '5px 4px', fontFamily: 'monospace', fontWeight: 'bold' }}>{s.staff_code}</td>
                  <td style={{ padding: '5px 4px', fontWeight: 'bold' }}>{s.first_name} {s.last_name || ''}</td>
                  <td style={{ padding: '5px 4px' }}>{s.mobile_number}</td>
                  <td style={{ padding: '5px 4px' }}>{s.department_name || 'Sales'}</td>
                  <td style={{ padding: '5px 4px' }}>{s.role_level || s.designation}</td>
                  <td style={{ padding: '5px 4px' }}>{Array.isArray(s.branches) ? s.branches.join(', ') : s.branch_name}</td>
                  <td style={{ padding: '5px 4px', textAlign: 'center', fontWeight: 'bold', color: s.is_active ? '#047857' : '#b91c1c' }}>
                    {s.is_active ? 'ACTIVE' : 'INACTIVE'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '48px', paddingTop: '16px', fontSize: '11px' }}>
            <div style={{ textAlign: 'center', width: '28%', borderTop: '1px dashed #000', paddingTop: '4px' }}>
              Prepared By (HR Administrator)
            </div>
            <div style={{ textAlign: 'center', width: '28%', borderTop: '1px dashed #000', paddingTop: '4px' }}>
              Verified By (Internal Auditor)
            </div>
            <div style={{ textAlign: 'center', width: '28%', borderTop: '1px dashed #000', paddingTop: '4px' }}>
              Approved By (Head of Operations / Director)
            </div>
          </div>
        </div>
      </div>

      {/* ─────────────────────────────────────────────────────────────
          PRINTABLE TEMPLATE: Single Employee Bio Profile Dossier
      ───────────────────────────────────────────────────────────── */}
      {detailsModalStaff && (
        <div id="staff-profile-printable" className="hidden">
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
                  Staff Profile & Security Clearance Dossier
                </h2>
              </div>
              <div style={{ textAlign: 'right', fontSize: '11px' }}>
                <p style={{ margin: '2px 0' }}><strong>Staff Code:</strong> {detailsModalStaff.staff_code}</p>
                <p style={{ margin: '2px 0' }}><strong>Role:</strong> {detailsModalStaff.role_level || detailsModalStaff.designation}</p>
                <p style={{ margin: '2px 0' }}><strong>Status:</strong> {detailsModalStaff.is_active ? 'ACTIVE' : 'INACTIVE'}</p>
                <p style={{ margin: '2px 0' }}><strong>Printed:</strong> {new Date().toLocaleString()}</p>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '20px', fontSize: '11px' }}>
              <div style={{ padding: '12px', background: '#f5f5f5', border: '1px solid #ddd' }}>
                <h3 style={{ fontSize: '12px', fontWeight: 'bold', borderBottom: '1px solid #ccc', paddingBottom: '4px', margin: '0 0 8px' }}>
                  Identity & Personal Details
                </h3>
                <p style={{ margin: '3px 0' }}><strong>Full Name:</strong> {detailsModalStaff.first_name} {detailsModalStaff.last_name || ''}</p>
                <p style={{ margin: '3px 0' }}><strong>Nickname:</strong> {detailsModalStaff.nick_name || '—'}</p>
                <p style={{ margin: '3px 0' }}><strong>NIC Number:</strong> {detailsModalStaff.nic || '—'}</p>
                <p style={{ margin: '3px 0' }}><strong>Date of Birth:</strong> {detailsModalStaff.dob || '—'}</p>
                <p style={{ margin: '3px 0' }}><strong>Gender:</strong> {detailsModalStaff.gender || 'MALE'}</p>
                <p style={{ margin: '3px 0' }}><strong>Area:</strong> {detailsModalStaff.area || 'Colombo'}</p>
              </div>

              <div style={{ padding: '12px', background: '#f5f5f5', border: '1px solid #ddd' }}>
                <h3 style={{ fontSize: '12px', fontWeight: 'bold', borderBottom: '1px solid #ccc', paddingBottom: '4px', margin: '0 0 8px' }}>
                  Contact Information
                </h3>
                <p style={{ margin: '3px 0' }}><strong>Mobile No:</strong> {detailsModalStaff.mobile_number}</p>
                <p style={{ margin: '3px 0' }}><strong>Telephone:</strong> {detailsModalStaff.telephone_no || '—'}</p>
                <p style={{ margin: '3px 0' }}><strong>Email:</strong> {detailsModalStaff.email || '—'}</p>
                <p style={{ margin: '3px 0' }}><strong>Address:</strong> {detailsModalStaff.address || '—'}</p>
              </div>
            </div>

            <div style={{ padding: '12px', background: '#f5f5f5', border: '1px solid #ddd', marginBottom: '20px', fontSize: '11px' }}>
              <h3 style={{ fontSize: '12px', fontWeight: 'bold', borderBottom: '1px solid #ccc', paddingBottom: '4px', margin: '0 0 8px' }}>
                Employment, Branch Clearance & Compensation
              </h3>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
                <p style={{ margin: '2px 0' }}><strong>Department:</strong> {detailsModalStaff.department_name}</p>
                <p style={{ margin: '2px 0' }}><strong>Designation:</strong> {detailsModalStaff.role_level}</p>
                <p style={{ margin: '2px 0' }}><strong>Date Joined:</strong> {detailsModalStaff.joined_date || '—'}</p>
                <p style={{ margin: '2px 0' }}><strong>Salary Remuneration:</strong> {detailsModalStaff.salary_type || 'Monthly'}</p>
                <p style={{ margin: '2px 0' }}><strong>Commission Rate:</strong> {Number(detailsModalStaff.commission_rate || 0)}%</p>
                <p style={{ margin: '2px 0' }}><strong>Vehicle No:</strong> {detailsModalStaff.vehicle_no || '—'}</p>
                <p style={{ margin: '2px 0' }}><strong>POS Billing Authorized:</strong> {detailsModalStaff.sales_in ? 'YES' : 'NO'}</p>
                <p style={{ margin: '2px 0' }}><strong>Terminal Key:</strong> {detailsModalStaff.staff_short_key || '—'}</p>
                <p style={{ margin: '2px 0' }}><strong>Clearance Branches:</strong> {Array.isArray(detailsModalStaff.branches) ? detailsModalStaff.branches.join(', ') : detailsModalStaff.branch_name}</p>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '60px', paddingTop: '16px', fontSize: '11px' }}>
              <div style={{ textAlign: 'center', width: '30%', borderTop: '1px solid #000', paddingTop: '4px' }}>
                HR Administrator
              </div>
              <div style={{ textAlign: 'center', width: '30%', borderTop: '1px solid #000', paddingTop: '4px' }}>
                Head of Operations
              </div>
              <div style={{ textAlign: 'center', width: '30%', borderTop: '1px solid #000', paddingTop: '4px' }}>
                Employee Signature & Date
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
export default StaffPage
