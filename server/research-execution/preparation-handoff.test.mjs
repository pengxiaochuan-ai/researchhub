import test from 'node:test';
import assert from 'node:assert/strict';
import {buildFormalConfiguration,createPreparationHandoff,readTransferSelection,transferSummary} from './preparation-handoff.mjs';
import {HAMD17_SIMULATION_ALGORITHM} from '../research-capture/hamd17-simulation-policy.mjs';

const visit=(key,order)=>({key,name:key,order,targetDayOffset:order===1?0:null,windowBeforeDays:0,windowAfterDays:1});
const draft={
 pico:{question:'目标',i:'观察条件',c:'对照',private:'PRIVATE'},
 config:{label:'合成',visits:[visit('followup',2),visit('baseline',1)],
  collection:{population:'人群',procedure:'流程',instrument:'采集表',quality:'核对',note:'PRIVATE'},
  statistics:{objective:'目的',comparison:'比较',missing:'如实登记',note:'PRIVATE'},
  outcomes:[{label:'观察值',definition:'已测值',unit:'单位'}],private:'PRIVATE',crf:'PRIVATE'}
};
const form=(id,field)=>({id,templateId:id,name:id,allowedCaptureModes:['researcher'],schema:{fields:[{key:field}]}});
const materials={forms:[form('A','x'),form('B','y')],outcomes:[{id:'main',versionNumber:2,role:'primary',sourceType:'data_field',dataFieldKey:'x',timepointCode:'BASELINE'}]};
const selection={
 anchor:'enrollment',forms:[{formVersionId:'A',visitKeys:['baseline','followup'],required:true,modes:['researcher']},
 {formVersionId:'B',visitKeys:['baseline'],required:false,modes:['researcher']}],outcomeIds:['main']
};
const build=(body,refs=materials,mapping)=>buildFormalConfiguration(draft,readTransferSelection(body),refs,mapping);
const conflict={status:409},invalid={status:400};
test('transfer projects only reviewed fields and preserves zero and undetermined timing',()=>{
 const summary=transferSummary(draft.config,draft.pico);
 assert.equal(summary.purpose,'目标');
 assert.match(summary.statisticsSummary,/如实登记/);
 assert.match(summary.methodsSummary,/观察值/);
 assert.doesNotMatch(JSON.stringify(summary),/PRIVATE/);
 const c=build(selection);
 assert.deepEqual(c.visitPlans.map(v=>[v.code,v.targetDayOffset,v.windowBeforeDays]),[['BASELINE',0,0],['FOLLOWUP',null,0]]);
 assert.deepEqual(c.visitPlans.map(v=>v.requirements.map(r=>[r.kind,r.config.formVersionId,r.required])),[[['form_response','A',true],['form_response','B',false]],[['form_response','A',true]]]);
 assert.deepEqual(c.primaryOutcomes,[{outcomeDefinitionId:'main',versionNumber:2}]);
});
test('one fixed form covers screening and four scheduled visits, never a sixth or a duplicate',()=>{
 const keys=['screening','baseline','week4','week8','week20'];
 const source=structuredClone(draft),s=structuredClone(selection);
 source.config.visits=keys.map((key,i)=>({...visit(key,i+1),targetDayOffset:[null,0,28,56,140][i]}));
 s.forms[0].visitKeys=keys;
 s.forms[1].visitKeys=keys.slice(1);
 const {visitPlans}=buildFormalConfiguration(source,readTransferSelection(s),materials);
 assert.deepEqual(visitPlans.map(v=>v.targetDayOffset),[null,0,28,56,140]);
 assert.deepEqual(visitPlans.map(v=>v.requirements.map(r=>r.config.formVersionId)),[['A'],['A','B'],['A','B'],['A','B'],['A','B']]);
 s.forms[0].visitKeys=[...keys,'extra'];
 assert.throws(()=>readTransferSelection(s),invalid);
 s.forms[0].visitKeys=[...keys.slice(0,4),'baseline'];
 assert.throws(()=>readTransferSelection(s),invalid);
});
test('source template ids are translated to fixed target ids for forms and outcomes',()=>{
 const s=structuredClone(selection);s.forms[0].formVersionId='prior';s.outcomeIds=['old'];
 const c=build(s,materials,{forms:{prior:'A'},outcomes:{old:'main'}});
 assert.equal(c.visitPlans[1].requirements[0].config.formVersionId,'A');
 assert.equal(c.primaryOutcomes[0].outcomeDefinitionId,'main');
});
test('rejects stale, ambiguous, absent, non-field and secondary-only outcome links',()=>{
 for(const patch of [{timepointCode:'UNKNOWN'},{sourceType:'scale'},{role:'secondary'},{dataFieldKey:'z'}]){
  const refs=structuredClone(materials);Object.assign(refs.outcomes[0],patch);
  assert.throws(()=>build(selection,refs),conflict);
 }
 const refs=structuredClone(materials);refs.forms[1]=form('B','x');
 assert.throws(()=>build(selection,refs),conflict);
 for(const outcomeIds of [[],['prior']])assert.throws(()=>build({...selection,outcomeIds}),conflict);
});
test('each visit needs a published answer form with an allowed channel, never a simulated scale',()=>{
 for(const patch of [{simulationOnly:true},{scoring:{algorithm:HAMD17_SIMULATION_ALGORITHM}},{allowedCaptureModes:['patient_h5']}]){
  const refs=structuredClone(materials);Object.assign(refs.forms[0],patch);
  assert.throws(()=>build(selection,refs),conflict);
 }
 const s=structuredClone(selection);s.forms[0].visitKeys=['baseline'];
 assert.throws(()=>build(s),conflict);
 s.forms[0].visitKeys=['unknown'];assert.throws(()=>build(s),invalid);
 assert.throws(()=>build(selection,{...materials,forms:materials.forms.slice(0,1)}),conflict);
});
test('deny duplicate schedules, malformed modes, extra draft contents or stale template locators',()=>{
 const row=selection.forms[0];
 for(const patch of [{modes:[]},{modes:['csv']},{modes:['researcher','researcher']},{required:1},{visitKeys:[]},{visitKeys:['baseline','baseline']},{name:'forged'}]){
  assert.throws(()=>readTransferSelection({...selection,forms:[{...row,...patch}]}),invalid);
 }
 for(const patch of [{anchor:'unknown'},{forms:[row,row]},{outcomeIds:['main','main']},{template:{}},{protocolId:'x'},{private:'x'}])
  assert.throws(()=>readTransferSelection({...selection,...patch}),invalid);
});
test('ill-typed version tokens and missing targets cannot enter the transfer transaction',()=>{
 const h=createPreparationHandoff({studies:{withPreparationTransaction:()=>assert.fail('unexpected transaction')}});
 const source={studyGroupId:'g',researchProjectId:'p',version:'8',revisionNo:'3'};
 for(const field of ['version','revisionNo'])for(const x of [undefined,0,'08',' 1',true,['1'],'1.0','1e2',-1,Number.MAX_VALUE])
  assert.throws(()=>h.targets({},'plan',{...source,[field]:x}),invalid);
 assert.throws(()=>h.create({},'',{...source,...selection,planId:'plan'}),invalid);
 assert.throws(()=>h.targets({},'plan',{...source,offset:['0']}),invalid);
});

