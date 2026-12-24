// register.tsx: a small companion beside the message box. Session events go through moods.ts and
// come out as one mood with its reason; the walker draws it small, the pane draws it large.
// It only watches: no hook here changes a call, a prompt or an answer, and nothing is ever sent.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Choice, Look, Mood, Stage, Track } from '../types'
import { begin, note, readCall, readStep, sound, type Signal } from './moods'
import { AIR, DEEP, duration, isHard, LANES, laneOf, portrait, scene, timeline } from './scene'

const PANE = 'pal'
const LOOKS: readonly { look: Look; label: string }[] = [{ look: 'sprout', label: 'Sprout' }, { look: 'fox', label: 'Fox' }, { look: 'robot', label: 'Robot' }]
const FIRST: Choice = { name: 'Pomelo', look: 'sprout', isCorner: false }
const NAME_MAX = 20

const trackOf = atom({ plugin: 'pal', key: 'track' } as const, begin(0), { shape: 'track-3' })
const choiceOf = atom({ plugin: 'pal', key: 'choice' } as const, FIRST, { shape: 'choice-1' })
/** Still until the small one says the window is looked at, so nothing moves where nobody can tell. */
const stageOf = atom({ plugin: 'pal', key: 'stage' } as const, { isStill: true } as Stage, { shape: 'stage-1' })

const guideOf = atom({ plugin: 'pal', key: 'guide' } as const, { isOpen: false }, { shape: 'guide-1' })

/** What brings each mood about, in the order of the scale: see `judge` in moods.ts. */
const MEANS: Record<Mood, string> = {
  proud: 'a check passed after several failed tries, or a pull request was opened or merged',
  confident: 'a check passed in the last 5 minutes',
  relieved: 'a check that failed passes now',
  curious: 'it reads several things in a row, or a check passed in a way worth a look',
  focused: 'a step is running',
  calm: 'nothing runs and nothing stands out',
  waiting: 'Claude needs your answer or your permission',
  asleep: 'nothing happened for 5 minutes',
  tired: 'the context is nearly full, or was just compacted',
  sorry: 'you corrected the work',
  confused: 'the same error 3 times, or still there after 2 edits',
  anxious: 'the same error 4 times, or still there after 3 edits; or a risky command ran',
  stressed: 'the same error after 4 edits, or several things keep failing',
  spiraling: 'the same call and error 6 times, the same error after 6 edits, or two failing calls in turns',
}

/** One face for each mood, for the terminal, which has no room for the solid one. */
const FACES: Record<Mood, string> = {
  calm: '(•‿•)', curious: '(•o•)?', focused: '(•_•)', confident: '(•ᴗ•)', proud: '\\(^o^)/', relieved: '(-‿-)', waiting: '(•‿•)/',
  asleep: '(-_-)z', tired: '(=_=)', confused: '(•~•)?', anxious: '(°~°)', stressed: '(>_<)', spiraling: '(@_@)', sorry: '(._.)',
}

type Engine = EngineInterface

/** Where this session's context gets compacted, in tokens, for the window it was asked about. */
let room: { window: number; tokens: number } | undefined

/** The stored name and character, once they are read. A change made sooner would write over them. */
let loaded: Promise<void> = Promise.resolve()
const LOAD_MAX = 500

async function load($: Engine): Promise<void> {
  const kept = checked(await $.store.get('choice').catch(() => undefined))
  await update($, choiceOf, () => kept).catch(() => undefined)
}

/** What was told last. Facts are noted one after another, in the order they came. */
let told: Promise<void> = Promise.resolve()
/** How many facts wait for a store that is slow. Past this many, new ones are let go. */
let waiting = 0
const WAITING_MAX = 200

/**
 * Adds one fact. No hook waits for it: a companion that is slow, stuck or broken must never hold up a
 * call, a prompt or a turn, so nothing comes back and errors end here.
 */
function feel($: Engine, tell: (now: number) => Signal): void {
  if (waiting >= WAITING_MAX) return
  waiting++
  told = told.then(() => add($, tell)).then(() => { waiting-- })
}

async function add($: Engine, tell: (now: number) => Signal): Promise<void> {
  try {
    const now = await $.clock.now(), signal = tell(now)
    await update($, trackOf, (t: Track) => note(sound(t, now), signal, now), { lasts: 'transcript' })
  } catch { /* the next event tries again */ }
}

