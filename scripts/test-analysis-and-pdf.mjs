import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Chess } from 'chess.js'

const temp = await mkdtemp(join(tmpdir(), 'cga-report-test-'))
const analysisBundle = join(temp, 'analysis.mjs')
const pdfBundle = join(temp, 'pdf-report.mjs')
const storageBundle = join(temp, 'storage.mjs')

await build({
  entryPoints: [resolve('src/lib/analysis.ts')],
  outfile: analysisBundle,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
})
await build({
  entryPoints: [resolve('src/lib/pdf-report.ts')],
  outfile: pdfBundle,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
}) 
await build({
  entryPoints: [resolve('src/lib/storage.ts')],
  outfile: storageBundle,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
})

const { classifyLiveMoveLoss } = await import(pathToFileURL(analysisBundle).href)
const { buildAnalysisPdf } = await import(pathToFileURL(pdfBundle).href)

const storageData = new Map()
globalThis.localStorage = {
  getItem: (key) => storageData.has(key) ? storageData.get(key) : null,
  setItem: (key, value) => storageData.set(key, String(value)),
  removeItem: (key) => storageData.delete(key),
}
const { loadAiMemory, saveAiMemory, loadActiveGameId, saveActiveGameId, deleteAiMemory } = await import(pathToFileURL(storageBundle).href)

// A move which matches Stockfish's top choice must not be demoted by score drift
// between two independent searches. A non-best move with the same loss is still
// classified by the normal loss thresholds.
assert.equal(classifyLiveMoveLoss(56, true), 'best', 'Stockfish top move must remain Best at 56 cp search drift')
assert.equal(classifyLiveMoveLoss(56, false), 'inaccuracy', 'A 56 cp loss for a non-best move should remain an inaccuracy')
assert.equal(classifyLiveMoveLoss(180, true), 'best', 'A matched engine-best move must not become a blunder because of search drift')

// Build a deterministic 40-ply legal game to exercise the overview and multiple
// move pages. Avoid terminal positions and repetitions while generating the line.
const game = new Chess()
const moves = []
for (let index = 0; index < 40; index++) {
  const legal = game.moves({ verbose: true })
  if (!legal.length) throw new Error('Test game ended before 40 plies.')
  const nonTerminal = legal.filter((candidate) => {
    const probe = new Chess(game.fen())
    probe.move({ from: candidate.from, to: candidate.to, promotion: candidate.promotion })
    return !probe.isGameOver()
  })
  const choices = nonTerminal.length ? nonTerminal : legal
  const candidate = choices[(index * 7 + 3) % choices.length]
  const fenBefore = game.fen()
  const played = game.move({ from: candidate.from, to: candidate.to, promotion: candidate.promotion })
  if (!played) throw new Error('Could not construct the PDF test game.')
  const fenAfter = game.fen()
  moves.push({
    moveNumber: Math.floor(index / 2) + 1,
    color: played.color,
    san: played.san,
    uci: played.from + played.to + (played.promotion || ''),
    fenBefore,
    fenAfter,
    bestMove: played.from + played.to + (played.promotion || ''),
    evalBefore: index * 7 - 80,
    evalAfter: index * 7 - 72,
    evalChange: 8,
    classification: ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'blunder', 'missed'][index % 10],
    depth: 20,
    pv: [],
    searchDepth: 18 + (index % 3),
    searchNodes: 12000 + index * 750,
    searchNps: 55000 + index * 950,
    searchTimeMs: 190 + index * 5,
    searchTablebaseHits: index % 3 === 0 ? index % 4 : undefined,
    elapsedSeconds: index % 3 === 0 ? 2.4 : undefined,
    clockRemainingSeconds: index % 3 === 0 ? 58.1 : undefined,
    timestamp: index % 5 === 0 ? '2026-12-16T07:03:21Z' : undefined,
  })
}
const kinds = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'blunder', 'missed']
const emptyStats = () => Object.fromEntries(kinds.map((kind) => [kind, 0]))
const stats = { white: emptyStats(), black: emptyStats() }
for (const move of moves) stats[move.color === 'w' ? 'white' : 'black'][move.classification]++
const sample = {
  id: 'pdf-smoke-test',
  title: 'Very long demonstration player name vs Another demonstration player name',
  white: 'A Very Long Demonstration Player Name for PDF Wrapping',
  black: 'Another Very Long Demonstration Player Name for PDF Wrapping',
  result: '*',
  date: '2026.12.16',
  pgn: game.pgn(),
  engineBuild: 'full',
  timeControl: '600+5',
  moves,
  accuracy: { white: 92, black: 89 },
  stats,
  averageCentipawnLoss: { white: 14, black: 21 },
  engineComparisonFen: game.fen(),
  engineComparison: [
    { build: 'lite', scoreWhite: 45, depth: 18, nodes: 250000, nps: 900000, timeMs: 280, bestMove: 'e2e4', pv: ['e2e4', 'e7e5'] },
    { build: 'full', scoreWhite: 62, depth: 20, nodes: 820000, nps: 1200000, timeMs: 420, bestMove: 'e2e4', pv: ['e2e4', 'e7e5'] },
  ],
  createdAt: Date.now(),
}
const blob = buildAnalysisPdf(sample, 'This is a long AI review fixture to confirm that the PDF wraps report text cleanly and keeps the complete output inside the report layout. '.repeat(3))
assert.equal(blob.type, 'application/pdf')
const bytes = Buffer.from(await blob.arrayBuffer())
const pdf = bytes.toString('latin1')
assert.ok(pdf.startsWith('%PDF-1.4'), 'PDF header must be present')
assert.ok(pdf.endsWith('%%EOF'), 'PDF must have a valid EOF marker')
assert.match(pdf, /\/Count 6\b/, '40 plies with telemetry, engine comparison and AI review should include all six report sections')
assert.match(pdf, /Brilliant/, 'Classification names must be in the report')
assert.match(pdf, /Missed Win/, 'Missed-win classification must be in the report')
assert.match(pdf, /\?\!/, 'Inaccuracy mark must be included')
assert.match(pdf, /\?\?/, 'Blunder mark must be included')
assert.match(pdf, /POSITION EVALUATION/, 'The performance page must include an evaluation graph')
assert.match(pdf, /ENGINE SEARCH TELEMETRY/, 'Engine search metrics should have a dedicated chart page')
assert.match(pdf, /SEARCH DEPTH/, 'Search-depth telemetry graph must be included')
assert.match(pdf, /NODES SEARCHED/, 'Nodes-searched telemetry graph must be included')
assert.match(pdf, /SEARCH TIME \\\(MS\\\)/, 'Search-time telemetry graph must be included')
assert.match(pdf, /NODES PER SECOND/, 'Engine-speed telemetry graph must be included')
assert.match(pdf, /TABLEBASE HITS/, 'Tablebase-hit telemetry graph must be included')
assert.match(pdf, /FAIR-PLAY CONTEXT/, 'Fair-play context and its caution must be included')
assert.match(pdf, /ENGINE BUILD COMPARISON/, 'The saved Lite/Full comparison should be included in the PDF')
assert.match(pdf, /STOCKFISH 19 FULL/, 'The comparison must clearly identify the Full Stockfish build')
assert.match(pdf, /AI-GENERATED GAME COMMENTARY/, 'The AI review must have a dedicated report section')
assert.match(pdf, /This is a long AI review fixture/, 'AI report text must be included in the PDF')
assert.match(pdf, /White avg: 0:02 \\| 7 timed moves/, 'Clock separators must be printable, not replacement question marks')

