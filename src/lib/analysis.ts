import { Chess, type Square } from 'chess.js'
import type { AnalyzedMove, EngineBuild, GameAnalysis, MoveClassification, MoveStats, EngineLine } from '../types/chess'
import { getEngine } from './engine'
import { uid as uuidv4 } from './id'
import { cleanPgnForMainline } from './chess-import'
import { parsePgnMoveTiming } from './chess-clock'

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

function scoreToCp(score: EngineLine['score']): number {
  if (score.type === 'mate') {
    const sign = score.value > 0 ? 1 : -1
    return sign * (10000 - Math.abs(score.value) * 10)
  }
  return score.value
}

const MATERIAL_VALUE: Record<string, number> = { p: 1, n: 3, b: 3.1, r: 5, q: 9, k: 0 }

function materialFor(game: Chess, side: 'w' | 'b') {
  let total = 0
  for (const row of game.board()) {
    for (const piece of row) {
      if (piece && piece.color === side) total += MATERIAL_VALUE[piece.type] || 0
    }
  }
  return total
}

function isEngineSacrifice(fen: string, pv: string[], playedUci: string, side: 'w' | 'b') {
  if (pv.length < 2 || pv[0] !== playedUci) return false
  try {
    const replay = new Chess(fen)
    const before = materialFor(replay, side)
    for (const uci of pv.slice(0, 2)) {
      const match = uci.match(/^([a-h][1-8])([a-h][1-8])([qrbn])?$/i)
      if (!match) return false
      const move = replay.move({
        from: match[1].toLowerCase() as Square,
        to: match[2].toLowerCase() as Square,
        promotion: (match[3]?.toLowerCase() || 'q') as 'q' | 'r' | 'b' | 'n',
      })
      if (!move) return false
    }
    return before - materialFor(replay, side) >= 2.8
  } catch {
    return false
  }
}

