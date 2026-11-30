// GET /api/health — checks each backend dependency and reports what works.
// No user data is returned; it only says whether each service answered.
import { getStore } from '@netlify/blobs'
import type { Config } from '@netlify/functions'
import { getDatabase } from '@netlify/database'

const reason = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).slice(0, 300)

async function check(fn: () => Promise<string>): Promise<string> {
  try {
    return await fn()
  } catch (e) {
    return `error: ${reason(e)}`
  }
}

export default async (req: Request) => {
  const result = {
    database: await check(async () => {
      const { sql, driver } = getDatabase()
      const rows = (await sql`SELECT count(*)::int AS trips FROM trips`) as { trips: number }[]
      return `ok (${driver} driver, ${rows[0]?.trips ?? 0} trips)`
    }),
    blobs: await check(async () => {
      await getStore({ name: 'trip-photos', consistency: 'strong' }).get('__health__')
      return 'ok'
    }),
    identity: await check(async () => {
      const res = await fetch(new URL('/.netlify/identity/settings', req.url))
      return res.ok ? 'ok' : `error: settings answered ${res.status}`
    }),
    backgroundPlanner: await check(async () => {
      const res = await fetch(new URL('/api/internal/plan-trip', req.url), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tripId: 'health-check' }),
        redirect: 'manual',
      })
      return res.status === 202 ? 'ok (202)' : `error: answered ${res.status}`
    }),
  }
  const ok = Object.values(result).every((v) => v.startsWith('ok'))
  return Response.json({ ok, ...result }, { status: ok ? 200 : 503, headers: { 'Cache-Control': 'no-store' } })
}

export const config: Config = { path: '/api/health', method: 'GET' }
