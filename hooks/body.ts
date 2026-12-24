// body.ts: the three characters as solids. A character is a list of soft solids (ellipsoids,
// some squared off, some tapered) plus a face; a Pose bends them. The small one beside the
// message box (raster.ts) and the large one in the pane (scene.ts) are drawn from this one model.
// Units are pixels at natural size: x right, y up from the feet, z toward the viewer.
import type { Act, Look, Mood } from '../types'

export type RGB = readonly [number, number, number]

/** Which joint a solid belongs to, so the pane can move it on its own. */
export type Joint = 'tail' | 'legL' | 'legR' | 'body' | 'armL' | 'armR' | 'head' | 'perk'

export type Solid = {
  joint: Joint
  x: number
  y: number
  z: number
  /** Half sizes across, up and toward the viewer. */
  a: number
  b: number
  c: number
  /** Roll in radians, counter-clockwise. */
  roll: number
  /** 2 is an ellipsoid; larger is squarer. */
  n: number
  /** 0 is even; toward 1 the top narrows to a point. */
  taper: number
  color: RGB
  gloss: number
  /** Lit from inside (the robot's bulb): shaded less. */
  glow: boolean
  /** Held, not part of the body: no face is painted on it. */
  isThing: boolean
}

export type Eye = 'dot' | 'smile' | 'shut' | 'swirl'
/** What it holds while a step runs. `chin` is a hand at the chin, thinking. */
export type Prop = 'none' | 'laptop' | 'book' | 'watch' | 'chin' | 'friend'
/** What the session is doing right now; '' when nothing runs. */
export type Doing = Act | 'think' | ''

/** Every way a body can bend. All angles in radians, lengths in pixels. */
export type Pose = {
  lift: number
  squash: number
  lean: number
  nod: number
  tilt: number
  /** Which way it faces: -1 left, 0 at you, 1 right. */
  yaw: number
  /** Ears, leaves or antenna: -1 hanging, 1 upright. */
  perk: number
  /** 0 hangs, 1 straight out, 2 overhead. */
  armL: number
  armR: number
  /** Where each foot is in its step, -1 behind to 1 ahead. */
  legL: number
  legR: number
  eye: Eye
  open: number
  lookX: number
  lookY: number
  /** Brow height over the eye; 0 draws none. */
  brow: number
  /** Above 0 the inner ends rise (worry); below 0 they drop (resolve). */
  browTilt: number
  /** -1 frown, 1 smile. */
  mouth: number
  gape: number
  wave: number
  blush: number
  sweat: number
  prop: Prop
  /** A moving part of the prop: a page as it turns, the watch's hand. 0 to 1. */
  turn: number
  /** Which side the small friend stands on. */
  side: -1 | 1
  /** Where a tail hangs while it faces you: 1 at its right, -1 at its left. */
  tail: number
  /** The whole of it, feet and all, turned about its middle: only in the air. */
  spin: number
}

export type Face = { x: number; y: number; roll: number; yaw: number; scale: number; isScreen: boolean; isBody: boolean; ink: RGB; blush: RGB; gap: number }
export type Body = { solids: Solid[]; face: Face; height: number }

const hex = (s: string): RGB => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)]

export const REST: Pose = {
  lift: 0, squash: 1, lean: 0, nod: 0, tilt: 0, yaw: 0, perk: 0.5, armL: 0.15, armR: 0.15, legL: 0, legR: 0,
  eye: 'dot', open: 1, lookX: 0, lookY: 0, brow: 0, browTilt: 0, mouth: 0.6, gape: 0, wave: 0, blush: 0.5, sweat: 0, prop: 'none', turn: 0, side: -1, tail: 1, spin: 0,
}

type Part = Partial<Solid> & { joint: Joint; x: number; y: number; a: number; b: number; color: RGB }
const part = (p: Part): Solid => ({ z: 0, c: (p.a + p.b) / 2, roll: 0, n: 2, taper: 0, gloss: 0.35, glow: false, isThing: false, ...p })

/** How far a yaw of 1 turns the body, in radians. */
const TURN = 0.95

