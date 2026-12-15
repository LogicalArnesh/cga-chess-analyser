type RequestLike = {
  method?: string
  headers: Record<string, string | string[] | undefined>
  body?: unknown
}
type ResponseLike = {
  status(code: number): ResponseLike
  json(payload: unknown): void
}
function reply(res: ResponseLike, status: number, body: Record<string, unknown>) {
  res.status(status).json(body)
}
function header(req: RequestLike, name: string) {
  const value = req.headers[name.toLowerCase()]
  return Array.isArray(value) ? value[0] : value
}
function safe(value: unknown, limit: number) {
  return typeof value === 'string'
    ? value.replace(/[\u0000-\u001F\u007F]/g, ' ').slice(0, limit).trim()
    : ''
}
function esc(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}
function parse(req: RequestLike, max: number) {
  try {
    const value = typeof req.body === 'string' ? JSON.parse(req.body) : req.body
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    if (new TextEncoder().encode(JSON.stringify(value)).byteLength > max) return null
    return value as Record<string, unknown>
  } catch {
    return null
  }
}

export default async function handler(req: RequestLike, res: ResponseLike) {
  if (req.method !== 'POST') {
    reply(res, 405, { error: 'Use POST to validate the email service or send a report.' })
    return
  }
  const origin = header(req, 'origin')
  const host = (header(req, 'x-forwarded-host') || header(req, 'host') || '').split(',')[0].trim()
  if (origin && host) {
    try {
      if (new URL(origin).host !== host) {
        reply(res, 403, { error: 'Cross-origin requests are not accepted.' })
        return
      }
    } catch {
      reply(res, 403, { error: 'Invalid request origin.' })
      return
    }
  }
  const body = parse(req, 4_000_000)
  if (!body) {
    reply(res, 413, { error: 'Invalid or oversized email request. The PDF must be under 2.8 MB.' })
    return
  }
  const action = body.action === 'validate' ? 'validate' : 'send'
  const apiKey = safe(body.apiKey, 512)
  if (!apiKey.startsWith('re_') || apiKey.length < 20) {
    reply(res, 400, { error: 'Enter a valid-looking Resend API key.' })
    return
  }

  if (action === 'validate') {
    try {
      const response = await fetch('https://api.resend.com/domains', {
        headers: { Authorization: 'Bearer ' + apiKey },
        signal: AbortSignal.timeout(9000),
      })
      const payload = await response.json().catch(() => ({})) as {
        data?: Array<{ id?: string; name?: string; status?: string }>
        message?: string
      }
      if (!response.ok) {
        reply(res, 401, { valid: false, error: safe(payload.message || 'Resend rejected this API key.', 220) })
        return
      }
      reply(res, 200, {
        valid: true,
        domains: (payload.data || []).map((domain) => ({
          id: domain.id || '',
          name: domain.name || '',
          status: domain.status || 'unknown',
        })),
      })
      return
    } catch {
      reply(res, 502, { valid: false, error: 'Could not reach Resend to validate the key.' })
      return
    }
  }

  const to = safe(body.to, 254)
  const fromEmail = safe(body.fromEmail, 254)
  const white = safe(body.white, 80) || 'White'
  const black = safe(body.black, 80) || 'Black'
  const result = safe(body.result, 12) || '*'
  const date = safe(body.date, 24)
  const pdfBase64 = typeof body.pdfBase64 === 'string' ? body.pdfBase64 : ''
  const summary = body.summary && typeof body.summary === 'object'
    ? body.summary as Record<string, unknown>
    : {}
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fromEmail)) {
    reply(res, 400, { error: 'Enter valid recipient and sender email addresses.' })
    return
  }
  if (!pdfBase64 || pdfBase64.length > 3_750_000 || !/^[A-Za-z0-9+/=]+$/.test(pdfBase64)) {
    reply(res, 400, { error: 'The PDF attachment is missing or too large.' })
    return
  }
  const accuracyWhite = Math.max(0, Math.min(100, Number(summary.accuracyWhite) || 0))
  const accuracyBlack = Math.max(0, Math.min(100, Number(summary.accuracyBlack) || 0))
  const blunders = Math.max(0, Math.min(1000, Number(summary.blunders) || 0))
  const mistakes = Math.max(0, Math.min(1000, Number(summary.mistakes) || 0))
  const subject = 'CGA Chess Studio — ' + white + ' vs ' + black
  const html = [
    '<div style="margin:0;background:#edf7fc;padding:32px 12px;font-family:Arial,sans-serif;color:#132b43">',
    '<div style="max-width:620px;margin:0 auto;background:#fff;border:1px solid #d2e7f3;border-radius:18px;overflow:hidden">',
    '<div style="padding:28px 30px;background:linear-gradient(120deg,#073764,#147db6);color:#fff">',
    '<div style="font-size:11px;letter-spacing:2px;color:#bcecff;font-weight:bold">CGA CHESS STUDIO</div>',
    '<h1 style="font-size:24px;margin:12px 0 5px">Game analysis report</h1>',
    '<div style="font-size:13px;color:#d8f2ff">' + esc(white) + ' vs ' + esc(black) + '</div>',
    '</div><div style="padding:28px 30px">',
    '<p style="font-size:13px;color:#526a80">Result: <b>' + esc(result) + '</b> &nbsp;·&nbsp; ' + esc(date) + '</p>',
    '<table style="width:100%;border-collapse:collapse;margin:20px 0"><tr>',
    '<td style="padding:17px;background:#eef8fd;border-radius:10px"><div style="font-size:10px;color:#54718b">WHITE ACCURACY</div><b style="font-size:26px;color:#0873aa">' + accuracyWhite + '%</b></td>',
    '<td style="width:12px"></td><td style="padding:17px;background:#eef8fd;border-radius:10px"><div style="font-size:10px;color:#54718b">BLACK ACCURACY</div><b style="font-size:26px;color:#0873aa">' + accuracyBlack + '%</b></td>',
    '</tr></table>',
    '<p style="font-size:13px;color:#38546b">Critical moments: <b>' + blunders + ' blunders</b> and <b>' + mistakes + ' mistakes</b>.</p>',
    '<p style="font-size:13px;color:#38546b">The full move-by-move analysis, engine evaluations, classifications and fair-play context are included in the attached PDF.</p>',
    '<p style="padding:15px;background:#f2f8fc;border-left:3px solid #6ccdf3;font-size:12px;line-height:1.55;color:#526a80">Fair-play note: engine alignment is only a review signal. A single PGN cannot establish cheating or determine intent.</p>',
    '<hr style="border:0;border-top:1px solid #e0edf4;margin:25px 0">',
    '<p style="font-size:11px;color:#657d90">CGA Chess Studio / CGA Analyser by Arnesh<br>Copyright 2026 Arnesh. All rights reserved.</p>',
    '</div></div></div>',
  ].join('')
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: 'CGA Chess Studio <' + fromEmail + '>',
        to: [to],
        subject,
        html,
        attachments: [{
          filename: 'CGA_' + white.replace(/[^a-z0-9]+/gi, '_') + '_vs_' + black.replace(/[^a-z0-9]+/gi, '_') + '.pdf',
          content: pdfBase64,
          content_type: 'application/pdf',
        }],
      }),
      signal: AbortSignal.timeout(20000),
    })
    const payload = await response.json().catch(() => ({})) as { id?: string; message?: string; error?: string }
    if (!response.ok) {
      reply(res, 502, { error: safe(payload.message || payload.error || 'Resend could not send this email. Confirm the sender domain is verified.', 300) })
      return
    }
    reply(res, 200, { sent: true, id: payload.id || '' })
  } catch {
    reply(res, 502, { error: 'Email delivery timed out or the Resend service could not be reached.' })
  }
}
