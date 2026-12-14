import { describe, expect, it } from 'vitest'
import { DESTINATIONS } from './data'
import {
  MAX_REPLAN_CYCLES,
  cheaperHotel,
  hasOverlaps,
  hotelFor,
  planTrip,
  rankFlights,
  scheduleDay,
  searchFlights,
  toHHMM,
  toMinutes,
} from './planner'
import { findOrigin } from './places'
import type { UserPreferences } from './types'

const prefs: UserPreferences = {
  originCode: 'TLV',
  destinationCode: 'BCN',
  departureDate: '2027-03-15',
  returnDate: '2027-03-20',
  numTravelers: 2,
  budgetCeilingUsd: 4000,
  travelerProfile: 'COUPLE',
  budgetStyle: 'MID_RANGE',
  flightClass: 'ECONOMY',
  pacePreference: 'MODERATE',
  interests: ['MUSEUM', 'FOOD_DRINK'],
  avoidActivities: [],
  mustVisit: ['Sagrada'],
}

const bcn = DESTINATIONS.find((d) => d.code === 'BCN')!
const from = (code: string) => findOrigin(code) ?? { code, city: code, utcOffsetHours: 0 }

describe('flights (FR-002)', () => {
  it('ranks deterministically and recommends exactly one option', () => {
    const { outbound } = searchFlights(bcn, from('TLV'), 2, 'ECONOMY')
    expect(outbound.filter((f) => f.isRecommended)).toHaveLength(1)
    expect(outbound[0].isRecommended).toBe(true)
    const scores = outbound.map((f) => f.compositeScore)
    expect([...scores].sort((a, b) => a - b)).toEqual(scores)
    expect(rankFlights([...outbound].reverse()).map((f) => f.id)).toEqual(outbound.map((f) => f.id))
  })

  it('scales price by travelers and cabin class', () => {
    const eco = searchFlights(bcn, from('TLV'), 2, 'ECONOMY').outbound[0]
    expect(eco.totalPriceUsd).toBe(eco.pricePerPersonUsd * 2)
    const biz = searchFlights(bcn, from('TLV'), 2, 'BUSINESS').outbound.find((f) => f.flightNumber === eco.flightNumber)!
    expect(biz.pricePerPersonUsd).toBeGreaterThan(eco.pricePerPersonUsd * 3)
  })

  it('returns nothing for an unknown origin', () => {
    expect(searchFlights(bcn, from('XXX'), 1, 'ECONOMY').outbound).toEqual([])
    expect(rankFlights([])).toEqual([])
  })

  it('marks overnight arrivals', () => {
    const { outbound } = searchFlights(bcn, from('JFK'), 1, 'ECONOMY')
    expect(outbound.find((f) => f.flightNumber === 'AA 100')!.arrivesNextDay).toBe(true)
  })
})

describe('hotels (FR-003)', () => {
  it('finds a cheaper hotel, falling back to a lower tier', () => {
    const lux = hotelFor(bcn, 'LUXURY', 0, 5)
    const cheaper = cheaperHotel(bcn, lux, 5)!
    expect(cheaper.nightlyRateUsd).toBeLessThan(lux.nightlyRateUsd)
    const cheapest = hotelFor(bcn, 'BACKPACKER', 1, 5)
    expect(cheaperHotel(bcn, cheapest, 5)).toBeNull()
  })
})

describe('scheduling (FR-004 / FR-006 temporal)', () => {
  it('converts times', () => {
    expect(toMinutes('09:30')).toBe(570)
    expect(toHHMM(1500)).toBe('01:00')
  })

  it('drops activities that do not fit before the end of the day', () => {
    const long = { name: 'Long', category: 'MUSEUM' as const, district: 'X', durationMinutes: 300, costPerPersonUsd: 0 }
    const { scheduled, dropped } = scheduleDay([long, long], 9 * 60, 15 * 60, new Set())
    expect(scheduled).toHaveLength(1)
    expect(dropped).toHaveLength(1)
  })
})