/** An arm at a shoulder: raise 0 hangs, 1 is straight out, 2 is overhead. It turns with the body and swings against the legs. */
function arm(joint: 'armL' | 'armR', p: Pose, shoulder: readonly [number, number], length: number, thick: number, color: RGB): Solid {
  const side = joint === 'armL' ? -1 : 1
  const raise = joint === 'armL' ? p.armL : p.armR
  const swing = (joint === 'armL' ? p.legR : p.legL) * Math.abs(p.yaw) * Math.sign(p.yaw)
  // A raised arm also reaches out and forward, clear of these large heads.
  const up = Math.max(0, raise - 1)
  const out = shoulder[0] + up * 6, turned = p.yaw * TURN, front = 6 + up * 9 * (1 - Math.abs(p.yaw))
  const angle = side * (raise * (raise > 1 ? 1.5 : 1.45) - up * 0.45 + 0.2) * (1 - Math.abs(p.yaw) * 0.35) + swing * 0.75
  const half = length / 2
  return part({
    joint, x: side * out * Math.cos(turned) + front * Math.sin(turned) + Math.sin(angle) * half, y: shoulder[1] + up * 3 - Math.cos(angle) * half,
    z: front * Math.cos(turned) - side * out * Math.sin(turned), a: thick, b: half + thick * 0.55, roll: angle, color,
  })
}

const foot = (joint: 'legL' | 'legR', x: number, step: number, yaw: number, a: number, b: number, color: RGB, n = 2): Solid =>
  part({ joint, x: x * (1 - Math.abs(yaw) * 0.45) + step * 5.5 * (yaw === 0 ? 0.25 : Math.sign(yaw)), y: b + Math.max(0, step) * 3.2, z: 5 + (joint === 'legL' ? 1 : -1) * yaw * 4, a, b, c: a * 1.25, color, n })

const PEACH = hex('#ffa67f'), PEACH_LIGHT = hex('#ffdcbc'), CORAL = hex('#ff7a5f'), LEAF = hex('#7ddb74'), LEAF_DARK = hex('#4fbd6b')
const RUST = hex('#ff8f3f'), RUST_DARK = hex('#f07a2c'), CREAM = hex('#fff1df'), COCOA = hex('#7a4636'), ROSE = hex('#ff9d8a')
const SHELL = hex('#eef3ff'), GLASS_DARK = hex('#101a3c'), SKY = hex('#5b9dff'), STEEL = hex('#b9c7e6')

/** A round bud: one smooth drop, all face, with two leaves for ears. */
function sprout(p: Pose): Body {
  const droop = min(1.1, 0.7 - p.perk * 0.95)
  const leaf = (side: -1 | 1): Solid =>
    part({ joint: 'perk', x: side * 8 * cos(droop) + p.yaw * 2, y: 52 - sin(droop) * 8, z: 2 + max(0, droop) * 10, a: 8.8, b: 4.6, c: 3.4, roll: side * -droop + (side > 0 ? 0 : Math.PI), taper: 0.12, color: side < 0 ? LEAF : LEAF_DARK, gloss: 0.6 })
  return {
    height: 60,
    solids: [
      foot('legL', -8.5, p.legL, p.yaw, 5.8, 3.6, CORAL),
      foot('legR', 8.5, p.legR, p.yaw, 5.8, 3.6, CORAL),
      part({ joint: 'body', x: 0, y: 19, a: 21.5, b: 16.5, c: 19, color: PEACH }),
      part({ joint: 'head', x: 0, y: 28.5, a: 20.8, b: 19, c: 19, color: PEACH, gloss: 0.45 }),
      part({ joint: 'body', x: p.yaw * 6, y: 10.5, z: 8, a: 11.5, b: 6.5, c: 11.5, color: PEACH_LIGHT, gloss: 0.1 }),
      arm('armL', p, [18, 20], 9, 4.1, PEACH),
      arm('armR', p, [18, 20], 9, 4.1, PEACH),
      part({ joint: 'perk', x: p.yaw * 1.5, y: 48.5, a: 1.6, b: 4, c: 1.6, color: LEAF_DARK }),
      leaf(-1),
      leaf(1),
    ],
    face: { x: 0, y: 28, roll: 0, yaw: p.yaw, scale: 1.2, isScreen: false, isBody: true, ink: hex('#35203a'), blush: hex('#ff6a72'), gap: 7.7 },
  }
}

