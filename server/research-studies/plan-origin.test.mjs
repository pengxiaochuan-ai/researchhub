import test from 'node:test';
import assert from 'node:assert/strict';
import {createResearchPlans} from '../../scripts/research-plan-service.mjs';
import {prepareDraftEvidence} from '../research-runtime/plan-drafts.mjs';
import {createKnowledgeEvidence} from '../research-runtime/knowledge-evidence.mjs';
import {saveReceipt,getReceipt} from './repository.mjs';

test('the operation adapter never returns the server-only saved locator on replay',async()=>{
 let row;
 const actor={tenantId:'tenant',accountId:'user'};
 const tx={$executeRaw:async(s,...values)=>{row={result:JSON.parse(values[7])};},$queryRaw:async()=>[row]};
 const result={item:{id:'draft'},sourceAgentResult:{count:1}};
 await saveReceipt(tx,actor,{result,privateLocator:'sealed-server-locator'});
 assert.equal(row.result.privateLocator,'sealed-server-locator');
 assert.deepEqual((await getReceipt(tx,actor,'key')).result,result);
});

const user={tenantId:'tenant',accountId:'user',authVersion:1,studyGroupId:'g',researchProjectId:'p'};
const input={sessionId:'k01-session',sourceAgentResult:'opaque-handoff'};
const paper={title:'Synthetic article',doi:'10.1111/synthetic'};
async function harness(){
 const kb={...user,id:'kb',name:'KB'};
 const doc={...user,id:'doc',kbId:kb.id,title:paper.title,contentMd:'synthetic only',version:1,reviewed:true,status:'published'};
 const chunk={...user,id:'chunk',kbId:kb.id,docId:doc.id,text:'DOI: '+paper.doi+' Synthetic excerpt',reviewed:true};
 const session={...user,id:input.sessionId,contextKey:'kb:'+kb.id};
 const state={doc,chunk,searches:[],writes:[],allow:true,scope:true,purpose:true};
 const tx={
  account:{findUnique:async()=>({...user,status:'active',tenant:{status:'active'}})},
  studyGroupMembership:{findFirst:async()=>({role:{menuPermissions:['*'],buttonPermissions:['*']}})},
  researchProject:{findFirst:async()=>state.scope?{id:'p'}:null},researchProjectMembership:{findFirst:async()=>({id:'member'})},
  session:{findFirst:async()=>session},knowledgeBase:{findUnique:async()=>kb},knowledgeDoc:{findUnique:async()=>doc},knowledgeChunk:{findUnique:async()=>chunk},
  researchArtifact:{findFirst:async()=>state.saved,findUnique:async()=>state.saved},
  researchArtifactVersion:{findFirst:async()=>state.saved,findMany:async()=>[]}
 };
 const knowledge={search:async(u,q)=>{
  state.searches.push(q);
  return [{docId:doc.id,kbId:kb.id,docTitle:doc.title,kbName:kb.name,chunkId:chunk.id,snippet:chunk.text,via:'keyword'}];
 }};
 const evidence=createKnowledgeEvidence({
  search:knowledge.search,readCurrent:(u,fn)=>fn(tx),authorizeInTransaction:async(db,u)=>assert.equal(db,tx),
  authorizePurpose:async()=>{if(!state.purpose)throw Error('purpose revoked');},
  accessibleKbIds:async()=>['kb']
 });
 class HttpException extends Error{constructor(body,status){super(body.message);this.code=body.code;this.status=status;}}
 class Retrieval{async accessibleKbIds(){return ['kb'];}}
 class Artifacts{async create(u,data){state.writes.push(data);state.saved={...data,id:'draft',currentVersionNo:1};return state.saved;}}
 const decorate=()=>()=>{};
 const deps={HttpException,Controller:decorate,Get:decorate,Post:decorate,Req:decorate,Body:decorate,Param:decorate,Query:decorate,
  RequireStudyGroup:decorate,RequireResearchProject:decorate,RequireStudyGroupMenu:decorate,RequireStudyGroupPermission:decorate,
  withCurrentKnowledgeRead:async(_,u,fn)=>fn(tx),canonicalArtifactJson:JSON.stringify};
 const service=await createResearchPlans({
  ids:{tenant:user.tenantId},require:()=>deps,load:(_,name)=>name==='RetrievalService'?Retrieval:Artifacts,
  knowledge,quota:{status:async()=>({canStart:true})},own:async(u,id)=>{if(id!==session.id)throw Error('foreign session');return session;},
  agentOrigin:{plan:async(db,u,token)=>{
   assert.equal(db,tx);assert.equal(u,user);assert.equal(token,input.sourceAgentResult);
   if(!state.allow)throw Error('unavailable');
   return {sources:[paper],originHash:'c'.repeat(64),version:'b'.repeat(64)};
  }},
  validateAgentSources:evidence.validate
 });
 return {controller:new service.Controller(),state,evidence};
}
test('K01 evidence is previewed and explicitly bound to the same approved fragments through draft creation and PICO preparation',async()=>{
 const {controller,state,evidence}=await harness();
 const list=await controller.agentEvidence({user},input);
 assert.deepEqual(list.papers,[{index:0,title:paper.title,available:true}]);
 const pick={...input,sourceIndex:0};
 const preview=await controller.agentEvidence({user},pick);
 assert.deepEqual(preview.quotes,[state.chunk.text]);assert.equal(state.writes.length,0);
 const body={...pick,previewHash:preview.previewHash,requestKey:'save-draft'};
 const draft=await controller.create({user},body);
 assert.equal(draft.stage,'awaiting_pico');assert.equal(draft.confirmation,null);
 assert.equal(draft.sources[0].planQuery,paper.doi);assert.equal(draft.sources[0].agentBinding,'c'.repeat(64));
 assert.ok(!JSON.stringify(state.writes).includes(input.sourceAgentResult));
 await controller.create({user},body);assert.equal(state.writes.length,1);
 const prepared=await prepareDraftEvidence({turn:{user,kbId:'kb'},plans:{prepare:async()=>draft},design:{prepare:async()=>null,toolEvidence:()=>null},evidence});
 assert.equal(prepared.sources[0].chunkId,state.chunk.id);
 assert.ok(state.searches.every(q=>q.query===paper.doi&&q.kbIds[0]==='kb'));
});
test('K01 blocks AI01 sessions, revoked rights, mismatched papers, changed previews and missing evidence without generic fallback',async()=>{
 const {controller,state}=await harness();
 const pick={...input,sourceIndex:0};
 await assert.rejects(controller.agentEvidence({user},{...pick,sessionId:'ai01-session'}),/foreign session/);
 state.scope=false;await assert.rejects(controller.agentEvidence({user},pick),{code:'PLAN_FORBIDDEN'});state.scope=true;
 state.doc.title='Other';await assert.rejects(controller.agentEvidence({user},pick),{code:'PLAN_NO_EVIDENCE'});state.doc.title=paper.title;
 const {previewHash}=await controller.agentEvidence({user},pick);
 const body={...pick,previewHash,requestKey:'save-draft'};
 await assert.rejects(controller.create({user},{...body,previewHash:''}),{status:400});
 state.allow=false;await assert.rejects(controller.create({user},body),{code:'PLAN_AGENT_CHANGED'});state.allow=true;
 state.purpose=false;await assert.rejects(controller.create({user},body),/purpose revoked/);state.purpose=true;
 state.doc.version++;await assert.rejects(controller.create({user},body),{code:'PLAN_SOURCE_CHANGED'});
 assert.ok(state.searches.every(q=>q.query===paper.doi));assert.equal(state.writes.length,0);
});
