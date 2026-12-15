import { createClient, type Client } from '@libsql/client'
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

export type NexusUser = { id: string; email: string; fullName: string | null; role: string; emailVerified: boolean }
export type StoredProviderConfig = { id: 'gemini' | 'openai' | 'orcarouter' | 'openrouter' | 'groq'; apiKey: string; model: string; priority: number }
type RequestLike = { headers: Record<string, string | string[] | undefined> }
const PROVIDERS = new Set(['gemini', 'openai', 'orcarouter', 'openrouter', 'groq'])
let client: Client | null = null
let schemaPromise: Promise<void> | null = null

export function getNexusDb(): Client {
  if (client) return client
  const url = process.env.TURSO_DATABASE_URL
  const authToken = process.env.TURSO_AUTH_TOKEN
  if (!url) throw new Error('TURSO_DATABASE_URL is missing from the CGA Vercel environment.')
  if (!authToken) throw new Error('TURSO_AUTH_TOKEN is missing from the CGA Vercel environment. Copy the server-only token from the NEXUS AI Vercel project into CGA.')
  client = createClient({ url, authToken })
  return client
}
export async function checkNexusDatabase() {
  await getNexusDb().execute('SELECT 1 AS ok')
  return true
}
export async function ensureCgaProviderTables() {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      const db = getNexusDb()
      await db.execute('CREATE TABLE IF NOT EXISTS user_api_keys (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, provider TEXT NOT NULL, label TEXT, key_cipher TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime(\'now\')), last_used_at TEXT, UNIQUE(user_id, provider))')
      await db.execute('CREATE TABLE IF NOT EXISTS cga_user_provider_settings (user_id TEXT NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL DEFAULT \'\', priority INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT (datetime(\'now\')), PRIMARY KEY(user_id, provider))')
      await db.execute('CREATE INDEX IF NOT EXISTS idx_cga_provider_settings_order ON cga_user_provider_settings(user_id, priority)')
    })().catch((error) => { schemaPromise = null; throw error })
  }
  await schemaPromise
}
export function hashToken(token: string) { return createHash('sha256').update(token).digest('hex') }
function keyMaterial() {
  const secret = process.env.SECRETS_ENCRYPTION_KEY
  if (!secret) throw new Error('SECRETS_ENCRYPTION_KEY is missing from the CGA Vercel environment.')
  return createHash('sha256').update(secret).digest()
}
/** NEXUS-compatible AES-256-GCM format: ivHex:tagHex:cipherHex. */
export function encryptSecret(plain: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', keyMaterial(), iv)
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  return iv.toString('hex') + ':' + cipher.getAuthTag().toString('hex') + ':' + encrypted.toString('hex')
}
export function decryptSecret(stored: string) {
  const [ivHex, tagHex, dataHex] = stored.split(':')
  if (!ivHex || !tagHex || !dataHex) throw new Error('Invalid encrypted provider key.')
  const decipher = createDecipheriv('aes-256-gcm', keyMaterial(), Buffer.from(ivHex, 'hex'))
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'))
  return Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]).toString('utf8')
}
export function verifyNexusPassword(password: string, stored: string) {
  try {
    const [algorithm, salt, expectedHex] = stored.split(':')
    if (algorithm !== 'scrypt' || !salt || !expectedHex) return false
    const actual = scryptSync(password, salt, 64)
    const expected = Buffer.from(expectedHex, 'hex')
    return actual.length === expected.length && timingSafeEqual(actual, expected)
  } catch { return false }
}
export function getCookie(req: RequestLike, name: string) {
  const raw = req.headers.cookie
  const cookieHeader = Array.isArray(raw) ? raw.join('; ') : raw || ''
  for (const part of cookieHeader.split(';')) {
    const index = part.indexOf('=')
    if (index < 0 || part.slice(0, index).trim() !== name) continue
    const value = part.slice(index + 1).trim()
    try { return decodeURIComponent(value) } catch { return value }
  }
  return ''
}
export function getRequestHeader(req: RequestLike, name: string) {
  const value = req.headers[name.toLowerCase()]
  return Array.isArray(value) ? value[0] : value
}
export function isSameOrigin(req: RequestLike) {
  const origin = getRequestHeader(req, 'origin')
  const host = (getRequestHeader(req, 'x-forwarded-host') || getRequestHeader(req, 'host') || '').split(',')[0].trim()
  if (!origin || !host) return true
  try { return new URL(origin).host === host } catch { return false }
}
export async function getNexusUser(req: RequestLike): Promise<NexusUser | null> {
  const token = getCookie(req, 'nexus_session')
  if (!token) return null
  const result = await getNexusDb().execute({
    sql: 'SELECT u.id, u.email, u.full_name, u.role, u.email_verified FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND julianday(s.expires_at) > julianday(\'now\') LIMIT 1',
    args: [hashToken(token)],
  })
  const row = result.rows[0]
  if (!row) return null
  return {
    id: String(row.id),
    email: String(row.email),
    fullName: row.full_name == null ? null : String(row.full_name),
    role: String(row.role || 'member'),
    emailVerified: Boolean(Number(row.email_verified)),
  }
}
export async function createNexusSession(userId: string) {
  const token = randomBytes(32).toString('base64url')
  const id = 'ses_' + randomBytes(12).toString('hex')
  const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString()
  await getNexusDb().execute({
    sql: 'INSERT INTO sessions (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)',
    args: [id, userId, hashToken(token), expiresAt],
  })
  return token
}
function validProvider(value: string): value is StoredProviderConfig['id'] { return PROVIDERS.has(value) }
export async function getStoredApiKey(userId: string, provider: string): Promise<string | null> {
  if (!validProvider(provider)) return null
  await ensureCgaProviderTables()
  const result = await getNexusDb().execute({
    sql: 'SELECT key_cipher FROM user_api_keys WHERE user_id = ? AND provider = ? LIMIT 1',
    args: [userId, provider],
  })
  const cipher = result.rows[0]?.key_cipher
  if (!cipher) return null
  try {
    const key = decryptSecret(String(cipher))
    await getNexusDb().execute({
      sql: 'UPDATE user_api_keys SET last_used_at = datetime(\'now\') WHERE user_id = ? AND provider = ?',
      args: [userId, provider],
    })
    return key
  } catch (error) {
    console.error('[CGA] Could not decrypt a stored NEXUS provider key:', error instanceof Error ? error.message : 'decryption failed')
    return null
  }
}
export async function listStoredKeyMetadata(userId: string) {
  await ensureCgaProviderTables()
  const result = await getNexusDb().execute({
    sql: 'SELECT k.provider, k.label, k.created_at, k.last_used_at, COALESCE(s.model, \'\') AS model, COALESCE(s.priority, 999) AS priority FROM user_api_keys k LEFT JOIN cga_user_provider_settings s ON s.user_id = k.user_id AND s.provider = k.provider WHERE k.user_id = ? ORDER BY COALESCE(s.priority, 999), k.created_at',
    args: [userId],
  })
  return result.rows.map((row) => ({
    provider: String(row.provider),
    label: String(row.label || row.provider),
    model: String(row.model || ''),
    priority: Number(row.priority || 0),
    createdAt: row.created_at == null ? null : String(row.created_at),
    lastUsedAt: row.last_used_at == null ? null : String(row.last_used_at),
    configured: true,
  }))
}
export async function loadStoredProviderConfigs(userId: string): Promise<StoredProviderConfig[]> {
  const metadata = await listStoredKeyMetadata(userId)
  const providers: StoredProviderConfig[] = []
  for (const item of metadata) {
    if (!validProvider(item.provider)) continue
    const apiKey = await getStoredApiKey(userId, item.provider)
    if (apiKey) providers.push({ id: item.provider, apiKey, model: item.model, priority: item.priority })
  }
  return providers.sort((a, b) => a.priority - b.priority)
}
export async function saveStoredApiKey(input: { userId: string; provider: string; apiKey: string; model?: string; priority?: number }) {
  if (!validProvider(input.provider)) throw new Error('Unsupported AI provider.')
  const key = input.apiKey.trim()
  if (key.length < 12 || key.length > 512 || /[\\r\\n]/.test(key)) throw new Error('Invalid API key format.')
  await ensureCgaProviderTables()
  const id = 'key_' + randomBytes(12).toString('hex')
  await getNexusDb().execute({
    sql: 'INSERT INTO user_api_keys (id, user_id, provider, label, key_cipher) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id, provider) DO UPDATE SET key_cipher = excluded.key_cipher, label = excluded.label',
    args: [id, input.userId, input.provider, input.provider, encryptSecret(key)],
  })
  await updateProviderSetting(input.userId, input.provider, input.model || '', input.priority ?? 999)
}
export async function updateProviderSetting(userId: string, provider: string, model: string, priority: number) {
  if (!validProvider(provider)) throw new Error('Unsupported AI provider.')
  await ensureCgaProviderTables()
  await getNexusDb().execute({
    sql: 'INSERT INTO cga_user_provider_settings (user_id, provider, model, priority, updated_at) VALUES (?, ?, ?, ?, datetime(\'now\')) ON CONFLICT(user_id, provider) DO UPDATE SET model = excluded.model, priority = excluded.priority, updated_at = datetime(\'now\')',
    args: [userId, provider, model.slice(0, 160), Math.max(0, Math.min(20, Math.floor(priority)))],
  })
}
export async function deleteStoredApiKey(userId: string, provider: string) {
  if (!validProvider(provider)) throw new Error('Unsupported AI provider.')
  await ensureCgaProviderTables()
  const db = getNexusDb()
  await db.execute({ sql: 'DELETE FROM user_api_keys WHERE user_id = ? AND provider = ?', args: [userId, provider] })
  await db.execute({ sql: 'DELETE FROM cga_user_provider_settings WHERE user_id = ? AND provider = ?', args: [userId, provider] })
}
