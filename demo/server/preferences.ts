// Parses untrusted JSON from the browser into UserPreferences.
// Shape checks happen here; business rules (FR-001) reuse the same validatePreferences as the UI.

import { findDestination, findOrigin, MAX_PLACE_LENGTH } from '../src/lib/places'
import type {
  ActivityCategory,
  BudgetStyle,
  FixedEvent,
  FlightClass,
  PacePreference,
  TravelerProfile,
  UserPreferences,
} from '../src/lib/types'
import { validatePreferences } from '../src/lib/validation'

const PROFILES: TravelerProfile[] = ['SOLO', 'COUPLE', 'FRIENDS_GROUP', 'FAMILY_WITH_KIDS', 'SENIOR']
const STYLES: BudgetStyle[] = ['BACKPACKER', 'MID_RANGE', 'LUXURY', 'ULTRA_LUXURY']
const CABINS: FlightClass[] = ['ECONOMY', 'PREMIUM_ECONOMY', 'BUSINESS', 'FIRST']
const PACES: PacePreference[] = ['RELAXED', 'MODERATE', 'PACKED']
const CATEGORIES: ActivityCategory[] = ['MUSEUM', 'HISTORICAL', 'NATURE', 'FOOD_DRINK', 'NIGHTLIFE', 'SHOPPING', 'ADVENTURE', 'BEACH']

export const MAX_MUST_VISIT = 10
export const MAX_MUST_VISIT_LENGTH = 80

export type ParseResult = { ok: true; value: UserPreferences } | { ok: false; errors: Record<string, string> }

/** Free-text place name: trimmed, control characters removed, spaces collapsed. */
function placeText(v: unknown): string | null {
  if (typeof v !== 'string') return null
  // eslint-disable-next-line no-control-regex
  const t = v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
  return t.length > 0 && t.length <= MAX_PLACE_LENGTH ? t : null
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function oneOf<T extends string>(v: unknown, allowed: readonly T[]): v is T {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v)
}

function categoryList(v: unknown): ActivityCategory[] | null {
  if (!Array.isArray(v) || !v.every((c) => oneOf(c, CATEGORIES))) return null
  return [...new Set(v as ActivityCategory[])]
}

export function parsePreferences(body: unknown, now: Date = new Date()): ParseResult {
  if (!isObject(body)) return { ok: false, errors: { body: 'Expected a JSON object.' } }
  const errors: Record<string, string> = {}

  const originCode = placeText(body.originCode)
  const destinationCode = placeText(body.destinationCode)
  if (!originCode) errors.originCode = `Enter where you are flying from (up to ${MAX_PLACE_LENGTH} characters).`
  if (!destinationCode) errors.destinationCode = `Enter where you want to go (up to ${MAX_PLACE_LENGTH} characters).`
  if (typeof body.departureDate !== 'string') errors.departureDate = 'Expected YYYY-MM-DD.'
  if (typeof body.returnDate !== 'string') errors.returnDate = 'Expected YYYY-MM-DD.'
  if (typeof body.numTravelers !== 'number') errors.numTravelers = 'Expected a number.'
  if (typeof body.budgetCeilingUsd !== 'number') errors.budgetCeilingUsd = 'Expected a number.'
  if (!oneOf(body.travelerProfile, PROFILES)) errors.travelerProfile = 'Unknown traveler profile.'
  if (!oneOf(body.budgetStyle, STYLES)) errors.budgetStyle = 'Unknown budget style.'
  if (!oneOf(body.flightClass, CABINS)) errors.flightClass = 'Unknown cabin.'
  if (!oneOf(body.pacePreference, PACES)) errors.pacePreference = 'Unknown pace.'

  const interests = categoryList(body.interests ?? [])
  const avoidActivities = categoryList(body.avoidActivities ?? [])
  if (!interests) errors.interests = 'Unknown category.'
  if (!avoidActivities) errors.avoidActivities = 'Unknown category.'

  const customRaw = body.customInterests ?? []
  let customInterests: string[] = []
  if (!Array.isArray(customRaw) || !customRaw.every((c) => typeof c === 'string')) errors.customInterests = 'Expected a list of interests.'
  else customInterests = [...new Set(customRaw.map((c) => c.replace(/\s+/g, ' ').trim()).filter(Boolean))]

  const eventsRaw = body.fixedEvents ?? []
  let fixedEvents: FixedEvent[] = []
  if (!Array.isArray(eventsRaw) || !eventsRaw.every(isObject)) errors.fixedEvents = 'Expected a list of events.'
  else {
    fixedEvents = eventsRaw.map((e) => {
      const str = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '')
      const location = str(e.location)
      return { title: str(e.title), date: str(e.date), start: str(e.start), end: str(e.end), ...(location ? { location } : {}) }
    })
  }

  const mustVisitRaw = body.mustVisit ?? []
  let mustVisit: string[] = []
  if (!Array.isArray(mustVisitRaw) || !mustVisitRaw.every((m) => typeof m === 'string')) {
    errors.mustVisit = 'Expected a list of place names.'
  } else {
    mustVisit = mustVisitRaw.map((m) => m.trim()).filter(Boolean)
    if (mustVisit.length > MAX_MUST_VISIT) errors.mustVisit = `At most ${MAX_MUST_VISIT} places.`
    else if (mustVisit.some((m) => m.length > MAX_MUST_VISIT_LENGTH)) errors.mustVisit = `Place names are limited to ${MAX_MUST_VISIT_LENGTH} characters.`
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors }

  const value: UserPreferences = {
    originCode: originCode!,
    destinationCode: destinationCode!,
    departureDate: body.departureDate as string,
    returnDate: body.returnDate as string,
    numTravelers: body.numTravelers as number,
    budgetCeilingUsd: body.budgetCeilingUsd as number,
    travelerProfile: body.travelerProfile as TravelerProfile,
    budgetStyle: body.budgetStyle as BudgetStyle,
    flightClass: body.flightClass as FlightClass,
    pacePreference: body.pacePreference as PacePreference,
    interests: interests!,
    avoidActivities: avoidActivities!,
    mustVisit,
    ...(customInterests.length ? { customInterests } : {}),
    ...(fixedEvents.length ? { fixedEvents } : {}),
  }
  const rules = validatePreferences(value, now)
  if (Object.keys(rules).length > 0) return { ok: false, errors: rules as Record<string, string> }
  return { ok: true, value }
}

export function tripTitle(p: UserPreferences): string {
  const from = findOrigin(p.originCode)?.city ?? p.originCode
  const to = findDestination(p.destinationCode)?.city ?? p.destinationCode
  return `${from} to ${to}, ${p.departureDate}`
}
