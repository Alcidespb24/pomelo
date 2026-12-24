// scene.ts: the large picture in the pane, one small animated place for each mood, and the way the
// session went. Each is one SVG string: solids with soft light, moved by CSS alone, still on request.
import type { Look, Moment, Mood } from '../types'
import { buildBody, stand, type Body, type Pose, type RGB, type Solid } from './body'
import { across } from './raster'

const W = 400, H = 300
const f = (v: number): string => String(Math.round(v * 100) / 100)
const css = (c: RGB): string => `rgb(${Math.round(c[0])} ${Math.round(c[1])} ${Math.round(c[2])})`
const toward = (c: RGB, d: RGB, t: number): RGB => [c[0] + (d[0] - c[0]) * t, c[1] + (d[1] - c[1]) * t, c[2] + (d[2] - c[2]) * t]
const WHITE: RGB = [255, 255, 255]
const rgb = (s: string): RGB => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)]

/** The air of a place: its sky from the top down, its hills from far to near, its light, and the dark it fades into, on which the words stand. */
export type Air = { sky: readonly [string, string, string]; hills: readonly [string, string, string]; light: string; ink: string }
export const AIR: Record<Mood, Air> = {
  calm: { sky: ['#15406b', '#3f94a0', '#ffd9a0'], hills: ['#5fae9c', '#35817f', '#1f5c66'], light: '#ffe2a8', ink: '#0f3342' },
  curious: { sky: ['#17113f', '#43308c', '#a86cc6'], hills: ['#4f3c96', '#362a74', '#231c57'], light: '#a5ecff', ink: '#17113c' },
  focused: { sky: ['#10173a', '#212c5e', '#39437f'], hills: ['#2c3566', '#252d59', '#1a2147'], light: '#ffd98a', ink: '#0f1532' },
  confident: { sky: ['#2a4bb5', '#d9759f', '#ffd592'], hills: ['#9b78bd', '#6459a8', '#3a4390'], light: '#ffe6b0', ink: '#1f2a66' },
  proud: { sky: ['#260c4f', '#7a2888', '#f0668c'], hills: ['#6b2480', '#4f1a69', '#38114f'], light: '#ffd76a', ink: '#270b47' },
  relieved: { sky: ['#1c6a88', '#66bdb0', '#fff0c8'], hills: ['#7cc79a', '#469a80', '#24706c'], light: '#fff3cc', ink: '#134c5a' },
  waiting: { sky: ['#1f1d55', '#6f4d92', '#f7a07c'], hills: ['#5a4585', '#3f3470', '#2a2555'], light: '#ffdca0', ink: '#1a1845' },
  asleep: { sky: ['#0a0f35', '#1f2871', '#4a50b0'], hills: ['#333a8f', '#262c78', '#1a205f'], light: '#d5dcff', ink: '#0e1340' },
  tired: { sky: ['#2a1a4f', '#93426e', '#ff9d5e'], hills: ['#8a4470', '#5c3060', '#3d234d'], light: '#ffbd7d', ink: '#24153f' },
  confused: { sky: ['#2d2b55', '#6f6a99', '#cdbacf'], hills: ['#8782ad', '#5f5a8a', '#434070'], light: '#eee4ff', ink: '#252348' },
  anxious: { sky: ['#0f1c33', '#2b4a66', '#86a5b0'], hills: ['#3f6b88', '#2a5273', '#1a3a58'], light: '#c5e7f3', ink: '#0e1c30' },
  stressed: { sky: ['#3b0d24', '#9f2c3e', '#ff9264'], hills: ['#8a2f42', '#6b2136', '#491528'], light: '#ffc09a', ink: '#320b1e' },
  spiraling: { sky: ['#150a38', '#3c1a7a', '#7c39b4'], hills: ['#5a2c9c', '#43207d', '#2e155c'], light: '#e5b4ff', ink: '#150930' },
  sorry: { sky: ['#1b2742', '#435b7c', '#9aafc0'], hills: ['#5c7690', '#415a75', '#2b4059'], light: '#d8e7f8', ink: '#182237' },
}

