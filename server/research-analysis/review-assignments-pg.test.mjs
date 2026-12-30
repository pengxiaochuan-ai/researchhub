import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {loadFixtureInput} from '../../../app/server/scripts/wp01/local-config.mjs';
import {
 assertFixtureTarget, validateFixtureConfig, fixtureClient, checkFixtureIdentity,
 readFixtureIdentity, withFixtureTransaction,
} from '../../../app/server/scripts/wp01/fixture-guard.mjs';
import {approveNewAnalysisFixtureAccount} from './analysis-admission-fixture.mjs';
import {createT15AnalysisFixture} from './t15-analysis-fixture.mjs';
import {createT15AnalysisCore} from './t15-analysis-core.mjs';
import {createT15AnalysisService} from './t15-analysis-service.mjs';
import {createT17Reports} from './t17-reports.mjs';
import {createReviewAssignments} from './review-assignments.mjs';
import {createResearchStudiesService} from '../research-studies/commands.mjs';
import {setContext} from '../research-studies/repository.mjs';

const require=createRequire(new URL('../../../app/server/package.json',import.meta.url));
require('ts-node').register({project:new URL('../../../app/server/tsconfig.json',import.meta.url).pathname,transpileOnly:true});
const load=(path,name)=>require('./src/'+path+'.ts')[name];
const assign=load('study-operations/formal-response-assignment','assignVisitFormInTransaction');
const write=load('study-operations/formal-response-commands','writeAnswersInTransaction');
const review=load('study-operations/formal-response-review','reviewFormalResponseInTransaction');
const {env}=loadFixtureInput('../.superpowers/sdd/implementation-plan/wp01-full-baseline-target.json');

async function member(tx,f,role,username){
 const account=await tx.account.create({data:{
  tenantId:f.id.tenant,username,displayName:username,passwordHash:'synthetic-test-only',role:'researcher',isTenantAdmin:false,
 }});
 await tx.studyGroupMembership.create({data:{tenantId:f.id.tenant,studyGroupId:f.id.group,accountId:account.id,roleId:role.id}});
 await tx.researchProjectMembership.create({data:{...f.scope,accountId:account.id,roleKey:'project_manager'}});
 await approveNewAnalysisFixtureAccount(tx,f,account.id);
 return {...f.user,accountId:account.id,role:'researcher',isTenantAdmin:false,authVersion:account.authVersion};
}

async function releaseBaseline(tx,f,analysis,prefix){
 const {studyId,user}=f;
 const definition={
  schemaVersion:'t15-synthetic-plan-v1',dataClassification:'synthetic',purposeKey:'synthetic-research-only',
  method:'descriptive',statisticalUnit:'subject',protocolVersionId:f.id.protocol,visitCode:'BASELINE',
  subjectIds:f.subjects.map(s=>s.subjectId),
  variables:[{key:'v1',fieldKey:'value',formVersionId:f.id.form,valueType:'number',unit:null}],
  sapVersion:'synthetic-sap-v1',variableMapVersion:'synthetic-map-v1',reason:'Synthetic review assignment test',
 };
 const {planId}=await analysis.submitPlan(user,studyId,{requestKey:prefix+'-plan',definition});
 await analysis.reviewPlan(user,studyId,planId,{requestKey:prefix+'-review',expectedSequence:0,decision:'approved',reason:'Synthetic scope checked'});
 for(const [i,s] of f.subjects.entries()){
  const a=await assign(tx,user,f.scope,s.visitId,f.id.form);
  const submitted=await write(tx,user,f.scope,a.id,{
   requestKey:prefix+'-answers-'+i,expectedVersion:0,kind:'submit',answers:{value:2*i,optional_value:null,completed:true},
  });
  const checked=await review(tx,user,f.scope,a.id,{
   requestKey:prefix+'-checked-'+i,expectedVersion:submitted.version,expectedRef:submitted.ref,kind:'review_approved',
  });
  await review(tx,user,f.scope,a.id,{
   requestKey:prefix+'-lock-'+i,expectedVersion:checked.version,expectedRef:submitted.ref,kind:'lock',
  });
 }
 const preview=await analysis.preview(user,studyId,planId);
 const released=await analysis.release(user,studyId,planId,{
  requestKey:prefix+'-snapshot',previewHash:preview.manifestHash,reason:'Synthetic locked observations checked',
 });
 return analysis.readSnapshot(user,studyId,released.snapshotId);
}

