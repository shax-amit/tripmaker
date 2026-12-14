import { useState } from 'react'
import type { FormEvent } from 'react'
import { MAX_PLACE_LENGTH } from '../lib/places'
import type { ActivityCategory, BudgetStyle, FixedEvent, FlightClass, PacePreference, TravelerProfile, UserPreferences } from '../lib/types'
import {
  labelCategory,
  MAX_CUSTOM_INTERESTS,
  MAX_EVENT_LOCATION,
  MAX_EVENT_TITLE,
  MAX_FIXED_EVENTS,
  MAX_INTEREST_LENGTH,
  validatePreferences,
} from '../lib/validation'
import type { FieldErrors } from '../lib/validation'

const CATEGORIES: ActivityCategory[] = ['MUSEUM', 'HISTORICAL', 'NATURE', 'FOOD_DRINK', 'NIGHTLIFE', 'SHOPPING', 'ADVENTURE', 'BEACH']
const STYLES: { value: BudgetStyle; label: string }[] = [
  { value: 'BACKPACKER', label: 'Backpacker' },
  { value: 'MID_RANGE', label: 'Mid-range' },
  { value: 'LUXURY', label: 'Luxury' },
  { value: 'ULTRA_LUXURY', label: 'Ultra' },
]
const PACES: { value: PacePreference; label: string }[] = [
  { value: 'RELAXED', label: 'Relaxed' },
  { value: 'MODERATE', label: 'Moderate' },
  { value: 'PACKED', label: 'Packed' },
]
const PROFILES: { value: TravelerProfile; label: string }[] = [
  { value: 'SOLO', label: 'Solo' },
  { value: 'COUPLE', label: 'Couple' },
  { value: 'FRIENDS_GROUP', label: 'Friends' },
  { value: 'FAMILY_WITH_KIDS', label: 'Family with kids' },
  { value: 'SENIOR', label: 'Seniors' },
]
const CABINS: { value: FlightClass; label: string }[] = [
  { value: 'ECONOMY', label: 'Economy' },
  { value: 'PREMIUM_ECONOMY', label: 'Premium economy' },
  { value: 'BUSINESS', label: 'Business' },
  { value: 'FIRST', label: 'First' },
]

interface Props {
  value: UserPreferences
  onChange: (p: UserPreferences) => void
  onSubmit: (p: UserPreferences) => void
  busy: boolean
}

