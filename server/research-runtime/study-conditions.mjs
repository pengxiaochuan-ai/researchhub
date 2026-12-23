import {proximityLevel} from '../ai-agent/syndrome-evidence.mjs';
import {isHubConversation} from '../../scripts/hub-agent-contract.mjs';
import {createResearchStudiesService} from '../research-studies/commands.mjs';
import {readAgentConditions,resolveAgentStudy} from '../research-studies/agent-conditions.mjs';
import {readAgentEquipment} from '../research-studies/agent-equipment.mjs';
import {bindHubTransactionScope} from './hub-turn.mjs';

const denied=()=>{throw Object.assign(Error('STUDY_CONTEXT_RESTRICTED'),{status:403,code:'STUDY_CONTEXT_RESTRICTED'});};
const owned=({tenantId,accountId,studyGroupId,researchProjectId})=>({tenantId,accountId,studyGroupId,researchProjectId});
const marker='rh-study-conditions.v1';
const localText='请在本课题会话中核对当前研究条件。';
const paired='rh-study-paired.v1';
const pairedText='请核对本课题已批准的配对描述统计计划。';
export function requestsPaired(text){
 return /已(?:批准|放行|审核通过)|本(?:课题|研究|项目)/.test(text)&&/配对/.test(text)&&/基线/.test(text)&&/复查|随访/.test(text)
  &&/计算|比较|统计|分析|变化/.test(text)&&!/文献|论文|公开检索|显著性|假设检验|置信区间|回归|配对\s*[tTＴｔ]|P\s*值|推断统计/i.test(text);
}
const studyScope=/(?:我们|咱们|本组|课题组|(?:当前|这个|该|本)(?:课题|研究|项目))/;
function prioritizesDirections(text){
 return studyScope.test(text)&&/方向|选题|优先做|先做哪/.test(text)
  &&/条件|资源|设备|样本|量表|可行|可做|获批|已批|现有|已有/.test(text)
  &&/排序|先做|优先|先后|排[个一下序]|最适合|可行|推荐/.test(text);
}
export function asksForConditions(text){
 return prioritizesDirections(text)
  ||studyScope.test(text)&&/设备|可用样本|有效入组|采集条件|(?:获批|已批|已获批|已批准|已审核|已启用|已绑定|可用).{0,6}(?:量表|表单)|(?:量表|表单).{0,6}(?:获批|已批|已启用|可用)/.test(text)
  ||/(?:我们|本组|本课题|课题组|本研究|咱们).{0,24}(?:脑电|EEG|样本)|(?:现有|已有|可用)(?:的)?(?:脑电|EEG)设备|(?:脑电|EEG).{0,8}(?:设备|采集条件).{0,12}(?:能做|可做|适合|什么研究)/i.test(text);
}
// A resource inventory must stay local even if a public review precedes it.
// Retain the original literature-assisted EEG research question where applicable.
export function prefersLocalConditions(text){
 return prioritizesDirections(text)||/量表|表单|样本|清单|登记|获批|核验/.test(text)
  ||!/脑电|EEG|设备/i.test(text)||!/能做|可做|适合|什么研究|研究方向|选题/.test(text);
}

