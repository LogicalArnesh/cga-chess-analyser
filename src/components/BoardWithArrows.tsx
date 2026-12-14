import { useMemo, useState } from 'react'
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

export function BoardWithArrows({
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

  function clickSquare(sq: string) {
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
  }

  return (
    <div className="relative rounded-2xl overflow-hidden border-2 border-[var(--line)] shadow-2xl" style={{ width: size, height: size }}>
      <div className="grid grid-cols-8 grid-rows-8 w-full h-full">
        {ranks.flatMap((rank) =>
          files.map((file) => {
            const sq = `${file}${rank}`
            const fileIdx = FILES.indexOf(file as typeof FILES[number])
            const dark = (fileIdx + rank) % 2 === 0
            const p = pieces[sq]
            const isLast = lastMove && (sq === lastMove.from || sq === lastMove.to)
            return (
              <button
                key={sq}
                type="button"
                onClick={() => clickSquare(sq)}
                className="relative flex items-center justify-center select-none"
                style={{
                  background: dark ? 'var(--board-dark)' : 'var(--board-light)',
                  color: dark ? 'var(--board-light)' : 'var(--board-ink)',
                  boxShadow: selected === sq ? 'inset 0 0 0 3px var(--primary)' : isLast ? 'inset 0 0 0 3px rgba(250,204,21,0.7)' : undefined,
                  fontSize: cell * 0.62,
                  lineHeight: 1,
                }}
                aria-label={sq}
              >
                {legalTargets.has(sq) && !p && (
                  <span className="absolute w-3 h-3 rounded-full bg-[var(--primary)] opacity-70" />
                )}
                {legalTargets.has(sq) && p && (
                  <span className="absolute inset-1 rounded-md ring-2 ring-[var(--primary)]" />
                )}
                {p ? PIECES[p] : ''}
                {fileIdx === (orientation === 'white' ? 0 : 7) && (
                  <span className="absolute left-0.5 top-0.5 text-[10px] opacity-70 font-mono">{rank}</span>
                )}
                {rank === (orientation === 'white' ? 1 : 8) && (
                  <span className="absolute right-0.5 bottom-0.5 text-[10px] opacity-70 font-mono">{file}</span>
                )}
              </button>
            )
          })
        )}
      </div>

      <svg className="pointer-events-none absolute inset-0" width={size} height={size}>
        <defs>
          <marker id="arrow-head" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
            <path d="M0,0 L6,3 L0,6 Z" fill="var(--arrow)" />
          </marker>
          <marker id="arrow-head-alt" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
            <path d="M0,0 L6,3 L0,6 Z" fill="var(--arrow-alt)" />
          </marker>
        </defs>
        {arrows.map((a, i) => {
          if (!a.from || !a.to || a.from.length < 2 || a.to.length < 2) return null
          const from = squareToXY(a.from, orientation, size)
          const to = squareToXY(a.to, orientation, size)
          const dx = to.x - from.x
          const dy = to.y - from.y
          const len = Math.hypot(dx, dy) || 1
          const trim = cell * 0.28
          const x2 = to.x - (dx / len) * trim
          const y2 = to.y - (dy / len) * trim
          const x1 = from.x + (dx / len) * (cell * 0.15)
          const y1 = from.y + (dy / len) * (cell * 0.15)
          const color = a.color || 'var(--arrow)'
          const marker = i === 0 ? 'url(#arrow-head)' : 'url(#arrow-head-alt)'
          return (
            <line
              key={`${a.from}${a.to}${i}`}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={color}
              strokeWidth={Math.max(6, cell * 0.12)}
              strokeLinecap="round"
              markerEnd={marker}
              opacity={0.92}
            />
          )
        })}
      </svg>
    </div>
  )
}
