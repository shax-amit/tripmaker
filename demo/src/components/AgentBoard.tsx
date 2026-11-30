import type { AgentEvent, AgentName } from '../lib/types'

const AGENTS: { name: AgentName; role: string }[] = [
  { name: 'Orchestrator', role: 'Splits the request, passes data between agents, resolves conflicts' },
  { name: 'Flights & Hotels', role: 'Finds and ranks flights and a place to stay' },
  { name: 'Attractions & Routes', role: 'Builds each day around one neighbourhood' },
  { name: 'Budget', role: 'Checks every dollar with plain arithmetic, asks for a replan if needed' },
]

interface Props {
  events: AgentEvent[]
  shown: number
  running: boolean
  onSkip: () => void
}

export function AgentBoard({ events, shown, running, onSkip }: Props) {
  const visible = events.slice(0, shown)
  const current = running ? visible[visible.length - 1] : undefined

  return (
    <section className="board" aria-labelledby="board-title">
      <div className="board-head">
        <h2 id="board-title">Agents at work</h2>
        {running && (
          <button type="button" className="link" onClick={onSkip}>
            Skip to the plan
          </button>
        )}
      </div>
      <ol className="lanes">
        {AGENTS.map((a) => {
          const mine = visible.filter((e) => e.agent === a.name)
          const last = mine[mine.length - 1]
          const state = !last ? 'idle' : current?.agent === a.name ? 'working' : last.tone
          return (
            <li key={a.name} className={`lane lane-${state}`}>
              <span className="lane-dot" aria-hidden="true" />
              <div className="lane-name">
                <strong>{a.name}</strong>
                <span>{a.role}</span>
              </div>
              <p className="lane-msg" aria-live={current?.agent === a.name ? 'polite' : undefined}>
                {last ? last.message : 'Waiting'}
              </p>
            </li>
          )
        })}
      </ol>
      {visible.length > 0 && (
        <details className="log">
          <summary>Full message log ({visible.length})</summary>
          <ol>
            {visible.map((e, i) => (
              <li key={i} className={`log-${e.tone}`}>
                <span className="log-agent">{e.agent}</span>
                <span>{e.message}</span>
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  )
}
