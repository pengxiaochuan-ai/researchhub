import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {seedResolutionTenant,withPlatformFixture} from './fixtures/resolution-fixture.mjs';
import {createHubBilling} from '../billing/service.mjs';
import {tenantService} from './tenant.mjs';
import {listReconciliations,previewResolution,confirmResolution} from './resolution.mjs';

test('synthetic rollback: G02, platform settlement and native single release share one ledger',
 {skip:!process.env.HUB_FIXTURE_WORKSPACE},async()=>withPlatformFixture(async({transaction:run,load})=>{
 const BillingService=load('billing/billing.service','BillingService');
 const rollback=Error('rollback synthetic data');
 let created;
 await assert.rejects(run(async tx=>{
  const transaction=cb=>cb(tx);
  const {tenantId,user,admin,records,held,untouched,operatorId}=await seedResolutionTenant(tx);
  const other=await seedResolutionTenant(tx,{name:'乙'});
  created=[tenantId,other.tenantId];
  const billing=new BillingService({elevated:{$transaction:transaction}},{});
  const g02=createHubBilling({scope:{allowedTenantIds:[tenantId]},transaction,billing});
  const input={tx,tenantId,billing,operatorId,excludeAccountIds:[operatorId]};
  const preview=(id,patch={})=>previewResolution({...input,id,...patch});
  const confirm=(id,body,patch={})=>confirmResolution({...input,id,body,...patch});
  await assert.rejects(preview(other.held.id),{status:404});
  await assert.rejects(preview(held.id,{operatorId:other.operatorId}),{status:403});
  const all=await listReconciliations(input);
  assert.equal(all.total,7);
  assert.equal(all.items.filter(i=>i.canRelease).length,1);
  assert.equal(all.items.filter(i=>i.canSettle).length,3);
  assert.doesNotMatch(JSON.stringify(all),/fingerprint|attemptId|requestKey|合成验收|@synthetic|report-qa:/);
  assert.ok(!JSON.stringify(all).includes(user.accountId));
  const page=await listReconciliations({...input,query:{offset:2,limit:2}});
  assert.deepEqual(page.items,all.items.slice(2,4));
  for(const operatorId of [admin.accountId,user.accountId]){
   await assert.rejects(preview(held.id,{operatorId}),{status:403});
  }
  assert.equal((await preview(held.id,{excludeAccountIds:[operatorId,user.accountId]})).canRelease,false);
  assert.equal((await preview(held.id,{excludeAccountIds:[]})).canRelease,false);
  assert.equal((await preview(records.live.id)).canSettle,false);
  assert.equal((await preview(records.unknown.id)).canSettle,false);
  assert.equal((await preview(untouched.id)).canRelease,false);
  assert.equal((await g02.detail(admin,held.id)).canRelease,false);
  const noCharge=await preview(held.id);
  const release={key:randomUUID(),action:'release',evidence:'synthetic-confirmation-001',fingerprint:noCharge.fingerprint};
  await assert.rejects(confirm(held.id,{...release,evidence:''}),{status:422});
  await assert.rejects(confirm(held.id,{...release,amount:0}),{status:422});
  await assert.rejects(confirm(held.id,release,{excludeAccountIds:[operatorId,user.accountId]}),{status:409});
  await assert.rejects(confirm(untouched.id,release),{status:409});
  assert.equal((await confirm(held.id,release)).amount,'8480');
  await assert.rejects(confirm(held.id,release),{status:409});
  assert.equal((await g02.detail(admin,held.id)).status,'released');
  assert.equal(await tx.usageRecord.count({where:{tenantId}}),0);

  const id=records.normal.id;
  const g02Preview=await g02.detail(admin,id);
  const complete=await preview(id);
  assert.equal(complete.actual,'120');
  const settle={key:randomUUID(),action:'settle',fingerprint:complete.fingerprint,evidence:''};
  await assert.rejects(confirm(id,{...settle,actual:'321'}),{status:422});
  await assert.rejects(confirm(id,{...settle,fingerprint:'3'.repeat(64)}),{status:409});
  assert.equal((await confirm(id,settle)).amount,'120');
  await assert.rejects(g02.resolve(admin,id,{requestKey:randomUUID(),action:'settle',fingerprint:g02Preview.fingerprint}),{status:409});
  assert.equal((await g02.detail(admin,id)).actualTokens,'120');
  assert.equal(await tx.usageRecord.count({where:{tenantId}}),1);
  assert.equal((await listReconciliations(input)).total,5);
  const g02First=records.concurrent.id;
  const old=await preview(g02First);
  const {fingerprint}=await g02.detail(admin,g02First);
  await g02.resolve(admin,g02First,{requestKey:randomUUID(),action:'settle',fingerprint});
  await assert.rejects(confirm(g02First,{...settle,key:randomUUID(),fingerprint:old.fingerprint}),{status:409});
  assert.equal(await tx.usageRecord.count({where:{tenantId}}),2);
  assert.equal(await tx.auditLog.count({where:{tenantId,accountId:operatorId,action:{in:['hub.token.reconciled','token_quota_reconciliation_released']}}}),2);
  assert.deepEqual(await tx.tokenQuotaReservation.findUnique({where:{id:untouched.id}}),untouched);
  throw rollback;
 }),e=>e===rollback);
 await run(async tx=>assert.equal(await tx.tenant.count({where:{id:{in:created}}}),0),{readOnly:true});
}));

