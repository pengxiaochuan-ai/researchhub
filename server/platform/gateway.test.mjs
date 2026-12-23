import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {gateway} from './gateway.mjs';
import {balances} from './ledger.mjs';
import {createLinks} from './links.mjs';
import {tenantService} from './tenant.mjs';
import {seedResolutionTenant,withPlatformFixture} from './fixtures/resolution-fixture.mjs';
import {createHubBilling} from '../billing/service.mjs';
import {createRuntimeQuotaReader} from '../research-runtime/billing-quota.mjs';
import {installAccountQuota} from '../billing/account-quota.mjs';

test('inherited spending and explicit account entitlements both constrain reclaim',()=>{
  const row={allocated:100000n,assigned:90000n,used:30000n,active:4000n,pending:6000n,count:2n,protected:55000n};
  assert.deepEqual(balances(row),{allocated:'100000',assigned:'90000',remaining:'60000',distributable:'10000',
    reclaimable:'5000',used:'30000',active:'4000',pending:'6000',pendingCount:2,reserved:'10000',overused:'0'});
  assert.equal(balances(row,-5000n).reclaimable,'0');
  assert.equal(balances({...row,invalid:true}).reclaimable,'0');
  assert.equal(balances({...row,assigned:100000n}).reclaimable,'0');
  assert.equal(balances({...row,used:100000n}).overused,'10000');
});

test('only registered tenants, no mutation by GET, errors retain partial coverage',async()=>{
  const actor={id:'synthetic',tenants:['a','b'].map(id=>({id,permissions:['read']}))};
  const send=async cmd=>{ if(cmd.tenantId==='b')throw Error();return {id:'a',total:1,items:[{time:'2026',id:'synthetic'}]}; };
  const call=(path,method='GET',query={})=>gateway({actor,send,method,path,query});
  assert.equal((await call('/tenants')).items[1].unavailable,true);
  assert.deepEqual((await call('/records')).unavailable,['b']);
  await assert.rejects(call('/tenants/a/adjustments/confirm'),{status:404});
  await assert.rejects(call('/tenants/a/adjustments/confirm','POST'),{status:403});
  await assert.rejects(call('/tenants/a/reconciliations/b/confirm','POST'),{status:403});
  await assert.rejects(call('/records','GET',{tenantId:'c'}),{status:403});
  await assert.rejects(call('/tenants/a','GET',{origin:'x'}),{status:400});
  await assert.rejects(call('/tenants/c'),{status:403});
});

test('tenant link accepts only a fresh request bound to both sides of the grant',async()=>{
  const key=randomBytes(32).toString('hex'), origin='https://example.invalid';
  const grant={id:'b',operatorId:'p1',permissions:['read','adjust']};
  const actor={id:'operator',tenants:[grant]};
  const load=()=>({outgoing:[{tenantId:'b',origin,key}],
    incoming:{key,actors:[{...grant,actorId:'operator',permissions:['read']}]}});
  let submitted;
  const receiver=createLinks({load,localTenant:'b',localRun:async (who,cmd,again)=>{
    assert.deepEqual(who,await again());
    assert.deepEqual(who.tenants[0].permissions,['read']);
    return {id:cmd.tenantId};
  }});
  const source=createLinks({load,send:async(url,options)=>{
    assert.equal(url,origin+'/api/platform/tenant-meter');
    assert.equal(options.redirect,'error');
    submitted=JSON.parse(options.body);
    return Response.json(await receiver.receive(submitted));
  }});
  assert.deepEqual(await source.forward(actor,{tenantId:'b',op:'summary'}),{id:'b'});
  await assert.rejects(receiver.receive(submitted),{status:403});
  submitted.packet.actorId='changed';
  await assert.rejects(receiver.receive(submitted),{status:403});
});

