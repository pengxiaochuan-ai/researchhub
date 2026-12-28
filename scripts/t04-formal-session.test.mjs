import test from 'node:test';import assert from 'node:assert/strict';
import {readFormalRoute,formalUrl,makeFormalMutation,nullableInteger} from '../src/formal-preparation-session.js';
test('formal route preserves study and fixed version, rejects mixed or duplicate scope',()=>{assert.deepEqual(readFormalRoute('s07','?formalPreparation=1&studyId=s1&protocolId=p1'),{studyId:'s1',protocolId:'p1'});for(const q of ['?formalPreparation=1&studyId=s1&studyId=s2','?formalPreparation=1&studyId=s1&executionPreparation=1','?formalPreparation=1&studyId=s1&x=1'])assert.throws(()=>readFormalRoute('s11',q));assert.equal(formalUrl('s11','s1'),'/pages/s11/?formalPreparation=1&studyId=s1');});
test('blank numeric value remains null while zero is preserved',()=>{assert.equal(nullableInteger(''),null);assert.equal(nullableInteger('0'),0);assert.throws(()=>nullableInteger('1.2'));});
test('unknown write retains exact key and payload for retry',async()=>{const calls=[];let attempt=0;const m=makeFormalMutation(async(path,options)=>{calls.push([path,options]);if(!attempt++)throw Object.assign(Error('unknown'),{unknown:true});return {ok:true};},()=> 'key');await assert.rejects(m.submit('/x','PUT',{expectedRevision:'r',title:'a'}));await m.retry();assert.deepEqual(calls[0],calls[1]);assert.equal(m.pending(),null);});

