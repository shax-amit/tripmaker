// HTTP handlers for the TripMaker API. Pure functions of (Request, Deps) so they run the same
// in Netlify Functions and in unit tests. Only these handlers touch the database and Blobs.

import { planTrip } from '../src/lib/planner'
import { parsePreferences, tripTitle } from './preferences'
import type { Deps, TripDto, TripRecord, TripSummaryDto } from './types'

export const MAX_PHOTO_BYTES = 4 * 1024 * 1024 // Netlify buffers ~4.5 MB of binary per request
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

const error = (status: number, message: string, details?: Record<string, string>) =>
  json(details ? { error: message, details } : { error: message }, status)

export function toDto(t: TripRecord): TripDto {
  return {
    id: t.id,
    title: t.title,
    status: t.status,
    preferences: t.preferences,
    plan: t.plan,
    error: t.error,
    hasPhoto: t.photoKey !== null,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  }
}

export function toSummary(t: TripRecord): TripSummaryDto {
  return {
    id: t.id,
    title: t.title,
    status: t.status,
    hasPhoto: t.photoKey !== null,
    createdAt: t.createdAt,
    totalUsd: t.plan?.budget.totalSpentUsd ?? null,
    budgetStatus: t.plan?.budget.status ?? null,
  }
}

async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json()
  } catch {
    return undefined
  }
}

/** /api/trips and /api/trips/:id */
export async function handleTrips(req: Request, id: string | undefined, deps: Deps): Promise<Response> {
  const user = await deps.getUser()
  if (!user) return error(401, 'Sign in to save and view trips.')

  if (id === undefined) {
    if (req.method === 'GET') {
      const trips = await deps.repo.list(user.id)
      return json({ trips: trips.map(toSummary) })
    }
    if (req.method === 'POST') {
      const parsed = parsePreferences(await readJson(req))
      if (!parsed.ok) return error(400, 'Some trip details need fixing.', parsed.errors)
      const trip = await deps.repo.create({ userId: user.id, title: tripTitle(parsed.value), preferences: parsed.value })
      try {
        await deps.enqueuePlan(trip.id)
      } catch (e) {
        await deps.repo.fail(trip.id, 'Planning could not be started. Please try again.')
        console.error('enqueuePlan failed', e)
        return error(503, 'Planning could not be started. Please try again.')
      }
      return json(toDto(trip), 202)
    }
    return error(405, 'Method not allowed.')
  }

  if (!UUID.test(id)) return error(404, 'Trip not found.')

  if (req.method === 'GET') {
    const trip = await deps.repo.get(id, user.id)
    return trip ? json(toDto(trip)) : error(404, 'Trip not found.')
  }
  if (req.method === 'DELETE') {
    const deleted = await deps.repo.delete(id, user.id)
    if (!deleted) return error(404, 'Trip not found.')
    if (deleted.photoKey) await deps.photos.delete(deleted.photoKey)
    return new Response(null, { status: 204 })
  }
  return error(405, 'Method not allowed.')
}

/** /api/trips/:id/photo — trip cover photo stored in Netlify Blobs. */
export async function handlePhoto(req: Request, id: string, deps: Deps): Promise<Response> {
  const user = await deps.getUser()
  if (!user) return error(401, 'Sign in to manage photos.')
  if (!UUID.test(id)) return error(404, 'Trip not found.')
  const trip = await deps.repo.get(id, user.id)
  if (!trip) return error(404, 'Trip not found.')

  if (req.method === 'GET') {
    if (!trip.photoKey) return error(404, 'This trip has no photo.')
    const photo = await deps.photos.get(trip.photoKey)
    if (!photo) return error(404, 'This trip has no photo.')
    return new Response(photo.data, {
      headers: { 'Content-Type': photo.contentType, 'Cache-Control': 'private, max-age=300' },
    })
  }

  if (req.method === 'PUT') {
    const contentType = (req.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    if (!(PHOTO_TYPES as readonly string[]).includes(contentType)) {
      return error(415, 'Upload a JPEG, PNG or WebP image.')
    }
    const declared = Number(req.headers.get('content-length') ?? '0')
    if (declared > MAX_PHOTO_BYTES) return error(413, 'Photos can be up to 4 MB.')
    const data = await req.arrayBuffer()
    if (data.byteLength === 0) return error(400, 'The photo is empty.')
    if (data.byteLength > MAX_PHOTO_BYTES) return error(413, 'Photos can be up to 4 MB.')

    const key = `${user.id}/${trip.id}`
    await deps.photos.put(key, data, contentType)
    await deps.repo.setPhoto(trip.id, user.id, key)
    return json({ hasPhoto: true })
  }

  if (req.method === 'DELETE') {
    if (trip.photoKey) await deps.photos.delete(trip.photoKey)
    await deps.repo.setPhoto(trip.id, user.id, null)
    return new Response(null, { status: 204 })
  }
  return error(405, 'Method not allowed.')
}

/**
 * Runs the planner for one queued trip. Called by the background function.
 * Today the "agents" are the deterministic planner; the LLM agents will plug in here (ADR-006).
 */
export async function runPlan(tripId: string, deps: Pick<Deps, 'repo'>): Promise<'done' | 'failed' | 'skipped'> {
  if (!UUID.test(tripId)) return 'skipped'
  const claimed = await deps.repo.markPlanning(tripId)
  if (!claimed) return 'skipped' // unknown id, or already planned (e.g. a retried background call)
  const trip = await deps.repo.getForPlanning(tripId)
  if (!trip) return 'skipped'
  try {
    const plan = planTrip(trip.preferences)
    await deps.repo.complete(tripId, plan)
    return 'done'
  } catch (e) {
    await deps.repo.fail(tripId, e instanceof Error ? e.message : 'Planning failed.')
    return 'failed'
  }
}
