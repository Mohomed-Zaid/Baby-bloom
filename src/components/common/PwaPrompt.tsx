import { useEffect, useState } from 'react'
import { Download, RefreshCw, WifiOff, X } from 'lucide-react'

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

const DISMISS_KEY = 'bb_pwa_install_dismissed'

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false
  const nav = window.navigator as Navigator & { standalone?: boolean }
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    Boolean(nav.standalone)
  )
}

export function PwaPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [dismissed, setDismissed] = useState(() => {
    try {
      return sessionStorage.getItem(DISMISS_KEY) === '1'
    } catch {
      return false
    }
  })
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null)
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  )

  useEffect(() => {
    const handleOnline = () => setIsOffline(false)
    const handleOffline = () => setIsOffline(true)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    const handleBeforeInstall = (event: Event) => {
      event.preventDefault()
      if (!isStandaloneMode()) {
        setDeferredPrompt(event as BeforeInstallPromptEvent)
      }
    }
    const handleAppInstalled = () => {
      setDeferredPrompt(null)
    }
    window.addEventListener('beforeinstallprompt', handleBeforeInstall)
    window.addEventListener('appinstalled', handleAppInstalled)

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall)
      window.removeEventListener('appinstalled', handleAppInstalled)
    }
  }, [])

  // Register Service Worker in production builds only (avoids interfering with Vite dev HMR & print bridge)
  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return

    let active = true
    let refreshing = false

    const handleControllerChange = () => {
      if (refreshing) return
      refreshing = true
      window.location.reload()
    }

    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange)

    const registerSw = async () => {
      try {
        const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
        if (!active) return

        if (registration.waiting && navigator.serviceWorker.controller) {
          setWaitingWorker(registration.waiting)
        }

        registration.addEventListener('updatefound', () => {
          const newWorker = registration.installing
          if (!newWorker) return
          newWorker.addEventListener('statechange', () => {
            if (
              active &&
              newWorker.state === 'installed' &&
              navigator.serviceWorker.controller
            ) {
              setWaitingWorker(newWorker)
            }
          })
        })
      } catch (err) {
        console.warn('Service worker registration failed:', err)
      }
    }

    void registerSw()

    return () => {
      active = false
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange)
    }
  }, [])

  const handleInstall = async () => {
    if (!deferredPrompt) return
    try {
      await deferredPrompt.prompt()
      await deferredPrompt.userChoice
    } catch (err) {
      console.warn('PWA install prompt failed:', err)
    } finally {
      setDeferredPrompt(null)
    }
  }

  const handleDismiss = () => {
    setDismissed(true)
    try {
      sessionStorage.setItem(DISMISS_KEY, '1')
    } catch {
      // sessionStorage may be unavailable in restricted contexts
    }
  }

  const handleApplyUpdate = () => {
    if (!waitingWorker) return
    waitingWorker.postMessage({ type: 'SKIP_WAITING' })
  }

  const showInstallBanner = Boolean(deferredPrompt && !dismissed && !isStandaloneMode())

  if (!isOffline && !waitingWorker && !showInstallBanner) return null

  return (
    <div className="no-print fixed bottom-[max(12px,env(safe-area-inset-bottom))] left-3 right-3 sm:left-auto sm:right-4 z-[90] flex flex-col gap-2 items-stretch sm:items-end pointer-events-none">
      {isOffline && (
        <div className="pointer-events-auto inline-flex items-center justify-center gap-2 rounded-xl border border-amber-500/40 bg-[#1e1b0a]/95 px-3.5 py-2 text-xs font-semibold text-amber-200 shadow-xl backdrop-blur-md">
          <WifiOff className="h-4 w-4 shrink-0 text-amber-400" />
          <span>Offline mode — reconnect to sync live data</span>
        </div>
      )}

      {waitingWorker && (
        <div className="pointer-events-auto flex items-center justify-between gap-3 rounded-xl border border-[#38d4c5]/40 bg-[#061e1c]/95 px-3.5 py-2.5 text-xs text-white shadow-2xl backdrop-blur-md">
          <span className="font-medium">A new version is ready.</span>
          <button
            type="button"
            onClick={handleApplyUpdate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#10b981] px-3 py-1.5 font-bold text-white hover:bg-[#059669] transition cursor-pointer shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Update
          </button>
        </div>
      )}

      {showInstallBanner && (
        <div className="pointer-events-auto flex items-center justify-between gap-3 rounded-xl border border-[#164e48] bg-[#061e1c]/95 px-3.5 py-2.5 text-xs text-[#e2f1ef] shadow-2xl backdrop-blur-md">
          <div className="min-w-0">
            <div className="font-bold text-white truncate">Install Baby Bloom</div>
            <div className="text-[11px] text-[#8fa89e] truncate">Quick full-screen access on your device</div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleInstall()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#10b981] px-3 py-1.5 font-bold text-white hover:bg-[#059669] transition cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Install
            </button>
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="Dismiss install prompt"
              className="rounded-lg p-1.5 text-[#8fa89e] hover:bg-[#0d332e] hover:text-white transition cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
