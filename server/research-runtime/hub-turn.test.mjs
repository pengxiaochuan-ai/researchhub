import test from 'node:test';
import assert from 'node:assert/strict';
import {AsyncLocalStorage} from 'node:async_hooks';
import {fenceAssistantTransactions,createHubTurnRuntime,fenceHubQueue,assertHubAnswer} from './hub-turn.mjs';
import {HUB_CONTEXT_KEY,HUB_TOOL_KB_ID,hubCoreQuestion} from '../../scripts/hub-agent-contract.mjs';

test('assistant fence covers elevated/app/tenant callbacks in the original transaction, with no unguarded array path',async()=>{
 const context=new AsyncLocalStorage(),calls=[];
 const tx={message:{create:async args=>{calls.push('write');return args;}}};
 const client={$transaction:async fn=>fn(tx)};
 const db={app:client,elevated:client,withTenantTransaction:async(_t,_g,_p,fn)=>fn(tx)};
 const fenced=fenceAssistantTransactions(db,context,async(actual,turn)=>{assert.equal(actual,tx);assert.equal(turn?.allow,true);calls.push('guard');});
 for(const run of [cb=>fenced.app.$transaction(cb),cb=>fenced.elevated.$transaction(cb),cb=>fenced.withTenantTransaction('t','g','p',cb)]){
  await assert.rejects(run(t=>t.message.create({data:{role:'assistant'}})));assert.equal(calls.length,0);
  await context.run({allow:true},()=>run(t=>t.message.create({data:{role:'assistant'}})));
  assert.deepEqual(calls.splice(0),['guard','write']);
 }
 assert.throws(()=>fenced.elevated.$transaction([]),/CONTEXT_REJECTED/);
});

