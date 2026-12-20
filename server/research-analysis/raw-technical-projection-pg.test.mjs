import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {approveNewAnalysisFixtureAccount} from './analysis-admission-fixture.mjs';
import {createT15AnalysisCore} from './t15-analysis-core.mjs';
import {createT15AnalysisService} from './t15-analysis-service.mjs';
import {createT15AnalysisFixture} from './t15-analysis-fixture.mjs';
import {createResearchStudiesService} from '../research-studies/commands.mjs';
import {setContext} from '../research-studies/repository.mjs';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';
import {validAnalysisPreview,validAnalysisSnapshot} from '../../src/formal-analysis-session.js';
import {rawMetrics,rawVersions} from '../../src/raw-technical-analysis.js';
import {readT17Presentation} from './t17-report-presentation.mjs';
import {loadFixtureInput} from '../../../app/server/scripts/wp01/local-config.mjs';
import {assertFixtureTarget,withFixtureTransaction,validateFixtureConfig} from '../../../app/server/scripts/wp01/fixture-guard.mjs';
const {env}=loadFixtureInput('../.superpowers/sdd/implementation-plan/wp01-full-baseline-target.json');
const {load}=runtimeDependencies();
const assign=load('study-operations/formal-response-assignment','assignVisitFormInTransaction');
const write=load('study-operations/formal-response-commands','writeAnswersInTransaction');
const review=load('study-operations/formal-response-review','reviewFormalResponseInTransaction');
const StudyOperations=load('study-operations/study-operations.service','StudyOperationsService');
const buildInput=load('research-methods/descriptive-analysis-policy','buildDescriptiveInput');

