// raster.ts: the small character, lit as a solid. Beside the message box a mod may draw boxes and
// text alone, but a box may be a pixel high and any color, so each frame is traced here (one ray a
// sample, analytic solids, soft joins) and handed over as rows of evenly colored runs.
import { buildBody, type Body, type Eye, type Pose, type Solid } from './body'
import type { Look } from '../types'

/** Pixels to a unit of the model. */
export const SCALE = 1.3
/** The frame's size in pixels; the feet stand at its middle, `FOOT` pixels up from its bottom. */
export const WIDE = 130
export const TALL = 130
export const FOOT = 21

export type Frame = { rgba: Float32Array }
type Vec = readonly [number, number, number]
const unit = (v: Vec): Vec => {
  const l = Math.hypot(v[0], v[1], v[2])
  return [v[0] / l, v[1] / l, v[2] / l]
}
const LIGHT = unit([-0.5, 0.72, 0.62])
const HALF = unit([LIGHT[0], LIGHT[1], LIGHT[2] + 1])
const clamp = (v: number, lo = 0, hi = 1): number => (v < lo ? lo : v > hi ? hi : v)
const mix = (a: number, b: number, t: number): number => a + (b - a) * t

type Ready = Solid & { cos: number; sin: number; left: number; right: number; low: number; high: number }
const ready = (s: Solid): Ready => {
  const reach = Math.max(s.a, s.b) * (s.n > 2 ? 1.42 : 1) + 1
  return { ...s, cos: Math.cos(s.roll), sin: Math.sin(s.roll), left: s.x - reach, right: s.x + reach, low: s.y - reach, high: s.y + reach }
}

/** Where a ray toward -z meets a solid: depth and normal into `out`, or false. */
function meet(s: Ready, x: number, y: number, out: number[]): boolean {
  if (x < s.left || x > s.right || y < s.low || y > s.high) return false
  const dx = x - s.x, dy = y - s.y
  let u = (dx * s.cos + dy * s.sin) / s.a
  const v = (-dx * s.sin + dy * s.cos) / s.b
  if (v < -1 || v > 1) return false
  const narrow = 1 - s.taper * (v * 0.5 + 0.5)
  u /= narrow
  const au = Math.abs(u), av = Math.abs(v), n = s.n
  const f = n === 2 ? u * u + v * v : au ** n + av ** n
  if (f >= 1) return false
  const w = n === 2 ? Math.sqrt(1 - f) : (1 - f) ** (1 / n)
  const nu = (n === 2 ? u : Math.sign(u) * au ** (n - 1)) / (s.a * narrow)
  const nv = (n === 2 ? v : Math.sign(v) * av ** (n - 1)) / s.b + (nu * u * s.taper * s.a) / (2 * s.b)
  const nz = Math.max(n === 2 ? w : w ** (n - 1), 0.02) / s.c
  const l = 1 / Math.hypot(nu, nv, nz)
  out[0] = s.z + w * s.c
  out[1] = (nu * s.cos - nv * s.sin) * l
  out[2] = (nu * s.sin + nv * s.cos) * l
  out[3] = nz * l
  return true
}

/** Depth within which two solids melt into each other. */
const SOFT = 3.2

/** How far inside (negative) or outside a rounded stroke from (ax,ay) to (bx,by). */
function capsule(x: number, y: number, ax: number, ay: number, bx: number, by: number, r: number): number {
  const px = x - ax, py = y - ay, dx = bx - ax, dy = by - ay
  const h = clamp((px * dx + py * dy) / (dx * dx + dy * dy || 1))
  return Math.hypot(px - dx * h, py - dy * h) - r
}

const ellipse = (x: number, y: number, rx: number, ry: number): number => (Math.hypot(x / rx, y / ry) - 1) * Math.min(rx, ry)

/** Where a feature `fx` across the face shows once the head has turned, and how narrow it looks. */
export function across(fx: number, yaw: number): [number, number] {
  const R = 19, at = Math.asin(clamp(fx / R, -1, 1)), turned = at + yaw * 0.62
  return [R * Math.sin(turned), Math.max(0.15, Math.cos(turned) / Math.max(0.3, Math.cos(at)))]
}

