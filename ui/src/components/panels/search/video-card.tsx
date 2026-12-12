/**
 * Result card for a yt-dlp candidate (YouTube video, podcast episode, or inspected URL).
 * The whole card previews/plays; the Download button opens the tag editor.
 */
import { Button } from '@/components/ui/button'
import { Download, Play, User } from 'lucide-react'
import { formatDuration, onActivateKey } from '@/lib/utils'
import type { DownloadCandidate } from '@/types'

interface VideoCardProps {
  video: DownloadCandidate
  onPlay: () => void
  onDownload: () => void
  showConfidence?: boolean
}

const compactNumber = new Intl.NumberFormat('en-US', {
  notation: 'compact',
  maximumFractionDigits: 1,
})

function formatViewCount(count: number) {
  return compactNumber.format(count)
}

function formatUploadDate(date: string) {
  if (/^\d{8}$/.test(date)) {
    return date.replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3')
  }
  return date
}

export function VideoCard({ video, onPlay, onDownload, showConfidence = false }: VideoCardProps) {
  return (
    <div
      className="group flex cursor-pointer flex-col gap-3 rounded-xl border border-transparent bg-card/40 p-2.5 transition-all hover:border-border hover:bg-accent/50 active:bg-accent/70 sm:flex-row sm:gap-4"
      onClick={onPlay}
      role="button"
      tabIndex={0}
      onKeyDown={onActivateKey(onPlay)}
      aria-label={`Preview ${video.title}`}
    >
      <div className="relative aspect-video w-full shrink-0 overflow-hidden rounded-lg bg-secondary sm:w-[210px] lg:w-[260px]">
        {video.thumbnail ? (
          <img
            src={video.thumbnail}
            alt=""
            className="h-full w-full object-cover"
            loading="lazy"
            decoding="async"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-muted">
            <Play className="h-10 w-10 text-muted-foreground" />
          </div>
        )}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/0 transition-colors group-hover:bg-black/25">
          <div className="rounded-full bg-black/65 p-2 text-white opacity-0 transition-opacity group-hover:opacity-100">
            <Play className="h-4 w-4 fill-current" />
          </div>
        </div>
        {video.duration_ms > 0 && (
          <span className="absolute bottom-1.5 right-1.5 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[11px] text-white">
            {formatDuration(video.duration_ms)}
          </span>
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start justify-between gap-2">
          <h3
            className="line-clamp-2 text-sm font-semibold leading-snug sm:text-base"
            title={video.title}
          >
            {video.title}
          </h3>
          <Button
            size="sm"
            variant="secondary"
            className="h-9 shrink-0 rounded-lg px-3 transition-opacity lg:opacity-80 lg:group-hover:opacity-100"
            aria-label={`Download ${video.title}`}
            onClick={(e) => {
              e.stopPropagation()
              onDownload()
            }}
          >
            <Download className="h-4 w-4 sm:mr-1.5" />
            <span className="hidden sm:inline">Download</span>
          </Button>
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          {video.view_count != null && <span>{formatViewCount(video.view_count)} views</span>}
          {video.view_count != null && video.upload_date && <span>•</span>}
          {video.upload_date && <span>{formatUploadDate(video.upload_date)}</span>}
        </div>

        {video.artist && (
          <div className="mt-2 flex items-center gap-2">
            <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-secondary">
              <User className="h-3 w-3" />
            </div>
            <p className="truncate text-xs text-muted-foreground sm:text-sm">{video.artist}</p>
          </div>
        )}

        <div className="mt-auto pt-2">
          {showConfidence && video.confidence != null ? (
            <p className="text-xs text-muted-foreground">
              Match confidence: {(video.confidence * 100).toFixed(0)}%
            </p>
          ) : video.description ? (
            <p className="line-clamp-2 text-xs text-muted-foreground">{video.description}</p>
          ) : null}
        </div>
      </div>
    </div>
  )
}