test('single measured file uses approval, release, native worker input, report and stale-source guard',async()=>{
 assert.equal((await assertFixtureTarget(env)).databaseName,'wp01_test_full_baseline');
 const prefix=validateFixtureConfig(env).runId+'__raw_'+randomUUID().slice(0,8);
 await assert.rejects(withFixtureTransaction(env,'direct',async tx=>{
  const f=await createT15AnalysisFixture(tx,prefix),{scope,user,id,studyId}=f;
  await approveNewAnalysisFixtureAccount(tx,f);
  const prisma={withTenantTransaction:async(_t,_g,_p,fn)=>fn(tx),forTenant:()=>tx};
  const studies=createResearchStudiesService({prisma,scope:{product:'researchhub',allowedTenantIds:[id.tenant]},lockAuthorization:load('common/worker-publication','lockAuthorizationMutation'),createResearchProject:()=>{throw Error('unused creation');}});
  // Only the storage boundary is synthetic. This test uses the actual approved
  // policy, visit completion, T15 services, transaction and numeric operator.
  let value=0.125;
  const readTechnicalSource=async(client,actor,ctx,binding)=>{
   assert.equal(client,tx);assert.equal(ctx.studyId,studyId);
   assert.equal(actor.accountId,user.accountId);assert.equal(binding.visitId,f.subjects[0].visitId);
   const inspection={channels:1,sampleRateHz:16000,bitsPerSample:16};
   const row={account_id:user.accountId,protocol_id:id.protocol,enrollment_id:binding.enrollmentId,
    id:'reg',modality_file_id:'file',source_sha256:'a'.repeat(64)};
   return {row,media:{inspection},auditId:'audit',item:{id:row.id,state:'committed',version:2,
    study:{id:studyId},subject:{id:binding.subjectId},visit:{id:binding.visitId},
    source:{sha256:row.source_sha256,modality:'audio',inspection},
    quality:{state:'measured',version:'raw-technical-v1',at:'2026-12-19T09:00:00Z',
     values:{samples:16000,rms:value,peak:0.25,fullScale:0}}}};
  };
  const core=createT15AnalysisCore({load,requireApprovedSyntheticScope:true,readTechnicalSource});
  const api=createT15AnalysisService({studies,core}),ops=new StudyOperations(prisma);
  const definition={schemaVersion:'t15-synthetic-plan-v1',dataClassification:'synthetic',purposeKey:'synthetic-research-only',method:'descriptive',statisticalUnit:'subject',protocolVersionId:id.protocol,visitCode:'BASELINE',sourceKind:'raw_technical',
   subjectIds:[f.subjects[0].subjectId],variables:[rawMetrics[0].variable],...rawVersions,reason:'Synthetic raw technical verification'};
  await setContext(tx,user,id.group,id.project);await tx.$executeRawUnsafe('SET LOCAL ROLE aisci_app');
  await assert.rejects(()=>api.submitPlan(user,studyId,{requestKey:prefix+'-early',definition}),e=>e.code==='ANALYSIS_RAW_SOURCE_UNAVAILABLE');
  {
   const key=prefix+'-one',visit=f.subjects[0].visitId;
   await ops.updateVisitInTransaction(tx,user,visit,{status:'in_progress',expectedVersion:0},id.group,id.project);
   const a=await assign(tx,user,scope,visit,id.form);
   const answers={value:3,completed:true};
   const saved=await write(tx,user,scope,a.id,{requestKey:key+'-submit',expectedVersion:0,kind:'submit',answers});
   const checked=await review(tx,user,scope,a.id,{requestKey:key+'-review',expectedVersion:saved.version,expectedRef:saved.ref,kind:'review_approved'});
   await review(tx,user,scope,a.id,{requestKey:key+'-lock',expectedVersion:checked.version,expectedRef:saved.ref,kind:'lock'});
   await ops.completeVisitInTransaction(tx,user,visit,{expectedVersion:1},id.group,id.project);
  }
  const {planId}=await api.submitPlan(user,studyId,{requestKey:prefix+'-plan',definition});
  await assert.rejects(()=>api.preview(user,studyId,planId),e=>e.code==='ANALYSIS_PLAN_NOT_APPROVED');
  await api.reviewPlan(user,studyId,planId,{requestKey:prefix+'-approve',expectedSequence:0,decision:'approved',reason:'Reviewed technical scope'});
  const plan=await api.readPlan(user,studyId,planId),preview=await api.preview(user,studyId,planId);
  assert(validAnalysisPreview(preview,plan));
  const {snapshotId}=await api.release(user,studyId,planId,{requestKey:prefix+'-release',previewHash:preview.manifestHash,reason:'Approved technical data'});
  const snapshot=await api.readSnapshot(user,studyId,snapshotId,'dispatch');
  assert(validAnalysisSnapshot(snapshot,plan,snapshotId));
  const input=buildInput(snapshot);
  assert.equal(input.rows.length,1);
  assert.equal(input.rows[0].values.raw_audio_rms,0.125);
  assert(!JSON.stringify(input).includes('registrationId'));
  const [status,response]=JSON.parse(execFileSync('python3',['-B','-c','import json,sys;from descriptive_statistics import execute_descriptive_statistics;print(json.dumps(execute_descriptive_statistics(json.load(sys.stdin))))'],{cwd:'services/research-methods',input:JSON.stringify(input)}));
  assert.equal(status,200);
  const stats=response.outputs.columns;
  assert.equal(stats.raw_audio_rms.mean,0.125);
  assert.equal(stats.raw_audio_rms.observed,1);
  assert.equal(stats.raw_audio_rms.sampleStdDev,null);
  const presentation=await readT17Presentation(tx,scope,snapshot.manifest,{normalizeSchema:load("study-operations/study-forms-policy","normalizeFormSchema"),canonicalManifestHash:core.hash});
  assert.match(presentation.variables[0].label,/均方根/);
  value=0.2;
  for(const phase of ['snapshot','dispatch','publish','export']){
   await assert.rejects(()=>api.readSnapshot(user,studyId,snapshotId,phase),{code:'ANALYSIS_RAW_SOURCE_UNAVAILABLE'});
  }
  value=0.125;
  await api.reviewPlan(user,studyId,planId,{requestKey:prefix+'-revoke',expectedSequence:1,decision:'revoked',reason:'Synthetic revocation'});
  await assert.rejects(()=>api.readSnapshot(user,studyId,snapshotId,'publish'),e=>e.code==='ANALYSIS_PLAN_NOT_APPROVED');
  throw Error('RAW_TECHNICAL_ROLLBACK');
 }),/RAW_TECHNICAL_ROLLBACK/);
});
