import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadSkillCatalog} from '../ai-agent/skill-catalog.mjs';
import {createSessionSkillRouting} from '../ai-agent/session-skill-routing.mjs';
import {normalizeNetworkIntent} from '../ai-agent/network-intent.mjs';
import {DESIGN_MODE} from '../ai-agent/research-design.mjs';

process.env.HUB_CORE_MANIFEST_SHA256=JSON.parse(readFileSync(new URL('../../deploy/release-policy.json',import.meta.url))).coreDigest;
const {createDesignSkillAdapter}=await import('./design-skill.mjs');
const {createSmartSearchAdapter}=await import('./hub-turn-smart-search.mjs');
const root=new URL('../../',import.meta.url);
const catalog=await loadSkillCatalog(root);
const user={tenantId:'t',studyGroupId:'g',researchProjectId:'p',accountId:'a',authVersion:1};
const text='结合肝郁气滞证辨证结果、舌象、语音及 EEG 特征，探索针灸干预前后的多模态变化？';

function fixture(payload={},question=text,prior){
 const session={id:'s',...user,status:'active',deletedAt:null,agentId:'agent',contextKey:'hub:lingshu-xinyu'};
 const job={id:'j',...user,sessionId:session.id,status:'queued',text:question,attempts:0,payload};
 let writes=0;
 const tx={session:{findFirst:async()=>session},knowledgeChatJob:{
  findFirst:async({where})=>{
   if(where.status!=='completed'||where.id===job.id)return job;
   return prior&&Object.entries(where).every(([k,v])=>prior[k]===v)?prior:null;
  },
  updateMany:async({data,where})=>{
   assert.deepEqual(where.payload.equals,job.payload);
   job.payload=data.payload;writes++;return{count:1};
  }
 }};
 const routing=createSessionSkillRouting({
  tenantId:'t',agentId:session.agentId,catalog,contextOf:()=>({kind:'hub'}),
  researchDesignEnabled:true,researchReviewEnabled:true,smartSearchEnabled:true,
  transaction:fn=>fn(tx),verifySource:async()=>true,
  effectiveInTx:async()=>({items:catalog.skills.map(({key},i)=>({id:'s'+i,key,version:1}))})
 });
 const config={scope:{defaultTenantId:'t'}};
 const design=createDesignSkillAdapter({config,prisma:{},agentId:session.agentId,routing,root});
 const search=createSmartSearchAdapter({config,prisma:{},researchDesign:design});
 async function stage(enabled,idempotent=false){
  const input={text:question,networkIntent:{...normalizeNetworkIntent(),enabled}};
  const result={...job,idempotent};
  assert.equal(await search.stageInTx(tx,user,result,input),false);
  await design.stageInTx(tx,user,result,input);
 }
 return {stage,job,design,tx,writes:()=>writes};
}

test('a methods-only request cannot become a web search or a second paid job on retry',async()=>{
 for(const enabled of [false,true]){
  const f=fixture();
  await f.stage(enabled);
  const {job}=f;
  assert.equal(job.payload.hubSkillRoute.decision.mode,DESIGN_MODE);
  assert.equal(job.payload.networkIntent.enabled,false);
  assert.equal(job.payload.requestedNetworkEnabled,enabled);
  job.status='processing';
  const prepared=await f.design.prepare(user,job.sessionId,job.id,f.tx);
  const input=f.design.input(prepared,text,{meta:{sources:[],sourceTexts:[]}});
  const prompt=JSON.parse(input.messages[1].content);
  assert.deepEqual(prompt.examples,[]);
  assert.deepEqual(Object.keys(prompt.designFamilies),['cohort']);
  assert.equal(prompt.question,text);
  for(const task of ['配对','辨证','舌象','语音','EEG','访视对齐','缺失','混杂','对照','归因'])assert.ok(prompt.focus.includes(task));
  await f.stage(enabled,true);
  await assert.rejects(f.stage(!enabled,true),/REQUEST_KEY_CONFLICT/);
  assert.equal(f.writes(),1);
 }
});

