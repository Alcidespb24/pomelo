// moods.ts: which mood the session's facts support. Pure functions over a Track.
// The rules lean on one idea: a false alarm is worse than a missed one. Failed calls are normal in
// good runs, so a failure alone changes nothing. Only the same failure coming back moves the mood
// down, and a success, other work that goes well, or a message from the person ends it. A result
// that cannot be read for sure says nothing either way. Nothing here reads what the model writes.
import type { Act, Fail, Flash, Mood, Step, Track } from '../types'

export const LOW: readonly Mood[] = ['confused', 'anxious', 'stressed', 'spiraling', 'sorry', 'tired']
const SECOND = 1000, MINUTE = 60 * SECOND
/** Low moods fade when nothing new supports them for this long, or after this many calls that worked. */
const STALE = 10 * MINUTE, SETTLED = 6
export const ASLEEP_AFTER = 5 * MINUTE
/** From this share of the room before compaction, the context counts as almost full. */
const NEARLY_FULL = 85, ROOM_AGAIN = 78
const MOMENTS_MAX = 200

export function begin(now: number): Track {
  const reason = 'nothing running yet'
  return {
    mood: 'calm', reason, since: now, help: null, moments: [{ at: now, mood: 'calm', reason }], isBusy: false, waitingFor: null, lastAt: now, running: [],
    fails: [], recent: [], reads: 0, doing: '', rest: '', edits: 0, files: [], hasChecks: false, passed: null, climbed: 0, climbedAs: '', calls: 0, made: 0, isTurn: false, helpedAt: 0,
    corrections: [], riskAsked: 0, full: 0, flash: null,
  }
}

const isNumber = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v)
const isText = (v: unknown): boolean => typeof v === 'string'
const isFlag = (v: unknown): boolean => typeof v === 'boolean'
const orNull = (is: (v: unknown) => boolean) => (v: unknown): boolean => v === null || is(v)
const listOf = (is: (v: unknown) => boolean) => (v: unknown): boolean => Array.isArray(v) && v.every(is)
const shaped = (shape: Record<string, (v: unknown) => boolean>) => (v: unknown): boolean =>
  typeof v === 'object' && v !== null && Object.entries(shape).every(([k, is]) => is((v as Record<string, unknown>)[k]))
const MOODS: Record<Mood, true> = { calm: true, curious: true, focused: true, confident: true, proud: true, relieved: true, waiting: true, asleep: true, tired: true, confused: true, anxious: true, stressed: true, spiraling: true, sorry: true }
const isMood = (v: unknown): boolean => typeof v === 'string' && Object.hasOwn(MOODS, v)
const ACTS: Record<Act, true> = { read: true, edit: true, run: true, wait: true, help: true }
const isTrack = shaped({
  mood: isMood, reason: isText, since: isNumber, help: orNull(isText), moments: listOf(shaped({ at: isNumber, mood: isMood, reason: isText })),
  isBusy: isFlag, waitingFor: orNull(isText), lastAt: isNumber,
  running: listOf(shaped({ id: isText, act: v => typeof v === 'string' && Object.hasOwn(ACTS, v), label: isText, at: isNumber })),
  fails: listOf(shaped({ key: isText, runner: isText, label: isText, isCheck: isFlag, error: isText, input: isText, count: isNumber, recent: isNumber, still: isNumber, rounds: isNumber, about: listOf(isText), edits: isNumber, aimed: isNumber, hasEdits: isFlag, hasTestEdits: isFlag, worked: isNumber, at: isNumber })),
  recent: listOf(isText), reads: isNumber, doing: isText, rest: isText, edits: isNumber, files: listOf(isText), hasChecks: isFlag,
  passed: orNull(shaped({ label: isText, at: isNumber })), climbed: isNumber, climbedAs: isText, calls: isNumber, made: isNumber, isTurn: isFlag, helpedAt: isNumber, corrections: listOf(isFlag), riskAsked: isNumber, full: isNumber,
  flash: orNull(shaped({ mood: isMood, reason: isText, until: isNumber, help: orNull(isText) })),
})

/** The kept track, or a fresh one when it is not whole: it lives in a file that people can edit. */
export const sound = (kept: unknown, now: number): Track => (isTrack(kept) && (kept as Track).lastAt > 0 ? (kept as Track) : begin(now))

// ------------------------------------------------------------------------------ reading a call

export type Call = {
  kind: 'read' | 'edit' | 'run'
  /** `skip` says nothing either way: denied, cancelled, a wait, or a result nobody can read. */
  outcome: 'ok' | 'fail' | 'skip'
  /** Names the thing that can fail and later work. Never the command itself. */
  key: string
  /** What a check is run by, and where. */
  runner: string
  /** The files an error names, hashed. */
  about: string[]
  isCheck: boolean
  /** Whether anything in it sounds like a check, known or not. */
  mayCheck: boolean
  /** What a pass answers for: these very checks, and every run of these runners. */
  covers: string[]
  wholes: string[]
  /** Short, and never more of a command than its program and subcommand. */
  label: string
  input: string
  error: string
  file: string
  risk: string
  /** Asked over and over while a build runs: it says red or green, never that anyone is stuck. */
  isPolled: boolean
  /** Something worth a cheer, such as a merged pull request. */
  deed: string
  /** It never ran, or was cut off. */
  isStopped: boolean
}

const hash = (text: string): string => {
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0
  return h.toString(36)
}

type Segment = { text: string; after: string }

/**
 * A command line as the commands in it, each on one line, without comments, redirections and
 * here-documents, and with quoted text emptied unless it is one plain word. One pass over the text.
 */
