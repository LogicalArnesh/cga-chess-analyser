type VercelRequestLike = {
  method?: string
  headers: Record<string, string | string[] | undefined>
  query?: Record<string, string | string[] | undefined>
}

type VercelResponseLike = {
  status(code: number): VercelResponseLike
  json(payload: unknown): void
}

const MAX_PGN_CHARS = 3_000_000

function send(res: VercelResponseLike, status: number, payload: Record<string, unknown>) {
  res.status(status).json(payload)
}

function queryValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value
}

function header(req: VercelRequestLike, name: string) {
  const value = req.headers[name.toLowerCase()]
  return Array.isArray(value) ? value[0] : value
}

export default async function handler(req: VercelRequestLike, res: VercelResponseLike) {
  if (req.method !== 'GET') {
    send(res, 405, { error: 'Use GET to import a public Chess.com monthly PGN archive.' })
    return
  }

  const origin = header(req, 'origin')
  const host = header(req, 'x-forwarded-host') || header(req, 'host')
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

  const username = queryValue(req.query?.username)?.trim() || ''
  const year = Number(queryValue(req.query?.year))
  const month = Number(queryValue(req.query?.month))

  if (!/^[a-z0-9_-]{1,30}$/i.test(username)) {
    send(res, 400, { error: 'Enter a valid Chess.com username.' })
    return
  }
  if (!Number.isInteger(year) || year < 2007 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
    send(res, 400, { error: 'Choose a valid Chess.com archive year and month.' })
    return
  }

  const archiveUrl = 'https://api.chess.com/pub/player/'
    + encodeURIComponent(username)
    + '/games/' + year + '/' + String(month).padStart(2, '0') + '/pgn'

  try {
    const upstream = await fetch(archiveUrl, {
      headers: {
        Accept: 'text/plain, application/x-chess-pgn, */*',
        'User-Agent': 'CGA-Chess-Studio-PGN-Importer/1.0',
      },
      signal: AbortSignal.timeout(12_000),
    })

    if (!upstream.ok) {
      const status = upstream.status === 404 ? 404 : upstream.status === 429 ? 429 : 502
      send(res, status, {
        error: upstream.status === 404
          ? 'No public Chess.com game archive was found for that username and month.'
          : upstream.status === 429
            ? 'Chess.com is rate-limiting archive requests. Please try again later or upload the PGN file.'
            : 'Chess.com could not provide that archive right now.',
      })
      return
    }

    const pgn = await upstream.text()
    if (!pgn.trim() || !/^\s*\[Event\s+"/im.test(pgn)) {
      send(res, 422, { error: 'Chess.com returned an empty or unrecognised PGN archive.' })
      return
    }
    if (pgn.length > MAX_PGN_CHARS) {
      send(res, 413, { error: 'This monthly archive is too large to import directly. Download the PGN from Chess.com and upload the file instead.' })
      return
    }

    send(res, 200, { pgn, username, year, month })
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    console.error('[CGA] Chess.com archive import failed:', message)
    send(res, 502, {
      error: message.toLowerCase().includes('timeout')
        ? 'Chess.com archive request timed out. Download the PGN from Chess.com and upload it instead.'
        : 'Could not reach the Chess.com archive service. You can still upload or paste a PGN.',
    })
  }
}
