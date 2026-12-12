/**
 * Runtime configuration for the production UI server, read once from the environment.
 * Nothing here is secret: the UI container holds no credentials by design.
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const UI_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export const config = Object.freeze({
  host: process.env.HOST || '0.0.0.0',
  port: Number.parseInt(process.env.PORT || '3000', 10),
  /** Private Docker-network address of the FastAPI backend (never exposed to browsers). */
  apiInternalUrl: (process.env.API_INTERNAL_URL || 'http://127.0.0.1:8000').replace(/\/+$/, ''),
  clientDir: path.join(UI_ROOT, 'dist', 'client'),
  /** Long podcast downloads can take minutes; must exceed the browser's 300s download timeout. */
  apiProxyTimeoutMs: 360_000,
  /** Mirrors the API's own 1 MB JSON payload ceiling so oversized bodies stop at the edge. */
  maxApiBodyBytes: 1 * 1024 * 1024,
  /** Grace period for in-flight requests after SIGTERM before forcing exit. */
  shutdownTimeoutMs: 10_000,
})
