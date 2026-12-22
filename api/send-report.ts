import nodemailer from 'nodemailer'

type RequestLike = { method?: string; headers: Record<string, string | string[] | undefined>; body?: unknown }
type ResponseLike = { status(code: number): ResponseLike; json(payload: unknown): void }
type SmtpConfig = { host: string; port: number; secure: boolean; user: string; password: string; from: string }
type Backend =
  | { provider: 'smtp'; config: SmtpConfig; transporter: ReturnType<typeof nodemailer.createTransport> }
  | { provider: 'resend'; apiKey: string; from: string }

const RATE_LIMIT_WINDOW = 60 * 60 * 1000
const RATE_LIMIT_MAX = 5
const buckets = new Map<string, { count: number; resetAt: number }>()

function reply(res: ResponseLike, status: number, body: Record<string, unknown>) { res.status(status).json(body) }
function header(req: RequestLike, name: string) {
  const value = req.headers[name.toLowerCase()]
  return Array.isArray(value) ? value[0] : value
}
function safe(value: unknown, limit: number) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001F\u007F]/g, ' ').slice(0, limit).trim() : ''
}
function esc(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}
function parse(req: RequestLike, max: number) {
  try {
    const value = typeof req.body === 'string' ? JSON.parse(req.body) : req.body
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    if (new TextEncoder().encode(JSON.stringify(value)).byteLength > max) return null
    return value as Record<string, unknown>
  } catch { return null }
}
function smtpSettings() {
  const host = safe(process.env.NEXORA_SMTP_HOST || process.env.SMTP_HOST, 250)
  const port = Number(process.env.NEXORA_SMTP_PORT || process.env.SMTP_PORT || 587)
  const user = safe(process.env.NEXORA_SMTP_USER || process.env.SMTP_USER, 254)
  const password = String(process.env.NEXORA_SMTP_PASSWORD || process.env.SMTP_APP_PASSWORD || process.env.SMTP_PASSWORD || '').replace(/\s+/g, '')
  const from = safe(process.env.NEXORA_EMAIL_FROM || process.env.EMAIL_FROM || process.env.CGA_EMAIL_FROM, 254)
  const missing: string[] = []
  if (!host) missing.push('NEXORA_SMTP_HOST / SMTP_HOST')
  if (!user) missing.push('NEXORA_SMTP_USER / SMTP_USER')
  if (!password) missing.push('NEXORA_SMTP_PASSWORD / SMTP_APP_PASSWORD')
  if (!from || !from.includes('@')) missing.push('NEXORA_EMAIL_FROM / EMAIL_FROM')
  if (!Number.isInteger(port) || port < 1 || port > 65535) missing.push('NEXORA_SMTP_PORT / SMTP_PORT')
  const secureValue = safe(process.env.NEXORA_SMTP_SECURE || process.env.SMTP_SECURE, 12).toLowerCase()
  const secure = secureValue === 'true' || secureValue === '1' || port === 465
  return {
    missing,
    config: missing.length ? null : { host, port, secure, user, password, from } as SmtpConfig,
  }
}
function makeTransport(config: SmtpConfig) {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: { user: config.user, pass: config.password },
    connectionTimeout: 12000,
    greetingTimeout: 12000,
    socketTimeout: 20000,
    tls: { minVersion: 'TLSv1.2', servername: config.host },
    requireTLS: !config.secure && config.port === 587,
  })
}
function describeSmtpError(error: unknown) {
  const code = error && typeof error === 'object' && 'code' in error ? String((error as {code?:unknown}).code || '') : ''
  const response = error && typeof error === 'object' && 'response' in error ? String((error as {response?:unknown}).response || '') : ''
  const message = error instanceof Error ? error.message : String(error || '')
  if (code === 'EAUTH' || /invalid login|username and password/i.test(message + response)) return 'SMTP authentication failed. Check the sender username and App Password; for Gmail, use a Google App Password.'
  if (['ESOCKET','ECONNECTION','ETIMEDOUT','ENOTFOUND','ECONNREFUSED'].includes(code)) return 'SMTP connection failed. For Gmail use smtp.gmail.com with port 465 (SSL) or 587 (STARTTLS).'
  if (code === 'EENVELOPE' || /sender|from/i.test(message + response)) return 'SMTP rejected the sender. EMAIL_FROM must be an address permitted by the authenticated mailbox.'
  return message.slice(0, 240) || 'SMTP could not complete the request.'
}
function resendBackend(): Extract<Backend,{provider:'resend'}> | null {
  const apiKey = safe(process.env.RESEND_API_KEY, 512)
  const from = safe(process.env.CGA_EMAIL_FROM || process.env.NEXORA_EMAIL_FROM || process.env.EMAIL_FROM, 254)
  return apiKey && from.includes('@') ? {provider:'resend',apiKey,from} : null
}
function getBackend(): {backend?:Backend;missing:string[]} {
  const smtp = smtpSettings()
  if (smtp.config) return {backend:{provider:'smtp',config:smtp.config,transporter:makeTransport(smtp.config)},missing:[]}
  const resend = resendBackend()
  if (resend) return {backend:resend,missing:[]}
  return {missing:smtp.missing}
}
async function verifyResend(backend: Extract<Backend,{provider:'resend'}>) {
  const response = await fetch('https://api.resend.com/domains',{
    headers:{Authorization:'Bearer '+backend.apiKey},
    signal:AbortSignal.timeout(9000),
  })
  const payload = await response.json().catch(()=>({})) as {data?:Array<{name?:string;status?:string}>;message?:string}
  if (!response.ok) throw new Error(safe(payload.message || 'Resend rejected the configured API key.',220))
  return (payload.data || []).filter((domain)=>String(domain.status).toLowerCase()==='verified')
}
function checkLimit(ip:string) {
  const now=Date.now()
  const current=buckets.get(ip)
  if(!current || current.resetAt<now){buckets.set(ip,{count:1,resetAt:now+RATE_LIMIT_WINDOW});return true}
  if(current.count>=RATE_LIMIT_MAX)return false
  current.count+=1
  return true
}
function reportEmail(white:string,black:string,result:string,date:string,summary:Record<string,unknown>) {
  const accuracyWhite=Math.max(0,Math.min(100,Number(summary.accuracyWhite)||0))
  const accuracyBlack=Math.max(0,Math.min(100,Number(summary.accuracyBlack)||0))
  const blunders=Math.max(0,Math.min(1000,Number(summary.blunders)||0))
  const mistakes=Math.max(0,Math.min(1000,Number(summary.mistakes)||0))
  const inaccuracies=Math.max(0,Math.min(1000,Number(summary.inaccuracies)||0))
  const brilliants=Math.max(0,Math.min(1000,Number(summary.brilliants)||0))
  const greatMoves=Math.max(0,Math.min(1000,Number(summary.greatMoves)||0))
  const bestMoves=Math.max(0,Math.min(1000,Number(summary.bestMoves)||0))
  const engineBuild=safe(summary.engineBuild,16)
  const comparison=Array.isArray(summary.engineComparison)?summary.engineComparison.slice(0,2).filter((item)=>item&&typeof item==='object') as Array<Record<string,unknown>>:[]
  const comparisonRows=comparison.map((item)=>{
    const build=item.build==='full'?'Stockfish 19 Full':'Stockfish 19 Lite'
    const cp=Number(item.scoreWhite)
    const score=Number.isFinite(cp)?(Math.abs(cp)>9000?(cp>0?'M':'-M')+Math.max(1,Math.round((10000-Math.abs(cp))/10)):(cp>0?'+':'')+(cp/100).toFixed(2)):'—'
    const depth=Math.max(0,Math.min(99,Number(item.depth)||0))
    const nps=Math.max(0,Math.min(1_000_000_000,Number(item.nps)||0))
    const nodes=Math.max(0,Math.min(1_000_000_000_000,Number(item.nodes)||0))
    return '<tr><td style="padding:8px;border-bottom:1px solid #e0edf4">'+esc(build)+'</td><td style="padding:8px;border-bottom:1px solid #e0edf4"><b>'+esc(score)+'</b></td><td style="padding:8px;border-bottom:1px solid #e0edf4">'+depth+'</td><td style="padding:8px;border-bottom:1px solid #e0edf4">'+(nps?nps.toLocaleString():'—')+'</td><td style="padding:8px;border-bottom:1px solid #e0edf4">'+(nodes?nodes.toLocaleString():'—')+'</td></tr>'
  }).join('')
  const subject='CGA Chess Studio — '+white+' vs '+black
  const html=[
    '<div style="margin:0;background:#eaf6fc;padding:32px 12px;font-family:Arial,sans-serif;color:#132b43">',
    '<div style="max-width:640px;margin:0 auto;background:#fff;border:1px solid #c9e4f1;border-radius:16px;overflow:hidden">',
    '<div style="padding:28px 30px;background:linear-gradient(120deg,#073764,#1686bb);color:#fff">',
    '<div style="font-size:11px;letter-spacing:2px;color:#bcecff;font-weight:bold">CGA CHESS STUDIO · BY ARNESH</div>',
    '<h1 style="font-size:24px;margin:12px 0 5px">Your game analysis is ready</h1>',
    '<div style="font-size:13px;color:#d8f2ff">'+esc(white)+' vs '+esc(black)+'</div></div>',
    '<div style="padding:28px 30px"><p style="font-size:13px;color:#526a80">Result: <b>'+esc(result)+'</b> · '+esc(date)+'</p>',
    '<table style="width:100%;border-collapse:collapse;margin:20px 0"><tr>',
    '<td style="padding:17px;background:#eef8fd;border-radius:10px"><div style="font-size:10px;color:#54718b">WHITE ACCURACY</div><b style="font-size:26px;color:#0873aa">'+accuracyWhite+'%</b></td>',
    '<td style="width:12px"></td><td style="padding:17px;background:#eef8fd;border-radius:10px"><div style="font-size:10px;color:#54718b">BLACK ACCURACY</div><b style="font-size:26px;color:#0873aa">'+accuracyBlack+'%</b></td></tr></table>',
    '<p style="font-size:13px;color:#38546b">Critical moments: <b>'+blunders+' blunders</b>, <b>'+mistakes+' mistakes</b> and <b>'+inaccuracies+' inaccuracies</b>.</p>',
    '<div style="padding:13px 15px;margin:18px 0;background:#f5faff;border:1px solid #e0edf4;border-radius:10px"><b style="font-size:11px;color:#31516a">MOVE QUALITY</b><p style="font-size:12px;color:#38546b;line-height:1.7;margin:8px 0 0">Brilliant: <b>'+brilliants+'</b> · Great: <b>'+greatMoves+'</b> · Best: <b>'+bestMoves+'</b> · Engine build: <b>'+esc(engineBuild||'Stockfish 19')+'</b></p></div>',
    comparisonRows?'<div style="margin:18px 0"><b style="font-size:11px;color:#31516a">STOCKFISH BUILD COMPARISON</b><table style="width:100%;border-collapse:collapse;margin-top:8px;font-size:11px;color:#38546b"><tr style="background:#f2f8fc"><th align="left" style="padding:8px">Build</th><th align="left" style="padding:8px">Eval</th><th align="left" style="padding:8px">Depth</th><th align="left" style="padding:8px">N/s</th><th align="left" style="padding:8px">Nodes</th></tr>'+comparisonRows+'</table><p style="font-size:10px;color:#657d90">Full and Lite are two builds of Stockfish 19, not separate engine families.</p></div>':'',
    '<p style="font-size:13px;color:#38546b">The attached report contains the evaluation graph, engine search charts, complete move-by-move review, critical moments, and any saved engine-build comparison.</p>',
    '<p style="padding:15px;background:#f2f8fc;border-left:3px solid #6ccdf3;font-size:12px;line-height:1.55;color:#526a80">Engine alignment and clock speed are review context only. A single PGN cannot establish cheating or intent.</p>',
    '<hr style="border:0;border-top:1px solid #e0edf4;margin:25px 0"><p style="font-size:11px;color:#657d90">CGA Chess Studio / CGA Analyser by Arnesh<br>Copyright © 2026 Arnesh. All rights reserved.</p>',
    '</div></div></div>',
  ].join('')
  return {subject,html}
}

