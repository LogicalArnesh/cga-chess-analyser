import { Chess, type Square } from 'chess.js'
import type { GameAnalysis, MoveClassification } from '../types/chess'
import { CLASSIFICATION_LABELS } from '../types/chess'
import { downloadBlob } from './download'
import { formatClockSeconds } from './chess-clock'

type RGB = [number, number, number]
const NAVY: RGB = [7, 37, 67]
const BLUE: RGB = [12, 91, 145]
const SKY: RGB = [103, 202, 240]
const ICE: RGB = [231, 246, 253]
const PALE: RGB = [244, 250, 253]
const INK: RGB = [22, 48, 70]
const MUTED: RGB = [87, 112, 134]
const RED: RGB = [178, 57, 63]
const AMBER: RGB = [175, 112, 20]
const WHITE: RGB = [255, 255, 255]

const CYAN: RGB = [25, 156, 190]

function classificationColor(kind: MoveClassification): RGB {
  if (kind === 'brilliant') return CYAN
  if (kind === 'great') return [47, 112, 198]
  if (kind === 'best') return [34, 150, 91]
  if (kind === 'excellent') return [34, 155, 95]
  if (kind === 'good') return [105, 155, 48]
  if (kind === 'book') return MUTED
  if (kind === 'inaccuracy') return AMBER
  if (kind === 'mistake') return [198, 111, 32]
  return RED
}

function circlePath(cx: number, cy: number, radius: number) {
  const k = radius * 0.55228475
  return [
    (cx + radius) + ' ' + cy + ' m',
    (cx + radius) + ' ' + (cy + k) + ' ' + (cx + k) + ' ' + (cy + radius) + ' ' + cx + ' ' + (cy + radius) + ' c',
    (cx - k) + ' ' + (cy + radius) + ' ' + (cx - radius) + ' ' + (cy + k) + ' ' + (cx - radius) + ' ' + cy + ' c',
    (cx - radius) + ' ' + (cy - k) + ' ' + (cx - k) + ' ' + (cy - radius) + ' ' + cx + ' ' + (cy - radius) + ' c',
    (cx + k) + ' ' + (cy - radius) + ' ' + (cx + radius) + ' ' + (cy - k) + ' ' + (cx + radius) + ' ' + cy + ' c h',
  ].join(' ')
}

/** Draw the same compact review marks used in the board and move explorer, using PDF vector/text primitives. */
function classificationMark(commands: string[], kind: MoveClassification, x: number, y: number, size = 11) {
  const ink = classificationColor(kind)
  const cx = x + size / 2
  const cy = y + size / 2
  const line = (path: string, width = 1.35) => commands.push(color(ink) + ' RG ' + width + ' w ' + path + ' S')
  const fill = (path: string) => commands.push(color(ink) + ' rg ' + path + ' f')

  if (kind === 'brilliant' || kind === 'great' || kind === 'inaccuracy' || kind === 'mistake' || kind === 'blunder') {
    const mark = kind === 'brilliant' ? '!!' : kind === 'great' ? '!' : kind === 'inaccuracy' ? '?!' : kind === 'mistake' ? '?' : '??'
    text(commands, mark, x - (mark.length > 1 ? 1 : 0), y + 1, size * (mark.length > 1 ? 0.78 : 0.95), 'F2', ink)
    return
  }
  if (kind === 'good') {
    fill(circlePath(cx, cy, size * 0.27))
    return
  }
  if (kind === 'best') {
    const points: string[] = []
    for (let i = 0; i < 10; i++) {
      const radius = i % 2 === 0 ? size * 0.48 : size * 0.21
      const angle = -Math.PI / 2 + i * Math.PI / 5
      points.push((cx + Math.cos(angle) * radius).toFixed(2) + ' ' + (cy + Math.sin(angle) * radius).toFixed(2))
    }
    fill(points[0] + ' m ' + points.slice(1).map((point) => point + ' l').join(' ') + ' h')
    return
  }
  if (kind === 'excellent') {
    line((x + size * 0.12) + ' ' + (y + size * 0.52) + ' m ' + (x + size * 0.4) + ' ' + (y + size * 0.22) + ' l ' + (x + size * 0.9) + ' ' + (y + size * 0.82) + ' l', 1.8)
    return
  }
  if (kind === 'book') {
    line(
      (x + size * 0.1) + ' ' + (y + size * 0.12) + ' m ' +
      (x + size * 0.48) + ' ' + (y + size * 0.22) + ' l ' +
      (x + size * 0.48) + ' ' + (y + size * 0.9) + ' l ' +
      (x + size * 0.1) + ' ' + (y + size * 0.78) + ' l h ' +
      (x + size * 0.52) + ' ' + (y + size * 0.22) + ' m ' +
      (x + size * 0.9) + ' ' + (y + size * 0.12) + ' l ' +
      (x + size * 0.9) + ' ' + (y + size * 0.78) + ' l ' +
      (x + size * 0.52) + ' ' + (y + size * 0.9) + ' l h',
      1.05
    )
    return
  }
  if (kind === 'missed') {
    line(circlePath(cx, cy, size * 0.45), 1.05)
    line((cx - size * 0.2) + ' ' + (cy - size * 0.2) + ' m ' + (cx + size * 0.2) + ' ' + (cy + size * 0.2) + ' l ' + (cx - size * 0.2) + ' ' + (cy + size * 0.2) + ' m ' + (cx + size * 0.2) + ' ' + (cy - size * 0.2) + ' l', 1.35)
  }
}

