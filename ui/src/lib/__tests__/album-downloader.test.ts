import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as apiModule from '@/lib/api'
import { downloadAlbumTracks } from '@/lib/album-downloader'
import type { MediaTrack } from '@/types'

const SAMPLE_TRACKS: MediaTrack[] = [
  {
    type: 'track',
    id: '101',
    name: 'One More Time',
    track_number: 1,
    artists: [{ type: 'artist', id: '1', name: 'Daft Punk' }],
  },
  {
    type: 'track',
    id: '102',
    name: 'Aerodynamic',
    track_number: 2,
    artists: [{ type: 'artist', id: '1', name: 'Daft Punk' }],
  },
  {
    type: 'track',
    id: '103',
    name: 'Digital Love',
    artists: [],
  },
]

describe('ui/src/lib/album-downloader', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('downloads all tracks with album metadata and triggers one Navidrome scan at the end', async () => {
    vi.spyOn(apiModule, 'getCatalogTrackYoutubeCandidates').mockImplementation(async (id) => [
      {
        id: `yt-${id}`,
        title: `Track ${id}`,
        artist: 'Daft Punk',
        duration_ms: 240_000,
        confidence: 0.95,
        url: `https://www.youtube.com/watch?v=yt-${id}`,
      },
    ])
    const dlSpy = vi.spyOn(apiModule, 'initiateDownload').mockResolvedValue({
      success: true,
      relative_path: 'alice/Daft Punk/Discovery/01 - One More Time.mp3',
      scan_triggered: false,
    })
    const scanSpy = vi.spyOn(apiModule, 'scanLibrary').mockResolvedValue({ success: true })

    const started: string[] = []
    const succeeded: string[] = []

    const summary = await downloadAlbumTracks({
      tracks: SAMPLE_TRACKS,
      albumName: 'Discovery',
      albumArtist: 'Daft Punk',
      genre: 'Electronic',
      releaseDate: '2001-03-12',
      artworkUrl: 'https://is1-ssl.mzstatic.com/art/600x600bb.jpg',
      quality: '320',
      libraryScope: 'personal',
      force: false,
      autoScan: true,
      onTrackStart: (t) => started.push(t.id),
      onTrackSuccess: (t) => succeeded.push(t.id),
    })

    expect(summary).toEqual({ total: 3, succeeded: 3, failed: 0, scanTriggered: true })
    expect(started).toEqual(['101', '102', '103'])
    expect(succeeded).toEqual(['101', '102', '103'])
    expect(dlSpy).toHaveBeenCalledTimes(3)
    expect(dlSpy).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        auto_scan: false,
        metadata: expect.objectContaining({
          name: 'Digital Love',
          artists: ['Daft Punk'],
          album_artist: 'Daft Punk',
          album: 'Discovery',
          track_number: 3,
        }),
      }),
    )
    expect(scanSpy).toHaveBeenCalledTimes(1)
  })

  it('handles missing candidates, failed responses, thrown errors, and scan failures gracefully', async () => {
    vi.spyOn(apiModule, 'getCatalogTrackYoutubeCandidates')
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: 'yt-102',
          title: 'Aerodynamic',
          artist: 'Daft Punk',
          duration_ms: 200_000,
          confidence: 0.9,
          url: 'https://www.youtube.com/watch?v=yt-102',
        },
      ])
      .mockRejectedValueOnce(new Error('YouTube 429'))

    vi.spyOn(apiModule, 'initiateDownload').mockResolvedValueOnce({
      success: false,
      message: 'File already exists',
      scan_triggered: false,
    })

    const failures: Array<{ id: string; msg: string }> = []
    const summary = await downloadAlbumTracks({
      tracks: SAMPLE_TRACKS,
      albumName: 'Discovery',
      albumArtist: 'Daft Punk',
      quality: '192',
      libraryScope: 'shared',
      force: false,
      autoScan: true,
      onTrackFailure: (t, msg) => failures.push({ id: t.id, msg }),
    })

    expect(summary).toEqual({ total: 3, succeeded: 0, failed: 3, scanTriggered: false })
    expect(failures).toEqual([
      { id: '101', msg: 'No YouTube audio match found' },
      { id: '102', msg: 'File already exists' },
      { id: '103', msg: 'YouTube 429' },
    ])
  })
})