function eyeInk(kind: Eye, open: number, x: number, y: number, side: number, pose: Pose, t: number, isScreen: boolean): number {
  if (kind === 'swirl') {
    const r = Math.hypot(x, y)
    if (r > 4.7) return 9
    const turns = r / 2.05 - (Math.atan2(y, x) * side) / (2 * Math.PI) + t * 1.1
    return Math.max(Math.abs(turns - Math.floor(turns) - 0.5) * 2.05 - 0.55, r - 4.5)
  }
  if (kind === 'smile') return y < -1.9 ? 9 : Math.abs(Math.hypot(x, (y + 1.9) * 1.05) - 3.5) - 0.85
  if (kind === 'shut' || open < 0.16) return y > 1.6 ? 9 : Math.abs(Math.hypot(x, (y - 1.6) * 1.05) - 3.4) - 0.75
  const tall = 4.3 * Math.max(1, open)
  const shape = isScreen ? capsule(x, y, 0, 2.6 - tall, 0, tall - 2.6, 2.6 * Math.max(1, open * 0.96)) : ellipse(x, y, 3.3 * Math.max(1, open * 0.96), tall)
  // A lid comes down from above, slanted with the brow.
  return open >= 1 ? shape : Math.max(shape, y - tall * (2 * open - 1) - x * side * -pose.browTilt * 0.9)
}

/** Paints the face's features over the shaded color at one sample. `c` is changed in place. */
function face(body: Body, pose: Pose, t: number, x: number, y: number, c: number[]): void {
  const f = body.face
  const co = Math.cos(-f.roll), si = Math.sin(-f.roll)
  const u = ((x - f.x) * co - (y - f.y) * si) / f.scale, v = ((x - f.x) * si + (y - f.y) * co) / f.scale
  if (Math.abs(u) > 21 || v > 14 || v < -14) return
  const fine = f.scale * SCALE
  const over = (d: number, r: number, g: number, b: number, alpha = 1): void => {
    const k = clamp(0.5 - d * fine) * alpha
    if (k <= 0) return
    c[0] = mix(c[0]!, r, k); c[1] = mix(c[1]!, g, k); c[2] = mix(c[2]!, b, k)
  }
  const [ir, ig, ib] = f.ink
  for (const side of [-1, 1]) {
    const [cheekX, cheekW] = across(side * (f.gap + 5), f.yaw)
    if (pose.blush > 0) {
      const d = Math.hypot((u - cheekX) / (3.6 * cheekW), (v + 4.6) / 2.3)
      if (d < 1) over(-1, f.blush[0], f.blush[1], f.blush[2], pose.blush * 0.62 * (1 - d * d))
    }
    const [ex, ew] = across(side * f.gap, f.yaw)
    const eu = (u - ex) / ew - pose.lookX * 0.9, ev = v - pose.lookY * 0.9
    if (Math.abs(eu) < 6 && Math.abs(ev) < 7) {
      const d = eyeInk(pose.eye, pose.open, eu, ev, side, pose, t, f.isScreen)
      if (f.isScreen && d < 4.5) over(-1, ir, ig, ib, 0.5 * clamp(1 - d / 4.5) ** 2)
      over(d * ew, ir, ig, ib)
      if (f.isScreen && d < 0) over(-1, 255, 255, 255, clamp(-d * 0.4, 0, 0.6))
      if (pose.eye === 'dot' && !f.isScreen && d < 0.3 && pose.open > 0.6) {
        over(-1, f.blush[0], f.blush[1], f.blush[2], 0.5 * clamp((-ev - 0.4) / 3.4) * clamp(0.5 - d))
        over(Math.hypot(eu + 1.05, ev - 1.5) - 1.4, 255, 255, 255, 0.98)
        over(Math.hypot(eu - 1.15, ev + 1.7) - 0.7, 255, 255, 255, 0.75)
      }
    }
    if (pose.eye === 'dot' && pose.open < 0.8 && pose.open >= 0.16) {
      // The heavy lid itself, a line where it cuts the eye.
      const lid = 4.3 * (2 * pose.open - 1), slant = -pose.browTilt * 0.9
      over(capsule(eu, ev, -3.4, lid - 3.4 * side * slant, 3.4, lid + 3.4 * side * slant, 0.6) * ew, ir, ig, ib)
    }
    if (pose.brow > 0) {
      const bx = (u - ex) / ew, by = v - pose.brow - 0.6, lean = pose.browTilt * 3.1
      over(capsule(bx * side, by, -3, lean, 3, -lean, 0.85) * ew, ir, ig, ib, f.isScreen ? 1 : 0.88)
    }
  }
  // The mouth: a line that curls, or an opening under (or over) it.
  const [mx, mw] = across(0, f.yaw)
  const m = (u - mx) / mw, wide = 4 + Math.abs(pose.mouth) * 1.2
  const base = v + 6.4
  const curl = pose.mouth * ((m * m) / (wide * wide)) * 2.6 - pose.mouth * 1.1 + pose.wave * Math.sin(m * 1.75) * 0.95
  if (pose.gape > 0.06) {
    const gw = 2.4 + pose.gape * 2.6 + Math.max(0, pose.mouth) * 0.9, room = 1 - (m * m) / (gw * gw)
    if (room > -0.2) {
      const deep = pose.gape * 7.2 * Math.sqrt(Math.max(0, room))
      const line = base - curl
      const d = pose.mouth >= 0 ? Math.max(line - 0.4, -line - deep) : Math.max(-line - 0.4, line - deep)
      over(Math.max(d, (Math.abs(m) - gw) * 0.9), f.isScreen ? ir : 96, f.isScreen ? ig : 32, f.isScreen ? ib : 44)
      if (!f.isScreen && pose.mouth >= 0) over(Math.max(d + 0.5, Math.hypot(m, (line + deep + 0.4) * 1.1) - 2.3), 255, 122, 122)
    }
  } else if (Math.abs(m) < wide + 1) over(Math.max(Math.abs(base - curl) - 0.72, Math.abs(m) - wide), ir, ig, ib)
  if (pose.sweat > 0) {
    const [sx] = across(f.gap + 7.4, f.yaw)
    const slide = (t * 0.6) % 1, dy = v - 8 + slide * 5 * pose.sweat, dx = u - sx
    const d = Math.min(Math.hypot(dx, dy) - 1.9, Math.max(Math.abs(dx) - Math.max(0, (4 - dy) * 0.46), dy - 4, -dy))
    over(d, 140, 208, 255, 0.95)
    over(Math.hypot(dx + 0.6, dy - 0.3) - 0.6, 255, 255, 255, 0.9)
  }
}

