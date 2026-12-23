import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {seedResolutionTenant,withPlatformFixture} from './fixtures/resolution-fixture.mjs';
import {previewHoldAdvance,applyHoldAdvance,holdAdvanceState,recoverAfterResolution} from './hold-advance.mjs';
import {ledger,balances} from './ledger.mjs';
import {readAccountPolicy} from '../billing/account-quota.mjs';

const reason='历史未决额度合成用例';
const preview=(ctx,id,action='advance')=>previewHoldAdvance({...ctx,id,body:{action,reason}});
const payload=(p,action='advance')=>({action,reason,key:randomUUID(),fingerprint:p.fingerprint});
const apply=(ctx,id,body)=>applyHoldAdvance({...ctx,id,body});
const platform=(tx,{tenantId,operatorId})=>({tx,tenantId,operatorId,actorId:'synthetic-operator',
 excludeAccountIds:[operatorId],permissions:['read','adjust','resolve']});
const pg=(name,fn)=>test(name,{skip:!process.env.HUB_FIXTURE_WORKSPACE},()=>withPlatformFixture(async({transaction,load})=>{
 const stop=Error('rollback');
 const ids=[];
 await assert.rejects(transaction(async tx=>{
  const seed=async()=>{
   const f=await seedResolutionTenant(tx,{extraTokens:0n});
   ids.push(f.tenantId);
   return f;
  };
  const f=await seed();
  const Billing=load('billing/billing.service','BillingService');
  const native=new Billing({elevated:{$transaction:cb=>cb(tx)}},{});
  const resolve=(id,action='release')=>native.resolveTokenQuotaReconciliation(
   {accountId:f.operatorId,role:'platform_admin',tenantId:f.tenantId,isTenantAdmin:false},id,
   {action,reason:'合成原单独立核验通过',...(action==='settle'?{
     promptTokens:90,completionTokens:30,callCount:1,model:'deepseek-v4-pro'
    }:{})});
  await fn({ctx:platform(tx,f),f,seed,resolve});
  throw stop;
 }),e=>e===stop);
 assert.equal(await transaction(tx=>tx.tenant.count({where:{id:{in:ids}}}),{readOnly:true}),0);
}));

test('requires scoped platform permissions and server-owned amount',async()=>{
 const ctx=platform(null,{tenantId:'tenant-a',operatorId:'oper-a'});
 for(const p of ['read','adjust','resolve']){
  await assert.rejects(preview({...ctx,permissions:ctx.permissions.filter(x=>x!==p)},'row'),{status:403});
 }
 await assert.rejects(preview({...ctx,excludeAccountIds:[]},'row'),{status:403});
 await assert.rejects(previewHoldAdvance({...ctx,id:'row',body:{action:'advance',reason,amount:'100'}}),{status:400});
 await assert.rejects(apply(ctx,'row',{action:'advance',key:randomUUID(),reason}),{status:400});
});

