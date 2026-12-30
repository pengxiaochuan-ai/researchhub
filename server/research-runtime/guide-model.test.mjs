import test from 'node:test';
import assert from 'node:assert/strict';
import {createGuideJudge,guideSignals} from './guide-model.mjs';
import {manualTopics} from './platform-manual.mjs';
const normalizeProviderUsage=(u,model)=>({model,promptTokens:u.prompt_tokens,completionTokens:u.completion_tokens,totalTokens:u.total_tokens});

const model='deepseek-v4-pro',usage={model,promptTokens:61,completionTokens:8,totalTokens:69};
const candidates=['invite-member','create-project'].map(id=>manualTopics.find(t=>t.id===id));
const user={tenantId:'t',accountId:'a',authVersion:4,role:'researcher',studyGroupId:'g',researchProjectId:'p'};
const question='平台里我想让组员一起来做，去哪儿办？';
function fixture(mode='ok',real=false){
 const events=[],audit=[],observations=[],charges=[],holds=[],reserved=new Set();
 let checks=0,sent;
 const tx={agentConfig:{findFirst:async()=>({model})},
  tokenQuotaReservation:{
   findMany:async({where})=>{
    assert.equal(where.requestKey.startsWith,'guide-intent:');
    return mode==='paused'?[{status:'reconciliation_required'},{status:'reconciliation_required'}]:[];
   },
   updateMany:async({where,data})=>{
    assert.equal(where.accountId,user.accountId);assert.equal(where.tenantId,user.tenantId);
    assert.equal(where.status,'active');assert.equal(data.expiresAt.getUTCFullYear(),9999);
    return {count:mode==='expired'?0:1};
   }},
  usageRecord:{create:async({data})=>{charges.push(data);return {id:'u'}}},
  auditLog:{create:async({data})=>{audit.push(data);events.push(data.action)}}};
 const billing={
  async reserveTokenQuota(u,n,key){
   assert.match(key,/^guide-intent:[a-f0-9]{64}$/);assert(n>0);
   if(reserved.has(key))throw Error('conflict');
   events.push('reserve');reserved.add(key);return {id:'r'};
  },
  async releaseTokenQuota(){events.push('release')},
  async settleTokenQuotaInTransaction(tx,u,id,count,mock){
   assert.equal(count,69);assert.equal(mock,false);
   if(mode==='fault')throw Error('write');
   events.push('settle');
  },
  async holdTokenQuotaForReconciliation(u,id,info){events.push('hold');holds.push(info)}
 };
 let execution;
 const services={billing,modelExecution:async(p,fn)=>{execution=p;return fn()},knownUsageSample:()=>({cost:0.001}),
  provider:{chat:async(messages,route)=>{
   sent=messages;
   const body={model,max_tokens:route.maxTokens,thinking:{type:'disabled'},response_format:{type:'json_object'},messages};
   await execution.validateRequest('https://api.deepseek.com/chat/completions',body);
   events.push('call');
   if(mode==='lost')throw Error('connection');
   const payload={id:'test-id-1',model,usage:{prompt_tokens:61,completion_tokens:8,total_tokens:69},
    choices:[{finish_reason:mode==='truncated'?'length':'stop'}]};
   if(mode==='reject'){await execution.observeResponse(new Response('{}',{status:402}));throw Error('balance')}
   await execution.observeResponse(new Response(JSON.stringify(payload)));
   const text=mode==='extra'?'{"choice":1,"href":"injected"}':mode==='unknown'?'{"choice":3}':mode==='none'?'{"choice":0}':'{"choice":1}';
   return {usage,usedMock:false,text};
  }}};
 const judge=createGuideJudge({services,agentId:'agent',tenantId:'t',
  status:async(_u,{onConfiguredRoute})=>{onConfiguredRoute({model,provider:'deepseek'});return {enabled:true,quota:{businessReady:mode!=='low',canStart:mode!=='low'}};},
  prisma:{elevated:{$transaction:fn=>fn(tx)}},load:(kind,name)=>name==='normalizeProviderUsage'?normalizeProviderUsage:async()=>({model,provider:'deepseek'}),
  read:(u,fn)=>fn(tx),observe:o=>observations.push(o),
  executeModel:real?undefined:async({complete,modelCall})=>{
   const result=await modelCall(complete);
   if(mode==='missing')throw Error('no persisted result');
   return {...result,runtimeEvidence:{runtime:'hub-opencode',providerCalls:1,completionMode:'persisted-final'}};
  }});
 return{warm:judge.warm,events,audit,charges,observations,holds,sent:()=>JSON.stringify(sent),run:extra=>judge({user,requestKey:'guide-command-01',question,candidates,
  revalidate:async()=>{checks++;if((checks===2&&mode==='revoked')||(checks===3&&mode==='late'))throw Error('denied')},...extra})}
}
test('only approved operation words and known titles reach the provider, with at most one paid attempt',async()=>{
 const f=fixture();
 assert.equal(await f.run({question:'平台里张三想让组员一起来做，去哪儿办？'}),'invite-member');
 assert.match(f.sent(),/组员/);assert.doesNotMatch(f.sent(),/张三|invite-member|去哪儿办/);
 assert.equal(await f.run(),null);
 assert.deepEqual(f.events,['reserve','hub.guide.intent.started','call','hub.guide.intent.receipt','settle','hub.guide.intent.settled']);
 assert.equal(f.charges[0].mode,'guide-intent');assert.equal(f.charges.length,1);
 assert.equal(f.charges[0].totalTokens,69);assert.equal(f.charges[0].runtime,'opencode');
 assert.doesNotMatch(JSON.stringify(f.audit),/组员|去哪儿|平台里/);
});
test('unauthorized, sensitive or unbounded inputs do not reserve or call',async()=>{
 const f=fixture();
 for(const patch of [{user:{...user,tenantId:'wrong'}},{requestKey:'s'},{candidates:[candidates[0]]},
  {candidates:[candidates[0],{...candidates[1],title:'自定义'}]},
  {question:'组员 foo@example.org 如何加入？'},{question:'请核查患者入组编号123'}]){
  assert.equal(await f.run(patch),null);
 }
 assert.deepEqual(f.events,[]);
 assert.deepEqual(guideSignals(question),['组员','一起']);
 for(const mode of ['low','paused']){
  const g=fixture(mode);assert.equal(await g.run(),null);assert.deepEqual(g.events,[]);
 }
});
test('no unknown topic, malformed answer or revoked context can escape, even after charging',async()=>{
 for(const mode of ['unknown','none','extra','truncated','missing','late']){
  const f=fixture(mode);assert.equal(await f.run(),null);assert.equal(f.charges.length,1,mode);
 }
});
test('preflight faults release, post-dispatch unknowns or failed accounting stay protected',async()=>{
 for(const mode of ['revoked','expired','lost','fault','reject']){
  const f=fixture(mode);assert.equal(await f.run(),null);assert.equal(f.charges.length,0);
  if(['revoked','expired'].includes(mode)){assert.deepEqual(f.events,['reserve','release']);continue}
  assert.equal(f.events.at(-1),'hold');assert.equal(f.holds.length,1);assert(!f.events.includes('release'));
  assert.equal(f.holds[0].partialUsage.length,mode==='fault'?1:0);
 }
});
test('local OpenCode persists one final topic choice with a synthetic provider',{timeout:45000},async()=>{
 const f=fixture('ok',true);
 assert.equal(await f.run(),'invite-member');
 assert.equal(f.charges.length,1);
 assert.equal(f.observations.at(-1).settled,true);
});

test('preparing a blank OpenCode session does not dispatch and a matched turn still settles exactly once',{timeout:45000},async()=>{
 const f=fixture('ok',true);
 f.warm(user,'isolated');assert.deepEqual(f.events,[]);
 assert.equal(await f.run({sessionId:'isolated'}),'invite-member');
 assert.deepEqual(f.events,['reserve','hub.guide.intent.started','call','hub.guide.intent.receipt','settle','hub.guide.intent.settled']);
 assert.equal(f.charges.length,1);
});
