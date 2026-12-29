import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runtimeDependencies} from './dependencies.mjs';
import {createBusinessExecution} from './business-execution.mjs';
import {createHubTurnRuntime} from './hub-turn.mjs';
import {beforeSmartDispatch,createSmartSearchAdapter} from './hub-turn-smart-search.mjs';
import {createSessionSkillRouting} from '../ai-agent/session-skill-routing.mjs';
import {loadSkillCatalog} from '../ai-agent/skill-catalog.mjs';
import {runSmartSearch} from '../ai-agent/smart-search-runtime.mjs';
import {routeDigest} from '../ai-agent/skill-routing.mjs';

const digest=JSON.parse(readFileSync(new URL('../../deploy/release-policy.json',import.meta.url))).coreDigest;
const core=runtimeDependencies({coreRoot:process.env.HUB_CORE_DIR,digest});
const catalog=await loadSkillCatalog(new URL('../../',import.meta.url));
const user={tenantId:'t',studyGroupId:'g',researchProjectId:'p',accountId:'a',authVersion:1};
const session={id:'s',...user,status:'active',deletedAt:null,agentId:'agent',contextKey:'hub:lingshu-xinyu'};
const text='请读取 https://example.org/source 的公开内容';
const claim={taskId:'j',kind:'knowledge-chat',tenantId:'t',workerOwner:'worker',executionToken:'token'};
const input={requestKey:'research-web',text,networkIntent:{schema:'hub-network-intent.v1',enabled:true}};
const options={execution:{claim},kbIds:[],kbAgent:true,requestKey:input.requestKey,existingUserMessageId:'u'};
const excerpt='Synthetic participants were assigned to acupuncture or usual care.';
const matches=(obj,where)=>Object.entries(where).every(([k,v])=>{
 if(k==='payload')return routeDigest(obj.payload)===routeDigest(v.equals);
 if(k==='session'||k==='leaseExpiresAt')return true;
 if(k==='meta')return obj.meta[v.path[0]]===v.equals;
 return v?.in?v.in.includes(obj[k]):obj[k]===v;
});

