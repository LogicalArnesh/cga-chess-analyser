import { readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const dir = join(dirname(fileURLToPath(import.meta.url)), 'app-parts')
const parts = []
for (let i = 0; i < 6; i++) {
  parts.push(readFileSync(join(dir, `part${i}.txt`), 'utf8'))
}
writeFileSync(join(dirname(fileURLToPath(import.meta.url)), 'App.tsx'), parts.join(''), 'utf8')
console.log('Rebuilt App.tsx from parts')
