import test from 'node:test';import assert from 'node:assert/strict';
import {runtimeDependencies} from './dependencies.mjs';import {createRuntimeChatController} from './chat.mjs';
const {load,require}=runtimeDependencies();
function harness(){
 const user={tenantId:'tenant',accountId:'actor',studyGroupId:'group',researchProjectId:'project',role:'researcher'},id='new-session',messages=[],jobs=[];let sequence=0;
 const native=load('sessions/knowledge-chat-queue.service','createKnowledgeQueueRecords');
 const tx={knowledgeChatJob:{findUnique:async({where})=>jobs.find(x=>x.requestKey===where.tenantId_requestKey.requestKey),create:async({data})=>{const j={...data,id:'job-'+(++sequence),status:'queued',createdAt:new Date(),updatedAt:new Date()};jobs.push(j);return j;}},message:{create:async({data})=>{const m={...data,id:'message-'+sequence};messages.push(m);return m;}},session:{update:async()=>{}},auditLog:{create:async()=>{}}};
 const chat={agentId:'agent',requireReady:async()=>{},sessions:{assertKnowledgeSession:async()=>({agentId:'agent',contextKey:'hub:lingshu-xinyu'})},current:async()=>{},chatBudget:{assertAdmittedSession:(_a,s)=>{if(s!==id)throw Object.assign(Error('historical read only'),{code:'HUB_CHAT_SESSION_NOT_ADMITTED',status:409});},assertCanEnqueue:(_a,replay)=>{if(jobs.length&&!jobs.some(j=>j.sessionId===replay.sessionId&&j.requestKey===replay.requestKey))throw Object.assign(Error('quota'),{code:'HUB_CHAT_BUDGET_EXHAUSTED',status:409});},isAdmittedSession:()=>true,quota:()=>({blocked:jobs.length>0})}};
 chat.projectHub=async(_user,_session,rows)=>rows;
 const inputs=[],queue={enqueue:(u,s,input)=>{inputs.push(input);return native(tx,{user:u,sessionId:s,...input});},state:async()=>({messages,jobs})};const Controller=createRuntimeChatController({require,load,getChat:()=>chat,getQueue:()=>queue});return{controller:new Controller(),req:{user},id,jobs,messages,inputs};
}
test('original page commands submit uses the same native queue and preserves idempotency',async()=>{const h=harness(),body={text:'synthetic registry question',requestKey:'same-request-key',kbIds:[],networkIntent:{schema:'hub-network-intent.v1',enabled:false}};
 const a=await h.controller.command(h.req,h.id,body),b=await h.controller.command(h.req,h.id,body);assert.equal(a.id,b.id);assert.equal(h.jobs.length,1);assert.equal(h.messages.length,1);
 await assert.rejects(()=>h.controller.command(h.req,h.id,{...body,text:'conflicting text'}),e=>e.getStatus()===409);
 await assert.rejects(()=>h.controller.command(h.req,h.id,{...body,requestKey:'new-request-key'}),e=>e.getStatus()===409);assert.equal(h.jobs.length,1);
 h.jobs[0].status='completed';const view=await h.controller.commands(h.req,h.id);assert.equal(view.items[0].status,'completed');assert.equal(view.recent[0].requestKey,body.requestKey);
});
test('original page cannot enable network execution or enqueue in a historical session',async()=>{const h=harness(),body={text:'synthetic question',requestKey:'request-key',kbIds:[],networkIntent:{schema:'hub-network-intent.v1',enabled:true}};await assert.rejects(()=>h.controller.command(h.req,h.id,body),e=>e.getStatus()===503);await assert.rejects(()=>h.controller.command(h.req,'historical-session',{...body,networkIntent:{schema:'hub-network-intent.v1',enabled:false}}),e=>e.getStatus()===409);assert.equal(h.jobs.length,0);});
test('ordinary Hub forwards only a valid optional lower cost ceiling without changing the page command',async()=>{const h=harness(),body={text:'synthetic question',requestKey:'cost-bound-request',kbIds:[],maxCostMicroCny:500000};await h.controller.command(h.req,h.id,body);assert.equal(h.inputs[0].maxCostMicroCny,500000);const bad=harness();for(const cap of [null,0,500001,'500000'])await assert.rejects(()=>bad.controller.command(bad.req,bad.id,{...body,maxCostMicroCny:cap}),e=>e.getStatus()===409);assert.equal(bad.jobs.length,0);});

import {withReviewPlanAccess} from './chat.mjs';
test('AI01 plan link uses an active server capability only on verified answers, independent of profile roles',async()=>{
 const user={studyGroupId:'g',researchProjectId:'p'};
 const answer={role:'assistant',meta:{sourceStatus:'snapshot',provenance:{webOutput:{review:{rows:[{summary:'比较',quote:'original'}]}}}}};
 const denied={...answer,meta:{sourceStatus:'restricted'}};
 let checks=0;
 const drafts={enabled:async scope=>{checks++;assert.equal(scope,user);return true;}};
 const rows=await withReviewPlanAccess([answer,denied,answer],user,drafts);
 assert.equal(checks,1);assert.equal(rows[0].meta.reviewPlanAllowed,true);assert(!rows[1].meta.reviewPlanAllowed);
 for(const enabled of [async()=>false,async()=>{throw Error('offline');}]){
  const [row]=await withReviewPlanAccess([answer],user,{enabled});
  assert.equal(row.meta.reviewPlanAllowed,false);assert.equal(row.meta.provenance,answer.meta.provenance);
 }
 assert.equal((await withReviewPlanAccess([answer],{},drafts))[0].meta.reviewPlanAllowed,false);
 assert.equal(checks,1);
});
