import { beforeEach, describe, expect, it } from 'vitest'
import {
  INTERRUPTED_DOWNLOAD_MESSAGE,
  markInterruptedDownloads,
  MAX_LOCAL_ITEMS,
  useStore,
} from '@/store/useStore'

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

  it('caps local lists and wipes everything on resetLocalData', () => {
    const store = useStore.getState()
    for (let i = 0; i < MAX_LOCAL_ITEMS + 5; i++) {
      store.addSearchHistory({ query: `q${i}`, source: 'catalog', limit: 10, timestamp: i })
      store.addPendingDownload({ id: `d${i}`, timestamp: i, status: 'pending', trackName: 't' })
    }
    expect(useStore.getState().searchHistory).toHaveLength(MAX_LOCAL_ITEMS)
    expect(useStore.getState().pendingDownloads).toHaveLength(MAX_LOCAL_ITEMS)

    useStore.getState().resetLocalData()
    expect(useStore.getState().searchHistory).toEqual([])
    expect(useStore.getState().pendingDownloads).toEqual([])
  })

  it('marks downloads left pending by a previous session as interrupted', () => {
    expect(
      markInterruptedDownloads([
        { id: 'a', timestamp: 1, status: 'pending', trackName: 'A' },
        { id: 'b', timestamp: 2, status: 'failure', trackName: 'B', message: 'boom' },
        { id: 'c', timestamp: 3, status: 'pending', trackName: 'C', message: 'kept' },
      ]),
    ).toEqual([
      {
        id: 'a',
        timestamp: 1,
        status: 'failure',
        trackName: 'A',
        message: INTERRUPTED_DOWNLOAD_MESSAGE,
      },
      { id: 'b', timestamp: 2, status: 'failure', trackName: 'B', message: 'boom' },
      { id: 'c', timestamp: 3, status: 'failure', trackName: 'C', message: 'kept' },
    ])
  })

  it('rehydrates persisted state through markInterruptedDownloads', async () => {
    localStorage.setItem(
      'musync-storage-v1',
      JSON.stringify({
        state: {
          searchHistory: [{ query: 'x', source: 'catalog', limit: 10, timestamp: 1 }],
          pendingDownloads: [{ id: 'p', timestamp: 1, status: 'pending', trackName: 'P' }],
        },
        version: 0,
      }),
    )
    await useStore.persist.rehydrate()
    expect(useStore.getState().searchHistory).toHaveLength(1)
    expect(useStore.getState().pendingDownloads[0].status).toBe('failure')
    localStorage.clear()
  })
})