function ascii(value: string) {
  return value.normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[–—]/g, '-')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[·•]/g, ' | ')
    .replace(/[→⇒]/g, ' -> ')
    .replace(/[←⇐]/g, ' <- ')
    .replace(/[…]/g, '...')
    .replace(/[✓]/g, 'v')
    .replace(/[★]/g, '*')
    .replace(/[⊗]/g, '(x)')
    .replace(/[^\x20-\x7E]/g, '?')
}
function escapePdf(value: string) {
  return ascii(value).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}
function color(value: RGB) {
  return value.map((part) => (part / 255).toFixed(3)).join(' ')
}
function rect(commands: string[], x: number, y: number, w: number, h: number, fill: RGB, stroke?: RGB) {
  commands.push(color(fill) + ' rg ' + x + ' ' + y + ' ' + w + ' ' + h + ' re f')
  if (stroke) commands.push(color(stroke) + ' RG 0.7 w ' + x + ' ' + y + ' ' + w + ' ' + h + ' re S')
}
function line(commands: string[], x1: number, y1: number, x2: number, y2: number, stroke: RGB, width = 0.8) {
  commands.push(color(stroke) + ' RG ' + width + ' w ' + x1 + ' ' + y1 + ' m ' + x2 + ' ' + y2 + ' l S')
}
function text(commands: string[], value: string, x: number, y: number, size = 9, font = 'F1', fill: RGB = INK) {
  commands.push(color(fill) + ' rg BT /' + font + ' ' + size + ' Tf ' + x + ' ' + y + ' Td (' + escapePdf(value) + ') Tj ET')
}
function wrap(value: string, width = 88) {
  const words = ascii(value).split(/\s+/)
  const result: string[] = []
  let row = ''
  for (const sourceWord of words) {
    if (!sourceWord) continue
    const chunks = sourceWord.length > width
      ? sourceWord.match(new RegExp('.{1,' + width + '}', 'g')) || [sourceWord]
      : [sourceWord]
    for (const word of chunks) {
      if (!row) row = word
      else if ((row + ' ' + word).length <= width) row += ' ' + word
      else { result.push(row); row = word }
    }
  }
  if (row) result.push(row)
  return result
}
function bestSan(fen: string, uci: string) {
  const match = uci.match(/^([a-h][1-8])([a-h][1-8])([qrbn])?$/i)
  if (!match) return uci
  try {
    const board = new Chess(fen)
    const move = board.move({
      from: match[1].toLowerCase() as Square,
      to: match[2].toLowerCase() as Square,
      promotion: (match[3]?.toLowerCase() || 'q') as 'q' | 'r' | 'b' | 'n',
    })
    return move?.san || uci
  } catch {
    return uci
  }
}
function score(cp: number) {
  if (Math.abs(cp) > 9000) {
    const mate = Math.max(1, Math.round((10000 - Math.abs(cp)) / 10))
    return (cp > 0 ? 'M' : '-M') + mate
  }
  const value = cp / 100
  return (value > 0 ? '+' : '') + value.toFixed(2)
}
function statsTotal(analysis: GameAnalysis, key: MoveClassification) {
  return analysis.stats.white[key] + analysis.stats.black[key]
}
function sideEngineMatch(analysis: GameAnalysis, side: 'w' | 'b') {
  const moves = analysis.moves.filter((move) => move.color === side)
  const withBest = moves.filter((move) => !!move.bestMove)
  const matches = withBest.filter((move) => move.uci === move.bestMove).length
  return { sample: moves.length, checked: withBest.length, matches, rate: withBest.length ? Math.round(matches / withBest.length * 100) : 0 }
}
function brief(analysis: GameAnalysis) {
  const blunders = statsTotal(analysis, 'blunder')
  const mistakes = statsTotal(analysis, 'mistake')
  const inaccuracies = statsTotal(analysis, 'inaccuracy')
  if (blunders + mistakes + inaccuracies === 0) {
    return 'The reviewed game contained no moves classified as blunders, mistakes or inaccuracies by CGA at the selected search settings.'
  }
  const quantity = (count: number, one: string, many: string) => count + ' ' + (count === 1 ? one : many)
  return 'CGA flagged ' + quantity(blunders, 'blunder', 'blunders') + ', ' +
    quantity(mistakes, 'mistake', 'mistakes') + ', and ' + quantity(inaccuracies, 'inaccuracy', 'inaccuracies') +
    '. Review the highlighted moments for the biggest evaluation swings.'
}
function header(commands: string[], title: string, page: number, total: number) {
  rect(commands, 0, 744, 612, 48, NAVY)
  rect(commands, 0, 741, 612, 3, SKY)
  text(commands, 'CGA', 38, 764, 17, 'F2', WHITE)
  text(commands, 'CHESS STUDIO  /  GAME ANALYSIS', 88, 767, 8, 'F2', [190, 230, 248])
  text(commands, title, 38, 722, 11, 'F2', NAVY)
  line(commands, 38, 710, 574, 710, [196, 221, 235], 0.8)
  line(commands, 38, 38, 574, 38, [196, 221, 235], 0.7)
  text(commands, 'CGA Chess Studio / CGA Analyser by Arnesh  |  Copyright 2026 Arnesh. All rights reserved.', 38, 23, 6.4, 'F1', MUTED)
  text(commands, 'PAGE ' + page + ' / ' + total, 514, 23, 6.4, 'F2', MUTED)
}
function card(commands: string[], x: number, y: number, w: number, label: string, value: string, foot: string) {
  rect(commands, x, y, w, 78, ICE, [205, 229, 241])
  text(commands, label.toUpperCase(), x + 12, y + 58, 7, 'F2', MUTED)
  text(commands, value, x + 12, y + 28, 24, 'F2', NAVY)
  text(commands, foot, x + 12, y + 12, 7.5, 'F1', MUTED)
}
function overviewPage(analysis: GameAnalysis, page: number, total: number) {
  const commands: string[] = []
  header(commands, 'GAME OVERVIEW', page, total)
  rect(commands, 38, 596, 536, 96, PALE, [211, 231, 241])
  wrap(analysis.white + '  vs  ' + analysis.black, 66).slice(0, 2)
    .forEach((row, index) => text(commands, row, 54, 664 - index * 16, 13.5, 'F2', NAVY))
  text(commands, 'RESULT  ' + analysis.result + '     DATE  ' + analysis.date + '     PLY  ' + analysis.moves.length, 54, 621, 8.2, 'F1', MUTED)
  if (analysis.timeControl) text(commands, 'TIME CONTROL  ' + analysis.timeControl, 54, 607, 7.2, 'F1', MUTED)
  card(commands, 38, 520, 258, 'White accuracy', analysis.accuracy.white + '%', 'Average centipawn loss: ' + analysis.averageCentipawnLoss.white)
  card(commands, 314, 520, 260, 'Black accuracy', analysis.accuracy.black + '%', 'Average centipawn loss: ' + analysis.averageCentipawnLoss.black)
  text(commands, 'MOVE QUALITY SUMMARY', 38, 493, 8, 'F2', BLUE)
  const kinds: MoveClassification[] = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'blunder', 'missed']
  let x = 38
  let y = 454
  for (const kind of kinds) {
    const label = CLASSIFICATION_LABELS[kind]
    rect(commands, x, y, 104, 29, PALE, [218, 234, 243])
    classificationMark(commands, kind, x + 6, y + 8, 10)
    text(commands, label, x + 21, y + 17, 6.9, 'F2', classificationColor(kind))
    text(commands, String(statsTotal(analysis, kind)), x + 78, y + 9, 12, 'F2', NAVY)
    x += 112
    if (x > 460) { x = 38; y -= 37 }
  }
  const criticalY = y - 48
  text(commands, 'BRIEF ANALYSIS', 38, criticalY, 8, 'F2', BLUE)
  const summary = wrap(brief(analysis), 98)
  summary.slice(0, 3).forEach((row, i) => text(commands, row, 38, criticalY - 18 - i * 13, 8.5, 'F1', INK))
  const fairY = criticalY - 78
  text(commands, 'FAIR-PLAY CONTEXT  /  ENGINE ALIGNMENT', 38, fairY, 8, 'F2', BLUE)
  const white = sideEngineMatch(analysis, 'w')
  const black = sideEngineMatch(analysis, 'b')
  text(commands, 'White: ' + white.matches + ' of ' + white.checked + ' evaluated moves matched the recorded top engine move (' + white.rate + '%).', 38, fairY - 18, 8.2, 'F1', INK)
  text(commands, 'Black: ' + black.matches + ' of ' + black.checked + ' evaluated moves matched the recorded top engine move (' + black.rate + '%).', 38, fairY - 32, 8.2, 'F1', INK)
  const timedWhite = analysis.moves.filter((move) => move.color === 'w' && move.elapsedSeconds !== undefined)
  const timedBlack = analysis.moves.filter((move) => move.color === 'b' && move.elapsedSeconds !== undefined)
  const averageTime = (moves: typeof analysis.moves) => moves.length ? moves.reduce((sum, move) => sum + (move.elapsedSeconds || 0), 0) / moves.length : undefined
  const avgWhite = averageTime(timedWhite)
  const avgBlack = averageTime(timedBlack)
  let narrativeY = fairY - 48
  if (timedWhite.length || timedBlack.length) {
    text(commands, 'CLOCK & TIMESTAMP REVIEW', 38, narrativeY, 8, 'F2', BLUE)
    text(commands, 'White avg: ' + (avgWhite === undefined ? '—' : formatClockSeconds(avgWhite)) + ' · ' + timedWhite.length + ' timed moves', 38, narrativeY - 15, 7.4, 'F1', INK)
    text(commands, 'Black avg: ' + (avgBlack === undefined ? '—' : formatClockSeconds(avgBlack)) + ' · ' + timedBlack.length + ' timed moves · Time control: ' + (analysis.timeControl || 'not supplied'), 38, narrativeY - 28, 7.1, 'F1', INK)
    narrativeY -= 48
  }
  rect(commands, 38, 47, 536, 34, [239, 247, 251], [205, 226, 238])
  wrap('Engine alignment and clock speed are review context only. A single PGN cannot establish cheating or intent.', 112)
    .slice(0, 2).forEach((row, i) => text(commands, row, 50, 68 - i * 11, 6.7, 'F1', MUTED))
  return commands.join('\n')
}

