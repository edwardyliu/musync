// @vitest-environment node
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { buildForwardHeaders, byteLimiter, filterResponseHeaders } from '../api-proxy.mjs'
import { createRequestHandler } from '../app.mjs'
import {
  buildContentSecurityPolicy,
  cacheControlFor,
  CACHE_IMMUTABLE,
  CACHE_REVALIDATE,
  createNonce,
} from '../headers.mjs'

/** Extract the `script-src` directive from a CSP header value. */
const scriptSrc = (csp) =>
  csp
    .split(';')
    .map((d) => d.trim())
    .find((d) => d.startsWith('script-src'))
import { acceptedEncodings, resolveStaticPath } from '../static.mjs'

function listen(server) {
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve(server.address().port)),
  )
}

function request(port, { method = 'GET', path: urlPath = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () =>
        resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }),
      )
    })
    req.on('error', reject)
    if (body) req.write(body)
    req.end()
  })
}

describe('ui/server pure helpers', () => {
  it('builds a CSP that adds upgrade-insecure-requests only over HTTPS', () => {
    expect(buildContentSecurityPolicy({ https: false })).not.toContain('upgrade-insecure-requests')
    const csp = buildContentSecurityPolicy({ https: true })
    expect(csp).toContain("worker-src 'self'")
    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp).toContain('upgrade-insecure-requests')
  })

  it('never allows inline scripts unless they carry the per-request nonce', () => {
    expect(scriptSrc(buildContentSecurityPolicy({ https: false }))).toBe("script-src 'self'")
    const nonce = createNonce()
    expect(scriptSrc(buildContentSecurityPolicy({ https: true, nonce }))).toBe(
      `script-src 'self' 'nonce-${nonce}'`,
    )
    // A nonce that could break out of the source expression is rejected outright.
    expect(() => buildContentSecurityPolicy({ https: false, nonce: "x' 'unsafe-inline" })).toThrow()
    expect(() => buildContentSecurityPolicy({ https: false, nonce: 'short' })).toThrow()
  })

  it('creates unique 128-bit base64 nonces', () => {
    const nonces = new Set(Array.from({ length: 100 }, createNonce))
    expect(nonces.size).toBe(100)
    for (const nonce of nonces) {
      expect(Buffer.from(nonce, 'base64')).toHaveLength(16)
    }
  })

  it('assigns cache policies by path', () => {
    expect(cacheControlFor('assets/index-abc.js')).toBe(CACHE_IMMUTABLE)
    expect(cacheControlFor('sw.js')).toBe(CACHE_REVALIDATE)
    expect(cacheControlFor('manifest.webmanifest')).toBe(CACHE_REVALIDATE)
    expect(cacheControlFor('offline.html')).toBe(CACHE_REVALIDATE)
    expect(cacheControlFor('icon-192.png')).toMatch(/max-age=86400/)
  })

  it('rejects traversal and malformed static paths', () => {
    const root = path.resolve('/srv/client')
    expect(resolveStaticPath(root, '/../secret')).toBeNull()
    expect(resolveStaticPath(root, '/%2e%2e/secret')).toBeNull()
    expect(resolveStaticPath(root, '/%E0%A4%A')).toBeNull()
    expect(resolveStaticPath(root, '/a%00b')).toBeNull()
    expect(resolveStaticPath(root, '/')).toBeNull()
    expect(resolveStaticPath(root, '/assets/app.js')?.relativePath).toBe('assets/app.js')
  })

  it('negotiates precompressed encodings', () => {
    expect(acceptedEncodings('gzip, deflate, br').map((e) => e.encoding)).toEqual(['br', 'gzip'])
    expect(acceptedEncodings('br;q=0, gzip').map((e) => e.encoding)).toEqual(['gzip'])
    expect(acceptedEncodings(undefined)).toEqual([])
  })

  it('builds upstream headers without hop-by-hop or spoofable forwarded host', () => {
    const headers = buildForwardHeaders(
      {
        host: 'musync.example.com',
        connection: 'keep-alive',
        'x-forwarded-host': 'evil.example',
        'x-forwarded-for': '203.0.113.9',
        cookie: 'musync_session=abc',
      },
      { upstreamHost: 'musync-api:8000', remoteAddress: '172.18.0.5' },
    )
    expect(headers).toMatchObject({
      host: 'musync-api:8000',
      'x-forwarded-host': 'musync.example.com',
      'x-forwarded-for': '203.0.113.9, 172.18.0.5',
      'x-forwarded-proto': 'http',
      cookie: 'musync_session=abc',
    })
    expect(headers.connection).toBeUndefined()
    expect(
      filterResponseHeaders({ 'transfer-encoding': 'chunked', 'set-cookie': ['a=b'] }),
    ).toEqual({
      'set-cookie': ['a=b'],
    })
  })

  it('limits streamed body size', async () => {
    const limiter = byteLimiter(4)
    const error = new Promise((resolve) => limiter.on('error', resolve))
    limiter.write(Buffer.from('abc'))
    limiter.write(Buffer.from('defg'))
    expect((await error).code).toBe('E_TOO_LARGE')
  })
})

