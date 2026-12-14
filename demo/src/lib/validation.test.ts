import { describe, expect, it } from 'vitest'
import { addDays, daysBetween, labelCategory, validatePreferences } from './validation'
import type { UserPreferences } from './types'

const NOW = new Date('2027-03-01T10:00:00Z')

const valid: UserPreferences = {
  originCode: 'TLV',
  destinationCode: 'BCN',
  departureDate: '2027-03-15',
  returnDate: '2027-03-20',
  numTravelers: 2,
  budgetCeilingUsd: 3500,
  travelerProfile: 'COUPLE',
  budgetStyle: 'MID_RANGE',
  flightClass: 'ECONOMY',
  pacePreference: 'MODERATE',
  interests: ['MUSEUM'],
  avoidActivities: [],
  mustVisit: [],
}

describe('validatePreferences (FR-001)', () => {
  it('accepts a valid request', () => {
    expect(validatePreferences(valid, NOW)).toEqual({})
  })

  it('rejects departure less than 3 days away', () => {
    const e = validatePreferences({ ...valid, departureDate: '2027-03-03' }, NOW)
    expect(e.departureDate).toMatch(/3 days/)
  })

  it('accepts departure exactly 3 days away', () => {
    expect(validatePreferences({ ...valid, departureDate: '2027-03-04' }, NOW).departureDate).toBeUndefined()
  })

  it('rejects return on or before departure', () => {
    expect(validatePreferences({ ...valid, returnDate: '2027-03-15' }, NOW).returnDate).toMatch(/after departure/)
  })

  it('rejects trips longer than the demo limit', () => {
    expect(validatePreferences({ ...valid, returnDate: '2027-04-15' }, NOW).returnDate).toMatch(/up to/)
  })

  it('rejects identical origin and destination, ignoring case, spaces and accents', () => {
    expect(validatePreferences({ ...valid, destinationCode: 'TLV' }, NOW).destinationCode).toMatch(/different/)
    expect(validatePreferences({ ...valid, originCode: 'São Paulo', destinationCode: ' sao  paulo ' }, NOW).destinationCode).toMatch(/different/)
  })

  it('accepts any city typed by hand, up to 80 characters', () => {
    expect(validatePreferences({ ...valid, originCode: 'Haifa', destinationCode: 'טוקיו' }, NOW)).toEqual({})
    expect(validatePreferences({ ...valid, destinationCode: 'x'.repeat(81) }, NOW).destinationCode).toMatch(/80/)
    expect(validatePreferences({ ...valid, originCode: '   ' }, NOW).originCode).toMatch(/flying from/)
  })

  it('rejects missing fields, bad traveler counts and non-positive budgets', () => {
    const e = validatePreferences(
      { ...valid, originCode: '', destinationCode: '', departureDate: '', returnDate: 'x', numTravelers: 0, budgetCeilingUsd: 0 },
      NOW,
    )
    expect(Object.keys(e).sort()).toEqual(
      ['budgetCeilingUsd', 'departureDate', 'destinationCode', 'numTravelers', 'originCode', 'returnDate'].sort(),
    )
  })

  it('flags interests that are also avoided', () => {
    const e = validatePreferences({ ...valid, interests: ['NIGHTLIFE'], avoidActivities: ['NIGHTLIFE'] }, NOW)
    expect(e.avoidActivities).toContain('Nightlife')
  })
})

describe('date helpers', () => {
  it('adds days and counts nights', () => {
    expect(addDays('2027-02-27', 3)).toBe('2027-03-02')
    expect(daysBetween('2027-03-15', '2027-03-20')).toBe(5)
    expect(Number.isNaN(daysBetween('bad', '2027-03-20'))).toBe(true)
    expect(() => addDays('bad', 1)).toThrow()
  })

  it('labels categories for people', () => {
    expect(labelCategory('FOOD_DRINK')).toBe('Food & drink')
    expect(labelCategory('UNKNOWN')).toBe('UNKNOWN')
  })
})
