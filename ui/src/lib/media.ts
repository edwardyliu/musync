/**
 * Pure mapping helpers between API media shapes (catalog items, yt-dlp candidates)
 * and UI view models (audio previews, download-form prefills).
 *
 * Keep these free of React and side effects so they stay trivially unit-testable;
 * every component that needs "artist line", "best artwork" or "prefill for X" should
 * call into here instead of re-deriving the fallbacks inline.
 */
import type { DownloadCandidate, MediaArtist, MediaCategory, MediaTrack } from '@/types'

export const UNKNOWN_ARTIST = 'Unknown Artist'

/** yt-dlp extractor id the API uses for episodes resolved from a podcast RSS feed. */
export const PODCAST_EXTRACTOR = 'podcast_rss'

/** Audio the inline preview player can stream (30s iTunes previews or podcast episodes). */
export interface PreviewTrack {
  id: string
  title: string
  artist: string
  audioUrl: string
  artworkUrl?: string | null
}

/** Editable tag defaults used to seed the single-track download form. */
export interface DownloadPrefill {
  title: string
  artist: string
  albumArtist?: string | null
  album?: string | null
  trackNumber?: number | null
  releaseDate?: string | null
  genre?: string | null
  artworkUrl?: string | null
  category?: MediaCategory
}

/** "Artist A, Artist B" — empty string when the list is missing or empty. */
export function joinArtistNames(artists?: MediaArtist[] | null): string {
  return (
    artists
      ?.map((artist) => artist.name)
      .filter(Boolean)
      .join(', ') ?? ''
  )
}

/** Best available cover art for a track: its own image first, then its album's. */
export function getTrackArtworkUrl(track: MediaTrack): string | null {
  return track.images?.[0]?.url || track.album?.images?.[0]?.url || null
}

export function isPodcastCandidate(candidate: DownloadCandidate): boolean {
  return candidate.extractor === PODCAST_EXTRACTOR
}

export function trackToPreview(track: MediaTrack): PreviewTrack | null {
  if (!track.preview_url) return null
  return {
    id: track.id,
    title: track.name,
    artist: joinArtistNames(track.artists) || UNKNOWN_ARTIST,
    audioUrl: track.preview_url,
    artworkUrl: getTrackArtworkUrl(track),
  }
}

export function candidateToPreview(
  candidate: DownloadCandidate,
  fallback: { artist?: string; artworkUrl?: string | null } = {},
): PreviewTrack {
  return {
    id: candidate.id,
    title: candidate.title,
    artist: candidate.artist || fallback.artist || UNKNOWN_ARTIST,
    audioUrl: candidate.url,
    artworkUrl: candidate.thumbnail || fallback.artworkUrl || null,
  }
}

/** Prefill for a catalog track whose audio will come from a chosen YouTube match. */
export function trackToPrefill(track: MediaTrack): DownloadPrefill {
  return {
    title: track.name,
    artist: joinArtistNames(track.artists) || UNKNOWN_ARTIST,
    albumArtist: track.album?.artists?.[0]?.name || track.artists?.[0]?.name || UNKNOWN_ARTIST,
    album: track.album?.name,
    trackNumber: track.track_number,
    releaseDate: track.release_date || track.album?.release_date,
    genre: track.genre || track.album?.genre,
    artworkUrl: getTrackArtworkUrl(track),
    category: 'music',
  }
}

/** Prefill for a YouTube search hit or an inspected direct URL. */
export function candidateToPrefill(candidate: DownloadCandidate): DownloadPrefill {
  const isPodcast = isPodcastCandidate(candidate)
  return {
    title: candidate.title,
    artist: candidate.artist || UNKNOWN_ARTIST,
    albumArtist: candidate.album_artist || candidate.artist || null,
    album: candidate.album || null,
    trackNumber: candidate.track_number ?? null,
    releaseDate: candidate.release_date || candidate.upload_date || null,
    genre: candidate.genre || (isPodcast ? 'Podcast' : null),
    artworkUrl: candidate.thumbnail,
    category: isPodcast ? 'podcast' : 'music',
  }
}

/** Prefill for an episode listed under a catalog podcast show. */
export function episodeToPrefill(
  episode: DownloadCandidate,
  show: { name: string; artworkUrl?: string | null },
): DownloadPrefill {
  return {
    title: episode.title,
    artist: episode.artist || show.name,
    albumArtist: episode.artist || show.name,
    album: show.name,
    releaseDate: episode.release_date || episode.upload_date,
    artworkUrl: episode.thumbnail || show.artworkUrl,
    category: 'podcast',
    genre: 'Podcast',
  }
}
