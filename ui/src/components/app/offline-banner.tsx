import { WifiOff } from 'lucide-react'

import { useOnlineStatus } from '@/hooks/use-online-status'

/**
 * Slim status pill shown while the device reports no connectivity. Positioned below the
 * iOS status bar / Dynamic Island via the safe-area inset.
 */
export function OfflineBanner() {
  const online = useOnlineStatus()
  if (online) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top,0px)_+_0.5rem)] z-[60] flex justify-center px-4"
    >
      <div className="flex items-center gap-2 rounded-full border bg-popover/95 px-3 py-1.5 text-xs font-medium text-popover-foreground shadow-md backdrop-blur">
        <WifiOff className="h-3.5 w-3.5 text-muted-foreground" />
        You&apos;re offline — search and downloads need a connection
      </div>
    </div>
  )
}
