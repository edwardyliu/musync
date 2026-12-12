import { useCallback, useState } from 'react'

import { useAudioPreview } from '@/components/player/audio-preview'
import type { DownloadPrefill } from '@/lib/media'
import type { DownloadCandidate } from '@/types'

/**
 * State for the single-track download dialog. Spread `dialogProps` onto
 * `<DownloadModal>`; call `openDownload(url, prefill)` from any result row.
 */
export function useDownloadDialog() {
  const [state, setState] = useState<{
    isOpen: boolean
    sourceUrl: string
    prefill?: DownloadPrefill
  }>({ isOpen: false, sourceUrl: '' })

  const openDownload = useCallback((sourceUrl: string, prefill?: DownloadPrefill) => {
    setState({ isOpen: true, sourceUrl, prefill })
  }, [])

  // Keep sourceUrl/prefill while closing so the dialog's exit animation shows stable content.
  const onClose = useCallback(() => setState((prev) => ({ ...prev, isOpen: false })), [])

  return { openDownload, dialogProps: { ...state, onClose } }
}

/** State for the YouTube embed / audio fallback player dialog. */
export function useVideoPlayer() {
  const [video, setVideo] = useState<DownloadCandidate | null>(null)
  const [open, setOpen] = useState(false)

  const play = useCallback((candidate: DownloadCandidate) => {
    setVideo(candidate)
    setOpen(true)
  }, [])

  return { play, playerProps: { video, open, onOpenChange: setOpen } }
}

/**
 * Bottom padding for scrollable result lists so the last row is never hidden behind
 * the fixed audio preview bar (whose own height already includes the home-indicator inset).
 */
export function usePlayerInsetClass(): string {
  const { current } = useAudioPreview()
  return current ? 'pb-28' : 'pb-6'
}