/** How full the context is. */
async function measure($: Engine, tokens: number, window: number): Promise<void> {
  // A large window is compacted long before it is full, so the fill counts toward that point.
  if (room?.window !== window && tokens > window * 0.2) {
    const usage = await $.session.usage({ breakdown: 'summary' }).catch(() => undefined)
    room = { window, tokens: usage?.context.breakdown?.autoCompactThreshold || window }
  }
  const most = Math.min(window, room?.window === window ? room.tokens : window)
  feel($, () => ({ type: 'context', full: (tokens / most) * 100 }))
}

/** A result nobody can read still ends its step. */
function safely<T>(make: () => T): T | null {
  try { return make() } catch { return null }
}

/** Without what cannot be seen, but for the joiner that makes one emoji of several. */
const clean = (name: string): string => name.replace(/(?<=\p{Extended_Pictographic}[\ufe0f\u{1f3fb}-\u{1f3ff}]?)\u200d(?=\p{Extended_Pictographic})|[\p{C}\p{Zl}\p{Zp}]/gu, c => (c === '\u200d' ? c : '')).replace(/\s+/g, ' ').trim()
/** A name's first letters, counted as a person counts them. */
const short = (name: string): string => [...new Intl.Segmenter().segment([...clean(name)].slice(0, 100).join(''))].slice(0, NAME_MAX).map(l => l.segment).join('').trim()

/** Changes the choice, and answers with what to add when it could not be kept for the next session. */
async function choose($: Engine, change: Partial<Choice>): Promise<string> {
  await loaded
  await update($, choiceOf, (c: Choice) => ({ ...checked(c), ...change }))
  return $.store.set('choice', await read($, choiceOf)).then(() => '', () => ' It could not be saved, so this lasts for this session only.')
}

async function rename($: Engine, typed: string): Promise<string> {
  const name = short(typed)
  if (name === '') return 'A name needs at least one character.'
  return `Say hello to ${name}.${await choose($, { name })}`
}

/** What a stored choice may hold: another version, or a person editing the file, may have left anything. */
function checked(value: unknown): Choice {
  const v = (typeof value === 'object' && value !== null ? value : {}) as Partial<Record<keyof Choice, unknown>>
  const name = typeof v.name === 'string' ? short(v.name) : ''
  return { name: name || FIRST.name, look: LOOKS.find(l => l.look === v.look)?.look ?? FIRST.look, isCorner: v.isCorner === true }
}

/** Adds a suggestion after whatever is typed in the prompt box. It never replaces a draft, and the person sends it, or not. */
async function suggest($: Engine, text: string): Promise<void> {
  try {
    const draft = await $.prompt.read().then(b => b.text, () => undefined)
    const { isFilled } = await $.prompt.fill({ text: draft?.trim() === '' ? text : `\n\n${text}`, mode: 'append' })
    if (isFilled) return
  } catch { /* said below */ }
  await $.ui.toast('The prompt box could not take the message right now.')
}

