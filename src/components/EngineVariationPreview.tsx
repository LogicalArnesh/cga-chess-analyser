import { useEffect, useMemo, useState } from 'react'
import { Chess, type Square } from 'chess.js'
import type { EngineLine } from '../types/chess'
import type { BoardTheme, PieceSet } from '../lib/storage'
import { BoardWithArrows } from './BoardWithArrows'
import { formatEval } from '../lib/analysis'

function scoreToCp(score: { type: 'cp' | 'mate'; value: number }): number {
  if (score.type === 'mate') {
    const sign = score.value > 0 ? 1 : -1
    return sign * (10000 - Math.abs(score.value) * 10)
  }
  return score.value
}

function lineEval(line: EngineLine): string {
  return formatEval(scoreToCp(line.score))
}

type PreviewMove = {
  uci: string
  san: string
  label: string
  fen: string
  lastMove: { from: string; to: string }
}

type Props = {
  fen: string
  lines: EngineLine[]
  orientation: 'white' | 'black'
  theme: BoardTheme
  pieceSet: PieceSet
  showArrow?: boolean
}

function makePreviewMoves(fen: string, pv: string[]): PreviewMove[] {
  const game = new Chess(fen)
  const moves: PreviewMove[] = []
  for (const uci of pv) {
    const match = uci.match(/^([a-h][1-8])([a-h][1-8])([qrbn])?$/i)
    if (!match) break
    try {
      const number = game.moveNumber()
      const move = game.move({
        from: match[1].toLowerCase() as Square,
        to: match[2].toLowerCase() as Square,
        promotion: (match[3]?.toLowerCase() || 'q') as 'q' | 'r' | 'b' | 'n',
      })
      if (!move) break
      moves.push({
        uci,
        san: move.san,
        label: (move.color === 'w' ? number + '. ' : number + '... ') + move.san,
        fen: game.fen(),
        lastMove: { from: move.from, to: move.to },
      })
    } catch {
      break
    }
  }
  return moves
}

function LineColumn({
  fen,
  line,
  orientation,
  theme,
  pieceSet,
  showArrow,
  rankLabel,
}: {
  fen: string
  line: EngineLine
  orientation: 'white' | 'black'
  theme: BoardTheme
  pieceSet: PieceSet
  showArrow?: boolean
  rankLabel: string
}) {
  const previewMoves = useMemo(() => makePreviewMoves(fen, line.pv || []), [fen, line.pv])
  const [ply, setPly] = useState(0)
  useEffect(() => { setPly(0) }, [fen, line.multipv, line.pv?.[0]])
  const active = ply > 0 ? previewMoves[ply - 1] : null
  const boardFen = active?.fen || fen
  const lastMove = active?.lastMove || (previewMoves[0] ? previewMoves[0].lastMove : null)
  const arrow = showArrow && previewMoves[0]
    ? [{ from: previewMoves[0].lastMove.from, to: previewMoves[0].lastMove.to, color: line.multipv === 1 ? '#a8e36b' : '#67c7e8' }]
    : []

  return (
    <div className="cga-ccc-analysis-col">
      <div className="cga-ccc-analysis-board">
        <BoardWithArrows
          fen={boardFen}
          orientation={orientation}
          size={180}
          theme={theme}
          pieceSet={pieceSet}
          interactive={false}
          lastMove={lastMove}
          arrows={arrow}
        />
      </div>
      <ol className="cga-ccc-pv-list" aria-label={rankLabel + ' principal variation'}>
        {previewMoves.slice(0, 8).map((move, index) => (
          <li key={move.uci + index}>
            <button
              type="button"
              className={index + 1 === ply ? 'is-active' : ''}
              onClick={() => setPly(index + 1)}
            >
              <span>{index + 1}.</span> {move.san}
            </button>
          </li>
        ))}
        {!previewMoves.length && <li className="cga-ccc-pv-empty">Waiting for line…</li>}
      </ol>
    </div>
  )
}

export function EngineVariationPreview({ fen, lines, orientation, theme, pieceSet, showArrow = true }: Props) {
  const primary = lines.find((line) => line.multipv === 1) || lines[0]
  const secondary = lines.find((line) => line.multipv === 2) || lines[1]

  return (
    <section className="cga-ccc-analysis" aria-label="Engine analysis boards">
      <div className="cga-ccc-analysis-head">
        <span>Analysis</span>
        <small>Principal variations · main board stays on the real position</small>
      </div>
      <div className="cga-ccc-analysis-grid">
        {primary ? (
          <LineColumn fen={fen} line={primary} orientation={orientation} theme={theme} pieceSet={pieceSet} showArrow={showArrow} rankLabel="Primary" />
        ) : (
          <div className="cga-ccc-analysis-empty">Waiting for Stockfish…</div>
        )}
        {secondary ? (
          <LineColumn fen={fen} line={secondary} orientation={orientation} theme={theme} pieceSet={pieceSet} showArrow={showArrow} rankLabel="Secondary" />
        ) : (
          <div className="cga-ccc-analysis-empty">Enable MultiPV ≥ 2 for a second line</div>
        )}
      </div>
      {(primary || secondary) && (
        <div className="cga-ccc-analysis-scores">
          {primary && <span>Line 1 · {lineEval(primary)} · d{primary.depth}</span>}
          {secondary && <span>Line 2 · {lineEval(secondary)} · d{secondary.depth}</span>}
        </div>
      )}
    </section>
  )
}
