import type { NodePlugin, Principal } from 'acorn-plugin-types'
import { createHeldRead, keysOf, sessionMark, taskMark } from './marks'
import { needsALook } from './rail'
import { readHealth, source } from './source'

// scripts/manifest.mjs reads the source from the build to write the manifest entry.
export { source }

/** The host reads marks again at most this often after turns finish. */
const REFRESH_MS = 5000
const READ_TIMEOUT_MS = 60_000

// A task-confined agent credential reads nothing here, as the source itself refuses it.
const trusted = (principal: Principal) =>
  principal.kind === 'device' || (principal.kind === 'internal' && principal.scope === 'service')

let refresh: ReturnType<typeof setTimeout> | undefined

export default {
  // Must equal the manifest id.
  name: 'acorn-analytics',
  init(ctx) {
    const held = createHeldRead()

    // A finished turn changes its session's facts, so the held read is stale.
    ctx.events.on('plugin:agents:turn-facts', () => {
      held.drop()
      refresh ??= setTimeout(() => {
        refresh = undefined
        ctx.events.status()
      }, REFRESH_MS)
    })

    // The mount is stripped, so `/v1/p/acorn-analytics/source` arrives as `/source`.
    ctx.routes.fetch(async (request, context) => {
      const { pathname, searchParams } = new URL(request.url)
      if (pathname === '/source') return source.fetch(request, context)
      if (!trusted(context.principal)) return Response.json({ error: 'forbidden' }, { status: 403 })
      try {
        if (request.method === 'GET' && pathname === '/needs-a-look') {
          // The host sends the active workspace, and the Node checks it when the source reads.
          const workspaceId = searchParams.get('workspace')
          if (!workspaceId) return Response.json({ items: [] })
          const rows = await readHealth(ctx.dataSources, { principal: context.principal, signal: request.signal }, { workspaceId })
          return Response.json({ items: needsALook(rows) })
        }
        if (request.method === 'POST' && (pathname === '/session-marks' || pathname === '/task-marks')) {
          const body = await request.json().catch(() => null)
          // Not the request's signal: the read is held for every request after this one.
          const rows = await held.rows(() =>
            readHealth(ctx.dataSources, { principal: context.principal, signal: AbortSignal.timeout(READ_TIMEOUT_MS) }),
          )
          if (pathname === '/task-marks')
            return Response.json({ items: keysOf(body, 'task').flatMap((taskId) => taskMark(taskId, rows) ?? []) })
          const byId = new Map(rows.map((row) => [row.id, row]))
          const items = keysOf(body, 'session').flatMap((id) => {
            const row = byId.get(id)
            return (row && sessionMark(row)) ?? []
          })
          return Response.json({ items })
        }
      } catch (error) {
        return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 502 })
      }
      return new Response('not found', { status: 404 })
    })
  },
  dispose() {
    clearTimeout(refresh)
    refresh = undefined
  },
} satisfies NodePlugin
