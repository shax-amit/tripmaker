import { describe, expect, it } from 'vitest'
import { planTrip } from '../src/lib/planner'
import type { UserPreferences } from '../src/lib/types'
import { ATTRACTIONS_TOOL, AgentInputError, activitiesWanted, attractionsPrompt, parseAttractions, parseFlightsHotels, researchTrip } from './agents'
import { researchErrorMessage } from './handlers'
import { createResearch, DEFAULT_MODEL, withSampleFallback } from './llm'
import { TOKYO_ANSWERS, fakeLlm } from './testing'

const prefs: UserPreferences = {
  originCode: 'תל אביב',
  destinationCode: 'Tokyo',
  departureDate: '2027-03-15',
  returnDate: '2027-03-21',
  numTravelers: 2,
  budgetCeilingUsd: 9000,
  travelerProfile: 'COUPLE',
  budgetStyle: 'ULTRA_LUXURY',
  flightClass: 'ECONOMY',
  pacePreference: 'MODERATE',
  interests: ['MUSEUM', 'FOOD_DRINK'],
  avoidActivities: ['SHOPPING'],
  mustVisit: ['סנסו-ג׳י', 'Meiji'],
}

describe('AI agents: research', () => {
  it('asks both agents in parallel and builds a world the planner can use', async () => {
    const llm = fakeLlm()
    const { world, events } = await researchTrip(prefs, llm, 'test-model')
    expect(llm.calls.map((c) => c.tool).sort()).toEqual(['submit_attractions', 'submit_flights_and_hotels'])
    expect(world.origin).toEqual({ code: 'TLV', city: 'Tel Aviv', utcOffsetHours: 2 })
    expect(world.dest.city).toBe('Tokyo')
    expect(world.dest.flights.TLV).toHaveLength(2) // the broken flight is dropped
    expect(world.dest.activities.map((a) => a.name)).not.toContain('Not a category')
    expect(events[0].message).toMatch(/test-model/)
    expect(events.some((e) => e.tone === 'warn' && /estimates/.test(e.message))).toBe(true)
  })

  it('tells the agents about own interests and fixed events, and keeps the interest on activities', async () => {
    const p = {
      ...prefs,
      customInterests: ['jazz'],
      fixedEvents: [{ title: 'Wedding', date: '2027-03-18', start: '18:00', end: '23:00', location: 'Happo-en' }],
    }
    const answers = structuredClone(TOKYO_ANSWERS) as unknown as { submit_attractions: { activities: Record<string, unknown>[] } }
    answers.submit_attractions.activities[5].forInterest = 'jazz'
    const llm = fakeLlm(answers)
    const { world } = await researchTrip(p, llm)
    for (const c of llm.calls) {
      expect(c.prompt).toContain('Own interests: jazz')
      expect(c.prompt).toContain('Wedding on 2027-03-18 18:00–23:00 at Happo-en')
    }
    expect(world.dest.activities.find((a) => a.name === 'Shibuya izakaya evening')?.interest).toBe('jazz')
  })

  it('passes the request to the model as data, including the user’s own wording', async () => {
    const llm = fakeLlm()
    await researchTrip(prefs, llm)
    const prompt = llm.calls.find((c) => c.tool === 'submit_attractions')!.prompt
    expect(prompt).toContain('<trip_request>')
    expect(prompt).toContain('To: Tokyo')
    expect(prompt).toContain('Must see: סנסו-ג׳י; Meiji')
    expect(prompt).toContain('Avoid: Shopping')
    // must-see places from another city must not make the agents refuse the trip
    expect(prompt).toMatch(/Leave out must-see places that are not in this destination/)
    expect(String((ATTRACTIONS_TOOL.input_schema.properties as Record<string, { description?: string }>).status.description)).toMatch(/only if/)
  })

  it('plans a full trip over the researched world, matching must-see places by the user’s wording', async () => {
    const { world, events } = await researchTrip(prefs, fakeLlm())
    const plan = planTrip(prefs, world, { dataSource: 'ai', priorEvents: events })
    expect(plan.dataSource).toBe('ai')
    expect(plan.destinationName).toBe('Tokyo, Japan')
    expect(plan.originName).toBe('Tel Aviv')
    expect(plan.outbound.from).toBe('TLV')
    expect(plan.outbound.to).toBe('NRT')
    expect(plan.days).toHaveLength(7)
    const scheduled = plan.days.flatMap((d) => d.activities.map((a) => a.activity.name))
    expect(scheduled).toContain('Senso-ji Temple')
    expect(scheduled).toContain('Meiji Shrine')
    expect(plan.unscheduledMustVisit).toEqual([])
    expect(plan.events[0].agent).toBe('Orchestrator')
  })

  it('fills an empty hotel tier from the nearest tier', () => {
    const { hotels } = parseFlightsHotels(TOKYO_ANSWERS.submit_flights_and_hotels, prefs)
    expect(hotels.ULTRA_LUXURY[0].name).toBe('Park Hyatt Tokyo')
    expect(hotels.MID_RANGE).toHaveLength(2)
  })

  it('reports places the model could not identify as a user-facing problem', async () => {
    const llm = fakeLlm({
      submit_flights_and_hotels: { status: 'UNKNOWN_PLACE', problem: '“Atlantis” is not a real city.' },
      submit_attractions: { status: 'UNKNOWN_PLACE' },
    })
    const err = await researchTrip({ ...prefs, destinationCode: 'Atlantis' }, llm).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(AgentInputError)
    expect(researchErrorMessage(err)).toBe('The AI agents could not plan this trip: “Atlantis” is not a real city.')
  })

  it('rejects answers with no usable flights, hotels or attractions', () => {
    expect(() => parseFlightsHotels({ status: 'OK', flights: [], hotels: {} }, prefs)).toThrow(/no flights/)
    expect(() => parseFlightsHotels({ ...TOKYO_ANSWERS.submit_flights_and_hotels, hotels: {} }, prefs)).toThrow(/no hotels/)
    expect(() => parseAttractions({ status: 'OK', activities: [] }, 'Tokyo')).toThrow(/too few/)
    expect(() => parseAttractions('nonsense', 'Tokyo')).toThrow(/no result/)
  })

  it('cleans up odd values: codes, offsets, durations and missing meals', () => {
    const fh = parseFlightsHotels(
      {
        ...TOKYO_ANSWERS.submit_flights_and_hotels,
        origin: { city: 'Tel Aviv', airportCode: 'tlv?', utcOffsetHours: 99 },
        destination: { city: 'Kyōto', airportCode: '', utcOffsetHours: 9.1 },
      },
      prefs,
    )
    expect(fh.origin.code).toBe('TEL')
    expect(fh.origin.utcOffsetHours).toBe(0)
    expect(fh.destination.code).toBe('KYO')
    expect(fh.destination.utcOffsetHours).toBe(9)
    const at = parseAttractions(
      { status: 'OK', activities: TOKYO_ANSWERS.submit_attractions.activities.map((a) => ({ ...a, durationMinutes: 1000 / 3 })) },
      'Tokyo',
    )
    expect(at.activities.every((a) => a.durationMinutes % 15 === 0 && a.durationMinutes <= 300)).toBe(true)
    expect(at.meals).toHaveLength(1)
    expect(at.localTransportPerPersonPerDayUsd).toBe(15)
  })

  it('asks for more attractions on longer, faster trips', () => {
    expect(activitiesWanted({ ...prefs, pacePreference: 'RELAXED', returnDate: '2027-03-17' })).toBe(14)
    expect(activitiesWanted({ ...prefs, pacePreference: 'PACKED', returnDate: '2027-03-29' })).toBe(32)
    expect(attractionsPrompt(prefs)).toMatch(/About 22 real attractions/)
  })
})

