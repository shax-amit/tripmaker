// Mirrors the Pydantic models in Architecture.md §5 (simplified for the client-only demo).

export type TravelerProfile = 'SOLO' | 'COUPLE' | 'FRIENDS_GROUP' | 'FAMILY_WITH_KIDS' | 'SENIOR'
export type BudgetStyle = 'BACKPACKER' | 'MID_RANGE' | 'LUXURY' | 'ULTRA_LUXURY'
export type PacePreference = 'RELAXED' | 'MODERATE' | 'PACKED'
export type FlightClass = 'ECONOMY' | 'PREMIUM_ECONOMY' | 'BUSINESS' | 'FIRST'
export type ActivityCategory =
  | 'MUSEUM'
  | 'HISTORICAL'
  | 'NATURE'
  | 'FOOD_DRINK'
  | 'NIGHTLIFE'
  | 'SHOPPING'
  | 'ADVENTURE'
  | 'BEACH'
export type BudgetAuditStatus = 'OK' | 'LOW_BUFFER' | 'OVER_BUDGET'
export type TimeSlot = 'MORNING' | 'AFTERNOON' | 'EVENING'

export interface UserPreferences {
  /** Where the trip starts, as the user typed it (city or airport code). Older trips hold an airport code. */
  originCode: string
  /** Where the trip goes, as the user typed it (city or airport code). */
  destinationCode: string
  departureDate: string // YYYY-MM-DD
  returnDate: string // YYYY-MM-DD
  numTravelers: number
  budgetCeilingUsd: number
  travelerProfile: TravelerProfile
  budgetStyle: BudgetStyle
  flightClass: FlightClass
  pacePreference: PacePreference
  interests: ActivityCategory[]
  avoidActivities: ActivityCategory[]
  mustVisit: string[]
  /** Interests the user typed in, beyond the fixed categories (e.g. "jazz", "street art"). Older trips: missing. */
  customInterests?: string[]
  /** Things already booked at a fixed time (e.g. a wedding), which the plan must work around. Older trips: missing. */
  fixedEvents?: FixedEvent[]
}

export interface FixedEvent {
  title: string
  date: string // YYYY-MM-DD
  start: string // HH:MM local time at the destination
  end: string // HH:MM, later the same day
  location?: string
}

export interface FlightOption {
  id: string
  carrier: string
  flightNumber: string
  from: string
  to: string
  departTime: string // HH:MM local
  arriveTime: string // HH:MM local
  arrivesNextDay: boolean
  durationMinutes: number
  numStops: number
  pricePerPersonUsd: number
  totalPriceUsd: number
  compositeScore: number
  isRecommended: boolean
}

export interface HotelOption {
  id: string
  name: string
  district: string
  stars: number
  nightlyRateUsd: number
  totalCostUsd: number
  numNights: number
  distanceToCenterKm: number
}

export interface Activity {
  name: string
  category: ActivityCategory
  district: string
  durationMinutes: number
  costPerPersonUsd: number
  weatherDependent?: boolean
  /** Other names the user used for this place in "Must see" (set by the AI agents, e.g. a Hebrew name). */
  aliases?: string[]
  /** The user's own interest this activity was found for (one of customInterests), if any. */
  interest?: string
  /** Set when tickets or a reservation should be booked in advance: a short tip on how. */
  bookAhead?: string
}

export type ChecklistKind = 'FLIGHT' | 'HOTEL' | 'TICKETS' | 'EVENT' | 'CHECK' | 'DOCUMENTS'

/** One thing to book or check before the trip. */
export interface ChecklistItem {
  kind: ChecklistKind
  title: string
  detail: string
  when: string
}

export interface ScheduledActivity {
  slot: TimeSlot
  start: string // HH:MM
  end: string // HH:MM
  activity: Activity
  isMustVisit: boolean
}

export interface Meal {
  type: 'LUNCH' | 'DINNER'
  name: string
  cuisine: string
  costPerPersonUsd: number
}

export type DayType = 'ARRIVAL' | 'FULL_DAY' | 'DEPARTURE'

export interface DailyPlan {
  dayNumber: number
  date: string
  dayType: DayType
  district: string
  activities: ScheduledActivity[]
  meals: Meal[]
  activityCostUsd: number
  mealCostUsd: number
  transportCostUsd: number
  totalCostUsd: number
  weatherNote: string
  /** The user's fixed events on this day; activities and meals are planned around them. */
  fixedEvents?: FixedEvent[]
}

export interface BudgetLineItem {
  category: string
  description: string
  amountUsd: number
  percentageOfTotal: number
}

export interface BudgetAuditReport {
  kind: 'report'
  budgetCeilingUsd: number
  contingencyBufferUsd: number
  usableBudgetUsd: number
  lineItems: BudgetLineItem[]
  totalSpentUsd: number
  remainingBudgetUsd: number
  contingencyUsedUsd: number
  status: 'OK' | 'LOW_BUFFER'
}

export interface BudgetViolationAlert {
  kind: 'violation'
  overageUsd: number
  topCostDrivers: { category: string; costUsd: number; percentage: number }[]
  replanCycle: number
  lineItems: BudgetLineItem[]
  totalSpentUsd: number
  budgetCeilingUsd: number
  status: 'OVER_BUDGET'
}

export interface ConflictEntry {
  id: string
  type: 'BUDGET' | 'TEMPORAL' | 'GEOGRAPHIC' | 'PREFERENCE'
  description: string
  resolution: string
  replanCycle?: number
  status: 'RESOLVED' | 'UNRESOLVED' | 'PARTIAL'
}

export type AgentName = 'Orchestrator' | 'Flights & Hotels' | 'Attractions & Routes' | 'Budget'

export interface AgentEvent {
  agent: AgentName
  message: string
  tone: 'info' | 'ok' | 'warn' | 'error'
}

export interface FinalTripPlan {
  preferences: UserPreferences
  destinationName: string
  originName: string
  tripDays: number
  outbound: FlightOption
  inbound: FlightOption
  hotel: HotelOption
  days: DailyPlan[]
  budget: BudgetAuditReport | BudgetViolationAlert
  conflicts: ConflictEntry[]
  unscheduledMustVisit: string[]
  qualityFlags: string[]
  events: AgentEvent[]
  replanCycles: number
  /** 'ai': flights, hotels and attractions were researched by the AI agents (estimates). Missing on older plans = sample data. */
  dataSource?: 'ai' | 'sample'
  /** Things to book or check before the trip. Missing on older plans. */
  checklist?: ChecklistItem[]
}
