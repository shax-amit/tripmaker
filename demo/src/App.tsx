import { useCallback, useEffect, useRef, useState } from 'react'
import { AgentBoard } from './components/AgentBoard'
import { AuthPanel } from './components/AuthPanel'
import { MyTrips } from './components/MyTrips'
import { Results } from './components/Results'
import { TripForm } from './components/TripForm'
import { TripPhoto } from './components/TripPhoto'
import { ApiError, api, waitForPlan } from './lib/api'
import type { Trip, TripSummary } from './lib/api'
import { useAuth } from './lib/auth'
import { planTrip } from './lib/planner'
import type { FinalTripPlan, UserPreferences } from './lib/types'
import { listOr, SAMPLE_DESTINATIONS, SAMPLE_ORIGINS } from './lib/places'
import { PRESETS } from './presets'

const STEP_MS = 420

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

function describeError(e: unknown): string {
  if (e instanceof ApiError && e.details) return `${e.message} ${Object.values(e.details).join(' ')}`
  if (e instanceof ApiError && e.status === 401) return 'Your session has ended. Sign in again to save trips.'
  return e instanceof Error ? e.message : 'Something went wrong while planning.'
}

export default function App() {
  const auth = useAuth()
  // The form starts from the first example, but with no must-see places: those are the user's own choice.
  const [prefs, setPrefs] = useState<UserPreferences>(() => ({ ...PRESETS[0].prefs(), mustVisit: [] }))
  const [plan, setPlan] = useState<FinalTripPlan | null>(null)
  const [savedTrip, setSavedTrip] = useState<Trip | null>(null)
  const [shown, setShown] = useState(0)
  const [waiting, setWaiting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [trips, setTrips] = useState<TripSummary[] | null>(null)
  const [tripsError, setTripsError] = useState<string | null>(null)
  const resultsRef = useRef<HTMLDivElement>(null)

  const total = plan?.events.length ?? 0
  const running = plan !== null && shown < total
  const done = plan !== null && shown >= total
  const busy = running || waiting

  useEffect(() => {
    if (!running) return
    const t = window.setTimeout(() => setShown((s) => s + 1), STEP_MS)
    return () => window.clearTimeout(t)
  }, [running, shown])

  useEffect(() => {
    if (done) resultsRef.current?.focus()
  }, [done])

  const refreshTrips = useCallback(async () => {
    try {
      setTrips(await api.listTrips())
      setTripsError(null)
    } catch (e) {
      setTripsError(describeError(e))
    }
  }, [])

  // When the signed-in user changes, forget the previous user's trips (state reset during render).
  const userId = auth.user?.id
  const [tripsOwner, setTripsOwner] = useState(userId)
  if (tripsOwner !== userId) {
    setTripsOwner(userId)
    setTrips(null)
    setSavedTrip(null)
  }
  useEffect(() => {
    // Loading data from the API is the external sync this effect exists for.
    // oxlint-disable-next-line react/set-state-in-effect
    if (userId) void refreshTrips()
  }, [userId, auth.version, refreshTrips])

  const show = (result: FinalTripPlan, animate: boolean) => {
    setPlan(result)
    setShown(animate && !prefersReducedMotion() ? 1 : result.events.length)
  }

  const run = async (p: UserPreferences) => {
    setError(null)
    setSavedTrip(null)
    if (!auth.user) {
      // Signed out: plan in the browser, nothing is saved.
      try {
        show(planTrip(p), true)
      } catch (e) {
        setPlan(null)
        setError(describeError(e))
      }
      return
    }
    // Signed in: the server plans it in a background function and saves it.
    setPlan(null)
    setWaiting(true)
    try {
      const created = await api.createTrip(p)
      void refreshTrips()
      const trip = await waitForPlan(created.id)
      if (trip.status === 'failed' || !trip.plan) throw new Error(trip.error ?? 'Planning failed.')
      setSavedTrip(trip)
      show(trip.plan, true)
    } catch (e) {
      setError(describeError(e))
    } finally {
      setWaiting(false)
      void refreshTrips()
    }
  }

  const openTrip = async (id: string) => {
    setError(null)
    try {
      const trip = await api.getTrip(id)
      if (!trip.plan) throw new Error('This trip has no plan yet.')
      setPrefs(trip.preferences)
      setSavedTrip(trip)
      show(trip.plan, false)
    } catch (e) {
      setError(describeError(e))
    }
  }

  const deleteTrip = async (id: string) => {
    try {
      await api.deleteTrip(id)
      if (savedTrip?.id === id) {
        setSavedTrip(null)
        setPlan(null)
      }
    } catch (e) {
      setTripsError(describeError(e))
    }
    void refreshTrips()
  }

  const presetButtons = PRESETS.map((pr) => (
    <button
      key={pr.label}
      type="button"
      className="preset"
      disabled={busy}
      onClick={() => {
        const p = pr.prefs()
        setPrefs(p)
        void run(p)
      }}
    >
      <strong>{pr.label}</strong>
      <span>{pr.note}</span>
    </button>
  ))

  return (
    <div className="page">
      <header className="masthead">
        <p className="brand">TripMaker</p>
        <p className="demo-note">
          {auth.user
            ? 'Signed in. AI agents research flights, hotels and attractions for any city, and your trips are saved to your account. Prices are AI estimates.'
            : `Demo with sample data: trips from ${listOr(SAMPLE_ORIGINS)} to ${listOr(SAMPLE_DESTINATIONS)}, planned in your browser. Sign in to plan any city with the AI agents.`}
        </p>
        <AuthPanel user={auth.user} ready={auth.ready} local={auth.local} onSignIn={auth.signIn} onSignUp={auth.signUp} onSignOut={auth.signOut} />
      </header>

      {auth.notice && (
        <p className="notice notice-ok banner" role="status">
          {auth.notice}{' '}
          <button type="button" className="link" onClick={auth.clearNotice}>
            Dismiss
          </button>
        </p>
      )}

      <main className="layout">
        <aside className="side">
          <TripForm value={prefs} onChange={setPrefs} onSubmit={(p) => void run(p)} busy={busy} />
          {auth.user && (
            <MyTrips trips={trips} error={tripsError} activeId={savedTrip?.id ?? null} onOpen={(id) => void openTrip(id)} onDelete={(id) => void deleteTrip(id)} />
          )}
        </aside>

        <div className="work">
          {!plan && !error && !waiting && (
            <section className="intro" aria-labelledby="intro-title">
              <h1 id="intro-title">Four agents plan your trip together, and show their work.</h1>
              <p>
                Fill in the form, or start from an example. You will see each agent pick up its part, a budget check, and a replan whenever the plan does not fit.
              </p>
              <div className="presets">{presetButtons}</div>
            </section>
          )}

          {waiting && (
            <p className="notice notice-ok" role="status">
              Saved your request. The AI agents are researching and planning it on the server. This can take up to a minute…
            </p>
          )}

          {error && (
            <p className="notice notice-error" role="alert">
              {error}
            </p>
          )}

          {plan && <AgentBoard events={plan.events} shown={shown} running={running} onSkip={() => setShown(total)} />}

          {done && plan && (
            <div ref={resultsRef} tabIndex={-1} className="results-wrap">
              {savedTrip && (
                <TripPhoto
                  key={savedTrip.id}
                  trip={savedTrip}
                  onChange={(hasPhoto) => {
                    setSavedTrip({ ...savedTrip, hasPhoto })
                    void refreshTrips()
                  }}
                />
              )}
              <Results plan={plan} />
              <div className="again">
                <p className="muted">Try another example:</p>
                <div className="presets presets-compact">{presetButtons}</div>
              </div>
            </div>
          )}
        </div>
      </main>

      <footer className="foot">
        <p>
          The backend runs on Netlify: Functions for the API and the background planner, Netlify Database for saved trips, Blobs for photos and Identity
          for accounts. Signed in, Claude (through Netlify AI Gateway) researches each trip and the planner checks the schedule and the budget. Prices are
          estimates, not live fares.
        </p>
      </footer>
    </div>
  )
}
