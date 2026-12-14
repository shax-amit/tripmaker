// Static mock data. In the real system this comes from flight/hotel APIs, Tavily and OpenWeatherMap.
// All prices are illustrative, in USD.

import type { Activity, BudgetStyle, FlightClass } from './types'

export interface Airport {
  code: string
  city: string
}

export const ORIGINS: Airport[] = [
  { code: 'TLV', city: 'Tel Aviv' },
  { code: 'JFK', city: 'New York' },
  { code: 'LHR', city: 'London' },
]

interface HotelSeed {
  name: string
  district: string
  stars: number
  nightlyRateUsd: number
  distanceToCenterKm: number
}

interface FlightSeed {
  carrier: string
  number: string
  depart: string
  durationMinutes: number
  stops: number
  basePriceUsd: number
}

export interface Destination {
  code: string
  city: string
  country: string
  utcOffsetHours: number
  weather: string
  // flight seeds per origin; prices scale by cabin class
  flights: Record<string, FlightSeed[]>
  hotels: Record<BudgetStyle, HotelSeed[]>
  activities: Activity[]
  meals: { name: string; cuisine: string; costPerPersonUsd: number }[]
  localTransportPerPersonPerDayUsd: number
  /** Things the user must check themselves (for example dated events the agents cannot verify). */
  toCheck?: { item: string; how: string }[]
}

export const ORIGIN_UTC_OFFSET: Record<string, number> = { TLV: 2, JFK: -5, LHR: 0 }

export const CLASS_MULTIPLIER: Record<FlightClass, number> = {
  ECONOMY: 1,
  PREMIUM_ECONOMY: 1.6,
  BUSINESS: 3.2,
  FIRST: 5,
}

