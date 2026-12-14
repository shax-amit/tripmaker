// Turns the free-text "From" / "To" fields into places. Only the sample-data cities can be resolved
// in the browser; any other city is researched by the AI agents on the server (server/agents.ts).

import { DESTINATIONS, ORIGINS, ORIGIN_UTC_OFFSET } from './data'
import type { Destination } from './data'

/** Where a trip starts: airport code, city name and UTC offset (used for flight arrival times). */
export interface Place {
  code: string
  city: string
  utcOffsetHours: number
}

/** Everything the planner needs about the two ends of a trip. */
export interface TripWorld {
  origin: Place
  dest: Destination
}

export const MAX_PLACE_LENGTH = 80

/** Lower case, no accents, single spaces: "  Barcelóna " → "barcelona". */
export function normalizePlace(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[\s\-_.]+/g, ' ')
    .trim()
    .toLowerCase()
}

// Other ways people write the sample cities (including Hebrew).
const ALIASES: Record<string, string> = {
  'tel aviv yafo': 'TLV',
  'tel aviv jaffa': 'TLV',
  'ben gurion': 'TLV',
  'תל אביב': 'TLV',
  'תל אביב יפו': 'TLV',
  'nyc': 'JFK',
  'new york city': 'JFK',
  'ניו יורק': 'JFK',
  'לונדון': 'LHR',
  'ברצלונה': 'BCN',
  'ברסלונה': 'BCN',
  'roma': 'FCO',
  'רומא': 'FCO',
  'פריז': 'CDG',
  'פריס': 'CDG',
}

function codeFor(text: string, candidates: { code: string; city: string }[]): string | undefined {
  const n = normalizePlace(text)
  if (!n) return undefined
  const hit = candidates.find((c) => normalizePlace(c.code) === n || normalizePlace(c.city) === n)
  return hit?.code ?? ALIASES[n]
}

/** A sample-data origin matching the text (city name, airport code or alias), if any. */
export function findOrigin(text: string): Place | undefined {
  const code = codeFor(text, ORIGINS)
  const o = ORIGINS.find((x) => x.code === code)
  return o ? { code: o.code, city: o.city, utcOffsetHours: ORIGIN_UTC_OFFSET[o.code] ?? 0 } : undefined
}

/** A sample-data destination matching the text (city name, airport code or alias), if any. */
export function findDestination(text: string): Destination | undefined {
  const code = codeFor(text, DESTINATIONS)
  return DESTINATIONS.find((d) => d.code === code)
}

/** The sample world for a trip, or null when either city has no sample data (the AI agents are needed). */
export function sampleWorld(originText: string, destinationText: string): TripWorld | null {
  const origin = findOrigin(originText)
  const dest = findDestination(destinationText)
  return origin && dest ? { origin, dest } : null
}

export const SAMPLE_ORIGINS = ORIGINS.map((o) => o.city)
export const SAMPLE_DESTINATIONS = DESTINATIONS.map((d) => d.city)

/** "Barcelona, Rome or Paris" */
export function listOr(items: string[]): string {
  return items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`
}
