/**
 * Security headers and cache policies for everything the UI server returns.
 *
 * CSP notes:
 * - Scripts: no `'unsafe-inline'`. SSR HTML gets a fresh per-request nonce
 *   (`script-src 'self' 'nonce-…'`) that TanStack Start stamps on its inline hydration
 *   scripts and next-themes on its theme bootstrap script (see `src/router.tsx`). Every
 *   other response (static files, errors) only allows same-origin script files.
 * - Styles keep `'unsafe-inline'`: Radix/Sonner set inline `style` attributes at runtime,
 *   which nonces cannot cover. Style injection is far lower risk than script injection.
 * - `img-src` is an allowlist of the artwork CDNs the API returns; user-typed artwork URLs
 *   outside it simply won't preview (they are still validated server-side on download).
 * - `media-src https:` because podcast episodes stream from arbitrary hosting providers.
 */
import { randomBytes } from 'node:crypto'

/** Artwork / thumbnail CDNs used by iTunes, YouTube, and Cover Art Archive results. */
export const IMAGE_HOSTS = [
  'https://*.mzstatic.com',
  'https://*.ytimg.com',
  'https://img.youtube.com',
  'https://lh3.googleusercontent.com',
  'https://coverartarchive.org',
  'https://*.archive.org',
]

/** Base64 nonce chars; anything else would break out of the CSP source expression. */
const NONCE_PATTERN = /^[A-Za-z0-9+/]{16,}={0,2}$/

/**
 * 128 bits of CSPRNG output, base64-encoded (CSP3 recommends >= 128 bits).
 * Must be generated per response and never reused across responses.
 */
export function createNonce() {
  return randomBytes(16).toString('base64')
}

/** @param {{ https: boolean, nonce?: string }} options */
export function buildContentSecurityPolicy({ https, nonce }) {
  if (nonce !== undefined && !NONCE_PATTERN.test(nonce)) {
    throw new Error('Invalid CSP nonce')
  }
  const directives = [
    "default-src 'self'",
    nonce ? `script-src 'self' 'nonce-${nonce}'` : "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: ${IMAGE_HOSTS.join(' ')}`,
    "media-src 'self' https:",
    "font-src 'self'",
    'frame-src https://www.youtube-nocookie.com',
    "connect-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ]
  if (https) directives.push('upgrade-insecure-requests')
  return directives.join('; ')
}

const CSP_HTTP = buildContentSecurityPolicy({ https: false })
const CSP_HTTPS = buildContentSecurityPolicy({ https: true })

/**
 * @param {import('node:http').ServerResponse} res
 * @param {boolean} isHttps  request reached the edge proxy over TLS (X-Forwarded-Proto)
 * @param {{ nonce?: string }} [options]  per-request script nonce (SSR HTML only)
 */
export function setSecurityHeaders(res, isHttps, { nonce } = {}) {
  res.setHeader(
    'Content-Security-Policy',
    nonce ? buildContentSecurityPolicy({ https: isHttps, nonce }) : isHttps ? CSP_HTTPS : CSP_HTTP,
  )
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  )
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  res.setHeader('X-Robots-Tag', 'noindex, nofollow')
  if (isHttps) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
  }
}

export const CACHE_IMMUTABLE = 'public, max-age=31536000, immutable'
export const CACHE_REVALIDATE = 'no-cache'
export const CACHE_STATIC = 'public, max-age=86400, stale-while-revalidate=604800'

/**
 * Cache-Control for a static file path relative to dist/client.
 * - `assets/*` are content-hashed by Vite → cache forever.
 * - The service worker, manifest and offline page must be revalidated on every request,
 *   otherwise clients can get stuck on an old deploy.
 * - Icons and splash screens are unhashed but rarely change.
 *
 * @param {string} relativePath  POSIX-style path without a leading slash
 */
export function cacheControlFor(relativePath) {
  if (relativePath.startsWith('assets/')) return CACHE_IMMUTABLE
  if (
    relativePath === 'sw.js' ||
    relativePath === 'manifest.webmanifest' ||
    relativePath.endsWith('.html')
  ) {
    return CACHE_REVALIDATE
  }
  return CACHE_STATIC
}

/** @param {import('node:http').IncomingMessage} req */
export function isHttpsRequest(req) {
  const forwarded = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase()
  return forwarded === 'https' || Boolean(/** @type {any} */ (req.socket).encrypted)
}

/**
 * Write a small JSON error with full security headers (used for proxy/edge failures).
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {string} detail
 * @param {boolean} isHttps
 */
export function sendJsonError(res, status, detail, isHttps) {
  if (res.headersSent) {
    res.destroy()
    return
  }
  setSecurityHeaders(res, isHttps)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify({ detail }))
}
