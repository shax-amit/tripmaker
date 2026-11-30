// Background function: plans one queued trip (up to 15 minutes, caller gets 202 at once).
// Today it runs the deterministic planner; the LLM agents will run here later (ADR-006).
import type { Config } from '@netlify/functions'
import { runPlan } from '../../server/handlers'
import { createTripRepo } from '../../server/netlify-deps'

export default async (req: Request) => {
  let tripId: unknown
  try {
    tripId = ((await req.json()) as { tripId?: unknown }).tripId
  } catch {
    return
  }
  if (typeof tripId !== 'string') return
  const result = await runPlan(tripId, { repo: createTripRepo() })
  console.log(`plan-trip ${tripId}: ${result}`)
}

export const config: Config = {
  path: '/api/internal/plan-trip',
  method: 'POST',
  background: true,
}
