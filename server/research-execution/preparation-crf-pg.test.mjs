import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {createPolicyDraftService} from './policy-drafts.mjs';
import {createVisitsService} from './visits.mjs';
import {createProtocolReleaseService} from './protocol-release.mjs';
import {createProtocolConfigurationService} from './protocols.mjs';
import {join,resolve} from 'node:path';
import test from 'node:test';
import {createT15AnalysisFixture} from '../research-analysis/t15-analysis-fixture.mjs';
import {approveNewAnalysisFixtureAccount} from '../research-analysis/analysis-admission-fixture.mjs';
import {createResearchStudiesService} from '../research-studies/commands.mjs';
import {setContext} from '../research-studies/repository.mjs';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';
import {createFormalCaptureService} from '../research-capture/formal-capture.mjs';
import {createResearchFormAdapter} from '../research-capture/form-core-adapter.mjs';
import {createResearchPlans} from '../../scripts/research-plan-service.mjs';
import {createLocalResearchExecutionPreparation} from '../../scripts/local-research-execution-preparation.mjs';
import {buildSourceSnapshot,hashText} from '../../scripts/knowledge-ai-contract.mjs';
import {PLAN_MARKER} from '../../scripts/research-plan-contract.mjs';
import {createPreparationHandoff} from './preparation-handoff.mjs';

const {require,load}=runtimeDependencies();
const planText=[
 '## 访视计划','V1 基线（第0周）','V2 复评（第2周）','V3 中期（第4周）','V4 末访（第8周）',
 '## 采集要求','EEG 仅在 V1、V4 采集。',
 '## 结局操作定义','静息态 EEG 频带功率','## 结局单位','μV²',
 '## 评估工具与版本','合成脑电采集协议第 2 版',
 '## 统计分析计划','按同一受试者核对配对数据。',
 '## 主要时点、方法与参数','以 V4 减 V1 计算个体差值并描述。',
 '## 缺失处理','未完成两次采集时不计算该差值。'
].join('\n');

async function createDraftFixture(tx,f){
 const {id,scope}=f;
 const account=await tx.account.create({data:{tenantId:id.tenant,username:'p1-author',displayName:'合成研究者',passwordHash:'synthetic-test-only',role:'researcher',isTenantAdmin:false}});
 const author={...scope,accountId:account.id,authVersion:account.authVersion,role:account.role,isTenantAdmin:false};
 await approveNewAnalysisFixtureAccount(tx,f,author.accountId);
 const role=await tx.permissionRole.create({data:{tenantId:id.tenant,key:'p1',name:'合成研究员',menuPermissions:['workbench','knowledge','artifacts','study_operations'],buttonPermissions:['study.execute','form.fill','study.configure','chat.use','artifact.read','artifact.create','artifact.edit']}});
 await tx.studyGroupMembership.create({data:{tenantId:id.tenant,studyGroupId:id.group,accountId:author.accountId,roleId:role.id}});
 await tx.researchProjectMembership.create({data:{...scope,accountId:author.accountId,roleKey:'project_manager'}});
 await setContext(tx,author,id.group,id.project);
 const agent=await tx.agent.create({data:{tenantId:id.tenant,key:'synthetic',name:'合成科研',type:'research',opencodeRoot:'/synthetic/unused'}});
 const kb=await tx.knowledgeBase.create({data:{...scope,name:'合成资料',ownerAccountId:author.accountId}});
 const kbScope={tenantId:id.tenant,studyGroupId:id.group,kbId:kb.id};
 const doc=await tx.knowledgeDoc.create({data:{...kbScope,title:'合成方案依据',contentMd:planText,status:'published',reviewed:true}});
 const chunk=await tx.knowledgeChunk.create({data:{...kbScope,docId:doc.id,text:planText,reviewed:true}});
 const source=buildSourceSnapshot({docId:doc.id,docTitle:doc.title,kbId:kb.id,kbName:kb.name,chunkId:chunk.id,snippet:chunk.text,via:'synthetic'},doc,chunk);
 const session=await tx.session.create({data:{...scope,accountId:author.accountId,agentId:agent.id,contextKey:'kb:'+kb.id,channel:'knowledge'}});
 const pico={question:'合成材料中的脑电指标有何前后变化？',p:'合成研究人群',i:'条件甲',c:'条件乙',o:'静息态 EEG 频带功率变化'};
 const block={type:PLAN_MARKER,ownerAccountId:author.accountId,sessionId:session.id,kbId:kb.id,sources:[source],stage:'protocol_draft',pico,confirmation:{hash:hashText(JSON.stringify(pico)),at:new Date().toISOString(),accountId:author.accountId}};
 const canonical=load('research-artifacts/research-artifact-integrity','canonicalArtifactJson');
 const artifact=await tx.researchArtifact.create({data:{...scope,typeKey:'protocol_draft',title:'合成方案',ownerAccountId:author.accountId,createdBy:author.accountId,idempotencyKey:'rh-plan-20261022:'+randomUUID(),status:'draft',currentVersionNo:1}});
 await tx.researchArtifactVersion.create({data:{...scope,artifactId:artifact.id,versionNo:1,contentMd:planText,contentBlocks:[{...block,seal:hashText(canonical(block))}],contentHash:hashText(planText),sourceSnapshotHash:hashText(canonical(block.sources)),createdBy:author.accountId}});
 return {author,planId:artifact.id};
}