const startXref = Number(pdf.match(/startxref\n(\d+)\n%%EOF$/)?.[1])
assert.ok(Number.isInteger(startXref) && pdf.slice(startXref, startXref + 4) === 'xref', 'Cross-reference offset must point to xref')
const xrefLines = pdf.slice(startXref).split('\n')
const objectCount = Number(xrefLines[1].split(' ')[1])
for (let id = 1; id < objectCount; id++) {
  const entry = xrefLines[id + 2]
  const offset = Number(entry.slice(0, 10))
  assert.ok(pdf.slice(offset).startsWith(id + ' 0 obj'), 'xref entry must point to PDF object ' + id)
}
for (const match of pdf.matchAll(/\/Length (\d+) >>stream\n([\s\S]*?)\nendstream/g)) {
  assert.equal(Buffer.byteLength(match[2], 'latin1'), Number(match[1]), 'PDF stream length must match its ASCII bytes')
}

const output = process.env.CGA_PDF_TEST_OUTPUT
if (output) {
  await mkdir(resolve(output, '..'), { recursive: true })
  await writeFile(resolve(output), bytes)
  console.log('PDF smoke fixture written to ' + resolve(output))
}

const exchange = {
  id: 'coach-1',
  question: 'Why was this move inaccurate?',
  answer: 'The position after the move allows a tactical reply.',
  meta: 'Answered by test-provider / test-model',
  fen: '8/8/8/8/8/8/8/8 w - - 0 1',
  selectedMove: 'e4',
  createdAt: 1797400000000,
}
assert.equal(saveAiMemory('game-123', { coachHistory: [exchange], gameReport: 'Full AI report', gameReportMeta: 'Test model' }), true)
const restoredMemory = loadAiMemory('game-123')
assert.equal(restoredMemory.coachHistory.length, 1, 'AI coach history must be restored from local storage')
assert.equal(restoredMemory.coachHistory[0].answer, exchange.answer)
assert.equal(restoredMemory.gameReport, 'Full AI report', 'Generated AI report must survive reload')
assert.equal(restoredMemory.gameReportMeta, 'Test model')
saveActiveGameId('game-123')
assert.equal(loadActiveGameId(), 'game-123', 'Last active game ID must survive reload')
deleteAiMemory('game-123')
assert.equal(loadAiMemory('game-123').coachHistory.length, 0, 'Deleting a game should clear its saved AI memory')
console.log('Analysis classification, AI persistence and multi-page PDF tests passed.')
