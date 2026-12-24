import { describe, expect, test } from 'claude-code/testing'

import { ASLEEP_AFTER, begin, isCorrection, note, readCall, readStep, riskOf, sound, type Call, type Ran, type Signal } from '../hooks/moods'
import type { Track } from '../types'

const SEC = 1000, MIN = 60_000

/** A session told as its events, `gap` apart. */
function tell(...signals: (Signal | [number, Signal])[]): Track {
  let now = 1_000_000
  let t = begin(now)
  for (const s of signals) {
    const [gap, one] = Array.isArray(s) ? s : [12 * SEC, s]
    now += gap
    t = note(t, one, now)
  }
  return t
}
const start: Signal = { type: 'turn', isStart: true }
const end: Signal = { type: 'turn', isStart: false, reason: 'answer' }
const tick: Signal = { type: 'tick' }
const say = (text: string): Signal => ({ type: 'prompt', text })
const did = (call: Call): Signal => ({ type: 'call', call })
const bash = (command: string, text = '', isError = false, more: Partial<Ran> = {}): Signal =>
  did(readCall({ tool: 'Bash', command } as { tool: string }, isError ? { isError: true, text: `Exit code 1\n${text}` } : { text, result: {}, ...more }))
const edit = (file: string, n = 0): Signal => did(readCall({ tool: 'Edit', file_path: file, old_string: `a${n}`, new_string: `b${n}` } as { tool: string }, { result: {} }))
const open = (file: string): Signal => did(readCall({ tool: 'Read', file_path: file } as { tool: string }, { result: {} }))
/** A step that begins, and one that ends, by its number. */
const begins = (id: number, tool: string, args: object): [number, Signal] => [SEC, { type: 'step', step: readStep({ tool, ...args } as { tool: string }, String(id), 0) }]
const RED = 'FAIL src/cart.test.ts\nTests: 1 failed, 4 passed\nexpected 3 to be 4'
const red = bash('npm test', RED, true), green = bash('npm test', 'Tests: 5 passed')

