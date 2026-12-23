import test from 'node:test';import assert from 'node:assert/strict';import{createServer}from'node:http';
import{HubOpenCodeClient}from'./opencode-v2-client.mjs';
const assistant=(done=true)=>({id:'msg_a',type:'assistant',agent:'qiyan',model:{providerID:'deepseek',id:'deepseek-v4-pro'},time:{created:1,...(done?{completed:2}:{})},finish:'stop',content:[{type:'text',text:'已核对的公开合成结果。'}]});
async function server(t,handle){const s=createServer(async(req,res)=>{assert.equal(req.headers.authorization,'Basic '+Buffer.from('opencode:synthetic-secret').toString('base64'));let text='';for await(const b of req)text+=b;const result=await handle(req.method,req.url,text?JSON.parse(text):null);res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(result));});await new Promise(r=>s.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>{s.closeAllConnections();s.close(r)}));return new HubOpenCodeClient(s.address().port,{password:'synthetic-secret',directory:'/synthetic/workspace'});}
test('v2 queues exactly one prompt, waits for stored completion and binds endpoint session and model',async t=>{let sends=0,reads=0;const c=await server(t,async(method,url,body)=>{if(method==='POST'&&url==='/api/session'){assert.deepEqual(body.location,{directory:'/synthetic/workspace'});assert.deepEqual(body.model,{providerID:'deepseek',id:'deepseek-v4-pro'});return{data:{id:'ses_owned'}};}if(method==='PATCH'){assert.deepEqual(body.permissions,[{action:'*',resource:'*',effect:'deny'}]);return null;}if(method==='POST'&&url==='/api/session/ses_owned/prompt'){assert.equal(body.text,'PUBLIC_SYNTHETIC');sends++;return{data:{id:'msg_u',sessionID:'ses_owned',type:'user'}};}if(url==='/api/session/ses_owned/message'){reads++;return{data:[assistant(reads>1)],cursor:{}};}throw Error('unexpected route');});const s=await c.createSession('synthetic');const result=await c.sendMessage(s.id,{agent:'qiyan',providerID:'deepseek',modelID:'deepseek-v4-pro',text:'PUBLIC_SYNTHETIC',tools:{},timeoutMs:2000});assert.equal(sends,1);assert.equal(result.info.finish,'stop');assert.equal(result.info.sessionID,s.id);assert.equal(result.info.providerID,'deepseek');assert.equal(result.parts[0].text,'已核对的公开合成结果。');await assert.rejects(c.listMessages('ses_other'),/SESSION_NOT_OWNED/);});
test('v2 cancellation interrupts the owned session without resubmitting the prompt',async t=>{let sends=0,interrupts=0;const ac=new AbortController(),c=await server(t,async(method,url)=>{if(url==='/api/session')return{data:{id:'ses_cancel'}};if(url.endsWith('/prompt')){sends++;ac.abort();return{data:{id:'msg_u',sessionID:'ses_cancel'}};}if(url.endsWith('/interrupt')){interrupts++;return{interrupted:true};}return{data:[],cursor:{}};});const s=await c.createSession('synthetic');await assert.rejects(c.sendMessage(s.id,{agent:'qiyan',providerID:'deepseek',modelID:'deepseek-v4-pro',text:'cancel',signal:ac.signal,timeoutMs:1000}),e=>e.code==='RUN_CANCELLED');assert.equal(sends,1);assert.equal(interrupts,1);});
test('concurrent sends on the same owned session dispatch only one prompt',async t=>{
 let sends=0;
 const c=await server(t,async(method,url)=>{
  if(url==='/api/session')return{data:{id:'ses_concurrent'}};
  if(method==='PATCH'){await new Promise(resolve=>setTimeout(resolve,20));return null;}
  if(url.endsWith('/prompt')){sends++;return{data:{id:'msg_u',sessionID:'ses_concurrent'}};}
  if(url.endsWith('/message'))return{data:[assistant()]};
  throw Error('unexpected route');
 });
 const s=await c.createSession('synthetic'),input={agent:'qiyan',providerID:'deepseek',modelID:'deepseek-v4-pro',text:'synthetic',tools:{},timeoutMs:2000};
 const results=await Promise.allSettled([c.sendMessage(s.id,input),c.sendMessage(s.id,input)]);
 assert.equal(sends,1);
 assert.equal(results.filter(result=>result.status==='fulfilled').length,1);
 assert.match(results.find(result=>result.status==='rejected').reason.message,/HUB_OPENCODE_PROMPT_SCOPE/);
});

test('owned OpenCode socket loss has a safe transport code and operation without retry or secret reflection',async()=>{
 const original=globalThis.fetch;let calls=0;
 globalThis.fetch=async()=>{calls++;throw new TypeError('fetch failed',{cause:Object.assign(Error('synthetic connection closed'),{code:'ECONNREFUSED'})});};
 try{const c=new HubOpenCodeClient(33333,{password:'never-reflect-this',directory:'/private-not-for-output'});await assert.rejects(c.getInfo(),e=>{assert.equal(e.code,'HUB_OPENCODE_TRANSPORT_FAILED');assert.deepEqual(e.opencodeDiagnostic,{operation:'GET_info',causeCode:'ECONNREFUSED'});assert(!JSON.stringify(e.opencodeDiagnostic).includes('private'));return true;});assert.equal(calls,1);}finally{globalThis.fetch=original;}
});
test('outbound policy denial is not relabeled as an OpenCode network failure',async()=>{
 const original=globalThis.fetch,reason=Error('LOCAL_OUTBOUND_HTTP_DENIED');globalThis.fetch=async()=>{throw reason};
 try{const c=new HubOpenCodeClient(33333,{password:'synthetic',directory:'/synthetic'});await assert.rejects(c.getInfo(),e=>e===reason);}finally{globalThis.fetch=original;}
});

test('one timed out receipt read after accepted prompt is checked once without repeating writes',async()=>{
 for(const stuck of [false,true]){
  const client=new HubOpenCodeClient(1234,{password:'synthetic',directory:'/tmp'});
  let reads=0,sends=0,patches=0;
  client.sessions.add('owned');
  client.json=async(path,{method}={})=>{
   if(method==='PATCH'){patches++;return;}
   if(path.endsWith('/prompt')){sends++;return {data:{sessionID:'owned'}};}
   if(path.endsWith('/interrupt'))return;
   assert(path.endsWith('/message'));
   if(++reads===1||stuck)throw Object.assign(Error('HUB_OPENCODE_REQUEST_TIMEOUT'),{code:'OPENCODE_REQUEST_TIMEOUT'});
   return{data:[assistant()]};
  };
  const job=client.sendMessage('owned',{agent:'qiyan',providerID:'deepseek',modelID:'deepseek-v4-pro',text:'test',tools:{},timeoutMs:2000});
  if(stuck)await assert.rejects(job,/HUB_OPENCODE_REQUEST_TIMEOUT/);
  else assert.equal((await job).info.id,'msg_a');
  assert.deepEqual([patches,sends,reads],[1,1,2]);
 }
});