function evaluationPoints(analysis: GameAnalysis) {
  const moves = analysis.moves
  if (!moves.length) return []
  const stride = Math.max(1, Math.ceil(moves.length / 72))
  const indices = Array.from({ length: moves.length }, (_, index) => index).filter((index) => index % stride === 0)
  if (indices[indices.length - 1] !== moves.length - 1) indices.push(moves.length - 1)
  return indices.map((index) => ({ index, move: moves[index] }))
}

function performancePage(analysis: GameAnalysis, page: number, total: number) {
  const commands: string[] = []
  header(commands, 'PERFORMANCE & KEY MOMENTS', page, total)
  text(commands, 'POSITION EVALUATION', 42, 680, 8, 'F2', BLUE)
  text(commands, 'White perspective | Positive values favour White', 42, 666, 7.1, 'F1', MUTED)
  rect(commands, 38, 427, 536, 220, PALE, [211, 231, 241])

  const points = evaluationPoints(analysis)
  const plotLeft = 82
  const plotRight = 550
  const plotBottom = 458
  const plotTop = 612
  const maxAbs = Math.max(300, ...analysis.moves.map((move) => Math.abs(move.evalAfter)))
  const bound = Math.min(2000, Math.ceil(maxAbs / 100) * 100)
  const yFor = (cp: number) => plotBottom + ((Math.max(-bound, Math.min(bound, cp)) + bound) / (bound * 2)) * (plotTop - plotBottom)

  for (let tick = -2; tick <= 2; tick++) {
    const cp = (bound * tick) / 2
    const y = yFor(cp)
    line(commands, plotLeft, y, plotRight, y, tick === 0 ? [98, 136, 161] : [216, 229, 237], tick === 0 ? 1.05 : 0.45)
    text(commands, score(cp), 43, y - 2, 6.2, 'F1', MUTED)
  }
  line(commands, plotLeft, plotBottom, plotLeft, plotTop, [153, 180, 196], 0.7)
  line(commands, plotLeft, plotBottom, plotRight, plotBottom, [153, 180, 196], 0.7)

  if (points.length === 1) {
    const y = yFor(points[0].move.evalAfter)
    commands.push(color(CYAN) + ' rg ' + circlePath(plotLeft, y, 2.8) + ' f')
  }
  for (let index = 1; index < points.length; index++) {
    const previous = points[index - 1]
    const current = points[index]
    const x1 = plotLeft + (previous.index / Math.max(1, analysis.moves.length - 1)) * (plotRight - plotLeft)
    const x2 = plotLeft + (current.index / Math.max(1, analysis.moves.length - 1)) * (plotRight - plotLeft)
    const y1 = yFor(previous.move.evalAfter)
    const y2 = yFor(current.move.evalAfter)
    commands.push(color(CYAN) + ' RG 1.8 w ' + x1.toFixed(2) + ' ' + y1.toFixed(2) + ' m ' + x2.toFixed(2) + ' ' + y2.toFixed(2) + ' l S')
    if (['blunder', 'mistake', 'inaccuracy', 'missed'].includes(current.move.classification)) {
      commands.push(color(classificationColor(current.move.classification)) + ' rg ' + circlePath(x2, y2, 2.3) + ' f')
    }
  }
  text(commands, 'START', plotLeft, 443, 6.2, 'F1', MUTED)
  text(commands, 'MOVE ' + analysis.moves.length, plotRight - 37, 443, 6.2, 'F1', MUTED)
  text(commands, 'ENGINE-BASED EVALUATION | SELECTED ANALYSIS DEPTH', 42, 416, 6.2, 'F2', MUTED)

  text(commands, 'TURNING POINTS & REVIEW PRIORITIES', 42, 393, 8, 'F2', BLUE)
  const critical = analysis.moves
    .map((move, index) => ({ move, index }))
    .filter(({ move }) => ['blunder', 'mistake', 'inaccuracy', 'missed'].includes(move.classification))
    .sort((a, b) => Math.abs(b.move.evalChange) - Math.abs(a.move.evalChange))
  const selected = (critical.length ? critical : analysis.moves.map((move, index) => ({ move, index }))
    .sort((a, b) => Math.abs(b.move.evalChange) - Math.abs(a.move.evalChange))).slice(0, 8)
  if (!selected.length) {
    text(commands, 'No move-by-move positions were available for this report.', 44, 365, 8, 'F1', MUTED)
  } else {
    const columns = [44, 124, 244, 336, 433, 510]
    text(commands, 'MOVE', columns[0], 374, 6.1, 'F2', MUTED)
    text(commands, 'PLAYER', columns[1], 374, 6.1, 'F2', MUTED)
    text(commands, 'QUALITY', columns[2], 374, 6.1, 'F2', MUTED)
    text(commands, 'EVAL SHIFT', columns[3], 374, 6.1, 'F2', MUTED)
    text(commands, 'LOSS', columns[4], 374, 6.1, 'F2', MUTED)
    line(commands, 40, 367, 570, 367, [189, 220, 237], 0.7)
    selected.forEach(({ move }, index) => {
      const y = 349 - index * 25
      if (index % 2 === 0) rect(commands, 40, y - 6, 530, 21, PALE)
      text(commands, move.moveNumber + (move.color === 'w' ? '.' : '...') + ' ' + move.san, columns[0], y, 7.1, 'F2', NAVY)
      text(commands, move.color === 'w' ? analysis.white.slice(0, 14) : analysis.black.slice(0, 14), columns[1], y, 6.7, 'F1', INK)
      classificationMark(commands, move.classification, columns[2], y - 1, 9)
      text(commands, score(move.evalBefore) + ' > ' + score(move.evalAfter), columns[3], y, 6.6, 'F1', INK)
      const loss = Math.max(0, move.color === 'w' ? move.evalBefore - move.evalAfter : move.evalAfter - move.evalBefore)
      text(commands, Math.round(loss) + ' cp', columns[4], y, 6.6, 'F2', classificationColor(move.classification))
    })
  }
  rect(commands, 38, 47, 536, 34, [239, 247, 251], [205, 226, 238])
  wrap('Evaluation is a Stockfish estimate from the analysed positions. It can vary with depth, engine build and search time.', 112)
    .slice(0, 2).forEach((row, index) => text(commands, row, 50, 68 - index * 11, 6.6, 'F1', MUTED))
  return commands.join('\n')
}

