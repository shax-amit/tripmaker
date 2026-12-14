// Shared server-side types. Handlers depend on these interfaces, not on Netlify packages,
// so they can be unit-tested with in-memory fakes (see handlers.test.ts).

import type { FinalTripPlan, UserPreferences } from '../src/lib/types'
import type { Research } from './agents'

export type TripStatus = 'queued' | 'planning' | 'done' | 'failed'

export interface AuthUser {
  id: string
  email?: string
}

export interface TripRecord {
  id: string
  userId: string
  title: string
  status: TripStatus
  preferences: UserPreferences
  plan: FinalTripPlan | null
  error: string | null
  photoKey: string | null
  createdAt: string
  updatedAt: string
}

export interface TripRepo {
  list(userId: string): Promise<TripRecord[]>
  get(id: string, userId: string): Promise<TripRecord | null>
  /** Internal lookup without an owner check, used only by the background planner. */
  getForPlanning(id: string): Promise<TripRecord | null>
  create(input: { userId: string; title: string; preferences: UserPreferences }): Promise<TripRecord>
  /** Moves a trip from queued to planning. Returns false if it was not queued (already picked up). */
  markPlanning(id: string): Promise<boolean>
  complete(id: string, plan: FinalTripPlan): Promise<void>
  fail(id: string, error: string): Promise<void>
  /** Deletes a trip the user owns. Returns the deleted record, or null if not found. */
  delete(id: string, userId: string): Promise<TripRecord | null>
  setPhoto(id: string, userId: string, photoKey: string | null): Promise<boolean>
}

export interface StoredPhoto {
  data: ArrayBuffer
  contentType: string
}

export interface PhotoStore {
  put(key: string, data: ArrayBuffer, contentType: string): Promise<void>
  get(key: string): Promise<StoredPhoto | null>
  delete(key: string): Promise<void>
}

export interface Deps {
  getUser: () => Promise<AuthUser | null>
  repo: TripRepo
  photos: PhotoStore
  /** Starts server-side planning for a trip (the background function in production). */
  enqueuePlan: (tripId: string) => Promise<void>
  /**
   * The AI agents' research for a trip (server/agents.ts). Returns null to plan on the sample data.
   * Optional: without it the planner uses the sample data.
   */
  research?: (prefs: UserPreferences) => Promise<Research | null>
}

/** What the API returns for a trip (never exposes internal keys). */
export interface TripDto {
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

export interface TripSummaryDto {
  id: string
  title: string
  status: TripStatus
  hasPhoto: boolean
  createdAt: string
  totalUsd: number | null
  budgetStatus: string | null
}
