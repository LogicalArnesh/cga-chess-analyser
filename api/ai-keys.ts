import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  addCgaProviderKey,
  deleteCgaProviderKey,
  listCgaProviderKeys,
  updateCgaProviderKey,
} from '../src/lib/server/cga-key-vault.js'
import { isAdminAuthenticated, isAdminRequestSameOrigin } from '../src/lib/server/admin-auth.js'

type RequestLike = IncomingMessage & { body?: unknown }
type ResponseLike = ServerResponse & { status(code: number): ResponseLike; json(payload: unknown): void }
const PROVIDERS = new Set(['gemini', 'openai', 'orcarouter', 'openrouter', 'groq'])
function send(res: ResponseLike, status: number, payload: Record<string, unknown>) {
  res.status(status).json(payload)
}
function parseBody(req: RequestLike) {
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body
    if (!body || typeof body !== 'object' || Array.isArray(body) || Buffer.byteLength(JSON.stringify(body), 'utf8') > 8192) return null
    return body as Record<string, unknown>
  } catch { return null }
}
function providerName(value: unknown) {
  const name = typeof value === 'string' ? value : ''
  return PROVIDERS.has(name) ? name : ''
}

export default async function handler(req: RequestLike, res: ResponseLike) {
  try {
    if (!isAdminRequestSameOrigin(req)) {
      send(res, 403, { error: 'Cross-origin requests are not accepted.' })
      return
    }
    if (!isAdminAuthenticated(req)) {
      send(res, 401, { error: 'Unlock the CGA admin key vault to manage saved provider keys.' })
      return
    }
    if (req.method === 'GET') {
      const keys = await listCgaProviderKeys()
      send(res, 200, { keys, count: keys.length })
      return
    }
    if (req.method === 'POST') {
      const body = parseBody(req)
      const provider = providerName(body?.provider)
      const apiKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : ''
      const label = typeof body?.label === 'string' ? body.label.trim().slice(0, 80) : ''
      const model = typeof body?.model === 'string' ? body.model.trim().slice(0, 160) : ''
      const priority = body?.priority === undefined ? undefined : Number(body.priority)
      if (!provider || apiKey.length < 12 || apiKey.length > 512 || /[\r\n]/.test(apiKey)) {
        send(res, 400, { error: 'Choose a supported provider and enter a valid API key.' })
        return
      }
      const id = await addCgaProviderKey({ provider, apiKey, label, model, priority })
      send(res, 201, { saved: true, id, provider })
      return
    }
    if (req.method === 'PATCH') {
      const body = parseBody(req)
      const id = typeof body?.id === 'string' ? body.id.trim() : ''
      if (!id || id.length > 80) {
        send(res, 400, { error: 'Choose a saved key to update.' })
        return
      }
      await updateCgaProviderKey({
        id,
        ...(typeof body?.label === 'string' ? { label: body.label } : {}),
        ...(typeof body?.model === 'string' ? { model: body.model } : {}),
        ...(body?.priority !== undefined ? { priority: Number(body.priority) } : {}),
        ...(typeof body?.enabled === 'boolean' ? { enabled: body.enabled } : {}),
      })
      send(res, 200, { updated: true, id })
      return
    }
    if (req.method === 'DELETE') {
      let id = ''
      try { id = new URL(req.url || '/', 'https://cga.invalid').searchParams.get('id') || '' } catch { /* invalid URL */ }
      if (!id || id.length > 80) {
        send(res, 400, { error: 'A valid saved-key id is required.' })
        return
      }
      await deleteCgaProviderKey(id)
      send(res, 200, { deleted: true, id })
      return
    }
    send(res, 405, { error: 'Use GET, POST, PATCH or DELETE.' })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The NEXUS key vault is unavailable.'
    console.error('[CGA] NEXUS shared-key vault error:', message)
    send(res, 503, { error: message.slice(0, 260) })
  }
}