function harness({revoke=false,modelFailure=false,modelRunner,tamperRuntime=false,doubleChat=false,badBody,duplicateFetch=false,finishReason}={}){
 const user={tenantId:'t',accountId:'a',studyGroupId:'g',researchProjectId:'p'},execution={claim:{kind:'knowledge-chat',taskId:'job'}};
 const opts={requestKey:'request-key',existingUserMessageId:'message',execution,kbIds:[],kbAgent:true};
 const source={sourceRecordId:'rhsr-'+'a'.repeat(40),snippetHash:'b'.repeat(64)},calls=[];let activeProof;
 const tx={message:{create:async args=>{calls.push('assistant');return args;}}},prisma={app:{$transaction:fn=>fn(tx)},elevated:{$transaction:fn=>fn(tx)},withTenantTransaction:(_t,_g,_p,fn)=>fn(tx)};
 class NativeSessions{
  constructor(db,_s,orchestrator){this.db=db;this.orchestrator=orchestrator;}
  async assertKnowledgeSession(){return{agentId:'agent',contextKey:HUB_CONTEXT_KEY};}
  async sendMessage(u,sid,text,options){
   calls.push('native-session');
   const result=await this.orchestrator.run({user:u,userMessage:text,history:[],ctx:{...u,sessionId:sid,requestKey:options.requestKey,execution:options.execution,assertExecution:async()=>calls.push('claim'),onProviderUsage:sample=>calls.push(sample?'known-usage':'usage'),abortSignal:new AbortController().signal}},()=>{});
   const provenance=structuredClone(result.provenance);if(tamperRuntime)provenance.hubOpenCode={...provenance.hubOpenCode,providerCalls:2};
   return this.db.elevated.$transaction(t=>t.message.create({data:{sessionId:sid,role:'assistant',content:result.finalText,meta:{provenance}}}));
  }
 }
 class NativeOrchestrator{
  constructor(_p,provider,_s,_d,tools){this.provider=provider;this.tools=tools;}
  async run({ctx,user,userMessage}){
   assert.equal(ctx.execution,execution);assert.equal(userMessage,hubCoreQuestion);assert.equal(ctx.kbIds[0],HUB_TOOL_KB_ID);
   assert(ctx.abortSignal);assert(ctx.onProviderUsage);assert(ctx.assertExecution);
   await this.tools.execute(user,'kb_search',JSON.stringify({query:userMessage,kbId:HUB_TOOL_KB_ID}));
   const send=()=>this.provider.chat([{role:'system',content:'evidence'},{role:'user',content:'用户问题：'+hubCoreQuestion+'\nsource'}],{provider:'deepseek',model:'deepseek-v4-pro',maxTokens:2048,fallbacks:[{model:'other'}]},{});
   try{if(doubleChat){const results=await Promise.allSettled([send(),send()]);assert.equal(results.filter(x=>x.status==='rejected').length,1);}else await send();}catch(e){if(!modelFailure)throw e;}
   ctx.onProviderUsage();return{finalText:'来源支持此说明[1]',usage:{totalTokens:1},providerOutcome:'known',usedMock:false};
  }
 }
 const runtime=createHubTurnRuntime({prisma,NativeSessions,NativeOrchestrator,agentId:'agent',tools:{toolDefs:()=>[{function:{name:'kb_search'}}]},
  provider:{chat:async (messages,model)=>{assert.match(messages[1].content,/实际问题/);assert.equal(model.fallbacks,undefined);const body={model:model.model,max_tokens:model.maxTokens,thinking:{type:'disabled'},messages};if(badBody)badBody(body);activeProof.validateRequest('https://api.deepseek.com/chat/completions',body);if(duplicateFetch)assert.throws(()=>activeProof.validateRequest('https://api.deepseek.com/chat/completions',body),/CONTEXT_REJECTED/);calls.push('provider');if(modelFailure){const e=Error('REAL_PROVIDER_FAILED');if(modelFailure==='known')e.knownUsage={model:'deepseek-v4-pro',promptTokens:100,completionTokens:20,totalTokens:120};throw e;}if(finishReason)await activeProof.observeResponse(new Response(JSON.stringify({choices:[{finish_reason:finishReason}]})));return{usedMock:false,usage:{model:'deepseek-v4-pro',promptTokens:1,completionTokens:0,totalTokens:1}};}},
  modelExecution:async(proof,fn)=>{activeProof=proof;const result=await fn();assert.equal(typeof proof.validateRequest,'function');return result;},
  executeModel:modelRunner??(async({complete,modelCall})=>{calls.push('opencode');return{...await modelCall(complete),runtimeEvidence:{runtime:'hub-opencode',version:'2.4.3',completionMode:'persisted-final',providerCalls:1,sessionId:'oc-synthetic',promptHash:'a'.repeat(64),responseHash:'b'.repeat(64)}};}),
  readBudget:async()=>undefined,
  knownUsageSample:u=>({...u,cost:0.001}),
  authorize:async(_u,db)=>{if(db)calls.push('tx-authorization');},
  retrieve:async()=>({mutated:false,result:'[1] 已审核证据',meta:{toolName:'hub_source_search',sources:[source]}}),
  revalidate:async(_u,_s,db)=>{if(db){assert.equal(db,tx);calls.push('tx-source');if(revoke)throw Error('SOURCE_REVOKED');}},
 });
 return{runtime,user,opts,calls};
}
test('Hub turn invokes native session/orchestrator and preserves execution/usage with same-tx source revalidation',async()=>{
 const {runtime,user,opts,calls}=harness();await runtime.sessions.sendMessage(user,'session','实际问题',opts);
 assert(calls.includes('native-session'));assert(calls.includes('provider'));assert(calls.includes('usage'));
 assert.deepEqual(calls.slice(-3),['tx-authorization','tx-source','assistant']);
});
test('ordinary Hub requires persisted OpenCode evidence, strips fallback and binds runtime at publication',async()=>{
 const {runtime,user,opts,calls}=harness();const message=await runtime.sessions.sendMessage(user,'session','实际问题',opts);
 assert(calls.indexOf('opencode')<calls.indexOf('provider'));assert.equal(message.data.meta.provenance.hubOpenCode.providerCalls,1);assert.equal(message.data.meta.provenance.hubModelInput.model,'deepseek-v4-pro');
 const bad=harness({tamperRuntime:true});await assert.rejects(bad.runtime.sessions.sendMessage(bad.user,'session','实际问题',bad.opts),/CONTEXT_REJECTED/);assert(!bad.calls.includes('assistant'));
});
test('concurrent synthesis cannot create a second Provider dispatch',async()=>{const h=harness({doubleChat:true});await h.runtime.sessions.sendMessage(h.user,'session','实际问题',h.opts);assert.equal(h.calls.filter(x=>x==='provider').length,1);});
test('second fetch and altered actual Provider inputs are blocked before another HTTP request',async()=>{
 const h=harness({duplicateFetch:true});await h.runtime.sessions.sendMessage(h.user,'session','实际问题',h.opts);assert.equal(h.calls.filter(x=>x==='provider').length,1);
 for(const badBody of [b=>b.model='other',b=>b.max_tokens++,b=>b.messages[1].content+='changed',b=>b.tools=[],b=>b.thinking.type='enabled']){const bad=harness({badBody});await assert.rejects(bad.runtime.sessions.sendMessage(bad.user,'session','实际问题',bad.opts));assert(!bad.calls.includes('provider'));assert(!bad.calls.includes('assistant'));}
});
test('truncation preserves known usage and cannot masquerade as a completed answer',async()=>{const h=harness({finishReason:'length'});await assert.rejects(h.runtime.sessions.sendMessage(h.user,'session','实际问题',h.opts),/TRUNCATED/);assert.equal(h.calls.filter(x=>x==='known-usage').length,1);assert(!h.calls.includes('assistant'));});
test('a known Provider result with a failed OpenCode final is charged once but never published',async()=>{
 const h=harness({modelFailure:true,modelRunner:async({complete,modelCall})=>{await modelCall(complete).catch(()=>{});throw Object.assign(Error('OPEN_CODE_FINAL_FAILED'),{knownProviderResult:{usage:{model:'deepseek-v4-pro',promptTokens:1,completionTokens:0,totalTokens:1}}});}});
 await assert.rejects(h.runtime.sessions.sendMessage(h.user,'session','实际问题',h.opts),/OPEN_CODE_FINAL_FAILED/);assert.equal(h.calls.filter(x=>x==='known-usage').length,1);assert(!h.calls.includes('assistant'));
});
test('source revoked after provider prevents assistant delivery in native publication transaction',async()=>{
 const {runtime,user,opts,calls}=harness({revoke:true});await assert.rejects(runtime.sessions.sendMessage(user,'session','实际问题',opts),/SOURCE_REVOKED/);
 assert(calls.includes('provider'));assert(!calls.includes('assistant'));
});
test('native deterministic fallback cannot disguise a failed paid model execution',async()=>{const {runtime,user,opts,calls}=harness({modelFailure:true});await assert.rejects(runtime.sessions.sendMessage(user,'session','实际问题',opts),/REAL_PROVIDER_FAILED/);assert(!calls.includes('assistant'));});
test('known usage survives a settlement failure and reaches native reconciliation exactly once',async()=>{const{runtime,user,opts,calls}=harness({modelFailure:'known'});await assert.rejects(runtime.sessions.sendMessage(user,'session','实际问题',opts),/REAL_PROVIDER_FAILED/);assert.equal(calls.filter(x=>x==='known-usage').length,1);assert(!calls.includes('assistant'));});
test('bare send/virtual KB passed into worker options cannot bypass the native claim path',async()=>{
 const {runtime,user,opts,calls}=harness();await assert.rejects(runtime.sessions.sendMessage(user,'session','实际问题',{...opts,execution:undefined}),/CONTEXT_REJECTED/);
 await assert.rejects(runtime.sessions.sendMessage(user,'session','实际问题',{...opts,kbIds:[HUB_TOOL_KB_ID]}),/CONTEXT_REJECTED/);assert.deepEqual(calls,[]);
});
test('current Hub admission is rechecked under the native enqueue transaction before any queue writes',async()=>{
 let active=true,writes=0,scope;const tx={$executeRawUnsafe:async(_sql,...values)=>{scope=values;}};
 const prisma={app:{$transaction:fn=>fn(tx)}};
 const fence=fenceHubQueue(prisma,async(actual,user,sid)=>{assert.equal(actual,tx);assert.equal(user.accountId,'owner');assert.equal(sid,'session');assert.deepEqual(scope,['tenant','group','project','owner','1']);if(!active)throw Error('ADMISSION_REVOKED');});
 const queue=fence.bind({enqueue:()=>fence.prisma.app.$transaction(async()=>{writes++;return{id:'job'};})});
 const user={accountId:'owner',tenantId:'tenant',studyGroupId:'group',researchProjectId:'project',authVersion:1};
 active=false;await assert.rejects(queue.enqueue(user,'session',{}),/ADMISSION_REVOKED/);assert.equal(writes,0);
 active=true;assert.deepEqual(await queue.enqueue(user,'session',{}),{id:'job'});assert.equal(writes,1);
});
test('Hub admin tool intersection remains inside native worker publication and ordinary members keep native checks',async()=>{
 const user={tenantId:'t',accountId:'admin',studyGroupId:'g',researchProjectId:'p',role:'tenant_admin'},tx={};let checked=false;
 class NativeSessions{
  constructor(){}
  effectiveToolsForMember(){throw Error('NATIVE_MEMBER_PATH');}
  async withMessageExecution(u,sid,options,fn,requirements){assert.equal(u,user);assert.equal(sid,'session');assert.equal(options.execution.claim.kind,'knowledge-chat');assert.deepEqual(requirements,{toolKeys:['knowledge.search']});checked=true;return fn(tx,u);}
 }
 const{sessions,context}=createHubTurnRuntime({prisma:{},NativeSessions,NativeOrchestrator:class{},agentId:'agent',authorize:async(actor,actual)=>{assert.equal(actor,user);assert.equal(actual,tx);},adminToolKeys:(_kind,configured)=>configured.filter(k=>k==='knowledge.search')});
 await assert.rejects(sessions.effectiveToolsForMember({}, {...user,role:'researcher'},'research',['knowledge.search']),/NATIVE_MEMBER_PATH/);
 await context.run({user,sessionId:'session',options:{execution:{claim:{kind:'knowledge-chat'}}}},async()=>{assert.deepEqual(await sessions.effectiveToolsForMember({},user,'research',['knowledge.search','knowledge.write']),['knowledge.search']);});assert(checked);
});

