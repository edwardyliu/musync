/**
 * Merge server download history with device-local optimistic alerts for the sidebar.
 * Server rows get a `srv-` id prefix so they never collide with local ids and so the
 * UI can tell which entries "Clear Local Alerts" is allowed to remove.
 */
import type { DownloadHistoryItem, ServerDownloadHistoryEntry } from '@/types'

const SERVER_ID_PREFIX = 'srv-'
export const SIDEBAR_HISTORY_LIMIT = 50

export function isServerHistoryItem(item: DownloadHistoryItem): boolean {
  return item.id.startsWith(SERVER_ID_PREFIX)
}

export function toHistoryItem(entry: ServerDownloadHistoryEntry): DownloadHistoryItem {
  return {
    id: `${SERVER_ID_PREFIX}${entry.id}`,
    timestamp: Date.parse(entry.created_at) || 0,
    status: entry.status,
    trackName: entry.title,
    artist: entry.artist,
    category: entry.category,
    libraryScope: entry.library_scope,
    relativePath: entry.relative_path,
    message: entry.message,
  }
}

/** Local (in-flight / failed) alerts first, then server history, capped for the sidebar. */
export function mergeDownloadHistory(
  local: DownloadHistoryItem[],
  server: ServerDownloadHistoryEntry[],
  limit = SIDEBAR_HISTORY_LIMIT,
): DownloadHistoryItem[] {
  return [...local, ...server.map(toHistoryItem)].slice(0, limit)
}
