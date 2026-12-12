/**
 * Request router for the production UI server:
 *   /healthz  → liveness probe (no SSR, no upstream calls)
 *   /api/*    → reverse proxy to the private FastAPI container
 *   static    → dist/client files (hashed assets, icons, sw.js, manifest)
 *   otherwise → TanStack Start SSR
 */
import { proxyApiRequest } from './api-proxy.mjs'
import { isHttpsRequest, setSecurityHeaders } from './headers.mjs'
import { renderWithSsr } from './ssr.mjs'
import { tryServeStatic } from './static.mjs'

/**
 * @param {{
 *   config: typeof import('./config.mjs').config,
 *   ssrHandler: import('./ssr.mjs').SsrHandler,
 * }} deps
 * @returns {import('node:http').RequestListener}
 */
export function createRequestHandler({ config, ssrHandler }) {
  return async (req, res) => {
    const isHttps = isHttpsRequest(req)

    let url
    try {
      url = new URL(
        req.url || '/',
        `${isHttps ? 'https' : 'http'}://${req.headers.host || 'localhost'}`,
      )
    } catch {
      setSecurityHeaders(res, isHttps)
      res.statusCode = 400
      res.end('Bad Request')
      return
    }

    try {
      if (url.pathname === '/healthz') {
        res.statusCode = 200
        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
        res.setHeader('Cache-Control', 'no-store')
        res.end('ok')
        return
      }

      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        proxyApiRequest(req, res, {
          url,
          isHttps,
          apiInternalUrl: config.apiInternalUrl,
          timeoutMs: config.apiProxyTimeoutMs,
          maxBodyBytes: config.maxApiBodyBytes,
        })
        return
      }

      if (
        tryServeStatic(req, res, { rootDir: config.clientDir, pathname: url.pathname, isHttps })
      ) {
        return
      }

      await renderWithSsr(req, res, { url, isHttps, handler: ssrHandler })
    } catch (err) {
      console.error('UI server error:', err)
      if (!res.headersSent) {
        setSecurityHeaders(res, isHttps)
        res.statusCode = 500
        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
        res.setHeader('Cache-Control', 'no-store')
        res.end('Internal Server Error')
      } else {
        res.destroy()
      }
    }
  }
}
