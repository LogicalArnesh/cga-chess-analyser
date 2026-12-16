import { memo, useCallback, useEffect, useId, useMemo, useState } from 'react'
import type { DragEvent } from 'react'
import { Chess, type Square } from 'chess.js'
import type { BoardTheme, PieceSet } from '../lib/storage'
import type { MoveClassification } from '../types/chess'
import { ClassificationBadge } from './ClassificationBadge'

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const

const PALETTES: Record<BoardTheme, { light: string; dark: string; highlight: string; last: string }> = {
  green: { light: '#edf1d5', dark: '#77945b', highlight: '#f3d66b', last: '#c3d55e' },
  brown: { light: '#f0dfc2', dark: '#ad8059', highlight: '#efcf62', last: '#d6bd70' },
  blue: { light: '#dff4fc', dark: '#0a4d86', highlight: '#a4e8ff', last: '#72d1f3' },
  purple: { light: '#eee8f5', dark: '#9381ad', highlight: '#f1d36a', last: '#c9b9df' },
}

export type Arrow = { from: string; to: string; color?: string }

type Promotion = { from: string; to: string; color: 'w' | 'b' }

type BoardSquareMarker = { square: string; classification: MoveClassification; tone?: 'good' | 'warning' | 'danger' }

type Props = {
  fen: string
  orientation?: 'white' | 'black'
  size?: number
  arrows?: Arrow[]
  squareMarkers?: BoardSquareMarker[]
  lastMove?: { from: string; to: string } | null
  onMove?: (from: Square, to: Square, promotion?: 'q' | 'r' | 'b' | 'n') => boolean
  interactive?: boolean
  theme?: BoardTheme
  pieceSet?: PieceSet
}

function PieceArtwork({ piece, pieceSet = 'classic' }: { piece: string; pieceSet?: PieceSet }) {
  const white = piece === piece.toUpperCase()
  const type = piece.toLowerCase()
  // Strong silhouette contrast is intentional: white pieces must remain distinct on pale squares.
  const fill = white ? '#ffffff' : '#46505e'
  const stroke = white ? '#22364a' : '#111e2c'
  const strokeWidth = pieceSet === 'bold' ? (white ? 4.2 : 3.5) : pieceSet === 'minimal' ? (white ? 2.9 : 2.4) : (white ? 3.5 : 2.9)

  return (
    <svg
      viewBox="0 0 45 45"
      width="93%"
      height="93%"
      aria-hidden="true"
      focusable="false"
      style={{
        overflow: 'visible',
        pointerEvents: 'none',
        filter: white
          ? 'drop-shadow(0 2px 2px rgba(0,0,0,.72))'
          : 'drop-shadow(0 2px 2px rgba(0,0,0,.58))',
      }}
    >
      <g
        fill={fill}
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
        strokeLinecap="round"
        style={{ paintOrder: 'stroke fill' }}
      >
        {type === 'k' && (
          <>
            <path d="M20 3h5v5h5v4h-5v4h-5v-4h-5V8h5z" />
            <path d="M15 18h15l4 16H11z" />
            <path d="M9 35h27v4H9z" />
            <path d="M13 32h19" fill="none" />
          </>
        )}
        {type === 'q' && (
          <>
            <path d="M9 10l7 7 6.5-10L29 17l7-7-3.5 16H12.5z" />
            <circle cx="8.5" cy="8" r="2.8" />
            <circle cx="22.5" cy="5.5" r="2.8" />
            <circle cx="36.5" cy="8" r="2.8" />
            <path d="M13 28h19l3 6H10z" />
            <path d="M9 35h27v4H9z" />
          </>
        )}
        {type === 'r' && (
          <>
            <path d="M9 6h6v6h4V6h6v6h4V6h6v13H9z" />
            <path d="M13 19h19l2 15H11z" />
            <path d="M9 35h27v4H9z" />
            <path d="M15 22h15" fill="none" />
          </>
        )}
        {type === 'b' && (
          <>
            <circle cx="22.5" cy="9" r="5.3" />
            <path d="M20 15c-1 6-5 8-8 18h21c-3-10-7-12-8-18z" />
            <path d="M17.5 16.5l10 10" fill="none" />
            <path d="M9 35h27v4H9z" />
          </>
        )}
        {type === 'n' && (
          <>
            <path d="M12 35c2-6 1-12 5-17l-2-8 9 3 8 8-3 7 3 7z" />
            <path d="M17 17l7 3 4 5" fill="none" />
            <path d="M17 10l6-3 5 5" fill="none" />
            <circle cx="25.5" cy="14.2" r="1.25" fill={stroke} stroke="none" />
            <path d="M9 35h27v4H9z" />
          </>
        )}
        {type === 'p' && (
          <>
            <circle cx="22.5" cy="10.5" r="6.1" />
            <path d="M18 17c0 6-4 9-7 16h23c-3-7-7-10-7-16z" />
            <path d="M9 35h27v4H9z" />
          </>
        )}
      </g>
    </svg>
  )
}

