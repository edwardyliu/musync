/**
 * Shared UI types. API response shapes mirror the Pydantic models in
 * `api/src/musync_api/models/` — keep field names in snake_case to match the wire format.
 */
export type UserRole = 'admin' | 'member'

export interface UserInfo {
  id: number
  username: string
  display_name: string
  role: UserRole
  folder_name: string
  totp_enabled: boolean
  is_active: boolean
  created_at: string
}

export interface AuthStatusResponse {
  authenticated: boolean
  user: UserInfo | null
}

export interface LoginResponse {
  status: 'authenticated' | 'totp_required' | 'totp_setup_required'
  challenge_token: string | null
  user: UserInfo | null
}

export interface TotpSetupResponse {
  otpauth_uri: string
  secret: string
  qr_svg_data_uri: string
  issuer: string
  account_name: string
}

export interface TotpConfirmResponse {
  user: UserInfo
  recovery_codes: string[]
}

export interface InviteClaimResponse {
  status: 'totp_setup_required'
  challenge_token: string
  username: string
}

export interface InviteInfo {
  id: number
  username: string
  display_name: string
  folder_name: string
  role: UserRole
  expires_at: string
  created_at: string
  token?: string | null
}

export interface MediaImage {
  url: string
  height?: number | null
  width?: number | null
}

export interface MediaArtist {
  type: 'artist'
  id: string
  name: string
  images?: MediaImage[]
  genres?: string[]
}

export interface MediaAlbum {
  type: 'album'
  album_type: 'album' | 'single' | 'compilation'
  id: string
  name: string
  images?: MediaImage[]
  artists?: MediaArtist[]
  release_date?: string | null
  total_tracks?: number | null
  genre?: string | null
}

export interface MediaTrack {
  type: 'track'
  id: string
  name: string
  images?: MediaImage[]
  artists?: MediaArtist[]
  album?: MediaAlbum | null
  track_number?: number | null
  duration_ms?: number | null
  release_date?: string | null
  genre?: string | null
  preview_url?: string | null
}

export interface MediaPodcast {
  type: 'podcast'
  id: string
  name: string
  author?: string | null
  images?: MediaImage[]
  genres?: string[]
  feed_url?: string | null
  episode_count?: number | null
}

export type CatalogItem = MediaTrack | MediaAlbum | MediaArtist | MediaPodcast

export type SearchSource = 'catalog' | 'youtube' | 'url'

/**
 * Search results tagged by source: the catalog returns typed media items, while
 * YouTube search and direct-URL inspection both return yt-dlp download candidates.
 */
export type SearchResultData =
  | { source: 'catalog'; items: CatalogItem[] }
  | { source: 'youtube' | 'url'; items: DownloadCandidate[] }
export type MediaCategory = 'music' | 'podcast'
export type LibraryScope = 'personal' | 'shared'
export type DownloadQuality = '128' | '160' | '192' | '256' | '320'

export interface DownloadCandidate {
  id: string
  title: string
  artist: string
  duration_ms: number
  confidence: number
  url: string
  view_count?: number | null
  upload_date?: string | null
  thumbnail?: string | null
  description?: string | null
  extractor?: string | null
  album?: string | null
  album_artist?: string | null
  release_date?: string | null
  track_number?: number | null
  genre?: string | null
}

export interface TrackMetadataInput {
  name: string
  artists: string[]
  album_artist?: string | null
  album?: string | null
  track_number?: number | null
  release_date?: string | null
  genre?: string | null
  artwork_url?: string | null
  category: MediaCategory
}

export interface DownloadRequestPayload {
  source_url: string
  metadata: TrackMetadataInput
  quality: DownloadQuality
  force: boolean
  library_scope: LibraryScope
  auto_scan: boolean
}

export interface DownloadResponse {
  success: boolean
  message?: string | null
  relative_path?: string | null
  scan_triggered: boolean
}

export interface ServerDownloadHistoryEntry {
  id: number
  username: string
  title: string
  artist: string
  album?: string | null
  category: MediaCategory
  library_scope: LibraryScope
  quality: string
  source_url: string
  relative_path?: string | null
  status: 'success' | 'failure'
  message?: string | null
  created_at: string
}

export interface SearchHistoryItem {
  query: string
  source: SearchSource
  limit: number
  timestamp: number
}

export interface DownloadHistoryItem {
  id: string
  timestamp: number
  status: 'pending' | 'success' | 'failure'
  trackName: string
  artist?: string
  category?: MediaCategory
  libraryScope?: LibraryScope
  relativePath?: string | null
  message?: string | null
}
