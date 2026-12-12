import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download } from 'lucide-react'

import { DownloadAlbumModal } from '@/components/modals/download-album-modal'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { getCatalogAlbumTracks, getCatalogArtistTracks } from '@/lib/api'
import { queryKeys } from '@/lib/query-keys'
import { cn, extractApiError } from '@/lib/utils'
import type { MediaTrack } from '@/types'

import { usePlayerInsetClass } from '../use-media-dialogs'
import { DrillDownHeader, QueryStatus } from './drill-down-header'
import { TrackRow } from './track-row'

interface ContainerTracksViewProps {
  type: 'album' | 'artist'
  id: string
  name: string
  onBack: () => void
  onSelectTrack: (track: MediaTrack) => void
}

/** Track listing for an album (with one-click album download) or an artist's top tracks. */
export function ContainerTracksView({
  type,
  id,
  name,
  onBack,
  onSelectTrack,
}: ContainerTracksViewProps) {
  const insetClass = usePlayerInsetClass()
  const [albumModalOpen, setAlbumModalOpen] = useState(false)
  const { data, isLoading, error } = useQuery({
    queryKey: queryKeys.catalogContainer(type, id),
    queryFn: () => (type === 'album' ? getCatalogAlbumTracks(id) : getCatalogArtistTracks(id)),
  })

  const tracks: MediaTrack[] = Array.isArray(data) ? data : []
  const canDownloadAlbum = type === 'album' && tracks.length > 0

  return (
    <div className="flex h-full flex-col px-3 sm:px-5">
      <DrillDownHeader
        title={name}
        onBack={onBack}
        action={
          canDownloadAlbum ? (
            <Button
              type="button"
              size="sm"
              className="h-9 shrink-0 rounded-lg"
              onClick={() => setAlbumModalOpen(true)}
            >
              <Download className="h-4 w-4" />
              <span className="hidden sm:inline">Download Album</span>
              <span className="sm:hidden">All ({tracks.length})</span>
            </Button>
          ) : null
        }
      />

      {isLoading || error ? (
        <QueryStatus
          isLoading={isLoading}
          error={error ? extractApiError(error, 'Failed to load tracks') : null}
        />
      ) : (
        <ScrollArea className="min-h-0 flex-1">
          <div className={cn('space-y-1 pr-2 sm:pr-3', insetClass)}>
            {tracks.map((track, index) => (
              <TrackRow
                key={track.id}
                track={track}
                leading="number"
                position={index}
                onSelect={onSelectTrack}
              />
            ))}
          </div>
        </ScrollArea>
      )}

      {type === 'album' && (
        <DownloadAlbumModal
          isOpen={albumModalOpen}
          onClose={() => setAlbumModalOpen(false)}
          albumName={name}
          tracks={tracks}
        />
      )}
    </div>
  )
}
