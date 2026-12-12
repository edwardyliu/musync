import { useSyncExternalStore } from 'react'

function subscribe(onChange: () => void) {
  window.addEventListener('online', onChange)
  window.addEventListener('offline', onChange)
  return () => {
    window.removeEventListener('online', onChange)
    window.removeEventListener('offline', onChange)
  }
}

/**
 * Reactive `navigator.onLine`. Assumes online during SSR so the server markup never
 * renders an offline banner.
 *
 * `navigator.onLine === true` only means "has a network interface", not "can reach
 * the server" — still treat request failures via `isNetworkError` as the real signal.
 */
export function useOnlineStatus(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  )
}