/** A young fox: a wide head with soft cheeks on a small body, and a tail as big as itself. */
function fox(p: Pose): Body {
  const fold = 0.85 - p.perk * 0.62
  const ear = (side: -1 | 1, inner: boolean): Solid =>
    part({ joint: 'perk', x: side * (12.5 + Math.sin(fold) * 5) + p.yaw * 2.5, y: 43.5 + Math.cos(fold) * (inner ? 5 : 6.4), z: inner ? 6 : 1, a: inner ? 4.2 : 7.4, b: inner ? 6.4 : 9.8, c: 4, roll: -side * fold, taper: 0.55, color: inner ? ROSE : RUST, gloss: 0.2 })
  // Walking, it trails behind; on the way to the other side it passes behind the body.
  const far = max(0, min(1, (Math.abs(p.yaw) - 0.25) / 0.45)), tail = p.tail + (-Math.sign(p.yaw) - p.tail) * far
  const wag = 0.55 - p.perk * 0.25
  return {
    height: 58,
    solids: [
      part({ joint: 'tail', x: tail * 14, y: 8.5, z: -10, a: 6, b: 9, c: 6, roll: -tail * 1.25, color: RUST_DARK }),
      part({ joint: 'tail', x: tail * (23 + wag * 3), y: 16, z: -12, a: 8.4, b: 11, c: 8, roll: -tail * wag * 0.7, color: RUST_DARK }),
      part({ joint: 'tail', x: tail * (24 + wag * 9), y: 26.5 - wag * 3, z: -11, a: 6.6, b: 7.4, c: 7, roll: -tail * wag * 0.4, taper: 0.45, color: CREAM }),
      foot('legL', -5.6, p.legL, p.yaw, 4.9, 3.5, COCOA),
      foot('legR', 5.6, p.legR, p.yaw, 4.9, 3.5, COCOA),
      part({ joint: 'body', x: 0, y: 12, a: 11.6, b: 10.5, c: 11, color: RUST }),
      part({ joint: 'body', x: p.yaw * 4, y: 11.5, z: 5, a: 6.8, b: 7.2, c: 8, color: CREAM, gloss: 0.1 }),
      arm('armL', p, [10, 16.5], 8.5, 3.4, RUST),
      arm('armR', p, [10, 16.5], 8.5, 3.4, RUST),
      ear(-1, false), ear(1, false), ear(-1, true), ear(1, true),
      part({ joint: 'head', x: 0, y: 32.5, a: 21.8, b: 16.8, c: 17, color: RUST, gloss: 0.45 }),
      part({ joint: 'head', x: -10.5 + p.yaw * 5, y: 25.6, z: 6.4, a: 9.6, b: 7.4, c: 8.6, roll: 0.5, color: CREAM, gloss: 0.1 }),
      part({ joint: 'head', x: 10.5 + p.yaw * 5, y: 25.6, z: 6.4, a: 9.6, b: 7.4, c: 8.6, roll: -0.5, color: CREAM, gloss: 0.1 }),
      part({ joint: 'head', x: p.yaw * 8.5, y: 25.4, z: 8, a: 7.6, b: 5.4, c: 10, color: CREAM, gloss: 0.15 }),
      part({ joint: 'head', x: p.yaw * 11, y: 28.6, z: 17.5, a: 2.6, b: 1.9, c: 2.5, color: hex('#3b2430'), gloss: 1 }),
    ],
    face: { x: 0, y: 32.4, roll: 0, yaw: p.yaw, scale: 1.12, isScreen: false, isBody: false, ink: hex('#35203a'), blush: hex('#ff7a6b'), gap: 8.4 },
  }
}

/** A robot: a big glossy shell around a dark glass, light for a face, and two loose round hands. */
function robot(p: Pose): Body {
  const bend = (0.55 - p.perk * 0.6) * 1.5
  return {
    height: 60,
    solids: [
      foot('legL', -5.8, p.legL, p.yaw, 5.2, 3.5, SKY, 2.6),
      foot('legR', 5.8, p.legR, p.yaw, 5.2, 3.5, SKY, 2.6),
      part({ joint: 'body', x: 0, y: 11.5, a: 11, b: 8.4, c: 10, n: 2.6, color: SHELL, gloss: 0.6 }),
      part({ joint: 'body', x: p.yaw * 5, y: 11.5, z: 6, a: 2.5, b: 2.5, c: 5, color: hex('#7cf3ff'), gloss: 0.6, glow: true }),
      arm('armL', p, [15, 17.5], 7.5, 4.5, SHELL),
      arm('armR', p, [15, 17.5], 7.5, 4.5, SHELL),
      part({ joint: 'head', x: -21 + p.yaw * 3, y: 34, z: -2, a: 3.8, b: 6.6, c: 5, color: SKY, gloss: 0.7 }),
      part({ joint: 'head', x: 21 + p.yaw * 3, y: 34, z: -2, a: 3.8, b: 6.6, c: 5, color: SKY, gloss: 0.7 }),
      part({ joint: 'head', x: 0, y: 34, a: 21.5, b: 16.4, c: 15, n: 3.1, color: SHELL, gloss: 0.8 }),
      part({ joint: 'head', x: p.yaw * 3.2, y: 33.4, z: 5.4, a: 17.2 - Math.abs(p.yaw), b: 11.8, c: 12, n: 3.1, color: GLASS_DARK, gloss: 0.9 }),
      part({ joint: 'perk', x: Math.sin(bend) * 3, y: 51.5, a: 1.3, b: 3.6, c: 1.3, roll: -bend * 0.8, color: STEEL }),
      part({ joint: 'perk', x: Math.sin(bend) * 6, y: 53 + Math.cos(bend) * 3.4, a: 3.7, b: 3.7, c: 3.7, color: hex('#ffd35c'), gloss: 1, glow: true }),
    ],
    face: { x: 0, y: 33.6, roll: 0, yaw: p.yaw * 0.75, scale: 1.08, isScreen: true, isBody: false, ink: hex('#7cf3ff'), blush: hex('#ff7fb0'), gap: 7.4 },
  }
}