export function TripForm({ value, onChange, onSubmit, busy }: Props) {
  const [errors, setErrors] = useState<FieldErrors>({})
  const [mustVisitText, setMustVisitText] = useState(value.mustVisit.join(', '))
  const [lastMustVisit, setLastMustVisit] = useState(value.mustVisit)
  if (value.mustVisit !== lastMustVisit) {
    // a preset replaced the preferences; keep the text box in sync
    setLastMustVisit(value.mustVisit)
    setMustVisitText(value.mustVisit.join(', '))
  }

  const [interestText, setInterestText] = useState('')
  const set = <K extends keyof UserPreferences>(key: K, v: UserPreferences[K]) => onChange({ ...value, [key]: v })

  const custom = value.customInterests ?? []
  const addInterest = () => {
    const t = interestText.replace(/\s+/g, ' ').trim().slice(0, MAX_INTEREST_LENGTH)
    if (t && !custom.some((c) => c.toLowerCase() === t.toLowerCase()) && custom.length < MAX_CUSTOM_INTERESTS) {
      set('customInterests', [...custom, t])
    }
    setInterestText('')
  }

  const events = value.fixedEvents ?? []
  const setEvent = (i: number, patch: Partial<FixedEvent>) =>
    set(
      'fixedEvents',
      events.map((e, j) => (j === i ? { ...e, ...patch } : e)),
    )
  const addEvent = () =>
    set('fixedEvents', [...events, { title: '', date: value.departureDate, start: '18:00', end: '23:00', location: '' }])
  const toggle = (key: 'interests' | 'avoidActivities', c: ActivityCategory) =>
    set(key, value[key].includes(c) ? value[key].filter((x) => x !== c) : [...value[key], c])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const mustVisit = mustVisitText.split(',').map((s) => s.trim()).filter(Boolean)
    const prefs = { ...value, mustVisit }
    setLastMustVisit(mustVisit)
    onChange(prefs)
    const errs = validatePreferences(prefs)
    setErrors(errs)
    if (Object.keys(errs).length === 0) onSubmit(prefs)
  }

  const err = (k: keyof UserPreferences) =>
    errors[k] ? (
      <p className="field-error" id={`${k}-error`} role="alert">
        {errors[k]}
      </p>
    ) : null
  const described = (k: keyof UserPreferences) => (errors[k] ? { 'aria-invalid': true, 'aria-describedby': `${k}-error` } : {})

  return (
    <form className="trip-form" onSubmit={submit} noValidate>
      <h2 className="form-title">Your trip</h2>

      <div className="row-2">
        <label className="field">
          <span>From</span>
          <input
            type="text"
            value={value.originCode}
            placeholder="e.g. Tel Aviv"
            maxLength={MAX_PLACE_LENGTH}
            autoComplete="off"
            onChange={(e) => set('originCode', e.target.value)}
            {...described('originCode')}
          />
          {err('originCode')}
        </label>
        <label className="field">
          <span>To</span>
          <input
            type="text"
            value={value.destinationCode}
            placeholder="e.g. Tokyo"
            maxLength={MAX_PLACE_LENGTH}
            autoComplete="off"
            onChange={(e) => set('destinationCode', e.target.value)}
            {...described('destinationCode')}
          />
          {err('destinationCode')}
        </label>
      </div>

      <div className="row-2">
        <label className="field">
          <span>Depart</span>
          <input type="date" value={value.departureDate} onChange={(e) => set('departureDate', e.target.value)} {...described('departureDate')} />
          {err('departureDate')}
        </label>
        <label className="field">
          <span>Return</span>
          <input type="date" value={value.returnDate} onChange={(e) => set('returnDate', e.target.value)} {...described('returnDate')} />
          {err('returnDate')}
        </label>
      </div>

      <div className="row-2">
        <label className="field">
          <span>Travelers</span>
          <input
            type="number"
            min={1}
            max={20}
            value={Number.isNaN(value.numTravelers) ? '' : value.numTravelers}
            onChange={(e) => set('numTravelers', e.target.valueAsNumber)}
            {...described('numTravelers')}
          />
          {err('numTravelers')}
        </label>
        <label className="field">
          <span>Budget (USD, total)</span>
          <input
            type="number"
            min={1}
            step={100}
            value={Number.isNaN(value.budgetCeilingUsd) ? '' : value.budgetCeilingUsd}
            onChange={(e) => set('budgetCeilingUsd', e.target.valueAsNumber)}
            {...described('budgetCeilingUsd')}
          />
          {err('budgetCeilingUsd')}
        </label>
      </div>

      <div className="row-2">
        <label className="field">
          <span>Who’s going</span>
          <select value={value.travelerProfile} onChange={(e) => set('travelerProfile', e.target.value as TravelerProfile)}>
            {PROFILES.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Cabin</span>
          <select value={value.flightClass} onChange={(e) => set('flightClass', e.target.value as FlightClass)}>
            {CABINS.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <fieldset className="field">
        <legend>Budget style</legend>
        <div className="segmented">
          {STYLES.map((s) => (
            <label key={s.value} className={value.budgetStyle === s.value ? 'on' : ''}>
              <input type="radio" name="style" checked={value.budgetStyle === s.value} onChange={() => set('budgetStyle', s.value)} />
              {s.label}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="field">
        <legend>Pace</legend>
        <div className="segmented">
          {PACES.map((s) => (
            <label key={s.value} className={value.pacePreference === s.value ? 'on' : ''}>
              <input type="radio" name="pace" checked={value.pacePreference === s.value} onChange={() => set('pacePreference', s.value)} />
              {s.label}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="field">
        <legend>Interested in</legend>
        <div className="chips">
          {CATEGORIES.map((c) => (
            <button type="button" key={c} aria-pressed={value.interests.includes(c)} onClick={() => toggle('interests', c)}>
              {labelCategory(c)}
            </button>
          ))}
          {custom.map((c) => (
            <button
              type="button"
              key={`custom-${c}`}
              aria-pressed="true"
              className="chip-custom"
              aria-label={`Remove ${c}`}
              onClick={() => set('customInterests', custom.filter((x) => x !== c))}
            >
              {c} <span aria-hidden="true">×</span>
            </button>
          ))}
        </div>
        {custom.length < MAX_CUSTOM_INTERESTS && (
          <div className="add-row">
            <input
              type="text"
              aria-label="Your own interest"
              placeholder="Add your own, e.g. jazz, street art"
              maxLength={MAX_INTEREST_LENGTH}
              value={interestText}
              onChange={(e) => setInterestText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  addInterest()
                }
              }}
            />
            <button type="button" className="add-btn" onClick={addInterest} disabled={!interestText.trim()}>
              Add
            </button>
          </div>
        )}
        {err('customInterests')}
      </fieldset>

      <fieldset className="field">
        <legend>Skip</legend>
        <div className="chips chips-avoid">
          {CATEGORIES.map((c) => (
            <button type="button" key={c} aria-pressed={value.avoidActivities.includes(c)} onClick={() => toggle('avoidActivities', c)}>
              {labelCategory(c)}
            </button>
          ))}
        </div>
        {err('avoidActivities')}
      </fieldset>

      <label className="field">
        <span>Must see (comma separated)</span>
        <input type="text" value={mustVisitText} placeholder="Optional. Places you must see" onChange={(e) => setMustVisitText(e.target.value)} />
      </label>

      <fieldset className="field events">
        <legend>Fixed plans</legend>
        <p className="hint">Already booked something, like a wedding or a concert? Add it and the agents plan the trip around it.</p>
        {events.map((e, i) => (
          <div className="event-card" key={i} role="group" aria-label={`Fixed event ${i + 1}`}>
            <label className="field">
              <span>What</span>
              <input type="text" value={e.title} placeholder="e.g. Dana and Yoni’s wedding" maxLength={MAX_EVENT_TITLE} onChange={(ev) => setEvent(i, { title: ev.target.value })} />
            </label>
            <label className="field">
              <span>Date</span>
              <input type="date" value={e.date} min={value.departureDate} max={value.returnDate} onChange={(ev) => setEvent(i, { date: ev.target.value })} />
            </label>
            <div className="row-2">
              <label className="field">
                <span>From</span>
                <input type="time" value={e.start} onChange={(ev) => setEvent(i, { start: ev.target.value })} />
              </label>
              <label className="field">
                <span>Until</span>
                <input type="time" value={e.end} onChange={(ev) => setEvent(i, { end: ev.target.value })} />
              </label>
            </div>
            <label className="field">
              <span>Where (optional)</span>
              <input type="text" value={e.location ?? ''} placeholder="Venue or address" maxLength={MAX_EVENT_LOCATION} onChange={(ev) => setEvent(i, { location: ev.target.value })} />
            </label>
            <button type="button" className="link muted-link" onClick={() => set('fixedEvents', events.filter((_, j) => j !== i))}>
              Remove this event
            </button>
          </div>
        ))}
        {events.length < MAX_FIXED_EVENTS && (
          <button type="button" className="add-btn" onClick={addEvent}>
            + Add a fixed event
          </button>
        )}
        {err('fixedEvents')}
      </fieldset>

      <button className="primary" type="submit" disabled={busy}>
        {busy ? 'Planning…' : 'Plan my trip'}
      </button>
    </form>
  )
}
