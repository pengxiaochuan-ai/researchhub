import test from 'node:test';
import assert from 'node:assert/strict';
import {createReportModel} from './report-model.mjs';
function fixture(mode='ok'){
 const events=[],user={tenantId:'t',accountId:'a',authVersion:2,studyGroupId:'g',researchProjectId:'proj'};
 const binding={...user,assetId:'asset',assetVersion:2,syntheticReport:true,canUseChat:true,providerScope:'deepseek',purpose:'research_report_qa'};
 const model='deepseek-v4-pro',usage={model,promptTokens:17,completionTokens:8,totalTokens:25};
 const tx={agentConfig:{findFirst:async()=>({model})},auditLog:{create:async({data})=>events.push(data.action)},usageRecord:{create:async({data})=>{events.push(data.totalTokens);return{id:'u'};}}};
 const billing={async reserveTokenQuota(){if(mode==='repeat')throw {status:409};events.push('reserve');return{id:'r'};},async settleTokenQuotaInTransaction(){events.push('settle');},async holdTokenQuotaForReconciliation(){events.push('hold');},async releaseTokenQuota(){events.push('release');}};
 let proof;
 const services={billing,modelExecution:async(p,operation)=>{proof=p;return operation();},knownUsageSample:u=>({...u,cost:0.001}),provider:{chat:async(messages,route)=>{
  await proof.validateRequest('https://api.deepseek.com/chat/completions',{messages,model,max_tokens:route.maxTokens,thinking:{type:'disabled'}});
  events.push('call');if(mode==='lost')throw Error('connection');
  await proof.observeResponse({clone:()=>({json:async()=>({choices:[{finish_reason:'stop'}]})})});
  return {text:'{}',usedMock:false,usage};
 }}};
 const run=createReportModel({services,prisma:{elevated:{$transaction:f=>f(tx)}},load:()=>async()=>({model,provider:'deepseek'}),tenantId:'t',agentId:'agent',read:(u,f)=>f(tx),status:async()=>({enabled:true}),
  executeModel:async({modelCall,complete})=>{const response=await modelCall(complete);if(mode==='bad-final')throw Error('missing');return{...response,runtimeEvidence:{runtime:'hub-opencode',providerCalls:1,completionMode:'persisted-final'}};}});
 return{events,binding,call:()=>run({user,binding,requestKey:'example-key',system:'interpret only',prompt:'fixed concepts',revalidate:async()=>{events.push('validate');if(mode==='revoked')throw Error('revoked');}})};
}
test('fixed report generation uses one authorization, reservation, real usage entry and settlement',async()=>{
 const f=fixture();assert.equal((await f.call()).text,'{}');
 assert.deepEqual(f.events,['reserve','validate','hub.report.interpretation.started','call','settle',25,'hub.report.interpretation.settled']);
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