// The input is a genuine locked snapshot. Only the pending Worker result is a fixture.
async function pendingRun(tx,f,prefix,{basis}){
 const agent=await tx.agent.create({data:{tenantId:f.id.tenant,key:'test-review',type:'research',name:'Synthetic review',opencodeRoot:'test-only'}});
 const session=await tx.session.create({data:{...f.scope,accountId:f.id.account,agentId:agent.id}});
 const stats={total:3,observed:3,missing:0,min:0,max:4,mean:2,median:2,sampleStdDev:2};
 const outputs={manifestHash:basis.manifestHash,rowCount:3,statisticalUnit:'subject',columns:{v1:{type:'number',status:'available',...stats}}};
 const numericEvidence=[['rowCount',outputs.rowCount],...Object.entries(stats).map(([k,n])=>['columns.v1.'+k,n])]
  .map(([name,value])=>({name,value,operator:'descriptive-summary',operatorVersion:'descriptive-v1',assumptions:['manifestHash:'+basis.manifestHash]}));
 return tx.researchMethodRun.create({data:{
  ...f.scope,accountId:f.id.account,sessionId:session.id,agentId:agent.id,skillKey:'descriptive-statistics',
  skillVersion:1,executorName:'descriptive-summary',executorVersion:'descriptive-v1',idempotencyKey:prefix+'-run',
  status:'needs_review',reviewStatus:'pending_review',inputSummary:{studyId:f.studyId,snapshotId:basis.snapshotId},
  inputHash:'b'.repeat(64),dataSources:{analysisBasis:basis},artifactRefs:{outputs},numericEvidence,
  environment:{analysisBasis:basis,llm:false,workerVersion:'t19-1'},
 }});
}

