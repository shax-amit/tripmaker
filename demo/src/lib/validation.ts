// Client-side port of FR-001 (Trip Parameter Ingestion & Validation).

import { MAX_PLACE_LENGTH, normalizePlace } from './places'
import type { UserPreferences } from './types'

export type FieldErrors = Partial<Record<keyof UserPreferences, string>>

const DAY_MS = 24 * 60 * 60 * 1000

export function parseDate(iso: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null
  const d = new Date(`${iso}T00:00:00Z`)
  return Number.isNaN(d.getTime()) ? null : d
}

export function todayUtc(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
}

export function daysBetween(fromIso: string, toIso: string): number {
  const a = parseDate(fromIso)
  const b = parseDate(toIso)
  if (!a || !b) return NaN
  return Math.round((b.getTime() - a.getTime()) / DAY_MS)
}

export function addDays(iso: string, days: number): string {
  const d = parseDate(iso)
  if (!d) throw new Error(`Invalid date: ${iso}`)
  return new Date(d.getTime() + days * DAY_MS).toISOString().slice(0, 10)
}

export const MAX_TRIP_DAYS = 14

export function validatePreferences(p: UserPreferences, now: Date = new Date()): FieldErrors {
  const errors: FieldErrors = {}
  const today = todayUtc(now)

  const origin = normalizePlace(p.originCode ?? '')
  const destination = normalizePlace(p.destinationCode ?? '')
  if (!origin) errors.originCode = 'Enter where you are flying from.'
  else if (p.originCode.trim().length > MAX_PLACE_LENGTH) errors.originCode = `Keep it under ${MAX_PLACE_LENGTH} characters.`
  if (!destination) errors.destinationCode = 'Enter where you want to go.'
  else if (p.destinationCode.trim().length > MAX_PLACE_LENGTH) errors.destinationCode = `Keep it under ${MAX_PLACE_LENGTH} characters.`
  else if (origin && origin === destination) errors.destinationCode = 'Destination must be different from the origin.'

  const dep = parseDate(p.departureDate)
  const ret = parseDate(p.returnDate)
  if (!dep) {
    errors.departureDate = 'Enter a departure date.'
  } else if (dep.getTime() < today.getTime() + 3 * DAY_MS) {
    errors.departureDate = 'Departure must be at least 3 days from today.'
  }
  if (!ret) {
    errors.returnDate = 'Enter a return date.'
  } else if (dep && ret.getTime() <= dep.getTime()) {
    errors.returnDate = 'Return must be after departure.'
  } else if (dep && daysBetween(p.departureDate, p.returnDate) > MAX_TRIP_DAYS) {
    errors.returnDate = `The demo plans trips of up to ${MAX_TRIP_DAYS} days.`
  }

  if (!Number.isInteger(p.numTravelers) || p.numTravelers < 1 || p.numTravelers > 20) {
    errors.numTravelers = 'Travelers must be a whole number from 1 to 20.'
  }
  if (!(p.budgetCeilingUsd > 0)) {
    errors.budgetCeilingUsd = 'Budget must be more than $0.'
  }

  const clash = p.interests.filter((i) => p.avoidActivities.includes(i))
  if (clash.length > 0) {
    errors.avoidActivities = `You both want and avoid: ${clash.map(labelCategory).join(', ')}.`
  }
  return errors
}

export function labelCategory(c: string): string {
  const map: Record<string, string> = {
    MUSEUM: 'Museums',
    HISTORICAL: 'History',
    NATURE: 'Nature',
    FOOD_DRINK: 'Food & drink',
    NIGHTLIFE: 'Nightlife',
    SHOPPING: 'Shopping',
    ADVENTURE: 'Adventure',
    BEACH: 'Beach',
  }
  return map[c] ?? c
}
