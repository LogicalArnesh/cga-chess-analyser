import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const packageBin = join(root, 'node_modules', 'stockfish', 'bin')
const packageRoot = join(root, 'node_modules', 'stockfish')
const publicDir = join(root, 'public')

const engines = [
  {
    label: 'Lite · single-threaded',
    name: 'stockfish-19-lite-single',
  },
  {
    label: 'Full · single-threaded',
    name: 'stockfish-19-single',
  },
]

mkdirSync(publicDir, { recursive: true })

for (const engine of engines) {
  for (const extension of ['js', 'wasm']) {
    const filename = engine.name + '.' + extension
    const source = join(packageBin, filename)
    if (!existsSync(source)) {
      throw new Error(
        'Stockfish asset missing: ' + source +
        '. Ensure the pinned stockfish@19.0.2 dependency installed correctly.'
      )
    }
    copyFileSync(source, join(publicDir, filename))
    process.stdout.write('[CGA] Copied ' + engine.label + ': ' + filename + '\\n')
  }
}

const licenseSource = join(packageRoot, 'Copying.txt')
if (existsSync(licenseSource)) {
  copyFileSync(licenseSource, join(publicDir, 'STOCKFISH-GPL-3.0.txt'))
  process.stdout.write('[CGA] Copied Stockfish GPL-3.0 license notice\\n')
}
