import type { KeyboardEvent } from 'react'
import type { EngineLine, GameAnalysis } from '../types/chess'
import { formatEval } from '../lib/analysis'
import { AnalysisCharts } from './AnalysisCharts'

export type LiveMoveTelemetry = {
  san: string
  evalBeforeWhite: number | null
  depth?: number
  nodes?: number
  nps?: number
  timeMs?: number
  tbhits?: number
}

type Props = {
  analysis: GameAnalysis | null
  selectedMoveIndex: number
  liveMoveReviews: LiveMoveTelemetry[]
  currentEval: number | null
  currentLine?: EngineLine
  cursorIndex: number
  onSelectMove: (index: number) => void
  onSelectLivePosition: (positionIndex: number) => void
}

function compact(value?: number) {
  if (value === undefined || !Number.isFinite(value)) return '—'
  if (value >= 1e9) return (value / 1e9).toFixed(2) + 'B'
  if (value >= 1e6) return (value / 1e6).toFixed(2) + 'M'
  if (value >= 1e3) return (value / 1e3).toFixed(1) + 'K'
  return Math.round(value).toString()
}

function elapsed(value?: number) {
  if (value === undefined || !Number.isFinite(value)) return '—'
  return value >= 1000 ? (value / 1000).toFixed(2) + 's' : Math.round(value) + 'ms'
}

export function ArenaTelemetryPanel({
  analysis, selectedMoveIndex, liveMoveReviews, currentEval, currentLine,
  cursorIndex, onSelectMove, onSelectLivePosition,
}: Props) {
  const selected = analysis && selectedMoveIndex >= 0 ? analysis.moves[selectedMoveIndex] : undefined
  const maxPosition = Math.max(liveMoveReviews.length, cursorIndex, 1)
  const points = liveMoveReviews.map((move, index) => ({
    index, value: move.evalBeforeWhite, label: move.san,
  }))
  if (!analysis && currentEval !== null) points.push({
    index: cursorIndex, value: currentEval, label: 'Current position',
  })
  const valid = points.filter((point): point is { index: number; value: number; label: string } => point.value !== null)
  const bound = Math.max(200, Math.min(2500, Math.ceil(Math.max(200, ...valid.map((point) => Math.abs(point.value))) / 100) * 100))
  const xAt = (index: number) => 32 + (index / maxPosition) * 690
  const yAt = (value: number) => 89 - (Math.max(-bound, Math.min(bound, value)) / bound) * 62
  const path = valid.map((point) => xAt(point.index).toFixed(1) + ',' + yAt(point.value).toFixed(1)).join(' ')
  const metric = {
    eval: analysis ? (selected ? formatEval(selected.evalAfter) : '—') : currentEval === null ? '—' : formatEval(currentEval),
    depth: analysis ? selected?.searchDepth ?? selected?.depth ?? '—' : currentLine?.depth ?? '—',
    nodes: compact(analysis ? selected?.searchNodes : currentLine?.nodes),
    time: elapsed(analysis ? selected?.searchTimeMs : currentLine?.time),
    speed: compact(analysis ? selected?.searchNps : currentLine?.nps),
    tb: compact(analysis ? selected?.searchTablebaseHits : currentLine?.tbhits),
  }

  const handlePointKey = (event: KeyboardEvent<SVGGElement>, index: number) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onSelectLivePosition(index)
    }
  }

  return (
    <section className="cga-panel cga-telemetry-panel" aria-label="Engine telemetry and move graph">
      <div className="cga-panel-heading">
        <span>ENGINE TELEMETRY</span>
        <span className="cga-panel-kicker">{analysis ? 'FULL GAME REVIEW' : 'CURRENT POSITION'}</span>
      </div>
      <div className="cga-telemetry-metrics">
        <div><span>EVAL</span><strong>{metric.eval}</strong></div>
        <div><span>DEPTH</span><strong>{metric.depth}</strong></div>
        <div><span>NODES</span><strong>{metric.nodes}</strong></div>
        <div><span>TIME</span><strong>{metric.time}</strong></div>
        <div><span>SPEED</span><strong>{metric.speed}</strong></div>
        <div><span>TB HITS</span><strong>{metric.tb}</strong></div>
      </div>
      {analysis ? (
        <AnalysisCharts analysis={analysis} selectedMoveIndex={selectedMoveIndex} onSelectMove={onSelectMove} />
      ) : valid.length >= 2 ? (
        <div className="cga-live-eval-chart">
          <div className="cga-live-eval-chart-heading">
            <strong>LIVE POSITION EVALUATION</strong>
            <span>White perspective · select a point to return to that position</span>
          </div>
          <svg viewBox="0 0 760 132" role="img" aria-label="Measured evaluation across played positions">
            {[-bound, -bound / 2, 0, bound / 2, bound].map((tick, index) => (
              <g key={index}>
                <line x1="32" y1={yAt(tick)} x2="722" y2={yAt(tick)} className={tick === 0 ? 'cga-live-eval-zero' : 'cga-live-eval-grid'} />
                <text x="25" y={yAt(tick) + 3} textAnchor="end">{formatEval(tick)}</text>
              </g>
            ))}
            <polyline points={path} className="cga-live-eval-line" />
            {valid.map((point) => (
              <g
                key={point.index}
                role="button"
                tabIndex={0}
                aria-label={'Position ' + point.index + ', ' + formatEval(point.value)}
                onClick={() => onSelectLivePosition(point.index)}
                onKeyDown={(event) => handlePointKey(event, point.index)}
              >
                <circle cx={xAt(point.index)} cy={yAt(point.value)} r="4.5"
                  className={point.index === cursorIndex ? 'cga-live-eval-point is-current' : 'cga-live-eval-point'} />
                <title>{point.label} · {formatEval(point.value)}</title>
              </g>
            ))}
            <text x="32" y="124">START</text>
            <text x="722" y="124" textAnchor="end">CURRENT POSITION</text>
          </svg>
        </div>
      ) : (
        <div className="cga-chart-empty">
          {liveMoveReviews.length === 0
            ? 'The metrics above show the active search. Move-by-move graphs build as the local study progresses; completed imported games get the full telemetry charts.'
            : 'Stockfish has not yet returned enough settled position scores to draw a reliable trend. Unmeasured positions are left blank.'}
        </div>
      )}
    </section>
  )
}
