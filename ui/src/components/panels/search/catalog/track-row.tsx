import { Download, Music, Pause, Play } from 'lucide-react'

import { useAudioPreview } from '@/components/player/audio-preview'
import { Button } from '@/components/ui/button'
import { joinArtistNames, trackToPreview } from '@/lib/media'
import { cn, formatDuration, onActivateKey } from '@/lib/utils'
import type { MediaTrack } from '@/types'

interface TrackRowProps {
  track: MediaTrack
  /** Opens the YouTube-match view for this track (row tap or download button). */
  onSelect: (track: MediaTrack) => void
  /** `artwork` for search results, `number` (track #) inside an album/artist listing. */
  leading: 'artwork' | 'number'
  position?: number
}

/** One catalog track: artwork/number, title + artists, 30s preview toggle, download. */
export function TrackRow({ track, onSelect, leading, position = 0 }: TrackRowProps) {
  const { current, isPlaying, togglePreview } = useAudioPreview()
  const preview = trackToPreview(track)
  const isThisPlaying = current?.id === track.id && isPlaying
  const artistLine = joinArtistNames(track.artists)
  const subtitle =
    leading === 'artwork' && track.album?.name ? `${artistLine} • ${track.album.name}` : artistLine

  return (
    <div
      className={cn(
        'group flex cursor-pointer items-center rounded-lg p-2 transition-colors hover:bg-accent active:bg-accent/80',
        leading === 'artwork' ? 'min-h-[56px] gap-2.5' : 'min-h-[52px] gap-2',
      )}
      onClick={() => onSelect(track)}
      role="button"
      tabIndex={0}
      onKeyDown={onActivateKey(() => onSelect(track))}
      aria-label={`Open track ${track.name}`}
    >
      {leading === 'artwork' ? (
        track.images?.[0] ? (
          <img
            src={track.images[0].url}
            alt=""
            className="h-11 w-11 shrink-0 rounded-md object-cover shadow-xs"
            loading="lazy"
            decoding="async"
          />
        ) : (
          <Music className="h-11 w-11 shrink-0 rounded-md bg-secondary p-2.5" />
        )
      ) : (
        <span className="hidden w-7 text-center text-xs text-muted-foreground sm:block">
          {track.track_number ?? position + 1}
        </span>
      )}

      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium sm:text-base">{track.name}</p>
        <p className="truncate text-xs text-muted-foreground sm:text-sm">{subtitle}</p>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {track.duration_ms ? (
          <span className="hidden text-xs text-muted-foreground sm:inline">
            {formatDuration(track.duration_ms)}
          </span>
        ) : null}

        {preview && (
          <Button
            type="button"
            size="icon"
            variant={isThisPlaying ? 'default' : 'ghost'}
            className="h-9 w-9 rounded-full"
            title={isThisPlaying ? 'Pause preview' : 'Listen to 30s preview'}
            aria-label={isThisPlaying ? `Pause ${track.name}` : `Preview ${track.name}`}
            onClick={(e) => {
              e.stopPropagation()
              togglePreview(preview)
            }}
          >
            {isThisPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </Button>
        )}

        <Button
          type="button"
          size="icon"
          variant="secondary"
          className="h-9 w-9 rounded-full"
          title="Find YouTube download match"
          aria-label={`Find download for ${track.name}`}
          onClick={(e) => {
            e.stopPropagation()
            onSelect(track)
          }}
        >
          <Download className="h-4 w-4" />
        </Button>
      </div>
    </div>
  )
}
