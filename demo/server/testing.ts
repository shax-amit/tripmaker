// In-memory fakes for the repo and photo store. Used by server and UI tests (no database needed).

import type { PhotoStore, StoredPhoto, TripRecord, TripRepo } from './types'

export function memoryRepo(): TripRepo & { rows: Map<string, TripRecord> } {
  const rows = new Map<string, TripRecord>()
  let n = 0
  const now = () => new Date(Date.UTC(2027, 0, 1, 0, 0, n++)).toISOString()
  return {
    rows,
    async list(userId) {
      return [...rows.values()].filter((r) => r.userId === userId).reverse()
    },
    async get(id, userId) {
      const r = rows.get(id)
      return r && r.userId === userId ? r : null
    },
    async getForPlanning(id) {
      return rows.get(id) ?? null
    },
    async create({ userId, title, preferences }) {
      const id = `00000000-0000-4000-8000-${String(rows.size + 1).padStart(12, '0')}`
      const t = now()
      const rec: TripRecord = { id, userId, title, status: 'queued', preferences, plan: null, error: null, photoKey: null, createdAt: t, updatedAt: t }
      rows.set(id, rec)
      return rec
    },
    async markPlanning(id) {
      const r = rows.get(id)
      if (!r || r.status !== 'queued') return false
      r.status = 'planning'
      return true
    },
    async complete(id, plan) {
      Object.assign(rows.get(id)!, { status: 'done', plan, error: null })
    },
    async fail(id, error) {
      Object.assign(rows.get(id)!, { status: 'failed', error })
    },
    async delete(id, userId) {
      const r = rows.get(id)
      if (!r || r.userId !== userId) return null
      rows.delete(id)
      return r
    },
    async setPhoto(id, userId, photoKey) {
      const r = rows.get(id)
      if (!r || r.userId !== userId) return false
      r.photoKey = photoKey
      return true
    },
  }
}

export function memoryPhotos(): PhotoStore & { items: Map<string, StoredPhoto> } {
  const items = new Map<string, StoredPhoto>()
  return {
    items,
    async put(key, data, contentType) {
      items.set(key, { data, contentType })
    },
    async get(key) {
      return items.get(key) ?? null
    },
    async delete(key) {
      items.delete(key)
    },
  }
}

/** Canned model answers for a Tel Aviv → Tokyo trip, in the shape the AI agents' tools ask for. */
export const TOKYO_ANSWERS = {
  submit_flights_and_hotels: {
    status: 'OK',
    origin: { city: 'Tel Aviv', country: 'Israel', airportCode: 'TLV', utcOffsetHours: 2 },
    destination: { city: 'Tokyo', country: 'Japan', airportCode: 'NRT', utcOffsetHours: 9 },
    flights: [
      { carrier: 'El Al', flightNumber: 'LY 91', departTime: '22:45', durationMinutes: 680, stops: 0, economyPricePerPersonUsd: 820 },
      { carrier: 'Turkish Airlines', flightNumber: 'TK 785', departTime: '05:40', durationMinutes: 960, stops: 1, economyPricePerPersonUsd: 640 },
      { carrier: 'Broken', flightNumber: 'XX 1', departTime: '25:99', durationMinutes: 10, stops: 9, economyPricePerPersonUsd: -1 },
    ],
    hotels: {
      BACKPACKER: [{ name: 'Nui. Hostel', district: 'Kuramae', stars: 2, nightlyRateUsd: 60, distanceToCenterKm: 4 }],
      MID_RANGE: [
        { name: 'Hotel Gracery Shinjuku', district: 'Shinjuku', stars: 3, nightlyRateUsd: 180, distanceToCenterKm: 6 },
        { name: 'Mitsui Garden Hotel Ginza', district: 'Ginza', stars: 4, nightlyRateUsd: 210, distanceToCenterKm: 1 },
      ],
      LUXURY: [{ name: 'Park Hyatt Tokyo', district: 'Shinjuku', stars: 5, nightlyRateUsd: 650, distanceToCenterKm: 6 }],
      ULTRA_LUXURY: [],
    },
  },
  submit_attractions: {
    status: 'OK',
    weather: 'Cool and dry, 8–15°C',
    activities: [
      { name: 'Senso-ji Temple', category: 'HISTORICAL', district: 'Asakusa', durationMinutes: 90, costPerPersonUsd: 0, outdoor: false, forMustVisit: 'סנסו-ג׳י' },
      { name: 'Nakamise shopping street', category: 'SHOPPING', district: 'Asakusa', durationMinutes: 60, costPerPersonUsd: 0, outdoor: false },
      { name: 'Sumida river cruise', category: 'NATURE', district: 'Asakusa', durationMinutes: 60, costPerPersonUsd: 12, outdoor: true },
      { name: 'Meiji Shrine', category: 'HISTORICAL', district: 'Shibuya', durationMinutes: 90, costPerPersonUsd: 0, outdoor: true },
      { name: 'Shibuya Sky', category: 'ADVENTURE', district: 'Shibuya', durationMinutes: 60, costPerPersonUsd: 15, outdoor: false },
      { name: 'Shibuya izakaya evening', category: 'NIGHTLIFE', district: 'Shibuya', durationMinutes: 120, costPerPersonUsd: 40, outdoor: false },
      { name: 'Tokyo National Museum', category: 'MUSEUM', district: 'Ueno', durationMinutes: 150, costPerPersonUsd: 7, outdoor: false },
      { name: 'Ueno Park', category: 'NATURE', district: 'Ueno', durationMinutes: 90, costPerPersonUsd: 0, outdoor: true },
      { name: 'Ameyoko market', category: 'FOOD_DRINK', district: 'Ueno', durationMinutes: 60, costPerPersonUsd: 15, outdoor: false },
      { name: 'Tsukiji Outer Market', category: 'FOOD_DRINK', district: 'Ginza', durationMinutes: 90, costPerPersonUsd: 30, outdoor: false },
      { name: 'teamLab Planets', category: 'MUSEUM', district: 'Toyosu', durationMinutes: 120, costPerPersonUsd: 25, outdoor: false },
      { name: 'Not a category', category: 'SPA', district: 'Ginza', durationMinutes: 60, costPerPersonUsd: 50, outdoor: false },
    ],
    meals: [
      { name: 'Ichiran Shibuya', cuisine: 'Ramen', costPerPersonUsd: 12 },
      { name: 'Gonpachi Nishi-Azabu', cuisine: 'Izakaya', costPerPersonUsd: 35 },
      { name: 'Sushi Dai', cuisine: 'Sushi', costPerPersonUsd: 45 },
      { name: 'Tsunahachi', cuisine: 'Tempura', costPerPersonUsd: 25 },
    ],
    localTransportPerPersonPerDayUsd: 10,
  },
} as const

/** A fake model that answers each tool with the canned answers above (or the ones given). */
export function fakeLlm(answers: Record<string, unknown> = TOKYO_ANSWERS) {
  const calls: { tool: string; prompt: string }[] = []
  const llm = async ({ tool, prompt }: { tool: { name: string }; prompt: string }) => {
    calls.push({ tool: tool.name, prompt })
    return structuredClone(answers[tool.name])
  }
  return Object.assign(llm, { calls })
}
