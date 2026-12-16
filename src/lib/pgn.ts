import { Chess } from 'chess.js'
import { downloadBlob } from './download'
import { CLASSIFICATION_LABELS, CLASSIFICATION_SYMBOLS, type GameAnalysis } from '../types/chess'
import { cleanPgnForMainline, splitPgnGames } from './chess-import'

export function parsePgn(pgn: string): { ok: true; headers: Record<string, string>; moves: string[] } | { ok: false; error: string } {
  try {
    const games = splitPgnGames(pgn)
    if (games.length !== 1) return { ok: false, error: 'This file contains multiple games. Choose one game before parsing.' }
    const chess = new Chess()
    chess.loadPgn(cleanPgnForMainline(games[0]), { strict: false })
    const headers = chess.header() as Record<string, string>
    const moves = chess.history()
    return { ok: true, headers, moves }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

export function exportPgn(analysis: GameAnalysis, withComments = true): string {
  let pgn = ''
  const headers: Record<string, string> = {
    Event: 'CGA Analysis',
    Site: 'CGA',
    Date: analysis.date,
    White: analysis.white,
    Black: analysis.black,
    Result: analysis.result,
    WhiteAccuracy: String(analysis.accuracy.white),
    BlackAccuracy: String(analysis.accuracy.black)
  }
  for (const [k, v] of Object.entries(headers)) {
    const safeValue = String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]/g, ' ')
    pgn += `[${k} "${safeValue}"]\n`
  }
  pgn += '\n'

  if (!withComments) {
    return analysis.pgn || pgn
  }

  let moveText = ''
  for (let i = 0; i < analysis.moves.length; i++) {
    const m = analysis.moves[i]
    if (m.color === 'w') {
      moveText += `${m.moveNumber}. `
    }
    moveText += m.san
    const cls = m.classification
    moveText += ` {CGA: ${CLASSIFICATION_LABELS[cls]} (${CLASSIFICATION_SYMBOLS[cls]})}`
    moveText += ' '
  }
  moveText += analysis.result
  pgn += moveText
  return pgn
}

export function downloadPgn(analysis: GameAnalysis, withComments = true) {
  const content = exportPgn(analysis, withComments)
  const name = `${analysis.white}_vs_${analysis.black}_${analysis.date}.pgn`.replace(/\s+/g, '_')
  downloadBlob(content, name, 'application/x-chess-pgn')
}

export function downloadJson(
  analysis: GameAnalysis,
  ai?: { coachHistory?: unknown[]; gameReport?: string; gameReportMeta?: string },
) {
  const payload = ai
    ? {
        application: 'CGA Chess Studio',
        schemaVersion: 2,
        exportedAt: new Date().toISOString(),
        analysis,
        ai: {
          coachHistory: ai.coachHistory || [],
          gameReport: ai.gameReport || '',
          gameReportMeta: ai.gameReportMeta || '',
        },
      }
    : analysis
  const name = `cga_${analysis.id}.json`
  downloadBlob(JSON.stringify(payload, null, 2), name, 'application/json')
}
