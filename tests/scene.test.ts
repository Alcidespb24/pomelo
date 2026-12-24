import { describe, expect, test } from 'claude-code/testing'

import type { Look, Moment, Mood } from '../types'
import { GAIT, stand } from '../hooks/body'
import { RUNS_MAX, TALL, toStrips, trace, WIDE } from '../hooks/raster'
import { AIR, duration, isHard, portrait, scene, timeline } from '../hooks/scene'

const LOOKS: readonly Look[] = ['sprout', 'fox', 'robot'], MOODS = Object.keys(GAIT) as Mood[]
const clock = (at: number): string => new Date(at).toISOString().slice(11, 16)

/** What a strict reader would trip over: a reference to nothing, an id used twice, a number that is none, a tag left open. */
function faults(svg: string): string[] {
  const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map(m => m[1]!), out: string[] = []
  for (const m of svg.matchAll(/url\(#([^)]+)\)/g)) if (!ids.includes(m[1]!)) out.push(`no ${m[1]}`)
  if (new Set(ids).size !== ids.length) out.push('an id twice')
  if (/NaN|undefined|Infinity|null/.test(svg)) out.push('not a number')
  const open: string[] = []
  for (const m of svg.replace(/<style>.*?<\/style>/gs, '').matchAll(/<(\/?)([a-zA-Z]+)(?:\s[^<>]*?)?(\/?)>/g)) {
    if (m[3]) continue
    if (!m[1]) open.push(m[2]!)
    else if (open.pop() !== m[2]) out.push(`crossed ${m[2]}`)
  }
  return open.length > 0 ? [...out, `open ${open.join()}`] : out
}

describe('the large pictures', () => {
  test('every character has a sound picture in every place, moving and still', () => {
    for (const look of LOOKS) {
      expect(faults(portrait(look))).toEqual([])
      for (const mood of MOODS) {
        const moving = scene(look, mood, false), still = scene(look, mood, true)
        expect(faults(moving)).toEqual([])
        expect(faults(still)).toEqual([])
        expect(moving.length).toBeLessThan(131_072)
        expect(still).toContain('animation:none!important')
        expect(still.includes('@keyframes')).toBe(false)
        // The picture ends in the color its words stand on.
        expect(moving).toContain(`<stop offset="1" stop-color="${AIR[mood].ink}"/>`)
      }
    }
  })

  test('the way of the session names its dips', () => {
    const at = 1_800_000_000_000, seq: [Mood, number][] = [['calm', 60], ['focused', 300], ['spiraling', 90], ['confident', 200], ['sorry', 20], ['asleep', 9000], ['focused', 60]]
    let t = at
    const moments: Moment[] = seq.map(([mood, s]) => { const one = { at: t, mood, reason: `<b>"${mood}" & more` }; t += s * 1000; return one })
    const svg = timeline(moments, t, clock)
    expect(faults(svg)).toEqual([])
    expect(svg).toContain('class="dip">spiraling<')
    expect(svg).toContain('class="dip">sorry<')
    expect(svg.includes('class="dip">focused<')).toBe(false)
    expect(svg).toContain('long stretches shortened')
    expect(svg).toContain(clock(at))
    for (const few of [[], moments.slice(0, 1)]) expect(faults(timeline(few, t, clock))).toEqual([])
    // A long day keeps its marks inside the card.
    const day: Moment[] = Array.from({ length: 400 }, (_, i) => ({ at: at + i * 40_000, mood: MOODS[(i * 5) % MOODS.length]!, reason: 'x' }))
    const long = timeline(day, at + 400 * 40_000, clock)
    expect(faults(long)).toEqual([])
    expect(long.length).toBeLessThan(131_072)
    expect(Number(/<circle cx="([\d.]+)"/.exec(long)?.[1])).toBeLessThan(385)
  })

  test('hard moments are the low moods', () => {
    expect(MOODS.filter(isHard).sort()).toEqual(['anxious', 'confused', 'sorry', 'spiraling', 'stressed', 'tired'])
    expect(duration(59_700)).toBe('1 min')
  })
})

describe('the small picture', () => {
  for (const look of LOOKS) test(`packs the ${look} into few runs and stays true to what was traced`, () => {
    for (const mood of MOODS) {
      const frame = trace(look, stand(mood, 0.4), 0.3), strips = toStrips(frame)
      expect(strips.reduce((n, s) => n + s.runs.length + 1, 0)).toBeLessThan(RUNS_MAX + 1)
      let sum = 0, n = 0
      const solid = new Set<number>()
      for (const { y, x, runs } of strips) {
        let at = x
        for (const [wide, color] of runs) {
          if (color.length === 7) for (let k = 0; k < wide; k++) {
            const i = (y * WIDE + at + k) * 4
            solid.add(i)
            for (let c = 0; c < 3; c++) { sum += (parseInt(color.slice(1 + c * 2, 3 + c * 2), 16) - frame.rgba[i + c]!) ** 2; n++ }
          }
          at += wide
        }
      }
      expect(Math.sqrt(sum / n)).toBeLessThan(9)
      // Nothing solid is lost on the way.
      let missed = 0
      for (let i = 0; i < WIDE * TALL * 4; i += 4) if (frame.rgba[i + 3]! > 0.98 && !solid.has(i)) missed++
      expect(missed).toBe(0)
    }
  })
})