/** Collects the gradients a picture uses, one for each color, lit by the place it is in. */
class Defs {
  private readonly made = new Map<string, string>()
  private readonly rim: RGB
  private readonly dusk: RGB
  constructor(air: Air) {
    this.rim = rgb(air.light)
    this.dusk = toward(rgb(air.ink), rgb(air.sky[1]), 0.45)
  }
  /** A round thing lit from the upper left, with the light of the place along its far edge. */
  ball(color: string | RGB): string {
    const c = typeof color === 'string' ? rgb(color) : color
    return this.put(`b${css(c)}`, id => `<radialGradient id="${id}" cx=".34" cy=".25" r=".86">${this.round(c)}</radialGradient>`)
  }
  /** One light over several solids, so that no seam shows between them. */
  skin(c: RGB, x: number, y: number, r: number): string {
    return this.put(`n${css(c)}`, id => `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${f(x)}" cy="${f(y)}" r="${f(r)}">${this.round(c)}</radialGradient>`)
  }
  /** A flat thing lit from above. */
  slab(color: string, depth = 0.35): string {
    const c = rgb(color)
    return this.put(`s${color}${depth}`, id => `<linearGradient id="${id}" x1=".25" y1="0" x2=".5" y2="1"><stop offset="0" stop-color="${css(toward(c, WHITE, 0.24))}"/><stop offset="1" stop-color="${css(toward(c, this.dusk, depth))}"/></linearGradient>`)
  }
  /** From the top down through these colors. */
  down(...stops: string[]): string {
    return this.put(`k${stops.join()}`, id => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${stops.map((s, i) => `<stop offset="${f(i / (stops.length - 1))}" stop-color="${s}"/>`).join('')}</linearGradient>`)
  }
  /** The same between two heights of the picture, whatever it fills: one light over many shapes. */
  over(from: number, to: number, ...stops: string[]): string {
    return this.put(`o${from} ${to} ${stops.join()}`, id => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${from}" x2="0" y2="${to}">${stops.map((s, i) => `<stop offset="${f(i / (stops.length - 1))}" stop-color="${s}"/>`).join('')}</linearGradient>`)
  }
  /** From full to nothing: outward as a glow, or downward as a beam. */
  glow(color: string, much = 0.85): string {
    return this.put(`g${color}${much}`, id => `<radialGradient id="${id}"><stop offset="0" stop-color="${color}" stop-opacity="${much}"/><stop offset=".45" stop-color="${color}" stop-opacity="${f(much * 0.32)}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>`)
  }
  beam(color: string, much = 0.5): string {
    return this.put(`m${color}${much}`, id => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity="${much}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient>`)
  }
  private round(c: RGB): string {
    return `<stop offset="0" stop-color="${css(toward(c, WHITE, 0.5))}"/><stop offset=".3" stop-color="${css(toward(c, WHITE, 0.14))}"/><stop offset=".58" stop-color="${css(c)}"/><stop offset=".88" stop-color="${css(toward(c, this.dusk, 0.5))}"/><stop offset="1" stop-color="${css(toward(toward(c, this.dusk, 0.3), this.rim, 0.42))}"/>`
  }
  private put(key: string, make: (id: string) => string): string {
    const at = [...this.made.keys()].indexOf(key), id = `d${at < 0 ? this.made.size : at}`
    if (at < 0) this.made.set(key, make(id))
    return `url(#${id})`
  }
  toString(): string {
    return `<defs>${[...this.made.values()].join('')}</defs>`
  }
}

// ------------------------------------------------------------------------------ the figure

/** A solid's outline, `grow` times as large; most are ellipses, the squared and tapered ones are traced. */
function outline(s: Solid, k: number, fill: string): string {
  const x = s.x * k, y = -s.y * k, turn = `rotate(${f((-s.roll * 180) / Math.PI)} ${f(x)} ${f(y)})`
  if (s.n === 2 && s.taper === 0) return `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(s.a * k)}" ry="${f(s.b * k)}" transform="${turn}" fill="${fill}"/>`
  let d = ''
  for (let i = 0; i < 56; i++) {
    const a = (i / 56) * 2 * Math.PI, co = Math.cos(a), si = Math.sin(a)
    const u = Math.sign(co) * Math.abs(co) ** (2 / s.n), v = Math.sign(si) * Math.abs(si) ** (2 / s.n)
    d += `${i === 0 ? 'M' : 'L'}${f(x + u * s.a * k * (1 - s.taper * (v * 0.5 + 0.5)))} ${f(y - v * s.b * k)}`
  }
  return `<path d="${d}Z" transform="${turn}" fill="${fill}" stroke="${fill}" stroke-width="1" stroke-linejoin="round"/>`
}

function drawFace(body: Body, p: Pose, k: number, d: Defs): string {
  const F = body.face, ink = css(F.ink), z = k * F.scale
  let out = ''
  // On the glass a line is light: a wide faint one under a bright one.
  const line = (path: string, w: number): string => {
    const one = (color: string, wide: number, more = ''): string => `<path d="${path}" fill="none" stroke="${color}" stroke-width="${f(wide * z)}" stroke-linecap="round" stroke-linejoin="round"${more}/>`
    return F.isScreen ? one(ink, w * 3.4, ' opacity=".16"') + one(ink, w * 2, ' opacity=".3"') + one('#c9fbff', w) : one(ink, w)
  }
  for (const side of [-1, 1]) {
    const [cx, cw] = across(side * (F.gap + 5), F.yaw)
    if (p.blush > 0) out += `<ellipse cx="${f(cx * z)}" cy="${f(4.6 * z)}" rx="${f(4.4 * cw * z)}" ry="${f(3 * z)}" fill="${d.glow(css(F.blush))}" opacity="${f(p.blush * 0.95)}"/>`
    const [ex, ew] = across(side * F.gap, F.yaw)
    const x = ex * z, lx = p.lookX * 0.9 * ew * z, ly = -p.lookY * 0.9 * z
    let eye = ''
    if (p.eye === 'swirl') {
      let path = ''
      for (let i = 0; i <= 44; i++) { const a = (i / 44) * 4.6 * Math.PI, r = (i / 44) * 4.5 * z; path += `${i ? 'L' : 'M'}${f(Math.cos(a * side) * r)} ${f(Math.sin(a * side) * r)}` }
      eye = `<g class="swirl">${line(path, 1)}</g>`
    } else if (p.eye === 'smile') eye = line(`M${f(-3.5 * z)} ${f(1.4 * z)}Q0 ${f(-4.6 * z)} ${f(3.5 * z)} ${f(1.4 * z)}`, 1.7)
    else if (p.eye === 'shut') eye = line(`M${f(-3.4 * z)} ${f(-1 * z)}Q0 ${f(3.8 * z)} ${f(3.4 * z)} ${f(-1 * z)}`, 1.5)
    else {
      const ry = 4.3 * Math.max(1, p.open) * z, rx = (F.isScreen ? 2.6 : 3.3) * Math.max(1, p.open * 0.96) * ew * z
      const lid = ry * (1 - 2 * p.open), slant = -p.browTilt * 0.9 * rx * side
      const isLow = p.open < 0.85, clip = `lid${side < 0 ? 'L' : 'R'}`
      const shape = F.isScreen ? `<rect x="${f(-rx)}" y="${f(-ry)}" width="${f(2 * rx)}" height="${f(2 * ry)}" rx="${f(rx)}" fill="${d.down('#e9feff', '#8ff6ff', '#4fdcf5')}"/>`
        : `<ellipse rx="${f(rx)}" ry="${f(ry)}" fill="${ink}"/><ellipse cy="${f(ry * 0.45)}" rx="${f(rx * 0.78)}" ry="${f(ry * 0.5)}" fill="${d.glow(css(toward(F.blush, WHITE, 0.15)), 0.9)}"/>`
      const shine = F.isScreen || p.open < 0.6 ? '' : `<circle cx="${f(-1.05 * z)}" cy="${f(-1.6 * z)}" r="${f(1.4 * z)}" fill="#fff"/><circle cx="${f(1.2 * z)}" cy="${f(1.7 * z)}" r="${f(0.75 * z)}" fill="#fff" opacity=".8"/>`
      const cutAt = `M${f(-rx * 1.3)} ${f(lid + slant)}L${f(rx * 1.3)} ${f(lid - slant)}`
      eye = isLow ? `<clipPath id="${clip}"><path d="${cutAt}V${f(ry * 1.3)}H${f(-rx * 1.3)}Z"/></clipPath><g clip-path="url(#${clip})">${shape}${shine}</g>${F.isScreen ? '' : line(cutAt, 1)}` : shape + shine
      eye = `<g class="look">${F.isScreen ? `<ellipse rx="${f(rx * 3)}" ry="${f(ry * 2.1)}" fill="${d.glow(ink, 0.6)}"/>` : ''}<g class="blink">${eye}</g></g>`
    }
    out += `<g transform="translate(${f(x + lx)} ${f(ly)})">${eye}</g>`
    if (p.brow > 0) {
      const by = -(p.brow + 0.9) * z, lean = p.browTilt * 3.1 * z
      out += `<g class="brow">${line(`M${f(x - side * 3 * ew * z)} ${f(by - lean)}L${f(x + side * 3 * ew * z)} ${f(by + lean)}`, 1.6)}</g>`
    }
  }
  const [mx, mw] = across(0, F.yaw), x = mx * z, y = 6.4 * z, wide = (4 + Math.abs(p.mouth) * 1.2) * mw * z
  if (p.gape > 0.06) {
    const g = (2.4 + p.gape * 2.6 + Math.max(0, p.mouth) * 0.9) * mw * z, deep = (p.gape * 7.2 + 1.2) * z, isUp = p.mouth >= 0
    const fill = F.isScreen ? '#8ff6ff' : '#5a1c30'
    out += isUp ? `<path d="M${f(x - g)} ${f(y - z)}Q${f(x)} ${f(y + 0.4 * z)} ${f(x + g)} ${f(y - z)}C${f(x + g)} ${f(y + deep)} ${f(x - g)} ${f(y + deep)} ${f(x - g)} ${f(y - z)}Z" fill="${fill}" stroke="${fill}" stroke-width="${f(0.7 * z)}" stroke-linejoin="round"/>${F.isScreen ? '' : `<ellipse cx="${f(x)}" cy="${f(y + deep * 0.52)}" rx="${f(g * 0.52)}" ry="${f(deep * 0.19)}" fill="#ff7f86"/>`}`
      : `<path d="M${f(x - g)} ${f(y + 2 * z)}C${f(x - g)} ${f(y - deep)} ${f(x + g)} ${f(y - deep)} ${f(x + g)} ${f(y + 2 * z)}Q${f(x)} ${f(y + 0.8 * z)} ${f(x - g)} ${f(y + 2 * z)}Z" fill="${fill}" stroke="${fill}" stroke-width="${f(0.7 * z)}" stroke-linejoin="round"/>`
  } else {
    let path = ''
    for (let i = -8; i <= 8; i++) {
      const m = (i / 8) * wide, u = m / (mw * z)
      const curl = p.mouth * (i / 8) ** 2 * 2.6 - p.mouth * 1.1 + p.wave * Math.sin(u * 1.75) * 0.95
      path += `${i === -8 ? 'M' : 'L'}${f(x + m)} ${f(y - curl * z)}`
    }
    out += line(path, 1.4)
  }
  if (p.sweat > 0) {
    const [sx] = across(F.gap + 7.4, F.yaw)
    out += `<g transform="translate(${f(sx * z)} ${f(-9 * z)})"><path class="sweat" d="M0 ${f(-4 * z)}C${f(1 * z)} ${f(-2 * z)} ${f(2 * z)} ${f(-0.6 * z)} ${f(1.9 * z)} ${f(0.4 * z)}A${f(1.9 * z)} ${f(1.9 * z)} 0 1 1 ${f(-1.9 * z)} ${f(0.4 * z)}C${f(-2 * z)} ${f(-0.6 * z)} ${f(-1 * z)} ${f(-2 * z)} 0 ${f(-4 * z)}Z" fill="${d.down('#eafaff', '#7cc8ff')}"/></g>`
  }
  return `<g transform="translate(${f(F.x * k)} ${f(-F.y * k)}) rotate(${f((-F.roll * 180) / Math.PI)})">${out}</g>`
}

/** The companion, feet at 0,0, `k` times its natural size, in groups the style sheet moves. */
export function figure(look: Look, p: Pose, k: number, d: Defs): string {
  const body = buildBody(look, p)
  const main = body.solids.find(s => s.joint === 'body')!, head = body.solids.filter(s => s.joint === 'head').reduce((a, b) => (b.a > a.a ? b : a))
  /** A soft spot of light or shade on a solid, at `u`, `v` of its half sizes. */
  const spot = (s: Solid, u: number, v: number, a: number, b: number, fill: string, turn = 0): string => {
    const co = Math.cos(s.roll), si = Math.sin(s.roll), x = f((s.x + u * s.a * co - v * s.b * si) * k), y = f(-(s.y + u * s.a * si + v * s.b * co) * k)
    return `<ellipse cx="${x}" cy="${y}" rx="${f(s.a * a * k)}" ry="${f(s.b * b * k)}" transform="rotate(${f((-s.roll * 180) / Math.PI + turn)} ${x} ${y})" fill="${fill}"/>`
  }
  const isGlass = (s: Solid): boolean => look === 'robot' && s.joint === 'head' && s.color[0] < 40
  const drawn = (s: Solid): string => {
    const isSkin = look === 'sprout' && (s === main || s === head)
    const shape = outline(s, k, isSkin ? d.skin(s.color, -9 * k, -40 * k, 50 * k) : d.ball(s.color))
    if (isGlass(s)) return shape + spot(s, -0.1, 0.62, 0.72, 0.3, d.glow('#9fc4ff', 0.42), 0) + spot(s, -0.62, 0.55, 0.16, 0.12, 'rgb(255 255 255/.55)', -28)
    if (s.glow) return `<circle cx="${f(s.x * k)}" cy="${f(-s.y * k)}" r="${f(s.a * 3.4 * k)}" fill="${d.glow(css(s.color), 0.75)}" class="lit"/>${shape}`
    if (s.gloss < 0.3 || s === main && look === 'sprout') return shape
    return shape + spot(s, -0.36, 0.5, 0.46, 0.34, d.glow('#ffffff', 0.32 + s.gloss * 0.5), -24) + (s.a > 9 && s.b > 9 ? spot(s, -0.5, 0.62, 0.11, 0.075, `rgb(255 255 255/${f(0.4 + s.gloss * 0.5)})`, -30) : '')
  }
  // Cheeks and muzzle sit on the head, though the middle of the head reaches farther out.
  const front = (s: Solid): number => s.z + s.c + (s.joint === 'head' && s !== head && s.z > 3 ? 20 : 0)
  const part = (joint: Solid['joint']): string => body.solids.filter(s => s.joint === joint).sort((a, b) => front(a) - front(b)).map(drawn).join('')
  const at = (x: number, y: number): string => `style="transform-origin:${f(x * k)}px ${f(-y * k)}px"`
  const arm = (joint: 'armL' | 'armR'): string => {
    const s = body.solids.find(o => o.joint === joint)!
    // The shoulder is the arm's upper end while it hangs, its inner end when raised.
    const end = s.b * 0.8, tx = s.x - Math.sin(s.roll) * end, ty = s.y + Math.cos(s.roll) * end
    return `<g class="${joint}" ${at(tx, ty)}>${part(joint)}</g>`
  }
  const isUp = (joint: 'armL' | 'armR'): boolean => p[joint] > 1
  const neck = at(0, 20)
  const isOne = look === 'sprout' // body and head are one round shape, with the belly over both
  const shade = isOne ? '' : `<ellipse cx="${f(main.x * k)}" cy="${f(-(main.y + main.b * 0.62) * k)}" rx="${f(main.a * 1.15 * k)}" ry="${f(main.b * 0.62 * k)}" fill="${d.glow('#120a2c', 0.62)}"/>`
  return `<g class="bob"><g class="breath">${part('tail') === '' ? '' : `<g class="tail" ${at(12, 9)}>${part('tail')}</g>`}<g class="head" ${neck}><g class="perk" ${at(0, 46)}>${part('perk')}</g></g>${isOne ? `${part('legL')}${part('legR')}${drawn(main)}<g class="head" ${neck}>${drawn(head)}</g>${body.solids.filter(s => s.joint === 'body' && s !== main).map(drawn).join('')}` : `${part('legL')}${part('legR')}${part('body')}${shade}`}${isUp('armL') ? '' : arm('armL')}${isUp('armR') ? '' : arm('armR')}${isOne ? '' : `<g class="head" ${neck}>${part('head')}</g>`}<g class="head" ${neck}>${drawFace(body, p, k, d)}</g>${isUp('armL') ? arm('armL') : ''}${isUp('armR') ? arm('armR') : ''}</g></g>`
}

/** How the parts move in each mood: [amount, seconds] for each class. */
type Moves = { bob?: [number, number]; head?: [number, number]; arms?: [number, number]; look?: [number, number]; shake?: [number, number]; breath?: [number, number]; blink?: boolean }
const MOVES: Record<Mood, Moves> = {
  calm: { head: [2.5, 6], look: [1.6, 9], breath: [1.6, 3.8], blink: true },
  curious: { head: [6, 3.6], look: [2.6, 4], breath: [1.2, 3], blink: true },
  focused: { arms: [9, 0.42], look: [2, 2.2], breath: [1, 3.2], blink: true },
  confident: { head: [2, 4], breath: [2, 3.2], blink: true },
  proud: { bob: [15, 0.95], arms: [12, 0.48], head: [4, 1.9] },
  relieved: { head: [3, 5], breath: [3.6, 4.6] },
  waiting: { head: [4, 5], arms: [13, 0.9], look: [1.8, 5], breath: [1.2, 3.4], blink: true },
  asleep: { head: [2, 5.6], breath: [4, 5.6] },
  tired: { head: [5, 6], breath: [2.4, 5], blink: true },
  confused: { head: [6, 5], arms: [7, 1.2], look: [3, 3.4], breath: [1.2, 3], blink: true },
  anxious: { shake: [0.9, 0.16], look: [3.6, 1.6], breath: [1.4, 1.6], blink: true },
  stressed: { shake: [1.2, 0.13], arms: [6, 0.4], head: [3, 1], breath: [1.6, 1.2], blink: true },
  spiraling: { head: [13, 1.9], arms: [16, 1.9], bob: [4, 0.95] },
  sorry: { head: [3, 4.6], look: [1.2, 6], breath: [1.4, 3.8], blink: true },
}

function moveCss(m: Moves): string {
  const sway = (name: string, part: string, [amount, s]: [number, number], how: (v: number) => string): string => `@keyframes ${name}{0%,100%{transform:${how(-amount)}}50%{transform:${how(amount)}}}.${part}{animation:${name} ${s}s ease-in-out infinite}`
  return [
    m.bob && `@keyframes bob{0%,100%{transform:translateY(0)}45%{transform:translateY(${-m.bob[0]}px)}}.bob{animation:bob ${m.bob[1]}s cubic-bezier(.35,.1,.4,1) infinite}`,
    m.head && sway('head', 'head', m.head, v => `rotate(${v}deg)`) + `@keyframes perk{0%,100%{transform:rotate(${m.head[0]}deg)}50%{transform:rotate(${-m.head[0]}deg)}}.perk{animation:perk ${m.head[1]}s ease-in-out .15s infinite}@keyframes tail{0%,100%{transform:rotate(-3deg)}50%{transform:rotate(5deg)}}.tail{animation:tail ${f(m.head[1] * 0.6)}s ease-in-out infinite}`,
    m.arms && sway('armL', 'armL', m.arms, v => `rotate(${v}deg)`) + sway('armR', 'armR', m.arms, v => `rotate(${-v}deg)`),
    m.look && `@keyframes look{0%,30%,100%{transform:translateX(0)}40%,58%{transform:translateX(${m.look[0]}px)}68%,90%{transform:translateX(${-m.look[0]}px)}}.look{animation:look ${m.look[1]}s ease-in-out infinite}`,
    m.breath && `@keyframes breath{0%,100%{transform:scale(1,1)}50%{transform:scale(${f(1 - m.breath[0] / 260)},${f(1 + m.breath[0] / 100)})}}.breath{animation:breath ${m.breath[1]}s ease-in-out infinite}`,
    m.shake && `@keyframes shake{0%,100%{transform:translateX(${-m.shake[0]}px)}50%{transform:translateX(${m.shake[0]}px)}}.pal{animation:shake ${m.shake[1]}s linear infinite}`,
    m.blink && '@keyframes blink{0%,94%,100%{transform:scaleY(1)}97%{transform:scaleY(.08)}}.blink{animation:blink 3.9s linear infinite}',
    '@keyframes swirl{to{transform:rotate(-360deg)}}.swirl{animation:swirl 1.8s linear infinite}@keyframes sweat{0%{transform:translateY(-3px);opacity:0}25%{opacity:1}100%{transform:translateY(16px);opacity:0}}.sweat{animation:sweat 1.9s ease-in infinite}',
  ].filter(Boolean).join('')
}

// ------------------------------------------------------------------------------ the places

type Place = { back: string; front?: string; style: string; at?: [number, number, number]; shade?: 'none' | 'sea' }
const each = (n: number, make: (i: number, r: (k: number) => number) => string): string => Array.from({ length: n }, (_, i) => make(i, k => { const v = Math.sin((i + 1) * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v) })).join('')
const FONT = 'font-family="ui-rounded,Segoe UI,system-ui,sans-serif" font-weight="800"'

const disc = (x: number, y: number, r: number, fill: string, more = ''): string => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${fill}"${more}/>`
/** A sun, a moon or a lamp, with its light in the air around it. */
const orb = (d: Defs, x: number, y: number, r: number, color: string, far = 4.6): string => disc(x, y, r * far, d.glow(color, 0.55), ' class="lit"') + disc(x, y, r * 1.9, d.glow(color, 0.75)) + disc(x, y, r, d.down('#ffffff', color))
/** A ridge across the picture, `high` from its dips to its tops, with light along its edge. */
function hill(d: Defs, y: number, high: number, color: string, from: number, light = ''): string {
  let p = ''
  for (let i = 0; i <= 20; i++) { const a = from + i * 0.42; p += `${i ? 'L' : 'M'}${f(-4 + i * 20.4)} ${f(y - high * (0.5 + 0.34 * Math.sin(a) + 0.16 * Math.sin(a * 2.3 + 1)))}` }
  return `<path d="${p}V304H-4Z" fill="${d.down(css(toward(rgb(color), WHITE, 0.16)), color, color)}" stroke-linejoin="round"/>${light ? `<path d="${p}" fill="none" stroke="${light}" stroke-width="1.6" opacity=".35" stroke-linejoin="round"/>` : ''}`
}
const hills = (d: Defs, air: Air, y = 196): string => hill(d, y, 46, air.hills[0], 0.6, air.light) + hill(d, y + 26, 34, air.hills[1], 3.4, air.light) + hill(d, y + 58, 22, air.hills[2], 5.2, air.light)
function cloud(d: Defs, x: number, y: number, k: number, name: string, color: string, much = 1): string {
  const puffs = [[-30, 6, 13], [-15, -3, 17], [6, -9, 21], [27, 0, 15], [40, 8, 10]] as const, c = rgb(color)
  return `<g class="${name}"><g transform="translate(${x} ${y}) scale(${k})" opacity="${much}" fill="${d.over(-30, 19, css(toward(c, WHITE, 0.42)), color, css(toward(c, [30, 24, 80], 0.32)))}"><rect x="-43" y="-3" width="93" height="22" rx="11"/>${puffs.map(([cx, cy, r]) => `<circle cx="${cx}" cy="${cy}" r="${r}"/>`).join('')}</g></g>`
}
const stars = (n: number, deep: number): string => each(n, (_, r) => disc(r(1) * 400, 6 + r(2) * deep, 0.7 + r(3) ** 3 * 1.7, '#fff', ` class="twinkle" style="animation-delay:${f(-r(4) * 4)}s"`))
/** Small lights that hang in the air. */
const motes = (d: Defs, n: number, color: string, from = 70, deep = 180): string => each(n, (_, r) => { const x = r(1) * 400, y = from + r(2) * deep, s = 1 + r(3) * 1.5; return `<g class="mote" style="animation-delay:${f(-r(4) * 7)}s;animation-duration:${f(5 + r(5) * 4)}s">${disc(x, y, s * 5, d.glow(color, 0.55))}${disc(x, y, s, '#fff')}</g>` })
const flower = (d: Defs, x: number, y: number, color: string, phase: number, k = 1): string => `<g transform="translate(${f(x)} ${f(y)}) scale(${k})"><g class="flower" style="animation-delay:${f(-phase * 4)}s"><path d="M0 22Q-2 10 0 0" stroke="#1d6b58" stroke-width="2.6" fill="none" stroke-linecap="round"/><path d="M0 14q8-7 11-1q-6 5-11 1" fill="#2f8f6c"/>${disc(0, -2, 13, d.glow(color, 0.35))}${each(5, i => disc(Math.cos(i * 1.257 - 1.57) * 5, -2 + Math.sin(i * 1.257 - 1.57) * 5, 4.4, d.ball(color)))}${disc(0, -2, 3, '#ffd35c')}</g></g>`
const waves = (y: number, high: number): string => { let p = `M-10 ${y}`; for (let x = -10; x < 500; x += 80) p += `Q${x + 20} ${y - high} ${x + 40} ${y}T${x + 80} ${y}`; return `${p}V310H-10Z` }
const spiral = (x: number, y: number, reach: number, turns: number, from: number): string => { let p = ''; for (let i = 0; i <= 170; i++) { const a = from + (i / 170) * turns * 2 * Math.PI, r = 10 + (i / 170) ** 1.35 * reach; p += `${i ? 'L' : 'M'}${f(x + Math.cos(a) * r)} ${f(y + Math.sin(a) * r)}` } return p }
const paper = (d: Defs, x: number, y: number, n: number, name: string): string => `<g${name ? ` class="${name}"` : ''}>${each(n, (i, r) => `<rect x="${f(x - 34 + r(1) * 10)}" y="${f(y - (i + 1) * 10)}" width="60" height="9.4" rx="2.4" fill="${d.slab(['#fff1dc', '#f2d8c4', '#ffe4cf'][i % 3]!, 0.42)}"/>`)}</g>`
/** A letter with some depth. */
const letter = (d: Defs, x: number, y: number, size: number, what: string, color: string, name: string, delay: number): string => `<g class="${name}" style="animation-delay:${f(delay)}s"><text x="${f(x + size * 0.05)}" y="${f(y + size * 0.07)}" ${FONT} font-size="${size}" fill="${css(toward(rgb(color), [20, 14, 70], 0.55))}">${what}</text><text x="${x}" y="${y}" ${FONT} font-size="${size}" fill="${d.down('#ffffff', color)}">${what}</text></g>`

const PLACES: Record<Mood, (d: Defs, air: Air) => Place> = {
  calm: (d, a) => ({
    back: `${orb(d, 300, 142, 27, '#ffdf94', 6)}${cloud(d, 78, 62, 0.95, 'drift', '#bfe0dc', 0.75)}${cloud(d, 330, 44, 0.7, 'drift2', '#c9dfe0', 0.6)}${hills(d, a)}${[[40, 212, 1], [66, 218, 0.75], [352, 216, 0.95], [376, 222, 0.7]].map(([x, y, k]) => `<g transform="translate(${x} ${y}) scale(${k})"><rect x="-2" y="-4" width="4" height="16" rx="2" fill="#24504f"/>${disc(0, -16, 15, d.ball('#3f9c80'))}</g>`).join('')}${motes(d, 9, '#ffe9a8', 120, 130)}`,
    front: `${each(8, (i, r) => flower(d, [18, 50, 80, 108, 296, 326, 356, 386][i]!, 252 + r(2) * 20, ['#ff9db5', '#fff0b8', '#c4b2ff', '#ffb48a'][i % 4]!, r(3), 0.85 + r(4) * 0.4))}<g class="fly"><g class="flap"><path d="M0 0C-4-12-15-12-14-3C-13 4-5 5 0 1C5 5 13 4 14-3C15-12 4-12 0 0Z" fill="${d.ball('#ffb454')}"/></g><rect x="-1" y="-5" width="2" height="10" rx="1" fill="#5b3326"/></g>`,
    style: '@keyframes fly{0%,100%{transform:translate(306px,204px)}25%{transform:translate(332px,176px)}50%{transform:translate(290px,160px)}75%{transform:translate(322px,214px)}}.fly{transform:translate(306px,204px);animation:fly 9s ease-in-out infinite}@keyframes flap{50%{transform:scaleX(.3)}}.flap{animation:flap .3s ease-in-out infinite}',
  }),
  curious: (d, a) => ({
    back: `${stars(34, 150)}<path d="M66 40a26 26 0 1 0 24 36a21 21 0 1 1-24-36Z" fill="#fff3d6"/>${disc(72, 64, 84, d.glow('#ffeccb', 0.4))}${hills(d, a)}${[[42, 256, 1.15, '#7de8ff'], [80, 268, 0.7, '#c79bff'], [366, 262, 0.95, '#ff9be0'], [22, 274, 0.6, '#ff9be0'], [390, 280, 0.6, '#7de8ff']].map(([x, y, k, c]) => `<g transform="translate(${x} ${y}) scale(${k})">${disc(0, -22, 48, d.glow(String(c), 0.5), ' class="lit"')}<path d="M-6 2Q-4-12-5-22H5Q4-12 6 2Z" fill="${d.slab('#f3e6ff')}"/><path d="M-26-20C-26-46 26-46 26-20C14-14-14-14-26-20Z" fill="${d.ball(String(c))}"/>${disc(-10, -30, 3.4, '#fff', ' opacity=".7"')}${disc(6, -26, 2.4, '#fff', ' opacity=".7"')}</g>`).join('')}${motes(d, 12, a.light, 90, 160)}`,
    front: `<g class="lens"><path d="M280 212L298 180" stroke="${d.slab('#a4623b')}" stroke-width="12" stroke-linecap="round"/><circle cx="315" cy="146" r="38" fill="${d.glow('#d9f6ff', 0.55)}"/><circle cx="315" cy="146" r="35" fill="#cfefff" opacity=".2"/>${disc(318, 150, 16, d.glow('#ffe58a', 0.9))}<path d="M318 138l3.6 8 8.6.8-6.4 5.8 1.8 8.4-7.6-4.2-7.4 4.2 1.6-8.4-6.4-5.8 8.6-.8z" fill="#ffe58a"/><circle cx="315" cy="146" r="35" fill="none" stroke="${d.slab('#ffcf6b')}" stroke-width="8"/><path d="M291 134Q298 117 316 117" stroke="#fff" stroke-width="5" stroke-linecap="round" fill="none" opacity=".85"/></g>`,
    style: '.lens{transform-origin:280px 212px;animation:lens 3.6s ease-in-out infinite}@keyframes lens{0%,100%{transform:rotate(-3deg)}50%{transform:rotate(6deg)}}', at: [180, 260, 3],
  }),
  focused: d => ({
    back: `<rect width="400" height="300" fill="${d.down('#171f4a', '#2a3468', '#333d78')}"/><rect x="34" y="30" width="112" height="116" rx="14" fill="${d.down('#0b1036', '#29358a', '#6a5fc0')}" stroke="#4d5796" stroke-width="7"/>${each(14, (_, r) => disc(44 + r(1) * 92, 40 + r(2) * 66, 0.8 + r(3), '#fff', ` class="twinkle" style="animation-delay:${f(-r(4) * 4)}s"`))}<path d="M42 140V118H56V104H70V122H84V98H98V126H112V112H138V140Z" fill="#141b48"/>${each(9, (_, r) => `<rect x="${f(46 + r(1) * 86)}" y="${f(124 + r(2) * 12)}" width="3" height="3" fill="#ffd98a" opacity=".8"/>`)}<path d="M90 34V146M38 88H142" stroke="#4d5796" stroke-width="4"/><path d="M322 84L236 236H416L356 84Z" fill="${d.beam('#ffdf9a', 0.42)}"/>${disc(339, 84, 74, d.glow('#ffdf9a', 0.6), ' class="lit"')}<rect x="335" y="82" width="8" height="150" rx="4" fill="${d.slab('#7f8ac4')}"/><path d="M304 86Q311 46 339 46Q367 46 374 86Z" fill="${d.ball('#ff8f5c')}"/><ellipse cx="339" cy="86" rx="35" ry="5" fill="#fff1c9"/><rect x="28" y="176" width="86" height="7" rx="3" fill="${d.slab('#5b66a8')}"/>${['#ff8f7a', '#7ee0b8', '#ffd35c', '#8fb0ff', '#d79bff'].map((c, i) => `<rect x="${36 + i * 12}" y="${148 - (i % 3) * 5}" width="10" height="${28 + (i % 3) * 5}" rx="2" fill="${d.slab(c)}"/>`).join('')}`,
    front: `<ellipse cx="200" cy="222" rx="96" ry="42" fill="${d.glow('#9fdcff', 0.4)}"/><path d="M-4 232H404V304H-4Z" fill="${d.down('#a4684a', '#5a3344', '#2c1c3c')}"/><rect x="-4" y="231" width="408" height="4" fill="#ffd2a0" opacity=".75"/><ellipse cx="339" cy="236" rx="27" ry="6" fill="${d.ball('#7f8ac4')}"/><path d="M134 244H266L276 254H124Z" fill="${d.slab('#9fb0dc')}"/><rect x="144" y="180" width="112" height="66" rx="9" fill="${d.slab('#d7e0f5', 0.5)}"/>${disc(200, 213, 15, d.glow('#8fd8ff', 0.8))}${disc(200, 213, 7, '#e9fbff')}<g opacity=".96"><rect x="18" y="196" width="98" height="66" rx="10" fill="#0d1436" stroke="#5a6cc8" stroke-width="1.6"/>${each(5, (i, r) => `<rect x="${30 + (i % 3) * 7}" y="${207 + i * 10}" width="${f(26 + r(1) * 40)}" height="4.6" rx="2.3" fill="${['#7ee0b8', '#8fb8ff', '#ffc27a'][i % 3]}" class="type" style="animation-delay:${f(i * 0.55)}s"/>`)}</g><g><path d="M310 226H336V244Q336 252 328 252H318Q310 252 310 244Z" fill="${d.slab('#ff8d7a')}"/><path d="M336 231q11 1 0 13" fill="none" stroke="#ff8d7a" stroke-width="4"/><path class="steam" d="M319 220q-6-7 0-14t0-14M328 220q-6-7 0-14" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".45"/></g>`,
    style: '@keyframes type{0%{transform:scaleX(0)}30%,88%{transform:scaleX(1)}100%{transform:scaleX(0)}}.type{transform-origin:30px 0;animation:type 5.5s ease-out infinite}@keyframes steam{0%{transform:translateY(6px);opacity:0}40%{opacity:.5}100%{transform:translateY(-10px);opacity:0}}.steam{animation:steam 2.8s ease-out infinite}', at: [200, 238, 3], shade: 'none',
  }),
  confident: (d, a) => ({
    back: `<g class="rays">${each(12, i => { const t = (i / 12) * 6.283; return `<path d="M200 170L${f(200 + Math.cos(t) * 420)} ${f(170 + Math.sin(t) * 420)}L${f(200 + Math.cos(t + 0.24) * 420)} ${f(170 + Math.sin(t + 0.24) * 420)}Z" fill="#fff" opacity=".13"/>` })}</g>${orb(d, 200, 158, 46, '#ffe3a0', 4.4)}${[[-30, 250, 74, 124, 178], [214, 260, 330, 104, 440], [96, 262, 142, 168, 196]].map(([l, b, x, y, r], i) => `<path d="M${l} ${b}L${x} ${y}L${r} ${b}Z" fill="${d.down(a.hills[i === 2 ? 1 : 0]!, a.hills[1], a.hills[2])}"/><path d="M${x} ${y}L${f(x! - (x! - l!) * 0.26)} ${f(y! + (b! - y!) * 0.26)}l10-5 9 9 9-10 10 9 ${f((r! - x!) * 0.1)}-6L${x} ${y}Z" fill="#fff" opacity=".9"/>`).join('')}<path d="M84 304L150 262Q200 246 250 262L316 304Z" fill="${d.slab('#7d74bd', 0.6)}"/><path d="M126 277L150 262Q200 246 250 262L276 279Q258 270 244 280T210 276T176 282T126 277Z" fill="#fff"/><rect x="290" y="146" width="6" height="128" rx="3" fill="${d.slab('#f3e4cf')}"/>${disc(293, 145, 5, d.ball('#ffd35c'))}<g class="flag"><path d="M296 150Q322 138 344 152T386 148V190Q364 202 342 190T296 192Z" fill="${d.slab('#ff5f6a', 0.3)}"/><path d="M340 156l4.4 9 10 1.2-7.4 6.8 2 10-9-5-9 5 2-10-7.4-6.8 10-1.2z" fill="#ffe08a"/></g>`,
    front: `${cloud(d, 40, 274, 1.7, 'drift', '#f3c4d8')}${cloud(d, 366, 280, 1.7, 'drift2', '#dcb4dc')}${cloud(d, 112, 294, 1.1, 'drift2', '#c9a6dc')}`,
    style: '.rays{transform-origin:200px 170px;animation:rays 70s linear infinite}@keyframes rays{to{transform:rotate(360deg)}}.flag{transform-origin:296px 170px;animation:flag 1.5s ease-in-out infinite}@keyframes flag{0%,100%{transform:skewY(-4deg)}50%{transform:skewY(5deg) scaleX(.95)}}', at: [200, 262, 2.95],
  }),
  proud: d => ({
    back: `${each(20, (_, r) => disc(r(1) * 400, r(2) * 170, 5 + r(3) * 12, d.glow(['#ffd76a', '#ff9bd0', '#b89bff'][Math.floor(r(4) * 3)]!, 0.3)))}<path d="M40-10L128 262H272L96-10Z" fill="${d.beam('#fff2c0', 0.55)}" class="beam"/><path d="M360-10L272 262H128L304-10Z" fill="${d.beam('#ffd0f0', 0.5)}" class="beam2"/>${[0, 1].map(side => `<g transform="${side ? 'translate(400 0) scale(-1 1)' : ''}"><path d="M-4-4H92Q86 90 40 150Q26 176 34 304H-4Z" fill="${d.slab('#c0264f', 0.55)}"/>${[18, 40, 62].map(x => `<path d="M${x}-4Q${x} 90 ${f(x * 0.5)} 160Q${f(x * 0.36)} 200 ${f(x * 0.44)} 304" stroke="#6d1238" stroke-width="5" fill="none" opacity=".4"/>`).join('')}<path d="M2 170Q26 180 46 146" stroke="#ffd35c" stroke-width="6" fill="none" stroke-linecap="round"/></g>`).join('')}<path d="M-4-4H404V14Q380 34 356 14Q332 34 308 14Q284 34 260 14Q236 34 212 14Q188 34 164 14Q140 34 116 14Q92 34 68 14Q44 34 20 14Q8 24-4 16Z" fill="${d.slab('#d92f5a', 0.4)}"/><ellipse cx="200" cy="292" rx="240" ry="38" fill="${d.ball('#6b2a86')}"/><path d="M124 224H276V304H124Z" fill="${d.down('#ffe08a', '#f0a63a', '#8a4a3a')}"/><ellipse cx="200" cy="224" rx="76" ry="10" fill="#fff0bd"/><text x="200" y="265" ${FONT} font-size="30" fill="#8a4a12" text-anchor="middle">1</text><g transform="translate(322 236)">${disc(0, -30, 46, d.glow('#ffd76a', 0.55), ' class="lit"')}<path d="M-25-58H25Q27-10 0-4Q-27-10-25-58Z" fill="${d.ball('#ffc83d')}"/><path d="M-25-50q-19 2-10 20t14 9M25-50q19 2 10 20t-14 9" fill="none" stroke="#f0ac2e" stroke-width="5.6"/><rect x="-5" y="-6" width="10" height="18" fill="#d9932a"/><rect x="-20" y="10" width="40" height="14" rx="4" fill="${d.slab('#8a4a5a')}"/><path d="M-14-50q-2 20 7 30" stroke="#fff" stroke-width="5" stroke-linecap="round" fill="none" opacity=".85"/></g>`,
    front: each(28, (i, r) => `<rect x="${f(r(1) * 400)}" y="-14" width="8" height="${f(5 + r(2) * 7)}" rx="1.6" fill="${['#ffd35a', '#7ee0b8', '#8fb8ff', '#ff8fb0', '#fff'][i % 5]}" class="confetti" style="animation-delay:${f(-r(3) * 5)}s;animation-duration:${f(3.6 + r(4) * 2.4)}s"/>`),
    style: '@keyframes confetti{0%{transform:translate(0,0) rotate(0)}100%{transform:translate(26px,330px) rotate(700deg)}}.confetti{transform-box:fill-box;transform-origin:center;animation:confetti 4s linear infinite}@keyframes beam{50%{opacity:.6}}.beam{animation:beam 3s ease-in-out infinite}.beam2{animation:beam 3s ease-in-out -1.5s infinite}', at: [200, 226, 2.6],
  }),
  relieved: (d, a) => ({
    back: `${orb(d, 200, 70, 34, '#fff2c4', 6)}<g class="rays">${[-2, -1, 0, 1, 2].map(i => `<path d="M${200 + i * 10} 70L${200 + i * 96 - 26} 304H${200 + i * 96 + 26}Z" fill="${d.beam('#fffbe0', 0.3)}"/>`).join('')}</g><g fill="none" stroke-width="10" class="bow">${['#ff8f8a', '#ffbd6e', '#ffec8a', '#8fe6a8', '#86c6ff', '#bf9dff'].map((c, i) => `<path d="M${22 + i * 10} 250A${178 - i * 10} ${168 - i * 10} 0 0 1 ${378 - i * 10} 250" stroke="${c}"/>`).join('')}</g>${cloud(d, 52, 58, 1.35, 'part', '#d9f0ee')}${cloud(d, 352, 52, 1.35, 'part2', '#d9f0ee')}${hills(d, a)}<ellipse cx="318" cy="268" rx="52" ry="10" fill="${d.down('#dff7ff', '#6fc0d0')}"/><ellipse cx="318" cy="268" rx="15" ry="3" fill="none" stroke="#fff" stroke-width="2" class="ripple"/>`,
    front: `<g class="drop"><path d="M0-9C5-1 7 4 0 8C-7 4-5-1 0-9Z" fill="${d.down('#ffffff', '#7fd4f5')}"/></g>${flower(d, 40, 254, '#ff9db5', 0.2, 1.2)}${flower(d, 72, 266, '#fff0b8', 0.7)}${flower(d, 104, 262, '#c4b2ff', 0.4, 0.85)}${flower(d, 380, 248, '#ffb48a', 0.5)}${motes(d, 8, '#fffbe0', 90, 150)}`,
    style: '@keyframes part{0%,100%{transform:translateX(0)}50%{transform:translateX(-16px)}}.part{animation:part 9s ease-in-out infinite}.part2{animation:part 9s ease-in-out -4.5s infinite}.bow{opacity:.5}@keyframes bow{0%,100%{opacity:.34}50%{opacity:.62}}.bow{animation:bow 6s ease-in-out infinite}@keyframes ripple{0%{transform:scale(.4);opacity:1}100%{transform:scale(2.6);opacity:0}}.ripple{transform-origin:318px 268px;animation:ripple 3s ease-out infinite}@keyframes drop{0%{transform:translate(318px,120px);opacity:0}12%{opacity:1}96%{transform:translate(318px,262px);opacity:1}100%{transform:translate(318px,264px);opacity:0}}.drop{transform:translate(318px,214px);animation:drop 3s ease-in infinite}',
  }),
  waiting: d => ({
    back: `${orb(d, 200, 196, 40, '#ffc08a', 5)}${stars(18, 80)}<path d="M-4 212V150H26V128H56V176H78V140H104V190H128V160H146V212ZM404 212V138H380V116H350V170H330V150H300V188H276V166H258V212Z" fill="${d.down('#4b3a80', '#5a4585')}"/>${each(26, (i, r) => `<rect x="${f(i % 2 ? r(1) * 134 : 266 + r(1) * 128)}" y="${f(152 + r(2) * 50)}" width="4" height="5" rx="1" fill="#ffd98a" opacity="${f(0.3 + r(3) * 0.6)}"/>`)}<path d="M-4 210H404V304H-4Z" fill="${d.down('#54407f', '#302a62', '#1f1c4c')}"/><path d="M-4 236H404" stroke="#ffd98a" stroke-width="4" stroke-dasharray="26 12" opacity=".45"/>${disc(84, 78, 88, d.glow('#ffe0a0', 0.7), ' class="lamp"')}<path d="M84 90L34 268H134Z" fill="${d.beam('#ffe0a0', 0.3)}"/><rect x="50" y="62" width="8" height="206" rx="4" fill="${d.slab('#3a3672')}"/><path d="M54 70Q54 48 84 52" fill="none" stroke="#3a3672" stroke-width="7"/><path d="M66 64Q84 40 102 64Z" fill="${d.slab('#4d4890')}"/>${disc(84, 68, 12, '#fff3cf')}<ellipse cx="54" cy="268" rx="17" ry="5" fill="#2a2660"/><g transform="translate(328 98)"><rect x="-5" y="34" width="10" height="134" rx="4" fill="${d.slab('#3a3672')}"/><ellipse cy="168" rx="19" ry="5" fill="#2a2660"/>${disc(0, 0, 66, d.glow('#ffe9c0', 0.4))}<circle r="40" fill="${d.ball('#6a62b8')}"/><circle r="32" fill="#fffaf0"/>${each(12, i => `<rect x="-1.4" y="-29" width="2.8" height="${i % 3 ? 4 : 7}" rx="1.4" fill="#5a5296" transform="rotate(${i * 30})"/>`)}<g transform="rotate(305)"><rect x="-2" y="-16" width="4" height="18" rx="2" fill="#2f2a66" class="hour"/></g><g transform="rotate(60)"><rect x="-1.4" y="-24" width="2.8" height="26" rx="1.4" fill="#ff6f61" class="minute"/></g><circle r="3.4" fill="#2f2a66"/></g>`,
    style: '.hour{animation:turn 60s linear infinite}.minute{animation:turn 5s linear infinite}@keyframes turn{to{transform:rotate(360deg)}}@keyframes lamp{0%,100%{opacity:1}50%{opacity:.8}}.lamp{animation:lamp 4s ease-in-out infinite}',
  }),
  asleep: (d, a) => ({
    back: `${orb(d, 92, 70, 34, '#e4e6ff', 5)}${disc(82, 62, 6, '#b9bff0', ' opacity=".55"')}${disc(102, 80, 4.5, '#b9bff0', ' opacity=".55"')}${disc(100, 58, 3, '#b9bff0', ' opacity=".55"')}${stars(48, 190)}${cloud(d, 128, 92, 0.95, 'drift', '#4a55b8', 0.9)}${cloud(d, 336, 74, 1.05, 'drift2', '#3d47a8', 0.9)}${[[300, 0, 34], [356, 0, 58], [30, 0, 118], [262, 0, 18]].map(([x, , y], i) => `<g class="hang" style="transform-origin:${x}px 0;animation-delay:${-i * 1.3}s"><path d="M${x} 0V${y}" stroke="#aab4ff" stroke-width="1" opacity=".5"/><path transform="translate(${x} ${y! + 7}) scale(.9)" d="M0-9l2.7 5.8 6.3.7-4.6 4.4 1.2 6.3L0 4.100l-5.6 3.1 1.2-6.3-4.6-4.4 6.3-.7z" fill="#ffe9a8"/></g>`).join('')}${hill(d, 232, 34, a.hills[0], 1.2, a.light)}<g class="cloudbed">${[[60, 268, 34], [98, 246, 38], [146, 262, 40], [254, 262, 40], [302, 246, 38], [342, 268, 34], [200, 268, 46]].map(([x, y, r]) => disc(x!, y!, r!, d.over(208, 296, '#eef1ff', '#a3aef2', '#4d57b5'))).join('')}<ellipse cx="200" cy="222" rx="92" ry="44" fill="${d.ball('#f4f1ff')}"/></g>`,
    front: `<g class="cover"><path d="M104 250Q128 214 172 222T238 218T296 250V304H104Z" fill="${d.down('#ff9fc0', '#c0629f', '#5b3a90')}"/><path d="M104 250Q128 214 172 222T238 218T296 250Q276 230 238 233T172 237T104 264Z" fill="#fff0f6"/>${each(7, i => `<path transform="translate(${124 + i * 25} ${264 + (i % 2) * 11}) scale(.62)" d="M0-9l2.7 5.8 6.3.7-4.6 4.4 1.2 6.300L0 4.100l-5.6 3.1 1.2-6.3-4.6-4.4 6.3-.7z" fill="#ffe9a8"/>`)}</g><path d="M-4 304V276Q24 252 56 268Q84 250 112 270Q156 262 200 276Q246 262 290 270Q318 250 346 268Q378 252 404 276V304Z" fill="${d.down('#a9b4f5', '#4d57b5')}"/>${letter(d, 268, 128, 22, 'z', '#cfd8ff', 'zzz', 0)}${letter(d, 288, 102, 31, 'z', '#cfd8ff', 'zzz', 0.9)}${letter(d, 316, 72, 42, 'Z', '#cfd8ff', 'zzz', 1.8)}`,
    style: '@keyframes zzz{0%{transform:translate(-7px,12px);opacity:0}35%{opacity:1}100%{transform:translate(9px,-18px);opacity:0}}.zzz{animation:zzz 4.2s ease-in-out infinite}@keyframes cover{50%{transform:scaleY(1.05)}}.cover{transform-origin:200px 304px;animation:cover 5.6s ease-in-out infinite}@keyframes hang{0%,100%{transform:rotate(-2deg)}50%{transform:rotate(2deg)}}.hang{animation:hang 6s ease-in-out infinite}', at: [200, 258, 2.75], shade: 'none',
  }),
  tired: (d, a) => ({
    back: `${orb(d, 200, 184, 78, '#ffb765', 3)}${[150, 166, 184, 204].map((y, i) => `<rect x="${110 - i * 6}" y="${y}" width="${180 + i * 12}" height="${3 + i * 1.6}" fill="${a.sky[1]}" opacity=".5"/>`).join('')}${cloud(d, 76, 78, 1.05, 'drift', '#b05a78', 0.8)}${cloud(d, 330, 104, 0.8, 'drift2', '#c06a78', 0.8)}${hills(d, a, 214)}<g class="pack"><path d="M136 256V132Q136 92 200 92T264 132V256Z" fill="${d.slab('#b0613f', 0.5)}"/><path d="M146 146Q200 126 254 146" stroke="#ffcf9a" stroke-width="3" fill="none" opacity=".6"/>${[['#ffd35c', 146, 78, 108], ['#7fb6d9', 156, 60, 92], ['#f0e0c8', 150, 42, 100], ['#e0708a', 168, 25, 68]].map(([c, x, y, w]) => `<rect x="${x}" y="${y}" width="${w}" height="18" rx="7" fill="${d.slab(String(c), 0.45)}"/>`).join('')}</g>`,
    front: `<g transform="translate(306 34)"><rect width="72" height="36" rx="10" fill="#1d1038" opacity=".72"/><rect x="72" y="11" width="6" height="14" rx="3" fill="#1d1038" opacity=".72"/><rect x="6" y="6" width="60" height="24" rx="6" fill="none" stroke="#ffe3cc" stroke-width="2.4"/>${disc(15, 18, 18, d.glow('#ff6b4a', 0.7), ' class="low"')}<rect x="10" y="10" width="9" height="16" rx="3" fill="#ff7a4d" class="low"/></g>`,
    style: '@keyframes low{0%,100%{opacity:1}50%{opacity:.35}}.low{animation:low 2.4s ease-in-out infinite}@keyframes pack{0%,100%{transform:rotate(-1.4deg)}50%{transform:rotate(1.8deg)}}.pack{transform-origin:200px 256px;animation:pack 6s ease-in-out infinite}',
  }),
  confused: (d, a) => ({
    back: `${orb(d, 96, 74, 24, '#f3e6ff', 5)}${hills(d, a)}<path d="M176 304Q170 262 120 238T8 208L-4 226Q70 238 96 262T112 304ZM224 304Q230 262 280 238T392 208L404 226Q330 238 304 262T288 304Z" fill="${d.down('#d9c8dc', '#8f86b4')}" opacity=".7"/><rect x="316" y="96" width="10" height="172" rx="4" fill="${d.slab('#8a5f52')}"/><g class="sign"><path d="M270 108H348L366 124L348 140H270Z" fill="${d.slab('#f0b878')}"/><path d="M286 124H332M322 116l10 8-10 8" stroke="#7a4a3c" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/></g><g class="sign2"><path d="M372 150H296L278 166L296 182H372Z" fill="${d.slab('#e59f74')}"/><path d="M358 166H310M320 158l-10 8 10 8" stroke="#7a4a3c" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/></g>`,
    front: `${letter(d, 58, 172, 52, '?', '#c8b0ff', 'ask', 0)}${letter(d, 156, 84, 32, '?', '#ffc9e4', 'ask', -1.2)}${letter(d, 246, 70, 40, '?', '#a9c4ff', 'ask', -2.1)}<g class="fog">${[[60, 270, 150], [330, 262, 160], [190, 292, 210]].map(([x, y, w]) => `<ellipse cx="${x}" cy="${y}" rx="${w}" ry="30" fill="${d.glow('#efe6ff', 0.6)}"/>`).join('')}</g>`,
    style: '@keyframes ask{0%,100%{transform:translateY(0) rotate(-6deg)}50%{transform:translateY(-10px) rotate(8deg)}}.ask{transform-box:fill-box;transform-origin:center;animation:ask 3.6s ease-in-out infinite}@keyframes fog{0%,100%{transform:translateX(-26px)}50%{transform:translateX(26px)}}.fog{animation:fog 12s ease-in-out infinite}@keyframes sign{0%,100%{transform:rotate(-2deg)}50%{transform:rotate(3deg)}}.sign{transform-origin:321px 124px;animation:sign 3s ease-in-out infinite}.sign2{transform-origin:321px 166px;animation:sign 3.6s ease-in-out -1s infinite}',
  }),
  anxious: d => ({
    back: `${disc(290, 120, 130, d.glow('#d8f2f5', 0.5))}${cloud(d, 60, 38, 2, 'drift', '#3a5672')}${cloud(d, 210, 24, 2, 'drift2', '#2f4a66')}${cloud(d, 350, 44, 2, 'drift', '#36526e')}<g><path d="M334 214L340 158H352L358 214Z" fill="${d.slab('#e6eef2', 0.5)}"/><path d="M337.5 190H354.500L356 202H336Z" fill="#d9626a"/><rect x="339" y="146" width="14" height="12" rx="3" fill="#ffe9a8"/>${disc(346, 152, 40, d.glow('#ffe9a8', 0.7), ' class="lit"')}<path d="M337 147L346 137L355 147Z" fill="#d9626a"/></g><path class="wave1" d="${waves(206, 12)}" fill="${d.down('#5f93ad', '#1f4664')}"/><path class="wave2" d="${waves(226, 14)}" fill="${d.down('#4a7f9f', '#183b58')}"/>`,
    front: `<path d="M106 226H294Q284 284 244 284H156Q116 284 106 226Z" fill="${d.slab('#b06a43', 0.55)}"/><path d="M98 216H302Q305 232 296 232H104Q95 232 98 216Z" fill="${d.slab('#f0a56c')}"/><path d="M122 250H278" stroke="#6b3a2c" stroke-width="2.6" opacity=".5"/>`,
    style: '@keyframes sea{from{transform:translateX(0)}to{transform:translateX(-80px)}}.wave1{animation:sea 5.6s linear infinite}.wave2{animation:sea 4s linear infinite}.wave3{animation:sea 3s linear infinite}@keyframes boat{0%,100%{transform:rotate(-4deg) translateY(2px)}50%{transform:rotate(4deg) translateY(-6px)}}.stage{transform-origin:200px 270px;animation:boat 2.8s ease-in-out infinite}', at: [200, 258, 2.75], shade: 'sea',
  }),
  stressed: d => ({
    back: `<rect width="400" height="300" fill="${d.down('#4a1230', '#a83a48', '#f08a62')}"/>${disc(200, 150, 190, d.glow('#ffb27a', 0.55))}<rect x="150" y="18" width="100" height="70" rx="10" fill="${d.down('#ffb78a', '#e06a62')}" stroke="#7a2540" stroke-width="6" opacity=".75"/><path d="M200 20V88M152 53H248" stroke="#7a2540" stroke-width="4" opacity=".75"/><g class="alarm">${disc(338, 78, 66, d.glow('#ff8a6a', 0.7))}${disc(316, 48, 11, d.ball('#ffc04d'))}${disc(360, 48, 11, d.ball('#ffc04d'))}<path d="M318 104l-9 12M358 104l9 12" stroke="#7a2540" stroke-width="6" stroke-linecap="round"/>${disc(338, 78, 33, d.ball('#ff5f56'))}${disc(338, 78, 25, '#fffaf0')}<path d="M338 62V78L349 84" stroke="#4a1a34" stroke-width="4.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>${paper(d, 66, 240, 15, 'pileA')}${paper(d, 342, 240, 9, 'pileB')}`,
    front: `<path d="M-4 238H404V304H-4Z" fill="${d.down('#a85a4a', '#5e2638', '#320b1e')}"/><rect x="-4" y="237" width="408" height="4" fill="#ffc9a0" opacity=".75"/>${paper(d, 118, 258, 4, '')}${paper(d, 290, 262, 3, '')}${each(4, (i, r) => disc([150, 166, 234, 250][i]!, [66, 50, 50, 66][i]!, 8 + r(1) * 4, d.glow('#ffffff', 0.9), ` class="puff" style="animation-delay:${f(i * 0.35)}s"`))}<g class="note"><rect width="26" height="31" rx="3" fill="#fff3e0"/><path d="M5 9H20M5 15H20M5 21H14" stroke="#d0957e" stroke-width="2.4"/></g>`,
    style: '@keyframes alarm{0%,100%{transform:rotate(-6deg)}50%{transform:rotate(6deg)}}.alarm{transform-origin:338px 78px;animation:alarm .18s linear infinite}@keyframes pile{0%,100%{transform:rotate(-1.6deg)}50%{transform:rotate(2deg)}}.pileA{transform-origin:66px 240px;animation:pile 1.8s ease-in-out infinite}.pileB{transform-origin:342px 240px;animation:pile 2.1s ease-in-out -.6s infinite}@keyframes puff{0%{transform:translateY(10px) scale(.4);opacity:0}30%{opacity:.8}100%{transform:translateY(-24px) scale(1.5);opacity:0}}.puff{opacity:.5;transform-box:fill-box;transform-origin:center;animation:puff 1.6s ease-out infinite}@keyframes note{0%{transform:translate(80px,60px) rotate(-20deg);opacity:0}12%{opacity:1}100%{transform:translate(150px,226px) rotate(250deg);opacity:0}}.note{transform:translate(104px,92px) rotate(18deg);animation:note 3s ease-in infinite}', at: [200, 262, 2.9], shade: 'none',
  }),
  spiraling: d => ({
    back: `<g class="spin">${each(4, i => `<path d="${spiral(200, 150, 320, 2.6, (i * Math.PI) / 2)}" fill="none" stroke="${['#a068ff', '#5f8dff', '#ff6fc0', '#6f3fd0'][i]}" stroke-width="22" stroke-linecap="round" opacity=".42"/>`)}</g>${disc(200, 150, 150, d.glow('#f0c8ff', 0.6), ' class="lit"')}${stars(24, 280)}<g class="orbit">${each(6, i => { const t = (i / 6) * 6.283, x = 200 + Math.cos(t) * 150, y = 146 + Math.sin(t) * 112; return i % 2 ? `<g transform="translate(${f(x)} ${f(y)}) rotate(${i * 40})"><rect x="-13" y="-16" width="26" height="32" rx="4" fill="${d.slab('#fff0e0')}"/><path d="M-7-7H7M-7 0H7M-7 7H2" stroke="#a58ad6" stroke-width="2.6"/></g>` : `<g transform="translate(${f(x)} ${f(y)})">${disc(0, 0, 26, d.glow('#ffc070', 0.5))}<path d="M-3-14h6l1 4 4 2 4-2 3 5-3 3v4l3 3-3 5-4-2-4 2-1 4h-6l-1-4-4-2-4 2-3-5 3-3v-4l-3-3 3-5 4 2 4-2z" fill="${d.ball('#ffb454')}"/>${disc(0, 0, 4.6, '#3c1a7a')}</g>` })}</g><ellipse cx="200" cy="272" rx="92" ry="16" fill="${d.ball('#7a4fd0')}"/><ellipse cx="200" cy="268" rx="80" ry="10" fill="#b48cff" opacity=".5"/>`,
    style: '.spin{transform-origin:200px 150px;animation:spin 18s linear infinite}@keyframes spin{to{transform:rotate(-360deg)}}.orbit{transform-origin:200px 146px;animation:orbit 14s linear infinite}@keyframes orbit{to{transform:rotate(360deg)}}', at: [200, 268, 2.95],
  }),
  sorry: (d, a) => ({
    back: `${disc(118, 84, 120, d.glow('#e6f0ff', 0.4))}${cloud(d, 80, 40, 1.9, 'drift', '#6f88a5')}${cloud(d, 250, 30, 2, 'drift2', '#5f7896')}${cloud(d, 372, 52, 1.6, 'drift', '#6a83a0')}${hills(d, a)}<ellipse cx="82" cy="270" rx="58" ry="11" fill="${d.down('#c9def0', '#5b7c9c')}"/><ellipse cx="82" cy="270" rx="15" ry="3" fill="none" stroke="#fff" stroke-width="2" class="ripple"/>`,
    front: `<g transform="translate(312 252)">${disc(0, -56, 50, d.glow('#ffb3cc', 0.4), ' class="lit"')}<path d="M0-6C-2-26 3-38 0-54" stroke="#4f9a6c" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M0-22q14-12 19-2q-10 9-19 2" fill="#5fb07c"/><g class="bloom">${each(6, i => `<ellipse cx="0" cy="-69" rx="7.4" ry="11" fill="${d.ball('#ff8fb0')}" transform="rotate(${i * 60} 0 -58)"/>`)}${disc(0, -58, 6.6, d.ball('#ffd35c'))}</g><path d="M-30-6H30L21 32H-21Z" fill="${d.slab('#d2794f', 0.45)}"/><rect x="-34" y="-14" width="68" height="13" rx="5" fill="${d.slab('#f09a6c')}"/><path d="M-12 1L-4 12L-12 20L-3 32" stroke="#7d3f28" stroke-width="2.6" fill="none"/><g transform="translate(-5 14) rotate(-24)"><rect x="-17" y="-6" width="34" height="12" rx="6" fill="#ffe3c4"/><rect x="-5" y="-6" width="10" height="12" fill="#f0bd90"/></g></g>${each(22, (_, r) => `<path d="M${f(r(1) * 420)}-14v14" stroke="#dcebfb" stroke-width="2.2" stroke-linecap="round" class="rain" style="animation-delay:${f(-r(2) * 1.7)}s"/>`)}`,
    style: '@keyframes rain{to{transform:translate(-18px,330px)}}.rain{opacity:.55;animation:rain 1.7s linear infinite}@keyframes bloom{0%,100%{transform:rotate(-5deg)}50%{transform:rotate(6deg)}}.bloom{transform-origin:0 -10px;animation:bloom 3.4s ease-in-out infinite}@keyframes ripple{0%{transform:scale(.4);opacity:1}100%{transform:scale(2.6);opacity:0}}.ripple{transform-origin:82px 270px;animation:ripple 2.4s ease-out infinite}', at: [186, 262, 2.95],
  }),
}

const COMMON = '@keyframes twinkle{0%,100%{opacity:.95}50%{opacity:.25}}.twinkle{animation:twinkle 3.4s ease-in-out infinite}@keyframes drift{0%,100%{transform:translateX(-10px)}50%{transform:translateX(14px)}}.drift{animation:drift 16s ease-in-out infinite}.drift2{animation:drift 21s ease-in-out -8s infinite}@keyframes flower{0%,100%{transform:rotate(-4deg)}50%{transform:rotate(5deg)}}.flower{transform-origin:0 22px;animation:flower 4.2s ease-in-out infinite}@keyframes mote{0%,100%{transform:translate(0,0);opacity:.2}50%{transform:translate(6px,-14px);opacity:1}}.mote{animation:mote 6s ease-in-out infinite}@keyframes lit{0%,100%{opacity:1}50%{opacity:.72}}.lit{animation:lit 4.8s ease-in-out infinite}'
const STILL = '*{animation:none!important}'

/** The companion in the place that fits its mood. `isStill` draws the same picture without any motion. */
export function scene(look: Look, mood: Mood, isStill: boolean): string {
  const air = AIR[mood], d = new Defs(air)
  const place = PLACES[mood](d, air)
  const [x, y, k] = place.at ?? [200, 262, 2.95]
  const pool = `<ellipse cx="200" cy="${y - 60}" rx="170" ry="130" fill="${d.glow(air.light, 0.3)}"/>`
  const shadow = place.shade === undefined ? `<ellipse cx="${x}" cy="${y}" rx="${f(34 * k)}" ry="${f(6.6 * k)}" fill="${d.glow('#0a0624', 0.8)}"/>` : ''
  const pal = `<g transform="translate(${x} ${y})"><g class="pal">${figure(look, stand(mood, mood === 'asleep' ? 0 : 0.6), k, d)}</g></g>`
  const inside = `${shadow}${pal}${place.front ?? ''}`
  const front = place.shade === 'sea' ? `<g class="stage">${inside}</g><path class="wave3" d="${waves(264, 13)}" fill="${d.down('#3f7596', '#12304a')}"/>` : inside
  const style = isStill ? STILL : `${COMMON}${moveCss(MOVES[mood])}${place.style}@media (prefers-reduced-motion:reduce){${STILL}}`
  const still = isStill ? place.style.replace(/@keyframes [\w-]+\{(?:[^{}]*\{[^{}]*\})*\}/g, '') : ''
  // Dark at its corners, and at its foot the very color the words under it stand on.
  const sky = d.down(...air.sky)
  const frame = `<radialGradient id="edge" cx=".5" cy=".45" r=".78"><stop offset=".62" stop-color="${air.ink}" stop-opacity="0"/><stop offset="1" stop-color="${air.ink}" stop-opacity=".62"/></radialGradient><linearGradient id="foot" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${air.ink}" stop-opacity="0"/><stop offset="1" stop-color="${air.ink}"/></linearGradient>`
  // It fills whatever box it gets, and what does not fit is cut at the top and the sides.
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMax slice"><style>${still}${style}</style><clipPath id="room"><rect width="${W}" height="${H}" rx="14"/></clipPath>${frame}${d}<g clip-path="url(#room)"><rect width="${W}" height="${H}" fill="${sky}"/>${place.back}${pool}${front}<rect width="${W}" height="${H}" fill="url(#edge)"/><rect y="252" width="${W}" height="49" fill="url(#foot)"/></g></svg>`
}

/** A small still portrait, for choosing a character. */
export function portrait(look: Look): string {
  const air = AIR[PORTRAIT[look]], d = new Defs(air)
  const picture = `<rect width="96" height="92" fill="${d.down(...air.sky)}"/><circle cx="48" cy="46" r="46" fill="${d.glow(air.light, 0.5)}"/><ellipse cx="48" cy="96" rx="66" ry="20" fill="${d.ball(air.hills[1])}"/><ellipse cx="48" cy="82" rx="30" ry="6" fill="${d.glow('#0a0624', 0.75)}"/><g transform="translate(48 82)">${figure(look, stand('calm', 0), 1.12, d)}</g>`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 92" width="96" height="92"><clipPath id="room"><rect width="96" height="92" rx="12"/></clipPath>${d}<g clip-path="url(#room)">${picture}</g></svg>`
}
const PORTRAIT: Record<Look, Mood> = { sprout: 'calm', fox: 'curious', robot: 'asleep' }

// ------------------------------------------------------------------------------ the way it went

type Lane = { name: string; color: string; moods: readonly Mood[] }
/** From well to badly. */
export const LANES: readonly Lane[] = [
  { name: 'good', color: '#1fb573', moods: ['confident', 'proud', 'relieved'] },
  { name: 'steady', color: '#7a8cf0', moods: ['calm', 'curious', 'focused', 'waiting', 'asleep'] },
  { name: 'unsure', color: '#eba21c', moods: ['confused', 'anxious', 'tired', 'sorry'] },
  { name: 'trouble', color: '#ee4f5e', moods: ['stressed', 'spiraling'] },
]
export const laneOf = (mood: Mood): number => LANES.findIndex(l => l.moods.includes(mood))
export const isHard = (mood: Mood): boolean => laneOf(mood) >= 2
/** How high the way runs in each mood, 1 at the top. */
const HEIGHT: Record<Mood, number> = {
  proud: 1, confident: 0.93, relieved: 0.86, focused: 0.74, curious: 0.77, calm: 0.68, waiting: 0.62, asleep: 0.58,
  tired: 0.38, sorry: 0.34, confused: 0.3, anxious: 0.22, stressed: 0.1, spiraling: 0.03,
}
const MINUTE = 60_000
/** Nothing is learned from the length of a pause, so a long stretch is drawn at most this long. */
const LONGEST = 10 * MINUTE
/** What the curve is drawn on. */
export const DEEP = '#1d2054'

/** Rounded first, so that nothing reads "60 s" or "1 h 60 min". */
export function duration(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000)), m = Math.round(ms / MINUTE)
  return s < 60 ? `${s} s` : m < 60 ? `${Math.max(1, m)} min` : `${Math.floor(m / 60)} h ${m % 60} min`
}
const escape = (s: string): string => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`).replace(/[\u0000-\u0008\u000b-\u001f\ufffe\uffff]/g, '')

/** The session as a way over hills and dips, oldest at the left: its height is how well it went, so no color has to say it. */
export function timeline(moments: readonly Moment[], now: number, clock: (at: number) => string): string {
  const last = moments.slice(-90), left = 14, right = 384, top = 34, low = 106, high = 146
  const spans = last.map((m, i) => ({ ...m, ms: Math.max(0, (last[i + 1]?.at ?? now) - m.at) }))
  const drawn = spans.map(s => Math.min(s.ms, LONGEST))
  const total = Math.max(MINUTE, drawn.reduce((a, b) => a + b, 0))
  const isShort = spans.some(s => s.ms > LONGEST)
  const room = right - left, least = 3
  // Short moods stay visible: each gets a least width, taken from the long ones.
  const wants = drawn.map(ms => Math.max(least, (ms / total) * room)), sum = Math.max(room, wants.reduce((a, b) => a + b, 0))
  let x = left, path = '', stops = ''
  const placed = spans.map((s, i) => { const w = (wants[i]! / sum) * room, at = { ...s, x, w, y: low - (low - top) * HEIGHT[s.mood], lane: Math.max(0, laneOf(s.mood)) }; x += w; return at })
  const end = x
  placed.forEach((s, i) => {
    // Level for as long as the mood lasted, and a soft slope to the next.
    const before = placed[i - 1], bend = Math.min(15, s.w / 2.2), from = s.x + (before ? bend : 0), to = s.x + s.w - (placed[i + 1] ? bend : 0)
    if (before) { const start = before.x + before.w - Math.min(15, before.w / 2.2), half = (start + from) / 2; path += `C${f(half)} ${f(before.y)} ${f(half)} ${f(s.y)} ${f(from)} ${f(s.y)}` } else path = `M${f(from)} ${f(s.y)}`
    path += `L${f(Math.max(from, to))} ${f(s.y)}`
    const share = (v: number): string => f(((v - left) / Math.max(1, end - left)) * 100)
    stops += `<stop offset="${share(from)}%" stop-color="${LANES[s.lane]!.color}"/><stop offset="${share(Math.max(from, to))}%" stop-color="${LANES[s.lane]!.color}"/>`
  })
  // The dips get their names, the deepest and longest first, where there is room for a word.
  const names: { l: number; r: number; text: string }[] = []
  for (const s of placed.filter(s => s.lane >= 2).sort((a, b) => b.lane - a.lane || b.ms - a.ms)) {
    const wide = s.mood.length * 5.9 + 4, at = Math.max(left + wide / 2, Math.min(right - wide / 2, s.x + s.w / 2)), l = at - wide / 2, r = at + wide / 2
    if (names.length < 5 && !names.some(n => l < n.r + 5 && r > n.l - 5)) names.push({ l, r, text: `<text x="${f(at)}" y="${low + 17}" text-anchor="middle" class="dip">${s.mood}</text>` })
  }
  const here = placed[placed.length - 1], color = here ? LANES[here.lane]!.color : '#fff'
  const picture = !here ? '' : `<linearGradient id="way" gradientUnits="userSpaceOnUse" x1="${left}" y1="0" x2="${f(end)}" y2="0">${stops}</linearGradient><linearGradient id="deep" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".62"/><stop offset="1" stop-color="#fff" stop-opacity=".04"/></linearGradient><mask id="fade"><rect y="${top - 6}" width="400" height="${low - top + 16}" fill="url(#deep)"/></mask><path d="${path}V${low + 5}H${left}Z" fill="url(#way)" mask="url(#fade)"/><path d="${path}" fill="none" stroke="url(#way)" stroke-width="7" stroke-linejoin="round" stroke-linecap="round" opacity=".28"/><path d="${path}" fill="none" stroke="#f4f3ff" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>${names.map(n => n.text).join('')}<circle cx="${f(end)}" cy="${f(here.y)}" r="11" fill="${color}" opacity=".35"/><circle cx="${f(end)}" cy="${f(here.y)}" r="5.6" fill="${color}" stroke="#fff" stroke-width="2.4"/>`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 ${high}"><style>text{font:10.5px system-ui,Segoe UI,sans-serif;fill:#b9bbe6}.dip{fill:#fff;font-size:11px}</style><path d="M${left} 24H${right}" stroke="#fff" stroke-opacity=".16"/><path d="M${left} ${low + 5}H${right}" stroke="#fff" stroke-opacity=".16"/><text x="${left}" y="17">going well</text>${isShort ? `<text x="${right}" y="17" text-anchor="end">long stretches shortened</text>` : ''}${picture}<text x="${left}" y="${high - 7}">${escape(last[0] ? clock(last[0].at) : '')}</text><text x="${right}" y="${high - 7}" text-anchor="end">now</text></svg>`
}
