import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {createT15AnalysisFixture} from '../research-analysis/t15-analysis-fixture.mjs';
import {approveNewAnalysisFixtureAccount} from '../research-analysis/analysis-admission-fixture.mjs';
import {createResearchStudiesService} from '../research-studies/commands.mjs';
import {setContext} from '../research-studies/repository.mjs';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';
import {createDueVisitsService} from './due-visits.mjs';

test('S01 visit progress and upcoming batch use scoped records, not the first page or a previous day', async()=>{
 const root=process.env.RH_TEST_WORKSPACE_ROOT||fileURLToPath(new URL('../../../',import.meta.url));
 const {loadFixtureInput}=await import(join(root,'app/server/scripts/wp01/local-config.mjs'));
 const {assertFixtureTarget,withFixtureTransaction,validateFixtureConfig}=await import(join(root,'app/server/scripts/wp01/fixture-guard.mjs'));
 const {env}=loadFixtureInput(join(root,'.superpowers/sdd/implementation-plan/wp01-full-baseline-target.json'));
 assert.equal((await assertFixtureTarget(env)).databaseName,'wp01_test_full_baseline');
 const prefix=validateFixtureConfig(env).runId+'__s01_'+randomUUID().slice(0,8);
 const rollback=Error('S01_ROLLBACK');
 const {load}=runtimeDependencies();
 await assert.rejects(withFixtureTransaction(env,'direct',async tx=>{
  const f=await createT15AnalysisFixture(tx,prefix,5);
  await approveNewAnalysisFixtureAccount(tx,f);
  const {id,scope,user,subjects,studyId}=f;
  const prisma={withTenantTransaction:async(t,g,p,fn)=>{
   assert.equal(t,id.tenant);
   await setContext(tx,user,g,p);
   return fn(tx);
  },forTenant:()=>tx,app:tx,elevated:tx};
  const studies=createResearchStudiesService({prisma,scope:{product:'researchhub',allowedTenantIds:[id.tenant]},
   lockAuthorization:load('common/worker-publication','lockAuthorizationMutation'),createResearchProject:()=>assert.fail()});
  const core={authorize:load('study-operations/formal-response-authority','authorizeFormalResponse')};
  const tomorrow=new Date('2026-12-28T16:00:00.000Z');
  let time=tomorrow.getTime()-1;
  const service=createDueVisitsService({studies,core,now:()=>time});
  const read=()=>service.list(user,studyId,{limit:'1'});
  await tx.subjectVisit.updateMany({where:scope,data:{windowStart:tomorrow,windowEnd:tomorrow,targetDate:tomorrow}});
  const update=(i,data)=>tx.subjectVisit.update({where:{id:subjects[i].visitId},data});
  await update(2,{status:'completed',evidenceRefs:['synthetic']});
  await tx.studyEnrollment.update({where:{id:subjects[2].enrollmentId},data:{status:'completed'}});
  await update(3,{acceptanceFixture:true});
  await tx.subject.update({where:{id:subjects[4].subjectId},data:{deletedAt:new Date(time)}});
  const plan=await tx.visitPlan.create({data:{...scope,protocolVersionId:id.protocol,code:'RECHECK',name:'合成复查',sequence:2}});
  const add=(occurrence,extra)=>tx.subjectVisit.create({data:{...scope,occurrence,subjectId:subjects[0].subjectId,
   enrollmentId:subjects[0].enrollmentId,visitPlanId:plan.id,protocolVersionId:id.protocol,scheduleState:'scheduled',anchorAt:extra.targetDate,windowStart:extra.targetDate,windowEnd:extra.targetDate,...extra}});
  const later=await add(1,{targetDate:new Date('2026-12-29T15:59:59.999Z')});
  await add(2,{targetDate:new Date('2026-12-29T16:00:00Z')});
  await add(3,{scheduleState:'pending_anchor'});
  const old=new Date('2026-12-27T15:59:59.999Z');
  await add(4,{targetDate:old,windowEnd:old});
  await add(5,{targetDate:old,status:'in_progress',windowEnd:old});
  await add(6,{targetDate:tomorrow,windowStart:old});
  await add(7,{targetDate:tomorrow,status:'cancelled'});
  const mismatch=await add(8,{targetDate:tomorrow,enrollmentId:subjects[1].enrollmentId});
  await tx.$executeRawUnsafe('SET LOCAL ROLE aisci_app');
  const first=await read();
  assert.equal(first.items.length,1);
  assert.deepEqual(first.summary,{total:8,completed:1,pendingAnchor:1,due:3,overdue:1,
   next:{day:'2026-12-29',visits:3,subjects:2,planName:null}});
  assert.equal(Object.hasOwn(await service.list(user,studyId,{cursor:first.nextCursor}),'summary'),false);
  await tx.subjectVisit.update({where:{id:later.id},data:{status:'cancelled'}});
  assert.deepEqual((await read()).summary.next,{day:'2026-12-29',visits:2,subjects:2,planName:'合成基线访视'});
  await tx.subjectVisit.update({where:{id:mismatch.id},data:{status:'cancelled'}});
  time++;
  const second=await read();
  assert.deepEqual(second.summary,{total:7,completed:1,pendingAnchor:1,due:5,overdue:1,
   next:{day:'2026-12-30',visits:1,subjects:1,planName:'合成复查'}});
  time+=86400000;
  assert.equal((await read()).summary.next,null);
  await tx.studyProtocolVersion.update({where:{id:id.protocol},data:{status:'superseded'}});
  assert.equal((await read()).summary.total,7);
  await tx.subject.updateMany({where:scope,data:{deletedAt:new Date(time)}});
  const empty=await read();
  assert.deepEqual(empty.items,[]);
  assert.deepEqual(empty.summary,{total:0,completed:0,pendingAnchor:0,due:0,overdue:0,next:null});
  throw rollback;
 }),err=>err===rollback);
 await withFixtureTransaction(env,'direct',async tx=>{
  assert.equal(await tx.tenant.count({where:{id:prefix+'_tenant'}}),0);
 },{readOnly:true});
});
