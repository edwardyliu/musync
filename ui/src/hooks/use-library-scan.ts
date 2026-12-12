import { useCallback, useState } from 'react'
import { toast } from 'sonner'

import { scanLibrary } from '@/lib/api'
import { extractApiError } from '@/lib/utils'

/** Trigger a Navidrome library scan with toast feedback and an in-flight flag. */
export function useLibraryScan() {
  const [scanning, setScanning] = useState(false)

  const scan = useCallback(async () => {
    setScanning(true)
    try {
      const res = await scanLibrary()
      if (res.success) {
        toast.success(res.message || 'Navidrome scan initiated')
      } else {
        toast.warning(res.message || 'Navidrome scan not configured')
      }
    } catch (err) {
      toast.error(extractApiError(err, 'Failed to initiate scan'))
    } finally {
      setScanning(false)
    }
  }, [])

  return { scanning, scan }
}