describe('ordinary work raises no alarm', () => {
  test('one failure changes nothing', () => {
    expect(tell(start, edit('/a/cart.ts'), red).mood).toBe('focused')
  })
  test('the web, a denied call, a cancelled call and a search without a match are not failures', () => {
    const fetchFail = did(readCall({ tool: 'WebFetch', url: 'https://x.dev' } as { tool: string }, { isError: true, text: '403' }))
    const denied = did(readCall({ tool: 'Bash', command: 'npm test' } as { tool: string }, { deny: 'no' }))
    const refused = did(readCall({ tool: 'Bash', command: 'npm test' } as { tool: string }, { isError: true, text: "The user doesn't want to proceed with this tool use." }))
    const grep = bash('cat a.txt | grep needle', '', true)
    for (const s of [fetchFail, denied, refused, grep]) expect(['focused', 'curious']).toContain(tell(start, s, s, s, s, s, s).mood)
  })
  test('red, then green, as in test-driven work, never gets worse than relief', () => {
    let t = tell(start)
    for (let i = 0; i < 4; i++) t = [red, edit(`/a/${i}.ts`, i), green, edit(`/a/${i}.ts`, i + 9)].reduce((acc, s, k) => note(acc, s, 2_000_000 + (i * 4 + k) * 12 * SEC), t)
    expect(t.moments.map(m => m.mood).filter(m => ['confused', 'anxious', 'stressed', 'spiraling', 'sorry'].includes(m))).toEqual([])
  })
  test('a different error, or fewer of them, is progress and not a loop', () => {
    const outputs: ((n: number) => string)[] = [n => `Tests: ${9 - n} failed, ${n} passed`, n => `FAILED ${20 - n}/20 tests`, n => `failed:${20 - n}`, n => `src/a.ts(${n * 7},3): error TS2322: Type 'a'`, n => 'error[E0308]: mismatched types\n'.repeat(9 - n)]
    for (const output of outputs) expect(tell(start, ...[1, 2, 3, 4, 5, 6].flatMap(n => [edit('/a/x.ts', n), bash('npm test', output(n), true)])).mood).toBe('focused')
  })
  test('asking whether something is ready, again and again, is waiting', () => {
    const asks: [string, number][] = [['gh pr checks 12', 8], ['curl -sf localhost:3000/health', 7], ['docker exec db pg_isready', 2], ['systemctl is-active x', 3], ['sleep 60; [ -f x ] && cat x', 1], ['timeout 60 tail -f log', 124]]
    for (const [command, code] of asks) {
      const ask = did(readCall({ tool: 'Bash', command } as { tool: string }, { isError: true, text: `Exit code ${code}\nnot yet` }))
      expect([command, tell(start, ask, ask, ask, ask, ask, ask, ask).mood]).toEqual([command, 'focused'])
    }
    const page = did(readCall({ tool: 'mcp__browser__navigate', url: 'http://localhost:3000' } as { tool: string }, { isError: true, text: 'refused' }))
    expect(tell(start, page, page, page, page, page, page, page).mood).toBe('focused')
  })
  test('passing runs whose tests talk about failures are no failures', () => {
    const chatty = bash('npm test 2>&1 | tail -20', '✓ gives up after 3 failures (4 ms)\nerror: bad input (logged by a test)\nTests: 5 passed, 5 total')
    expect(tell(start, ...[1, 2, 3, 4, 5, 6].flatMap(n => [edit('/a/x.ts', n), chatty])).mood).toBe('focused')
  })
  test('the same command that works again and again, as when waiting for a job, is no loop', () => {
    const poll = bash('gh run view 12', 'in progress')
    expect(tell(start, poll, poll, poll, poll, poll, poll, poll).mood).toBe('focused')
  })
  test('a check behind a pipe is judged by what it printed, not by its exit code', () => {
    const call = (text: string): Call => readCall({ tool: 'Bash', command: 'npm test 2>&1 | tail -5' } as { tool: string }, { text, result: {} })
    expect(call('Tests: 2 failed, 3 passed').outcome).toBe('fail')
    expect(call('Tests: 5 passed').outcome).toBe('ok')
    expect(call('done').outcome).toBe('skip')
  })
  test('never says "passes" without proof', () => {
    const cases: [string, string][] = [
      ['pytest -q 2>&1 | tail -20', 'FAILED tests/test_a.py::test_x - assert 1 == 2\n3 failed, 10 passed in 2.10s'], ['npx playwright test | tail', '  1 failed\n    a.spec.ts\n  5 passed (3.1s)'],
      ['deno test | tail -3', 'FAILED | 3 passed | 1 failed (12ms)'], ['cargo nextest run | tail', '     Summary [   0.1s] 5 tests run: 4 passed, 1 failed, 0 skipped'], ['npx vitest run | tail', '\u001b[2m Test Files \u001b[22m \u001b[31m1 failed\u001b[39m | 3 passed (4)'],
      ['pytest -q | tail -1', '5 passed, 1 error in 0.10s'], ['npm run build | tail', 'ERROR in ./src/a.ts\n0 errors ignored'], ['npm run lint; npm test | tail', '✖ 12 problems (12 errors, 0 warnings)\nTests: 5 passed'],
      ['pytest --version', 'pytest 8'], ['pytest --collect-only -q', '30 tests collected'], ['npm test --help', ''], ['npm test', 'No tests found, exiting with code 0'], ['ruff format .', '3 files reformatted'], ['false || npm test', ''], ['npm test &', ''],
    ]
    for (const [command, text] of cases) {
      expect([command, /pass/.test(tell(start, bash(command, text)).reason)]).toEqual([command, false])
      expect([command, tell(start, red, edit('/a/x.ts'), bash(command, text)).mood]).toEqual([command, 'focused'])
    }
    expect(tell(start, bash('npx jest -t foo', 'Tests: 1 passed')).reason).toBe('part of jest passes')
    expect(tell(start, red, bash('npm run lint', '')).mood).toBe('focused')
    expect(tell(start, red, red, green).reason).toBe('npm test failed, then passed on a rerun')
  })
})