export function segments(command: string): Segment[] {
  const s = command.replace(/\r/g, '')
  const lines = new Set(s.includes('<<') ? s.split('\n').map(l => l.trim()) : [])
  /** Quotes that never close again, so each is looked for once. */
  const open = new Set<string>()
  const found: Segment[] = []
  // `isGap`: the text so far is empty or ends in a space. Asking the growing string itself is slow.
  let text = '', i = 0, isGap = true
  let tags: string[] = []
  const put = (c: string): void => { if (c !== ' ' || !isGap) { text += c; isGap = c === ' ' } }
  const cut = (after: string): void => {
    const one = text.trim().replace(/^[({] ?/, '')
    if (one !== '') found.push({ text: one, after })
    text = ''
    isGap = true
  }
  const closing = (quote: string, from: number): number => {
    for (let j = from; j < s.length; j++) {
      if (s[j] === quote) return j
      if (s[j] === '\\' && quote === '"') j++
    }
    return -1
  }
  while (i < s.length) {
    const c = s[i]!, d = s[i + 1] ?? ''
    if ((c === '\\' || c === '`') && d === '\n') { put(' '); i += 2 }
    else if (c === '\\' && (d === '"' || d === "'")) i += 2
    else if (c === '(' && /\w\+?=$/.test(text.slice(-3))) { const end = s.indexOf(')', i); put("''"); i = end < 0 ? s.length : end + 1 } // a list of values
    else if (c === '#' && isGap) { while (i < s.length && s[i] !== '\n') i++ }
    else if (c === '@' && (d === '"' || d === "'") && s[i + 2] === '\n' && !open.has(`@${d}`)) {
      const end = s.indexOf(`\n${d}@`, i + 2)
      if (end < 0) { open.add(`@${d}`); i++ } else { put("''"); i = end + 3 }
    } else if (c === '"' && d === '$' && /^"\$\(\s{0,9}cat <<-?\s{0,9}(['"]?)\w+\1/.test(s.slice(i, i + 60))) {
      // "$(cat <<'EOF' … EOF)", as commit messages are written: whatever quotes it holds, it ends at its tag.
      const tag = /<<-?\s*['"]?(\w+)/.exec(s.slice(i, i + 60))![1]!, end = new RegExp(`\\n[ \\t]*${tag}[ \\t]*\\n?[ \\t]*\\)"`, 'g')
      end.lastIndex = i
      const hit = end.exec(s)
      put("''"); i = hit ? end.lastIndex : s.length
    } else if ((c === '"' || c === "'") && !open.has(c)) {
      const end = closing(c, i + 1)
      if (end < 0) { open.add(c); i++; continue }
      const inner = s.slice(i + 1, end)
      // A plain word in quotes where a program would stand is a value on its way into a pipe, perhaps a secret.
      put(text.length < 9 && /^[&.\s]*$/.test(text) && /^[\w-]+$/.test(inner) ? "''" : /^\$?[\w./\\:-]+$/.test(inner) ? inner : (c === '"' && inner.length < 500 && /^[^\n]*[\\/]([\w.-]+)$/.exec(inner)?.[1]) || "''")
      i = end + 1
    } else if (c === '<' && d === '<') {
      const tag = /^<<-?[ \t]{0,9}(['"]?)(\w+)\1/.exec(s.slice(i, i + 80))
      if (tag && lines.has(tag[2]!)) { tags.push(tag[2]!); i += tag[0].length } else { put(' '); i += 2 }
    } else if (c === '>' || (c === '&' && d === '>')) {
      // The number or star before it says which stream; the word after it says where to.
      if (/[\d*]/.test(s[i - 1] ?? '') && /^\s?$/.test(s[i - 2] ?? '') && !isGap) { text = text.slice(0, -1); isGap = true }
      if (c === '&') i++
      while (s[i] === '>') i++
      if (s[i] === '&') i += 2
      else {
        while (s[i] === ' ' || s[i] === '\t') i++
        const quote = s[i]
        const end = quote === '"' || quote === "'" ? s.indexOf(quote, i + 1) : -1
        if (end >= 0) i = end + 1
        else while (i < s.length && !/[\s;|&]/.test(s[i]!)) i++
      }
      put(' ')
    } else if (c === '\n') {
      i++
      for (; tags.length > 0 && i < s.length;) {
        const end = s.indexOf('\n', i), line = s.slice(i, end < 0 ? s.length : end)
        if (line.trim() === tags[0]) tags = tags.slice(1)
        i = end < 0 ? s.length : end + 1
      }
      cut('\n')
    } else if ((c === '&' || c === '|') && c === d) { cut(c + d); i += 2 }
    else if (c === '|') { cut('|'); i += d === '&' ? 2 : 1 }
    else if (c === ';') { cut(';'); i++ }
    else if (c === '&' && text.trim() !== '' && (d === '' || /\s/.test(d))) { cut('&'); i++ }
    else { put(/\s/.test(c) ? ' ' : c); i++ }
  }
  cut('')
  const last = found[found.length - 1]
  if (last && last.after !== '|' && last.after !== '&') last.after = ''
  return found
}

/** What stands before the program that does the work. */
const WRAP = /^(?:(?:sudo|time|env|command|exec|nohup|if|then|do|else|!|&|fvm|xvfb-run(?: -a)?|npx(?: -y| --yes)?|bunx|(?:npm|pnpm|yarn|bun) (?:exec|dlx|x)(?: --)?|(?:uv|poetry|pipenv|pdm|hatch) run|bundle exec|timeout(?: -\S+)* [\d.]+\w?|docker(?:-compose| compose)? (?:exec|run)(?: -\S+)* [\w.-]+|(?:\S*[\\/])?(?:python[\d.]*|py)(?:\.exe)?(?: -[BIuEs]+)* -m)(?= )|[A-Za-z_]\w*=\S*(?= )|\$[\w:]+ ?= ?(?=\S+ )) ?/
/** A command without its wrappers, its program's folder and the options that stand before a subcommand. */
function plain(text: string): string {
  let s = text.slice(0, 2000)
  for (let n = 0; n < 6; n++) {
    const less = s.replace(WRAP, '')
    if (less === s) break
    s = less
  }
  if (/^\S*:\/\//.test(s)) return ''
  return s.replace(/^(?:\S*[\\/])?([\w.-]+?)(?:\.exe|\.cmd|\.bat)?(?=\s|$)/i, '$1')
    .replace(/^(npm|pnpm|yarn|bun)(?: --(?:prefix|filter|dir|cwd|workspace) \S+| -[CwF] \S+| workspace \S+| -\S+)+(?= )/, '$1')
    .replace(/^(git|make)(?: -[Cc] \S+| -\S+)+(?= )/, '$1')
}

const CHECK = /^(?:(?:npm|pnpm|yarn|bun)(?: run)? (?:test|t|lint|typecheck|type-check|check|build|tsc|verify)(?::[\w:-]+)?|jest|vitest|mocha|ava|playwright test|cypress run|pytest|tox|nox|unittest|ruff (?:check|format --check)|mypy|pyright|eslint|tsc|biome (?:check|lint|ci)|prettier (?:--check|-c)|cargo (?:test|check|build|clippy|nextest run)|go (?:test|build|vet)|dotnet (?:test|build)|mvnw?(?= (?:\S+ )*(?:test|verify|package|compile|install)(?: |$))|gradlew?(?= (?:\S+ )*[\w:-]*(?:test|build|check|lint|assemble)\w*(?: |$))|make (?:test|check|lint|build)|flutter (?:test|analyze|build)|dart (?:test|analyze)|rspec|phpunit|pest|swift (?:test|build)|deno (?:test|check|lint)|node --(?:test|check)|ctest|mix test|bazel test|(?:nx|turbo)(?: run| run-many| affected)?(?: -t)? [\w:-]*(?:test|lint|build)|rake (?:test|spec)|rails test|composer test|zig (?:test|build)|run[-_]?tests?\.(?:sh|ps1|py|js)|claude plugin (?:test|validate))(?= |$)/
/** A script of the project's own that is asked to check something. */
const OWN_CHECK = /^(?:python[\d.]*|py|node|bash|sh)(?: -\w+)* (\S+\.(?:py|[mc]?js|ts|sh)) (?:check|verify|lint|validate|--(?:check|test|verify|lint|validate))(?= |$)/
/** Or that is named for it: check_plan.py, page-check.mjs. */
const NAMED_CHECK = /^(?:python[\d.]*|py|node|bash|sh)(?: -\w+)* ((?:\S*[\\/])?(?!(?:setup|set|gen|generate|make|create|install|update|write|build|fetch|get|copy|clean|list|new|add|skip|fix|no)[_-])(?:(?:check|tests?|verify|lint|validate)[_-][\w-]+|[\w-]+[_-](?:check|tests?|verify|lint))\.(?:py|[mc]?js|ts|sh))(?= |$)/
/** Asked about itself, or told not to run anything. */
const NO_RUN = /^! | (?:list|-N|--dry|--clear-?[cC]ache|-DskipTests|-x test|--version|-V|--help|-h|--collect-only|--co|--list(?:Tests)?|--dry-run|--init|--showConfig|--print-config|--no-run|--fixtures|--markers|--list-tests|-list|--just-print|--setup-plan|--web)(?=[ =]|$)/
/** Arguments that surely leave a run whole: how to report, how fast, numbers, and the folder where everything is. */
const WIDE = /^(?:--|-[vqsxijnBUp]+\d*|-ra?|-race|-count=\d+|--(?:verbose|quiet|silent|coverage|cov\S*|no-cov\S*|ci|run|bail\S*|colou?rs?\S*|no-colou?r|reporters?\S*|tb\S*|max-?workers\S*|runInBand|watch(?:All)?=false|no-watch|strict|max-warnings\S*|noEmit|no-emit|pretty\S*|release|all|all-targets|all-features|workspace|no-fail-fast|nologo|stacktrace|info|no-daemon|frozen-lockfile|if-present|cache\S*|no-cache|exitfirst|durations\S*|timeout\S*)|dot|spec|line|basic|\d+|auto|run|ci|clean|test|verify|package|compile|install|\.?[\\/]?(?:tests?|specs?|src|lib|app|packages)?[\\/]?(?:\.\.\.)?)$/
const SOUNDS_LIKE_CHECK = /test|spec|check|lint|build|compil|verif|valid|pre-commit|tsc|analy[sz]e|clippy|mypy|pyright|ruff|flake8|jest|mocha|cypress|playwright|coverage|gradle|mvn|e2e|phpstan|rubocop|knip|black|diagnostics|\b(?:unit|vet|make|tox|nox|ci|qa|ant)\b|\bci\./i

/** Programs whose exit 1 or 2 is an answer ("no match", "they differ", "not there"), not a failure. */
const ANSWERS = /^(?:e?grep|fgrep|rg|find|diff|cmp|test|\[\[?|pgrep|where|which|command|type|fc|jq|git (?:diff|grep|merge-base|show-ref|ls-files|check-ignore|rev-parse|bisect)|ls|dir|cat|head|stat|kill|findstr|false|select-string|test-path|get-(?:content|item|childitem|process|service)|gci|gc|lsof|ss|netstat|getent|dpkg|(?:npm|pnpm|yarn) (?:view|info|ls|why|outdated)|pip3? show|gh release view)(?=\s|$)/i
/** Asking whether something is there or done yet. "Not yet" is an answer too, however often it comes. */
const WAITS = /^(?:sleep|start-sleep|wait|until|while|curl|wget|iwr|irm|invoke-(?:webrequest|restmethod)|test-netconnection|nc|ncat|ping|telnet|ssh|pg_isready|psql|mysql|sqlite3|redis-cli|mysqladmin|gh api|az|aws|gcloud|tail|tasklist|adb|get-nettcpconnection|nslookup|dig|git ls-remote|flutter devices|xcrun notarytool|terraform output|gh (?:pr (?:checks|view|status)|run (?:view|watch|list))|systemctl (?:is-\w+|status)|kubectl (?:wait|get|rollout|logs|describe)|docker (?:ps|inspect|logs|wait|info))(?=\s|$)/i
/** A script whose name says that it asks whether something is ready. */
const POLLS = /(?:^|[^a-z])(?:ready|health(?:z|check)?|status|wait-?for|poll(?:ing)?)(?![a-z])/i
const ASKING_TOOL = /navigate|open|wait|status|get|list|read|screenshot|snapshot|find|search|poll|check|fetch/i

/** Summaries that say for sure that a check failed, for a run whose exit code got lost. */
const FAILED = [
  /^\s*(?:Tests?|Test Suites|Test Files):?\s+(?:\d+ \w+[ ,|]+)*[1-9]\d* failed/m, /^\s*[1-9]\d* failing\b/m, /^(?:=+ )?(?:\d+ [a-z]+, )*[1-9]\d* (?:failed|errors?)\b.* in \d/m,
  /^\s*[1-9]\d* failed$/m, /^test result: FAILED/m, /^(?:FAIL\b|--- FAIL)/m, /\berror TS\d+:/, /^\s*✖ [1-9]\d* problems? \([1-9]/m, /^\s*[1-9]\d* fail$/m,
  /^Found [1-9]\d* errors?\b/m, /^FAILED (?:\(|\| )/m, /^\s*Summary \[.*\b[1-9]\d* failed/m, /^\s*(?:\[\w+\] )?Tests(?: run)?: .*\b(?:Failures|Errors): [1-9]/m,
  /^\d+ (?:tests?|examples?|runs?|specs?)\b.*\b[1-9]\d* (?:failures?|errors?|failed)\b/m, /^(?:\[\w+\] )?BUILD FAIL/m, /^npm (?:ERR!|error)/m, /^error\[E\d+\]: /m,
  /^error: (?:aborting|could not compile|test failed)/m, /^(?:\d\d:\d\d \+\d+.* -[1-9].*)?Some tests failed/m, /^Failed!\s+- Failed:/m, /^ℹ fail [1-9]/m, /^# fail [1-9]/m, /compiled with [1-9]\d* errors?/,
]
const PASSED = [
  /\b[1-9]\d* (?:passed|passing)\b/, /^OK\b/m, /^test result: ok/m, /^ok\s+\S/m, /^All tests passed/m, /\b0 (?:errors|failures|failed)\b/, /^Success: no issues/m,
  /^All checks passed/m, /^(?:\[\w+\] )?BUILD SUCCESS/m, /^\s*[1-9]\d* pass$/m, /^ℹ fail 0/m, /^# fail 0/m, /^Passed!/m, /^No issues found/m, /Validation passed/,
]
/** Any of these and a run whose exit code got lost is not called a pass. */
const DOUBT = /\b[1-9]\d* (?:failed|failing|failures?|errors?|fail)\b|\bFAIL(?:ED|URES?)?\b|^\s*(?:[Ee]rror|ERROR|[Ff]atal)\b|^npm (?:ERR!|error)|[✖✕✗✘]|\b(?:[Ff]ailed|[Ff]ailures|[Ee]rrors)[:=] ?[1-9]|potentially fixable|Traceback|panicked/m
const NOTHING = /\bno tests? (?:yet|specified|files?|found|ran|were|collected|to run)|collected 0 items|\bran 0 tests|\b0 tests? (?:found|ran|passed)/i
const REFUSED = /^\s*(?:<tool_use_error>)?(?:sibling tool call|cancell?ed: parallel|the user (?:doesn't want|rejected|denied|declined)|permission (?:to use|for)|claude requested permissions|\[?request interrupted|user rejected|.{0,80}(?:has been denied|was denied by|was cancell?ed|blocked by|hook error))/i

const lines = (text: string): string[] => text.replace(/\x1b\[[\d;]*m/g, '').split('\n').map(l => l.slice(0, 400).trimEnd()).filter(l => l !== '')

/**
 * What makes one failure the same as another: its telling lines without durations, times of day and
 * addresses. Counts and places stay, since a changed count or line is a sign of progress.
 */
export function fingerprint(text: string): string {
  const all = lines(text).map(l => l.trim())
  const telling = all.filter(l => /error|fail|exception|expected|not found|cannot|denied|✖|✕|panic/i.test(l))
  return hash(`${telling.length} ` + (telling.length > 0 ? [...telling.slice(0, 4), ...telling.slice(-2)] : all.slice(-3)).join('\n').toLowerCase()
    .replace(/\d+(?:\.\d+)?\s?(?:ms|s|secs?|seconds?|min|minutes?)\b/g, 'T').replace(/\d{4}-\d\d-\d\dt?|\d{1,2}:\d\d:\d\d(?:\.\d+)?/g, 'T').replace(/0x[0-9a-f]+/g, 'X').slice(0, 1200))
}

/** How a project's own script says that all is well. */
const FINE = /(?:^|[^\w])(?:ok|pass(?:ed|es)?|valid|clean|all good|looks good|success(?:ful(?:ly)?)?|no (?:issues|problems|errors|differences)|up to date|✓|✔|✅)(?:$|[^\w])/im
/** Signs, in the output of a project's own script, that something is not right after all. */
const UNEASY = /\b(?:broken|missing|invalid|not ok|not found|mismatch\w*|problems?|warn(?:ing)?s?|bad|wrong|violat\w+|unexpected|stale|outdated|differs?|errors?|failed|failures?|skipped)\b/i
const SETS_UP = /^(?:(?:cd|pushd|popd|set|export|echo|printf|source|date|sleep|start-sleep|set-location|for|while|until|do|done|fi|true)(?=\s|$)|\$?[\w:]+ ?= ?\S*$)/i
const HAS_SUBCOMMANDS = /^(?:git|gh|npm|pnpm|yarn|bun|cargo|go|docker|docker-compose|kubectl|dotnet|flutter|dart|claude|pip3?|uv|poetry|terraform|aws|gcloud|az|systemctl|brew|apt|apt-get|winget|choco|scoop|make|mix|rake|rails|composer|deno|helm|supabase|vercel|firebase|netlify|adb|conda|nx|turbo|prisma|alembic|wrangler)$/

/** A command by its program and subcommand alone, so nothing private in it is ever shown. */
function nameOf(text: string): string {
  const [program = '', sub = '', third = ''] = plain(text).split(' ')
  if (!/^[A-Za-z][\w.+-]{0,23}$/.test(program)) return 'a command'
  if (/^(?:python[\d.]*|py|node|bash|sh|ruby|php|deno|bun|pwsh|powershell)$/.test(program) && /^[\w./\\-]+\.\w{1,4}$/.test(sub)) return `${program} ${sub.replace(/^.*[\\/]/, '').slice(0, 24)}`
  if (!HAS_SUBCOMMANDS.test(program) || !/^[a-z][a-z-]{1,14}$/.test(sub)) return program
  return sub === 'run' && /^[a-z][a-z:-]{1,18}$/.test(third) ? `${program} run ${third}` : `${program} ${sub}`
}

/** Everything home, a whole drive, or the history; and everything here. Clearing one named folder is ordinary. */
const BROAD = /^(?:(?:~|\$HOME|\$\{HOME\}|\$env:USERPROFILE)(?:[\\/]\*?)?|[\\/]\*?|[A-Za-z]:(?:[\\/]\*?)?|(?:\S*[\\/])?\.git[\\/]?)$/i, HERE = /^(?:\.{1,2}[\\/]?|\*|\.[\\/]\*)$/

/** The name of a command that surely ran and is hard to take back, or ''. */
export function riskOf(command: string, text = ''): string {
  // Behind a pipe a refusal still ends well, and only its words tell.
  if (/\brejected\b|^(?:error|fatal): |\bdenied\b/m.test(text)) return ''
  // After a cd to some folder, "here" is that folder, and nobody can tell what it holds.
  let isAway = false, before = ''
  for (const { text: one, after } of segments(command)) {
    const isMaybe = before === '||', s = plain(one), words = s.split(' ').slice(1)
    before = after
    if (/^(?:cd|pushd|set-location|sl)(?= )/i.test(s)) { isAway = !words.every(w => BROAD.test(w) || HERE.test(w)); continue }
    if (isMaybe || / (?:--dry-run|-whatif)(?= |$)/i.test(s)) continue
    if (/^git push\b.* (?:--force|-[a-zA-Z]*f[a-zA-Z]*|\+\S+)(?= |$)/.test(s)) return 'git push --force'
    if (/^git reset\b.*--hard/.test(s)) return 'git reset --hard'
    if (/^git clean\b.* (?:-[a-zA-Z]*f|--force)/.test(s) && !/ -[a-zA-Z]*n/.test(s)) return 'git clean -f'
    if (/^git stash (?:drop|clear)/.test(s)) return 'git stash drop'
    if (/^git checkout (?:\S+ )?(?:-- )?(?:\.|:\/)$/.test(s)) return 'git checkout -- .'
    if (/^git restore\b.* (?:\.|:\/)$/.test(s) && (!/ (?:--staged|-S)(?= )/.test(s) || / (?:--worktree|-W)(?= )/.test(s))) return 'git restore .'
    if (/^find (?:\.|~|\/)\/?(?: -mindepth \d+)? -delete$/.test(s)) return 'find . -delete'
    if (!/^(?:rm|remove-item|ri|del|rd|rmdir|erase)(?= )/i.test(s)) continue
    // Both spellings: -rf and --recursive --force, and PowerShell's -Recurse -Force, which may be cut short.
    const options = words.filter(w => /^-/.test(w)).map(w => w.toLowerCase().replace(/^--?/, ''))
    const isForced = options.some(o => 'force'.startsWith(o) || (o.length <= 4 && o.includes('f'))), isDeep = options.some(o => 'recurse'.startsWith(o) || o === 'recursive' || (o.length <= 4 && o.includes('r') && !'force'.startsWith(o)))
    if (isForced && isDeep && words.some(w => BROAD.test(w) || (!isAway && HERE.test(w)))) return /^rm\b/.test(s) && !options.some(o => /^rec/.test(o) && o !== 'recursive') ? 'rm -rf' : 'Remove-Item -Recurse'
  }
  return ''
}

const READS = new Set(['Read', 'Grep', 'Glob', 'LS', 'NotebookRead', 'WebFetch', 'WebSearch', 'ToolSearch', 'LSP', 'ListMcpResourcesTool', 'ReadMcpResourceTool'])
const EDITS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
const base = (path: string): string => path.slice(-300).replace(/^.*[\\/]/, '').slice(0, 28)
const NOISE = new Set(['tool', 'tool_use_id', 'agentId', 'requestMeta', 'consent', 'description', 'timeout'])

export type Ran = { deny?: string; isError?: boolean; text?: string; result?: unknown; isReadOnly?: boolean }

type Check = { at: number; runner: string; name: string; label: string; key: string; isWhole: boolean; isOwn: boolean }

function checksIn(all: Segment[]): Check[] {
  // The same command in another folder checks another thing.
  let where = ''
  return all.flatMap(({ text }, at): Check[] => {
    const s = plain(text)
    if (/^(?:cd|pushd|set-location|sl) /i.test(s)) { where = hash(s.replace(/[\\/]+$/, '')); return [] }
    const own = OWN_CHECK.exec(s) ?? NAMED_CHECK.exec(s), hit = own ?? CHECK.exec(s)
    if (!hit || NO_RUN.test(text) || (own && POLLS.test(own[1]!)) || /^\S*make (?:-\w*n\w* )/.test(text)) return []
    // Maven and Gradle name what they do in any place, so the goals are part of the name.
    const isGoals = /^(?:mvn|gradle)/.test(hit[0]), goals = isGoals ? s.split(' ').slice(1).filter(w => /^:?[\w:]+$/.test(w)) : []
    const name = isGoals ? [hit[0], ...goals].join(' ') : hit[0], rest = s.slice(hit[0].length)
    const place = (/ (?:--(?:prefix|filter|dir|cwd|workspace)|-[CwF]|workspace)[ =]\S+/.exec(text)?.[0] ?? '') + where
    const isWhole = isGoals ? s.split(' ').slice(1).every(w => goals.includes(w) ? !w.includes(':') : /^(?:-[BqUeX]|--(?:info|stacktrace|no-daemon|quiet|batch-mode))$/.test(w)) : rest.split(' ').every(w => w === '' || WIDE.test(w))
    return [{
      at, name, isWhole, isOwn: own !== null, runner: `${name}@${hash(place)}`, key: `check:${name}@${hash(place)}:${hash(rest)}`,
      label: own ? `${base(own[1]!)}${/ \S+$/.exec(hit[0])?.[0].trim() === own[1] ? '' : ' check'}` : name.slice(0, 28),
    }]
  })
}

/** The bare names of the files an output speaks of: cart for cart.ts, cart.test.ts, test_cart.py and CartTest.java. */
const stem = (file: string): string => hash(base(file).toLowerCase().replace(/\..*$/, '').replace(/^test[_-]|[_-]?(?:tests?|spec)$/, ''))
const filesIn = (text: string): string[] => [...new Set((text.slice(-20_000).match(/[\w./\\-]{1,200}\.(?:[mc]?[jt]sx?|py|rs|go|java|kts?|dart|cs|cpp|cc?|hh?|rb|php|swift|vue|svelte|scala|css|scss|html|sh|ps1|sql|json|ya?ml|toml)\b/g) ?? []).map(stem))].slice(0, 40)

/** What stands after a check in its pipe, when all of it surely passes on the bad news as well. */
function isPassedOn(all: Segment[], from: number, command: string): boolean {
  for (let i = from; all[i]?.after === '|'; i++) {
    const next = plain(all[i + 1]?.text ?? '')
    if (/^(?:tail|cat|tee|out-string|out-host)\b/i.test(next) || /^select-object\b.* -last\b/i.test(next)) continue
    if (!/^(?:e?grep|rg|findstr|select-string)\b/i.test(next)) return false
    const how = /\|\s*(?:e?grep|rg|findstr|select-string)\b[^\n]{0,300}/i.exec(command)?.[0] ?? ''
    if (/ -\w*v/.test(how) || !/fail|error/i.test(how)) return false
  }
  return true
}

/** What one finished tool call says. */
export function readCall(e: { readonly tool: string }, ran: Ran): Call {
  const args = e as unknown as Readonly<Record<string, unknown>>
  const input = hash(JSON.stringify(Object.entries(args).filter(([k]) => !NOISE.has(k)).sort(([a], [b]) => (a < b ? -1 : 1))) ?? '')
  const text = typeof ran.text === 'string' ? ran.text : typeof ran.result === 'string' ? ran.result : ''
  const file = typeof args.file_path === 'string' ? args.file_path : typeof args.notebook_path === 'string' ? args.notebook_path : ''
  const command = (e.tool === 'Bash' || e.tool === 'PowerShell') && typeof args.command === 'string' ? args.command : ''
  const isRead = READS.has(e.tool), isEdit = EDITS.has(e.tool)
  const isStopped = ran.deny !== undefined || (ran.isError === true && REFUSED.test(text)) || (ran.result as { interrupted?: unknown } | undefined)?.interrupted === true
  // Sent to the background, by the call or on its way: nobody knows yet how it ends.
  const isAway = args.run_in_background === true || typeof (ran.result as { backgroundTaskId?: unknown } | undefined)?.backgroundTaskId === 'string'
  const call: Call = {
    kind: isEdit ? 'edit' : isRead || ran.isReadOnly === true ? 'read' : 'run',
    outcome: isStopped || isAway ? 'skip' : ran.isError === true ? 'fail' : 'ok', isStopped,
    key: `${e.tool}:${input}`, runner: '', about: ran.isError === true ? filesIn(text) : [], isCheck: false, mayCheck: !isEdit && !isRead && !isStopped && SOUNDS_LIKE_CHECK.test(`${e.tool} ${command.slice(0, 5000)}`), covers: [], wholes: [],
    label: isEdit || (isRead && file !== '') ? `${e.tool} ${base(file)}` : e.tool.replace(/^mcp__.*__/, '').slice(0, 28),
    input, error: ran.isError === true ? fingerprint(text) : '', file, risk: '', isPolled: false, deed: '',
  }
  // A page, a file or a server that is not there is an answer, and the web fails for its own reasons.
  if (call.outcome === 'fail' && (isRead || ran.isReadOnly === true || (e.tool.startsWith('mcp__') && ASKING_TOOL.test(call.label)))) call.outcome = 'skip'
  if (command === '') return call

  const all = segments(command)
  const last = all[all.length - 1]
  const work = all.filter((s, i) => !SETS_UP.test(s.text) && all[i - 1]?.after !== '|')
  call.label = nameOf(work[0]?.text ?? '')
  if (call.outcome === 'ok') { call.risk = riskOf(command, text); call.deed = deedOf(all, text) }
  const polled = isStopped || isAway ? '' : pullChecks(all, command, text, ran.isError === true)
  if (polled !== '') {
    const { key, label, state } = polled, isGreen = state === 'green'
    return state === 'open' ? { ...call, outcome: 'skip' } : { ...call, kind: 'run', isCheck: true, isPolled: true, runner: 'gh pr checks', key, label, outcome: isGreen ? 'ok' : 'fail', error: isGreen ? '' : 'red', covers: isGreen ? [key] : [], wholes: [] }
  }
  const code = Number(/^\s*(?:Error: )?Exit code (\d+)/.exec(text)?.[1] ?? (ran.isError === true ? 1 : 0))
  const checks = checksIn(all), first = checks[0]
  if (call.outcome === 'fail') {
    const isAnswer = code <= 2 && ((last !== undefined && ANSWERS.test(plain(last.text))) || (!first && all.some(s => s.after === '&&' && ANSWERS.test(plain(s.text)))))
    const isCutOff = code === 124 || code === 130 || code === 143
    if (isAnswer || isCutOff || (/^robocopy\b/i.test(last?.text ?? '') && code < 8)) call.outcome = 'skip'
    // Which one of them failed, nobody can tell.
    if (work.length > 1) call.label = 'a line of commands'
  }
  if (!first) {
    if (call.outcome === 'fail' && all.some(s => WAITS.test(plain(s.text)) || POLLS.test(s.text.slice(0, 200)))) call.outcome = 'skip'
    return call
  }

  const tail = lines(text.slice(-6000)).join('\n')
  const hasFailed = FAILED.some(r => r.test(tail)), hasPassed = PASSED.some(r => r.test(tail))
  // The exit code speaks for a check only when it surely ran and nothing after it could replace that code.
  const isTrusted = all[first.at - 1]?.after !== '||' && all.slice(first.at).every(s => s.after === '' || s.after === '&&')
  if (first.name === 'pytest' && code === 5) call.outcome = 'skip'
  if (call.outcome === 'skip') return call
  // A script of the project's own may end well and still tell bad news in its own words, so it must be silent or say that it is fine.
  const isUneasy = checks.some(c => c.isOwn) && tail !== '' && (DOUBT.test(tail) || UNEASY.test(tail) || !(FINE.test(tail) || hasPassed))
  if (ran.isError === true) {
    // Another command in the line, before the check or after it, may be the one that failed.
    if (!hasFailed && (first.at !== all.length - 1 || all.slice(0, first.at).some(s => !SETS_UP.test(s.text)))) return call
  } else if (isTrusted) {
    if (hasFailed || (NOTHING.test(tail) && !hasPassed) || isUneasy) return { ...call, outcome: 'skip' }
  } else {
    const isClear = checks.length === 1 && (hasFailed || (hasPassed && !DOUBT.test(tail) && !isUneasy && isPassedOn(all, first.at, command)))
    if (!isClear) return { ...call, outcome: 'skip' }
    if (hasFailed) Object.assign(call, { outcome: 'fail', error: fingerprint(tail), about: filesIn(text) })
  }
  const isOne = checks.length === 1, isPass = call.outcome === 'ok', name = isOne ? first.label : 'the checks'
  return {
    ...call, kind: 'run', isCheck: true, runner: isOne ? first.runner : '', key: isOne ? first.key : `line:${input}`,
    label: isPass && !checks.every(c => c.isWhole) ? `part of ${name}` : name,
    covers: isPass ? checks.map(c => c.key) : [], wholes: isPass ? checks.filter(c => c.isWhole).map(c => c.runner) : [],
  }
}

/** What `gh pr checks` said, as a table or counted up. Green only when all of it can be seen, and nothing on the way could have hidden a red one. */
function pullChecks(all: Segment[], command: string, text: string, isError: boolean): { key: string; label: string; state: 'green' | 'red' | 'open' } | '' {
  const asked = all.filter(s => /^gh pr checks\b/.test(plain(s.text))), one = asked[0]
  if (!one) return ''
  const said = lines(text.slice(0, 20_000)), read = said.map(l => /^(?:[^\t]+\t|\s*\d+ |.{1,200}: )?(pass|fail|pending|skipping|cancel)(?=\t|\s*$|;| https:)/.exec(l)?.[1]), states = new Set(read)
  // An awk that prints every line is fine; one with a condition picks among them.
  const isPicking = (command.match(/\bawk\b/g)?.length ?? 0) > (command.match(/\bawk\b[^|;\n{]{0,60}\s['"]\{ ?print[^{}|]{0,200}\}['"]/g)?.length ?? 0)
  // A row in a state that is not known here may be a bad one.
  let isSeen = asked.length === 1 && !isError && text.length <= 20_000 && !said.some((l, i) => read[i] === undefined && l.includes('\t')) && !isPicking && !/ (?:--json|--jq|-q|--template|-t)(?=[ =]|$)/.test(one.text) && !all.some(s => /^(?:for|foreach|while|until)\b/.test(s.text)) && !/gh(?:\.exe)? pr checks[^|;\n]{0,200}?[^2&]>(?!&|\s*\/dev\/null)/.test(command)
  for (let i = all.indexOf(one); all[i]?.after === '|'; i++) if (!/^(?:awk|cut|sort|uniq|tr|cat|tee|column)\b/.test(plain(all[i + 1]?.text ?? ''))) isSeen = false
  const isGreen = isSeen && states.has('pass') && !['fail', 'pending', 'cancel'].some(s => states.has(s)) && !said.some(l => /\b(?:fail(?:ure|ing|ed)?|pending|cancel(?:led)?|error)\b/i.test(l))
  return {
    key: `ci:${hash(plain(one.text).split(' ').filter(w => !w.startsWith('-')).join(' '))}`, label: / --required(?= |$)/.test(one.text) ? 'the required PR checks' : 'the PR checks',
    state: states.has('fail') && asked.length === 1 ? 'red' : isGreen ? 'green' : 'open',
  }
}

/** A pull request that surely was opened, by its address, or merged, by its exit code or its words. */
function deedOf(all: Segment[], text: string): string {
  const at = all.findIndex(s => /^gh pr (?:create|merge)\b/.test(plain(s.text))), one = all[at]
  if (!one || NO_RUN.test(one.text) || / (?:-w|--auto|--disable-auto)(?= |$)/.test(one.text) || one.after === '||' || all[at - 1]?.after === '||') return ''
  if (/^gh pr create\b/.test(plain(one.text))) return /^https:\/\/\S+\/pull\/\d+\s*$/m.test(text) && !/already exists/i.test(text) && !all.some(s => /^gh (?:pr|api|browse) ?(?!create)/.test(plain(s.text)) && s !== one) ? 'pull request opened' : ''
  if (/merge queue|auto-?merge|automatically merge|already (?:merged|queued)/i.test(text)) return ''
  return all.slice(at).every(s => s.after === '' || s.after === '&&') || /^\S* ?(?:Merged|Squashed and merged|Rebased and merged) pull request/m.test(text) ? 'pull request merged' : ''
}

/** Programs that only look. */
const LOOKING = /^(?:cat|head|tail|less|ls|dir|tree|wc|e?grep|rg|find|stat|file|sed -n|git (?:log|show|diff|status|blame|grep|branch|ls-files)|gh (?:pr|issue|run) (?:view|list|diff)|get-(?:content|childitem|item)|select-string|gc|gci|type)(?=\s|$)/i
const HANDS_OVER = new Set(['Agent', 'Task', 'Workflow'])

/** A step as it starts, in words made of the tool and a file's name, never of what the model wrote about it. */
export function readStep(e: { readonly tool: string }, id: string, now: number): Step {
  const args = e as unknown as Readonly<Record<string, unknown>>
  const path = [args.file_path, args.notebook_path].find(p => typeof p === 'string' && p !== '') as string | undefined
  const step = (act: Act, label: string): Step => ({ id, act, label, at: now })
  if (EDITS.has(e.tool)) return step('edit', `editing ${path ? base(path) : 'a file'}`)
  if (HANDS_OVER.has(e.tool)) return step('help', 'a helper is working')
  if (e.tool.startsWith('Web')) return step('read', 'looking on the web')
  if (READS.has(e.tool)) return step('read', path ? `reading ${base(path)}` : 'searching')
  if (typeof args.command !== 'string') return step('run', `using ${e.tool.replace(/^mcp__.*__/, '').slice(0, 28)}`)
  const all = segments(args.command).filter(s => !SETS_UP.test(s.text)), first = all[0]
  if (!first) return step(/^\s*(?:sleep|start-sleep)\b/i.test(args.command) ? 'wait' : 'run', 'running a command')
  const check = checksIn(all)[0], name = check?.label ?? nameOf(first.text)
  if (!check && all.some(s => / --watch(?= |$)/.test(s.text) || /^gh pr checks\b/.test(plain(s.text)))) return step('wait', `waiting on ${name}`)
  return step(!check && all.every(s => LOOKING.test(plain(s.text))) ? 'read' : 'run', `running ${name}`)
}

// ------------------------------------------------------------------------ reading a correction

const LEAD = "(?:(?:ok|okay|hey|but|and|claude|well|hmm|no+|nope)[,.!\\s]+)*"
/** The clause ends here, or goes on about the same thing: "that's wrong", not "that's wrong in their docs". */
const STOP = '(?= *(?:[.,!;\\n]|$|-|again|because|and|but|please|try|fix|you|y|pero|otra vez)(?![\\w]))'
/** A friendly word in the same breath: then nobody is told off. */
const KIND = /\b(?:thanks|thank you|great|good call|nice|haha|lol|amazing|approved|go ahead|my (?:fault|mistake|bad)|(?:it's|that's|is) (?:fine|ok|okay)|i(?:'ll| will) try|not needed|meant yes|gracias|genial|adelante|perfecto|culpa m[ií]a)(?![\wáéíóú])|, sigue *$/
const CORRECTIONS = [
  `${LEAD}(?:that|this|it)(?:'s| is| was) (?:still |just |completely |totally |all )?(?:not (?:it|what i (?:asked|wanted|meant|said))\\b|(?:wrong|incorrect|broken again|not right|not correct)${STOP})`,
  `${LEAD}(?:that|this|it) isn't (?:what i (?:asked|wanted|meant|said)|right${STOP}|correct${STOP})`,
  `${LEAD}you(?:'re| are) (?:still )?(?:wrong|incorrect|not listening)\\b`,
  `${LEAD}you (?:changed|edited|deleted|removed) the wrong\\b`,
  `${LEAD}i (?:didn't|did not|never) ask(?:ed)? (?:you )?for (?:that|this|it)\\b`,
  `${LEAD}not what i (?:asked|wanted|meant)\\b`,
  `(?:no+[,.!\\s]+)+wrong\\b`, `(?:no+[,.!\\s]+){2,}no+${STOP}`,
  `${LEAD}i (?:already (?:said|told you)|told you(?! (?:it|about|so|he|she|they)\\b)|said (?:not to|no\\b(?! (?:problem|worries))))\\b`,
  'no+[,.!\\s]+i (?:(?:asked|meant|wanted)\\b|said (?!(?:ok|okay|yes|go|do it|sure|please|thanks|it\'s (?:ok|fine))\\b))',
  `${LEAD}i asked you (?:a question|for|to)\\b`,
  `${LEAD}you keep \\w+ing\\b[^.!?\\n]*\\bbut\\b`,
  `${LEAD}(?:(?:it|that|this) )?(?:doesn't|does not|didn't|did not) work${STOP}`,
  `no+[,.!\\s]+(?:not (?:that|this|like (?:that|this))${STOP}|(?:undo|revert)\\b)`,
  `${LEAD}(?:please )?(?:undo|revert|roll back) (?:that|this|it|everything|(?:your|the) (?:last )?(?:changes?|edits?|work))${STOP}`,
  `${LEAD}you (?:broke|misunderstood|ignored|did it again|forgot (?:to|the|my|that)|(?:didn't|did not) (?:listen|read|follow|do what)|keep (?:breaking|forgetting|ignoring|changing|making))\\b`,
  `${LEAD}(?:(?:it|that|this)(?:'s| is)? )?still (?:fails|broken|failing|wrong|not working|doesn't work|does not work|the same (?:error|problem|bug))${STOP}`,
  'stop (?:doing (?:that|this)|(?:changing|adding|editing|making|touching) \\w+)',
  `no[,.!\\s]+(?:as[ií] no${STOP}|(?:eso no es (?:lo que|as[ií]|correcto)|te dije|no es (?:lo que|eso|as[ií])|yo (?:ped[ií]|dije)|deshaz)(?![\\wáéíóú]))`,
  `no[,.!] ?est[aá] mal${STOP}`,
  `(?:no[,.!\\s]+)?(?:te equivocaste|lo hiciste mal|no (?:hiciste lo que|te ped[ií]))(?![\\wáéíóú])`,
  `(?:eso |esto |todav[ií]a )*(?:est[aá] mal${STOP}|sigue igual(?=[ .!]*$)|(?:no funciona|no era eso|otra vez mal)${STOP}|(?:te dije|no es lo que (?:ped[ií]|quer[ií]a)|deshaz ?(?:eso|esto|todo|lo)|revierte (?:eso|esto|todo)|sigue (?:fallando|roto|sin funcionar))(?![\\wáéíóú]))`,
].map(r => new RegExp(`^${r}`))

/** Whether a message opens by saying the last work was wrong. Questions, pasted text, quotes and code never count. */
export function isCorrection(text: string): boolean {
  const own = text.slice(0, 4000)
    .replace(/<pasted_content[\s\S]*?(?:<\/pasted_content[^>]*>|$)/g, ' ').replace(/```[\s\S]*?(?:```|$)/g, ' ').replace(/`[^`]*`/g, ' ')
    .replace(/^\s*>.*$/gm, ' ').replace(/"[^"\n]*"|“[^”\n]*”/g, ' ').trim().toLowerCase().replace(/’/g, "'").slice(0, 200)
    .replace(/\b(doesn|didn|isn)t\b/g, "$1't").replace(/\bthats\b/g, "that's")
  if (/^[^.!?\n]*\?/.test(own) || KIND.test(own)) return false
  return CORRECTIONS.some(r => r.test(own))
}

// ------------------------------------------------------------------------------- what happened

export type Signal =
  | { type: 'step'; step: Step }
  /** A step that ended; without a call when it broke off. */
  | { type: 'call'; id?: string; call: Call | null }
  | { type: 'turn'; isStart: true }
  | { type: 'turn'; isStart: false; reason: 'answer' | 'aborted' | 'refusal' | 'error' }
  | { type: 'prompt'; text: string }
  | { type: 'context'; full: number }
  | { type: 'compacted' }
  | { type: 'status'; status: 'busy' | 'waiting' | 'idle'; waitingFor?: string }
  /** The session was opened again; and a subagent did something. */
  | { type: 'resumed' }
  | { type: 'cleared' }
  | { type: 'helper' }
  | { type: 'tick' }

const CODE = /\.(?:[mc]?[jt]sx?|py|rs|go|java|kts?|dart|cs|cpp|cc?|hh?|rb|php|swift|vue|svelte|scala|sh|ps1|sql)$/i
const isTestFile = (file: string): boolean => /(?:^|[\\/])(?:tests?|__tests__|specs?|e2e)[\\/]|\.(?:test|spec)\.\w+$|_test\.\w+$|(?:^|[\\/])test_[^\\/]*\.py$/i.test(file)
const isProse = (file: string): boolean => /\.(?:md|mdx|txt|rst)$/i.test(file)
const passes = (label: string): string => (label.startsWith('the ') ? `${label} pass` : `${label} passes`)
const times = (n: number): string => (n === 2 ? 'twice' : `${n} times`)

const HELP = {
  stuck: (label: string, n: number) => `Pause before the next edit. ${label} has failed ${times(n)} in a row. List what you tried and what each result showed. Name the most likely root cause and one check that could prove it wrong. If a test or a requirement looks wrong, say so. It is fine to stop and ask me.`,
  puzzled: (label: string) => `Before you change more, look at the ${label} failure. What exactly does it say, and what do you think causes it? Show me the evidence, then suggest one small step.`,
  untested: (n: number) => `You made ${n} edits since the last check. Run the checks now and show me the result before you go on.`,
  risky: (label: string) => `You just ran ${label}. Tell me what it changed or removed, and how to get it back if I need it.`,
  full: 'The context is almost full. Write a short handoff: the goal, what is done, what is left, the decisions we made and the files that matter. Then say if it is better to compact or to start a new session.',
  compacted: 'The chat was just compacted. Restate the goal, my rules for this task, what is done and what is left, so I can correct anything that got lost.',
  reset: 'Let’s reset. In your own words, say what I asked for and where the last answer missed it. Then give me a short plan and wait for my OK before you edit.',
}

const flash = (mood: Mood, reason: string, now: number, seconds: number, help: string | null = null): Flash => ({ mood, reason, until: now + seconds * SECOND, help })

function noteCall(t: Track, call: Call, began: number, now: number): Track {
  if (call.isStopped) return { ...t, lastAt: now }
  const next: Track = { ...t, lastAt: now, calls: t.calls + 1, reads: call.kind === 'read' ? t.reads + 1 : 0, doing: call.label }
  if (call.mayCheck || call.isCheck) Object.assign(next, { edits: 0, files: [] })
  // Both are set only for a line that ran, whatever a check in the same line said.
  const news = call.risk !== '' && t.riskAsked === 0 ? flash('anxious', `ran ${call.risk}`, now, 45, HELP.risky(call.risk)) : call.deed !== '' ? flash('proud', call.deed, now, 45) : null
  if (call.outcome === 'skip') return news ? { ...next, flash: news } : next
  const before = t.fails.find(f => f.key === call.key)
  // Sent before the last failure was back, it belongs to the same try.
  if (call.outcome === 'fail' && before && began < before.at) return next
  next.recent = [...t.recent, call.outcome === 'fail' ? `${call.input}|${call.error}` : ''].slice(-8)

  if (call.outcome === 'fail') {
    const isSame = before !== undefined && before.error === call.error
    const fail: Fail = {
      key: call.key, runner: call.runner, label: call.label, isCheck: call.isCheck, error: call.error, input: call.input,
      count: (before?.count ?? 0) + 1, recent: (before?.recent ?? 0) + 1,
      still: isSame && before.input === call.input && before.edits === 0 ? before.still + 1 : 1,
      rounds: isSame ? before.rounds + (before.aimed > 0 ? 1 : 0) : 0, about: call.about,
      edits: 0, aimed: 0, hasEdits: before !== undefined && (before.hasEdits || before.edits > 0), hasTestEdits: before?.hasTestEdits ?? false, worked: 0, at: now,
    }
    if (call.isPolled) Object.assign(fail, { count: 1, recent: 0, still: 0, rounds: 0 })
    next.fails = [...t.fails.filter(f => f.key !== call.key), fail].slice(-20)
    // Whatever good was said of a check is over.
    if (call.isCheck) Object.assign(next, { hasChecks: true, passed: null, flash: t.flash && !LOW.includes(t.flash.mood) ? null : t.flash })
    return next
  }

  // The very thing that failed, a wider run of the same check, or the same program asked in a better way.
  const isFixed = (f: Fail): boolean =>
    f.key === call.key || call.covers.includes(f.key) || (f.isCheck && call.wholes.includes(f.runner)) || (!f.isCheck && !call.isCheck && call.kind === 'run' && f.label === call.label && !f.label.startsWith('a '))
  // The same check in another folder ends a worry, but is no proof that this one is fixed.
  const isClosed = (f: Fail): boolean => isFixed(f) || (f.isCheck && call.wholes.some(w => w.split('@')[0] === f.runner.split('@')[0]))
  const isEdit = call.kind === 'edit' && !isProse(call.file)
  const fixed = t.fails.filter(isFixed)
  next.fails = t.fails.filter(f => !isClosed(f)).map(f => ({ ...f, worked: f.worked + 1, edits: f.edits + (isEdit ? 1 : 0), aimed: f.aimed + (isEdit && f.about.includes(stem(call.file)) ? 1 : 0), hasTestEdits: f.hasTestEdits || (isEdit && isTestFile(call.file)) }))
  if (call.kind === 'edit') {
    const file = hash(call.file)
    if (CODE.test(call.file)) Object.assign(next, { edits: t.edits + 1, made: t.made + 1, files: t.files.includes(file) ? t.files : [...t.files, file].slice(-30), passed: null })
    return next
  }
  if (call.isCheck) {
    Object.assign(next, { hasChecks: true, passed: { label: call.label, at: now } })
    const checks = fixed.filter(f => f.isCheck)
    if (checks.length > 0) {
      const tries = Math.max(...checks.map(f => f.count))
      // Relief is for something that was fixed. A check that was changed, or that is only run again, is odd.
      const isRerun = !call.isPolled && checks.every(f => f.worked === 0 && f.edits === 0 && !f.hasEdits && t.helpedAt < f.at)
      if (checks.some(f => f.hasTestEdits)) next.flash = flash('curious', `${passes(call.label)}, but test files changed too`, now, 45)
      else if (isRerun) next.flash = flash('curious', `${call.label} failed, then passed on a rerun`, now, 45)
      else {
        if (tries > t.climbed) Object.assign(next, { climbed: tries, climbedAs: call.label })
        next.flash = flash('relieved', `${passes(call.label)} after failing${tries > 1 ? ` ${times(tries)}` : ''}`, now, 45)
      }
    }
  }
  if (news) next.flash = news
  return next
}

/** The track after one more fact, with its mood worked out again. */
export function note(t: Track, s: Signal, now: number): Track {
  switch (s.type) {
    case 'step':
      return settle({ ...t, lastAt: now, isTurn: true, running: [...t.running, s.step].slice(-60) }, now)
    case 'call': {
      const began = t.running.find(r => r.id === s.id)?.at ?? now, rest = { ...t, running: t.running.filter(r => r.id !== s.id) }
      return settle(s.call ? noteCall(rest, s.call, began, now) : { ...rest, lastAt: now }, now)
    }
    case 'prompt': {
      // Only work can be corrected: the first message, or one after a plain answer, corrects nothing.
      const isWrong = t.calls > 0 && isCorrection(s.text)
      const corrections = [...t.corrections, isWrong].slice(-4)
      const n = corrections.filter(Boolean).length
      return settle({
        ...t, lastAt: now, corrections, recent: [], reads: 0, climbed: 0,
        // What the person asks for stays asked for while they say "yes, do it".
        riskAsked: /\b(?:force|reset|delete|remove|clean|wipe|rm|drop|discard|undo|revert|purge|erase|start over|forz\w*|borra\w*|elimina\w*|limpia\w*|descarta\w*|deshaz\w*|revierte)\b/i.test(s.text.slice(0, 20_000)) ? 3 : Math.max(0, t.riskAsked - 1),
        // The person has spoken, so what went before no longer counts against this try.
        fails: t.fails.map(f => ({ ...f, recent: 0, still: 0, rounds: 0 })),
        flash: !isWrong ? null : n >= 2 ? flash('sorry', `you corrected the work ${times(n)}`, now, 300, HELP.reset) : flash('sorry', 'you corrected the last step', now, 25),
      }, now)
    }
    case 'turn': {
      if (s.isStart) return settle({ ...t, isBusy: true, isTurn: true, lastAt: now, running: [], doing: '', climbed: 0, calls: 0, made: 0, reads: 0 }, now)
      const next: Track = { ...t, isBusy: false, isTurn: false, waitingFor: null, lastAt: now, running: [], climbed: 0, rest: s.reason === 'aborted' ? 'you stopped the turn' : 'done, your turn' }
      if (s.reason === 'error') next.flash = flash('confused', 'the turn ended on an API error', now, 45)
      else if (s.reason === 'answer' && t.climbed >= 2 && t.passed && t.fails.every(f => !f.isCheck)) next.flash = flash('proud', `${passes(t.climbedAs)} after ${t.climbed} failed tries`, now, 60)
      // Said once, then not again until as many new edits pile up.
      else if (s.reason === 'answer' && t.hasChecks && t.edits >= 10 && t.files.length >= 3) Object.assign(next, { edits: 0, files: [], flash: flash('anxious', `${t.edits} code edits, no check seen since`, now, 300, HELP.untested(t.edits)) })
      return settle(next, now)
    }
    case 'context':
      return settle({ ...t, full: s.full }, now)
    case 'compacted':
      return settle({ ...t, full: 0, lastAt: now, flash: flash('tired', 'the chat was just compacted', now, 90, HELP.compacted) }, now)
    case 'status':
      // A dialog the person opened is not something they are being asked.
      return settle({
        ...t, isBusy: s.status !== 'idle', waitingFor: s.status === 'waiting' && s.waitingFor !== 'dialog open' ? (s.waitingFor ?? 'input needed') : null, lastAt: t.waitingFor !== null || s.status !== 'idle' ? now : t.lastAt,
        // The time a step waited for an OK is not time it ran.
        running: t.waitingFor !== null && s.status !== 'waiting' ? t.running.map(r => ({ ...r, at: now })) : t.running,
      }, now)
    case 'cleared':
      return begin(now)
    case 'resumed':
      // Whatever ran or waited when it closed is gone.
      return settle({ ...t, isBusy: false, isTurn: false, waitingFor: null, lastAt: now, running: [], rest: '', flash: null }, now)
    case 'helper':
      // It may have fixed or checked anything, out of sight.
      return now - t.helpedAt < 20 * SECOND && t.edits === 0 && t.fails.every(f => f.at < t.helpedAt) ? t : settle({ ...t, lastAt: now, helpedAt: now, edits: 0, files: [] }, now)
    case 'tick':
      return settle(t, now)
  }
}

// ------------------------------------------------------------------------------ choosing a mood

/** `gist` is what the timeline keeps, where the reason of the moment would soon be old. */
type Pick = { mood: Mood; reason: string; gist?: string; help?: string | null }

/** The low mood the open failures support, or null. */
function trouble(t: Track, now: number): Pick | null {
  const open = t.fails.filter(f => now - f.at < STALE && f.recent > 0 && f.worked < SETTLED)
  const top = (score: (f: Fail) => number): Fail | undefined => [...open].sort((a, b) => score(b) - score(a))[0]
  const still = top(f => (f.isCheck ? Math.min(f.still, 3) : f.still)), round = top(f => f.rounds), often = top(f => f.recent)
  if (!still || !round || !often) return null
  const [a, b] = t.recent.slice(-2)
  const isPingPong = a !== b && t.recent.length >= 6 && t.recent.slice(-6).every((x, i) => x !== '' && x === (i % 2 === 0 ? a : b))
  // Running one check over and over, with nothing changed, can be a hunt for a flaky test.
  if (still.still >= 6 && !still.isCheck) return { mood: 'spiraling', reason: `${still.label}: same call, same error, ${times(still.still)}`, help: HELP.stuck(still.label, still.still) }
  if (isPingPong) return { mood: 'spiraling', reason: 'two failing calls, over and over', help: HELP.stuck('The same pair of calls', 3) }
  if (round.rounds >= 6) return { mood: 'spiraling', reason: `${round.label}: same error after ${round.rounds} edits`, help: HELP.stuck(round.label, round.recent) }
  if (round.rounds >= 4) return { mood: 'stressed', reason: `${round.label}: same error after ${round.rounds} edits`, help: HELP.stuck(round.label, round.recent) }
  const stuck = open.filter(f => f.still >= 2 || f.rounds >= 2)
  if (stuck.length >= 2 && stuck.reduce((n, f) => n + f.recent, 0) >= 5) return { mood: 'stressed', reason: `${stuck.length} different things keep failing`, help: HELP.stuck(often.label, often.recent) }
  if (still.still >= 4 && !still.isCheck) return { mood: 'anxious', reason: `${still.label}: same error ${times(still.still)}`, help: HELP.stuck(still.label, still.still) }
  if (round.rounds >= 3) return { mood: 'anxious', reason: `${round.label}: same error after ${round.rounds} edits`, help: HELP.stuck(round.label, round.recent) }
  if (still.still >= 3) return { mood: 'confused', reason: `${still.label}: same error ${times(still.still)}`, help: HELP.puzzled(still.label) }
  if (round.rounds >= 2) return { mood: 'confused', reason: `${round.label}: same error after ${round.rounds} edits`, help: HELP.puzzled(round.label) }
  return null
}

const ASKS: Record<string, string> = { 'permission prompt': 'needs your OK', 'sandbox request': 'needs your OK', 'worker request': 'a helper needs your OK', 'goal proposal': 'has a goal for you to check' }

function pick(t: Track, now: number): Pick {
  if (t.waitingFor !== null) return { mood: 'waiting', reason: ASKS[t.waitingFor] ?? 'asked you something' }
  if (!t.isBusy && now - t.lastAt >= ASLEEP_AFTER) return { mood: 'asleep', reason: 'quiet for 5 minutes' }
  const low = trouble(t, now)
  if (low && low.mood !== 'confused') return low
  if (t.flash && now < t.flash.until && t.flash.until - now <= 5 * MINUTE) return t.flash
  if (low) return low
  if (t.full >= (t.mood === 'tired' ? ROOM_AGAIN : NEARLY_FULL)) return { mood: 'tired', reason: `${Math.min(100, Math.round(t.full))}% of the way to compacting`, help: HELP.full }
  const isRed = t.fails.some(f => f.isCheck && now - f.at < STALE)
  if (t.passed && !isRed && now - t.passed.at < 5 * MINUTE && t.reads < 3) return { mood: 'confident', reason: passes(t.passed.label) }
  if (!t.isBusy) return { mood: 'calm', reason: t.rest || 'nothing running' }
  if (t.reads >= 3) return { mood: 'curious', reason: `looked at ${t.reads} things in a row` }
  if (!t.isTurn) return { mood: 'focused', reason: 'work goes on in the background' }
  const step = t.running[0], minutes = step ? Math.floor((now - step.at) / MINUTE) : 0
  return {
    mood: 'focused',
    reason: step ? `${step.label}${minutes > 0 ? `, ${minutes} min` : ''}` : t.calls > 0 ? `thinking, last step: ${t.doing}` : 'thinking, no step yet',
    gist: t.calls > 0 ? `${t.calls} step${t.calls === 1 ? '' : 's'}${t.made > 0 ? `, ${t.made} code edit${t.made === 1 ? '' : 's'}` : ''}` : 'thinking, no step yet',
  }
}

/** Moods with nothing at stake, which would flicker if each call could switch them. */
const EVEN: readonly Mood[] = ['calm', 'curious', 'focused', 'confident']

export function settle(t: Track, now: number): Track {
  const p = pick(t, now)
  const reason = p.reason, gist = p.gist ?? reason, help = p.help ?? null
  if (p.mood === t.mood) {
    if (reason === t.reason && help === t.help) return t
    return { ...t, reason, help, moments: t.moments.map((m, i) => (i === t.moments.length - 1 ? { ...m, reason: gist } : m)) }
  }
  // A clock that was set back must not hold a mood.
  const held = now < t.since ? Infinity : now - t.since
  const isLeavingLow = LOW.includes(t.mood) && EVEN.includes(p.mood)
  const isOver = t.mood === 'confident' && t.passed === null
  if (held < (isOver ? 0 : isLeavingLow ? 10 * SECOND : EVEN.includes(t.mood) && t.mood !== 'calm' && EVEN.includes(p.mood) && t.isBusy ? 8 * SECOND : 0)) return t
  // A blink, such as a permission given at once, is not worth a place on the timeline.
  const before = t.moments[t.moments.length - 2]
  if (held < 2 * SECOND && before?.mood === p.mood) return { ...t, mood: p.mood, reason, help, since: before.at, moments: [...t.moments.slice(0, -2), { ...before, reason: gist }] }
  return { ...t, mood: p.mood, reason, help, since: now, moments: [...t.moments, { at: now, mood: p.mood, reason: gist }].slice(-MOMENTS_MAX) }
}
