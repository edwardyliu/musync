import axios from 'axios'
import type {
  AuthStatusResponse,
  CatalogItem,
  DownloadCandidate,
  DownloadRequestPayload,
  DownloadResponse,
  InviteClaimResponse,
  InviteInfo,
  LoginResponse,
  MediaTrack,
  ServerDownloadHistoryEntry,
  TotpConfirmResponse,
  TotpSetupResponse,
  UserInfo,
  UserRole,
} from '@/types'

const API_URL = import.meta.env.VITE_API_URL || '/api'

export const api = axios.create({
  baseURL: API_URL,
  withCredentials: true,
  timeout: 30_000,
  headers: {
    'Content-Type': 'application/json',
  },
})

// ---- Auth & 2FA ----

export async function getAuthStatus(): Promise<AuthStatusResponse> {
  const response = await api.get<AuthStatusResponse>('/auth/me')
  return response.data
}

export async function loginWithPassword(
  username: string,
  password: string,
): Promise<LoginResponse> {
  const response = await api.post<LoginResponse>('/auth/login', { username, password })
  return response.data
}

export async function beginTotpSetup(challengeToken: string): Promise<TotpSetupResponse> {
  const response = await api.post<TotpSetupResponse>('/auth/2fa/setup', {
    challenge_token: challengeToken,
  })
  return response.data
}

export async function confirmTotpSetup(
  challengeToken: string,
  code: string,
): Promise<TotpConfirmResponse> {
  const response = await api.post<TotpConfirmResponse>('/auth/2fa/confirm', {
    challenge_token: challengeToken,
    code,
  })
  return response.data
}

export async function verifyTotpLogin(
  challengeToken: string,
  code: string,
): Promise<AuthStatusResponse> {
  const response = await api.post<AuthStatusResponse>('/auth/2fa/verify', {
    challenge_token: challengeToken,
    code,
  })
  return response.data
}

export async function claimInvite(
  token: string,
  password: string,
  displayName?: string,
): Promise<InviteClaimResponse> {
  const response = await api.post<InviteClaimResponse>('/auth/invite/claim', {
    token,
    password,
    display_name: displayName || undefined,
  })
  return response.data
}

export async function logout(): Promise<void> {
  await api.post('/auth/logout')
}

export async function logoutAllDevices(): Promise<void> {
  await api.post('/auth/logout-all')
}

// ---- Admin (Family Management) ----

export async function adminListUsers(): Promise<UserInfo[]> {
  const response = await api.get<UserInfo[]>('/admin/users')
  return response.data
}

export async function adminListInvites(): Promise<InviteInfo[]> {
  const response = await api.get<InviteInfo[]>('/admin/invites')
  return response.data
}

export async function adminCreateInvite(payload: {
  username: string
  display_name?: string
  folder_name?: string
  role?: UserRole
}): Promise<InviteInfo> {
  const response = await api.post<InviteInfo>('/admin/invites', payload)
  return response.data
}

export async function adminResetUser2fa(username: string): Promise<void> {
  await api.post(`/admin/users/${encodeURIComponent(username)}/reset-2fa`)
}

export async function adminSetUserActive(username: string, active: boolean): Promise<UserInfo> {
  const response = await api.post<UserInfo>(
    `/admin/users/${encodeURIComponent(username)}/active`,
    null,
    { params: { active } },
  )
  return response.data
}

// ---- Search & Catalog ----

export async function searchCatalog(query: string, limit = 10): Promise<CatalogItem[]> {
  const response = await api.get<{ items: CatalogItem[] }>('/search/catalog', {
    params: { q: query, limit },
  })
  return response.data.items
}

export async function searchYoutube(query: string, limit = 10): Promise<DownloadCandidate[]> {
  const response = await api.get<{ candidates: DownloadCandidate[] }>('/search/youtube', {
    params: { q: query, limit },
  })
  return response.data.candidates
}

export async function inspectMediaUrl(url: string): Promise<DownloadCandidate> {
  const response = await api.get<DownloadCandidate>('/search/url', {
    params: { url },
    timeout: 45_000,
  })
  return response.data
}

export async function getCatalogAlbumTracks(albumId: string): Promise<MediaTrack[]> {
  const response = await api.get<MediaTrack[]>(
    `/catalog/album/${encodeURIComponent(albumId)}/tracks`,
  )
  return response.data
}

export async function getCatalogArtistTracks(artistId: string): Promise<MediaTrack[]> {
  const response = await api.get<MediaTrack[]>(
    `/catalog/artist/${encodeURIComponent(artistId)}/tracks`,
  )
  return response.data
}

export async function getCatalogPodcastEpisodes(podcastId: string): Promise<DownloadCandidate[]> {
  const response = await api.get<{ candidates: DownloadCandidate[] }>(
    `/catalog/podcast/${encodeURIComponent(podcastId)}/episodes`,
  )
  return response.data.candidates
}

export async function getCatalogTrackYoutubeCandidates(
  trackId: string,
  limit = 10,
): Promise<DownloadCandidate[]> {
  const response = await api.get<{ candidates: DownloadCandidate[] }>(
    `/catalog/track/${encodeURIComponent(trackId)}/youtube`,
    { params: { limit } },
  )
  return response.data.candidates
}

// ---- Download & Scan ----

export async function initiateDownload(payload: DownloadRequestPayload): Promise<DownloadResponse> {
  const response = await api.post<DownloadResponse>('/download', payload, {
    timeout: 300_000,
  })
  return response.data
}

export async function getDownloadHistory(limit = 50): Promise<ServerDownloadHistoryEntry[]> {
  const response = await api.get<ServerDownloadHistoryEntry[]>('/download/history', {
    params: { limit },
  })
  return response.data
}

export async function scanLibrary(): Promise<{ success: boolean; message?: string }> {
  const response = await api.post<{ success: boolean; message?: string }>('/scan')
  return response.data
}
