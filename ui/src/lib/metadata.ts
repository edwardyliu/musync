/**
 * Builders that turn loosely-typed download-form strings into the strict
 * `TrackMetadataInput` contract the API embeds as ID3 tags.
 *
 * Navidrome groups albums by Album Artist (TPE2) and orders them by track number,
 * so every builder applies the same fallbacks: album artist → first track artist,
 * blank strings → null, out-of-range track numbers → null.
 */
import type { DownloadQuality, MediaCategory, MediaTrack, TrackMetadataInput } from '@/types'
import { getTrackArtworkUrl, UNKNOWN_ARTIST } from '@/lib/media'

export const QUALITY_OPTIONS: readonly DownloadQuality[] = ['128', '160', '192', '256', '320']

/** Podcasts are speech, so a lower bitrate keeps files small without audible loss. */
export function defaultQualityFor(category: MediaCategory): DownloadQuality {
  return category === 'podcast' ? '128' : '192'
}

/** Split a comma-separated artist field into trimmed, non-empty names. */
export function splitArtists(raw: string): string[] {
  return raw
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean)
}

/** Parse a user-entered track number; anything outside 1–9999 is treated as "no number". */
export function parseTrackNumber(raw: string): number | null {
  const parsed = Number.parseInt(raw.trim(), 10)
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 9999 ? parsed : null
}

const blankToNull = (value?: string | null): string | null => value?.trim() || null

/** Raw string state of the single-track download form. */
export interface TrackMetadataForm {
  title: string
  artist: string
  albumArtist: string
  album: string
  genre: string
  releaseDate: string
  trackNumber: string
  artworkUrl: string
  category: MediaCategory
}

export function buildTrackMetadata(form: TrackMetadataForm): TrackMetadataInput {
  const artists = splitArtists(form.artist)
  return {
    name: form.title.trim(),
    artists: artists.length > 0 ? artists : [UNKNOWN_ARTIST],
    album_artist: blankToNull(form.albumArtist) || artists[0] || null,
    album: blankToNull(form.album),
    track_number: parseTrackNumber(form.trackNumber),
    release_date: blankToNull(form.releaseDate),
    genre: blankToNull(form.genre) || (form.category === 'podcast' ? 'Podcast' : null),
    artwork_url: blankToNull(form.artworkUrl),
    category: form.category,
  }
}

/** Album-wide tag overrides shared by every track in a one-click album download. */
export interface AlbumTagOverrides {
  albumName: string
  albumArtist: string
  genre?: string | null
  releaseDate?: string | null
  artworkUrl?: string | null
}

/**
 * Tags for one track of an album download. Album-level overrides win so every file
 * lands in the same Navidrome album; per-track catalog data fills any gaps.
 */
export function buildAlbumTrackMetadata(
  track: MediaTrack,
  position: number,
  album: AlbumTagOverrides,
): TrackMetadataInput {
  const trackArtists = track.artists?.map((artist) => artist.name).filter(Boolean) ?? []
  const albumArtist = blankToNull(album.albumArtist)
  return {
    name: track.name,
    artists: trackArtists.length > 0 ? trackArtists : [albumArtist || UNKNOWN_ARTIST],
    album_artist: albumArtist || trackArtists[0] || null,
    album: blankToNull(album.albumName) || track.album?.name || null,
    track_number: track.track_number ?? position + 1,
    release_date:
      blankToNull(album.releaseDate) || track.release_date || track.album?.release_date || null,
    genre: blankToNull(album.genre) || track.genre || track.album?.genre || null,
    artwork_url: blankToNull(album.artworkUrl) || getTrackArtworkUrl(track),
    category: 'music',
  }
}

/** Default album-wide tags derived from the first track of an album listing. */
export function deriveAlbumDefaults(tracks: MediaTrack[]) {
  const first = tracks[0]
  return {
    albumArtist: first?.album?.artists?.[0]?.name || first?.artists?.[0]?.name || '',
    genre: first?.genre || first?.album?.genre || '',
    releaseDate: first?.release_date || first?.album?.release_date || '',
    artworkUrl: (first && getTrackArtworkUrl(first)) || '',
  }
}

/** Album artist default for the single-track form: explicit value, else first listed artist. */
export function deriveInitialAlbumArtist(prefill?: {
  albumArtist?: string | null
  artist?: string
}): string {
  const explicit = prefill?.albumArtist?.trim()
  if (explicit) return explicit
  return splitArtists(prefill?.artist ?? '')[0] ?? ''
}
