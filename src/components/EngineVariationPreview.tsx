import { useEffect, useMemo, useState } from 'react'
import { Chess, type Square } from 'chess.js'
import type { EngineLine } from '../types/chess'
import type { BoardTheme, PieceSet } from '../lib/storage'
import { BoardWithArrows } from './BoardWithArrows'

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

export function EngineVariationPreview({ fen, lines, orientation, theme, pieceSet, showArrow = true }: Props) {
  const [selectedMultipv, setSelectedMultipv] = useState(1)
  const [selectedPly, setSelectedPly] = useState(0)

  useEffect(() => {
    setSelectedMultipv(1)
    setSelectedPly(0)
  }, [fen])

  const selectedLine = lines.find((line) => line.multipv === selectedMultipv) || lines[0]
  const previewMoves = useMemo(
    () => selectedLine ? makePreviewMoves(fen, selectedLine.pv) : [],
    [fen, selectedLine],
  )
  const ply = Math.min(selectedPly, previewMoves.length)
  const activeMove = ply > 0 ? previewMoves[ply - 1] : null
  const previewFen = activeMove?.fen || fen
  const isBestLine = selectedLine?.multipv === 1
  const scoreWhite = selectedLine
    ? (fen.split(/\s+/)[1] === 'b' ? -selectedLine.score.value : selectedLine.score.value)
    : 0
  const evalLabel = selectedLine?.score.type === 'mate'
    ? 'M' + scoreWhite
    : (scoreWhite > 0 ? '+' : '') + (scoreWhite / 100).toFixed(2)

  useEffect(() => {
    if (selectedLine && selectedLine.multipv !== selectedMultipv) setSelectedMultipv(selectedLine.multipv)
  }, [selectedLine, selectedMultipv])

  return (
    <section className="cga-variation-preview" aria-label="Engine variation board preview">
      <div className="cga-variation-board-column">
        <div className="cga-variation-heading">
          <strong>ENGINE LINE PREVIEW</strong>
          <span>HYPOTHETICAL ENGINE LINE · NOT PLAYED</span>
        </div>
        <div className="cga-variation-board">
          <BoardWithArrows
            fen={previewFen}
            size={360}
            orientation={orientation}
            arrows={showArrow && ply === 0 && previewMoves[0]
              ? [{ from: previewMoves[0].uci.slice(0, 2), to: previewMoves[0].uci.slice(2, 4), color: isBestLine ? '#a9e56f' : '#67c7e8' }]
              : []}
            lastMove={activeMove?.lastMove || null}
            interactive={false}
            theme={theme}
            pieceSet={pieceSet}
          />
        </div>
        <div className="cga-variation-stepper">
          <button type="button" onClick={() => setSelectedPly(0)} disabled={!previewMoves.length || ply === 0} aria-label="Show position before variation">↤</button>
          <button type="button" onClick={() => setSelectedPly(Math.max(0, ply - 1))} disabled={ply === 0} aria-label="Previous variation move">‹</button>
          <span>{ply}/{previewMoves.length} plies</span>
          <button type="button" onClick={() => setSelectedPly(Math.min(previewMoves.length, ply + 1))} disabled={ply >= previewMoves.length} aria-label="Next variation move">›</button>
          <button type="button" onClick={() => setSelectedPly(previewMoves.length)} disabled={!previewMoves.length || ply === previewMoves.length} aria-label="Show end of variation">↦</button>
        </div>
      </div>

      <div className="cga-variation-lines-column">
        <div className="cga-variation-tabs" role="tablist" aria-label="Engine principal variations">
          {lines.slice(0, 4).map((line) => (
            <button
              type="button"
              role="tab"
              aria-selected={selectedLine?.multipv === line.multipv}
              className={selectedLine?.multipv === line.multipv ? 'is-active' : ''}
              key={line.multipv}
              onClick={() => { setSelectedMultipv(line.multipv); setSelectedPly(0) }}
            >
              Line {line.multipv}
            </button>
          ))}
        </div>
        {selectedLine ? (
          <>
            <div className="cga-variation-line-meta">
              <strong>{evalLabel}</strong>
              <span>DEPTH {selectedLine.depth}</span>
            </div>
            <div className="cga-variation-moves" aria-label="Click a move to preview that position">
              <div className={'cga-variation-next-move' + (isBestLine ? '' : ' is-alternative')}>
                {previewMoves[0]
                  ? (isBestLine ? 'BEST MOVE → ' : 'ALTERNATIVE LINE ' + selectedLine.multipv + ' → ') +
                    previewMoves[0].label + ' · ' + previewMoves[0].uci.slice(0, 2) + ' → ' + previewMoves[0].uci.slice(2, 4)
                  : 'WAITING FOR A LEGAL ENGINE MOVE'}
              </div>
              {activeMove && <div className="cga-variation-preview-after">PREVIEW AFTER · {activeMove.label}</div>}
              {previewMoves.map((move, index) => (
                <button
                  type="button"
                  key={move.uci + '-' + index}
                  className={index + 1 === ply ? 'is-active' : ''}
                  onClick={() => setSelectedPly(index + 1)}
                  title={'Preview after ' + move.label}
                >
                  {index === 0 ? <><b className={isBestLine ? '' : 'is-alternative'}>{isBestLine ? 'BEST' : 'ALT ' + selectedLine.multipv}</b> {move.label}</> : move.label}
                </button>
              ))}
              {!previewMoves.length && <span className="cga-variation-empty">Waiting for Stockfish principal variation…</span>}
            </div>
            <div className="cga-variation-note">
              The main game board stays on the actual played position. This board only previews the selected engine line.
            </div>
          </>
        ) : (
          <div className="cga-variation-empty">Waiting for a matching-position engine evaluation…</div>
        )}
      </div>
    </section>
  )
}
