/**
 * MuSync service worker (source template).
 *
 * `scripts/postbuild.mjs` copies this file to `dist/client/sw.js`, replacing the build id
 * and precache placeholders, so every deploy produces a byte-different worker and the
 * browser installs it as an update.
 *
 * Caching rules (deliberately conservative — this is an authenticated app):
 * - `/api/*`            never intercepted: always network, never cached (private data,
 *                       session cookies, multi-minute downloads, audio range requests).
 * - Cross-origin        never intercepted (artwork CDNs, YouTube embeds, podcast audio).
 * - `/assets/*`         cache-first; Vite content-hashes these so they never go stale.
 * - Other static files  stale-while-revalidate (icons, manifest).
 * - Page navigations    network-first with a timeout; falls back to the last good copy of
 *                       that page, then to `/offline.html`. The cached HTML is only an app
 *                       shell — auth state still comes from the network (`/api/auth/me`).
 */

const BUILD_ID = '__MUSYNC_BUILD_ID__'
const PRECACHE_URLS = [/* __MUSYNC_PRECACHE__ */]

const CACHE_PREFIX = 'musync-'
const STATIC_CACHE = `${CACHE_PREFIX}static-${BUILD_ID}`
const PAGES_CACHE = `${CACHE_PREFIX}pages-${BUILD_ID}`
const OFFLINE_URL = '/offline.html'
const NAVIGATION_TIMEOUT_MS = 5000
const MAX_CACHED_PAGES = 10

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll([...new Set([...PRECACHE_URLS, OFFLINE_URL])])),
  )
  // No skipWaiting() here: an updated worker waits until the page asks (see SKIP_WAITING
  // below) so a deploy never swaps assets underneath a running session.
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([STATIC_CACHE, PAGES_CACHE])
      const names = await caches.keys()
      await Promise.all(
        names
          .filter((name) => name.startsWith(CACHE_PREFIX) && !keep.has(name))
          .map((name) => caches.delete(name)),
      )
      if (self.registration.navigationPreload) {
        await self.registration.navigationPreload.enable()
      }
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting()
  }
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return
  if (url.pathname === '/sw.js' || url.pathname === '/healthz') return

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(event))
    return
  }
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(cacheFirst(request))
    return
  }
  if (PRECACHE_URLS.includes(url.pathname)) {
    event.respondWith(staleWhileRevalidate(event, request))
  }
})

/** Only cache complete, same-origin, successful responses. */
function isCacheable(response) {
  return response && response.ok && response.type === 'basic' && response.status === 200
}

async function cacheFirst(request) {
  const cache = await caches.open(STATIC_CACHE)
  const cached = await cache.match(request)
  if (cached) return cached
  const response = await fetch(request)
  if (isCacheable(response)) await cache.put(request, response.clone())
  return response
}

async function staleWhileRevalidate(event, request) {
  const cache = await caches.open(STATIC_CACHE)
  const cached = await cache.match(request)
  const refresh = fetch(request)
    .then(async (response) => {
      if (isCacheable(response)) await cache.put(request, response.clone())
      return response
    })
    .catch(() => undefined)
  event.waitUntil(refresh)
  return cached || (await refresh) || Response.error()
}

/** Cache key for a page: path only, so `/?q=a` and `/?q=b` share one app-shell entry. */
function pageKey(request) {
  const url = new URL(request.url)
  return `${url.origin}${url.pathname}`
}

async function rememberPage(request, response) {
  const isHtml = (response.headers.get('content-type') || '').includes('text/html')
  if (!isCacheable(response) || !isHtml) return
  const cache = await caches.open(PAGES_CACHE)
  await cache.put(pageKey(request), response)
  const keys = await cache.keys()
  await Promise.all(
    keys.slice(0, Math.max(0, keys.length - MAX_CACHED_PAGES)).map((key) => cache.delete(key)),
  )
}

async function cachedPage(request) {
  const pages = await caches.open(PAGES_CACHE)
  return (await pages.match(pageKey(request))) || (await caches.match(OFFLINE_URL))
}

async function handleNavigation(event) {
  const { request } = event
  const network = (async () => {
    const preloaded = await event.preloadResponse
    const response = preloaded || (await fetch(request))
    event.waitUntil(rememberPage(request, response.clone()))
    return response
  })()
  // The race below may settle on the cached copy first; don't leave a late network
  // failure as an unhandled rejection.
  network.catch(() => undefined)

  // Slow network: after a timeout, serve the cached shell if there is one, but keep
  // waiting for the network when there is no fallback (first visit on a slow link).
  const timeout = new Promise((resolve) => {
    setTimeout(async () => resolve(await cachedPage(request)), NAVIGATION_TIMEOUT_MS)
  })

  try {
    const winner = await Promise.race([network, timeout])
    return winner || (await network)
  } catch {
    return (await cachedPage(request)) || Response.error()
  }
}

// Exposed for debugging in DevTools (`registration.active` → console: BUILD_ID).
self.MUSYNC_BUILD_ID = BUILD_ID
