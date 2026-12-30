import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {readGuideVisitAlerts} from './guide-visit-alerts.mjs';
import {runtimeDependencies} from './dependencies.mjs';
import {createSyntheticCaptureFixture} from '../research-capture/synthetic-capture-fixture.mjs';
import {setContext} from '../research-studies/repository.mjs';
import {visitSummary} from '../research-execution/visit-summary.mjs';

const user={tenantId:'t',accountId:'a',authVersion:4,studyGroupId:'g',researchProjectId:'p'};
const ctx={tenantId:'t',studyGroupId:'g',executionProjectId:'p',capabilities:{canRead:true},workflowCapabilities:{canReadVisits:true}};
const unknown={overdue:null,missing:null};
const load=()=>async()=>user;
test('no reading outside the authorized actor and study, including revoked access',async()=>{
 const opts={load,summary:{due:2}};
 for(const key of ['researchProjectId','studyGroupId','tenantId']){
  assert.deepEqual(await readGuideVisitAlerts({}, {...user,[key]:'other'},ctx,opts),unknown);
 }
 assert.deepEqual(await readGuideVisitAlerts({},user,{...ctx,workflowCapabilities:{}},opts),unknown);
 assert.deepEqual(await readGuideVisitAlerts({},user,ctx,{...opts,load:()=>async()=>({...user,authVersion:5})}),unknown);
 assert.deepEqual(await readGuideVisitAlerts({},user,ctx,{...opts,load:()=>async()=>{throw {status:403};}}),unknown);
 assert.deepEqual(await readGuideVisitAlerts({},user,ctx,{load}),unknown);
});
test('empty queue adds no read; changed totals and unverified evidence do not imply missing data',async()=>{
 assert.deepEqual(await readGuideVisitAlerts({},user,ctx,{load,summary:{due:0}}),{overdue:0,missing:0});
 const db={$queryRaw:async()=>[{due:2,overdue:1,missing:null,subject:'private'}]};
 assert.deepEqual(await readGuideVisitAlerts(db,user,ctx,{load,summary:{due:3}}),unknown);
 assert.deepEqual(await readGuideVisitAlerts(db,user,ctx,{load,summary:{due:2}}),{overdue:1,missing:null});
});

const root=process.env.RH_TEST_WORKSPACE_ROOT;
test('real PG: elapsed active window, future, draft, not applicable, submitted review, superseded protocol, broken link and rollback',{skip:!root},async()=>{
 const {loadFixtureInput}=await import(join(root,'app/server/scripts/wp01/local-config.mjs'));
 const {assertFixtureTarget,withFixtureTransaction,validateFixtureConfig}=await import(join(root,'app/server/scripts/wp01/fixture-guard.mjs'));
 const {env}=loadFixtureInput(join(root,'.superpowers/sdd/implementation-plan/wp01-full-baseline-target.json'));
 assert.equal((await assertFixtureTarget(env)).databaseName,'wp01_test_full_baseline');
 const prefix=validateFixtureConfig(env).runId+'__alerts_'+randomUUID().slice(0,8);
 const {load}=runtimeDependencies(),rollback=Symbol('rollback');
 const assign=load('study-operations/formal-response-assignment','assignVisitFormInTransaction');
 const submit=load('study-operations/formal-response-commands','writeAnswersInTransaction');
 await assert.rejects(withFixtureTransaction(env,'direct',async tx=>{
  const f=await createSyntheticCaptureFixture(tx,prefix,5);
  const scoped={...f.scope,...f.user},context={...ctx,...f.scope,executionProjectId:f.id.project};
  const [late,upcoming,draft,exempt,submitted]=f.subjects;
  const now=Date.now(),day=86400000,start=new Date(Math.floor((now+28800000)/day)*day-28800000),end=new Date(+start+day);
  const change=(s,data)=>tx.subjectVisit.update({where:{id:s.visitId},data});
  await change(late,{status:'in_progress',windowStart:new Date(+start-day*2),windowEnd:new Date(+start-1),targetDate:new Date(+start-day)});
  await change(upcoming,{windowStart:end,targetDate:end,windowEnd:end});
  await tx.visitRequirementFulfillment.create({data:{...f.scope,subjectVisitId:exempt.visitId,visitRequirementId:f.id.requirement,status:'not_applicable',source:'human',verifiedAt:new Date(),verifiedBy:f.id.account}});
  await setContext(tx,f.user,f.id.group,f.id.project);
  await tx.$executeRawUnsafe('SET LOCAL ROLE aisci_app');
  const check=async expected=>{
   const summary=await visitSummary(tx,f.scope,start,end);
   assert.equal(summary.due,4);
   assert.deepEqual(await readGuideVisitAlerts(tx,scoped,context,{load,summary,now:()=>now}),expected);
  };
  await check({overdue:1,started:1,missing:3});
  await assign(tx,f.user,f.scope,draft.visitId,f.id.form);
  const a=await assign(tx,f.user,f.scope,submitted.visitId,f.id.form);
  await check({overdue:1,started:1,missing:3});
  await submit(tx,f.user,f.scope,a.id,{kind:'submit',requestKey:prefix+'-submit',expectedVersion:0,answers:{value:2,completed:true}});
  await check({overdue:1,started:1,missing:2});
  await tx.$executeRawUnsafe('RESET ROLE');
  await tx.studyProtocolVersion.update({where:{id:f.id.protocol},data:{status:'superseded'}});
  await check({overdue:1,started:1,missing:2});
  const exemption={...f.scope,subjectVisitId:exempt.visitId};
  await tx.visitRequirementFulfillment.updateMany({where:exemption,data:{verifiedAt:null}});
  await check({overdue:1,started:1,missing:null});
  await tx.visitRequirementFulfillment.updateMany({where:exemption,data:{verifiedAt:new Date()}});
  await check({overdue:1,started:1,missing:2});
  await tx.visitRequirementFulfillment.updateMany({where:{...f.scope,subjectVisitId:submitted.visitId},data:{evidenceRefs:[]}});
  await check({overdue:1,started:1,missing:null});
  throw rollback;
 }),e=>e===rollback);
});
