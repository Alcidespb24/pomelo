import { describe, expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

const COLS = 150, ROWS = 42, W = 7.8, H = 16
const BESIDE = { plugin: 'pal', component: 'BesidePrompt', requestId: 'beside', props: { maxColumns: 18, floatRows: 14, floatColumns: COLS, isWorking: false, view: {} } } as const
const PANE = { plugin: 'pal', component: 'Pane', requestId: 'pal', props: { title: 'Pomelo', isFocused: false, bodyColumns: 50, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} } } as const

type Shape = { x: number; y: number; columns: number; rows: number; kind: 'interface' | 'conversation' }
const REACH: Shape = { x: 0, y: 0, columns: COLS, rows: 20, kind: 'interface' }
/** The message box, with a gutter of `gutter` columns at its right. */
const box = (gutter = 18): Shape => ({ x: 20, y: 36, columns: COLS - 20 - gutter, rows: 6, kind: 'interface' })
const line = (x: number, y: number, columns: number): Shape => ({ x, y, columns, rows: 1, kind: 'conversation' })

/** The engine under the mod, from memory. */
function world(on: On, stored: Record<string, unknown> = {}, isRefusing = false, onCall?: () => Promise<void>): { clock: ReturnType<typeof mock.clock>; filled: { text: string; mode?: string }[]; opened: string[]; sent: number[] } {
  const filled: { text: string; mode?: string }[] = [], opened: string[] = [], sent: number[] = []
  const refuse = (): void => { if (isRefusing) throw new Error('no') }
  const clock = mock.clock(on, { now: 1_800_000_000_000 })
  on('store.get', (_, e) => ({ value: stored[e.key] }))
  on('store.set', (_, e) => { refuse(); stored[e.key] = e.value; return { value: undefined } })
  on('command.register', () => { refuse(); return { value: { command: 'pal' } } })
  on('ui.open', (_, e) => { opened.push(e.id); return { value: { isPlaced: true } } })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.call', async (_, e) => { await onCall?.(); return ((e as unknown as { command?: string }).command?.startsWith('bad') ? { isError: true as const, result: undefined, text: 'Exit code 1\nError: broken' } : { result: {} }) })
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }))
  on('prompt.fill', (_, e) => { refuse(); filled.push({ text: e.text, mode: e.mode }); return { isFilled: true } })
  on('prompt.submit', (_, e) => { sent.push(1); return { text: e.text } })
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  return { clock, filled, opened, sent }
}
const begin = ($: Engine) => $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

type Node = { type?: string; props?: Record<string, unknown>; children?: Node } | string | null | undefined | boolean | readonly Node[]
type Patch = { l: number; t: number; r: number; b: number; isText: boolean }
/** The runs of each row of the picture. */
const rowsIn = (n: Node): Record<string, unknown>[][] => {
  if (Array.isArray(n)) return n.flatMap(rowsIn)
  const { props, children } = (n ?? {}) as { props?: Record<string, unknown>; children?: Node }, kids = [children].flat() as { props?: Record<string, unknown> }[]
  return props?.flexDirection === 'row' && kids.some(k => k?.props?.backgroundColor) ? [kids.map(k => k.props ?? {})] : children && typeof children === 'object' ? rowsIn(children) : []
}
/** Whether these are the picture's rows, one under the other. */
const position = (kids: readonly Node[]): boolean => (kids.flat()[0] as { props?: { flexDirection?: string } } | undefined)?.props?.flexDirection === 'row'
/** Every painted rectangle of what the walker drew, in pixels of its region. */
function painted(tree: unknown): Patch[] {
  const out: Patch[] = []
  let row = 0
  const go = (n: Node, x: number, y: number, high: number): void => {
    if (Array.isArray(n)) { for (const c of n) go(c, x, y, high); return }
    if (!n || typeof n !== 'object') return
    const { type, props = {}, children } = n as { type?: string; props?: Record<string, unknown>; children?: Node }
    const num = (v: unknown): number => (typeof v === 'number' ? v : 0)
    // A share of its row.
    const wide = (v: unknown): number => (typeof v === 'string' ? (parseFloat(v) / 100) * row : num(v) * W)
    const l = props.position === 'absolute' ? x + num(props.left) * W : x, t = props.position === 'absolute' ? y + num(props.top) * H : y
    const h = props.height === undefined ? high : num(props.height) * H
    if (props.backgroundColor !== undefined) out.push({ l, t, r: l + wide(props.width), b: t + h, isText: false })
    const kids = (Array.isArray(children) ? children : [children]) as Node[]
    if (type === 'Text') out.push({ l, t, r: l + String(kids.join('')).length * W, b: t + H, isText: true })
    if (props.flexDirection === 'row') { let at = l; for (const k of kids.flat() as Node[]) { go(k, at, t, h); at += wide((k as { props?: { width?: unknown } })?.props?.width) } } else if (props.flexDirection === 'column' && position(kids)) { row = num(props.width) * W; let at = t; for (const k of kids.flat() as Node[]) { const high = num((k as { props?: { height?: number } })?.props?.height) * H; go(k, l + num((k as { props?: { marginLeft?: number } })?.props?.marginLeft) * W, at, high); at += high } } else go(kids, l, t, h)
  }
  go(tree as Node, 0, 0, 0)
  return out
}
const covers = (ps: Patch[], shapes: readonly Shape[]): number => ps.filter(p => shapes.some(s => s.kind === 'conversation' && p.l < (s.x + s.columns) * W - 0.01 && p.r > s.x * W + 0.01 && p.t < (s.y + s.rows) * H - 0.01 && p.b > s.y * H + 0.01)).length
const middle = (ps: Patch[]): { x: number; foot: number } => { const body = ps.filter(p => !p.isText && p.b - p.t < 2); return { x: (Math.min(...body.map(p => p.l)) + Math.max(...body.map(p => p.r))) / 2, foot: Math.max(...body.map(p => p.b)) } }

