import test from 'node:test';
import assert from 'node:assert/strict';
import {createResearchFormAdapter} from '../research-capture/form-core-adapter.mjs';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';
import {buildFormalConfiguration} from './preparation-handoff.mjs';
import {buildCrfSnapshot,publishCrfMaterials} from './crf-materials.mjs';

const {policy}=createResearchFormAdapter(runtimeDependencies());
const selection={outcomeKey:'main',fieldKey:'observed',visitKey:'followup'};
const ctx={tenantId:'tenant',studyGroupId:'group',executionProjectId:'study'};
const user={tenantId:'tenant',accountId:'reviewer'};
const visit=(key,order)=>({key,order,name:'访视 '+order,targetDayOffset:null,windowBeforeDays:0,windowAfterDays:null});
const config=()=>({
 label:'PRIVATE 方案标题',notes:'PRIVATE 备注',
 visits:[visit('followup',2),visit('baseline',1),visit('other',3)],
 outcomes:[
  {key:'main',label:'结局评分',definition:'本次登记的原始测量值',unit:'分'},
  {key:'other',label:'PRIVATE 其他结局',definition:'',unit:''}
 ],
 form:{key:'assessment',name:'合成评估表',schema:{schemaVersion:'form-schema.v1',fields:[
  {key:'observed',label:'观测值',type:'integer',required:true,min:0,max:10},
  {key:'group',label:'组别',type:'select',options:[{value:'a',label:'甲组'},'其他']},
  {key:'completed',label:'已完成',type:'boolean',required:false}
 ]}},
 mappings:[{outcomeKey:'main',fieldKey:'observed',visitKeys:['followup','baseline'],unit:''}],
 missingStates:['missing','not_measured','not_applicable'],
 collection:{population:'PRIVATE 人群',instrument:'',procedure:'',quality:''},
 statistics:{objective:'PRIVATE 统计',population:'',summary:'',comparison:'',missing:'',method:''}
});
const prepare=(c=config(),s=selection)=>buildCrfSnapshot(c,s,policy);
function fixture(){
 const writes=[];
 const table=name=>({async create({data}){writes.push({name,data});return {id:name,...data};}});
 return {writes,tx:{formTemplate:table('template'),formVersion:table('form'),outcomeDefinition:table('outcome')}};
}

