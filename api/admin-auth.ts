import type { IncomingMessage, ServerResponse } from 'node:http'
import { checkNexusDatabase } from '../src/lib/server/nexus-db.js'
import {
  allowAdminLogin,
  createAdminCookie,
  isAdminAuthenticated,
  isAdminConfigured,
  isAdminRequestSameOrigin,
  clearAdminCookie,
  verifyAdminPassword,
} from '../src/lib/server/admin-auth.js'

type RequestLike = IncomingMessage & { body?: unknown }
type ResponseLike = ServerResponse & { status(code: number): ResponseLike; json(payload: unknown): void }
function send(res: ResponseLike, status: number, payload: Record<string, unknown>) {
  res.status(status).json(payload)
}
function parseBody(req: RequestLike) {
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null
    if (Buffer.byteLength(JSON.stringify(body), 'utf8') > 4096) return null
    return body as Record<string, unknown>
  } catch { return null }
}

export default async function handler(req: RequestLike, res: ResponseLike) {
  if (req.method === 'GET') {
    try {
      await checkNexusDatabase()
      send(res, 200, {
        database: 'connected',
        authenticated: isAdminAuthenticated(req),
        adminConfigured: isAdminConfigured(),
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'NEXUS database is unavailable.'
      send(res, 503, {
        database: 'unavailable',
        authenticated: false,
        adminConfigured: isAdminConfigured(),
        error: message.slice(0, 240),
      })
    }
    return
  }
  if (!isAdminRequestSameOrigin(req)) {
    send(res, 403, { error: 'Cross-origin requests are not accepted.' })
    return
  }
  if (req.method === 'POST') {
    if (!isAdminConfigured()) {
      send(res, 503, { error: 'Set a CGA_ADMIN_PASSWORD of at least 16 characters in the cgaproduction Vercel project.' })
      return
    }
    if (!allowAdminLogin(req)) {
      send(res, 429, { error: 'Too many admin unlock attempts. Try again in 15 minutes.' })
      return
    }
    const body = parseBody(req)
    const password = typeof body?.password === 'string' ? body.password : ''
    if (!password || password.length > 512 || !verifyAdminPassword(password)) {
      send(res, 401, { error: 'The CGA admin passcode is incorrect.' })
      return
    }
    createAdminCookie(req, res)
    send(res, 200, { authenticated: true })
    return
  }
  if (req.method === 'DELETE') {
    clearAdminCookie(req, res)
    send(res, 200, { authenticated: false })
    return
  }
  send(res, 405, { error: 'Use GET, POST or DELETE.' })
}
