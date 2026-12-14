import { useState } from 'react'
import type { BudgetLineItem, ChecklistItem, DailyPlan, FinalTripPlan, FlightOption, ScheduledActivity } from '../lib/types'
import { labelCategory } from '../lib/validation'

const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`

const fmtDate = (iso: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { ...opts, timeZone: 'UTC' })

const fmtDuration = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`

const STYLE_LABEL = { BACKPACKER: 'Backpacker', MID_RANGE: 'Mid-range', LUXURY: 'Luxury', ULTRA_LUXURY: 'Ultra luxury' }
const PROFILE_LABEL = { SOLO: 'Solo', COUPLE: 'Couple', FRIENDS_GROUP: 'Friends', FAMILY_WITH_KIDS: 'Family', SENIOR: 'Seniors' }

const CATEGORY_LABEL: Record<string, string> = {
  FLIGHTS_OUTBOUND: 'Flight out',
  FLIGHTS_RETURN: 'Flight back',
  ACCOMMODATION: 'Hotel',
  ACTIVITIES: 'Activities',
  MEALS: 'Meals',
  LOCAL_TRANSPORT: 'Local transport',
  MISC: 'Extras',
}

function statusText(plan: FinalTripPlan) {
  const b = plan.budget
  if (b.kind === 'violation') return { tone: 'error', text: `${usd(b.overageUsd)} over budget` }
  if (b.status === 'LOW_BUFFER') return { tone: 'warn', text: `Within budget, ${usd(b.remainingBudgetUsd)} to spare` }
  return { tone: 'ok', text: `Within budget, ${usd(b.remainingBudgetUsd)} to spare` }
}

