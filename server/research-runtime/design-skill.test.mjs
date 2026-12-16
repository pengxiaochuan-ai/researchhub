import test from 'node:test';
import assert from 'node:assert/strict';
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
function fixture(){
 const session={id:'s',...user,agentId:'agent',contextKey:'hub:lingshu-xinyu',status:'active',deletedAt:null};
 const job={id:'j',...user,sessionId:'s',text,status:'queued',attempts:0,payload:{kbIds:[]}};
 let equipped=true,sourceValid=true,writes=0;
 const matches=(row,where)=>Object.entries(where).every(([k,v])=>k==='payload'?routeDigest(row[k])===routeDigest(v.equals):row[k]===v);
 const tx={session:{findFirst:async({where})=>matches(session,where)?session:null},knowledgeChatJob:{findFirst:async({where})=>matches(job,where)?job:null,updateMany:async({where,data})=>{if(!matches(job,where))return{count:0};Object.assign(job,data);writes++;return{count:1};}}};
 const routing=createSessionSkillRouting({tenantId:'t',agentId:'agent',catalog,contextOf:()=>({kind:'hub'}),researchDesignEnabled:true,smartSearchEnabled:true,transaction:fn=>fn(tx),effectiveInTx:async()=>({items:equipped?catalog.skills.map((s,i)=>({id:'sk-'+i,key:s.key,version:1})):[]}),verifySource:async()=>sourceValid});
 const load=(path,key)=>{assert.equal(path,'knowledge/retrieval.service');assert.equal(key,'withCurrentKnowledgeRead');return(_db,_u,fn)=>fn(tx);};
 const adapter=createDesignSkillAdapter({config:{scope:{defaultTenantId:'t'}},prisma:{},load,agentId:'agent',routing,root,revalidate:async()=>{}});
 return{adapter,tx,job,session,writes:()=>writes,revoke:()=>equipped=false,sourceChanged:()=>sourceValid=false};
}
test('queued native job freezes the selected Skill and independent method resources atomically',async()=>{
 const f=fixture();await f.adapter.stageInTx(f.tx,user,{id:'j',idempotent:false});assert.equal(f.writes(),1);assert.equal(f.job.payload.hubSkillRoute.decision.mode,DESIGN_MODE);
 assert.equal(f.job.payload.hubDesignExecution.resources.length,3);f.job.status='processing';const prepared=await f.adapter.prepare(user,'s','j');assert.match(prepared.instruction,/适用条件/);assert.equal(prepared.receipt.runtime,'hub-opencode');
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