// No response text or rejected scientific values enter the persisted diagnosis.
test('Hub answer rejects every original delivery gate with safe reason enums and no content',()=>{
 const good={finalText:'原证据支持的说明[1]',usage:{totalTokens:1},providerOutcome:'known',usedMock:false},sources=[{}];
 assert.doesNotThrow(()=>assertHubAnswer(good,sources));
 for(const [patch,reason] of [
  [{providerOutcome:'none'},'OUTCOME'],[{usedMock:true},'MOCK'],[{usage:undefined},'USAGE'],
  [{provenance:{deterministicSynthesisFallback:true}},'FALLBACK'],
  [{provenance:{dataBoundaryBlocked:true}},'DATA_BOUNDARY'],
  [{provenance:{numericBoundaryBlocked:true,rejectedNumericTokens:['secret-number']}},'NUMERIC_BOUNDARY']
 ]) assert.throws(()=>assertHubAnswer({...good,...patch},sources),e=>e.message==='HUB_ANSWER_NOT_DELIVERABLE:'+reason&&!e.message.includes('secret-number'));
 assert.throws(()=>assertHubAnswer(good,[]),/HUB_ANSWER_NOT_DELIVERABLE:SOURCES/);
 assert.throws(()=>assertHubAnswer({...good,finalText:'没有引用'},sources),/QA_CITATION_INVALID/);
});
