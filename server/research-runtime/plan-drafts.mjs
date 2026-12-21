import {createResearchPlans} from '../../scripts/research-plan-service.mjs';
import {createLocalResearchDesign} from '../../scripts/local-research-design.mjs';
import {planRetrievalQuery} from '../../scripts/research-plan-contract.mjs';
import {assertDesignSources} from '../../scripts/research-design-contract.mjs';
import {knowledgeContextId} from './knowledge-evidence.mjs';

// Only the native create inside the authorized enqueue transaction can bind a
// job to a draft version. The client may not supply payload markers.
export function draftTransaction(tx,plans,design){
 const jobs=tx.knowledgeChatJob;
 const wrapped=new Proxy(jobs,{get(target,key){
  if(key==='create')return args=>plans.onJobCreate(tx,args,a=>design.onJobCreate(tx,a,b=>target.create(b)));
  return Reflect.get(target,key);
 }});
 return new Proxy(tx,{get(target,key){return key==='knowledgeChatJob'?wrapped:Reflect.get(target,key);}});
}

export async function prepareDraftEvidence({turn,evidence,plans,design}){
 const {user,jobId,kbId}=turn;
 turn.plan=await plans.prepare(user,jobId);
 turn.design=await design.prepare(user,jobId);
 const current=turn.plan??turn.design;
 if(!current)return null;
 if(turn.plan&&turn.design||!current.sources.every(s=>s.kbId===kbId))throw Error('PLAN_SOURCE_SET_CHANGED');
 const query=planRetrievalQuery('',true,current.sources);
 const prepared=await evidence.prepare(user,kbId,query,{fixedQuery:true});
 const sources=current.sources.map(s=>prepared.sources.find(hit=>hit.chunkId===s.chunkId));
 if(sources.some(s=>!s))throw Error('PLAN_SOURCE_SET_CHANGED');
 assertDesignSources(current.sources,sources);
 const result=design.toolEvidence(turn)??sources.map((s,i)=>'['+(i+1)+'] '+s.quote).join('\n');
 return {...prepared,sources,tool:{mutated:false,result}};
}

export async function createPlanDrafts({ids,prisma,load,require,storage,getChat,agentOrigin}){
 const {HttpException}=require('@nestjs/common');
 const quota={
  status:async(user,tx)=>(await getChat().draftStatus(user,{tx})).quota,
  async assert(user,tx){
   const q=await quota.status(user,tx);
   if(!q.canStart)throw new HttpException({code:'PLAN_AI_UNAVAILABLE',message:q.message||'当前无法生成候选，请先核对权限和额度。'},409);
  },
 };
 const own=async(user,id)=>{
  const chat=getChat(),s=await chat.sessions.assertKnowledgeSession(user,id);
  if(s.agentId!==chat.agentId||s.accountId!==user.accountId||s.studyGroupId!==user.studyGroupId||s.researchProjectId!==user.researchProjectId||s.tenantId!==user.tenantId||s.channel!=='knowledge')throw new HttpException('无法读取此会话。',403);
  await chat.knowledge.evidence.authorize(user,knowledgeContextId(s.contextKey));
  return s;
 };
 const shared={ids,prisma,load,require,storage,quota,own};
 const plans=await createResearchPlans({...shared,agentOrigin,validateAgentSources:(user,kbId,sources,tx)=>getChat().knowledge.evidence.validate(user,kbId,sources,tx),knowledge:{search:(u,input)=>getChat().draftSearch(u,input)}});
 const design=await createLocalResearchDesign({...shared,plans});
 return {
  Controllers:[plans.Controller,design.Controller],
  async enabled(user){try{return await plans.canUse(user);}catch(e){if(e.getStatus?.()===403||e.status===403)return false;throw e;}},
  bind(queue){plans.setQueue(queue);design.setQueue(queue);},
  transaction:tx=>draftTransaction(tx,plans,design),
  prepare:(turn,evidence)=>prepareDraftEvidence({turn,evidence,plans,design}),
  prompt:turn=>plans.prompt(turn)+design.prompt(turn),
  accept(result,turn){plans.accept(result,turn);design.accept(result,turn);},
  async validate(tx,turn){await plans.validateTurn(tx,turn);await design.validateTurn(tx,turn);},
 };
}
