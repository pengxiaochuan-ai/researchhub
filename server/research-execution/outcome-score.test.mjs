import test from 'node:test';
import assert from 'node:assert/strict';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';
import {createResearchFormPolicy} from '../research-capture/form-policy.mjs';
import {getSourceFormProfile} from '../research-capture/source-profiles.mjs';
import {ratingSheets} from '../research-capture/visit-rating-sheets.mjs';
import {withScores} from '../research-capture/forms.mjs';
import {scoreField,scoreSource,scoreValue,scoreOutcome,matchesScoreOutcome} from './outcome-score.mjs';
import {bindScores} from './score-binding.mjs';
import {normalizeConfiguration} from './protocols.mjs';

const phq={...getSourceFormProfile('phq9-zh-CN-v1'),id:'phq-v2',versionNumber:2};
const fang={...getSourceFormProfile('fang-2023-table5-v1'),id:'fang-v1',versionNumber:1};
const hamd={...ratingSheets.find(f=>f.key==='hamd17-items-v1'),id:'hamd-v1',versionNumber:1};
const {load}=runtimeDependencies({coreRoot:process.env.HUB_CORE_DIR,digest:process.env.HUB_CORE_MANIFEST_SHA256});
const policy=createResearchFormPolicy(Object.fromEntries([
 'normalizeFormSchema','normalizeAndValidateAnswers','scorePublishedFormResponse','scoreFormResponse'
].map(name=>[name,load('study-operations/study-forms-policy',name)])));
// Generate real capture receipts. Expected totals below are independent fixed examples.
function revision(form,answers){
 return {formVersionId:form.id,scoreAlgorithm:form.scoring.algorithm,answers,
  score:policy.scorePublishedFormResponse(form.schema,form.scoring,answers)};
}
const zero=Object.fromEntries(phq.schema.fields.filter(f=>f.score).map(f=>[f.key,0]));
test('PHQ-9 counts nine responses, preserves an observed zero and excludes functional difficulty',()=>{
 assert.equal(scoreValue(phq,revision(phq,zero)),0);
 const answers={...zero,phq9_q1:3,phq9_q6:2};
 assert.equal(scoreValue(phq,revision(phq,answers)),5);
 assert.equal(scoreValue(phq,revision(phq,{...answers,functional_difficulty:'difficulty_2'})),5);
 assert.equal(scoreValue(phq,revision(phq,{...zero,phq9_q9:null})),null);
});
test('HAMD-17 preserves a completed but unassessed item 16 as no total',()=>{
 const answers=Object.fromEntries(hamd.schema.fields.map(f=>[f.key,1]));
 assert.equal(scoreValue(hamd,revision(hamd,answers)),17);
 const pending=revision(hamd,{...answers,hamd17_raw_16:3});
 assert.equal(pending.score.complete,true);
 assert.equal(pending.score.processingStatus,'not_assessed');
 assert.equal(scoreValue(hamd,pending),null);
});
test('Table 5 uses weights, withholds totals for dual pulse, uncertain categories and N/A',()=>{
 const answers={...Object.fromEntries(fang.schema.fields.map(f=>[f.key,'absent'])),
  tongue_category:'met',pulse_category:'met',main_distension_pain:'present',main_depressed_emotion:'present',
  secondary_sighing:'present',tongue_pale_red:'present',pulse_wiry:'present'};
 assert.equal(scoreValue(fang,revision(fang,answers)),4+3+3+5+6);
 const dual=revision(fang,{...answers,pulse_deep_wiry:'present'});
 assert.equal(dual.score.pulseReviewRequired,true);
 assert.equal(scoreValue(fang,dual),null);
 for(const patch of [{tongue_category:'uncertain'},{secondary_dysmenorrhea:'not_applicable'}])
  assert.equal(scoreValue(fang,revision(fang,{...answers,...patch})),null);
});
test('recalculation rejects wrong form ID, wrong algorithm, changed answers, metadata or total',()=>{
 const original=revision(phq,zero);
 for(const patch of [{formVersionId:'phq-v1'},{scoreAlgorithm:hamd.scoring.algorithm},{score:null},
  {score:{...original.score,total:7}},{score:{...original.score,complete:false}},
  {answers:{...zero,phq9_q1:1}},{answers:{...zero,phq9_q1:4}},{answers:{...zero,total:0}}])
  assert.throws(()=>scoreValue(phq,{...original,...patch}),{status:409,code:'FORM_SCORE_MISMATCH'});
});
test('only exact built-in scoring rules are candidates and the outcome pins form version, visit and role',()=>{
 const altered=structuredClone(phq);
 altered.schema.fields[0].score=false;
 for(const f of [altered,{...phq,scoring:{algorithm:'custom'}},getSourceFormProfile('hamd17-crf-simulation-v1')]){
  assert.equal(scoreSource(f),null);
  assert.equal(scoreField(f),null);
  assert.equal(scoreOutcome(f,'primary','BASELINE'),null);
 }
 const fixed={...phq,schema:{...phq.schema,visitInstrument:{id:'pinned'}}};
 assert.deepEqual(scoreField(fixed),{key:'phq9_total',label:'PHQ-9 总分',unit:'分',type:'number'});
 const row=scoreOutcome(fixed,'primary','BASELINE');
 assert.ok(matchesScoreOutcome(row,fixed));
 for(const f of [phq,{...fixed,id:'other'},{...fixed,versionNumber:3}])assert.equal(matchesScoreOutcome(row,f),false);
 for(const patch of [{role:'secondary'},{timepointCode:'V4'},{unit:'kg'},{sourceType:'data_field'},{scoreKey:'fang_total'}])
  assert.equal(matchesScoreOutcome({...row,...patch},fixed),false);
});

