import test from 'node:test';
import assert from 'node:assert/strict';
import {rawMetrics,rawVersions,rawQualityVersion} from '../src/raw-technical-analysis.js';
import {analysisUrl,readAnalysisRoute,validAnalysisDefinition,validAnalysisPlan,validAnalysisManifest,canReleaseAnalysis} from '../src/formal-analysis-session.js';

const hash='a'.repeat(64);
function fixture(n=1,metric=rawMetrics[0]){
 const variable=metric.variable;
 const definition={
  schemaVersion:'t15-synthetic-plan-v1',dataClassification:'synthetic',purposeKey:'synthetic-research-only',method:'descriptive',
  statisticalUnit:'subject',protocolVersionId:'protocol',visitCode:'BASELINE',subjectIds:Array.from({length:n},(_,i)=>'s'+i),
  variables:[variable],reason:'合成采集质量描述',sourceKind:'raw_technical',...rawVersions,rawSourceHash:hash
 };
 const plan={studyId:'study',planId:'plan',definition,contentHash:hash,capabilities:{canSubmitPlan:true,canReviewPlan:true,canReleaseSnapshot:true},
  review:{reviewId:'review',sequence:1,decision:'approved',reason:'已核对'},snapshots:[],nextSnapshotsCursor:null};
 const rows=definition.subjectIds.map((subjectId,i)=>({
  subjectId,enrollmentId:'enrollment'+i,visitId:'visit'+i,protocolVersionId:'protocol',visitStatus:'completed',visitVersion:1,completionIntegrity:'current',
  cells:[{key:variable.key,value:0.5,missing:null,unit:variable.unit,source:{
   registrationId:'reg'+i,fileId:'file'+i,auditId:'audit'+i,version:rawQualityVersion,at:'2026-12-20T08:00:00Z',sha256:String(i).repeat(64),
   measurementHash:hash,acquisition:{samples:128}
  }}]
 }));
 const manifest={schemaVersion:'t15-formal-projection-v1',hashAlgorithm:'m10-canonical-manifest-sha256',studyId:'study',purposeKey:definition.purposeKey,
  protocolVersionId:'protocol',...rawVersions,sourceKind:'raw_technical',rawSourceHash:hash,visitCode:'BASELINE',statisticalUnit:'subject',executionPolicyVersionId:'policy',
  consentViewHash:hash,blindingViewHash:hash,analysisPlan:{id:'plan',contentHash:hash,reviewId:'review',reviewSequence:1},
  variables:[variable],rowCount:n,subjectCount:n,rows};
 return {plan,manifest};
}
test('visit prefill binds a complete triple and never shares a route with a saved plan, job or group',()=>{
 const params={rawModality:'audio',rawSubjectId:'s',rawProtocolVersionId:'protocol'};
 const route=readAnalysisRoute(analysisUrl('study',params).split('?')[1]);
 for(const [key,value] of Object.entries(params)){
  assert.equal(route[key],value);
  assert.throws(()=>analysisUrl('study',{...params,[key]:null}));
 }
 for(const bad of [{rawModality:'form'},{rawSubjectId:'../s'},{snapshotId:'snapshot'},{planId:'plan'},{jobId:'job'},{runGroupId:'group'}]){
  assert.throws(()=>analysisUrl('study',{...params,...bad}));
 }
});
test('one to three raw technical observations, one server-defined measure and a fixed source for release',()=>{
 for(const metric of rawMetrics)for(const n of [1,2,3]){
  const {plan,manifest}=fixture(n,metric),{rawSourceHash,...draft}=plan.definition;
  assert(validAnalysisDefinition(draft,{draft:true}));
  assert(!validAnalysisDefinition(plan.definition,{draft:true}));
  assert(!validAnalysisPlan({...plan,definition:draft},'study','plan'));
  assert(validAnalysisPlan(plan,'study','plan'));
  const preview={studyId:'study',planId:'plan',manifestHash:hash,manifest,evaluation:{status:'review_required',blockingCount:0,warningCount:0,blockingFingerprints:[]}};
  assert(canReleaseAnalysis(plan,preview));
  preview.evaluation={status:'blocked',blockingCount:1,warningCount:0,blockingFingerprints:['open-query']};
  assert(!canReleaseAnalysis(plan,preview));
 }
});
test('raw metadata does not relax original scope, variable or paired plan validation',()=>{
 const {plan:{definition}}=fixture();
 for(const delta of [{subjectIds:[]},{subjectIds:['a','b','c','d']},{subjectIds:['a','a']},{pairedVisitCode:'RECHECK'},
  {sourceKind:'other'},{rawSourceHash:'invalid'},{variables:[{...definition.variables[0],formVersionId:'form'}]},
  {variables:[{...definition.variables[0],value:15}]},{variables:[...definition.variables,...definition.variables]}]){
  assert(!validAnalysisDefinition({...definition,...delta}));
 }
 const form={...definition,variables:[{key:'f',fieldKey:'a',valueType:'number',unit:null,formVersionId:'form'}],sapVersion:'sap',variableMapVersion:'map'};
 delete form.sourceKind;delete form.rawSourceHash;
 assert(!validAnalysisDefinition(form));assert(validAnalysisDefinition({...form,subjectIds:['s1','s2','s3']}));
});
test('raw review rejects changed scope, mixed provenance, stale visits, non-finite measurements and repeated originals',()=>{
 for(const change of [
  m=>delete m.rawSourceHash,m=>m.rawSourceHash='c'.repeat(64),m=>m.sourceKind='form',m=>m.subjectCount=3,
  m=>m.rows[0].visitStatus='planned',m=>m.rows[0].completionIntegrity='requires_review',
  m=>m.rows[1].cells[0].source.sha256=m.rows[0].cells[0].source.sha256,
  m=>m.rows[0].cells[0].source.acquisition.samples++,m=>delete m.rows[0].cells[0].source.measurementHash,
  m=>m.rows[0].cells[0].source.ref={},m=>m.rows[0].cells[0].value=Infinity,m=>m.rows[0].cells[0].value=null,
  m=>m.rows[0].cells[0].source.version='old',m=>m.rows[0].cells[0].source.registrationId='',
  m=>m.rows[0].cells[0].source.fileId=m.rows[1].cells[0].source.fileId
 ]){
  const {manifest,plan}=fixture(2);change(manifest);assert(!validAnalysisManifest(manifest,plan));
 }
});
