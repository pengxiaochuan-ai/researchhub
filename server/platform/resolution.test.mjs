import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {confirmResolution,listReconciliations,previewResolution} from './resolution.mjs';

function setup(){
 const tenantId='tenant',accountId='private-account',operatorId='operator',id='record';
 const row={id,tenantId,accountId,createdAt:new Date(0),reservedTokens:8500n,actualTokens:null,usedMock:false,
  status:'reconciliation_required',requestKey:'report-qa:'+'a'.repeat(64),settledAt:null,reconciliationUsageRecordId:null};
 const event={tenantId,accountId,studyGroupId:'restricted-group',researchProjectId:'restricted-study',target:'restricted-report'};
 const common={model:'deepseek-v4-pro',reservationId:id};
 const start={...event,id:'start',action:'hub.report.interpretation.started',createdAt:new Date(1),
  meta:{...common,version:1,requestProof:'1'.repeat(64),bindingHash:'2'.repeat(64),inputHash:'3'.repeat(64)}};
 const hold={...event,id:'hold',action:'token_quota_reconciliation_required',createdAt:new Date(2),
  meta:{...common,requestKey:row.requestKey,source:'report-qa',reservedAmountRetained:true,partialUsage:[],
   reason:'报告解读用量待核对 '+JSON.stringify({stage:'headers',httpStatus:402,firstResponseMs:20,providerMs:30,preflightMs:2})}};
 const events=[start,hold];
 const tx={
  $executeRaw:async()=>0,$queryRaw:async()=>[{id}],
  account:{findFirst:async({where})=>where.tenantId===tenantId&&where.id===operatorId?{
   id:operatorId,tenantId,role:'platform_admin',isTenantAdmin:false
  }:null},
  tokenQuotaReservation:{findFirst:async({where})=>where.id===id&&where.tenantId===tenantId?row:null},
  usageRecord:{findMany:async()=>[]},
  auditLog:{findMany:async()=>events,count:async()=>1}
 };
 const billing={resolveTokenQuotaReconciliation:async()=>assert.fail('unexpected billing call')};
 const ctx={tx,billing,tenantId,id,operatorId,excludeAccountIds:[operatorId]};
 return {ctx,row,start,hold,events,tx};
}

test('only the reservation summary and masked identifier leave the tenant',async()=>{
 const {ctx}=setup(),view=await previewResolution(ctx);
 assert.equal(view.canRelease,true);
 assert.equal(view.canSettle,false);
 assert.equal(view.reserved,'8500');
 assert.doesNotMatch(JSON.stringify(view),/private-account|restricted-|report-qa:|bindingHash|requestProof|attemptId/);
 await assert.rejects(previewResolution({...ctx,id:'other'}),{status:404});
 await assert.rejects(previewResolution({...ctx,tenantId:'other'}),{status:403});
 for(const query of [{offset:-1},{limit:200},{limit:0},{limit:1.2}]){
  await assert.rejects(listReconciliations({...ctx,query}),{status:422});
 }
});

for(const [reason,mutate] of Object.entries({
 'unverified identity mapping':({ctx})=>delete ctx.excludeAccountIds,
 'linked identity':({ctx,row})=>ctx.excludeAccountIds.push(row.accountId),
 'partial usage':({hold})=>hold.meta.partialUsage.push({totalTokens:8}),
 'extra request':({tx})=>tx.auditLog.count=async()=>2,
 'provider usage found':({tx})=>tx.usageRecord.findMany=async()=>[{id:'usage'}],
 'cross-tenant receipt':({start})=>start.tenantId='foreign',
 'timeout':({hold})=>hold.meta.reason='请求超时',
 'status without header evidence':({hold})=>hold.meta.reason='HTTP 402',
 '503':({hold})=>hold.meta.reason=hold.meta.reason.replace('402','503'),
 'mock':({row})=>row.usedMock=true,
 'already processed':({row})=>row.status='released',
 'missing event':({events})=>events.pop(),
 'different caller':({hold})=>hold.accountId='other',
 'unknown workflow':({row})=>row.requestKey='other:task',
})){
 test('lock-time recheck stops release on '+reason,async()=>{
  const fixture=setup(),{ctx}=fixture;
  const {fingerprint}=await previewResolution(ctx);
  mutate(fixture);
  const updated=await previewResolution(ctx);
  assert.equal(updated.canSettle,false);
  assert.equal(updated.canRelease,false);
  await assert.rejects(confirmResolution({...ctx,body:{
   key:randomUUID(),fingerprint,action:'release',evidence:'synthetic-not-billed'
  }}),{status:409});
 });
}

test('fresh version, valid evidence and exact operation fields are required',async()=>{
 const {ctx,start,tx}=setup();
 const {fingerprint}=await previewResolution(ctx);
 const input={key:randomUUID(),action:'release',fingerprint,evidence:'synthetic-not-billed'};
 for(const patch of [{amount:'123'},{evidence:''},{evidence:'short'},{action:'settle'},{key:'bad'}]){
  await assert.rejects(confirmResolution({...ctx,body:{...input,...patch}}),{status:422});
 }
 await assert.rejects(confirmResolution({...ctx,actorId:'other-person',body:input}),{status:409});
 start.meta.version++;
 assert.equal((await previewResolution(ctx)).canRelease,true);
 await assert.rejects(confirmResolution({...ctx,body:input}),{status:409});
 tx.usageRecord.findMany=async()=>{throw Error('storage unavailable');};
 await assert.rejects(previewResolution(ctx),/storage unavailable/);
});
