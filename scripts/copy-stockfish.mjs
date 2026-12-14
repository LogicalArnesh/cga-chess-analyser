import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const packageBin = join(root, 'node_modules', 'stockfish', 'bin')
const packageRoot = join(root, 'node_modules', 'stockfish')
const publicDir = join(root, 'public')
const engineName = 'stockfish-19-lite-single'
const required = [
  engineName + '.js',
  engineName + '.wasm',
]

mkdirSync(publicDir, { recursive: true })

for (const filename of required) {
  const source = join(packageBin, filename)
  if (!existsSync(source)) {
    throw new Error(
      'Stockfish asset missing: ' + source +
      '. Ensure the stockfish@19.0.2 dependency installed correctly.'
    )
  }
  copyFileSync(source, join(publicDir, filename))
  process.stdout.write('[CGA] Copied ' + filename + '\n')
}

const licenseSource = join(packageRoot, 'Copying.txt')
if (existsSync(licenseSource)) {
  copyFileSync(licenseSource, join(publicDir, 'STOCKFISH-GPL-3.0.txt'))
  process.stdout.write('[CGA] Copied Stockfish GPL-3.0 license notice\n')
}