pg('seven independent compensations can share one transaction without disturbing pending rows or daily limits',async({ctx,f,seed})=>{
 const {tx,tenantId,operatorId}=ctx;
 const other=await seed();
 await assert.rejects(preview(ctx,other.held.id),{status:404});
 await assert.rejects(preview({...ctx,operatorId:other.operatorId,excludeAccountIds:[other.operatorId]},f.held.id),{status:403});
 await assert.rejects(preview({...ctx,excludeAccountIds:[operatorId,f.user.accountId]},f.held.id),{status:403});
 await assert.rejects(preview(ctx,f.records.live.id),{status:409});
 const accountId=f.user.accountId;
 await tx.$executeRaw`INSERT INTO public.rh_account_token_policy (tenant_id,account_id,daily_limit,explicit_total)
   VALUES (${tenantId},${accountId},5,true)`;
 const rows=[f.held,f.untouched];
 for(let i=0;i<5;++i)rows.push(await tx.tokenQuotaReservation.create({data:{tenantId,accountId,status:'reconciliation_required',
  reservedTokens:BigInt(i+100),requestKey:'report-qa:'+String(i+3).repeat(64),expiresAt:new Date()}}));
 const total=rows.reduce((n,row)=>n+row.reservedTokens,0n);
 const before=await ledger(tx,tenantId),policy=await readAccountPolicy(tx,tenantId,accountId);
 const stale=payload(await preview(ctx,rows[1].id));
 for(const [n,row] of rows.entries()){
  const {id}=row;
  if(n===1)await assert.rejects(apply(ctx,id,stale),{status:409});
  if(n===6){
   await tx.account.update({where:{id:accountId},data:{status:'disabled'}});
   await assert.rejects(preview(ctx,id),{status:409});
   await tx.account.update({where:{id:accountId},data:{status:'active'}});
  }
  assert.equal(await holdAdvanceState(tx,tenantId,id),null);
  const p=await preview(ctx,id);
  const request=payload(p);
  assert.equal(p.accountLimited,true);
  assert.equal(p.amount,String(row.reservedTokens));
  assert.equal(BigInt(p.after)-BigInt(p.before),row.reservedTokens);
  const saved=await apply(ctx,id,request);
  assert.deepEqual(await apply(ctx,id,request),saved);
  await assert.rejects(apply(ctx,id,{...request,reason:'different'}),{status:409});
  await assert.rejects(apply(ctx,id,{...request,key:randomUUID()}),{status:409});
  await assert.rejects(preview(ctx,id,'recover'),{status:409});
  assert.deepEqual(await holdAdvanceState(tx,tenantId,id),{status:'advanced',amount:p.amount,accountLimited:true});
  assert.deepEqual(await tx.tokenQuotaReservation.findUnique({where:{id}}),row);
 }
 const after=await ledger(tx,tenantId);
 assert.equal(after.allocated-before.allocated,total);
 assert.equal(after.assigned-before.assigned,total);
 assert.equal(after.pending,before.pending);
 assert.equal(after.used,before.used);
 assert.equal((await tx.account.findUnique({where:{id:accountId}})).status,'active');
 assert.deepEqual(await readAccountPolicy(tx,tenantId,accountId),{...policy,version:policy.version+7});
 assert.equal(await tx.tokenQuotaGrant.count({where:{tenantId,idempotencyKey:{startsWith:'hold-advance:'}}}),14);
 assert.equal(await tx.auditLog.count({where:{tenantId,action:'hub.token.hold_advanced'}}),7);
});

pg('native settlement and release recover only their own original entries in full on a fully assigned tenant',async({ctx,f,resolve})=>{
 const {tx,tenantId}=ctx;
 const before=await ledger(tx,tenantId);
 assert.equal(balances(before).distributable,'0');
 for(const [id,action] of [[f.held.id,'release'],[f.untouched.id,'settle']]){
  assert.equal(await recoverAfterResolution({...ctx,id}),null);
  const p=await preview(ctx,id);
  await apply(ctx,id,payload(p));
  assert.equal(balances(await ledger(tx,tenantId)).distributable,'0');
  await resolve(id,action);
  await assert.rejects(recoverAfterResolution({...ctx,id,operatorId:f.admin.accountId}),{status:409});
  const result=await recoverAfterResolution({...ctx,id});
  assert.equal(result.status,'recovered');
  assert.equal(result.amount,p.amount);
  assert.equal(await recoverAfterResolution({...ctx,id}),null);
  await assert.rejects(preview(ctx,id,'recover'),{status:409});
  const state=await holdAdvanceState(tx,tenantId,id);
  assert.equal(state.status,'recovered');
  assert.equal((await tx.tokenQuotaReservation.findUnique({where:{id}})).status,action==='release'?'released':'settled');
 }
 const after=await ledger(tx,tenantId);
 assert.equal(before.allocated,after.allocated);
 assert.equal(before.assigned,after.assigned);
 assert.equal(after.used,120n);
 assert.equal(await tx.tokenQuotaGrant.count({where:{tenantId,idempotencyKey:{startsWith:'hold-recover:'}}}),4);
 assert.equal(await tx.auditLog.count({where:{tenantId,action:'hub.token.hold_recovered'}}),2);
});

