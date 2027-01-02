import { useState, useEffect, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useAuthStore } from '../stores/authStore'
import { useBranchStore } from '../stores/branchStore'
import { supabase } from '../lib/supabase'
import { permissions } from '../config/permissions'
import { MOCK_BRANCHES } from '../services/mockData'
import { resetCompanyIdCache } from '../services/masterData'
import {
  CASHIER_PERMISSION_KEYS,
  getEffectivePermissionsForUser,
  isAdminEmail as checkAdminEmail,
  isCashierEmail as checkCashierEmail,
  resolveUserRoleForAuth,
} from '../services/adminService'
import { PwaPrompt } from '../components/common/PwaPrompt'
import type { AuthUser } from '../types/auth'

interface AppProvidersProps {
  children: ReactNode
}

export function AppProviders({ children }: AppProvidersProps) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 60_000, gcTime: 300_000, retry: false, refetchOnWindowFocus: false },
          mutations: { retry: 0 },
        },
      })
  )

  return (
    <QueryClientProvider client={queryClient}>
      <AuthBootstrap />
      {children}
      <PwaPrompt />
    </QueryClientProvider>
  )
}

function AuthBootstrap() {
  const setUser = useAuthStore((state) => state.setUser)
  const clearUser = useAuthStore((state) => state.clearUser)
  const setInitialized = useAuthStore((state) => state.setInitialized)
  const setBranch = useBranchStore((state) => state.setBranch)
  const clearBranch = useBranchStore((state) => state.clearBranch)
  const defaultBranch = MOCK_BRANCHES[0] ?? {
    id: '00000000-0000-0000-0000-000000000001',
    name: 'Main Flagship Store - Colombo 03',
  }

  useEffect(() => {
    const client = supabase
    if (!client) {
      clearUser()
      clearBranch()
      setInitialized(true)
      return
    }

    const hydrate = async (userId: string, email: string) => {
      resetCompanyIdCache()
      const normalizedEmail = email.toLowerCase().trim()
      const isBabyBloom = normalizedEmail === 'babybloom@gmail.com'
      const isAdminEmail = checkAdminEmail(normalizedEmail)
      const isCashierEmail = !isAdminEmail && checkCashierEmail(normalizedEmail)
      if (isCashierEmail) {
        try {
          await client.rpc('ensure_current_cashier_provisioned' as never)
        } catch {
          // ignore if migration 51 is not yet deployed
        }
      }
      const fallbackPerms = isCashierEmail
        ? [...CASHIER_PERMISSION_KEYS]
        : isAdminEmail
        ? Object.values(permissions)
        : []
      const resolvedRole = await resolveUserRoleForAuth(userId, normalizedEmail).catch(() =>
        isAdminEmail ? ('admin' as const) : isCashierEmail ? ('cashier' as const) : ('staff' as const)
      )
      const effectiveFallbackPerms =
        resolvedRole === 'cashier'
          ? [...CASHIER_PERMISSION_KEYS]
          : resolvedRole === 'admin'
          ? Object.values(permissions)
          : fallbackPerms

      try {
        const { data: rawProfile } = await client
          .from('profiles')
          .select('id, full_name, username, default_branch_id, status')
          .eq('id', userId)
          .maybeSingle()

        const profile = rawProfile as unknown as {
          full_name?: string
          default_branch_id?: string | null
          status?: string
        } | null

        const displayName = isBabyBloom
          ? 'babybloom'
          : (profile?.full_name ||
             (isAdminEmail
               ? 'Zaid (System Administrator)'
               : isCashierEmail
               ? 'Cashier'
               : (normalizedEmail.split('@')[0] ?? normalizedEmail)))

        // If babybloom@gmail.com, ensure profile in database is also 'babybloom'
        if (isBabyBloom && profile && profile.full_name !== 'babybloom') {
          void client
            .from('profiles')
            .update({ full_name: 'babybloom' } as unknown as never)
            .eq('id', userId)
        }

        const effectivePermissions = await getEffectivePermissionsForUser(userId, normalizedEmail).catch(
          () => effectiveFallbackPerms
        )

        const authUser: AuthUser = {
          id: userId,
          email,
          displayName,
          permissions: effectivePermissions,
          role: resolvedRole,
        }

        setUser(authUser)

        let resolvedBranch: { id: string; name: string } | null = null
        if (profile?.default_branch_id) {
          const { data: rawBranch } = await client
            .from('branches')
            .select('id, name')
            .eq('id', profile.default_branch_id)
            .maybeSingle()
          resolvedBranch = rawBranch as unknown as { id: string; name: string } | null
        }
        if (!resolvedBranch) {
          const { data: firstBranch } = await client
            .from('branches')
            .select('id, name')
            .eq('is_active', true)
            .order('name')
            .limit(1)
            .maybeSingle()
          resolvedBranch = firstBranch as unknown as { id: string; name: string } | null
        }
        if (resolvedBranch) {
          setBranch(resolvedBranch.id, resolvedBranch.name)
        } else {
          setBranch(defaultBranch.id, defaultBranch.name)
        }
      } catch (err) {
        console.warn('Error hydrating real user profile from Supabase:', err)
        setUser({
          id: userId,
          email,
          displayName: isBabyBloom
            ? 'babybloom'
            : isCashierEmail
            ? 'Cashier'
            : normalizedEmail.split('@')[0] || 'Authenticated User',
          permissions: effectiveFallbackPerms,
          role: resolvedRole,
        })
        setBranch(defaultBranch.id, defaultBranch.name)
      } finally {
        setInitialized(true)
      }
    }

    // 1. Check existing session on load
    client.auth
      .getSession()
      .then(({ data }) => {
        const sessionUser = data.session?.user
        if (sessionUser) {
          void hydrate(sessionUser.id, sessionUser.email ?? '')
        } else {
          clearUser()
          clearBranch()
          setInitialized(true)
        }
      })
      .catch((err) => {
        console.warn('Supabase auth session check failed:', err)
        clearUser()
        clearBranch()
        setInitialized(true)
      })

    // 2. Real-time auth listener for sign-in / sign-out
    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      const sessionUser = session?.user
      if (sessionUser) {
        void hydrate(sessionUser.id, sessionUser.email ?? '')
      } else {
        clearUser()
        clearBranch()
        setInitialized(true)
      }
    })

    return () => listener.subscription.unsubscribe()
  }, [clearBranch, clearUser, setBranch, setInitialized, setUser])

  return null
}