test('safe login return accepts only valid isolated formal scope',async()=>{const {safeSessionReturn}=await import('../src/session-lifecycle.js');assert.equal(safeSessionReturn('/pages/s11/?formalPreparation=1&studyId=s1'),'/pages/s11/?formalPreparation=1&studyId=s1');assert.equal(safeSessionReturn('/pages/s11/?formalPreparation=1&studyId=s1&executionPreparation=1'),'/pages/p01/');assert.equal(safeSessionReturn('/pages/s01/?researchStudy=1&studyId=s1'),'/pages/s01/?researchStudy=1&studyId=s1');});
test('new branch leaves existing scoped routes intact',async()=>{const {isPreparationRoute}=await import('../src/research-execution-preparation-session.js');const {isResearchDesignRoute}=await import('../src/research-design-session.js');assert.equal(isPreparationRoute('s11','?executionPreparation=1'),true);assert.equal(isResearchDesignRoute('s07','?designWorkspace=1'),true);});
test('client distinguishes forbidden from unknown transport failure',async()=>{const {createFormalClient}=await import('../src/formal-preparation-session.js');let lost=0;const denied=createFormalClient({fetchImpl:async()=>({ok:false,status:403,json:async()=>({message:'无权'})}),onAccessLost:()=>lost++});await assert.rejects(denied.request('/x'),e=>e.status===403&&e.unknown===false);assert.equal(lost,1);const broken=createFormalClient({fetchImpl:async()=>{throw Error('network');}});await assert.rejects(broken.request('/x',{method:'PUT',body:{}}),e=>e.unknown===true);});
test('revision conflict clears pending and retains caller draft',async()=>{const draft={expectedRevision:'old',title:'未保存'};const m=makeFormalMutation(async()=>{throw Object.assign(Error('冲突'),{status:409});},()=> 'key');await assert.rejects(m.submit('/x','PUT',draft));assert.equal(m.pending(),null);assert.deepEqual(draft,{expectedRevision:'old',title:'未保存'});});
test('pending write can be restored unchanged after refresh',async()=>{let stored;const m=makeFormalMutation(async()=>{throw Object.assign(Error('lost'),{unknown:true});},()=> 'key',value=>{stored=structuredClone(value);});await assert.rejects(m.submit('/research-studies/s1/protocols','POST',{title:'草稿'}));const sent=[];const fresh=makeFormalMutation(async(path,options)=>{sent.push([path,options]);return {ok:true};},()=> 'another',value=>{stored=value;});fresh.restore(stored);await fresh.retry();assert.equal(sent[0][1].body.requestKey,'key');assert.equal(sent[0][1].body.title,'草稿');assert.equal(stored,null);});
test('cannot send if recovery record cannot be persisted',async()=>{let sent=false;const m=makeFormalMutation(async()=>{sent=true;},()=> 'key',()=>{throw Error('storage');});assert.throws(()=>m.submit('/x','POST',{}),/storage/);assert.equal(sent,false);assert.equal(m.pending(),null);});
test('pending recovery accepts only exact current scope and valid configuration payload',async()=>{const {validFormalPending}=await import('../src/formal-preparation-session.js');const body={requestKey:'request-1',title:'x',purpose:'',primaryOutcomes:[],secondaryOutcomes:[],methodsSummary:'',populationSummary:'',statisticsSummary:'',visitPlans:[]};const p={method:'PUT',path:'/research-studies/s1/protocols/p1/configuration',body:{...body,expectedRevision:'rev1'}};assert.equal(validFormalPending(p,'s1','p1'),true);for(const bad of [{...p,path:'/api/admin'},{...p,body:{...p.body,other:'x'}},{...p,body:{...p.body,requestKey:''}},{...p,method:'POST'},{...p,body:{...p.body,visitPlans:'bad'}}])assert.equal(validFormalPending(bad,'s1','p1'),false);assert.equal(validFormalPending(p,'s2','p1'),false);});
test('explicit missing protocol is not a new draft',async()=>{const {selectFormalProtocol}=await import('../src/formal-preparation-session.js');assert.deepEqual(selectFormalProtocol([], 'p1'),{missing:true,protocol:null});assert.deepEqual(selectFormalProtocol([], null),{missing:false,protocol:null});});
test('dirty edit retains its original revision after permission probe',async()=>{const {formalExpectedRevision}=await import('../src/formal-preparation-session.js');assert.equal(formalExpectedRevision({id:'p1',revision:'old'}, {id:'p1',revision:'new'}),'old');});
test('lost create may recover on the new-draft route but never from an explicit other version',async()=>{const {validFormalPending}=await import('../src/formal-preparation-session.js');const body={requestKey:'request-1',title:'x',purpose:'',primaryOutcomes:[],secondaryOutcomes:[],methodsSummary:'',populationSummary:'',statisticsSummary:'',visitPlans:[]},pending={method:'POST',path:'/research-studies/s1/protocols',body};assert.equal(validFormalPending(pending,'s1','already-created',null),true);assert.equal(validFormalPending(pending,'s1','other','other'),false);});
test('outcome mapping presents field and visit names with safe fallbacks',async()=>{const {describeOutcomeMapping}=await import('../src/formal-preparation-session.js');const forms=[{id:'f1',schema:{fields:[{key:'value',label:'观察值'}]}}],visits=[{code:'BASELINE',name:'基线访视',requirements:[{kind:'form_response',config:{formVersionId:'f1'}}]}];assert.deepEqual(describeOutcomeMapping({dataFieldKey:'value',timepointCode:'BASELINE'},forms,[],visits),{source:'观察值',visit:'基线访视',sourceKey:'value',visitKey:'BASELINE'});assert.equal(describeOutcomeMapping({scoreKey:'missing',timepointCode:'MISSING'},forms,[],visits).source,'采集字段已指定');assert.equal(describeOutcomeMapping({},forms,[],visits).source,'来源待确认');assert.equal(describeOutcomeMapping({timepointCode:'MISSING'},forms,[],visits).visit,'访视已指定');});
test('scale labels use only the fixed version and ambiguous field labels do not guess',async()=>{const {describeOutcomeMapping}=await import('../src/formal-preparation-session.js');const scales=[{id:'s1',schema:{fields:[{key:'score',label:'总分'}]}},{id:'s2',schema:{fields:[{key:'score',label:'其他分数'}]}}];assert.equal(describeOutcomeMapping({scoreKey:'score',scaleVersionId:'s1'},[],scales,[]).source,'总分');const forms=[{id:'f1',schema:{fields:[{key:'value',label:'数值一'}]}},{id:'f2',schema:{fields:[{key:'value',label:'数值二'}]}}],visits=[{code:'V',name:'访视',requirements:forms.map(f=>({kind:'form_response',config:{formVersionId:f.id}}))}];assert.equal(describeOutcomeMapping({dataFieldKey:'value',timepointCode:'V'},forms,[],visits).source,'采集字段已指定');});

