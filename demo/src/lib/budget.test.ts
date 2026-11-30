import { describe, expect, it } from 'vitest'
import { calculateBudgetVariance } from './budget'

const base = {
  budgetCeilingUsd: 3500,
  outboundFlightUsd: 840,
  returnFlightUsd: 770,
  hotelUsd: 1170,
  activitiesUsd: 230,
  mealsUsd: 280,
  localTransportUsd: 120,
  miscUsd: 57,
}

describe('calculateBudgetVariance (FR-005)', () => {
  it('reports LOW_BUFFER when less than 5% of the ceiling remains (PRD §6.3 numbers)', () => {
    const r = calculateBudgetVariance(base)
    expect(r.kind).toBe('report')
    if (r.kind !== 'report') return
    expect(r.totalSpentUsd).toBe(3467)
    expect(r.remainingBudgetUsd).toBe(33)
    expect(r.contingencyBufferUsd).toBe(350)
    expect(r.usableBudgetUsd).toBe(3150)
    expect(r.contingencyUsedUsd).toBe(317)
    expect(r.status).toBe('LOW_BUFFER')
  })

  it('reports OK when comfortably within budget', () => {
    const r = calculateBudgetVariance({ ...base, budgetCeilingUsd: 5000 })
    expect(r.status).toBe('OK')
    if (r.kind === 'report') expect(r.contingencyUsedUsd).toBe(0)
  })

  it('returns a violation with the top two cost drivers when over the ceiling', () => {
    const r = calculateBudgetVariance({ ...base, budgetCeilingUsd: 3000, replanCycle: 2 })
    expect(r.kind).toBe('violation')
    if (r.kind !== 'violation') return
    expect(r.overageUsd).toBe(467)
    expect(r.replanCycle).toBe(2)
    expect(r.topCostDrivers.map((d) => d.category)).toEqual(['ACCOMMODATION', 'FLIGHTS_OUTBOUND'])
  })

  it('line-item percentages add up to ~100%', () => {
    const r = calculateBudgetVariance(base)
    const sum = r.lineItems.reduce((s, i) => s + i.percentageOfTotal, 0)
    expect(sum).toBeGreaterThan(99.5)
    expect(sum).toBeLessThan(100.5)
  })

  it('handles an all-zero plan without dividing by zero', () => {
    const r = calculateBudgetVariance({
      budgetCeilingUsd: 100,
      outboundFlightUsd: 0,
      returnFlightUsd: 0,
      hotelUsd: 0,
      activitiesUsd: 0,
      mealsUsd: 0,
      localTransportUsd: 0,
    })
    expect(r.status).toBe('OK')
    expect(r.lineItems.every((i) => i.percentageOfTotal === 0)).toBe(true)
  })

  it('rejects invalid inputs', () => {
    expect(() => calculateBudgetVariance({ ...base, budgetCeilingUsd: 0 })).toThrow()
    expect(() => calculateBudgetVariance({ ...base, contingencyPct: 1 })).toThrow()
    expect(() => calculateBudgetVariance({ ...base, hotelUsd: -1 })).toThrow()
  })
})
