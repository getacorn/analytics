import { judge } from './health'
import type { HealthRow } from './source'

// The Agent analytics rail list: this workspace's sessions that need a look, worst first.

const WEEK_MS = 7 * 24 * 60 * 60 * 1000
const MAX_ROWS = 50

export type RailItem = {
  id: string
  title: string
  fields: string[]
  icon: string
  severity: 'warn' | 'danger'
  taskId: string
}

export function needsALook(rows: HealthRow[], now = Date.now()): RailItem[] {
  return rows
    .filter((row) => row.data.health !== 'ok' && row.data.lastActive >= now - WEEK_MS)
    .sort(
      (a, b) =>
        Number(b.data.health === 'struggling') - Number(a.data.health === 'struggling') ||
        b.data.lastActive - a.data.lastActive,
    )
    .slice(0, MAX_ROWS)
    .map((row) => {
      const { health, reasons } = judge(row.data)
      const main = reasons.find((reason) => reason.level === health)!
      return {
        id: row.id,
        title: row.data.title,
        fields: [row.data.taskTitle ?? '', main.text],
        icon: 'activity',
        severity: health === 'struggling' ? 'danger' : 'warn',
        // The source's `openTask` goes to this task.
        taskId: row.data.taskId,
      }
    })
}
