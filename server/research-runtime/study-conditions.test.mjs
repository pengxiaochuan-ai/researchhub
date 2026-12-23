import test from 'node:test';
import assert from 'node:assert/strict';
import {asksForConditions,stageLocalConditions,projectStudyConditions} from './study-conditions.mjs';
import {studySummary,visibleAnswer} from '../../src/agent-study-conditions.js';
import {HUB_CONTEXT_KEY} from '../../scripts/hub-agent-contract.mjs';
const user={tenantId:'tenant',accountId:'a',studyGroupId:'g',researchProjectId:'p'};
const session={id:'s',contextKey:HUB_CONTEXT_KEY};
const question='结合我们课题组已有脑电设备能做什么研究？';
const requested={text:question,requestKey:'study-request',networkIntent:{enabled:true},kbIds:[]};

test('recognizes group constraints without claiming public comparisons',()=>{
 for(const q of [question,'本研究可用样本有多少？','我们有哪些已经批准的量表和采集条件','已有EEG设备可做什么'])assert.ok(asksForConditions(q));
 for(const q of ['现有文献的样本量如何','脑电研究现状','我们比较电针与手针','哪些文献有可用样本'])assert.equal(asksForConditions(q),false);
});

test('local first question has no paid dispatch, no raw conditions in history and no second result on replay',async()=>{
 let saved,data;
 const tx={session:{findFirst:async({where})=>{assert.equal(where.researchProjectId,'p');return session;}},
  message:{create:async v=>{saved=v.data;return {id:'a1'};}},
  knowledgeChatJob:{findFirst:async()=>({...requested,payload:{}}),updateMany:async v=>{data=v.data;return {count:1};}}};
 const result={id:'j',sessionId:'s'};
 assert.equal(await stageLocalConditions(tx,user,result,requested,'agent'),true);
 assert.equal(data.status,'completed');assert.equal(data.payload.networkIntent.enabled,false);
 assert.equal(data.assistantMessageId,'a1');assert(!JSON.stringify(saved).includes(question));
 const replay={...result,idempotent:true,payload:data.payload};
 assert.equal(await stageLocalConditions({},user,replay,requested,'agent'),true);
 await assert.rejects(stageLocalConditions({},user,replay,{...requested,networkIntent:{enabled:false}},'agent'),{status:409});
 tx.session.findFirst=async()=>null;
 await assert.rejects(stageLocalConditions(tx,user,result,requested,'agent'),{status:403});
 const args={user,session,raw:[{id:'a1',...saved}],jobs:[{status:'completed',assistantMessageId:'a1'}],messages:[{id:'a1',role:'assistant'}]};
 const [answer]=await projectStudyConditions({...args,lookup:async()=>({checkedAt:'now'})});
 assert.equal(answer.meta.studyContext.checkedAt,'now');
 const [revoked]=await projectStudyConditions({...args,lookup:async()=>{throw Object.assign(Error('secret'),{status:403});}});
 assert.deepEqual(revoked.meta.studyContext,{error:'restricted'});assert(!JSON.stringify(revoked).includes('secret'));
});

test('project on a verified review once per read, keep signed text intact, ignore revoked evidence and cross-channel history',async()=>{
 let reads=0;
 const content='尚未核实本课题的脑电设备和样本。请核对设备型号、可采集的指标和访视安排，勿在公开检索中填写内部信息。\n公开来源';
 const answer={content,role:'assistant',meta:{sourceStatus:'snapshot',provenance:{webOutput:{review:{device:true}}}}};
 const revoked={...answer,meta:{...answer.meta,sourceStatus:'restricted'}};
 const args={session,user,messages:[answer,answer,revoked],raw:[],jobs:[],lookup:async()=>{reads++;return {usable:true};}};
 const [a,b,c]=await projectStudyConditions(args);
 assert(a.meta.studyContext&&b.meta.studyContext);assert(!c.meta.studyContext);assert.equal(a.content,content);
 assert.equal(visibleAnswer(a,a.content),'\n公开来源');assert.equal(visibleAnswer(answer,content),content);
 await projectStudyConditions({...args,session:{contextKey:'kb'}});assert.equal(reads,1);
 const [failed]=await projectStudyConditions({...args,lookup:async()=>{throw Error('server');}});
 assert.equal(failed.meta.studyContext.error,'unavailable');
});

