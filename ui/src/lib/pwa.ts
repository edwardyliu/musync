/**
 * Service worker lifecycle + installed-app helpers (browser-only; every function is
 * safe to call during SSR or in browsers without the relevant API).
 *
 * The worker itself lives in `ui/sw/sw.js` and is emitted to `/sw.js` by
 * `scripts/postbuild.mjs`, which injects the build id and precache list.
 */

export const SW_URL = '/sw.js'

/** Throttle for "check for a new deploy" when the app returns to the foreground. */
const UPDATE_CHECK_INTERVAL_MS = 30 * 60_000

/** Message the page posts to a waiting worker to activate it immediately (see sw.js). */
export const SKIP_WAITING_MESSAGE = { type: 'SKIP_WAITING' } as const

function hasServiceWorker(): boolean {
  return typeof navigator !== 'undefined' && 'serviceWorker' in navigator
}

/**
 * True when running as an installed app (Android/desktop `display-mode: standalone`,
 * or iOS "Add to Home Screen", which exposes the non-standard `navigator.standalone`).
 */
export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
  return iosStandalone || window.matchMedia?.('(display-mode: standalone)').matches === true
}

interface RegisterOptions {
  /** Called once a new worker has installed and is waiting to take over. */
  onUpdateReady: (waiting: ServiceWorker) => void
}

/**
 * Register `/sw.js` and report when an updated worker is ready.
 *
 * `updateViaCache: 'none'` makes the browser bypass the HTTP cache when checking for a
 * new worker script, so deploys are picked up even if a proxy cached `sw.js`.
 */
export async function registerServiceWorker({
  onUpdateReady,
}: RegisterOptions): Promise<ServiceWorkerRegistration | undefined> {
  if (!hasServiceWorker() || !window.isSecureContext) return undefined

  const registration = await navigator.serviceWorker.register(SW_URL, {
    scope: '/',
    updateViaCache: 'none',
  })

  // A worker may already be waiting from a previous visit. Only prompt when a
  // controller exists — the very first install activates silently.
  if (registration.waiting && navigator.serviceWorker.controller) {
    onUpdateReady(registration.waiting)
  }

  registration.addEventListener('updatefound', () => {
    const installing = registration.installing
    installing?.addEventListener('statechange', () => {
      if (installing.state === 'installed' && navigator.serviceWorker.controller) {
        onUpdateReady(installing)
      }
    })
  })

  watchForUpdates(registration)
  return registration
}

/**
 * Installed iOS apps are suspended and resumed rather than reloaded, so the browser's
 * own navigation-time update check rarely runs. Re-check when the app becomes visible.
 */
function watchForUpdates(registration: ServiceWorkerRegistration): void {
  let lastCheck = Date.now()
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return
    if (Date.now() - lastCheck < UPDATE_CHECK_INTERVAL_MS) return
    lastCheck = Date.now()
    registration.update().catch(() => {
      // Offline or server unreachable — try again on the next resume.
    })
  })
}

/** Activate a waiting worker, then reload once it controls the page. */
export function activateUpdate(waiting: ServiceWorker): void {
  let reloading = false
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return
    reloading = true
    window.location.reload()
  })
  waiting.postMessage(SKIP_WAITING_MESSAGE)
}

/** Remove any registered worker (used in dev so stale caches never mask code changes). */
export async function unregisterServiceWorkers(): Promise<void> {
  if (!hasServiceWorker()) return
  const registrations = await navigator.serviceWorker.getRegistrations()
  await Promise.all(registrations.map((registration) => registration.unregister()))
}

/**
 * Ask the browser not to evict this origin's storage (Cache API + localStorage) under
 * pressure. Safari grants this to home-screen apps; in a regular tab it is usually a
 * silent no-op. Never throws.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false
    if (await navigator.storage.persisted()) return true
    return await navigator.storage.persist()
  } catch {
    return false
  }
}
