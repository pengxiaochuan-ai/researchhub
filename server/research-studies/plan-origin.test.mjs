import test from 'node:test';
import assert from 'node:assert/strict';
import {createResearchPlans} from '../../scripts/research-plan-service.mjs';
import {excerptOf,protectExcerptReview} from './plan-literature.mjs';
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
async function harness(article=paper){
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
 const literature={authorize:evidence.authorize,assess:()=>({level:state.unsafe?'warning':'allow',codes:[]}),
  ingestion:{
   async prepareDraftIndex(doc){state.preparations++;state.onPrepare?.();return {doc};},
   async publishDocIndex(_tx,{doc}){Object.assign(chunk,{id:'first',docId:doc.id,text:article.quote,reviewed:false});}
  }};
 if(article.quote){
  Object.assign(kb,{visibility:'tenant',ownerAccountId:null});
  Object.assign(state,{audits:[],preparations:0});
  knowledge.search=async()=>{state.searches.push('initial');return [];};
  Object.assign(tx.knowledgeDoc,{
   findUnique:async({where})=>where.id===doc.id?doc:null,
   aggregate:async()=>({_max:{order:null}}),
   async create({data}){assert(!state.imported);state.imported=true;return Object.assign(doc,data);}
  });
  tx.knowledgeChunk.findFirst=async()=>chunk.reviewed?chunk:null;
  tx.auditLog={createMany:async({data})=>state.audits.push(data)};
 }
 const service=await createResearchPlans({
  ids:{tenant:user.tenantId},require:()=>deps,load:(_,name)=>name==='RetrievalService'?Retrieval:Artifacts,
  knowledge,literature,quota:{status:async()=>({canStart:true})},own:async(u,id)=>{if(id!==session.id)throw Error('foreign session');return session;},
  agentOrigin:{plan:async(db,u,token)=>{
   assert.equal(db,tx);assert.equal(u,user);assert.equal(token,input.sourceAgentResult);
   if(!state.allow)throw Error('unavailable');
   return {sources:[article],originHash:'c'.repeat(64),version:'b'.repeat(64)};
  }},
  validateAgentSources:evidence.validate
 });
 return {controller:new service.Controller(),state,evidence,tx,kb};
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

const article={...paper,pmid:'12345678',url:'https://europepmc.org/article/MED/12345678',
 quote:'Verified original excerpt. '.repeat(11).trim()};
const selected={...input,sourceIndex:0};
test('only original public comparison excerpts with a supported matching record can be submitted',async()=>{
 for(const change of [{url:'http://example.org/'},{url:'https://example.org/'},{url:article.url+'?email=x'},
  {pmid:'1234567'},{quote:''},{quote:'abc\n\nnot a paragraph'},{quote:'x'.repeat(501)}]){
  assert.equal(excerptOf('kb',{...article,...change}),null);
 }
 const pmidOnly={...article,doi:null,url:'https://pubmed.ncbi.nlm.nih.gov/12345678/'};
 assert.equal(excerptOf('kb',pmidOnly).identifier,article.pmid);
 assert.notEqual(excerptOf('kb',article).id,excerptOf('other',article).id);
 const {controller,state,kb}=await harness(article);
 assert.equal((await controller.agentEvidence({user},selected)).intake.state,'available');
 await assert.rejects(controller.agentLiterature({user},{...selected,quote:'invented'}),{status:400});
 await assert.rejects(controller.agentLiterature({user},{...selected,sourceIndex:9}),{status:400});
 kb.ownerAccountId=user.accountId;
 assert.equal((await controller.agentEvidence({user},selected)).intake.state,'choose_shared');
 await assert.rejects(controller.agentLiterature({user},selected),{status:403});
 kb.ownerAccountId=null;state.unsafe=true;
 await assert.rejects(controller.agentLiterature({user},selected),{status:422});
 state.unsafe=false;state.onPrepare=()=>{state.scope=false;};
 await assert.rejects(controller.agentLiterature({user},selected),{status:403});
 assert.equal(state.imported,undefined);
});
test('T13 submission is idempotent, has no self-approval and binds the reviewed excerpt beyond the first 200 characters',async()=>{
 const {controller,state,tx,evidence}=await harness(article);
 const submit=()=>controller.agentLiterature({user},selected);
 const preview=()=>controller.agentEvidence({user},selected);
 assert.equal((await submit()).state,'pending');
 assert.equal((await submit()).state,'pending');
 assert.equal(state.preparations,1);assert.equal(state.doc.reviewed,false);
 assert.equal((await preview()).intake.state,'pending');
 const create=hash=>controller.create({user},{...selected,previewHash:hash,requestKey:'save-supported'});
 await assert.rejects(create('f'.repeat(64)),{code:'PLAN_REVIEW_REQUIRED'});
 const service={withMutation:(_,fn)=>fn(tx),reviewDoc(actor,id,pass){
  return this.withMutation(actor,async()=>{
   state.doc.reviewed=state.chunk.reviewed=pass;state.doc.status=pass?'published':'draft';
  });
 }};
 protectExcerptReview(service,Error);
 await assert.rejects(service.reviewDoc(user,state.doc.id,true),/另一位/);
 const reviewer={...user,accountId:'reviewer'};
 await service.reviewDoc(reviewer,state.doc.id,true);
 assert.equal((await submit()).state,'approved');
 assert.deepEqual(state.audits.map(a=>a.accountId),['user','reviewer']);
 const before=await preview();assert.deepEqual(before.quotes,[article.quote]);
 state.doc.version++;
 await assert.rejects(create(before.previewHash),{code:'PLAN_SOURCE_CHANGED'});
 const draft=await create((await preview()).previewHash);
 assert.equal(draft.sources[0].publicUrl,article.url);
 const prepare=()=>prepareDraftEvidence({turn:{user,kbId:'kb'},plans:{prepare:async()=>draft},design:{prepare:async()=>null,toolEvidence:()=>null},evidence});
 assert.ok((await prepare()).tool.result.includes(article.quote));assert.equal(state.searches.length,0);
 state.purpose=false;await assert.rejects(prepare(),/purpose revoked/);state.purpose=true;
 await service.reviewDoc(reviewer,state.doc.id,false);
 await assert.rejects(prepare(),/KNOWLEDGE_SOURCE_CHANGED/);
 assert.equal((await preview()).intake.state,'pending');
 state.doc.contentMd+=' edited';
 await assert.rejects(preview(),{code:'PLAN_EXCERPT_CHANGED'});
});
test('a syndrome-method transfer cannot reuse a title/DOI hit instead of its reviewed passage',async()=>{
 const exact={...article,requireExactExcerpt:true};
 const {controller,state}=await harness(exact),selected={...input,sourceIndex:0};
 const preview=await controller.agentEvidence({user},selected);
 assert.equal(preview.intake.state,'available');
 assert.equal(preview.intake.quote,exact.quote);
 assert.deepEqual(state.searches,[]);
 await assert.rejects(controller.create({user},{...selected,previewHash:'a'.repeat(64),requestKey:'require-an-exact-review'}),{code:'PLAN_NO_EVIDENCE'});
 assert.deepEqual(state.searches,[]);assert.deepEqual(state.writes,[]);
});