export default async function handler(req:RequestLike,res:ResponseLike) {
  if(req.method!=='POST'){reply(res,405,{error:'Use POST to check email delivery or send a report.'});return}
  const origin=header(req,'origin')
  const host=(header(req,'x-forwarded-host')||header(req,'host')||'').split(',')[0].trim()
  if(origin&&host){
    try{if(new URL(origin).host!==host){reply(res,403,{error:'Cross-origin requests are not accepted.'});return}}
    catch{reply(res,403,{error:'Invalid request origin.'});return}
  }
  const body=parse(req,4000000)
  if(!body){reply(res,413,{error:'Invalid or oversized request. Keep the PDF under 2.8 MB.'});return}
  const action=body.action==='check'?'check':'send'
  const selected=getBackend()
  if(!selected.backend){
    reply(res,503,{ready:false,error:'Email is not configured on the CGA Vercel project.',missing:selected.missing,hint:'Add the Nexora or NEXUS AI SMTP environment variables to CGA Vercel Production, then redeploy.'})
    return
  }
  const backend=selected.backend
  if(action==='check'){
    try{
      if(backend.provider==='smtp'){
        await backend.transporter.verify()
        reply(res,200,{ready:true,provider:'smtp',from:backend.config.from,host:backend.config.host,port:backend.config.port,secure:backend.config.secure,message:'SMTP connection and authentication verified. No email was sent.'})
        return
      }
      const verified=await verifyResend(backend)
      reply(res,200,{ready:true,provider:'resend',from:backend.from,verifiedDomains:verified.map((domain)=>domain.name||'').filter(Boolean),message:'Resend API key verified. No email was sent.'})
      return
    }catch(error){
      if(backend.provider==='smtp'){
        const fallback=resendBackend()
        if(fallback){
          try{
            const verified=await verifyResend(fallback)
            reply(res,200,{ready:true,provider:'resend',from:fallback.from,verifiedDomains:verified.map((domain)=>domain.name||'').filter(Boolean),message:'SMTP is unavailable, but Resend fallback is ready. No email was sent.',smtpWarning:describeSmtpError(error)})
            return
          }catch(fallbackError){
            reply(res,502,{ready:false,error:'SMTP check failed ('+describeSmtpError(error)+') and Resend fallback failed ('+safe(fallbackError instanceof Error?fallbackError.message:'validation failed',160)+').'})
            return
          }
        }
      }
      reply(res,502,{ready:false,error:backend.provider==='smtp'?describeSmtpError(error):safe(error instanceof Error?error.message:'Resend validation failed.',240)})
      return
    }finally{if(backend.provider==='smtp')backend.transporter.close()}
  }

  const ip=safe((header(req,'x-forwarded-for')||header(req,'x-real-ip')||'unknown').split(',')[0],80)
  if(!checkLimit(ip)){
    if(backend.provider==='smtp')backend.transporter.close()
    reply(res,429,{error:'This network has sent several reports recently. Try again later.'})
    return
  }
  const to=safe(body.to,254)
  const white=safe(body.white,80)||'White'
  const black=safe(body.black,80)||'Black'
  const result=safe(body.result,12)||'*'
  const date=safe(body.date,24)
  const pdfBase64=typeof body.pdfBase64==='string'?body.pdfBase64:''
  const summary=body.summary&&typeof body.summary==='object'?body.summary as Record<string,unknown>:{}
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)){
    if(backend.provider==='smtp')backend.transporter.close()
    reply(res,400,{error:'Enter a valid recipient email address.'});return
  }
  if(!pdfBase64||pdfBase64.length>3750000||!/^[A-Za-z0-9+/=]+$/.test(pdfBase64)){
    if(backend.provider==='smtp')backend.transporter.close()
    reply(res,400,{error:'The PDF attachment is missing or too large.'});return
  }
  const {subject,html}=reportEmail(white,black,result,date,summary)
  const filename='CGA_'+white.replace(/[^a-z0-9]+/gi,'_')+'_vs_'+black.replace(/[^a-z0-9]+/gi,'_')+'.pdf'
  const pdf=Buffer.from(pdfBase64,'base64')
  if(backend.provider==='smtp'){
    try{
      const info=await backend.transporter.sendMail({
        from:backend.config.from,to,subject,html,
        text:'CGA Chess Studio report for '+white+' vs '+black+'. The complete PDF report is attached. Copyright © 2026 Arnesh.',
        headers:{'Auto-Submitted':'auto-generated','X-Auto-Response-Suppress':'All'},
        attachments:[{filename,content:pdf,contentType:'application/pdf'}],
      })
      reply(res,200,{sent:true,provider:'smtp',id:info.messageId||'',from:backend.config.from})
      return
    }catch(error){
      const fallback=resendBackend()
      if(!fallback){reply(res,502,{error:describeSmtpError(error)});return}
      try{
        const response=await fetch('https://api.resend.com/emails',{
          method:'POST',headers:{Authorization:'Bearer '+fallback.apiKey,'Content-Type':'application/json'},
          body:JSON.stringify({from:fallback.from,to:[to],subject,html,attachments:[{filename,content:pdfBase64,content_type:'application/pdf'}]}),
          signal:AbortSignal.timeout(20000),
        })
        const payload=await response.json().catch(()=>({})) as {id?:string;message?:string}
        if(!response.ok){reply(res,502,{error:'SMTP failed ('+describeSmtpError(error)+') and Resend failed ('+safe(payload.message||response.statusText,160)+').'});return}
        reply(res,200,{sent:true,provider:'resend-fallback',id:payload.id||''});return
      }catch{
        reply(res,502,{error:'SMTP failed ('+describeSmtpError(error)+'); Resend fallback could not be reached.'});return
      }
    }finally{backend.transporter.close()}
  }
  try{
    const response=await fetch('https://api.resend.com/emails',{
      method:'POST',headers:{Authorization:'Bearer '+backend.apiKey,'Content-Type':'application/json'},
      body:JSON.stringify({from:backend.from,to:[to],subject,html,attachments:[{filename,content:pdfBase64,content_type:'application/pdf'}]}),
      signal:AbortSignal.timeout(20000),
    })
    const payload=await response.json().catch(()=>({})) as {id?:string;message?:string}
    if(!response.ok){reply(res,502,{error:safe(payload.message||'Resend could not send the report.',240)});return}
    reply(res,200,{sent:true,provider:'resend',id:payload.id||''})
  }catch{reply(res,502,{error:'Email delivery timed out or Resend could not be reached.'})}
}