function telemetryChart(
  commands: string[],
  x: number,
  y: number,
  w: number,
  h: number,
  title: string,
  moves: GameAnalysis['moves'],
  getValue: (move: GameAnalysis['moves'][number]) => number | undefined,
  formatValue: (value: number) => string,
) {
  rect(commands, x, y, w, h, PALE, [211, 231, 241])
  text(commands, title.toUpperCase(), x + 12, y + h - 18, 7, 'F2', BLUE)
  const values = moves.map((move, index) => ({ index, value: getValue(move) }))
    .filter((entry): entry is { index: number; value: number } => entry.value !== undefined && Number.isFinite(entry.value))
  if (!values.length) {
    text(commands, 'Not reported by this saved analysis', x + 12, y + h / 2, 7, 'F1', MUTED)
    return
  }
  const left = x + 34
  const right = x + w - 12
  const bottom = y + 24
  const top = y + h - 40
  const max = Math.max(1, ...values.map((entry) => entry.value))
  const stride = Math.max(1, Math.ceil(values.length / 44))
  const sampled = values.filter((entry, index) => index % stride === 0 || index === values.length - 1)
  for (let tick = 0; tick <= 2; tick++) {
    const value = (max * tick) / 2
    const yy = bottom + (value / max) * (top - bottom)
    line(commands, left, yy, right, yy, [216, 229, 237], 0.45)
    text(commands, formatValue(value), x + 5, yy - 2, 5.7, 'F1', MUTED)
  }
  line(commands, left, bottom, left, top, [153, 180, 196], 0.55)
  line(commands, left, bottom, right, bottom, [153, 180, 196], 0.55)
  for (let index = 1; index < sampled.length; index++) {
    const previous = sampled[index - 1]
    const current = sampled[index]
    const x1 = left + (previous.index / Math.max(1, moves.length - 1)) * (right - left)
    const x2 = left + (current.index / Math.max(1, moves.length - 1)) * (right - left)
    const y1 = bottom + (previous.value / max) * (top - bottom)
    const y2 = bottom + (current.value / max) * (top - bottom)
    commands.push(color(CYAN) + ' RG 1.35 w ' + x1.toFixed(2) + ' ' + y1.toFixed(2) + ' m ' + x2.toFixed(2) + ' ' + y2.toFixed(2) + ' l S')
  }
  const latest = values[values.length - 1]
  text(commands, 'LATEST  ' + formatValue(latest.value), x + 12, y + 8, 6.2, 'F2', NAVY)
}