async function placed($: Engine, shapes: readonly Shape[], columns = COLS) {
  const ui = await $.ui.mount({ ...BESIDE, surface: 'desktop' })
  await ui.resize({ columns, rows: ROWS })
  await ui.setBeneath(shapes)
  return { ui, look: async () => painted(await ui.drawn({ in: 'walker' })) }
}

describe('the companion on the message box', () => {
  test('stands in the gutter first, then walks on the top edge', async ($, on) => {
    world(on)
    await begin($)
    const { ui, look } = await placed($, [REACH, box()])
    const home = middle(await look())
    expect(home.x).toBeGreaterThan((COLS - 18) * W)
    // One line above the foot of the region, where its mood is written.
    expect(ROWS * H - home.foot).toBeGreaterThan(8)
    expect(ROWS * H - home.foot).toBeLessThan(18)
    expect(await ui.find({ in: 'walker', type: 'Text', text: 'calm' })).toBeDefined()
    // The reason shows beside it, for a while.
    expect(await ui.find({ in: 'walker', type: 'Text', text: 'Pomelo · calm' })).toBeDefined()
    await ui.advance(12_000)
    expect(Math.abs(middle(await look()).foot - 36 * H)).toBeLessThan(7)
    let isUp = false
    const moved = new Set<number>()
    for (let i = 0; i < 34; i++) { await ui.advance(1000); const m = middle(await look()); if (Math.abs(m.foot - 36 * H) < 7) { isUp = true; moved.add(Math.round(m.x / 10)) } }
    expect(isUp).toBe(true)
    expect(moved.size).toBeGreaterThan(3)
  })

  const TEXTS: Record<string, Shape[]> = {
    'a few lines': [REACH, box(), line(20, 35, 60), line(20, 33, 100), line(20, 31, 30)],
    'a full page': [REACH, box(), ...Array.from({ length: 14 }, (_, i) => line(20, 22 + i, 112))],
    'a full page and no gutter': [REACH, box(0), ...Array.from({ length: 14 }, (_, i) => line(20, 22 + i, 130 - i * 3))],
    'text at the right and in the gutter': [REACH, box(), line(100, 34, 32), line(20, 30, 90), line(134, 30, 14)],
  }
  for (const [name, shapes] of Object.entries(TEXTS)) test(`never paints on text: ${name}`, async ($, on) => {
    world(on)
    await begin($)
    // It stands on the free edge when the text arrives under it.
    const { ui, look } = await placed($, [REACH, box()])
    await ui.advance(12_000)
    await ui.setBeneath(shapes)
    expect(covers(await look(), shapes)).toBe(0)
    for (let i = 0; i < 5; i++) { await ui.advance(800); expect(covers(await look(), shapes)).toBe(0) }
    // Picked up and carried across the text, wherever it has gone.
    const parts = await look()
    const at = parts.length > 0 ? middle(parts) : { x: (COLS - 10) * W, foot: ROWS * H }
    const x = at.x / W, y = (at.foot - 30) / H
    await ui.pointer({ type: 'down', x: Math.floor(x), y: Math.floor(y), fine: { x, y }, button: 'left' })
    for (let i = 1; i < 7; i += 2) { await ui.pointer({ type: 'move', x: Math.floor(x - i * 9), y: Math.floor(y - i * 2), fine: { x: x - i * 9, y: y - i * 2 }, button: 'left' }); await ui.advance(50); expect(covers(await look(), shapes)).toBe(0) }
    await ui.pointer({ type: 'up', x: Math.floor(x - 54), y: Math.floor(y - 12), button: 'left' })
    for (let i = 0; i < 7; i++) { await ui.advance(200); expect(covers(await look(), shapes)).toBe(0) }
  })

  test('is picked up, thrown, and lands on its feet', async ($, on) => {
    world(on)
    await begin($)
    const shapes = [REACH, box()]
    const { ui, look } = await placed($, shapes)
    const home = middle(await look()), x = home.x / W, y = (home.foot - 30) / H
    await ui.pointer({ type: 'down', x: Math.floor(x), y: Math.floor(y), fine: { x, y }, button: 'left' })
    for (let i = 1; i <= 5; i++) { await ui.advance(50); await ui.pointer({ type: 'move', x: Math.floor(x - i * 5), y: Math.floor(y - i * 2), fine: { x: x - i * 5, y: y - i * 2 }, button: 'left' }) }
    const lifted = middle(await look())
    expect(lifted.foot).toBeLessThan(home.foot - 100)
    await ui.pointer({ type: 'up', x: Math.floor(x - 25), y: Math.floor(y - 10), button: 'left' })
    await ui.advance(150)
    expect(middle(await look()).x).toBeLessThan(lifted.x - 20)
    await ui.advance(4000)
    const down = middle(await look())
    expect(Math.min(Math.abs(down.foot - 36 * H), Math.abs(down.foot - ROWS * H))).toBeLessThan(7)
  })

  test('a stroke brings hearts and changes no mood; two clicks open the panel', async ($, on) => {
    const { opened } = world(on)
    await begin($)
    const { ui, look } = await placed($, [REACH, box()])
    const at = middle(await look()), x = at.x / W, y = (at.foot - 45) / H
    for (let i = 0; i < 12; i++) { const px = x + (i % 2 ? 1.6 : -1.6); await ui.pointer({ type: 'move', x: Math.floor(px), y: Math.floor(y), fine: { x: px, y } }); await ui.advance(60) }
    expect(await ui.find({ in: 'walker', type: 'Text', text: '♥' })).toBeDefined()
    for (let i = 0; i < 2; i++) { await ui.pointer({ type: 'down', x: Math.floor(x), y: Math.floor(y), fine: { x, y }, button: 'left' }); await ui.pointer({ type: 'up', x: Math.floor(x), y: Math.floor(y), fine: { x, y }, button: 'left' }); await ui.advance(100) }
    expect(opened).toContain('pal')
    const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
    expect(await pane.find({ type: 'Text', text: 'calm' })).toBeDefined()
  })

  test('stands still without the window’s focus and with reduced motion', async ($, on) => {
    world(on)
    await begin($)
    const { ui } = await placed($, [REACH, box()])
    await ui.advance(30_000)
    for (const still of [() => ui.setWindowFocused(false), async () => { await ui.setWindowFocused(true); await ui.setMotionReduced(true) }]) {
      await still()
      const before = JSON.stringify(await ui.drawn({ in: 'walker' }))
      for (let i = 0; i < 10; i++) { await ui.advance(5000); expect(JSON.stringify(await ui.drawn({ in: 'walker' }))).toBe(before) }
    }
    await ui.setMotionReduced(false)
    const before = JSON.stringify(await ui.drawn({ in: 'walker' }))
    await ui.advance(30_000)
    expect(JSON.stringify(await ui.drawn({ in: 'walker' }))).not.toBe(before)
  })

  test('between two stirs it holds still, but for a blink', async ($, on) => {
    world(on)
    await begin($)
    await $.command.run({ command: 'pal', args: 'corner', origin: { kind: 'composer' }, presentation: {} as never })
    const { ui } = await placed($, [REACH, box()])
    await ui.advance(8000)
    let last = '', still = 0
    for (let i = 0; i < 110; i++) { await ui.advance(100); const now = JSON.stringify(await ui.drawn({ in: 'walker' })); if (now === last) still++; last = now }
    expect(still).toBeGreaterThan(45)
    expect(still).toBeLessThan(105)
  })

  test('hardly works while it sleeps or waits', async ($, on) => {
    const { clock } = world(on)
    await begin($)
    await clock.advance(6 * 60_000)
    const { ui } = await placed($, [REACH, box()])
    await ui.advance(70_000)
    let last = JSON.stringify(await ui.drawn({ in: 'walker' })), changes = 0
    for (let i = 0; i < 80; i++) { await ui.advance(50); const now = JSON.stringify(await ui.drawn({ in: 'walker' })); if (now !== last) changes++; last = now }
    expect(changes).toBeLessThan(10)
  })

  test('keeps to its corner where the ceiling is too low to stand on the box', async ($, on) => {
    world(on)
    await begin($)
    const { ui, look } = await placed($, [{ ...REACH, rows: 34 }, box()])
    for (let i = 0; i < 30; i++) { await ui.advance(1500); expect(middle(await look()).x).toBeGreaterThan((COLS - 18) * W) }
  })

  test('falls when the release went to another window', async ($, on) => {
    world(on)
    await begin($)
    const { ui, look } = await placed($, [REACH, box()])
    const at = middle(await look()), x = at.x / W, y = (at.foot - 30) / H
    await ui.pointer({ type: 'down', x: Math.floor(x), y: Math.floor(y), fine: { x, y }, button: 'left' })
    await ui.pointer({ type: 'move', x: Math.floor(x - 30), y: Math.floor(y - 12), button: 'left' })
    await ui.advance(300)
    await ui.pointer({ type: 'move', x: Math.floor(x - 60), y: Math.floor(y - 12) })
    await ui.advance(3000)
    expect(Math.abs(middle(await look()).foot - 36 * H)).toBeLessThan(7)
  })

  test('its picture stays within what the app accepts', async ($, on) => {
    world(on)
    await begin($)
    for (const look of ['sprout', 'fox', 'robot']) {
      await $.command.run({ command: 'pal', args: `look ${look}`, origin: { kind: 'composer' }, presentation: {} as never })
      const { ui } = await placed($, [REACH, box()])
      for (let i = 0; i < 4; i++) {
        await ui.advance(700)
        const text = JSON.stringify(await ui.drawn({ in: 'walker' }))
        expect(text.length).toBeLessThan(97_000)
        // Runs that add up to more than their row would be squeezed, and the picture torn.
        for (const runs of rowsIn(JSON.parse(text) as Node)) if (runs.reduce((n, r) => n + parseFloat(String(r.width)), 0) > 100) expect(runs.every(r => r.flexShrink === 0)).toBe(true)
      }
      await ui.unmount()
    }
  })
})