describe('createResearch (production wiring)', () => {
  it('without AI Gateway, plans sample cities on sample data and explains the rest', async () => {
    const research = createResearch({})
    expect(await research({ ...prefs, originCode: 'Tel Aviv', destinationCode: 'Paris' })).toBeNull()
    await expect(research(prefs)).rejects.toThrow(/AI Gateway is off/)
  })

  it('uses the low-cost model by default', () => {
    expect(DEFAULT_MODEL).toBe('claude-haiku-5-5')
  })

  it('locally, falls back to sample data for sample cities when AI Gateway refuses the call', async () => {
    const refused = Object.assign(new Error('403'), { status: 403, error: { error: { code: 'free_direct_disabled', message: 'no' } } })
    const failing = async () => {
      throw refused
    }
    const paris = { ...prefs, originCode: 'Tel Aviv', destinationCode: 'Paris' }
    expect(await withSampleFallback({ NETLIFY_DEV: 'true' }, failing)(paris)).toBeNull()
    await expect(withSampleFallback({ NETLIFY_DEV: 'true' }, failing)(prefs)).rejects.toBe(refused) // Tokyo has no sample data
    await expect(withSampleFallback({}, failing)(paris)).rejects.toBe(refused) // deployed: never hide the error
    expect(researchErrorMessage(refused)).toMatch(/Free plan.*deployed site/)
    expect(researchErrorMessage({ status: 403, error: { error: { code: 'mismatched_client_ip' } } })).toMatch(/ipv4first/)
  })

  it('turns model and network errors into short messages', () => {
    expect(researchErrorMessage(Object.assign(new Error('x'), { status: 429 }))).toMatch(/busy/)
    expect(researchErrorMessage(Object.assign(new Error('x'), { status: 401 }))).toMatch(/not set up/)
    expect(
      researchErrorMessage(Object.assign(new Error('x'), { status: 403, error: { type: 'error', error: { type: 'permission_error', message: 'model not allowed' } } })),
    ).toBe('The AI agents are not set up on this site (AI Gateway access was refused, 403: model not allowed).')
    expect(researchErrorMessage(Object.assign(new Error('secret details'), { status: 500 }))).toBe(
      'The AI service answered with an error (500). Please try again.',
    )
    expect(researchErrorMessage(new TypeError('fetch failed'))).toBe('The AI agents could not finish planning. Please try again.')
  })
})