const BRASS = hex('#e2b04a'), GLASS = hex('#fdfbf3'), INK = hex('#4a3b46'), LID = hex('#7d8bb0'), PAPER = hex('#fffaf0'), COVER = hex('#4f8fd0')
/** Where each keeps its hands and chin: hand x, hand y, chin y, and how far its front reaches. */
const REACH: Record<Look, readonly [number, number, number, number]> = { sprout: [13, 12, 17, 22], fox: [10, 11.5, 16.5, 23], robot: [12, 12, 17.5, 19] }
const SLEEVE: Record<Look, RGB> = { sprout: hex('#f5855f'), fox: RUST, robot: SHELL }

/** The thing in its hands, drawn in front of it. It is no part of the body, so it does not turn with it. */
function thing(look: Look, p: Pose): Solid[] {
  const [hx, hy, chin, front] = REACH[look], own = SLEEVE[look], z = front + 4
  const hand = (x: number, y: number): Solid => part({ joint: 'armR', x, y, z: z + 3, a: 3.3, b: 3.1, c: 3, color: own })
  switch (p.prop) {
    case 'none': return []
    case 'chin': return [part({ joint: 'armR', x: 9.5, y: chin - 5.5, z: front, a: 3.5, b: 6.5, c: 4, roll: 0.62, color: own }), hand(6.2, chin - 0.5)]
    // The back of its lid faces you; the hands tap at its sides.
    case 'laptop': return [
      part({ joint: 'body', x: 0, y: 8.6, z, a: 12.6, b: 7.8, c: 1.6, n: 7, color: LID, gloss: 0.7 }),
      part({ joint: 'body', x: 0, y: 9.4, z: z + 1.5, a: 1.9, b: 1.9, c: 0.8, color: GLASS, glow: true }),
      part({ joint: 'body', x: 0, y: 1.6, z: z + 2, a: 14, b: 1.5, c: 5, n: 5, color: STEEL, gloss: 0.6 }),
      hand(-14, 4.2 + max(0, p.armL - 0.55) * 14), hand(14, 4.2 + max(0, p.armR - 0.55) * 14),
    ]
    case 'book': return [
      part({ joint: 'body', x: -6.3, y: hy - 3, z, a: 7, b: 6.6, c: 1.4, n: 7, roll: -0.13, color: COVER, gloss: 0.3 }),
      part({ joint: 'body', x: 6.3, y: hy - 3, z, a: 7, b: 6.6, c: 1.4, n: 7, roll: 0.13, color: COVER, gloss: 0.3 }),
      part({ joint: 'body', x: -6, y: hy - 2, z: z - 1, a: 6.3, b: 6.6, c: 1.2, n: 7, roll: -0.13, color: PAPER, gloss: 0.1 }),
      part({ joint: 'body', x: 6, y: hy - 2, z: z - 1, a: 6.3, b: 6.6, c: 1.2, n: 7, roll: 0.13, color: PAPER, gloss: 0.1 }),
      // A page on its way over: it narrows, stands up, and falls to the other side.
      ...(p.turn > 0.02 && p.turn < 0.98 ? [part({ joint: 'body', x: 6 * cos(p.turn * PI), y: hy - 1 + sin(p.turn * PI) * 3, z: z - 0.5, a: max(0.9, abs(6 * cos(p.turn * PI))), b: 6.4, c: 1, n: 7, color: PAPER, gloss: 0.1 })] : []),
      hand(-13, hy - 4), hand(13, hy - 4),
    ]
    case 'watch': {
      const x = hx + 1, y = hy - 1, at = p.turn * 2 * PI
      return [
        part({ joint: 'body', x, y: y + 8, z, a: 1.7, b: 1.7, c: 1.5, color: BRASS, gloss: 0.9 }),
        part({ joint: 'body', x, y, z, a: 7.4, b: 7.4, c: 2.4, color: BRASS, gloss: 0.9 }),
        part({ joint: 'body', x, y, z: z + 1.2, a: 5.7, b: 5.7, c: 1.8, color: GLASS, gloss: 0.2 }),
        part({ joint: 'body', x: x + sin(at) * 2, y: y + cos(at) * 2, z: z + 3, a: 0.75, b: 2.8, c: 0.8, roll: -at, color: INK, gloss: 0 }),
        hand(x + 4.5, y - 6),
      ]
    }
    // A small one of its own kind, hopping at its side, does part of the work. Two dots are its face.
    case 'friend': {
      const k = 0.4, x = p.side * 37, up = max(0, sin(p.turn * 2 * PI)) * 5, { solids, face } = BUILD[look]({ ...REST, perk: 0.8, armL: 1.2, armR: 1.2 })
      return [
        ...solids.filter(s => s.joint !== 'tail').map(s => ({ ...s, x: x + s.x * k, y: up + s.y * k, z: s.z * k, a: s.a * k, b: s.b * k, c: s.c * k })),
        ...[-1, 1].map(side => part({ joint: 'body', x: x + side * face.gap * k * 0.95, y: up + face.y * k, z: 9, a: 1.15, b: 1.6, c: 1, color: face.ink, gloss: face.isScreen ? 0 : 0.9, glow: face.isScreen })),
      ]
    }
  }
}