function squareToXY(square: string, orientation: 'white' | 'black', size: number) {
  const file = square.charCodeAt(0) - 97
  const rank = Number(square[1]) - 1
  const column = orientation === 'white' ? file : 7 - file
  const row = orientation === 'white' ? 7 - rank : rank
  const cell = size / 8
  return { x: column * cell + cell / 2, y: row * cell + cell / 2, cell }
}

function getPieceMap(fen: string) {
  const board: Record<string, string> = {}
  const placement = fen.split(' ')[0] || ''
  const rows = placement.split('/')
  for (let row = 0; row < 8; row++) {
    let column = 0
    for (const symbol of rows[row] || '') {
      if (/\d/.test(symbol)) {
        column += Number(symbol)
      } else {
        board[(FILES[column] || 'a') + String(8 - row)] = symbol
        column += 1
      }
    }
  }
  return board
}

function pieceName(piece?: string) {
  if (!piece) return 'empty square'
  const names: Record<string, string> = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' }
  return (piece === piece.toUpperCase() ? 'white ' : 'black ') + (names[piece.toLowerCase()] || 'piece')
}

export const BoardWithArrows = memo(function BoardWithArrows({
  fen,
  orientation = 'white',
  size = 520,
  arrows = [],
  squareMarkers = [],
  lastMove = null,
  onMove,
  interactive = true,
  theme = 'green',
  pieceSet = 'classic',
}: Props) {
  const [selected, setSelected] = useState<string | null>(null)
  const [promotion, setPromotion] = useState<Promotion | null>(null)
  const markerBySquare = useMemo(() => new Map(squareMarkers.map((marker) => [marker.square, marker])), [squareMarkers])
  const pieces = useMemo(() => getPieceMap(fen), [fen])
  const chess = useMemo(() => {
    try { return new Chess(fen) } catch { return new Chess() }
  }, [fen])
  const markerId = useId().replace(/:/g, '')
  const palette = PALETTES[theme] || PALETTES.green

  useEffect(() => {
    setSelected(null)
    setPromotion(null)
  }, [fen, orientation])

  const legalTargets = useMemo(() => {
    if (!selected) return new Set<string>()
    try {
      return new Set(chess.moves({ square: selected as Square, verbose: true }).map((move) => move.to))
    } catch {
      return new Set<string>()
    }
  }, [chess, selected])

  const requestMove = useCallback((from: string, to: string, promotedPiece?: 'q' | 'r' | 'b' | 'n') => {
    if (!interactive || !onMove) return
    const movingPiece = pieces[from]
    const reachesLastRank = movingPiece?.toLowerCase() === 'p' && (to[1] === '1' || to[1] === '8')
    if (reachesLastRank && !promotedPiece) {
      setPromotion({ from, to, color: movingPiece === movingPiece.toUpperCase() ? 'w' : 'b' })
      setSelected(from)
      return
    }
    const success = onMove(from as Square, to as Square, promotedPiece || 'q')
    if (success) {
      setSelected(null)
      setPromotion(null)
    }
  }, [interactive, onMove, pieces])

  const clickSquare = useCallback((square: string) => {
    if (!interactive || !onMove || promotion) return
    if (selected && legalTargets.has(square)) {
      requestMove(selected, square)
      return
    }
    if (selected === square) {
      setSelected(null)
      return
    }
    const piece = pieces[square]
    if (!piece) {
      setSelected(null)
      return
    }
    const isWhitePiece = piece === piece.toUpperCase()
    if ((chess.turn() === 'w') === isWhitePiece) setSelected(square)
    else setSelected(null)
  }, [interactive, onMove, promotion, selected, legalTargets, requestMove, pieces, chess])

  const dragStart = useCallback((event: DragEvent<HTMLButtonElement>, square: string) => {
    const piece = pieces[square]
    const belongsToTurn = piece && ((chess.turn() === 'w') === (piece === piece.toUpperCase()))
    if (!interactive || !belongsToTurn || promotion) {
      event.preventDefault()
      return
    }
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', square)
    setSelected(square)
  }, [pieces, chess, interactive, promotion])

  const dropSquare = useCallback((event: DragEvent<HTMLButtonElement>, square: string) => {
    event.preventDefault()
    if (!interactive || promotion) return
    const from = event.dataTransfer.getData('text/plain') || selected
    if (!from || from === square) return
    const legal = chess.moves({ square: from as Square, verbose: true }).some((move) => move.to === square)
    if (legal) requestMove(from, square)
  }, [interactive, promotion, selected, chess, requestMove])

  const ranks = orientation === 'white' ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8]
  const files = orientation === 'white' ? [...FILES] : [...FILES].reverse()

  return (
    <div
      className="cga-board-surface"
      style={{ width: size, maxWidth: '100%', aspectRatio: '1 / 1', boxShadow: '0 24px 64px rgba(0,0,0,.42)' }}
      aria-label="Interactive chessboard"
    >
      <div className="cga-board-grid" style={{ gridTemplateColumns: 'repeat(8, minmax(0, 1fr))', gridTemplateRows: 'repeat(8, minmax(0, 1fr))' }}>
        {ranks.map((rank) => files.map((file, fileIndex) => {
          const square = file + String(rank)
          const piece = pieces[square]
          const dark = (fileIndex + (8 - rank)) % 2 === 1
          const isLastMove = !!lastMove && (lastMove.from === square || lastMove.to === square)
          const isSelected = selected === square
          const isLegalTarget = legalTargets.has(square)
          const marker = markerBySquare.get(square)

          return (
            <button
              key={square}
              type="button"
              className="cga-square"
              onClick={() => clickSquare(square)}
              onDragStart={(event) => dragStart(event, square)}
              onDragOver={(event) => { if (interactive && selected) event.preventDefault() }}
              onDrop={(event) => dropSquare(event, square)}
              draggable={!!piece && interactive && !promotion}
              aria-label={square + ', ' + pieceName(piece)}
              aria-pressed={isSelected}
              title={square + (piece ? ' · ' + pieceName(piece) : '')}
              style={{
                background: isSelected ? palette.highlight : isLastMove ? palette.last : dark ? palette.dark : palette.light,
                backgroundImage: theme === 'blue' && !isSelected && !isLastMove
                  ? (dark ? 'url(/textures/crystal-blue-dark.svg)' : 'url(/textures/crystal-blue-light.svg)')
                  : 'none',
                backgroundSize: 'cover',
                backgroundPosition: 'center',
                cursor: interactive ? 'pointer' : 'default',
                outline: isSelected ? '3px solid rgba(255,255,255,.65)' : 'none',
                outlineOffset: '-3px',
                zIndex: isSelected ? 1 : 0,
              }}
            >
              {isLegalTarget && !piece && <span className="cga-legal-dot" />}
              {isLegalTarget && !!piece && <span className="cga-legal-capture" />}
              {piece && <PieceArtwork piece={piece} pieceSet={pieceSet} />}
              {marker && <span className={'cga-square-marker is-' + (marker.tone || 'warning')}><ClassificationBadge classification={marker.classification} compact /></span>}
              {fileIndex === 0 && (
                <span className="cga-coordinate cga-rank" style={{ color: dark ? palette.light : palette.dark }}>{rank}</span>
              )}
              {rank === ranks[ranks.length - 1] && (
                <span className="cga-coordinate cga-file" style={{ color: dark ? palette.light : palette.dark }}>{file}</span>
              )}
            </button>
          )
        }))}
      </div>

      <svg className="cga-arrow-layer" width={size} height={size} viewBox={'0 0 ' + size + ' ' + size} aria-hidden="true">
        <defs>
          <marker id={markerId + '-primary'} markerWidth="7" markerHeight="7" refX="5.5" refY="3.5" orient="auto">
            <path d="M0,0 L7,3.5 L0,7 Z" fill="#a8e36b" />
          </marker>
          <marker id={markerId + '-secondary'} markerWidth="7" markerHeight="7" refX="5.5" refY="3.5" orient="auto">
            <path d="M0,0 L7,3.5 L0,7 Z" fill="#67c7e8" />
          </marker>
        </defs>
        {arrows.map((arrow, index) => {
          if (!arrow.from || !arrow.to || arrow.from.length < 2 || arrow.to.length < 2) return null
          const from = squareToXY(arrow.from, orientation, size)
          const to = squareToXY(arrow.to, orientation, size)
          const dx = to.x - from.x
          const dy = to.y - from.y
          const length = Math.hypot(dx, dy) || 1
          const trim = from.cell * 0.31
          return (
            <line
              key={arrow.from + arrow.to + index}
              x1={from.x + (dx / length) * from.cell * 0.16}
              y1={from.y + (dy / length) * from.cell * 0.16}
              x2={to.x - (dx / length) * trim}
              y2={to.y - (dy / length) * trim}
              stroke={arrow.color || (index === 0 ? '#a8e36b' : '#67c7e8')}
              strokeWidth={Math.max(4, from.cell * 0.105)}
              strokeLinecap="round"
              markerEnd={'url(#' + markerId + (index === 0 ? '-primary)' : '-secondary)')}
              opacity="0.9"
            />
          )
        })}
      </svg>

      {promotion && (
        <div className="cga-promotion-backdrop" role="dialog" aria-label="Choose promotion piece">
          <div className="cga-promotion-panel">
            <div className="cga-promotion-title">Promote pawn</div>
            <div className="cga-promotion-options">
              {(['q', 'r', 'b', 'n'] as const).map((choice) => (
                <button
                  key={choice}
                  type="button"
                  className="cga-promotion-choice"
                  onClick={() => requestMove(promotion.from, promotion.to, choice)}
                  aria-label={'Promote to ' + ({ q: 'queen', r: 'rook', b: 'bishop', n: 'knight' }[choice])}
                >
                  <PieceArtwork piece={promotion.color === 'w' ? choice.toUpperCase() : choice} pieceSet={pieceSet} />
                </button>
              ))}
            </div>
            <button type="button" className="cga-promotion-cancel" onClick={() => { setPromotion(null); setSelected(null) }}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  )
})
