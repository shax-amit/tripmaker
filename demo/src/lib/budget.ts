// TypeScript port of `calculate_budget_variance` (Tools_and_APIs.md §4.1).
// Deterministic: the demo never lets "AI" do arithmetic, same as the real system (ADR-003).

import type { BudgetAuditReport, BudgetLineItem, BudgetViolationAlert } from './types'

export interface BudgetInput {
  budgetCeilingUsd: number
  contingencyPct?: number
  outboundFlightUsd: number
  returnFlightUsd: number
  hotelUsd: number
  activitiesUsd: number
  mealsUsd: number
  localTransportUsd: number
  miscUsd?: number
  replanCycle?: number
}

export const DEFAULT_CONTINGENCY_PCT = 0.1
export const LOW_BUFFER_PCT = 0.05

const round2 = (n: number) => Math.round(n * 100) / 100
const round1 = (n: number) => Math.round(n * 10) / 10

export function calculateBudgetVariance(input: BudgetInput): BudgetAuditReport | BudgetViolationAlert {
  const contingencyPct = input.contingencyPct ?? DEFAULT_CONTINGENCY_PCT
  if (input.budgetCeilingUsd <= 0) throw new Error('budgetCeilingUsd must be > 0')
  if (contingencyPct < 0 || contingencyPct >= 1) throw new Error('contingencyPct must be in [0, 1)')

  const raw: [string, string, number][] = [
    ['FLIGHTS_OUTBOUND', 'Outbound flight (all travelers)', input.outboundFlightUsd],
    ['FLIGHTS_RETURN', 'Return flight (all travelers)', input.returnFlightUsd],
    ['ACCOMMODATION', 'Hotel (full stay)', input.hotelUsd],
    ['ACTIVITIES', 'Attractions and entrance fees', input.activitiesUsd],
    ['MEALS', 'Meals and dining', input.mealsUsd],
    ['LOCAL_TRANSPORT', 'Metro, bus and taxi', input.localTransportUsd],
    ['MISC', 'Tips and small extras', input.miscUsd ?? 0],
  ]
  for (const [cat, , amount] of raw) {
    if (amount < 0) throw new Error(`${cat} cannot be negative`)
  }

  const total = round2(raw.reduce((s, [, , a]) => s + a, 0))
  const lineItems: BudgetLineItem[] = raw.map(([category, description, amount]) => ({
    category,
    description,
    amountUsd: round2(amount),
    percentageOfTotal: total > 0 ? round1((amount / total) * 100) : 0,
  }))

  const ceiling = input.budgetCeilingUsd
  if (total > ceiling) {
    const top = [...lineItems].sort((a, b) => b.amountUsd - a.amountUsd).slice(0, 2)
    return {
      kind: 'violation',
      overageUsd: round2(total - ceiling),
      topCostDrivers: top.map((i) => ({ category: i.category, costUsd: i.amountUsd, percentage: i.percentageOfTotal })),
      replanCycle: input.replanCycle ?? 0,
      lineItems,
      totalSpentUsd: total,
      budgetCeilingUsd: ceiling,
      status: 'OVER_BUDGET',
    }
  }

  const contingency = round2(ceiling * contingencyPct)
  const usable = round2(ceiling - contingency)
  const remaining = round2(ceiling - total)
  return {
    kind: 'report',
    budgetCeilingUsd: ceiling,
    contingencyBufferUsd: contingency,
    usableBudgetUsd: usable,
    lineItems,
    totalSpentUsd: total,
    remainingBudgetUsd: remaining,
    contingencyUsedUsd: Math.max(0, round2(total - usable)),
    status: remaining < round2(ceiling * LOW_BUFFER_PCT) ? 'LOW_BUFFER' : 'OK',
  }
}