function engineTelemetryPage(analysis: GameAnalysis, page: number, total: number) {
  const commands: string[] = []
  header(commands, 'ENGINE SEARCH TELEMETRY', page, total)
  text(commands, 'PER-POSITION STOCKFISH SEARCH METRICS', 42, 680, 8, 'F2', BLUE)
  text(commands, 'Each point is measured from the resulting position after the corresponding played move.', 42, 665, 7.1, 'F1', MUTED)
  const tablebaseReported = analysis.moves.filter((move) => move.searchTablebaseHits !== undefined)
  const tablebaseTotal = tablebaseReported.reduce((sum, move) => sum + (move.searchTablebaseHits || 0), 0)
  const cells = [
    { x: 38, y: 470, w: 260, h: 165, title: 'Search depth', get: (move: GameAnalysis['moves'][number]) => move.searchDepth ?? move.depth, format: (value: number) => String(Math.round(value)) },
    { x: 314, y: 470, w: 260, h: 165, title: 'Nodes searched', get: (move: GameAnalysis['moves'][number]) => move.searchNodes, format: (value: number) => value >= 1_000_000 ? (value / 1_000_000).toFixed(1) + 'M' : value >= 1_000 ? (value / 1_000).toFixed(1) + 'k' : String(Math.round(value)) },
    { x: 38, y: 275, w: 260, h: 165, title: 'Search time (ms)', get: (move: GameAnalysis['moves'][number]) => move.searchTimeMs, format: (value: number) => value >= 1000 ? (value / 1000).toFixed(1) + 's' : Math.round(value) + 'ms' },
    { x: 314, y: 275, w: 260, h: 165, title: 'Nodes per second', get: (move: GameAnalysis['moves'][number]) => move.searchNps, format: (value: number) => value >= 1_000_000 ? (value / 1_000_000).toFixed(1) + 'M' : value >= 1_000 ? (value / 1_000).toFixed(1) + 'k' : String(Math.round(value)) },
    { x: 38, y: 75, w: 536, h: 165, title: 'Tablebase hits · ' + (tablebaseReported.length ? tablebaseTotal + ' total across ' + tablebaseReported.length + ' measured positions' : 'not reported'), get: (move: GameAnalysis['moves'][number]) => move.searchTablebaseHits, format: (value: number) => Math.round(value).toString() },
  ]
  for (const cell of cells) telemetryChart(commands, cell.x, cell.y, cell.w, cell.h, cell.title, analysis.moves, cell.get, cell.format)
  text(commands, 'Only UCI-reported measurements are plotted; unavailable telemetry is never guessed or filled with zero.', 42, 57, 6.3, 'F1', MUTED)
  return commands.join('\n')
}

