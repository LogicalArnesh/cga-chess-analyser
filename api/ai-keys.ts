import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  deleteStoredApiKey,
  getNexusUser,
  isSameOrigin,
  listStoredKeyMetadata,
  saveStoredApiKey,
  updateProviderSetting,
} from '../src/lib/server/nexus-db.js'

type RequestLike = IncomingMessage & { body?: unknown }
type ResponseLike = ServerResponse & { status(code:number):ResponseLike; json(payload:unknown):void }
const PROVIDERS = new Set(['gemini', 'openai', 'orcarouter', 'openrouter', 'groq'])
function send(res:ResponseLike,status:number,payload:Record<string,unknown>){res.status(status).json(payload)}
function parseBody(req:RequestLike){
  try {
    const body=typeof req.body==='string'?JSON.parse(req.body):req.body
    if(!body||typeof body!=='object'||Array.isArray(body)||Buffer.byteLength(JSON.stringify(body),'utf8')>8192)return null
    return body as Record<string,unknown>
  } catch { return null }
}
function providerName(value:unknown){const name=typeof value==='string'?value:'';return PROVIDERS.has(name)?name:''}

export default async function handler(req:RequestLike,res:ResponseLike){
  try{
    if(!isSameOrigin(req)){send(res,403,{error:'Cross-origin requests are not accepted.'});return}
    const user=await getNexusUser(req)
    if(!user){send(res,401,{error:'Sign in with your NEXUS AI account to access saved API keys.'});return}

    if(req.method==='GET'){
      const keys=await listStoredKeyMetadata(user.id)
      send(res,200,{keys,providers:[...PROVIDERS]})
      return
    }

    if(req.method==='PUT'){
      const body=parseBody(req)
      const provider=providerName(body?.provider)
      const apiKey=typeof body?.apiKey==='string'?body.apiKey.trim():''
      const model=typeof body?.model==='string'?body.model.trim().slice(0,160):''
      const priority=Number.isFinite(Number(body?.priority))?Math.max(0,Math.min(20,Math.floor(Number(body?.priority)))):999
      if(!provider||apiKey.length<12||apiKey.length>512||/[\r\n]/.test(apiKey)){
        send(res,400,{error:'Choose a supported provider and enter a valid API key.'});return
      }
      await saveStoredApiKey({userId:user.id,provider,apiKey,model,priority})
      send(res,200,{saved:true,provider})
      return
    }

    if(req.method==='PATCH'){
      const body=parseBody(req)
      const provider=providerName(body?.provider)
      const model=typeof body?.model==='string'?body.model.trim().slice(0,160):''
      const priority=Number.isFinite(Number(body?.priority))?Math.max(0,Math.min(20,Math.floor(Number(body?.priority)))):999
      if(!provider){send(res,400,{error:'Choose a supported provider.'});return}
      await updateProviderSetting(user.id,provider,model,priority)
      send(res,200,{updated:true,provider})
      return
    }

    if(req.method==='DELETE'){
      let provider=''
      try{provider=providerName(new URL(req.url||'/', 'https://cga.invalid').searchParams.get('provider'))}catch{}
      if(!provider){send(res,400,{error:'A valid provider query is required.'});return}
      await deleteStoredApiKey(user.id,provider)
      send(res,200,{deleted:true,provider})
      return
    }

    send(res,405,{error:'Use GET, PUT, PATCH or DELETE.'})
  }catch(error){
    const message=error instanceof Error?error.message:'The NEXUS key store is unavailable.'
    console.error('[CGA] NEXUS provider-key storage error:',message)
    send(res,503,{error:message.slice(0,260)})
  }
}