describe('trouble climbs with the evidence and leaves with a success', () => {
  const same = bash('node build.js', 'Error: cannot find module x', true)
  test('the same call with the same error: confused, anxious, spiraling', () => {
    expect(tell(start, same, same).mood).toBe('focused')
    expect(tell(start, same, same, same).mood).toBe('confused')
    expect(tell(start, same, same, same, same).mood).toBe('anxious')
    const t = tell(start, same, same, same, same, same, same)
    expect(t.mood).toBe('spiraling')
    expect(t.reason).toBe('node build.js: same call, same error, 6 times')
    expect(t.help).toContain('Pause before the next edit')
  })
  test('one check run over and over, as when hunting a flaky test, stays at confused', () => {
    expect(tell(start, red, red, red, red, red, red, red).mood).toBe('confused')
  })
  test('it ends once other work goes well, or the program works when asked in a better way', () => {
    const other = Array.from({ length: 6 }, (_, i) => bash(`node step${i}.js`))
    expect(tell(start, same, same, same, same, same, same, ...other).mood).toBe('focused')
    expect(tell(start, same, same, same, bash('node build.js --fast', 'ok')).mood).toBe('focused')
  })
  test('an edit between two failures starts the count of identical calls again', () => {
    expect(tell(start, same, same, same, same).mood).not.toBe('focused')
    expect(tell(start, same, same, edit('/a/b.ts'), same, same).mood).toBe('focused')
  })
  test('the same error after four edits to the file it names is stress, after six a spiral', () => {
    const tries = (n: number): Signal[] => [red, ...Array.from({ length: n }, (_, i) => [edit('/a/cart.ts', i), red]).flat()]
    expect([1, 2, 3, 4, 5, 6].map(n => tell(start, ...tries(n)).mood)).toEqual(['focused', 'confused', 'anxious', 'stressed', 'stressed', 'spiraling'])
    expect(tell(start, ...tries(4)).reason).toBe('npm test: same error after 4 edits')
  })
  test('two failing calls taking turns is a spiral', () => {
    const other = bash('node other.js', 'Error: nope', true)
    expect(tell(start, same, other, same, other, same, other).mood).toBe('spiraling')
  })
  test('a message from the person clears the count', () => {
    const t = tell(start, same, same, same, same, same, same, say('try the other config'), start)
    expect(t.mood).toBe('focused')
    expect(t.help).toBe(null)
  })
  test('worry goes stale after ten minutes without new evidence', () => {
    expect(tell(start, same, same, same, same, [11 * MIN, tick]).mood).toBe('focused')
  })
  test('a failure that then passes is relief, and pride at the end of the turn', () => {
    const t = tell(start, red, edit('/a/cart.ts'), red, edit('/a/cart.ts', 2), green)
    expect(t.mood).toBe('relieved')
    expect(t.reason).toBe('npm test passes after failing twice')
    expect(note(t, end, 9_000_000).mood).toBe('proud')
  })
  test('no relief when the tests themselves were changed on the way', () => {
    const t = tell(start, red, edit('/a/cart.test.ts'), green)
    expect(t.mood).toBe('curious')
    expect(t.reason).toContain('test files changed too')
  })
  test('a passing part does not stand for the whole, a wider run stands for its parts', () => {
    expect(tell(start, red, edit('/a/x.ts'), bash('npm test -- src/other.test.ts', 'Tests: 5 passed')).mood).not.toBe('relieved')
    expect(tell(start, bash('go test ./a', 'FAIL a', true), edit('/a/x.go'), bash('go test ./...', 'ok  a')).mood).toBe('relieved')
    expect(tell(start, bash('pytest tests/test_a.py', '1 failed in 1s', true), edit('/a/x.py'), bash('pytest tests/', '5 passed in 1s')).mood).toBe('relieved')
  })
})

