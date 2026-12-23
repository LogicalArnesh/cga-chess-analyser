import type { KeyboardEvent } from 'react'
import type { AnalyzedMove, EngineLine, GameAnalysis } from '../types/chess'
import { formatEval } from '../lib/analysis'

type LiveReview = {
  fen: string
  san: string
  color: 'w' | 'b'
  loss: number
  classification: string
  scoreWhite: number
}

type Props = {
  analysis: GameAnalysis | null
  selectedMoveIndex: number
  liveMoveReviews: LiveReview[]
  currentEval: number | null
  currentLine?: EngineLine
  cursorIndex: number
  onSelectMove: (index: number) => void
  onSelectLivePosition: (index: number) => void
  secondaryLine?: EngineLine
  secondaryEval?: number | null
}

function compact(n?: number) {
  if (n === undefined || n === null || Number.isNaN(n)) return '—'
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B'
  if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M'
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K'
  return String(Math.round(n))
}

function elapsed(ms?: number) {
  if (ms === undefined || ms === null) return '—'
  const total = Math.max(0, Math.round(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return m + ':' + String(s).padStart(2, '0')
}

export function ArenaTelemetryPanel({
  analysis,
  selectedMoveIndex,
  liveMoveReviews,
  currentEval,
  currentLine,
  cursorIndex,
  onSelectMove,
  onSelectLivePosition,
  secondaryLine,
  secondaryEval,
}: Props) {
  const selected: AnalyzedMove | undefined = analysis?.moves[selectedMoveIndex]
  const primary = {
    eval: analysis ? (selected ? formatEval(selected.evalAfter) : '—') : currentEval === null ? '—' : formatEval(currentEval),
    depth: analysis ? selected?.searchDepth ?? selected?.depth ?? '—' : currentLine?.depth ?? '—',
    nodes: compact(analysis ? selected?.searchNodes : currentLine?.nodes),
    time: elapsed(analysis ? selected?.searchTimeMs : currentLine?.time),
    speed: compact(analysis ? selected?.searchNps : currentLine?.nps),
    tb: compact(analysis ? selected?.searchTablebaseHits : currentLine?.tbhits),
  }
  const secondary = {
    eval: analysis ? '—' : secondaryEval === null || secondaryEval === undefined ? '—' : formatEval(secondaryEval),
    depth: secondaryLine?.depth ?? '—',
    nodes: compact(secondaryLine?.nodes),
    time: elapsed(secondaryLine?.time),
    speed: compact(secondaryLine?.nps),
    tb: compact(secondaryLine?.tbhits),
  }

  const chartPoints = analysis
    ? analysis.moves.map((move, index) => ({ index, score: move.evalAfter / 100, label: move.san }))
    : liveMoveReviews.map((review, index) => ({ index, score: review.scoreWhite / 100, label: review.san }))

  const width = 420
  const height = 140
  const padX = 28
  const padY = 16
  const minScore = -10
  const maxScore = 10
  const toX = (i: number) => padX + (chartPoints.length <= 1 ? 0 : (i / (chartPoints.length - 1)) * (width - padX * 2))
  const toY = (score: number) => {
    const clamped = Math.max(minScore, Math.min(maxScore, score))
    return padY + ((maxScore - clamped) / (maxScore - minScore)) * (height - padY * 2)
  }
  const path = chartPoints.map((point, index) => (index === 0 ? 'M' : 'L') + toX(index) + ' ' + toY(point.score)).join(' ')

  const handlePointKey = (event: KeyboardEvent<SVGGElement>, index: number) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      if (analysis) onSelectMove(index)
      else onSelectLivePosition(index)
    }
  }

  return (
    <section className="cga-panel cga-telemetry-panel cga-ccc-telemetry" aria-label="Engine telemetry and move graph">
      <div className="cga-ccc-metrics-table-wrap">
        <table className="cga-ccc-metrics-table">
          <thead>
            <tr>
              <th>Eval</th>
              <th>Depth</th>
              <th>Nodes</th>
              <th>Time</th>
              <th>Speed</th>
              <th>TB Hits</th>
            </tr>
          </thead>
          <tbody>
            <tr className="is-primary">
              <td>{primary.eval}</td>
              <td>{primary.depth}</td>
              <td>{primary.nodes}</td>
              <td>{primary.time}</td>
              <td>{primary.speed}</td>
              <td>{primary.tb}</td>
            </tr>
            <tr className="is-secondary">
              <td>{secondary.eval}</td>
              <td>{secondary.depth}</td>
              <td>{secondary.nodes}</td>
              <td>{secondary.time}</td>
              <td>{secondary.speed}</td>
              <td>{secondary.tb}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="cga-live-eval-chart cga-ccc-eval-chart" aria-label="Evaluation graph">
        <div className="cga-live-eval-chart-heading">
          <strong>EVAL GRAPH</strong>
          <span>{analysis ? 'Full game review' : 'Live search'} · click a point to jump</span>
        </div>
        <svg viewBox={'0 0 ' + width + ' ' + height} role="img" aria-label="Centipawn evaluation over moves">
          {[ -10, -5, 0, 5, 10 ].map((tick) => (
            <g key={tick}>
              <line className="cga-live-eval-grid" x1={padX} x2={width - padX} y1={toY(tick)} y2={toY(tick)} />
              <text x={6} y={toY(tick) + 3}>{tick}</text>
            </g>
          ))}
          <line className="cga-live-eval-zero" x1={padX} x2={width - padX} y1={toY(0)} y2={toY(0)} />
          {path && <path className="cga-live-eval-line" d={path} />}
          {chartPoints.map((point) => {
            const active = analysis ? point.index === selectedMoveIndex : point.index === cursorIndex
            return (
              <g
                key={point.index}
                tabIndex={0}
                role="button"
                aria-label={'Move ' + (point.index + 1) + ' ' + point.label + ', eval ' + point.score.toFixed(2)}
                onClick={() => analysis ? onSelectMove(point.index) : onSelectLivePosition(point.index)}
                onKeyDown={(event) => handlePointKey(event, point.index)}
              >
                <circle className={'cga-live-eval-point' + (active ? ' is-current' : '')} cx={toX(point.index)} cy={toY(point.score)} r={active ? 4.5 : 3} />
              </g>
            )
          })}
        </svg>
      </div>
    </section>
  )
}