describe('it never holds up the work', () => {
  test('with a store that is stuck, calls, prompts and turns go on', async ($, on) => {
    const { sent, clock } = world(on)
    on('state.set', () => new Promise<never>(() => {}))
    const started = begin($)
    await clock.advance(1000)
    await started
    await $.turn.start({ turnId: '1', text: 'x' } as never)
    await $.tool.call({ tool: 'Bash', command: 'npm test' } as never)
    await $.prompt.submit({ text: 'go on', origin: { kind: 'composer' } } as never)
    expect(sent.length).toBe(1)
    await $.session.end({ sessionId: 's', reason: 'clear' } as never)
  })
})

describe('in a narrow window', () => {
  /** Takes it by the ear and lets it down `columns` to the left. */
  const carry = async (ui: Awaited<ReturnType<typeof placed>>['ui'], from: { x: number; foot: number }, columns: number): Promise<void> => {
    const x = (from.x + 6) / W, y = (from.foot - 40) / H
    const at = (i: number) => ({ x: Math.floor(x - i), y: Math.floor(y - 1), fine: { x: x - i, y: y - 1 }, button: 'left' }) as const
    await ui.pointer({ type: 'down', x: Math.floor(x), y: Math.floor(y), fine: { x, y }, button: 'left' })
    for (let i = 1; i <= 10; i++) { await ui.pointer({ type: 'move', ...at((columns * i) / 10) }); await ui.advance(50) }
    await ui.advance(300)
    await ui.pointer({ type: 'up', ...at(columns) })
  }
  // The same 20 seconds of walking, in two halves: each test has five seconds of real time.
  for (const [from, places] of [[7000, 3], [17_000, 1]] as const) test(`without a gutter it keeps to the box, from second ${from / 1000}`, async ($, on) => {
    world(on)
    await begin($)
    // At this width, as at half of all, the last few pixels of the region belong to the box as well.
    const { ui, look } = await placed($, [{ ...REACH, columns: 140 }, { ...box(), columns: 120 }], 140)
    const seen = new Set<number>()
    await ui.advance(from)
    for (let i = 0; i < 50; i++) { await ui.advance(200); const m = middle(await look()); seen.add(Math.round(m.x / 10)); expect(Math.abs(m.foot - 36 * H)).toBeLessThan(12) }
    expect(seen.size).toBeGreaterThan(places - 1)
  })
  test('text on its way to the corner makes it leap once, not pace for ever', async ($, on) => {
    world(on, { choice: { name: 'Pomelo', look: 'robot', isCorner: true } })
    await begin($)
    const { ui, look } = await placed($, [REACH, box(0), line(105, 34, 8)])
    const home = middle(await look()).x
    await carry(ui, middle(await look()), 60)
    await ui.advance(9000)
    for (let i = 0; i < 6; i++) { await ui.advance(700); expect(Math.abs(middle(await look()).x - home)).toBeLessThan(12) }
  })
  test('taken by its side, it does not jump to the hand', async ($, on) => {
    world(on)
    await begin($)
    const { ui, look } = await placed($, [REACH, box()])
    await ui.advance(3000)
    const before = middle(await look()), x = (before.x + 20) / W, y = (before.foot - 12) / H
    await ui.pointer({ type: 'down', x: Math.floor(x), y: Math.floor(y), fine: { x, y }, button: 'left' })
    await ui.pointer({ type: 'move', x: Math.floor(x + 0.8), y: Math.floor(y), fine: { x: x + 0.8, y }, button: 'left' })
    expect(Math.abs(middle(await look()).x - before.x)).toBeLessThan(20)
  })
})

