import { Chess } from 'chess.js'
import type { AnalyzedMove, GameAnalysis, MoveClassification, MoveStats, EngineLine } from '../types/chess'
import { getEngine } from './engine'
import { uid as uuidv4 } from './id'

function scoreToCp(score: EngineLine['score'], sideToMove: 'w' | 'b'): number {
  let cp: number
  if (score.type === 'mate') {
    const sign = score.value > 0 ? 1 : -1
    cp = sign * (10000 - Math.abs(score.value) * 10)
  } else cp = score.value
  if (sideToMove === 'b') cp = -cp
  return cp
}

function classifyMove(loss: number, playedIsBest: boolean, isOnlyMove: boolean, isCaptureOrCheck: boolean): MoveClassification {
  if (playedIsBest && isOnlyMove && isCaptureOrCheck && loss < 50) return 'brilliant'
  if (playedIsBest && loss < 10) return 'best'
  if (playedIsBest && loss < 25) return 'great'
  if (loss < 20) return 'excellent'
  if (loss < 40) return 'good'
  if (loss < 80) return 'inaccuracy'
  if (loss < 150) return 'mistake'
  return 'blunder'
}

function emptyStats(): MoveStats {
  return { brilliant: 0, great: 0, best: 0, excellent: 0, good: 0, book: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed: 0 }
}

function winPercent(cp: number) {
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1)
}

export async function analyseGame(
  pgn: string,
  options: { depth?: number; onProgress?: (current: number, total: number) => void } = {},
): Promise<GameAnalysis> {
  const depth = options.depth ?? 14
  const chess = new Chess()
  chess.loadPgn(pgn)
  const headers = chess.header()
  const history = chess.history({ verbose: true })
  if (!history.length) throw new Error('No moves found in PGN')

  const engine = getEngine()
  await engine.init()
  engine.applySettings({ depth, multipv: 2 })

  const replay = new Chess()
  const moves: AnalyzedMove[] = []

  for (let i = 0; i < history.length; i++) {
    const played = history[i] as any
    const fenBefore = replay.fen()
    const color = replay.turn() as 'w' | 'b'
    const lines = await engine.analysePosition(fenBefore, depth)
    const best = lines.find((l) => l.multipv === 1) || lines[0]
    const second = lines.find((l) => l.multipv === 2)
    const evalBefore = best ? scoreToCp(best.score, color) : 0
    const bestUci = best?.pv[0] || ''

    const move = replay.move({ from: played.from, to: played.to, promotion: played.promotion || 'q' })
    if (!move) continue
    const fenAfter = replay.fen()
    const afterSide = replay.turn() as 'w' | 'b'
    const afterLines = await engine.analysePosition(fenAfter, depth)
    const afterBest = afterLines.find((l) => l.multipv === 1) || afterLines[0]
    const evalAfterRaw = afterBest ? scoreToCp(afterBest.score, afterSide) : 0
    // convert to white-centric
    const whiteBefore = color === 'w' ? evalBefore : -evalBefore
    const whiteAfter = afterSide === 'w' ? evalAfterRaw : -evalAfterRaw

    const playedUci = played.from + played.to + (played.promotion || '')
    const playedIsBest = !!bestUci && playedUci.startsWith(bestUci.slice(0, 4))
    const playerLoss = Math.max(0, (color === 'w' ? whiteBefore - whiteAfter : whiteAfter - whiteBefore))
    const isOnly = !second || (best && second && Math.abs(scoreToCp(best.score, color) - scoreToCp(second.score, color)) > 200)
    const sharp = !!(played.captured || String(played.san).includes('+') || String(played.san).includes('#'))

    moves.push({
      moveNumber: Math.floor(i / 2) + 1,
      color,
      san: played.san,
      uci: playedUci,
      fenBefore,
      fenAfter,
      bestMove: bestUci,
      evalBefore: Math.round(whiteBefore),
      evalAfter: Math.round(whiteAfter),
      evalChange: Math.round(whiteAfter - whiteBefore),
      classification: i < 8 && playerLoss < 35 ? 'book' : classifyMove(playerLoss, playedIsBest, !!isOnly, sharp),
      depth,
      pv: best?.pv,
      isCheck: !!played.san?.includes('+'),
      isCapture: !!played.captured,
    })
    options.onProgress?.(i + 1, history.length)
  }

  const stats = { white: emptyStats(), black: emptyStats() }
  const losses = { white: [] as number[], black: [] as number[] }
  for (const m of moves) {
    const side = m.color === 'w' ? 'white' : 'black'
    stats[side][m.classification]++
    losses[side].push(Math.abs(m.evalChange))
  }
  function accuracy(side: 'white' | 'black') {
    const mine = moves.filter((m) => (m.color === 'w') === (side === 'white'))
    if (!mine.length) return 100
    let sum = 0
    for (const m of mine) {
      const before = m.evalBefore
      const after = m.evalAfter
      const playerBefore = side === 'white' ? before : -before
      const playerAfter = side === 'white' ? after : -after
      const drop = Math.max(0, winPercent(playerBefore) - winPercent(playerAfter))
      sum += Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * drop) - 3.1669))
    }
    return Math.round(sum / mine.length)
  }
  function avg(xs: number[]) {
    return xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0
  }

  return {
    id: uuidv4(),
    title: `${headers.White || 'White'} vs ${headers.Black || 'Black'}`,
    white: headers.White || 'White',
    black: headers.Black || 'Black',
    result: headers.Result || '*',
    date: headers.Date || new Date().toISOString().slice(0, 10),
    pgn,
    moves,
    accuracy: { white: accuracy('white'), black: accuracy('black') },
    stats,
    averageCentipawnLoss: { white: avg(losses.white), black: avg(losses.black) },
    createdAt: Date.now(),
  }
}

export function formatEval(cp: number): string {
  if (Math.abs(cp) > 9000) {
    const mate = Math.max(1, Math.round((10000 - Math.abs(cp)) / 10))
    return cp > 0 ? `M${mate}` : `-M${mate}`
  }
  const p = cp / 100
  const t = p.toFixed(2)
  return p > 0 ? `+${t}` : t
}
