import { expect, it } from 'vitest'
import { fixtures, testDerivedSource } from 'acorn-plugin-sdk/testing'
import { source } from './source'

// `fixtures` builds records from Agent session totals' real fields, so a renamed field fails here the
// way it would in the app.
it('judges each session and copies what the panels show', async () => {
  const totals = fixtures('agents:session-totals', [
    {
      sessionId: 'session-1',
      title: 'Fix the login redirect',
      taskId: 'task-1',
      taskTitle: 'Login',
      taskStatus: 'archived',
      projectName: 'Web',
      provider: 'claude-code',
      changeRequests: 1,
      turns: 14,
      activeMs: 1_830_000,
      lastCompletedAt: 1_700_000_000_000,
      costUsd: 4.25,
      longestFailureRun: 5,
      // Agents numbers turns from zero, so this is the 12th turn.
      longestFailureRunTurn: 11,
      longestFailureRunSeq: 340,
      failedTurns: 1,
    },
    { title: 'Write the changelog', taskStatus: 'active', costUsd: null, contextPeak: null },
  ])
  const result = await testDerivedSource(source, { totals })
  expect(result.dropped).toEqual([])
  expect(result.rows.map((row) => row.data)).toMatchObject([
    {
      title: 'Fix the login redirect',
      health: 'struggling',
      mainReason: 'failures',
      reasons: '5 failed tool calls in a row, in turn 12; 1 turn ended in an error',
      outcome: 'with-change-request',
      taskId: 'task-1',
      taskTitle: 'Login',
      projectName: 'Web',
      provider: 'claude-code',
      costUsd: 4.25,
      activeMinutes: 31,
      turns: 14,
      lastActive: 1_700_000_000_000,
      longestFailureRunSeq: 340,
    },
    { title: 'Write the changelog', health: 'ok', mainReason: null, reasons: '', outcome: 'in-progress', costUsd: null },
  ])
})

it("names each starter's columns after fields the source has", () => {
  const fields = new Set(source.description.fields.map((item) => item.pointer))
  const starters = source.description.starterPlans as { title: string; columns: { bind: Record<string, { field: string }> }[] }[]
  expect(starters.map((starter) => starter.title)).toEqual([
    'Sessions that need a look this week',
    'What goes wrong, last 30 days',
    'Health by project this month',
    'How sessions end this month',
    'Cost by outcome this month',
  ])
  for (const starter of starters)
    for (const column of starter.columns) expect(fields, starter.title).toContain(column.bind['session-health']!.field)
})