/** Toward the light across the picture, in pixels: a nearer solid at one of these throws its shadow here. */
const SHADOW = [[-1, 1], [-1, 4], [-4, 4], [-3, 7]] as const

/** Where in a pixel on an outline its four rays go: no two in one row or column, so a level edge gets four steps too. */
const RAYS = [[0.375, 0.125], [0.875, 0.375], [0.125, 0.625], [0.625, 0.875]] as const, MIDDLE = [[0.5, 0.5]] as const

type Point = { z: number; id: number; r: number; g: number; b: number }

/** The solid nearest to the viewer at (x, y), molded into its neighbors and lit, or false. */
function shade(solids: readonly Ready[], body: Body, pose: Pose, t: number, x: number, y: number, hit: number[], c: number[], out: Point, dark: number): boolean {
  let z = -1e9, id = -1, nx = 0, ny = 0, nz = 0, cr = 0, cg = 0, cb = 0, gloss = 0, glow = 0, weight = 0
  for (let i = 0; i < solids.length; i++) {
    const s = solids[i]!
    if (!meet(s, x, y, hit)) continue
    const d = hit[0]!
    if (d < z - SOFT) continue
    // The nearer solid wins; within SOFT of each other the two blend, so joints look molded.
    const w = d > z ? 1 : (1 - (z - d) / SOFT) ** 2
    const keep = d > z ? (d - z >= SOFT ? 0 : (1 - (d - z) / SOFT) ** 2) : 1
    nx = nx * keep + hit[1]! * w; ny = ny * keep + hit[2]! * w; nz = nz * keep + hit[3]! * w
    cr = cr * keep + s.color[0] * w; cg = cg * keep + s.color[1] * w; cb = cb * keep + s.color[2] * w
    gloss = gloss * keep + s.gloss * w; glow = glow * keep + (s.glow ? w : 0); weight = weight * keep + w
    if (d > z) { z = d; id = i }
  }
  if (weight === 0) return false
  const l = 1 / Math.hypot(nx, ny, nz)
  nx *= l; ny *= l; nz *= l
  cr /= weight; cg /= weight; cb /= weight; gloss /= weight; glow /= weight
  const lit = clamp((nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) * 0.62 + 0.42 - dark)
  const tone = mix(mix(0.56, 1.05, lit * lit * (3 - 2 * lit)), 1.06, glow * 0.7)
  const cool = 1 - tone
  const rim = (1 - nz) ** 3 * (nx > 0 ? 0.34 : 0.12) * (0.4 + 0.6 * clamp(ny + 0.5))
  const shine = Math.max(0, nx * HALF[0] + ny * HALF[1] + nz * HALF[2]) ** (18 + gloss * 40) * (0.12 + gloss * 0.5) * (1 - dark * 2)
  c[0] = cr * tone * (1 - cool * 0.1); c[1] = cg * tone * (1 - cool * 0.22); c[2] = cb * tone * (1 + cool * 0.28)
  const { joint } = solids[id]!
  if (!solids[id]!.isThing && (joint === 'head' || (body.face.isBody && joint === 'body'))) face(body, pose, t, x, y, c)
  const lift = rim * 150 + shine * 235
  out.z = z; out.id = id
  out.r = Math.min(255, c[0]! + lift); out.g = Math.min(255, c[1]! + lift); out.b = Math.min(255, c[2]! + lift)
  return true
}

