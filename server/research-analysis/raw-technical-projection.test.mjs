import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {projectTechnical} from './raw-technical-projection.mjs';
import {validateT15Plan} from './t15-analysis-core.mjs';
import {rawVersions,rawMetrics} from '../../src/raw-technical-analysis.js';

const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
function fixture(metric=rawMetrics[0].variable){
 const observations=['one','two'].map(subjectId=>({subjectId,enrollmentId:'enroll-'+subjectId,visitId:'visit-'+subjectId}));
 const definition={sourceKind:'raw_technical',schemaVersion:'t15-synthetic-plan-v1',method:'descriptive',dataClassification:'synthetic',
  statisticalUnit:'subject',purposeKey:'synthetic-research-only',visitCode:'BASELINE',protocolVersionId:'protocol',
  subjectIds:observations.map(o=>o.subjectId),variables:[metric],reason:'Synthetic measurements only',...rawVersions};
 const mods={video:{gray:120,duplicates:0},tongue:{red:0,green:80,blue:65,uniform:false},eeg:{nonFinite:0,constantChannels:0,rms:0.3},audio:{peak:0.5,rms:0.25,fullScale:0}};
 return {tx:{},studyId:'study',user:{tenantId:'t',accountId:'author'},scope:{tenantId:'t',studyGroupId:'group',researchProjectId:'project'},
  definition,observations,hash,use:{decision:'allowed',executionPolicyVersionId:'approved',consentViewHash:hash('consent'),blindingViewHash:hash('blinding')},
  readVisit:async(tx,user,scope,id)=>{
   const {subjectId,enrollmentId}=observations.find(o=>o.visitId===id);
   return {id,subject:{id:subjectId},enrollmentId,protocolVersionId:'protocol',status:'completed',version:2,
    scheduleState:'scheduled',visitPlan:{code:'BASELINE'},completionIntegrity:'current'};
  },
  readTechnicalSource:async(tx,user,ctx,{subjectId,visitId,modality,enrollmentId,protocolVersionId})=>{
   const inspection={channels:1,sampleRateHz:16000,samplesPerEpoch:16,epochCount:1,width:4,height:4};
   const row={id:'registration-'+subjectId,modality_file_id:'file-'+subjectId,source_sha256:hash(subjectId),
    account_id:user.accountId,enrollment_id:enrollmentId,protocol_id:protocolVersionId};
   return {row,media:{inspection},auditId:'audit-'+subjectId,item:{id:row.id,version:2,state:'committed',
    study:{id:ctx.studyId},subject:{id:subjectId},visit:{id:visitId},source:{modality,inspection,sha256:row.source_sha256},
    quality:{state:'measured',at:'2026-12-20T00:00:00Z',version:'raw-technical-v1',values:{samples:16,...mods[modality]}}}};
  }};
}

test('technical plans reject supplied values, hashes, unknown fields, mixing with forms, and duplicate subjects',()=>{
 const {definition:d}=fixture();
 const submit=input=>validateT15Plan(input,{submitting:true});
 assert.deepEqual(submit(d),d);
 assert.throws(()=>validateT15Plan(d));
 for(const patch of [{rawSourceHash:hash('forged')},{subjectIds:[]},{subjectIds:['a','a']},{subjectIds:['a','b','c','d']},
  {pairedVisitCode:'RECHECK'},{sapVersion:'other'},{dataClassification:'clinical'},{visitCode:'OTHER'},
  ...[{value:4},{formVersionId:'form'},{fieldKey:'custom'},{unit:'mV'}].map(values=>({variables:[{...d.variables[0],...values}]}))])
  assert.throws(()=>submit({...d,...patch}));
});
test('seven measurements keep provenance, exact zero, and unchanged sources across reads',async()=>{
 for(const {variable} of rawMetrics){
  const args=fixture(variable),manifest=await projectTechnical(args);
  assert.equal(manifest.rowCount,2);
  const cell=manifest.rows[0].cells[0];
  assert.equal(cell.source.registrationId,'registration-one');
  assert(!('formVersionId' in cell.source));assert.equal(cell.missing,null);
  if(variable.fieldKey==='red')assert.equal(cell.value,0);
  args.definition.rawSourceHash=manifest.rawSourceHash;
  assert.deepEqual(await projectTechnical(args),manifest);
  args.use.consentViewHash=hash('new consent');
  await assert.rejects(projectTechnical(args),{code:'ANALYSIS_RAW_SOURCE_UNAVAILABLE'});
 }
});
test('unavailable, flagged, incompatible or duplicate measurements and changed bindings fail closed',async()=>{
 for(const mutate of [s=>s.item.quality.values.fullScale=1,s=>s.item.quality.values.peak=0,
  s=>s.item.quality.values.rms=NaN,s=>s.item.quality.state='pending',s=>s.item.quality.version='new',
  s=>s.item.visit.id='other',s=>s.row.enrollment_id='changed',s=>s.row.account_id='other',
  s=>s.item.source.sha256=s.row.source_sha256=hash('one'),s=>s.media.inspection.sampleRateHz=48000]){
  const args=fixture(),read=args.readTechnicalSource;
  args.readTechnicalSource=async(...params)=>{const result=await read(...params);if(result.item.subject.id==='two')mutate(result);return result;};
  await assert.rejects(projectTechnical(args),{code:'ANALYSIS_RAW_SOURCE_UNAVAILABLE'});
 }
});
