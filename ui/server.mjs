import http from 'node:http'
import https from 'node:https'
import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import serverEntry from './dist/server/server.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const CLIENT_DIR = path.resolve(__dirname, 'dist', 'client')
const HOST = process.env.HOST || '0.0.0.0'
const PORT = Number.parseInt(process.env.PORT || '3000', 10)
const API_INTERNAL_URL = (process.env.API_INTERNAL_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '')
const API_PROXY_TIMEOUT_MS = 360_000
const MAX_API_BODY_BYTES = 1 * 1024 * 1024 // 1 MB JSON payload ceiling

const UI_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://*.mzstatic.com https://*.ytimg.com https://img.youtube.com https://lh3.googleusercontent.com https://coverartarchive.org https://*.archive.org",
  "media-src 'self' https:",
  'frame-src https://www.youtube-nocookie.com',
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ')

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
}

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
])

function setSecurityHeaders(res, isHttps = false) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  res.setHeader('Content-Security-Policy', UI_CSP)
  res.setHeader('X-Robots-Tag', 'noindex, nofollow')
  if (isHttps) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
  }
}

function proxyApiRequest(req, res, url) {
  const contentLength = Number.parseInt(String(req.headers['content-length'] || '0'), 10)
  if (Number.isFinite(contentLength) && contentLength > MAX_API_BODY_BYTES) {
    setSecurityHeaders(res, url.protocol === 'https:')
    res.statusCode = 413
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.end(JSON.stringify({ detail: 'Request payload too large.' }))
    return
  }

  const upstreamBase = new URL(API_INTERNAL_URL)
  const strippedPath = url.pathname.slice(4) || '/'
  const targetUrl = new URL(`${strippedPath}${url.search}`, upstreamBase)
  const client = targetUrl.protocol === 'https:' ? https : http

  const forwardHeaders = {}
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue
    const lower = key.toLowerCase()
    if (HOP_BY_HOP_HEADERS.has(lower) || lower === 'host') continue
    forwardHeaders[key] = value
  }
  forwardHeaders.host = targetUrl.host

  const remoteIp = req.socket?.remoteAddress || ''
  if (remoteIp) {
    const existingXff = req.headers['x-forwarded-for']
    forwardHeaders['x-forwarded-for'] = existingXff ? `${existingXff}, ${remoteIp}` : remoteIp
  }
  if (!forwardHeaders['x-forwarded-proto']) {
    forwardHeaders['x-forwarded-proto'] = 'http'
  }

  const upstreamReq = client.request(
    {
      protocol: targetUrl.protocol,
      hostname: targetUrl.hostname,
      port: targetUrl.port || (targetUrl.protocol === 'https:' ? 443 : 80),
      method: req.method,
      path: `${targetUrl.pathname}${targetUrl.search}`,
      headers: forwardHeaders,
      timeout: API_PROXY_TIMEOUT_MS,
    },
    (upstreamRes) => {
      const responseHeaders = {}
      for (const [key, value] of Object.entries(upstreamRes.headers)) {
        if (value === undefined) continue
        if (HOP_BY_HOP_HEADERS.has(key.toLowerCase())) continue
        responseHeaders[key] = value
      }
      res.writeHead(upstreamRes.statusCode || 502, responseHeaders)
      upstreamRes.pipe(res)
    },
  )

  upstreamReq.on('timeout', () => {
    upstreamReq.destroy(new Error('Upstream API timeout'))
  })

  upstreamReq.on('error', (err) => {
    console.error('API proxy error:', err.message)
    if (!res.headersSent) {
      setSecurityHeaders(res)
      res.statusCode = 502
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(JSON.stringify({ detail: 'MuSync API backend is unreachable.' }))
    }
  })

  req.pipe(upstreamReq)
}

function tryServeStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false
  let decoded
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return false
  }
  const relativePath = decoded.replace(/^\/+/, '')
  if (!relativePath) return false

  const candidate = path.resolve(CLIENT_DIR, relativePath)
  if (!candidate.startsWith(CLIENT_DIR + path.sep)) return false

  try {
    const stat = fs.statSync(candidate)
    if (!stat.isFile()) return false

    const ext = path.extname(candidate).toLowerCase()
    const contentType = MIME_TYPES[ext] || 'application/octet-stream'
    setSecurityHeaders(res)
    res.setHeader('Content-Type', contentType)
    res.setHeader('Content-Length', stat.size)
    if (relativePath.startsWith('assets/')) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
    } else {
      res.setHeader('Cache-Control', 'public, max-age=3600')
    }
    res.statusCode = 200
    if (req.method === 'HEAD') {
      res.end()
      return true
    }
    fs.createReadStream(candidate).pipe(res)
    return true
  } catch {
    return false
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const hostHeader = req.headers.host || `localhost:${PORT}`
    const proto = req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'
    const url = new URL(req.url || '/', `${proto}://${hostHeader}`)

    // Forward /api/* requests to the internal FastAPI container so Nginx Proxy Manager
    // only needs a single HTTP proxy host pointing at port 3000.
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      proxyApiRequest(req, res, url)
      return
    }

    const isHttps = proto === 'https'
    if (tryServeStatic(req, res, url.pathname)) {
      return
    }

    const headers = new Headers()
    for (const [key, value] of Object.entries(req.headers)) {
      if (value === undefined) continue
      if (Array.isArray(value)) {
        for (const v of value) headers.append(key, v)
      } else {
        headers.set(key, value)
      }
    }

    const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
    const request = new Request(url.href, {
      method: req.method,
      headers,
      body: hasBody ? Readable.toWeb(req) : undefined,
      ...(hasBody ? { duplex: 'half' } : {}),
    })

    const response = await serverEntry.fetch(request)

    setSecurityHeaders(res, isHttps)
    res.statusCode = response.status
    response.headers.forEach((value, key) => {
      if (key.toLowerCase() !== 'set-cookie') {
        res.setHeader(key, value)
      }
    })
    if (typeof response.headers.getSetCookie === 'function') {
      const cookies = response.headers.getSetCookie()
      if (cookies.length > 0) {
        res.setHeader('set-cookie', cookies)
      }
    }

    if (!response.body || req.method === 'HEAD') {
      res.end()
      return
    }
    Readable.fromWeb(response.body).pipe(res)
  } catch (err) {
    console.error('SSR server error:', err)
    if (!res.headersSent) {
      setSecurityHeaders(res)
      res.statusCode = 500
      res.setHeader('Content-Type', 'text/plain; charset=utf-8')
      res.end('Internal Server Error')
    }
  }
})

server.listen(PORT, HOST, () => {
  console.log(`MuSync UI listening on http://${HOST}:${PORT} (API proxy -> ${API_INTERNAL_URL})`)
})
