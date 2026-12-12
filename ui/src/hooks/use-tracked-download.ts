import { useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { initiateDownload } from '@/lib/api'
import { queryKeys } from '@/lib/query-keys'
import { createLocalId, extractApiError } from '@/lib/utils'
import { useStore } from '@/store/useStore'
import type { DownloadRequestPayload } from '@/types'

/**
 * Fire-and-track a single download: shows an optimistic "pending" entry in the sidebar,
 * resolves it to success/failure with a toast, and refreshes server download history.
 *
 * The dialog closes immediately; the request (up to 5 minutes for long podcasts) keeps
 * running. If the app is closed first, the persisted store marks it as interrupted.
 */
export function useTrackedDownload() {
  const queryClient = useQueryClient()
  const addPendingDownload = useStore((s) => s.addPendingDownload)
  const updatePendingDownload = useStore((s) => s.updatePendingDownload)
  const removePendingDownload = useStore((s) => s.removePendingDownload)

  return useCallback(
    (payload: DownloadRequestPayload, destinationLabel: string) => {
      const { metadata } = payload
      const downloadId = createLocalId('dl')
      addPendingDownload({
        id: downloadId,
        timestamp: Date.now(),
        status: 'pending',
        trackName: metadata.name,
        artist: metadata.artists.join(', '),
        category: metadata.category,
        libraryScope: payload.library_scope,
      })
      toast.info(`Downloading "${metadata.name}" to ${destinationLabel} library...`)

      initiateDownload(payload)
        .then((response) => {
          if (response.success) {
            removePendingDownload(downloadId)
            toast.success(`Saved: ${response.relative_path || metadata.name}`)
          } else {
            const message = response.message || 'Download failed'
            updatePendingDownload(downloadId, {
              status: 'failure',
              message,
              relativePath: response.relative_path,
            })
            toast.error(response.message || `Download failed: ${metadata.name}`)
          }
        })
        .catch((error) => {
          const message = extractApiError(error, 'Download failed')
          updatePendingDownload(downloadId, { status: 'failure', message })
          toast.error(`Download failed: ${message}`)
        })
        .finally(() => {
          void queryClient.invalidateQueries({ queryKey: queryKeys.downloadHistory })
        })
    },
    [queryClient, addPendingDownload, updatePendingDownload, removePendingDownload],
  )
}
