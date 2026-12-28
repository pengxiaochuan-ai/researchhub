import test from 'node:test';
import assert from 'node:assert/strict';
import {createAgentOrigin} from './agent-origin.mjs';
import {createResearchStudiesService} from './commands.mjs';
import {planIdentifier,matchingPlanHits,previewHash} from './plan-origin.mjs';
import {planRetrievalQuery} from '../../scripts/research-plan-contract.mjs';

const scope={studyGroupId:'group',researchProjectId:'project'};
const user={tenantId:'tenant',accountId:'actor',authVersion:1,...scope};
const ref={purpose:'project',...scope,sessionId:'private-session',messageId:'answer-id',version:'a'.repeat(64)};
const paper={title:'Synthetic study',doi:'10.1111/synthetic'};
function fixture(){
 const state={time:0,member:true,permissions:['chat.use'],writes:0,reads:0,
  answer:{topic:'合成主题',version:ref.version,question:'合成问题',pico:{i:'候选干预'},sources:[paper]}};
 const account={...user,id:user.accountId,role:'researcher',isTenantAdmin:false,status:'active',tenant:{status:'active'}};
 const tx={$executeRaw:async()=>1,$queryRawUnsafe:async()=>[{status:'approved'}],
  $queryRaw:async()=>[{hubKey:'lingshu-xinyu'}],account:{findFirst:async()=>account},
  researchProject:{findFirst:async()=>({id:scope.researchProjectId})},
  researchProjectMembership:{findFirst:async()=>state.member?{id:'member'}:null},
  studyGroup:{findMany:async()=>[]},studyGroupMembership:{findMany:async()=>[],findFirst:async()=>({role:{menuPermissions:['knowledge','workbench'],buttonPermissions:state.permissions}})},
  auditLog:{createMany:async q=>{state.audit=q.data;}}};
 const origin=createAgentOrigin({secret:'synthetic-unit-test-only',now:()=>state.time,
  readResult:async(actor,input,db)=>{
   assert.equal(actor.accountId,user.accountId);assert.equal(actor.researchProjectId,scope.researchProjectId);
   assert(['project','plan'].includes(input.purpose));assert.deepEqual(input,{sessionId:ref.sessionId,messageId:ref.messageId,purpose:input.purpose});assert.equal(db,tx);
   state.reads++;return state.answer;
  }});
 const service=createResearchStudiesService({prisma:{withTenantTransaction:async(_t,_g,_p,fn)=>fn(tx)},scope:{product:'researchhub',allowedTenantIds:['tenant']},
  lockAuthorization:async()=>{},createResearchProject:async()=>assert.fail('must not create an execution study'),agentOrigin:origin,
  repository:{setContext:async()=>{},getReceipt:async()=>state.receipt,roles:async()=>[],binding:async()=>null,
   insertIntent:async(db,u,id,input)=>{state.writes++;state.row={id,owner_id:u.accountId,...input};},
   findIntent:async()=>state.row,present:r=>({id:r.id,title:r.title,version:1,study:null}),
   saveReceipt:async(db,u,r)=>{state.locator=r.privateLocator;state.receipt={action:r.action,request_hash:r.hash,target_id:r.target,result:r.result};},
   agentProof:async()=>({proof:state.receipt.result.sourceAgentResult,locator:state.locator})}});
 return {state,tx,origin,service};
}
const changed={code:'RESEARCH_AGENT_ORIGIN_CHANGED'};
test('private prefill is reauthorized at explicit save and retains only a creator receipt, including replay',async()=>{
 const {service,state}=fixture(),{token}=await service.agentHandoff(user,ref);
 assert.doesNotMatch(token,/private-session|answer-id/);
 const {values,titles}=await service.agentPreview(user,{sourceAgentResult:token});
 assert.equal(values.title,state.answer.topic);assert.deepEqual(titles,[paper.title]);assert.equal(state.writes,0);
 const body={...values,title:'研究者自己的题目',sourceAgentResult:token,requestKey:'create-test'};
 assert.throws(()=>service.create(user,{...body,sourceOpportunity:{}}),{status:400});
 await assert.rejects(service.create(user,{...body,hubKey:null}),changed);
 state.member=false;await assert.rejects(service.create(user,body),changed);assert.equal(state.writes,0);
 state.member=true;
 const saved=await service.create(user,body);
 assert.equal(saved.item.title,body.title);assert.equal(saved.sourceAgentResult.count,1);assert.equal(state.reads,4);
 assert.equal(saved.item.study,null);assert.deepEqual((await service.detail(user,saved.item.id)).sourceAgentResult,{...saved.sourceAgentResult,titles});
 await assert.rejects(service.agentPreview(user,{sourceAgentResult:state.locator}),changed);
 state.member=false;
 assert.deepEqual((await service.detail(user,saved.item.id)).sourceAgentResult,{...saved.sourceAgentResult,unavailable:true});
 assert.doesNotMatch(JSON.stringify([state.row,state.receipt,state.audit]),new RegExp('private-session|answer-id|Synthetic study|'+token));
 state.time+=46*60*1000;
 assert.deepEqual(await service.create(user,body),saved);assert.equal(state.writes,1);
});
test('opaque references bind purpose, owner, tenant, login version, study, privileges, expiry and answer version',async()=>{
 const {origin,state,tx}=fixture(),{token}=await origin.issue(tx,user,ref),plan=await origin.issue(tx,user,{...ref,purpose:'plan'});
 assert.deepEqual((await origin.plan(tx,user,plan.token)).sources,[paper]);
 await assert.rejects(origin.plan(tx,user,token),changed);
 await assert.rejects(origin.project(tx,user,plan.token),changed);
 await assert.rejects(origin.plan(tx,{...user,researchProjectId:'other'},plan.token),changed);
 for(const patch of [{tenantId:'other'},{accountId:'other'},{authVersion:2}])await assert.rejects(origin.project(tx,{...user,...patch},token),changed);
 await assert.rejects(origin.project(tx,user,token+'x'),changed);
 state.permissions=[];await assert.rejects(origin.project(tx,user,token),changed);
 state.permissions=['chat.use'];state.answer.version='b'.repeat(64);await assert.rejects(origin.project(tx,user,token),changed);
 state.answer.version=ref.version;state.time=45*60*1000;await assert.rejects(origin.project(tx,user,token),changed);
});
test('K01 binds reviewed snippets by normalized title and whole identifier, never a reference or vague token',()=>{
 const hit={docId:'one',docTitle:'synthetic   STUDY',snippet:'DOI: 10.1111/Synthetic.'};
 assert.equal(planIdentifier({doi:'https://doi.org/'+paper.doi}),paper.doi);
 assert.deepEqual(matchingPlanHits([hit],paper),[hit]);
 assert.deepEqual(matchingPlanHits([{...hit,docTitle:'Other'}],paper),[]);
 assert.deepEqual(matchingPlanHits([hit,{...hit,docId:'second'}],paper),[]);
 assert.deepEqual(matchingPlanHits([{...hit,snippet:'DOI: 10.1111/Synthetic-more'}],paper),[]);
 assert.deepEqual(matchingPlanHits([hit],{title:paper.title}),[]);
 assert.equal(matchingPlanHits([{...hit,snippet:'PMID: 1234567'}],{title:paper.title,pmid:'1234567'}).length,1);
 const sources=[{...hit,planQuery:paper.doi,agentBinding:ref.version,version:1}];
 assert.equal(planRetrievalQuery('',true,sources),paper.doi);
 assert.throws(()=>planRetrievalQuery('',true,[{planQuery:paper.doi}]));
 const hash=previewHash({originHash:ref.version},paper,sources);
 sources[0].version++;
 assert.notEqual(previewHash({originHash:ref.version},paper,sources),hash);
});
