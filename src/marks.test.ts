import { describe, expect, it, vi } from 'vitest'
import { fixtures, testDerivedSource } from 'acorn-plugin-sdk/testing'
import { createHeldRead, HOLD_MS, keysOf, MARK_WINDOW_MS, sessionMark, taskMark } from './marks'
import { source, type HealthRow } from './source'

const NOW = 1_700_000_000_000
const DAY = 24 * 60 * 60 * 1000

async function rowsOf(...totals: Record<string, unknown>[]): Promise<HealthRow[]> {
  const records = fixtures('agents:session-totals', totals.map((record) => ({ lastCompletedAt: NOW, ...record })))
  const { rows } = await testDerivedSource(source, { totals: records })
  return rows.map(({ id, data }) => ({ id, data }))
}

describe('sessionMark', () => {
  it('names the health and the main reason, and links each reason that names a turn', async () => {
    const [row] = await rowsOf({
      taskId: 'task-1',
      longestFailureRun: 5,
      longestFailureRunTurn: 11,
      longestFailureRunSeq: 340,
      failedTurns: 1,
    })
    expect(sessionMark(row!)).toEqual({
      key: { session: row!.id },
      severity: 'danger',
      text: 'Struggling: 5 failed tool calls in a row',
      detail: {
        kind: 'markdown',
        value: [
          `- 5 failed tool calls in a row, in [turn 12](acorn://this/t/task-1?pane=agents&item=${row!.id}&at=340)`,
          '- 1 turn ended in an error',
        ].join('\n'),
      },
    })
  })

  it('names the turn without a link when the run has no start, and marks nothing for an OK session', async () => {
    const [watched, calm] = await rowsOf({ repeatedCalls: 1, repeatedCallsTurn: 2 }, {})
    expect(sessionMark(watched!)).toMatchObject({
      severity: 'warn',
      text: 'Watch: Repeated the same call 3 times',
      detail: { value: '- Repeated the same call 3 times, in turn 3' },
    })
    expect(sessionMark(calm!)).toBeNull()
  })
})

describe('taskMark', () => {
  it('marks a task while one of its sessions is struggling, and not for one that is only watched', async () => {
    const rows = await rowsOf(
      { taskId: 'task-1', title: 'Older', failedTurns: 2, lastCompletedAt: NOW - DAY },
      { taskId: 'task-1', title: 'Newer', failedTurns: 2 },
      { taskId: 'task-2', title: 'Watched', failedTurns: 1 },
    )
    expect(taskMark('task-1', rows)).toEqual({
      key: { task: 'task-1' },
      severity: 'danger',
      text: 'Agent struggling: Newer and 1 more',
    })
    expect(taskMark('task-2', rows)).toBeNull()
  })
})

describe('createHeldRead', () => {
  it('keeps the last 14 days, reads once until dropped or expired, and reads again after a failure', async () => {
    let now = NOW
    const held = createHeldRead(() => now)
    const rows = await rowsOf(
      { title: 'Recent', lastCompletedAt: NOW - MARK_WINDOW_MS },
      { title: 'Old', lastCompletedAt: NOW - MARK_WINDOW_MS - 1 },
    )
    const read = vi.fn(async () => rows)
    expect((await held.rows(read)).map((row) => row.data.title)).toEqual(['Recent'])
    await held.rows(read)
    expect(read).toHaveBeenCalledTimes(1)
    held.drop()
    await held.rows(read)
    now += HOLD_MS
    await held.rows(read)
    expect(read).toHaveBeenCalledTimes(3)

    held.drop()
    await expect(held.rows(async () => Promise.reject(new Error('Not approved')))).rejects.toThrow('Not approved')
    await held.rows(read)
    expect(read).toHaveBeenCalledTimes(4)
  })
})

it('reads only well-formed keys', () => {
  expect(keysOf({ keys: [{ session: 'a' }, { session: 7 }, null, { task: 'b' }] }, 'session')).toEqual(['a'])
  expect(keysOf(null, 'task')).toEqual([])
})
