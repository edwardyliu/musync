import {
  getCatalogTrackYoutubeCandidates,
  initiateDownload,
  scanLibrary,
} from '@/lib/api'
import { extractApiError } from '@/lib/utils'
import type {
  DownloadQuality,
  LibraryScope,
  MediaTrack,
} from '@/types'

export interface AlbumDownloadOptions {
  tracks: MediaTrack[]
  albumName: string
  albumArtist: string
  genre?: string | null
  releaseDate?: string | null
  artworkUrl?: string | null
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

/**
 * Download an entire album sequentially: resolves top YouTube audio match per track,
 * applies consistent album ID3 tags & track numbers, and triggers a single Navidrome
 * library scan once the batch finishes.
 */
export async function downloadAlbumTracks(
  options: AlbumDownloadOptions,
): Promise<AlbumDownloadSummary> {
  const {
    tracks,
    albumName,
    albumArtist,
    genre,
    releaseDate,
    artworkUrl,
    quality,
    libraryScope,
    force,
    autoScan,
    onTrackStart,
    onTrackSuccess,
    onTrackFailure,
  } = options

  let succeeded = 0
  let failed = 0

  for (let i = 0; i < tracks.length; i++) {
    const track = tracks[i]
    onTrackStart?.(track, i)

    try {
      const candidates = await getCatalogTrackYoutubeCandidates(track.id, 5)
      const best = candidates[0]
      if (!best) {
        failed += 1
        onTrackFailure?.(track, 'No YouTube audio match found')
        continue
      }

      const trackArtists = track.artists?.map((a) => a.name).filter(Boolean) ?? []
      const response = await initiateDownload({
        source_url: best.url,
        metadata: {
          name: track.name,
          artists: trackArtists.length > 0 ? trackArtists : [albumArtist || 'Unknown Artist'],
          album_artist: albumArtist.trim() || trackArtists[0] || null,
          album: albumName.trim() || track.album?.name || null,
          track_number: track.track_number ?? i + 1,
          release_date: releaseDate?.trim() || track.release_date || track.album?.release_date || null,
          genre: genre?.trim() || track.genre || track.album?.genre || null,
          artwork_url:
            artworkUrl?.trim() || track.images?.[0]?.url || track.album?.images?.[0]?.url || null,
          category: 'music',
        },
        quality,
        force,
        library_scope: libraryScope,
        // Trigger a single Navidrome scan once the whole album completes
        auto_scan: false,
      })

      if (response.success) {
        succeeded += 1
        onTrackSuccess?.(track, response.relative_path)
      } else {
        failed += 1
        onTrackFailure?.(track, response.message || 'Download failed')
      }
    } catch (err) {
      failed += 1
      onTrackFailure?.(track, extractApiError(err, 'Download failed'))
    }
  }

  let scanTriggered = false
  if (autoScan && succeeded > 0) {
    try {
      const scanRes = await scanLibrary()
      scanTriggered = Boolean(scanRes.success)
    } catch {
      scanTriggered = false
    }
  }

  return {
    total: tracks.length,
    succeeded,
    failed,
    scanTriggered,
  }
}
