#!/usr/bin/env node
/**
 * Regenerate every raster PWA & favicon asset from `public/icon.svg`:
 *
 *   public/favicon.ico                               multi-size 16/32/48 browser favicon
 *   public/icon-192.png, icon-512.png                manifest "any" icons (rounded, transparent corners)
 *   public/icon-maskable-192.png, -512.png           manifest "maskable" icons (full-bleed, Android)
 *   public/apple-touch-icon.png (180), -167, -152    iOS home-screen icons (opaque, full-bleed;
 *                                                    iOS applies its own rounded mask)
 *   public/splash/apple-splash-<w>x<h>.png           iOS launch images for every screen listed in
 *                                                    src/pwa/apple-splash-screens.json
 *
 * Usage: npm run generate:pwa-assets   (commit the output; it is not run during builds)
 *
 * Zero dependencies: an SVG-path flattener + anti-aliased scanline rasterizer (solid fills,
 * linear & radial gradients, evenodd/nonzero rules) + PNG & ICO encoder on top of node:zlib.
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

// ---------------------------------------------------------------------------------------
// SVG parsing
// ---------------------------------------------------------------------------------------

function attr(tag, name) {
  const match = tag.match(new RegExp(`\\b${name}="([^"]*)"`))
  return match ? match[1] : undefined
}

function parseHexColor(hex) {
  const value = hex.replace('#', '')
  const full = value.length === 3 ? [...value].map((c) => c + c).join('') : value
  return [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16))
}

function parsePercentOrNumber(val, fallback) {
  if (val === undefined) return fallback
  return val.endsWith('%') ? Number.parseFloat(val) / 100 : Number.parseFloat(val)
}

function parseGradients(source) {
  const gradients = new Map()
  const pattern = /<(linearGradient|radialGradient)\b([^>]*)>([\s\S]*?)<\/\1>/g
  for (const [, kind, openAttrs, body] of source.matchAll(pattern)) {
    const id = attr(openAttrs, 'id')
    if (!id) continue
    const units = attr(openAttrs, 'gradientUnits') || 'objectBoundingBox'
    const stops = [...body.matchAll(/<stop\b[^>]*>/g)]
      .map(([stopTag]) => ({
        offset: parsePercentOrNumber(attr(stopTag, 'offset'), 0),
        color: parseHexColor(attr(stopTag, 'stop-color') || '#000000'),
        opacity: Number.parseFloat(attr(stopTag, 'stop-opacity') ?? '1'),
      }))
      .sort((a, b) => a.offset - b.offset)

    if (kind === 'linearGradient') {
      gradients.set(id, {
        kind: 'linear',
        units,
        x1: parsePercentOrNumber(attr(openAttrs, 'x1'), 0),
        y1: parsePercentOrNumber(attr(openAttrs, 'y1'), 0),
        x2: parsePercentOrNumber(attr(openAttrs, 'x2'), 1),
        y2: parsePercentOrNumber(attr(openAttrs, 'y2'), 0),
        stops,
      })
    } else {
      gradients.set(id, {
        kind: 'radial',
        units,
        cx: parsePercentOrNumber(attr(openAttrs, 'cx'), 0.5),
        cy: parsePercentOrNumber(attr(openAttrs, 'cy'), 0.5),
        r: parsePercentOrNumber(attr(openAttrs, 'r'), 0.5),
        stops,
      })
    }
  }
  return gradients
}

function parsePaint(fill, gradients) {
  if (!fill || fill === 'none') return null
  const urlMatch = fill.match(/^url\(#([^)]+)\)$/)
  if (urlMatch) {
    const grad = gradients.get(urlMatch[1])
    if (!grad) throw new Error(`Unknown gradient "${urlMatch[1]}" in icon.svg`)
    return grad
  }
  return { kind: 'solid', color: parseHexColor(fill) }
}

function parseElements(fragment, gradients, canvasSize) {
  const elements = []
  const tagPattern = /<(rect|circle|ellipse|path)\b[^>]*>/g
  for (const [tag, name] of fragment.matchAll(tagPattern)) {
    const paint = parsePaint(attr(tag, 'fill'), gradients)
    if (!paint) continue
    const opacity =
      Number.parseFloat(attr(tag, 'opacity') ?? '1') *
      Number.parseFloat(attr(tag, 'fill-opacity') ?? '1')
    const roundedOnly = attr(tag, 'data-rounded-only') === 'true'
    const fillRule = attr(tag, 'fill-rule') === 'evenodd' ? 'evenodd' : 'nonzero'

    if (name === 'rect') {
      elements.push({
        type: 'rect',
        x: Number(attr(tag, 'x') || 0),
        y: Number(attr(tag, 'y') || 0),
        width: Number(attr(tag, 'width') || canvasSize),
        height: Number(attr(tag, 'height') || canvasSize),
        rx: Number(attr(tag, 'rx') || attr(tag, 'ry') || 0),
        paint,
        opacity,
        roundedOnly,
        fillRule,
      })
    } else if (name === 'circle') {
      const cx = Number(attr(tag, 'cx') || 0)
      const cy = Number(attr(tag, 'cy') || 0)
      const r = Number(attr(tag, 'r') || 0)
      elements.push({
        type: 'path',
        d: `M${cx - r} ${cy}A${r} ${r} 0 1 0 ${cx + r} ${cy}A${r} ${r} 0 1 0 ${cx - r} ${cy}Z`,
        paint,
        opacity,
        roundedOnly,
        fillRule,
      })
    } else if (name === 'ellipse') {
      const cx = Number(attr(tag, 'cx') || 0)
      const cy = Number(attr(tag, 'cy') || 0)
      const rx = Number(attr(tag, 'rx') || 0)
      const ry = Number(attr(tag, 'ry') || 0)
      elements.push({
        type: 'path',
        d: `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`,
        paint,
        opacity,
        roundedOnly,
        fillRule,
      })
    } else if (name === 'path') {
      elements.push({
        type: 'path',
        d: attr(tag, 'd') || '',
        paint,
        opacity,
        roundedOnly,
        fillRule,
      })
    }
  }
  return elements
}

export function parseIconSvg(source) {
  const viewBox = (attr(source.match(/<svg[^>]*>/)[0], 'viewBox') || '0 0 512 512')
    .split(/[\s,]+/)
    .map(Number)
  const size = viewBox[2]
  const gradients = parseGradients(source)
  const withoutDefs = source.replace(/<defs\b[^>]*>[\s\S]*?<\/defs>/g, '')

  const bgGroup = withoutDefs.match(/<g\b[^>]*\bid="background"[^>]*>([\s\S]*?)<\/g>/)
  const glyphGroup = withoutDefs.match(/<g\b[^>]*\bid="glyph"[^>]*>([\s\S]*?)<\/g>/)

  let backgroundElements
  let glyphElements
  if (bgGroup || glyphGroup) {
    backgroundElements = bgGroup ? parseElements(bgGroup[1], gradients, size) : []
    glyphElements = glyphGroup ? parseElements(glyphGroup[1], gradients, size) : []
  } else {
    const all = parseElements(withoutDefs, gradients, size)
    const firstRectIdx = all.findIndex((el) => el.type === 'rect')
    backgroundElements = firstRectIdx >= 0 ? [all[firstRectIdx]] : []
    glyphElements = all.filter((_, idx) => idx !== firstRectIdx)
  }

  const baseRect = backgroundElements.find((el) => el.type === 'rect')
  const cornerRadius = baseRect ? baseRect.rx : 0
  return { size, cornerRadius, backgroundElements, glyphElements }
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
    ...d.matchAll(/([MmLlHhVvCcSsQqTtAaZz])|(-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g),
  ].map((m) => m[1] ?? Number(m[2]))
  const polygons = []
  let current = []
  let x = 0
  let y = 0
  let startX = 0
  let startY = 0
  let lastCtrl = null
  let lastCmd = ''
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
    const upper = command.toUpperCase()
    switch (upper) {
      case 'M':
        closeCurrent()
        x = ox + next()
        y = oy + next()
        startX = x
        startY = y
        current.push([x, y])
        command = rel ? 'l' : 'L'
        lastCtrl = null
        break
      case 'L':
        x = ox + next()
        y = oy + next()
        current.push([x, y])
        lastCtrl = null
        break
      case 'H':
        x = ox + next()
        current.push([x, y])
        lastCtrl = null
        break
      case 'V':
        y = oy + next()
        current.push([x, y])
        lastCtrl = null
        break
      case 'C': {
        const c1 = [ox + next(), oy + next()]
        const c2 = [ox + next(), oy + next()]
        const end = [ox + next(), oy + next()]
        current.push(...flattenBezier([x, y], [c1, c2], end))
        lastCtrl = c2
        ;[x, y] = end
        break
      }
      case 'S': {
        const c1 =
          (lastCmd === 'C' || lastCmd === 'S') && lastCtrl
            ? [2 * x - lastCtrl[0], 2 * y - lastCtrl[1]]
            : [x, y]
        const c2 = [ox + next(), oy + next()]
        const end = [ox + next(), oy + next()]
        current.push(...flattenBezier([x, y], [c1, c2], end))
        lastCtrl = c2
        ;[x, y] = end
        break
      }
      case 'Q': {
        const c = [ox + next(), oy + next()]
        const end = [ox + next(), oy + next()]
        current.push(...flattenBezier([x, y], [c], end))
        lastCtrl = c
        ;[x, y] = end
        break
      }
      case 'T': {
        const c =
          (lastCmd === 'Q' || lastCmd === 'T') && lastCtrl
            ? [2 * x - lastCtrl[0], 2 * y - lastCtrl[1]]
            : [x, y]
        const end = [ox + next(), oy + next()]
        current.push(...flattenBezier([x, y], [c], end))
        lastCtrl = c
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
        lastCtrl = null
        break
      }
      case 'Z':
        x = startX
        y = startY
        closeCurrent()
        lastCtrl = null
        break
      default:
        throw new Error(`Unsupported path command "${command}" in icon.svg`)
    }
    lastCmd = upper
  }
  closeCurrent()
  return polygons
}

function roundedRectPolygon(x, y, width, height, r) {
  if (r <= 0)
    return [
      [x, y],
      [x + width, y],
      [x + width, y + height],
      [x, y + height],
    ]
  const rr = Math.min(r, width / 2, height / 2)
  return flattenPath(
    `M${x + rr} ${y}H${x + width - rr}A${rr} ${rr} 0 0 1 ${x + width} ${y + rr}` +
      `V${y + height - rr}A${rr} ${rr} 0 0 1 ${x + width - rr} ${y + height}` +
      `H${x + rr}A${rr} ${rr} 0 0 1 ${x} ${y + height - rr}` +
      `V${y + rr}A${rr} ${rr} 0 0 1 ${x + rr} ${y}Z`,
  )[0]
}

function elementPolygons(el, forceSquareRect = false) {
  if (el.type === 'rect') {
    return [roundedRectPolygon(el.x, el.y, el.width, el.height, forceSquareRect ? 0 : el.rx)]
  }
  return flattenPath(el.d)
}

// ---------------------------------------------------------------------------------------
// Rasterization & Paint Sampling
// ---------------------------------------------------------------------------------------

function sampleStops(stops, t) {
  if (t <= stops[0].offset) {
    const s = stops[0]
    return [s.color[0], s.color[1], s.color[2], s.opacity]
  }
  const last = stops[stops.length - 1]
  if (t >= last.offset) {
    return [last.color[0], last.color[1], last.color[2], last.opacity]
  }
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i]
    const b = stops[i + 1]
    if (t >= a.offset && t <= b.offset) {
      const span = b.offset - a.offset
      const f = span > 0 ? (t - a.offset) / span : 0
      return [
        a.color[0] + (b.color[0] - a.color[0]) * f,
        a.color[1] + (b.color[1] - a.color[1]) * f,
        a.color[2] + (b.color[2] - a.color[2]) * f,
        a.opacity + (b.opacity - a.opacity) * f,
      ]
    }
  }
  return [last.color[0], last.color[1], last.color[2], last.opacity]
}

function samplePaint(paint, ux, uy, bbox) {
  if (paint.kind === 'solid') {
    return [paint.color[0], paint.color[1], paint.color[2], 1]
  }
  const userCoords = paint.units === 'userSpaceOnUse'
  if (paint.kind === 'linear') {
    const x1 = userCoords ? paint.x1 : bbox.minX + paint.x1 * bbox.width
    const y1 = userCoords ? paint.y1 : bbox.minY + paint.y1 * bbox.height
    const x2 = userCoords ? paint.x2 : bbox.minX + paint.x2 * bbox.width
    const y2 = userCoords ? paint.y2 : bbox.minY + paint.y2 * bbox.height
    const dx = x2 - x1
    const dy = y2 - y1
    const len2 = dx * dx + dy * dy
    const rawT = len2 > 0 ? ((ux - x1) * dx + (uy - y1) * dy) / len2 : 0
    return sampleStops(paint.stops, Math.max(0, Math.min(1, rawT)))
  }
  const cx = userCoords ? paint.cx : bbox.minX + paint.cx * bbox.width
  const cy = userCoords ? paint.cy : bbox.minY + paint.cy * bbox.height
  const r = userCoords ? paint.r : paint.r * Math.max(bbox.width, bbox.height)
  const rawT = r > 0 ? Math.hypot(ux - cx, uy - cy) / r : 1
  return sampleStops(paint.stops, Math.max(0, Math.min(1, rawT)))
}

function computeBBox(polygons) {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const poly of polygons) {
    for (const [x, y] of poly) {
      if (x < minX) minX = x
      if (y < minY) minY = y
      if (x > maxX) maxX = x
      if (y > maxY) maxY = y
    }
  }
  return { minX, minY, width: Math.max(1e-6, maxX - minX), height: Math.max(1e-6, maxY - minY) }
}

/** Anti-aliased coverage (0..1 per pixel) for polygons in pixel space. */
function rasterize(polygons, width, height, { fillRule = 'nonzero', subsamples = 5 } = {}) {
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
  const weight = 1 / subsamples
  const firstRow = Math.max(0, Math.floor(minY))
  const lastRow = Math.min(height - 1, Math.ceil(maxY))

  for (let py = firstRow; py <= lastRow; py++) {
    const rowOffset = py * width
    for (let s = 0; s < subsamples; s++) {
      const yc = py + (s + 0.5) / subsamples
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
        const inside = fillRule === 'evenodd' ? (winding & 1) !== 0 : winding !== 0
        if (!inside) continue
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

function blendPixel(pixels, o, r, g, b, srcAlpha) {
  const dstAlpha = pixels[o + 3] / 255
  const outAlpha = srcAlpha + dstAlpha * (1 - srcAlpha)
  if (outAlpha <= 0) return
  pixels[o] = (r * srcAlpha + pixels[o] * dstAlpha * (1 - srcAlpha)) / outAlpha
  pixels[o + 1] = (g * srcAlpha + pixels[o + 1] * dstAlpha * (1 - srcAlpha)) / outAlpha
  pixels[o + 2] = (b * srcAlpha + pixels[o + 2] * dstAlpha * (1 - srcAlpha)) / outAlpha
  pixels[o + 3] = outAlpha * 255
}

function paintElement(pixels, coverage, width, height, el, bbox, toUserCoords) {
  for (let py = 0; py < height; py++) {
    const row = py * width
    for (let px = 0; px < width; px++) {
      const cov = coverage[row + px]
      if (cov <= 0) continue
      const [ux, uy] = toUserCoords(px + 0.5, py + 0.5)
      const [r, g, b, paintAlpha] = samplePaint(el.paint, ux, uy, bbox)
      const alpha = Math.min(1, cov) * el.opacity * paintAlpha
      if (alpha <= 0) continue
      blendPixel(pixels, (row + px) * 4, r, g, b, alpha)
    }
  }
}

/**
 * Render the icon at `size`×`size` pixels.
 * @param {'rounded' | 'full-bleed' | 'maskable'} shape
 *   rounded    keeps the SVG's corner radius (manifest "any", favicon, launch images)
 *   full-bleed fills the whole square (Apple touch icons; iOS applies its own mask)
 *   maskable   full-bleed with the glyph shrunk into the circular safe zone (Android)
 */
export function renderIcon(icon, size, shape) {
  const scale = size / icon.size
  const subsamples = size <= 64 ? 8 : 5
  const pixels = new Uint8ClampedArray(size * size * 4)
  const center = icon.size / 2
  const glyphScale = shape === 'maskable' ? MASKABLE_GLYPH_SCALE : 1

  // 1. Background layers rendered cleanly onto an opaque square first, then corner-masked for 'rounded'.
  const bgToPixels = (poly) => poly.map(([px, py]) => [px * scale, py * scale])
  const bgToUser = (px, py) => [px / scale, py / scale]

  for (const el of icon.backgroundElements) {
    if (shape !== 'rounded' && el.roundedOnly) continue
    // Render background rects square first so stacked gradients never fringe along the rounded corners.
    const userPolys = elementPolygons(el, el.type === 'rect')
    const bbox = computeBBox(userPolys)
    const coverage = rasterize(userPolys.map(bgToPixels), size, size, {
      fillRule: el.fillRule,
      subsamples,
    })
    paintElement(pixels, coverage, size, size, el, bbox, bgToUser)
  }

  if (shape === 'rounded' && icon.cornerRadius > 0) {
    const clipRect = roundedRectPolygon(0, 0, size, size, icon.cornerRadius * scale)
    const mask = rasterize([clipRect], size, size, { subsamples })
    for (let i = 0; i < mask.length; i++) {
      pixels[i * 4 + 3] = Math.round(pixels[i * 4 + 3] * Math.min(1, mask[i]))
    }
  }

  // 2. Foreground glyph layers (scaled inward for maskable icons).
  const glyphToPixels = (poly) =>
    poly.map(([px, py]) => [
      (center + (px - center) * glyphScale) * scale,
      (center + (py - center) * glyphScale) * scale,
    ])
  const glyphToUser = (px, py) => [
    center + (px / scale - center) / glyphScale,
    center + (py / scale - center) / glyphScale,
  ]

  for (const el of icon.glyphElements) {
    if (shape !== 'rounded' && el.roundedOnly) continue
    const userPolys = elementPolygons(el)
    const bbox = computeBBox(userPolys)
    const coverage = rasterize(userPolys.map(glyphToPixels), size, size, {
      fillRule: el.fillRule,
      subsamples,
    })
    paintElement(pixels, coverage, size, size, el, bbox, glyphToUser)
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
// PNG & ICO encoding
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
export function encodePng(pixels, width, height) {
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

/** Encode a 32-bit BGRA BMP DIB frame (bottom-up + 1-bit AND mask) for maximum ICO compatibility. */
function encodeIcoBmp(pixels, size) {
  const andRowBytes = Math.ceil(size / 32) * 4
  const xorBytes = size * size * 4
  const andBytes = andRowBytes * size
  const header = Buffer.alloc(40)
  header.writeUInt32LE(40, 0) // biSize
  header.writeInt32LE(size, 4) // biWidth
  header.writeInt32LE(size * 2, 8) // biHeight (XOR + AND masks combined)
  header.writeUInt16LE(1, 12) // biPlanes
  header.writeUInt16LE(32, 14) // biBitCount
  header.writeUInt32LE(0, 16) // BI_RGB
  header.writeUInt32LE(xorBytes + andBytes, 20) // biSizeImage

  const xor = Buffer.alloc(xorBytes)
  const and = Buffer.alloc(andBytes)
  for (let y = 0; y < size; y++) {
    const srcY = size - 1 - y
    for (let x = 0; x < size; x++) {
      const s = (srcY * size + x) * 4
      const d = (y * size + x) * 4
      xor[d] = pixels[s + 2] // B
      xor[d + 1] = pixels[s + 1] // G
      xor[d + 2] = pixels[s] // R
      xor[d + 3] = pixels[s + 3] // A
      if (pixels[s + 3] === 0) {
        and[y * andRowBytes + (x >> 3)] |= 0x80 >> (x & 7)
      }
    }
  }
  return Buffer.concat([header, xor, and])
}

/** Package multiple square icon frames into a single Windows/browser `.ico` container. */
function encodeIco(frames) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2) // ICONDIR type = ICO
  header.writeUInt16LE(frames.length, 4)

  const dir = Buffer.alloc(frames.length * 16)
  let offset = 6 + dir.length
  const payloads = frames.map(({ size, data }, idx) => {
    const o = idx * 16
    dir[o] = size >= 256 ? 0 : size
    dir[o + 1] = size >= 256 ? 0 : size
    dir[o + 2] = 0
    dir[o + 3] = 0
    dir.writeUInt16LE(1, o + 4)
    dir.writeUInt16LE(32, o + 6)
    dir.writeUInt32LE(data.length, o + 8)
    dir.writeUInt32LE(offset, o + 12)
    offset += data.length
    return data
  })
  return Buffer.concat([header, dir, ...payloads])
}

// ---------------------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------------------

function writePng(relativePath, pixels, width, height) {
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
  for (const el of icon.glyphElements) {
    for (const poly of elementPolygons(el)) {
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

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMain) {
  const icon = parseIconSvg(fs.readFileSync(path.join(PUBLIC_DIR, 'icon.svg'), 'utf8'))
  const screens = JSON.parse(fs.readFileSync(SPLASH_CONFIG, 'utf8')).screens

  console.log('Generating favicon & PWA icons from public/icon.svg')
  warnIfOutsideMaskableSafeZone(icon)

  const icoFrames = [
    { size: 16, data: encodeIcoBmp(renderIcon(icon, 16, 'rounded'), 16) },
    { size: 32, data: encodeIcoBmp(renderIcon(icon, 32, 'rounded'), 32) },
    { size: 48, data: encodePng(renderIcon(icon, 48, 'rounded'), 48, 48) },
  ]
  const icoBuffer = encodeIco(icoFrames)
  fs.writeFileSync(path.join(PUBLIC_DIR, 'favicon.ico'), icoBuffer)
  console.log(`  ${'favicon.ico'.padEnd(44)} 16/32/48  ${(icoBuffer.length / 1024).toFixed(1)} KB`)

  for (const size of [192, 512]) {
    writePng(`icon-${size}.png`, renderIcon(icon, size, 'rounded'), size, size)
    writePng(`icon-maskable-${size}.png`, renderIcon(icon, size, 'maskable'), size, size)
  }
  writePng('apple-touch-icon.png', renderIcon(icon, 180, 'full-bleed'), 180, 180)
  for (const size of [167, 152]) {
    writePng(`apple-touch-icon-${size}.png`, renderIcon(icon, size, 'full-bleed'), size, size)
  }

  console.log('Generating iOS launch images')
  fs.rmSync(path.join(PUBLIC_DIR, 'splash'), { recursive: true, force: true })
  for (const screen of screens) {
    const w = screen.width * screen.ratio
    const h = screen.height * screen.ratio
    writePng(`splash/apple-splash-${w}x${h}.png`, renderSplash(icon, w, h), w, h)
    if (screen.landscape) {
      writePng(`splash/apple-splash-${h}x${w}.png`, renderSplash(icon, h, w), h, w)
    }
  }
}