describe('other facts', () => {
  test('reading a lot is curious, editing is focused, a passing check is confident', () => {
    expect(tell(start, open('/a/1.ts'), open('/a/2.ts'), open('/a/3.ts')).mood).toBe('curious')
    expect(tell(start, edit('/a/1.ts')).reason).toBe('thinking, last step: Edit 1.ts')
    expect(tell(start, edit('/a/1.ts'), green).reason).toBe('npm test passes')
  })
  test('waiting, and back, at once', () => {
    const t = tell(start, { type: 'status', status: 'waiting', waitingFor: 'permission prompt' })
    expect([t.mood, t.reason]).toEqual(['waiting', 'needs your OK'])
    expect(note(t, { type: 'status', status: 'busy' }, 1_024_001).mood).toBe('focused')
  })
  test('a dialog the person opened is not a question to them', () => {
    expect(tell({ type: 'status', status: 'waiting', waitingFor: 'dialog open' }).mood).not.toBe('waiting')
  })
  test('asleep only when nothing runs', () => {
    expect(tell(start, end, [ASLEEP_AFTER, tick]).mood).toBe('asleep')
    expect(tell(start, [ASLEEP_AFTER * 4, tick]).mood).toBe('focused')
  })
  test('tired when the context is almost full, and after a compaction', () => {
    expect(tell(start, { type: 'context', full: 70 }).mood).toBe('focused')
    expect(tell(start, { type: 'context', full: 91.4 }).reason).toBe('91% of the way to compacting')
    expect(tell(start, { type: 'compacted' }).help).toContain('Restate the goal')
  })
  test('a drastic step that was asked for raises nothing, also after "yes, do it"', () => {
    const push = bash('git push --force')
    expect(tell(start, push).mood).toBe('anxious')
    for (const ask of ['force push my branch please', 'haz un push forzado']) expect(tell(say(ask), start, end, say('yes, do it'), start, push).mood).toBe('focused')
    expect(tell(say('undo all local changes'), start, bash('git reset --hard')).mood).toBe('focused')
  })
  test('one correction passes quickly, a second one offers a fresh start', () => {
    const t = tell(start, edit('/a/x.ts'), end, say("no, that's not what I asked"))
    expect([t.mood, t.help]).toEqual(['sorry', null])
    const u = tell(start, edit('/a/x.ts'), end, say("no, that's not what I asked"), start, edit('/a/x.ts', 2), end, say('still not working'))
    expect(u.reason).toBe('you corrected the work twice')
    expect(u.help).toContain('reset')
  })
  test('many unchecked edits are mentioned once, and only where checks exist', () => {
    const edits = Array.from({ length: 12 }, (_, i) => edit(`/a/${i % 4}.ts`, i))
    expect(tell(start, ...edits, end).mood).toBe('calm')
    const t = tell(start, green, ...edits, end)
    for (const check of ['timeout 120 npm test', './run_tests.sh', 'docker compose exec app pytest', 'pnpm --filter web test', '.venv/Scripts/pytest.exe', 'npx tsc --noEmit | head -20', 'npm run unit', 'bash -c "npm test"']) expect([check, tell(start, green, ...edits, bash(check), end).mood === 'anxious']).toEqual([check, false])
    expect([t.mood, t.reason]).toEqual(['anxious', '12 code edits, no check seen since'])
    expect(tell(start, green, ...edits, end, say('thanks, go on'), start, edit('/a/9.ts'), end).mood).toBe('calm')
  })
  test('nothing kept or shown repeats what stood in a command', () => {
    for (const command of ['curl -H "Authorization: Bearer secret1" https://api.host/x', '$env:API_KEY="secret1"; python x.py', 'mvn -Dpassword=secret1 test', './gradlew -PapiKey=secret1 build', 'TOKEN=secret1 && export TOKEN', 'API_KEY=secret1', 'https://user:secret1@h.io', 'su secret1', 'pytest --token=secret1', 'vault login secret1', 'npm test -- secret1'])
      for (const isError of [true, false]) expect([command, JSON.stringify(tell(start, begins(1, 'Bash', { command, description: 'secret1' }), bash(command, 'x', isError), bash(command, 'x', isError))).includes('secret1')]).toEqual([command, false])
  })
  test('a session opened again starts awake and unasked', () => {
    const t = tell(start, { type: 'status', status: 'waiting', waitingFor: 'permission prompt' }, [60 * MIN, { type: 'resumed' }])
    expect([t.mood, t.isBusy, t.waitingFor]).toEqual(['calm', false, null])
    expect(tell(start, [60 * MIN, { type: 'resumed' }], [ASLEEP_AFTER, tick]).mood).toBe('asleep')
  })
  test('a clock that is set back holds nothing up', () => {
    const t = tell(start, edit('/a/x.ts'))
    expect(note(note(t, { type: 'status', status: 'waiting', waitingFor: 'permission prompt' }, t.lastAt - 60 * MIN), { type: 'status', status: 'busy' }, t.lastAt - 59 * MIN).mood).toBe('focused')
  })
  test('a permission given at once leaves no mark on the timeline', () => {
    const t = tell(start, ...Array.from({ length: 20 }, (): (Signal | [number, Signal])[] => [[9 * SEC, { type: 'status', status: 'waiting', waitingFor: 'permission prompt' }], [300, { type: 'status', status: 'busy' }]]).flat())
    expect(t.moments.length).toBeLessThan(4)
  })
  test('a kept track that was damaged is replaced', () => {
    const whole = tell(start, red, edit('/a/x.ts'), green)
    expect(sound(whole, 5)).toBe(whole)
    for (const bad of [null, undefined, 7, 'x', {}, { lastAt: 5 }, { ...whole, moments: null }, { ...whole, mood: 'toString' }, { ...whole, fails: [{}] }, { ...whole, since: NaN }]) expect(sound(bad, 5)).toEqual(begin(5))
  })
  test('long or odd commands take no time and break nothing', () => {
    const odd = ["@'\n" + 'std::cout << a << b;\n'.repeat(3000), '<<a\n'.repeat(8000), '@"\n'.repeat(8000), '"a'.repeat(15000), 'x;'.repeat(15000), ' '.repeat(30000) + 'x', 'mvn dependency:tree > target/test', 'gradle tasks > build', 'mvn clean 2>test', '>', '&', "'", '|', '\\']
    const from = Date.now()
    for (const command of odd) readCall({ tool: 'PowerShell', command } as { tool: string }, { text: '', result: {} })
    isCorrection('“'.repeat(50000))
    expect(Date.now() - from).toBeLessThan(1500)
  })
})