const ctx={tenantId:'tenant',studyGroupId:'group',executionProjectId:'project'};
const write={accountId:'author',requestKey:'score-request'};
const forms=new Map([phq,fang,hamd].map(f=>[f.id,f]));
const select=(form=phq,timepointCode='BASELINE')=>({formVersionId:form.id,timepointCode,scoreKey:scoreField(form).key});
function plan(code,sequence,items){
 return {code,name:code,sequence,requirements:items.map(f=>({kind:'form_response',code:f.id,name:f.id,config:{formVersionId:f.id}}))};
}
function draft(){
 return normalizeConfiguration({primaryOutcomes:[select()],visitPlans:[plan('BASELINE',1,[phq])]});
}
test('binds totals per visit and role, with scoped audit, immutable references and reuse on later saves',async()=>{
 const raw={primaryOutcomes:[select(fang)],secondaryOutcomes:[select(phq),select(hamd),select(phq,'V4')],
  visitPlans:[plan('BASELINE',1,[phq,fang,hamd]),plan('V4',2,[phq])]};
 const data=normalizeConfiguration(raw),outcomes=new Map(),audit=[];
 const tx={outcomeDefinition:{create:async({data})=>({...data,id:'out-'+outcomes.size})},
  auditLog:{createMany:async({data})=>audit.push(data)}};
 await bindScores(tx,ctx,data,forms,outcomes,write);
 assert.equal(outcomes.size,4);
 assert.equal(audit.length,4);
 assert.equal(new Set([...outcomes.values()].map(o=>o.key)).size,4);
 const refs=[...data.primaryOutcomes,...data.secondaryOutcomes];
 [fang,phq,hamd,phq].forEach((f,i)=>{
  const role=i===0?'primary':'secondary',timepointCode=i===3?'V4':'BASELINE';
  const scoreKey=['fang_total','phq9_total','hamd17_total','phq9_total'][i];
  const o=outcomes.get(refs[i].outcomeDefinitionId);
  assert.deepEqual(refs[i],{outcomeDefinitionId:o.id,versionNumber:1});
  assert.ok(matchesScoreOutcome(o,f));
  assert.equal(o.status,'published');
  assert.equal(o.createdBy,write.accountId);
  assert.equal(o.publishedBy,write.accountId);
  for(const obj of [o,audit[i]]){
   assert.equal(obj.tenantId,ctx.tenantId);
   assert.equal(obj.studyGroupId,ctx.studyGroupId);
   assert.equal(obj.researchProjectId,ctx.executionProjectId);
  }
  assert.equal(audit[i].accountId,write.accountId);
  assert.equal(audit[i].action,'researchhub.protocol.score.bind');
  assert.equal(audit[i].target,o.id);
  assert.deepEqual(audit[i].meta,{requestKey:write.requestKey,formVersionId:f.id,role,timepointCode,scoreKey});
 });
 const candidates=withScores({forms:[...forms.values()],outcomes:[...outcomes.values()]});
 assert.deepEqual(candidates.outcomes.map(o=>o.scoreFormId),[fang.id,phq.id,hamd.id,phq.id]);
 const again=normalizeConfiguration(raw);
 await bindScores(null,ctx,again,forms,outcomes,write);
 assert.deepEqual(again,data);
 await bindScores(null,ctx,again,forms,outcomes);
});
const stale={status:409,code:'SCORE_OUTCOME_CHANGED'};
test('new bindings require write access, a unique required visit and a unique required matching form',async()=>{
 await assert.rejects(bindScores(null,ctx,draft(),forms,new Map()),stale);
 for(const change of [
  (p,r,o)=>o.scoreKey='hamd17_total',(p,r,o)=>o.timepointCode='V4',(p,r,o)=>o.formVersionId='phq-v1',
  p=>p.required=false,p=>p.allowRepeat=true,(p,r)=>r.required=false,(p,r)=>r.kind='scale',
  (p,r)=>r.config.formVersionId=hamd.id,(p,r)=>p.requirements.push({...r,code:'extra'})
 ]){
  const d=draft(),p=d.visitPlans[0];
  change(p,p.requirements[0],d.primaryOutcomes[0]);
  await assert.rejects(bindScores(null,ctx,d,forms,new Map(),write),stale);
 }
});
test('fixed definitions cannot move roles or visits, collide, or duplicate the same total across roles',async()=>{
 const o={...scoreOutcome(phq,'primary','BASELINE'),id:'published'},outcomes=new Map([[o.id,o]]);
 const ref={outcomeDefinitionId:o.id,versionNumber:1};
 const d=draft();
 d.primaryOutcomes=[ref];
 for(const changed of [{...d,primaryOutcomes:[],secondaryOutcomes:[ref]},{...d,primaryOutcomes:[ref,ref]},
  {...d,secondaryOutcomes:[select()]},{...d,visitPlans:[{...d.visitPlans[0],code:'V4'}]}])
  await assert.rejects(bindScores(null,ctx,changed,forms,outcomes,write),stale);
 const clash=new Map([[o.id,{...o,scoreKey:'hamd17_total'}]]);
 for(const data of [d,draft()])await assert.rejects(bindScores(null,ctx,data,forms,clash,write),stale);
});
test('configuration accepts only the three selection fields or a fixed outcome reference',()=>{
 const selection=select(),ref={outcomeDefinitionId:'fixed',versionNumber:1};
 assert.deepEqual(normalizeConfiguration({primaryOutcomes:[selection,ref]}).primaryOutcomes,[selection,ref]);
 for(const patch of [{role:'primary'},{total:42},{scoreAlgorithm:'numeric-sum-v1'},{versionNumber:1},ref,
  {formVersionId:''},{scoreKey:'  '},{timepointCode:null},{formVersionId:7},{timepointCode:'X'.repeat(201)}])
  assert.throws(()=>normalizeConfiguration({secondaryOutcomes:[{...selection,...patch}]}),{status:400,code:'RESEARCH_INPUT_INVALID'});
});
