import { formatEval } from '../lib/analysis'
import type { EngineLine } from '../types/chess'

type Props = {
  evalText: string
  depth1: number | string
  depth2: number | string
  line2Eval: string
  analysing: boolean
  ready: boolean
  engineBuild: string
  evalBar: number
}

export function CccEngineCards({
  evalText, depth1, depth2, line2Eval, analysing, ready, engineBuild, evalBar,
}: Props) {
  return (
    <>
      <div className="cga-ccc-engines" aria-label="Engine evaluations">
        <article className="cga-ccc-engine-card is-primary">
          <div className="cga-ccc-engine-meta">
            <strong>Stockfish</strong>
            <span>#1 · best line</span>
          </div>
          <div className="cga-ccc-engine-eval">{evalText}</div>
          <div className="cga-ccc-engine-foot">
            <span>d{depth1}</span>
            <span>{analysing ? 'Searching…' : ready ? 'Ready' : 'Loading…'}</span>
          </div>
        </article>
        <article className="cga-ccc-engine-card is-secondary">
          <div className="cga-ccc-engine-meta">
            <strong>Stockfish</strong>
            <span>#2 · alternative</span>
          </div>
          <div className="cga-ccc-engine-eval">{line2Eval}</div>
          <div className="cga-ccc-engine-foot">
            <span>d{depth2}</span>
            <span>MultiPV 2</span>
          </div>
        </article>
      </div>
      <div className="cga-engine-bar"><i style={{ width: evalBar + '%' }} /></div>
      <div className="cga-engine-subline">
        <span><i className="cga-live-dot" /> Stockfish 19 {engineBuild === 'full' ? 'Full · single-thread' : 'Lite · single-thread'}</span>
        <span>{analysing ? 'Thinking…' : ready ? 'Ready' : engineBuild === 'full' ? 'Loading ~94 MB…' : 'Starting'}</span>
      </div>
    </>
  )
}

export function scoreLineEval(line?: EngineLine): string {
  if (!line) return '—'
  const score = line.score
  const cp = score.type === 'mate'
    ? (score.value > 0 ? 1 : -1) * (10000 - Math.abs(score.value) * 10)
    : score.value
  return formatEval(cp)
}
