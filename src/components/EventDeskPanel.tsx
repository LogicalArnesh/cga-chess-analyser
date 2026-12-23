import { useState } from 'react'

export type EventDeskMatch = {
  provider: string
  gameId: string
  white: string
  black: string
  status: string
  details: string
  url?: string
}

type Tab = 'vote' | 'standings' | 'schedule' | 'match' | 'info'
const tabs: { id: Tab; label: string }[] = [
  { id: 'vote', label: 'Vote' },
  { id: 'standings', label: 'Standings' },
  { id: 'schedule', label: 'Schedule' },
  { id: 'match', label: 'Match' },
  { id: 'info', label: 'Info' },
]
const CCC_URL = 'https://www.chess.com/computer-chess-championship'

export function EventDeskPanel({ match }: { match: EventDeskMatch }) {
  const [tab, setTab] = useState<Tab>('match')
  return (
    <section className="cga-panel cga-event-desk" aria-label="Tournament and event information">
      <div className="cga-event-head">
        <div>
          <div className="cga-panel-heading">
            <span>EVENT DESK</span>
            <span className="cga-panel-kicker">SPECTATOR CENTRE</span>
          </div>
          <h3>Computer chess & live events</h3>
        </div>
        <span className="cga-event-source">PUBLIC DATA</span>
      </div>
      <nav className="cga-event-tabs" aria-label="Event information tabs">
        {tabs.map((item) => (
          <button key={item.id} type="button" className={tab === item.id ? 'is-active' : ''}
            aria-pressed={tab === item.id} onClick={() => setTab(item.id)}>
            {item.label}
          </button>
        ))}
      </nav>
      <div className="cga-event-content">
        {tab === 'match' && (
          <div className="cga-event-match">
            <div className="cga-event-match-status">{match.status}</div>
            <div className="cga-event-versus">
              <div><small>WHITE</small><strong>{match.white || '—'}</strong></div>
              <span>VS</span>
              <div><small>BLACK</small><strong>{match.black || '—'}</strong></div>
            </div>
            <div className="cga-event-meta">
              <span>{match.provider}</span>
              <span>{match.details || 'No extra match details'}</span>
            </div>
            {match.gameId && <div className="cga-event-id">GAME ID · {match.gameId}</div>}
            {match.url && <a className="cga-event-source-link" href={match.url} target="_blank" rel="noreferrer">Open selected source game ↗</a>}
          </div>
        )}
        {tab === 'vote' && <p>Community voting belongs to the official event page. CGA does not invent vote totals or imply an unsupported voting integration.</p>}
        {tab === 'standings' && <p>Verified tournament standings are not included in the current public game feed. Use the official CCC page for authoritative standings.</p>}
        {tab === 'schedule' && <p>Round schedules are not exposed by the selected game record. The official CCC page provides current event scheduling.</p>}
        {tab === 'info' && (
          <div className="cga-event-info">
            <p><strong>Live games:</strong> Lichess public games can be polled as delayed spectator updates. Engine assistance remains paused during an ongoing competitive game.</p>
            <p><strong>Chess.com:</strong> The documented PubAPI provides public player and archive data; it is not a documented real-time game-stream endpoint.</p>
            <p><strong>CCC metrics:</strong> Evaluation, depth, nodes, search time, speed and tablebase hits are displayed only when CGA's own Stockfish search reports them.</p>
          </div>
        )}
      </div>
      <div className="cga-event-footer">
        <a href={CCC_URL} target="_blank" rel="noreferrer">OPEN OFFICIAL CCC PAGE ↗</a>
        <small>Independent CGA viewer · not affiliated with Chess.com</small>
      </div>
    </section>
  )
}
