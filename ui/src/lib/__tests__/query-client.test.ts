import { describe, expect, it, vi } from 'vitest'
import { AxiosError } from 'axios'

import { createQueryClient, shouldRetryQuery } from '@/lib/query-client'
import { queryKeys } from '@/lib/query-keys'

const unauthorized = new AxiosError('Unauthorized', '401', undefined, undefined, {
  status: 401,
  statusText: 'Unauthorized',
  headers: {},
  config: {} as never,
  data: {},
})

describe('ui/src/lib/query-client', () => {
  it('retries only connectivity failures, at most twice', () => {
    const network = new AxiosError('Network Error')
    expect(shouldRetryQuery(0, network)).toBe(true)
    expect(shouldRetryQuery(1, network)).toBe(true)
    expect(shouldRetryQuery(2, network)).toBe(false)
    expect(shouldRetryQuery(0, unauthorized)).toBe(false)
  })

  it('re-validates the session when a data query returns 401', async () => {
    const client = createQueryClient()
    const invalidate = vi.spyOn(client, 'invalidateQueries')

    await client
      .fetchQuery({
        queryKey: queryKeys.downloadHistory,
        queryFn: () => Promise.reject(unauthorized),
      })
      .catch(() => undefined)
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.authMe })

    invalidate.mockClear()
    await client
      .fetchQuery({ queryKey: queryKeys.authMe, queryFn: () => Promise.reject(unauthorized) })
      .catch(() => undefined)
    expect(invalidate).not.toHaveBeenCalled()
  })
})

describe('ui/src/lib/query-keys', () => {
  it('builds stable, distinct cache keys', () => {
    expect(queryKeys.search('catalog', 'muse', 10)).toEqual(['search', 'catalog', 'muse', 10])
    expect(queryKeys.totpSetup('tok')).toEqual(['auth', '2fa-setup', 'tok'])
    expect(queryKeys.catalogContainer('album', '1')).toEqual(['catalog', 'album', '1'])
    expect(queryKeys.podcastEpisodes('p')).toEqual(['catalog', 'podcast', 'p', 'episodes'])
    expect(queryKeys.trackMatches('t')).toEqual(['catalog', 'track', 't', 'youtube'])
  })
})