import {runResearchReview} from '../ai-agent/research-review.mjs';
function fixture(review=false,onProvider){
 const prompt=review?'最新的针灸 领域 关于治疗抑郁症有那些方案':text;
 const job={id:'j',...user,...claim,sessionId:'s',userMessageId:'u',text:prompt,requestKey:input.requestKey,status:'queued',attempts:0,payload:{kbIds:[],attachments:[]}};
 const jobs=[job],audit=[],requests=[],settled=[],reads=[],messages=[];
 let revoked=false;
 const tx={
  session:{findFirst:async({where})=>matches(session,where)?session:null},
  knowledgeChatJob:{
   findFirst:async({where})=>jobs.find(j=>matches(j,where)),
   findMany:async()=>jobs,
   updateMany:async({where,data})=>{
    const j=jobs.find(j=>matches(j,where));if(!j)return{count:0};
    Object.assign(j,JSON.parse(JSON.stringify(data)));return{count:1};
   },
  },
  account:{findFirst:async()=>user},
  tokenQuotaReservation:{updateMany:async()=>({count:1})},
  auditLog:{
   findFirst:async({where})=>audit.find(e=>matches(e,where)),
   findMany:async({where})=>audit.filter(e=>matches(e,where)),
   create:async({data})=>{audit.push(data);return data;},
  },
  $queryRaw:async sql=>sql[0].includes('clock_timestamp')?[{now:new Date()}]:[{id:'r',accountId:'a',requestKey:'chat:s:research-web',status:'active',expiresAt:new Date(Date.now()+60000)}],
  $executeRaw:async()=>{},
  message:{findFirst:async({where})=>messages.find(m=>matches({...m,tenantId:'t'},where)),create:async({data})=>{const m={id:'answer',...data};messages.push(m);return m;}},
 };
 const prisma={withTenantTransaction:async(t,g,p,fn)=>fn(tx),elevated:{$transaction:fn=>fn(tx)}};
 const routing=createSessionSkillRouting({tenantId:'t',agentId:'agent',catalog,contextOf:()=>({kind:'hub'}),researchDesignEnabled:true,smartSearchEnabled:true,researchReviewEnabled:true,
  transaction:fn=>fn(tx),effectiveInTx:async()=>({items:revoked?[]:catalog.skills.map((s,i)=>({key:s.key,id:'skill-'+i,version:1}))}),verifySource:async()=>true});
 const scope={defaultTenantId:'t'};
 const load=(path,key)=>path.startsWith('common/worker-')?async()=>{}:core.load(path,key);
 const smartSearch=createSmartSearchAdapter({config:{scope},prisma,load,researchDesign:{ready:Promise.resolve(routing)},
  runReview:opts=>runResearchReview({...opts,search:async(plan,{authorize})=>{
   assert.equal(await authorize(),true);reads.push(plan.topic);
   const retrievedAt=new Date().toISOString();
   return{sources:[{id:'MED-test',date:plan.asOf,title:'Acupuncture for depression',text:excerpt,coverage:'abstract',url:'https://europepmc.org/article/MED/123456',index:'europepmc',retrievedAt}],
    receipts:[{index:'europepmc',status:'complete',returned:1,total:1,design:null,retrievedAt}]};
  }}),
  run:opts=>runSmartSearch({...opts,readPage:async(url,{authorize})=>{
   assert.equal(await authorize(),true);reads.push(url);
   return{url,title:'Synthetic',text:excerpt,coverage:'webpage-excerpt',retrievedAt:new Date().toISOString(),textHash:routeDigest(excerpt)};
  }})});
 const result={...job,idempotent:false};
 const stage=()=>smartSearch.stageInTx(tx,user,result,{...input,text:prompt});
 class Sessions{
  constructor(db,storage,orchestrator,grounding,billing){Object.assign(this,{db,orchestrator,billing});}
  async assertKnowledgeSession(){return session;}
  async sendMessage(u,s,q,opts){
   const reservation=await this.billing.reserveTokenQuota(u,4096);
   const out=await this.orchestrator.run({user:u,ctx:{...u,sessionId:s,requestKey:opts.requestKey,execution:opts.execution,model:{provider:'deepseek',model:'deepseek-v4-pro',maxTokens:4096},assertExecution:async()=>{}}});
   return this.db.elevated.$transaction(async db=>{
    const message=await db.message.create({data:{sessionId:s,role:'assistant',content:out.finalText,meta:{provenance:out.provenance}}});
    await this.billing.settleTokenQuotaInTransaction(db,u,reservation.id,out.usage.totalTokens,false);
    job.status='completed';job.assistantMessageId=message.id;return message;
   });
  }
 }
 const billing={reserveTokenQuota:async()=>({id:'r',reservedTokens:'32768'}),settleTokenQuotaInTransaction:async(db,u,id,tokens)=>settled.push(tokens)};
 const call=async(messages,model,tools)=>{
  if(onProvider)await onProvider();
  const body={messages,model:model.model,max_tokens:model.maxTokens,thinking:{type:'disabled'},...(tools?{tools,tool_choice:'auto'}:{response_format:{type:'json_object'}})};
  const response=await execution.guardFetch(async()=>{
   requests.push(body);
   return Response.json({choices:[{finish_reason:tools?'tool_calls':'stop'}],usage:{prompt_tokens:10,completion_tokens:5,total_tokens:15}});
  })('https://api.deepseek.com/chat/completions',{body:JSON.stringify(body)});
  assert.equal(response.status,200);
  return{usedMock:false,usage:{model:model.model,promptTokens:10,completionTokens:5,totalTokens:15},route:{model:model.model,fallbackIndex:0},
   ...tools?{content:'',toolCalls:[{id:'read1',name:'hub_public_webfetch',arguments:JSON.stringify({url:'https://example.org/source'})}]}:
    {text:JSON.stringify(review?{items:[{id:'W1',summary:'该研究对照针刺与常规干预。',quote:excerpt}]}:{claims:[{kind:'source_fact',text:'仅说明本次读取来源。',sourceIds:['W1'],quotes:[{sourceId:'W1',text:excerpt}]}],limitations:'仅选段'})}};
 };
 const execution=createBusinessExecution({raw:{chatWithTools:call,chat:(messages,model)=>call(messages,model)}});
 const runtime=createHubTurnRuntime({prisma,scope,load,agentId:'agent',NativeSessions:Sessions,NativeOrchestrator:class{},billing,
  smartSearch,modelExecution:execution.withExecution,provider:execution.provider,authorize:async()=>{},readBudget:async()=>undefined,retrieve:()=>assert.fail('no local fallback')});
 return{tx,job,jobs,stage,requests,reads,settled,audit,messages,smartSearch,revoke:()=>{revoked=true;},run:()=>runtime.sessions.sendMessage(user,'s',prompt,options)};
}

