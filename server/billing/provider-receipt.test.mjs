import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {providerReceipt,checkRecentHolds} from './provider-receipt.mjs';
import {PROTECTED_EXPIRY} from './attempt-protection.mjs';
import {withPlatformFixture} from '../platform/fixtures/resolution-fixture.mjs';

test('provider metadata is allowlisted; partial or malformed counters never authorize a debit',()=>{
 const response=new Response('',{headers:{'x-request-id':'req_123456','authorization':'sensitive','x-unrelated':'private'}});
 const body={id:'resp-123456',model:'deepseek-v4-pro',choices:[{message:'sensitive'}],usage:{prompt_tokens:11,completion_tokens:4,total_tokens:15}};
 const good=providerReceipt(response,body);
 assert.equal(good.state,'complete');
 assert.equal(good.requestId,'req_123456');assert.equal(good.responseId,body.id);
 assert.equal(good.usage.totalTokens,15);
 assert.doesNotMatch(JSON.stringify(good),/sensitive|private|choices/);
 for(const usage of [{prompt_tokens:11},{...body.usage,total_tokens:14},{...body.usage,prompt_cache_hit_tokens:12}]){
  const partial=providerReceipt(response,{...body,usage});
  assert.equal(partial.state,'partial');
  assert.equal(partial.usage,null);
  assert.equal(partial.partialUsage.promptTokens,11);
 }
 const bad=providerReceipt({status:402,headers:new Headers({'x-request-id':'sk-not-a-reference'})},{id:'not an id',model:'echoed input'});
 assert.equal(bad.responseId,null);assert.equal(bad.requestId,null);assert.equal(bad.model,null);
 assert.equal(bad.usage,null);assert.equal(bad.state,'unknown');
 assert.equal(providerReceipt({status:200,redirected:true},body).usage,null);
});

test('protected reports retain native accounting and recent holds are scoped and expire',
 {skip:!process.env.HUB_FIXTURE_WORKSPACE},async()=>withPlatformFixture(async({transaction,load})=>{
 const Billing=load('billing/billing.service','BillingService');
 const sentinel=Error('rollback provider tests');
 const tenantId='rh-provider-'+randomUUID(),accountId=tenantId+'-owner';
 await assert.rejects(transaction(async tx=>{
  await tx.tenant.create({data:{id:tenantId,slug:tenantId,name:'合成供应商回执测试'}});
  await tx.account.create({data:{id:accountId,tenantId,username:'receipt@synthetic.invalid',displayName:'测试',passwordHash:'disabled',role:'researcher'}});
  const user={tenantId,accountId};
  const now=Date.now();
  const billing=new Billing({elevated:{$transaction:fn=>fn(tx)}},{});
  const add=async(i,minutes)=>tx.tokenQuotaReservation.create({data:{
   ...user,requestKey:'report-qa:'+i,status:'active',reservedTokens:2000n,
   expiresAt:PROTECTED_EXPIRY,createdAt:new Date(now-minutes*60000)
  }});
  const check=(key='report-qa:next',time=now)=>checkRecentHolds(tx,user,key,time);
  for(const i of [1,2]){
   const r=await add(i,3-i);
   await billing.holdTokenQuotaForReconciliation(user,r.id,{source:'report-qa',requestKey:r.requestKey,reason:'合成对账测试'});
  }
  await assert.rejects(check(),{code:'HUB_TOKEN_RECONCILIATION_PENDING'});
  await check('chat:other:next');await check('report-qa:1');
  await check('report-qa:next',now+11*60000);
  const settled=await add('settled',0);
  await billing.settleTokenQuotaInTransaction(tx,user,settled.id,25,false);
  await assert.rejects(billing.settleTokenQuotaInTransaction(tx,user,settled.id,25,false));
  await check();
  const after=await tx.tokenQuotaReservation.findUnique({where:{id:settled.id}});
  assert.equal(after.status,'settled');assert.equal(after.actualTokens,25n);
  throw sentinel;
 }),e=>e===sentinel);
 assert.equal(await transaction(tx=>tx.tenant.count({where:{id:tenantId}}),{readOnly:true}),0);
}));

test('the same provider response cannot be billed as two attempts in a single execution',async()=>{
 const {verifiedUsage}=await import('./attempts.mjs');
 const binding={tenantId:'t',accountId:'a',reservationId:'r',jobId:'j',sessionId:'s',executionToken:'e',workerOwner:'w'};
 const event=(action,extra)=>({action:'hub.token.'+action,meta:{schema:'rh-token-attempt.v1',...binding,model:'deepseek-v4-pro',...extra}});
 const pair=(attemptId,id)=>{
  const provider=providerReceipt(new Response(),{id,usage:{prompt_tokens:3,completion_tokens:7,total_tokens:10}});
  return [event('attempt.started',{attemptId}),event('attempt.completed',{attemptId,httpStatus:200,usage:provider.usage,providerReceipt:provider})];
 };
 const seal=event('execution.sealed',{attemptIds:['a1','a2']});
 const check=id=>verifiedUsage([...pair('a1','resp-123456'),...pair('a2',id),seal],binding);
 assert.equal(check('resp-123456'),null);assert.equal(check('resp-456789').totalTokens,20);
});
