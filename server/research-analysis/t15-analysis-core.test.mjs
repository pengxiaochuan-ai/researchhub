import {getSourceFormProfile} from '../research-capture/source-profiles.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {rawVersions,rawMetrics} from '../../src/raw-technical-analysis.js';
import {validateT15Plan,createT15AnalysisCore,assertT15SyntheticUsePolicy} from './t15-analysis-core.mjs';
const plan=()=>({schemaVersion:'t15-synthetic-plan-v1',dataClassification:'synthetic',purposeKey:'synthetic-research-only',method:'descriptive',statisticalUnit:'subject',protocolVersionId:'protocol-1',visitCode:'BASELINE',subjectIds:['subject-1','subject-2','subject-3'],variables:[{key:'value',formVersionId:'form-1',fieldKey:'value',valueType:'number',unit:null}],sapVersion:'sap-v1',variableMapVersion:'map-v1',reason:'通用合成软件验收'});
test('synthetic plan requires explicit purpose, fixed mapping, exact cohort and unit; values are never accepted',()=>{
 const input=plan(),result=validateT15Plan(input);assert.deepEqual(result,input);input.subjectIds.push('other');assert.equal(result.subjectIds.length,3);
 for(const change of [{dataClassification:'clinical'},{purposeKey:'clinical'},{method:'inferential'},{statisticalUnit:'subject_visit'},{subjectIds:['subject-1','subject-1','subject-3']},{subjectIds:['subject-1']},{variables:[]},{variables:[{...plan().variables[0],value:42}]},{answers:{value:0}},{reason:''}])assert.throws(()=>validateT15Plan({...plan(),...change}));
});
test('actual core cannot be constructed without explicit synthetic Study scope or core loader',()=>{
 for(const args of [{},{load:()=>{},syntheticStudyIds:[]},{load:()=>{},syntheticStudyIds:['bad scope']},{syntheticStudyIds:['study-1']}])assert.throws(()=>createT15AnalysisCore(args),/T15_SYNTHETIC_SCOPE_REQUIRED/);
});
test('configured synthetic use respects exact machine scope while rejecting missing or clinical purposes and implemented blinding',()=>{
 const policy={ethics:{status:'not_applicable'},screening:{status:'configured'},researchConsent:{status:'configured'},dataUse:{status:'configured',rules:{scope:'synthetic-research-only'}},withdrawal:{status:'configured'},blinding:{status:'not_applicable'}};
 assert.doesNotThrow(()=>assertT15SyntheticUsePolicy(policy));
 for(const change of [{dataUse:{status:'configured',rules:{scope:'clinical'}}},{dataUse:{status:'configured',rules:{purposes:'synthetic-research-only'}}},{researchConsent:{status:'missing'}},{withdrawal:{status:'missing'}},{blinding:{status:'configured'}},{blinding:{status:'missing'}}])assert.throws(()=>assertT15SyntheticUsePolicy({...policy,...change}),e=>e.code==='ANALYSIS_USE_POLICY_UNAVAILABLE');
});

test('new plans lock the versioned unique baseline and its form mapping without changing old single-visit reads',async()=>{
 const definition=plan(),scope={tenantId:'tenant',studyGroupId:'group',researchProjectId:'project'};
 const core=createT15AnalysisCore({syntheticStudyIds:['study'],load:(_,name)=>({
  authorizeFormalResponse:()=>({role:'tenant_admin',isTenantAdmin:true}),
  canonicalManifestHash:()=>'a'.repeat(64),normalizeFormSchema:s=>s
 }[name]??(()=>{}))});
 const baseline={id:'base',code:'BASELINE',name:'V1 入组',requirements:[{kind:'form_response',config:{formVersionId:'form-1'}}]};
 const sections=Object.fromEntries(['ethics','screening','researchConsent','dataUse','withdrawal','blinding'].map(key=>[key,{status:'not_applicable'}]));
 const protocolVersionId=definition.protocolVersionId;
 let plans=[baseline],queries=0;
 const tx={
  $queryRaw:async ([sql])=>sql.includes('public.subject ')?definition.subjectIds.map(id=>({id})):[],
  visitPlan:{findMany:async({where})=>{
   assert.deepEqual(where,{...scope,protocolVersionId,code:'BASELINE'});queries++;return plans;
  }},
  studyEnrollment:{findMany:async()=>[{id:'enroll',protocolVersionId}]},
  subjectVisit:{findMany:async({where})=>{
   assert.equal(where.visitPlan.is.code,'BASELINE');
   assert.equal(where.visitPlanId,plans?baseline.id:undefined);
   return [{id:where.subjectId+'-visit'}];
  }},
  studyProtocolVersion:{findFirst:async()=>({id:protocolVersionId,approvedPolicyVersionId:'policy',approvedPolicyHash:'hash'})},
  studyExecutionPolicyVersion:{findFirst:async()=>({id:'policy',contentHash:'hash',sections})},
  formVersion:{findFirst:async()=>({schema:{fields:[{key:'value',type:'number'}]}})}
 };
 const validate=(submitting=true)=>core.validateSources(tx,{},scope,'study',definition,{submitting});
 assert.equal((await validate()).length,3);assert.equal(queries,1);
 const technical={...definition,sourceKind:'raw_technical',variables:[rawMetrics[0].variable],...rawVersions};
 for(const invalid of [[],[{...baseline,code:'V1'}],[{...baseline,allowRepeat:true}],[baseline,baseline]]){
  plans=invalid;
  await assert.rejects(validate(),{code:'ANALYSIS_BASELINE_UNAVAILABLE'});
  await assert.rejects(core.validateSources(tx,{},scope,'study',technical,{submitting:true}),{code:'ANALYSIS_BASELINE_UNAVAILABLE'});
 }
 plans=[{...baseline,requirements:[]}];
 await assert.rejects(validate(),{code:'ANALYSIS_FIELD_MAPPING_INVALID'});
 plans=null;
 assert.equal((await validate(false)).length,3);
 // A score has no legacy snapshot to replay: the fixed baseline binding is always mandatory.
 const form={...getSourceFormProfile('phq9-zh-CN-v1'),id:'form-1',status:'published'};
 tx.formVersion.findFirst=async()=>form;
 definition.variables=[{key:'score',source:'score_total',fieldKey:'phq9_total',formVersionId:form.id,valueType:'number',unit:'分'}];
 plans=[baseline];
 for(const submitting of [true,false])assert.equal((await validate(submitting)).length,3);
 plans=[{...baseline,requirements:[]}];
 await assert.rejects(validate(false),{code:'ANALYSIS_FIELD_MAPPING_INVALID'});
 plans=[baseline];
 definition.variables[0].fieldKey='hamd17_total';
 await assert.rejects(validate(),{code:'ANALYSIS_FIELD_MAPPING_INVALID'});
 definition.variables[0].fieldKey='phq9_total';
 form.scoring={algorithm:'unknown'};
 await assert.rejects(validate(false),{code:'ANALYSIS_FIELD_MAPPING_INVALID'});
});
