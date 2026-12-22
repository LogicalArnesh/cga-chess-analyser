import { useMemo, useState } from 'react'
import type { GameAnalysis, MoveClassification } from '../types/chess'
import { CLASSIFICATION_COLORS, CLASSIFICATION_LABELS } from '../types/chess'
import { formatEval } from '../lib/analysis'

type MetricKey = 'evaluation' | 'depth' | 'nodes' | 'time' | 'speed' | 'tablebase'

type MetricDefinition = {
  key: MetricKey
  label: string
  shortLabel: string
  unit: string
  value: (move: GameAnalysis['moves'][number]) => number | undefined
  format: (value: number) => string
}

const compact = (value: number) => {
  if (value >= 1_000_000) return (value / 1_000_000).toFixed(1) + 'M'
  if (value >= 10_000) return (value / 1_000).toFixed(0) + 'k'
  if (value >= 1_000) return (value / 1_000).toFixed(1) + 'k'
  return Math.round(value).toLocaleString()
}

const metrics: MetricDefinition[] = [
  {
    key: 'evaluation', label: 'Evaluation', shortLabel: 'Eval', unit: 'centipawns · White perspective',
    value: (move) => move.evalAfter,
    format: (value) => formatEval(value),
  },
  {
    key: 'depth', label: 'Search depth', shortLabel: 'Depth', unit: 'plies',
    value: (move) => move.searchDepth ?? move.depth,
    format: (value) => Math.round(value).toString(),
  },
  {
    key: 'nodes', label: 'Nodes searched', shortLabel: 'Nodes', unit: 'positions searched',
    value: (move) => move.searchNodes,
    format: compact,
  },
  {
    key: 'time', label: 'Search time', shortLabel: 'Time', unit: 'milliseconds per position',
    value: (move) => move.searchTimeMs,
    format: (value) => value >= 1000 ? (value / 1000).toFixed(2) + 's' : Math.round(value) + 'ms',
  },
  {
    key: 'speed', label: 'Engine speed', shortLabel: 'Speed', unit: 'nodes per second',
    value: (move) => move.searchNps,
    format: compact,
  },
  {
    key: 'tablebase', label: 'Tablebase hits', shortLabel: 'TB Hits', unit: 'tablebase hits reported by UCI',
    value: (move) => move.searchTablebaseHits,
    format: compact,
  },
]

const badClasses: MoveClassification[] = ['blunder', 'missed', 'mistake', 'inaccuracy']

function moveName(move: GameAnalysis['moves'][number], index: number) {
  return move.moveNumber + (move.color === 'w' ? '.' : '…') + move.san + ' · ply ' + (index + 1)
}

