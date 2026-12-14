import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { UserPreferences } from '../src/lib/types'
import { MAX_PHOTO_BYTES, handlePhoto, handleTrips, runPlan, toSummary } from './handlers'
import { parsePreferences, tripTitle } from './preferences'
import { memoryPhotos, memoryRepo } from './testing'
import type { AuthUser, Deps } from './types'

const future = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)

const prefs = (): UserPreferences => ({
  originCode: 'TLV',
  destinationCode: 'BCN',
  departureDate: future(30),
  returnDate: future(34),
  numTravelers: 2,
  budgetCeilingUsd: 4000,
  travelerProfile: 'COUPLE',
  budgetStyle: 'MID_RANGE',
  flightClass: 'ECONOMY',
  pacePreference: 'MODERATE',
  interests: ['MUSEUM'],
  avoidActivities: [],
  mustVisit: ['Sagrada Família'],
})

const ALICE: AuthUser = { id: 'alice', email: 'alice@example.com' }
const BOB: AuthUser = { id: 'bob' }

let repo: ReturnType<typeof memoryRepo>
let photos: ReturnType<typeof memoryPhotos>
let user: AuthUser | null
let enqueue: ReturnType<typeof vi.fn<(id: string) => Promise<void>>>
let deps: Deps

beforeEach(() => {
  repo = memoryRepo()
  photos = memoryPhotos()
  user = ALICE
  enqueue = vi.fn(async () => {})
  deps = { getUser: async () => user, repo, photos, enqueuePlan: enqueue }
})

const req = (method: string, body?: unknown, headers?: Record<string, string>) =>
  new Request('https://tripmaker.test/api/trips', {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  })

async function createTrip() {
  const res = await handleTrips(req('POST', prefs()), undefined, deps)
  return (await res.json()) as { id: string; status: string }
}

