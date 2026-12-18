type VercelRequestLike = {
  method?: string
  headers: Record<string, string | string[] | undefined>
  query?: Record<string, string | string[] | undefined>
}

type VercelResponseLike = {
  status(code: number): VercelResponseLike
  json(payload: unknown): void
}

type ChessComGame = {
  uuid?: string
  url?: string
  pgn?: string
  end_time?: number
  time_control?: string
  time_class?: string
  rated?: boolean
  rules?: string
  white?: { username?: string; rating?: number; result?: string }
  black?: { username?: string; rating?: number; result?: string }
}

const API = 'https://api.chess.com/pub'
const PAGE_SIZE = 100
const MAX_SINGLE_PGN = 250_000
const MAX_TOTAL_PGN = 3_000_000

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

function validUsername(username: string) {
  return /^[a-z0-9_-]{1,30}$/i.test(username)
}

function statusForUpstream(status: number) {
  return status === 404 ? 404 : status === 429 ? 429 : 502
}

function messageForUpstream(status: number, kind: string) {
  if (status === 404) return 'No public Chess.com ' + kind + ' was found for this username.'
  if (status === 429) return 'Chess.com is temporarily rate-limiting requests. Please try again later.'
  return 'Chess.com could not provide the ' + kind + ' right now.'
}

async function fetchJson(url: string) {
  const response = await fetch(url, {
    headers: {
      Accept: 'application/json, */*',
      'User-Agent': 'CGA-Chess-Studio-Public-Game-Importer/1.1',
    },
    signal: AbortSignal.timeout(12_000),
  })
  if (!response.ok) return { response, data: null as unknown }
  return { response, data: await response.json() as unknown }
}

function parseArchives(raw: unknown, username: string) {
  if (!Array.isArray(raw)) return []
  const months: { year: number; month: number }[] = []
  for (const value of raw) {
    if (typeof value !== 'string') continue
    try {
      const url = new URL(value)
      if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== 'api.chess.com') continue
      const match = url.pathname.match(/^\/pub\/player\/([a-z0-9_-]{1,30})\/games\/(\d{4})\/(\d{1,2})\/?$/i)
      if (!match || match[1].toLowerCase() !== username.toLowerCase()) continue
      const year = Number(match[2])
      const month = Number(match[3])
      if (year >= 2007 && year <= 2100 && month >= 1 && month <= 12) months.push({ year, month })
    } catch {
      // Ignore malformed URLs returned by the public archive index.
    }
  }
  return months.sort((a, b) => b.year - a.year || b.month - a.month)
}

function mapGame(game: ChessComGame, index: number) {
  const endTime = Number(game.end_time || 0)
  const pgn = typeof game.pgn === 'string' ? game.pgn : ''
  return {
    id: String(game.uuid || game.url || (String(endTime) + '-' + index)),
    pgn,
    endTime: Number.isFinite(endTime) ? endTime : 0,
    url: typeof game.url === 'string' ? game.url : '',
    timeControl: typeof game.time_control === 'string' ? game.time_control : '',
    timeClass: typeof game.time_class === 'string' ? game.time_class : '',
    rated: Boolean(game.rated),
    rules: typeof game.rules === 'string' ? game.rules : 'chess',
    white: {
      username: game.white?.username || 'White',
      rating: Number.isFinite(Number(game.white?.rating)) ? Number(game.white?.rating) : null,
      result: game.white?.result || '',
    },
    black: {
      username: game.black?.username || 'Black',
      rating: Number.isFinite(Number(game.black?.rating)) ? Number(game.black?.rating) : null,
      result: game.black?.result || '',
    },
  }
}

