import {startMethodProcess} from '../research-runtime/method-process.mjs';
import {approveNewAnalysisFixtureAccount} from './analysis-admission-fixture.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {createT15AnalysisCore} from './t15-analysis-core.mjs';import {createT15AnalysisService} from './t15-analysis-service.mjs';import {createT15AnalysisFixture} from './t15-analysis-fixture.mjs';import {createT16Runs} from './t16-runs.mjs';import {createResearchStudiesService} from '../research-studies/commands.mjs';import {setContext} from '../research-studies/repository.mjs';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=process.env.RH_TEST_WORKSPACE_ROOT||fileURLToPath(new URL('../../../',import.meta.url));
const {loadFixtureInput}=await import(resolve(root,'app/server/scripts/wp01/local-config.mjs'));
const {assertFixtureTarget,withFixtureTransaction,validateFixtureConfig}=await import(resolve(root,'app/server/scripts/wp01/fixture-guard.mjs'));
const {load}=runtimeDependencies(),authLock=load('common/worker-publication','lockAuthorizationMutation');
const {env}=loadFixtureInput(resolve(root,'.superpowers/sdd/implementation-plan/wp01-full-baseline-target.json'));
test('guarded actual Methods capabilities match current role/cancel authority without basis or value exposure',async t=>{
 assert.equal((await assertFixtureTarget(env)).databaseName,'wp01_test_full_baseline');const prefix=validateFixtureConfig(env).runId+'__t16caps_'+randomUUID().slice(0,8);
 const workerProcess=await startMethodProcess(process.env.RH_EEGLAB_PYTHON||'python3');
 t.after(()=>workerProcess.close());
 const {RESEARCH_METHODS_WORKER_TOKEN:token,RESEARCH_METHODS_WORKER_URL:url}=workerProcess.settings;
 await assert.rejects(withFixtureTransaction(env,'direct',async tx=>{
  const f=await createT15AnalysisFixture(tx,prefix),scope=f.scope;await tx.tenantFeatureEntitlement.create({data:{tenantId:f.id.tenant,featureKey:'research_methods_worker',enabled:true}});
  await approveNewAnalysisFixtureAccount(tx,f);
  const agent=await tx.agent.create({data:{tenantId:f.id.tenant,key:'synthetic-analysis',type:'research',name:'Synthetic',opencodeRoot:'test-only'}}),skill=await tx.skill.create({data:{tenantId:f.id.tenant,key:'descriptive-statistics',name:'Synthetic descriptive',kind:'quality_alert',intent:'Generic synthetic descriptive test',backend:{lib:'research-methods-worker',call:'descriptive-statistics',executorKey:'descriptive-statistics',operatorVersion:'descriptive-v1',runtime_state:'ready'},ioContract:{},rules:{llm_forbidden:true,auto_repair:'forbidden',analysis_basis_required:true,review_policy:'methodologist_or_pi_review'},onViolation:{},status:'published',version:1}});await tx.skillAssignment.create({data:{tenantId:f.id.tenant,skillId:skill.id,agentId:agent.id,scopeKey:'*',enabled:true}});
  const reviewer=await tx.account.create({data:{tenantId:f.id.tenant,username:'synthetic-reviewer',displayName:'Synthetic reviewer',passwordHash:'synthetic-only',role:'researcher'}}),pi=await tx.permissionRole.create({data:{tenantId:f.id.tenant,key:'pi',name:'Synthetic PI',menuPermissions:['workbench'],buttonPermissions:['data.analyze','chat.use']}}),regular=await tx.permissionRole.create({data:{tenantId:f.id.tenant,key:'researcher',name:'Synthetic researcher',menuPermissions:['workbench'],buttonPermissions:['data.analyze','chat.use']}});await tx.studyGroupMembership.create({data:{tenantId:f.id.tenant,studyGroupId:f.id.group,accountId:reviewer.id,roleId:pi.id}});await tx.researchProjectMembership.create({data:{...f.scope,accountId:reviewer.id,roleKey:'researcher'}});await tx.agentAccess.create({data:{tenantId:f.id.tenant,agentId:agent.id,accountId:reviewer.id,scopeKey:reviewer.id,enabled:true}});const reviewerUser={...f.user,accountId:reviewer.id,role:'researcher',isTenantAdmin:false,authVersion:reviewer.authVersion};
  await approveNewAnalysisFixtureAccount(tx,f,reviewer.id);
  let workerCalls=0;const prisma={withTenantTransaction:async(_t,_g,_p,fn)=>fn(tx),forTenant:()=>tx},studies=createResearchStudiesService({prisma,scope:{product:'researchhub',allowedTenantIds:[f.id.tenant]},lockAuthorization:authLock,createResearchProject:()=>{throw Error('not used');}}),core=createT15AnalysisCore({load,syntheticStudyIds:[f.studyId]}),analysis=createT15AnalysisService({studies,core}),realWorker=new (load('research-methods/research-method-worker.client','ResearchMethodWorkerClient'))({url,token}),worker={execute:async(...args)=>{workerCalls++;return realWorker.execute(...args);}},features=new (load('tenants/tenant-features.service','TenantFeaturesService'))(prisma),quality=new (load('research-methods/data-quality-release.service','DataQualityReleaseService'))(prisma,{}),methods=new (load('research-methods/research-methods.service','ResearchMethodsService'))(prisma,features,worker,quality,{assertCurrent:analysis.assertCurrent}),runs=createT16Runs({studies,methods});
  const assign=load('study-operations/formal-response-assignment','assignVisitFormInTransaction'),write=load('study-operations/formal-response-commands','writeAnswersInTransaction'),review=load('study-operations/formal-response-review','reviewFormalResponseInTransaction');
  const keys=['a-b','constructor','toString'],definition={schemaVersion:'t15-synthetic-plan-v1',dataClassification:'synthetic',purposeKey:'synthetic-research-only',method:'descriptive',statisticalUnit:'subject',protocolVersionId:f.id.protocol,visitCode:'BASELINE',subjectIds:f.subjects.map(s=>s.subjectId),variables:f.schema.fields.map((v,i)=>({key:keys[i],fieldKey:v.key,formVersionId:f.id.form,valueType:v.type,unit:null})),sapVersion:'synthetic-sap-v1',variableMapVersion:'synthetic-map-v1',reason:'Explicit synthetic statistical example'};
  await setContext(tx,f.user,f.id.group,f.id.project);await tx.$executeRawUnsafe('SET LOCAL ROLE aisci_app');const plan=await analysis.submitPlan(f.user,f.studyId,{requestKey:prefix+'-plan',definition});await analysis.reviewPlan(f.user,f.studyId,plan.planId,{requestKey:prefix+'-approval',expectedSequence:0,decision:'approved',reason:'Reviewed synthetic input'});
  for(const [i,subject] of f.subjects.entries()){const a=await assign(tx,f.user,scope,subject.visitId,f.id.form),saved=await write(tx,f.user,scope,a.id,{requestKey:prefix+'-write-'+i,expectedVersion:0,kind:'submit',answers:{value:i,completed:i!==0,...(i===0?{optional_value:null}:i===1?{optional_value:0}:{})}}),checked=await review(tx,f.user,scope,a.id,{requestKey:prefix+'-review-'+i,expectedVersion:saved.version,expectedRef:saved.ref,kind:'review_approved'});await review(tx,f.user,scope,a.id,{requestKey:prefix+'-lock-'+i,expectedVersion:checked.version,expectedRef:saved.ref,kind:'lock'});}
  const preview=await analysis.preview(f.user,f.studyId,plan.planId),snapshot=await analysis.release(f.user,f.studyId,plan.planId,{requestKey:prefix+'-release',previewHash:preview.manifestHash,reason:'Synthetic basis reviewed'}),key=prefix+'-run';
  const run=await runs.create(f.user,f.studyId,{requestKey:key,snapshotId:snapshot.snapshotId});assert.equal(run.status,'needs_review');assert.equal(workerCalls,1);
  let currentStatus='needs_review',currentReviewStatus='pending_review';const expected=(canReview)=>({studyId:f.studyId,runId:run.id,status:currentStatus,reviewStatus:currentReviewStatus,capabilities:{canReview,canCancel:true}});
  const rawBefore=await tx.researchMethodRun.findUnique({where:{id:run.id}}),auditCount=await tx.auditLog.count({where:{tenantId:f.id.tenant}});
  assert.deepEqual(await runs.capabilities(f.user,f.studyId,run.id),expected(false));
  assert.deepEqual(await runs.capabilities(reviewerUser,f.studyId,run.id),expected(true));
  assert.deepEqual(await tx.researchMethodRun.findUnique({where:{id:run.id}}),rawBefore);
  assert.equal(await tx.auditLog.count({where:{tenantId:f.id.tenant}}),auditCount);
  assert.equal(workerCalls,1);
  const mutate=async fn=>{await tx.$executeRawUnsafe('RESET ROLE');await setContext(tx,f.user,f.id.group,f.id.project);await fn();await tx.$executeRawUnsafe('SET LOCAL ROLE aisci_app');await setContext(tx,f.user,f.id.group,f.id.project);};
  const memberWhere={studyGroupId_accountId:{studyGroupId:f.id.group,accountId:reviewer.id}};
  await mutate(()=>tx.studyGroupMembership.update({where:memberWhere,data:{roleId:regular.id}}));
  assert.deepEqual(await runs.capabilities({...reviewerUser,role:'tenant_admin',isTenantAdmin:true},f.studyId,run.id),expected(false));
  await assert.rejects(runs.review(reviewerUser,f.studyId,run.id,{requestKey:prefix+'-ordinary-review',conclusion:'confirmed',comment:'must not review'}),e=>e.getResponse?.()?.code==='METHOD_REVIEW_FORBIDDEN');
  let methodologist;await mutate(async()=>{methodologist=await tx.permissionRole.create({data:{tenantId:f.id.tenant,key:'methodologist',name:'Synthetic methodologist',menuPermissions:['workbench'],buttonPermissions:['data.analyze','chat.use']}});await tx.studyGroupMembership.update({where:memberWhere,data:{roleId:methodologist.id}});});
  assert.deepEqual(await runs.capabilities(reviewerUser,f.studyId,run.id),expected(true));
  await mutate(()=>tx.studyGroupMembership.update({where:memberWhere,data:{roleId:pi.id}}));
  assert.deepEqual(await runs.capabilities(reviewerUser,f.studyId,run.id),expected(true));
  const checked=await runs.review(reviewerUser,f.studyId,run.id,{requestKey:prefix+'-actual-pi-review',conclusion:'returned',comment:'Synthetic explicit return preserves run and permits cancel'});assert.equal(checked.status,'needs_input');assert.equal(checked.reviewStatus,'returned');currentStatus='needs_input';currentReviewStatus='returned';
  await mutate(()=>tx.studyGroupMembership.update({where:memberWhere,data:{roleId:regular.id}}));
  assert.deepEqual(await runs.capabilities(reviewerUser,f.studyId,run.id),expected(false));
  const revocations=[
   {off:()=>tx.account.update({where:{id:reviewer.id},data:{authVersion:reviewer.authVersion+1}}),on:()=>tx.account.update({where:{id:reviewer.id},data:{authVersion:reviewer.authVersion}})},
   {off:()=>tx.session.update({where:{id:rawBefore.sessionId},data:{deletedAt:new Date()}}),on:()=>tx.session.update({where:{id:rawBefore.sessionId},data:{deletedAt:null}})},
   {off:()=>tx.agent.update({where:{id:agent.id},data:{status:'inactive'}}),on:()=>tx.agent.update({where:{id:agent.id},data:{status:'active'}})},
   {off:()=>tx.skill.update({where:{id:skill.id},data:{status:'draft'}}),on:()=>tx.skill.update({where:{id:skill.id},data:{status:'published'}})},
   {off:()=>tx.tenantFeatureEntitlement.update({where:{tenantId_featureKey:{tenantId:f.id.tenant,featureKey:'research_methods_worker'}},data:{enabled:false}}),on:()=>tx.tenantFeatureEntitlement.update({where:{tenantId_featureKey:{tenantId:f.id.tenant,featureKey:'research_methods_worker'}},data:{enabled:true}})},
  ];
  for(const revoke of revocations){await mutate(revoke.off);await assert.rejects(runs.capabilities(reviewerUser,f.studyId,run.id));await assert.rejects(runs.cancel(reviewerUser,f.studyId,run.id));await mutate(revoke.on);assert.deepEqual(await runs.capabilities(reviewerUser,f.studyId,run.id),expected(false));}
  await assert.rejects(runs.capabilities(f.user,f.studyId,'missing-run'),e=>e.status===404);await setContext(tx,f.user,f.id.group,f.id.project);
  await assert.rejects(runs.capabilities(f.user,'missing-study',run.id));await setContext(tx,f.user,f.id.group,f.id.project);
  await analysis.reviewPlan(f.user,f.studyId,plan.planId,{requestKey:prefix+'-revoke-basis',expectedSequence:1,decision:'revoked',reason:'Synthetic current plan revoked'});
  await assert.rejects(runs.read(f.user,f.studyId,run.id));
  assert.deepEqual(await runs.capabilities(f.user,f.studyId,run.id),expected(false));
  assert.deepEqual(await runs.capabilities(reviewerUser,f.studyId,run.id),expected(false));
  const cancelled=await runs.cancel(reviewerUser,f.studyId,run.id);assert.equal(cancelled.status,'cancelled');assert.equal('outputs' in cancelled,false);currentStatus='cancelled';
  // Current terminal state can be checked read-only; this is not an original cancel receipt.
  assert.deepEqual(await runs.capabilities(reviewerUser,f.studyId,run.id),expected(false));
  assert.equal(workerCalls,1);assert.equal(await tx.researchMethodRun.count({where:{...scope}}),1);
  throw Error('T16_CAPABILITIES_ROLLBACK');
 }),/T16_CAPABILITIES_ROLLBACK/);
});
