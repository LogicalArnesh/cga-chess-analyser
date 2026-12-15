import { Chess } from 'chess.js'

export type PgnMoveTiming = {
  clockRemainingSeconds?: number
  elapsedSeconds?: number
  timestamp?: string
}

function parseClockValue(value: string): number | undefined {
  const parts = value.trim().replace(',', '.').split(':')
  if (parts.length < 1 || parts.length > 3 || !parts.every((part) => /^\d+(?:\.\d+)?$/.test(part))) return undefined
  const n = parts.map(Number)
  if (parts.length === 3) return n[0] * 3600 + n[1] * 60 + n[2]
  if (parts.length === 2) return n[0] * 60 + n[1]
  return n[0]
}
function extractTiming(comment: string): PgnMoveTiming {
  const item: PgnMoveTiming = {}
  const clock = comment.match(/\[%clk\s+([0-9:.]+)\s*\]/i)
  const elapsed = comment.match(/\[%emt\s+([0-9:.]+)\s*\]/i)
  const timestamp = comment.match(/\[%timestamp\s+([^\]]+?)\s*\]/i)
  if (clock) item.clockRemainingSeconds = parseClockValue(clock[1])
  if (elapsed) item.elapsedSeconds = parseClockValue(elapsed[1])
  if (timestamp) item.timestamp = timestamp[1].trim().slice(0, 64)
  return item
}
function parseTimeControl(value: string) {
  const first = value.trim().split(':')[0] || ''
  const segment = first.includes('/') ? first.split('/').pop() || '' : first
  const parts = segment.split('+')
  const base = Number(parts[0])
  const increment = Number(parts[1] || 0)
  return {
    initial: Number.isFinite(base) && base > 0 ? base : undefined,
    increment: Number.isFinite(increment) && increment >= 0 ? increment : 0,
  }
}
function cleanSan(token: string) {
  return token.replace(/^\d+\.(?:\.\.)?/, '').replace(/\$\d+$/g, '').replace(/[!?]+$/g, '').trim()
}

/** Extract mainline PGN clock annotations and estimate elapsed time from TimeControl when possible. */
export function parsePgnMoveTiming(pgn: string, startFen: string, tc = ''): PgnMoveTiming[] {
  const source = pgn.replace(/^\s*\[[^\]\n]*\]\s*$/gm, ' ').replace(/\r\n?/g, '\n')
  const replay = new Chess(startFen)
  const timings: PgnMoveTiming[] = []
  let token = ''
  let comment = ''
  let inBrace = false
  let inSemi = false
  let variation = 0
  let ply = 0
  const assign = () => {
    if (variation === 0 && ply > 0 && comment) {
      const index = ply - 1
      timings[index] = { ...(timings[index] || {}), ...extractTiming(comment) }
    }
    comment = ''
  }
  const consume = () => {
    if (variation !== 0 || !token.trim()) { token = ''; return }
    const san = cleanSan(token)
    token = ''
    if (!san || /^\$\d+$/.test(san) || /^(1-0|0-1|1\/2-1\/2|\*)$/.test(san) || /^e\.p\.?$/i.test(san)) return
    try { if (replay.move(san)) ply += 1 } catch { /* not a SAN move token */ }
  }
  for (const char of source) {
    if (inBrace) {
      if (char === '}') { assign(); inBrace = false } else comment += char
      continue
    }
    if (inSemi) {
      if (char === '\n') { assign(); inSemi = false } else comment += char
      continue
    }
    if (char === '{') { consume(); inBrace = true; comment = ''; continue }
    if (char === ';') { consume(); inSemi = true; comment = ''; continue }
    if (char === '(') { consume(); variation += 1; continue }
    if (char === ')') { consume(); variation = Math.max(0, variation - 1); continue }
    if (/\s/.test(char)) { consume(); continue }
    token += char
  }
  consume()
  if (inBrace || inSemi) assign()
  const config = parseTimeControl(tc)
  const firstSide = startFen.split(/\s+/)[1] === 'b' ? 'b' : 'w'
  const clocks: { w?: number; b?: number } = { w: config.initial, b: config.initial }
  for (let i = 0; i < timings.length; i++) {
    const timing = timings[i]
    if (!timing) continue
    const side = i % 2 === 0 ? firstSide : firstSide === 'w' ? 'b' : 'w'
    const previous = clocks[side]
    if (timing.elapsedSeconds === undefined && timing.clockRemainingSeconds !== undefined && previous !== undefined) {
      timing.elapsedSeconds = Math.max(0, previous + config.increment - timing.clockRemainingSeconds)
    }
    if (timing.clockRemainingSeconds !== undefined) clocks[side] = timing.clockRemainingSeconds
  }
  return timings
}
export function formatClockSeconds(value?: number): string {
  if (value === undefined || !Number.isFinite(value) || value < 0) return '—'
  const seconds = Math.floor(value)
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = seconds % 60
  return hours > 0 ? hours + ':' + String(minutes).padStart(2, '0') + ':' + String(rest).padStart(2, '0')
    : minutes + ':' + String(rest).padStart(2, '0')
}