test('review shares only the normalized form, mapped visits in execution order and one selected outcome',()=>{
 const c=config(),snapshot=prepare(c);
 assert.deepEqual(snapshot,{
  form:c.form,visits:[{key:'baseline',name:'访视 1'},{key:'followup',name:'访视 2'}],
  outcome:{...c.outcomes[0],fieldKey:'observed',visitKey:'followup'}
 });
 c.form.schema.fields[1].options[0].label='PRIVATE later edit';
 assert.doesNotMatch(JSON.stringify(snapshot),/PRIVATE/);
 assert.equal(snapshot.form.schema.fields[0].min,0);
});
test('only an exact saved outcome, field and visit mapping can be selected',()=>{
 for(const patch of [{outcomeKey:'other'},{fieldKey:'group'},{visitKey:'other'},{visitKey:'FOLLOWUP'},{visitKey:undefined},{schema:{}},{scoring:{}},{reviewId:'other'}]){
  assert.throws(()=>prepare(config(),{...selection,...patch}),e=>[400,409].includes(e.status));
 }
 const c=config();c.visits.push(visit('FOLLOWUP',4));
 assert.throws(()=>prepare(c),{status:409});
});
test('review requires meaningful labels, definition and unit, without inferring conversion',()=>{
 for(const [field,value] of [['definition',''],['unit','待定'],['definition','待补充'],['label','待确认'],['definition','...'],['definition',' TBD '],['unit','---']]){
  const c=config();c.outcomes[0][field]=value;
  assert.throws(()=>prepare(c),{status:409});
 }
 for(const unit of ['无单位','不适用','分']){
  const c=config();c.outcomes[0].unit=unit;
  assert.equal(prepare(c).outcome.unit,unit);
  c.mappings[0].unit=unit;
  assert.equal(prepare(c).outcome.unit,unit);
  c.mappings[0].unit='次';
  assert.throws(()=>prepare(c),{status:409});
 }
});
test('malformed, scored, provisional and non-native form definitions fail closed',()=>{
 for(const change of [
  c=>c.form.schema.fields[0].score=true,c=>c.form.schema.fields[0].type='date',
  c=>c.form.schema.fields[1].options=[{value:'a',label:'甲组',answer:true}],
  c=>c.form.schema.fields[0].label='新字段',c=>c.form.schema.fields[1].options[0].label='待确认选项',
  c=>c.visits[0].name='新访视',c=>c.visits[0].name='基线（待确认）',c=>c.outcomes[0].label='新结局',
  c=>c.form.schema.fields[1].label='待填写',c=>c.form.schema.fields[0].max=-1,
  c=>c.form.schema.scoring={algorithm:'numeric-sum-v1'},c=>c.form.schema.fields[0].required=1
 ]){
  const c=config();change(c);assert.throws(()=>prepare(c),{status:409});
 }
 assert.throws(()=>buildCrfSnapshot(config(),selection,{normalizeFormSchema(){throw Error('FORM_SCHEMA_INVALID');}}),{status:409});
});
test('publishing fixes the scope, version and primary endpoint without introducing a scoring rule',async()=>{
 const {tx,writes}=fixture(),snapshot=prepare();
 const result=await publishCrfMaterials(tx,user,ctx,snapshot,'review1');
 assert.deepEqual(result,{formVersionId:'form',outcomeId:'outcome',versionNumber:1});
 assert.deepEqual(writes.map(x=>x.name),['template','form','outcome']);
 for(const {data} of writes){
  assert.equal(data.tenantId,'tenant');assert.equal(data.studyGroupId,'group');
  assert.equal(data.researchProjectId,'study');assert.equal(data.createdBy,'reviewer');
 }
 const [template,form,outcome]=writes.map(r=>r.data);
 assert.equal(template.status,'active');assert.equal(template.name,snapshot.form.name);
 assert.equal(form.templateId,'template');assert.equal(form.status,'locked');assert(form.lockedAt instanceof Date);
 assert.deepEqual(form.schema,snapshot.form.schema);
 const score=policy.scorePublishedFormResponse(form.schema,form.scoring,{observed:0,completed:false,group:'a'});
 assert.equal(score.algorithm,null);assert.equal(score.total,null);assert.equal(score.complete,true);
 assert.equal(outcome.status,'published');assert(outcome.publishedAt instanceof Date);
 assert.equal(outcome.publishedBy,'reviewer');assert.equal(outcome.timepointCode,'FOLLOWUP');
 assert.equal(outcome.unit,'分');assert.equal(outcome.role,'primary');
 assert.equal(outcome.sourceType,'data_field');assert.equal(outcome.dataFieldKey,'observed');
 assert.doesNotMatch(JSON.stringify(writes),/PRIVATE/);
 const c=config();c.visits.pop();
 const protocol=buildFormalConfiguration({config:c,pico:{question:'合成目标',i:'甲',c:'乙'}},{
  forms:[{formVersionId:result.formVersionId,visitKeys:snapshot.visits.map(v=>v.key),required:true,modes:['researcher']}],
  anchor:'enrollment',outcomeIds:[result.outcomeId]
 },{forms:[{...form,id:'form',templateKey:template.key,name:template.name,allowedCaptureModes:['researcher']}],outcomes:[{...outcome,id:'outcome'}]});
 assert.deepEqual(protocol.primaryOutcomes,[{outcomeDefinitionId:'outcome',versionNumber:1}]);
 assert.deepEqual(protocol.visitPlans.map(v=>v.requirements[0].config.formVersionId),['form','form']);
});
test('one immutable source key per review, no writes for tenant mismatch and no partial success on collision',async()=>{
 const {tx,writes}=fixture(),s=prepare();
 await assert.rejects(publishCrfMaterials(tx,{...user,tenantId:'other'},ctx,s,'review1'),{status:403});
 await assert.rejects(publishCrfMaterials(tx,user,ctx,s,''),{status:400});
 assert.equal(writes.length,0);
 for(const id of ['review1','review1','review2'])await publishCrfMaterials(tx,user,ctx,s,id);
 for(const i of [0,2]){
  assert.equal(writes[i].data.key,writes[i+3].data.key);
  assert.notEqual(writes[i].data.key,writes[i+6].data.key);
 }
 tx.outcomeDefinition.create=async()=>{throw Error('conflict');};
 await assert.rejects(publishCrfMaterials(tx,user,ctx,s,'review3'),/conflict/);
});
