import { statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const publicDir = join(root, 'public')

const required = [
  ['stockfish-19-lite-single.js', 20_000],
  ['stockfish-19-lite-single.wasm', 1_500_000],
  ['stockfish-19-single.js', 20_000],
  ['stockfish-19-single.wasm', 90_000_000],
]

for (const [filename, minimumBytes] of required) {
  const path = join(publicDir, filename)
  let size = 0
  try {
    size = statSync(path).size
  } catch {
    throw new Error('Required Stockfish asset was not copied: ' + filename)
  }
  if (size < minimumBytes) {
    throw new Error(filename + ' is unexpectedly small (' + size + ' bytes). Expected at least ' + minimumBytes + '.')
  }
  process.stdout.write('[CGA] Verified ' + filename + ' (' + (size / 1_000_000).toFixed(2) + ' MB)\\n')
}

const fullWasmBytes = statSync(join(publicDir, 'stockfish-19-single.wasm')).size
if (fullWasmBytes >= 100_000_000) {
  throw new Error('Full Stockfish WASM exceeds the 100 MB static-file budget.')
}

console.log('[CGA] Lite and Full Stockfish single-threaded assets are ready.')
