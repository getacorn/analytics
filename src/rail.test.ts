import { expect, it } from 'vitest'
import { fixtures, testDerivedSource } from 'acorn-plugin-sdk/testing'
import { needsALook } from './rail'
import { source } from './source'

const NOW = 1_700_000_000_000
const DAY = 24 * 60 * 60 * 1000

it("lists this week's sessions that aren't OK, struggling first, then newest first", async () => {
  const totals = fixtures('agents:session-totals', [
    { title: 'Watched', taskId: 'task-1', taskTitle: 'Login', failedTurns: 1, lastCompletedAt: NOW - DAY },
    { title: 'Calm', lastCompletedAt: NOW },
    { title: 'Last week', failedTurns: 2, lastCompletedAt: NOW - 8 * DAY },
    { title: 'Struggling two days ago', taskId: 'task-2', failedTurns: 2, lastCompletedAt: NOW - 2 * DAY },
    { title: 'Struggling three days ago', taskId: 'task-3', taskTitle: null, longestFailureRun: 5, lastCompletedAt: NOW - 3 * DAY },
  ])
  const { rows } = await testDerivedSource(source, { totals })
  const items = needsALook(rows, NOW)
  expect(items.map((item) => item.title)).toEqual(['Struggling two days ago', 'Struggling three days ago', 'Watched'])
  expect(items[1]).toMatchObject({ fields: ['', '5 failed tool calls in a row'], severity: 'danger', taskId: 'task-3' })
  expect(items[2]).toMatchObject({ fields: ['Login', '1 turn ended in an error'], severity: 'warn', taskId: 'task-1' })
})
