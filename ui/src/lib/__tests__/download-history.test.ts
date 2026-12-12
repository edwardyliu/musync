import { describe, expect, it } from 'vitest'

import { isServerHistoryItem, mergeDownloadHistory, toHistoryItem } from '@/lib/download-history'
import type { ServerDownloadHistoryEntry } from '@/types'

const ENTRY: ServerDownloadHistoryEntry = {
  id: 7,
  username: 'alice',
  title: 'Song',
  artist: 'Band',
  category: 'music',
  library_scope: 'shared',
  quality: '192',
  source_url: 'https://youtube.com/watch?v=x',
  relative_path: 'shared/Band/Song.mp3',
  status: 'success',
  created_at: '2026-01-02T03:04:05Z',
}

describe('ui/src/lib/download-history', () => {
  it('maps server rows to sidebar items', () => {
    const item = toHistoryItem(ENTRY)
    expect(item).toMatchObject({
      id: 'srv-7',
      trackName: 'Song',
      libraryScope: 'shared',
      relativePath: 'shared/Band/Song.mp3',
    })
    expect(item.timestamp).toBe(Date.parse(ENTRY.created_at))
    expect(isServerHistoryItem(item)).toBe(true)
    expect(toHistoryItem({ ...ENTRY, created_at: 'garbage' }).timestamp).toBe(0)
  })

  it('puts local alerts first and caps the list', () => {
    const local = [{ id: 'dl-1', timestamp: 1, status: 'pending' as const, trackName: 'Local' }]
    const merged = mergeDownloadHistory(local, [ENTRY, { ...ENTRY, id: 8 }], 2)
    expect(merged.map((i) => i.id)).toEqual(['dl-1', 'srv-7'])
    expect(isServerHistoryItem(merged[0])).toBe(false)
  })
})
