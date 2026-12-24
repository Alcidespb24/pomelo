export type Look = 'sprout' | 'fox' | 'robot'
export type Mood =
  | 'calm' | 'curious' | 'focused' | 'confident' | 'proud' | 'relieved' | 'waiting'
  | 'asleep' | 'tired' | 'confused' | 'anxious' | 'stressed' | 'spiraling' | 'sorry'

/** One stretch of the session's timeline: when a mood began, and the facts behind it. */
export type Moment = { at: number; mood: Mood; reason: string }

/** What a running step is, by the kind of tool. */
export type Act = 'read' | 'edit' | 'run' | 'wait' | 'help'
export type Step = { id: string; act: Act; label: string; at: number }

/** A command that failed and has not worked since. */
export type Fail = {
  key: string
  runner: string
  label: string
  isCheck: boolean
  error: string
  input: string
  /** Failures in a row, and of those how many since the person last wrote. */
  count: number
  recent: number
  /** Failures in a row with the same input, the same error and no edit between them. */
  still: number
  /** A file its error is about was edited and the very same error came back, this many times. */
  rounds: number
  /** The files its output names, hashed. */
  about: string[]
  /** Edits since it last failed, and of those the ones to a file it names; whether there were any, and any to test files, since it first did. */
  edits: number
  aimed: number
  hasEdits: boolean
  hasTestEdits: boolean
  /** Calls that worked since it last failed. */
  worked: number
  at: number
}

/** A mood that passes by itself. */
export type Flash = { mood: Mood; reason: string; until: number; help: string | null }

/** Everything the mood is worked out from. Facts about the session only, never the model's words. */
export type Track = {
  mood: Mood
  reason: string
  since: number
  /** A message the person could send now, for a low mood. */
  help: string | null
  moments: Moment[]
  isBusy: boolean
  waitingFor: string | null
  lastAt: number
  /** The steps going on right now, oldest first. */
  running: Step[]
  fails: Fail[]
  /** The last calls: what failed as `input|error`, '' for one that worked. */
  recent: string[]
  /** Reads in a row, what the last call was, and how the last turn ended. */
  reads: number
  doing: string
  rest: string
  /** Code edits and files since the last check ran, and whether this session has checks at all. */
  edits: number
  files: string[]
  hasChecks: boolean
  passed: { label: string; at: number } | null
  /** Most failures a check had before it passed in this turn, and which check. */
  climbed: number
  climbedAs: string
  calls: number
  /** Code edits in this turn; whether a turn runs at all; when a helper last did something. */
  made: number
  isTurn: boolean
  helpedAt: number
  /** Which of the last prompts corrected the work, newest last. */
  corrections: boolean[]
  /** For how many more prompts a drastic step counts as asked for. */
  riskAsked: number
  /** How full the context is, as a percentage of where it gets compacted. */
  full: number
  flash: Flash | null
}

/** What the person chose. Kept across sessions. */
export type Choice = { name: string; look: Look; isCorner: boolean }

/** What the window beside the message box last said about itself. */
export type Stage = { isStill: boolean }

/** Whether the panel's list of what the moods mean is open. */
export type Guide = { isOpen: boolean }

declare module 'claude-code' {
  interface PluginState {
    pal: { track: Shaped<Track>; choice: Shaped<Choice>; stage: Shaped<Stage>; guide: Shaped<Guide> }
  }
}