function ChartMetric({
  analysis,
  metric,
  selectedMoveIndex,
  onSelectMove,
}: {
  analysis: GameAnalysis
  metric: MetricDefinition
  selectedMoveIndex: number
  onSelectMove: (index: number) => void
}) {
  const values = analysis.moves.map((move) => {
    const value = metric.value(move)
    return Number.isFinite(value) ? value as number : null
  })
  const valid = values.filter((value): value is number => value !== null)
  if (!valid.length) {
    return <div className="cga-chart-empty">This engine metric was not reported for the stored game. Reanalyse the match with this version to collect it.</div>
  }

  const absoluteMax = metric.key === 'evaluation'
    ? Math.max(200, ...valid.map((value) => Math.abs(value)))
    : Math.max(1, ...valid)
  const bound = metric.key === 'evaluation'
    ? Math.min(3000, Math.ceil(absoluteMax / 100) * 100)
    : absoluteMax * 1.08
  const left = 58
  const right = 930
  const top = 24
  const bottom = 205
  const xAt = (index: number) => left + (index / Math.max(1, values.length - 1)) * (right - left)
  const yAt = (value: number) => metric.key === 'evaluation'
    ? top + ((bound - Math.max(-bound, Math.min(bound, value))) / (bound * 2)) * (bottom - top)
    : bottom - (Math.max(0, value) / bound) * (bottom - top)
  const path = values.map((value, index) => value === null ? null : xAt(index).toFixed(1) + ',' + yAt(value).toFixed(1)).filter(Boolean).join(' ')
  const selected = selectedMoveIndex >= 0 && selectedMoveIndex < values.length
    ? values[selectedMoveIndex]
    : null
  const selectedX = selectedMoveIndex >= 0 && selectedMoveIndex < values.length ? xAt(selectedMoveIndex) : null
  const selectedY = selected !== null ? yAt(selected) : null
  const tickValues = metric.key === 'evaluation'
    ? [-bound, -bound / 2, 0, bound / 2, bound]
    : [0, bound / 4, bound / 2, bound * 3 / 4, bound]
  const first = analysis.moves[0]
  const last = analysis.moves[analysis.moves.length - 1]

  return (
    <div className="cga-chart-plot-wrap">
      <div className="cga-chart-unit">{metric.unit}</div>
      <svg className="cga-analysis-svg" viewBox="0 0 960 246" role="img" aria-label={metric.label + ' across the game'}>
        {tickValues.map((tick, index) => {
          const y = yAt(tick)
          return (
            <g key={index}>
              <line x1={left} y1={y} x2={right} y2={y} className={metric.key === 'evaluation' && tick === 0 ? 'cga-chart-zero' : 'cga-chart-gridline'} />
              <text x="48" y={y + 4} textAnchor="end" className="cga-chart-axis-label">
                {metric.key === 'evaluation' ? formatEval(tick) : compact(tick)}
              </text>
            </g>
          )
        })}
        <line x1={left} y1={top} x2={left} y2={bottom} className="cga-chart-axis" />
        <line x1={left} y1={bottom} x2={right} y2={bottom} className="cga-chart-axis" />
        {path && <polyline points={path} className="cga-chart-line" />}
        {analysis.moves.map((move, index) => {
          const value = values[index]
          if (value === null) return null
          const critical = badClasses.includes(move.classification)
          const isSelected = selectedMoveIndex === index
          if (!critical && !isSelected && (analysis.moves.length > 90 && index % 2 !== 0)) return null
          return (
            <circle
              key={move.uci + '-' + index}
              cx={xAt(index)}
              cy={yAt(value)}
              r={isSelected ? 7 : critical ? 5 : 3.3}
              className={isSelected ? 'cga-chart-point is-selected' : critical ? 'cga-chart-point is-critical' : 'cga-chart-point'}
              style={critical && !isSelected ? { fill: CLASSIFICATION_COLORS[move.classification] } : undefined}
              role="button"
              tabIndex={0}
              aria-label={moveName(move, index) + ': ' + metric.format(value)}
              onClick={() => onSelectMove(index)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  onSelectMove(index)
                }
              }}
            >
              <title>{moveName(move, index)} · {metric.format(value)} · {CLASSIFICATION_LABELS[move.classification]}</title>
            </circle>
          )
        })}
        {selectedX !== null && selectedY !== null && (
          <line x1={selectedX} y1={top} x2={selectedX} y2={bottom} className="cga-chart-cursor" />
        )}
        <text x={left} y="231" className="cga-chart-axis-label">START</text>
        <text x={(left + right) / 2} y="231" textAnchor="middle" className="cga-chart-axis-label">MOVE {Math.ceil(analysis.moves.length / 2)}</text>
        <text x={right} y="231" textAnchor="end" className="cga-chart-axis-label">PLY {analysis.moves.length}</text>
      </svg>
      <div className="cga-chart-legend">
        <span><i className="cga-chart-legend-line" /> {metric.key === 'evaluation' ? 'White-perspective evaluation' : metric.label}</span>
        <span><i className="cga-chart-legend-dot" /> Mistake / blunder marker</span>
        {selected !== null && <strong>Selected: {metric.format(selected)}</strong>}
      </div>
    </div>
  )
}

