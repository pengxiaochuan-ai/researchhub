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

function fixture(payload={}){
 const session={id:'s',...user,status:'active',deletedAt:null,agentId:'agent',contextKey:'hub:lingshu-xinyu'};
 const job={id:'j',...user,sessionId:session.id,status:'queued',text,attempts:0,payload};
 let writes=0;
 const tx={session:{findFirst:async()=>session},knowledgeChatJob:{
  findFirst:async({where})=>where.status==='completed'?null:job,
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
  const input={text,networkIntent:{...normalizeNetworkIntent(),enabled}};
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
