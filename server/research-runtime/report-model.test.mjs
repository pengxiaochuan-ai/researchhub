import test from 'node:test';
import assert from 'node:assert/strict';
import {createReportModel} from './report-model.mjs';
function fixture(mode='ok',realHarness=false){
 const holds=[],events=[],user={tenantId:'t',accountId:'a',authVersion:2,studyGroupId:'g',researchProjectId:'proj'};
 const binding={...user,assetId:'asset',assetVersion:2,syntheticReport:true,canUseChat:true,providerScope:'deepseek',purpose:'research_report_qa'};
 const model='deepseek-v4-pro',usage={model,promptTokens:17,completionTokens:8,totalTokens:25};
 const receipts=[];
 const tx={tokenQuotaReservation:{
  findMany:async()=>mode==='paused'?[{status:'reconciliation_required'},{status:'reconciliation_required'}]:[],
  updateMany:async({where,data})=>{
   assert.equal(where.accountId,user.accountId);assert.equal(where.id,'r');
   assert.equal(where.tenantId,user.tenantId);assert.equal(data.expiresAt.getUTCFullYear(),9999);
   return {count:mode==='expired'?0:1};
  }
 },agentConfig:{findFirst:async()=>({model})},auditLog:{create:async({data})=>{
   if(data.action==='hub.report.interpretation.receipt')receipts.push(data.meta.providerReceipt);
   events.push(data.action);
  }},usageRecord:{create:async({data})=>{events.push(data.totalTokens);return{id:'u'};}}};
 const billing={async reserveTokenQuota(){if(mode==='repeat')throw {status:409};events.push('reserve');return{id:'r'};},async settleTokenQuotaInTransaction(){events.push('settle');if(mode==='write-failed')throw Error('retry');},async holdTokenQuotaForReconciliation(u,id,info){events.push('hold');holds.push(info);},async releaseTokenQuota(){events.push('release');}};
 let proof;
 const services={billing,modelExecution:async(p,operation)=>{proof=p;return operation();},knownUsageSample:u=>({...u,cost:0.001}),provider:{chat:async(messages,route)=>{
  await proof.validateRequest('https://api.deepseek.com/chat/completions',{messages,model,max_tokens:route.maxTokens,thinking:{type:'disabled'}});
  events.push('call');if(mode==='lost')throw Error('connection');
  if(mode.startsWith('reject-')){
   const status=mode==='reject-503'?503:402;
   const clone=()=>new Response(JSON.stringify(mode==='reject-partial'?{id:'rejected-123',usage:{prompt_tokens:14},message:'do-not-retain'}:{}));
   await proof.observeResponse({ok:false,status,clone,redirected:mode==='reject-redirect',headers:new Headers({'x-request-id':'trace_abc123'}),url:'https://api.deepseek.com/chat/completions'});
   throw Object.assign(Error('provider'),mode==='reject-usage'?{knownProviderResult:{usage}}:{});
  }
  if(mode==='known-error')throw Object.assign(Error('harness'),{knownProviderResult:{usage}});
  await proof.observeResponse(new Response(JSON.stringify({id:'completion-abc123',model,usage:{prompt_tokens:17,completion_tokens:8,total_tokens:25},choices:[{finish_reason:'stop',text:'do-not-retain'}]})));
  return {text:'{}',usedMock:false,usage};
 }}};
 const run=createReportModel({services,prisma:{elevated:{$transaction:f=>f(tx)}},load:()=>async()=>({model,provider:'deepseek'}),tenantId:'t',agentId:'agent',read:(u,f)=>f(tx),status:async()=>({enabled:true}),
  executeModel:realHarness?undefined:async({modelCall,complete,signal})=>{
   let response;
   try{response=await modelCall(complete);}finally{if(signal.aborted)events.push('interrupted');}if(mode==='bad-final')throw Error('missing');return{...response,runtimeEvidence:{runtime:'hub-opencode',providerCalls:1,completionMode:'persisted-final'}};}});
 return{events,holds,binding,receipts,call:()=>run({user,binding,requestKey:'example-key',system:'interpret only',prompt:'fixed concepts',revalidate:async()=>{events.push('validate');if(mode==='revoked')throw Error('revoked');}})};
}
test('fixed report generation uses one authorization, reservation, real usage entry and settlement',async()=>{
 const f=fixture();assert.equal((await f.call()).text,'{}');
 assert.deepEqual(f.events,['reserve','validate','hub.report.interpretation.started','call','hub.report.interpretation.receipt','settle',25,'hub.report.interpretation.settled']);
});
test('reject an unavailable permission or changed binding before any charge',async()=>{
 for(const change of [{canUseChat:false},{syntheticReport:false},{accountId:'different'}]){
  const f=fixture();Object.assign(f.binding,change);await assert.rejects(f.call());assert.deepEqual(f.events,[]);
 }
});
test('replays do not dispatch, denial releases, unknown usage holds, known usage is settled even if the final is unavailable',async()=>{
 for(const [mode,last] of [['repeat',undefined],['revoked','release'],['lost','hold'],['bad-final','hub.report.interpretation.settled']]){
  const f=fixture(mode);await assert.rejects(f.call());assert.equal(f.events.at(-1),last);
 }
});

