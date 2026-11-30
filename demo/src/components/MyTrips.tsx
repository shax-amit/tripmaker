import type { TripSummary } from '../lib/api'

const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`

const STATUS_TEXT: Record<TripSummary['status'], string> = {
  queued: 'Waiting for the agents',
  planning: 'Agents are planning',
  done: 'Ready',
  failed: 'Planning failed',
}

interface Props {
  trips: TripSummary[] | null
  error: string | null
  activeId: string | null
  onOpen: (id: string) => void
  onDelete: (id: string) => void
}

export function MyTrips({ trips, error, activeId, onOpen, onDelete }: Props) {
  return (
    <section className="my-trips" aria-labelledby="my-trips-title">
      <h2 id="my-trips-title" className="form-title">
        My trips
      </h2>
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
      {trips === null && !error && <p className="muted">Loading your trips…</p>}
      {trips?.length === 0 && <p className="muted">No saved trips yet. Plans you make while signed in are saved here.</p>}
      {trips && trips.length > 0 && (
        <ul className="trip-list">
          {trips.map((t) => (
            <li key={t.id} className={t.id === activeId ? 'active' : ''}>
              <button type="button" className="trip-open" onClick={() => onOpen(t.id)} disabled={t.status !== 'done'}>
                <strong>{t.title}</strong>
                <span className={`trip-status trip-${t.status}`}>
                  {STATUS_TEXT[t.status]}
                  {t.totalUsd !== null && `, ${usd(t.totalUsd)}`}
                  {t.hasPhoto && ', has photo'}
                </span>
              </button>
              <button
                type="button"
                className="link trip-delete"
                aria-label={`Delete ${t.title}`}
                onClick={() => {
                  if (window.confirm(`Delete “${t.title}”? This cannot be undone.`)) onDelete(t.id)
                }}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
