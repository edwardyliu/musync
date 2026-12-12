#!/usr/bin/env node
/**
 * Regenerate every raster PWA asset from `public/icon.svg`:
 *
 *   public/icon-192.png, icon-512.png                manifest "any" icons (rounded, transparent corners)
 *   public/icon-maskable-192.png, -512.png           manifest "maskable" icons (full-bleed, Android)
 *   public/apple-touch-icon.png (180), -167, -152    iOS home-screen icons (opaque, full-bleed;
 *                                                    iOS applies its own rounded mask)
 *   public/splash/apple-splash-<w>x<h>.png           iOS launch images for every screen listed in
 *                                                    src/pwa/apple-splash-screens.json
 *
 * Usage: npm run generate:pwa-assets   (commit the output; it is not run during builds)
 *
 * Zero dependencies: a tiny SVG-path flattener + anti-aliased scanline rasterizer + PNG
 * encoder on top of node:zlib. It supports the subset icon.svg uses: one <rect> (with rx)
 * and <path> elements with M/L/H/V/C/Q/A/Z commands and solid hex fills.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import zlib from 'node:zlib'

const UI_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PUBLIC_DIR = path.join(UI_ROOT, 'public')
const SPLASH_CONFIG = path.join(UI_ROOT, 'src', 'pwa', 'apple-splash-screens.json')

/** Matches `background_color` in manifest.webmanifest and the dark theme background. */
const SPLASH_BACKGROUND = '#10121a'
/** Icon size on launch screens, as a fraction of the shorter screen edge. */
const SPLASH_ICON_RATIO = 0.22
/** Glyph scale for maskable icons so it stays inside the 80% circular safe zone. */
const MASKABLE_GLYPH_SCALE = 0.85
/** Vertical sub-samples per pixel row for anti-aliasing (horizontal coverage is exact). */
const SUBSAMPLES = 5

// ---------------------------------------------------------------------------------------
// SVG parsing
// ---------------------------------------------------------------------------------------

function attr(tag, name) {
  const match = tag.match(new RegExp(`\\s${name}="([^"]*)"`))
  return match ? match[1] : undefined
}

function parseHexColor(hex) {
  const value = hex.replace('#', '')
  const full = value.length === 3 ? [...value].map((c) => c + c).join('') : value
  return [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16))
}

function parseIconSvg(source) {
  const viewBox = (attr(source.match(/<svg[^>]*>/)[0], 'viewBox') || '0 0 512 512')
    .split(/[\s,]+/)
    .map(Number)
  const rectTag = source.match(/<rect\b[^>]*>/)?.[0]
  const background = rectTag
    ? {
        width: Number(attr(rectTag, 'width')),
        height: Number(attr(rectTag, 'height')),
        rx: Number(attr(rectTag, 'rx') || 0),
        color: parseHexColor(attr(rectTag, 'fill')),
      }
    : null
  const paths = [...source.matchAll(/<path\b[^>]*>/g)].map(([tag]) => ({
    d: attr(tag, 'd'),
    color: parseHexColor(attr(tag, 'fill')),
  }))
  return { size: viewBox[2], background, paths }
}

// ---------------------------------------------------------------------------------------
// Path flattening (SVG path data → polygons)
// ---------------------------------------------------------------------------------------

const vecAngle = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)

/** Endpoint → center arc conversion per SVG 1.1 implementation notes (F.6.5). */
function flattenArc(x1, y1, rx, ry, phiDeg, largeArc, sweep, x2, y2) {
  if (rx === 0 || ry === 0) return [[x2, y2]]
  rx = Math.abs(rx)
  ry = Math.abs(ry)
  const phi = (phiDeg * Math.PI) / 180
  const cos = Math.cos(phi)
  const sin = Math.sin(phi)
  const dx = (x1 - x2) / 2
  const dy = (y1 - y2) / 2
  const x1p = cos * dx + sin * dy
  const y1p = -sin * dx + cos * dy
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry)
  if (lambda > 1) {
    rx *= Math.sqrt(lambda)
    ry *= Math.sqrt(lambda)
  }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p
  const coef = (largeArc !== sweep ? 1 : -1) * Math.sqrt(Math.max(0, num / den))
  const cxp = (coef * rx * y1p) / ry
  const cyp = (-coef * ry * x1p) / rx
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2
  const ux = (x1p - cxp) / rx
  const uy = (y1p - cyp) / ry
  const theta1 = vecAngle(1, 0, ux, uy)
  let delta = vecAngle(ux, uy, (-x1p - cxp) / rx, (-y1p - cyp) / ry)
  if (!sweep && delta > 0) delta -= 2 * Math.PI
  if (sweep && delta < 0) delta += 2 * Math.PI

  const steps = Math.max(8, Math.ceil(Math.abs(delta) / (Math.PI / 96)))
  const points = []
  for (let i = 1; i <= steps; i++) {
    const t = theta1 + (delta * i) / steps
    points.push([
      cos * rx * Math.cos(t) - sin * ry * Math.sin(t) + cx,
      sin * rx * Math.cos(t) + cos * ry * Math.sin(t) + cy,
    ])
  }
  return points
}

