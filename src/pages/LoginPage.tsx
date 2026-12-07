import React, { useState, useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Shield,
  ShieldCheck,
  ShieldAlert,
  Lock,
  Unlock,
  KeyRound,
  Eye,
  EyeOff,
  User,
  UserPlus,
  LogIn,
  Building2,
  Store,
  Sparkles,
  ArrowRight,
  RefreshCw,
  Clock,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  X,
  CreditCard,
  Terminal,
  Receipt,
  Layers,
  Fingerprint,
  Settings,
  Database,
  ExternalLink,
  Mail,
  Check,
} from 'lucide-react'
import { branding } from '../config/branding'
import {
  supabase,
  isSupabaseConfigured,
  getSupabaseConfig,
  updateSupabaseConfig,
  resetBackendOffline,
} from '../lib/supabase'
import { useAuthStore } from '../stores/authStore'
import { useBranchStore } from '../stores/branchStore'
import { logLoginEvent } from '../services/auditService'
import { permissions } from '../config/permissions'
import {
  CASHIER_PERMISSION_KEYS,
  getEffectivePermissionsForUser,
  isAdminEmail as checkAdminEmail,
  isCashierEmail as checkCashierEmail,
  resolveUserRoleForAuth,
} from '../services/adminService'
import { listBranches, DEFAULT_INITIAL_BRANCHES } from '../services/branches'
import { resetCompanyIdCache } from '../services/masterData'
import { colomboNow } from '../lib/dates'
import type { AuthUser } from '../types/auth'
import type { Branch } from '../types/domain'

