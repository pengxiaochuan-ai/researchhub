import test from 'node:test';
import {visitVersions} from '../src/visit-instruments.js';
import assert from 'node:assert/strict';
import {windowSource,missingVisitField,fillMissingWindows,manualVisit,missingText,weekSchedule,statisticsOutline,availableRequirement} from '../src/formal-preparation-fill.js';
import {normalizeConfiguration} from '../server/research-execution/protocols.mjs';
import {checkVisitForms,withVisitInstruments} from '../server/research-execution/visit-instruments.mjs';
import {withScores} from '../server/research-capture/forms.mjs';

const study={tenantId:'t',studyGroupId:'g',executionProjectId:'project',capabilities:{canConfigure:true}};
const data=withScores(withVisitInstruments({forms:[],scales:[],outcomes:[]},study));
const {forms}=data;
const phq=forms.find(f=>f.schema.visitInstrument.key==='phq9-zh-CN-v1');
const fresh=()=>({title:'合成方案',purpose:'合成研究',visitPlans:weekSchedule('0、2、4、8').visits,
 populationSummary:'已选人群',primaryOutcomes:[],secondaryOutcomes:[],statisticsSummary:''});
const assign=(v,item=phq)=>availableRequirement('form_response',item,v,forms);

test('S11 reuse only fills missing text in a new draft and never copies locked objects',()=>{
 const source={...fresh(),id:'version',status:'executing',title:'新方案',statisticsSummary:'既有统计安排',methodsSummary:'原方法',revision:'locked'};
 const draft={title:'',populationSummary:'新输入',purpose:'保留目的',statisticsSummary:'不覆盖'};
 assert.deepEqual(missingText(draft,source),{title:'新方案',methodsSummary:'原方法'});
 for(const status of ['draft','approved','pending_review','rejected'])assert.deepEqual(missingText(draft,{...source,status}),{});
 assert.deepEqual(missingText({...draft,id:'locked'},source),{});
 assert.deepEqual(missingText(draft,null),{});
});

test('S11 explicit weeks map to distinct non-repeating visits without inferred windows or new identifiers',()=>{
 const {visits}=weekSchedule('0， 2 4、8','0','3');
 assert.deepEqual(visits.map(v=>v.targetDayOffset),[0,14,28,56]);
 assert.deepEqual(visits.map(v=>v.code),['BASELINE','V2','V3','V4']);
 assert(visits.every(v=>v.anchor==='enrollment'&&v.required&&!v.allowRepeat&&v.windowBeforeDays===0&&v.windowAfterDays===3&&!v.id));
 assert(fresh().visitPlans.every(v=>v.windowBeforeDays===null&&v.windowAfterDays===null));
 for(const weeks of ['','2','0 1 -3','0,1.2','0 2 1','0 2 02','0,14286',Array.from({length:201},(_,i)=>i).join(' ')])
  assert(weekSchedule(weeks).error,weeks);
 for(const bad of ['-2','1.5','x','100001'])assert(weekSchedule('0,2',bad).error);
});

test('S11 adds only eligible versions, keeping existing capture channels and sibling visits independent',()=>{
 const d=fresh();
 for(const visit of d.visitPlans)visit.requirements.push(assign(visit));
 const first=d.visitPlans[0];
 first.requirements[0].config.allowedCaptureModes=['patient_h5'];
 assert.deepEqual(d.visitPlans[1].requirements[0].config.allowedCaptureModes,['researcher']);
 assert.equal(assign(first),null);
 for(const f of [{...phq,id:'other',templateKey:'v2'}, {...phq,id:'other',schema:{}}])assert.equal(assign(first,f),null);
 for(const f of [{...phq,simulationOnly:true},{...phq,status:'draft'},{...phq,allowedCaptureModes:['patient_h5']},undefined])
  assert.equal(assign({requirements:[]},f??null),null);
 assert.equal(assign({requirements:Array(200).fill({kind:'sample'})}),null);
 const scale={id:'s',code:'scale',name:'量表',status:'published'};
 first.requirements.push(availableRequirement('scale',scale,first,forms));
 assert.equal(availableRequirement('scale',{...scale,id:'s2'},first,forms),null);
 assert.equal(availableRequirement('scale',{...scale,code:'another'},first,forms),null);
 assert.deepEqual(first.requirements[0].config.allowedCaptureModes,['patient_h5']);
 const config=normalizeConfiguration(d);
 for(const v of config.visitPlans)checkVisitForms(v.requirements,new Map(forms.map(f=>[f.id,f])));
});

