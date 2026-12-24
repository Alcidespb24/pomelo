// walker.ts: the companion on the message box. Runs on the drawing side as a Client: it reads the
// shapes under it, walks the box's top edge where no text is in the way, and can be stroked, picked
// up and thrown. Its mood comes in as props; nothing done to it here ever changes that mood.
import type { Beneath, ClientPointerEvent, ClientSurface, RenderElement } from 'claude-code'

import type { Look, Mood } from '../types'
import { atWork, between, flying, GAIT, held, landed, petted, stand, walk, type Doing, type Pose } from './body'
import { FOOT, SCALE, TALL, toStrips, trace, WIDE, type Frame, type Strip } from './raster'

export type WalkerProps = { look: Look; name: string; mood: Mood; reason: string; since: number; act: Doing; isCorner: boolean; gutter: number }

// shortcut: a cell of the desktop's monospaced font at its standard size; another font draws the
// figure a few percent wider or narrower, and the surface has no way to ask.
export const CELL_W = 7.8, CELL_H = 16
/** The figure's room around its feet. */
const HALF = 35, HEAD = 84
/** The line under its feet beside the box, where its mood is written; and how far under the hand it hangs. */
const LINE = 17, HANG = 60
const TICK = 50
const GRAVITY = 1700

type Mode = 'stand' | 'walk' | 'held' | 'air' | 'landed'
type Rect = { l: number; t: number; r: number; b: number }
type Ground = { floor: number[]; isFree: boolean[]; words: Rect[]; walls: Rect[]; ledge: [number, number] | null; home: number; height: number }

export type Sim = {
  props: WalkerProps
  /** Milliseconds ticked, and when the present mode and mood began. */
  t: number
  at: number
  moodAt: number
  mode: Mode
  /** The feet, in pixels from the region's top left; NaN until it has been placed. */
  x: number
  y: number
  vx: number
  vy: number
  dir: -1 | 1
  target: number
  /** In a leap of its own, the height above which it moves across, and what pulls it down; NaN when thrown. */
  clear: number
  pull: number
  legs: number
  phase: number
  nextAt: number
  isHurt: boolean
  labelUntil: number
  petUntil: number
  isHovered: boolean
  /** `dx`, `dy`: how far the hand is from where it holds it; they shrink to nothing. */
  grab: { x: number; y: number; isDrag: boolean; lastX: number; lastY: number; dx: number; dy: number } | null
  clickAt: number
  stroke: { x: number; dir: number; turns: number; at: number }
  ground: Ground | null
  seen: readonly Beneath[] | null
  size: string
  stop: (() => void) | null
  wasStill: boolean | null
  drawnAt: number
  seed: number
  /** Seconds it has moved by itself. It stirs for a moment, then holds still, so this runs in bursts. */
  life: number
  stirAt: number
  stirEnd: number
  blinkAt: number
  blinkNext: number
  /** What it is seen doing, at least for a moment even when the step was over at once. */
  doing: Doing
  doingAt: number
  /** The last pose drawn; and the one it is coming from since `tag` changed. */
  pose: Pose | null
  from: Pose | null
  fromAt: number
  tag: string
  /** Where the pointer is, seen from its eyes, and how far the eyes have followed. */
  gaze: { x: number; y: number; until: number }
  eye: { x: number; y: number }
}

const STEP = 4
const overlaps = (r: Rect, l: number, t: number, rr: number, b: number): boolean => r.l < rr && r.r > l && r.t < b && r.b > t
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))

