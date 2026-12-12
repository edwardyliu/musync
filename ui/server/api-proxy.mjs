/**
 * Streaming reverse proxy: browser `/api/*` → private FastAPI container.
 *
 * Keeping the API same-origin (no CORS, SameSite=Lax cookies just work) and unpublished
 * on the host is a core security property of the deployment — see docker-compose.yml.
 */
import http from 'node:http'
import https from 'node:https'
import { Transform } from 'node:stream'

import { sendJsonError } from './headers.mjs'

/** RFC 9110 §7.6.1 connection-specific headers that must not be forwarded. */
export const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
])

/**
 * Build upstream request headers.
 *
 * - `x-forwarded-for` gets the socket peer appended (the API still prefers Cloudflare's
 *   `CF-Connecting-IP` / proxy `X-Real-IP`, which clients cannot spoof through Cloudflare).
 * - `x-forwarded-host` is always overwritten with the browser-facing Host so the API's
 *   CSRF Origin check can recognise same-origin requests without extra configuration.
 *
 * @param {import('node:http').IncomingHttpHeaders} incoming
 * @param {{ upstreamHost: string, remoteAddress?: string }} context
 */
export function buildForwardHeaders(incoming, { upstreamHost, remoteAddress }) {
  /** @type {Record<string, string | string[]>} */
  const headers = {}
  for (const [key, value] of Object.entries(incoming)) {
    if (value === undefined) continue
    const lower = key.toLowerCase()
    if (HOP_BY_HOP_HEADERS.has(lower) || lower === 'host' || lower === 'x-forwarded-host') continue
    headers[lower] = value
  }
  headers.host = upstreamHost
  if (incoming.host) headers['x-forwarded-host'] = String(incoming.host)
  if (remoteAddress) {
    const existing = incoming['x-forwarded-for']
    headers['x-forwarded-for'] = existing ? `${existing}, ${remoteAddress}` : remoteAddress
  }
  if (!headers['x-forwarded-proto']) headers['x-forwarded-proto'] = 'http'
  return headers
}

/** @param {import('node:http').IncomingHttpHeaders} upstream */
export function filterResponseHeaders(upstream) {
  /** @type {Record<string, string | string[]>} */
  const headers = {}
  for (const [key, value] of Object.entries(upstream)) {
    if (value === undefined || HOP_BY_HOP_HEADERS.has(key.toLowerCase())) continue
    headers[key] = value
  }
  return headers
}

/** Transform that errors once more than `limit` bytes pass through (chunked uploads). */
export function byteLimiter(limit) {
  let seen = 0
  return new Transform({
    transform(chunk, _encoding, callback) {
      seen += chunk.length
      if (seen > limit)
        callback(Object.assign(new Error('Payload too large'), { code: 'E_TOO_LARGE' }))
      else callback(null, chunk)
    },
  })
}

/**
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {{ url: URL, isHttps: boolean, apiInternalUrl: string, timeoutMs: number, maxBodyBytes: number }} options
 */
export function proxyApiRequest(
  req,
  res,
  { url, isHttps, apiInternalUrl, timeoutMs, maxBodyBytes },
) {
  const declaredLength = Number.parseInt(String(req.headers['content-length'] || '0'), 10)
  if (Number.isFinite(declaredLength) && declaredLength > maxBodyBytes) {
    sendJsonError(res, 413, 'Request payload too large.', isHttps)
    req.resume()
    return
  }

  const upstreamBase = new URL(apiInternalUrl)
  const strippedPath = url.pathname.slice('/api'.length) || '/'
  const target = new URL(`${strippedPath}${url.search}`, upstreamBase)
  const client = target.protocol === 'https:' ? https : http

  const upstreamReq = client.request(
    {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port || (target.protocol === 'https:' ? 443 : 80),
      method: req.method,
      path: `${target.pathname}${target.search}`,
      headers: buildForwardHeaders(req.headers, {
        upstreamHost: target.host,
        remoteAddress: req.socket?.remoteAddress,
      }),
      timeout: timeoutMs,
    },
    (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode || 502, filterResponseHeaders(upstreamRes.headers))
      upstreamRes.pipe(res)
    },
  )

  upstreamReq.on('timeout', () => upstreamReq.destroy(new Error('Upstream API timeout')))
  upstreamReq.on('error', (err) => {
    if (/** @type {any} */ (err).code === 'E_TOO_LARGE') {
      sendJsonError(res, 413, 'Request payload too large.', isHttps)
      return
    }
    if (res.writableEnded || res.destroyed) return
    console.error('API proxy error:', err.message)
    sendJsonError(res, 502, 'MuSync API backend is unreachable.', isHttps)
  })

  // Free the upstream connection if the browser goes away mid-request (tab closed,
  // iOS app suspended). The API finishes server-side work independently.
  res.on('close', () => {
    if (!res.writableFinished) upstreamReq.destroy()
  })

  const limiter = byteLimiter(maxBodyBytes)
  limiter.on('error', (err) => upstreamReq.destroy(err))
  req.pipe(limiter).pipe(upstreamReq)
}
