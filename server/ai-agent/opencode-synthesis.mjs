import {createServer} from 'node:http';
import {randomBytes,randomUUID} from 'node:crypto';
import {mkdtemp,rm,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {hubOpenCodeBinary} from './opencode-installation.mjs';
import {prepareHubWorkspace,startHubPreflightRuntime} from './opencode-runtime.mjs';
import {routeDigest} from './skill-routing.mjs';

export function verifiedOpenCodeFinal(messages,known,sessionId){
 if(typeof known?.text!=='string'||!Array.isArray(messages))return null;
 return messages.findLast(m=>m.info?.role==='assistant'&&!m.info.error&&m.info.finish==='stop'&&m.info.sessionID===sessionId&&m.info.providerID==='deepseek'&&m.info.modelID==='deepseek-v4-pro'&&Array.isArray(m.parts)&&!m.parts.some(p=>p.type==='tool')&&m.parts.filter(p=>p.type==='text').map(p=>p.text).join('').trim()===known.text.trim())??null;
}
async function persistedFinal(client,sessionId,options,knownResult,authorize){
 // Dispatch exactly once, then verify the stored final message. A failed
 // harness never falls back to its Provider response or dispatches a retry.
 await client.sendMessage(sessionId,options);
 options.signal?.throwIfAborted();
 if(await authorize()!==true)throw Error('HUB_OPENCODE_ACCESS_DENIED');
 return verifiedOpenCodeFinal(await client.listMessages(sessionId),knownResult(),sessionId);
}
// One fixed-evidence synthesis, not an autonomous tool loop. Real BYOK remains
// in the Hub provider; the child receives only a per-run loopback capability.
export async function runOpenCodeSynthesis({root,tenantId,instruction,text,authorize,providerCall,signal,timeoutMs=100000,completionMode='request',evidenceReady}){
 if(typeof authorize!=='function'||await authorize()!==true)throw Error('HUB_OPENCODE_ACCESS_DENIED');
 signal?.throwIfAborted();
 const binary=await hubOpenCodeBinary();
 const workspaceRoot=await realpath(await mkdtemp(join(tmpdir(),'researchhub-opencode-')));
 const token=randomBytes(32).toString('hex');let calls=0,known,runtime,paths,proxyError,providerPending;
 const proxy=createServer(async(req,res)=>{
  try{
   if(req.method!=='POST'||req.url!=='/v1/chat/completions'||req.headers.authorization!==`Bearer ${token}`)throw Error('HUB_PROXY_ACCESS_DENIED');
   if(calls)throw Error('HUB_OPENCODE_NO_AUTOMATIC_RETRY');
   let body='';for await(const chunk of req){body+=chunk;if(body.length>256000)throw Error('HUB_PROXY_INPUT_LIMIT');}
   const input=JSON.parse(body);
   if(!text||typeof providerCall!=='function'||!Array.isArray(input.messages)||!input.messages.some(m=>m.role==='user'&&typeof m.content==='string'&&m.content.includes(text))||input.tools?.length)throw Error('HUB_OPENCODE_INPUT_CHANGED');
   if(await authorize()!==true)throw Error('HUB_OPENCODE_ACCESS_DENIED');signal?.throwIfAborted();
   if(calls)throw Error('HUB_OPENCODE_NO_AUTOMATIC_RETRY');
   calls++;
   // The harness may append cwd/OS metadata and final-step prompts. None are
   // literature evidence or authorized public model input. Bind exactly the
   // selected method and task that this proxy was created to synthesize.
   providerPending=providerCall([{role:'system',content:instruction},{role:'user',content:text}]);known=await providerPending;
   if(!known||known.usedMock||!known.usage||typeof known.text!=='string')throw Error('HUB_OPENCODE_PROVIDER_UNKNOWN');
   const id='hub-'+randomUUID(),usage={prompt_tokens:known.usage.promptTokens,completion_tokens:known.usage.completionTokens,total_tokens:known.usage.totalTokens};
   if(input.stream){
    res.writeHead(200,{'Content-Type':'text/event-stream'});
    const common={id,object:'chat.completion.chunk',created:Math.floor(Date.now()/1000),model:'deepseek-v4-pro'};
    res.write('data: '+JSON.stringify({...common,choices:[{index:0,delta:{role:'assistant',content:known.text},finish_reason:null}]})+'\n\n');
    res.write('data: '+JSON.stringify({...common,choices:[{index:0,delta:{},finish_reason:'stop'}],usage})+'\n\n');res.end('data: [DONE]\n\n');
   }else{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({id,object:'chat.completion',model:'deepseek-v4-pro',choices:[{index:0,message:{role:'assistant',content:known.text},finish_reason:'stop'}],usage}));}
  }catch(error){
   // The one-shot capability cannot serve a retry. A 503 makes the harness
   // back off repeatedly even though the provider outcome is already final.
   proxyError??=error;
   res.writeHead(422,{'Content-Type':'application/json','x-should-retry':'false'});
   res.end(JSON.stringify({error:{message:'HUB_MODEL_EXECUTION_UNAVAILABLE',type:'invalid_request_error'}}));
  }
 });
 await new Promise((resolve,reject)=>{proxy.once('error',reject);proxy.listen(0,'127.0.0.1',resolve);});
 try{
  paths=await prepareHubWorkspace({root:workspaceRoot,tenantId,deploymentId:'hub-literature',mode:'literature',instruction,provider:{baseURL:`http://127.0.0.1:${proxy.address().port}/v1`,apiKey:token,model:'deepseek-v4-pro'}});
  runtime=await startHubPreflightRuntime({bin:binary,paths});
  const session=await runtime.client.createSession('Hub fixed public literature synthesis');
  if(evidenceReady){
   const input=await evidenceReady;
   if(!input)return null;
   signal?.throwIfAborted();
   if(await authorize()!==true)throw Error('HUB_OPENCODE_ACCESS_DENIED');
   ({text,providerCall}=input);
  }
  const options={agent:'qiyan',providerID:'deepseek',modelID:'deepseek-v4-pro',text,timeoutMs,signal,tools:{}};
  const response=completionMode==='persisted-final'
   ?await persistedFinal(runtime.client,session.id,options,()=>known,authorize)
   :await runtime.client.sendMessage(session.id,options);
  if(!response)throw Error('HUB_OPENCODE_FINAL_NOT_PERSISTED');
  if(proxyError)throw proxyError;
  if(response.info?.error||calls!==1||!known)throw Error('HUB_OPENCODE_EXECUTION_FAILED');
  const output=response.parts.filter(p=>p.type==='text').map(p=>p.text).join('');
  if(output.trim()!==known.text.trim())throw Error('HUB_OPENCODE_RESULT_CHANGED');
  if(await authorize()!==true)throw Error('HUB_OPENCODE_ACCESS_DENIED');signal?.throwIfAborted();
  return{...known,runtimeEvidence:{runtime:'hub-opencode',version:runtime.version,...(completionMode==='persisted-final'?{completionMode}:{}),sessionId:session.id,workspace:paths.workspace,providerCalls:calls,promptHash:routeDigest({instruction,text}),responseHash:routeDigest(response)}};
 }catch(error){
  if(providerPending)try{known??=await providerPending;}catch(cause){proxyError??=cause;}
  const reason=proxyError??error;if(known)reason.knownProviderResult=known;
  if(reason.code==='HUB_OPENCODE_TRANSPORT_FAILED'){
   const d=reason.opencodeDiagnostic;
   if(/^(GET|POST|PATCH)_(info|location|agent|mcp|session|prompt|message|interrupt|other)$/.test(d?.operation??'')&&['ECONNREFUSED','ECONNRESET','EPIPE','UND_ERR_SOCKET','UND_ERR_CONNECT_TIMEOUT','ETIMEDOUT','NETWORK_ERROR'].includes(d?.causeCode))console.warn(JSON.stringify({event:'hub.opencode.transport.failure',operation:d.operation,causeCode:d.causeCode,providerResultKnown:Boolean(known)}));
  }
  throw reason;
 }
 finally{await runtime?.stop();proxy.closeAllConnections();await new Promise(resolve=>proxy.close(resolve));await rm(workspaceRoot,{recursive:true,force:true});}
}

// Per question only. The isolated child has neither evidence nor a provider
// callback until selection, input limits and the caller's gates have passed.
export function prepareReviewSynthesis({root,tenantId,instruction,signal,authorize,timeoutMs}){
 let release,consumed=false;
 const evidenceReady=new Promise(resolve=>{release=resolve;});
 const result=runOpenCodeSynthesis({root,tenantId,instruction,signal,authorize,timeoutMs,evidenceReady,completionMode:'persisted-final'});
 // Observe startup failure even if retrieval fails first. send still propagates it.
 const settled=result.then(()=>{},()=>{});
 return {
  settled,
  send({instruction:expected,text,providerCall}){
   if(consumed||instruction!==expected||!text||typeof providerCall!=='function')throw Error('HUB_OPENCODE_INPUT_CHANGED');
   consumed=true;
   release({text,providerCall});
   return result;
  },
  async close(){consumed=true;release(null);await settled;}
 };
}