function flattenBezier(p0, controls, p3) {
  const steps = 32
  const points = []
  for (let i = 1; i <= steps; i++) {
    const t = i / steps
    const mt = 1 - t
    if (controls.length === 1) {
      const [c] = controls
      points.push([
        mt * mt * p0[0] + 2 * mt * t * c[0] + t * t * p3[0],
        mt * mt * p0[1] + 2 * mt * t * c[1] + t * t * p3[1],
      ])
    } else {
      const [c1, c2] = controls
      points.push([
        mt ** 3 * p0[0] + 3 * mt * mt * t * c1[0] + 3 * mt * t * t * c2[0] + t ** 3 * p3[0],
        mt ** 3 * p0[1] + 3 * mt * mt * t * c1[1] + 3 * mt * t * t * c2[1] + t ** 3 * p3[1],
      ])
    }
  }
  return points
}

function flattenPath(d) {
  const tokens = [
    ...d.matchAll(/([MmLlHhVvCcQqAaZz])|(-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g),
  ].map((m) => m[1] ?? Number(m[2]))
  const polygons = []
  let current = []
  let x = 0
  let y = 0
  let startX = 0
  let startY = 0
  let command = ''
  let i = 0
  const next = () => tokens[i++]
  const closeCurrent = () => {
    if (current.length > 2) polygons.push(current)
    current = []
  }

  while (i < tokens.length) {
    if (typeof tokens[i] === 'string') command = next()
    const rel = command === command.toLowerCase()
    const ox = rel ? x : 0
    const oy = rel ? y : 0
    switch (command.toUpperCase()) {
      case 'M':
        closeCurrent()
        x = ox + next()
        y = oy + next()
        startX = x
        startY = y
        current.push([x, y])
        command = rel ? 'l' : 'L' // subsequent pairs are implicit linetos
        break
      case 'L':
        x = ox + next()
        y = oy + next()
        current.push([x, y])
        break
      case 'H':
        x = ox + next()
        current.push([x, y])
        break
      case 'V':
        y = oy + next()
        current.push([x, y])
        break
      case 'C': {
        const c1 = [ox + next(), oy + next()]
        const c2 = [ox + next(), oy + next()]
        const end = [ox + next(), oy + next()]
        current.push(...flattenBezier([x, y], [c1, c2], end))
        ;[x, y] = end
        break
      }
      case 'Q': {
        const c = [ox + next(), oy + next()]
        const end = [ox + next(), oy + next()]
        current.push(...flattenBezier([x, y], [c], end))
        ;[x, y] = end
        break
      }
      case 'A': {
        const [rx, ry, rot, large, sweep] = [next(), next(), next(), next(), next()]
        const ex = ox + next()
        const ey = oy + next()
        current.push(...flattenArc(x, y, rx, ry, rot, Boolean(large), Boolean(sweep), ex, ey))
        x = ex
        y = ey
        break
      }
      case 'Z':
        x = startX
        y = startY
        closeCurrent()
        break
      default:
        throw new Error(`Unsupported path command "${command}" in icon.svg`)
    }
  }
  closeCurrent()
  return polygons
}

function roundedRectPolygon(width, height, r) {
  if (r <= 0)
    return [
      [0, 0],
      [width, 0],
      [width, height],
      [0, height],
    ]
  return flattenPath(
    `M${r} 0H${width - r}A${r} ${r} 0 0 1 ${width} ${r}V${height - r}A${r} ${r} 0 0 1 ${width - r} ${height}` +
      `H${r}A${r} ${r} 0 0 1 0 ${height - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`,
  )[0]
}

// ---------------------------------------------------------------------------------------
// Rasterization
// ---------------------------------------------------------------------------------------

/** Anti-aliased nonzero-winding coverage (0..1 per pixel) for polygons in pixel space. */
function rasterize(polygons, width, height) {
  const edges = []
  let minY = Infinity
  let maxY = -Infinity
  for (const poly of polygons) {
    for (let k = 0; k < poly.length; k++) {
      const [x0, y0] = poly[k]
      const [x1, y1] = poly[(k + 1) % poly.length]
      if (y0 === y1) continue
      edges.push({
        x0,
        y0,
        x1,
        y1,
        top: Math.min(y0, y1),
        bottom: Math.max(y0, y1),
        dir: y1 > y0 ? 1 : -1,
      })
      minY = Math.min(minY, y0, y1)
      maxY = Math.max(maxY, y0, y1)
    }
  }
  const coverage = new Float32Array(width * height)
  const weight = 1 / SUBSAMPLES
  const firstRow = Math.max(0, Math.floor(minY))
  const lastRow = Math.min(height - 1, Math.ceil(maxY))

  for (let py = firstRow; py <= lastRow; py++) {
    const rowOffset = py * width
    for (let s = 0; s < SUBSAMPLES; s++) {
      const yc = py + (s + 0.5) / SUBSAMPLES
      const crossings = []
      for (const e of edges) {
        if (yc >= e.top && yc < e.bottom) {
          crossings.push([e.x0 + ((yc - e.y0) * (e.x1 - e.x0)) / (e.y1 - e.y0), e.dir])
        }
      }
      crossings.sort((a, b) => a[0] - b[0])
      let winding = 0
      for (let c = 0; c < crossings.length - 1; c++) {
        winding += crossings[c][1]
        if (winding === 0) continue
        const a = Math.max(0, crossings[c][0])
        const b = Math.min(width, crossings[c + 1][0])
        if (b <= a) continue
        const ia = Math.floor(a)
        const ib = Math.floor(b)
        if (ia === ib) {
          coverage[rowOffset + ia] += (b - a) * weight
        } else {
          coverage[rowOffset + ia] += (ia + 1 - a) * weight
          for (let px = ia + 1; px < ib; px++) coverage[rowOffset + px] += weight
          if (ib < width) coverage[rowOffset + ib] += (b - ib) * weight
        }
      }
    }
  }
  return coverage
}

/** Composite a solid color through a coverage mask onto straight-alpha RGBA pixels. */
function paintCoverage(pixels, coverage, [r, g, b]) {
  for (let i = 0; i < coverage.length; i++) {
    const src = Math.min(1, coverage[i])
    if (src <= 0) continue
    blendPixel(pixels, i * 4, r, g, b, src)
  }
}

function blendPixel(pixels, o, r, g, b, srcAlpha) {
  const dstAlpha = pixels[o + 3] / 255
  const outAlpha = srcAlpha + dstAlpha * (1 - srcAlpha)
  if (outAlpha <= 0) return
  pixels[o] = (r * srcAlpha + pixels[o] * dstAlpha * (1 - srcAlpha)) / outAlpha
  pixels[o + 1] = (g * srcAlpha + pixels[o + 1] * dstAlpha * (1 - srcAlpha)) / outAlpha
  pixels[o + 2] = (b * srcAlpha + pixels[o + 2] * dstAlpha * (1 - srcAlpha)) / outAlpha
  pixels[o + 3] = outAlpha * 255
}

/**
 * Render the icon at `size`×`size` pixels.
 * @param {'rounded' | 'full-bleed' | 'maskable'} shape
 *   rounded    keeps the SVG's corner radius (manifest "any", launch images)
 *   full-bleed fills the whole square (Apple touch icons; iOS applies its own mask)
 *   maskable   full-bleed with the glyph shrunk into the circular safe zone (Android)
 */
function renderIcon(icon, size, shape) {
  const scale = size / icon.size
  const pixels = new Uint8ClampedArray(size * size * 4)
  const glyphScale = shape === 'maskable' ? MASKABLE_GLYPH_SCALE : 1
  const center = icon.size / 2
  const toPixels = (poly) =>
    poly.map(([px, py]) => [
      (center + (px - center) * glyphScale) * scale,
      (center + (py - center) * glyphScale) * scale,
    ])

  if (icon.background) {
    const radius = shape === 'rounded' ? icon.background.rx * scale : 0
    const rect = roundedRectPolygon(
      icon.background.width * scale,
      icon.background.height * scale,
      radius,
    )
    paintCoverage(pixels, rasterize([rect], size, size), icon.background.color)
  }
  for (const { d, color } of icon.paths) {
    paintCoverage(pixels, rasterize(flattenPath(d).map(toPixels), size, size), color)
  }
  return pixels
}

/** Launch image: solid background with the rounded icon centered. */
function renderSplash(icon, width, height) {
  const pixels = new Uint8ClampedArray(width * height * 4)
  const [r, g, b] = parseHexColor(SPLASH_BACKGROUND)
  for (let o = 0; o < pixels.length; o += 4) {
    pixels[o] = r
    pixels[o + 1] = g
    pixels[o + 2] = b
    pixels[o + 3] = 255
  }
  const iconSize = Math.round(Math.min(width, height) * SPLASH_ICON_RATIO)
  const iconPixels = renderIcon(icon, iconSize, 'rounded')
  const left = Math.round((width - iconSize) / 2)
  const top = Math.round((height - iconSize) / 2)
  for (let y = 0; y < iconSize; y++) {
    for (let x = 0; x < iconSize; x++) {
      const s = (y * iconSize + x) * 4
      const alpha = iconPixels[s + 3] / 255
      if (alpha > 0) {
        blendPixel(
          pixels,
          ((top + y) * width + left + x) * 4,
          iconPixels[s],
          iconPixels[s + 1],
          iconPixels[s + 2],
          alpha,
        )
      }
    }
  }
  return pixels
}

// ---------------------------------------------------------------------------------------
// PNG encoding
// ---------------------------------------------------------------------------------------

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(buffer) {
  let c = 0xffffffff
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(typeAndData))
  return Buffer.concat([length, typeAndData, crc])
}

