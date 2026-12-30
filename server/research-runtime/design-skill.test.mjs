import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
// Bind the test to the same immutable core as this Git release before loading
// diagnostic source authorization, whose imports validate core dependencies.
process.env.HUB_CORE_MANIFEST_SHA256=JSON.parse(readFileSync(new URL('../../deploy/release-policy.json',import.meta.url),'utf8')).coreDigest;
const {createDesignSkillAdapter,bindDesignModelBudget,assertDesignModelBudgetResult}=await import('./design-skill.mjs');
import {createSessionSkillRouting} from '../ai-agent/session-skill-routing.mjs';
import {loadSkillCatalog} from '../ai-agent/skill-catalog.mjs';
import {routeDigest} from '../ai-agent/skill-routing.mjs';
import {DESIGN_MODE} from '../ai-agent/research-design.mjs';
const root=new URL('../../',import.meta.url),catalog=await loadSkillCatalog(root);
const user={tenantId:'t',accountId:'a',authVersion:1,studyGroupId:'g',researchProjectId:'p'};
const text='比较队列研究与横断面研究的适用条件与偏倚';
function fixture({revalidate=async()=>{},revalidateRead=async()=>{}}={}){
 const session={id:'s',...user,agentId:'agent',contextKey:'hub:lingshu-xinyu',status:'active',deletedAt:null};
 const job={id:'j',...user,sessionId:'s',text,status:'queued',attempts:0,payload:{kbIds:[]}};
 let equipped=true,sourceValid=true,writes=0;
 const matches=(row,where)=>Object.entries(where).every(([k,v])=>k==='payload'?routeDigest(row[k])===routeDigest(v.equals):row[k]===v);
 const tx={session:{findFirst:async({where})=>matches(session,where)?session:null},knowledgeChatJob:{findFirst:async({where})=>matches(job,where)?job:null,updateMany:async({where,data})=>{if(!matches(job,where))return{count:0};Object.assign(job,data);writes++;return{count:1};}}};
 const routing=createSessionSkillRouting({tenantId:'t',agentId:'agent',catalog,contextOf:()=>({kind:'hub'}),researchDesignEnabled:true,researchReviewEnabled:true,smartSearchEnabled:true,transaction:fn=>fn(tx),effectiveInTx:async()=>({items:equipped?catalog.skills.map((s,i)=>({id:'sk-'+i,key:s.key,version:1})):[]}),verifySource:async()=>sourceValid});
 const load=(path,key)=>{assert.equal(path,'knowledge/retrieval.service');assert.equal(key,'withCurrentKnowledgeRead');return(_db,_u,fn)=>fn(tx);};
 const adapter=createDesignSkillAdapter({config:{scope:{defaultTenantId:'t'}},prisma:{},load,agentId:'agent',routing,root,revalidate,revalidateRead});
 return{adapter,tx,job,session,writes:()=>writes,revoke:()=>equipped=false,sourceChanged:()=>sourceValid=false};
}
test('queued native job freezes the selected Skill and independent method resources atomically',async()=>{
 const f=fixture();await f.adapter.stageInTx(f.tx,user,{id:'j',idempotent:false});assert.equal(f.writes(),1);assert.equal(f.job.payload.hubSkillRoute.decision.mode,DESIGN_MODE);
 assert.equal(f.job.payload.hubDesignExecution.resources.length,3);f.job.status='processing';const prepared=await f.adapter.prepare(user,'s','j');assert.match(prepared.instruction,/适用条件/);assert.equal(prepared.receipt.runtime,'hub-opencode');
 assert.throws(()=>f.adapter.input(prepared,'比较两组多模态特征的研究设计',{meta:{sources:[],sourceTexts:[]}}),/CONTEXT_CHANGED/);
 f.revoke();await assert.rejects(f.adapter.prepare(user,'s','j'),/NOT_EQUIPPED/);
});
test('legacy retries and non-Hub sessions are unchanged; new marker tampering is blocked',async()=>{
 for(const status of ['completed','failed']){const f=fixture();f.job.status=status;await f.adapter.stageInTx(f.tx,user,{id:'j',idempotent:true});assert.equal(f.writes(),0);}
 for(const key of ['kb:private-kb','hub-article:fixed','private-materials:owner']){const f=fixture();f.session.contextKey=key;await f.adapter.stageInTx(f.tx,user,{id:'j',idempotent:false});assert.equal(f.writes(),0);}
 const f=fixture();await f.adapter.stageInTx(f.tx,user,{id:'j',idempotent:false});await f.adapter.stageInTx(f.tx,user,{id:'j',idempotent:true});assert.equal(f.writes(),1);
 f.job.payload.hubDesignExecution.methodHash='0'.repeat(64);await assert.rejects(f.adapter.stageInTx(f.tx,user,{id:'j',idempotent:true}),/CONTEXT_CHANGED/);
 f.job.status='processing';await assert.rejects(f.adapter.prepare(user,'s','j'),/CONTEXT_CHANGED/);
});
test('input, ownership, source Skill version and missing-marker changes cannot execute',async()=>{
 const f=fixture();await f.adapter.stageInTx(f.tx,user,{id:'j',idempotent:false});f.job.status='processing';
 await assert.rejects(f.adapter.prepare({...user,accountId:'other'},'s','j'));
 f.sourceChanged();await assert.rejects(f.adapter.prepare(user,'s','j'),/SOURCE_CHANGED/);
 const g=fixture();await g.adapter.stageInTx(g.tx,user,{id:'j',idempotent:false});g.job.status='processing';g.job.text+='另一个问题';await assert.rejects(g.adapter.prepare(user,'s','j'),/ROUTE_CHANGED/);
 delete g.job.payload.hubDesignExecution;await assert.rejects(g.adapter.prepare(user,'s','j'),/CONTEXT_CHANGED/);
});
test('method-only readback preserves links only after current Skill, exact output and runtime receipt verification',async()=>{
 const f=fixture();await f.adapter.stageInTx(f.tx,user,{id:'j',idempotent:false});f.job.status='processing';const prepared=await f.adapter.prepare(user,'s','j');
 const input=f.adapter.input(prepared,text,{meta:{sources:[],sourceTexts:[]}}),accepted=f.adapter.accept(JSON.stringify({summary:'研究目的和时间关系决定取舍。',options:[{designId:'cohort',fit:'观察暴露后的结局。',bias:'需要考虑混杂与失访。',controls:'明确共同随访起点。',limits:'不能保证消除未测混杂。',methodIds:['M6']}],examples:[],missing:[]}),input.examples);
 const receipt=f.adapter.provenance(prepared,input,accepted),m={id:'m',role:'assistant',content:accepted.text,meta:{provenance:{hubResearchDesign:receipt,hubSources:[],hubOpenCode:{runtime:'hub-opencode',completionMode:'persisted-final',providerCalls:1}}}};
 f.job.status='completed';f.job.assistantMessageId='m';assert.equal((await f.adapter.project(user,f.session,[m]))[0].meta.sourceStatus,'current');
 for(const changed of [{...m,content:m.content+'篡改'},{...m,meta:{provenance:{...m.meta.provenance,hubResearchDesign:{...receipt,methodology:[{id:'M6',url:'https://evil.example'}]}}}}])assert.equal((await f.adapter.project(user,f.session,[changed]))[0].meta.sourceStatus,'restricted');
 f.revoke();assert.equal((await f.adapter.project(user,f.session,[m]))[0].meta.sourceStatus,'restricted');
});
test('optional local ceiling is scoped to design admission and duplicate recovery cannot raise or remove it',async()=>{
 const f=fixture();await f.adapter.stageInTx(f.tx,user,{id:'j',idempotent:false});
 const job=bindDesignModelBudget(f.job,{user,sid:'s',cap:500000});assert.equal(assertDesignModelBudgetResult(job,500000),job);
 for(const cap of [undefined,400000])assert.throws(()=>assertDesignModelBudgetResult(job,cap),/BUDGET_CONFLICT/);
 for(const request of [{user,sid:'other',cap:500000},{user:{...user,accountId:'other'},sid:'s',cap:500000},{user,sid:'s',cap:500001}])assert.throws(()=>bindDesignModelBudget(f.job,request));
 assert.equal(bindDesignModelBudget(f.job,undefined),f.job);assert.throws(()=>bindDesignModelBudget({...f.job,payload:{}},{user,sid:'s',cap:500000}));
 assert.throws(()=>assertDesignModelBudgetResult(f.job,500000),/BUDGET_CONFLICT/); // concurrent uncapped winner
});
test('failure diagnostics have a separate current-authority path and do not widen execution or completed history',async()=>{
 const f=fixture();await f.adapter.stageInTx(f.tx,user,{id:'j',idempotent:false});f.job.status='failed';await assert.rejects(f.adapter.prepareInTx(f.tx,user,'s','j'));await assert.rejects(f.adapter.prepareInTx(f.tx,user,'s','j',true));const routing=await f.adapter.ready;assert.equal((await routing.validateFailedInTx(f.tx,user,'s','j')).decision.mode,DESIGN_MODE);f.revoke();await assert.rejects(routing.validateFailedInTx(f.tx,user,'s','j'));
});

