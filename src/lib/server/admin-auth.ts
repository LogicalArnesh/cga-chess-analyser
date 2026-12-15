import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { getCookie, isSameOrigin } from './nexus-db.js'

type RequestLike = {
  headers: Record<string, string | string[] | undefined>
  socket?: { remoteAddress?: string }
}
type ResponseLike = {
  setHeader(name: string, value: string): void
}

const COOKIE_NAME = 'cga_admin'
const SESSION_SECONDS = 12 * 60 * 60
const loginBuckets = new Map<string, { count: number; until: number }>()

function secret() {
  return process.env.CGA_ADMIN_PASSWORD || ''
}
function signature(nonce: string, expires: string) {
  return createHmac('sha256', secret()).update(nonce + '.' + expires).digest('base64url')
}
function secureCookie(req: RequestLike) {
  const forwarded = req.headers['x-forwarded-proto']
  return process.env.VERCEL === '1' || forwarded === 'https' || (Array.isArray(forwarded) && forwarded.includes('https'))
}
function setCookie(req: RequestLike, res: ResponseLike, value: string, maxAge: number) {
  const parts = [COOKIE_NAME + '=' + encodeURIComponent(value), 'Path=/', 'HttpOnly', 'SameSite=Strict', 'Max-Age=' + maxAge]
  if (secureCookie(req)) parts.push('Secure')
  res.setHeader('Set-Cookie', parts.join('; '))
}
export function clearAdminCookie(req: RequestLike, res: ResponseLike) {
  const parts = [COOKIE_NAME + '=', 'Path=/', 'HttpOnly', 'SameSite=Strict', 'Max-Age=0', 'Expires=Thu, 01 Jan 1970 00:00:00 GMT']
  if (secureCookie(req)) parts.push('Secure')
  res.setHeader('Set-Cookie', parts.join('; '))
}
export function isAdminConfigured() {
  return secret().length >= 16
}
export function isAdminAuthenticated(req: RequestLike) {
  const configured = secret()
  if (configured.length < 16) return false
  const raw = getCookie(req, COOKIE_NAME)
  const [nonce, expires, suppliedSignature] = raw.split('.')
  if (!nonce || !expires || !suppliedSignature) return false
  const expiresAt = Number(expires)
  if (!Number.isFinite(expiresAt) || expiresAt <= Math.floor(Date.now() / 1000)) return false
  const expected = Buffer.from(signature(nonce, expires), 'base64url')
  const supplied = Buffer.from(suppliedSignature, 'base64url')
  return expected.length === supplied.length && timingSafeEqual(expected, supplied)
}
export function isAdminRequestSameOrigin(req: RequestLike) {
  return isSameOrigin(req)
}
export function createAdminCookie(req: RequestLike, res: ResponseLike) {
  const nonce = randomBytes(32).toString('base64url')
  const expires = String(Math.floor(Date.now() / 1000) + SESSION_SECONDS)
  setCookie(req, res, nonce + '.' + expires + '.' + signature(nonce, expires), SESSION_SECONDS)
}
export function verifyAdminPassword(attempt: string) {
  const configured = secret()
  if (configured.length < 16 || typeof attempt !== 'string') return false
  const expected = createHash('sha256').update(configured).digest()
  const actual = createHash('sha256').update(attempt).digest()
  return timingSafeEqual(expected, actual)
}
function requestIp(req: RequestLike) {
  const forwarded = req.headers['x-forwarded-for']
  const value = Array.isArray(forwarded) ? forwarded[0] : forwarded || req.socket?.remoteAddress || 'unknown'
  return String(value).split(',')[0].trim().slice(0, 80)
}
export function allowAdminLogin(req: RequestLike) {
  const ip = requestIp(req)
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
