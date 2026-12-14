// The planning pipeline: flight ranking, hotel choice, daily routes, budget audit and replanning,
// following the rules in PRD.md §4 and Architecture.md §3–4. It is plain, deterministic code.
// What it plans over (flights, hotels, attractions) comes either from the static sample data
// (browser demo) or from the AI agents on the server (server/agents.ts), as a TripWorld.

import { CLASS_MULTIPLIER, STYLE_ORDER } from './data'
import type { Destination } from './data'
import { listOr, sampleWorld, SAMPLE_DESTINATIONS, SAMPLE_ORIGINS } from './places'
import type { Place, TripWorld } from './places'
import { calculateBudgetVariance } from './budget'
import { addDays, daysBetween, labelCategory } from './validation'
import type {
  Activity,
  AgentEvent,
  AgentName,
  BudgetStyle,
  ConflictEntry,
  DailyPlan,
  FinalTripPlan,
  ChecklistItem,
  FixedEvent,
  FlightOption,
  HotelOption,
  Meal,
  ScheduledActivity,
  TimeSlot,
  UserPreferences,
} from './types'

export const MAX_REPLAN_CYCLES = 3
export const DAY_END_MINUTES = 23 * 60 + 30
const TRANSIT_GAP_MINUTES = 30
const LATEST_OUTDOOR_START = 17 * 60 + 30 // parks and viewpoints are not scheduled in the dark
const LATEST_MUSEUM_START = 16 * 60 // most museums close around 18:00
const EARLIEST_NIGHTLIFE_START = 19 * 60

/** Latest sensible start time for an activity, by its kind. */
export function latestStart(a: Activity): number {
  if (a.weatherDependent) return LATEST_OUTDOOR_START
  if (a.category === 'MUSEUM') return LATEST_MUSEUM_START
  return DAY_END_MINUTES
}