function engineComparisonPage(analysis: GameAnalysis, page: number, total: number) {
  const commands: string[] = []
  header(commands, 'ENGINE BUILD COMPARISON', page, total)
  text(commands, 'SAME POSITION · TWO STOCKFISH 19 BUILDS', 42, 680, 8, 'F2', BLUE)
  text(commands, analysis.engineComparisonFen ? 'FEN  ' + analysis.engineComparisonFen.slice(0, 78) : 'Saved comparison position', 42, 665, 6.1, 'F1', MUTED)
  const comparisons = analysis.engineComparison || []
  comparisons.forEach((item, index) => {
    const x = 38 + index * 276
    rect(commands, x, 430, 260, 200, PALE, [211, 231, 241])
    text(commands, 'STOCKFISH 19 ' + (item.build === 'full' ? 'FULL' : 'LITE'), x + 14, 606, 8, 'F2', BLUE)
    text(commands, score(item.scoreWhite), x + 14, 557, 25, 'F2', NAVY)
    text(commands, 'WHITE-PERSPECTIVE EVALUATION', x + 14, 540, 6, 'F2', MUTED)
    const details = [
      'Depth: ' + item.depth,
      'Nodes: ' + (item.nodes === undefined ? 'not reported' : item.nodes.toLocaleString()),
      'Speed: ' + (item.nps === undefined ? 'not reported' : item.nps.toLocaleString() + ' n/s'),
      'Time: ' + (item.timeMs === undefined ? 'not reported' : item.timeMs + ' ms'),
      'Best move: ' + (item.bestMove || 'not returned'),
    ]
    details.forEach((detail, row) => text(commands, detail, x + 14, 515 - row * 17, 7, 'F1', INK))
  })
  if (comparisons.length < 2) {
    text(commands, 'Only one build returned a result. Repeat the comparison after the other build is available.', 42, 392, 8, 'F1', MUTED)
  }
  text(commands, 'These are Lite and Full builds of Stockfish 19, not independent engine families. Results are local searches of the same position.', 42, 382, 7, 'F1', MUTED)
  comparisons.forEach((item, index) => {
    const x = 42 + index * 276
    text(commands, 'PRINCIPAL VARIATION · ' + (item.build === 'full' ? 'FULL' : 'LITE'), x, 342, 7, 'F2', BLUE)
    wrap(item.pv.join(' ') || 'No principal variation recorded.', 48).slice(0, 6).forEach((row, rowIndex) =>
      text(commands, row, x, 323 - rowIndex * 13, 7, 'F1', INK))
  })
  rect(commands, 38, 47, 536, 34, [239, 247, 251], [205, 226, 238])
  wrap('A higher score or deeper search on one run is not a tournament result. Build, time budget, and hardware affect this position-level comparison.', 112)
    .slice(0, 2).forEach((row, index) => text(commands, row, 50, 68 - index * 11, 6.5, 'F1', MUTED))
  return commands.join('\n')
}