describe('the panel', () => {
  test('shows a bad mood, its reason, and a message that is only ever put in the box', async ($, on) => {
    const { filled, sent, clock } = world(on)
    await begin($)
    for (let i = 0; i < 6; i++) { await clock.advance(3000); await $.tool.call({ tool: 'Bash', command: 'bad thing' }) }
    await clock.advance(0) // no call waits for the mood
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    expect(await ui.find({ type: 'Text', text: 'spiraling' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /same call, same error, 6 times/ })).toBeDefined()
    await ui.press({ key: 'suggest' })
    expect(filled).toHaveLength(1)
    expect(filled[0]!.text).toContain('Pause before the next edit')
    // Added after a draft, never in its place.
    expect(filled[0]!.mode).toBe('append')
    expect(sent).toHaveLength(0)
  })

  test('lists the hard moments alone, and says what the moods mean when asked', async ($, on) => {
    const { clock } = world(on)
    await begin($)
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    expect(await ui.find({ type: 'Text', text: 'None so far.' })).toBeDefined()
    for (let i = 0; i < 4; i++) { await clock.advance(9000); await $.tool.call({ tool: 'Bash', command: 'bad thing' }) }
    await clock.advance(0)
    const said = async (): Promise<string> => JSON.stringify((await ui.findAll({ type: 'Text' })).map(t => t.text))
    expect(await said()).toContain('same error 3 times')
    expect((await said()).includes('None so far.')).toBe(false)
    expect(await ui.find({ type: 'Text', text: 'you corrected the work' })).toBeUndefined()
    await ui.press({ key: 'guide' })
    expect(await ui.find({ type: 'Text', text: 'you corrected the work' })).toBeDefined()
    await ui.press({ key: 'guide' })
    expect(await ui.find({ type: 'Text', text: 'you corrected the work' })).toBeUndefined()
  })

  test('its pictures keep their size, whatever the mood, the reason and the window do', async ($, on) => {
    const { clock } = world(on)
    await begin($)
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    const sizes = async (): Promise<string> => JSON.stringify((await ui.findAll({ type: 'Svg' })).map(s => [s.props.width, s.props.height, s.props.isInteractive ?? false]))
    const { ui: beside } = await placed($, [REACH, box()])
    const first = await sizes()
    expect(first.startsWith('[[560,340,false],[640,170,false]')).toBe(true)
    for (const isFocused of [false, true]) { await beside.setWindowFocused(isFocused); await clock.advance(0); expect(await sizes()).toBe(first) }
    for (let i = 0; i < 6; i++) { await clock.advance(9000); await $.tool.call({ tool: 'Bash', command: 'bad thing' }); await clock.advance(0); expect(await sizes()).toBe(first) }
  })

  test('draws on every surface', async ($, on) => {
    world(on)
    await begin($)
    for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
      const ui = await $.ui.mount({ ...PANE, surface })
      expect(await ui.find({ type: 'Text', text: 'calm' })).toBeDefined()
      expect((await ui.findAll({ type: 'Button' })).length).toBeGreaterThan(3)
      await ui.unmount()
    }
  })

  test('says what runs while it runs, and lets go when the call breaks', async ($, on) => {
    let during: unknown
    world(on, {}, false, async () => { for (let i = 0; i < 20 && !during; i++) during = await ui.find({ type: 'Text', text: 'reading cart.ts' }); throw new Error('gone') })
    await begin($)
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    await $.turn.start({ turnId: 't', text: 'x' } as never)
    await $.tool.call({ tool: 'Read', file_path: '/a/cart.ts', tool_use_id: 'u1' } as never).catch(() => undefined)
    expect(during).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'reading cart.ts' })).toBeUndefined()
  })
  test('a subagent’s failures are not the session’s mood', async ($, on) => {
    world(on)
    await begin($)
    for (let i = 0; i < 6; i++) await $.tool.call({ tool: 'Bash', command: 'bad thing', agentId: 'a1' } as never)
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    expect(await ui.find({ type: 'Text', text: 'calm' })).toBeDefined()
  })
})

