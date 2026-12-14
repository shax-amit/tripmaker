import type { UserPreferences } from './lib/types'
import { addDays, todayUtc } from './lib/validation'

function startDate(offset: number) {
  return addDays(todayUtc().toISOString().slice(0, 10), offset)
}

export const PRESETS: { label: string; note: string; prefs: () => UserPreferences }[] = [
  {
    label: 'Couple in Barcelona',
    note: 'Comfortable budget, Gaudí on the list',
    prefs: () => ({
      originCode: 'Tel Aviv',
      destinationCode: 'Barcelona',
      departureDate: startDate(30),
      returnDate: startDate(35),
      numTravelers: 2,
      budgetCeilingUsd: 4000,
      travelerProfile: 'COUPLE',
      budgetStyle: 'MID_RANGE',
      flightClass: 'ECONOMY',
      pacePreference: 'MODERATE',
      interests: ['MUSEUM', 'FOOD_DRINK'],
      avoidActivities: [],
      mustVisit: ['Sagrada Família', 'Park Güell'],
    }),
  },
  {
    label: 'Family in Rome',
    note: 'Four people, no nightlife, relaxed pace',
    prefs: () => ({
      originCode: 'London',
      destinationCode: 'Rome',
      departureDate: startDate(45),
      returnDate: startDate(50),
      numTravelers: 4,
      budgetCeilingUsd: 5200,
      travelerProfile: 'FAMILY_WITH_KIDS',
      budgetStyle: 'MID_RANGE',
      flightClass: 'ECONOMY',
      pacePreference: 'RELAXED',
      interests: ['HISTORICAL', 'NATURE'],
      avoidActivities: [],
      mustVisit: ['Colosseum'],
    }),
  },
  {
    label: 'Luxury on a tight budget',
    note: 'Paris in style, budget too small: watch the replanning',
    prefs: () => ({
      originCode: 'Tel Aviv',
      destinationCode: 'Paris',
      departureDate: startDate(20),
      returnDate: startDate(24),
      numTravelers: 2,
      budgetCeilingUsd: 3000,
      travelerProfile: 'COUPLE',
      budgetStyle: 'LUXURY',
      flightClass: 'ECONOMY',
      pacePreference: 'PACKED',
      interests: ['MUSEUM'],
      avoidActivities: ['SHOPPING'],
      mustVisit: ['Louvre', 'Eiffel Tower'],
    }),
  },
]