// Continue the same in-transaction study through its actual release and four visit tasks.
async function verifyActivation({tx,studies,core,f,author,protocolId,formVersionId}){
 const {scope,user:reviewer,id,studyId}=f;
 const policies=createPolicyDraftService({studies}),release=createProtocolReleaseService({studies,core});
 const baseline=(await policies.get(author,studyId,id.protocol)).policy;
 const sections=Object.fromEntries(Object.entries(baseline.sections).map(([key,{decidedAt,decidedBy,...section}])=>[key,section]));
 const {policy}=await policies.save(author,studyId,protocolId,{requestKey:randomUUID(),expectedPolicyId:null,sections});
 for(const [action,expected] of [['submit','pending_review'],['approve','approved'],['activate','executing']]){
  const user=action==='submit'?author:reviewer;
  const v=await release.get(user,studyId,protocolId);
  const body={requestKey:randomUUID(),expectedRevision:v.protocol.revision,
   ...(action==='activate'?{}:{policyVersionId:policy.id,expectedPolicyHash:policy.contentHash})};
  if(action==='submit')await release.check(user,studyId,protocolId,{...body,requestKey:randomUUID()});
  const out=await release[action](user,studyId,protocolId,body);
  assert.equal(out.protocol.status,expected);
 }
 const Subject=load('subjects/subjects.service','SubjectsService');
 const subject=await new Subject({},{}).createInTransaction(tx,reviewer,{subjectId:'P1-CRF-SYN'});
 const record=load('study-operations/participation-events','recordParticipationInTransaction');
 for(const event of [
  {kind:'screening',decision:'passed',method:'manual'},
  {kind:'research_consent',decision:'granted',signer:'Synthetic only',textVersion:'synthetic-v1'},
  {kind:'data_use_consent',decision:'granted',signer:'Synthetic only',scope:'synthetic-research-only'},
 ])await record(tx,reviewer,scope,subject.id,{...event,effectiveAt:new Date().toISOString(),evidence:'P1 synthetic software test only'});
 await core.enrollInTransaction(reviewer,{subjectId:subject.id},tx,id.group,id.project);
 const visits=await tx.subjectVisit.findMany({where:{...scope,protocolVersionId:protocolId,subjectId:subject.id},orderBy:{targetDate:'asc'}});
 assert.equal(visits.length,4);
 const capture=createFormalCaptureService({studies,cursorSecret:randomUUID(),core:{
  authorize:load('study-operations/formal-response-authority','authorizeFormalResponse'),
  assign:load('study-operations/formal-response-assignment','assignVisitFormInTransaction'),
  read:load('study-operations/formal-response-query','readFormalResponseInTransaction')
 }});
 const mayStart=load('study-operations/participation-authority','authorizeParticipation');
 const visitService=createVisitsService({studies,core:{
  authorize:(db,u,s)=>mayStart(db,u,s.studyGroupId,s.researchProjectId),
  read:load('study-operations/formal-response-visits','readFormalVisitInTransaction'),
  start:(db,u,s,visitId,command)=>core.updateVisitInTransaction(db,{...u,...s},visitId,{...command,status:'in_progress'},s.studyGroupId,s.researchProjectId)
 }});
 const ids=new Set();
 for(const [i,v] of visits.entries()){
  const fixed=[0,3].includes(i)?formVersionId:id.form;
  const request={formVersionId:fixed,requestKey:randomUUID()};
  await assert.rejects(capture.assign(author,studyId,v.id,{formVersionId:fixed===id.form?formVersionId:id.form,requestKey:randomUUID()}),e=>e.getStatus?.()===409);
  const assignment=await capture.assign(author,studyId,v.id,request);
  assert.equal(assignment.result.formVersionId,fixed);
  const same=await capture.assign(author,studyId,v.id,request);
  const reopened=await capture.assignmentReceipt(author,studyId,v.id,request.requestKey);
  assert.equal(same.result.id,assignment.result.id);
  assert.equal(reopened.result.id,assignment.result.id);
  const start={expectedVersion:v.version,requestKey:randomUUID()};
  const active=await visitService.command(author,studyId,v.id,'start',start);
  assert.equal(active.visit.status,'in_progress');
  const resume=await visitService.command(author,studyId,v.id,'start',start);
  assert.equal(resume.visit.version,active.visit.version);
  ids.add(assignment.result.id);
 }
 assert.equal(ids.size,4);
 assert.equal(await tx.formAssignment.count({where:{...scope,subjectId:subject.id}}),4);
}

