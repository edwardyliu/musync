import { getCatalogTrackYoutubeCandidates, initiateDownload, scanLibrary } from '@/lib/api'
import { buildAlbumTrackMetadata, type AlbumTagOverrides } from '@/lib/metadata'
import { extractApiError } from '@/lib/utils'
import type { DownloadQuality, LibraryScope, MediaTrack } from '@/types'

export interface AlbumDownloadOptions extends AlbumTagOverrides {
  tracks: MediaTrack[]
  quality: DownloadQuality
  libraryScope: LibraryScope
  force: boolean
  autoScan: boolean
  onTrackStart?: (track: MediaTrack, index: number) => void
  onTrackSuccess?: (track: MediaTrack, relativePath?: string | null) => void
  onTrackFailure?: (track: MediaTrack, errorMessage: string) => void
}

export interface AlbumDownloadSummary {
  total: number
  succeeded: number
  failed: number
  scanTriggered: boolean
}

/** How many YouTube matches to rank per track; only the top hit is downloaded. */
const CANDIDATES_PER_TRACK = 5

/**
 * Download an entire album: resolve the top-ranked YouTube audio match per track,
 * apply consistent album ID3 tags & track numbers, and trigger a single Navidrome
 * scan once the batch finishes.
 *
 * Tracks run strictly sequentially on purpose — the API caps concurrent yt-dlp/ffmpeg
 * jobs per host and rate-limits downloads per IP, so parallel requests would only
 * queue server-side or trip the limiter.
 */
export async function downloadAlbumTracks(
  options: AlbumDownloadOptions,
): Promise<AlbumDownloadSummary> {
  const { tracks, quality, libraryScope, force, autoScan } = options
  let succeeded = 0
  let failed = 0

  for (const [index, track] of tracks.entries()) {
    options.onTrackStart?.(track, index)
    try {
      const [best] = await getCatalogTrackYoutubeCandidates(track.id, CANDIDATES_PER_TRACK)
      if (!best) {
        failed += 1
        options.onTrackFailure?.(track, 'No YouTube audio match found')
        continue
      }

      const response = await initiateDownload({
        source_url: best.url,
        metadata: buildAlbumTrackMetadata(track, index, options),
        quality,
        force,
        library_scope: libraryScope,
        // Scan once after the whole album instead of once per track.
        auto_scan: false,
      })

      if (response.success) {
        succeeded += 1
        options.onTrackSuccess?.(track, response.relative_path)
      } else {
        failed += 1
        options.onTrackFailure?.(track, response.message || 'Download failed')
      }
    } catch (err) {
      failed += 1
      options.onTrackFailure?.(track, extractApiError(err, 'Download failed'))
    }
  }

  let scanTriggered = false
  if (autoScan && succeeded > 0) {
    try {
      scanTriggered = Boolean((await scanLibrary()).success)
    } catch {
      scanTriggered = false
    }
  }

  return { total: tracks.length, succeeded, failed, scanTriggered }
}
