import assert from 'node:assert/strict'
import { build } from 'esbuild'

const bundled = await build({
  entryPoints: ['api/chess-com-username.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  write: false,
})
const encoded = Buffer.from(bundled.outputFiles[0].text).toString('base64')
const importer = await import('data:text/javascript;base64,' + encoded)
const handler = importer.default

const games = Array.from({ length: 205 }, (_, index) => ({
  uuid: 'fixture-game-' + index,
  url: 'https://www.chess.com/game/live/' + index,
  pgn: '[Event "Live Chess"]\n[White "Player ' + index + '"]\n[Black "Opponent"]\n[Result "*"]\n\n1. e4 e5 2. Nf3 Nc6 *',
  end_time: 1797000000 - index,
  time_control: '600',
  time_class: 'rapid',
  rated: true,
  rules: 'chess',
  white: { username: 'player', rating: 1200, result: 'win' },
  black: { username: 'opponent', rating: 1180, result: 'resigned' },
}))

const originalFetch = globalThis.fetch
globalThis.fetch = async () => ({
  ok: true,
  status: 200,
  json: async () => ({ games }),
})

function invoke(offset) {
  const response = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this },
    json(body) { this.body = body },
  }
  return handler({
    method: 'GET',
    headers: { host: 'localhost' },
    query: {
      action: 'games',
      username: 'player',
      year: '2026',
      month: '12',
      offset: String(offset),
    },
  }, response).then(() => response)
}

try {
  const first = await invoke(0)
  assert.equal(first.statusCode, 200)
  assert.equal(first.body.totalGames, 205)
  assert.equal(first.body.games.length, 100)
  assert.equal(first.body.offset, 0)
  assert.equal(first.body.nextOffset, 100)
  assert.equal(first.body.hasMore, true)

  const second = await invoke(first.body.nextOffset)
  assert.equal(second.statusCode, 200)
  assert.equal(second.body.games.length, 100)
  assert.equal(second.body.nextOffset, 200)

  const third = await invoke(second.body.nextOffset)
  assert.equal(third.statusCode, 200)
  assert.equal(third.body.games.length, 5)
  assert.equal(third.body.nextOffset, null)
  assert.equal(third.body.hasMore, false)

  const allIds = [...first.body.games, ...second.body.games, ...third.body.games].map((game) => game.id)
  assert.equal(new Set(allIds).size, 205, 'paged match lists must not duplicate or skip games')
  assert.equal(allIds[0], 'fixture-game-0', 'the newest match should remain first')
  assert.equal(allIds.at(-1), 'fixture-game-204', 'the oldest match in this archive should remain reachable')
  console.log('Chess.com match pagination test passed: 205 matches across 3 pages with no gaps or duplicates.')
} finally {
  globalThis.fetch = originalFetch
}