describe('the step under way', () => {
  // A step carries the time it began; the session told here begins at 1,000,000.
  const at = (id: number, tool: string, args: object, now: number): Signal => ({ type: 'step', step: readStep({ tool, ...args } as { tool: string }, String(id), now) })
  test('says what runs, and for how long, and thinks in between', () => {
    const t = tell(start, at(1, 'Bash', { command: 'npm test 2>&1 | tail -20' }, 1_024_000))
    expect([t.mood, t.reason]).toEqual(['focused', 'running npm test'])
    expect(note(t, tick, 1_024_000 + 3 * MIN).reason).toBe('running npm test, 3 min')
    const after = note(t, { type: 'call', id: '1', call: null }, 1_030_000)
    expect([after.running, after.reason]).toEqual([[], 'thinking, no step yet'])
  })
  test('knows reading, editing, waiting and handing over by the tool', () => {
    const of = (tool: string, args: object): string[] => { const { act, label } = readStep({ tool, ...args } as { tool: string }, '', 0); return [act, label] }
    expect(of('Read', { file_path: 'C:\\a\\cart.ts' })).toEqual(['read', 'reading cart.ts'])
    expect(of('Edit', { file_path: '/a/cart.ts' })).toEqual(['edit', 'editing cart.ts'])
    expect(of('Bash', { command: 'cd /a && git log --oneline | head -5' })).toEqual(['read', 'running git log'])
    expect(of('Bash', { command: 'gh pr checks 12 --watch' })).toEqual(['wait', 'waiting on gh pr'])
    expect(of('Bash', { command: 'sleep 60' })).toEqual(['wait', 'running a command'])
    expect(of('Bash', { command: 'rm -rf build && npm run build' })[0]).toBe('run')
    expect(of('Agent', { prompt: 'x' })).toEqual(['help', 'a helper is working'])
    expect(of('mcp__db__run_query', {})).toEqual(['run', 'using run_query'])
  })
  test('the end of a turn, or a session opened again, leaves nothing running', () => {
    const one = at(1, 'Bash', { command: 'npm test' }, 1_024_000)
    for (const s of [end, start, { type: 'resumed' } as Signal]) expect(tell(start, one, s).running).toEqual([])
  })
  test('calls sent together count as one try, however many fail', () => {
    const fail = (id: number): Signal => ({ type: 'call', id: String(id), call: readCall({ tool: 'Deploy', to: 'x' } as { tool: string }, { isError: true, text: 'Error: no route' }) })
    const together = Array.from({ length: 8 }, (_, i) => at(i, 'Deploy', { to: 'x' }, 1_013_000))
    expect(tell(start, ...together, ...together.map((_, i) => fail(i))).mood).toBe('focused')
    expect(tell(start, ...together.flatMap((_, i) => [at(i, 'Deploy', { to: 'x' }, 2_000_000 + i * MIN), fail(i)])).mood).toBe('spiraling')
  })
  test('the timeline keeps what a stretch came to, not its last step', () => {
    const t = tell(start, edit('/a/1.ts'), edit('/a/2.ts'), end)
    expect(t.moments.map(m => m.reason)).toEqual(['nothing running yet', '2 steps, 2 code edits', 'done, your turn'])
  })
})

describe('pull requests', () => {
  const row = (name: string, state: string): string => `${name}\t${state}\t1m2s\thttps://github.com/a/b/actions/runs/1`
  const checks = (text: string, more = ''): Signal => bash(`gh pr checks 12${more}`, text)
  const isRed = checks([row('build', 'pass'), row('test', 'fail')].join('\n')), isGreen = checks([row('build', 'pass'), row('test', 'pass'), row('docs', 'skipping')].join('\n'))
  test('green checks are confident, and relief after red ones', () => {
    expect(tell(start, isGreen).reason).toBe('the PR checks pass')
    const t = tell(start, isRed, edit('/a/x.ts'), isGreen)
    expect([t.mood, t.reason]).toEqual(['relieved', 'the PR checks pass after failing'])
  })
  test('looking at red checks again and again raises no alarm, with fixes between or without', () => {
    expect(tell(start, ...Array.from({ length: 12 }, () => isRed)).mood).toBe('focused')
    expect(tell(start, ...Array.from({ length: 8 }, (_, i) => [edit('/a/x.ts', i), isRed]).flat()).mood).toBe('focused')
  })
  test('nothing is called green that is unfinished, filtered or not there', () => {
    for (const s of [checks([row('a', 'pass'), row('b', 'pending')].join('\n')), checks(row('a', 'pass'), ' | head -1'), checks(row('a', 'pass'), ' | grep build'), checks('no checks reported on the branch'), checks('build passed the review'), checks(row('a', 'cancel') + '\n' + row('b', 'pass'))])
      expect(tell(start, s).mood).toBe('focused')
    expect(tell(start, checks('      9 pass\n      2 skipping', " | awk -F'\\t' '{print $2}' | sort | uniq -c")).mood).toBe('confident')
    expect(tell(start, checks('      9 pass\n      1 fail', " | awk -F'\\t' '{print $2}' | sort | uniq -c")).mood).toBe('focused')
  })
  test('one opened or merged is a moment of pride, one that only may be is not', () => {
    const url = 'https://github.com/a/b/pull/12'
    expect(tell(start, bash('gh pr create --fill', url)).reason).toBe('pull request opened')
    expect(tell(start, bash('gh pr merge 12 --squash && git pull')).reason).toBe('pull request merged')
    for (const s of [bash('gh pr create --fill', 'Warning: 2 uncommitted changes'), bash('gh pr merge 12 --auto --squash'), bash('gh pr merge 12 --squash | tail -3', 'GraphQL: Pull Request is not mergeable'), bash('gh pr merge 12; true'), bash('gh pr merge 12', 'no', true)]) expect(tell(start, s).mood).toBe('focused')
  })
  test('a drastic step is told even when a check in the same line cannot be read', () => {
    expect(tell(start, bash('npm test | tail -3; git reset --hard HEAD~2', 'HEAD is now at 1a2b3c')).reason).toBe('ran git reset --hard')
  })
  test('a check of the project’s own counts by its name, unless it lists something wrong', () => {
    expect(tell(start, bash('python tools/check_plan.py --strict', 'all good')).reason).toBe('check_plan.py passes')
    expect(tell(start, bash('python tools/check_plan.py --strict', 'ERROR: 2 lines too long')).mood).toBe('focused')
    expect(tell(start, bash('python tools/checkout_page.py', 'ok')).mood).toBe('focused')
  })
})

