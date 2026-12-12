import { useQuery } from '@tanstack/react-query'

import { DownloadModal } from '@/components/modals/download-modal'
import { VideoPlayerModal } from '@/components/modals/video-player-modal'
import { ScrollArea } from '@/components/ui/scroll-area'
import { getCatalogTrackYoutubeCandidates } from '@/lib/api'
import { trackToPrefill } from '@/lib/media'
import { queryKeys } from '@/lib/query-keys'
import { cn, extractApiError } from '@/lib/utils'
import type { MediaTrack } from '@/types'

import { useDownloadDialog, usePlayerInsetClass, useVideoPlayer } from '../use-media-dialogs'
import { VideoCard } from '../video-card'
import { DrillDownHeader, QueryStatus } from './drill-down-header'

/** How many ranked YouTube candidates to offer for a catalog track. */
const MATCH_LIMIT = 10

/**
 * Ranked YouTube audio matches for one catalog track. Downloads keep the catalog's
 * tags (title, album, track #, artwork) regardless of which video is chosen.
 */
export function TrackMatchesView({ track, onBack }: { track: MediaTrack; onBack: () => void }) {
  const insetClass = usePlayerInsetClass()
  const { openDownload, dialogProps } = useDownloadDialog()
  const { play, playerProps } = useVideoPlayer()
  const { data, isLoading, error } = useQuery({
    queryKey: queryKeys.trackMatches(track.id),
    queryFn: () => getCatalogTrackYoutubeCandidates(track.id, MATCH_LIMIT),
  })
  const prefill = trackToPrefill(track)

  return (
    <div className="flex h-full flex-col px-3 sm:px-5">
      <DrillDownHeader title={track.name} subtitle={prefill.artist} onBack={onBack} />

      <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        Select a YouTube audio match to download
      </h3>

      {isLoading || error ? (
        <QueryStatus
          isLoading={isLoading}
          error={error ? extractApiError(error, 'Failed to search YouTube candidates') : null}
        />
      ) : (
        <ScrollArea className="min-h-0 flex-1">
          <div className={cn('space-y-3 pr-2 sm:pr-3', insetClass)}>
            {data?.map((video) => (
              <VideoCard
                key={video.id}
                video={video}
                onPlay={() => play(video)}
                onDownload={() => openDownload(video.url, prefill)}
                showConfidence
              />
            ))}
          </div>
        </ScrollArea>
      )}

      <DownloadModal {...dialogProps} />
      <VideoPlayerModal {...playerProps} />
    </div>
  )
}
