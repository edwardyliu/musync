import { DownloadModal } from '@/components/modals/download-modal'
import { VideoPlayerModal } from '@/components/modals/video-player-modal'
import { useAudioPreview } from '@/components/player/audio-preview'
import { ScrollArea } from '@/components/ui/scroll-area'
import { candidateToPrefill, candidateToPreview, isPodcastCandidate } from '@/lib/media'
import { cn } from '@/lib/utils'
import type { DownloadCandidate } from '@/types'

import { useDownloadDialog, usePlayerInsetClass, useVideoPlayer } from './use-media-dialogs'
import { VideoCard } from './video-card'

/**
 * YouTube search hits and inspected direct URLs. Podcast RSS episodes stream in the
 * inline audio bar; everything else opens the embedded video player.
 */
export function CandidateResults({ candidates }: { candidates: DownloadCandidate[] }) {
  const { togglePreview } = useAudioPreview()
  const { openDownload, dialogProps } = useDownloadDialog()
  const { play, playerProps } = useVideoPlayer()
  const insetClass = usePlayerInsetClass()

  if (candidates.length === 0) {
    return <div className="p-8 text-center text-sm text-muted-foreground">No results found.</div>
  }

  return (
    <ScrollArea className="h-full">
      <div className={cn('space-y-3 px-3 sm:px-5', insetClass)}>
        {candidates.map((candidate) => (
          <VideoCard
            key={candidate.id}
            video={candidate}
            onPlay={() =>
              isPodcastCandidate(candidate)
                ? togglePreview(candidateToPreview(candidate))
                : play(candidate)
            }
            onDownload={() => openDownload(candidate.url, candidateToPrefill(candidate))}
          />
        ))}
      </div>

      <DownloadModal {...dialogProps} />
      <VideoPlayerModal {...playerProps} />
    </ScrollArea>
  )
}
