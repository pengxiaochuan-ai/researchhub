import {ratingSheets} from '../research-capture/visit-rating-sheets.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';
import {createResearchFormAdapter} from '../research-capture/form-core-adapter.mjs';
import {getSourceFormProfile} from '../research-capture/source-profiles.mjs';
import {scoreField} from '../research-execution/outcome-score.mjs';
import {validateT15Plan} from './t15-analysis-core.mjs';
import {createT15FormalProjectionReader,assertT15ProjectionCurrent} from './t15-formal-projection.mjs';
import {pairedProjection} from './paired-projection.mjs';
import {deriveT17Presentation} from './t17-report-presentation.mjs';
import {analysisOptions,displayField} from '../../src/analysis-form-options.js';
import {validAnalysisManifest,validAnalysisDefinition,pairedVersions,displayAnalysisCell,validAnalysisPreview,validAnalysisSnapshot,syntheticPlanVersions} from '../../src/formal-analysis-session.js';

const deps=runtimeDependencies(),policy=createResearchFormAdapter(deps).policy;
const hash=deps.load('research-methods/data-quality-release-policy','canonicalManifestHash');
const normalize=deps.load('study-operations/study-forms-policy','normalizeFormSchema');
const workerInput=deps.load('research-methods/descriptive-analysis-policy','buildDescriptiveInput');
const scope={tenantId:'tenant',studyGroupId:'group',researchProjectId:'project'};
function answers(form,subject,followup){
 if(form.id==='fang'){
  const present=['main_distension_pain','main_depressed_emotion','secondary_globus','secondary_emotional_trigger','tongue_pale_red','pulse_wiry'];
  if(subject==='s2'&&followup)present.push('pulse_deep_wiry');
  return {...Object.fromEntries(form.schema.fields.map(f=>[f.key,present.includes(f.key)?'present':'absent'])),tongue_category:'met',pulse_category:'met'};
 }
 const values=Object.fromEntries(form.schema.fields.filter(f=>f.required).map(f=>[f.key,0]));
 if(form.id==='phq9')values.phq9_q1=followup?0:2;
 if(form.id==='hamd17'&&subject==='s3'&&followup)values.hamd17_raw_16=3;
 return values;
}
function fixture(paired=true){
 const forms=['phq9-zh-CN-v1','fang-2023-table5-v1','hamd17-items-v1'].map(key=>{
  const {schema,scoring}=key==='hamd17-items-v1'?ratingSheets.find(f=>f.scoring.algorithm===key):getSourceFormProfile(key);
  const form={id:key.split('-')[0],status:'published',schema,scoring};
  return {...form,scoreField:scoreField(form)};
 });
 const requirements=forms.map(f=>({kind:'form_response',config:{formVersionId:f.id}}));
 const baseline={code:'BASELINE',name:'入组',requirements},later={code:'V4',name:'八周',requirements};
 const outcomes=forms.map(f=>({id:f.id+'-outcome',versionNumber:1,role:f===forms[0]?'primary':'secondary',sourceType:'form_score',scoreKey:f.id+'_total',scoreFormId:f.id,timepointCode:f===forms[0]?'BASELINE':'V4'}));
 const refs=outcomes.map(o=>({outcomeDefinitionId:o.id,versionNumber:o.versionNumber}));
 const protocol={primaryOutcomes:refs.slice(0,1),secondaryOutcomes:refs.slice(1)};
 const options={forms,outcomes,protocol,baseline,later};
 const variables=analysisOptions(options).totals.map(({variable},i)=>({...variable,key:'v'+(i+1)}));
 const definition={schemaVersion:'t15-synthetic-plan-v1',dataClassification:'synthetic',purposeKey:'synthetic-research-only',method:'descriptive',statisticalUnit:'subject',protocolVersionId:'protocol',visitCode:'BASELINE',subjectIds:['s1','s2','s3'],variables,...(paired?{...pairedVersions,pairedVisitCode:'V4'}:syntheticPlanVersions),reason:'核对三个总分及配对变化'};
 const plan={studyId:'study',planId:'plan',review:{reviewId:'review',sequence:1,decision:'approved'},contentHash:hash(definition),definition};
 const observations=[],visits=new Map(),sources=new Map();
 for(const subjectId of definition.subjectIds)for(const {code} of paired?[later,baseline]:[baseline]){
  const visitId=subjectId+'-'+code,enrollmentId='enroll-'+subjectId;
  visits.set(visitId,{id:visitId,subject:{id:subjectId},enrollmentId,protocolVersionId:'protocol',visitPlan:{code},status:'completed',scheduleState:'scheduled',version:1,completionIntegrity:'current'});
  const sourceRefs=forms.map(form=>{
   const id=visitId+'-'+form.id,values=answers(form,subjectId,code===later.code);
   const score=policy.scorePublishedFormResponse(form.schema,form.scoring,values);
   const ref={assignmentId:id,responseId:'r-'+id,revisionNo:1,contentHash:hash({values,score})};
   const revision={ref,formVersionId:form.id,answers:values,score,scoreAlgorithm:score.algorithm};
   const current={assignment:{id,subjectId,enrollmentId,subjectVisitId:visitId,formVersion:form},
    response:{ref,locked:true,status:'submitted',version:4,review:'review_approved'}};
   sources.set(id,{current,revision});
   return ref;
  });
  observations.push({subjectId,enrollmentId,visitId,visitCode:code,sources:sourceRefs});
 }
 const reader=createT15FormalProjectionReader({
  lockSources:async()=>{},authorizeUse:async()=>({decision:'allowed',executionPolicyVersionId:'policy',consentViewHash:'a'.repeat(64),blindingViewHash:'b'.repeat(64)}),
  readVisit:async(_,u,s,id)=>visits.get(id),readResponse:async(_,u,s,id)=>sources.get(id).current,
  readRevision:async(_,u,s,id)=>sources.get(id).revision,normalizeSchema:normalize,canonicalManifestHash:hash
 });
 const read=()=>reader.read({}, {tenantId:scope.tenantId,accountId:'tester'},scope,{...definition,studyId:plan.studyId,observations,statisticalUnit:paired?'subject_visit':'subject'});
 return {options,plan,definition,sources,read,forms};
}
test('only the matching fixed outcome, version, form and visit are marked, including all-select Table 5',()=>{
 const {options,forms}=fixture();
 const choices=analysisOptions(options);
 assert.deepEqual(choices.defaults.map(x=>x.variable.fieldKey),['phq9_total','fang_total','hamd17_total']);
 assert.equal(choices.totals[0].roles[0],'入组 · 主要结局');
 assert.equal(choices.totals[1].roles[0],'八周 · 次要结局');
 assert(!choices.items.some(x=>x.form.id==='fang'));
 assert.equal(analysisOptions({...options,later:null}).defaults.length,1);
 const changed={...options.later,requirements:options.later.requirements.slice(1)};
 assert.equal(analysisOptions({...options,later:changed}).totals.length,2);
 for(const delta of [{role:'other'},{sourceType:'data_field'},{versionNumber:2},{scoreFormId:'other'},{timepointCode:'V3'},{scoreKey:'other'}]){
  const outcomes=options.outcomes.map(o=>({...o,...delta}));
  assert.equal(analysisOptions({...options,outcomes}).defaults.length,0);
 }
 assert.equal(displayField(forms[0],choices.totals[0].variable).label,forms[0].scoreField.label);
});
test('score variables survive the plan, immutable revision, paired release, worker and fixed report presentation',async()=>{
 const {definition,plan,forms,read}=fixture();
 assert.deepEqual(validateT15Plan(definition),definition);
 assert(validAnalysisDefinition(definition));
 const raw=await read();
 const manifest={...structuredClone(pairedProjection(raw.manifest,definition)),analysisPlan:{id:plan.planId,contentHash:plan.contentHash,reviewId:'review',reviewSequence:1}};
 assert(validAnalysisManifest(manifest,plan));
 const run=workerInput({basis:{manifestHash:hash(manifest)},manifest});
 assert.deepEqual({...run.rows[0].values},{v1_baseline:2,v1_followup:0,v1_change:-2,v2_baseline:24,v2_followup:24,v2_change:0,v3_baseline:0,v3_followup:0,v3_change:0});
 assert.equal(run.rows[1].values.v2_change,null);
 assert.equal(run.rows[2].values.v3_change,null);
 assert.match(displayAnalysisCell(manifest.rows[1].cells[5]),/计分不完整/);
 const presentation=()=>deriveT17Presentation(manifest,forms,normalize,hash);
 const result=presentation();
 assert.equal(result.variables.length,9);
 assert.equal(result.variables[5].label,forms[1].scoreField.label+' · 配对变化（V4 复查减基线）');
 assert.equal(result.variables[5].unit,'分');
 delete manifest.rows[0].cells[0].source.kind;
 assert(!validAnalysisManifest(manifest,plan));
 assert.throws(presentation,{code:'REPORT_SOURCE_INVALID'});
});
test('invalid source, forged answers, missing review and corrections cannot use a stale total',async()=>{
 const {definition,sources,read}=fixture();
 for(const delta of [{source:'answers'},{fieldKey:'other'},{unit:null},{valueType:'integer'},{value:11}]){
  const invalid={...definition,variables:[{...definition.variables[0],...delta}]};
  assert.throws(()=>validateT15Plan(invalid));
 }
 const {revision,current}=sources.get('s1-BASELINE-phq9');
 const before=await read();
 current.response.locked=false;
 await assert.rejects(read(),{code:'ANALYSIS_SOURCE_NOT_REVIEWED'});
 current.response.locked=true;current.response.review='review_returned';
 await assert.rejects(read(),{code:'ANALYSIS_SOURCE_NOT_REVIEWED'});
 current.response.review='review_approved';current.response.version++;
 const after=await read();
 assert.throws(()=>assertT15ProjectionCurrent(before.manifestHash,after),{code:'ANALYSIS_BASIS_STALE'});
 revision.score.total=20;
 await assert.rejects(read(),{code:'FORM_SCORE_MISMATCH'});
 revision.score.total=2;
 revision.answers.phq9_total=20;
 delete definition.variables[0].source;
 await assert.rejects(read(),{code:'ANALYSIS_FIELD_MAPPING_INVALID'});
});