test('current state distinguishes missing, restricted, simulated, unapproved and approved with visit-level requirements',()=>{
 const draft={equipment:{state:'missing'},samples:{status:'restricted',registered:null,eligible:null},protocol:{status:'none'}};
 let display=studySummary(draft);assert.match(display.samples,/无权/);assert.doesNotMatch(display.samples,/0 人/);assert.match(display.protocol,/暂无/);
 display=studySummary({...draft,samples:{registered:0,eligible:null}});
 assert.match(display.samples,/已建档 0 人/);assert.doesNotMatch(display.samples,/有效 0 人/);
 const form={kind:'scale',name:'批准量表',version:3};
 const visit={order:1,anchor:'enrollment',day:0,windowBefore:1,windowAfter:2,required:true,requiredForms:1,modes:['patient_h5'],modalities:[{kind:'eeg',required:true}]};
 const live={equipment:{state:'verified',simulation:true,model:'SYN-EEG',mode:'现场',version:1,capture:'静息态脑电',validUntil:'2027-01-31'},samples:{status:'verified',registered:6,eligible:4},protocol:{status:'executing',version:2,visits:[visit,{...visit,order:2}],forms:[form]}};
 display=studySummary(live);
 assert(display.simulation);assert.match(display.forms,/批准量表.*v3/);assert.match(display.samples,/有效 4 人/);
 assert.match(display.plan[0],/H5 自填.*脑电（必采）/);assert.match(display.topic,/多次访视/);
 display=studySummary({...live,equipment:{...live.equipment,state:'expired'}});
 assert.doesNotMatch(display.equipment,/SYN-EEG/);assert.match(display.equipment,/过期/);
 const linked=studySummary({...live,protocol:{status:'none'}},'针灸干预抑郁症');
 assert.match(linked.topic,/针灸干预抑郁症.*静息态脑电/);assert.match(linked.candidate,/后续获批/);
});

test('paired task is a local receipt and never a public or inference task',async()=>{
 const {requestsPaired}=await import('./study-conditions.mjs');
 const text='请用本课题已批准的配对计划，比较基线与复查的变化';
 assert(requestsPaired(text));
 for(const q of [text+'是否有统计显著性？',text+'的文献',question,'配对分析'])assert(!requestsPaired(q));
 const req={...requested,text};
 let answer,payload;
 const tx={session:{findFirst:async()=>session},
  message:{create:async v=>{answer=v.data;return {id:'id'};}},
  knowledgeChatJob:{findFirst:async()=>({...req,payload:{}}),updateMany:async v=>{payload=v.data.payload;return {count:1};}}};
 const job={id:'job',sessionId:session.id};
 assert(await stageLocalConditions(tx,user,job,req,'agent'));
 assert.equal(payload.networkIntent.enabled,false);
 const [m]=await projectStudyConditions({user,session,raw:[{id:'id',...answer}],messages:[{id:'id',role:'assistant'}],jobs:[{status:'completed',assistantMessageId:'id'}]});
 assert.deepEqual(m.meta,{sourceStatus:'current',pairedLookup:true});
 assert.equal(m.content,'');
 assert(await stageLocalConditions({},user,{...job,idempotent:true,payload},req,'agent'));
});

test('P0 inventory and constrained direction ranking take precedence over literature in a study',async()=>{
 const {prefersLocalConditions}=await import('./study-conditions.mjs');
 for(const q of ['本课题有哪些已核验设备和已批准量表？','设备和已批准量表在当前项目里能看到吗？',
  '请结合本课题获批条件排序候选方向','按现有条件，我们优先做哪个方向？','依据本研究可用量表，哪个选题最可行？']){
  assert.equal(asksForConditions(q),true,q);assert.equal(prefersLocalConditions(q),true,q);
 }
 assert.equal(prefersLocalConditions(question),false);
 for(const q of ['文献中如何选择研究方向？','如何用论文质量排序候选方向？','这些研究的设备清单','按疗效大小排序已发表的研究'])assert(!asksForConditions(q),q);
});

