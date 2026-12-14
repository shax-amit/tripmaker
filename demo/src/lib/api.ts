// Browser client for the TripMaker API (Netlify Functions under /api).
// The Identity session cookie (nf_jwt) is sent automatically because the API is same-origin.

import type { FinalTripPlan, UserPreferences } from './types'

export type TripStatus = 'queued' | 'planning' | 'done' | 'failed'

export interface Trip {
  id: string
  title: string
  status: TripStatus
  preferences: UserPreferences
  plan: FinalTripPlan | null
  error: string | null
  hasPhoto: boolean
  createdAt: string
  updatedAt: string
}

export interface TripSummary {
  id: string
  title: string
  status: TripStatus
  hasPhoto: boolean
  createdAt: string
  totalUsd: number | null
  budgetStatus: string | null
}

export class ApiError extends Error {
  status: number
  details?: Record<string, string>
  constructor(status: number, message: string, details?: Record<string, string>) {
    super(message)
    this.status = status
    this.details = details
  }
}

/**
 * The Identity access token. @netlify/identity keeps it in the nf_jwt cookie and in its saved session
 * (localStorage "gotrue.user"), and refreshes both. The cookie is missing when the site runs inside
 * another site's frame (for example the app preview in the Netlify dashboard), because browsers block
 * cookies there; the saved session still works, so it is the fallback.
 */
export function identityToken(): string | null {
  if (typeof document !== 'undefined') {
    const match = /(?:^|;\s*)nf_jwt=([^;]+)/.exec(document.cookie)
    if (match) return decodeURIComponent(match[1])
  }
  try {
    const saved = JSON.parse(globalThis.localStorage?.getItem('gotrue.user') ?? 'null') as { token?: { access_token?: unknown } } | null
    const token = saved?.token?.access_token
    return typeof token === 'string' && token ? token : null
  } catch {
    return null
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  // Send the token explicitly: Netlify verifies a Bearer token before the function runs.
  const token = identityToken()
  const headers = new Headers(init?.headers)
  if (token && !headers.has('Authorization')) headers.set('Authorization', `Bearer ${token}`)
  const res = await fetch(path, { credentials: 'same-origin', ...init, headers })
  if (res.status === 204) return undefined as T
  let body: unknown = null
  try {
    body = await res.json()
  } catch {
    body = null
  }
  if (!res.ok) {
    const b = (body ?? {}) as { error?: string; details?: Record<string, string> }
    throw new ApiError(res.status, b.error ?? `Request failed (${res.status}).`, b.details)
  }
  return body as T
}

export const api = {
  listTrips: () => request<{ trips: TripSummary[] }>('/api/trips').then((r) => r.trips),
  getTrip: (id: string) => request<Trip>(`/api/trips/${id}`),
  createTrip: (prefs: UserPreferences) =>
    request<Trip>('/api/trips', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(prefs) }),
  deleteTrip: (id: string) => request<void>(`/api/trips/${id}`, { method: 'DELETE' }),
  uploadPhoto: (id: string, file: File) =>
    request<{ hasPhoto: boolean }>(`/api/trips/${id}/photo`, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file }),
  deletePhoto: (id: string) => request<void>(`/api/trips/${id}/photo`, { method: 'DELETE' }),
  photoUrl: (id: string, version: string) => `/api/trips/${id}/photo?v=${encodeURIComponent(version)}`,
}

export const POLL_INTERVAL_MS = 1000
export const POLL_TIMEOUT_MS = 180_000 // the AI agents usually take 20–60 seconds

/** Polls a trip until the background planner finishes. */
export async function waitForPlan(
  id: string,
  opts: { interval?: number; timeout?: number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<Trip> {
  const interval = opts.interval ?? POLL_INTERVAL_MS
  const timeout = opts.timeout ?? POLL_TIMEOUT_MS
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  for (let waited = 0; waited <= timeout; waited += interval) {
    const trip = await api.getTrip(id)
    if (trip.status === 'done' || trip.status === 'failed') return trip
    await sleep(interval)
  }
  throw new ApiError(504, 'Planning is taking longer than expected. Check My trips in a minute.')
}
