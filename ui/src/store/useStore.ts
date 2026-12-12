/**
 * Device-local UI state persisted to localStorage (search history + optimistic
 * download alerts). Server-owned data (auth, download history) lives in TanStack
 * Query, never here.
 *
 * Bump `STORAGE_KEY` when the persisted shape changes incompatibly.
 */
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { DownloadHistoryItem, SearchHistoryItem } from '@/types'

const STORAGE_KEY = 'musync-storage-v1'

/** Keep localStorage small: iOS gives each origin only a few MB and may evict it. */
export const MAX_LOCAL_ITEMS = 50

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
  /** Wipe all device-local data (called on sign-out for shared family devices). */
  resetLocalData: () => void
}

export const INTERRUPTED_DOWNLOAD_MESSAGE =
  'Interrupted: the app was closed before this download finished. Check the server history.'

/** Convert stale `pending` alerts restored from storage into failures with an explanation. */
export function markInterruptedDownloads(items: DownloadHistoryItem[]): DownloadHistoryItem[] {
  return items.map((item) =>
    item.status === 'pending'
      ? { ...item, status: 'failure', message: item.message ?? INTERRUPTED_DOWNLOAD_MESSAGE }
      : item,
  )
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
          return { searchHistory: [item, ...filtered].slice(0, MAX_LOCAL_ITEMS) }
        }),
      addPendingDownload: (item) =>
        set((state) => ({
          pendingDownloads: [item, ...state.pendingDownloads].slice(0, MAX_LOCAL_ITEMS),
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
      resetLocalData: () => set({ searchHistory: [], pendingDownloads: [] }),
    }),
    {
      name: STORAGE_KEY,
      storage: createJSONStorage(() => localStorage),
      // Persist data only; actions are recreated on load.
      partialize: (state) => ({
        searchHistory: state.searchHistory,
        pendingDownloads: state.pendingDownloads,
      }),
      // A download still "pending" from a previous app session can never resolve
      // (the request died with the page), so surface it as interrupted on reload.
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<AppState>
        return {
          ...current,
          searchHistory: saved.searchHistory ?? current.searchHistory,
          pendingDownloads: markInterruptedDownloads(
            saved.pendingDownloads ?? current.pendingDownloads,
          ),
        }
      },
    },
  ),
)
