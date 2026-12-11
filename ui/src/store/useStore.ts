import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { DownloadHistoryItem, SearchHistoryItem } from '@/types'

interface AppState {
  searchHistory: SearchHistoryItem[]
  pendingDownloads: DownloadHistoryItem[]
  addSearchHistory: (item: SearchHistoryItem) => void
  addPendingDownload: (item: DownloadHistoryItem) => void
  updatePendingDownload: (
    id: string,
    patch: Partial<Pick<DownloadHistoryItem, 'status' | 'message' | 'relativePath'>>,
  ) => void
  removePendingDownload: (id: string) => void
  clearSearchHistory: () => void
  clearPendingDownloads: () => void
}

export const useStore = create<AppState>()(
  persist(
    (set) => ({
      searchHistory: [],
      pendingDownloads: [],
      addSearchHistory: (item) =>
        set((state) => {
          const filtered = state.searchHistory.filter(
            (i) => !(i.query === item.query && i.source === item.source && i.limit === item.limit),
          )
          return { searchHistory: [item, ...filtered].slice(0, 50) }
        }),
      addPendingDownload: (item) =>
        set((state) => ({
          pendingDownloads: [item, ...state.pendingDownloads].slice(0, 50),
        })),
      updatePendingDownload: (id, patch) =>
        set((state) => ({
          pendingDownloads: state.pendingDownloads.map((item) =>
            item.id === id ? { ...item, ...patch } : item,
          ),
        })),
      removePendingDownload: (id) =>
        set((state) => ({
          pendingDownloads: state.pendingDownloads.filter((item) => item.id !== id),
        })),
      clearSearchHistory: () => set({ searchHistory: [] }),
      clearPendingDownloads: () => set({ pendingDownloads: [] }),
    }),
    {
      name: 'musync-storage-v1',
    },
  ),
)