export const DESTINATIONS: Destination[] = [
  {
    code: 'BCN',
    city: 'Barcelona',
    country: 'Spain',
    utcOffsetHours: 1,
    weather: 'Mild and sunny, 15–19°C',
    flights: {
      TLV: [
        { carrier: 'Vueling', number: 'VY 7845', depart: '06:10', durationMinutes: 290, stops: 0, basePriceUsd: 240 },
        { carrier: 'El Al', number: 'LY 393', depart: '11:30', durationMinutes: 285, stops: 0, basePriceUsd: 330 },
        { carrier: 'ITA Airways', number: 'AZ 811', depart: '09:05', durationMinutes: 430, stops: 1, basePriceUsd: 205 },
      ],
      JFK: [
        { carrier: 'American', number: 'AA 100', depart: '22:05', durationMinutes: 505, stops: 0, basePriceUsd: 420 },
        { carrier: 'Iberia', number: 'IB 6252', depart: '19:40', durationMinutes: 495, stops: 0, basePriceUsd: 455 },
        { carrier: 'TAP', number: 'TP 202', depart: '18:15', durationMinutes: 690, stops: 1, basePriceUsd: 360 },
      ],
      LHR: [
        { carrier: 'British Airways', number: 'BA 478', depart: '07:15', durationMinutes: 125, stops: 0, basePriceUsd: 140 },
        { carrier: 'Vueling', number: 'VY 7121', depart: '13:50', durationMinutes: 130, stops: 0, basePriceUsd: 95 },
      ],
    },
    hotels: {
      BACKPACKER: [
        { name: 'Casa Gràcia Hostel', district: 'Gràcia', stars: 2, nightlyRateUsd: 70, distanceToCenterKm: 2.1 },
        { name: 'Sant Jordi Sagrada', district: 'Eixample', stars: 1, nightlyRateUsd: 52, distanceToCenterKm: 2.8 },
      ],
      MID_RANGE: [
        { name: 'Hotel Barcelona Universal', district: 'Poble-sec', stars: 3, nightlyRateUsd: 165, distanceToCenterKm: 1.4 },
        { name: 'Hotel Raval Rambla', district: 'El Raval', stars: 3, nightlyRateUsd: 128, distanceToCenterKm: 0.9 },
      ],
      LUXURY: [
        { name: 'Hotel Arts Barcelona', district: 'Vila Olímpica', stars: 5, nightlyRateUsd: 395, distanceToCenterKm: 3.0 },
        { name: 'Hotel Colón', district: 'Gothic Quarter', stars: 4, nightlyRateUsd: 245, distanceToCenterKm: 0.4 },
      ],
      ULTRA_LUXURY: [
        { name: 'Mandarin Oriental Suite', district: 'Eixample', stars: 5, nightlyRateUsd: 780, distanceToCenterKm: 1.0 },
        { name: 'Hotel Arts Barcelona', district: 'Vila Olímpica', stars: 5, nightlyRateUsd: 395, distanceToCenterKm: 3.0 },
      ],
    },
    activities: [
      { name: 'Sagrada Família', category: 'HISTORICAL', district: 'Eixample', durationMinutes: 120, costPerPersonUsd: 36, bookAhead: 'Timed-entry tickets often sell out. Book on the official site.' },
      { name: 'Casa Batlló', category: 'MUSEUM', district: 'Eixample', durationMinutes: 90, costPerPersonUsd: 39, bookAhead: 'Book a timed ticket online to skip the queue.' },
      { name: 'Passeig de Gràcia walk', category: 'SHOPPING', district: 'Eixample', durationMinutes: 90, costPerPersonUsd: 0 },
      { name: 'Gothic Quarter walking tour', category: 'HISTORICAL', district: 'Gothic Quarter', durationMinutes: 120, costPerPersonUsd: 0 },
      { name: 'Picasso Museum', category: 'MUSEUM', district: 'Gothic Quarter', durationMinutes: 120, costPerPersonUsd: 15 },
      { name: 'La Boqueria market tasting', category: 'FOOD_DRINK', district: 'Gothic Quarter', durationMinutes: 90, costPerPersonUsd: 25 },
      { name: 'Park Güell', category: 'NATURE', district: 'Gràcia', durationMinutes: 120, costPerPersonUsd: 12, weatherDependent: true },
      { name: 'Bunkers del Carmel sunset', category: 'NATURE', district: 'Gràcia', durationMinutes: 90, costPerPersonUsd: 0, weatherDependent: true },
      { name: 'Gràcia tapas crawl', category: 'FOOD_DRINK', district: 'Gràcia', durationMinutes: 150, costPerPersonUsd: 45 },
      { name: 'Montjuïc cable car', category: 'ADVENTURE', district: 'Montjuïc', durationMinutes: 60, costPerPersonUsd: 16, weatherDependent: true },
      { name: 'Museu Nacional d’Art de Catalunya', category: 'MUSEUM', district: 'Montjuïc', durationMinutes: 150, costPerPersonUsd: 14 },
      { name: 'Magic Fountain show', category: 'NIGHTLIFE', district: 'Montjuïc', durationMinutes: 60, costPerPersonUsd: 0 },
      { name: 'Barceloneta beach', category: 'BEACH', district: 'Barceloneta', durationMinutes: 150, costPerPersonUsd: 0, weatherDependent: true },
      { name: 'Seafood paella cooking class', category: 'FOOD_DRINK', district: 'Barceloneta', durationMinutes: 180, costPerPersonUsd: 75 },
      { name: 'Port Olímpic bars', category: 'NIGHTLIFE', district: 'Barceloneta', durationMinutes: 120, costPerPersonUsd: 30 },
    ],
    meals: [
      { name: 'Bar Cañete', cuisine: 'Catalan tapas', costPerPersonUsd: 38 },
      { name: 'Can Solé', cuisine: 'Seafood', costPerPersonUsd: 45 },
      { name: 'Federal Café', cuisine: 'Brunch', costPerPersonUsd: 18 },
      { name: 'La Pubilla', cuisine: 'Market cuisine', costPerPersonUsd: 22 },
      { name: 'Teresa Carles', cuisine: 'Vegetarian', costPerPersonUsd: 24 },
    ],
    localTransportPerPersonPerDayUsd: 12,
  },
  {
    code: 'FCO',
    city: 'Rome',
    country: 'Italy',
    utcOffsetHours: 1,
    weather: 'Cool mornings, sunny afternoons, 13–18°C',
    flights: {
      TLV: [
        { carrier: 'ITA Airways', number: 'AZ 809', depart: '07:40', durationMinutes: 235, stops: 0, basePriceUsd: 210 },
        { carrier: 'El Al', number: 'LY 381', depart: '10:15', durationMinutes: 230, stops: 0, basePriceUsd: 290 },
        { carrier: 'Wizz Air', number: 'W6 2864', depart: '05:30', durationMinutes: 240, stops: 0, basePriceUsd: 150 },
      ],
      JFK: [
        { carrier: 'ITA Airways', number: 'AZ 609', depart: '17:55', durationMinutes: 520, stops: 0, basePriceUsd: 470 },
        { carrier: 'Delta', number: 'DL 182', depart: '21:20', durationMinutes: 535, stops: 0, basePriceUsd: 445 },
      ],
      LHR: [
        { carrier: 'British Airways', number: 'BA 548', depart: '08:25', durationMinutes: 155, stops: 0, basePriceUsd: 150 },
        { carrier: 'ITA Airways', number: 'AZ 205', depart: '12:10', durationMinutes: 150, stops: 0, basePriceUsd: 130 },
      ],
    },
    hotels: {
      BACKPACKER: [
        { name: 'The Beehive', district: 'Termini', stars: 2, nightlyRateUsd: 75, distanceToCenterKm: 2.2 },
        { name: 'Generator Rome', district: 'Termini', stars: 2, nightlyRateUsd: 58, distanceToCenterKm: 2.5 },
      ],
      MID_RANGE: [
        { name: 'Hotel Santa Maria', district: 'Trastevere', stars: 3, nightlyRateUsd: 175, distanceToCenterKm: 1.6 },
        { name: 'Hotel Campo de’ Fiori', district: 'Centro Storico', stars: 3, nightlyRateUsd: 140, distanceToCenterKm: 0.5 },
      ],
      LUXURY: [
        { name: 'Hotel de Russie', district: 'Piazza del Popolo', stars: 5, nightlyRateUsd: 690, distanceToCenterKm: 1.5 },
        { name: 'Hotel Raphael', district: 'Centro Storico', stars: 4, nightlyRateUsd: 310, distanceToCenterKm: 0.3 },
      ],
      ULTRA_LUXURY: [
        { name: 'Hotel Hassler Roma', district: 'Spanish Steps', stars: 5, nightlyRateUsd: 950, distanceToCenterKm: 1.1 },
        { name: 'Hotel de Russie', district: 'Piazza del Popolo', stars: 5, nightlyRateUsd: 690, distanceToCenterKm: 1.5 },
      ],
    },
    activities: [
      { name: 'Colosseum & Roman Forum', category: 'HISTORICAL', district: 'Monti', durationMinutes: 180, costPerPersonUsd: 20, bookAhead: 'Timed tickets are required and sell out. Book on the official site.' },
      { name: 'Palatine Hill', category: 'HISTORICAL', district: 'Monti', durationMinutes: 90, costPerPersonUsd: 0 },
      { name: 'Monti vintage shops', category: 'SHOPPING', district: 'Monti', durationMinutes: 90, costPerPersonUsd: 0 },
      { name: 'Vatican Museums & Sistine Chapel', category: 'MUSEUM', district: 'Vatican', durationMinutes: 210, costPerPersonUsd: 23, bookAhead: 'Book a timed ticket online; queues without one are long.' },
      { name: 'St. Peter’s Basilica dome climb', category: 'ADVENTURE', district: 'Vatican', durationMinutes: 90, costPerPersonUsd: 11 },
      { name: 'Castel Sant’Angelo', category: 'HISTORICAL', district: 'Vatican', durationMinutes: 90, costPerPersonUsd: 17 },
      { name: 'Pantheon', category: 'HISTORICAL', district: 'Centro Storico', durationMinutes: 45, costPerPersonUsd: 5 },
      { name: 'Trevi Fountain & Piazza Navona', category: 'HISTORICAL', district: 'Centro Storico', durationMinutes: 90, costPerPersonUsd: 0 },
      { name: 'Campo de’ Fiori food tour', category: 'FOOD_DRINK', district: 'Centro Storico', durationMinutes: 150, costPerPersonUsd: 70 },
      { name: 'Trastevere evening stroll', category: 'NIGHTLIFE', district: 'Trastevere', durationMinutes: 120, costPerPersonUsd: 0 },
      { name: 'Janiculum Hill viewpoint', category: 'NATURE', district: 'Trastevere', durationMinutes: 60, costPerPersonUsd: 0, weatherDependent: true },
      { name: 'Villa Borghese gardens', category: 'NATURE', district: 'Borghese', durationMinutes: 120, costPerPersonUsd: 0, weatherDependent: true },
      { name: 'Galleria Borghese', category: 'MUSEUM', district: 'Borghese', durationMinutes: 120, costPerPersonUsd: 24, bookAhead: 'Entry is only with a reserved time slot. Book ahead.' },
    ],
    meals: [
      { name: 'Da Enzo al 29', cuisine: 'Roman trattoria', costPerPersonUsd: 35 },
      { name: 'Roscioli', cuisine: 'Pasta & wine', costPerPersonUsd: 48 },
      { name: 'Pizzarium', cuisine: 'Pizza al taglio', costPerPersonUsd: 14 },
      { name: 'Armando al Pantheon', cuisine: 'Classic Roman', costPerPersonUsd: 42 },
      { name: 'Mercato Testaccio', cuisine: 'Street food', costPerPersonUsd: 16 },
    ],
    localTransportPerPersonPerDayUsd: 10,
  },
  {
    code: 'CDG',
    city: 'Paris',
    country: 'France',
    utcOffsetHours: 1,
    weather: 'Overcast with light rain, 9–13°C',
    flights: {
      TLV: [
        { carrier: 'Air France', number: 'AF 1621', depart: '06:00', durationMinutes: 300, stops: 0, basePriceUsd: 310 },
        { carrier: 'El Al', number: 'LY 323', depart: '15:45', durationMinutes: 305, stops: 0, basePriceUsd: 345 },
        { carrier: 'Aegean', number: 'A3 929', depart: '08:20', durationMinutes: 420, stops: 1, basePriceUsd: 230 },
      ],
      JFK: [
        { carrier: 'Air France', number: 'AF 23', depart: '19:30', durationMinutes: 440, stops: 0, basePriceUsd: 480 },
        { carrier: 'Delta', number: 'DL 264', depart: '22:40', durationMinutes: 450, stops: 0, basePriceUsd: 430 },
      ],
      LHR: [
        { carrier: 'Air France', number: 'AF 1781', depart: '09:30', durationMinutes: 75, stops: 0, basePriceUsd: 120 },
        { carrier: 'British Airways', number: 'BA 304', depart: '14:20', durationMinutes: 80, stops: 0, basePriceUsd: 135 },
      ],
    },
    hotels: {
      BACKPACKER: [
        { name: 'Generator Paris', district: 'Canal Saint-Martin', stars: 2, nightlyRateUsd: 85, distanceToCenterKm: 2.6 },
        { name: 'St Christopher’s Gare du Nord', district: 'Gare du Nord', stars: 2, nightlyRateUsd: 66, distanceToCenterKm: 3.0 },
      ],
      MID_RANGE: [
        { name: 'Hôtel du Petit Moulin', district: 'Le Marais', stars: 3, nightlyRateUsd: 210, distanceToCenterKm: 1.2 },
        { name: 'Hôtel des Grandes Écoles', district: 'Latin Quarter', stars: 3, nightlyRateUsd: 168, distanceToCenterKm: 1.0 },
      ],
      LUXURY: [
        { name: 'Le Pavillon de la Reine', district: 'Le Marais', stars: 5, nightlyRateUsd: 620, distanceToCenterKm: 1.4 },
        { name: 'Hôtel Lutetia', district: 'Saint-Germain', stars: 5, nightlyRateUsd: 540, distanceToCenterKm: 1.3 },
      ],
      ULTRA_LUXURY: [
        { name: 'Le Meurice', district: 'Tuileries', stars: 5, nightlyRateUsd: 1350, distanceToCenterKm: 0.6 },
        { name: 'Hôtel Lutetia', district: 'Saint-Germain', stars: 5, nightlyRateUsd: 540, distanceToCenterKm: 1.3 },
      ],
    },
    activities: [
      { name: 'Louvre Museum', category: 'MUSEUM', district: 'Louvre', durationMinutes: 210, costPerPersonUsd: 24, bookAhead: 'Reserve a timed entry slot online.' },
      { name: 'Tuileries Garden', category: 'NATURE', district: 'Louvre', durationMinutes: 60, costPerPersonUsd: 0, weatherDependent: true },
      { name: 'Musée de l’Orangerie', category: 'MUSEUM', district: 'Louvre', durationMinutes: 90, costPerPersonUsd: 14 },
      { name: 'Eiffel Tower summit', category: 'ADVENTURE', district: 'Eiffel', durationMinutes: 120, costPerPersonUsd: 38, bookAhead: 'Summit tickets sell out. Book on the official site.' },
      { name: 'Seine river cruise', category: 'NIGHTLIFE', district: 'Eiffel', durationMinutes: 75, costPerPersonUsd: 20 },
      { name: 'Musée d’Orsay', category: 'MUSEUM', district: 'Saint-Germain', durationMinutes: 150, costPerPersonUsd: 18 },
      { name: 'Saint-Germain bistros', category: 'FOOD_DRINK', district: 'Saint-Germain', durationMinutes: 120, costPerPersonUsd: 40 },
      { name: 'Le Marais walking tour', category: 'HISTORICAL', district: 'Le Marais', durationMinutes: 120, costPerPersonUsd: 0 },
      { name: 'Place des Vosges', category: 'HISTORICAL', district: 'Le Marais', durationMinutes: 45, costPerPersonUsd: 0 },
      { name: 'Marais boutiques', category: 'SHOPPING', district: 'Le Marais', durationMinutes: 90, costPerPersonUsd: 0 },
      { name: 'Sacré-Cœur & Montmartre', category: 'HISTORICAL', district: 'Montmartre', durationMinutes: 150, costPerPersonUsd: 0 },
      { name: 'Montmartre wine & cheese tasting', category: 'FOOD_DRINK', district: 'Montmartre', durationMinutes: 120, costPerPersonUsd: 65 },
      { name: 'Moulin Rouge show', category: 'NIGHTLIFE', district: 'Montmartre', durationMinutes: 120, costPerPersonUsd: 140 },
    ],
    meals: [
      { name: 'Bouillon Chartier', cuisine: 'Classic French', costPerPersonUsd: 28 },
      { name: 'L’As du Fallafel', cuisine: 'Falafel', costPerPersonUsd: 14 },
      { name: 'Le Comptoir du Relais', cuisine: 'Bistro', costPerPersonUsd: 55 },
      { name: 'Breizh Café', cuisine: 'Crêpes', costPerPersonUsd: 26 },
      { name: 'Café de Flore', cuisine: 'Café', costPerPersonUsd: 32 },
    ],
    localTransportPerPersonPerDayUsd: 14,
  },
]

// Budget style tiers ordered from cheapest to most expensive, used for replanning downgrades.
export const STYLE_ORDER: BudgetStyle[] = ['BACKPACKER', 'MID_RANGE', 'LUXURY', 'ULTRA_LUXURY']
