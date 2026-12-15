import { Chess } from 'chess.js'

export type FenDetection =
  | { matched: false }
  | { matched: true; fen: string }
  | { matched: true; error: string }

export type ChessComArchive = {
  username: string
  year: number
  month: number
}

function removeBom(value: string) {
  return value.replace(/^\uFEFF/, '').trim()
}

function isFenLike(value: string) {
  const fields = value.trim().split(/\s+/)
  return fields.length >= 2 && value.includes('/') && /^[wb]$/.test(fields[1] || '')
}

/**
 * Chess.com shows a position FEN above the PGN in its share dialog.
 * When both lines are pasted together, discard the standalone FEN preface
 * and parse the actual game below it.
 */
function stripFenPrefaceBeforePgn(value: string) {
  const lines = removeBom(value).split(/\r?\n/)
  const firstIndex = lines.findIndex((line) => line.trim())
  if (firstIndex < 0) return ''
  const first = lines[firstIndex].trim().replace(/^FEN\s*[:=]\s*/i, '')
  const rest = lines.slice(firstIndex + 1)
  const nextIndex = rest.findIndex((line) => line.trim())
  if (isFenLike(first) && nextIndex >= 0 && /^\s*\[[A-Za-z][A-Za-z0-9_]*\s+"/.test(rest[nextIndex])) {
    return rest.slice(nextIndex).join('\n').trim()
  }
  return lines.join('\n').trim()
}

export function detectFenInput(raw: string): FenDetection {
  const cleaned = stripFenPrefaceBeforePgn(raw)
  if (!cleaned) return { matched: false }

  const firstLine = cleaned.split(/\r?\n/).find((line) => line.trim())?.trim() || ''
  const candidate = firstLine.replace(/^FEN\s*[:=]\s*/i, '').trim()
  if (!isFenLike(candidate)) return { matched: false }

  const fields = candidate.split(/\s+/)
  if (fields.length < 4 || fields.length > 6) {
    return { matched: true, error: 'This looks like a FEN, but it must contain 4 to 6 fields. Copy the full FEN from Chess.com.' }
  }

  try {
    const position = new Chess(candidate)
    return { matched: true, fen: position.fen() }
  } catch (error) {
    return {
      matched: true,
      error: error instanceof Error ? 'Invalid FEN: ' + error.message : 'Invalid FEN. Copy the full position string from Chess.com.',
    }
  }
}

/**
 * Accept only Chess.com's public monthly PGN archive endpoint.
 * The server route constructs the upstream URL itself; arbitrary URLs are
 * never fetched by the browser or backend.
 */
export function parseChessComArchiveUrl(raw: string): ChessComArchive | null {
  try {
    const url = new URL(raw.trim())
    if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== 'api.chess.com') return null
    const match = url.pathname.match(/^\/pub\/player\/([a-z0-9_-]{1,30})\/games\/(\d{4})\/(\d{1,2})\/pgn\/?$/i)
    if (!match) return null
    const year = Number(match[2])
    const month = Number(match[3])
    if (year < 2007 || year > 2100 || month < 1 || month > 12) return null
    return { username: match[1], year, month }
  } catch {
    return null
  }
}

/**
 * Chess.js parses a single mainline. Chess.com exports can contain clock/eval
 * comments, user annotations and RAV side variations. Remove comments and
 * nested variations from the parser input while preserving the original PGN
 * separately for export and archival purposes.
 */
export function cleanPgnForMainline(raw: string) {
  const source = stripFenPrefaceBeforePgn(removeBom(raw)).replace(/\r\n?/g, '\n')
  const lines = source.split('\n')
  let sawHeader = false
  let bodyStart = 0

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]
    const trimmed = line.trim()
    if (!trimmed) {
      bodyStart = index + 1
      if (sawHeader) break
      continue
    }
    if (/^\[[A-Za-z][A-Za-z0-9_]*\s+"/.test(trimmed)) {
      sawHeader = true
      bodyStart = index + 1
      continue
    }
    bodyStart = sawHeader ? index : 0
    break
  }

  const headerText = sawHeader ? lines.slice(0, bodyStart).join('\n') : ''
  const moveText = lines.slice(bodyStart).join('\n')
  let output = ''
  let braceComment = false
  let semicolonComment = false
  let variationDepth = 0
  let lineStart = true

  for (let index = 0; index < moveText.length; index++) {
    const char = moveText[index]

    if (braceComment) {
      if (char === '}') {
        braceComment = false
        if (variationDepth === 0) output += ' '
      } else if (char === '\n' && variationDepth === 0) {
        output += '\n'
      }
      continue
    }

    if (semicolonComment) {
      if (char === '\n') {
        semicolonComment = false
        if (variationDepth === 0) output += '\n'
      }
      continue
    }

    if (lineStart && char === '%') {
      while (index < moveText.length && moveText[index] !== '\n') index++
      if (variationDepth === 0 && index < moveText.length) output += '\n'
      lineStart = true
      continue
    }

    if (char === '{') {
      braceComment = true
      continue
    }
    if (char === ';') {
      semicolonComment = true
      continue
    }
    if (char === '(') {
      variationDepth++
      if (variationDepth === 1) output += ' '
      lineStart = false
      continue
    }
    if (char === ')' && variationDepth > 0) {
      variationDepth--
      if (variationDepth === 0) output += ' '
      lineStart = false
      continue
    }

    if (variationDepth === 0) output += char
    lineStart = char === '\n'
  }

  return (headerText ? headerText + '\n' : '') + output.trim()
}

export function splitPgnGames(raw: string) {
  const source = stripFenPrefaceBeforePgn(removeBom(raw))
  if (!source) return []

  const starts = [...source.matchAll(/^\s*\[Event\s+"/gim)]
  if (starts.length <= 1) return [source]

  const games: string[] = []
  for (let index = 0; index < starts.length; index++) {
    const start = starts[index].index ?? 0
    const end = index + 1 < starts.length ? (starts[index + 1].index ?? source.length) : source.length
    const game = source.slice(start, end).trim()
    if (game) games.push(game)
  }
  return games.length ? games : [source]
}

export function pgnGameLabel(pgn: string, index: number) {
  const read = (tag: string) => {
    const match = pgn.match(new RegExp('^\\s*\\[' + tag + '\\s+"([^"]*)"\\]', 'im'))
    return match?.[1]?.trim() || ''
  }
  const white = read('White')
  const black = read('Black')
  const date = read('Date')
  const variant = read('Variant')
  const players = white || black ? [white || 'White', black || 'Black'].join(' vs ') : 'Imported game'
  const variantLabel = variant && !['standard', 'chess', 'normal'].includes(variant.toLowerCase())
    ? ' · ' + variant
    : ''
  return 'Game ' + (index + 1) + ' · ' + players + (date ? ' · ' + date : '') + variantLabel
}