const BUILD: Record<Look, (p: Pose) => Body> = { sprout, fox, robot }
const NECK = 18, MIDDLE = 27

function turn(x: number, y: number, cx: number, cy: number, angle: number): [number, number] {
  const s = Math.sin(angle), c = Math.cos(angle)
  return [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]
}

/** The character bent into a pose, in its own space (feet at 0,0). */
export function buildBody(look: Look, p: Pose): Body {
  const body = BUILD[look](p)
  const isBusy = p.prop === 'laptop' || p.prop === 'book'
  // The hands are on the thing, so the arms at the sides give way to them.
  if (p.prop !== 'none') body.solids = [...body.solids.filter(s => !(s.joint === 'armR' && p.prop !== 'friend') && !(s.joint === 'armL' && isBusy)), ...thing(look, p).map(s => ({ ...s, isThing: true }))]
  const wide = 1 / Math.sqrt(p.squash)
  const place = (x: number, y: number, isHead: boolean): [number, number] => {
    let q: [number, number] = [x, y]
    if (isHead) {
      q = turn(q[0], q[1], 0, NECK, -p.tilt)
      q[1] -= p.nod
    }
    q = [q[0] * wide, q[1] * p.squash]
    q = turn(q[0], q[1], 0, 0, -p.lean)
    return [q[0], q[1] + p.lift]
  }
  const whirl = (s: Solid): Solid => {
    if (p.spin === 0) return s
    const [x, y] = turn(s.x, s.y, 0, MIDDLE + p.lift, -p.spin)
    return { ...s, x, y, roll: s.roll - p.spin }
  }
  const solids = body.solids.map(s => {
    if (s.isThing) return s
    const isHead = s.joint === 'head' || s.joint === 'perk'
    const isLeg = s.joint === 'legL' || s.joint === 'legR'
    if (isLeg) return { ...s, y: s.y + p.lift }
    const [x, y] = place(s.x, s.y, isHead)
    return { ...s, x, y, a: s.a * wide, b: s.b * p.squash, roll: s.roll - p.lean - (isHead ? p.tilt : 0) }
  })
  const at = place(body.face.x, body.face.y, true), [fx, fy] = turn(at[0], at[1], 0, MIDDLE + p.lift, -p.spin)
  return { solids: solids.map(whirl), height: body.height, face: { ...body.face, x: fx, y: fy, roll: -p.lean - p.tilt - p.spin } }
}

// ---------------------------------------------------------------------------------- poses

const { sin, cos, abs, max, min, PI } = Math
const wave = (t: number, hz: number, phase = 0): number => sin((t * hz + phase) * 2 * PI)
/**
 * How each mood walks: `speed` in pixels a second, `steps` a second, `bounce` in pixels, `rest` the
 * seconds it stands between walks, `reach` how far one leg of a walk goes, `legs` how often it turns
 * around in one. A walk stays under about five seconds: what moves for longer beside text distracts.
 */