test('smart search freezes the job, forbids an intent upgrade on replay, explicit unsupported cost caps and private payloads',async()=>{
 const f=fixture();assert.equal(await f.stage(),true);assert.equal(f.job.payload.hubSkillRoute.decision.scope,'public-web');
 const replay={...f.job,idempotent:true};
 assert.equal(await f.smartSearch.stageInTx(f.tx,user,replay,input),true);
 await assert.rejects(f.smartSearch.stageInTx(f.tx,user,replay,{...input,networkIntent:undefined}),/REQUEST_KEY_CONFLICT/);
 const b=fixture();b.job.payload.hubModelBudget={schema:'hub-model-budget.v1',maxCostMicroCny:1};
 await assert.rejects(b.stage(),/COST_CAP_UNSUPPORTED/);
 const p=fixture();p.job.payload.attachments=[{file:'private'}];await assert.rejects(p.stage(),/CONTEXT_CHANGED/);
 const v=fixture();v.revoke();await assert.rejects(v.stage(),/SKILL_NOT_EQUIPPED/);
 const offline=fixture();assert.equal(await offline.smartSearch.stageInTx(offline.tx,user,offline.job,{...input,text:'不要联网，只看 Hub'}),false);
});

test('OpenCode and local MCP complete a bounded web turn, aggregate receipts, verify playback and freeze a non-network followup',{timeout:60000},async()=>{
 const f=fixture();await f.stage();f.job.status='processing';const m=await f.run();
 assert.equal(f.requests.length,2);assert.deepEqual(f.reads,['https://example.org/source']);
 assert.equal(f.requests[0].max_tokens,2048);assert(!f.requests[1].tools);
 assert.deepEqual(f.settled,[30]);assert.equal(f.audit.filter(e=>e.action==='hub.token.attempt.completed').length,2);
 const [question,answer]=await f.smartSearch.project(user,session,[{id:'u',role:'user'},m]);
 assert(question.meta.hubCommand.networkIntent.enabled);assert.equal(answer.meta.sourceStatus,'snapshot');
 assert.equal(answer.meta.provenance.webEvidence.sources[0].url,f.reads[0]);assert(!answer.meta.provenance.webEvidence.runtime);
 assert(!answer.meta.provenance.webEvidence.sources[0].text);
 const [changed]=await f.smartSearch.project(user,session,[{...m,content:'changed'}]);assert.equal(changed.meta.sourceStatus,'restricted');
 const next={...f.job,id:'next',status:'queued',userMessageId:'u2',requestKey:'next-turn',text:'继续说明上述来源',payload:{kbIds:[]}};
 f.jobs.push(next);
 assert(await f.smartSearch.stageInTx(f.tx,user,next,{...next,networkIntent:undefined}));
 assert.equal(next.payload.hubSkillRoute.decision.scope,'fixed-web-snapshot');
 const turn={user,jobId:'next',sessionId:'s',execution:{claim:{...claim,taskId:'next'}},text:next.text,options:{requestKey:'next-turn',existingUserMessageId:'u2'}};
 next.status='processing';await f.smartSearch.prepare(turn);
 assert.equal(turn.web.networkEnabled,false);assert.equal(turn.web.sources[0].text,excerpt);
 f.revoke();const [denied]=await f.smartSearch.project(user,session,[m]);assert.equal(denied.meta.sourceStatus,'restricted');
});

