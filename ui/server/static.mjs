/**
 * Static file serving for `dist/client` with:
 * - path-traversal protection (resolved path must stay inside the client dir)
 * - precompressed `.br` / `.gz` variants produced by `scripts/postbuild.mjs`
 * - weak ETags + 304 revalidation for unhashed files (sw.js, manifest, icons)
 */
import fs from 'node:fs'
import path from 'node:path'

import { cacheControlFor, setSecurityHeaders } from './headers.mjs'

export const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
}

/** Extensions for which postbuild emits compressed siblings. */
export const COMPRESSIBLE_EXTENSIONS = new Set([
  '.html',
  '.js',
  '.mjs',
  '.css',
  '.json',
  '.webmanifest',
  '.svg',
  '.txt',
])

/**
 * Map a URL pathname to an absolute file path inside `rootDir`, or null if it is not a
 * safe, decodable path (traversal, NUL bytes, malformed escapes, directory root).
 *
 * @param {string} rootDir
 * @param {string} pathname
 */
export function resolveStaticPath(rootDir, pathname) {
  let decoded
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return null
  }
  if (decoded.includes('\0')) return null
  const relativePath = decoded.replace(/^\/+/, '')
  if (!relativePath) return null
  const candidate = path.resolve(rootDir, relativePath)
  if (!candidate.startsWith(rootDir + path.sep)) return null
  return { absolutePath: candidate, relativePath: relativePath.split(path.sep).join('/') }
}

/**
 * Pick the best precompressed encoding the client accepts (brotli > gzip).
 * Encodings explicitly refused with `q=0` are skipped.
 *
 * @param {string | undefined} acceptEncoding
 * @returns {Array<{ encoding: 'br' | 'gzip', suffix: string }>}
 */
export function acceptedEncodings(acceptEncoding) {
  const accepted = new Map()
  for (const part of String(acceptEncoding || '').split(',')) {
    const [name, ...params] = part.trim().toLowerCase().split(';')
    const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='))
    accepted.set(name, q ? Number.parseFloat(q.slice(2)) > 0 : true)
  }
  /** @type {Array<{ encoding: 'br' | 'gzip', suffix: string }>} */
  const result = []
  if (accepted.get('br')) result.push({ encoding: 'br', suffix: '.br' })
  if (accepted.get('gzip')) result.push({ encoding: 'gzip', suffix: '.gz' })
  return result
}

/** @param {fs.Stats} stat */
export function weakEtag(stat) {
  return `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`
}

function statFile(filePath) {
  try {
    const stat = fs.statSync(filePath)
    return stat.isFile() ? stat : null
  } catch {
    return null
  }
}

/**
 * Serve a file from `rootDir` if one matches; returns false so the caller can fall
 * through to SSR for application routes.
 *
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {{ rootDir: string, pathname: string, isHttps: boolean }} options
 */
export function tryServeStatic(req, res, { rootDir, pathname, isHttps }) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false
  const resolved = resolveStaticPath(rootDir, pathname)
  if (!resolved) return false
  const stat = statFile(resolved.absolutePath)
  if (!stat) return false

  const ext = path.extname(resolved.absolutePath).toLowerCase()
  const etag = weakEtag(stat)

  setSecurityHeaders(res, isHttps)
  res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream')
  res.setHeader('Cache-Control', cacheControlFor(resolved.relativePath))
  res.setHeader('ETag', etag)
  res.setHeader('Last-Modified', stat.mtime.toUTCString())
  if (resolved.relativePath === 'sw.js') {
    res.setHeader('Service-Worker-Allowed', '/')
  }

  let bodyPath = resolved.absolutePath
  let bodySize = stat.size
  if (COMPRESSIBLE_EXTENSIONS.has(ext)) {
    res.setHeader('Vary', 'Accept-Encoding')
    for (const { encoding, suffix } of acceptedEncodings(req.headers['accept-encoding'])) {
      const compressedStat = statFile(resolved.absolutePath + suffix)
      if (compressedStat) {
        res.setHeader('Content-Encoding', encoding)
        bodyPath = resolved.absolutePath + suffix
        bodySize = compressedStat.size
        break
      }
    }
  }

  if (req.headers['if-none-match'] === etag) {
    res.statusCode = 304
    res.removeHeader('Content-Encoding')
    res.end()
    return true
  }

  res.statusCode = 200
  res.setHeader('Content-Length', bodySize)
  if (req.method === 'HEAD') {
    res.end()
    return true
  }
  const stream = fs.createReadStream(bodyPath)
  stream.on('error', () => res.destroy())
  stream.pipe(res)
  return true
}