test('P1 real PG personal CRF return, revise, independently publish, hand off once and reopen four visits',async()=>{
 const root=resolve(process.env.RH_P1_FIXTURE_ROOT||'..');
 const {loadFixtureInput}=await import(join(root,'app/server/scripts/wp01/local-config.mjs'));
 const {assertFixtureTarget,withFixtureTransaction,validateFixtureConfig}=await import(join(root,'app/server/scripts/wp01/fixture-guard.mjs'));
 const {env}=loadFixtureInput(join(root,'.superpowers/sdd/implementation-plan/wp01-full-baseline-target.json'));
 assert.equal((await assertFixtureTarget(env)).databaseName,'wp01_test_full_baseline');
 const prefix=validateFixtureConfig(env).runId+'__p1crf_'+randomUUID().slice(0,8);
 const rollback=Error('P1_PREPARATION_ALL_ROWS_ROLLBACK');
 let replay;
 try{
 await withFixtureTransaction(env,'direct',async tx=>{
  const f=await createT15AnalysisFixture(tx,prefix,0);
  await approveNewAnalysisFixtureAccount(tx,f);
  const {id,user:reviewer,studyId,scope}=f;
  const {author,planId}=await createDraftFixture(tx,f);
  const prisma={withTenantTransaction:async(t,g,p,fn)=>{
   assert.equal(t,id.tenant);
   await setContext(tx,{tenantId:t,accountId:''},g,p);
   return fn(tx);
  },forTenant:()=>tx,app:tx,elevated:tx};
  const studies=createResearchStudiesService({prisma,scope:{product:'researchhub',allowedTenantIds:[id.tenant]},
   lockAuthorization:load('common/worker-publication','lockAuthorizationMutation'),createResearchProject:()=>assert.fail()});
  const ids={tenant:id.tenant},plans=await createResearchPlans({ids,prisma,load,require,executionCandidates:true});
  const prep=await createLocalResearchExecutionPreparation({ids,prisma,plans,require,load,candidateMode:true});
  const controller=new prep.Controller();
  const core=new (load('study-operations/study-operations.service','StudyOperationsService'))(prisma,new (load('remediation/remediation.service','RemediationCasesService'))(prisma));
  const {policy}=createResearchFormAdapter({require,load});
  const h=createPreparationHandoff({studies,core,policy,inDraft:plans.inDraft});
  await tx.$executeRawUnsafe('SET LOCAL ROLE aisci_app');
  const configuration=createProtocolConfigurationService({studies,core});
  const preview=await controller.read({user:author},planId);
  assert.equal(preview.sourceStatus,'current');
  const config=structuredClone(preview.candidate.config);
  assert.deepEqual(config.visits.map(v=>v.targetDayOffset),[0,14,28,56]);
  assert.deepEqual(config.mappings[0].visitKeys,['v1','v4']);
  assert.equal(config.collection.instrument,'合成脑电采集协议第 2 版');
  assert.equal(config.statistics.method,'以 V4 减 V1 计算个体差值并描述。');
  assert.equal(config.statistics.missing,'未完成两次采集时不计算该差值。');
  for(const v of config.visits){v.windowBeforeDays=0;v.windowAfterDays=0;}
  const save=async baseVersionNo=>{
   const body={baseVersionNo,basisVersionNo:1,requestKey:'p1-crf-'+randomUUID(),config};
   return controller.save({user:author,preparationBytes:Buffer.byteLength(JSON.stringify(body))},planId,body);
  };
  const v2=await save(1);
  const proof={studyGroupId:id.group,researchProjectId:id.project,planId,version:v2.version,revisionNo:v2.revisionNo};
  const targetView=({planId,...query})=>h.targets(author,planId,query);
  const before={view:v2,targets:await targetView(proof),configuration:await configuration.get(author,studyId)};
  const selection={outcomeKey:'outcome',fieldKey:'observation',visitKey:'v4'};
  const first=(await h.submitCrf(author,studyId,{...proof,selection})).item;
  assert.equal(first.status,'pending');assert.equal(first.canReview,false);
  assert.equal((await h.submitCrf(author,studyId,{...proof,selection})).item.id,first.id);
  const ret={action:'return',reason:'请明确测量部位',fingerprint:first.fingerprint};
  await assert.rejects(h.crf.decide(author,studyId,first.id,ret),{status:403});
  const pending=(await h.crf.list(reviewer,{status:'pending'})).items;
  assert.equal(pending.length,1);assert.equal(pending[0].canReview,true);
  assert(!JSON.stringify(pending).includes(planId));
  const forReviewer=await h.crf.detail(reviewer,studyId,first.id);
  const afterSubmit=await targetView(proof);
  const returned=(await h.crf.decide(reviewer,studyId,first.id,ret)).item;
  assert.equal(returned.status,'returned');
  const afterReturn=await targetView(proof);
  await assert.rejects(h.crf.decide(reviewer,studyId,first.id,{action:'publish',fingerprint:first.fingerprint}),{status:409});
  assert.equal((await h.crf.decide(reviewer,studyId,first.id,ret)).item.status,'returned');
  assert.equal(await tx.formVersion.count({where:scope}),1);
  config.outcomes[0].definition='合成信号前额区域静息态 EEG 频带功率';
  const v3=await save(2);
  assert.equal(v3.basis.versionNo,1);assert.equal(v3.revisionNo,2);
  const ready={...proof,version:v3.version,revisionNo:v3.revisionNo};
  await assert.rejects(h.submitCrf(author,studyId,{...proof,selection}),{status:409});
  const revised={view:v3,targets:await targetView(ready)};
  const second=(await h.submitCrf(author,studyId,{...ready,selection})).item;
  assert.notEqual(second.id,first.id);assert.notEqual(second.fingerprint,first.fingerprint);
  assert.equal(second.snapshot.outcome.definition,config.outcomes[0].definition);
  assert.deepEqual(second.snapshot.visits.map(v=>v.key),['v1','v4']);
  const forApproval=await h.crf.detail(reviewer,studyId,second.id);
  const afterReopen=await targetView(ready);
  const approval={action:'publish',fingerprint:second.fingerprint};
  await assert.rejects(h.crf.decide(author,studyId,second.id,approval),{status:403});
  await assert.rejects(h.crf.decide(reviewer,studyId,second.id,{...approval,fingerprint:first.fingerprint}),{status:409});
  const done=(await h.crf.decide(reviewer,studyId,second.id,approval)).item;
  assert.equal(done.status,'published');
  assert.deepEqual((await h.crf.decide(reviewer,studyId,second.id,approval)).item,done);
  assert.equal(await tx.formVersion.count({where:scope}),2);
  const {formVersionId,outcomeId}=done.published;
  const configure={...ready,template:null,anchor:'enrollment',forms:[{formVersionId,visitKeys:['v1','v4'],required:true,modes:['researcher']},
   {formVersionId:id.form,visitKeys:['v2','v3'],required:true,modes:['researcher']}],outcomeIds:[outcomeId]};
  const published={targets:await targetView(ready),configuration:await configuration.get(author,studyId)};
  // Both operations use now() in one transaction. Reading the current proof
  // must not depend on which random request id sorts last.
  assert.equal(afterReopen.crf?.id,second.id);
  assert.equal(published.targets.crf?.status,'published');
  assert.deepEqual(published.targets.crf?.published,done.published);
  assert.equal((await h.submitCrf(author,studyId,{...ready,selection})).item.id,second.id);
  const processed=await h.crf.list(reviewer,{status:'processed'});
  assert.equal(processed.items.length,2);
  assert.deepEqual(processed.items.map(i=>i.status).sort(),['published','returned']);
  await assert.rejects(async()=>h.create(author,studyId,{...configure,forms:[...configure.forms,configure.forms[0]]}),{status:400});
  const result=await h.create(author,studyId,configure);
  assert.equal(result.existing.status,'draft');
  assert.deepEqual(await h.create(author,studyId,configure),result);
  const {planId:unused,...query}=ready;
  assert.deepEqual(await h.targets(author,planId,query),result);
  const visits=await tx.visitPlan.findMany({where:{...scope,protocolVersionId:result.existing.protocolId},orderBy:{sequence:'asc'},include:{requirements:true}});
  assert.equal(visits.length,4);
  assert.deepEqual(visits.map(v=>v.requirements.map(r=>r.config.formVersionId)),[[formVersionId],[id.form],[id.form],[formVersionId]]);
  const current=await controller.read({user:author},planId);
  assert.equal(current.version,v3.version);assert.equal(current.config.statistics.method,config.statistics.method);
  assert.equal((await h.crf.detail(reviewer,studyId,first.id)).item.reason,ret.reason);
  assert.deepEqual((await h.crf.detail(reviewer,studyId,second.id)).item.published,done.published);
  const fixed=await tx.formVersion.findFirst({where:{...scope,id:formVersionId}});
  assert.equal(fixed.status,'locked');
  assert.deepEqual(fixed.schema,second.snapshot.form.schema);
  const audits=await tx.auditLog.findMany({where:{...scope,action:{in:['researchhub.crf.submit','researchhub.crf.return','researchhub.crf.publish','researchhub.protocol.preparation.import']}},select:{action:true,accountId:true}});
  assert.equal(audits.length,5);
  for(const audit of audits)assert.equal(audit.accountId,/crf\.(publish|return)$/.test(audit.action)?reviewer.accountId:author.accountId);
  await verifyActivation({tx,studies,core,f,author,protocolId:result.existing.protocolId,formVersionId});
  replay={author,reviewer,planId,studyId,before,selection,first,forReviewer,afterSubmit,returned,afterReturn,revised,second,forApproval,afterReopen,done,published,processed,configure,result,ret};
  throw rollback;
 });
 assert.fail('rollback marker missing');
 }catch(error){if(error!==rollback)throw error;}
 await withFixtureTransaction(env,'direct',async tx=>{
  const tenantId=prefix+'_tenant';
  assert.equal(await tx.tenant.count({where:{id:tenantId}}),0);
  assert.equal(await tx.researchArtifact.count({where:{tenantId}}),0);
  assert.equal(await tx.auditLog.count({where:{tenantId}}),0);
 },{readOnly:true});
 if(process.env.RH_P1_CRF_REPLAY==='1'){
  mkdirSync('.tmp/p1-forms25',{recursive:true,mode:0o700});
  writeFileSync('.tmp/p1-forms25/replay.json',JSON.stringify(replay),{mode:0o600});
 }
 console.log({privateVersions:[1,2,3],authorSelfDecision:403,staleVersion:409,independentReview:['returned','published'],visits:['EEG','other','other','EEG'],reviewAndTransferAuditCount:5,assignmentTasks:4,visitsStarted:4,approval:'executing',rolledBack:true});
});
