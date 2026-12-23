// Bounded adapter for the V2 API. The native transcript remains attached so
// receipts hash the actual V2 data, not a fabricated V1 execution record.
export function projectV2Message(message,sessionId){
 if(!message||typeof message.id!=='string'||typeof message.type!=='string')throw Error('HUB_OPENCODE_MESSAGE_INVALID');
 const assistant=message.type==='assistant',model=message.model;
 if(assistant&&(!model||typeof model.providerID!=='string'||typeof model.id!=='string'||!Array.isArray(message.content)))throw Error('HUB_OPENCODE_MESSAGE_INVALID');
 const parts=(message.content??[]).map(p=>p.type==='tool'?{...p,tool:p.name,callID:p.id,state:{...p.state,output:p.state.content?.filter(c=>c.type==='text').map(c=>c.text).join('\n')}}:p);
 return{info:{...message,role:message.type,sessionID:sessionId,...(assistant?{providerID:model.providerID,modelID:model.id,finish:typeof message.time?.completed==='number'?message.finish:undefined}:{})},parts,nativeMessage:message};
}
const cancelled=()=>Object.assign(Error('OpenCode execution cancelled'),{name:'RunCancelledError',code:'RUN_CANCELLED'});
export class HubOpenCodeClient{
 constructor(port,{password,directory,allowedTools=[]}){
  if(!Number.isInteger(port)||port<1||port>65535||typeof password!=='string'||!password||typeof directory!=='string'||!directory.startsWith('/'))throw Error('HUB_OPENCODE_CLIENT_SCOPE');
  this.port=port;this.directory=directory;this.password=password;this.sessions=new Set();this.sent=new Set();this.allowedTools=new Set(allowedTools);
 }
 async json(path,{method='GET',body,signal,timeoutMs=10000}={}){
  if(signal?.aborted)throw cancelled();
  const timeout=AbortSignal.timeout(timeoutMs),combined=signal?AbortSignal.any([timeout,signal]):timeout;
  try{
   const response=await fetch(`http://127.0.0.1:${this.port}${path}`,{method,headers:{authorization:'Basic '+Buffer.from('opencode:'+this.password).toString('base64'),'content-type':'application/json'},...(body!==undefined?{body:JSON.stringify(body)}:{}),signal:combined});
   if(!response.ok)throw Object.assign(Error('HUB_OPENCODE_REQUEST_FAILED'),{status:response.status,path});
   return response.status===204?null:await response.json();
  }catch(error){
   if(signal?.aborted)throw cancelled();if(timeout.aborted)throw Object.assign(Error('HUB_OPENCODE_REQUEST_TIMEOUT'),{code:'OPENCODE_REQUEST_TIMEOUT',path});
   if(error instanceof TypeError&&error.message==='fetch failed'){
    const pathname=path.split('?')[0],operation=/^\/api\/(info|location|agent|mcp)$/.exec(pathname)?.[1]??/^\/api\/session(?:\/[^/]+)?(?:\/(prompt|message|interrupt))?$/.exec(pathname)?.[1]??(/^\/api\/session(?:\/[^/]+)?$/.test(pathname)?'session':'other');
    const causeCode=['ECONNREFUSED','ECONNRESET','EPIPE','UND_ERR_SOCKET','UND_ERR_CONNECT_TIMEOUT','ETIMEDOUT'].includes(error.cause?.code)?error.cause.code:'NETWORK_ERROR';
    throw Object.assign(new Error('HUB_OPENCODE_TRANSPORT_FAILED',{cause:error}),{code:'HUB_OPENCODE_TRANSPORT_FAILED',opencodeDiagnostic:{operation:method+'_'+operation,causeCode}});
   }
   throw error;
  }
 }
 locationPath(path){return path+'?'+new URLSearchParams({'location[directory]':this.directory});}
 async getInfo(){return this.json('/api/info');}
 async getPath(){const result=await this.json(this.locationPath('/api/location'),{timeoutMs:20000});if(result?.directory!==this.directory)throw Error('HUB_OPENCODE_WRONG_WORKSPACE');return result;}
 async listAgentNames(){const result=await this.json(this.locationPath('/api/agent'));if(!Array.isArray(result?.data))throw Error('HUB_OPENCODE_AGENTS_INVALID');return result.data.map(a=>a.id);}
 async createSession(title){
  const result=await this.json('/api/session',{method:'POST',timeoutMs:20000,body:{title,agent:'qiyan',model:{providerID:'deepseek',id:'deepseek-v4-pro'},location:{directory:this.directory}}});
  const session=result?.data;if(!/^[-A-Za-z0-9_]{1,160}$/.test(session?.id??''))throw Error('HUB_OPENCODE_SESSION_INVALID');this.sessions.add(session.id);return session;
 }
 owned(sessionId){if(!this.sessions.has(sessionId))throw Error('HUB_OPENCODE_SESSION_NOT_OWNED');return '/api/session/'+encodeURIComponent(sessionId);}
 async listMessages(sessionId,options={}){const result=await this.json(this.owned(sessionId)+'/message',options);if(!Array.isArray(result?.data))throw Error('HUB_OPENCODE_MESSAGES_INVALID');return result.data.map(m=>projectV2Message(m,sessionId));}
 async abortSession(sessionId){await this.json(this.owned(sessionId)+'/interrupt',{method:'POST'});}
 async sendMessageUntil(sessionId,options,complete){
  const path=this.owned(sessionId),{signal,timeoutMs=100000}=options;
  if(this.sent.has(sessionId)||options.agent!=='qiyan'||options.providerID!=='deepseek'||options.modelID!=='deepseek-v4-pro')throw Error('HUB_OPENCODE_PROMPT_SCOPE');
  const tools=Object.entries(options.tools??{}).filter(([,enabled])=>enabled);
  if(tools.some(([name])=>!this.allowedTools.has(name)))throw Error('HUB_OPENCODE_TOOL_DENIED');
  const permissions=[{action:'*',resource:'*',effect:'deny'},...tools.map(([action])=>({action,resource:'*',effect:'allow'}))];
  const deadline=Date.now()+timeoutMs;
  // Reserve synchronously: a second sender must not cross the permission
  // PATCH await and dispatch another prompt for this one-shot session.
  this.sent.add(sessionId);
  try{
   const remaining=()=>{
    const ms=deadline-Date.now();
    if(ms<=0)throw Object.assign(Error('HUB_OPENCODE_COMPLETION_TIMEOUT'),{code:'OPENCODE_REQUEST_TIMEOUT'});
    return Math.min(20000,ms);
   };
   await this.json(path,{method:'PATCH',body:{permissions},signal,timeoutMs:remaining()});
   // An uncertain acknowledgement is never resubmitted.
   const accepted=await this.json(path+'/prompt',{method:'POST',body:{text:options.text},signal,timeoutMs:remaining()});
   if(accepted?.data?.sessionID!==sessionId)throw Error('HUB_OPENCODE_PROMPT_CHANGED');
   let checkedAgain=false;
   while(Date.now()<deadline){
    if(signal?.aborted)throw cancelled();
    let messages;
    try{messages=await this.listMessages(sessionId,{signal,timeoutMs:Math.min(10000,remaining())});}
    catch(error){
     // Only read the persisted state of this already accepted session again.
     if(checkedAgain||error.code!=='OPENCODE_REQUEST_TIMEOUT'||signal?.aborted||Date.now()>=deadline)throw error;
     checkedAgain=true;
     continue;
    }
    if(complete(messages))return messages;
    const last=messages.filter(m=>m.info.role==='assistant').sort((a,b)=>(a.info.time?.created??0)-(b.info.time?.created??0)).at(-1);
    if(last?.info.error)return messages;
    if(typeof last?.info.time?.completed==='number'&&last.info.finish!=='tool-calls')return messages;
    await new Promise(resolve=>setTimeout(resolve,200));
   }
   throw Object.assign(Error('HUB_OPENCODE_COMPLETION_TIMEOUT'),{code:'OPENCODE_REQUEST_TIMEOUT'});
  }catch(error){await this.abortSession(sessionId).catch(()=>{});throw error;}
 }
 async sendMessage(sessionId,options){
  const messages=await this.sendMessageUntil(sessionId,options,()=>false);
  const result=messages.filter(m=>m.info.role==='assistant').sort((a,b)=>(a.info.time?.created??0)-(b.info.time?.created??0)).at(-1);
  if(!result)throw Error('HUB_OPENCODE_FINAL_NOT_PERSISTED');return result;
 }
}