export type Gait = { speed: number; steps: number; bounce: number; rest: number; reach: number; legs: number }
export const GAIT: Record<Mood, Gait> = {
  calm: { speed: 20, steps: 1.4, bounce: 1.6, rest: 40, reach: 100, legs: 1 },
  curious: { speed: 28, steps: 1.9, bounce: 2, rest: 22, reach: 60, legs: 2 },
  focused: { speed: 24, steps: 1.7, bounce: 0.8, rest: 45, reach: 80, legs: 1 },
  confident: { speed: 36, steps: 1.8, bounce: 3.6, rest: 30, reach: 170, legs: 1 },
  proud: { speed: 32, steps: 1.7, bounce: 5.5, rest: 14, reach: 120, legs: 1 },
  relieved: { speed: 16, steps: 1.2, bounce: 1.4, rest: 30, reach: 60, legs: 1 },
  waiting: { speed: 26, steps: 1.8, bounce: 1.8, rest: 1e9, reach: 0, legs: 0 },
  asleep: { speed: 14, steps: 1.1, bounce: 1, rest: 1e9, reach: 0, legs: 0 },
  tired: { speed: 8, steps: 0.8, bounce: 0.6, rest: 60, reach: 36, legs: 1 },
  confused: { speed: 16, steps: 1.3, bounce: 1.4, rest: 25, reach: 28, legs: 2 },
  anxious: { speed: 34, steps: 3, bounce: 0.8, rest: 14, reach: 48, legs: 3 },
  stressed: { speed: 48, steps: 3.4, bounce: 1.6, rest: 11, reach: 56, legs: 4 },
  spiraling: { speed: 30, steps: 2.8, bounce: 1.2, rest: 8, reach: 20, legs: 6 },
  sorry: { speed: 10, steps: 1, bounce: 0.6, rest: 45, reach: 40, legs: 1 },
}

