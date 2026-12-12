import { useSyncExternalStore } from 'react'

const noopSubscribe = () => () => {}

/**
 * `false` during SSR and the hydration render, `true` afterwards.
 *
 * Gate anything that reads browser-only state (localStorage-persisted Zustand data,
 * next-themes' resolved theme, `navigator`) behind this to avoid hydration mismatches.
 */
export function useIsMounted(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  )
}