describe('says nothing that is not so', () => {
  const said = (...s: (Signal | [number, Signal])[]): string => { const t = tell(start, ...s); return `${t.mood}: ${t.reason}` }
  const ok = (command: string, text = '', more: Partial<Ran> = {}): Signal => bash(command, text, false, more)
  const fix = edit('/a/cart.ts')
  test('a command that went to the background has not ended', () => {
    const more = { result: { backgroundTaskId: 'b1', timedOutAfterMs: 120_000 } }
    for (const s of [ok('npm test', '', more), ok('gh pr merge 1 --squash', '', more), ok('git reset --hard', '', more)]) expect(tell(start, s).mood).toBe('focused')
  })
  test('pride and relief name the check that failed, where it failed', () => {
    expect(said(red, fix, red, fix, green, ok('npm run lint'), end)).toBe('proud: npm test passes after 2 failed tries')
    for (const [bad, good] of [['cd web && npm test', 'cd api && npm test'], ['npm --prefix web test', 'npm --prefix api test'], ['mvn test', 'mvn compile'], ['./gradlew test', './gradlew assembleDebug'], ['npm test', 'npm test -- --testPathPattern=other']])
      expect([good, tell(start, bash(bad!, RED, true), fix, ok(good!, 'Tests: 5 passed')).mood]).not.toEqual([good, 'relieved'])
    for (const part of ['npx vitest run --project=a', 'npx jest --shard=1/3', 'pytest --ignore=slow', 'cargo test --lib']) expect(said(ok(part, '3 passed'))).toMatch(/^confident: part of /)
    for (const whole of ['npx vitest run --coverage', 'pytest -q -x', 'go test ./...', 'npm test -- --silent']) expect(said(ok(whole, '3 passed'))).not.toMatch(/part of/)
  })
  test('good news ends with the next failure, at once', () => {
    expect(said(red, fix, green, fix, red)).toBe('focused: thinking, last step: npm test')
    expect(tell(start, green, [6 * SEC, red]).mood).toBe('focused')
  })
  test('a known failure that stays while other files change is no loop', () => {
    expect(tell(start, red, ...Array.from({ length: 8 }, (_, i) => [edit(`/a/other${i}.ts`), edit('/a/site.css', i), red]).flat()).mood).toBe('focused')
  })
  test('a check is not blamed for the command before it', () => {
    const down = bash('docker compose up -d && npm test', 'Cannot connect to the Docker daemon', true)
    expect(tell(start, down, fix, down, fix, down, fix, down, fix, down).reason).not.toMatch(/npm test/)
  })
  test('a rerun is called one only when nothing happened in between', () => {
    expect(said(red, green)).toBe('curious: npm test failed, then passed on a rerun')
    expect(said(red, ok("sed -i 's/a/b/' cart.ts"), green)).toBe('relieved: npm test passes after failing')
    expect(said(red, { type: 'helper' }, green)).toBe('relieved: npm test passes after failing')
  })
  test('pull request checks are green only when all of them can be seen', () => {
    const row = 'build\tpass\t1m\thttps://x'
    for (const s of [ok('gh pr checks 1 --json name,bucket --jq \'.[] | select(.name=="build") | .bucket\'', 'pass'), ok("gh pr checks 1 | awk '/build/'", row), ok("gh pr checks 1 | awk -F'\\t' '$2==\"pass\"{print $1\"\\t\"$2}'", row), ok('gh pr checks 1 > c.txt; head -1 c.txt', row), ok('gh pr checks 1; gh pr checks 2', row), ok('for p in 1 2; do gh pr checks $p; done', row), ok("gh pr checks 1 | awk -F'\\t' '{print $1\": \"$2}'", `build: pass\n${'x'.repeat(90)}: fail`)])
      expect(said(s)).not.toMatch(/checks pass/)
    expect(said(ok('gh pr checks 1 --required', row))).toBe('confident: the required PR checks pass')
    expect(said(ok("gh pr checks 1 2>&1 | awk -F'\\t' '{print $1\": \"$2}'", 'build: pass\ntest: pass'))).toBe('confident: the PR checks pass')
  })
  test('no pull request is opened or merged that was there, or is only queued', () => {
    const url = 'https://github.com/a/b/pull/12'
    for (const s of [ok('gh pr create --fill || gh pr view --json url -q .url', url), ok('gh pr create --fill 2>&1 | tail -2', `a pull request for branch "x" into branch "main" already exists:\n${url}`), ok('gh pr merge --help'), ok('gh pr merge 1 --squash', 'Pull request #1 will be added to the merge queue for main when ready')]) expect(tell(start, s).mood).toBe('focused')
  })
  test('a script, a dry run or a cut output is no passing check', () => {
    for (const s of [ok('bash deploy.sh test'), ok('bash setup-tests.sh'), ok('python generate_tests.py'), ok('python check_links.py', '3 broken links found'), ok('python check_plan.py', 'NOT OK'), ok('cargo test --no-run'), ok('make -n test'), ok('pytest --fixtures'), ok('dotnet test --list-tests'), ok('go test ./... | head -3', 'ok  a 0.1s'), ok('go test ./... | grep -v FAIL', 'ok  a 0.1s')]) expect(said(s)).not.toMatch(/pass/)
    expect(said(ok('npm test 2>&1 | grep -E "passed|failed"', 'Tests: 5 passed'))).toBe('confident: npm test passes')
  })
  test('a value piped in is never shown, only what it goes to', () => {
    for (const command of ['"hunter2x" | docker login --password-stdin', "'hunter2x' | Set-Clipboard", '"hunter2x" > .token', '& "hunter2x"']) expect(JSON.stringify(tell(start, begins(1, 'PowerShell', { command }), did(readCall({ tool: 'PowerShell', command } as { tool: string }, { isError: true, text: 'no' }))))).not.toMatch(/hunter2x/)
  })
  test('a script of the project that ends well must also say that all is well', () => {
    for (const [name, text] of [['check_disk.py', 'C: 99% full'], ['check_status.py', 'service is DOWN'], ['test_api.py', '401 Unauthorized'], ['verify-backup.sh', 'backup is 9 days old']] as const) expect([name, /pass/.test(said(ok(`python ${name}`, text)))]).toEqual([name, false])
    for (const text of ['', 'OK', 'all 12 links valid', '✓ plan is complete']) expect([text, said(ok('python check_plan.py', text))]).toEqual([text, 'confident: check_plan.py passes'])
  })
  test('unknown states, long tables and old merges are no good news', () => {
    const row = (n: string, s: string): string => `${n}\t${s}\t1m\thttps://x`
    for (const text of [`${row('a', 'pass')}\n${row('b', 'action_required')}`, Array.from({ length: 900 }, (_, i) => row(`check ${i}`, 'pass')).join('\n')]) expect(tell(start, ok('gh pr checks 1', text)).mood).toBe('focused')
    for (const text of ['! Pull request a/b#1 was already merged', '! Pull request #1 is already queued to merge']) expect(tell(start, ok('gh pr merge 1', text)).mood).toBe('focused')
    for (const s of [ok('! npm test'), ok('mvn install -DskipTests', 'BUILD SUCCESS'), ok('npx vitest list', 'a.test.ts'), ok('npx eslint . | tail -1', '  0 errors and 0 warnings potentially fixable')]) expect(said(s)).not.toMatch(/pass/)
  })
  test('asking again and again whether something is there is no spiral', () => {
    for (const command of ['psql -c "select 1"', 'npm view pkg@1.2.0', 'gh api repos/a/b/x', 'gh release view v1', 'lsof -i :3000', 'git ls-remote origin v1', 'nslookup x.dev', 'node scripts/check-ready.js', 'Get-NetTCPConnection -LocalPort 3000', '[ -f done.flag ] && echo ready']) expect([command, tell(start, ...Array.from({ length: 8 }, () => bash(command, 'no', true))).mood]).toEqual([command, 'focused'])
  })
  test('the time a step waited for an OK does not count, and a denied one is no last step', () => {
    let t = tell(start, { type: 'step', step: readStep({ tool: 'Bash', command: 'npm test' } as { tool: string }, '1', 1_013_000) }, { type: 'status', status: 'waiting', waitingFor: 'permission prompt' })
    t = note(t, { type: 'status', status: 'busy' }, t.lastAt + 7 * MIN)
    expect(t.reason).toBe('running npm test')
    expect(said(open('/a/b.ts'), did(readCall({ tool: 'Bash', command: 'git push' } as { tool: string }, { deny: 'no' })))).toBe('focused: thinking, last step: Read b.ts')
  })
  test('what a background helper does after the turn is not called thinking', () => {
    expect(said(edit('/a/x.ts'), end, { type: 'status', status: 'busy' })).toBe('focused: work goes on in the background')
  })
  test('edits are counted for this turn, and not called unchecked once a helper worked', () => {
    const many = Array.from({ length: 12 }, (_, i) => edit(`/a/${i % 4}.ts`, i))
    expect(tell(start, ...many, end, start, open('/a/1.ts'), end).moments.at(-2)?.reason).toBe('1 step')
    expect(tell(start, green, ...many, { type: 'helper' }, end).mood).toBe('calm')
  })
})

