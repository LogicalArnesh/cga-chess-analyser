type VercelRequestLike = {
  method?: string
  query?: Record<string, string | string[] | undefined>
  headers: Record<string, string | string[] | undefined>
}
type VercelResponseLike = {
  status: (code: number) => VercelResponseLike
  json: (body: unknown) => void
}

type LichessRawGame = {
  id?: string
  pgn?: string
  rated?: boolean
  variant?: string
  speed?: string
  perf?: string
  createdAt?: number
  lastMoveAt?: number
  status?: string
  winner?: 'white' | 'black'
  opening?: { name?: string; eco?: string }
  players?: {
    white?: { rating?: number; user?: { name?: string; id?: string; title?: string } }
    black?: { rating?: number; user?: { name?: string; id?: string; title?: string } }
  }
  clock?: { initial?: number; increment?: number; totalTime?: number }
  clocks?: number[]
}

const API = 'https://lichess.org'
const USER_AGENT = 'CGA-Chess-Studio-Public-Game-Viewer/1.0'
const MAX_PGN = 300_000
const MAX_RESPONSE = 2_500_000

function send(res: VercelResponseLike, status: number, payload: Record<string, unknown>) {
  res.status(status).json(payload)
}
function getQuery(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value
}
function getHeader(req: VercelRequestLike, name: string) {
  const value = req.headers[name.toLowerCase()]
  return Array.isArray(value) ? value[0] : value
}
function validUsername(value: string) {
  return /^[a-z0-9_-]{2,30}$/i.test(value)
}
function validGameId(value: string) {
  return /^[a-z0-9]{8}$/i.test(value)
}
function mapGame(raw: LichessRawGame) {
  const pgn = typeof raw.pgn === 'string' ? raw.pgn : ''
  const id = typeof raw.id === 'string' ? raw.id : ''
  const white = raw.players?.white
  const black = raw.players?.black
  const whiteName = white?.user?.name || white?.user?.id || 'White'
  const blackName = black?.user?.name || black?.user?.id || 'Black'
  return {
    id,
    pgn,
    status: typeof raw.status === 'string' ? raw.status : 'unknown',
    ongoing: raw.status === 'started',
    rated: Boolean(raw.rated),
    speed: typeof raw.speed === 'string' ? raw.speed : '',
    variant: typeof raw.variant === 'string' ? raw.variant : 'standard',
    createdAt: Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : 0,
    lastMoveAt: Number.isFinite(Number(raw.lastMoveAt)) ? Number(raw.lastMoveAt) : 0,
    winner: raw.winner === 'white' || raw.winner === 'black' ? raw.winner : null,
    opening: typeof raw.opening?.name === 'string' ? raw.opening.name : '',
    white: {
      username: whiteName,
      rating: Number.isFinite(Number(white?.rating)) ? Number(white?.rating) : null,
      title: white?.user?.title || '',
    },
    black: {
      username: blackName,
      rating: Number.isFinite(Number(black?.rating)) ? Number(black?.rating) : null,
      title: black?.user?.title || '',
    },
    clock: raw.clock ? {
      initial: Number(raw.clock.initial || 0),
      increment: Number(raw.clock.increment || 0),
      totalTime: Number(raw.clock.totalTime || 0),
    } : null,
    clocks: Array.isArray(raw.clocks) ? raw.clocks.slice(-2) : [],
    url: id ? 'https://lichess.org/' + encodeURIComponent(id) : '',
  }
}
async function upstream(url: string, accept: string) {
  return fetch(url, {
    headers: { Accept: accept, 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(12_000),
  })
}
function parseNdjson(body: string) {
  if (body.length > MAX_RESPONSE) throw new Error('Lichess returned an oversized game list.')
  const result: LichessRawGame[] = []
  for (const line of body.split(/\r?\n/)) {
    if (!line.trim()) continue
    try {
      const item = JSON.parse(line) as LichessRawGame
      if (item && typeof item === 'object' && typeof item.id === 'string') result.push(item)
      if (result.length >= 20) break
    } catch {
      // A malformed line should not invalidate other valid public game records.
    }
  }
  return result
}
function upstreamError(status: number, kind: string) {
  if (status === 404) return { status: 404, error: 'No public Lichess ' + kind + ' was found.' }
  if (status === 429) return { status: 429, error: 'Lichess is rate-limiting requests. Please try again shortly.' }
  return { status: 502, error: 'Lichess could not provide the ' + kind + ' right now.' }
}

export default async function handler(req: VercelRequestLike, res: VercelResponseLike) {
  if (req.method !== 'GET') {
    send(res, 405, { error: 'Use GET to search public Lichess games.' })
    return
  }

  const origin = getHeader(req, 'origin')
  const host = getHeader(req, 'x-forwarded-host') || getHeader(req, 'host')
  if (origin && host) {
    try {
      if (new URL(origin).host !== host) {
        send(res, 403, { error: 'Cross-origin requests are not accepted.' })
        return
      }
    } catch {
      send(res, 403, { error: 'Invalid request origin.' })
      return
    }
  }

  const action = (getQuery(req.query?.action) || 'recent').trim().toLowerCase()
  const username = (getQuery(req.query?.username) || '').trim()
  const gameId = (getQuery(req.query?.gameId) || '').trim()

  if (action === 'game') {
    if (!validGameId(gameId)) {
      send(res, 400, { error: 'Enter a valid 8-character Lichess game ID.' })
      return
    }
    try {
      const url = API + '/game/export/' + encodeURIComponent(gameId)
        + '?moves=true&pgnInJson=true&tags=true&clocks=true&evals=false&opening=true'
      const response = await upstream(url, 'application/json')
      if (!response.ok) {
        const failure = upstreamError(response.status, 'game')
        send(res, failure.status, { error: failure.error })
        return
      }
      const raw = await response.json() as LichessRawGame
      const game = mapGame(raw)
      if (game.variant !== 'standard') {
        send(res, 422, { error: 'Only standard chess games can be opened in CGA.' })
        return
      }
      if (!game.id || !game.pgn || game.pgn.length > MAX_PGN) {
        send(res, 422, { error: 'This Lichess game did not include a usable standard PGN.' })
        return
      }
      send(res, 200, { game })
      return
    } catch (error) {
      const detail = error instanceof Error ? error.message : ''
      send(res, 502, { error: detail.toLowerCase().includes('timeout') ? 'Lichess game lookup timed out.' : 'Could not reach the Lichess public API.' })
      return
    }
  }

  if (!validUsername(username)) {
    send(res, 400, { error: 'Enter a valid Lichess username.' })
    return
  }

  if (!['recent', 'ongoing', 'current'].includes(action)) {
    send(res, 400, { error: 'Unsupported Lichess game search.' })
    return
  }

  try {
    if (action === 'current') {
      const url = API + '/api/user/' + encodeURIComponent(username) + '/current-game'
        + '?moves=true&pgnInJson=true&tags=true&clocks=true&evals=false&opening=true'
      const response = await upstream(url, 'application/json')
      if (!response.ok) {
        const failure = upstreamError(response.status, 'current game')
        send(res, failure.status, { error: failure.error })
        return
      }
      const raw = await response.json() as LichessRawGame
      const game = mapGame(raw)
      if (game.variant !== 'standard') {
        send(res, 422, { error: 'The current match is not standard chess.' })
        return
      }
      if (!game.id || !game.pgn || game.pgn.length > MAX_PGN) {
        send(res, 404, { error: 'No usable public current game was returned for this player.' })
        return
      }
      send(res, 200, { username, game, delayed: game.ongoing })
      return
    }

    const filter = action === 'ongoing' ? '&ongoing=true&finished=false' : '&ongoing=false&finished=true'
    const url = API + '/api/games/user/' + encodeURIComponent(username)
      + '?max=20&moves=true&pgnInJson=true&tags=true&clocks=true&evals=false&opening=true'
      + filter + '&sort=dateDesc'
    const response = await upstream(url, 'application/x-ndjson')
    if (!response.ok) {
      const failure = upstreamError(response.status, action === 'ongoing' ? 'ongoing matches' : 'game archive')
      send(res, failure.status, { error: failure.error })
      return
    }
    const body = await response.text()
    const rawGames = parseNdjson(body)
    const games = rawGames.map(mapGame).filter((game) => game.id && game.pgn && game.pgn.length <= MAX_PGN && game.variant === 'standard')
    send(res, 200, {
      username,
      games,
      totalReturned: games.length,
      delayed: action === 'ongoing',
      message: games.length ? '' : action === 'ongoing'
        ? 'No public ongoing standard-chess matches were found for this player.'
        : 'No recent public standard-chess games were found for this player.',
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : ''
    console.error('[CGA] Lichess public game lookup failed:', detail)
    send(res, 502, { error: detail.toLowerCase().includes('timeout') ? 'Lichess game lookup timed out.' : 'Could not reach the Lichess public API. Please try again later.' })
  }
}