describe('ui/server request handler', () => {
  let clientDir
  let uiPort
  let uiServer
  let apiServer
  let lastApiRequest

  beforeAll(async () => {
    clientDir = fs.mkdtempSync(path.join(os.tmpdir(), 'musync-ui-'))
    fs.mkdirSync(path.join(clientDir, 'assets'))
    const js = 'console.log("hello world");'.repeat(100)
    fs.writeFileSync(path.join(clientDir, 'assets', 'app-abc.js'), js)
    fs.writeFileSync(path.join(clientDir, 'assets', 'app-abc.js.br'), zlib.brotliCompressSync(js))
    fs.writeFileSync(path.join(clientDir, 'sw.js'), 'self.x = 1')

    apiServer = http.createServer((req, res) => {
      const chunks = []
      req.on('data', (c) => chunks.push(c))
      req.on('end', () => {
        lastApiRequest = {
          url: req.url,
          headers: req.headers,
          body: Buffer.concat(chunks).toString(),
        }
        res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': 'musync_session=1' })
        res.end(JSON.stringify({ ok: true }))
      })
    })
    const apiPort = await listen(apiServer)

    const config = {
      apiInternalUrl: `http://127.0.0.1:${apiPort}`,
      clientDir,
      apiProxyTimeoutMs: 5000,
      maxApiBodyBytes: 64,
    }
    // Mimics TanStack Start: stamps the request-context nonce on its inline script.
    const ssrHandler = {
      fetch: async (req, opts) =>
        new Response(
          `<html>${new URL(req.url).pathname}<script nonce="${opts?.context?.nonce}"></script></html>`,
          { headers: { 'content-type': 'text/html', 'set-cookie': 'a=1' } },
        ),
    }
    uiServer = http.createServer(createRequestHandler({ config, ssrHandler }))
    uiPort = await listen(uiServer)
  })

  afterAll(() => {
    uiServer?.close()
    apiServer?.close()
    fs.rmSync(clientDir, { recursive: true, force: true })
  })

  it('answers liveness probes without SSR', async () => {
    const res = await request(uiPort, { path: '/healthz' })
    expect(res.status).toBe(200)
    expect(res.body.toString()).toBe('ok')
  })

  it('serves precompressed immutable assets with ETag revalidation', async () => {
    const res = await request(uiPort, {
      path: '/assets/app-abc.js',
      headers: { 'accept-encoding': 'br' },
    })
    expect(res.status).toBe(200)
    expect(res.headers['content-encoding']).toBe('br')
    expect(res.headers['cache-control']).toBe(CACHE_IMMUTABLE)
    expect(res.headers.vary).toBe('Accept-Encoding')
    expect(res.headers['content-security-policy']).toContain("default-src 'self'")
    expect(scriptSrc(res.headers['content-security-policy'])).toBe("script-src 'self'")

    const revalidated = await request(uiPort, {
      path: '/assets/app-abc.js',
      headers: { 'if-none-match': res.headers.etag },
    })
    expect(revalidated.status).toBe(304)

    const sw = await request(uiPort, { path: '/sw.js' })
    expect(sw.headers['cache-control']).toBe(CACHE_REVALIDATE)
    expect(sw.headers['service-worker-allowed']).toBe('/')
  })

  it('falls back to SSR with no-cache HTML and HSTS behind HTTPS proxies', async () => {
    const res = await request(uiPort, { path: '/login', headers: { 'x-forwarded-proto': 'https' } })
    expect(res.status).toBe(200)
    expect(res.body.toString()).toMatch(/^<html>\/login<script nonce=".+"><\/script><\/html>$/)
    expect(res.headers['cache-control']).toBe(CACHE_REVALIDATE)
    expect(res.headers['strict-transport-security']).toMatch(/max-age=/)
    expect(res.headers['set-cookie']).toEqual(['a=1'])

    const plain = await request(uiPort, { path: '/../../etc/passwd' })
    expect(plain.status).toBe(200)
    expect(plain.headers['strict-transport-security']).toBeUndefined()
  })

  it('sends a fresh CSP nonce per SSR response that matches the rendered markup', async () => {
    const nonceOf = (res) => res.body.toString().match(/nonce="([^"]+)"/)[1]
    const first = await request(uiPort, { path: '/login' })
    const second = await request(uiPort, { path: '/login' })

    for (const res of [first, second]) {
      const csp = res.headers['content-security-policy']
      expect(scriptSrc(csp)).toBe(`script-src 'self' 'nonce-${nonceOf(res)}'`)
      expect(scriptSrc(csp)).not.toContain('unsafe-inline')
    }
    expect(nonceOf(first)).not.toBe(nonceOf(second))
  })

  it('proxies /api to the backend with forwarded host and strips the prefix', async () => {
    const res = await request(uiPort, {
      method: 'POST',
      path: '/api/auth/login?x=1',
      headers: { 'content-type': 'application/json', host: 'musync.example.com' },
      body: '{"a":1}',
    })
    expect(res.status).toBe(200)
    expect(res.headers['set-cookie']).toEqual(['musync_session=1'])
    expect(lastApiRequest.url).toBe('/auth/login?x=1')
    expect(lastApiRequest.headers['x-forwarded-host']).toBe('musync.example.com')
    expect(lastApiRequest.body).toBe('{"a":1}')
  })

  it('rejects oversized API payloads at the edge', async () => {
    const big = 'x'.repeat(100)
    const declared = await request(uiPort, { method: 'POST', path: '/api/download', body: big })
    expect(declared.status).toBe(413)

    const chunked = await request(uiPort, {
      method: 'POST',
      path: '/api/download',
      headers: { 'transfer-encoding': 'chunked' },
      body: big,
    })
    expect(chunked.status).toBe(413)
  })

  it('returns 502 JSON when the API is unreachable', async () => {
    const handler = createRequestHandler({
      config: {
        apiInternalUrl: 'http://127.0.0.1:1',
        clientDir,
        apiProxyTimeoutMs: 2000,
        maxApiBodyBytes: 64,
      },
      ssrHandler: { fetch: async () => new Response('') },
    })
    const server = http.createServer(handler)
    const port = await listen(server)
    const res = await request(port, { path: '/api/health' })
    server.close()
    expect(res.status).toBe(502)
    expect(JSON.parse(res.body.toString()).detail).toMatch(/unreachable/)
    expect(res.headers['cache-control']).toBe('no-store')
  })
})
