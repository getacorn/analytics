// The judgment: one session's totals in, a health and its reasons out. Pure, so the source and the
// marks judge a session the same way. The README lists every threshold.

export const FAILURE_RUN = { watch: 3, struggling: 5 }
/** Agents counts repeats from the third identical call in a row, so 1 means three calls. */
export const REPEATED_CALLS = { watch: 1, struggling: 3 }
export const FAILED_TURNS = { watch: 1, struggling: 2 }
export const FILES_REWRITTEN = { watch: 2 }
/** Percent of the context window. */
export const CONTEXT_PEAK = { watch: 90 }

export type Health = 'ok' | 'watch' | 'struggling'
export type ReasonId = 'failures' | 'repeats' | 'errors' | 'rewrites' | 'context'
export type Reason = {
  id: ReasonId
  level: Exclude<Health, 'ok'>
  /** What went wrong, such as "5 failed tool calls in a row". */
  text: string
  /** The turn's number in its session, for a reason that happened in one turn. */
  turn: number | null
  /** The event where the trouble started, for a link to it. */
  seq: number | null
}
export type Judgment = { health: Health; mainReason: ReasonId | null; reasons: Reason[] }

/** The facts a judgment reads, named as Agent session totals names them. */
export type Totals = {
  longestFailureRun: number
  longestFailureRunTurn: number | null
  longestFailureRunSeq: number | null
  repeatedCalls: number
  repeatedCallsTurn: number | null
  repeatedCallsSeq: number | null
  failedTurns: number
  maxFilesRewritten: number
  contextPeak: number | null
}

const levelOf = (value: number, at: { watch: number; struggling?: number }): Reason['level'] | null =>
  at.struggling !== undefined && value >= at.struggling ? 'struggling' : value >= at.watch ? 'watch' : null

/** Reasons in the README's table order, which is also the order the main reason is picked in. */
export function judge(totals: Totals): Judgment {
  const candidates: (Omit<Reason, 'level'> & { level: Reason['level'] | null })[] = [
    {
      id: 'failures',
      level: levelOf(totals.longestFailureRun, FAILURE_RUN),
      text: `${totals.longestFailureRun} failed tool calls in a row`,
      turn: totals.longestFailureRunTurn,
      seq: totals.longestFailureRunSeq,
    },
    {
      id: 'repeats',
      level: levelOf(totals.repeatedCalls, REPEATED_CALLS),
      text: `Repeated the same call ${totals.repeatedCalls + 2} times`,
      turn: totals.repeatedCallsTurn,
      seq: totals.repeatedCallsSeq,
    },
    {
      id: 'errors',
      level: levelOf(totals.failedTurns, FAILED_TURNS),
      text: `${totals.failedTurns} ${totals.failedTurns === 1 ? 'turn' : 'turns'} ended in an error`,
      turn: null,
      seq: null,
    },
    {
      id: 'rewrites',
      level: levelOf(totals.maxFilesRewritten, FILES_REWRITTEN),
      text: `Rewrote ${totals.maxFilesRewritten} files three or more times in one turn`,
      turn: null,
      seq: null,
    },
    {
      id: 'context',
      level: totals.contextPeak === null ? null : levelOf(totals.contextPeak, CONTEXT_PEAK),
      text: `Context reached ${Math.round(totals.contextPeak ?? 0)}%`,
      turn: null,
      seq: null,
    },
  ]
  const reasons = candidates.filter((reason): reason is Reason => reason.level !== null)
  const main = reasons.find((reason) => reason.level === 'struggling') ?? reasons[0]
  return { health: main?.level ?? 'ok', mainReason: main?.id ?? null, reasons }
}

/** "5 failed tool calls in a row, in turn 12". */
export const reasonLine = (reason: Reason): string =>
  reason.turn === null ? reason.text : `${reason.text}, in turn ${reason.turn}`

export type Outcome = 'in-progress' | 'with-change-request' | 'without-change-request' | 'cancelled'

/** How the session's task ended. Null when the task is gone. "With a change request" means this
 *  session attached one, not that it merged. */
export function outcomeOf(taskStatus: string | null, changeRequests: number): Outcome | null {
  if (taskStatus === 'active') return 'in-progress'
  if (taskStatus === 'cancelled') return 'cancelled'
  if (taskStatus === 'archived') return changeRequests > 0 ? 'with-change-request' : 'without-change-request'
  return null
}