test('platform transaction: confirm, replay, recovery, permission loss and matching audit',
 {skip:!process.env.HUB_FIXTURE_WORKSPACE},async()=>withPlatformFixture(async({transaction,load})=>{
 const Billing=load('billing/billing.service','BillingService');
 const rollback=Error('rollback platform receipts');
 let created;
 await assert.rejects(transaction(async tx=>{
  const {tenantId,operatorId,held,records}=await seedResolutionTenant(tx);
  created=tenantId;
  const grant={id:tenantId,operatorId,permissions:['read','resolve'],excludeAccountIds:[operatorId]};
  const actor={id:'synthetic-person',tenants:[grant]};
  const readOnly={...actor,tenants:[{...grant,permissions:['read']}]};
  const service=tenantService({tenantId,transaction:cb=>cb(tx),Billing});
  const run=(op,id,body={},who=actor,recheck=who)=>service(who,{
   tenantId,op,id,body,query:{limit:20,offset:0}
  },async()=>recheck);
  const safe=await run('previewResolution',held.id,{},readOnly);
  assert.equal(safe.canRelease,false);
  assert.ok(!safe.fingerprint);
  const pending=await run('pending');
  assert.equal(pending.total,7);
  const before=await run('summary');
  assert.equal(before.pendingCount,7);
  for(const [id,action,amount] of [[held.id,'release','8480'],[records.normal.id,'settle','120']]){
   const {fingerprint}=await run('previewResolution',id);
   const body={key:randomUUID(),action,fingerprint,evidence:action==='release'?'synthetic-billing-proof':''};
   await assert.rejects(run('resolve',id,body,readOnly),{status:403});
   await assert.rejects(run('resolve',id,body,actor,readOnly),{status:403});
   const committed=await run('resolve',id,body);
   assert.equal(committed.status,'completed');
   assert.equal(committed.amount,amount);
   assert.equal(BigInt(committed.after)-BigInt(committed.before),action==='release'?8480n:12168n);
   assert.deepEqual(await run('receipt',body.key),committed);
   assert.deepEqual(await run('resolve',id,body),committed);
   await assert.rejects(run('resolve',id,{...body,evidence:'changed-receipt'}),{status:409});
   await assert.rejects(run('resolve',id,{...body,key:randomUUID()}),{status:409});
   await assert.rejects(run('receipt',body.key,{},{...actor,id:'foreign-person'}),{status:403});
  }
  const after=await run('summary');
  assert.equal(after.pendingCount,5);
  assert.equal(after.used,'120');
  assert.equal(after.allocated,before.allocated);
  assert.equal(after.distributable,before.distributable);
  assert.equal(after.reclaimable,before.reclaimable);
  const journal=await run('records');
  const decisions=journal.items.filter(e=>e.kind==='audit');
  assert.equal(decisions.length,2);
  assert.ok(decisions.some(r=>r.evidence==='synthetic-billing-proof'&&r.amount==='8480'));
  const mask=pending.items.find(r=>r.id===held.id).account;
  assert.equal(journal.items.find(e=>e.kind==='usage'&&e.id===held.id).account,mask);
  throw rollback;
 }),e=>e===rollback);
 await transaction(async tx=>assert.equal(await tx.tenant.count({where:{id:created}}),0),{readOnly:true});
}));