test('S05 three baseline totals bind one source contract through preview, snapshot, calculation and report',async()=>{
 const {plan,forms,read}=fixture(false);
 const raw=await read(),manifest={...structuredClone(raw.manifest),
  analysisPlan:{id:plan.planId,contentHash:plan.contentHash,reviewId:'review',reviewSequence:1}};
 const manifestHash=hash(manifest);
 const preview={studyId:plan.studyId,planId:plan.planId,manifestHash,manifest,
  evaluation:{status:'review_required',blockingCount:0,warningCount:0,blockingFingerprints:[]}};
 const basis={type:'study-analysis-snapshot',studyId:plan.studyId,planId:plan.planId,planReviewId:plan.review.reviewId,
  snapshotId:'snapshot',manifestHash,qualityGateId:'gate',qualityGateVersion:1};
 for(const k of ['purposeKey','protocolVersionId','sapVersion','variableMapVersion','executionPolicyVersionId','consentViewHash','blindingViewHash'])basis[k]=manifest[k];
 const snapshot={basis,manifest,qualityGate:{id:'gate',manifestHash,version:1,status:'released',blockingCount:0,blockingFingerprints:[]}};
 assert(validAnalysisPreview(preview,plan));
 assert(validAnalysisSnapshot(snapshot,plan,'snapshot'));
 const run=workerInput(snapshot);
 assert.equal(run.rows.length,3);
 assert.deepEqual({...run.rows[0].values},{v1:2,v2:24,v3:0});
 const presentation=()=>deriveT17Presentation(manifest,forms,normalize,hash);
 assert.deepEqual(presentation().variables.map(v=>v.label),forms.map(f=>f.scoreField.label));
 const cell=manifest.rows[2].cells[1],source=cell.source;
 for(const change of [{kind:undefined},{kind:undefined,source:'score_total'},{source:'score_total'},{kind:'other'},{formVersionId:'other'}]){
  cell.source={...source,...change};
  if(change.kind===undefined&&Object.hasOwn(change,'kind'))delete cell.source.kind;
  assert(!validAnalysisPreview(preview,plan));
  assert(!validAnalysisSnapshot(snapshot,plan,'snapshot'));
  assert.throws(presentation,{code:'REPORT_SOURCE_INVALID'});
 }
});
