#!/usr/bin/env node
/**
 * Post-build step (runs after `vite build`, see package.json "build"):
 *
 * 1. Emits `dist/client/sw.js` from `sw/sw.js`, injecting a content-derived BUILD_ID and
 *    the precache list (hashed JS/CSS + app-shell files). A new deploy therefore always
 *    ships a byte-different worker, which is how browsers detect updates.
 * 2. Writes `.br` and `.gz` siblings for compressible files so `server/static.mjs` can
 *    serve precompressed assets (no per-request CPU, works without a CDN on the LAN).
 *
 * Zero dependencies: Node built-ins only.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import zlib from 'node:zlib'

const UI_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CLIENT_DIR = path.join(UI_ROOT, 'dist', 'client')
const SW_TEMPLATE = path.join(UI_ROOT, 'sw', 'sw.js')

/** Root-level files the offline shell needs besides hashed `assets/*`. */
const SHELL_FILES = [
  'offline.html',
  'manifest.webmanifest',
  'favicon.ico',
  'icon.svg',
  'icon-192.png',
  'icon-512.png',
  'apple-touch-icon.png',
]

const COMPRESSIBLE = new Set([
  '.html',
  '.js',
  '.mjs',
  '.css',
  '.json',
  '.webmanifest',
  '.svg',
  '.txt',
])
const MIN_COMPRESS_BYTES = 1024

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    return entry.isDirectory() ? walk(full) : [full]
  })
}

const toUrlPath = (file) => '/' + path.relative(CLIENT_DIR, file).split(path.sep).join('/')

function buildServiceWorker() {
  const assets = walk(path.join(CLIENT_DIR, 'assets'))
    .filter((file) => !/\.(br|gz|map)$/.test(file))
    .map(toUrlPath)
  const shell = SHELL_FILES.filter((name) => fs.existsSync(path.join(CLIENT_DIR, name))).map(
    (name) => `/${name}`,
  )
  const precache = [...shell, ...assets].sort()

  const hash = createHash('sha256')
  for (const urlPath of precache) {
    hash.update(urlPath)
    hash.update(fs.readFileSync(path.join(CLIENT_DIR, urlPath)))
  }
  const buildId = hash.digest('hex').slice(0, 12)

  const template = fs.readFileSync(SW_TEMPLATE, 'utf8')
  const tokens = ["'__MUSYNC_BUILD_ID__'", '[/* __MUSYNC_PRECACHE__ */]']
  for (const token of tokens) {
    if (!template.includes(token)) throw new Error(`sw/sw.js is missing placeholder ${token}`)
  }
  const output = template
    .replace(tokens[0], JSON.stringify(buildId))
    .replace(tokens[1], JSON.stringify(precache, null, 2))
  fs.writeFileSync(path.join(CLIENT_DIR, 'sw.js'), output)
  return { buildId, count: precache.length }
}

function precompress() {
  let written = 0
  for (const file of walk(CLIENT_DIR)) {
    if (!COMPRESSIBLE.has(path.extname(file).toLowerCase())) continue
    const source = fs.readFileSync(file)
    if (source.length < MIN_COMPRESS_BYTES) continue

    const brotli = zlib.brotliCompressSync(source, {
      params: {
        [zlib.constants.BROTLI_PARAM_QUALITY]: zlib.constants.BROTLI_MAX_QUALITY,
        [zlib.constants.BROTLI_PARAM_SIZE_HINT]: source.length,
      },
    })
    const gzip = zlib.gzipSync(source, { level: zlib.constants.Z_BEST_COMPRESSION })
    // Skip variants that don't meaningfully shrink the file.
    if (brotli.length < source.length * 0.9) {
      fs.writeFileSync(`${file}.br`, brotli)
      written += 1
    }
    if (gzip.length < source.length * 0.9) {
      fs.writeFileSync(`${file}.gz`, gzip)
      written += 1
    }
  }
  return written
}

if (!fs.existsSync(CLIENT_DIR)) {
  console.error(`postbuild: ${CLIENT_DIR} not found — run \`vite build\` first.`)
  process.exit(1)
}

const sw = buildServiceWorker()
const compressed = precompress()
console.log(
  `postbuild: sw.js build ${sw.buildId} (${sw.count} precached URLs), ${compressed} precompressed files`,
)
