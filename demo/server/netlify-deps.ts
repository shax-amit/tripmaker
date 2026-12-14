// Production wiring: Netlify Identity (users), Netlify Database (trips) and Netlify Blobs (photos).
// Only imported by files in netlify/functions — never by the browser bundle.

import { getStore } from '@netlify/blobs'
import { getDatabase } from '@netlify/database'
import type { FinalTripPlan, UserPreferences } from '../src/lib/types'
import { isLocalDev, platformClaims, resolveUser } from './identity'
import type { Deps, PhotoStore, TripRecord, TripRepo, TripStatus } from './types'

interface TripRow {
  id: string
  user_id: string
  title: string
  status: TripStatus
  preferences: UserPreferences
  plan: FinalTripPlan | null
  error: string | null
  photo_key: string | null
  created_at: Date | string
  updated_at: Date | string
}

const iso = (d: Date | string) => (d instanceof Date ? d.toISOString() : new Date(d).toISOString())

function fromRow(r: TripRow): TripRecord {
  return {
    id: r.id,
    userId: r.user_id,
    title: r.title,
    status: r.status,
    preferences: r.preferences,
    plan: r.plan,
    error: r.error,
    photoKey: r.photo_key,
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
  }
}

type Sql = ReturnType<typeof getDatabase>['sql']

// Same schema as netlify/database/migrations/20261130120000_create_trips.sql.
// Netlify loaded that migration but did not apply it (the deployed database had no tables),
// so the app also creates the table itself, once per function instance. IF NOT EXISTS makes
// both paths safe to run together.
let schemaReady: Promise<void> | null = null

export function ensureSchema(sql: Sql): Promise<void> {
  schemaReady ??= (async () => {
    await sql`
      CREATE TABLE IF NOT EXISTS trips (
        id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id      text        NOT NULL,
        title        text        NOT NULL,
        status       text        NOT NULL DEFAULT 'queued'
                     CHECK (status IN ('queued', 'planning', 'done', 'failed')),
        preferences  jsonb       NOT NULL,
        plan         jsonb,
        error        text,
        photo_key    text,
        created_at   timestamptz NOT NULL DEFAULT now(),
        updated_at   timestamptz NOT NULL DEFAULT now()
      )
    `
    await sql`CREATE INDEX IF NOT EXISTS trips_user_created_idx ON trips (user_id, created_at DESC)`
  })().catch((e) => {
    schemaReady = null // retry on the next request
    throw e
  })
  return schemaReady
}

export function createTripRepo(): TripRepo {
  const { sql } = getDatabase()
  const one = async (q: PromiseLike<unknown>) => ((await q) as TripRow[])[0] ?? null
  const repo = createTripRepoWith(sql, one)
  // Every method waits for the table to exist first.
  return Object.fromEntries(
    Object.entries(repo).map(([name, fn]) => [
      name,
      async (...args: unknown[]) => {
        await ensureSchema(sql)
        return (fn as (...a: unknown[]) => Promise<unknown>)(...args)
      },
    ]),
  ) as unknown as TripRepo
}

function createTripRepoWith(sql: Sql, one: (q: PromiseLike<unknown>) => Promise<TripRow | null>): TripRepo {

  return {
    async list(userId) {
      const rows = (await sql`
        SELECT * FROM trips WHERE user_id = ${userId} ORDER BY created_at DESC LIMIT 50
      `) as TripRow[]
      return rows.map(fromRow)
    },
    async get(id, userId) {
      const r = await one(sql`SELECT * FROM trips WHERE id = ${id} AND user_id = ${userId}`)
      return r ? fromRow(r) : null
    },
    async getForPlanning(id) {
      const r = await one(sql`SELECT * FROM trips WHERE id = ${id}`)
      return r ? fromRow(r) : null
    },
    async create({ userId, title, preferences }) {
      const r = await one(sql`
        INSERT INTO trips (user_id, title, preferences)
        VALUES (${userId}, ${title}, ${JSON.stringify(preferences)}::jsonb)
        RETURNING *
      `)
      return fromRow(r!)
    },
    async markPlanning(id) {
      const r = await one(sql`
        UPDATE trips SET status = 'planning', updated_at = now()
        WHERE id = ${id} AND status = 'queued' RETURNING id
      `)
      return r !== null
    },
    async complete(id, plan) {
      await sql`
        UPDATE trips SET status = 'done', plan = ${JSON.stringify(plan)}::jsonb, error = NULL, updated_at = now()
        WHERE id = ${id}
      `
    },
    async fail(id, message) {
      await sql`UPDATE trips SET status = 'failed', error = ${message}, updated_at = now() WHERE id = ${id}`
    },
    async delete(id, userId) {
      const r = await one(sql`DELETE FROM trips WHERE id = ${id} AND user_id = ${userId} RETURNING *`)
      return r ? fromRow(r) : null
    },
    async setPhoto(id, userId, photoKey) {
      const r = await one(sql`
        UPDATE trips SET photo_key = ${photoKey}, updated_at = now()
        WHERE id = ${id} AND user_id = ${userId} RETURNING id
      `)
      return r !== null
    },
  }
}

export function createPhotoStore(): PhotoStore {
  // Site-wide store: photos must survive new deploys. Strong consistency so a fresh upload shows at once.
  const store = getStore({ name: 'trip-photos', consistency: 'strong' })
  return {
    async put(key, data, contentType) {
      await store.set(key, data, { metadata: { contentType } })
    },
    async get(key) {
      const res = await store.getWithMetadata(key, { type: 'arrayBuffer' })
      if (!res) return null
      const contentType = typeof res.metadata.contentType === 'string' ? res.metadata.contentType : 'application/octet-stream'
      return { data: res.data, contentType }
    },
    async delete(key) {
      await store.delete(key)
    },
  }
}


/** Starts the background planner for a trip. The background function answers 202 immediately. */
export function backgroundEnqueuer(req: Request) {
  return async (tripId: string) => {
    const res = await fetch(new URL('/api/internal/plan-trip', req.url), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tripId }),
    })
    if (!res.ok) throw new Error(`Background planner answered ${res.status}`)
  }
}

export function productionDeps(req: Request): Deps {
  return {
    getUser: () => resolveUser(req, { verifiedClaims: platformClaims(), allowDevTokens: isLocalDev(req) }),
    repo: createTripRepo(),
    photos: createPhotoStore(),
    enqueuePlan: backgroundEnqueuer(req),
  }
}

/** Logs an unexpected error and answers 500 with a short reason the UI can show. */
export function serverError(e: unknown): Response {
  console.error(e)
  const reason = errorReason(e)
  return Response.json(
    { error: 'The server could not finish this request.', details: { reason: reason.slice(0, 200) } },
    { status: 500, headers: { 'Cache-Control': 'no-store' } },
  )
}

/**
 * Short, safe description of an error. Database errors are wrapped by the query library
 * (message = SQL + parameters), so report the underlying cause instead of leaking parameters.
 */
export function errorReason(e: unknown): string {
  if (!(e instanceof Error)) return 'Unknown error'
  const cause = e.cause
  if (cause instanceof Error) return `${cause.name}: ${cause.message}`
  if (cause && typeof cause === 'object' && 'message' in cause) return String((cause as { message: unknown }).message)
  return `${e.name}: ${e.message.split('\n')[0]}`
}
