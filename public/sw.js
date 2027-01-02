/* Baby Bloom Business Suite — Service Worker
 * Caches only the app shell and static same-origin assets.
 * NEVER caches Supabase API, Auth, Realtime, Storage, or local Xprinter bridge calls.
 */

const CACHE_NAME = 'bb-pwa-v1'
const APP_SHELL_URLS = [
  '/',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
]

function shouldBypass(request, url) {
  if (request.method !== 'GET') return true
  if (url.origin !== self.location.origin) return true
  if (url.pathname.startsWith('/api/')) return true
  if (url.pathname === '/sw.js') return true
  if (
    url.pathname.startsWith('/rest/v1/') ||
    url.pathname.startsWith('/auth/v1/') ||
    url.pathname.startsWith('/realtime/v1/') ||
    url.pathname.startsWith('/storage/v1/')
  ) {
    return true
  }
  return false
}

function isStaticAsset(pathname) {
  return (
    pathname.startsWith('/assets/') ||
    pathname.startsWith('/icons/') ||
    /\.(?:js|mjs|css|png|jpg|jpeg|svg|webp|ico|woff2?|webmanifest)$/i.test(pathname)
  )
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.all(
          APP_SHELL_URLS.map((assetUrl) =>
            cache.add(assetUrl).catch(() => {
              // Ignore individual pre-cache failures so install succeeds cleanly
            })
          )
        )
      )
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  )
})

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting()
  }
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  let url
  try {
    url = new URL(request.url)
  } catch {
    return
  }

  if (shouldBypass(request, url)) return

  // HTML navigations: network-first so deployments update immediately, falling back to cached shell when offline
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone()
            void caches.open(CACHE_NAME).then((cache) => cache.put('/', copy))
          }
          return response
        })
        .catch(async () => {
          const cachedShell = await caches.match('/')
          if (cachedShell) return cachedShell
          return new Response(
            '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Baby Bloom — Offline</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#031413;color:#e2e8f0;font-family:system-ui,sans-serif;text-align:center;padding:24px}.card{max-width:360px;padding:28px;border:1px solid #164e48;border-radius:16px;background:#061e1c}h1{margin:0 0 8px;font-size:20px;color:#fff}p{margin:0 0 18px;font-size:13px;color:#8fa89e;line-height:1.5}button{border:0;border-radius:10px;padding:10px 18px;background:#10b981;color:#fff;font-weight:700;cursor:pointer}</style></head><body><div class="card"><h1>You are offline</h1><p>Baby Bloom Business Suite needs an internet connection to load live sales and stock data.</p><button onclick="location.reload()">Try Again</button></div></body></html>',
            { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          )
        })
    )
    return
  }

  // Same-origin static assets: stale-while-revalidate for fast repeat loads
  if (isStaticAsset(url.pathname)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request)
        const networkPromise = fetch(request)
          .then((response) => {
            if (response && response.ok && response.type === 'basic') {
              void cache.put(request, response.clone())
            }
            return response
          })
          .catch(() => undefined)

        if (cached) {
          event.waitUntil(networkPromise)
          return cached
        }

        const networkResponse = await networkPromise
        return networkResponse || new Response('Offline', { status: 503 })
      })
    )
  }
})
