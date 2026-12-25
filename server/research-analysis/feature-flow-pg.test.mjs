import test from 'node:test';
import assert from 'node:assert/strict';
import {createT15AnalysisCore} from './t15-analysis-core.mjs';
import {createT15AnalysisService} from './t15-analysis-service.mjs';
import {readAnalysisMode} from '../research-studies/analysis-mode.mjs';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';
import {decodeFeatureArchive} from './feature-decode.mjs';
import {measureFeatureCandidate} from './feature-candidates.mjs';
import {availableSubjects,currentProtocol} from './feature-flow-sources.mjs';
import {withFeatureFlowFixture} from './feature-flow-fixture.mjs';

test('P1 feature original fixture guards the local DB, registers three modalities and rolls back',async()=>{
 await withFeatureFlowFixture(async f=>{
  const {tx,subjects,owner,admin,id,registrations,assignments}=f;
  assert.equal(owner.role,'researcher');
  assert.equal(admin.role,'tenant_admin');
  assert.notEqual(owner.accountId,admin.accountId);
  assert.equal(subjects.length,3);
  assert.equal(assignments.length,5);
  assert.equal(registrations.length,14);
  assert.equal(new Set(registrations.map(r=>r.registrationId)).size,14);
  assert.equal(new Set(registrations.map(r=>r.auditId)).size,14);
  assert.equal(new Set(registrations.map(r=>r.fileId)).size,14);
  assert.equal(await tx.subjectVisit.count({where:{tenantId:id.tenant,status:'completed'}}),5);
  assert.equal(await tx.modalityFile.count({where:{tenantId:id.tenant,createdBy:owner.accountId,kind:'raw'}}),14);
  const core=createT15AnalysisCore({load:runtimeDependencies().load,readTechnicalSource:f.ingests.readTechnicalSource,requireApprovedSyntheticScope:true});
  const analysis=createT15AnalysisService({core,studies:f.studies});
  for(const user of [owner,admin]){
   const mode=await readAnalysisMode({analysis,studies:f.studies,user,studyId:f.studyId});
   assert.equal(mode.schemaVersion,'t15-synthetic-plan-v1');
   const list=await analysis.list(user,f.studyId);
   assert.deepEqual(list.items,[]);
   assert.equal(list.capabilities.canReviewPlan,user===admin);
  }
  const featureContext={tx,user:owner,scope:f.scope,studyId:f.studyId,mediaScopeKey:f.scopeKey,core};
  // Previous call used the independent admin. Re-enter the study through the
  // ordinary user's permissions to avoid reusing the last actor's RLS context.
  await f.studies.withResearchStudyTransaction(owner,f.studyId,'read',async()=>{
   const available=await availableSubjects(featureContext,id.protocol);
   assert.deepEqual(available.map(x=>x.id),f.definition.subjectIds);
   const protocol=await currentProtocol(featureContext,id.protocol);
   assert.deepEqual(protocol.visits.map(v=>v.code),f.visits);
  });
  const context={...f.scope,studyId:f.studyId,executionProjectId:id.project};
  const tolerance={tongue:0,audio:0,eeg:1e-5};
  const maxError={tongue:0,audio:0,eeg:0};
  const verified=[];
  for(const reg of registrations){
   const {subjectId,visitId,modality,expected}=reg;
   const subject=subjects.find(s=>s.subjectId===subjectId);
   const visitCode=f.visits[visitId===subject.visitId?0:1];
   const binding={subjectId,visitId,enrollmentId:subject.enrollmentId,protocolVersionId:id.protocol,modality,visitCode};
   const {item,media,auditId}=await f.ingests.readFeatureSource(tx,owner,context,binding);
   assert.equal(auditId,reg.auditId);
   const {sha256,byteSize}=item.source;
   const conditions=f.conditions[modality],selection=f.selection[modality];
   const stream=await f.storage.getStream(media.storage_key);
   const decoded=await decodeFeatureArchive({modality,conditions,selection,stream,sha256,byteSize,extension:media.extension});
   const receipt=measureFeatureCandidate(modality,conditions,decoded.data,decoded.mask);
   assert.equal(receipt.state,'measured');
   const error=Math.abs(receipt.value-expected);
   assert.ok(error<=tolerance[modality],modality+' outside calibration tolerance: '+error);
   maxError[modality]=Math.max(maxError[modality],error);
   verified.push({subject:subject.subjectCode,visit:visitCode,modality,expected,actual:receipt.value,unit:receipt.unit,
    operator:receipt.operator,error,tolerance:tolerance[modality],bytes:byteSize,sha256,inputHash:receipt.inputHash,
    conditionsHash:receipt.conditionsHash,...(modality==='tongue'?{maskHash:receipt.maskHash,pixels:receipt.selected}:{})});
  }
  if(process.env.RH_FEATURE_FIXTURE_RECEIPTS==='1')for(const row of verified)console.log('CALIBRATION',JSON.stringify(row));
  console.log('Maximum absolute errors from known stimuli',maxError);
  console.log('Technical quality and independent submission/review confirmed for 14 originals and 5 visits.');
 });
});

test('P1: incompatible dimensions and saturated samples remain visible in the second visit source',async()=>{
 await withFeatureFlowFixture(async f=>{
  const follow=f.registrations.filter(r=>r.visitId===f.subjects[1].later);
  assert.equal(follow.length,2);
  const context={...f.scope,studyId:f.studyId,executionProjectId:f.id.project};
  for(const {subjectId,visitId,modality,quality} of follow){
   const binding={subjectId,visitId,enrollmentId:f.subjects[1].enrollmentId,protocolVersionId:f.id.protocol,modality,visitCode:'RECHECK'};
   const {item,media}=await f.ingests.readFeatureSource(f.tx,f.owner,context,binding);
   const conditions=f.conditions[modality],selection=f.selection[modality];
   if(modality==='tongue'){
    assert.equal(media.inspection.width,144);
    assert.notEqual(media.inspection.width,conditions.width);
    continue;
   }
   assert.equal(modality,'audio');
   assert.equal(quality.values.fullScale,1);
   const {sha256,byteSize}=item.source;
   const stream=await f.storage.getStream(media.storage_key);
   const decoded=await decodeFeatureArchive({modality,conditions,selection,stream,sha256,byteSize,extension:media.extension});
   const failed=measureFeatureCandidate(modality,conditions,decoded.data);
   assert.equal(failed.state,'failed');
   assert.equal(failed.reason,'saturated');
   assert(!Object.hasOwn(failed,'value'));
   console.log('Non-comparable 144x128 image and failed audio at negative full scale, no numeric value returned.');
  }
 },{faults:true});
});