test('the target requires at least one visit and distinct formal timepoint codes',()=>{
 for(const visits of [[],[visit('baseline',1),visit('Baseline',2)]]){
  assert.throws(()=>transferSummary({...draft.config,visits},draft.pico),conflict);
 }
});

test('explicit original assignments survive handoff without changing form and outcome bindings',()=>{
 const rawPlan=['BASELINE','FOLLOWUP'].flatMap((visitCode,i)=>['eeg','audio','tongue'].map(modality=>({visitCode,modality,sourceKind:'raw',pairRole:i?'followup':'baseline'})));
 const plan=build({...selection,rawPlan});
 assert.deepEqual(plan.visitPlans.map(v=>v.requirements.length),[5,4]);
 assert.deepEqual(plan.primaryOutcomes,build(selection).primaryOutcomes);
 assert.equal(plan.visitPlans[1].requirements.at(-1).config.pairRole,'followup');
 assert.throws(()=>build({...selection,rawPlan:rawPlan.slice(1)}),conflict);
 for(const bad of [{sourceKind:'processed'},{pairRole:'fake'},{visitCode:'unknown'},{modality:'unknown'},{required:false}]){
  assert.throws(()=>build({...selection,rawPlan:[{...rawPlan[0],...bad},...rawPlan.slice(1)]}),invalid);
 }
 assert.throws(()=>build({...selection,rawPlan:[...rawPlan,rawPlan[0]]}),invalid);
});

test('transfer preserves the single baseline parameter and personnel binding',async()=>{
 const {calibrationVariables}=await import('../../src/feature-pairs.js');
 const {getFeatureSetup}=await import('../../src/analysis-readiness.js');
 const featureSetup={collectorId:'owner',reviewerId:'reviewer',variables:calibrationVariables()};
 const rawPlan=['BASELINE','FOLLOWUP'].flatMap((visitCode,i)=>['eeg','audio','tongue'].map(modality=>({visitCode,modality,sourceKind:'raw',pairRole:i?'followup':'baseline'})));
 rawPlan[2].featureSetup=featureSetup;
 assert.deepEqual(getFeatureSetup(build({...selection,rawPlan}).visitPlans),featureSetup);
});
