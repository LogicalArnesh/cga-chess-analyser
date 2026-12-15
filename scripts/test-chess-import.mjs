import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { Chess } from 'chess.js'

const bundled = await build({
  entryPoints: ['src/lib/chess-import.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  write: false,
})
const encoded = Buffer.from(bundled.outputFiles[0].text).toString('base64')
const importer = await import('data:text/javascript;base64,' + encoded)
const {
  cleanPgnForMainline,
  detectFenInput,
  parseChessComArchiveUrl,
  pgnGameLabel,
  splitPgnGames,
} = importer

const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const afterE4Fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1'

const detected = detectFenInput(startFen)
assert.equal(detected.matched, true, 'six-field Chess.com FEN should be detected')
assert.equal(detected.fen, new Chess(startFen).fen(), 'valid FEN should be canonicalised')
assert.equal(detectFenInput('FEN: ' + startFen).matched, true, 'labelled FEN should be detected')

const invalidFen = detectFenInput('8/8/8/8/8/8/8/8 w - - 0 1')
assert.equal(invalidFen.matched, true, 'malformed FEN-like input should be recognised as FEN')
assert.equal('error' in invalidFen, true, 'malformed FEN should return a useful validation error')

const chessComPgn = [
  '[Event "Live Chess"]',
  '[Site "Chess.com"]',
  '[Date "2026.12.15"]',
  '[White "PlayerOne"]',
  '[Black "PlayerTwo"]',
  '[Result "1-0"]',
  '[TimeControl "600+0"]',
  '[WhiteElo "1200"]',
  '[BlackElo "1250"]',
  '[Termination "PlayerOne won by resignation"]',
  '',
  '1. e4 {[%clk 0:09:59] opening comment (not a move)} e5 (1... c5 (1... e6)) 2. Nf3 $1 Nc6 3. Bb5 a6 1-0',
].join('\n')

const cleaned = cleanPgnForMainline(chessComPgn)
assert.equal(cleaned.includes('[Event "Live Chess"]'), true, 'PGN headers must be preserved')
assert.equal(cleaned.includes('[%clk'), false, 'clock annotations should be removed from parser input')
assert.equal(cleaned.includes('opening comment'), false, 'comments should be removed from parser input')
assert.equal(cleaned.includes('c5'), false, 'side variations should be removed from parser input')
const replay = new Chess()
replay.loadPgn(cleaned, { strict: false })
assert.deepEqual(replay.history(), ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6'], 'Chess.com mainline should replay correctly')

const pgnTwo = [
  '[Event "Daily Chess"]',
  '[Site "Chess.com"]',
  '[White "A"]',
  '[Black "B"]',
  '[Result "*"]',
  '',
  '1. d4 d5 2. c4 e6 *',
].join('\n')
const bulk = splitPgnGames(chessComPgn + '\n\n' + pgnTwo)
assert.equal(bulk.length, 2, 'bulk PGN should split into separate games')
assert.equal(pgnGameLabel(bulk[0], 0), 'Game 1 · PlayerOne vs PlayerTwo · 2026.12.15')
const chess960Pgn = [
  '[Event "Chess960"]',
  '[White "A"]',
  '[Black "B"]',
  '[Variant "Chess960"]',
  '',
  '1. e4 e5 *',
].join('\\n')
assert.equal(pgnGameLabel(chess960Pgn, 2), 'Game 3 · A vs B · Chess960', 'non-standard variants should be visible in the game picker')

const fenPreambleAndPgn = afterE4Fen + '\n' + pgnTwo
assert.equal(detectFenInput(fenPreambleAndPgn).matched, false, 'FEN preceding a PGN should not mask the game')
assert.equal(splitPgnGames(fenPreambleAndPgn).length, 1, 'FEN preface should be stripped before parsing PGN')

const customStartPgn = [
  '[Event "Custom Start"]',
  '[SetUp "1"]',
  '[FEN "' + afterE4Fen + '"]',
  '[Result "*"]',
  '',
  '1... e5 2. Nf3 Nc6 *',
].join('\n')
const customStart = new Chess()
customStart.loadPgn(cleanPgnForMainline(customStartPgn), { strict: false })
assert.equal(customStart.history({ verbose: true })[0].before, new Chess(afterE4Fen).fen(), 'custom FEN setup must be retained')

const archive = parseChessComArchiveUrl('https://api.chess.com/pub/player/Hikaru/games/2025/2/pgn')
assert.deepEqual(archive, { username: 'Hikaru', year: 2025, month: 2 }, 'official monthly PGN archive URL should be recognised')
assert.equal(parseChessComArchiveUrl('https://example.com/pub/player/Hikaru/games/2025/02/pgn'), null, 'untrusted hosts must be rejected')

console.log('Chess.com import tests passed: FEN, annotated PGN, mainline variations, bulk games, custom FEN start and archive URL.')