test('S11 statistics outline follows selected scores only, no guessed analysis or stale fixed version',()=>{
 const d=fresh();
 for(const v of d.visitPlans)v.requirements.push(assign(v));
 const ref={timepointCode:'V4',formVersionId:phq.id,scoreKey:phq.scoreField.key};
 assert.equal(statisticsOutline(d,data),'');
 d.primaryOutcomes=[ref];
 d.secondaryOutcomes=[{...ref,timepointCode:'BASELINE'}];
 assert.equal(statisticsOutline(d,data),'研究人群：已选人群\n主要结局：V4 第8周复评 · PHQ-9 总分\n次要结局：V1 入组基线 · PHQ-9 总分');
 const fixed={id:'result',sourceType:'form_score',status:'published',versionNumber:2,scoreFormId:phq.id,scoreKey:ref.scoreKey,timepointCode:'V4'};
 d.primaryOutcomes=[{outcomeDefinitionId:'result',versionNumber:2}];
 const catalog={...data,outcomes:[fixed]};
 assert.equal(statisticsOutline(d,data),'');
 assert.match(statisticsOutline(d,catalog),/V4 第8周复评/);
 for(const next of [{...fixed,versionNumber:3},{...fixed,status:'withdrawn'},{...fixed,scoreKey:'other'}])
  assert.equal(statisticsOutline(d,{...data,outcomes:[next]}),'');
 assert.equal(statisticsOutline({...d,statisticsSummary:'由研究人员填写'},catalog),'');
 d.visitPlans.at(-1).requirements[0].required=false;
 assert.equal(statisticsOutline(d,catalog),'');
 d.visitPlans.at(-1).requirements=[];
 assert.equal(statisticsOutline(d,catalog),'');
});

test('visit summary lists referenced versions only, across visits and exact sources',()=>{
 const data={forms:[{id:'old',name:'PHQ-9'},{id:'one',name:'PHQ-9'},{id:'two',name:'PHQ-9'},{id:'demo',simulationOnly:true}],scales:[{id:'one',name:'量表'}]};
 const form=id=>({kind:'form_response',name:'原表',config:{formVersionId:id}});
 const visits=[
  {name:'V1',requirements:[form('one'),form('one'),{kind:'modality_file'},form('demo')]},
  {name:'V2',requirements:[form('one'),form('two'),form('gone'),{kind:'scale',config:{scaleVersionId:'one'}}]}
 ];
 assert.deepEqual(visitVersions([],data),[]);
 const rows=visitVersions(visits,data);
 assert.deepEqual(rows.map(r=>[r.name,r.item?.id,r.visits]),[
  ['PHQ-9','one',['V1','V2']],['原表',undefined,['V1']],['PHQ-9','two',['V2']],
  ['原表',undefined,['V2']],['量表','one',['V2']]
 ]);
 visits[1].requirements.shift();
 assert.deepEqual(visitVersions(visits,data)[0].visits,['V1']);
});

test('manual visit suggests an unused identity and keeps baseline, timing and windows explicit',()=>{
 const draft=fresh();
 draft.visitPlans=[{code:'V1',sequence:1},{code:'v4',sequence:3}];
 draft.primaryOutcomes=[{formVersionId:'f',timepointCode:'V5'}];
 draft.secondaryOutcomes=[{outcomeDefinitionId:'saved',versionNumber:1}];
 const rows=structuredClone(draft);
 const v=manualVisit(draft,[{id:'saved',timepointCode:'V6'}]);
 assert.equal(v.sequence,4);
 assert.equal(v.code,'V7');
 assert.equal(v.name,'访视 7');
 assert.deepEqual([v.anchor,v.targetDayOffset,v.windowBeforeDays,v.windowAfterDays],[null,null,null,null]);
 assert.deepEqual(draft,rows);
 const first=manualVisit({...fresh(),visitPlans:[]});
 assert.equal(first.code,'V1');
 assert.deepEqual(normalizeConfiguration({visitPlans:[first]}).visitPlans[0].code,'V1');
});

test('a visit window is never inferred, only missing offsets are copied, including explicit zero',()=>{
 const {visits}=weekSchedule('0 2 4 8');
 assert.equal(windowSource(visits),-1);
 assert.equal(missingVisitField(visits).key,'windowBeforeDays');
 Object.assign(visits[0],{windowBeforeDays:0,windowAfterDays:2});
 visits[1].windowAfterDays=0;
 visits[2].windowBeforeDays=3;
 assert.equal(windowSource(visits),0);
 fillMissingWindows(visits,0);
 assert.deepEqual(visits.map(v=>[v.windowBeforeDays,v.windowAfterDays]),[[0,2],[0,0],[3,2],[0,2]]);
 assert.equal(windowSource(visits),-1);
 assert.equal(missingVisitField(visits),null);
});