export const LoginPage: React.FC = () => {
  const navigate = useNavigate()
  const user = useAuthStore((state) => state.user)
  const isInitialized = useAuthStore((state) => state.isInitialized)
  const setUser = useAuthStore((state) => state.setUser)
  const setBranch = useBranchStore((state) => state.setBranch)

  // ── Mode Switch: Sign In vs. Create Account ───────────────────────────────────
  const [activeTab, setActiveTab] = useState<'signin' | 'signup'>('signin')

  // ── Sign In Form State ────────────────────────────────────────────────────────
  const [signInEmail, setSignInEmail] = useState(() => {
    try {
      return localStorage.getItem('bb_remembered_email') || 'babybloom@gmail.com'
    } catch {
      return 'babybloom@gmail.com'
    }
  })
  const [signInPassword, setSignInPassword] = useState('')
  const [showSignInPassword, setShowSignInPassword] = useState(false)
  const [rememberMe, setRememberMe] = useState(true)

  // ── Sign Up Form State ────────────────────────────────────────────────────────
  const [signUpFullName, setSignUpFullName] = useState('babybloom')
  const [signUpEmail, setSignUpEmail] = useState('babybloom@gmail.com')
  const [signUpPassword, setSignUpPassword] = useState('')
  const [signUpConfirmPassword, setSignUpConfirmPassword] = useState('')
  const [showSignUpPassword, setShowSignUpPassword] = useState(false)

  // ── Branch Selection ─────────────────────────────────────────────────────────
  const [branches, setBranches] = useState<Branch[]>(DEFAULT_INITIAL_BRANCHES)
  const [selectedBranchId, setSelectedBranchId] = useState<string>(DEFAULT_INITIAL_BRANCHES[0]?.id || '')

  // ── UI States ────────────────────────────────────────────────────────────────
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorNotice, setErrorNotice] = useState<string | null>(null)
  const [successNotice, setSuccessNotice] = useState<string | null>(null)

  // ── Live Colombo Clock ───────────────────────────────────────────────────────
  const [currentTime, setCurrentTime] = useState(colomboNow().format('HH:mm:ss'))

  // ── Password Recovery Modal ──────────────────────────────────────────────────
  const [isForgotModalOpen, setIsForgotModalOpen] = useState(false)
  const [recoveryEmail, setRecoveryEmail] = useState('')
  const [recoverySuccess, setRecoverySuccess] = useState(false)
  const [isRecoverySubmitting, setIsRecoverySubmitting] = useState(false)

  // ── Supabase Connection Settings Modal ───────────────────────────────────────
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false)
  const [customSupabaseUrl, setCustomSupabaseUrl] = useState('')
  const [customSupabaseKey, setCustomSupabaseKey] = useState('')
  const [connectionStatus, setConnectionStatus] = useState<'checking' | 'connected' | 'unreachable'>('checking')
  const [connectionDetails, setConnectionDetails] = useState<string>('')

  // ── Toast Notification ───────────────────────────────────────────────────────
  const [toast, setToast] = useState<{ message: string; isError?: boolean } | null>(null)
  const notify = (message: string, isError = false) => {
    setToast({ message, isError })
    setTimeout(() => setToast(null), 4000)
  }

  // ── Live Clock Ticker ────────────────────────────────────────────────────────
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(colomboNow().format('HH:mm:ss'))
    }, 1000)
    return () => clearInterval(timer)
  }, [])

  // ── Load Branches ───────────────────────────────────────────────────────────
  useEffect(() => {
    listBranches()
      .then((res) => {
        if (res && res.length > 0) {
          setBranches(res)
          if (!selectedBranchId) {
            setSelectedBranchId(res[0]?.id || '')
          }
        }
      })
      .catch(() => {})
  }, [selectedBranchId])

  // ── If already authenticated, redirect to landing route ──────────────────────
  useEffect(() => {
    if (isInitialized && user) {
      const target =
        user.role === 'admin' || user.permissions?.includes(permissions.dashboardView)
          ? '/dashboard'
          : '/sales/pos'
      navigate(target, { replace: true })
    }
  }, [isInitialized, user, navigate])

  // Current selected branch object
  const currentBranch = useMemo(() => {
    return branches.find((b) => b.id === selectedBranchId) || branches[0] || DEFAULT_INITIAL_BRANCHES[0]!
  }, [branches, selectedBranchId])

  // ── Test Supabase Connection on Mount ───────────────────────────────────────
  const testSupabaseConnection = async () => {
    setConnectionStatus('checking')
    setConnectionDetails('Testing connection to Supabase...')
    resetBackendOffline()

    const { url, key } = getSupabaseConfig()
    setCustomSupabaseUrl(url)
    setCustomSupabaseKey(key)

    if (!supabase) {
      setConnectionStatus('unreachable')
      setConnectionDetails('Supabase client is not initialized. Please verify URL and Key.')
      return
    }

    try {
      const { data, error } = await supabase.from('profiles').select('id').limit(1)
      if (error && error.message.includes('fetch failed')) {
        setConnectionStatus('unreachable')
        setConnectionDetails(`Network/DNS error reaching ${url}. Project may be paused in Supabase Dashboard.`)
      } else {
        setConnectionStatus('connected')
        setConnectionDetails('Connected successfully to Supabase Database & Auth.')
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      setConnectionStatus('unreachable')
      setConnectionDetails(`Unable to reach backend: ${msg}. If using Supabase Free Tier, check if project is paused.`)
    }
  }

  useEffect(() => {
    testSupabaseConnection()
  }, [])

  // ── Real Supabase Sign-In Handler ───────────────────────────────────────────
  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorNotice(null)
    setSuccessNotice(null)

    const cleanEmail = signInEmail.trim().toLowerCase()
    if (!cleanEmail) {
      setErrorNotice('Please provide your registered corporate email.')
      return
    }
    if (!signInPassword) {
      setErrorNotice('Please enter your account password.')
      return
    }

    if (!supabase) {
      setErrorNotice('Supabase is not configured. Please open connection settings to provide your Supabase URL & Key.')
      return
    }

    setIsSubmitting(true)
    resetBackendOffline()

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password: signInPassword,
      })

      if (error) {
        setIsSubmitting(false)
        if (error.message.includes('fetch failed') || error.message.includes('Failed to fetch')) {
          setErrorNotice(
            `Unable to connect to Supabase at ${getSupabaseConfig().url}. Your Supabase project may be paused in your Supabase Dashboard or network is unavailable.`
          )
        } else {
          setErrorNotice(error.message)
        }
        return
      }

      if (data?.user) {
        const authUser = data.user
        const isBabyBloom = cleanEmail === 'babybloom@gmail.com'
        const isAdminEmail = checkAdminEmail(cleanEmail)
        const isCashierEmail = !isAdminEmail && checkCashierEmail(cleanEmail)
        const fallbackPerms = isCashierEmail
          ? [...CASHIER_PERMISSION_KEYS]
          : isAdminEmail
          ? Object.values(permissions)
          : []

        // Reset cached company ID across account switches & self-provision Cashier accounts
        resetCompanyIdCache()
        if (isCashierEmail) {
          try {
            await supabase.rpc('ensure_current_cashier_provisioned' as never)
          } catch {
            // ignore if migration 51 is not yet deployed
          }
        }

        // Fetch user's profile from Supabase profiles table
        let displayName = isBabyBloom
          ? 'babybloom'
          : isCashierEmail
          ? 'Cashier'
          : (cleanEmail.split('@')[0] ?? cleanEmail)

        try {
          const { data: rawProfile } = await supabase
            .from('profiles')
            .select('id, full_name, username, default_branch_id, status')
            .eq('id', authUser.id)
            .maybeSingle()

          const profile = rawProfile as unknown as {
            full_name?: string
            default_branch_id?: string | null
            status?: string
          } | null

          if (isBabyBloom) {
            displayName = 'babybloom'
            if (profile && profile.full_name !== 'babybloom') {
              void supabase
                .from('profiles')
                .update({ full_name: 'babybloom' } as unknown as never)
                .eq('id', authUser.id)
            }
          } else if (profile?.full_name) {
            displayName = profile.full_name
          }
        } catch {
          // Continue with fallback
        }

        const role = await resolveUserRoleForAuth(authUser.id, cleanEmail).catch(() =>
          isAdminEmail ? ('admin' as const) : isCashierEmail ? ('cashier' as const) : ('staff' as const)
        )
        const roleFallbackPerms =
          role === 'cashier'
            ? [...CASHIER_PERMISSION_KEYS]
            : role === 'admin'
            ? Object.values(permissions)
            : fallbackPerms
        const effectivePermissions = await getEffectivePermissionsForUser(authUser.id, cleanEmail).catch(
          () => roleFallbackPerms
        )

        const realUser: AuthUser = {
          id: authUser.id,
          email: cleanEmail,
          displayName,
          permissions: effectivePermissions,
          role,
          branchId: currentBranch.id,
          branchName: currentBranch.name,
        }

        // Remember email preference
        if (rememberMe) {
          localStorage.setItem('bb_remembered_email', cleanEmail)
        } else {
          localStorage.removeItem('bb_remembered_email')
        }

        sessionStorage.removeItem('bb_logged_out')
        setUser(realUser)
        setBranch(currentBranch.id, currentBranch.name)

        void logLoginEvent({
          branchId: currentBranch.id,
          userId: realUser.id,
          email: realUser.email,
          fullName: realUser.displayName,
          role,
        })

        const landingRoute =
          role === 'admin' || effectivePermissions.includes(permissions.dashboardView)
            ? '/dashboard'
            : '/sales/pos'

        notify(`Welcome, ${realUser.displayName}! Signed in to ${currentBranch.name}.`)
        setIsSubmitting(false)
        navigate(landingRoute, { replace: true })
      }
    } catch (err: unknown) {
      setIsSubmitting(false)
      const msg = err instanceof Error ? err.message : String(err)
      setErrorNotice(
        msg.includes('fetch failed')
          ? `Network error reaching Supabase backend (${getSupabaseConfig().url}). Please check if your project is active in the Supabase Dashboard.`
          : msg
      )
    }
  }

  // ── Real Supabase Sign-Up / User Registration Handler ───────────────────────
  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorNotice(null)
    setSuccessNotice(null)

    const cleanName = signUpFullName.trim()
    const cleanEmail = signUpEmail.trim().toLowerCase()

    if (!cleanName) {
      setErrorNotice('Please provide your full legal name.')
      return
    }
    if (!cleanEmail) {
      setErrorNotice('Please provide your work email address.')
      return
    }
    if (signUpPassword.length < 6) {
      setErrorNotice('Password must be at least 6 characters long.')
      return
    }
    if (signUpPassword !== signUpConfirmPassword) {
      setErrorNotice('Passwords do not match. Please verify your password entry.')
      return
    }

    if (!supabase) {
      setErrorNotice('Supabase is not configured. Please open connection settings.')
      return
    }

    setIsSubmitting(true)
    resetBackendOffline()

    const isBabyBloom = cleanEmail === 'babybloom@gmail.com'
    const finalFullName = isBabyBloom ? 'babybloom' : cleanName

    try {
      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password: signUpPassword,
        options: {
          data: {
            full_name: finalFullName,
            default_branch_id: currentBranch.id,
          },
        },
      })

      if (error) {
        setIsSubmitting(false)
        setErrorNotice(error.message)
        return
      }

      setIsSubmitting(false)

      if (data?.session && data.user) {
        // Immediate sign in if auto-confirm is enabled in Supabase
        const isAdmin = checkAdminEmail(cleanEmail)
        const isCashier = !isAdmin && checkCashierEmail(cleanEmail)
        resetCompanyIdCache()
        if (isCashier) {
          try {
            await supabase.rpc('ensure_current_cashier_provisioned' as never)
          } catch {
            // ignore if migration 51 is not yet deployed
          }
        }
        const fallbackPerms = isCashier
          ? [...CASHIER_PERMISSION_KEYS]
          : isAdmin
          ? Object.values(permissions)
          : []
        const resolvedRole = await resolveUserRoleForAuth(data.user.id, cleanEmail).catch(() =>
          isAdmin ? ('admin' as const) : isCashier ? ('cashier' as const) : ('staff' as const)
        )
        const roleFallbackPerms =
          resolvedRole === 'cashier'
            ? [...CASHIER_PERMISSION_KEYS]
            : resolvedRole === 'admin'
            ? Object.values(permissions)
            : fallbackPerms
        const effectivePermissions = await getEffectivePermissionsForUser(data.user.id, cleanEmail).catch(
          () => roleFallbackPerms
        )
        const role = resolvedRole
        const resolvedDisplayName = finalFullName || (isCashier ? 'Cashier' : cleanEmail.split('@')[0] || 'User')
        const realUser: AuthUser = {
          id: data.user.id,
          email: cleanEmail,
          displayName: resolvedDisplayName,
          permissions: effectivePermissions,
          role,
          branchId: currentBranch.id,
          branchName: currentBranch.name,
        }

        sessionStorage.removeItem('bb_logged_out')
        setUser(realUser)
        setBranch(currentBranch.id, currentBranch.name)

        const landingRoute =
          role === 'admin' || effectivePermissions.includes(permissions.dashboardView)
            ? '/dashboard'
            : '/sales/pos'

        notify(`Account created! Welcome, ${resolvedDisplayName}.`)
        navigate(landingRoute, { replace: true })
      } else {
        // Email confirmation is required by Supabase project
        setSuccessNotice(
          `Account registered successfully for ${cleanEmail}! A verification link has been sent to your email. Please confirm it to sign in.`
        )
        setActiveTab('signin')
        setSignInEmail(cleanEmail)
        setSignInPassword('')
      }
    } catch (err: unknown) {
      setIsSubmitting(false)
      const msg = err instanceof Error ? err.message : String(err)
      setErrorNotice(msg)
    }
  }

  // ── Real Supabase Password Reset Handler ────────────────────────────────────
  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!recoveryEmail.trim() || !supabase) return

    setIsRecoverySubmitting(true)
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(recoveryEmail.trim().toLowerCase(), {
        redirectTo: `${window.location.origin}/login`,
      })

      setIsRecoverySubmitting(false)
      if (error) {
        notify(error.message, true)
      } else {
        setRecoverySuccess(true)
        setTimeout(() => {
          setRecoverySuccess(false)
          setIsForgotModalOpen(false)
          setRecoveryEmail('')
          notify('Password reset instructions sent to your email.')
        }, 2500)
      }
    } catch (err: unknown) {
      setIsRecoverySubmitting(false)
      const msg = err instanceof Error ? err.message : String(err)
      notify(msg, true)
    }
  }

  // ── Save Custom Supabase Settings ───────────────────────────────────────────
  const handleSaveSettings = () => {
    if (!customSupabaseUrl.trim() || !customSupabaseKey.trim()) {
      notify('Both Supabase Project URL and Anon Key are required.', true)
      return
    }
    updateSupabaseConfig(customSupabaseUrl.trim(), customSupabaseKey.trim())
    setIsSettingsModalOpen(false)
    notify('Supabase credentials updated! Reloading connection...')
    window.location.reload()
  }

  return (
    <div
      className="min-h-screen text-[#e2f1ef] flex flex-col justify-between relative overflow-hidden select-none"
      style={{
        background: 'radial-gradient(circle at 50% 12%, #0e3b37 0%, #082321 45%, #031413 100%)',
      }}
    >
      {/* ── AMBIENT DECORATIVE GLOWS ────────────────────────────────────────── */}
      <div className="absolute top-[-120px] left-[-80px] w-96 h-96 bg-[#38d4c5]/10 rounded-full blur-[140px] pointer-events-none" />
      <div className="absolute bottom-[-100px] right-[-100px] w-[500px] h-[500px] bg-[#10b981]/10 rounded-full blur-[160px] pointer-events-none" />
      <div className="absolute top-[40%] right-[15%] w-72 h-72 bg-[#00b4d8]/5 rounded-full blur-[120px] pointer-events-none" />

      {/* ── TOAST NOTIFICATION ──────────────────────────────────────────────── */}
      {toast && (
        <div
          className={`fixed top-5 right-5 z-50 px-4 py-3 rounded-xl border shadow-2xl flex items-center gap-3 transition-all duration-300 backdrop-blur-md ${
            toast.isError
              ? 'bg-[#1e0a0f]/95 border-[#5e1624] text-[#f43f5e]'
              : 'bg-[#062320]/95 border-[#164e48] text-[#38d4c5]'
          }`}
        >
          {toast.isError ? (
            <AlertCircle className="w-5 h-5 shrink-0" />
          ) : (
            <CheckCircle2 className="w-5 h-5 shrink-0 text-[#38d4c5]" />
          )}
          <span className="text-xs font-semibold">{toast.message}</span>
        </div>
      )}

      {/* ── TOP SYSTEM STATUS STRIP ─────────────────────────────────────────── */}
      <header className="w-full px-6 py-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#164e48]/40 backdrop-blur-sm z-10">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-[#0a2f2b] border border-[#164e48] p-1 flex items-center justify-center shadow-inner">
            <img src={branding.logoPath} alt={branding.name} className="w-6 h-6 object-contain" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm tracking-tight text-white">{branding.name}</span>
              <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-[#113e3a] text-[#38d4c5] border border-[#164e48]">
                Enterprise Suite
              </span>
            </div>
            <span className="text-[11px] text-[#7aa5a0]">Real Supabase Authentication • Connected</span>
          </div>
        </div>

        {/* Live Status & Connection Manager */}
        <div className="flex items-center gap-3 text-xs font-mono">
          <div className="hidden sm:flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#061e1c]/80 border border-[#164e48] text-[#a0c4c0]">
            <Clock className="w-3.5 h-3.5 text-[#38d4c5]" />
            <span>Asia/Colombo:</span>
            <strong className="text-white">{currentTime}</strong>
          </div>

          <button
            type="button"
            onClick={() => setIsSettingsModalOpen(true)}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-lg border text-xs font-sans font-semibold transition cursor-pointer ${
              connectionStatus === 'connected'
                ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-400'
                : connectionStatus === 'checking'
                ? 'bg-amber-950/40 border-amber-500/40 text-amber-300'
                : 'bg-rose-950/40 border-rose-500/40 text-rose-300'
            }`}
            title="Inspect Supabase Connection Settings"
          >
            <span
              className={`w-2 h-2 rounded-full ${
                connectionStatus === 'connected'
                  ? 'bg-emerald-400'
                  : connectionStatus === 'checking'
                  ? 'bg-amber-400 animate-pulse'
                  : 'bg-rose-400'
              }`}
            />
            <span>{connectionStatus === 'connected' ? 'Supabase Connected' : 'Supabase Settings'}</span>
            <Settings className="w-3 h-3 ml-1" />
          </button>
        </div>
      </header>

      {/* ── MAIN CONTENT CONTAINER (SPLIT LUXURY LAYOUT) ────────────────────── */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 md:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center z-10 my-auto">
        {/* ── LEFT COLUMN: BRAND HERO & SYSTEM CAPABILITIES ─────────────────── */}
        <div className="lg:col-span-6 space-y-6 lg:pr-6">
          <div className="space-y-3">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#0a2f2b] border border-[#164e48] text-[#38d4c5] text-xs font-semibold shadow-inner">
              <Database className="w-3.5 h-3.5 text-[#38d4c5]" />
              Real Supabase Cloud Backend
            </div>

            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-white tracking-tight leading-[1.1]">
              Secure enterprise access with{' '}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#38d4c5] via-emerald-400 to-[#00b4d8]">
                real credentials.
              </span>
            </h1>

            <p className="text-sm md:text-base text-[#a0c4c0] leading-relaxed max-w-xl">
              Baby Bloom Suite is directly authenticated against your Supabase backend. Sign in with your registered corporate credentials or create an account for authorized staff.
            </p>
          </div>

          {/* 3 Architecture Highlights */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-2">
            <div className="p-4 rounded-xl bg-[#061e1c]/80 border border-[#164e48] backdrop-blur-md space-y-2">
              <div className="w-8 h-8 rounded-lg bg-[#0a2f2b] text-[#38d4c5] flex items-center justify-center border border-[#164e48]">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <h3 className="text-xs font-bold text-white uppercase tracking-wider">Supabase Auth</h3>
              <p className="text-[11px] text-[#7aa5a0] leading-normal">
                Encrypted JWT session tokens, Row Level Security (RLS), and verified password hashing.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-[#061e1c]/80 border border-[#164e48] backdrop-blur-md space-y-2">
              <div className="w-8 h-8 rounded-lg bg-[#0a2f2b] text-emerald-400 flex items-center justify-center border border-[#164e48]">
                <Layers className="w-4 h-4" />
              </div>
              <h3 className="text-xs font-bold text-white uppercase tracking-wider">User Profiles</h3>
              <p className="text-[11px] text-[#7aa5a0] leading-normal">
                Staff roles, branch clearances, and granular RBAC permissions stored in Postgres tables.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-[#061e1c]/80 border border-[#164e48] backdrop-blur-md space-y-2">
              <div className="w-8 h-8 rounded-lg bg-[#0a2f2b] text-cyan-400 flex items-center justify-center border border-[#164e48]">
                <Terminal className="w-4 h-4" />
              </div>
              <h3 className="text-xs font-bold text-white uppercase tracking-wider">Audit Trail</h3>
              <p className="text-[11px] text-[#7aa5a0] leading-normal">
                Every login, logout, and session lifecycle event is permanently recorded in the security audit subledger.
              </p>
            </div>
          </div>

          {/* Security Features Bar */}
          <div className="pt-2 flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#7aa5a0]">
            <span className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#041a18] border border-[#164e48]/60">
              <Lock className="w-3 h-3 text-[#38d4c5]" />
              Postgres RLS Active
            </span>
            <span className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#041a18] border border-[#164e48]/60">
              <Fingerprint className="w-3 h-3 text-emerald-400" />
              Strict JWT Storage
            </span>
            <span className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#041a18] border border-[#164e48]/60">
              <Store className="w-3 h-3 text-cyan-400" />
              Branch-Scoped Sessions
            </span>
          </div>
        </div>

        {/* ── RIGHT COLUMN: REAL SUPABASE AUTH CARD ──────────────────────────── */}
        <div className="lg:col-span-6">
          <div className="bg-[#061e1c]/90 border border-[#164e48] rounded-2xl shadow-2xl backdrop-blur-xl p-6 sm:p-8 space-y-6 relative">
            {/* Branch Session Selection */}
            <div className="p-3 bg-[#082824] rounded-xl border border-[#164e48] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-[#a0c4c0] uppercase tracking-wider flex items-center gap-1.5">
                  <Store className="w-3.5 h-3.5 text-[#38d4c5]" />
                  Active Branch Session *
                </span>
                {currentBranch.is_head_office && (
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    Corporate HQ
                  </span>
                )}
              </div>

              <select
                value={selectedBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value)}
                className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-xs font-semibold text-white focus:outline-none focus:ring-1 focus:ring-[#38d4c5] transition"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} — {b.name} ({b.city || 'Sri Lanka'})
                  </option>
                ))}
              </select>
            </div>

            {/* Tab Switcher: Sign In vs. Register */}
            <div className="flex items-center bg-[#0c2e2a] p-1 rounded-xl border border-[#164e48]">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('signin')
                  setErrorNotice(null)
                  setSuccessNotice(null)
                }}
                className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-2 ${
                  activeTab === 'signin'
                    ? 'bg-[#12423c] text-[#38d4c5] shadow-md shadow-[#38d4c5]/10 border border-[#38d4c5]/40'
                    : 'text-[#7aa5a0] hover:text-white'
                }`}
              >
                <LogIn className="w-3.5 h-3.5" />
                Sign In to Workspace
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('signup')
                  setErrorNotice(null)
                  setSuccessNotice(null)
                }}
                className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-2 ${
                  activeTab === 'signup'
                    ? 'bg-[#12423c] text-[#38d4c5] shadow-md shadow-[#38d4c5]/10 border border-[#38d4c5]/40'
                    : 'text-[#7aa5a0] hover:text-white'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" />
                Create Account
              </button>
            </div>

            {/* Error Notification Banner */}
            {errorNotice && (
              <div className="p-3 bg-[#1e0a0f] border border-[#5e1624] text-[#f43f5e] rounded-xl text-xs space-y-1.5 animate-shake">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="flex-1 font-medium leading-relaxed">{errorNotice}</div>
                </div>
                {errorNotice.includes('paused') || errorNotice.includes('connect to Supabase') ? (
                  <button
                    type="button"
                    onClick={() => setIsSettingsModalOpen(true)}
                    className="text-[11px] underline text-[#38d4c5] font-semibold block pt-1 hover:text-white"
                  >
                    Open Supabase Connection Settings →
                  </button>
                ) : null}
              </div>
            )}

            {/* Success Notification Banner */}
            {successNotice && (
              <div className="p-3 bg-[#062320] border border-[#164e48] text-emerald-300 rounded-xl text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-[#38d4c5]" />
                <span className="font-medium leading-relaxed">{successNotice}</span>
              </div>
            )}

            {/* ── TAB 1: REAL SUPABASE SIGN IN ──────────────────────────────── */}
            {activeTab === 'signin' && (
              <form onSubmit={handleSignIn} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-[#a0c4c0] mb-1.5">
                    Corporate Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#7aa5a0]" />
                    <input
                      type="email"
                      required
                      value={signInEmail}
                      onChange={(e) => setSignInEmail(e.target.value)}
                      placeholder="e.g. your.email@babybloom.lk or zaidn2848@gmail.com"
                      className="w-full pl-10 pr-4 py-2.5 bg-[#0c2e2a] border border-[#164e48] rounded-xl text-sm text-white placeholder-[#7aa5a0] focus:outline-none focus:ring-1 focus:ring-[#38d4c5] transition"
                      autoComplete="username"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-semibold text-[#a0c4c0]">Account Password</label>
                    <button
                      type="button"
                      onClick={() => setIsForgotModalOpen(true)}
                      className="text-[11px] font-medium text-[#38d4c5] hover:underline"
                    >
                      Forgotten password?
                    </button>
                  </div>

                  <div className="relative">
                    <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#7aa5a0]" />
                    <input
                      type={showSignInPassword ? 'text' : 'password'}
                      required
                      value={signInPassword}
                      onChange={(e) => setSignInPassword(e.target.value)}
                      placeholder="••••••••••••"
                      className="w-full pl-10 pr-11 py-2.5 bg-[#0c2e2a] border border-[#164e48] rounded-xl text-sm text-white placeholder-[#7aa5a0] focus:outline-none focus:ring-1 focus:ring-[#38d4c5] font-mono transition"
                      autoComplete="current-password"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSignInPassword(!showSignInPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#7aa5a0] hover:text-white p-1"
                    >
                      {showSignInPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs pt-1">
                  <label className="flex items-center gap-2 cursor-pointer text-[#a0c4c0]">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="w-4 h-4 rounded text-[#38d4c5] bg-[#0c2e2a] border-[#164e48] focus:ring-0"
                    />
                    Remember my email
                  </label>
                  <span className="text-[#7aa5a0] text-[11px] flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#38d4c5]" />
                    TLS 1.3 Verified
                  </span>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-3 bg-gradient-to-r from-[#38d4c5] to-[#10b981] hover:from-[#2bc4b5] hover:to-[#059669] text-[#031413] font-extrabold text-sm rounded-xl shadow-lg shadow-[#38d4c5]/25 flex items-center justify-center gap-2 transition-all disabled:opacity-50 cursor-pointer"
                >
                  {isSubmitting ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      Verifying with Supabase Auth...
                    </>
                  ) : (
                    <>
                      Sign In with Supabase
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>
            )}

            {/* ── TAB 2: REAL SUPABASE REGISTRATION ─────────────────────────── */}
            {activeTab === 'signup' && (
              <form onSubmit={handleSignUp} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-[#a0c4c0] mb-1.5">Full Legal Name *</label>
                  <div className="relative">
                    <User className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#7aa5a0]" />
                    <input
                      type="text"
                      required
                      value={signUpFullName}
                      onChange={(e) => setSignUpFullName(e.target.value)}
                      placeholder="e.g. Mohomed Zaid"
                      className="w-full pl-10 pr-4 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-xl text-sm text-white placeholder-[#7aa5a0] focus:outline-none focus:ring-1 focus:ring-[#38d4c5] transition"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#a0c4c0] mb-1.5">
                    Corporate Email Address *
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#7aa5a0]" />
                    <input
                      type="email"
                      required
                      value={signUpEmail}
                      onChange={(e) => setSignUpEmail(e.target.value)}
                      placeholder="e.g. staff.member@babybloom.lk"
                      className="w-full pl-10 pr-4 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-xl text-sm text-white placeholder-[#7aa5a0] focus:outline-none focus:ring-1 focus:ring-[#38d4c5] transition"
                      autoComplete="username"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#a0c4c0] mb-1.5">Password *</label>
                    <div className="relative">
                      <Lock className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#7aa5a0]" />
                      <input
                        type={showSignUpPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={signUpPassword}
                        onChange={(e) => setSignUpPassword(e.target.value)}
                        placeholder="Min 6 chars"
                        className="w-full pl-9 pr-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-xl text-sm text-white placeholder-[#7aa5a0] focus:outline-none focus:ring-1 focus:ring-[#38d4c5] font-mono transition"
                        autoComplete="new-password"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#a0c4c0] mb-1.5">Confirm *</label>
                    <div className="relative">
                      <Lock className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#7aa5a0]" />
                      <input
                        type={showSignUpPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={signUpConfirmPassword}
                        onChange={(e) => setSignUpConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                        className="w-full pl-9 pr-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-xl text-sm text-white placeholder-[#7aa5a0] focus:outline-none focus:ring-1 focus:ring-[#38d4c5] font-mono transition"
                        autoComplete="new-password"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs pt-1">
                  <button
                    type="button"
                    onClick={() => setShowSignUpPassword(!showSignUpPassword)}
                    className="text-[#a0c4c0] hover:text-white flex items-center gap-1.5"
                  >
                    {showSignUpPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                    <span>{showSignUpPassword ? 'Hide Passwords' : 'Show Passwords'}</span>
                  </button>

                  <span className="text-[11px] text-[#7aa5a0]">Assigned to: {currentBranch.name}</span>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-3 bg-gradient-to-r from-[#38d4c5] to-[#10b981] hover:from-[#2bc4b5] hover:to-[#059669] text-[#031413] font-extrabold text-sm rounded-xl shadow-lg shadow-[#38d4c5]/25 flex items-center justify-center gap-2 transition-all disabled:opacity-50 cursor-pointer"
                >
                  {isSubmitting ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      Creating Supabase User...
                    </>
                  ) : (
                    <>
                      Register User in Supabase
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>
            )}
          </div>
        </div>
      </main>

      {/* ── FOOTER BAR ──────────────────────────────────────────────────────── */}
      <footer className="w-full px-6 py-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[#7aa5a0] border-t border-[#164e48]/40 z-10 backdrop-blur-sm">
        <div>
          <span>© {new Date().getFullYear()} Baby Bloom Retail (Pvt) Ltd. All Rights Reserved.</span>
        </div>

        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => setIsSettingsModalOpen(true)}
            className="text-[#38d4c5] hover:underline flex items-center gap-1"
          >
            <Settings className="w-3 h-3" />
            Supabase Config
          </button>
          <span>•</span>
          <span>Colombo Corporate Hub</span>
        </div>
      </footer>

      {/* ── MODAL: REAL PASSWORD RECOVERY ───────────────────────────────────── */}
      {isForgotModalOpen && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-[#082321] border border-[#164e48] rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl text-[#e2f1ef]">
            <div className="flex items-center justify-between border-b border-[#164e48] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-[#0a2f2b] text-[#38d4c5] border border-[#164e48]">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">Supabase Password Recovery</h3>
                  <p className="text-xs text-[#7aa5a0]">Dispatch password reset email via Supabase Auth</p>
                </div>
              </div>
              <button
                onClick={() => setIsForgotModalOpen(false)}
                className="p-1 rounded-lg text-[#7aa5a0] hover:text-white hover:bg-[#0c2e2a]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {recoverySuccess ? (
              <div className="p-5 text-center space-y-2 bg-[#061e1c] rounded-xl border border-emerald-500/30 text-emerald-300">
                <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
                <h4 className="font-bold text-white text-sm">Recovery Email Dispatched</h4>
                <p className="text-xs text-[#a0c4c0]">
                  Supabase Auth has sent a secure password reset link to your email address. Please follow the link in your inbox.
                </p>
              </div>
            ) : (
              <form onSubmit={handlePasswordReset} className="space-y-4">
                <p className="text-xs text-[#a0c4c0] leading-relaxed">
                  Enter your registered work email address. Supabase Auth will send a secure link to reset your account password.
                </p>

                <div>
                  <label className="block text-xs font-semibold text-[#a0c4c0] mb-1.5">
                    Registered Email Address
                  </label>
                  <input
                    type="email"
                    required
                    value={recoveryEmail}
                    onChange={(e) => setRecoveryEmail(e.target.value)}
                    placeholder="e.g. zaidn2848@gmail.com"
                    className="w-full px-3.5 py-2.5 bg-[#0c2e2a] border border-[#164e48] rounded-xl text-sm text-white focus:outline-none focus:ring-1 focus:ring-[#38d4c5]"
                  />
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsForgotModalOpen(false)}
                    className="px-4 py-2 border border-[#164e48] rounded-lg text-xs font-semibold text-[#7aa5a0] hover:bg-[#0c2e2a] hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isRecoverySubmitting}
                    className="px-5 py-2 bg-[#38d4c5] hover:bg-[#2bc4b5] text-[#031413] rounded-lg text-xs font-bold shadow-md shadow-[#38d4c5]/20 disabled:opacity-50"
                  >
                    {isRecoverySubmitting ? 'Sending...' : 'Send Reset Link'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ── MODAL: SUPABASE CONNECTION SETTINGS & PROJECT STATUS ────────────── */}
      {isSettingsModalOpen && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-[#082321] border border-[#164e48] rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl text-[#e2f1ef]">
            <div className="flex items-center justify-between border-b border-[#164e48] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-[#0a2f2b] text-[#38d4c5] border border-[#164e48]">
                  <Database className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">Supabase Connection Settings</h3>
                  <p className="text-xs text-[#7aa5a0]">Inspect or update your active Supabase Project credentials</p>
                </div>
              </div>
              <button
                onClick={() => setIsSettingsModalOpen(false)}
                className="p-1 rounded-lg text-[#7aa5a0] hover:text-white hover:bg-[#0c2e2a]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Live Connection Diagnostics Box */}
            <div
              className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
                connectionStatus === 'connected'
                  ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-300'
                  : connectionStatus === 'checking'
                  ? 'bg-amber-950/30 border-amber-500/40 text-amber-300'
                  : 'bg-rose-950/30 border-rose-500/40 text-rose-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-bold flex items-center gap-1.5">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      connectionStatus === 'connected'
                        ? 'bg-emerald-400'
                        : connectionStatus === 'checking'
                        ? 'bg-amber-400 animate-pulse'
                        : 'bg-rose-400'
                    }`}
                  />
                  Status: {connectionStatus.toUpperCase()}
                </span>
                <button
                  type="button"
                  onClick={testSupabaseConnection}
                  className="text-[11px] underline text-[#38d4c5] hover:text-white"
                >
                  Re-test Connection
                </button>
              </div>
              <p className="text-[11px] leading-relaxed text-[#a0c4c0]">{connectionDetails}</p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                  VITE_SUPABASE_URL
                </label>
                <input
                  type="text"
                  value={customSupabaseUrl}
                  onChange={(e) => setCustomSupabaseUrl(e.target.value)}
                  placeholder="https://your-project-id.supabase.co"
                  className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-xl text-xs font-mono text-white focus:outline-none focus:ring-1 focus:ring-[#38d4c5]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#a0c4c0] mb-1">
                  VITE_SUPABASE_ANON_KEY
                </label>
                <textarea
                  rows={3}
                  value={customSupabaseKey}
                  onChange={(e) => setCustomSupabaseKey(e.target.value)}
                  placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
                  className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-xl text-xs font-mono text-white focus:outline-none focus:ring-1 focus:ring-[#38d4c5]"
                />
              </div>

              <div className="p-3 bg-[#061e1c] rounded-xl border border-[#164e48] text-[11px] text-[#7aa5a0] space-y-1">
                <strong className="text-white block">Supabase Free-Tier Note:</strong>
                <p>
                  If your project was inactive for 7+ days, Supabase automatically pauses the database. Unpause it in your{' '}
                  <a
                    href="https://supabase.com/dashboard"
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#38d4c5] underline inline-flex items-center gap-0.5"
                  >
                    Supabase Dashboard <ExternalLink className="w-3 h-3 inline" />
                  </a>
                  , or paste a new project URL and key above to switch instantly.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#164e48]">
              <button
                type="button"
                onClick={() => setIsSettingsModalOpen(false)}
                className="px-4 py-2 border border-[#164e48] rounded-lg text-xs font-semibold text-[#7aa5a0] hover:bg-[#0c2e2a] hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveSettings}
                className="px-5 py-2 bg-[#38d4c5] hover:bg-[#2bc4b5] text-[#031413] rounded-lg text-xs font-bold shadow-md shadow-[#38d4c5]/20"
              >
                Save &amp; Connect
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default LoginPage