test('source-backed readback uses explicit current-read fence; denial or missing dependency fails closed',async()=>{
 let reads=0,publishes=0,revoke=false;
 const f=fixture({revalidate:async()=>{publishes++;throw Error('permission denied for table pmc_candidate');},revalidateRead:async(_u,_sources,tx)=>{assert.equal(tx,f.tx);reads++;if(revoke)throw Error('HUB_SOURCE_CHANGED');}});
 await f.adapter.stageInTx(f.tx,user,{id:'j',idempotent:false});f.job.status='processing';const prepared=await f.adapter.prepare(user,'s','j');
 const snippet='方法：患者依据随机数字表法分为观察组与对照组。';
 const sources=[{index:1,sourceRecordId:'rhsr-'+'a'.repeat(40),title:'合成试验',snippetField:'abstract',snippetHash:createHash('sha256').update(snippet).digest('hex')}];
 const input=f.adapter.input(prepared,text,{meta:{sources,sourceTexts:[snippet]}}),accepted=f.adapter.accept(JSON.stringify({summary:'研究目的决定取舍。',options:[{designId:'cohort',fit:'比较暴露后的结局。',bias:'需考虑混杂。',controls:'预设随访起点。',limits:'仍有残余混杂。',methodIds:['M6']}],examples:[],missing:[]}),input.examples);
 const receipt=f.adapter.provenance(prepared,input,accepted),m={id:'m',role:'assistant',content:accepted.text,meta:{provenance:{hubResearchDesign:receipt,hubSources:sources,hubOpenCode:{runtime:'hub-opencode',completionMode:'persisted-final',providerCalls:1}}}};
 f.job.status='completed';f.job.assistantMessageId='m';
 assert.equal((await f.adapter.project(user,f.session,[m]))[0].meta.sourceStatus,'current');assert.equal(reads,1);assert.equal(publishes,0);
 for(const mutation of [m=>m.content+='篡改',m=>m.meta.provenance.hubOpenCode.providerCalls=2,m=>m.meta.provenance.hubResearchDesign.methodology=[],m=>m.meta.provenance.hubResearchDesign.examples[0].text+='篡改']){const changed=structuredClone(m);mutation(changed);assert.equal((await f.adapter.project(user,f.session,[changed]))[0].meta.sourceStatus,'restricted');}
 const g=fixture({revalidateRead:null});await g.adapter.stageInTx(g.tx,user,{id:'j',idempotent:false});g.job.status='completed';g.job.assistantMessageId='m';assert.equal((await g.adapter.project(user,g.session,[m]))[0].meta.sourceStatus,'restricted');
 revoke=true;const denied=(await f.adapter.project(user,f.session,[m]))[0];assert.equal(denied.meta.sourceStatus,'restricted');assert(!denied.meta.provenance);assert(!denied.content.includes(accepted.text));
});