/** Encode straight-alpha RGBA pixels; drops the alpha channel when fully opaque. */
function encodePng(pixels, width, height) {
  let opaque = true
  for (let o = 3; o < pixels.length; o += 4) {
    if (pixels[o] !== 255) {
      opaque = false
      break
    }
  }
  const channels = opaque ? 3 : 4
  const stride = width * channels
  const raw = Buffer.alloc((stride + 1) * height)
  const row = Buffer.alloc(stride)
  const prev = Buffer.alloc(stride)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < channels; c++) row[x * channels + c] = pixels[(y * width + x) * 4 + c]
    }
    // "Up" filter: identical rows (large solid backgrounds) compress to almost nothing.
    const offset = y * (stride + 1)
    raw[offset] = 2
    for (let i = 0; i < stride; i++) raw[offset + 1 + i] = (row[i] - prev[i]) & 0xff
    row.copy(prev)
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8 // bit depth
  header[9] = opaque ? 2 : 6 // truecolor / truecolor + alpha
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

// ---------------------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------------------

function write(relativePath, pixels, width, height) {
  const file = path.join(PUBLIC_DIR, relativePath)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const png = encodePng(pixels, width, height)
  fs.writeFileSync(file, png)
  console.log(
    `  ${relativePath.padEnd(44)} ${width}x${height}  ${(png.length / 1024).toFixed(1)} KB`,
  )
}

