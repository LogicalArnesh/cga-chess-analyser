import { randomBytes } from 'node:crypto'
import { decryptSecret, encryptSecret, getNexusDb } from './nexus-db.js'

export type CgaProviderId = 'gemini' | 'openai' | 'orcarouter' | 'openrouter' | 'groq'
export type CgaProviderKey = {
  id: string
  provider: CgaProviderId
  label: string
  model: string
  priority: number
  enabled: boolean
  createdAt: string | null
  lastUsedAt: string | null
}
export type CgaProviderConfig = {
  keyId: string
  id: CgaProviderId
  apiKey: string
  model: string
  priority: number
  label: string
}
const PROVIDERS = new Set<CgaProviderId>(['gemini', 'openai', 'orcarouter', 'openrouter', 'groq'])
let schemaPromise: Promise<void> | null = null

function validProvider(value: unknown): value is CgaProviderId {
  return typeof value === 'string' && PROVIDERS.has(value as CgaProviderId)
}

export async function ensureCgaKeyVault() {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      const db = getNexusDb()
      await db.execute("CREATE TABLE IF NOT EXISTS cga_provider_keys (id TEXT PRIMARY KEY, provider TEXT NOT NULL, label TEXT NOT NULL, key_cipher TEXT NOT NULL, model TEXT NOT NULL DEFAULT '', priority INTEGER NOT NULL DEFAULT 999, enabled INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')), last_used_at TEXT)")
      await db.execute('CREATE INDEX IF NOT EXISTS idx_cga_provider_keys_order ON cga_provider_keys(enabled, priority, created_at)')
      await db.execute('CREATE INDEX IF NOT EXISTS idx_cga_provider_keys_provider ON cga_provider_keys(provider, enabled, priority)')
    })().catch((error) => {
      schemaPromise = null
      throw error
    })
  }
  await schemaPromise
}

function metadata(row: Record<string, unknown>): CgaProviderKey {
  return {
    id: String(row.id),
    provider: String(row.provider) as CgaProviderId,
    label: String(row.label || row.provider),
    model: String(row.model || ''),
    priority: Number(row.priority ?? 999),
    enabled: Number(row.enabled ?? 1) === 1,
    createdAt: row.created_at == null ? null : String(row.created_at),
    lastUsedAt: row.last_used_at == null ? null : String(row.last_used_at),
  }
}

export async function listCgaProviderKeys(): Promise<CgaProviderKey[]> {
  await ensureCgaKeyVault()
  const result = await getNexusDb().execute(
    'SELECT id, provider, label, model, priority, enabled, created_at, last_used_at FROM cga_provider_keys ORDER BY priority ASC, created_at ASC, id ASC',
  )
  return result.rows.map((row) => metadata(row as Record<string, unknown>))
}

export async function addCgaProviderKey(input: {
  provider: string
  apiKey: string
  label?: string
  model?: string
  priority?: number
}) {
  if (!validProvider(input.provider)) throw new Error('Unsupported AI provider.')
  const apiKey = input.apiKey.trim()
  if (apiKey.length < 12 || apiKey.length > 512 || /[\r\n]/.test(apiKey)) {
    throw new Error('Enter a valid provider API key.')
  }
  await ensureCgaKeyVault()
  const db = getNexusDb()
  const result = await db.execute('SELECT COALESCE(MAX(priority), -1) + 1 AS next_priority FROM cga_provider_keys')
  const nextPriority = Number(result.rows[0]?.next_priority ?? 0)
  const priority = Number.isFinite(input.priority)
    ? Math.max(0, Math.min(100000000, Math.floor(Number(input.priority))))
    : nextPriority
  const id = 'cga_key_' + randomBytes(12).toString('hex')
  const label = (input.label || (input.provider.toUpperCase() + ' key')).trim().slice(0, 80)
  const model = (input.model || '').trim().slice(0, 160)
  await db.execute({
    sql: 'INSERT INTO cga_provider_keys (id, provider, label, key_cipher, model, priority, enabled) VALUES (?, ?, ?, ?, ?, ?, 1)',
    args: [id, input.provider, label, encryptSecret(apiKey), model, priority],
  })
  return id
}

export async function updateCgaProviderKey(input: {
  id: string
  label?: string
  model?: string
  priority?: number
  enabled?: boolean
}) {
  await ensureCgaKeyVault()
  const fields: string[] = []
  const args: Array<string | number> = []
  if (input.label !== undefined) {
    fields.push('label = ?')
    args.push(input.label.trim().slice(0, 80))
  }
  if (input.model !== undefined) {
    fields.push('model = ?')
    args.push(input.model.trim().slice(0, 160))
  }
  if (input.priority !== undefined && Number.isFinite(input.priority)) {
    fields.push('priority = ?')
    args.push(Math.max(0, Math.min(100000000, Math.floor(input.priority))))
  }
  if (input.enabled !== undefined) {
    fields.push('enabled = ?')
    args.push(input.enabled ? 1 : 0)
  }
  if (!fields.length) throw new Error('No provider-key settings were supplied.')
  args.push(input.id)
  const result = await getNexusDb().execute({
    sql: 'UPDATE cga_provider_keys SET ' + fields.join(', ') + ' WHERE id = ?',
    args,
  })
  if (Number(result.rowsAffected || 0) === 0) throw new Error('The saved provider key was not found.')
}

export async function deleteCgaProviderKey(id: string) {
  await ensureCgaKeyVault()
  const result = await getNexusDb().execute({
    sql: 'DELETE FROM cga_provider_keys WHERE id = ?',
    args: [id],
  })
  if (Number(result.rowsAffected || 0) === 0) throw new Error('The saved provider key was not found.')
}

export async function loadCgaProviderConfigs(): Promise<CgaProviderConfig[]> {
  await ensureCgaKeyVault()
  const result = await getNexusDb().execute(
    'SELECT id, provider, label, key_cipher, model, priority FROM cga_provider_keys WHERE enabled = 1 ORDER BY priority ASC, created_at ASC, id ASC',
  )
  const configs: CgaProviderConfig[] = []
  for (const row of result.rows) {
    const provider = String(row.provider)
    if (!validProvider(provider)) continue
    try {
      const apiKey = decryptSecret(String(row.key_cipher || ''))
      if (apiKey.length >= 12) {
        configs.push({
          keyId: String(row.id),
          id: provider,
          apiKey,
          model: String(row.model || ''),
          priority: Number(row.priority ?? 999),
          label: String(row.label || provider),
        })
      }
    } catch (error) {
      console.error('[CGA] Could not decrypt one saved provider key:', error instanceof Error ? error.message : 'decryption failed')
    }
  }
  return configs
}

export async function markCgaProviderKeyUsed(id: string) {
  await ensureCgaKeyVault()
  await getNexusDb().execute({
    sql: "UPDATE cga_provider_keys SET last_used_at = datetime('now') WHERE id = ?",
    args: [id],
  })
}