/**
 * Traces one frame. Colors are premultiplied sums over the samples, 0 to 255, alpha 0 to 1. One ray
 * for each pixel finds what is where; only pixels on an outline take four. `isGrounded` lays a
 * soft shadow under the feet.
 */
export function trace(look: Look, pose: Pose, t: number, isGrounded = true): Frame {
  const body = buildBody(look, pose)
  const solids = body.solids.map(ready)
  const rgba = new Float32Array(WIDE * TALL * 4), depth = new Float32Array(WIDE * TALL).fill(-1e9), ids = new Int16Array(WIDE * TALL).fill(-1)
  const hit = [0, 0, 0, 0], c = [0, 0, 0], p: Point = { z: 0, id: 0, r: 0, g: 0, b: 0 }
  // From the model to columns and rows of the frame, and back.
  const colOf = (x: number): number => x * SCALE + WIDE / 2, rowOf = (y: number): number => y * SCALE + FOOT
  const xOf = (col: number): number => (col - WIDE / 2) / SCALE, yOf = (row: number): number => (row - FOOT) / SCALE
  const left = Math.max(0, Math.floor(colOf(Math.min(...solids.map(s => s.left)))))
  const right = Math.min(WIDE, Math.ceil(colOf(Math.max(...solids.map(s => s.right)))))
  const low = Math.max(0, Math.floor(rowOf(Math.min(...solids.map(s => s.low)))))
  const high = Math.min(TALL, Math.ceil(rowOf(Math.max(...solids.map(s => s.high)))))
  const rows = Array.from({ length: high }, (_, row) => solids.map((s, i) => ({ s, i })).filter(({ s }) => s.high > yOf(row) && s.low < yOf(row + 1)))
  for (let row = low; row < high; row++) for (const { s, i } of rows[row]!) {
    const y = yOf(row + 0.5)
    for (let col = Math.max(left, Math.floor(colOf(s.left))); col < Math.min(right, Math.ceil(colOf(s.right))); col++) {
      if (!meet(s, xOf(col + 0.5), y, hit)) continue
      const at = row * WIDE + col
      if (hit[0]! > depth[at]!) { depth[at] = hit[0]!; ids[at] = i }
    }
  }
  /** Whether two neighbors show different things that do not melt into each other. */
  const differs = (at: number, n: number): boolean => {
    const a = ids[at]!, b = ids[n] ?? -1
    return a !== b && !(a >= 0 && b >= 0 && Math.abs(depth[n]! - depth[at]!) < SOFT)
  }
  for (let row = low; row < high; row++) {
    const here = rows[row]!.map(({ s }) => s)
    for (let col = left; col < right; col++) {
      const at = row * WIDE + col, id = ids[at]!, z = depth[at]!
      const isEdge = differs(at, at - 1) || differs(at, at + 1) || differs(at, at - WIDE) || differs(at, at + WIDE)
      if (id < 0 && !isEdge) continue
      let dark = 0
      if (id >= 0) for (const [dx, dy] of SHADOW) { const n = (row + dy) * WIDE + col + dx, over = (depth[n] ?? -1e9) - z; if (over > SOFT * 0.8 && over < 22) dark += 0.075 }
      const rays = isEdge ? RAYS : MIDDLE
      let r = 0, g = 0, b = 0, alpha = 0
      for (const [across, up] of rays) {
        if (!shade(here, body, pose, t, xOf(col + across), yOf(row + up), hit, c, p, dark)) continue
        r += p.r; g += p.g; b += p.b
        alpha++
      }
      if (alpha === 0) continue
      const i = ((TALL - 1 - row) * WIDE + col) * 4, all = rays.length
      rgba[i] = r / all; rgba[i + 1] = g / all; rgba[i + 2] = b / all; rgba[i + 3] = alpha / all
    }
  }
  if (isGrounded) {
    const high = clamp(1 - pose.lift / 12, 0.4), wide = 23 * high
    for (let row = FOOT - 5; row < FOOT + 3; row++) for (let col = 0; col < WIDE; col++) {
      const i = ((TALL - 1 - row) * WIDE + col) * 4, x = xOf(col + 0.5), down = (yOf(row + 0.5) + 0.6) / 3.4
      const far = Math.min(Math.hypot(x / wide, down), pose.prop === 'friend' ? Math.hypot((x - pose.side * 37) / 9, down) : 9)
      const under = Math.round(clamp(1.15 - far) * 4) * 0.075 * high
      if (under <= 0 || rgba[i + 3]! >= 1) continue
      rgba[i + 3] = rgba[i + 3]! + under * (1 - rgba[i + 3]!)
    }
  }
  return { rgba }
}

