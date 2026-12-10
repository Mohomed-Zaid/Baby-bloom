import React, { useState, useMemo, useEffect } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Plus,
  Search,
  RefreshCw,
  ChevronRight,
  ChevronDown,
  Lock,
  X,
  Edit2,
  CheckCircle2,
  FolderTree,
  List,
  GitFork,
  Sliders,
  BookOpen,
  AlertTriangle,
  Check,
  Download,
  Printer,
  FileText,
  Wallet,
  Landmark,
  Receipt,
  CreditCard,
  ArrowDownLeft,
  ArrowUpRight,
  ShieldCheck,
  Eye,
  Scale,
} from 'lucide-react'
import {
  listChartOfAccounts,
  createChartAccount,
  updateChartAccount,
  toggleChartAccountStatus,
  deleteChartAccount,
  listAccountMappings,
  saveAccountMapping,
  fetchAccountLedgerDetails,
  type ChartOfAccountNode,
  type CreateChartAccountInput,
  type AccountMappingRow,
  type AccountLedgerEntry,
} from '../services/chartOfAccounts'
import type { ChartOfAccount, AccountType, NormalBalance } from '../types/domain'
import { getErrorMessage } from '../lib/errors'

const formatCurrency = (val: number) => {
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val || 0)
}

export const ChartOfAccountsPage: React.FC = () => {
  const location = useLocation()
  const navigate = useNavigate()
  const params = useParams()
  const queryClient = useQueryClient()

  // Tab Management
  const activeTab: 'accounts' | 'mappings' = useMemo(() => {
    if (location.pathname.includes('mapping')) return 'mappings'
    return 'accounts'
  }, [location.pathname])

  const handleTabChange = (tab: 'accounts' | 'mappings') => {
    if (tab === 'mappings') navigate('/account-mappings')
    else navigate('/chart-of-accounts')
  }

  // Toast Notification
  const [toast, setToast] = useState<{ message: string; isError?: boolean } | null>(null)
  const notify = (message: string, isError = false) => {
    setToast({ message, isError })
    setTimeout(() => setToast(null), 3500)
  }

  // Filter & Display State
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<AccountType | 'all'>('all')
  const [viewMode, setViewMode] = useState<'tree' | 'flat'>('tree')
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({})

  // Flat view pagination
  const [flatPage, setFlatPage] = useState(1)
  const flatPageSize = 20

  // Modals State
  const [accountModalOpen, setAccountModalOpen] = useState(false)
  const [editingAccount, setEditingAccount] = useState<ChartOfAccount | null>(null)
  const [accountFormData, setAccountFormData] = useState<CreateChartAccountInput>({
    account_code: '',
    account_name: '',
    account_type: 'expense',
    normal_balance: 'debit',
    parent_account_id: '',
    is_control_account: false,
    allow_manual_entries: true,
    is_active: true,
  })
  const [modalError, setModalError] = useState<string | null>(null)

  // Account Details / Ledger Audit Modal
  const [ledgerModalAccount, setLedgerModalAccount] = useState<ChartOfAccount | null>(null)

  // Queries
  const flatAccountsQuery = useQuery<ChartOfAccountNode[]>({
    queryKey: ['chart-of-accounts', 'flat'],
    queryFn: () => listChartOfAccounts({ buildTree: false }),
    staleTime: 0,
    refetchOnMount: 'always',
  })

  const treeAccountsQuery = useQuery<ChartOfAccountNode[]>({
    queryKey: ['chart-of-accounts', 'tree'],
    queryFn: () => listChartOfAccounts({ buildTree: true }),
    staleTime: 0,
    refetchOnMount: 'always',
  })

  const mappingsQuery = useQuery<AccountMappingRow[]>({
    queryKey: ['account-mappings'],
    queryFn: () => listAccountMappings(),
    staleTime: 0,
    refetchOnMount: 'always',
  })

  const ledgerEntriesQuery = useQuery<AccountLedgerEntry[]>({
    queryKey: ['account-ledger-entries', ledgerModalAccount?.id, ledgerModalAccount?.account_code],
    queryFn: () =>
      ledgerModalAccount
        ? fetchAccountLedgerDetails(ledgerModalAccount.id, ledgerModalAccount.account_code)
        : [],
    enabled: Boolean(ledgerModalAccount),
    staleTime: 0,
    refetchOnMount: 'always',
  })

  const flatList = flatAccountsQuery.data ?? []
  const treeList = treeAccountsQuery.data ?? []
  const mappingsList = mappingsQuery.data ?? []

  // Check URL param for initial account details opening
  useEffect(() => {
    const accountParam = params.id
    if (accountParam && flatList.length > 0 && !ledgerModalAccount) {
      const match = flatList.find(
        (a) => a.id === accountParam || a.account_code === accountParam
      )
      if (match) {
        void Promise.resolve().then(() => setLedgerModalAccount(match))
      }
    }
  }, [params.id, flatList])

  // Mutations
  const invalidateCoaQueries = () => {
    const keys = [
      'chart-of-accounts',
      'account-mappings',
      'gl-accounts-lookup',
      'general-ledger-report',
      'gl-summary-by-account',
      'cash-bank-accounts',
      'report-trial-balance',
      'audit-trail',
    ]
    keys.forEach((key) => queryClient.invalidateQueries({ queryKey: [key] }))
  }

  const saveAccountMutation = useMutation({
    mutationFn: async () => {
      if (editingAccount) {
        return updateChartAccount(editingAccount.id, accountFormData)
      } else {
        return createChartAccount(accountFormData)
      }
    },
    onSuccess: (saved) => {
      invalidateCoaQueries()
      notify(
        editingAccount
          ? `Account ${saved.account_code} updated successfully!`
          : `Account ${saved.account_code} - ${saved.account_name} created!`
      )
      setAccountModalOpen(false)
      setEditingAccount(null)
    },
    onError: (err) => setModalError(getErrorMessage(err)),
  })

  const _toggleStatusMutation = useMutation({
    mutationFn: ({ id, is_active }: { id: string; is_active: boolean }) =>
      toggleChartAccountStatus(id, is_active),
    onSuccess: (acc) => {
      invalidateCoaQueries()
      notify(`Account ${acc.account_code} is now ${acc.is_active ? 'Active' : 'Inactive'}.`)
    },
    onError: (err) => notify(getErrorMessage(err), true),
  })

  const _deleteAccountMutation = useMutation({
    mutationFn: (id: string) => deleteChartAccount(id),
    onSuccess: () => {
      invalidateCoaQueries()
      notify('Account removed from Chart of Accounts.')
    },
    onError: (err) => notify(getErrorMessage(err), true),
  })

  const saveMappingMutation = useMutation({
    mutationFn: ({ mapping_key, account_id }: { mapping_key: string; account_id: string }) =>
      saveAccountMapping(mapping_key, account_id),
    onSuccess: () => {
      invalidateCoaQueries()
      notify('System posting destination updated successfully.')
    },
    onError: (err) => notify(getErrorMessage(err), true),
  })

  // Modal Handlers
  const openCreateAccountModal = (parentId?: string, parentType?: AccountType) => {
    setEditingAccount(null)
    setModalError(null)
    const initialType = parentType || 'expense'
    setAccountFormData({
      account_code: '',
      account_name: '',
      account_type: initialType,
      normal_balance: initialType === 'asset' || initialType === 'expense' || initialType === 'cost_of_sales' ? 'debit' : 'credit',
      parent_account_id: parentId || '',
      is_control_account: false,
      allow_manual_entries: true,
      is_active: true,
    })
    setAccountModalOpen(true)
  }

  const openEditAccountModal = (acc: ChartOfAccount) => {
    setEditingAccount(acc)
    setModalError(null)
    setAccountFormData({
      account_code: acc.account_code,
      account_name: acc.account_name,
      account_type: acc.account_type,
      normal_balance: acc.normal_balance,
      parent_account_id: acc.parent_account_id || '',
      is_control_account: Boolean(acc.is_control_account),
      allow_manual_entries: acc.allow_manual_entries !== false,
      is_active: acc.is_active !== false,
    })
    setAccountModalOpen(true)
  }

  // Tree Toggle Logic
  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const expandAll = () => setCollapsedGroups({})
  const collapseAll = () => {
    const allCollapsed: Record<string, boolean> = {
      asset: true,
      liability: true,
      equity: true,
      income: true,
      expense: true,
      cost_of_sales: true,
    }
    flatList.forEach((a) => {
      allCollapsed[a.id] = true
    })
    setCollapsedGroups(allCollapsed)
  }

  // Group accounts by major accounting division
  const groupedByType: Record<AccountType, ChartOfAccountNode[]> = {
    asset: [],
    liability: [],
    equity: [],
    income: [],
    expense: [],
    cost_of_sales: [],
  }

  treeList.forEach((acc) => {
    if (groupedByType[acc.account_type]) {
      groupedByType[acc.account_type].push(acc)
    }
  })

  // Filtered Flat List
  const filteredFlatList = useMemo(() => {
    return flatList.filter((a) => {
      const matchesSearch =
        !search.trim() ||
        a.account_name.toLowerCase().includes(search.toLowerCase()) ||
        a.account_code.toLowerCase().includes(search.toLowerCase())

      const matchesType = typeFilter === 'all' || a.account_type === typeFilter

      return matchesSearch && matchesType
    })
  }, [flatList, search, typeFilter])

  const paginatedFlatList = useMemo(() => {
    const from = (flatPage - 1) * flatPageSize
    return filteredFlatList.slice(from, from + flatPageSize)
  }, [filteredFlatList, flatPage])

  // KPI Metrics
  const activeCount = useMemo(() => flatList.filter((a) => a.is_active).length, [flatList])
  const assetCount = useMemo(() => flatList.filter((a) => a.account_type === 'asset').length, [flatList])
  const liabilityEquityCount = useMemo(
    () => flatList.filter((a) => a.account_type === 'liability' || a.account_type === 'equity').length,
    [flatList]
  )
  const incomeExpenseCount = useMemo(
    () =>
      flatList.filter(
        (a) =>
          a.account_type === 'income' ||
          a.account_type === 'expense' ||
          a.account_type === 'cost_of_sales'
      ).length,
    [flatList]
  )
  const configuredMappingsCount = useMemo(
    () => mappingsList.filter((m) => Boolean(m.account_id)).length,
    [mappingsList]
  )

  // Export CSV
  const handleExportCSV = () => {
    if (!flatList.length) {
      notify('No accounts available to export.', true)
      return
    }

    const headers = ['Account Code', 'Account Name', 'Type', 'Subtype', 'Normal Balance', 'Control Account', 'System Account', 'Manual Entries', 'Status']
    const csvRows = [headers.join(',')]

    flatList.forEach((a) => {
      const row = [
        `"${a.account_code}"`,
        `"${a.account_name.replace(/"/g, '""')}"`,
        `"${a.account_type}"`,
        `""`,
        `"${a.normal_balance}"`,
        `"${a.is_control_account ? 'YES' : 'NO'}"`,
        `"${a.is_system_account ? 'YES' : 'NO'}"`,
        `"${a.allow_manual_entries !== false ? 'YES' : 'NO'}"`,
        `"${a.is_active ? 'ACTIVE' : 'INACTIVE'}"`,
      ]
      csvRows.push(row.join(','))
    })

    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.setAttribute('download', `chart_of_accounts_${new Date().toISOString().split('T')[0]}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    notify('Chart of Accounts directory CSV exported successfully.')
  }

  // Print directory
  const handlePrintDirectory = () => {
    window.print()
  }

  // Recursive Tree Item Renderer
  const renderTreeItem = (node: ChartOfAccountNode, depth = 0) => {
    const isMatchesSearch =
      !search.trim() ||
      node.account_name.toLowerCase().includes(search.toLowerCase()) ||
      node.account_code.toLowerCase().includes(search.toLowerCase())

    const hasChildren = Boolean(node.children && node.children.length > 0)
    const isCollapsed = Boolean(collapsedGroups[node.id])

    if (!isMatchesSearch && (!node.children || node.children.length === 0)) {
      return null
    }

    return (
      <div key={node.id} className="mb-1">
        <div
          className={`flex items-center justify-between p-2.5 rounded-xl border transition-all text-xs ${
            depth === 0
              ? 'bg-[#082321] border-[#164e48] hover:border-[#38d4c5]/40 hover:bg-[#0c2f2c]'
              : 'bg-[#051a18] border-[#123d38] hover:border-[#38d4c5]/30 hover:bg-[#082321]'
          }`}
          style={{ paddingLeft: `${Math.max(12, depth * 22 + 12)}px` }}
        >
          {/* Left: Code, Name, Badges */}
          <div className="flex items-center gap-2.5 min-w-0">
            {hasChildren ? (
              <button
                type="button"
                onClick={() => toggleGroup(node.id)}
                className="text-[#38d4c5] p-0.5 hover:text-white transition-colors"
              >
                {isCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
            ) : (
              <span className="w-4" />
            )}

            {/* Account Code Badge */}
            <span className="font-mono font-bold text-[#38d4c5] bg-[#031413] px-2 py-0.5 rounded border border-[#164e48] text-xs">
              {node.account_code}
            </span>

            {/* Account Name */}
            <button
              type="button"
              onClick={() => setLedgerModalAccount(node)}
              className={`font-semibold text-left hover:text-[#38d4c5] transition-colors truncate ${
                depth === 0 ? 'text-white text-sm' : 'text-[#e2f1ef] text-xs'
              } ${!node.is_active ? 'line-through opacity-60' : ''}`}
            >
              {node.account_name}
            </button>

            {/* Badges */}
            {node.is_system_account && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-[#0c2f2c] text-[#9cbab6] px-2 py-0.5 rounded-full border border-[#164e48]">
                <Lock className="w-2.5 h-2.5" /> System
              </span>
            )}

            {node.is_control_account && (
              <span className="text-[10px] font-bold bg-cyan-950/80 text-cyan-300 px-2 py-0.5 rounded-full border border-cyan-700/50">
                Control
              </span>
            )}
          </div>

          {/* Right: Subtype, Normal Balance, Status & Actions */}
          <div className="flex items-center gap-2">
            {/* Normal Balance Badge */}
            <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${
              node.normal_balance === 'debit'
                ? 'bg-sky-950/80 text-sky-300 border-sky-700/50'
                : 'bg-purple-950/80 text-purple-300 border-purple-700/50'
            }`}>
              {node.normal_balance}
            </span>

            {/* Status Badge */}
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
              node.is_active
                ? 'bg-emerald-950/80 text-emerald-300 border-emerald-700/50'
                : 'bg-gray-900 text-gray-400 border-gray-700'
            }`}>
              {node.is_active ? 'Active' : 'Inactive'}
            </span>

            {/* Details Button */}
            <button
              type="button"
              onClick={() => setLedgerModalAccount(node)}
              title="Audit Account Details & Subledger"
              className="px-2 py-1 rounded-lg bg-[#061e1c] hover:bg-[#164e48] text-[#38d4c5] border border-[#164e48] transition-all text-xs font-medium inline-flex items-center gap-1"
            >
              <Eye className="w-3 h-3" />
              <span>Details</span>
            </button>

            {/* Quick Add Child */}
            <button
              type="button"
              onClick={() => openCreateAccountModal(node.id, node.account_type)}
              title="Add Sub-Account under this Account"
              className="p-1 rounded-lg bg-[#061e1c] hover:bg-[#164e48] text-[#9cbab6] hover:text-[#38d4c5] border border-[#164e48] transition-all"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>

            {/* Edit */}
            <button
              type="button"
              onClick={() => openEditAccountModal(node)}
              title="Edit Account Details"
              className="p-1 rounded-lg bg-[#061e1c] hover:bg-[#164e48] text-[#9cbab6] hover:text-[#e2f1ef] border border-[#164e48] transition-all"
            >
              <Edit2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Children (if expanded) */}
        {hasChildren && !isCollapsed && (
          <div className="mt-1">
            {node.children!.map((child) => renderTreeItem(child, depth + 1))}
          </div>
        )}
      </div>
    )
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

      {/* Top 10-Module Treasury & Accounting Navigation Hub */}
      <div className="bg-[#082321]/80 border border-[#164e48] rounded-2xl p-3 backdrop-blur-md shadow-xl flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium">
          <button
            onClick={() => navigate('/chart-of-accounts')}
            className="px-3 py-1.5 rounded-lg bg-[#164e48] text-[#38d4c5] font-semibold border border-[#38d4c5]/40 shadow-sm flex items-center gap-1.5"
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

          <button
            onClick={() => navigate('/finance/income')}
            className="px-3 py-1.5 rounded-lg text-[#9cbab6] hover:bg-[#0c2f2c] hover:text-[#e2f1ef] transition-all flex items-center gap-1.5"
          >
            <Receipt className="w-3.5 h-3.5" />
            Direct Income & Expenses
          </button>

          <button
            onClick={() => navigate('/finance/petty-cash')}
            className="px-3 py-1.5 rounded-lg text-[#9cbab6] hover:bg-[#0c2f2c] hover:text-[#e2f1ef] transition-all flex items-center gap-1.5"
          >
            <Wallet className="w-3.5 h-3.5" />
            Petty Cash & Imprest
          </button>

          <button
            onClick={() => navigate('/banking/cheques')}
            className="px-3 py-1.5 rounded-lg text-[#9cbab6] hover:bg-[#0c2f2c] hover:text-[#e2f1ef] transition-all flex items-center gap-1.5"
          >
            <CreditCard className="w-3.5 h-3.5" />
            Cheques & Cards
          </button>

          <button
            onClick={() => navigate('/finance/receivables')}
            className="px-3 py-1.5 rounded-lg text-[#9cbab6] hover:bg-[#0c2f2c] hover:text-[#e2f1ef] transition-all flex items-center gap-1.5"
          >
            <ArrowDownLeft className="w-3.5 h-3.5" />
            Customer Receivables
          </button>

          <button
            onClick={() => navigate('/finance/payables')}
            className="px-3 py-1.5 rounded-lg text-[#9cbab6] hover:bg-[#0c2f2c] hover:text-[#e2f1ef] transition-all flex items-center gap-1.5"
          >
            <ArrowUpRight className="w-3.5 h-3.5" />
            Vendor Payables
          </button>
        </div>

        <div className="flex items-center gap-3 text-xs border-l border-[#164e48] pl-3">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
            <span className="text-emerald-300 font-semibold">{flatList.length} General Ledger Accounts Active</span>
          </div>
        </div>
      </div>

      {/* Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-gradient-to-r from-[#082321] via-[#0a2f2b] to-[#041a18] border border-[#164e48] rounded-2xl p-6 shadow-2xl relative overflow-hidden">
        <div className="absolute top-0 right-0 w-96 h-96 bg-[#38d4c5]/5 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20"></div>

        <div className="relative z-10 flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-[#0c2f2c] border border-[#38d4c5]/30 flex items-center justify-center text-[#38d4c5] shadow-lg shadow-[#38d4c5]/10 shrink-0">
            <FolderTree className="w-7 h-7" />
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-[#e2f1ef]">
                Chart of Accounts & GL Directory
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#164e48] text-[#38d4c5] border border-[#38d4c5]/30">
                Double-Entry Core
              </span>
            </div>
            <p className="text-sm text-[#9cbab6] mt-1 max-w-xl">
              Hierarchical multi-tier chart of accounts, system posting destinations, balance audits, and subledger tracking.
            </p>
          </div>
        </div>

        <div className="relative z-10 flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => {
              flatAccountsQuery.refetch()
              treeAccountsQuery.refetch()
              mappingsQuery.refetch()
            }}
            disabled={flatAccountsQuery.isRefetching}
            className="px-3.5 py-2 rounded-xl bg-[#082321] hover:bg-[#0c2f2c] text-[#9cbab6] hover:text-[#38d4c5] border border-[#164e48] transition-all flex items-center gap-2 text-sm font-medium shadow-sm"
            title="Refresh Chart"
          >
            <RefreshCw className={`w-4 h-4 ${flatAccountsQuery.isRefetching ? 'animate-spin text-[#38d4c5]' : ''}`} />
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
            onClick={handlePrintDirectory}
            className="px-3.5 py-2 rounded-xl bg-[#082321] hover:bg-[#0c2f2c] text-[#e2f1ef] border border-[#164e48] hover:border-[#38d4c5]/40 transition-all flex items-center gap-2 text-sm font-medium shadow-sm"
          >
            <Printer className="w-4 h-4 text-[#38d4c5]" />
            <span>Print Chart</span>
          </button>

          <button
            onClick={() => openCreateAccountModal()}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white font-semibold shadow-lg shadow-teal-900/40 hover:shadow-teal-800/60 transition-all flex items-center gap-2 text-sm"
          >
            <Plus className="w-4 h-4" />
            <span>New Account</span>
          </button>
        </div>
      </div>

      {/* 5 Executive KPI Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {/* 1. Active Accounts */}
        <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl p-4 shadow-xl relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between text-xs text-[#9cbab6] font-semibold uppercase tracking-wider">
            <span>Active Accounts</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="mt-3">
            <p className="text-xs text-[#9cbab6]">Total active in ledger</p>
            <p className="text-xl font-bold font-mono text-emerald-400 mt-0.5">
              {activeCount} <span className="text-xs font-normal text-[#9cbab6]">/ {flatList.length}</span>
            </p>
          </div>
        </div>

        {/* 2. Asset Accounts */}
        <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl p-4 shadow-xl relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between text-xs text-sky-400 font-semibold uppercase tracking-wider">
            <span>Asset Accounts</span>
            <Wallet className="w-4 h-4 text-sky-400" />
          </div>
          <div className="mt-3">
            <p className="text-xs text-[#9cbab6]">Cash, Bank, AR, Stock</p>
            <p className="text-xl font-bold font-mono text-sky-400 mt-0.5">
              {assetCount} <span className="text-xs font-normal text-[#9cbab6]">Accounts</span>
            </p>
          </div>
        </div>

        {/* 3. Liability & Equity */}
        <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl p-4 shadow-xl relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between text-xs text-purple-400 font-semibold uppercase tracking-wider">
            <span>Liabilities & Equity</span>
            <Scale className="w-4 h-4 text-purple-400" />
          </div>
          <div className="mt-3">
            <p className="text-xs text-[#9cbab6]">Payables, Capital, Debt</p>
            <p className="text-xl font-bold font-mono text-purple-400 mt-0.5">
              {liabilityEquityCount} <span className="text-xs font-normal text-[#9cbab6]">Accounts</span>
            </p>
          </div>
        </div>

        {/* 4. Revenue & Expense */}
        <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl p-4 shadow-xl relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between text-xs text-amber-400 font-semibold uppercase tracking-wider">
            <span>Income & Expenses</span>
            <Receipt className="w-4 h-4 text-amber-400" />
          </div>
          <div className="mt-3">
            <p className="text-xs text-[#9cbab6]">Turnover & Cost Centers</p>
            <p className="text-xl font-bold font-mono text-amber-400 mt-0.5">
              {incomeExpenseCount} <span className="text-xs font-normal text-[#9cbab6]">Accounts</span>
            </p>
          </div>
        </div>

        {/* 5. System Mappings */}
        <div className="bg-gradient-to-br from-[#0a2f2b] to-[#041a18] border border-[#38d4c5]/40 rounded-2xl p-4 shadow-2xl relative overflow-hidden backdrop-blur-md">
          <div className="flex items-center justify-between text-xs text-[#38d4c5] font-semibold uppercase tracking-wider">
            <span>System Postings</span>
            <ShieldCheck className="w-4 h-4 text-[#38d4c5]" />
          </div>
          <div className="mt-3">
            <p className="text-xs text-[#9cbab6]">Auto-posting routes</p>
            <p className="text-xl font-bold font-mono text-[#38d4c5] mt-0.5">
              {configuredMappingsCount} <span className="text-xs font-normal text-[#9cbab6]">/ {mappingsList.length} Mapped</span>
            </p>
          </div>
        </div>
      </div>

      {/* Tabs and Workspace Bar */}
      <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl p-4 shadow-xl space-y-4 backdrop-blur-md">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#164e48] pb-3">
          {/* Main Tabs */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => handleTabChange('accounts')}
              className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-xl transition-all ${
                activeTab === 'accounts'
                  ? 'bg-gradient-to-r from-teal-600 to-emerald-600 text-white shadow-lg shadow-teal-950/40 border border-[#38d4c5]/40'
                  : 'bg-[#061e1c] text-[#9cbab6] hover:text-[#e2f1ef] border border-[#164e48]'
              }`}
            >
              <FolderTree className="w-4 h-4" />
              Chart of Accounts Directory
            </button>

            <button
              onClick={() => handleTabChange('mappings')}
              className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-xl transition-all ${
                activeTab === 'mappings'
                  ? 'bg-gradient-to-r from-teal-600 to-emerald-600 text-white shadow-lg shadow-teal-950/40 border border-[#38d4c5]/40'
                  : 'bg-[#061e1c] text-[#9cbab6] hover:text-[#e2f1ef] border border-[#164e48]'
              }`}
            >
              <Sliders className="w-4 h-4" />
              System Account Mappings ({configuredMappingsCount}/{mappingsList.length})
            </button>
          </div>

          {/* Tree View vs Flat View Toggles (Only for Accounts Tab) */}
          {activeTab === 'accounts' && (
            <div className="flex items-center gap-2">
              <div className="flex items-center bg-[#061e1c] border border-[#164e48] rounded-xl p-1">
                <button
                  onClick={() => setViewMode('tree')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                    viewMode === 'tree'
                      ? 'bg-[#164e48] text-[#38d4c5] border border-[#38d4c5]/40 shadow-sm'
                      : 'text-[#9cbab6] hover:text-[#e2f1ef]'
                  }`}
                >
                  <GitFork className="w-3.5 h-3.5" />
                  Hierarchical Tree
                </button>
                <button
                  onClick={() => setViewMode('flat')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                    viewMode === 'flat'
                      ? 'bg-[#164e48] text-[#38d4c5] border border-[#38d4c5]/40 shadow-sm'
                      : 'text-[#9cbab6] hover:text-[#e2f1ef]'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  Flat Directory Table
                </button>
              </div>

              {viewMode === 'tree' && (
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={expandAll}
                    className="px-2.5 py-1.5 bg-[#061e1c] text-[#9cbab6] hover:text-[#38d4c5] border border-[#164e48] rounded-lg text-xs font-medium"
                    title="Expand All Nodes"
                  >
                    Expand
                  </button>
                  <button
                    onClick={collapseAll}
                    className="px-2.5 py-1.5 bg-[#061e1c] text-[#9cbab6] hover:text-[#38d4c5] border border-[#164e48] rounded-lg text-xs font-medium"
                    title="Collapse All Nodes"
                  >
                    Collapse
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Secondary Search & Filter Bar */}
        {activeTab === 'accounts' && (
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-[#9cbab6] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search account code (e.g. 1020) or name..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-[#e2f1ef] placeholder-[#9cbab6]/50 focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
              />
            </div>

            {/* Filter Chips by Account Type */}
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'all', label: 'All Types' },
                { id: 'asset', label: 'Assets (1000s)' },
                { id: 'liability', label: 'Liabilities (2000s)' },
                { id: 'equity', label: 'Equity (3000s)' },
                { id: 'income', label: 'Revenue (4000s)' },
                { id: 'cost_of_sales', label: 'COGS (5000s)' },
                { id: 'expense', label: 'Expenses (6000s)' },
              ].map((chip) => (
                <button
                  key={chip.id}
                  onClick={() =>
                    setTypeFilter(
                      chip.id as
                        | 'all'
                        | 'asset'
                        | 'liability'
                        | 'equity'
                        | 'income'
                        | 'cost_of_sales'
                        | 'expense'
                    )
                  }
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                    typeFilter === chip.id
                      ? 'bg-[#164e48] text-[#38d4c5] border border-[#38d4c5]/40 font-semibold'
                      : 'bg-[#061e1c] text-[#9cbab6] hover:text-[#e2f1ef] border border-[#164e48]'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Main Content Area */}
      {activeTab === 'accounts' ? (
        viewMode === 'tree' ? (
          /* Tree View */
          <div className="space-y-4">
            {(
              [
                { type: 'asset', label: '1000 — Assets & Cash Flow Resources', color: 'text-sky-400' },
                { type: 'liability', label: '2000 — Liabilities & Obligations', color: 'text-purple-400' },
                { type: 'equity', label: '3000 — Equity & Owner Capital', color: 'text-indigo-400' },
                { type: 'income', label: '4000 — Revenue & Operating Turnover', color: 'text-emerald-400' },
                { type: 'cost_of_sales', label: '5000 — Cost of Goods Sold & Direct Costs', color: 'text-amber-400' },
                { type: 'expense', label: '6000 — Operating & Administrative Expenses', color: 'text-rose-400' },
              ] as const
            ).map((section) => {
              if (typeFilter !== 'all' && typeFilter !== section.type) return null
              const nodes = groupedByType[section.type]
              const isSectionCollapsed = Boolean(collapsedGroups[section.type])

              return (
                <div
                  key={section.type}
                  className="bg-[#082321]/90 border border-[#164e48] rounded-2xl shadow-xl overflow-hidden backdrop-blur-md"
                >
                  <div
                    onClick={() => toggleGroup(section.type)}
                    className="p-4 border-b border-[#164e48] bg-[#0a2f2b]/80 flex items-center justify-between cursor-pointer select-none hover:bg-[#0c2f2c] transition-colors"
                  >
                    <div className="flex items-center gap-2.5">
                      <button type="button" className="text-[#38d4c5]">
                        {isSectionCollapsed ? (
                          <ChevronRight className="w-5 h-5" />
                        ) : (
                          <ChevronDown className="w-5 h-5" />
                        )}
                      </button>
                      <h3 className={`text-sm font-bold tracking-tight ${section.color}`}>
                        {section.label}
                      </h3>
                      <span className="text-xs font-mono font-normal text-[#9cbab6] bg-[#061e1c] px-2 py-0.5 rounded border border-[#164e48]">
                        {nodes.length} root account(s)
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          openCreateAccountModal(undefined, section.type)
                        }}
                        className="px-2.5 py-1 text-xs font-semibold bg-[#061e1c] hover:bg-[#164e48] text-[#38d4c5] border border-[#164e48] rounded-lg transition-colors flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add to Section</span>
                      </button>
                    </div>
                  </div>

                  {!isSectionCollapsed && (
                    <div className="p-4 space-y-1">
                      {nodes.length === 0 ? (
                        <p className="text-xs text-[#9cbab6] italic py-3 text-center">
                          No accounts registered in this division.
                        </p>
                      ) : (
                        nodes.map((node) => renderTreeItem(node, 0))
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        ) : (
          /* Flat Table View */
          <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl shadow-xl overflow-hidden backdrop-blur-md">
            <div className="p-4 border-b border-[#164e48] flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[#e2f1ef]">
                  Flat Chart of Accounts Register
                </h3>
                <p className="text-xs text-[#9cbab6]">
                  Showing {filteredFlatList.length} total account(s) matching filter
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm border-collapse">
                <thead>
                  <tr className="border-b border-[#164e48] text-xs font-semibold uppercase text-[#9cbab6] tracking-wider bg-[#0a2f2b]/80">
                    <th className="py-3.5 px-4">Account Code</th>
                    <th className="py-3.5 px-4">Account Name</th>
                    <th className="py-3.5 px-4">Accounting Type</th>
                    <th className="py-3.5 px-4">Normal Balance</th>
                    <th className="py-3.5 px-4">Parent Account</th>
                    <th className="py-3.5 px-4 text-center">Control</th>
                    <th className="py-3.5 px-4 text-center">Status</th>
                    <th className="py-3.5 px-4 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#164e48]/60">
                  {paginatedFlatList.map((row) => (
                    <tr
                      key={row.id}
                      onClick={() => setLedgerModalAccount(row)}
                      className="hover:bg-[#0c2f2c]/50 transition-colors cursor-pointer"
                    >
                      <td className="py-3.5 px-4 font-mono font-bold text-[#38d4c5] whitespace-nowrap">
                        {row.account_code}
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-[#e2f1ef]">
                        <div className="flex items-center gap-2">
                          <span>{row.account_name}</span>
                          {row.is_system_account && (
                            <span className="text-[10px] bg-[#0c2f2c] text-[#9cbab6] px-1.5 py-0.5 rounded border border-[#164e48]">
                              System
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap capitalize text-xs text-[#9cbab6]">
                        {row.account_type.replace(/_/g, ' ')}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${
                          row.normal_balance === 'debit'
                            ? 'bg-sky-950/80 text-sky-300 border-sky-700/50'
                            : 'bg-purple-950/80 text-purple-300 border-purple-700/50'
                        }`}>
                          {row.normal_balance}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#9cbab6] whitespace-nowrap">
                        {row.parent_code ? `${row.parent_code} - ${row.parent_name}` : '— (Root)'}
                      </td>
                      <td className="py-3.5 px-4 text-center whitespace-nowrap">
                        {row.is_control_account ? (
                          <span className="text-cyan-400 font-bold text-xs">Yes</span>
                        ) : (
                          <span className="text-gray-500 text-xs">No</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-center whitespace-nowrap">
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                          row.is_active
                            ? 'bg-emerald-950/80 text-emerald-300 border-emerald-700/50'
                            : 'bg-gray-900 text-gray-400 border-gray-700'
                        }`}>
                          {row.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setLedgerModalAccount(row)}
                            title="Audit Ledger"
                            className="px-2.5 py-1 rounded-lg bg-[#061e1c] hover:bg-[#164e48] text-[#38d4c5] border border-[#164e48] text-xs font-medium"
                          >
                            Details
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditAccountModal(row)}
                            title="Edit"
                            className="p-1 rounded-lg bg-[#061e1c] hover:bg-[#164e48] text-[#9cbab6] hover:text-[#e2f1ef] border border-[#164e48]"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {filteredFlatList.length > flatPageSize && (
              <div className="p-4 border-t border-[#164e48] flex items-center justify-between text-xs text-[#9cbab6]">
                <div>
                  Page {flatPage} of {Math.ceil(filteredFlatList.length / flatPageSize)}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    disabled={flatPage <= 1}
                    onClick={() => setFlatPage((p) => p - 1)}
                    className="px-3 py-1 bg-[#061e1c] border border-[#164e48] rounded-lg disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    disabled={flatPage >= Math.ceil(filteredFlatList.length / flatPageSize)}
                    onClick={() => setFlatPage((p) => p + 1)}
                    className="px-3 py-1 bg-[#061e1c] border border-[#164e48] rounded-lg disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        )
      ) : (
        /* Tab 2: System Account Mappings */
        <div className="bg-[#082321]/90 border border-[#164e48] rounded-2xl shadow-xl overflow-hidden backdrop-blur-md">
          <div className="p-4 border-b border-[#164e48]">
            <h3 className="text-base font-bold text-[#e2f1ef]">
              Automatic Double-Entry Posting Destinations
            </h3>
            <p className="text-xs text-[#9cbab6] mt-0.5">
              These mappings bind automated ERP events (POS retail billing, customer invoices, supplier GRNs, inventory issues) to specific Chart of Account ledger lines.
            </p>
          </div>

          <div className="divide-y divide-[#164e48]/60">
            {mappingsList.map((m) => (
              <div key={m.mapping_key} className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-[#0c2f2c]/40 transition-colors">
                <div className="space-y-1 max-w-lg">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-[#38d4c5] bg-[#061e1c] px-2 py-0.5 rounded border border-[#164e48]">
                      {m.mapping_key}
                    </span>
                    <span className="text-xs text-[#9cbab6] font-semibold uppercase">{m.category}</span>
                  </div>
                  <h4 className="text-sm font-bold text-[#e2f1ef]">{m.description || m.mapping_key}</h4>
                </div>

                <div className="flex items-center gap-3">
                  <select
                    value={m.account_id || ''}
                    onChange={(e) => {
                      saveMappingMutation.mutate({
                        mapping_key: m.mapping_key,
                        account_id: e.target.value,
                      })
                    }}
                    className="px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-xs font-semibold text-[#e2f1ef] focus:ring-2 focus:ring-[#38d4c5] focus:outline-none min-w-[280px]"
                  >
                    <option value="">— Select General Ledger Account —</option>
                    {flatList
                      .filter((a) => a.is_active)
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.account_code} - {a.account_name} ({a.account_type.toUpperCase()})
                        </option>
                      ))}
                  </select>

                  {m.account_id ? (
                    <span className="w-8 h-8 rounded-xl bg-emerald-950/80 border border-emerald-500/40 text-emerald-300 flex items-center justify-center shrink-0" title="Configured">
                      <Check className="w-4 h-4" />
                    </span>
                  ) : (
                    <span className="w-8 h-8 rounded-xl bg-rose-950/80 border border-rose-500/40 text-rose-300 flex items-center justify-center shrink-0" title="Unmapped">
                      <AlertTriangle className="w-4 h-4" />
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          MODAL 1: Account Details & Subledger Audit Drawer/Modal
      ───────────────────────────────────────────────────────────── */}
      {ledgerModalAccount && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#082321] border border-[#164e48] w-full max-w-4xl max-h-[90vh] rounded-2xl shadow-2xl space-y-4 text-[#e2f1ef] relative overflow-hidden flex flex-col">
            {/* Header */}
            <div className="p-5 border-b border-[#164e48] flex items-center justify-between shrink-0 bg-[#0a2f2b]/80">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-xl bg-[#0c2f2c] border border-[#38d4c5]/40 flex items-center justify-center text-[#38d4c5] shadow-lg">
                  <BookOpen className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-sm text-[#38d4c5] bg-[#031413] px-2.5 py-0.5 rounded border border-[#164e48]">
                      {ledgerModalAccount.account_code}
                    </span>
                    <h3 className="text-lg font-bold text-[#e2f1ef]">{ledgerModalAccount.account_name}</h3>
                    <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${
                      ledgerModalAccount.normal_balance === 'debit'
                        ? 'bg-sky-950/80 text-sky-300 border-sky-700/50'
                        : 'bg-purple-950/80 text-purple-300 border-purple-700/50'
                    }`}>
                      {ledgerModalAccount.normal_balance}
                    </span>
                  </div>
                  <p className="text-xs text-[#9cbab6] mt-0.5">
                    Account Subledger Audit Trail & Double-Entry Journal Lines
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
                  <span>Print Statement</span>
                </button>
                <button
                  onClick={() => setLedgerModalAccount(null)}
                  className="p-1.5 text-[#9cbab6] hover:text-[#e2f1ef] rounded-lg hover:bg-[#0c2f2c] transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Modal Body: Scrollable */}
            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {/* Account Metadata Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#061e1c] p-3.5 rounded-xl border border-[#164e48]">
                <div>
                  <p className="text-[#9cbab6] uppercase">Account Division</p>
                  <p className="font-bold text-sm text-[#e2f1ef] capitalize mt-0.5">
                    {ledgerModalAccount.account_type.replace(/_/g, ' ')}
                  </p>
                </div>
                <div>
                  <p className="text-[#9cbab6] uppercase">Currency</p>
                  <p className="font-bold text-sm text-[#38d4c5] font-mono mt-0.5">LKR (Rs.)</p>
                </div>
                <div>
                  <p className="text-[#9cbab6] uppercase">Control Account</p>
                  <p className="font-bold text-sm text-[#e2f1ef] mt-0.5">
                    {ledgerModalAccount.is_control_account ? 'Yes (Subledger Anchor)' : 'No (Direct Posting)'}
                  </p>
                </div>
                <div>
                  <p className="text-[#9cbab6] uppercase">Manual Journals</p>
                  <p className="font-bold text-sm text-[#e2f1ef] mt-0.5">
                    {ledgerModalAccount.allow_manual_entries !== false ? 'Permitted' : 'System Locked'}
                  </p>
                </div>
              </div>

              {/* Summary Balance Strip */}
              {(() => {
                const lines = ledgerEntriesQuery.data || []
                let sumDr = 0
                let sumCr = 0
                lines.forEach((l) => {
                  sumDr += Number(l.debit || 0)
                  sumCr += Number(l.credit || 0)
                })
                const isDebitNormal = ledgerModalAccount.normal_balance === 'debit'
                const netBalance = isDebitNormal ? sumDr - sumCr : sumCr - sumDr

                return (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="bg-[#082321] border border-[#164e48] p-3 rounded-xl">
                      <p className="text-[#9cbab6] uppercase text-[11px]">Total Debits (Dr)</p>
                      <p className="text-lg font-mono font-bold text-emerald-400 mt-0.5">
                        +Rs. {formatCurrency(sumDr)}
                      </p>
                    </div>

                    <div className="bg-[#082321] border border-[#164e48] p-3 rounded-xl">
                      <p className="text-[#9cbab6] uppercase text-[11px]">Total Credits (Cr)</p>
                      <p className="text-lg font-mono font-bold text-rose-400 mt-0.5">
                        -Rs. {formatCurrency(sumCr)}
                      </p>
                    </div>

                    <div className="bg-[#0a2f2b] border border-[#38d4c5]/40 p-3 rounded-xl">
                      <p className="text-[#38d4c5] uppercase text-[11px]">Net Subledger Balance</p>
                      <p className="text-lg font-mono font-bold text-[#38d4c5] mt-0.5">
                        Rs. {formatCurrency(netBalance)}
                      </p>
                    </div>
                  </div>
                )
              })()}

              {/* Subledger Transactions Table */}
              <div className="bg-[#061e1c] border border-[#164e48] rounded-xl overflow-hidden">
                <div className="p-3 border-b border-[#164e48] flex items-center justify-between">
                  <h4 className="font-bold text-xs uppercase tracking-wider text-[#9cbab6]">
                    Recent Journal Lines & Postings ({ledgerEntriesQuery.data?.length || 0})
                  </h4>
                  <span className="text-[11px] text-[#9cbab6]">Chronological Audit Order</span>
                </div>

                <div className="overflow-x-auto">
                  {ledgerEntriesQuery.isLoading ? (
                    <div className="py-12 text-center text-[#9cbab6] flex flex-col items-center gap-2">
                      <RefreshCw className="w-5 h-5 animate-spin text-[#38d4c5]" />
                      <span>Loading subledger journal lines...</span>
                    </div>
                  ) : !ledgerEntriesQuery.data || ledgerEntriesQuery.data.length === 0 ? (
                    <div className="py-12 text-center text-[#9cbab6]">
                      No journal entries posted to this account yet.
                    </div>
                  ) : (
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-[#164e48] uppercase text-[#9cbab6] bg-[#0a2f2b]/60">
                          <th className="py-2.5 px-3">Date</th>
                          <th className="py-2.5 px-3">Journal #</th>
                          <th className="py-2.5 px-3">Type</th>
                          <th className="py-2.5 px-3">Particulars / Description</th>
                          <th className="py-2.5 px-3 text-right">Debit (Dr)</th>
                          <th className="py-2.5 px-3 text-right">Credit (Cr)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#164e48]/50">
                        {ledgerEntriesQuery.data.map((line) => (
                          <tr key={line.id} className="hover:bg-[#0c2f2c]/50 transition-colors">
                            <td className="py-2.5 px-3 font-mono text-[#9cbab6] whitespace-nowrap">
                              {line.entry_date}
                            </td>
                            <td className="py-2.5 px-3 font-mono font-bold text-[#38d4c5] whitespace-nowrap">
                              {line.journal_number}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap text-[#9cbab6]">
                              {line.entry_type}
                            </td>
                            <td className="py-2.5 px-3 text-[#e2f1ef] max-w-xs truncate" title={line.description || ''}>
                              {line.description || '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-medium whitespace-nowrap text-emerald-400">
                              {Number(line.debit) > 0 ? `Rs. ${formatCurrency(line.debit)}` : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-medium whitespace-nowrap text-rose-400">
                              {Number(line.credit) > 0 ? `Rs. ${formatCurrency(line.credit)}` : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-[#164e48] flex items-center justify-between shrink-0 bg-[#0a2f2b]/80">
              <button
                type="button"
                onClick={() => {
                  const acc = ledgerModalAccount
                  setLedgerModalAccount(null)
                  openEditAccountModal(acc)
                }}
                className="px-3.5 py-2 rounded-xl bg-[#061e1c] text-[#9cbab6] hover:text-[#e2f1ef] border border-[#164e48] text-xs font-semibold flex items-center gap-1.5"
              >
                <Edit2 className="w-3.5 h-3.5" />
                <span>Edit Account Configuration</span>
              </button>

              <button
                type="button"
                onClick={() => setLedgerModalAccount(null)}
                className="px-5 py-2 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white font-semibold text-xs shadow-lg shadow-teal-950/50"
              >
                Close Details
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          MODAL 2: Create / Edit Account Modal
      ───────────────────────────────────────────────────────────── */}
      {accountModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#082321] border border-[#164e48] w-full max-w-lg rounded-2xl p-6 shadow-2xl space-y-4 text-[#e2f1ef] relative">
            <div className="flex items-center justify-between border-b border-[#164e48] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#0c2f2c] border border-[#38d4c5]/40 flex items-center justify-center text-[#38d4c5]">
                  <FolderTree className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold">
                    {editingAccount ? 'Edit Chart of Account' : 'Create New Chart Account'}
                  </h3>
                  <p className="text-xs text-[#9cbab6]">
                    Define double-entry categorization and code
                  </p>
                </div>
              </div>
              <button
                onClick={() => setAccountModalOpen(false)}
                className="p-1.5 text-[#9cbab6] hover:text-[#e2f1ef] rounded-lg hover:bg-[#0c2f2c] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {modalError && (
              <div className="p-3 bg-rose-950/80 border border-rose-500/50 rounded-xl text-rose-300 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault()
                saveAccountMutation.mutate()
              }}
              className="space-y-3.5 text-xs"
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                    Account Code *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 1025"
                    value={accountFormData.account_code}
                    onChange={(e) => setAccountFormData({ ...accountFormData, account_code: e.target.value })}
                    className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm font-mono text-[#38d4c5] focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                    Normal Balance
                  </label>
                  <select
                    value={accountFormData.normal_balance}
                    onChange={(e) => setAccountFormData({ ...accountFormData, normal_balance: e.target.value as NormalBalance })}
                    className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-[#e2f1ef] focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                  >
                    <option value="debit" className="bg-[#082321]">Debit (Dr)</option>
                    <option value="credit" className="bg-[#082321]">Credit (Cr)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                  Account Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Seylan Bank Operating Float"
                  value={accountFormData.account_name}
                  onChange={(e) => setAccountFormData({ ...accountFormData, account_name: e.target.value })}
                  className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-[#e2f1ef] focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                    Accounting Type *
                  </label>
                  <select
                    value={accountFormData.account_type}
                    onChange={(e) => {
                      const t = e.target.value as AccountType
                      setAccountFormData({
                        ...accountFormData,
                        account_type: t,
                        normal_balance: t === 'asset' || t === 'expense' || t === 'cost_of_sales' ? 'debit' : 'credit',
                      })
                    }}
                    className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-[#e2f1ef] focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                  >
                    <option value="asset" className="bg-[#082321]">Asset (1000s)</option>
                    <option value="liability" className="bg-[#082321]">Liability (2000s)</option>
                    <option value="equity" className="bg-[#082321]">Equity (3000s)</option>
                    <option value="income" className="bg-[#082321]">Revenue / Income (4000s)</option>
                    <option value="cost_of_sales" className="bg-[#082321]">Cost of Sales (5000s)</option>
                    <option value="expense" className="bg-[#082321]">Operating Expense (6000s)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-[#9cbab6] uppercase tracking-wider mb-1">
                    Parent Account (Optional)
                  </label>
                  <select
                    value={accountFormData.parent_account_id || ''}
                    onChange={(e) => setAccountFormData({ ...accountFormData, parent_account_id: e.target.value || null })}
                    className="w-full px-3 py-2 bg-[#061e1c] border border-[#164e48] rounded-xl text-sm text-[#e2f1ef] focus:ring-2 focus:ring-[#38d4c5] focus:outline-none"
                  >
                    <option value="">— Top-level (No Parent) —</option>
                    {flatList
                      .filter((a) => !editingAccount || a.id !== editingAccount.id)
                      .map((a) => (
                        <option key={a.id} value={a.id} className="bg-[#082321]">
                          {a.account_code} - {a.account_name}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="pt-2 border-t border-[#164e48] space-y-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={accountFormData.is_control_account}
                    onChange={(e) => setAccountFormData({ ...accountFormData, is_control_account: e.target.checked })}
                    className="rounded border-[#164e48] text-[#38d4c5] focus:ring-0 bg-[#061e1c]"
                  />
                  <span>Mark as Subledger Control Account (Anchor)</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={accountFormData.allow_manual_entries}
                    onChange={(e) => setAccountFormData({ ...accountFormData, allow_manual_entries: e.target.checked })}
                    className="rounded border-[#164e48] text-[#38d4c5] focus:ring-0 bg-[#061e1c]"
                  />
                  <span>Allow Direct Manual Journal Entries (JV)</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={accountFormData.is_active}
                    onChange={(e) => setAccountFormData({ ...accountFormData, is_active: e.target.checked })}
                    className="rounded border-[#164e48] text-[#38d4c5] focus:ring-0 bg-[#061e1c]"
                  />
                  <span>Account is Active</span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#164e48]">
                <button
                  type="button"
                  onClick={() => setAccountModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-[#061e1c] text-[#9cbab6] hover:text-[#e2f1ef] border border-[#164e48]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saveAccountMutation.isPending}
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white font-semibold flex items-center gap-2 shadow-lg shadow-teal-950/50"
                >
                  {saveAccountMutation.isPending && <RefreshCw className="w-4 h-4 animate-spin" />}
                  <span>{editingAccount ? 'Update Account' : 'Save Account'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          PRINTABLE TEMPLATE: Chart of Accounts Directory
      ───────────────────────────────────────────────────────────── */}
      <div id="chart-of-accounts-printable" className="hidden">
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
                Official Chart of Accounts Directory
              </h2>
            </div>
            <div style={{ textAlign: 'right', fontSize: '11px' }}>
              <p style={{ margin: '2px 0' }}><strong>Total Accounts:</strong> {flatList.length}</p>
              <p style={{ margin: '2px 0' }}><strong>Active:</strong> {activeCount}</p>
              <p style={{ margin: '2px 0' }}><strong>Date Generated:</strong> {new Date().toLocaleDateString()}</p>
            </div>
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10px' }}>
            <thead>
              <tr style={{ background: '#f5f5f5', borderBottom: '1.5px solid #000' }}>
                <th style={{ padding: '6px 4px', textAlign: 'left', width: '12%' }}>Code</th>
                <th style={{ padding: '6px 4px', textAlign: 'left', width: '38%' }}>Account Name</th>
                <th style={{ padding: '6px 4px', textAlign: 'left', width: '18%' }}>Division / Type</th>
                <th style={{ padding: '6px 4px', textAlign: 'center', width: '10%' }}>Normal Bal</th>
                <th style={{ padding: '6px 4px', textAlign: 'center', width: '10%' }}>Control</th>
                <th style={{ padding: '6px 4px', textAlign: 'center', width: '12%' }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {flatList.map((a) => (
                <tr key={a.id} style={{ borderBottom: '1px solid #eee' }}>
                  <td style={{ padding: '5px 4px', fontFamily: 'monospace', fontWeight: 'bold' }}>{a.account_code}</td>
                  <td style={{ padding: '5px 4px' }}>{a.account_name}</td>
                  <td style={{ padding: '5px 4px', textTransform: 'capitalize' }}>{a.account_type.replace(/_/g, ' ')}</td>
                  <td style={{ padding: '5px 4px', textAlign: 'center', textTransform: 'uppercase' }}>{a.normal_balance}</td>
                  <td style={{ padding: '5px 4px', textAlign: 'center' }}>{a.is_control_account ? 'YES' : 'NO'}</td>
                  <td style={{ padding: '5px 4px', textAlign: 'center' }}>{a.is_active ? 'ACTIVE' : 'INACTIVE'}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '48px', paddingTop: '16px', fontSize: '11px' }}>
            <div style={{ textAlign: 'center', width: '28%', borderTop: '1px dashed #000', paddingTop: '4px' }}>
              Prepared By (Accountant)
            </div>
            <div style={{ textAlign: 'center', width: '28%', borderTop: '1px dashed #000', paddingTop: '4px' }}>
              Reviewed By (Internal Auditor)
            </div>
            <div style={{ textAlign: 'center', width: '28%', borderTop: '1px dashed #000', paddingTop: '4px' }}>
              Authorized Signatory (CFO)
            </div>
          </div>
        </div>
      </div>

      {/* ─────────────────────────────────────────────────────────────
          PRINTABLE TEMPLATE: Individual Account Details Statement
      ───────────────────────────────────────────────────────────── */}
      {ledgerModalAccount && (
        <div id="account-details-statement-printable" className="hidden">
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
                  General Ledger Account Statement
                </h2>
              </div>
              <div style={{ textAlign: 'right', fontSize: '11px' }}>
                <p style={{ margin: '2px 0' }}><strong>Account Code:</strong> {ledgerModalAccount.account_code}</p>
                <p style={{ margin: '2px 0' }}><strong>Account Name:</strong> {ledgerModalAccount.account_name}</p>
                <p style={{ margin: '2px 0' }}><strong>Normal Balance:</strong> {ledgerModalAccount.normal_balance.toUpperCase()}</p>
                <p style={{ margin: '2px 0' }}><strong>Generated:</strong> {new Date().toLocaleString()}</p>
              </div>
            </div>

            <div style={{ padding: '8px 12px', background: '#f5f5f5', border: '1px solid #ddd', marginBottom: '16px', fontSize: '11px' }}>
              <p style={{ margin: '2px 0' }}>
                <strong>Account Type:</strong> {ledgerModalAccount.account_type.toUpperCase()} &bull;{' '}
                <strong>Control Account:</strong> {ledgerModalAccount.is_control_account ? 'YES' : 'NO'} &bull;{' '}
                <strong>Currency:</strong> LKR (Sri Lankan Rupees)
              </p>
            </div>

            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10px', marginBottom: '24px' }}>
              <thead>
                <tr style={{ background: '#e5e5e5', borderBottom: '1.5px solid #000' }}>
                  <th style={{ padding: '6px 4px', textAlign: 'left', width: '12%' }}>Date</th>
                  <th style={{ padding: '6px 4px', textAlign: 'left', width: '15%' }}>Journal #</th>
                  <th style={{ padding: '6px 4px', textAlign: 'left', width: '15%' }}>Type</th>
                  <th style={{ padding: '6px 4px', textAlign: 'left', width: '38%' }}>Particulars</th>
                  <th style={{ padding: '6px 4px', textAlign: 'right', width: '10%' }}>Debit (Dr)</th>
                  <th style={{ padding: '6px 4px', textAlign: 'right', width: '10%' }}>Credit (Cr)</th>
                </tr>
              </thead>
              <tbody>
                {(ledgerEntriesQuery.data || []).map((l) => (
                  <tr key={l.id} style={{ borderBottom: '1px solid #eee' }}>
                    <td style={{ padding: '5px 4px' }}>{l.entry_date}</td>
                    <td style={{ padding: '5px 4px', fontFamily: 'monospace', fontWeight: 'bold' }}>{l.journal_number}</td>
                    <td style={{ padding: '5px 4px' }}>{l.entry_type}</td>
                    <td style={{ padding: '5px 4px' }}>{l.description}</td>
                    <td style={{ padding: '5px 4px', textAlign: 'right' }}>
                      {Number(l.debit) > 0 ? Number(l.debit).toLocaleString('en-US', { minimumFractionDigits: 2 }) : '-'}
                    </td>
                    <td style={{ padding: '5px 4px', textAlign: 'right' }}>
                      {Number(l.credit) > 0 ? Number(l.credit).toLocaleString('en-US', { minimumFractionDigits: 2 }) : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '48px', paddingTop: '16px', fontSize: '11px' }}>
              <div style={{ textAlign: 'center', width: '28%', borderTop: '1px dashed #000', paddingTop: '4px' }}>
                Prepared By (Accountant)
              </div>
              <div style={{ textAlign: 'center', width: '28%', borderTop: '1px dashed #000', paddingTop: '4px' }}>
                Checked & Verified By
              </div>
              <div style={{ textAlign: 'center', width: '28%', borderTop: '1px dashed #000', paddingTop: '4px' }}>
                Authorized Signatory (CFO)
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
export default ChartOfAccountsPage