/** Reads the shapes beneath: how high the floor is along the width, and where a figure hides no text. */
export function survey(beneath: readonly Beneath[], width: number, height: number, gutter: number): Ground {
  const all = beneath.map(b => ({ kind: b.kind, l: b.x * CELL_W, t: b.y * CELL_H, r: (b.x + b.columns) * CELL_W, b: (b.y + b.rows) * CELL_H }))
  const words = all.filter(r => r.kind === 'conversation')
  // What reaches the region's top is where a float gets cut off: a ceiling, not something to stand on.
  const walls = all.filter(r => r.kind === 'interface' && r.t > 1), roofs = all.filter(r => r.kind === 'interface' && r.t <= 1)
  const n = Math.max(1, Math.ceil(width / STEP))
  const floor: number[] = []
  for (let i = 0; i < n; i++) {
    const x = (i + 0.5) * STEP
    const here = walls.filter(r => r.l <= x && r.r > x)
    let y = height
    for (let isMoving = true; isMoving;) {
      isMoving = false
      for (const r of here) if (r.t < y - 0.5 && r.b >= y - (y === height ? 5 * CELL_H : 6)) { y = r.t; isMoving = true }
    }
    floor.push(y === height ? height - LINE : y)
  }
  // The message box is the widest level stretch that stands above the foot line.
  let ledge: [number, number] | null = null
  for (let i = 0; i < n;) {
    let j = i
    while (j < n && Math.abs(floor[j]! - floor[i]!) <= 2) j++
    if (floor[i]! < height - LINE - 8 && (!ledge || j - i > (ledge[1] - ledge[0]) / STEP)) ledge = [i * STEP, j * STEP]
    i = j
  }
  const isFree = floor.map((y, i) => {
    const x = (i + 0.5) * STEP
    return x > HALF && x < width - HALF && y - HEAD > 0 && !words.some(r => overlaps(r, x - HALF, y - HEAD, x + HALF, y)) && !walls.some(r => overlaps(r, x - HALF + 6, y - HEAD, x + HALF - 6, y - 2)) && !roofs.some(r => overlaps(r, x - HALF, y - HEAD, x + HALF, y))
  })
  const edge = ledge ? ledge[1] : width - gutter * CELL_W
  const room = width - edge
  const g: Ground = { floor, isFree, words, walls: [...walls, ...roofs], ledge, home: NaN, height }
  if (room >= 2 * HALF + 8) g.home = edge + Math.min(room / 2, HALF + 16)
  else if (ledge) {
    // On the box itself it keeps clear of the text, as near to the corner as it can.
    const corner = Math.max(ledge[0] + HALF, ledge[1] - HALF - 12), spot = nearestFree(g, corner)
    g.home = Number.isNaN(spot) || freeAt(g, corner) ? corner : spot
  }
  return g
}

const cellOf = (g: Ground, x: number): number => clamp(Math.floor(x / STEP), 0, g.floor.length - 1)
const floorAt = (g: Ground, x: number): number => g.floor[cellOf(g, x)]!
const freeAt = (g: Ground, x: number): boolean => g.isFree[cellOf(g, x)]!

/** The stretch around x where it can walk level and hides nothing. */
function stretch(g: Ground, x: number): [number, number] {
  const at = cellOf(g, x), y = g.floor[at]!
  let lo = at, hi = at
  while (lo > 0 && g.isFree[lo - 1] && Math.abs(g.floor[lo - 1]! - y) <= 2) lo--
  while (hi < g.floor.length - 1 && g.isFree[hi + 1] && Math.abs(g.floor[hi + 1]! - y) <= 2) hi++
  return [(lo + 0.5) * STEP, (hi + 0.5) * STEP]
}

/** Whether it is one level way from here to there, and whether text stands in it. */
function way(g: Ground, from: number, to: number): { isLevel: boolean; isBlocked: boolean } {
  const lo = cellOf(g, Math.min(from, to)), hi = cellOf(g, Math.max(from, to)), y = floorAt(g, from)
  let isLevel = true, isBlocked = false
  for (let i = lo; i <= hi; i++) { if (Math.abs(g.floor[i]! - y) > 3) isLevel = false; if (!g.isFree[i]) isBlocked = true }
  return { isLevel, isBlocked }
}

/** The nearest place on the message box where it hides nothing, or NaN. */
function nearestFree(g: Ground, x: number): number {
  let best = NaN
  if (g.ledge) for (let i = Math.ceil(g.ledge[0] / STEP); i < g.ledge[1] / STEP; i++) if (g.isFree[i] && !(Math.abs((i + 0.5) * STEP - x) >= Math.abs(best - x))) best = (i + 0.5) * STEP
  return best
}