// A new conversation may have no previous literature snapshot. Complete this
// strictly local lookup inside the native enqueue transaction. Store only a
// receipt; conditions are resolved anew for the reader, never into model history.
export async function stageLocalConditions(tx,user,result,input,agentId){
 const isPaired=requestsPaired(input.text);
 if(input.kbIds?.length||(!isPaired&&!asksForConditions(input.text)))return false;
 const kind=isPaired?paired:marker;
 const requestedNetworkEnabled=input.networkIntent?.enabled===true;
 if(result.idempotent){
  if(result.payload?.studyLookup!==kind)return false;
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
 const intent=isPaired?{}:prioritizesDirections(input.text)?{rank:true}:prefersLocalConditions(input.text)&&/设备|量表|表单/.test(input.text)?{inventory:true}:{};
 const answer=await tx.message.create({data:{tenantId:user.tenantId,sessionId:where.sessionId,role:'assistant',content:isPaired?pairedText:localText,
  meta:{provenance:{studyLookup:kind,...intent},requestKey:input.requestKey}}});
 const changed=await tx.knowledgeChatJob.updateMany({where:{...pending,payload:{equals:job.payload}},data:{
  status:'completed',startedAt:at,completedAt:at,assistantMessageId:answer.id,
  payload:{...job.payload,studyLookup:kind,requestedNetworkEnabled,networkIntent:{schema:'hub-network-intent.v1',enabled:false}},result:{source:kind}}});
 if(changed.count!==1)denied();
 result.status='completed';
 return true;
}
export function createStudyLookup({prisma,config,lock,load,authorize,agentId}){
 let studies;
 return async(user,id,pairedMessageId=null)=>{
  if(!id||!user.studyGroupId||!user.researchProjectId)denied();
  studies??=createResearchStudiesService({prisma,scope:config.scope,lockAuthorization:lock,
   createResearchProject:denied});
  return studies.withPreparationTransaction(user,async(tx,principal)=>{
   const actor={...principal,studyGroupId:user.studyGroupId,researchProjectId:user.researchProjectId};
   await bindHubTransactionScope(tx,actor);
   await authorize(actor,tx);
   const session=await tx.session.findFirst({where:{...owned(actor),id,agentId,status:'active',channel:'knowledge',deletedAt:null}});
   if(!isHubConversation(session?.contextKey))denied();
   if(pairedMessageId){
    const where={...owned(actor),sessionId:id};
    const answer=await tx.message.findFirst({where:{id:pairedMessageId,role:'assistant',sessionId:id,tenantId:actor.tenantId}});
    if(answer?.content!==pairedText||answer.meta?.provenance?.studyLookup!==paired)denied();
    const job=await tx.knowledgeChatJob.findFirst({where:{...where,assistantMessageId:pairedMessageId,status:'completed'}});
    if(job?.payload?.studyLookup!==paired||job.requestKey!==answer.meta.requestKey||!requestsPaired(job.text))denied();
    const access=await resolveAgentStudy(tx,actor,studies);
    if(!access)denied();
    return {user:access.principal,studyId:access.ctx.studyId};
   }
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
 const pairedReceipts=new Set(raw.filter(m=>m.role==='assistant'&&m.content===pairedText&&m.meta?.provenance?.studyLookup===paired).map(m=>m.id));
 const pairedIds=new Set(jobs.filter(j=>j.status==='completed'&&pairedReceipts.has(j.assistantMessageId)).map(j=>j.assistantMessageId));
 if(pairedIds.size)messages=messages.map(m=>m.role==='assistant'&&pairedIds.has(m.id)?{...m,content:'',meta:{sourceStatus:'current',pairedLookup:true}}:m);
 const receipts=new Set(raw.filter(m=>m.role==='assistant'&&m.content===localText&&m.meta?.provenance?.studyLookup===marker).map(m=>m.id));
 const local=new Set(jobs.filter(j=>j.status==='completed'&&receipts.has(j.assistantMessageId)).map(j=>j.assistantMessageId));
 const intents=new Map(raw.filter(m=>local.has(m.id)).map(m=>[m.id,m.meta.provenance]));
 const needs=m=>m.role==='assistant'&&(local.has(m.id)||m.meta?.sourceStatus==='snapshot'&&m.meta.provenance?.webOutput?.review?.device===true);
 if(!messages.some(needs))return messages;
 let context;
 try{context=await lookup(user,session.id);}
 catch(e){context={error:[403,404].includes(e.status??e.getStatus?.())?'restricted':'unavailable'};}
 // Use only the visible, revalidated review immediately preceding a local
 // query. Never copy free text, persist a snapshot or cross a revoked message.
 let preceding,proximity;
 return messages.map(m=>{
  if(m.role==='assistant'&&!local.has(m.id)){
   const review=m.meta?.sourceStatus==='snapshot'&&m.meta.provenance?.webOutput?.review;
   preceding=review?.similar?.focus??review?.direction?.focus;
   proximity=review?.similar?proximityLevel(review.similar):null;
  }
  if(!needs(m))return m;
  if(local.has(m.id)){
   const intent=intents.get(m.id);
   let studyContext=context;
   if(!context.error&&intent?.rank===true){
    const priority=['external','change','repeat','incremental'].includes(preceding)?preceding:'resources';
    studyContext={...context,priority,proximity};
   }else if(!context.error&&intent?.inventory===true)studyContext={...context,inventory:true};
   return {...m,content:'',meta:{sourceStatus:context.error?'restricted':'current',studyContext}};
  }
  return {...m,meta:{...m.meta,studyContext:context}};
 });
}