function aiReviewPages(narrative: string, meta: string, firstPage: number, total: number) {
  if (!narrative.trim()) return []
  const lines: string[] = []
  for (const paragraph of narrative.replace(/\r/g, '').split('\n')) {
    if (!paragraph.trim()) {
      lines.push('')
      continue
    }
    lines.push(...wrap(paragraph.trim(), 104))
  }
  const pageSize = 48
  const pages: string[] = []
  const pageCount = Math.max(1, Math.ceil(lines.length / pageSize))
  for (let pageIndex = 0; pageIndex < pageCount; pageIndex++) {
    const commands: string[] = []
    const page = firstPage + pageIndex
    header(commands, 'AI COACH REVIEW', page, total)
    text(commands, 'AI-GENERATED GAME COMMENTARY', 42, 680, 8, 'F2', BLUE)
    if (meta) text(commands, ascii(meta).slice(0, 110), 42, 665, 6.8, 'F1', MUTED)
    rect(commands, 38, 112, 536, 535, [249, 252, 254], [211, 231, 241])
    const pageLines = lines.slice(pageIndex * pageSize, (pageIndex + 1) * pageSize)
    pageLines.forEach((row, index) => {
      if (row) text(commands, row, 52, 625 - index * 10.8, 7.6, 'F1', INK)
    })
    line(commands, 52, 95, 560, 95, [196, 221, 235], 0.6)
    text(commands, 'AI commentary is educational assistance. Verify tactical claims on the board and with the engine.', 52, 80, 6.5, 'F1', MUTED)
    pages.push(commands.join('\n'))
  }
  return pages
}

