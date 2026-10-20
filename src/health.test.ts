import { describe, expect, it } from 'vitest'
import { judge, outcomeOf, reasonLine, type Totals } from './health'

const calm: Totals = {
  longestFailureRun: 0,
  longestFailureRunTurn: null,
  longestFailureRunSeq: null,
  repeatedCalls: 0,
  repeatedCallsTurn: null,
  repeatedCallsSeq: null,
  failedTurns: 0,
  maxFilesRewritten: 0,
  contextPeak: null,
}
const healthOf = (facts: Partial<Totals>) => judge({ ...calm, ...facts }).health

describe('judge', () => {
  it('says OK with no reasons for a calm session', () => {
    expect(judge(calm)).toEqual({ health: 'ok', mainReason: null, reasons: [] })
  })

  it('watches 3 failed calls in a row and calls 5 struggling, naming the turn', () => {
    expect(healthOf({ longestFailureRun: 2 })).toBe('ok')
    expect(healthOf({ longestFailureRun: 3 })).toBe('watch')
    expect(healthOf({ longestFailureRun: 4 })).toBe('watch')
    const judged = judge({ ...calm, longestFailureRun: 5, longestFailureRunTurn: 12, longestFailureRunSeq: 340 })
    expect(judged).toMatchObject({ health: 'struggling', mainReason: 'failures' })
    expect(judged.reasons[0]).toMatchObject({ text: '5 failed tool calls in a row', turn: 12, seq: 340 })
    expect(reasonLine(judged.reasons[0]!)).toBe('5 failed tool calls in a row, in turn 12')
  })

  it('watches one repeat, three identical calls, and calls three repeats struggling', () => {
    expect(healthOf({ repeatedCalls: 0 })).toBe('ok')
    expect(healthOf({ repeatedCalls: 1 })).toBe('watch')
    expect(healthOf({ repeatedCalls: 2 })).toBe('watch')
    const judged = judge({ ...calm, repeatedCalls: 2, repeatedCallsTurn: 7, repeatedCallsSeq: 90 })
    expect(reasonLine(judged.reasons[0]!)).toBe('Repeated the same call 4 times, in turn 7')
    expect(healthOf({ repeatedCalls: 3 })).toBe('struggling')
  })

  it('watches one failed turn and calls two struggling', () => {
    expect(judge({ ...calm, failedTurns: 1 }).reasons[0]?.text).toBe('1 turn ended in an error')
    expect(healthOf({ failedTurns: 1 })).toBe('watch')
    expect(judge({ ...calm, failedTurns: 2 })).toMatchObject({
      health: 'struggling',
      reasons: [{ text: '2 turns ended in an error', turn: null, seq: null }],
    })
  })

  it('watches two files rewritten in one turn, and never calls it struggling', () => {
    expect(healthOf({ maxFilesRewritten: 1 })).toBe('ok')
    expect(healthOf({ maxFilesRewritten: 2 })).toBe('watch')
    expect(judge({ ...calm, maxFilesRewritten: 30 })).toMatchObject({
      health: 'watch',
      reasons: [{ text: 'Rewrote 30 files three or more times in one turn' }],
    })
  })

  it('watches context at 90%, and never calls it struggling', () => {
    expect(healthOf({ contextPeak: 89.9 })).toBe('ok')
    expect(healthOf({ contextPeak: 90 })).toBe('watch')
    expect(judge({ ...calm, contextPeak: 99.6 })).toMatchObject({
      health: 'watch',
      reasons: [{ text: 'Context reached 100%' }],
    })
  })

  it('takes the worst level, and the first reason at that level in table order as the main one', () => {
    const judged = judge({ ...calm, longestFailureRun: 3, repeatedCalls: 1, failedTurns: 2, contextPeak: 95 })
    expect(judged.health).toBe('struggling')
    expect(judged.mainReason).toBe('errors')
    expect(judged.reasons.map((reason) => reason.id)).toEqual(['failures', 'repeats', 'errors', 'context'])
    expect(judge({ ...calm, maxFilesRewritten: 2, contextPeak: 95 }).mainReason).toBe('rewrites')
  })
})

describe('outcomeOf', () => {
  it.each([
    ['active', 0, 'in-progress'],
    ['active', 2, 'in-progress'],
    ['archived', 1, 'with-change-request'],
    ['archived', 0, 'without-change-request'],
    ['cancelled', 1, 'cancelled'],
    [null, 1, null],
  ] as const)('reads a task that is %s with %i change requests as %s', (status, changeRequests, outcome) => {
    expect(outcomeOf(status, changeRequests)).toBe(outcome)
  })
})
