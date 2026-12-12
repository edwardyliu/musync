import { describe, expect, it } from 'vitest'

import {
  candidateToPrefill,
  candidateToPreview,
  episodeToPrefill,
  getTrackArtworkUrl,
  isPodcastCandidate,
  joinArtistNames,
  trackToPrefill,
  trackToPreview,
  UNKNOWN_ARTIST,
} from '@/lib/media'
import type { DownloadCandidate, MediaTrack } from '@/types'

const artist = (name: string) => ({ type: 'artist' as const, id: name, name })

const TRACK: MediaTrack = {
  type: 'track',
  id: 't1',
  name: 'Digital Love',
  artists: [artist('Daft Punk'), artist('Guest')],
  album: {
    type: 'album',
    album_type: 'album',
    id: 'a1',
    name: 'Discovery',
    artists: [artist('Daft Punk')],
    images: [{ url: 'https://is1-ssl.mzstatic.com/album.jpg' }],
    release_date: '2001-03-12',
    genre: 'Electronic',
  },
  track_number: 3,
  preview_url: 'https://audio-ssl.itunes.apple.com/preview.m4a',
}

const CANDIDATE: DownloadCandidate = {
  id: 'abcdefghijk',
  title: 'Live Set',
  artist: '',
  duration_ms: 1000,
  confidence: 0.5,
  url: 'https://www.youtube.com/watch?v=abcdefghijk',
  upload_date: '20240101',
  thumbnail: 'https://i.ytimg.com/vi/x/hq.jpg',
}

describe('ui/src/lib/media', () => {
  it('joins artist names and resolves artwork fallbacks', () => {
    expect(joinArtistNames(TRACK.artists)).toBe('Daft Punk, Guest')
    expect(joinArtistNames(undefined)).toBe('')
    expect(getTrackArtworkUrl(TRACK)).toBe('https://is1-ssl.mzstatic.com/album.jpg')
    expect(getTrackArtworkUrl({ ...TRACK, album: null })).toBeNull()
    expect(getTrackArtworkUrl({ ...TRACK, images: [{ url: 'https://own.jpg' }] })).toBe(
      'https://own.jpg',
    )
  })

  it('builds previews only for tracks with preview audio', () => {
    expect(trackToPreview(TRACK)).toEqual({
      id: 't1',
      title: 'Digital Love',
      artist: 'Daft Punk, Guest',
      audioUrl: TRACK.preview_url,
      artworkUrl: 'https://is1-ssl.mzstatic.com/album.jpg',
    })
    expect(trackToPreview({ ...TRACK, preview_url: null })).toBeNull()
    expect(trackToPreview({ ...TRACK, artists: [] })?.artist).toBe(UNKNOWN_ARTIST)

    expect(candidateToPreview(CANDIDATE, { artist: 'Show', artworkUrl: 'x' })).toMatchObject({
      artist: 'Show',
      artworkUrl: CANDIDATE.thumbnail,
    })
    expect(candidateToPreview({ ...CANDIDATE, thumbnail: null }).artworkUrl).toBeNull()
    expect(candidateToPreview(CANDIDATE).artist).toBe(UNKNOWN_ARTIST)
  })

  it('prefills catalog tracks with album-level tags', () => {
    expect(trackToPrefill(TRACK)).toEqual({
      title: 'Digital Love',
      artist: 'Daft Punk, Guest',
      albumArtist: 'Daft Punk',
      album: 'Discovery',
      trackNumber: 3,
      releaseDate: '2001-03-12',
      genre: 'Electronic',
      artworkUrl: 'https://is1-ssl.mzstatic.com/album.jpg',
      category: 'music',
    })
    expect(trackToPrefill({ ...TRACK, artists: [], album: null })).toMatchObject({
      artist: UNKNOWN_ARTIST,
      albumArtist: UNKNOWN_ARTIST,
    })
  })

  it('prefills YouTube candidates and podcast episodes', () => {
    expect(candidateToPrefill(CANDIDATE)).toMatchObject({
      artist: UNKNOWN_ARTIST,
      albumArtist: null,
      releaseDate: '20240101',
      genre: null,
      category: 'music',
    })

    const episode = { ...CANDIDATE, extractor: 'podcast_rss', artist: 'Host' }
    expect(isPodcastCandidate(episode)).toBe(true)
    expect(candidateToPrefill(episode)).toMatchObject({ genre: 'Podcast', category: 'podcast' })

    expect(
      episodeToPrefill(
        { ...episode, artist: '', thumbnail: null },
        { name: 'Show', artworkUrl: 'art' },
      ),
    ).toEqual({
      title: 'Live Set',
      artist: 'Show',
      albumArtist: 'Show',
      album: 'Show',
      releaseDate: '20240101',
      artworkUrl: 'art',
      category: 'podcast',
      genre: 'Podcast',
    })
  })
})
