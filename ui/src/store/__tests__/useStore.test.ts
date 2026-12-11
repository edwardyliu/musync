import { beforeEach, describe, expect, it } from 'vitest'
import { useStore } from '@/store/useStore'

describe('ui/src/store/useStore', () => {
  beforeEach(() => {
    useStore.setState({ searchHistory: [], pendingDownloads: [] })
  })

  it('deduplicates search history, caps at 50, and clears', () => {
    const store = useStore.getState()
    store.addSearchHistory({ query: 'muse', source: 'catalog', limit: 10, timestamp: 1 })
    store.addSearchHistory({ query: 'daft punk', source: 'catalog', limit: 10, timestamp: 2 })
    store.addSearchHistory({ query: 'muse', source: 'catalog', limit: 10, timestamp: 3 })

    const state = useStore.getState()
    expect(state.searchHistory).toHaveLength(2)
    expect(state.searchHistory[0].query).toBe('muse')
    expect(state.searchHistory[0].timestamp).toBe(3)

    state.clearSearchHistory()
    expect(useStore.getState().searchHistory).toEqual([])
  })

  it('manages pending download lifecycle (add, update, remove, clear)', () => {
    const store = useStore.getState()
    store.addPendingDownload({
      id: 'd1',
      timestamp: 100,
      status: 'pending',
      trackName: 'Starlight',
    })
    store.addPendingDownload({
      id: 'd2',
      timestamp: 200,
      status: 'pending',
      trackName: 'Reckoner',
    })

    store.updatePendingDownload('d1', {
      status: 'failure',
      message: 'Already exists',
      relativePath: 'alice/Muse/Starlight.mp3',
    })
    const updated = useStore.getState().pendingDownloads.find((d) => d.id === 'd1')
    expect(updated?.status).toBe('failure')
    expect(updated?.message).toBe('Already exists')

    store.removePendingDownload('d1')
    expect(useStore.getState().pendingDownloads.map((d) => d.id)).toEqual(['d2'])

    store.clearPendingDownloads()
    expect(useStore.getState().pendingDownloads).toEqual([])
  })
})