describe('/pal', () => {
  const run = ($: Engine, args: string) => $.command.run({ command: 'pal', args, origin: { kind: 'composer' }, presentation: {} as never })
  test('renames, changes the character, keeps it in its corner, and remembers', async ($, on) => {
    const stored: Record<string, unknown> = {}
    const { opened } = world(on, stored)
    await begin($)
    expect((await run($, 'name   Bola\u0007 de  Nieve ')).text).toBe('Say hello to Bola de Nieve.')
    expect((await run($, 'name')).text).toContain('at least one character')
    const family = '\u{1f468}\u200d\u{1f469}\u200d\u{1f467}'
    expect((await run($, `name ${family.repeat(25)}`)).text).toBe(`Say hello to ${family.repeat(20)}.`)
    await run($, 'name Bola de Nieve')
    expect((await run($, 'look dragon')).text).toContain('Pick one')
    await run($, 'look fox')
    await run($, 'corner')
    expect(stored.choice).toEqual({ name: 'Bola de Nieve', look: 'fox', isCorner: true })
    expect((await run($, '')).text).toContain('Bola de Nieve is calm')
    expect(opened).toEqual(['pal'])
    const { ui, look } = await placed($, [REACH, box()])
    for (let i = 0; i < 40; i++) { await ui.advance(1200); expect(middle(await look()).x).toBeGreaterThan((COLS - 18) * W) }
  })

  test('a command, a store or a prompt box that refuses does no harm', async ($, on) => {
    const { clock } = world(on, {}, true)
    const toasts: string[] = []
    on('ui.toast', (_, e) => { toasts.push(String(e.text)); return { value: undefined } })
    await begin($)
    expect((await run($, 'name Bola')).text).toContain('for this session only')
    for (let i = 0; i < 6; i++) { await clock.advance(3000); expect(await $.tool.call({ tool: 'Bash', command: 'bad thing' })).toMatchObject({ isError: true }) }
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    await ui.press({ key: 'suggest' })
    expect(toasts).toHaveLength(1)
    await clock.advance(20 * 60_000)
    expect((await run($, '')).text).toContain('Bola is asleep')
  })

  test('a broken stored choice falls back', async ($, on) => {
    world(on, { choice: { name: 5, look: 'dragon', isCorner: 'yes' } })
    await begin($)
    expect((await run($, '')).text).toContain('Pomelo is calm')
  })
})
