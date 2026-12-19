import test from 'node:test';
import assert from 'node:assert/strict';
import {pairedProjection,verifyPairedVisits} from './paired-projection.mjs';
import {validateT15Plan} from './t15-analysis-core.mjs';
import {validAnalysisDefinition,validAnalysisManifest} from '../../src/formal-analysis-session.js';
import {pairedVersions} from '../../src/paired-analysis.js';
const hash='a'.repeat(64);
const variable={key:'value',formVersionId:'form',fieldKey:'value',valueType:'number',unit:'分'};
const definition={schemaVersion:'t15-synthetic-plan-v1',dataClassification:'synthetic',purposeKey:'synthetic-research-only',method:'descriptive',statisticalUnit:'subject',protocolVersionId:'protocol',visitCode:'BASELINE',pairedVisitCode:'RECHECK',subjectIds:['s1','s3','s2'],variables:[variable],...pairedVersions,reason:'Synthetic test'};
const plan={studyId:'study',definition,planId:'plan',contentHash:hash,review:{reviewId:'review',sequence:1,decision:'approved'}};
function visit(subjectId,visitCode,value){
 const visitId=subjectId+'-'+visitCode;
 return {visitCode,subjectId,visitId,enrollmentId:'e-'+subjectId,protocolVersionId:'protocol',visitVersion:2,completionIntegrity:'current',visitStatus:'completed',cells:[{
  key:'value',unit:'分',value,missing:value===null?'null':null,source:{formVersionId:'form',fieldKey:'value',formDefinitionHash:hash,responseVersion:3,ref:{assignmentId:'a-'+visitId,responseId:'r-'+visitId,revisionNo:1,contentHash:hash}}
 }]};
}
function raw(){
 return {schemaVersion:'t15-formal-projection-v1',hashAlgorithm:'m10-canonical-manifest-sha256',studyId:'study',purposeKey:definition.purposeKey,protocolVersionId:'protocol',...pairedVersions,statisticalUnit:'subject_visit',executionPolicyVersionId:'policy',consentViewHash:hash,blindingViewHash:hash,analysisPlan:{id:'plan',contentHash:hash,reviewId:'review',reviewSequence:1},subjectCount:3,rowCount:6,variables:[variable],
 rows:[visit('s2','RECHECK',null),visit('s1','BASELINE',0),visit('s3','BASELINE',4),visit('s1','RECHECK',2),visit('s3','RECHECK',0),visit('s2','BASELINE',1)]};
}
test('paired plan versions, explicit followup, unique numeric sources and column budget are bound',()=>{
 assert(validAnalysisDefinition(definition));assert.deepEqual(validateT15Plan(definition),definition);
 for(const change of [{pairedVisitCode:'BASELINE'},{pairedVisitCode:null},{pairedVisitCode:'a b'},{sapVersion:'old'},{variableMapVersion:'old'},{variables:[{...variable,valueType:'boolean'}]},{variables:[variable,{...variable,key:'duplicate'}]},{variables:Array.from({length:11},(_,i)=>({...variable,key:'v'+i,fieldKey:'f'+i}))}]){
  const invalid={...definition,...change};
  assert(!validAnalysisDefinition(invalid));assert.throws(()=>validateT15Plan(invalid));
 }
 assert.throws(()=>validateT15Plan({...definition,values:[100]}));
});
test('only later non-repeatable visits mapped to the same version qualify',async()=>{
 const plans=['BASELINE','RECHECK'].map((code,i)=>({code,sequence:i+1,requirements:[{kind:'form_response',config:{formVersionId:'form'}}]}));
 const check=rows=>verifyPairedVisits({visitPlan:{findMany:async()=>rows}},{},definition);
 await check(plans);
 for(const change of [{allowRepeat:true},{sequence:1},{requirements:[]},{code:'another'}])await assert.rejects(check([plans[0],{...plans[1],...change}]),{code:'ANALYSIS_PAIR_INVALID'});
});
test('joins by subject and enrollment, keeps zero, negative, missing and both original references',()=>{
 const m=pairedProjection(raw(),definition);
 assert(validAnalysisManifest(m,plan));
 assert.deepEqual(m.rows.map(r=>r.cells.map(c=>c.value)),[[0,2,2],[1,null,null],[4,0,-4]]);
 assert.equal(m.rows[1].cells[2].missing,'null');
 assert.deepEqual(m.rows[2].cells.map(c=>c.source.ref.assignmentId),['a-s3-BASELINE','a-s3-RECHECK','a-s3-RECHECK']);
 assert.equal(m.rows[2].cells[2].source.baselineRef.assignmentId,'a-s3-BASELINE');
});
test('ambiguous pair, different enrollment or form, stale visits and nonfinite changes fail closed',()=>{
 for(const mutate of [r=>r.pop(),r=>r.push(r[0]),r=>r[0].enrollmentId='another',r=>r[2].completionIntegrity='requires_review',r=>r[2].visitStatus='planned',r=>r[3].cells[0].source.formDefinitionHash='c'.repeat(64),r=>{r[1].cells[0].value=Number.MAX_VALUE;r[3].cells[0].value=-Number.MAX_VALUE;}]){
  const input=raw();mutate(input.rows);
  assert.throws(()=>pairedProjection(input,definition),{code:'ANALYSIS_PAIR_INVALID'});
 }
});
test('mismatched derived values, cross-subject links and stale follow-up snapshots are rejected before release',()=>{
 for(const mutate of [r=>r.cells[2].value=42,r=>r.cells[2].source.baselineRef={...r.cells[2].source.baselineRef,revisionNo:3},r=>r.followupVisit.subjectId='another',r=>r.followupVisit.visitId=r.visitId,r=>r.followupVisit.completionIntegrity='requires_review']){
  const m=pairedProjection(raw(),definition);mutate(m.rows[0]);assert(!validAnalysisManifest(m,plan));
 }
});
