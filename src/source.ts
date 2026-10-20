import { defineDerivedSource, field, type FieldValues } from 'acorn-plugin-sdk/data'
import type { DataSourceScope, NodePluginContext, Principal } from 'acorn-plugin-types'
import { judge, outcomeOf, reasonLine, type Totals } from './health'

export const SOURCE_ID = 'session-health'

const nullableNumber = (value: unknown): number | null => (typeof value === 'number' ? value : null)
// Agents numbers turns from zero. People count them from one.
const turnNumber = (ordinal: unknown): number | null => (typeof ordinal === 'number' ? ordinal + 1 : null)
const nullableText = (value: unknown): string | null => (typeof value === 'string' ? value : null)

export const source = defineDerivedSource({
  id: SOURCE_ID,
  name: 'Agent session health',
  singular: 'Session',
  plural: 'Sessions',
  handler: '/v1/p/acorn-analytics/source',
  icon: 'activity',
  inputs: {
    totals: { source: 'agents:session-totals', label: 'Agent session totals' },
  },
  fields: {
    title: field.text({ label: 'Session', role: 'title' }),
    health: field.choice({
      label: 'Health',
      role: 'status',
      choices: [
        { id: 'ok', label: 'OK', tone: 'ok', rank: 0 },
        { id: 'watch', label: 'Watch', tone: 'warn', rank: 1 },
        { id: 'struggling', label: 'Struggling', tone: 'bad', rank: 2 },
      ],
    }),
    mainReason: field.choice({
      label: 'Main reason',
      nullable: true,
      choices: [
        { id: 'failures', label: 'Failure runs' },
        { id: 'repeats', label: 'Repeats' },
        { id: 'errors', label: 'Failed turns' },
        { id: 'rewrites', label: 'Rewrites' },
        { id: 'context', label: 'Context' },
      ],
    }),
    reasons: field.text({ label: 'Reasons' }),
    outcome: field.choice({
      label: 'Outcome',
      nullable: true,
      choices: [
        { id: 'in-progress', label: 'In progress', tone: 'accent' },
        { id: 'with-change-request', label: 'Change request', tone: 'ok' },
        { id: 'without-change-request', label: 'No change request', tone: 'muted' },
        { id: 'cancelled', label: 'Cancelled', tone: 'muted' },
      ],
    }),
    taskId: field.text({ label: 'Task' }),
    taskTitle: field.text({ label: 'Task title', nullable: true }),
    projectName: field.text({ label: 'Project', nullable: true }),
    provider: field.text({ label: 'Provider' }),
    costUsd: field.number({ label: 'Cost', unit: 'USD', nullable: true }),
    activeMinutes: field.number({ label: 'Active minutes' }),
    turns: field.number({ label: 'Turns' }),
    lastActive: field.datetime({ label: 'Last active', role: 'updated' }),
    // The facts the judgment read, copied from the input, so the marks can judge a row again and link
    // each reason to the event where it started.
    longestFailureRun: field.number({ label: 'Most failures in a row' }),
    longestFailureRunTurn: field.number({ label: 'Failure run turn', nullable: true }),
    longestFailureRunSeq: field.number({ label: 'Failure run start', nullable: true }),
    repeatedCalls: field.number({ label: 'Most repeated calls in a turn' }),
    repeatedCallsTurn: field.number({ label: 'Repeat run turn', nullable: true }),
    repeatedCallsSeq: field.number({ label: 'Repeat run start', nullable: true }),
    failedTurns: field.number({ label: 'Failed turns' }),
    maxFilesRewritten: field.number({ label: 'Most files rewritten in a turn' }),
    contextPeak: field.number({ label: 'Peak context use', unit: 'percent', nullable: true }),
  },
  consistency:
    "Judged each time it's read, from the newest 5,000 sessions in the panel's scope. The plugin's README lists the thresholds.",
  starterPlans: starters(),
  async query({ inputs }) {
    const { records } = await inputs.totals.all()
    return records.map((record) => {
      const data = record.data
      const totals: Totals = {
        longestFailureRun: Number(data.longestFailureRun),
        longestFailureRunTurn: turnNumber(data.longestFailureRunTurn),
        longestFailureRunSeq: nullableNumber(data.longestFailureRunSeq),
        repeatedCalls: Number(data.repeatedCalls),
        repeatedCallsTurn: turnNumber(data.repeatedCallsTurn),
        repeatedCallsSeq: nullableNumber(data.repeatedCallsSeq),
        failedTurns: Number(data.failedTurns),
        maxFilesRewritten: Number(data.maxFilesRewritten),
        contextPeak: nullableNumber(data.contextPeak),
      }
      const judged = judge(totals)
      return {
        id: record.ref.recordId,
        // Pressing the row opens the session's task.
        opens: record.ref,
        data: {
          title: String(data.title),
          health: judged.health,
          mainReason: judged.mainReason,
          reasons: judged.reasons.map(reasonLine).join('; '),
          outcome: outcomeOf(nullableText(data.taskStatus), Number(data.changeRequests)),
          taskId: String(data.taskId),
          taskTitle: nullableText(data.taskTitle),
          projectName: nullableText(data.projectName),
          provider: String(data.provider),
          costUsd: nullableNumber(data.costUsd),
          activeMinutes: Math.round(Number(data.activeMs) / 60_000),
          turns: Number(data.turns),
          lastActive: Number(data.lastCompletedAt),
          ...totals,
        },
      }
    })
  },
})

