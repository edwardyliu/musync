import { useEffect } from 'react'
import { toast } from 'sonner'

import {
  activateUpdate,
  isStandalone,
  registerServiceWorker,
  requestPersistentStorage,
  unregisterServiceWorkers,
} from '@/lib/pwa'

/**
 * Headless component that wires the service worker into the app:
 * - production: registers `/sw.js` and offers a "Reload" toast when a new deploy is ready
 * - development: unregisters any worker so cached assets never mask live code changes
 * - installed app: asks for persistent storage to reduce iOS/Safari cache eviction
 */
export function PwaManager() {
  useEffect(() => {
    if (!import.meta.env.PROD) {
      void unregisterServiceWorkers()
      return
    }

    registerServiceWorker({
      onUpdateReady: (waiting) => {
        toast('A new version of MuSync is available', {
          id: 'sw-update',
          duration: Infinity,
          action: { label: 'Reload', onClick: () => activateUpdate(waiting) },
        })
      },
    }).catch(() => {
      // Registration fails on plain-HTTP LAN access (no secure context) or private
      // browsing; the app works fine without offline support.
    })

    if (isStandalone()) {
      void requestPersistentStorage()
    }
  }, [])

  return null
}