export default async function handler(req: VercelRequestLike, res: VercelResponseLike) {
  if (req.method !== 'GET') {
    send(res, 405, { error: 'Use GET to import public Chess.com games.' })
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

  const username = getQuery(req.query?.username)?.trim() || ''
  const action = (getQuery(req.query?.action) || 'archives').trim().toLowerCase()
  if (!validUsername(username)) {
    send(res, 400, { error: 'Enter a valid Chess.com username.' })
    return
  }

  if (action === 'archives') {
    try {
      const playerUrl = API + '/player/' + encodeURIComponent(username)
      const [profile, archiveIndex] = await Promise.all([
        fetchJson(playerUrl),
        fetchJson(playerUrl + '/games/archives'),
      ])
      if (!profile.response.ok) {
        send(res, statusForUpstream(profile.response.status), {
          error: messageForUpstream(profile.response.status, 'player profile'),
        })
        return
      }
      if (!archiveIndex.response.ok) {
        send(res, statusForUpstream(archiveIndex.response.status), {
          error: messageForUpstream(archiveIndex.response.status, 'game archive'),
        })
        return
      }

      const player = profile.data as { username?: string; name?: string; title?: string; avatar?: string }
      const archiveData = archiveIndex.data as { archives?: unknown }
      const archives = parseArchives(archiveData.archives, username)
      send(res, 200, {
        profile: {
          username: player.username || username,
          name: player.name || '',
          title: player.title || '',
          avatar: player.avatar || '',
        },
        archives,
        message: archives.length ? '' : 'This public profile has no archived games.',
      })
      return
    } catch (error) {
      const detail = error instanceof Error ? error.message : ''
      console.error('[CGA] Chess.com player lookup failed:', detail)
      send(res, 502, {
        error: detail.toLowerCase().includes('timeout')
          ? 'Chess.com player lookup timed out. Please try again.'
          : 'Could not reach the Chess.com public API. Please try again later.',
      })
      return
    }
  }

  if (action !== 'games') {
    send(res, 400, { error: 'Unsupported Chess.com import action.' })
    return
  }

  const year = Number(getQuery(req.query?.year))
  const month = Number(getQuery(req.query?.month))
  const offsetValue = getQuery(req.query?.offset)
  const offset = offsetValue == null || offsetValue === '' ? 0 : Number(offsetValue)
  if (!Number.isInteger(year) || year < 2007 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
    send(res, 400, { error: 'Choose a valid Chess.com archive year and month.' })
    return
  }
  if (!Number.isInteger(offset) || offset < 0 || offset > 10000) {
    send(res, 400, { error: 'Choose a valid match-page offset.' })
    return
  }

  try {
    const archiveUrl = API + '/player/' + encodeURIComponent(username) + '/games/'
      + year + '/' + String(month).padStart(2, '0')
    const archive = await fetchJson(archiveUrl)
    if (!archive.response.ok) {
      send(res, statusForUpstream(archive.response.status), {
        error: messageForUpstream(archive.response.status, 'monthly game archive'),
      })
      return
    }

    const data = archive.data as { games?: ChessComGame[] }
    const sourceGames = Array.isArray(data.games) ? data.games : []
    const standardGames = sourceGames.filter((game) => !game.rules || game.rules === 'chess')
    const recent = standardGames
      .map((game, index) => ({ game, index }))
      .sort((a, b) => Number(b.game.end_time || 0) - Number(a.game.end_time || 0))

    const page = recent.slice(offset, offset + PAGE_SIZE)
    let pgnChars = 0
    let consumed = 0
    const games = []
    for (const item of page) {
      const pgn = typeof item.game.pgn === 'string' ? item.game.pgn : ''
      if (!pgn.trim() || pgn.length > MAX_SINGLE_PGN) {
        consumed += 1
        continue
      }
      // If this page reaches its response budget, leave the current item for
      // the next page instead of silently dropping it from the user's match list.
      if (pgnChars + pgn.length > MAX_TOTAL_PGN) break
      pgnChars += pgn.length
      games.push(mapGame(item.game, item.index))
      consumed += 1
    }

    const nextOffset = offset + consumed
    const hasMore = nextOffset < recent.length
    send(res, 200, {
      username,
      year,
      month,
      offset,
      totalGames: standardGames.length,
      returnedGames: games.length,
      nextOffset: hasMore ? nextOffset : null,
      hasMore,
      truncated: hasMore,
      games,
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : ''
    console.error('[CGA] Chess.com monthly import failed:', detail)
    send(res, 502, {
      error: detail.toLowerCase().includes('timeout')
        ? 'Chess.com game archive request timed out. Please select another month.'
        : 'Could not reach the Chess.com monthly archive. Please try again later.',
    })
  }
}