test('temporary review is bound to the signer, study and immutable run or report, with rollback',async()=>{
 assert.equal((await assertFixtureTarget(env)).databaseName,'wp01_test_full_baseline');
 const config=validateFixtureConfig(env),prefix=config.runId+'__review_'+randomUUID().slice(0,8);
 const client=fixtureClient(config.directUrl),rollback=new Error('REVIEW_ASSIGNMENT_FIXTURE_ROLLBACK');
 try{
  await assert.rejects(client.$transaction(async tx=>{
   await tx.$executeRawUnsafe('SET LOCAL statement_timeout = 10000');
   checkFixtureIdentity(config,'direct',await readFixtureIdentity(tx));
   const f=await createT15AnalysisFixture(tx,prefix);
   await approveNewAnalysisFixtureAccount(tx,f);
   const role=await tx.permissionRole.create({data:{
    tenantId:f.id.tenant,key:'project_manager',name:'Synthetic manager',dataScope:'project',
    menuPermissions:['workbench','artifacts'],buttonPermissions:['study.review','artifact.read'],
   }});
   const signer=await member(tx,f,role,'assigned-manager');
   const other=await member(tx,f,role,'other-manager');
   const {user:admin,studyId}=f;
   const studies=createResearchStudiesService({
    prisma:{withTenantTransaction:async(_t,_g,_p,fn)=>fn(tx)},
    scope:{product:'researchhub',allowedTenantIds:[f.id.tenant]},
    lockAuthorization:load('common/worker-publication','lockAuthorizationMutation'),
    createResearchProject:()=>{throw Error('unexpected project creation');},
   });
   const core=createT15AnalysisCore({load,syntheticStudyIds:[studyId]});
   const analysis=createT15AnalysisService({studies,core});
   const reports=createT17Reports({studies,analysis,load,storage:{available:false},
    deploymentScope:{product:'researchhub',allowedTenantIds:[f.id.tenant],enabledWorkerKinds:[]},
   });
   const command=createReviewAssignments({studies,analysis,reports,load});
   await setContext(tx,admin,f.id.group,f.id.project);
   await tx.$executeRawUnsafe('SET LOCAL ROLE aisci_app');
   const snapshot=await releaseBaseline(tx,f,analysis,prefix);
   await tx.$executeRawUnsafe('RESET ROLE');
   const {id:runId,sessionId:resultSessionId}=await pendingRun(tx,f,prefix,snapshot);
   await tx.$executeRawUnsafe('SET LOCAL ROLE aisci_app');

   const denied=error=>[403,404,409].includes(error.status??error.getStatus?.());
   const call=(actor,body)=>command(actor,studyId,body);
   async function replay(actor,body){
    const result=await call(actor,body);
    assert.deepEqual(await call(actor,body),result);
    return result;
   }
   async function check(kind,subject,comment){
    const key=action=>prefix+'-'+kind+'-'+action;
    const assignment=await replay(admin,{action:'assign',runId,...subject,reviewerId:signer.accountId,requestKey:key('assign')});
    assert.equal(assignment.status,'pending');
    const {assignmentId,digest}=assignment;
    assert(assignmentId&&digest);
    const inspect={action:'inspect',assignmentId};
    const inspected=await call(signer,inspect);
    assert.equal(inspected.digest,digest);
    assert.equal(inspected.runId,runId);
    assert.equal(inspected.studyId,studyId);
    assert.equal(inspected.artifactId,subject.artifactId??null);
    assert.equal(inspected.kind,subject.artifactId?'report':'run');
    assert.equal(inspected.status,'pending');
    assert(inspected.contentMd.trim());
    assert(!inspected.contentMd.includes(resultSessionId));
    await assert.rejects(()=>call(other,inspect),denied);
    await assert.rejects(()=>command(signer,studyId+'-different',inspect),denied);
    const sign={action:'sign',assignmentId,digest,decision:'approved',comment,requestKey:key('sign')};
    await assert.rejects(()=>call(admin,{...sign,requestKey:key('self')}),denied);
    await assert.rejects(()=>call(other,{...sign,requestKey:key('other')}),denied);
    const signed=await replay(signer,sign);
    assert.equal(signed.status,'signed');
    assert.equal(signed.decision,'approved');
    await replay(admin,{action:'apply',assignmentId,requestKey:key('apply')});
    const receipt=await call(signer,inspect);
    assert.equal(receipt.status,'applied');
    assert(!receipt.contentMd.includes('原值'));
    return async()=>{
     await replay(admin,{action:'revoke',assignmentId,requestKey:key('revoke')});
     await assert.rejects(()=>call(signer,inspect),denied);
    };
   }
   const runComment='The locked observations 0, 2, 4 have mean 2 and sample SD 2.';
   const revokeRun=await check('stats',{},runComment);
   const result=await tx.researchMethodRun.findUniqueOrThrow({where:{id:runId}});
   assert.equal(result.reviewStatus,'confirmed');
   assert.equal(result.status,'completed');
   const methodReviews=await tx.researchMethodReview.findMany({where:{...f.scope,runId}});
   assert.deepEqual(methodReviews.map(r=>[r.reviewerAccountId,r.conclusion,r.comment]),[[signer.accountId,'confirmed',runComment]]);
   const preview=await reports.preview(admin,studyId,{runId});
   const {artifactId}=await reports.create(admin,studyId,{runId,requestKey:prefix+'-report',previewHash:preview.previewHash});
   const reportComment='Report summary and source match the reviewed run.';
   const revokeReport=await check('report',{artifactId},reportComment);
   const report=await reports.read(admin,studyId,artifactId);
   assert.equal(report.status,'approved');
   assert.equal(report.ownerAccountId,admin.accountId);
   assert.deepEqual(report.reviews.map(r=>[r.reviewerId,r.decision,r.reason]),[[signer.accountId,'approved',reportComment]]);
   await revokeReport();
   await revokeRun();
   await setContext(tx,admin,f.id.group,f.id.project);
   const membership=await tx.studyGroupMembership.findUniqueOrThrow({where:{
    studyGroupId_accountId:{studyGroupId:f.id.group,accountId:signer.accountId},
   }});
   assert.equal(membership.roleId,role.id);
   assert.deepEqual(await tx.permissionRole.findUnique({where:{id:role.id}}),role);
   assert.equal((await reports.read(admin,studyId,artifactId)).status,'approved');
   throw rollback;
  },{maxWait:8000,timeout:60000}),error=>error===rollback);
  await withFixtureTransaction(env,'direct',async tx=>{
   assert.equal(await tx.tenant.count({where:{id:prefix+'_tenant'}}),0);
  },{readOnly:true});
 }finally{await client.$disconnect();}
});