function movePages(analysis: GameAnalysis, start: number, page: number, total: number) {
  const commands: string[] = []
  header(commands, 'MOVE-BY-MOVE REVIEW', page, total)
  text(commands, 'NO.', 42, 690, 6.7, 'F2', MUTED)
  text(commands, 'PLAYED', 88, 690, 6.7, 'F2', MUTED)
  text(commands, 'CLASSIFICATION', 146, 690, 6.7, 'F2', MUTED)
  text(commands, 'EVAL BEFORE > AFTER', 250, 690, 6.7, 'F2', MUTED)
  text(commands, 'ENGINE TOP', 366, 690, 6.7, 'F2', MUTED)
  text(commands, 'SPENT / LEFT', 468, 690, 6.7, 'F2', MUTED)
  line(commands, 38, 682, 574, 682, [189, 220, 237], 0.8)
  const selected = analysis.moves.slice(start, start + 44)
  selected.forEach((move, index) => {
    const y = 658 - index * 13
    const critical = move.classification === 'blunder' || move.classification === 'mistake' || move.classification === 'inaccuracy' || move.classification === 'missed'
    if (critical) rect(commands, 38, y - 4, 536, 12, move.classification === 'blunder' || move.classification === 'missed' ? [255, 240, 240] : [255, 248, 232])
    else if (index % 2 === 0) rect(commands, 38, y - 5, 536, 16, PALE)
    const prefix = move.color === 'w' ? move.moveNumber + '.' : move.moveNumber + '...'
    text(commands, prefix, 42, y, 7.1, 'F1', MUTED)
    text(commands, move.san, 88, y, 8, 'F2', NAVY)
    classificationMark(commands, move.classification, 145, y - 2, 10)
    text(commands, CLASSIFICATION_LABELS[move.classification], 159, y, 6.3, 'F2', classificationColor(move.classification))
    text(commands, score(move.evalBefore) + ' > ' + score(move.evalAfter), 250, y, 6.9, 'F1', INK)
    const best = move.bestMove ? bestSan(move.fenBefore, move.bestMove) : '-'
    text(commands, best, 366, y, 6.9, 'F1', BLUE)
    const spent = move.elapsedSeconds === undefined ? '-' : formatClockSeconds(move.elapsedSeconds)
    const left = move.clockRemainingSeconds === undefined ? '-' : formatClockSeconds(move.clockRemainingSeconds)
    const stamp = move.timestamp ? (move.timestamp.match(/(?:T|\s)(\d{2}:\d{2}(?::\d{2})?)/)?.[1] || move.timestamp.slice(0, 8)) : ''
    text(commands, spent + ' / ' + left + (stamp ? ' / ' + stamp : ''), 468, y, 5.9, 'F1', MUTED)
  })
  const noteY = 72
  text(commands, 'Move labels are CGA engine-based heuristics; they are not official Chess.com classifications.', 38, noteY, 7, 'F1', MUTED)
  return commands.join('\n')
}
function buildPdf(analysis: GameAnalysis, aiNarrative = '', aiMeta = ''): Blob {
  const movePageCount = Math.max(1, Math.ceil(analysis.moves.length / 44))
  const hasTelemetry = analysis.moves.some((move) =>
    move.searchDepth !== undefined || move.depth !== undefined ||
    move.searchNodes !== undefined || move.searchNps !== undefined || move.searchTimeMs !== undefined ||
    move.searchTablebaseHits !== undefined
  )
  const hasComparison = !!analysis.engineComparison?.length && !!analysis.engineComparisonFen
  const extraPages = Number(hasTelemetry) + Number(hasComparison)
  const aiLines = aiNarrative.trim()
    ? aiNarrative.replace(/\r/g, '').split('\n').reduce((total, paragraph) => total + (paragraph.trim() ? wrap(paragraph.trim(), 104).length : 1), 0)
    : 0
  const aiPageCount = aiLines ? Math.max(1, Math.ceil(aiLines / 48)) : 0
  const moveFirstPage = 3 + extraPages
  const totalPages = 2 + extraPages + movePageCount + aiPageCount
  const pageStreams = [
    overviewPage(analysis, 1, totalPages),
    performancePage(analysis, 2, totalPages),
  ]
  let nextPage = 3
  if (hasTelemetry) pageStreams.push(engineTelemetryPage(analysis, nextPage++, totalPages))
  if (hasComparison) pageStreams.push(engineComparisonPage(analysis, nextPage++, totalPages))
  for (let index = 0; index < movePageCount; index++) {
    pageStreams.push(movePages(analysis, index * 44, moveFirstPage + index, totalPages))
  }
  pageStreams.push(...aiReviewPages(aiNarrative, aiMeta, moveFirstPage + movePageCount, totalPages))
  const objects: string[] = []
  const pageRefs: string[] = []
  const pageCount = pageStreams.length
  const firstPageObject = 3
  for (let index = 0; index < pageCount; index++) {
    const pageObjectId = firstPageObject + index * 2
    const contentObjectId = pageObjectId + 1
    pageRefs.push(pageObjectId + ' 0 R')
    const stream = pageStreams[index]
    objects.push(
      pageObjectId + ' 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ' +
      '/Contents ' + contentObjectId + ' 0 R /Resources << /Font << /F1 ' +
      (firstPageObject + pageCount * 2) + ' 0 R /F2 ' +
      (firstPageObject + pageCount * 2 + 1) + ' 0 R >> >> >>endobj'
    )
    objects.push(
      contentObjectId + ' 0 obj<< /Length ' + stream.length + ' >>stream\n' +
      stream + '\nendstream endobj'
    )
  }
  const font1Id = firstPageObject + pageCount * 2
  const font2Id = font1Id + 1
  const infoId = font2Id + 1
  objects.unshift('2 0 obj<< /Type /Pages /Kids [' + pageRefs.join(' ') + '] /Count ' + pageCount + ' >>endobj')
  objects.unshift('1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj')
  objects.push(font1Id + ' 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>endobj')
  objects.push(font2Id + ' 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>endobj')
  const now = new Date()
  const pdfDate = 'D:' + now.getFullYear() + String(now.getMonth() + 1).padStart(2, '0') +
    String(now.getDate()).padStart(2, '0') + String(now.getHours()).padStart(2, '0') +
    String(now.getMinutes()).padStart(2, '0') + String(now.getSeconds()).padStart(2, '0')
  objects.push(
    infoId + ' 0 obj<< /Title (' + escapePdf('CGA Chess Studio Analysis - ' + analysis.white + ' vs ' + analysis.black) +
    ') /Author (Arnesh) /Creator (CGA Chess Studio) /Producer (CGA Chess Studio Report Engine)' +
    ' /Subject (Stockfish game analysis, move classifications and training notes) /CreationDate (' + pdfDate + ') >>endobj'
  )

  let pdf = '%PDF-1.4\n'
  const offsets: number[] = [0]
  for (const object of objects) {
    offsets.push(pdf.length)
    pdf += object + '\n'
  }
  const xref = pdf.length
  pdf += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n'
  for (let index = 1; index < offsets.length; index++) {
    pdf += String(offsets[index]).padStart(10, '0') + ' 00000 n \n'
  }
  pdf += 'trailer<< /Size ' + (objects.length + 1) + ' /Root 1 0 R /Info ' + infoId + ' 0 R >>\nstartxref\n' + xref + '\n%%EOF'
  return new Blob([pdf], { type: 'application/pdf' })
}
export function buildAnalysisPdf(analysis: GameAnalysis, aiNarrative = '', aiMeta = ''): Blob {
  return buildPdf(analysis, aiNarrative, aiMeta)
}
export function downloadPdf(analysis: GameAnalysis, aiNarrative = '', aiMeta = '') {
  const safeWhite = analysis.white.replace(/[^a-z0-9_-]+/gi, '_')
  const safeBlack = analysis.black.replace(/[^a-z0-9_-]+/gi, '_')
  downloadBlob(buildAnalysisPdf(analysis, aiNarrative, aiMeta), 'CGA_' + safeWhite + '_vs_' + safeBlack + '_analysis_report.pdf', 'application/pdf')
}