describe('handleTrips', () => {
  it('requires a signed-in user', async () => {
    user = null
    const res = await handleTrips(req('GET'), undefined, deps)
    expect(res.status).toBe(401)
  })

  it('creates a trip, queues planning and answers 202', async () => {
    const res = await handleTrips(req('POST', prefs()), undefined, deps)
    expect(res.status).toBe(202)
    const body = await res.json()
    expect(body.status).toBe('queued')
    expect(body.title).toBe(`Tel Aviv to Barcelona, ${future(30)}`)
    expect(enqueue).toHaveBeenCalledWith(body.id)
    expect(repo.rows.get(body.id)?.userId).toBe('alice')
  })

  it('rejects invalid trips with field details and saves nothing', async () => {
    const res = await handleTrips(req('POST', { ...prefs(), budgetCeilingUsd: 0, destinationCode: '   ' }), undefined, deps)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(Object.keys(body.details)).toEqual(expect.arrayContaining(['destinationCode']))
    expect(repo.rows.size).toBe(0)
  })

  it('rejects a body that is not JSON', async () => {
    const res = await handleTrips(req('POST', 'not json'), undefined, deps)
    expect(res.status).toBe(400)
  })

  it('marks the trip failed and answers 503 when the planner cannot be started', async () => {
    enqueue.mockRejectedValueOnce(new Error('down'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await handleTrips(req('POST', prefs()), undefined, deps)
    expect(res.status).toBe(503)
    expect([...repo.rows.values()][0].status).toBe('failed')
  })

  it('lists only the current user’s trips, newest first', async () => {
    await createTrip()
    await createTrip()
    user = BOB
    await createTrip()
    user = ALICE
    const body = await (await handleTrips(req('GET'), undefined, deps)).json()
    expect(body.trips).toHaveLength(2)
    expect(body.trips[0].createdAt > body.trips[1].createdAt).toBe(true)
  })

  it('returns a trip only to its owner', async () => {
    const { id } = await createTrip()
    expect((await handleTrips(req('GET'), id, deps)).status).toBe(200)
    user = BOB
    expect((await handleTrips(req('GET'), id, deps)).status).toBe(404)
    expect((await handleTrips(req('DELETE'), id, deps)).status).toBe(404)
  })

  it('treats malformed ids as not found', async () => {
    expect((await handleTrips(req('GET'), 'abc', deps)).status).toBe(404)
  })

  it('deletes a trip and its photo', async () => {
    const { id } = await createTrip()
    await photos.put(`alice/${id}`, new ArrayBuffer(3), 'image/png')
    await repo.setPhoto(id, 'alice', `alice/${id}`)
    const res = await handleTrips(req('DELETE'), id, deps)
    expect(res.status).toBe(204)
    expect(repo.rows.size).toBe(0)
    expect(photos.items.size).toBe(0)
  })

  it('rejects unsupported methods', async () => {
    const { id } = await createTrip()
    expect((await handleTrips(req('PATCH'), undefined, deps)).status).toBe(405)
    expect((await handleTrips(req('PATCH'), id, deps)).status).toBe(405)
  })
})

describe('runPlan (background planner)', () => {
  it('plans a queued trip and stores the result', async () => {
    const { id } = await createTrip()
    expect(await runPlan(id, deps)).toBe('done')
    const trip = repo.rows.get(id)!
    expect(trip.status).toBe('done')
    expect(trip.plan?.days.length).toBe(5)
    expect(toSummary(trip).totalUsd).toBe(trip.plan?.budget.totalSpentUsd)
  })

  it('is idempotent: a retried call does not plan twice', async () => {
    const { id } = await createTrip()
    await runPlan(id, deps)
    expect(await runPlan(id, deps)).toBe('skipped')
  })

  it('skips unknown or malformed ids', async () => {
    expect(await runPlan('00000000-0000-4000-8000-000000000099', deps)).toBe('skipped')
    expect(await runPlan('nope', deps)).toBe('skipped')
  })

  it('marks the trip failed when planning throws', async () => {
    const { id } = await createTrip()
    repo.rows.get(id)!.preferences.destinationCode = 'Tokyo'
    expect(await runPlan(id, deps)).toBe('failed')
    expect(repo.rows.get(id)!.error).toMatch(/sample data/)
  })
})

describe('handlePhoto (Netlify Blobs)', () => {
  const photoReq = (method: string, bytes = 10, type = 'image/jpeg') =>
    new Request('https://tripmaker.test/api/trips/x/photo', {
      method,
      headers: method === 'PUT' ? { 'Content-Type': type } : {},
      body: method === 'PUT' ? new Uint8Array(bytes) : undefined,
    })

  it('uploads, serves and removes a cover photo', async () => {
    const { id } = await createTrip()
    expect((await handlePhoto(photoReq('PUT'), id, deps)).status).toBe(200)
    expect(repo.rows.get(id)!.photoKey).toBe(`alice/${id}`)

    const got = await handlePhoto(photoReq('GET'), id, deps)
    expect(got.status).toBe(200)
    expect(got.headers.get('content-type')).toBe('image/jpeg')
    expect((await got.arrayBuffer()).byteLength).toBe(10)

    expect((await handlePhoto(photoReq('DELETE'), id, deps)).status).toBe(204)
    expect(photos.items.size).toBe(0)
    expect((await handlePhoto(photoReq('GET'), id, deps)).status).toBe(404)
  })

  it('rejects wrong types, empty files and files over 4 MB', async () => {
    const { id } = await createTrip()
    expect((await handlePhoto(photoReq('PUT', 10, 'application/pdf'), id, deps)).status).toBe(415)
    expect((await handlePhoto(photoReq('PUT', 0), id, deps)).status).toBe(400)
    expect((await handlePhoto(photoReq('PUT', MAX_PHOTO_BYTES + 1), id, deps)).status).toBe(413)
  })

  it('protects photos: sign-in and ownership required', async () => {
    const { id } = await createTrip()
    await handlePhoto(photoReq('PUT'), id, deps)
    user = BOB
    expect((await handlePhoto(photoReq('GET'), id, deps)).status).toBe(404)
    user = null
    expect((await handlePhoto(photoReq('GET'), id, deps)).status).toBe(401)
    user = ALICE
    expect((await handlePhoto(photoReq('GET'), 'bad-id', deps)).status).toBe(404)
    expect((await handlePhoto(photoReq('POST'), id, deps)).status).toBe(405)
  })

  it('returns 404 when the stored blob is missing', async () => {
    const { id } = await createTrip()
    await repo.setPhoto(id, 'alice', 'alice/gone')
    expect((await handlePhoto(photoReq('GET'), id, deps)).status).toBe(404)
  })
})

describe('parsePreferences', () => {
  it('accepts valid input and drops duplicate categories and blank names', () => {
    const r = parsePreferences({ ...prefs(), interests: ['MUSEUM', 'MUSEUM'], mustVisit: [' Park Güell ', ''] })
    expect(r.ok && r.value.interests).toEqual(['MUSEUM'])
    expect(r.ok && r.value.mustVisit).toEqual(['Park Güell'])
  })

  it('reports shape errors for every bad field', () => {
    const r = parsePreferences({
      originCode: 1,
      destinationCode: 'BCN',
      departureDate: 5,
      returnDate: null,
      numTravelers: '2',
      budgetCeilingUsd: '9',
      travelerProfile: 'ALIENS',
      budgetStyle: 'X',
      flightClass: 'X',
      pacePreference: 'X',
      interests: ['X'],
      avoidActivities: 'MUSEUM',
      mustVisit: [1],
    })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(Object.keys(r.errors)).toHaveLength(12) // every field except the valid destination
  })

  it('limits must-visit lists', () => {
    expect(parsePreferences({ ...prefs(), mustVisit: Array(11).fill('x') }).ok).toBe(false)
    expect(parsePreferences({ ...prefs(), mustVisit: ['x'.repeat(81)] }).ok).toBe(false)
  })

  it('applies the FR-001 business rules', () => {
    const r = parsePreferences({ ...prefs(), departureDate: future(1) })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.departureDate).toMatch(/3 days/)
  })

  it('rejects non-objects', () => {
    expect(parsePreferences([]).ok).toBe(false)
    expect(parsePreferences(null).ok).toBe(false)
  })

  it('builds readable titles, falling back to the typed text', () => {
    expect(tripTitle({ ...prefs(), originCode: 'ZZZ' })).toBe(`ZZZ to Barcelona, ${future(30)}`)
    expect(tripTitle({ ...prefs(), originCode: 'tel aviv', destinationCode: 'Tokyo' })).toBe(`Tel Aviv to Tokyo, ${future(30)}`)
  })

  it('accepts own interests and fixed events, cleaned up, and applies their rules', () => {
    const wedding = { title: '  Wedding ', date: future(32), start: '18:00', end: '23:00', location: '', extra: 'ignored' }
    const r = parsePreferences({ ...prefs(), customInterests: [' jazz ', 'jazz', ''], fixedEvents: [wedding] })
    expect(r.ok && r.value.customInterests).toEqual(['jazz'])
    expect(r.ok && r.value.fixedEvents).toEqual([{ title: 'Wedding', date: future(32), start: '18:00', end: '23:00' }])
    const late = parsePreferences({ ...prefs(), fixedEvents: [{ ...wedding, date: future(60) }] })
    expect(!late.ok && late.errors.fixedEvents).toMatch(/outside your trip/)
    expect(parsePreferences({ ...prefs(), fixedEvents: 'wedding' }).ok).toBe(false)
    expect(parsePreferences({ ...prefs(), customInterests: [1] }).ok).toBe(false)
  })

  it('accepts any city as free text, cleaned up, and rejects blank or very long names', () => {
    const r = parsePreferences({ ...prefs(), originCode: '  Haifa\n', destinationCode: 'Kyoto   Japan' })
    expect(r.ok && [r.value.originCode, r.value.destinationCode]).toEqual(['Haifa', 'Kyoto Japan'])
    const bad = parsePreferences({ ...prefs(), originCode: ' ', destinationCode: 'x'.repeat(81) })
    expect(!bad.ok && Object.keys(bad.errors).sort()).toEqual(['destinationCode', 'originCode'])
  })
})
