type RequestLike = {
  method?: string
  headers: Record<string, string | string[] | undefined>
  body?: unknown
}
type ResponseLike = {
  status(code: number): ResponseLike
  json(payload: unknown): void
}
import { getNexusUser, getStoredApiKey } from '../src/lib/server/nexus-db.js'

type ProviderId = 'gemini' | 'openai' | 'orcarouter' | 'openrouter' | 'groq'

const PROVIDERS: Record<ProviderId, { models: string; chat: string }> = {
  gemini: {
    models: 'https://generativelanguage.googleapis.com/v1beta/openai/models',
    chat: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
  },
  openai: {
    models: 'https://api.openai.com/v1/models',
    chat: 'https://api.openai.com/v1/chat/completions',
  },
  orcarouter: {
    models: 'https://api.orcarouter.ai/v1/models',
    chat: 'https://api.orcarouter.ai/v1/chat/completions',
  },
  openrouter: {
    models: 'https://openrouter.ai/api/v1/models',
    chat: 'https://openrouter.ai/api/v1/chat/completions',
  },
  groq: {
    models: 'https://api.groq.com/openai/v1/models',
    chat: 'https://api.groq.com/openai/v1/chat/completions',
  },
}

function reply(res: ResponseLike, code: number, body: Record<string, unknown>) {
  res.status(code).json(body)
}
function header(req: RequestLike, name: string) {
  const value = req.headers[name.toLowerCase()]
  return Array.isArray(value) ? value[0] : value
}
function sameOrigin(req: RequestLike, res: ResponseLike) {
  const origin = header(req, 'origin')
  const host = (header(req, 'x-forwarded-host') || header(req, 'host') || '').split(',')[0].trim()
  if (!origin || !host) return true
  try {
    if (new URL(origin).host !== host) {
      reply(res, 403, { error: 'Cross-origin requests are not accepted.' })
      return false
    }
  } catch {
    reply(res, 403, { error: 'Invalid request origin.' })
    return false
  }
  return true
}
function parseBody(req: RequestLike, maxBytes: number): Record<string, unknown> | null {
  try {
    const parsed = typeof req.body === 'string' ? JSON.parse(req.body) : req.body
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    if (new TextEncoder().encode(JSON.stringify(parsed)).byteLength > maxBytes) return null
    return parsed as Record<string, unknown>
  } catch {
    return null
  }
}
function providerId(value: unknown): ProviderId | null {
  return ['gemini', 'openai', 'orcarouter', 'openrouter', 'groq'].includes(String(value))
    ? value as ProviderId
    : null
}

export default async function handler(req: RequestLike, res: ResponseLike) {
  if (req.method !== 'POST') {
    reply(res, 405, { error: 'Use POST to validate an AI provider.' })
    return
  }
  if (!sameOrigin(req, res)) return
  const body = parseBody(req, 12000)
  if (!body) {
    reply(res, 400, { error: 'Invalid or oversized request.' })
    return
  }
  const provider = providerId(body.provider)
  let apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : ''
  if (!provider) {
    reply(res, 400, { error: 'Choose a supported AI provider.' })
    return
  }
  if (!apiKey) {
    try {
      const user = await getNexusUser(req)
      if (user) apiKey = await getStoredApiKey(user.id, provider) || ''
    } catch (error) {
      const message = error instanceof Error ? error.message : 'NEXUS database connection failed.'
      reply(res, 503, { valid: false, error: message.slice(0, 220) })
      return
    }
  }
  if (apiKey.length < 12 || apiKey.length > 512 || /[\r\n]/.test(apiKey)) {
    reply(res, 401, { valid: false, error: 'Enter an API key or sign in to NEXUS AI to use a saved provider key.' })
    return
  }

  try {
    const response = await fetch(PROVIDERS[provider].models, {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + apiKey, Accept: 'application/json' },
      signal: AbortSignal.timeout(9000),
    })
    const payload = await response.json().catch(() => ({})) as {
      data?: Array<{ id?: string; name?: string }>
      models?: Array<{ id?: string; name?: string }>
      error?: { message?: string }
      message?: string
    }
    if (!response.ok) {
      const message = String(payload.error?.message || payload.message || 'Provider rejected the key.')
      reply(res, 401, { valid: false, error: message.slice(0, 240) })
      return
    }
    const models = (payload.data || payload.models || [])
      .map((item) => String(item.id || item.name || '').replace(/^models\//, '').trim())
      .filter((id) => !!id && id.length <= 160)
      .filter((id) => !/(embedding|whisper|tts|speech|image-generation|moderation)/i.test(id))
      .slice(0, 250)
    if (!models.length) {
      reply(res, 502, { valid: false, error: 'The key was accepted, but no text chat models were returned.' })
      return
    }
    reply(res, 200, { valid: true, provider, models })
  } catch (error) {
    const message = error instanceof Error && error.name === 'TimeoutError'
      ? 'Provider validation timed out. Try again.'
      : 'Could not reach the provider. Check your connection and try again.'
    reply(res, 502, { valid: false, error: message })
  }
}