test('local ranking uses only the latest permitted review focus, reflects changed access and does not copy prior text',async()=>{
 const text='请结合本课题获批条件排序候选方向';
 const input={...requested,text};
 let saved,payload;
 const tx={session:{findFirst:async()=>session},message:{create:async v=>{saved=v.data;return {id:'answer'};}},
  knowledgeChatJob:{findFirst:async()=>({...input,payload:{}}),updateMany:async v=>{payload=v.data.payload;return {count:1};}}};
 const result={id:'job',sessionId:session.id};
 assert.equal(await stageLocalConditions(tx,user,result,input,'agent'),true);
 assert(!payload.networkIntent.enabled);
 assert.deepEqual(saved.meta.provenance,{studyLookup:'rh-study-conditions.v1',rank:true});
 assert(!JSON.stringify(saved).includes(text));
 const prior={id:'old',role:'assistant',content:'prior-private',meta:{sourceStatus:'snapshot',provenance:{webOutput:{review:{direction:{focus:'external'}}}}}};
 const receipt={...saved,id:'answer'};
 const resources={equipment:{state:'missing'},samples:{status:'restricted',registered:null,eligible:null},protocol:{status:'none'}};
 const view=async(history,lookup=async()=>resources)=>{
  const rows=await projectStudyConditions({session,user,messages:[...history,receipt],raw:[receipt],lookup,jobs:[{status:'completed',assistantMessageId:receipt.id}]});
  return rows.at(-1);
 };
 const ranked=await view([prior]);
 assert.equal(ranked.meta.studyContext.priority,'external');assert(!JSON.stringify(ranked).includes('prior-private'));
 assert.match(studySummary(ranked.meta.studyContext).candidate,/暂缓.*跨中心/);
 assert.equal((await view([prior,{...prior,meta:{sourceStatus:'restricted'}}])).meta.studyContext.priority,'resources');
 assert.equal((await view([])).meta.studyContext.priority,'resources');
 const paper={method:['脑电'],design:true,samePopulation:true,shared:false};
 for(const [entry,level,wording] of [[paper,'close',/暂缓原创新主张/],[{...paper,design:false},'near',/收窄方向/],[{...paper,shared:true},'close',/暂缓原创新主张/],[{...paper,design:false,shared:true},'none',/重复性研究/]]){
  const similar={focus:'repeat',papers:[entry]};
  const review={direction:{focus:'change'},similar};
  const fresh={...prior,meta:{sourceStatus:'snapshot',provenance:{webOutput:{review}}}};
  const result=await view([prior,fresh]);
  assert.equal(result.meta.studyContext.priority,'repeat');
  assert.equal(result.meta.studyContext.proximity,level);
  assert.match(studySummary(result.meta.studyContext).candidate,wording);
  assert.doesNotMatch(JSON.stringify(result),/prior-private|脑电|samePopulation/);
 }
 const revoked=await view([prior],async()=>{throw Object.assign(Error('protected'),{status:403});});
 assert.deepEqual(revoked.meta.studyContext,{error:'restricted'});
 assert(!JSON.stringify(revoked).includes('prior-private'));
});

test('rank a feasible question only by this version’s co-scheduled forms and eligible EEG visits',()=>{
 const eeg={kind:'eeg',required:true};
 const visit={order:1,required:true,anchor:'enrollment',day:0,requiredForms:1,formIndexes:[0],modes:[],modalities:[eeg]};
 const second={...visit,order:2,day:14};
 const condition={priority:'incremental',equipment:{state:'verified',model:'verified-EEG',capture:'静息态脑电',mode:'现场',version:2,validUntil:'2027-01-31'},
  samples:{registered:8,status:'verified',eligible:3},protocol:{version:3,status:'executing',forms:[{kind:'scale',name:'观察量表',version:2}],visits:[visit,second]}};
 const linked=studySummary(condition);
 assert.match(linked.topic,/优先.*脑电.*观察量表.*v2.*配对/);assert.match(linked.candidate,/其次.*暂缓.*联合特征/);
 assert.match(linked.plan[0],/观察量表.*v2/);assert.match(linked.samples,/8 人.*3 人.*不能代替/);
 for(const item of [{...second,modalities:[]},{...second,formIndexes:[1]},{...second,modalities:[{...eeg,simulationOnly:true}]}]){
  const shifted=studySummary({...condition,protocol:{...condition.protocol,forms:[...condition.protocol.forms,{kind:'scale',name:'观察量表',version:3}],visits:[visit,item]}});
  assert.doesNotMatch(shifted.topic,/脑电变化与同期/);
 }
 const noEquipment=studySummary({...condition,equipment:{state:'missing'},protocol:{...condition.protocol,forms:[{kind:'form_response',name:'复评记录',version:1}]}});
 const inventory=studySummary({...condition,priority:null,inventory:true});
 assert.match(inventory.topic,/已核实本课题脑电登记/);assert.doesNotMatch(inventory.topic,/可探索/);
 assert.match(noEquipment.topic,/优先.*表单.*复评记录.*完整配对/);assert.match(noEquipment.forms,/未绑定独立量表/);
 assert.doesNotMatch(JSON.stringify(noEquipment),/verified-EEG|脑电变化与同期/);
 const pending=studySummary({...condition,protocol:{status:'approved',version:4,visits:[visit],forms:condition.protocol.forms}});
 assert.match(pending.protocol,/未启用/);assert.match(pending.topic,/限于设计准备/);assert.doesNotMatch(pending.samples,/有效 3 人/);
 const restricted=studySummary({...condition,equipment:{...condition.equipment,simulation:true},samples:{status:'restricted',registered:0,eligible:null},protocol:{status:'none'}});
 assert.match(restricted.topic,/静息态脑电.*演练/);assert.doesNotMatch(restricted.next,/暂无可用/);assert.match(restricted.samples,/无权/);
});