// ── Reading it back ───────────────────────────────────────────────────────────────────────────────

export type HealthRow = { id: string; data: FieldValues<typeof source.definition.fields> }

/** Every row of this source in a scope, read through the host, as a panel would read it. The host
 *  reads the input with the scope's workspace, or the whole Node with none. */
export async function readHealth(
  dataSources: NodePluginContext['dataSources'],
  invocation: { principal: Principal; signal: AbortSignal },
  scope: Pick<DataSourceScope, 'workspaceId'> = {},
): Promise<HealthRow[]> {
  const query = {
    source: { pluginId: 'acorn-analytics', sourceId: SOURCE_ID },
    scope: { ...scope, parameters: {}, inputs: { totals: { parameters: {} } } },
    sort: [],
  }
  // A page past the first must repeat the first page's request, evaluation time included.
  const evaluationTime = Date.now()
  const rows: HealthRow[] = []
  let cursor: string | undefined
  do {
    const page = await dataSources.invoke(
      { operation: 'query', query, mode: 'execution', evaluationTime, pageSize: 100, ...(cursor ? { cursor } : {}) },
      invocation,
    )
    for (const record of page.records) rows.push({ id: record.ref.recordId, data: record.data as HealthRow['data'] })
    cursor = page.completeness.kind === 'more' ? page.completeness.cursor : undefined
  } while (cursor)
  return rows
}

// ── Starter panels ────────────────────────────────────────────────────────────────────────────────

type Column = { id: string; label: string; type: 'text' | 'enum' | 'number' | 'datetime'; unit?: string }

function starters(): unknown[] {
  const plan = (title: string, columns: Column[], rest: Record<string, unknown>) => ({
    version: 2,
    title,
    time: { zone: 'UTC', mode: 'viewer', weekStart: 'monday' },
    sources: [
      {
        id: SOURCE_ID,
        label: 'Agent session health',
        role: 'primary',
        reference: {
          kind: 'inline',
          bindings: {},
          content: {
            name: 'Agent session health',
            parameters: { type: 'object', properties: {}, additionalProperties: false },
            sourceParameters: {},
            query: { source: { pluginId: 'acorn-analytics', sourceId: SOURCE_ID }, scope: { parameters: {} }, sort: [] },
          },
        },
      },
    ],
    columns: columns.map(({ id, label, type, unit }) => ({
      id,
      label,
      type,
      bind: { [SOURCE_ID]: { field: `/${id}` } },
      ...(unit ? { unit } : {}),
    })),
    ...rest,
  })
  const where = (pointer: string, operator: string, right?: Record<string, unknown>) => ({
    op: 'filter',
    where: { kind: 'comparison', left: { address: { from: 'item', pointer } }, operator, ...(right ? { right } : {}) },
  })
  const lastDays = (days: number) => where('/lastActive', 'gt', { address: { from: 'context', name: 'now', offset: `-P${days}D` } })
  const thisMonth = where('/lastActive', 'gt', { address: { from: 'context', name: 'calendar', boundary: 'startOfMonth' } })
  const countBy = (...columns: string[]) => ({
    op: 'summarize',
    by: columns.map((column) => ({ column })),
    measures: [{ id: 'sessions', label: 'Sessions', kind: 'count' }],
  })
  const lastActive: Column = { id: 'lastActive', label: 'Last active', type: 'datetime' }
  const health: Column = { id: 'health', label: 'Health', type: 'enum' }
  const outcome: Column = { id: 'outcome', label: 'Outcome', type: 'enum' }

  return [
    plan(
      'Sessions that need a look this week',
      [{ id: 'title', label: 'Session', type: 'text' }, health, { id: 'reasons', label: 'Reasons', type: 'text' }, lastActive],
      {
        stages: [lastDays(7), where('/health', 'ne', { address: { from: 'literal', value: 'ok' } })],
        sort: [
          { column: 'health', direction: 'desc' },
          { column: 'lastActive', direction: 'desc' },
        ],
        view: { kind: 'list' },
      },
    ),
    plan('What goes wrong, last 30 days', [{ id: 'mainReason', label: 'Main reason', type: 'enum' }, lastActive], {
      stages: [lastDays(30), where('/mainReason', 'present'), countBy('mainReason')],
      sort: [{ column: 'sessions', direction: 'desc' }],
      view: { kind: 'chart', shape: 'bar', x: 'mainReason', aggregate: 'sum', field: 'sessions' },
    }),
    plan('Health by project this month', [{ id: 'projectName', label: 'Project', type: 'text' }, health, lastActive], {
      stages: [thisMonth, countBy('projectName', 'health')],
      view: { kind: 'chart', shape: 'bar', x: 'projectName', series: 'health', stacked: true, aggregate: 'sum', field: 'sessions' },
    }),
    plan('How sessions end this month', [outcome, lastActive], {
      stages: [thisMonth, countBy('outcome')],
      view: { kind: 'chart', shape: 'bar', x: 'outcome', aggregate: 'sum', field: 'sessions' },
    }),
    plan('Cost by outcome this month', [outcome, { id: 'costUsd', label: 'Cost', type: 'number', unit: 'USD' }, lastActive], {
      stages: [
        thisMonth,
        { op: 'summarize', by: [{ column: 'outcome' }], measures: [{ id: 'cost', label: 'Cost', kind: 'sum', column: 'costUsd' }] },
      ],
      view: { kind: 'chart', shape: 'bar', x: 'outcome', aggregate: 'sum', field: 'cost' },
    }),
  ]
}