function warnIfOutsideMaskableSafeZone(icon) {
  // Maskable icons may be cropped to a circle of radius 40% of the icon size.
  const center = icon.size / 2
  const safeRadius = icon.size * 0.4
  let worst = 0
  for (const { d } of icon.paths) {
    for (const poly of flattenPath(d)) {
      for (const [x, y] of poly) {
        worst = Math.max(worst, Math.hypot(x - center, y - center) * MASKABLE_GLYPH_SCALE)
      }
    }
  }
  if (worst > safeRadius) {
    console.warn(
      `  ! glyph reaches ${(worst / icon.size).toFixed(2)} of size from center (>0.40): maskable icons may be cropped`,
    )
  }
}

const icon = parseIconSvg(fs.readFileSync(path.join(PUBLIC_DIR, 'icon.svg'), 'utf8'))
const screens = JSON.parse(fs.readFileSync(SPLASH_CONFIG, 'utf8')).screens

console.log('Generating PWA icons from public/icon.svg')
warnIfOutsideMaskableSafeZone(icon)
for (const size of [192, 512]) {
  write(`icon-${size}.png`, renderIcon(icon, size, 'rounded'), size, size)
  write(`icon-maskable-${size}.png`, renderIcon(icon, size, 'maskable'), size, size)
}
write('apple-touch-icon.png', renderIcon(icon, 180, 'full-bleed'), 180, 180)
for (const size of [167, 152]) {
  write(`apple-touch-icon-${size}.png`, renderIcon(icon, size, 'full-bleed'), size, size)
}

console.log('Generating iOS launch images')
fs.rmSync(path.join(PUBLIC_DIR, 'splash'), { recursive: true, force: true })
for (const screen of screens) {
  const w = screen.width * screen.ratio
  const h = screen.height * screen.ratio
  write(`splash/apple-splash-${w}x${h}.png`, renderSplash(icon, w, h), w, h)
  if (screen.landscape) {
    write(`splash/apple-splash-${h}x${w}.png`, renderSplash(icon, h, w), h, w)
  }
}