import {selectFormalProtocol,formalPendingTarget,formalStatusHint} from '../src/formal-preparation-session.js';

const versions=['draft','executing','draft','pending_review','approved','archived','superseded'].map((status,index)=>({id:'p'+index,status,versionNumber:index+1}));
test('S11 without a version shows newest draft, executing, pending, approved or latest history, in that order',()=>{
 const choose=rows=>selectFormalProtocol(rows,null).protocol?.id;
 assert.equal(choose(versions),'p2');
 assert.equal(choose(versions.toReversed()),'p2');
 assert.equal(choose(versions.slice(1).filter(p=>p.status!=='draft')),'p1');
 assert.equal(choose(versions.slice(3)),'p3');
 assert.equal(choose(versions.slice(4)),'p4');
 assert.equal(choose(versions.slice(5)),'p6');
 assert.equal(choose([versions[1]]),'p1');
 assert.match(formalStatusHint(versions[1]),/执行.*只读/);
 assert.doesNotMatch(formalStatusHint(versions[1]),/保存后/);
 assert.match(formalStatusHint(versions[3]),/待审核/);
 assert.match(formalStatusHint(versions[4]),/启用/);
 assert.match(formalStatusHint(null),/直接填写.*访视.*量表/);
 assert.doesNotMatch(formalStatusHint(null),/保存后|新建草稿/);
 assert.match(formalStatusHint(versions[0]),/直接编辑/);
 assert.doesNotMatch(formalStatusHint(versions[0],false),/保存/);
});
test('S11 explicit version never falls back, dirty selection stays pinned and blank draft stays detached',()=>{
 assert.equal(selectFormalProtocol(versions,'p1').protocol.id,'p1');
 assert.deepEqual(selectFormalProtocol(versions,'missing'),{missing:true,protocol:null});
 assert.equal(selectFormalProtocol(versions,null,{pinnedId:'p0'}).protocol.id,'p0');
 assert.deepEqual(selectFormalProtocol(versions,null,{pinnedId:'missing'}),{missing:true,protocol:null});
 assert.deepEqual(selectFormalProtocol(versions,null,{newDraft:true}),{missing:false,protocol:null});
 assert.equal(selectFormalProtocol(versions,'p1',{newDraft:true}).protocol.id,'p1');
});
test('interrupted creation never inherits a current version, pending update never lands on a different draft',()=>{
 const route={studyId:'study',protocolId:null};
 const body={requestKey:'key',title:'saved',purpose:'',primaryOutcomes:[],secondaryOutcomes:[],visitPlans:[],methodsSummary:null,populationSummary:null,statisticsSummary:null};
 const create={method:'POST',path:'/research-studies/study/protocols',body};
 const update={method:'PUT',path:create.path+'/p0/configuration',body:{...body,expectedRevision:'before'}};
 assert.deepEqual(formalPendingTarget(create,route,versions),{newDraft:true});
 assert.deepEqual(formalPendingTarget(update,route,versions),{pinnedId:'p0'});
 assert.equal(formalPendingTarget(update,route,versions.slice(1)),null);
 assert.equal(formalPendingTarget(update,{...route,protocolId:'p2'},versions),null);
 assert.equal(formalPendingTarget(create,{...route,protocolId:'p2'},versions),null);
 assert.equal(formalPendingTarget(update,{studyId:'other'},versions),null);
});