describe('what counts as a correction', () => {
  test('these do', () => {
    for (const s of ["No, that's wrong", 'no. I said the other file', "that's not what I asked for", 'you broke the login page', 'undo that', 'still failing', 'it still doesn’t work', 'I told you to use yarn', 'revert the last change', 'no, te dije que no', 'sigue fallando', 'está mal, hazlo otra vez', 'No, I meant the header', 'undo that please', 'nope, does not work. I still see the old one', 'I asked you a question, why are you talking about commits', 'you keep referring to a command but there is none', 'No, wrong file', "this isn't what I asked", 'thats wrong', 'it doesnt work', "I didn't ask for that", 'you changed the wrong file', 'it still fails', 'te equivocaste', 'no funciona', 'deshazlo', 'no te pedí eso']) expect([s, isCorrection(s)]).toEqual([s, true])
  })
  test('these do not', () => {
    for (const s of ['no problem, go on', "No, don't push yet", "no, don't bother", 'I said go ahead', 'sorry, I said main but I meant dev', 'No, eso no es necesario, gracias', 'I told you it would work! great', "I told you about the config file, it's in /etc", 'I already told you: approved', "that's wrong, but it's my fault, I gave you the old spec", 'undo the last commit, I want to split it', 'te dije que funcionaría, genial', 'You ignored the noise, good call', 'No, I meant yes', "It didn't work, I'll try another browser", 'No, yo dije que sí, adelante', 'No, use the second option', 'no, keep going', 'no, it is fine', 'stop the dev server when done', 'kill the process on 3000', "don't stop until it works", 'fix the wrong total on the invoice', 'why is the build slow?', 'the user said "that\'s wrong", handle it', '```\nthat is wrong\n```\nexplain this', '> still failing\nwhat does this log mean?', 'ok', '', 'no es urgente, sigue', "No, that's fine, go ahead", "No, that's all, thanks!", 'No, you decide', "No, it's not needed", "No, you're right", 'You keep working on the tests while I review', 'it does not work offline by design, note that', "You didn't do anything wrong", 'You forgot nothing, great job', 'I asked for a quote from the plumber, write a follow-up', 'revert the last migration on staging please', "That's not right now a priority", "This is wrong in the vendor's docs, note it", 'still the same bug count as last month', 'still failing?', 'No está mal, sigue así', 'No, no es necesario', 'No, eso no hace falta, gracias', 'Sigue igual, vas bien', 'Está mal escrito mi nombre en el README, corrígelo']) expect([s, isCorrection(s)]).toEqual([s, false])
  })
})

describe('what counts as hard to take back', () => {
  test('these do', () => {
    for (const s of ['git push --force', 'git push -f origin main', 'cd x && git reset --hard HEAD~3', 'git clean -fd', 'rm -rf .', 'rm -fr ~/', 'Remove-Item -Recurse -Force C:\\']) expect([s, riskOf(s) !== '']).toEqual([s, true])
  })
  test('these do not', () => {
    for (const s of ['git push --force-with-lease', 'git commit -m "undo git reset --hard"', 'echo "rm -rf ."', 'rm -rf node_modules', 'rm -rf "$TMP/x"', 'git clean -nfd', 'git clean -fd --dry-run', 'git push --force --dry-run', 'cd /tmp/scratch && rm -rf *', "cat <<'EOF'\nrm -rf .\nEOF", 'grep -rf patterns .', 'git push']) expect([s, riskOf(s)]).toEqual([s, ''])
  })
})
