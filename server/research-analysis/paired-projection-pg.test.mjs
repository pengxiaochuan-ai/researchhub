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
import {pairedVersions} from '../../src/paired-analysis.js';
import {correctionImpactRepository} from '../research-capture/correction-impact-repository.mjs';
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

test('approved paired synthetic snapshot uses two current visits per subject, numeric operator, report labels and revocation',async()=>{
 assert.equal((await assertFixtureTarget(env)).databaseName,'wp01_test_full_baseline');
 const prefix=validateFixtureConfig(env).runId+'__paired_'+randomUUID().slice(0,8);
 await assert.rejects(withFixtureTransaction(env,'direct',async tx=>{
  const f=await createT15AnalysisFixture(tx,prefix),{scope,user,id,studyId}=f;
  await approveNewAnalysisFixtureAccount(tx,f);
  const later=await tx.visitPlan.create({data:{...scope,protocolVersionId:id.protocol,code:'RECHECK',name:'合成复查',sequence:2}});
  await tx.visitRequirement.create({data:{...scope,visitPlanId:later.id,kind:'form_response',code:'FORM',name:'合成观察记录',required:true,config:{formVersionId:id.form}}});
  for(const subject of f.subjects){
   const now=new Date();
   subject.later=(await tx.subjectVisit.create({data:{...scope,subjectId:subject.subjectId,enrollmentId:subject.enrollmentId,visitPlanId:later.id,protocolVersionId:id.protocol,status:'planned',scheduleState:'scheduled',anchorAt:now,targetDate:now,windowStart:now,windowEnd:now}})).id;
  }
  const prisma={withTenantTransaction:async(_t,_g,_p,fn)=>fn(tx),forTenant:()=>tx};
  const studies=createResearchStudiesService({prisma,scope:{product:'researchhub',allowedTenantIds:[id.tenant]},lockAuthorization:load('common/worker-publication','lockAuthorizationMutation'),createResearchProject:()=>{throw Error('unused creation');}});
  const core=createT15AnalysisCore({load,requireApprovedSyntheticScope:true});
  const api=createT15AnalysisService({studies,core}),ops=new StudyOperations(prisma);
  const definition={schemaVersion:'t15-synthetic-plan-v1',dataClassification:'synthetic',purposeKey:'synthetic-research-only',method:'descriptive',statisticalUnit:'subject',protocolVersionId:id.protocol,visitCode:'BASELINE',pairedVisitCode:'RECHECK',subjectIds:f.subjects.map(s=>s.subjectId).reverse(),variables:f.schema.fields.slice(0,2).map(v=>({key:v.key,fieldKey:v.key,formVersionId:id.form,valueType:v.type,unit:null})),...pairedVersions,reason:'Synthetic paired descriptive plan'};
  await setContext(tx,user,id.group,id.project);await tx.$executeRawUnsafe('SET LOCAL ROLE aisci_app');
  await assert.rejects(()=>api.submitPlan(user,studyId,{requestKey:prefix+'-early',definition}),e=>e.code==='ANALYSIS_PAIR_INVALID');
  for(const [i,subject] of f.subjects.entries())for(const [j,visit] of [subject.visitId,subject.later].entries()){
   const key=prefix+'-'+i+'-'+j;
   await ops.updateVisitInTransaction(tx,user,visit,{status:'in_progress',expectedVersion:0},id.group,id.project);
   const a=await assign(tx,user,scope,visit,id.form);
   const answers={value:j?[4,0,2][i]:i,completed:true,optional_value:!j&&i===0?null:i+j};
   const saved=await write(tx,user,scope,a.id,{requestKey:key+'-submit',expectedVersion:0,kind:'submit',answers});
   const checked=await review(tx,user,scope,a.id,{requestKey:key+'-review',expectedVersion:saved.version,expectedRef:saved.ref,kind:'review_approved'});
   await review(tx,user,scope,a.id,{requestKey:key+'-lock',expectedVersion:checked.version,expectedRef:saved.ref,kind:'lock'});
   await ops.completeVisitInTransaction(tx,user,visit,{expectedVersion:1},id.group,id.project);
  }
  const {planId}=await api.submitPlan(user,studyId,{requestKey:prefix+'-plan',definition});
  await assert.rejects(()=>api.preview(user,studyId,planId),e=>e.code==='ANALYSIS_PLAN_NOT_APPROVED');
  await api.reviewPlan(user,studyId,planId,{requestKey:prefix+'-approve',expectedSequence:0,decision:'approved',reason:'Reviewed paired scope'});
  const plan=await api.readPlan(user,studyId,planId),preview=await api.preview(user,studyId,planId);
  assert(validAnalysisPreview(preview,plan));
  const {snapshotId}=await api.release(user,studyId,planId,{requestKey:prefix+'-release',previewHash:preview.manifestHash,reason:'Approved paired data'});
  const snapshot=await api.readSnapshot(user,studyId,snapshotId,'dispatch');
  assert(validAnalysisSnapshot(snapshot,plan,snapshotId));
  for(const side of ['baseline','followup']){
   const source=snapshot.manifest.rows[0].cells.find(c=>c.key==='value_'+side).source;
   const impacted=await correctionImpactRepository.list(tx,scope,{studyId,assignmentId:source.ref.assignmentId,kind:'analysis',limit:10,after:''});
   assert.deepEqual(impacted.map(row=>row.id),[snapshotId]);
  }
  const input=buildInput(snapshot);
  assert.deepEqual(input.rows.map(r=>r.values.value_change),[4,-1,0]);
  assert.deepEqual(input.rows.map(r=>r.values.optional_value_change),[null,1,1]);
  const [status,response]=JSON.parse(execFileSync('python3',['-B','-c','import json,sys;from descriptive_statistics import execute_descriptive_statistics;print(json.dumps(execute_descriptive_statistics(json.load(sys.stdin))))'],{cwd:'services/research-methods',input:JSON.stringify(input)}));
  assert.equal(status,200);
  const stats=response.outputs.columns;
  assert.equal(stats.value_change.mean,1);
  assert.equal(stats.value_change.sampleStdDev,Math.sqrt(7));
  assert.equal(stats.optional_value_change.observed,2);
  assert.equal(stats.optional_value_change.missing,1);
  const presentation=await readT17Presentation(tx,scope,snapshot.manifest,{normalizeSchema:load('study-operations/study-forms-policy','normalizeFormSchema'),canonicalManifestHash:core.hash});
  assert.match(presentation.variables.find(v=>v.key==='value_change').label,/复查减基线/);
  await api.reviewPlan(user,studyId,planId,{requestKey:prefix+'-revoke',expectedSequence:1,decision:'revoked',reason:'Synthetic revocation'});
  await assert.rejects(()=>api.readSnapshot(user,studyId,snapshotId,'publish'),e=>e.code==='ANALYSIS_PLAN_NOT_APPROVED');
  throw Error('PAIRED_SYNTHETIC_ROLLBACK');
 }),/PAIRED_SYNTHETIC_ROLLBACK/);
});
