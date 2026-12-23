import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {seedResolutionTenant,withPlatformFixture} from './fixtures/resolution-fixture.mjs';
import {validateStatement,registerStatement} from './provider-evidence.mjs';
import {previewResolution,confirmResolution} from './resolution.mjs';

const model='deepseek-v4-pro';
const statement=(row,charged)=>({
 id:row.id,tenantId:row.tenantId,createdAt:row.createdAt.toISOString(),provider:'deepseek',model,
 reviewer:'external.review',attestation:'CHECKED_PROVIDER_ORIGINAL',coverage:'ALL_ATTEMPTS',
 reference:'supplier-case-0001',sourceDigest:'a'.repeat(64),disposition:charged?'charged':'no_charge',
 entries:[{requestId:'response-0001',model,promptTokens:charged?7:0,completionTokens:charged?3:0,totalTokens:charged?10:0}]
});
test('provider records must match all known usage and request ids',()=>{
 const row={createdAt:new Date(),reservedTokens:10n,actualTokens:null,status:'reconciliation_required'};
 const proof={summary:{model,attempts:1},held:true,bindingOK:true,lower:7,partial:[],
  receipts:[{requestId:'response-0001',partialUsage:{promptTokens:7}}]};
 const input=statement(row,true);
 assert.equal(validateStatement(row,proof,input).totalTokens,10);
 for(const change of [{requestId:'response-1111'},{promptTokens:5,completionTokens:5},{totalTokens:3}]){
  assert.throws(()=>validateStatement(row,proof,{...input,entries:[{...input.entries[0],...change}]}),{code:'PROVIDER_INVALID'});
 }
 assert.throws(()=>validateStatement(row,proof,statement(row,false)),{code:'PROVIDER_INVALID'});
});
for(const charged of [true,false])test('independent supplier registration and '+(charged?'settlement':'release'),{skip:!process.env.HUB_FIXTURE_WORKSPACE},async()=>{
 await withPlatformFixture(async({transaction,load})=>{
  const rollback=Error('rollback');
  await assert.rejects(transaction(async tx=>{
   const {tenantId,operatorId,held,untouched,user}=await seedResolutionTenant(tx);
   const row=charged?untouched:held;
   if(charged)await tx.auditLog.create({data:{tenantId,target:row.id,accountId:user.accountId,
    action:'token_quota_reconciliation_required',meta:{reservationId:row.id,model,requestKey:row.requestKey,
    source:'report-qa',reservedAmountRetained:true,partialUsage:[]}}});
   const input=statement(row,charged);
   await assert.rejects(registerStatement(tx,tenantId,{...input,tenantId:'other'}),{code:'PROVIDER_INVALID'});
   assert.equal((await registerStatement(tx,tenantId,input)).replay,false);
   assert.equal((await registerStatement(tx,tenantId,input)).replay,true);
   await assert.rejects(registerStatement(tx,tenantId,{...input,reference:'another-ticket-123'}),{code:'PROVIDER_INVALID'});
   if(charged)await assert.rejects(registerStatement(tx,tenantId,statement(held,false)),{code:'PROVIDER_INVALID'});
   const Billing=load('billing/billing.service','BillingService');
   const billing=new Billing({elevated:{$transaction:fn=>fn(tx)}},{});
   const ctx={tx,tenantId,actorId:'checker',permissions:['read','adjust','resolve'],operatorId,excludeAccountIds:[operatorId],billing,id:row.id};
   assert.equal((await previewResolution({...ctx,actorId:input.reviewer})).fingerprint,null);
   assert.equal((await previewResolution({...ctx,excludeAccountIds:[operatorId,user.accountId]})).fingerprint,null);
   const p=await previewResolution(ctx);
   assert.equal(p.provider.state,charged?'verified_charge':'verified_no_charge');
   const body={key:randomUUID(),action:charged?'settle':'release',fingerprint:p.fingerprint,...charged?{}:{evidence:input.reference}};
   const result=await confirmResolution({...ctx,body});
   assert.equal(result.amount,charged?'10':String(row.reservedTokens));
   assert.equal((await previewResolution(ctx)).fingerprint,null);
   throw rollback;
  }),err=>err===rollback);
 });
});
