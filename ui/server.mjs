/**
 * Production entry point for the MuSync UI container (`node server.mjs`).
 * Wires config + the built TanStack Start handler into a plain Node http server.
 * Request handling lives in ./server/*.mjs (unit-tested under server/__tests__).
 */
import http from 'node:http'

import serverEntry from './dist/server/server.js'
import { createRequestHandler } from './server/app.mjs'
import { config } from './server/config.mjs'

const server = http.createServer(createRequestHandler({ config, ssrHandler: serverEntry }))

// Keep idle keep-alive sockets slightly longer than typical proxy (nginx/NPM) upstream
// keep-alive timeouts to avoid racing connection resets.
server.keepAliveTimeout = 65_000
server.headersTimeout = 66_000

server.listen(config.port, config.host, () => {
  console.log(
    `MuSync UI listening on http://${config.host}:${config.port} (API proxy -> ${config.apiInternalUrl})`,
  )
})

/** Graceful shutdown so `docker compose down/up` never cuts off in-flight responses. */
function shutdown(signal) {
  console.log(`${signal} received, closing MuSync UI server...`)
  server.close(() => process.exit(0))
  server.closeIdleConnections?.()
  setTimeout(() => process.exit(1), config.shutdownTimeoutMs).unref()
}
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
