import { judge, reasonLine, type Health, type Reason } from './health'
import type { HealthRow } from './source'

// Marks for agents:session and core:task. A marks request names sessions or tasks and no workspace,
// so both answer from one read of the whole Node, held in memory.

const DAY_MS = 24 * 60 * 60 * 1000
/** A session older than this gets no mark. */
export const MARK_WINDOW_MS = 14 * DAY_MS
/** A held read expires after this, so a missed turn-facts event costs at most this much staleness. */
export const HOLD_MS = 5 * 60 * 1000

const LABELS: Record<Health, string> = { ok: 'OK', watch: 'Watch', struggling: 'Struggling' }
const SEVERITY = { watch: 'warn', struggling: 'danger' } as const

export type Mark = {
  key: Record<string, string>
  severity: 'warn' | 'danger'
  text: string
  detail?: { kind: 'markdown'; value: string }
}

/** "5 failed tool calls in a row, in turn 12", with the turn linked to the event where the run
 *  started. `this` is the Node that answered, which the host fills in. */
function detailLine(row: HealthRow, reason: Reason): string {
  if (reason.turn === null || reason.seq === null) return `- ${reasonLine(reason)}`
  const link = `acorn://this/t/${encodeURIComponent(row.data.taskId)}?pane=agents&item=${encodeURIComponent(row.id)}&at=${reason.seq}`
  return `- ${reason.text}, in [turn ${reason.turn}](${link})`
}

export function sessionMark(row: HealthRow): Mark | null {
  const { health, reasons } = judge(row.data)
  if (health === 'ok') return null
  const main = reasons.find((reason) => reason.level === health)!
  return {
    key: { session: row.id },
    severity: SEVERITY[health],
    text: `${LABELS[health]}: ${main.text}`,
    detail: { kind: 'markdown', value: reasons.map((reason) => detailLine(row, reason)).join('\n') },
  }
}

/** A task is marked while one of its sessions is struggling. Watch doesn't mark a task. */
export function taskMark(taskId: string, rows: HealthRow[]): Mark | null {
  const struggling = rows
    .filter((row) => row.data.taskId === taskId && row.data.health === 'struggling')
    .sort((a, b) => b.data.lastActive - a.data.lastActive)
  if (!struggling.length) return null
  const others = struggling.length - 1
  return {
    key: { task: taskId },
    severity: 'danger',
    text: `Agent struggling: ${struggling[0]!.data.title}${others ? ` and ${others} more` : ''}`,
  }
}

/** The held read of recent sessions. `read` reads every session on the Node, and runs only when
 *  nothing is held. `drop` forgets the read, so the next request reads again. */
export function createHeldRead(now = Date.now) {
  let held: { at: number; rows: Promise<HealthRow[]> } | undefined
  return {
    rows(read: () => Promise<HealthRow[]>): Promise<HealthRow[]> {
      if (!held || now() - held.at >= HOLD_MS) {
        const at = now()
        const rows = read().then((all) => all.filter((row) => row.data.lastActive >= at - MARK_WINDOW_MS))
        // A failed read isn't held, so the next request tries again.
        rows.catch(() => {
          if (held?.rows === rows) held = undefined
        })
        held = { at, rows }
      }
      return held.rows
    },
    drop() {
      held = undefined
    },
  }
}

/** The body both marks routes take: `{ keys: [{ <field>: string }] }`. Anything else is no keys. */
export function keysOf(body: unknown, field: string): string[] {
  const keys = (body as { keys?: unknown } | null)?.keys
  if (!Array.isArray(keys)) return []
  return keys.flatMap((key) => (typeof key?.[field] === 'string' ? [key[field] as string] : []))
}
