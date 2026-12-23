import { writeFileSync } from 'node:fs'
import { execSync } from 'node:child_process'

const url = 'https://raw.githubusercontent.com/LogicalArnesh/cga-chess-analyser/6307b7864abe3fed8f2388349bc5fc3cc565f027/src/App.tsx'
console.log('Downloading known-good App.tsx…')
const res = await fetch(url)
if (!res.ok) throw new Error('Failed to download App.tsx: ' + res.status)
const text = await res.text()
if (text.length < 100000 || !text.includes('useEngine')) {
  throw new Error('Downloaded App.tsx looks invalid (len=' + text.length + ')')
}
writeFileSync(new URL('./App.tsx', import.meta.url), text)
console.log('Downloaded', text.length, 'chars')
execSync('node src/patch-ccc.mjs', { stdio: 'inherit' })