describe('planTrip (orchestrator)', () => {
  it('produces one plan per calendar day with no overlaps and honoured must-visit', () => {
    const plan = planTrip(prefs)
    expect(plan.days).toHaveLength(6)
    expect(plan.days.every((d) => !hasOverlaps(d))).toBe(true)
    const names = plan.days.flatMap((d) => d.activities.map((a) => a.activity.name))
    expect(names).toContain('Sagrada Família')
    expect(new Set(names).size).toBe(names.length) // no duplicates
    expect(plan.budget.kind).toBe('report')
  })

  it('keeps each full day in at most two neighbourhoods', () => {
    const plan = planTrip(prefs)
    for (const d of plan.days.filter((x) => x.dayType === 'FULL_DAY')) {
      expect(new Set(d.activities.map((a) => a.activity.district)).size).toBeLessThanOrEqual(2)
    }
  })

  it('never schedules avoided categories, and removes nightlife for families', () => {
    const plan = planTrip({ ...prefs, travelerProfile: 'FAMILY_WITH_KIDS', avoidActivities: ['BEACH'], mustVisit: [] })
    const cats = plan.days.flatMap((d) => d.activities.map((a) => a.activity.category))
    expect(cats).not.toContain('BEACH')
    expect(cats).not.toContain('NIGHTLIFE')
    expect(plan.conflicts.some((c) => c.id === 'PREF-KIDS')).toBe(true)
  })

  it('replans when over budget and logs every cycle', () => {
    const plan = planTrip({ ...prefs, budgetStyle: 'LUXURY', budgetCeilingUsd: 3500 })
    expect(plan.replanCycles).toBeGreaterThan(0)
    expect(plan.replanCycles).toBeLessThanOrEqual(MAX_REPLAN_CYCLES)
    expect(plan.conflicts.filter((c) => c.type === 'BUDGET').length).toBeGreaterThanOrEqual(plan.replanCycles)
    expect(plan.hotel.name).not.toBe('Hotel Arts Barcelona')
  })

  it('stops after the replanning limit and flags an impossible budget', () => {
    const plan = planTrip({ ...prefs, budgetCeilingUsd: 300 })
    expect(plan.replanCycles).toBe(MAX_REPLAN_CYCLES)
    expect(plan.budget.status).toBe('OVER_BUDGET')
    expect(plan.qualityFlags).toContain('OVER_BUDGET')
    expect(plan.conflicts.some((c) => c.status === 'UNRESOLVED')).toBe(true)
  })

  it('lists must-visit places that do not exist at the destination', () => {
    const plan = planTrip({ ...prefs, mustVisit: ['Eiffel Tower'] })
    expect(plan.unscheduledMustVisit).toEqual(['Eiffel Tower'])
    expect(plan.qualityFlags).toContain('UNSCHEDULED_MUST_VISIT')
  })

  it('keeps the arrival day free after an overnight flight', () => {
    const plan = planTrip({ ...prefs, originCode: 'JFK' })
    expect(plan.days[0].activities).toHaveLength(0)
  })

  it('works for every destination and origin', () => {
    for (const d of DESTINATIONS) {
      for (const o of ['TLV', 'JFK', 'LHR']) {
        const plan = planTrip({ ...prefs, originCode: o, destinationCode: d.code, mustVisit: [], pacePreference: 'PACKED' })
        expect(plan.days.length).toBe(6)
        expect(plan.events.length).toBeGreaterThan(4)
      }
    }
  })

  it('throws on cities without sample data, pointing to sign-in', () => {
    expect(() => planTrip({ ...prefs, destinationCode: 'Tokyo' })).toThrow(/Sign in/)
    expect(() => planTrip({ ...prefs, originCode: 'Berlin' })).toThrow(/Sign in/)
  })

  it('accepts city names, codes and aliases for the sample cities', () => {
    for (const [o, d] of [['Tel Aviv', 'Barcelona'], ['tlv', 'bcn'], ['תל אביב', 'ברצלונה'], ['  new york ', 'PARIS']]) {
      const plan = planTrip({ ...prefs, originCode: o, destinationCode: d, mustVisit: [] })
      expect(plan.dataSource).toBe('sample')
      expect(plan.days.length).toBe(6)
    }
  })

  it('plans over a world it is given and puts the research events first', () => {
    const world = { origin: { code: 'XYZ', city: 'Testville', utcOffsetHours: 0 }, dest: { ...bcn, flights: { XYZ: bcn.flights.TLV } } }
    const plan = planTrip({ ...prefs, originCode: 'Testville' }, world, {
      dataSource: 'ai',
      priorEvents: [{ agent: 'Flights & Hotels', message: 'researched', tone: 'info' }],
    })
    expect(plan.originName).toBe('Testville')
    expect(plan.outbound.from).toBe('XYZ')
    expect(plan.dataSource).toBe('ai')
    expect(plan.events[0].message).toBe('researched')
  })

  it('refuses a world with no flights from the origin', () => {
    const world = { origin: { code: 'XYZ', city: 'Testville', utcOffsetHours: 0 }, dest: bcn }
    expect(() => planTrip(prefs, world)).toThrow(/No flights/)
  })
})

describe('realism rules', () => {
  it('numbers the return flight one above the outbound', async () => {
    const { returnFlightNumber } = await import('./planner')
    expect(returnFlightNumber('VY 7845')).toBe('VY 7846')
  })

  it('respects opening-hour rules: outdoors before 17:30, museums before 16:00, nightlife after 19:00', () => {
    for (const d of DESTINATIONS) {
      const plan = planTrip({ ...prefs, destinationCode: d.code, mustVisit: [], pacePreference: 'PACKED', budgetCeilingUsd: 20000 })
      for (const day of plan.days)
        for (const a of day.activities)
          {
            if (a.activity.weatherDependent) expect(toMinutes(a.start)).toBeLessThanOrEqual(17 * 60 + 30)
            if (a.activity.category === 'MUSEUM') expect(toMinutes(a.start)).toBeLessThanOrEqual(16 * 60)
            if (a.activity.category === 'NIGHTLIFE') expect(toMinutes(a.start)).toBeGreaterThanOrEqual(19 * 60)
          }
    }
  })
})