test('incomplete prior receipts and a reclaimed attempt cannot send another paid request',async()=>{
 const f=fixture(),turn={user,jobId:'j',tokenExecution:{binding:{executionToken:'active'}}};
 const meta={jobId:'j',attemptId:'a',model:'deepseek-v4-pro',executionToken:'old'};
 const row={tenantId:'t',accountId:'a',action:'hub.token.attempt.started',meta};
 f.audit.push(row);await assert.rejects(beforeSmartDispatch(f.tx,turn),/ALREADY_DISPATCHED/);
 turn.webCompletedCalls=1;await assert.rejects(beforeSmartDispatch(f.tx,turn),/ALREADY_DISPATCHED/);
 f.audit.push({...row,action:'hub.token.attempt.completed',meta:{...meta,httpStatus:200}});
 await assert.rejects(beforeSmartDispatch(f.tx,turn),/ALREADY_DISPATCHED/);
});

test('research topic uses one audited OpenCode synthesis and transfers only verified citations',{timeout:60000},async()=>{
 const f=fixture(true);
 assert(await f.stage());assert.equal(f.job.payload.hubSkillRoute.decision.taskPlan.schema,'hub-evidence-review.v1');
 f.job.status='processing';const message=await f.run();
 assert.equal(f.reads.length,1);assert.equal(f.requests.length,1);
 assert.deepEqual(f.settled,[15]);assert.equal(f.audit.filter(e=>e.action==='hub.token.attempt.completed').length,1);
 const stage=f.audit.find(e=>e.action==='hub.review.retrieval');
 assert.equal(stage.meta.abstracts,1);assert.deepEqual(stage.meta,f.job.payload.hubReviewStage);
 assert(!JSON.stringify(stage).includes(excerpt));assert(f.audit.indexOf(stage)<f.audit.findIndex(e=>e.action==='hub.token.attempt.started'));
 const [answer]=await f.smartSearch.project(user,session,[message]);
 assert.equal(answer.meta.sourceStatus,'snapshot');
 assert.equal(answer.meta.provenance.webOutput.review.rows[0].quote,excerpt);
 assert(!answer.meta.provenance.webEvidence.sources[0].text);
 const read=()=>f.smartSearch.readReview(f.tx,user,{sessionId:'s',messageId:message.id});
 const draft=await read();
 assert.equal(draft.version,answer.meta.provenance.webOutput.version);
 assert.equal(draft.sources[0].id,'W1');assert(!draft.sources[0].text);
 const changed=structuredClone(message);changed.meta.provenance.webOutput.review.rows[0].quote='edited';
 assert.equal((await f.smartSearch.project(user,session,[changed]))[0].meta.sourceStatus,'restricted');
 f.revoke();await assert.rejects(read);
});

test('selected abstracts are readable before dispatch and after failure, bound to one active owner and route',{timeout:30000},async()=>{
 const jobView=status=>[{id:'j',userMessageId:'u',status,progress:{stage:'reviewing'}}];
 const show=async(status,actor=user,s=session,view=jobView(status))=>(await f.smartSearch.projectPapers(actor,s,view))[0].literature;
 let early;
 const f=fixture(true,async()=>{early=await show('processing');throw Error('MODEL_USAGE_INVALID:missing_usage');});
 await f.stage();f.job.status='processing';
 await assert.rejects(f.run());
 assert.equal(early.items[0].abstract,excerpt);
 assert(!JSON.stringify(f.audit).includes(excerpt));
 f.job.status='failed';
 assert.deepEqual(await show('failed'),early);
 for(const key of ['tenantId','accountId','studyGroupId','researchProjectId'])assert.equal(await show('failed',{...user,[key]:'other'}),undefined);
 assert.equal(await show('failed',user,{...session,id:'other'}),undefined);
 assert.equal(await show('failed',user,session,[{...jobView('failed')[0],userMessageId:'other'}]),undefined);
 const stored=f.job.payload.hubReviewPapers;
 stored.items[0].abstract='changed';
 assert.equal(await show('failed'),undefined);
 stored.items[0].abstract=excerpt;
 f.revoke();
 assert.equal(await show('failed'),undefined);
 assert.equal(f.messages.length,0);
});
