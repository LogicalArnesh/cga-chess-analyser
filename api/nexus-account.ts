import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  createNexusSession,
  getCookie,
  getNexusDb,
  getNexusUser,
  hashToken,
  isSameOrigin,
  verifyNexusPassword,
} from '../src/lib/server/nexus-db.js'

type RequestLike = IncomingMessage & { body?: unknown }
type ResponseLike = ServerResponse & {
  status(code: number): ResponseLike
  json(payload: unknown): void
}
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
function secureCookie(req: RequestLike) {
  const forwarded = req.headers['x-forwarded-proto']
  return process.env.VERCEL === '1' || forwarded === 'https' || (Array.isArray(forwarded) && forwarded.includes('https'))
}
function setSessionCookie(req: RequestLike, res: ResponseLike, token: string) {
  const attributes = ['nexus_session=' + encodeURIComponent(token), 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=1209600']
  if (secureCookie(req)) attributes.push('Secure')
  res.setHeader('Set-Cookie', attributes.join('; '))
}
function clearSessionCookie(req: RequestLike, res: ResponseLike) {
  const attributes = ['nexus_session=', 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0', 'Expires=Thu, 01 Jan 1970 00:00:00 GMT']
  if (secureCookie(req)) attributes.push('Secure')
  res.setHeader('Set-Cookie', attributes.join('; '))
}
const loginBuckets = new Map<string, { count: number; until: number }>()
function allowLogin(ip: string) {
  const now = Date.now()
  const bucket = loginBuckets.get(ip)
  if (!bucket || bucket.until < now) {
    loginBuckets.set(ip, { count: 1, until: now + 15 * 60 * 1000 })
    return true
  }
  if (bucket.count >= 8) return false
  bucket.count += 1
  return true
}
function requestIp(req: RequestLike) {
  const value = req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown'
  return (Array.isArray(value) ? value[0] : String(value)).split(',')[0].slice(0, 80)
}
function publicUser(user: {id:string;email:string;fullName:string|null;role:string;emailVerified:boolean}) {
  return { id: user.id, email: user.email, fullName: user.fullName, role: user.role, emailVerified: user.emailVerified }
}

export default async function handler(req: RequestLike, res: ResponseLike) {
  try {
    if (req.method === 'GET') {
      // Probe the shared NEXUS DB even for signed-out visitors, so Settings can
      // distinguish "not signed in" from "database connection not configured".
      await getNexusDb().execute('SELECT 1 AS ok')
      const user = await getNexusUser(req)
      send(res, 200, { user: user ? publicUser(user) : null, database: 'connected' })
      return
    }
    if (req.method === 'POST') {
      if (!isSameOrigin(req)) { send(res, 403, { error: 'Cross-origin requests are not accepted.' }); return }
      if (!allowLogin(requestIp(req))) { send(res, 429, { error: 'Too many sign-in attempts. Try again in 15 minutes.' }); return }
      const body = parseBody(req)
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
      const password = typeof body?.password === 'string' ? body.password : ''
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password || password.length > 512) {
        send(res, 400, { error: 'Enter your NEXUS account email and password.' })
        return
      }
      const db = getNexusDb()
      const result = await db.execute({
        sql: 'SELECT id, email, full_name, role, email_verified, password_hash FROM users WHERE lower(email) = ? LIMIT 1',
        args: [email],
      })
      const row = result.rows[0]
      const stored = row?.password_hash == null ? '' : String(row.password_hash)
      if (!row || !stored || !verifyNexusPassword(password, stored)) {
        send(res, 401, { error: 'The NEXUS email or password is incorrect.' })
        return
      }
      const role = String(row.role || 'member')
      const verified = Boolean(Number(row.email_verified))
      if (!verified && role !== 'platform_owner') {
        send(res, 403, { error: 'Verify this email in NEXUS AI before connecting it to CGA.' })
        return
      }
      const user = {
        id: String(row.id),
        email: String(row.email),
        fullName: row.full_name == null ? null : String(row.full_name),
        role,
        emailVerified: verified,
      }
      const token = await createNexusSession(user.id)
      setSessionCookie(req, res, token)
      send(res, 200, { user: publicUser(user), database: 'connected' })
      return
    }
    if (req.method === 'DELETE') {
      if (!isSameOrigin(req)) { send(res, 403, { error: 'Cross-origin requests are not accepted.' }); return }
      const token = getCookie(req, 'nexus_session')
      if (token) {
        await getNexusDb().execute({
          sql: 'DELETE FROM sessions WHERE token_hash = ?',
          args: [hashToken(token)],
        })
      }
      clearSessionCookie(req, res)
      send(res, 200, { signedOut: true })
      return
    }
    send(res, 405, { error: 'Use GET, POST or DELETE.' })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'NEXUS account service failed.'
    console.error('[CGA] NEXUS account/database error:', message)
    send(res, 503, { error: message.slice(0, 260), database: 'unavailable' })
  }
}
