import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {featureController,withFeatureFlowFixture} from './feature-flow-fixture.mjs';
import {approveNewAnalysisFixtureAccount} from './analysis-admission-fixture.mjs';
import {validFeatureView} from '../../src/feature-pairs.js';

const write='analysisFeatureWrite',read='analysisFeatureList';
const status=code=>e=>e.getStatus?.()===code;
const reason='核对合成校准参数与来源';
const change=(action,p)=>({action,reason,requestKey:'check-27-'+action,planId:p.id,version:p.version});
function validate(view,f,actor){
 assert.equal(validFeatureView(view,{accountId:actor.accountId,studyId:f.studyId}),true);
 assert.doesNotMatch(JSON.stringify(view),/storage_?key|attachmentId|sessionId|mediaId|sourcePath/i);
 return view.plans[0];
}

for(const faults of [false,true]){
 test('formal feature release through Nest and PG with '+(faults?'incomparable, failed and changed sources':'normal measurements, missingness and revocation'),async()=>{
  await withFeatureFlowFixture(async f=>{
   const {owner,admin,definition,id,tx,storage}=f;
   const api=await featureController(f);
   const submit={action:'submit',requestKey:'check-27-submit',definition,protocolVersionId:id.protocol,reason};
   const get=(user,key)=>api(user,read,undefined,key?{requestKey:key}:{});
   const send=async(user,cmd)=>{
    const v=await api(user,write,cmd);
    assert.equal(v.receipt.action,cmd.action);
    return validate(v,f,user);
   };
   if(!faults){
    await assert.rejects(api(owner,write,submit,{},'https://example.invalid'),status(403));
    await assert.rejects(api(owner,write,{...submit,approvalId:'forged'}),status(400));
    await assert.rejects(api(owner,write,{...submit,definition:{...definition,visits:[...definition.visits].reverse()}}),status(409));
   }
   const pending=await send(owner,submit);
   assert.equal(pending.status,'submitted');
   assert.equal(pending.inventory.length,14);
   if(!faults){
    assert.equal((await send(owner,submit)).id,pending.id);
    await assert.rejects(api(owner,write,{...submit,reason:'其他原因'}),status(409));
    await assert.rejects(api(owner,write,{...submit,requestKey:'check-27-duplicate'}),status(409));
    await assert.rejects(api(owner,write,change('approve',pending)),status(403));
    assert.equal((await get(admin,submit.requestKey)).receipt,null);
    assert.equal((await get(owner,submit.requestKey)).receipt.planId,pending.id);
   }
   const reviewed=validate(await get(admin),f,admin);
   assert.deepEqual(reviewed.subjectCodes,f.subjects.map(s=>s.subjectCode));
   assert.equal((await get(admin)).canSubmit,false);
   const approved=await send(admin,change('approve',pending));
   assert.equal(approved.status,'approved');
   const extract=change('extract',approved);
   const original=storage.getStream;
   let reads=0;
   if(!faults){
    await assert.rejects(api(owner,write,change('extract',pending)),status(409));
    await assert.rejects(api(admin,write,extract),status(403));
    const stat=storage.statObject;
    storage.statObject=async()=>{throw Error('temporary')};
    await assert.rejects(get(owner),status(503));
    storage.statObject=async()=>{throw Object.assign(Error(),{code:'NoSuchKey'})};
    assert.equal((await get(owner)).plans[0].status,'stale');
    storage.statObject=stat;
    storage.getStream=async()=>Readable.from([Buffer.from('changed')]);
    await assert.rejects(api(owner,write,extract),status(409));
    storage.getStream=async()=>{throw Error('temporary')};
    await assert.rejects(api(owner,write,extract),status(503));
    storage.getStream=original;
    assert.equal((await get(owner,extract.requestKey)).receipt,null);
   }
   storage.getStream=async key=>{reads++;return original(key)};
   const extracted=await send(owner,extract);
   assert.equal(extracted.status,'extracted');
   assert.equal(extracted.projection,undefined);
   if(!faults){
    assert.equal(reads,14);
    assert.equal((await send(owner,extract)).version,3);
    assert.equal(reads,14);
    await assert.rejects(api(owner,write,change('release',extracted)),status(403));
    await assert.rejects(api(owner,write,change('pair',extracted)),status(403));
    for(const item of extracted.inventory){
     const expected=f.registrations.find(r=>r.registrationId===item.registrationId).expected;
     assert.equal(item.receipt.state,'measured');
     assert.ok(Math.abs(item.receipt.value-expected)<=(item.modality==='eeg'?1e-5:0));
    }
   }
   if(faults){
    // An additional study-side archive at review time, without exposing
    // the private chat of the submitting account to the reviewer.
    await tx.$executeRawUnsafe('SAVEPOINT new_registration');
    const ref=f.registrations[0];
    await tx.modalityFile.create({data:{tenantId:id.tenant,subjectId:ref.subjectId,subjectVisitId:ref.visitId,modality:ref.modality,
     kind:'raw',storageKey:f.prefix+'-extra',filename:'duplicate.png',status:'needs_review',createdBy:owner.accountId,
     meta:{hubMediaIngest:{id:'extra'}}}});
    await assert.rejects(api(admin,write,change('release',extracted)),status(409));
    await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT new_registration');
   }
   const released=await send(admin,change('release',extracted));
   assert.equal(released.status,'released');
   assert.equal(released.projection,undefined);
   const paired=await send(owner,change('pair',released));
   const {results,counts,complete,sourceHash}=paired.projection;
   assert.equal(complete,1);
   assert.deepEqual([counts.tongue.paired,counts.audio.paired,counts.eeg.paired],faults?[1,1,1]:[2,2,1]);
   assert.equal(results[0].tongue.difference,22);
   assert.equal(results[0].audio.difference,50);
   assert.ok(Math.abs(results[0].eeg.difference-10)<1e-5);
   assert.equal(results[1].eeg.status,'missing_file');
   if(faults){
    assert.equal(results[1].tongue.status,'incomparable');
    assert.equal(results[1].audio.status,'failed');
    for(const k of ['tongue','audio'])assert.equal(results[1][k].difference,undefined);
   }else{
    assert.equal(results[1].tongue.difference,-8);
    assert.equal(results[1].audio.difference,40);
   }
   for(const k of ['tongue','audio','eeg'])assert.equal(results[2][k].status,'missing_visit');
   assert.equal((await get(owner)).plans[0].projection.sourceHash,sourceHash);
   assert.equal((await get(admin)).plans[0].projection,undefined);
   const events=await tx.auditLog.count({where:{tenantId:id.tenant,action:{startsWith:'researchhub.feature.'}}});
   assert.equal(events,47);
   console.log(JSON.stringify({faults,events,counts,complete,results,sourceHash}));
   if(faults){
    await tx.modalityFile.update({where:{id:f.registrations[0].fileId},data:{deletedAt:new Date()}});
    for(const user of [owner,admin]){
     const stale=validate(await get(user),f,user);
     assert.equal(stale.status,'stale');assert.equal(stale.projection,undefined);
     assert.equal(stale.inventory.length,0);
    }
   }else{
    const revoked=await send(admin,change('revoke',paired));
    assert.equal(revoked.status,'revoked');
    const recheck=validate(await get(owner,'check-27-pair'),f,owner);
    assert.equal(recheck.status,'revoked');assert.equal(recheck.projection,undefined);
    assert.deepEqual(recheck.inventory,[]);
    const again=await send(owner,{...submit,requestKey:'check-27-reapply'});
    assert.notEqual(again.id,pending.id);
    assert.equal((await send(admin,change('reject',again))).status,'rejected');
   }
  },{faults});
 });
}