pg('inherited account stays inherited, limited account with insufficient free quota waits for one safe recovery',async({ctx,f,resolve})=>{
 const {tx,tenantId}=ctx;
 const id=f.held.id,accountId=f.user.accountId;
 const move=deltaTokens=>tx.tokenQuotaGrant.create({data:{tenantId,accountId,scopeKey:accountId,deltaTokens}});
 await move(-100000n);
 const initial=await ledger(tx,tenantId);
 const limited=await preview(ctx,id);
 assert.equal(limited.accountLimited,false);
 await apply(ctx,id,payload(limited));
 const temp=await ledger(tx,tenantId);
 assert.equal(temp.assigned,0n);
 assert.equal(temp.allocated-initial.allocated,f.held.reservedTokens);
 await resolve(id);
 assert.equal((await recoverAfterResolution({...ctx,id})).status,'recovered');
 assert.equal((await ledger(tx,tenantId)).allocated,initial.allocated);
 assert.equal((await readAccountPolicy(tx,tenantId,accountId)).version,0);
 await move(100000n);
 const target=f.untouched.id;
 const p=await preview(ctx,target);
 await apply(ctx,target,payload(p));
 await resolve(target);
 // Another valid reservation consumes some of the cover before recovery.
 const extra=await tx.tokenQuotaReservation.create({data:{tenantId,accountId,requestKey:randomUUID(),
   status:'active',reservedTokens:40000n,expiresAt:new Date(Date.now()+90000)}});
 for(let i=0;i<2;i++){
  const result=await recoverAfterResolution({...ctx,id:target});
  assert.equal(result.status,'recovery_pending');
 }
 assert.equal(await tx.auditLog.count({where:{tenantId,action:'hub.token.hold_recovery_pending',target:target}}),1);
 assert.equal((await holdAdvanceState(tx,tenantId,target)).status,'recovery_pending');
 await assert.rejects(preview(ctx,target,'recover'),{status:422});
 assert.equal((await ledger(tx,tenantId)).assigned,100000n+f.untouched.reservedTokens);
 await tx.tokenQuotaReservation.update({where:{id:extra.id},data:{status:'expired'}});
 const recover=payload(await preview(ctx,target,'recover'),'recover');
 const result=await apply(ctx,target,recover);
 assert.deepEqual(await apply(ctx,target,recover),result);
 assert.equal(result.amount,p.amount);
 assert.equal((await ledger(tx,tenantId)).assigned,100000n);
 assert.equal((await holdAdvanceState(tx,tenantId,target)).status,'recovered');
});

pg('G02 settles a late complete receipt and recovers its advance exactly once',async({ctx,f})=>{
 const {protectAttempt}=await import('../billing/attempt-protection.mjs');
 const {finishAttempt,sealExecution}=await import('../billing/attempts.mjs');
 const {createHubBilling}=await import('../billing/service.mjs');
 const {tx,tenantId}=ctx;
 const {user,admin}=f;
 const {accountId,studyGroupId,researchProjectId}=user;
 const sessionId=tenantId+'-normal';
 const message=await tx.message.create({data:{tenantId,sessionId,role:'user',content:'[合成验收] 延迟凭据'}});
 const job=await tx.knowledgeChatJob.create({data:{
  tenantId,studyGroupId,researchProjectId,sessionId,accountId,roleSnapshot:'researcher',
  requestKey:randomUUID(),text:'[合成验收] 延迟凭据',payload:{syntheticOnly:true},userMessageId:message.id,
  status:'processing',executionToken:randomUUID(),workerOwner:'fixture:late',leaseExpiresAt:new Date(Date.now()+120000)
 }});
 const {id}=await tx.tokenQuotaReservation.create({data:{tenantId,accountId,
  requestKey:'chat:'+sessionId+':'+job.requestKey,reservedTokens:1000n,expiresAt:new Date(Date.now()+60000)}});
 const binding={user,tenantId,accountId,reservationId:id,attemptId:randomUUID(),jobId:job.id,sessionId,
  claim:{executionToken:job.executionToken,workerOwner:job.workerOwner},
  executionToken:job.executionToken,workerOwner:job.workerOwner,model:'deepseek-v4-pro'};
 await protectAttempt(tx,binding);
 await tx.tokenQuotaReservation.update({where:{id},data:{status:'reconciliation_required'}});
 await assert.rejects(preview(ctx,id),{status:409});
 await tx.knowledgeChatJob.update({where:{id:job.id},data:{status:'failed'}});
 const before=await ledger(tx,tenantId);
 await apply(ctx,id,payload(await preview(ctx,id)));
 await finishAttempt(tx,binding,{httpStatus:200,usage:{promptTokens:80,completionTokens:20,totalTokens:100}});
 await sealExecution(tx,binding);
 const svc=createHubBilling({scope:{allowedTenantIds:[tenantId]},transaction:fn=>fn(tx),billing:{}});
 const {canSettle,fingerprint}=await svc.detail(admin,id);
 assert.equal(canSettle,true);
 const request={requestKey:randomUUID(),action:'settle',fingerprint};
 const result=await svc.resolve(admin,id,request);
 assert.equal(result.actualTokens,100);
 assert.deepEqual(await svc.resolve(admin,id,request),result);
 assert.equal((await holdAdvanceState(tx,tenantId,id)).status,'recovered');
 const after=await ledger(tx,tenantId);
 assert.equal(after.allocated,before.allocated);
 assert.equal(after.assigned,before.assigned);
 assert.equal(after.pending,before.pending-1000n);
 assert.equal(after.used,before.used+100n);
 assert.equal(await tx.auditLog.count({where:{tenantId,target:id,action:'hub.token.hold_recovered'}}),1);
});
