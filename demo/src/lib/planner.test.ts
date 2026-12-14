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

describe('fixed events and own interests', () => {
  const base = { ...prefs, mustVisit: [], pacePreference: 'PACKED' as const, budgetCeilingUsd: 20000 }
  const wedding = { title: 'Wedding', date: '2027-03-17', start: '17:00', end: '23:30', location: 'Masia' }

  it('keeps the event’s time free, shows it on its day, and skips dinner that evening', () => {
    const plan = planTrip({ ...base, fixedEvents: [wedding] })
    const day = plan.days.find((d) => d.date === wedding.date)!
    expect(day.fixedEvents).toEqual([wedding])
    const blockedFrom = toMinutes(wedding.start) - 60
    const blockedTo = toMinutes(wedding.end) + 30
    for (const a of day.activities) expect(toMinutes(a.end) <= blockedFrom || toMinutes(a.start) >= blockedTo).toBe(true)
    expect(day.meals.map((m) => m.type)).toEqual(['LUNCH'])
    expect(plan.events.some((e) => /Fixed event: Wedding/.test(e.message))).toBe(true)
  })

  it('moves an activity past a blocked time instead of overlapping it', () => {
    const act = { name: 'Museum', category: 'MUSEUM' as const, district: 'X', durationMinutes: 120, costPerPersonUsd: 0 }
    const { scheduled } = scheduleDay([act], 9 * 60, 23 * 60, new Set(), [{ start: 9 * 60, end: 11 * 60 }])
    expect(scheduled[0].start).toBe('11:00')
  })

  it('picks a flight that lands in time for an event on the first day', () => {
    const plan = planTrip({ ...base, departureDate: '2027-03-15', fixedEvents: [{ ...wedding, date: '2027-03-15', start: '18:00' }] })
    expect(toMinutes(plan.outbound.arriveTime) + 120).toBeLessThanOrEqual(18 * 60)
    expect(plan.conflicts.some((c) => c.id === 'EVENT-ARRIVAL')).toBe(false)
  })

  it('reports an event no flight can reach in time', () => {
    const plan = planTrip({ ...base, fixedEvents: [{ ...wedding, date: '2027-03-15', start: '08:00', end: '09:00' }] })
    const c = plan.conflicts.find((x) => x.id === 'EVENT-ARRIVAL')
    expect(c?.status).toBe('UNRESOLVED')
  })

  it('picks a return flight after an event on the last day', () => {
    const plan = planTrip({ ...base, fixedEvents: [{ ...wedding, date: '2027-03-20', start: '10:00', end: '13:00' }] })
    expect(toMinutes(plan.inbound.departTime) - 180).toBeGreaterThanOrEqual(13 * 60)
  })

  it('favours activities found for the user’s own interests', () => {
    const world = {
      origin: { code: 'TLV', city: 'Tel Aviv', utcOffsetHours: 2 },
      dest: { ...bcn, activities: [...bcn.activities, { name: 'Jamboree jazz club', category: 'NIGHTLIFE' as const, district: 'Gothic Quarter', durationMinutes: 120, costPerPersonUsd: 20, interest: 'Jazz' }] },
    }
    const plan = planTrip({ ...prefs, mustVisit: [], customInterests: ['jazz'], budgetCeilingUsd: 20000 }, world)
    const names = plan.days.flatMap((d) => d.activities.map((a) => a.activity.name))
    expect(names).toContain('Jamboree jazz club')
  })
})

describe('checklist: what to book before you go', () => {
  it('lists flights, hotel, timed tickets, fixed events and documents', () => {
    const plan = planTrip({
      ...prefs,
      mustVisit: ['Sagrada'],
      budgetCeilingUsd: 20000,
      fixedEvents: [{ title: 'Wedding', date: '2027-03-17', start: '18:00', end: '23:00', location: 'Masia' }],
    })
    const kinds = plan.checklist!.map((c) => c.kind)
    expect(kinds.slice(0, 2)).toEqual(['FLIGHT', 'HOTEL'])
    expect(kinds).toContain('EVENT')
    expect(kinds.at(-1)).toBe('DOCUMENTS')
    const tickets = plan.checklist!.find((c) => c.title === 'Tickets: Sagrada Família')
    expect(tickets?.detail).toMatch(/Timed-entry tickets/)
    expect(plan.checklist!.find((c) => c.kind === 'EVENT')?.detail).toMatch(/to Masia and back/)
    expect(plan.checklist!.find((c) => c.kind === 'FLIGHT')?.detail).not.toMatch(/AI agents/) // sample data: no AI disclaimer
    expect(plan.events.some((e) => /things to book or check/.test(e.message))).toBe(true)
  })
})
