import { useQuery } from '@tanstack/react-query'

import { DownloadModal } from '@/components/modals/download-modal'
import { useAudioPreview } from '@/components/player/audio-preview'
import { ScrollArea } from '@/components/ui/scroll-area'
import { getCatalogPodcastEpisodes } from '@/lib/api'
import { candidateToPreview, episodeToPrefill } from '@/lib/media'
import { queryKeys } from '@/lib/query-keys'
import { cn, extractApiError } from '@/lib/utils'

import { useDownloadDialog, usePlayerInsetClass } from '../use-media-dialogs'
import { VideoCard } from '../video-card'
import { DrillDownHeader, QueryStatus } from './drill-down-header'

interface PodcastEpisodesViewProps {
  podcastId: string
  name: string
  artworkUrl?: string | null
  onBack: () => void
}

/** Recent episodes of a catalog podcast: tap to stream inline, or download with show tags. */
export function PodcastEpisodesView({
  podcastId,
  name,
  artworkUrl,
  onBack,
}: PodcastEpisodesViewProps) {
  const insetClass = usePlayerInsetClass()
  const { togglePreview } = useAudioPreview()
  const { openDownload, dialogProps } = useDownloadDialog()
  const { data, isLoading, error } = useQuery({
    queryKey: queryKeys.podcastEpisodes(podcastId),
    queryFn: () => getCatalogPodcastEpisodes(podcastId),
  })
  const show = { name, artworkUrl }

  return (
    <div className="flex h-full flex-col px-3 sm:px-5">
      <DrillDownHeader
        title={name}
        subtitle="Tap any episode to listen inline or download"
        onBack={onBack}
      />

      {isLoading || error ? (
        <QueryStatus
          isLoading={isLoading}
          error={error ? extractApiError(error, 'Failed to load podcast episodes') : null}
        />
      ) : (
        <ScrollArea className="min-h-0 flex-1">
          <div className={cn('space-y-3 pr-2 sm:pr-3', insetClass)}>
            {data?.map((episode) => (
              <VideoCard
                key={episode.id}
                video={episode}
                onPlay={() =>
                  togglePreview(candidateToPreview(episode, { artist: name, artworkUrl }))
                }
                onDownload={() => openDownload(episode.url, episodeToPrefill(episode, show))}
              />
            ))}
          </div>
        </ScrollArea>
      )}

      <DownloadModal {...dialogProps} />
    </div>
  )
}
