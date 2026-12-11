import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as apiModule from '@/lib/api'

describe('ui/src/lib/api', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('calls all auth and 2FA endpoints with expected payloads', async () => {
    const getSpy = vi.spyOn(apiModule.api, 'get').mockResolvedValue({
      data: { authenticated: true, user: { id: 1, username: 'alice' } },
    })
    const postSpy = vi.spyOn(apiModule.api, 'post').mockResolvedValue({ data: { ok: true } })

    const status = await apiModule.getAuthStatus()
    expect(status.authenticated).toBe(true)
    expect(getSpy).toHaveBeenCalledWith('/auth/me')

    await apiModule.loginWithPassword('alice', 'pass123456')
    expect(postSpy).toHaveBeenCalledWith('/auth/login', {
      username: 'alice',
      password: 'pass123456',
    })

    await apiModule.beginTotpSetup('chal-1')
    expect(postSpy).toHaveBeenCalledWith('/auth/2fa/setup', { challenge_token: 'chal-1' })

    await apiModule.confirmTotpSetup('chal-1', '123456')
    expect(postSpy).toHaveBeenCalledWith('/auth/2fa/confirm', {
      challenge_token: 'chal-1',
      code: '123456',
    })

    await apiModule.verifyTotpLogin('chal-2', '654321')
    expect(postSpy).toHaveBeenCalledWith('/auth/2fa/verify', {
      challenge_token: 'chal-2',
      code: '654321',
    })

    await apiModule.claimInvite('inv-tok', 'StrongPass123!', 'Alice')
    expect(postSpy).toHaveBeenCalledWith('/auth/invite/claim', {
      token: 'inv-tok',
      password: 'StrongPass123!',
      display_name: 'Alice',
    })

    await apiModule.logout()
    expect(postSpy).toHaveBeenCalledWith('/auth/logout')

    await apiModule.logoutAllDevices()
    expect(postSpy).toHaveBeenCalledWith('/auth/logout-all')
  })

  it('calls admin endpoints cleanly with URI-encoded usernames', async () => {
    const getSpy = vi.spyOn(apiModule.api, 'get').mockResolvedValue({ data: [] })
    const postSpy = vi.spyOn(apiModule.api, 'post').mockResolvedValue({ data: {} })

    await apiModule.adminListUsers()
    expect(getSpy).toHaveBeenCalledWith('/admin/users')

    await apiModule.adminListInvites()
    expect(getSpy).toHaveBeenCalledWith('/admin/invites')

    await apiModule.adminCreateInvite({ username: 'bob', role: 'member' })
    expect(postSpy).toHaveBeenCalledWith('/admin/invites', { username: 'bob', role: 'member' })

    await apiModule.adminResetUser2fa('bob')
    expect(postSpy).toHaveBeenCalledWith('/admin/users/bob/reset-2fa')

    await apiModule.adminSetUserActive('bob', false)
    expect(postSpy).toHaveBeenCalledWith('/admin/users/bob/active', null, {
      params: { active: false },
    })
  })

  it('calls search, catalog, download, and scan endpoints cleanly', async () => {
    const getSpy = vi.spyOn(apiModule.api, 'get').mockImplementation(async (url: string) => {
      if (url === '/search/catalog') return { data: { items: [{ id: '1', type: 'track' }] } }
      if (url === '/search/youtube') return { data: { candidates: [{ id: 'yt1' }] } }
      if (url === '/search/url') return { data: { id: 'url1' } }
      if (url.includes('/episodes') || url.includes('/youtube')) {
        return { data: { candidates: [{ id: 'c1' }] } }
      }
      return { data: [{ id: 't1' }] }
    })
    const postSpy = vi.spyOn(apiModule.api, 'post').mockResolvedValue({
      data: { success: true, scan_triggered: true },
    })

    expect(await apiModule.searchCatalog('muse', 5)).toHaveLength(1)
    expect(await apiModule.searchYoutube('muse', 5)).toHaveLength(1)
    expect((await apiModule.inspectMediaUrl('https://youtu.be/abc')).id).toBe('url1')
    expect(await apiModule.getCatalogAlbumTracks('10')).toHaveLength(1)
    expect(await apiModule.getCatalogArtistTracks('20')).toHaveLength(1)
    expect(await apiModule.getCatalogPodcastEpisodes('30')).toHaveLength(1)
    expect(await apiModule.getCatalogTrackYoutubeCandidates('40', 8)).toHaveLength(1)
    expect(await apiModule.getDownloadHistory(25)).toHaveLength(1)
    expect(getSpy).toHaveBeenCalledTimes(8)

    const dl = await apiModule.initiateDownload({
      source_url: 'https://youtu.be/dQw4w9WgXcQ',
      metadata: { name: 'Starlight', artists: ['Muse'], category: 'music' },
      quality: '192',
      force: false,
      library_scope: 'personal',
      auto_scan: true,
    })
    expect(dl.success).toBe(true)

    const scan = await apiModule.scanLibrary()
    expect(scan.success).toBe(true)
    expect(postSpy).toHaveBeenCalledTimes(2)
  })
})