test('comparative methods question reaches the published design Skill, OpenCode and verified readback without a Hub paper',async()=>{
 const {executeHubModel}=await import('./hub-model-execution.mjs');
 const f=fixture();
 const question='生产合成验收1218：如何设计一项比较两组多模态特征的观察研究？请简明说明研究设计、混杂因素、证据局限、哪些结论无法推出，并列出可回看的依据。';
 f.job.text=question;
 f.job.payload.networkIntent={schema:'hub-network-intent.v1',enabled:false};
 await f.adapter.stageInTx(f.tx,user,{id:'j',idempotent:false},{networkIntent:f.job.payload.networkIntent});
 assert.equal(f.job.payload.hubSkillRoute.decision.mode,DESIGN_MODE);
 f.job.status='processing';
 const prepared=await f.adapter.prepare(user,'s','j');
 const input=f.adapter.input(prepared,question,{meta:{sources:[],sourceTexts:[]}});
 let calls=0;
 const response=await executeHubModel({tenantId:user.tenantId,complete:input.messages,
  authorize:async()=>!!await f.adapter.prepare(user,'s','j'),
  modelCall:async messages=>{
   calls++;
   const prompt=JSON.parse(messages[1].content);
   assert.equal(prompt.question,question);
   for(const term of ['各组','相同','共同','核对可比性','时间起点'])assert(prompt.scope.includes(term),term);
   assert(prompt.methods.some(m=>m.id==='M6'));
   const option={designId:'cohort',fit:'适于观察分组后的结局。',bias:'注意混杂与失访。',controls:'明确共同随访起点；基线变量在time zero前可测。',limits:'不能排除未测混杂。',methodIds:['M6']};
   return {text:JSON.stringify({summary:'依据时间关系选择观察设计。',options:[option],examples:[],missing:[]}),
    usedMock:false,usage:{model:'deepseek-v4-pro',promptTokens:10,completionTokens:5,totalTokens:15}};
  }});
 assert.equal(calls,1);
 const accepted=f.adapter.accept(response.text,input.examples,question);
 const receipt=f.adapter.provenance(prepared,input,accepted);
 const m={id:'m',role:'assistant',content:accepted.text,meta:{provenance:{hubResearchDesign:receipt,hubSources:[],hubOpenCode:response.runtimeEvidence}}};
 f.job.status='completed';f.job.assistantMessageId='m';
 const [view]=await f.adapter.project(user,f.session,[m]);
 assert.equal(view.meta.sourceStatus,'current');
 assert.match(view.content,/未取得匹配的已审核临床例证/);
 assert.match(view.content,/方法学依据/);
 assert.match(view.content,/基线变量在时间起点前可测/);
 f.revoke();
 const [redacted]=await f.adapter.project(user,f.session,[m]);
 assert.equal(redacted.meta.sourceStatus,'restricted');
 assert.notEqual(redacted.content,view.content);
});