test('two live synthetic PG ledgers: scoped summary, preview, idempotence, G02 quotas, daily caps, real reservation, rollback',
 {skip:!process.env.HUB_FIXTURE_WORKSPACE},async()=>withPlatformFixture(async({transaction:run,load})=>{
  const Billing=load('billing/billing.service','BillingService');
  const rollback=Error('intentional rollback');
  let ids;
  await assert.rejects(run(async tx=>{
    const first=await seedResolutionTenant(tx,{name:'甲'});
    const second=await seedResolutionTenant(tx,{name:'乙'});
    ids=[first.tenantId,second.tenantId];
    const actor={id:'operator',tenants:[first,second].map(f=>({id:f.tenantId,operatorId:f.operatorId,permissions:['read','adjust']}))};
    const transaction=fn=>fn(tx);
    const services=ids.map(tenantId=>tenantService({tenantId,transaction,Billing}));
    const send=command=>services[ids.indexOf(command.tenantId)](actor,command,async()=>actor);
    const call=(path,body,query)=>gateway({actor,send,method:body?'POST':'GET',path,body,query});
    const list=async()=> (await call('/tenants')).items;
    const a=ids[0],b=ids[1];
    const [initial,other]=await list();
    assert.equal(initial.reclaimable,'20000');
    const input={amount:'12500',action:'grant',reason:'合成验收'};
    const route='/tenants/'+a+'/adjustments/';
    const preview=await call(route+'preview',input);
    assert.equal(preview.after.allocated,'132500');
    const confirm={...input,key:randomUUID(),fingerprint:preview.fingerprint};
    const saved=await call(route+'confirm',confirm);
    assert.deepEqual(await call(route+'confirm',confirm),saved);
    assert.deepEqual(await call('/operations/'+confirm.key,undefined,{tenantId:a}),saved);
    await assert.rejects(call('/operations/'+confirm.key,undefined,{tenantId:b}),{status:404});
    await assert.rejects(call(route+'confirm',{...confirm,amount:'2'}),{status:409});
    await assert.rejects(call(route+'confirm',{...confirm,key:randomUUID()}),{status:409});
    await assert.rejects(call(route+'preview',{...input,amount:'32501',action:'reclaim'}),{status:422});
    await assert.rejects(call(route+'preview',{...input,operatorId:'fake'}),{status:400});
    const g02=createHubBilling({scope:{allowedTenantIds:[a]},transaction,billing:createRuntimeQuotaReader({load,accountPolicy:true})});
    const admin=first.admin;
    const current=()=>g02.accountQuota(admin,admin.accountId);
    const update=async(action,tokens)=>g02.updateAccountQuota(admin,admin.accountId,{
      expectedVersion:(await current()).version,requestKey:randomUUID(),reason:'合成联动核对',action,tokens});
    assert.equal((await current()).distributable,'32500');
    const stale=await call(route+'preview',{...input,action:'reclaim'});
    await update('grant','12500');
    await assert.rejects(call(route+'confirm',{...confirm,action:'reclaim',key:randomUUID(),fingerprint:stale.fingerprint}),{status:409});
    const native=installAccountQuota(new Billing({elevated:{$transaction:transaction}},{}));
    await update('daily','0');
    await assert.rejects(native.reserveTokenQuota(admin,8,randomUUID()),e=>e.status===402||e.status===403||e.status===429||e.status===400);
    await update('daily',null);
    const held=await native.reserveTokenQuota(admin,8,randomUUID());
    assert.ok(held.id);
    await assert.rejects(update('reclaim','12500'),{status:422});
    await tx.tokenQuotaReservation.update({where:{id:held.id},data:{status:'released',actualTokens:0n,settledAt:new Date()}});
    await update('reclaim','12500');
    const last=await call(route+'preview',{...input,action:'reclaim'});
    await call(route+'confirm',{...confirm,action:'reclaim',key:randomUUID(),fingerprint:last.fingerprint});
    const [end,untouched]=await list();
    for(const field of ['remaining','allocated','reclaimable','assigned','pending','used']){
      assert.equal(end[field],initial[field]);
      assert.equal(untouched[field],other[field]);
    }
    assert.equal((await call('/records',undefined,{kind:'audit',actor:actor.id,q:'合成验收'})).total,2);
    assert.equal((await call('/reconciliations')).total,14);
    assert.equal((await call('/records',undefined,{kind:'quota',tenantId:b})).total,3);
    throw rollback;
  }),e=>e===rollback);
  assert.equal(await run(tx=>tx.tenant.count({where:{id:{in:ids}}})),0);
}));
