/**
 * Bridge between Node's http server and TanStack Start's WHATWG fetch handler.
 */
import { Readable } from 'node:stream'

import { CACHE_REVALIDATE, createNonce, setSecurityHeaders } from './headers.mjs'

/** @param {import('node:http').IncomingHttpHeaders} incoming */
export function toFetchHeaders(incoming) {
  const headers = new Headers()
  for (const [key, value] of Object.entries(incoming)) {
    if (value === undefined) continue
    if (Array.isArray(value)) {
      for (const v of value) headers.append(key, v)
    } else {
      headers.set(key, value)
    }
  }
  return headers
}

/**
 * @typedef {{ fetch: (request: Request, opts?: { context?: { nonce?: string } }) => Promise<Response> }} SsrHandler
 */

/**
 * Render one request through TanStack Start.
 *
 * A fresh CSP nonce is generated per request and passed as request context; `src/router.tsx`
 * reads it and TanStack stamps it on every inline script, while the same value goes into
 * this response's `Content-Security-Policy`. The page must therefore never be served from a
 * shared cache (it is `no-cache`, and only the user's own service worker keeps a copy,
 * together with its matching CSP header).
 *
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {{ url: URL, isHttps: boolean, handler: SsrHandler }} options
 */
export async function renderWithSsr(req, res, { url, isHttps, handler }) {
  const nonce = createNonce()
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
  const request = new Request(url.href, {
    method: req.method,
    headers: toFetchHeaders(req.headers),
    body: hasBody ? /** @type {any} */ (Readable.toWeb(req)) : undefined,
    ...(hasBody ? { duplex: 'half' } : {}),
  })

  const response = await handler.fetch(request, { context: { nonce } })

  setSecurityHeaders(res, isHttps, { nonce })
  res.statusCode = response.status
  response.headers.forEach((value, key) => {
    if (key.toLowerCase() !== 'set-cookie') res.setHeader(key, value)
  })
  const cookies = response.headers.getSetCookie?.() ?? []
  if (cookies.length > 0) res.setHeader('set-cookie', cookies)
  // HTML references content-hashed assets that are deleted on redeploy, so it must never
  // be served stale from a browser/CDN cache.
  if (!response.headers.has('cache-control')) res.setHeader('Cache-Control', CACHE_REVALIDATE)

  if (!response.body || req.method === 'HEAD') {
    res.end()
    return
  }
  Readable.fromWeb(/** @type {any} */ (response.body)).pipe(res)
}