/** How a mood holds itself while it stands, `t` seconds in; `t` 0 is its still picture. */
export function stand(mood: Mood, t: number): Pose {
  const breath = wave(t, 0.28)
  const p: Pose = { ...REST, squash: 1 + breath * 0.012 }
  switch (mood) {
    case 'calm':
      return { ...p, mouth: 0.6, lookX: wave(t, 0.09) * 0.6, perk: 0.5 + wave(t, 0.14) * 0.12 }
    case 'curious':
      return { ...p, tilt: 0.2 + wave(t, 0.16) * 0.1, lean: 0.06, open: 1.18 * p.open, lookX: 0.5 + wave(t, 0.2) * 0.5, lookY: 0.4, perk: 1, brow: 6.6, browTilt: 0.05, mouth: 0.25, gape: 0.28, armR: 0.75 }
    case 'focused':
      return { ...p, lean: 0.05, nod: 1.5, open: 0.92 * p.open, lookY: -1, lookX: wave(t, 0.5) * 0.5, brow: 5.6, browTilt: -0.05, mouth: 0.35, blush: 0.2, perk: 0.75, armL: 0.62 + wave(t, 2.2) * 0.1, armR: 0.62 - wave(t, 2.2) * 0.1 }
    case 'confident':
      return { ...p, squash: 1.04 + breath * 0.01, lean: -0.05, open: 0.96 * p.open, brow: 6.6, browTilt: 0.06, mouth: 1, perk: 0.95, armL: 0.55, armR: 0.55, lookY: 0.15 }
    case 'proud':
      return { ...p, eye: 'smile', squash: 1.03, lift: max(0, wave(t, 0.9)) * 5, mouth: 1, gape: 0.6, perk: 1, armL: 1.65 + wave(t, 1.8) * 0.15, armR: 1.65 - wave(t, 1.8) * 0.15, blush: 0.95 }
    case 'relieved':
      return { ...p, eye: 'shut', squash: 0.97 + wave(t, 0.2) * 0.03, tilt: -0.07, mouth: 0.75, gape: 0.12 + max(0, wave(t, 0.2)) * 0.18, perk: 0.1, armL: 0.4, armR: 0.4, blush: 0.75, brow: 6, browTilt: 0.3 }
    case 'waiting':
      return { ...p, tilt: wave(t, 0.12) * 0.08, open: 1.08 * p.open, lookY: 0.7, brow: 6.2, browTilt: 0.1, mouth: 0.4, perk: 0.9, armR: 1.55 + (t % 6 < 1.6 ? wave(t, 2) * 0.3 : 0), legL: t % 4 > 2.6 ? max(0, wave(t, 2)) * 0.5 : 0 }
    case 'asleep':
      return { ...p, eye: 'shut', squash: 0.88 + wave(t, 0.16) * 0.025, tilt: 0.16, nod: 3, mouth: 0.15, gape: 0.14 + wave(t, 0.16) * 0.1, perk: -0.35, armL: 0, armR: 0, blush: 0.6 }
    case 'tired':
      return { ...p, squash: 0.94 + breath * 0.015, nod: 4 + max(0, wave(t, 0.1)) * 2, lean: 0.05, open: 0.42 * min(1, p.open + 0.2), lookY: -0.4, brow: 5, browTilt: 0.3, mouth: -0.2, gape: 0.05, perk: -0.75, armL: 0, armR: 0, blush: 0.1 }
    case 'confused':
      return { ...p, tilt: -0.24 + wave(t, 0.14) * 0.08, open: 1.02 * p.open, lookX: wave(t, 0.25) * 0.9, lookY: 0.35, brow: 6.4, browTilt: 0.32, mouth: -0.15, wave: 0.8, perk: 0.15, armR: 1.62 + wave(t, 1.4) * 0.12 }
    case 'anxious':
      return { ...p, lean: wave(t, 5) * 0.012, squash: 0.965, open: 1.2 * p.open, lookX: wave(t, 0.7) > 0 ? 0.9 : -0.9, brow: 6.4, browTilt: 0.55, mouth: -0.35, wave: 0.6, perk: -0.35, armL: 0.95, armR: 0.95, blush: 0, sweat: 0.55 }
    case 'stressed':
      return { ...p, lean: wave(t, 7) * 0.02, squash: 0.98, open: 0.95 * p.open, brow: 4.6, browTilt: 0.5, mouth: -0.9, gape: 0.38, perk: -0.1, armL: 1.6 + wave(t, 3) * 0.08, armR: 1.6 - wave(t, 3) * 0.08, blush: 1, sweat: 1 }
    case 'spiraling':
      return { ...p, eye: 'swirl', tilt: wave(t, 0.55) * 0.24, lean: wave(t, 0.55, 0.25) * 0.12, brow: 6.8, browTilt: 0.5, mouth: -0.5, wave: 1, gape: 0.1, perk: wave(t, 0.55, 0.4) * 0.6 - 0.2, armL: 0.95 + wave(t, 0.55) * 0.35, armR: 0.95 - wave(t, 0.55) * 0.35, blush: 0.2, sweat: 0.7 }
    case 'sorry':
      return { ...p, nod: 3, tilt: 0.1, squash: 0.96, open: 0.92 * p.open, lookY: 0.75, lookX: -0.2, brow: 5.8, browTilt: 0.6, mouth: -0.45, perk: -0.6, armL: 0.75, armR: 0.75, blush: 0.75 }
  }
}

/** The same mood walking: `phase` counts steps, `dir` is where to. */
export function walk(mood: Mood, t: number, phase: number, dir: -1 | 1): Pose {
  const p = stand(mood, t)
  const gait = GAIT[mood]
  const swing = sin(phase * PI)
  const isSlumped = mood === 'tired' || mood === 'sorry'
  const reach = isSlumped ? 0.45 : mood === 'anxious' ? 0.55 : 1
  const isHoldingArms = mood === 'stressed' || mood === 'anxious' || mood === 'confused' || mood === 'proud'
  return {
    ...p,
    eye: p.eye === 'shut' ? 'dot' : p.eye,
    yaw: dir * 0.8,
    lift: abs(cos(phase * PI)) * gait.bounce,
    squash: p.squash * (1 - max(0, abs(sin(phase * PI)) - 0.8) * 0.1),
    tilt: p.tilt * 0.5,
    lean: dir * (mood === 'stressed' || mood === 'anxious' ? 0.13 : mood === 'confident' || mood === 'proud' ? -0.05 : 0.045) + p.lean * 0.4,
    legL: swing * reach,
    legR: -swing * reach,
    lookX: dir * 0.4,
    ...(!isHoldingArms && { armL: 0.2 + swing * 0.5 * reach, armR: 0.2 - swing * 0.5 * reach }),
  }
}

/** Being stroked: eyes closed with pleasure, leaning into the hand. Never a mood: it passes. */
export const petted = (mood: Mood, t: number): Pose => ({ ...stand(mood, t), eye: 'smile', open: 1, brow: 0, tilt: wave(t, 1.1) * 0.12, squash: 0.95 + wave(t, 2.2) * 0.02, mouth: 0.9, gape: 0, wave: 0, blush: 1, perk: -0.1 + wave(t, 1.1) * 0.15, armL: 0.35, armR: 0.35, sweat: 0 })