/** One pixel row of the frame: `x` where it starts, then runs of `[pixels, color]`; '' is a gap. */
export type Strip = { y: number; x: number; runs: [number, string][] }

const two = (v: number): string => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')
/** The most runs one frame may take: a drawing over 100,000 characters is refused, and a run takes about 65. */
export const RUNS_MAX = 1240

type Run = { n: number; r: number; g: number; b: number; a: number; next: Run | null; before: Run | null; cost: number }

/** What it costs to show a run and the next one in one color, as squared error. */
const costOf = (p: Run): number => {
  const q = p.next
  return q === null || q.a !== p.a || p.a === 0 ? Infinity : ((p.n * q.n) / (p.n + q.n)) * ((p.r - q.r) ** 2 + (p.g - q.g) ** 2 + (p.b - q.b) ** 2)
}

/**
 * The frame as rows of runs. The two neighbors that differ least melt together, over and over, until
 * `most` runs are left, so edges and eyes keep their pixels and even skin gives them up. Pixels
 * `isShown` denies are left out.
 */
export function toStrips(frame: Frame, isShown: (x: number, y: number) => boolean = () => true, most = RUNS_MAX): Strip[] {
  const { rgba } = frame
  const rows: { y: number; x: number; first: Run }[] = []
  // Pairs wait in shelves by the size of their cost, cheapest shelf first: near enough to sorted, and quick.
  const shelves: Run[][] = Array.from({ length: 64 }, () => [])
  const shelfOf = (cost: number): number => Math.min(63, Math.floor(Math.log2(cost + 1) * 4))
  const shelve = (p: Run, least: number): void => { p.cost = costOf(p); if (p.cost < Infinity) shelves[Math.max(least, shelfOf(p.cost))]!.push(p) }
  let count = 0
  for (let y = 0; y < TALL; y++) {
    let first: Run | null = null, last: Run | null = null, x0 = -1
    for (let x = 0; x < WIDE; x++) {
      const i = (y * WIDE + x) * 4, a = rgba[i + 3]! > 0.04 && isShown(x, y) ? rgba[i + 3]! : 0
      if (a === 0 && last === null) continue
      if (a === 0 && last?.a === 0) { last.n++; continue }
      const run: Run = a === 0 ? { n: 1, r: 0, g: 0, b: 0, a, next: null, before: last, cost: 0 } : { n: 1, r: rgba[i]! / a, g: rgba[i + 1]! / a, b: rgba[i + 2]! / a, a, next: null, before: last, cost: 0 }
      if (last === null) { first = run; x0 = x } else last.next = run
      last = run
      count++
    }
    if (last?.a === 0 && last.before) { last.before.next = null; count-- }
    if (first === null) continue
    rows.push({ y, x: x0, first })
    count++
    for (let p: Run | null = first; p; p = p.next) shelve(p, 0)
  }
  // The first shelves hold what no eye can tell apart, so those always melt.
  for (let at = 0; at < 64 && (at < 7 || count > most); at++) {
    const shelf = shelves[at]!
    for (let i = 0; i < shelf.length && (at < 7 || count > most); i++) {
      const p = shelf[i]!, q = p.next
      // Melted away since it was shelved, or changed: then it waits on a later shelf.
      if (p.n === 0 || q === null || shelfOf(p.cost) > at) continue
      const n = p.n + q.n
      p.r = (p.r * p.n + q.r * q.n) / n; p.g = (p.g * p.n + q.g * q.n) / n; p.b = (p.b * p.n + q.b * q.n) / n
      p.n = n; p.next = q.next; q.n = 0
      if (q.next) q.next.before = p
      count--
      shelve(p, at)
      if (p.before) shelve(p.before, at)
    }
  }
  const color = ({ r, g, b, a }: Run): string => (a === 0 ? '' : `#${two(r)}${two(g)}${two(b)}${a > 0.98 ? '' : two(a * 255)}`)
  return rows.map(({ y, x, first }) => {
    const runs: [number, string][] = []
    for (let p: Run | null = first; p; p = p.next) runs.push([p.n, color(p)])
    return { y, x, runs }
  })
}