export function Results({ plan }: { plan: FinalTripPlan }) {
  const p = plan.preferences
  const status = statusText(plan)
  const nights = plan.tripDays - 1
  return (
    <article className="results" aria-labelledby="trip-title">
      <header className="trip-head">
        <h2 id="trip-title" className="route">
          <span>{plan.originName}</span>
          <span className="route-line" aria-hidden="true" />
          <span>{plan.destinationName.split(',')[0]}</span>
        </h2>
        <p className="trip-meta">
          {fmtDate(p.departureDate, { day: 'numeric', month: 'long' })} to {fmtDate(p.returnDate, { day: 'numeric', month: 'long', year: 'numeric' })}, {nights} nights.{' '}
          {p.numTravelers} {p.numTravelers === 1 ? 'traveler' : 'travelers'} ({PROFILE_LABEL[p.travelerProfile]}), {STYLE_LABEL[p.budgetStyle].toLowerCase()} style.
        </p>
        <div className="totals">
          <p className="total">
            {usd(plan.budget.totalSpentUsd)}
            <span> of {usd(p.budgetCeilingUsd)}</span>
          </p>
          <p className={`status status-${status.tone}`}>{status.text}</p>
          {plan.dataSource === 'ai' && <p className="replans">Researched by the AI agents. Flights, hotels and prices are estimates, not live fares.</p>}
          {plan.replanCycles > 0 && (
            <p className="replans">
              Replanned {plan.replanCycles} {plan.replanCycles === 1 ? 'time' : 'times'} to fit the budget
            </p>
          )}
        </div>
      </header>

      <section className="block" aria-labelledby="flights-title">
        <h3 id="flights-title">Flights</h3>
        {plan.dataSource === 'ai' && <p className="muted small">Typical options found by the AI agents. Confirm the exact flight, times and price when you book.</p>}
        <FlightRow label="Out" date={p.departureDate} f={plan.outbound} />
        <FlightRow label="Back" date={p.returnDate} f={plan.inbound} />
      </section>

      <section className="block" aria-labelledby="hotel-title">
        <h3 id="hotel-title">Stay</h3>
        <div className="hotel">
          <div>
            <p className="hotel-name">{plan.hotel.name}</p>
            <p className="muted">
              {'★'.repeat(plan.hotel.stars)}
              <span className="sr-only">{plan.hotel.stars} stars</span> in {plan.hotel.district}, {plan.hotel.distanceToCenterKm} km from the centre
            </p>
          </div>
          <p className="price">
            {usd(plan.hotel.nightlyRateUsd)} a night
            <span>
              {usd(plan.hotel.totalCostUsd)} for {plan.hotel.numNights} nights
            </span>
          </p>
        </div>
      </section>

      <section className="block" aria-labelledby="days-title">
        <h3 id="days-title">Day by day</h3>
        <ol className="days">
          {plan.days.map((d) => (
            <DayCard key={d.dayNumber} d={d} travelers={p.numTravelers} />
          ))}
        </ol>
        {plan.unscheduledMustVisit.length > 0 && (
          <p className="notice notice-warn">Not in the plan: {plan.unscheduledMustVisit.join(', ')}. See the conflict log below.</p>
        )}
      </section>

      <BudgetBlock plan={plan} />

      <section className="block" aria-labelledby="conflicts-title">
        <h3 id="conflicts-title">Conflicts the agents resolved</h3>
        {plan.conflicts.length === 0 ? (
          <p className="muted">None. Everything fitted on the first pass.</p>
        ) : (
          <ul className="conflicts">
            {plan.conflicts.map((c) => (
              <li key={c.id} className={`conflict conflict-${c.status.toLowerCase()}`}>
                <p className="conflict-type">
                  {c.type.charAt(0) + c.type.slice(1).toLowerCase()}
                  {c.replanCycle ? `, replan ${c.replanCycle}` : ''}
                  <span className="conflict-status">{c.status.charAt(0) + c.status.slice(1).toLowerCase()}</span>
                </p>
                <p>{c.description}</p>
                <p className="muted">{c.resolution}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {plan.checklist && plan.checklist.length > 0 && <Checklist items={plan.checklist} />}
    </article>
  )
}

const KIND_LABEL: Record<ChecklistItem['kind'], string> = {
  FLIGHT: 'Flights',
  HOTEL: 'Stay',
  TICKETS: 'Tickets',
  EVENT: 'Your event',
  CHECK: 'Check first',
  DOCUMENTS: 'Documents',
}

function Checklist({ items }: { items: ChecklistItem[] }) {
  const [done, setDone] = useState<Set<number>>(() => new Set())
  const toggle = (i: number) =>
    setDone((prev) => {
      const next = new Set(prev)
      if (next.has(i)) next.delete(i)
      else next.add(i)
      return next
    })
  return (
    <section className="block" aria-labelledby="checklist-title">
      <h3 id="checklist-title">Book before you go</h3>
      <p className="muted small">
        {done.size} of {items.length} done. Tick items off as you book them.
      </p>
      <ul className="checklist">
        {items.map((it, i) => (
          <li key={`${it.kind}-${i}`} className={`check-item check-${it.kind.toLowerCase()}${done.has(i) ? ' is-done' : ''}`}>
            <label>
              <input type="checkbox" checked={done.has(i)} onChange={() => toggle(i)} />
              <span className="check-body">
                <span className="check-title">
                  {it.title}
                  <span className="check-kind">{KIND_LABEL[it.kind]}</span>
                </span>
                <span className="check-detail">{it.detail}</span>
                <span className="check-when">{it.when}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  )
}

function FlightRow({ label, date, f }: { label: string; date: string; f: FlightOption }) {
  return (
    <div className="flight">
      <p className="flight-label">
        {label}
        <span>{fmtDate(date)}</span>
      </p>
      <div className="flight-leg">
        <p className="flight-end">
          <strong>{f.departTime}</strong>
          <span>{f.from}</span>
        </p>
        <div className="flight-path">
          <span className="flight-dur">{fmtDuration(f.durationMinutes)}</span>
          <span className="flight-line" aria-hidden="true" />
          <span className="flight-stops">{f.numStops === 0 ? 'Direct' : `${f.numStops} stop`}</span>
        </div>
        <p className="flight-end">
          <strong>
            {f.arriveTime}
            {f.arrivesNextDay && <sup title="Arrives the next day">+1</sup>}
          </strong>
          <span>{f.to}</span>
        </p>
      </div>
      <p className="price">
        {usd(f.totalPriceUsd)}
        <span>
          {f.carrier} {f.flightNumber}
        </span>
      </p>
    </div>
  )
}

function ActivityStop({ a }: { a: ScheduledActivity }) {
  return (
    <li>
      <span className="stop-time">
        {a.start}–{a.end}
      </span>
      <span className="stop-name">
        {a.activity.name}
        {a.isMustVisit && <span className="tag">Must see</span>}
      </span>
      <span className="stop-meta">
        {a.activity.interest ?? labelCategory(a.activity.category)}, {a.activity.costPerPersonUsd === 0 ? 'free' : `${usd(a.activity.costPerPersonUsd)} pp`}
      </span>
    </li>
  )
}

const DAY_TYPE: Record<string, string> = { ARRIVAL: 'Arrival', FULL_DAY: '', DEPARTURE: 'Departure' }

function DayCard({ d, travelers }: { d: DailyPlan; travelers: number }) {
  return (
    <li className="day">
      <div className="day-side">
        <p className="day-num">Day {d.dayNumber}</p>
        <p className="muted">{fmtDate(d.date)}</p>
        {DAY_TYPE[d.dayType] && <p className="day-type">{DAY_TYPE[d.dayType]}</p>}
      </div>
      <div className="day-main">
        <p className="day-where">
          {d.district !== '—' ? d.district : 'Travel day'}
          <span className="muted">{d.weatherNote}</span>
        </p>
        {d.activities.length === 0 && !d.fixedEvents?.length ? (
          <p className="muted">
            {d.dayType === 'DEPARTURE' ? 'No activities. Check out and head to the airport.' : 'No activities. Time to travel and settle in.'}
          </p>
        ) : (
          <ol className="stops">
            {[
              ...d.activities.map((a) => ({ start: a.start, node: <ActivityStop key={a.activity.name} a={a} /> })),
              ...(d.fixedEvents ?? []).map((e) => ({
                start: e.start,
                node: (
                  <li key={`event-${e.title}-${e.start}`} className="stop-fixed">
                    <span className="stop-time">
                      {e.start}–{e.end}
                    </span>
                    <span className="stop-name">
                      {e.title}
                      <span className="tag tag-fixed">Fixed</span>
                    </span>
                    <span className="stop-meta">{e.location || 'Your booked event'}</span>
                  </li>
                ),
              })),
            ]
              .sort((x, y) => x.start.localeCompare(y.start))
              .map((x) => x.node)}
          </ol>
        )}
        {d.meals.length > 0 && (
          <p className="meals">
            {d.meals.map((m) => `${m.type === 'LUNCH' ? 'Lunch' : 'Dinner'} at ${m.name} (${m.cuisine})`).join('. ')}.
          </p>
        )}
      </div>
      <p className="day-cost">
        {usd(d.totalCostUsd)}
        <span>for {travelers}</span>
      </p>
    </li>
  )
}

function BudgetBlock({ plan }: { plan: FinalTripPlan }) {
  const b = plan.budget
  const ceiling = b.budgetCeilingUsd
  const scale = Math.max(ceiling, b.totalSpentUsd)
  const items: BudgetLineItem[] = b.lineItems.filter((i) => i.amountUsd > 0)
  const usable = b.kind === 'report' ? b.usableBudgetUsd : ceiling * 0.9
  return (
    <section className="block" aria-labelledby="budget-title">
      <h3 id="budget-title">Budget check</h3>
      <div className="budget-bar" role="img" aria-label={`Spent ${usd(b.totalSpentUsd)} of ${usd(ceiling)}`}>
        {items.map((i, idx) => (
          <span key={i.category} className={`seg seg-${idx}`} style={{ width: `${(i.amountUsd / scale) * 100}%` }} title={`${CATEGORY_LABEL[i.category]}: ${usd(i.amountUsd)}`} />
        ))}
        <span className="mark mark-usable" style={{ left: `${(usable / scale) * 100}%` }} aria-hidden="true" />
        <span className="mark mark-ceiling" style={{ left: `${(ceiling / scale) * 100}%` }} aria-hidden="true" />
      </div>
      <p className="budget-legend muted">
        The thin line is your plannable budget after the 10% safety reserve. The thick line is your ceiling.
      </p>
      <table className="budget-table">
        <tbody>
          {items.map((i, idx) => (
            <tr key={i.category}>
              <th scope="row">
                <span className={`swatch seg-${idx}`} aria-hidden="true" />
                {CATEGORY_LABEL[i.category]}
              </th>
              <td>{usd(i.amountUsd)}</td>
              <td className="muted">{i.percentageOfTotal}%</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Total</th>
            <td>{usd(b.totalSpentUsd)}</td>
            <td />
          </tr>
          {b.kind === 'report' && (
            <>
              <tr>
                <th scope="row">Safety reserve (10%)</th>
                <td>{usd(b.contingencyBufferUsd)}</td>
                <td className="muted">{b.contingencyUsedUsd > 0 ? `${usd(b.contingencyUsedUsd)} used` : 'untouched'}</td>
              </tr>
              <tr>
                <th scope="row">Left over</th>
                <td>{usd(b.remainingBudgetUsd)}</td>
                <td />
              </tr>
            </>
          )}
          {b.kind === 'violation' && (
            <tr>
              <th scope="row">Over the ceiling by</th>
              <td className="over">{usd(b.overageUsd)}</td>
              <td />
            </tr>
          )}
        </tfoot>
      </table>
    </section>
  )
}
