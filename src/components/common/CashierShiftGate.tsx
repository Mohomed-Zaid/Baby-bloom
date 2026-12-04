import { type ReactNode, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  AlertCircle,
  Building2,
  Clock,
  Lock,
  LogOut,
  Monitor,
  Play,
  RefreshCw,
  Wallet,
} from 'lucide-react'
import { branding } from '../../config/branding'
import { supabase } from '../../lib/supabase'
import { colomboNow } from '../../lib/dates'
import { useAuthStore } from '../../stores/authStore'
import { useBranchStore } from '../../stores/branchStore'
import { useUiStore } from '../../stores/uiStore'
import {
  createPosRegister,
  fetchCashierOpenShift,
  fetchPosRegisters,
  fetchRecentShifts,
  openPosShift,
} from '../../services/adminService'
import { logLogoutEvent } from '../../services/auditService'

interface CashierShiftGateProps {
  children: ReactNode
}

export function CashierShiftGate({ children }: CashierShiftGateProps) {
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const user = useAuthStore((state) => state.user)
  const clearUser = useAuthStore((state) => state.clearUser)
  const branchId = useBranchStore((state) => state.branchId)
  const branchName = useBranchStore((state) => state.branchName)
  const clearBranch = useBranchStore((state) => state.clearBranch)
  const postCloseShiftReportOpen = useUiStore((state) => state.postCloseShiftReportOpen)

  const isCashier = user?.role === 'cashier'

  const [selectedRegisterId, setSelectedRegisterId] = useState('')
  const [customCounterName, setCustomCounterName] = useState('Counter 01 (Main POS)')
  const [openingFloatInput, setOpeningFloatInput] = useState('5000')
  const [shiftNotes, setShiftNotes] = useState('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isSigningOut, setIsSigningOut] = useState(false)

  const {
    data: openShift,
    isLoading: isCheckingShift,
    refetch: refetchShift,
  } = useQuery({
    queryKey: ['cashier-open-shift', user?.id, branchId],
    queryFn: () => fetchCashierOpenShift(user!.id, branchId),
    enabled: isCashier && !!user?.id,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchInterval: 15000,
  })

  const { data: registers = [], isLoading: isLoadingRegisters } = useQuery({
    queryKey: ['pos-registers', branchId],
    queryFn: () => fetchPosRegisters(branchId || undefined),
    enabled: isCashier && !isCheckingShift && !openShift,
  })

  const { data: recentShifts = [] } = useQuery({
    queryKey: ['pos-shifts', branchId],
    queryFn: () => fetchRecentShifts(branchId || undefined, 25),
    enabled: isCashier && !isCheckingShift && !openShift,
  })

  const occupiedRegisterIds = useMemo(() => {
    const ids = new Set<string>()
    for (const s of recentShifts) {
      if (s.status === 'open' && s.cashier_id !== user?.id) {
        ids.add(s.register_id)
      }
    }
    return ids
  }, [recentShifts, user?.id])

  const availableRegisters = useMemo(
    () =>
      registers.filter(
        (r) => r.is_active && !r.is_locked && !occupiedRegisterIds.has(r.id)
      ),
    [registers, occupiedRegisterIds]
  )

  const effectiveRegisterId = useMemo(() => {
    if (selectedRegisterId && availableRegisters.some((r) => r.id === selectedRegisterId)) {
      return selectedRegisterId
    }
    return availableRegisters[0]?.id || ''
  }, [selectedRegisterId, availableRegisters])

  const openShiftMutation = useMutation({
    mutationFn: async () => {
      if (!user) throw new Error('Authenticated cashier session is required.')
      const effectiveBranchId = branchId || registers[0]?.branch_id || 'branch-colombo'
      const parsedFloat = Number(openingFloatInput)
      if (!Number.isFinite(parsedFloat) || parsedFloat < 0) {
        throw new Error('Opening cash float must be 0 or greater.')
      }

      let targetRegisterId = effectiveRegisterId
      if (!targetRegisterId) {
        const cleanName = customCounterName.trim() || 'Counter 01 (Main POS)'
        const newReg = await createPosRegister({
          branch_id: effectiveBranchId,
          register_code: `POS-${String(registers.length + 1).padStart(2, '0')}`,
          name: cleanName,
          is_active: true,
        })
        targetRegisterId = newReg.id
      }

      return openPosShift(
        {
          register_id: targetRegisterId,
          opening_balance: parsedFloat,
          notes: shiftNotes.trim() || 'Shift opened on cashier sign-in',
        },
        user.id,
        effectiveBranchId
      )
    },
    onSuccess: async () => {
      setErrorMessage(null)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['cashier-open-shift'] }),
        queryClient.invalidateQueries({ queryKey: ['active-pos-shift'] }),
        queryClient.invalidateQueries({ queryKey: ['pos-shifts'] }),
        queryClient.invalidateQueries({ queryKey: ['pos-registers'] }),
      ])
      await refetchShift()
    },
    onError: (err: unknown) => {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to open POS shift.')
    },
  })

  const handleSignOut = async () => {
    setIsSigningOut(true)
    try {
      await logLogoutEvent({
        branchId,
        userId: user?.id,
        staffName: user?.displayName,
        email: user?.email,
        reason: 'Signed out from mandatory shift gate',
      })
    } catch {
      /* ignore audit failure on sign-out */
    }
    if (supabase) {
      try {
        await supabase.auth.signOut()
      } catch {
        /* ignore */
      }
    }
    sessionStorage.setItem('bb_logged_out', 'true')
    clearUser()
    clearBranch()
    navigate('/login', { replace: true })
  }

  // Only Cashiers are gated by a mandatory shift check
  if (!isCashier || !user) {
    return <>{children}</>
  }

  if (isCheckingShift) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#041413] text-[#e2f1ef] p-6">
        <div className="bg-[#061e1c] border border-[#164e48] rounded-2xl p-8 max-w-md w-full text-center shadow-2xl space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#0a2f2b] border border-[#164e48] text-[#38d4c5] flex items-center justify-center mx-auto">
            <RefreshCw className="w-6 h-6 animate-spin" />
          </div>
          <h2 className="text-lg font-bold text-white">Verifying Cashier Shift Status</h2>
          <p className="text-xs text-[#7aa5a0]">
            Checking whether an active register shift is open for {user.displayName}...
          </p>
        </div>
      </div>
    )
  }

  // Shift is open, or Cashier is printing the Closing Z-Report right after closing on /pos/shift
  if (openShift || (postCloseShiftReportOpen && location.pathname === '/pos/shift')) {
    return <>{children}</>
  }

  // Shift is NOT open -> block access to system and display mandatory Open Shift popup
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto"
      style={{
        background: 'radial-gradient(circle at 50% 25%, #0e3b37 0%, #061c1a 55%, #020e0d 100%)',
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="cashier-shift-gate-title"
    >
      <div className="w-full max-w-lg bg-[#061e1c]/95 border border-[#164e48] rounded-2xl shadow-2xl overflow-hidden backdrop-blur-md">
        {/* Header */}
        <div className="px-6 py-5 border-b border-[#164e48] bg-[#041715] flex items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <img
              src={branding.logoPath}
              alt={branding.name}
              className="w-11 h-11 rounded-xl border border-[#164e48] object-cover"
            />
            <div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-500/15 text-amber-300 border border-amber-500/30">
                  <Lock className="w-3 h-3" /> Shift Required
                </span>
                <span className="text-[11px] font-mono text-[#7aa5a0]">
                  {colomboNow().format('DD MMM YYYY • HH:mm')}
                </span>
              </div>
              <h1 id="cashier-shift-gate-title" className="text-lg font-bold text-white mt-1">
                Open Your Cashier Shift to Continue
              </h1>
            </div>
          </div>
        </div>

        {/* Body */}
        <form
          className="p-6 space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            openShiftMutation.mutate()
          }}
        >
          <div className="rounded-xl bg-[#0a2a27]/80 border border-[#164e48] p-3.5 text-xs text-[#b7dad6] space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[#7aa5a0]">Signed-in Cashier</span>
              <strong className="text-white">
                {user.displayName} ({user.email})
              </strong>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#7aa5a0] inline-flex items-center gap-1">
                <Building2 className="w-3.5 h-3.5 text-[#38d4c5]" /> Active Branch
              </span>
              <strong className="text-[#38d4c5]">{branchName || 'Main Flagship Store - Colombo 03'}</strong>
            </div>
          </div>

          <p className="text-xs text-[#9ec4c0] leading-relaxed">
            No active shift is currently open for your account. Open a POS counter shift and declare your opening cash float before accessing the Dashboard, POS billing, or Finance modules.
          </p>

          {errorMessage && (
            <div className="rounded-xl bg-rose-950/60 border border-rose-500/40 px-3.5 py-2.5 text-xs text-rose-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Counter Selection or Auto-Create */}
          {isLoadingRegisters ? (
            <div className="text-xs text-[#7aa5a0] py-2 flex items-center gap-2">
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#38d4c5]" />
              Loading branch POS counters...
            </div>
          ) : availableRegisters.length > 0 ? (
            <div>
              <label className="block text-xs font-semibold text-[#b7dad6] mb-1.5 flex items-center gap-1.5">
                <Monitor className="w-3.5 h-3.5 text-[#38d4c5]" />
                POS Counter / Register *
              </label>
              <select
                className="w-full px-3.5 py-2.5 bg-[#041715] border border-[#164e48] rounded-xl text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#38d4c5]/50"
                value={effectiveRegisterId}
                onChange={(e) => setSelectedRegisterId(e.target.value)}
                required
              >
                {availableRegisters.map((reg) => (
                  <option key={reg.id} value={reg.id}>
                    {reg.register_code} — {reg.name}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-semibold text-[#b7dad6] mb-1.5 flex items-center gap-1.5">
                <Monitor className="w-3.5 h-3.5 text-[#38d4c5]" />
                Counter / Register Name (Will Be Created) *
              </label>
              <input
                type="text"
                className="w-full px-3.5 py-2.5 bg-[#041715] border border-[#164e48] rounded-xl text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#38d4c5]/50"
                value={customCounterName}
                onChange={(e) => setCustomCounterName(e.target.value)}
                placeholder="e.g. Counter 01 (Main POS)"
                required
              />
            </div>
          )}

          {/* Opening Cash Float */}
          <div>
            <label className="block text-xs font-semibold text-[#b7dad6] mb-1.5 flex items-center gap-1.5">
              <Wallet className="w-3.5 h-3.5 text-[#38d4c5]" />
              Opening Cash Drawer Float (LKR) *
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              className="w-full px-3.5 py-2.5 bg-[#041715] border border-[#164e48] rounded-xl text-sm font-mono text-white focus:outline-none focus:ring-2 focus:ring-[#38d4c5]/50"
              value={openingFloatInput}
              onChange={(e) => setOpeningFloatInput(e.target.value)}
              placeholder="0.00"
              required
            />
          </div>

          {/* Shift Notes */}
          <div>
            <label className="block text-xs font-semibold text-[#b7dad6] mb-1.5 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[#38d4c5]" />
              Shift Remarks (Optional)
            </label>
            <input
              type="text"
              className="w-full px-3.5 py-2.5 bg-[#041715] border border-[#164e48] rounded-xl text-sm text-white placeholder-[#567d79] focus:outline-none focus:ring-2 focus:ring-[#38d4c5]/50"
              value={shiftNotes}
              onChange={(e) => setShiftNotes(e.target.value)}
              placeholder="Verified opening drawer float..."
            />
          </div>

          {/* Actions */}
          <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => void handleSignOut()}
              disabled={isSigningOut || openShiftMutation.isPending}
              className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-rose-500/30 bg-rose-950/30 hover:bg-rose-950/60 text-rose-300 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              {isSigningOut ? 'Signing Out...' : 'Sign Out'}
            </button>

            <button
              type="submit"
              disabled={openShiftMutation.isPending || isLoadingRegisters}
              className="w-full sm:w-auto flex-1 px-5 py-2.5 rounded-xl bg-[#38d4c5] hover:bg-[#2bc4b5] text-[#031413] text-sm font-bold inline-flex items-center justify-center gap-2 shadow-lg shadow-[#38d4c5]/20 transition-all disabled:opacity-50 cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              {openShiftMutation.isPending ? 'Opening Shift...' : 'Open Shift & Start Session'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