describe('accuracy: no invented dated events, booking hints', () => {
  const withActs = (acts: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({
    ...TOKYO_ANSWERS.submit_attractions,
    activities: [...TOKYO_ANSWERS.submit_attractions.activities, ...acts],
    ...extra,
  })

  it('never schedules dated events: they become things to check', () => {
    const at = parseAttractions(
      withActs(
        [
          { name: 'FC Tokyo vs Kashima Antlers', category: 'ADVENTURE', district: 'Chofu', durationMinutes: 150, costPerPersonUsd: 40, outdoor: true },
          { name: 'Sumo tournament', category: 'ADVENTURE', district: 'Ryogoku', durationMinutes: 240, costPerPersonUsd: 60, outdoor: false },
          { name: 'Winter light show', category: 'NIGHTLIFE', district: 'Roppongi', durationMinutes: 60, costPerPersonUsd: 0, outdoor: true, dependsOnDate: true },
        ],
        { toCheck: [{ item: 'J.League home matches', how: 'The official J.League fixture list.' }, { item: 'bad' }] },
      ),
      'Tokyo',
    )
    const names = at.activities.map((a) => a.name)
    expect(names).not.toContain('FC Tokyo vs Kashima Antlers')
    expect(names).not.toContain('Sumo tournament')
    expect(names).not.toContain('Winter light show')
    expect(at.toCheck.map((c) => c.item)).toEqual(['FC Tokyo vs Kashima Antlers', 'Sumo tournament', 'Winter light show', 'J.League home matches'])
  })

  it('keeps booking tips for places that need tickets', () => {
    const at = parseAttractions(
      withActs([
        { name: 'Ghibli Museum', category: 'MUSEUM', district: 'Mitaka', durationMinutes: 120, costPerPersonUsd: 7, outdoor: false, bookAhead: true, bookingTip: 'Tickets go on sale monthly; book early.' },
        { name: 'Shinjuku Gyoen', category: 'NATURE', district: 'Shinjuku', durationMinutes: 90, costPerPersonUsd: 4, outdoor: true, bookAhead: true },
      ]),
      'Tokyo',
    )
    expect(at.activities.find((a) => a.name === 'Ghibli Museum')?.bookAhead).toBe('Tickets go on sale monthly; book early.')
    expect(at.activities.find((a) => a.name === 'Shinjuku Gyoen')?.bookAhead).toBe('Book tickets in advance.')
    expect(at.activities.find((a) => a.name === 'Senso-ji Temple')?.bookAhead).toBeUndefined()
  })

  it('tells the agents the accuracy rules', async () => {
    const llm = fakeLlm()
    await researchTrip({ ...prefs, customInterests: ['football'] }, llm)
    const prompt = llm.calls.find((c) => c.tool === 'submit_attractions')!.prompt
    expect(prompt).toMatch(/stadium tour/)
    expect(prompt).toMatch(/toCheck/)
  })

  it('carries the items to check into the plan’s checklist', async () => {
    const answers = { ...TOKYO_ANSWERS, submit_attractions: withActs([], { toCheck: [{ item: 'J.League home matches', how: 'The official J.League fixture list.' }] }) }
    const { world, events } = await researchTrip(prefs, fakeLlm(answers))
    const plan = planTrip(prefs, world, { dataSource: 'ai', priorEvents: events })
    const check = plan.checklist!.find((c) => c.kind === 'CHECK')
    expect(check?.title).toBe('Check: J.League home matches')
    expect(plan.checklist!.find((c) => c.kind === 'FLIGHT')?.detail).toMatch(/confirm the exact flight/)
    expect(plan.checklist!.find((c) => c.kind === 'DOCUMENTS')?.title).toMatch(/Japan/)
  })
})