function classifyMove(
  loss: number,
  playedIsBest: boolean,
  isForced: boolean,
  isSacrifice: boolean,
  missedWin: boolean,
  isSharp: boolean,
): MoveClassification {
  if (playedIsBest && isSacrifice && loss < 35) return 'brilliant'
  if (playedIsBest && isForced && isSharp && loss < 25) return 'great'
  // The move is the engine's top choice. Search drift between separate
  // positions must not demote that move into an inaccuracy or blunder.
  if (playedIsBest) return 'best'
  if (missedWin) return 'missed'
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
  options: {
    depth?: number
    multipv?: number
    engineBuild?: EngineBuild
    movetimeMs?: number
    onProgress?: (current: number, total: number) => void
  } = {},
): Promise<GameAnalysis> {
  const depth = Math.max(8, Math.min(20, Math.floor(options.depth ?? 12)))
  const requestedMultiPv = Math.max(1, Math.min(4, Math.floor(options.multipv ?? 2)))
  // A bounded search budget prevents full-depth searches from multiplying across long games.
  const moveTime = options.movetimeMs ?? (
    options.engineBuild === 'full'
      ? Math.max(450, Math.min(700, depth * 35))
      : Math.max(120, Math.min(300, depth * 15))
  )

  const cleanPgn = cleanPgnForMainline(pgn)
  const chess = new Chess()
  chess.loadPgn(cleanPgn, { strict: false })
  const headers = chess.header()
  const variant = (headers.Variant || '').trim().toLowerCase()
  if (variant && !['standard', 'chess', 'normal'].includes(variant)) {
    throw new Error('This PGN is tagged as ' + headers.Variant + '. CGA currently analyses standard chess games only.')
  }
  const history = chess.history({ verbose: true })
  if (!history.length) throw new Error('No moves found in PGN. A FEN position can be loaded on its own for live engine analysis.')

  // The move history is authoritative for custom Chess.com SetUp/FEN games.
  const startFen = history[0]?.before || headers.FEN || START_FEN
  const moveTimings = parsePgnMoveTiming(pgn, startFen, headers.TimeControl || '')
  try {
    new Chess(startFen)
  } catch {
    throw new Error('The PGN contains an invalid starting FEN position.')
  }
  let actualEngineBuild: EngineBuild = options.engineBuild ?? 'full'
  let engine = getEngine(actualEngineBuild)
  try {
    await engine.init()
  } catch (error) {
    if (actualEngineBuild !== 'full') throw error
    // A failed Full WASM/network startup should not stop the game report.
    actualEngineBuild = 'lite'
    engine = getEngine('lite')
    await engine.init()
  }
  // Two lines are enough to compare candidate moves without slowing every position with 3–4 lines.
  engine.applySettings({ depth, multipv: 2 })

  const replay = new Chess(startFen)
  const moves: AnalyzedMove[] = []
  let linesBefore = replay.isGameOver()
    ? []
    : await engine.analysePosition(replay.fen(), depth, moveTime)

  try {
    for (let index = 0; index < history.length; index++) {
      const played = history[index]
      const color = replay.turn() as 'w' | 'b'
      const best = linesBefore.find((line) => line.multipv === 1) || linesBefore[0]
      const evalBefore = best ? scoreToCp(best.score) : 0
      const bestUci = best?.pv[0] || ''
  
      const move = replay.move({
        from: played.from,
        to: played.to,
        promotion: played.promotion || 'q',
      })
      if (!move) throw new Error('Could not replay move ' + (index + 1) + ' (' + played.san + ').')
  
      const fenAfter = replay.fen()
      const afterSide = replay.turn() as 'w' | 'b'
      const linesAfter = replay.isGameOver()
        ? []
        : await engine.analysePosition(fenAfter, depth, moveTime)
      const afterBest = linesAfter.find((line) => line.multipv === 1) || linesAfter[0]
      let evalAfterRaw = afterBest ? scoreToCp(afterBest.score) : 0
      if (replay.isCheckmate()) evalAfterRaw = -10000
  
      const whiteBefore = color === 'w' ? evalBefore : -evalBefore
      const whiteAfter = afterSide === 'w' ? evalAfterRaw : -evalAfterRaw
      const playedUci = played.from + played.to + (played.promotion || '')
      const playedIsBest = !!bestUci && playedUci === bestUci
      const playerLoss = Math.max(0, color === 'w' ? whiteBefore - whiteAfter : whiteAfter - whiteBefore)
      const isSharp = !!(played.captured || String(played.san).includes('+') || String(played.san).includes('#'))
      const isForced = new Chess(move.before).moves().length === 1
      const ownEvalBefore = color === 'w' ? whiteBefore : -whiteBefore
      const ownEvalAfter = color === 'w' ? whiteAfter : -whiteAfter
      const missedWin = playerLoss >= 120
        && winPercent(ownEvalBefore) >= 90
        && winPercent(ownEvalAfter) <= 75
      const isSacrifice = playedIsBest
        && isEngineSacrifice(move.before, best?.pv || [], playedUci, color)
  
      moves.push({
        moveNumber: Math.floor(index / 2) + 1,
        color,
        san: played.san,
        uci: playedUci,
        fenBefore: move.before,
        fenAfter,
        bestMove: bestUci,
        evalBefore: Math.round(whiteBefore),
        evalAfter: Math.round(whiteAfter),
        evalChange: Math.round(whiteAfter - whiteBefore),
        classification: classifyMove(playerLoss, playedIsBest, isForced, isSacrifice, missedWin, isSharp),
        depth: best?.depth || depth,
        pv: best?.pv,
        // Telemetry is taken from the search of the resulting FEN, keeping
        // chart values aligned with the board position after this move.
        searchDepth: afterBest?.depth || undefined,
        searchNodes: afterBest?.nodes,
        searchNps: afterBest?.nps,
        searchTimeMs: afterBest?.time,
        searchTablebaseHits: afterBest?.tbhits,
        searchHashFull: afterBest?.hashfull,
        isCheck: !!played.san.includes('+'),
        isCheckmate: !!played.san.includes('#'),
        isCapture: !!played.captured,
        isCastle: played.san === 'O-O' || played.san === 'O-O-O',
        isPromotion: !!played.promotion,
        clockRemainingSeconds: moveTimings[index]?.clockRemainingSeconds,
        elapsedSeconds: moveTimings[index]?.elapsedSeconds,
        timestamp: moveTimings[index]?.timestamp,
      })
  
      options.onProgress?.(index + 1, history.length)
      linesBefore = linesAfter
    }
  } finally {
    // Restore the user's live-analysis settings even when a search fails.
    engine.applySettings({ depth, multipv: requestedMultiPv })
  }

  const stats = { white: emptyStats(), black: emptyStats() }
  const losses = { white: [] as number[], black: [] as number[] }
  for (const move of moves) {
    const side = move.color === 'w' ? 'white' : 'black'
    stats[side][move.classification] += 1
    losses[side].push(Math.max(0, move.color === 'w' ? move.evalBefore - move.evalAfter : move.evalAfter - move.evalBefore))
  }

  function accuracy(side: 'white' | 'black') {
    const ownMoves = moves.filter((move) => (move.color === 'w') === (side === 'white'))
    if (!ownMoves.length) return 100
    let total = 0
    for (const move of ownMoves) {
      const before = side === 'white' ? move.evalBefore : -move.evalBefore
      const after = side === 'white' ? move.evalAfter : -move.evalAfter
      const winChanceDrop = Math.max(0, winPercent(before) - winPercent(after))
      total += Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * winChanceDrop) - 3.1669))
    }
    return Math.round(total / ownMoves.length)
  }

  function average(values: number[]) {
    return values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : 0
  }

  return {
    id: uuidv4(),
    title: (headers.White || 'White') + ' vs ' + (headers.Black || 'Black'),
    white: headers.White || 'White',
    black: headers.Black || 'Black',
    result: headers.Result || '*',
    date: headers.Date || new Date().toISOString().slice(0, 10),
    pgn: pgn.trim(),
    engineBuild: actualEngineBuild,
    timeControl: headers.TimeControl || undefined,
    moves,
    accuracy: { white: accuracy('white'), black: accuracy('black') },
    stats,
    averageCentipawnLoss: { white: average(losses.white), black: average(losses.black) },
    createdAt: Date.now(),
  }
}

export function formatEval(cp: number): string {
  if (Math.abs(cp) > 9000) {
    const mate = Math.max(1, Math.round((10000 - Math.abs(cp)) / 10))
    return cp > 0 ? 'M' + mate : '-M' + mate
  }
  const value = cp / 100
  const text = value.toFixed(2)
  return value > 0 ? '+' + text : text
}


export function classifyLiveMoveLoss(lossCp: number, playedIsBest: boolean): MoveClassification {
  return classifyMove(Math.max(0, lossCp), playedIsBest, false, false, false, false)
}