test('preserve legacy retries and reject unexpected material or knowledge bindings',async()=>{
 const old=fixture();
 old.job.status='failed';
 await old.stage(false,true);
 assert.equal(old.writes(),0);
 for(const payload of [{attachments:[{}]},{kbIds:['kb']}]){
  const f=fixture(payload);
  await assert.rejects(f.stage(true),/DESIGN_CONTEXT_CHANGED/);
  assert.equal(f.writes(),0);
 }
});

test('a comparison keeps only the verified same-session question and not the former answer or sources',async()=>{
 const initial=fixture();
 await initial.stage(false);
 const prior={...initial.job,id:'parent',status:'completed',assistantMessageId:'old'};
 const question='前后差异和干预效果有什么区别？加入同病异证对照能解决什么？';
 const current=fixture({},question,prior);
 await current.stage(true);
 current.job.status='processing';
 const prepared=await current.design.prepare(user,'s','j',current.tx);
 assert.equal(prepared.receipt.previousJobId,prior.id);
 const readInput=p=>JSON.parse(current.design.input(p,question,{meta:{sources:[],sourceTexts:[]}}).messages[1].content);
 const input=readInput(prepared);
 assert.equal(input.originalQuestion,text);
 assert.equal(input.question,question);
 assert.deepEqual(input.examples,[]);
 assert.equal(current.job.payload.networkIntent.enabled,false);
 for(const task of ['时间趋势','同期对照','健康参照','同病异证','同源偏倚','独立评价','敏感性分析'])assert(input.focus.includes(task),task);
 prior.text+='已改动';
 await assert.rejects(current.design.prepare(user,'s','j',current.tx),/ROUTE_CHANGED/);
 prior.text=text;
 for(const patch of [{researchProjectId:'other'},{studyGroupId:'other'},{accountId:'other'},{tenantId:'other'},{sessionId:'other'},{status:'failed'},{payload:{...prior.payload,hubDesignExecution:null}}]){
  const separate=fixture({},question,{...prior,...patch});
  await separate.stage(false);
  assert.equal(separate.job.payload.hubSkillRoute.decision.previousJobId,undefined);
 }
});
test('new subject does not reuse an earlier intervention or suggest unasked modalities',async()=>{
 const initial=fixture();await initial.stage(false);
 const prior={...initial.job,id:'parent',status:'completed'};
 const question='失眠干预前后声音和脑电怎么对齐？';
 const next=fixture({},question,prior);
 await next.stage(false);
 next.job.status='processing';
 const prepared=await next.design.prepare(user,'s','j',next.tx);
 const read=p=>JSON.parse(next.design.input(p,question,{meta:{sources:[],sourceTexts:[]}}).messages[1].content);
 const input=read(prepared);
 assert.equal(input.originalQuestion,undefined);
 assert.doesNotMatch(input.focus,/针灸|舌象|辨证/);
 for(const task of ['语音','EEG','访视对齐'])assert(input.focus.includes(task),task);
 next.job.status='completed';
 const old=await next.design.prepare(user,'s','j',next.tx,true);
 assert.deepEqual(read(old),input);
});

test('a trend in paired changes asks about association, not just each average, without suppressing a requested comparator',async()=>{
 for(const [question,focused] of [
  ['康复前后握力和步速怎么比较，握力提升越多，步速也越快吗？',true],
  ['康复前后握力和步速怎么比较，变化是否同步？',true],
  ['康复前后握力和步速怎么比较，随机分组后变化是否同步？',false],
  ['康复前后握力和步速怎么比较，加入同期对照会影响关联吗？',false],
  ['怎样比较两组患者康复前后的步速和握力变化？',false]
 ]){
  const f=fixture({},question);
  await f.stage(false);
  f.job.status='processing';
  const record=await f.design.prepare(user,f.job.sessionId,f.job.id,f.tx);
  const request=f.design.input(record,question,{meta:{sources:[],sourceTexts:[]}});
  const instructions=JSON.parse(request.messages[1].content);
  assert.equal(record.marker.focused==='paired-observation-v1',focused,question);
  if(focused){
   assert.match(instructions.focus,/变化量.*相关或回归/);
   assert.match(instructions.focus,/不能仅从各指标分别改善/);
   assert.deepEqual(Object.keys(instructions.designFamilies),['cohort']);
   assert.equal(record.marker.resources.length,3);
  }else assert.ok(instructions.designFamilies.randomized);
 }
});
