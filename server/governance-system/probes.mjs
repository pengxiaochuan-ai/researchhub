import nodemailer from 'nodemailer';
import {smtpConfigFromEnv} from '../research-capture/smtp-config.mjs';

const models='https://api.deepseek.com/models';
const normalMs=55000,manualMs=15000;
const result=(status,reason)=>({status,...(reason?{reason}:{})});
const failed=reason=>result('failed',reason);
const unknown=reason=>result('unknown',reason);

function healthUrl(base){
 const u=new URL(base);
 if(!['https:','http:'].includes(u.protocol)||u.username||u.password||u.search||u.hash)throw Error('SERVICE_CONFIGURATION');
 u.pathname=u.pathname.replace(/\/+$/,'')+'/health';
 return u.href;
}

async function readJson(fetchImpl,url,signal,validate,headers={}){
 const response=await fetchImpl(url,{method:'GET',redirect:'error',cache:'no-store',headers:{Accept:'application/json',...headers},signal});
 if(!response.ok){
  await response.body?.cancel();
  if([401,403].includes(response.status))return failed('denied');
  if([404,405,429].includes(response.status))return unknown('unavailable');
  return failed('unhealthy');
 }
 // Never forward diagnostics or process unbounded error pages.
 const reader=response.body?.getReader();
 if(!reader)return unknown('invalid');
 let size=0,text='';
 const decoder=new TextDecoder();
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   size+=value.byteLength;
   if(size>65536)return unknown('invalid');
   text+=decoder.decode(value,{stream:true});
  }
 }finally{await reader.cancel().catch(()=>{});}
 try{return validate(JSON.parse(text+decoder.decode()));}
 catch{return unknown('invalid');}
}
function checkHealth(value){
 return value?.ok===true?result('passed'):value?.ok===false?failed('unhealthy'):unknown('invalid');
}

function checkVector(value,expected){
 if(value?.ok!==true)return checkHealth(value);
 if(typeof value.model!=='string'||!value.model.trim()||!Number.isInteger(value.dim))return unknown('invalid');
 return value.model===expected&&value.dim===512?result('passed'):failed('mismatch');
}

export async function readResearchRoute(tx,tenantId,load){
 const agentId=tenantId+'-kb-research';
 const agent=await tx.agent.findFirst({where:{id:agentId,tenantId,status:'active',type:'research'},select:{id:true}});
 if(!agent)return null;
 const config=await tx.agentConfig.findFirst({where:{tenantId,agentId,active:true,archivedAt:null},orderBy:{version:'desc'},select:{model:true,tools:true}});
 if(!Array.isArray(config?.tools)||!config.tools.includes('knowledge.search'))return null;
 return load('common/model-route-resolver','resolveConfiguredDeepSeekModelRoute')(tx,tenantId,config.model);
}
async function checkModel(env,readRoute,fetchImpl,signal){
 const route=await readRoute();
 if(signal.aborted)return failed('timeout');
 if(!route)return unknown('disabled');
 const ref=route.secretRef||'DEEPSEEK_API_KEY';
 if(route.provider!=='deepseek'||typeof route.model!=='string'||!route.model.trim()||
    (route.baseUrl&&!['https://api.deepseek.com','https://api.deepseek.com/'].includes(route.baseUrl))||
    typeof ref!=='string'||!/^DEEPSEEK_(?:[A-Z0-9_]{1,46}_)?API_KEY$/.test(ref))return failed('mismatch');
 const key=env[ref]?.trim();
 if(!key)return unknown('disabled');
 return readJson(fetchImpl,models,signal,value=>{
  if(!Array.isArray(value?.data)||!value.data.every(item=>typeof item?.id==='string'&&item.id))return unknown('invalid');
  return value.data.some(item=>item.id===route.model)?result('passed'):failed('mismatch');
 },{Authorization:'Bearer '+key});
}

async function checkMail(env,transportFactory,signal,timeoutMs){
 const capture=env.HUB_MAIL_MODE==='capture';
 const {host,port,secure}=capture?{host:'127.0.0.1',port:Number(env.HUB_CAPTURE_SMTP_PORT),secure:false}:smtpConfigFromEnv(env);
 if(capture&&(!Number.isInteger(port)||port!==19506&&(port<19650||port>19750)))return unknown('invalid');
 // SMTP capability handshake only. No authentication attempt, envelope or test delivery.
 const transport=transportFactory({host,port,secure,requireTLS:!capture&&!secure,ignoreTLS:capture,
  name:'researchhub.local',tls:{minVersion:'TLSv1.2'},connectionTimeout:timeoutMs,greetingTimeout:timeoutMs,socketTimeout:timeoutMs,
  disableFileAccess:true,disableUrlAccess:true,logger:false,debug:false});
 const close=()=>transport.close();
 signal.addEventListener('abort',close,{once:true});
 try{return await transport.verify()===true?result('passed',capture?'capture':undefined):failed('unhealthy');}
 finally{signal.removeEventListener('abort',close);close();}
}

// A single monitor belongs to one deployed tenant. Only redacted snapshots are cached.
export function createServiceMonitor({env,readRoute=async()=>null,fetchImpl=globalThis.fetch,transportFactory=nodemailer.createTransport,
 clock=Date.now,timeoutMs=3500}){
 let running,last;
 const stamp=()=>new Date(clock()).toISOString();
 async function inspect(configured,probe){
  if(!configured)return {configured:false,check:{...unknown('disabled'),checkedAt:stamp()}};
  const controller=new AbortController();
  let timer,check;
  try{
   const deadline=new Promise(resolve=>{timer=setTimeout(()=>{resolve(failed('timeout'));controller.abort();},timeoutMs);});
   check=await Promise.race([deadline,probe(controller.signal)]);
  }catch(e){
   check=e?.code==='ETIMEDOUT'?failed('timeout'):failed('connection');
  }finally{clearTimeout(timer);}
  return {configured:check.reason!=='disabled',check:{...check,checkedAt:stamp()}};
 }
 async function collect(){
  const [email,parser,vector,ai]=await Promise.all([
   inspect(['capture','smtp-registration'].includes(env.HUB_MAIL_MODE),signal=>checkMail(env,transportFactory,signal,timeoutMs)),
   inspect(env.KB_DOC_PARSER_URL,signal=>readJson(fetchImpl,healthUrl(env.KB_DOC_PARSER_URL),signal,checkHealth)),
   inspect(env.HUB_EMBEDDING_MODE==='service'&&env.KB_EMBED_URL,signal=>readJson(fetchImpl,healthUrl(env.KB_EMBED_URL),signal,
    value=>checkVector(value,env.KB_EMBED_MODEL||'BAAI/bge-small-zh-v1.5'))),
   inspect(env.HUB_PAID_AI_ENABLED==='true',signal=>checkModel(env,readRoute,fetchImpl,signal))
  ]);
  return {time:clock(),state:{email,parser,vector,ai}};
 }
 return async function readState({refresh=false}={}){
  const elapsed=clock()-last?.time;
  if(!running&&(!last||elapsed<0||elapsed>=(refresh?manualMs:normalMs))){
   running=collect().then(snapshot=>{last=snapshot;}).finally(()=>{running=undefined;});
  }
  if(running)await running;
  return {...last.state,account:{configured:true},
   retryAfterMs:Math.min(manualMs,Math.max(0,last.time+manualMs-clock()))};
 };
}