function QualityBars({ analysis }: { analysis: GameAnalysis }) {
  const kinds = Object.keys(CLASSIFICATION_LABELS) as MoveClassification[]
  const total = analysis.moves.length || 1
  return (
    <div className="cga-quality-chart">
      {(['white', 'black'] as const).map((side) => {
        const stats = analysis.stats[side]
        return (
          <div className="cga-quality-side" key={side}>
            <div className="cga-quality-side-head">
              <strong>{side === 'white' ? analysis.white : analysis.black}</strong>
              <span>{analysis.moves.filter((move) => move.color === (side === 'white' ? 'w' : 'b')).length} moves</span>
            </div>
            <div className="cga-quality-stacked-bar" role="img" aria-label={side + ' move-quality distribution'}>
              {kinds.map((kind) => {
                const count = stats[kind]
                if (!count) return null
                return <i key={kind} style={{ width: (count / total * 200) + '%', background: CLASSIFICATION_COLORS[kind] }} title={CLASSIFICATION_LABELS[kind] + ': ' + count} />
              })}
            </div>
            <div className="cga-quality-legend">
              {kinds.filter((kind) => stats[kind] > 0).map((kind) => (
                <span key={kind}><i style={{ background: CLASSIFICATION_COLORS[kind] }} />{CLASSIFICATION_LABELS[kind]} <b>{stats[kind]}</b></span>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function AnalysisCharts({
  analysis,
  selectedMoveIndex,
  onSelectMove,
}: {
  analysis: GameAnalysis
  selectedMoveIndex: number
  onSelectMove: (index: number) => void
}) {
  const [metricKey, setMetricKey] = useState<MetricKey>('evaluation')
  const availableMetrics = useMemo(() => new Set(metrics.filter((metric) =>
    analysis.moves.some((move) => metric.value(move) !== undefined && Number.isFinite(metric.value(move)))
  ).map((metric) => metric.key)), [analysis])
  const activeMetric = metrics.find((metric) => metric.key === metricKey) || metrics[0]

  const selectedMove = selectedMoveIndex >= 0 ? analysis.moves[selectedMoveIndex] : undefined
  const telemetry = selectedMove ? [
    { label: 'SEARCH DEPTH', value: selectedMove.searchDepth ?? selectedMove.depth },
    { label: 'NODES', value: selectedMove.searchNodes === undefined ? '—' : compact(selectedMove.searchNodes) },
    { label: 'TIME', value: selectedMove.searchTimeMs === undefined ? '—' : activeMetric.key === 'time' ? activeMetric.format(selectedMove.searchTimeMs) : selectedMove.searchTimeMs >= 1000 ? (selectedMove.searchTimeMs / 1000).toFixed(2) + 's' : selectedMove.searchTimeMs + 'ms' },
    { label: 'NODES / SEC', value: selectedMove.searchNps === undefined ? '—' : compact(selectedMove.searchNps) },
  ] : []

  return (
    <section className="cga-analysis-dashboard">
      <div className="cga-chart-card">
        <div className="cga-chart-card-heading">
          <div>
            <span className="cga-report-section-label">GAME FLOW</span>
            <h3>Evaluation & engine telemetry</h3>
            <p>Choose a metric and select any point to sync the board and move explorer.</p>
          </div>
          <span className="cga-chart-engine-tag">STOCKFISH 19 · {analysis.engineBuild === 'full' ? 'FULL' : 'LITE'}</span>
        </div>
        <div className="cga-chart-tabs" role="tablist" aria-label="Analysis chart metric">
          {metrics.map((metric) => {
            const available = availableMetrics.has(metric.key)
            return (
              <button
                key={metric.key}
                type="button"
                role="tab"
                aria-selected={metricKey === metric.key}
                disabled={!available}
                className={metricKey === metric.key ? 'is-active' : ''}
                onClick={() => setMetricKey(metric.key)}
                title={available ? metric.label : metric.key === 'tablebase' ? 'No tablebase-hit data was reported for this analysis.' : 'Reanalyse this saved game to collect engine telemetry.'}
              >
                {metric.shortLabel}
              </button>
            )
          })}
        </div>
        <ChartMetric analysis={analysis} metric={activeMetric} selectedMoveIndex={selectedMoveIndex} onSelectMove={onSelectMove} />
        <div className="cga-chart-selected-metrics">
          {telemetry.length ? telemetry.map((item) => (
            <div key={item.label}><span>{item.label}</span><strong>{item.value}</strong></div>
          )) : <div><span>POSITION</span><strong>Start position selected</strong></div>}
          <div><span>MOVE QUALITY</span><strong>{selectedMove ? CLASSIFICATION_LABELS[selectedMove.classification] : 'Initial position'}</strong></div>
        </div>
      </div>
      <div className="cga-chart-card cga-quality-card">
        <div className="cga-chart-card-heading">
          <div>
            <span className="cga-report-section-label">MOVE QUALITY</span>
            <h3>Performance breakdown</h3>
            <p>Distribution is taken directly from the analysed moves.</p>
          </div>
        </div>
        <QualityBars analysis={analysis} />
      </div>
    </section>
  )
}
