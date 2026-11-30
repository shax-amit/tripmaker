import { useEffect, useMemo, useRef, useState } from 'react'
import { AgentBoard } from './components/AgentBoard'
import { Results } from './components/Results'
import { TripForm } from './components/TripForm'
import { planTrip } from './lib/planner'
import type { FinalTripPlan, UserPreferences } from './lib/types'
import { PRESETS } from './presets'

const STEP_MS = 420

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

export default function App() {
  const [prefs, setPrefs] = useState<UserPreferences>(PRESETS[0].prefs)
  const [plan, setPlan] = useState<FinalTripPlan | null>(null)
  const [shown, setShown] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const resultsRef = useRef<HTMLDivElement>(null)

  const total = plan?.events.length ?? 0
  const running = plan !== null && shown < total
  const done = plan !== null && shown >= total

  useEffect(() => {
    if (!running) return
    const t = window.setTimeout(() => setShown((s) => s + 1), STEP_MS)
    return () => window.clearTimeout(t)
  }, [running, shown])

  useEffect(() => {
    if (done) resultsRef.current?.focus()
  }, [done])

  const run = (p: UserPreferences) => {
    setError(null)
    try {
      const result = planTrip(p)
      setPlan(result)
      setShown(prefersReducedMotion() ? result.events.length : 1)
    } catch (e) {
      setPlan(null)
      setError(e instanceof Error ? e.message : 'Something went wrong while planning.')
    }
  }

  const presetButtons = useMemo(
    () =>
      PRESETS.map((pr) => (
        <button
          key={pr.label}
          type="button"
          className="preset"
          onClick={() => {
            const p = pr.prefs()
            setPrefs(p)
            run(p)
          }}
        >
          <strong>{pr.label}</strong>
          <span>{pr.note}</span>
        </button>
      )),
    [],
  )

  return (
    <div className="page">
      <header className="masthead">
        <p className="brand">TripMaker</p>
        <p className="demo-note">
          Client-side demo. Every flight, hotel and price is sample data, and the four agents are simulated in your browser. No AI, server or database.
        </p>
      </header>

      <main className="layout">
        <aside className="side">
          <TripForm value={prefs} onChange={setPrefs} onSubmit={run} busy={running} />
        </aside>

        <div className="work">
          {!plan && !error && (
            <section className="intro" aria-labelledby="intro-title">
              <h1 id="intro-title">Four agents plan your trip together, and show their work.</h1>
              <p>
                Fill in the form, or start from an example. You will see each agent pick up its part, a budget check, and a replan whenever the plan does not fit.
              </p>
              <div className="presets">{presetButtons}</div>
            </section>
          )}

          {error && (
            <p className="notice notice-error" role="alert">
              {error}
            </p>
          )}

          {plan && <AgentBoard events={plan.events} shown={shown} running={running} onSkip={() => setShown(total)} />}

          {done && plan && (
            <div ref={resultsRef} tabIndex={-1} className="results-wrap">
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
          In the full system these steps call live flight, hotel, attraction and weather services through AI agents built with Agno. This demo keeps the
          same rules (budget arithmetic, replanning limit, one neighbourhood per day) so the behaviour can be reviewed before any of that exists.
        </p>
      </footer>
    </div>
  )
}
