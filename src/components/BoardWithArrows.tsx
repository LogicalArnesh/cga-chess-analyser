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
  const fill = white ? '#f7fbff' : '#17344b'
  const stroke = white ? '#274b66' : '#c1dce9'
  const strokeWidth = pieceSet === 'bold' ? 3.2 : pieceSet === 'minimal' ? 1.9 : 2.45
  const shadow = white ? 'drop-shadow(0 2px 2px rgba(0,13,26,.62))' : 'drop-shadow(0 2px 2px rgba(0,8,19,.72))'

  return (
    <svg
      viewBox="0 0 64 64"
      width="94%"
      height="94%"
      aria-hidden="true"
      focusable="false"
      style={{ overflow: 'visible', pointerEvents: 'none', filter: shadow }}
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
            <path d="M29 3h6v8h8v6h-8v7h-6v-7h-8v-6h8z" />
            <path d="M24 25c1-3 4-5 8-5s7 2 8 5l3 7H21z" />
            <path d="M23 32h18l5 18H18z" />
            <path d="M14 51h36v6H14z" />
            <path d="M23 30h18M21 46h22" fill="none" opacity=".6" />
          </>
        )}
        {type === 'q' && (
          <>
            <circle cx="13" cy="13" r="3.3" />
            <circle cx="24" cy="8" r="3.3" />
            <circle cx="40" cy="8" r="3.3" />
            <circle cx="51" cy="13" r="3.3" />
            <path d="M12 17l8 10 12-15 12 15 8-10-4 20H16z" />
            <path d="M18 38h28l4 11H14z" />
            <path d="M12 51h40v6H12z" />
            <path d="M19 34h26" fill="none" opacity=".58" />
          </>
        )}
        {type === 'r' && (
          <>
            <path d="M13 9h8v8h6V9h8v8h6V9h8v20H13z" />
            <path d="M19 29h26l4 21H15z" />
            <path d="M11 51h42v6H11z" />
            <path d="M20 34h24M18 46h28" fill="none" opacity=".58" />
          </>
        )}
        {type === 'b' && (
          <>
            <circle cx="32" cy="11" r="5.5" />
            <path d="M28 16c-1 5-5 8-9 14l-4 13h34l-4-13c-4-6-8-9-9-14z" />
            <path d="M25 18l14 18" fill="none" strokeWidth={pieceSet === 'minimal' ? 1.5 : 2.2} />
            <path d="M18 44h28l4 6H14z" />
            <path d="M11 51h42v6H11z" />
          </>
        )}
        {type === 'n' && (
          <>
            <path d="M15 51c2-7 2-13 3-19l-4-10 7-2 4-10 9 5 8-1 8 9-3 7 5 8-2 13z" />
            <path d="M24 16l8 4 8-1 5 6-7 3-10-3" fill="none" />
            <path d="M22 13l6-7 9 5" fill="none" />
            <path d="M43 24l-4 4" fill="none" />
            <circle cx="39" cy="20" r="1.55" fill={stroke} stroke="none" />
            <path d="M19 43h27M14 51h38v6H12z" />
          </>
        )}
        {type === 'p' && (
          <>
            <circle cx="32" cy="16" r="8" />
            <path d="M27 24c0 7-6 12-9 21h28c-3-9-9-14-9-21z" />
            <path d="M18 45h28l4 5H14z" />
            <path d="M11 51h42v6H11z" />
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