const clock = (at: number): string => {
  const d = new Date(at)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    // Each part stands alone: without its command it still walks, without its choice it is still there.
    await $.command.register({ name: 'pal', description: 'Your companion: open its panel, rename it, change the character, or keep it in its corner', argumentHint: '[name <name> | look sprout|fox|robot | corner | walk]' }).catch(() => undefined)
    loaded = load($)
    await Promise.race([loaded, $.clock.sleep(LOAD_MAX)])
    feel($, () => ({ type: 'resumed' }))
    // Moods also end by themselves: a reaction passes, a worry goes stale, a quiet session falls asleep.
    void $.clock.every(15_000, () => { feel($, () => ({ type: 'tick' })) })
    return started
  })

  on('session.end', async ($, e, next) => {
    // After /clear the same session goes on with an empty conversation, and no start is raised.
    if (e.reason === 'clear') feel($, () => ({ type: 'cleared' }))
    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    if (e.agentId !== undefined) {
      feel($, () => ({ type: 'helper' }))
      return next(e)
    }
    const id = String(e.tool_use_id)
    feel($, now => ({ type: 'step', step: readStep(e, id, now) }))
    try {
      const ran = await next(e)
      feel($, () => ({ type: 'call', id, call: safely(() => readCall(e, ran)) }))
      return ran
    } catch (error) {
      feel($, () => ({ type: 'call', id, call: null }))
      throw error
    }
  })

  on('prompt.submit', async ($, e, next) => {
    const kind = e.origin.kind
    if ((kind === 'composer' || kind === 'bridge' || kind === 'sdk') && !e.command && !e.isMeta) feel($, () => ({ type: 'prompt', text: e.text }))
    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) feel($, () => ({ type: 'turn', isStart: true }))
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) feel($, () => ({ type: 'turn', isStart: false, reason: e.reason }))
    return next(e)
  })

  on('session.state', async ($, e, next) => {
    feel($, () => ({ type: 'status', status: e.status, waitingFor: e.waitingFor }))
    return next(e)
  })

  on('session.measure', ($, e, next) => {
    const { tokens, window } = e.context
    if (tokens !== undefined && window > 0 && e.changed.includes('context')) void measure($, tokens, window)
    return next(e)
  })

  on('session.compact', async ($, e, next) => {
    const done = await next(e)
    if (e.agentId === undefined && e.trigger !== 'precompute' && done.skip === undefined) feel($, () => ({ type: 'compacted' }))
    return done
  })

  on('command.run', { command: 'pal' }, async ($, e) => {
    const [verb = '', ...others] = e.args.trim().split(/\s+/)
    const what = others.join(' ')
    switch (verb.toLowerCase()) {
      case '': {
        const { isPlaced } = await $.ui.open({ id: PANE, title: (await read($, choiceOf)).name })
        const t = sound(await read($, trackOf), await $.clock.now()), c = await read($, choiceOf)
        return { text: isPlaced ? `${c.name} is ${t.mood}: ${t.reason}.` : `${c.name} is ${t.mood}: ${t.reason}. This surface has no room for the panel.` }
      }
      case 'name':
      case 'rename':
        return { text: await rename($, what) }
      case 'look': {
        const pick = LOOKS.find(l => l.look === what.toLowerCase())
        if (!pick) return { text: 'Pick one: /pal look sprout, /pal look fox or /pal look robot.' }
        const note = await choose($, { look: pick.look })
        return { text: `${(await read($, choiceOf)).name} is a ${pick.look} now.${note}` }
      }
      case 'corner':
      case 'walk': {
        const isCorner = verb.toLowerCase() === 'corner', note = await choose($, { isCorner })
        return { text: (isCorner ? 'It stays in its corner. /pal walk lets it out again.' : 'It walks again.') + note }
      }
      default:
        return { text: 'Use /pal, /pal name <name>, /pal look sprout|fox|robot, /pal corner or /pal walk.' }
    }
  })

  on('ui.message', { component: 'BesidePrompt' }, async ($, e, next) => {
    const data = e.data as { type?: unknown; isStill?: unknown } | null
    if (data?.type === 'open') await $.ui.open({ id: PANE, title: (await read($, choiceOf)).name })
    if (data?.type === 'stage') { const isStill = data.isStill === true; await update($, stageOf, () => ({ isStill })) }
    return next(e)
  })

  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) => {
    const t = sound(await read($, trackOf), await $.clock.now()), c = await read($, choiceOf)
    const { maxColumns, floatColumns, floatRows } = e.props

    if (e.surface === 'terminal') {
      const { Box, Text } = $.ui.resolve(e)
      if (maxColumns < 10) return next(e)
      return (
        <Box flexDirection="column" width={10} alignItems="center">
          <Text wrap="truncate-end">{FACES[t.mood]}</Text>
          <Text dimColor wrap="truncate-end">{t.mood}</Text>
        </Box>
      )
    }

    if (e.surface !== 'desktop' || floatColumns < 12) return next(e)
    const { Box, Client } = $.ui.resolve(e)
    // A cell of no width takes no room; the region floating from it spans the chat, foot to reach.
    return (
      <Box width={0} height={1}>
        <Box position="absolute" right={-maxColumns} bottom={0} width={floatColumns} height={floatRows + 28}>
          <Client
            key="walker"
            module="./walker.ts"
            width={floatColumns}
            height={floatRows + 28}
            props={{ look: c.look, name: c.name, mood: t.mood, reason: t.reason, since: t.since, act: t.isBusy ? (t.running[0]?.act ?? (t.isTurn ? 'think' : 'help')) : '', isCorner: c.isCorner, gutter: maxColumns }}
          />
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input } = $.ui.resolve(e)
    const now = await $.clock.now()
    const t = sound(await read($, trackOf), now), c = await read($, choiceOf), { isStill } = await read($, stageOf)
    const help = t.help

    const pictures = e.surface === 'terminal' ? undefined : $.ui.resolve(e)
    const Svg = pictures && 'Svg' in pictures ? pictures.Svg : undefined
    const lasted = t.moments.map((m, i, all) => ({ ...m, ms: Math.max(0, (all[i + 1]?.at ?? now) - m.at) }))
    // The curve shows them all; the list keeps to the hard ones, or without a curve to the last ones.
    const listed = (Svg ? lasted.filter(m => isHard(m.mood)).slice(-5) : lasted.slice(-7)).reverse()
    const { isOpen } = await read($, guideOf), air = AIR[t.mood]

    // Both pictures have a size of their own and are never `isInteractive`: without a size, a frame is 150
    // pixels high, an image as high as the pane is wide, and either has no height until it is loaded.
    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="column" alignItems="center" backgroundColor={air.ink} borderStyle="round" borderColor={air.hills[0]} paddingBottom={1}>
          {Svg
            ? <Svg source={scene(c.look, t.mood, isStill)} alt={`${c.name} the ${c.look}, ${t.mood}`} width={560} height={340} />
            : <Text bold color="#ffffff">{FACES[t.mood]}</Text>}
          <Text size="title" weight="bold" color="#ffffff" wrap="truncate-end">{c.name}</Text>
          <Text weight="semibold" color={air.light}>{t.mood}</Text>
          <Box minHeight={2} paddingX={1}><Text color="#e4e6f5" maxLines={2}>{t.reason}</Text></Box>
        </Box>

        {help !== null && (
          <Box flexDirection="column" gap={1} borderStyle="round" borderColor="promptBorder" paddingX={1}>
            <Text weight="semibold">A message that could help</Text>
            <Text>{help}</Text>
            <Box><Button key="suggest" variant="primary" label="Put in my prompt box" onPress={() => void suggest($, help)} /></Box>
            <Text dimColor size="caption">You can change it first. It is never sent for you.</Text>
          </Box>
        )}

        {Svg && (
          <Box flexDirection="column">
            <Text weight="semibold">How this session went</Text>
            <Box flexDirection="column" alignItems="center" backgroundColor={DEEP} borderStyle="round" borderColor={DEEP}>
              <Svg source={timeline(t.moments, now, clock)} alt={`The moods of this session, ${t.moments.length} in all, as a curve from going well to in trouble`} width={640} height={170} />
            </Box>
          </Box>
        )}

        <Box flexDirection="column">
          <Text weight="semibold">{Svg ? 'Hard moments' : 'This session'}</Text>
          {listed.length === 0 && <Text dimColor>None so far.</Text>}
          {listed.map(m => (
            <Box key={`${m.at}`} columnGap={1}>
              <Text dimColor tabular>{clock(m.at)}</Text>
              <Text color={LANES[laneOf(m.mood)]?.color}>●</Text>
              <Text wrap="truncate-end">{m.mood} <Text dimColor>{duration(m.ms)}, {m.reason}</Text></Text>
            </Box>
          ))}
        </Box>

        <Box flexDirection="column" gap={1}>
          <Text weight="semibold">Character</Text>
          <Box gap={1} flexWrap="wrap">
            {LOOKS.map(l => (
              <Button key={`look-${l.look}`} label={l.look === c.look ? `${l.label} ✓` : l.label} variant={l.look === c.look ? 'primary' : 'secondary'} onPress={() => void choose($, { look: l.look })}>
                {Svg ? <Box flexDirection="column" alignItems="center"><Svg source={portrait(l.look)} alt="" width={96} height={92} /><Text>{l.look === c.look ? `${l.label} ✓` : l.label}</Text></Box> : undefined}
              </Button>
            ))}
          </Box>
          <Input key="name" label="Name" value={c.name} submitLabel="rename" onSubmit={value => void rename($, value)} />
          <Box gap={1} flexWrap="wrap">
            <Button key="corner" label={c.isCorner ? 'Let it walk' : 'Keep it in its corner'} onPress={() => void choose($, { isCorner: !c.isCorner })} />
            <Button key="guide" label={isOpen ? 'Hide the moods' : 'What the moods mean'} onPress={() => void update($, guideOf, g => ({ isOpen: !g.isOpen }))} />
          </Box>
        </Box>
        {isOpen && (
          <Box flexDirection="column">
            {(Object.keys(MEANS) as Mood[]).map(m => (
              <Box key={`means-${m}`} columnGap={1}>
                <Text color={LANES[laneOf(m)]?.color}>●</Text>
                <Text>{m} <Text dimColor>{MEANS[m]}</Text></Text>
              </Box>
            ))}
          </Box>
        )}
        <Text dimColor size="caption">Moods come from what the session does, not from what Claude says or feels. Calm means nothing stands out, not that all is well.</Text>
      </Box>
    )
  })
}
