import {isHubConversation} from '../../scripts/hub-agent-contract.mjs';
import {createResearchStudiesService} from '../research-studies/commands.mjs';
import {readAgentConditions} from '../research-studies/agent-conditions.mjs';
import {readAgentEquipment} from '../research-studies/agent-equipment.mjs';
import {bindHubTransactionScope} from './hub-turn.mjs';

const denied=()=>{throw Object.assign(Error('STUDY_CONTEXT_RESTRICTED'),{status:403,code:'STUDY_CONTEXT_RESTRICTED'});};
const owned=({tenantId,accountId,studyGroupId,researchProjectId})=>({tenantId,accountId,studyGroupId,researchProjectId});
const marker='rh-study-conditions.v1';
const localText='请在本课题会话中核对当前研究条件。';
export function asksForConditions(text){
 return /(?:我们|本组|本课题|课题组|本研究|咱们).{0,24}(?:脑电|EEG|设备|样本|已批.{0,3}量表|采集条件)|(?:现有|已有|可用)(?:的)?(?:脑电|EEG)设备|(?:脑电|EEG).{0,8}(?:设备|采集条件).{0,12}(?:能做|可做|适合|什么研究)/i.test(text);
}

// A new conversation may have no previous literature snapshot. Complete this
// strictly local lookup inside the native enqueue transaction. Store only a
// receipt; conditions are resolved anew for the reader, never into model history.
export async function stageLocalConditions(tx,user,result,input,agentId){
 if(input.kbIds?.length||!asksForConditions(input.text))return false;
 const requestedNetworkEnabled=input.networkIntent?.enabled===true;
 if(result.idempotent){
  if(result.payload?.studyLookup!==marker)return false;
  if(result.payload.requestedNetworkEnabled!==requestedNetworkEnabled)throw Object.assign(Error('KNOWLEDGE_REQUEST_KEY_CONFLICT'),{code:'KNOWLEDGE_REQUEST_KEY_CONFLICT',status:409});
  return true;
 }
 const where={...owned(user),sessionId:result.sessionId};
 const session=await tx.session.findFirst({where:{...owned(user),id:result.sessionId,agentId,channel:'knowledge',deletedAt:null,status:'active'}});
 if(!session||!isHubConversation(session.contextKey))denied();
 const pending={...where,id:result.id,status:'queued',attempts:0};
 const job=await tx.knowledgeChatJob.findFirst({where:pending});
 if(!job||job.text!==input.text.trim()||job.requestKey!==input.requestKey||job.payload?.hubSkillRoute||input.kbIds?.length)denied();
 const at=new Date();
 const answer=await tx.message.create({data:{tenantId:user.tenantId,sessionId:where.sessionId,role:'assistant',content:localText,
  meta:{provenance:{studyLookup:marker},requestKey:input.requestKey}}});
 const changed=await tx.knowledgeChatJob.updateMany({where:{...pending,payload:{equals:job.payload}},data:{
  status:'completed',startedAt:at,completedAt:at,assistantMessageId:answer.id,
  payload:{...job.payload,studyLookup:marker,requestedNetworkEnabled,networkIntent:{schema:'hub-network-intent.v1',enabled:false}},result:{source:marker}}});
 if(changed.count!==1)denied();
 result.status='completed';
 return true;
}
export function createStudyLookup({prisma,config,lock,load,authorize,agentId}){
 let studies;
 return async(user,id)=>{
  if(!id||!user.studyGroupId||!user.researchProjectId)denied();
  studies??=createResearchStudiesService({prisma,scope:config.scope,lockAuthorization:lock,
   createResearchProject:denied});
  return studies.withPreparationTransaction(user,async(tx,principal)=>{
   const actor={...principal,studyGroupId:user.studyGroupId,researchProjectId:user.researchProjectId};
   await bindHubTransactionScope(tx,actor);
   await authorize(actor,tx);
   const session=await tx.session.findFirst({where:{...owned(actor),id,agentId,status:'active',channel:'knowledge',deletedAt:null}});
   if(!isHubConversation(session?.contextKey))denied();
   const conditions=await readAgentConditions(tx,actor,{studies,load});
   if(!conditions)denied();
   const now=new Date();
   const e=await readAgentEquipment(tx,actor,{now});
   const equipment=e.state==='verified'?{
    state:e.state,model:e.model,capture:e.capture,mode:e.mode,simulation:e.simulation,
    validUntil:e.validUntil,version:e.source.version
   }:{state:e.state};
   return {...conditions,equipment,checkedAt:now.toISOString()};
  });
 };
}

export async function projectStudyConditions({user,session,raw,messages,jobs,lookup}){
 if(!isHubConversation(session.contextKey))return messages;
 const receipts=new Set(raw.filter(m=>m.role==='assistant'&&m.content===localText&&m.meta?.provenance?.studyLookup===marker).map(m=>m.id));
 const local=new Set(jobs.filter(j=>j.status==='completed'&&receipts.has(j.assistantMessageId)).map(j=>j.assistantMessageId));
 const needs=m=>m.role==='assistant'&&(local.has(m.id)||m.meta?.sourceStatus==='snapshot'&&m.meta.provenance?.webOutput?.review?.device===true);
 if(!messages.some(needs))return messages;
 let context;
 try{context=await lookup(user,session.id);}
 catch(e){context={error:[403,404].includes(e.status??e.getStatus?.())?'restricted':'unavailable'};}
 return messages.map(m=>{
  if(!needs(m))return m;
  if(local.has(m.id))return {...m,content:'',meta:{sourceStatus:context.error?'restricted':'current',studyContext:context}};
  return {...m,meta:{...m.meta,studyContext:context}};
 });
}