const roll = (s: Sim): number => (s.seed = (s.seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
const enter = (s: Sim, mode: Mode): void => { s.mode = mode; s.at = s.t; if (mode !== 'air') s.clear = NaN; if (mode === 'stand') stir(s, 1600) }

/** Lets it move for a while, eased in and out. */
function stir(s: Sim, ms: number): void {
  if (s.t >= s.stirEnd) s.stirAt = s.t
  s.stirEnd = Math.max(s.stirEnd, s.t + ms)
}
const BLEND = 240, BLINK = 170, EASE = 350
const RESTLESS: readonly Mood[] = ['spiraling', 'stressed', 'anxious', 'proud']

/** Leaps so that it comes down at (x, y): up, across once it is clear of the box's edge, and down. */
function leap(s: Sim, x: number, y: number): void {
  const clear = Math.min(s.y, y), far = Math.abs(x - s.x)
  // The farther, the higher and the slower, so that the eye can follow.
  const over = clamp(44 + far * 0.12, 44, Math.max(44, clear - HEAD * 0.8 - 8)), time = Math.max(2 * Math.sqrt((2 * over) / GRAVITY), Math.min(1.3, far / 600))
  s.pull = (8 * over) / (time * time)
  s.vy = -Math.sqrt(2 * s.pull * (s.y - clear + over))
  s.vx = (x - s.x) / time; s.dir = x < s.x ? -1 : 1; s.isHurt = false; s.target = x; s.clear = clear
  enter(s, 'air')
}

function rest(s: Sim, seconds: number): void {
  enter(s, 'stand')
  s.nextAt = s.t + seconds * 1000 * (0.8 + roll(s) * 0.4)
}

const isAtHome = (s: Sim, g: Ground): boolean => Math.abs(s.x - g.home) < 6 && Math.abs(s.y - floorAt(g, g.home)) < 3

function goHome(s: Sim, g: Ground): void {
  if (Number.isNaN(g.home) || isAtHome(s, g)) return
  const straight = way(g, s.x, g.home)
  if (straight.isLevel && !straight.isBlocked) { s.target = g.home; s.legs = 1; enter(s, 'walk'); return }
  // From the box's edge it hops down into the gutter; from farther in it first walks to the edge.
  // Text in the way, it goes over it rather than up to it again and again.
  const edge = g.ledge ? g.ledge[1] - HALF : g.home, toEdge = way(g, s.x, edge - STEP)
  if (!straight.isLevel && s.x < edge - 40 && toEdge.isLevel && !toEdge.isBlocked) { s.target = edge; s.legs = 1; enter(s, 'walk') }
  else leap(s, g.home, floorAt(g, g.home))
}

/** Starts the next walk, or stays put. */
function setOut(s: Sim, g: Ground): void {
  const gait = GAIT[s.props.mood]
  if (s.props.isCorner) { goHome(s, g); s.nextAt = s.t + 2000; return }
  if (gait.legs === 0) { s.nextAt = s.t + 60_000; return }
  // Nobody walks off with a laptop on their knees.
  if (s.pose?.prop === 'laptop' || s.pose?.prop === 'book') { s.nextAt = s.t + 4000; return }
  const onBox = g.ledge !== null && s.x > g.ledge[0] && s.x < g.ledge[1] && Math.abs(floorAt(g, s.x) - floorAt(g, (g.ledge[0] + g.ledge[1]) / 2)) <= 3
  if (!onBox && g.ledge) {
    const spot = nearestFree(g, g.ledge[1] - HALF - 20 - roll(s) * 60)
    if (Number.isNaN(spot)) { rest(s, 15); return }
    leap(s, spot, floorAt(g, spot))
    return
  }
  const [lo, hi] = stretch(g, s.x)
  if (hi - lo < 12) { rest(s, 15); return }
  let dir: -1 | 1 = roll(s) < 0.5 ? -1 : 1
  if (dir > 0 ? hi - s.x < 24 : s.x - lo < 24) dir = dir > 0 ? -1 : 1
  s.target = clamp(s.x + dir * gait.reach * SCALE * (0.7 + roll(s) * 0.3), lo, hi)
  s.legs = gait.legs
  enter(s, 'walk')
}

/** One tick of its life. Returns whether it should be drawn again. */
export function step(s: Sim, g: Ground, width: number, dt: number): boolean {
  s.t += dt
  const sec = dt / 1000, age = s.t - s.at
  if (s.mode === 'held') {
    if (s.grab) { s.grab.dx *= 0.72; s.grab.dy *= 0.72; follow(s, s.grab, g, width) }
    return s.t - s.drawnAt >= 50
  }
  if (s.mode === 'air') {
    const fromY = s.y
    const isLeap = !Number.isNaN(s.clear)
    s.vy += (isLeap ? s.pull : GRAVITY) * sec
    const isPast = isLeap && (s.target - s.x) * s.vx <= 0
    let x = isPast ? s.target : isLeap && s.y > s.clear ? s.x : s.x + s.vx * sec
    s.y += s.vy * sec
    if (x < HALF || x > width - HALF) { s.vx *= -0.55; x = clamp(x, HALF, width - HALF) }
    // Thrown against the side of the box it bounces off; from above it lands on it.
    if (!isLeap && fromY > floorAt(g, x) + 6 && fromY <= floorAt(g, s.x) + 6 && s.vy > -200) { s.vx *= -0.5; x = s.x }
    s.x = x
    const top = HEAD * 0.8
    if (s.y < top) { s.y = top; s.vy = Math.abs(s.vy) * 0.3 }
    // A leap that has not crossed yet still counts on the ground it is going to.
    const y = isLeap && s.y <= s.clear ? floorAt(g, s.target) : floorAt(g, s.x)
    if (s.vy > 0 && s.y >= y && fromY <= y + 6) {
      s.y = y
      if (s.vy > 950) s.isHurt = true
      if (s.vy > 420 && s.isHurt) { s.vy *= -0.38; s.vx *= 0.6 }
      else { s.vx = 0; s.vy = 0; enter(s, 'landed') }
    } else if (s.y > y + 6 && s.vy > 0 && fromY > y + 6) { s.y = y; s.vx = 0; s.vy = 0; enter(s, 'landed') }
    return true
  }
  if (s.mode === 'landed') {
    if (age > (s.isHurt ? 1700 : 380)) { s.isHurt = false; rest(s, freeAt(g, s.x) ? 6 : 0.4) }
    return true
  }
  // The box grew, shrank or scrolled away under it.
  const y = floorAt(g, s.x)
  if (Math.abs(y - s.y) > 2) {
    if (s.mode === 'stand' && Math.abs(y - s.y) < 40) s.y = y
    else { s.clear = NaN; s.vx = 0; s.vy = y < s.y ? -Math.sqrt(2 * GRAVITY * (s.y - y + 6)) : 0; s.isHurt = false; if (y < s.y) s.y = Math.min(s.y, y + 5); enter(s, 'air') }
    return true
  }
  if (s.mode === 'walk') {
    const gait = GAIT[s.props.mood], isHurrying = !freeAt(g, s.x)
    const go = Math.max(isHurrying ? 90 : 0, gait.speed * SCALE) * sec, left = s.target - s.x
    s.dir = left < 0 ? -1 : 1
    s.phase += Math.max(isHurrying ? 3 : 0, gait.steps) * sec
    if (Math.abs(left) <= go) {
      s.x = s.target
      if (--s.legs > 0) {
        const [lo, hi] = stretch(g, s.x)
        s.target = clamp(s.x - s.dir * gait.reach * SCALE, lo, hi)
        if (Math.abs(s.target - s.x) < 8) s.legs = 0
      }
      if (s.legs <= 0) {
        rest(s, gait.rest)
        if (s.props.isCorner) s.nextAt = s.t + 100
      }
    } else {
      const x = s.x + s.dir * go
      // Text has arrived ahead: turn back rather than walk behind it.
      if (!isHurrying && !freeAt(g, x) && Math.abs(x - g.home) > 40) rest(s, 3)
      else s.x = x
    }
    return true
  }
  // Standing where text has arrived: move out of its way.
  if (!freeAt(g, s.x) && !isAtHome(s, g) && age > 300) {
    const spot = nearestFree(g, s.x)
    if (Number.isNaN(spot) || s.props.isCorner || Math.abs(spot - s.x) >= 260) goHome(s, g)
    else if (way(g, s.x, spot).isLevel) { s.target = spot; s.legs = 1; enter(s, 'walk') }
    else leap(s, spot, floorAt(g, spot))
  } else if (s.t >= s.nextAt && s.t > s.petUntil && !s.isHovered) setOut(s, g)
  else if (s.props.isCorner && !isAtHome(s, g) && age > 600) goHome(s, g)
  return (s.mode as Mode) !== 'stand' || stirs(s, dt)
}

/** One tick of standing. Between two stirs it only blinks, so nothing keeps moving beside text. */
function stirs(s: Sim, dt: number): boolean {
  const { mood, act } = s.props, isPast = (at: number): boolean => s.t >= at && s.t - dt < at
  if (act !== s.doing && s.t - s.doingAt >= 1500) { s.doing = act; s.doingAt = s.t; stir(s, 2600) }
  if (mood === 'asleep') { s.life += dt / 1000; return s.t - s.drawnAt >= 500 || s.t - s.fromAt < BLEND || isPast(s.labelUntil) }
  const isRestless = RESTLESS.includes(mood), rest = isRestless ? 5000 : s.doing === 'edit' ? 2500 : 7000
  if (s.t >= s.stirEnd + rest + (s.stirEnd % 5) * 600) stir(s, isRestless || s.doing === 'edit' ? 2600 : 2200)
  if (s.t >= s.blinkNext) { s.blinkAt = s.t; s.blinkNext = s.t + 2400 + roll(s) * 3600 }
  const isMoving = s.t < s.stirEnd
  if (isMoving) s.life += (dt / 1000) * Math.min(1, (s.t - s.stirAt + dt) / EASE, (s.stirEnd - s.t) / EASE)
  const isLooking = Math.abs(aim(s).x - s.eye.x) + Math.abs(aim(s).y - s.eye.y) > 0.06
  return isMoving || isLooking || s.t < s.petUntil + BLEND || s.t - s.blinkAt <= BLINK + dt || s.t - s.fromAt <= BLEND + dt || s.t - s.moodAt < 500 || isPast(s.labelUntil)
}

const aim = (s: Sim): { x: number; y: number } => (s.t < s.gaze.until ? s.gaze : { x: 0, y: 0 })

// ------------------------------------------------------------------------------ pictures

const frames = new Map<string, Frame>()
const trees = new Map<string, RenderElement>()
/** Keeps the last few, so a walk or a breath is worked out once. */
function keep<T>(cache: Map<string, T>, key: string, make: () => T): T {
  let one = cache.get(key)
  if (one === undefined) {
    one = make()
    if (cache.size >= 64) cache.delete(cache.keys().next().value!)
  } else cache.delete(key)
  cache.set(key, one)
  return one
}

/** The pose now, and a name for it when it will come again. */
function posture(s: Sim, g: Ground, surfaceEnd: number, isStill: boolean): { pose: Pose; t: number; key: string } {
  const { mood, look } = s.props
  const age = (s.t - s.at) / 1000, isPetted = s.mode === 'stand' && s.t < s.petUntil
  // The small helper and the fox's tail reach far to the side: each keeps to a side where there is
  // neither text nor the message box nor the end of the region. Without one, no helper, and the tail stays behind the back.
  const isBeside = g.ledge !== null && s.x > g.ledge[1], begin = isBeside ? g.ledge![1] : g.ledge?.[0] ?? 0, end = isBeside ? surfaceEnd : g.ledge?.[1] ?? surfaceEnd
  const fits = (side: -1 | 1, far: number, high: number): boolean => {
    const l = side < 0 ? s.x - far : s.x + 26, r = side < 0 ? s.x - 26 : s.x + far
    return l >= begin && r <= end && !g.words.some(w => overlaps(w, l, s.y - high, r, s.y))
  }
  const friend = s.doing !== 'help' ? 0 : fits(-1, 64, 42) ? -1 : fits(1, 64, 42) ? 1 : 0
  const tail = friend !== 1 && fits(1, 52, 52) ? 1 : friend !== -1 && fits(-1, 52, 52) ? -1 : 0
  // When it may move again, it sets out from this pose.
  if (isStill) { s.pose = { ...stand(mood, 0), tail }; s.tag = 'still'; return { pose: s.pose, t: 0.3, key: `${look} still ${mood} ${tail}` } }
  const tag = `${s.mode} ${s.mode === 'stand' ? `${mood} ${isPetted} ${s.doing} ${friend} ${tail}` : s.mode === 'walk' ? `${mood} ${s.dir}` : ''}`
  if (tag !== s.tag) { s.from = s.pose; s.fromAt = s.t; s.tag = tag }
  let pose: Pose, t = s.life, key = ''
  switch (s.mode) {
    case 'held': pose = held(age, clamp(-s.vx / 900, -0.6, 0.6)); break
    case 'air': pose = flying(clamp(s.vx / 700, -0.7, 0.7) + (s.isHurt ? Math.sin(age * 9) * 0.5 : 0)); break
    case 'landed': pose = landed(age, s.isHurt); t = age; break
    case 'walk': {
      const i = Math.round(s.phase * 12) % 24
      pose = walk(mood, 0.4 + i / 48, i / 12, s.dir); t = i / 24; key = `${look} walk ${mood} ${s.dir} ${i}`
      break
    }
    case 'stand': {
      if (isPetted) { pose = { ...petted(mood, s.t / 1000), tail }; t = s.t / 1000; break }
      pose = { ...(s.doing === 'help' && friend === 0 ? stand(mood, s.life) : atWork(mood, s.doing, s.life)), side: friend === 1 ? 1 : -1, tail }
      const to = aim(s), shut = Math.min(1, Math.abs(s.t - s.blinkAt - BLINK / 2) / (BLINK / 2)), pop = (s.t - s.moodAt) / 1000
      s.eye.x += (to.x - s.eye.x) * 0.35; s.eye.y += (to.y - s.eye.y) * 0.35
      const much = Math.min(1, Math.abs(s.eye.x) + Math.abs(s.eye.y))
      if (mood !== 'asleep') {
        pose.lookX += (s.eye.x - pose.lookX) * much; pose.lookY += (s.eye.y - pose.lookY) * much; pose.yaw += s.eye.x * 0.22
        pose.open *= shut
      }
      // A new mood arrives with a small bounce.
      if (pop < 0.5 && s.moodAt > 0) pose.squash *= 1 + 0.08 * Math.exp(-pop * 7) * Math.sin(pop * 20)
    }
  }
  const k = (s.t - s.fromAt) / BLEND
  if (s.from && k < 1) { pose = between(s.from, pose, k); key = '' }
  s.pose = pose
  return { pose, t, key }
}

/** How many cells a text takes: letters of East Asian scripts and emoji take two. */
const cells = (text: string): number => [...text.replace(/\u200d\p{Extended_Pictographic}|[\ufe0f\u{1f3fb}-\u{1f3ff}]/gu, '')].reduce((n, c) => n + (/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|\p{Extended_Pictographic}/u.test(c) ? 2 : 1), 0)

const cut = (v: number): number => Math.round(v * 1e4) / 1e4

/** A hair more than the frame, so that no run rounds down to less than its pixels. */
const HAIR = 1.0001

function paint(strips: Strip[], surface: ClientSurface<Sim>): RenderElement {
  const { Box } = surface.elements
  const first = strips[0]?.y ?? 0, tall = (strips[strips.length - 1]?.y ?? 0) - first + 1
  const rows: Strip[] = Array.from({ length: tall }, (_, i) => ({ y: first + i, x: 0, runs: [] }))
  for (const s of strips) rows[s.y - first] = s
  // Whole percents of 100 pixels say it in the fewest characters: `RUNS_MAX` counts on that. Runs that
  // add up to more than their row would be squeezed, and the picture torn, so those are told not to give way.
  return Box({
    position: 'absolute', left: 0, top: cut(first / CELL_H), width: cut((100 * HAIR) / CELL_W), height: cut((tall * HAIR) / CELL_H), flexDirection: 'column',
    children: rows.map(({ x, runs }) => {
      const firm = runs.reduce((sum, [n]) => sum + n, 0) > 100 ? { flexShrink: 0 } : {}
      return Box({
        width: '100%', height: cut(HAIR / CELL_H), marginLeft: cut(x / CELL_W), flexShrink: 0, flexDirection: 'row',
        children: runs.map(([n, color]) => Box(color === '' ? { width: `${n}%`, ...firm } : { width: `${n}%`, backgroundColor: color, ...firm })),
      })
    }),
  })
}

const MARKS: Partial<Record<Mood, [string, string]>> = { asleep: ['z', 'inactive'], confused: ['?', 'warning'], curious: ['?', 'suggestion'], proud: ['✦', 'warning'] }

export default function walker(props: WalkerProps, surface: ClientSurface<Sim>): RenderElement {
  const { Box, Text } = surface.elements
  const width = surface.columns * CELL_W, height = surface.rows * CELL_H
  const isStill = !surface.isWindowFocused || surface.isMotionReduced
  let s = surface.state
  if (s === undefined) {
    s = {
      props, t: 0, at: 0, moodAt: 0, mode: 'stand', x: NaN, y: NaN, vx: 0, vy: 0, dir: 1, target: 0, clear: NaN, pull: GRAVITY, legs: 0, phase: 0, nextAt: 8000, isHurt: false,
      labelUntil: 7000, petUntil: 0, isHovered: false, grab: null, clickAt: -1e9, life: 0, stirAt: 0, stirEnd: 3000, blinkAt: -1e9, blinkNext: 2600, doing: props.act, doingAt: 0, pose: null, from: null, fromAt: -1e9, tag: '', gaze: { x: 0, y: 0, until: 0 }, eye: { x: 0, y: 0 }, stroke: { x: 0, dir: 0, turns: 0, at: 0 },
      ground: null, seen: null, size: '', stop: null, wasStill: null, drawnAt: 0, seed: 1 + (Math.abs(Math.floor(props.since)) % 99991),
    }
    surface.setState(s)
    surface.onPointer(e => touch(e, surface))
  }
  // Until the app says what lies beneath, any place might hold text.
  if (surface.columns === 0 || surface.beneath.length === 0) return Box({ width: 1, height: 1 })

  if (props.mood !== s.props.mood) {
    s.moodAt = s.t
    s.labelUntil = s.t + 7000
    stir(s, RESTLESS.includes(props.mood) ? 5000 : 3000)
    if (s.mode === 'stand') s.nextAt = s.t + 1800
  }
  s.props = props
  const size = `${surface.columns} ${surface.rows} ${props.gutter}`
  if (s.ground === null || s.seen !== surface.beneath || s.size !== size) {
    s.ground = survey(surface.beneath, width, height, props.gutter)
    s.seen = surface.beneath
    s.size = size
  }
  const g = s.ground
  if (Number.isNaN(s.x) && !Number.isNaN(g.home)) { s.x = g.home; s.y = floorAt(g, s.x) }

  // Nothing ticks while nobody looks or the person wants less motion.
  if (isStill && s.stop) { s.stop(); s.stop = null }
  if (isStill) {
    s.grab = null
    if (s.mode !== 'stand') { s.isHurt = false; s.vx = 0; s.vy = 0; s.mode = 'stand'; s.at = s.t }
    if (surface.isMotionReduced && !Number.isNaN(g.home)) s.x = g.home
    if (!Number.isNaN(s.x)) s.y = floorAt(g, s.x)
  } else if (!s.stop) s.stop = surface.every(TICK, () => {
    const one = surface.state
    if (!one?.ground || Number.isNaN(one.x) || !surface.isWindowFocused || surface.isMotionReduced) return
    if (step(one, one.ground, surface.columns * CELL_W, TICK)) surface.setState({ ...one })
  })
  if (s.wasStill !== isStill) { s.wasStill = isStill; surface.post({ type: 'stage', isStill }) }
  if (Number.isNaN(s.x)) return Box({ width: 1, height: 1 })
  s.drawnAt = s.t

  // The picture, minus every pixel that would lie on text.
  const left = Math.round(s.x - WIDE / 2), top = Math.round(s.y - TALL + FOOT)
  const near = g.words.filter(r => overlaps(r, left - 2, top - 2, left + WIDE + 2, top + TALL + 2))
  const isShown = (x: number, y: number): boolean => top + y < height && !near.some(r => overlaps(r, left + x - 2, top + y - 2, left + x + 3, top + y + 3))
  const { pose, t, key } = posture(s, g, width, isStill)
  const look = props.look
  const isGrounded = s.mode !== 'air' && s.mode !== 'held', isLow = top + TALL > height
  const frame = key === '' ? trace(look, pose, t, isGrounded) : keep(frames, key, () => trace(look, pose, t))
  const picture = near.length > 0 ? paint(toStrips(frame, isShown), surface) : key === '' ? paint(toStrips(frame, isShown), surface) : keep(trees, `${key} ${isLow}`, () => paint(toStrips(frame, isShown), surface))

  const fits = (l: number, tp: number, w: number, h: number): boolean => l >= 0 && tp >= 0 && l + w <= width && tp + h <= height && ![...g.words, ...g.walls].some(r => overlaps(r, l - 3, tp - 2, l + w + 3, tp + h + 2))
  const extras: RenderElement[] = []
  const mark = s.t < s.petUntil ? (['♥', 'error'] as const) : s.mode === 'stand' ? MARKS[props.mood] : undefined
  if (mark) {
    const rise = isStill ? 0.4 : s.t < s.petUntil ? (s.t % 1200) / 1200 : (s.life % 2.4) / 2.4
    const l = s.x + 23 + rise * 6, tp = s.y - 90 - rise * 10
    if (fits(l, tp, CELL_W, CELL_H)) extras.push(Box({ position: 'absolute', left: cut(l / CELL_W), top: cut(tp / CELL_H), children: Text({ bold: true, color: mark[1], children: mark[0] }) }))
  }
  if (s.mode === 'stand' && s.y === height - LINE) {
    const w = props.mood.length * CELL_W, l = s.x - w / 2
    if (fits(l, s.y + 1, w, LINE - 3)) extras.push(Box({ position: 'absolute', left: cut(l / CELL_W), top: cut((s.y + 1) / CELL_H), children: Text({ dimColor: true, children: props.mood }) }))
  }
  if ((s.t < s.labelUntil || s.isHovered) && s.mode !== 'held' && s.mode !== 'air') {
    const title = `${props.name} · ${props.mood}`, w = (Math.max(cells(title), cells(props.reason)) + 2) * CELL_W, h = 2 * CELL_H
    const tp = s.y - 62
    const edge = g.ledge ? floorAt(g, g.ledge[0] + STEP) : height
    const over = clamp(s.x - w / 2, 0, width - w - 4)
    // Beside it, over its head, or from the gutter over the corner of the box.
    const past = (side: -1 | 1): number => HALF + (pose.prop === 'friend' && pose.side === side ? 36 : 8)
    const spot = [[s.x - past(-1) - w, tp], [s.x + past(1), tp], [over, s.y - HEAD - 10 - h], [over, edge - h - 6]].find(([l, y]) => fits(l!, y!, w, h))
    if (spot) extras.push(Box({
      position: 'absolute', left: cut(spot[0]! / CELL_W), top: cut(spot[1]! / CELL_H), width: cut(w / CELL_W), height: 2, paddingX: 1, flexDirection: 'column', backgroundColor: 'userMessageBackground',
      children: [Text({ bold: true, children: title }), Text({ dimColor: true, children: props.reason })],
    }))
  }
  return Box({
    width: surface.columns, height: surface.rows,
    children: [Box({ position: 'absolute', left: cut(left / CELL_W), top: cut(top / CELL_H), width: cut(WIDE / CELL_W), height: cut(TALL / CELL_H), children: picture }), ...extras],
  })
}

/** Hangs from the hand. */
function follow(s: Sim, hand: NonNullable<Sim['grab']>, g: Ground, width: number): void {
  s.x = clamp(hand.lastX + hand.dx, HALF, width - HALF)
  s.y = Math.max(HEAD * 0.8, Math.min(hand.lastY + HANG + hand.dy, g.height))
}

/** Lets it fall, or fly at the speed the hand had. */
function letGo(s: Sim, g: Ground): void {
  if (s.grab?.isDrag) {
    const isStopped = s.t - s.phase > 150
    s.vx = isStopped ? 0 : clamp(s.vx, -1500, 1500)
    s.vy = isStopped ? 0 : clamp(s.vy, -1300, 1300)
    s.phase = 0
    // Let go inside the box, it comes out at the top.
    s.y = Math.min(s.y, floorAt(g, s.x))
    s.clear = NaN
    enter(s, 'air')
  }
  s.grab = null
}

/** The hand: a click hops, two open the pane, strokes pet it, a drag lifts it and letting go throws it. */
function touch(e: ClientPointerEvent, surface: ClientSurface<Sim>): void {
  const s = surface.state
  if (!s?.ground || Number.isNaN(s.x)) return
  const isStill = !surface.isWindowFocused || surface.isMotionReduced
  const x = (e.fine?.x ?? e.x + 0.5) * CELL_W, y = (e.fine?.y ?? e.y + 0.5) * CELL_H
  const redraw = (): void => surface.setState({ ...s })
  const isOnIt = Math.abs(x - s.x) < HALF + 8 && y < s.y + 6 && y > s.y - HEAD - 10
  // A hover move while something is held means the release went to another window.
  if (e.type === 'move' && e.button === undefined && s.grab) { s.vx = 0; s.vy = 0; letGo(s, s.ground); redraw(); return }
  if (e.type === 'leave') { if (s.isHovered) { s.isHovered = false; redraw() } return }
  if (e.type === 'down') {
    if (e.button === 'left' && isOnIt) s.grab = { x, y, isDrag: false, lastX: x, lastY: y, dx: s.x - x, dy: s.y - y - HANG }
    return
  }
  if (e.type === 'move' && s.grab) {
    if (isStill) return
    if (!s.grab.isDrag && Math.hypot(x - s.grab.x, y - s.grab.y) > 4) { s.grab.isDrag = true; s.isHovered = false; s.isHurt = false; s.vx = 0; s.vy = 0; s.phase = s.t; enter(s, 'held') }
    if (s.grab.isDrag) {
      // Speed over the time since the last move; a stop before letting go drops it instead.
      const dt = Math.max(TICK, s.t - s.phase) / 1000
      s.vx = s.vx * 0.4 + ((x - s.grab.lastX) / dt) * 0.6
      s.vy = s.vy * 0.4 + ((y - s.grab.lastY) / dt) * 0.6
      s.phase = s.t
      s.grab.lastX = x; s.grab.lastY = y
      follow(s, s.grab, s.ground, surface.columns * CELL_W)
      redraw()
    }
    return
  }
  if (e.type === 'up' && s.grab) {
    if (s.grab.isDrag) letGo(s, s.ground)
    else if (isOnIt) {
      if (s.t - s.clickAt < 450 && !isStill) surface.post({ type: 'open' })
      else if (isStill) surface.post({ type: 'open' })
      s.clickAt = s.t
      s.labelUntil = s.t + 6000
      if (!isStill && s.mode === 'stand') { s.vx = 0; s.vy = -230; s.isHurt = false; enter(s, 'air') }
    }
    s.grab = null
    redraw()
    return
  }
  if (e.type === 'move') {
    if (isOnIt !== s.isHovered) { s.isHovered = isOnIt; redraw() }
    // It looks at a hand that comes near.
    if (!isStill && Math.hypot(x - s.x, y - s.y + 40) < 260) s.gaze = { x: clamp((x - s.x) / 90, -1, 1), y: clamp((s.y - 42 - y) / 70, -1, 1), until: s.t + 1300 }
    if (!isOnIt || isStill) return
    const k = s.stroke
    if (s.t - k.at > 900) { k.turns = 0; k.dir = 0; k.x = x }
    if (Math.abs(x - k.x) >= 5) {
      const dir = Math.sign(x - k.x)
      if (k.dir !== 0 && dir !== k.dir) k.turns++
      k.dir = dir; k.x = x; k.at = s.t
      if (k.turns >= 3 && (s.mode === 'stand' || s.mode === 'walk')) {
        if (s.mode === 'walk') enter(s, 'stand')
        s.petUntil = s.t + 2200
        redraw()
      }
    }
  }
}