test('unconfirmed timeout preserves stage without invented usage, known usage survives settlement failure',async()=>{
 const unknown=fixture('lost');await assert.rejects(unknown.call());
 assert.deepEqual(unknown.holds[0].partialUsage,[]);assert.match(unknown.holds[0].reason,/"stage":"dispatch"/);
 const known=fixture('known-error');await assert.rejects(known.call());
 assert.equal(known.events.at(-1),'hub.report.interpretation.settled');
 const failed=fixture('write-failed');await assert.rejects(failed.call());
 assert.equal(failed.holds[0].partialUsage[0].totalTokens,25);
 assert.equal(failed.events.filter(x=>x==='call').length,1);
 assert.doesNotMatch(failed.holds[0].reason,/fixed concepts|interpret only/);
});

test('only a direct provider 402 interrupts waiting and identifies balance separately from Hub quota',async()=>{
 for(const mode of ['reject-402','reject-503','reject-redirect','reject-usage']){
  const f=fixture(mode);
  await assert.rejects(f.call(),mode==='reject-402'?/REPORT_AI_PROVIDER_BALANCE/:mode==='reject-usage'?/provider/:/REPORT_AI_OUTCOME_UNKNOWN/);
  assert.equal(f.events.filter(x=>x==='call').length,1);
  assert.equal(f.events.includes('interrupted'),['reject-402','reject-usage'].includes(mode));
  assert(!f.events.includes('release'));
  if(mode==='reject-usage')assert.equal(f.events.at(-1),'hub.report.interpretation.settled');
  else assert.equal(f.events.at(-1),'hold');
 }
});
test('local OpenCode stops waiting after an isolated report provider rejects for balance',{timeout:45000},async()=>{
 const f=fixture('reject-402',true);
 await assert.rejects(f.call(),/REPORT_AI_PROVIDER_BALANCE/);
 assert.equal(f.events.filter(v=>v==='call').length,1);
 assert.equal(f.holds.length,1);
 assert.match(f.holds[0].reason,/"httpStatus":402/);
 assert.deepEqual(f.holds[0].partialUsage,[]);
});

test('report receipts never retain answer text and survive independent settlement errors',async()=>{
 const known=fixture('write-failed');await assert.rejects(known.call());
 assert.equal(known.receipts.length,1);
 assert.equal(known.receipts[0].responseId,'completion-abc123');
 assert.equal(known.receipts[0].usage.totalTokens,25);
 assert.doesNotMatch(JSON.stringify(known.receipts),/do-not-retain/);
 const rejected=fixture('reject-402');await assert.rejects(rejected.call());
 assert.equal(rejected.receipts[0].httpStatus,402);
 assert.equal(rejected.receipts[0].requestId,'trace_abc123');
 assert.equal(rejected.receipts[0].usage,null);
 const lost=fixture('lost');await assert.rejects(lost.call());
 assert.equal(lost.receipts[0].state,'unknown');
});
test('report gate rejects recent repeat uncertainties before a reservation, stale reservations cannot dispatch',async()=>{
 const paused=fixture('paused');
 await assert.rejects(paused.call(),{code:'HUB_TOKEN_RECONCILIATION_PENDING'});
 assert.deepEqual(paused.events,[]);
 const expired=fixture('expired');await assert.rejects(expired.call());
 assert(!expired.events.includes('call'));assert.equal(expired.events.at(-1),'release');
});

test('a 402 containing partial usage stays unknown and cannot match a headers-only release',async()=>{
 const f=fixture('reject-partial');
 await assert.rejects(f.call(),/REPORT_AI_OUTCOME_UNKNOWN/);
 assert.deepEqual(f.receipts[0].partialUsage,{promptTokens:14});
 assert.equal(f.receipts[0].responseId,'rejected-123');
 assert.match(f.holds[0].reason,/"stage":"body"/);
 assert.doesNotMatch(JSON.stringify(f.receipts),/do-not-retain/);
 assert(!f.events.includes('release'));assert(!f.events.includes('settle'));
});