/** Held in the air by the pointer, swinging with it. */
export const held = (t: number, swing: number): Pose => ({ ...REST, squash: 1.07, spin: max(-0.6, min(0.6, swing)), open: 1.2, brow: 6.8, browTilt: 0.2, mouth: 0.2, gape: 0.45, perk: 1, armL: 1.35 + wave(t, 2.6) * 0.25, armR: 1.35 - wave(t, 2.6) * 0.25, legL: wave(t, 2.6) * 0.7, legR: -wave(t, 2.6) * 0.7 })

/** Flying after a throw. */
export const flying = (spin: number): Pose => ({ ...REST, spin, squash: 1.05, open: 1.2, brow: 7, browTilt: 0.15, mouth: 0.8, gape: 0.8, perk: -0.2, armL: 1.7, armR: 1.7, legL: 0.7, legR: -0.7 })

/** Just landed: flattened, then dizzy for a moment after a hard landing. */
export const landed = (t: number, isHard: boolean): Pose => ({ ...REST, squash: 1 - 0.26 * Math.exp(-t * 7) * cos(t * 17), eye: isHard ? 'swirl' : 'dot', mouth: isHard ? 0.1 : 0.7, wave: isHard ? 0.8 : 0, tilt: isHard ? wave(t, 1) * 0.16 : 0, armL: 0.8, armR: 0.8, perk: 0.2 })

/** The same mood with a step under way: what it holds, and what it does with it. Only for moods that are at work. */
export function atWork(mood: Mood, doing: Doing, t: number): Pose {
  const p = stand(mood, t)
  if (mood !== 'focused' && mood !== 'curious' && mood !== 'confident') return p
  switch (doing) {
    case '': return p
    case 'edit': return { ...p, prop: 'laptop', nod: 1, lookY: -1, armL: 0.62 + wave(t, 2.6) * 0.1, armR: 0.62 - wave(t, 2.6) * 0.1 }
    // Line after line, and a page now and then.
    case 'read': return { ...p, prop: 'book', tilt: 0.04, nod: 1.5, lookY: -1, lookX: -0.9 + ((t * 0.7) % 1) * 1.8, turn: min(1, (t % 5) / 0.7), gape: 0, armR: 0.3 }
    case 'run': return { ...p, tilt: 0.05, lookX: 0.9, lookY: wave(t, 0.11) > 0.4 ? 0.5 : -0.9, turn: (t * 0.25) % 1, prop: 'watch', armL: 0.2 }
    case 'wait': return { ...p, tilt: 0.08, lookX: 0.9, lookY: -0.8, turn: (t * 0.08) % 1, prop: 'watch', armL: 0.45, legL: max(0, wave(t, 1.6)) * 0.6, open: 0.85 * p.open, mouth: 0.1 }
    case 'help': return { ...p, tilt: -0.1, lookX: -1, lookY: -0.6, mouth: 0.9, armL: 0.9 + wave(t, 1.2) * 0.12, prop: 'friend', turn: (t * 0.8) % 1 }
    case 'think': return { ...p, tilt: 0.12 + wave(t, 0.13) * 0.05, nod: 0, lean: 0, lookX: 0.6 + wave(t, 0.11) * 0.4, lookY: 0.95, brow: 6.4, browTilt: 0.02, mouth: 0.1, gape: 0, armL: 0.12, prop: 'chin' }
  }
}

const LENGTHS = ['lift', 'squash', 'lean', 'nod', 'tilt', 'yaw', 'perk', 'armL', 'armR', 'legL', 'legR', 'open', 'lookX', 'lookY', 'brow', 'browTilt', 'mouth', 'gape', 'wave', 'blush', 'sweat', 'turn', 'tail', 'spin'] as const
/** On the way from one pose to another, `k` from 0 to 1. What cannot be halfway changes behind a blink. */
export function between(a: Pose, b: Pose, k: number): Pose {
  const s = k * k * (3 - 2 * k), p: Pose = { ...(k < 0.5 ? a : b) }
  for (const key of LENGTHS) p[key] = a[key] + (b[key] - a[key]) * s
  // A brow that appears comes in at its own height, not up from the eye.
  if (a.brow === 0 || b.brow === 0) p.brow = k < 0.5 ? a.brow : b.brow
  if (a.eye !== b.eye) p.open *= abs(2 * k - 1)
  return p
}
