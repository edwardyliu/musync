import { describe, expect, it } from 'vitest'

import {
  buildAlbumTrackMetadata,
  buildTrackMetadata,
  defaultQualityFor,
  deriveAlbumDefaults,
  deriveInitialAlbumArtist,
  parseTrackNumber,
  splitArtists,
  type TrackMetadataForm,
} from '@/lib/metadata'
import type { MediaTrack } from '@/types'

const FORM: TrackMetadataForm = {
  title: '  Starlight ',
  artist: 'Muse, , Guest ',
  albumArtist: '',
  album: ' ',
  genre: '',
  releaseDate: ' 2006 ',
  trackNumber: '7',
  artworkUrl: '',
  category: 'music',
}

const TRACK: MediaTrack = {
  type: 'track',
  id: '1',
  name: 'Track',
  artists: [{ type: 'artist', id: 'a', name: 'Artist' }],
  release_date: '2010-01-01',
  genre: 'Rock',
  album: {
    type: 'album',
    album_type: 'album',
    id: 'al',
    name: 'Catalog Album',
    artists: [{ type: 'artist', id: 'aa', name: 'Album Artist' }],
    images: [{ url: 'https://art.jpg' }],
  },
}

describe('ui/src/lib/metadata', () => {
  it('parses artists and track numbers defensively', () => {
    expect(splitArtists(' A , ,B,')).toEqual(['A', 'B'])
    expect(parseTrackNumber(' 12 ')).toBe(12)
    expect(parseTrackNumber('0')).toBeNull()
    expect(parseTrackNumber('10000')).toBeNull()
    expect(parseTrackNumber('abc')).toBeNull()
    expect(defaultQualityFor('podcast')).toBe('128')
    expect(defaultQualityFor('music')).toBe('192')
  })

  it('builds track metadata with Navidrome-friendly fallbacks', () => {
    expect(buildTrackMetadata(FORM)).toEqual({
      name: 'Starlight',
      artists: ['Muse', 'Guest'],
      album_artist: 'Muse',
      album: null,
      track_number: 7,
      release_date: '2006',
      genre: null,
      artwork_url: null,
      category: 'music',
    })

    expect(
      buildTrackMetadata({ ...FORM, artist: ' ', category: 'podcast', albumArtist: 'Host' }),
    ).toMatchObject({ artists: ['Unknown Artist'], album_artist: 'Host', genre: 'Podcast' })
  })

  it('applies album overrides first, then per-track catalog data', () => {
    expect(
      buildAlbumTrackMetadata(TRACK, 4, { albumName: '', albumArtist: ' ', genre: null }),
    ).toEqual({
      name: 'Track',
      artists: ['Artist'],
      album_artist: 'Artist',
      album: 'Catalog Album',
      track_number: 5,
      release_date: '2010-01-01',
      genre: 'Rock',
      artwork_url: 'https://art.jpg',
      category: 'music',
    })

    expect(
      buildAlbumTrackMetadata({ ...TRACK, artists: [], track_number: 2 }, 0, {
        albumName: 'Override',
        albumArtist: 'Band',
        genre: 'Jazz',
        releaseDate: '1999',
        artworkUrl: 'https://override.jpg',
      }),
    ).toMatchObject({
      artists: ['Band'],
      album_artist: 'Band',
      album: 'Override',
      track_number: 2,
      release_date: '1999',
      genre: 'Jazz',
      artwork_url: 'https://override.jpg',
    })

    expect(
      buildAlbumTrackMetadata(
        { ...TRACK, artists: [], album: null, genre: null, release_date: null },
        0,
        {
          albumName: '',
          albumArtist: '',
        },
      ),
    ).toMatchObject({ artists: ['Unknown Artist'], album_artist: null, album: null, genre: null })
  })

  it('derives editable defaults', () => {
    expect(deriveAlbumDefaults([TRACK])).toEqual({
      albumArtist: 'Album Artist',
      genre: 'Rock',
      releaseDate: '2010-01-01',
      artworkUrl: 'https://art.jpg',
    })
    expect(deriveAlbumDefaults([])).toEqual({
      albumArtist: '',
      genre: '',
      releaseDate: '',
      artworkUrl: '',
    })
    expect(deriveInitialAlbumArtist({ albumArtist: ' Band ', artist: 'X' })).toBe('Band')
    expect(deriveInitialAlbumArtist({ artist: 'A, B' })).toBe('A')
    expect(deriveInitialAlbumArtist()).toBe('')
  })
})