// ---------- time helpers ----------
export const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}
export const toHHMM = (mins: number) => {
  const m = ((mins % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

// ---------- flights ----------
export function rankFlights(options: FlightOption[]): FlightOption[] {
  if (options.length === 0) return []
  const prices = options.map((o) => o.pricePerPersonUsd)
  const durs = options.map((o) => o.durationMinutes)
  const [minP, maxP, minD, maxD] = [Math.min(...prices), Math.max(...prices), Math.min(...durs), Math.max(...durs)]
  const scored = options.map((o) => {
    const np = (o.pricePerPersonUsd - minP) / (maxP - minP + 0.01)
    const nd = (o.durationMinutes - minD) / (maxD - minD + 0.01)
    return { ...o, compositeScore: 0.5 * np + 0.3 * nd + 0.2 * o.numStops * 0.1, isRecommended: false }
  })
  scored.sort((a, b) => a.compositeScore - b.compositeScore || a.id.localeCompare(b.id))
  scored[0].isRecommended = true
  return scored
}

const RETURN_DEPARTURES = ['16:20', '11:05', '19:40']

/** Airlines usually number the return leg one above the outbound (VY 7845 → VY 7846). */
export function returnFlightNumber(outbound: string): string {
  return outbound.replace(/(\d+)$/, (n) => String(Number(n) + 1))
}

export function searchFlights(
  dest: Destination,
  origin: Place,
  travelers: number,
  flightClass: keyof typeof CLASS_MULTIPLIER,
): { outbound: FlightOption[]; inbound: FlightOption[] } {
  const originCode = origin.code
  const seeds = dest.flights[originCode] ?? []
  const shift = dest.utcOffsetHours - origin.utcOffsetHours
  const mult = CLASS_MULTIPLIER[flightClass]
  const build = (leg: 'out' | 'in'): FlightOption[] =>
    seeds.map((s, i) => {
      const depart = leg === 'out' ? s.depart : RETURN_DEPARTURES[i % RETURN_DEPARTURES.length]
      const arriveAbs = toMinutes(depart) + s.durationMinutes + (leg === 'out' ? shift : -shift) * 60
      const pp = Math.round(s.basePriceUsd * mult * (leg === 'in' ? 0.94 : 1))
      return {
        id: `${leg}-${i}`,
        carrier: s.carrier,
        flightNumber: leg === 'out' ? s.number : returnFlightNumber(s.number),
        from: leg === 'out' ? originCode : dest.code,
        to: leg === 'out' ? dest.code : originCode,
        departTime: depart,
        arriveTime: toHHMM(arriveAbs),
        arrivesNextDay: arriveAbs >= 1440,
        durationMinutes: s.durationMinutes,
        numStops: s.stops,
        pricePerPersonUsd: pp,
        totalPriceUsd: pp * travelers,
        compositeScore: 0,
        isRecommended: false,
      }
    })
  return { outbound: rankFlights(build('out')), inbound: rankFlights(build('in')) }
}

// ---------- hotels ----------
export function hotelFor(dest: Destination, style: BudgetStyle, index: number, nights: number): HotelOption {
  const seed = dest.hotels[style][index]
  return {
    id: `${style}-${index}`,
    name: seed.name,
    district: seed.district,
    stars: seed.stars,
    nightlyRateUsd: seed.nightlyRateUsd,
    totalCostUsd: seed.nightlyRateUsd * nights,
    numNights: nights,
    distanceToCenterKm: seed.distanceToCenterKm,
  }
}

/** Next cheaper hotel: the alternative in the same tier if it is cheaper, otherwise the tier below. */
export function cheaperHotel(dest: Destination, current: HotelOption, nights: number): HotelOption | null {
  const [style, idxStr] = current.id.split('-') as [BudgetStyle, string]
  const candidates: HotelOption[] = []
  for (let t = STYLE_ORDER.indexOf(style); t >= 0; t--) {
    const tier = STYLE_ORDER[t]
    dest.hotels[tier].forEach((_, i) => {
      if (tier === style && String(i) === idxStr) return
      candidates.push(hotelFor(dest, tier, i, nights))
    })
  }
  const cheaper = candidates
    .filter((h) => h.nightlyRateUsd < current.nightlyRateUsd)
    .sort((a, b) => b.nightlyRateUsd - a.nightlyRateUsd)
  return cheaper[0] ?? null
}

// ---------- attractions & routes ----------
const ACTIVITIES_PER_DAY = { RELAXED: 2, MODERATE: 3, PACKED: 4 } as const
const MEAL_FACTOR: Record<BudgetStyle, number> = { BACKPACKER: 0.6, MID_RANGE: 1, LUXURY: 1.6, ULTRA_LUXURY: 2.4 }

function slotFor(startMin: number): TimeSlot {
  if (startMin < 12 * 60) return 'MORNING'
  if (startMin < 18 * 60) return 'AFTERNOON'
  return 'EVENING'
}

// ---------- fixed events ----------
export const EVENT_LEAD_MINUTES = 60 // to get ready and travel to the event
export const EVENT_TAIL_MINUTES = 30 // to leave it

export interface Interval {
  start: number
  end: number
}

export const eventsOn = (prefs: UserPreferences, date: string): FixedEvent[] =>
  (prefs.fixedEvents ?? []).filter((e) => e.date === date).sort((a, b) => a.start.localeCompare(b.start))

/** The time an event takes out of the day, including getting there and back. */
export const blockedBy = (e: FixedEvent): Interval => ({
  start: toMinutes(e.start) - EVENT_LEAD_MINUTES,
  end: toMinutes(e.end) + EVENT_TAIL_MINUTES,
})

const overlaps = (a: Interval, b: Interval) => a.start < b.end && b.start < a.end

/** Schedule activities back-to-back with transit gaps, around blocked times; returns what fits and what was dropped. */
export function scheduleDay(
  acts: Activity[],
  firstStart: number,
  dayEnd: number,
  mustVisit: Set<string>,
  blocked: Interval[] = [],
): { scheduled: ScheduledActivity[]; dropped: Activity[] } {
  const anchors = [9 * 60 + 30, 14 * 60, 19 * 60 + 30]
  const scheduled: ScheduledActivity[] = []
  const dropped: Activity[] = []
  let cursor = firstStart
  acts.forEach((a, i) => {
    const anchor = anchors.find((t) => t >= cursor) ?? cursor
    let start = i === 0 ? Math.max(firstStart, anchor) : Math.max(cursor, Math.min(anchor, cursor + 60))
    if (a.category === 'NIGHTLIFE') start = Math.max(start, EARLIEST_NIGHTLIFE_START)
    // move past any fixed event it would run into
    for (let hit = blocked.find((b) => overlaps(b, { start, end: start + a.durationMinutes })); hit; ) {
      start = hit.end
      hit = blocked.find((b) => overlaps(b, { start, end: start + a.durationMinutes }))
    }
    const end = start + a.durationMinutes
    if (end > dayEnd || start > latestStart(a)) {
      dropped.push(a)
      return
    }
    scheduled.push({ slot: slotFor(start), start: toHHMM(start), end: toHHMM(end), activity: a, isMustVisit: mustVisit.has(a.name) })
    cursor = end + TRANSIT_GAP_MINUTES
  })
  return { scheduled, dropped }
}

export function hasOverlaps(day: DailyPlan): boolean {
  const sorted = [...day.activities].sort((a, b) => toMinutes(a.start) - toMinutes(b.start))
  return sorted.some((a, i) => i > 0 && toMinutes(a.start) < toMinutes(sorted[i - 1].end))
}

interface RoutePlan {
  days: DailyPlan[]
  unscheduledMustVisit: string[]
  conflicts: ConflictEntry[]
  notes: string[]
}

export function planRoutes(
  dest: Destination,
  prefs: UserPreferences,
  outbound: FlightOption,
  inbound: FlightOption,
  excluded: Set<string> = new Set(),
): RoutePlan {
  const nights = daysBetween(prefs.departureDate, prefs.returnDate)
  const conflicts: ConflictEntry[] = []
  const notes: string[] = []
  const avoid = new Set(prefs.avoidActivities)
  if (prefs.travelerProfile === 'FAMILY_WITH_KIDS' && !avoid.has('NIGHTLIFE')) {
    avoid.add('NIGHTLIFE')
    conflicts.push({
      id: 'PREF-KIDS',
      type: 'PREFERENCE',
      description: 'Nightlife is not suitable for a family with kids.',
      resolution: 'Nightlife activities were excluded from the plan.',
      status: 'RESOLVED',
    })
  }

  // must-visit matching
  const mustVisitNames = new Set<string>()
  const unscheduledMustVisit: string[] = []
  for (const wanted of prefs.mustVisit) {
    const w = wanted.toLowerCase().trim()
    const hit =
      dest.activities.find((a) => a.name.toLowerCase().includes(w)) ??
      dest.activities.find((a) => (a.aliases ?? []).some((x) => x.toLowerCase().trim() === w))
    if (hit) mustVisitNames.add(hit.name)
    else {
      unscheduledMustVisit.push(wanted)
      conflicts.push({
        id: `MV-${unscheduledMustVisit.length}`,
        type: 'PREFERENCE',
        description: `“${wanted}” was not found among ${dest.city} attractions.`,
        resolution: 'Listed as unscheduled; please check the name.',
        status: 'UNRESOLVED',
      })
    }
  }

  const pool = dest.activities.filter(
    (a) => mustVisitNames.has(a.name) || (!avoid.has(a.category) && !excluded.has(a.name)),
  )
  const custom = new Set((prefs.customInterests ?? []).map((c) => c.trim().toLowerCase()))
  const score = (a: Activity) =>
    (mustVisitNames.has(a.name) ? 100 : 0) +
    (prefs.interests.includes(a.category) ? 10 : 0) +
    (a.interest && custom.has(a.interest.trim().toLowerCase()) ? 12 : 0) -
    a.costPerPersonUsd / 100

  // geographic clustering: one district per full day, best districts first
  const byDistrict = new Map<string, Activity[]>()
  for (const a of pool) byDistrict.set(a.district, [...(byDistrict.get(a.district) ?? []), a])
  for (const list of byDistrict.values()) list.sort((x, y) => score(y) - score(x))
  const districts = [...byDistrict.keys()].sort(
    (x, y) =>
      byDistrict.get(y)!.reduce((s, a) => s + score(a), 0) - byDistrict.get(x)!.reduce((s, a) => s + score(a), 0),
  )

  const perDay = ACTIVITIES_PER_DAY[prefs.pacePreference]
  const used = new Set<string>()
  let firstStartOfDay = 0
  const takeFrom = (district: string, n: number, eveningOnly = false) => {
    const picked = (byDistrict.get(district) ?? [])
      .filter((a) => !used.has(a.name) && !(eveningOnly && latestStart(a) < firstStartOfDay))
      .slice(0, n)
    picked.forEach((a) => used.add(a.name))
    return picked
  }

  const mealFactor = MEAL_FACTOR[prefs.budgetStyle]
  let mealIdx = 0
  const nextMeal = (type: Meal['type']): Meal => {
    const m = dest.meals[mealIdx++ % dest.meals.length]
    return { type, name: m.name, cuisine: m.cuisine, costPerPersonUsd: Math.round(m.costPerPersonUsd * mealFactor) }
  }

  const days: DailyPlan[] = []
  let districtIdx = 0
  for (let d = 0; d <= nights; d++) {
    const date = addDays(prefs.departureDate, d)
    const dayType = d === 0 ? 'ARRIVAL' : d === nights ? 'DEPARTURE' : 'FULL_DAY'
    let firstStart = 9 * 60
    let dayEnd = DAY_END_MINUTES
    let count: number = perDay
    if (dayType === 'ARRIVAL') {
      if (outbound.arrivesNextDay) {
        count = 0
        notes.push(`Day 1: the outbound flight lands after midnight, so the day is kept free.`)
      } else {
        firstStart = toMinutes(outbound.arriveTime) + 120 // transfer + hotel check-in
        count = Math.max(0, Math.min(perDay - 1, Math.floor((DAY_END_MINUTES - firstStart) / 180)))
      }
    } else if (dayType === 'DEPARTURE') {
      dayEnd = toMinutes(inbound.departTime) - 180 // be at the airport 3 hours before
      count = dayEnd - firstStart >= 90 ? 1 : 0
    }

    const dayEvents = eventsOn(prefs, date)
    const blocked = dayEvents.map(blockedBy)
    const blockedMinutes = blocked.reduce((sum, b) => sum + Math.max(0, Math.min(b.end, dayEnd) - Math.max(b.start, firstStart)), 0)
    if (blockedMinutes > 0) count = Math.max(0, count - Math.round(blockedMinutes / 180))

    const district = districts[districtIdx % Math.max(1, districts.length)] ?? dest.city
    let acts: Activity[] = []
    if (count > 0 && districts.length > 0) {
      firstStartOfDay = firstStart
      const eveningOnly = firstStart > LATEST_MUSEUM_START
      acts = takeFrom(district, count, eveningOnly)
      // top up from the next district if this one ran out (keeps travel short: adjacent in ranking)
      let extra = 1
      while (acts.length < count && extra < districts.length) {
        acts = acts.concat(takeFrom(districts[(districtIdx + extra) % districts.length], count - acts.length, eveningOnly))
        extra++
      }
      districtIdx++
    }
    // longer activities first in the morning, nightlife last
    acts.sort((a, b) => Number(a.category === 'NIGHTLIFE') - Number(b.category === 'NIGHTLIFE'))

    const { scheduled, dropped } = scheduleDay(acts, firstStart, dayEnd, mustVisitNames, blocked)
    for (const a of dropped) {
      used.delete(a.name)
      conflicts.push({
        id: `TIME-${d + 1}-${conflicts.length}`,
        type: 'TEMPORAL',
        description: a.durationMinutes + firstStart <= dayEnd
          ? `Day ${d + 1}: “${a.name}” would start after it closes or gets dark.`
          : `Day ${d + 1}: “${a.name}” did not fit before ${toHHMM(dayEnd)}.`,
        resolution: 'Removed from this day; it may be scheduled on another day.',
        status: 'RESOLVED',
      })
    }

    // no restaurant meal while a fixed event covers lunch or dinner time (a wedding feeds its guests)
    const busy = (from: number, to: number) => dayEvents.some((e) => overlaps({ start: toMinutes(e.start), end: toMinutes(e.end) }, { start: from, end: to }))
    const lunchFree = !busy(12 * 60 + 30, 13 * 60 + 30)
    const dinnerFree = !busy(19 * 60 + 30, 20 * 60 + 30)
    const meals: Meal[] = []
    if (dayType === 'FULL_DAY') {
      if (lunchFree) meals.push(nextMeal('LUNCH'))
      if (dinnerFree) meals.push(nextMeal('DINNER'))
    }
    if (dayType === 'ARRIVAL' && !outbound.arrivesNextDay && dinnerFree) meals.push(nextMeal('DINNER'))
    if (dayType === 'DEPARTURE' && toMinutes(inbound.departTime) >= 15 * 60 && lunchFree) meals.push(nextMeal('LUNCH'))

    const t = prefs.numTravelers
    const activityCost = scheduled.reduce((s, x) => s + x.activity.costPerPersonUsd, 0) * t
    const mealCost = meals.reduce((s, m) => s + m.costPerPersonUsd, 0) * t
    const transportCost = (dayType === 'FULL_DAY' ? dest.localTransportPerPersonPerDayUsd : 25) * t // 25 = airport transfer
    const touchesWeather = scheduled.some((s) => s.activity.weatherDependent)
    days.push({
      dayNumber: d + 1,
      date,
      dayType,
      district: scheduled[0]?.activity.district ?? (dayType === 'FULL_DAY' ? district : '—'),
      activities: scheduled,
      meals,
      activityCostUsd: activityCost,
      mealCostUsd: mealCost,
      transportCostUsd: transportCost,
      totalCostUsd: activityCost + mealCost + transportCost,
      weatherNote:
        touchesWeather && /rain/i.test(dest.weather)
          ? `${dest.weather}. Outdoor stops may need a backup plan.`
          : dest.weather,
      ...(dayEvents.length ? { fixedEvents: dayEvents } : {}),
    })
  }

  // must-visit that never made it onto a day
  for (const name of mustVisitNames) {
    if (!days.some((day) => day.activities.some((a) => a.activity.name === name))) {
      unscheduledMustVisit.push(name)
      conflicts.push({
        id: `MV-${name}`,
        type: 'TEMPORAL',
        description: `“${name}” could not be fitted into the available days.`,
        resolution: 'Listed as unscheduled. A longer trip or faster pace would fit it.',
        status: 'UNRESOLVED',
      })
    }
  }
  return { days, unscheduledMustVisit, conflicts, notes }
}

// ---------- orchestrator ----------
/** The sample world for a trip, or an error that explains which cities the browser demo knows. */
export function resolveSampleWorld(prefs: UserPreferences): TripWorld {
  const world = sampleWorld(prefs.originCode, prefs.destinationCode)
  if (world) return world
  throw new Error(
    `The demo without sign-in only has sample data for trips from ${listOr(SAMPLE_ORIGINS)} to ${listOr(SAMPLE_DESTINATIONS)}. ` +
      'Sign in to plan a trip to any city with the AI agents.',
  )
}

function costsOf(prefs: UserPreferences, outbound: FlightOption, inbound: FlightOption, hotel: HotelOption, days: DailyPlan[], replanCycle: number) {
  const nights = hotel.numNights
  return calculateBudgetVariance({
    budgetCeilingUsd: prefs.budgetCeilingUsd,
    outboundFlightUsd: outbound.totalPriceUsd,
    returnFlightUsd: inbound.totalPriceUsd,
    hotelUsd: hotel.totalCostUsd,
    activitiesUsd: days.reduce((s, d) => s + d.activityCostUsd, 0),
    mealsUsd: days.reduce((s, d) => s + d.mealCostUsd, 0),
    localTransportUsd: days.reduce((s, d) => s + d.transportCostUsd, 0),
    miscUsd: 5 * prefs.numTravelers * nights,
    replanCycle,
  })
}

const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`

/**
 * Plans a trip. Without a world it uses the sample data (and throws for cities it does not know).
 * `priorEvents` are agent messages from the research step, shown before the planner's own.
 */
export function planTrip(
  prefs: UserPreferences,
  world: TripWorld = resolveSampleWorld(prefs),
  opts: { dataSource?: 'ai' | 'sample'; priorEvents?: AgentEvent[] } = {},
): FinalTripPlan {
  const { origin, dest } = world
  if (!dest.flights[origin.code]?.length) throw new Error(`No flights found from ${origin.city} to ${dest.city}.`)
  if (STYLE_ORDER.some((s) => dest.hotels[s].length === 0)) throw new Error(`No hotels found in ${dest.city}.`)

  const events: AgentEvent[] = [...(opts.priorEvents ?? [])]
  const log = (agent: AgentName, message: string, tone: AgentEvent['tone'] = 'info') => events.push({ agent, message, tone })
  const nights = daysBetween(prefs.departureDate, prefs.returnDate)

  log('Orchestrator', `Validated request: ${origin.city} → ${dest.city}, ${nights} nights, ${prefs.numTravelers} traveler(s), budget ${usd(prefs.budgetCeilingUsd)}.`)
  log('Orchestrator', 'Sent task packet to Flights & Hotels.')

  const ranked = searchFlights(dest, origin, prefs.numTravelers, prefs.flightClass)
  log('Flights & Hotels', `Ranked ${ranked.outbound.length} outbound and ${ranked.inbound.length} return flights by price, duration and stops.`)

  // Fixed events on the first or last day decide which flights are possible.
  const timing = flightsForEvents(prefs, ranked.outbound, ranked.inbound)
  const outOpts = timing.outbound
  const inOpts = timing.inbound
  for (const e of prefs.fixedEvents ?? []) {
    log('Orchestrator', `Fixed event: ${e.title}, ${e.date} ${e.start}–${e.end}${e.location ? ` at ${e.location}` : ''}. Planning around it.`)
  }
  for (const n of timing.notes) log('Flights & Hotels', n, 'ok')
  let outbound = outOpts[0]
  let inbound = inOpts[0]
  log('Flights & Hotels', `Picked ${outbound.flightNumber} out and ${inbound.flightNumber} back (${usd(outbound.totalPriceUsd + inbound.totalPriceUsd)} total).`, 'ok')

  let hotel = hotelFor(dest, prefs.budgetStyle, 0, nights)
  log('Flights & Hotels', `Picked ${hotel.name}, ${hotel.stars}★ in ${hotel.district}, ${usd(hotel.nightlyRateUsd)}/night.`, 'ok')

  log('Orchestrator', `Sent hotel location (${hotel.district}) to Attractions & Routes.`)
  let route = planRoutes(dest, prefs, outbound, inbound)
  log('Attractions & Routes', `Built ${route.days.length} daily plans, one neighbourhood per day. Weather: ${dest.weather}.`, 'ok')
  for (const n of route.notes) log('Attractions & Routes', n, 'warn')
  if (route.unscheduledMustVisit.length) {
    log('Attractions & Routes', `Could not schedule: ${route.unscheduledMustVisit.join(', ')}.`, 'warn')
  }

  const conflicts: ConflictEntry[] = [...timing.conflicts]
  for (const c of timing.conflicts) log('Orchestrator', c.description, 'error')
  let cycle = 0
  let budget = costsOf(prefs, outbound, inbound, hotel, route.days, cycle)
  log('Budget', `Audit: ${usd(budget.totalSpentUsd)} of ${usd(prefs.budgetCeilingUsd)}.`, budget.kind === 'violation' ? 'error' : 'ok')

  const excluded = new Set<string>()
  while (budget.kind === 'violation' && cycle < MAX_REPLAN_CYCLES) {
    cycle++
    const overage = budget.overageUsd
    log('Budget', `Over budget by ${usd(overage)}. Top cost: ${budget.topCostDrivers[0].category.toLowerCase().replace('_', ' ')}.`, 'error')
    log('Orchestrator', `Replanning, cycle ${cycle} of ${MAX_REPLAN_CYCLES}.`, 'warn')

    let resolution = ''
    const cheaper = cheaperHotel(dest, hotel, nights)
    if (cycle === 1 && cheaper) {
      resolution = `Hotel changed from ${hotel.name} (${usd(hotel.nightlyRateUsd)}/night) to ${cheaper.name} (${usd(cheaper.nightlyRateUsd)}/night).`
      hotel = cheaper
      log('Flights & Hotels', resolution, 'ok')
    } else if (cycle <= 2 && (outbound.id !== cheapestId(outOpts) || inbound.id !== cheapestId(inOpts))) {
      const o = outOpts.find((f) => f.id === cheapestId(outOpts))!
      const i = inOpts.find((f) => f.id === cheapestId(inOpts))!
      resolution = `Flights changed to the cheapest options ${o.flightNumber} / ${i.flightNumber}, saving ${usd(outbound.totalPriceUsd + inbound.totalPriceUsd - o.totalPriceUsd - i.totalPriceUsd)}.`
      outbound = o
      inbound = i
      log('Flights & Hotels', resolution, 'ok')
    } else if (cheaper && cheaper.nightlyRateUsd < hotel.nightlyRateUsd) {
      resolution = `Hotel changed to ${cheaper.name} (${usd(cheaper.nightlyRateUsd)}/night).`
      hotel = cheaper
      log('Flights & Hotels', resolution, 'ok')
    } else {
      const paid = route.days
        .flatMap((d) => d.activities)
        .filter((a) => !a.isMustVisit && a.activity.costPerPersonUsd > 0)
        .sort((a, b) => b.activity.costPerPersonUsd - a.activity.costPerPersonUsd)
        .slice(0, 3)
      paid.forEach((p) => excluded.add(p.activity.name))
      resolution = paid.length
        ? `Removed paid activities: ${paid.map((p) => p.activity.name).join(', ')}.`
        : 'No further savings available without changing your must-visit list.'
      log('Attractions & Routes', resolution, paid.length ? 'ok' : 'warn')
    }
    route = planRoutes(dest, prefs, outbound, inbound, excluded)
    budget = costsOf(prefs, outbound, inbound, hotel, route.days, cycle)
    conflicts.push({
      id: `BUDGET-${cycle}`,
      type: 'BUDGET',
      description: `Plan exceeded the budget by ${usd(overage)}.`,
      resolution,
      replanCycle: cycle,
      status: budget.kind === 'violation' ? 'PARTIAL' : 'RESOLVED',
    })
    log('Budget', `Re-audit: ${usd(budget.totalSpentUsd)} of ${usd(prefs.budgetCeilingUsd)}.`, budget.kind === 'violation' ? 'error' : 'ok')
  }

  const qualityFlags: string[] = []
  if (budget.kind === 'violation') {
    qualityFlags.push('OVER_BUDGET')
    conflicts.push({
      id: 'BUDGET-FINAL',
      type: 'BUDGET',
      description: `Still ${usd(budget.overageUsd)} over budget after ${MAX_REPLAN_CYCLES} replanning cycles.`,
      resolution: 'Returned the cheapest plan found. Consider a higher budget, fewer nights or a lower budget style.',
      status: 'UNRESOLVED',
    })
    log('Orchestrator', 'Replanning limit reached. Returning the best plan with a warning.', 'error')
  } else if (budget.status === 'LOW_BUFFER') {
    qualityFlags.push('LOW_BUFFER')
    log('Budget', `Within budget, but only ${usd(budget.remainingBudgetUsd)} left (under 5%).`, 'warn')
  }
  if (route.unscheduledMustVisit.length) qualityFlags.push('UNSCHEDULED_MUST_VISIT')
  const checklist = buildChecklist(prefs, dest, outbound, inbound, hotel, route.days, opts.dataSource === 'ai')
  log('Orchestrator', `Prepared a list of ${checklist.length} things to book or check before you go.`)
  log('Orchestrator', 'Assembled the final trip plan.', 'ok')

  return {
    preferences: prefs,
    destinationName: `${dest.city}, ${dest.country}`,
    originName: origin.city,
    tripDays: nights + 1,
    outbound,
    inbound,
    hotel,
    days: route.days,
    budget,
    conflicts: [...route.conflicts, ...conflicts],
    unscheduledMustVisit: route.unscheduledMustVisit,
    qualityFlags,
    events,
    replanCycles: cycle,
    dataSource: opts.dataSource ?? 'sample',
    checklist,
  }
}

const shortDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

/** What the traveler has to book or check before the trip, in the order to do it. */
export function buildChecklist(
  prefs: UserPreferences,
  dest: Destination,
  outbound: FlightOption,
  inbound: FlightOption,
  hotel: HotelOption,
  days: DailyPlan[],
  estimated: boolean,
): ChecklistItem[] {
  const confirm = estimated ? ' These are typical options found by the AI agents: confirm the exact flight, times and price when you book.' : ''
  const items: ChecklistItem[] = [
    {
      kind: 'FLIGHT',
      title: 'Book your flights',
      detail:
        `${outbound.carrier} ${outbound.flightNumber} on ${shortDate(prefs.departureDate)} (${outbound.departTime} → ${outbound.arriveTime}), ` +
        `back with ${inbound.carrier} ${inbound.flightNumber} on ${shortDate(prefs.returnDate)} (${inbound.departTime}), for ${prefs.numTravelers}.${confirm}`,
      when: 'Now: fares usually rise closer to the date',
    },
    {
      kind: 'HOTEL',
      title: `Reserve ${hotel.name}`,
      detail: `${hotel.numNights} nights from ${shortDate(prefs.departureDate)}, in ${hotel.district}. Check the free-cancellation terms.${
        estimated ? ' The rate is an estimate.' : ''
      }`,
      when: 'Now',
    },
  ]
  for (const d of days) {
    for (const a of d.activities) {
      if (!a.activity.bookAhead) continue
      items.push({
        kind: 'TICKETS',
        title: `Tickets: ${a.activity.name}`,
        detail: `Day ${d.dayNumber}, ${shortDate(d.date)} at ${a.start}, for ${prefs.numTravelers}. ${a.activity.bookAhead}`,
        when: '1–2 weeks before',
      })
    }
  }
  for (const e of prefs.fixedEvents ?? []) {
    items.push({
      kind: 'EVENT',
      title: `Plan your way to “${e.title}”`,
      detail: `${shortDate(e.date)}, ${e.start}–${e.end}. Arrange transport from ${hotel.district} to ${e.location || 'the venue'} and back.`,
      when: 'A few days before',
    })
  }
  for (const c of dest.toCheck ?? []) {
    items.push({ kind: 'CHECK', title: `Check: ${c.item}`, detail: c.how, when: 'Before you plan it in' })
  }
  if (dest.country) {
    items.push({
      kind: 'DOCUMENTS',
      title: `Passport and entry rules for ${dest.country}`,
      detail: 'Entry and visa rules depend on your passport. Check the official government travel site, and consider travel insurance.',
      when: 'Now',
    })
  }
  return items
}

/**
 * Keeps only the flights that work with the user's fixed events: land at least 2 hours before an event on
 * the first day, leave at least 3 hours after an event on the last day. If none work, keeps all and reports it.
 */
export function flightsForEvents(prefs: UserPreferences, outbound: FlightOption[], inbound: FlightOption[]) {
  const notes: string[] = []
  const conflicts: ConflictEntry[] = []
  const first = eventsOn(prefs, prefs.departureDate)[0]
  const last = eventsOn(prefs, prefs.returnDate).at(-1)

  let out = outbound
  if (first) {
    const ok = outbound.filter((f) => !f.arrivesNextDay && toMinutes(f.arriveTime) + 120 <= toMinutes(first.start))
    if (ok.length === 0) {
      conflicts.push({
        id: 'EVENT-ARRIVAL',
        type: 'TEMPORAL',
        description: `No flight lands at least 2 hours before “${first.title}” (${first.start}) on the day you fly out.`,
        resolution: 'Kept the best flight. Consider flying a day earlier.',
        status: 'UNRESOLVED',
      })
    } else {
      out = ok
      if (ok[0].id !== outbound[0].id) notes.push(`Chose ${ok[0].flightNumber}, landing ${ok[0].arriveTime}, so you are in time for “${first.title}”.`)
    }
  }

  let back = inbound
  if (last) {
    const ok = inbound.filter((f) => toMinutes(f.departTime) - 180 >= toMinutes(last.end))
    if (ok.length === 0) {
      conflicts.push({
        id: 'EVENT-DEPARTURE',
        type: 'TEMPORAL',
        description: `No return flight leaves at least 3 hours after “${last.title}” ends (${last.end}).`,
        resolution: 'Kept the best flight. Consider flying home a day later.',
        status: 'UNRESOLVED',
      })
    } else {
      back = ok
      if (ok[0].id !== inbound[0].id) notes.push(`Chose the ${ok[0].departTime} flight home, after “${last.title}” ends.`)
    }
  }
  return { outbound: out, inbound: back, notes, conflicts }
}

function cheapestId(opts: FlightOption[]): string {
  return [...opts].sort((a, b) => a.totalPriceUsd - b.totalPriceUsd)[0].id
}

export { labelCategory }
