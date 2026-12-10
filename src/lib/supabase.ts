import { createClient } from '@supabase/supabase-js'
import type { Database } from '../types/database'

export function getSupabaseConfig() {
  let url = ''
  let key = ''
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      url = window.localStorage.getItem('bb_supabase_url')?.trim() || ''
      key = window.localStorage.getItem('bb_supabase_key')?.trim() || ''
    }
  } catch (err) {
    console.warn('Could not read Supabase config from localStorage:', err)
  }

  if (!url) {
    url = (import.meta.env.VITE_SUPABASE_URL || '').trim()
  }
  if (!key) {
    key = (import.meta.env.VITE_SUPABASE_ANON_KEY || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim()
  }
  return { url, key }
}

export function updateSupabaseConfig(url: string, key: string) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      if (url) window.localStorage.setItem('bb_supabase_url', url.trim())
      else window.localStorage.removeItem('bb_supabase_url')
      if (key) window.localStorage.setItem('bb_supabase_key', key.trim())
      else window.localStorage.removeItem('bb_supabase_key')
    }
  } catch (err) {
    console.warn('Could not update Supabase config in localStorage:', err)
  }
}

const config = getSupabaseConfig()
export const isSupabaseConfigured = Boolean(config.url && config.key)

// Circuit breaker: only trips on hard network timeouts or DNS resolution failure for general data,
// but NEVER trips on auth endpoints or normal 400/401/403 HTTP responses.
const OFFLINE_COOLDOWN_MS = 60_000
const REQUEST_TIMEOUT_MS = 6_000
let offlineUntil = 0

export function isBackendOffline() {
  return Date.now() < offlineUntil
}

export function resetBackendOffline() {
  offlineUntil = 0
}

const resilientFetch: typeof fetch = async (input, init = {}) => {
  const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : (input as Request).url
  const isAuthRequest = urlStr.includes('/auth/v1/')

  // Never block auth requests with circuit breaker
  if (!isAuthRequest && isBackendOffline()) {
    throw new TypeError('Backend unreachable (circuit open)')
  }

  const controller = new AbortController()
  const timeoutMs = isAuthRequest ? 15_000 : REQUEST_TIMEOUT_MS
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetch(input, { ...init, signal: init.signal ?? controller.signal })
    // Successful HTTP response received from server (even 400 or 401 is an active server response)
    return response
  } catch (err) {
    if (!isAuthRequest) {
      offlineUntil = Date.now() + OFFLINE_COOLDOWN_MS
      console.warn(`[supabase] Backend unreachable; using local data for ${OFFLINE_COOLDOWN_MS / 1000}s.`, err)
    }
    throw err
  } finally {
    clearTimeout(timer)
  }
}

export const supabase = config.url && config.key
  ? createClient<Database>(config.url, config.key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
      global: { fetch: resilientFetch },
    })
  : null
