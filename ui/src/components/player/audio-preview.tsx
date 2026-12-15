import * as React from 'react'
import { Pause, Play, X } from 'lucide-react'

import { BrandLogo } from '@/components/app/brand-logo'
import { Button } from '@/components/ui/button'
import type { PreviewTrack } from '@/lib/media'
import { formatDuration } from '@/lib/utils'

export type { PreviewTrack }

interface AudioPreviewContextValue {
  current: PreviewTrack | null
  isPlaying: boolean
  /** Play `track`, or pause/resume it if it is already the current track. */
  togglePreview: (track: PreviewTrack) => void
  stopPreview: () => void
}

const AudioPreviewContext = React.createContext<AudioPreviewContextValue | null>(null)

export function useAudioPreview(): AudioPreviewContextValue {
  const ctx = React.useContext(AudioPreviewContext)
  if (!ctx) {
    throw new Error('useAudioPreview must be used inside AudioPreviewProvider')
  }
  return ctx
}

/** Fallback scrubber length (iTunes previews are 30s) until metadata reports a duration. */
const DEFAULT_PREVIEW_SECONDS = 30

/**
 * Owns the single shared `<audio>` element used for inline previews and renders the
 * fixed bottom player bar while something is loaded.
 *
 * One element for the whole app matters on iOS: Safari only lets an <audio> start
 * after a user gesture, and reusing an element that already played keeps subsequent
 * `play()` calls allowed.
 */
export function AudioPreviewProvider({ children }: { children: React.ReactNode }) {
  const audioRef = React.useRef<HTMLAudioElement | null>(null)
  const [current, setCurrent] = React.useState<PreviewTrack | null>(null)
  const [isPlaying, setIsPlaying] = React.useState(false)
  const [progress, setProgress] = React.useState(0)
  const [duration, setDuration] = React.useState(0)

  const stopPreview = React.useCallback(() => {
    const audio = audioRef.current
    if (audio) {
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    }
    setCurrent(null)
    setIsPlaying(false)
    setProgress(0)
    setDuration(0)
  }, [])

  const togglePreview = React.useCallback(
    (track: PreviewTrack) => {
      const audio = audioRef.current
      if (!audio) return

      if (current?.id === track.id) {
        if (audio.paused) {
          void audio.play().catch(() => setIsPlaying(false))
        } else {
          audio.pause()
        }
        return
      }

      setCurrent(track)
      setProgress(0)
      setDuration(0)
      audio.src = track.audioUrl
      void audio.play().catch(() => setIsPlaying(false))
    },
    [current?.id],
  )

  useMediaSession(current, audioRef, stopPreview)

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextTime = Number(e.target.value)
    if (audioRef.current && Number.isFinite(nextTime)) {
      audioRef.current.currentTime = nextTime
      setProgress(nextTime)
    }
  }

  const contextValue = React.useMemo(
    () => ({ current, isPlaying, togglePreview, stopPreview }),
    [current, isPlaying, togglePreview, stopPreview],
  )

  return (
    <AudioPreviewContext.Provider value={contextValue}>
      {children}

      <audio
        ref={audioRef}
        preload="none"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => setIsPlaying(false)}
        onError={() => setIsPlaying(false)}
        onTimeUpdate={(e) => setProgress(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
      >
        <track kind="captions" />
      </audio>

      {current && (
        <div
          className="safe-bottom safe-x fixed inset-x-0 bottom-0 z-40 border-t bg-card/95 backdrop-blur-md md:left-64 lg:left-72 xl:left-80"
          role="region"
          aria-label="Audio preview player"
        >
          <div className="mx-auto flex max-w-5xl items-center gap-3 px-3 py-2.5 sm:px-4">
            {current.artworkUrl ? (
              <img
                src={current.artworkUrl}
                alt=""
                className="h-10 w-10 shrink-0 rounded-md object-cover shadow-xs"
              />
            ) : (
              <BrandLogo className="h-10 w-10 shrink-0 rounded-md shadow-xs" />
            )}

            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm leading-tight font-medium">{current.title}</p>
                  <p className="truncate text-xs text-muted-foreground">{current.artist}</p>
                </div>
                <span className="hidden shrink-0 font-mono text-[11px] text-muted-foreground sm:inline">
                  {formatDuration(progress * 1000)} / {formatDuration(duration * 1000)}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={duration || DEFAULT_PREVIEW_SECONDS}
                step={0.25}
                value={progress}
                onChange={handleSeek}
                aria-label="Seek audio preview"
                className="mt-1 h-1 w-full cursor-pointer accent-primary"
              />
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <Button
                type="button"
                size="icon"
                variant="secondary"
                className="h-9 w-9 rounded-full"
                onClick={() => togglePreview(current)}
                aria-label={isPlaying ? 'Pause preview' : 'Play preview'}
              >
                {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-9 w-9"
                onClick={stopPreview}
                aria-label="Close preview player"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      )}
    </AudioPreviewContext.Provider>
  )
}

/**
 * Publish now-playing metadata + transport controls to the OS (iOS lock screen,
 * Control Center, macOS/Android media keys). No-op where the API is unavailable.
 */
function useMediaSession(
  current: PreviewTrack | null,
  audioRef: React.RefObject<HTMLAudioElement | null>,
  stop: () => void,
) {
  React.useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
    const session = navigator.mediaSession

    if (!current) {
      session.metadata = null
      return
    }

    session.metadata = new MediaMetadata({
      title: current.title,
      artist: current.artist,
      artwork: current.artworkUrl
        ? [{ src: current.artworkUrl, sizes: '600x600' }]
        : [{ src: '/icon-512.png', sizes: '512x512', type: 'image/png' }],
    })

    const handlers: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
      ['play', () => void audioRef.current?.play().catch(() => undefined)],
      ['pause', () => audioRef.current?.pause()],
      ['stop', stop],
    ]
    for (const [action, handler] of handlers) {
      try {
        session.setActionHandler(action, handler)
      } catch {
        // Older Safari throws for unsupported actions such as "stop".
      }
    }
    return () => {
      for (const [action] of handlers) {
        try {
          session.setActionHandler(action, null)
        } catch {
          // ignore
        }
      }
    }
  }, [current, audioRef, stop])
}
