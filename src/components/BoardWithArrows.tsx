import { useMemo, useState, useCallback, memo } from 'react'
import { Chess, type Square } from 'chess.js'

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const
const PIECES: Record<string, string> = {
  K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙',
  k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟',
}

function squareToXY(sq: string, orientation: 'white' | 'black', size: number) {
  const file = sq.charCodeAt(0) - 97
  const rank = Number(sq[1]) - 1
  const col = orientation === 'white' ? file : 7 - file
  const row = orientation === 'white' ? 7 - rank : rank
  const cell = size / 8
  return { x: col * cell + cell / 2, y: row * cell + cell / 2, cell }
}

function pieceMap(fen: string) {
  const board: Record<string, string> = {}
  const rows = fen.split(' ')[0].split('/')
  for (let r = 0; r < 8; r++) {
    let c = 0
    for (const ch of rows[r]) {
      if (/\d/.test(ch)) c += Number(ch)
      else {
        board[`${FILES[c]}${8 - r}`] = ch
        c++
      }
    }
  }
  return board
}

export type Arrow = { from: string; to: string; color?: string }

type Props = {
  fen: string
  orientation?: 'white' | 'black'
  size?: number
  arrows?: Arrow[]
  lastMove?: { from: string; to: string } | null
  onMove?: (from: Square, to: Square) => boolean
  interactive?: boolean
}

export const BoardWithArrows = memo(function BoardWithArrows({
  fen,
  orientation = 'white',
  size = 480,
  arrows = [],
  lastMove = null,
  onMove,
  interactive = true,
}: Props) {
  const [selected, setSelected] = useState<string | null>(null)
  const pieces = useMemo(() => pieceMap(fen), [fen])
  const chess = useMemo(() => {
    try { return new Chess(fen) } catch { return new Chess() }
  }, [fen])

  const legalTargets = useMemo(() => {
    if (!selected) return new Set<string>()
    return new Set(chess.moves({ square: selected as Square, verbose: true }).map((m) => m.to))
  }, [chess, selected])

  const ranks = orientation === 'white' ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8]
  const files = orientation === 'white' ? [...FILES] : [...FILES].reverse()
  const cell = size / 8

  const clickSquare = useCallback((sq: string) => {
    if (!interactive || !onMove) return
    if (selected && legalTargets.has(sq)) {
      onMove(selected as Square, sq as Square)
      setSelected(null)
      return
    }
    const p = pieces[sq]
    if (!p) { setSelected(null); return }
    const white = p === p.toUpperCase()
    if ((chess.turn() === 'w') === white) setSelected(sq)
    else setSelected(null)
  }, [interactive, onMove, selected, legalTargets, pieces, chess])

  return (
    <div
      className="relative select-none rounded-xl overflow-hidden"
      style={{ width: size, height: size, boxShadow: '0 16px 48px rgba(0,0,0,0.5)' }}
    >
      <div className="grid grid-cols-8 grid-rows-8 w-full h-full">
        {ranks.map((rank) =>
          files.map((file, fileIdx) => {
            const sq = `${file}${rank}`
            const dark = (fileIdx + rank) % 2 === 0
            const p = pieces[sq]
            const isWhitePiece = p && p === p.toUpperCase()
            const isLast = lastMove && (lastMove.from === sq || lastMove.to === sq)
            const isSel = selected === sq
            return (
              <button
                key={sq}
                type="button"
                onClick={() => clickSquare(sq)}
                className="relative flex items-center justify-center p-0 border-0"
                style={{
                  width: cell,
                  height: cell,
                  background: isSel
                    ? '#f6c945'
                    : isLast
                      ? dark ? '#baca44' : '#f6f669'
                      : dark
                        ? 'var(--board-dark)'
                        : 'var(--board-light)',
                  cursor: interactive ? 'pointer' : 'default',
                  fontSize: cell * 0.72,
                  lineHeight: 1,
                  color: isWhitePiece ? '#fafafa' : '#111',
                  textShadow: isWhitePiece
                    ? '0 1px 0 #333, 0 2px 3px rgba(0,0,0,0.45)'
                    : '0 1px 0 rgba(255,255,255,0.15)',
                  WebkitTextStroke: isWhitePiece ? '0.5px #222' : '0.3px #000',
                }}
                aria-label={sq}
              >
                {legalTargets.has(sq) && !p && (
                  <span
                    className="absolute rounded-full"
                    style={{ width: cell * 0.3, height: cell * 0.3, background: 'rgba(0,0,0,0.28)' }}
                  />
                )}
                {legalTargets.has(sq) && p && (
                  <span
                    className="absolute inset-[3px] rounded-sm"
                    style={{ boxShadow: 'inset 0 0 0 3px rgba(0,0,0,0.35)' }}
                  />
                )}
                {p ? PIECES[p] : null}
                {fileIdx === 0 && (
                  <span
                    className="absolute left-0.5 top-0.5 text-[10px] font-bold leading-none"
                    style={{ color: dark ? 'var(--board-light)' : 'var(--board-dark)', opacity: 0.85 }}
                  >
                    {rank}
                  </span>
                )}
                {rank === ranks[ranks.length - 1] && (
                  <span
                    className="absolute right-0.5 bottom-0.5 text-[10px] font-bold leading-none"
                    style={{ color: dark ? 'var(--board-light)' : 'var(--board-dark)', opacity: 0.85 }}
                  >
                    {file}
                  </span>
                )}
              </button>
            )
          }),
        )}
      </div>
      <svg className="pointer-events-none absolute inset-0" width={size} height={size}>
        <defs>
          <marker id="cga-ah" markerWidth="5" markerHeight="5" refX="4" refY="2.5" orient="auto">
            <path d="M0,0 L5,2.5 L0,5 Z" fill="#22c55e" />
          </marker>
          <marker id="cga-ah2" markerWidth="5" markerHeight="5" refX="4" refY="2.5" orient="auto">
            <path d="M0,0 L5,2.5 L0,5 Z" fill="#38bdf8" />
          </marker>
        </defs>
        {arrows.map((a, i) => {
          if (!a.from || !a.to || a.from.length < 2 || a.to.length < 2) return null
          const from = squareToXY(a.from, orientation, size)
          const to = squareToXY(a.to, orientation, size)
          const dx = to.x - from.x
          const dy = to.y - from.y
          const len = Math.hypot(dx, dy) || 1
          const trim = cell * 0.3
          const x2 = to.x - (dx / len) * trim
          const y2 = to.y - (dy / len) * trim
          const x1 = from.x + (dx / len) * (cell * 0.2)
          const y1 = from.y + (dy / len) * (cell * 0.2)
          return (
            <line
              key={`${a.from}${a.to}${i}`}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={a.color || '#22c55e'}
              strokeWidth={Math.max(5, cell * 0.11)}
              strokeLinecap="round"
              markerEnd={i === 0 ? 'url(#cga-ah)' : 'url(#cga-ah2)'}
              opacity={0.9}
            />
          )
        })}
      </svg>
    </div>
  )
})