test('bound personnel retain independent decisions and lose access when either grant ceases',async()=>{
 await withFeatureFlowFixture(async f=>{
  const {tx,id,owner,admin,definition}=f,api=await featureController(f);
  const get=user=>api(user,read,undefined,{});
  const send=async(user,cmd)=>validate(await api(user,write,cmd),f,user);
  // Only these new synthetic rows are changed, in the guard's rollback transaction.
  // Every read and command still executes under the application role.
  async function fixtureChange(fn){
   await tx.$executeRawUnsafe('RESET ROLE');
   try{return await fn();}
   finally{await tx.$executeRawUnsafe('SET LOCAL ROLE aisci_app');}
  }
  const other=await fixtureChange(async()=>{
   const a=await tx.account.create({data:{tenantId:id.tenant,username:'other-reviewer',displayName:'另一名合成管理员',
    passwordHash:'synthetic-test-only',role:'tenant_admin',isTenantAdmin:true}});
   await approveNewAnalysisFixtureAccount(tx,{...f,user:admin},a.id);
   return {...admin,accountId:a.id,authVersion:a.authVersion};
  });
  async function withoutAccess(mutation,run){
   await tx.$executeRawUnsafe('SAVEPOINT temporarily_disabled');
   await fixtureChange(mutation);
   try{await run();}
   finally{await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT temporarily_disabled');}
  }
  const noReviewer=()=>tx.account.update({where:{id:admin.accountId},data:{status:'disabled'}});
  const noCollector=async()=>{
   const {count}=await tx.agentAccess.updateMany({where:{tenantId:id.tenant,accountId:owner.accountId},data:{enabled:false}});
   assert.equal(count,1);
  };
  assert.equal((await get(owner)).featureAssignment,'collector');
  assert.equal((await get(admin)).featureAssignment,'reviewer');
  const pending=await send(owner,{action:'submit',requestKey:'check-bound-submit',definition,protocolVersionId:id.protocol,reason});
  assert.equal((await get(other)).featureAssignment,'other');
  for(const wrong of [owner,other])await assert.rejects(send(wrong,change('approve',pending)),status(403));
  await withoutAccess(noCollector,async()=>{
   const v=await get(admin);
   assert.equal(v.featureAssignment,'blocked');
   assert.deepEqual(v.plans[0].inventory,[]);
   await assert.rejects(send(admin,change('approve',pending)),status(403));
  });
  const approved=await send(admin,change('approve',pending));
  await withoutAccess(noReviewer,async()=>{
   assert.equal((await get(owner)).featureAssignment,'blocked');
   await assert.rejects(send(owner,change('extract',approved)),status(403));
  });
  const extracted=await send(owner,change('extract',approved));
  for(const wrong of [owner,other])await assert.rejects(send(wrong,change('release',extracted)),status(403));
  await withoutAccess(noCollector,()=>assert.rejects(send(admin,change('release',extracted)),status(403)));
  const released=await send(admin,change('release',extracted));
  await withoutAccess(noReviewer,()=>assert.rejects(send(owner,change('pair',released)),status(403)));
  const paired=await send(owner,change('pair',released));
  assert.equal(paired.projection.statistics.method,'paired-descriptive-v1');
  for(const mutation of [noCollector,noReviewer]){
   await withoutAccess(mutation,async()=>{
    const stale=validate(await get(owner),f,owner);
    assert.equal(stale.status,'stale');
    assert.equal(stale.projection,undefined);
    assert.deepEqual(stale.inventory,[]);
   });
  }
  assert.equal((await send(admin,change('revoke',paired))).status,'revoked');
  const retired=validate(await get(owner),f,owner);
  assert.equal(retired.projection,undefined);
  assert.deepEqual(retired.actions,[]);
 },{fixedPair:true,preflight:true});
});
