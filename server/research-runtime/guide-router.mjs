import {createHash} from 'node:crypto';
import {AsyncLocalStorage} from 'node:async_hooks';
import {isHubConversation} from '../../scripts/hub-agent-contract.mjs';
import {conversationIntent,verifiedStageLink} from '../../src/guide-conversation.js';
import {normalize} from '../../src/platform-guide-intent.js';
import {answer,guideCorpus,platformMarker,ruleGuide,readPlatformGuide} from './platform-guide.mjs';
import {guideSignals} from './guide-model.mjs';
import {assertNoLegacyMaterialQuestion} from '../ai-agent/session-materials.mjs';
import {assertNoResearchDataQuestion} from '../ai-agent/research-data-staging.mjs';

const visible=(t,user)=>!t.planned&&(!t.admin||user.role==='tenant_admin');
const dynamicTopics={live:null,liveDetail:null,liveScales:'scales',liveVisits:'visits',liveResults:'results',liveReports:'reports',liveAlerts:'alerts',liveOverdue:'overdue',liveMissing:'missing',liveStats:'stats'};
const checks={alerts:'liveAlerts',overdue:'liveOverdue',missing:'liveMissing',stats:'liveStats'};
const options=new Map(guideCorpus.map(t=>[t.id,t]));
const deny=()=>{throw Object.assign(Error('HUB_CHAT_INPUT_INVALID'),{status:400,code:'HUB_CHAT_INPUT_INVALID'});};
const nextTopics=new Map([
 ['create-project','prepare-study'],['prepare-study','visit-scales'],['visit-scales','activate-protocol'],
 ['enroll-subject','follow-up'],['follow-up','review-visit'],['review-visit','release-data'],
 ['release-data','run-analysis'],['run-analysis','save-report'],['save-report','export-word']
]);

// Retrieve static topic identifiers, never feed previous prompts, answers, or a study to a model.
export async function routeGuidance({user,text,scope,previous,vectors,judge,requestKey,revalidate}){
 const intent=conversationIntent(text);
 if(!intent)return;
 const {answer:rule,strong}=ruleGuide(text,user),q=normalize(text);
 const pick=(id,route='rule')=>({...answer(scope==='study'&&id==='visit-scales'?'liveScales':id,user),route});
 const study=scope==='study';
 if(/平台.*(?:做什么|帮我完成|帮我做|哪些工作)/.test(q)&&/想研究|打算研究|准备研究|想做/.test(q))return pick('researchPath');
 if(intent==='collaborate')return pick('invite-member');
 if(Object.hasOwn(checks,intent))return pick(study?checks[intent]:'choose',study?'stage':'scope');
 if(intent==='visits')return pick(study?'liveVisits':'choose',study?'stage':'scope');
 if(intent==='permission')return pick('permission',previous?'context':'rule');
 if(intent==='results')return pick(study?'liveResults':'run-analysis');
 if(intent==='reports')return pick(study?'liveReports':'save-report');
 if(intent==='stage'){
  if(study)return pick('live','stage');
  const next=nextTopics.get(previous);
  return pick(next??'choose',next?'context':'scope');
 }
 if(intent==='follow'){
  if(previous==='other')return;
  if(Object.hasOwn(dynamicTopics,previous)){
   if(!study)return pick('choose','scope');
   return pick(dynamicTopics[previous]?previous:'liveDetail','context');
  }
  if(!previous||['clarify','unknown'].includes(previous))return pick('clarify','clarify');
  return pick(previous,'context');
 }
 if(intent==='assign'&&/刚才|上面|那个|前面|那张|加进去/.test(q)){
  if(!['live','liveDetail','liveScales','liveVisits','liveMissing','liveOverdue','liveAlerts','visit-scales','prepare-study','activate-protocol','submit-crf','review-crf','create-project'].includes(previous))return pick('clarify','clarify');
  return pick('visit-scales','context');
 }
 if(/配色|换肤|背景色|桌面壁纸/.test(q))return pick('unknown','clarify');
 if(/填好|填完|交上去/.test(q)&&/复核|审表|审阅/.test(q)&&/交给|怎么|如何/.test(q))return pick('review-visit');
 if(/word/.test(q)&&/导出|下载|存成/.test(q))return pick('export-word');
 if(/excel/.test(q)&&/导进|导入/.test(q)&&/档案/.test(q))return pick('import-subjects');
 if(strong)return pick(rule.id);
 const allowed=guideCorpus.filter(t=>visible(t,user));
 const hits=await vectors(text,allowed);
 if(!hits.length)return pick('clarify','offline');
 const [top,second]=hits;
 const agrees=rule?.id===top.id;
 const margin=top.score-(second?.score??0);
 if(top.score>=.67&&margin>=.04||agrees&&top.score>=.62&&margin>=.025)
  return pick(top.id,'semantic');
 if(top.score<.48)return pick('clarify','clarify');
 const ids=hits.map(h=>h.id);
 // Recall a related procedure when the question describes a goal rather than a button.
 if(/组员|同事|合作者|协作者|同伴/.test(q)&&/一起|加入|进组|参加|进来|拉进/.test(q))ids.unshift('invite-member');
 if(/复核|审表|审阅/.test(q)&&/交给|填好|访视/.test(q))ids.unshift('review-visit');
 if(rule&&options.has(rule.id))ids.push(rule.id);
 const candidates=[...new Set(ids)].map(id=>options.get(id)).filter(t=>t&&visible(t,user)).slice(0,5)
  .map(({id,title})=>({id,title}));
 if(judge&&candidates.length>=2&&guideSignals(text).length>=2){
  const chosen=await judge({user,question:text,candidates,requestKey,revalidate});
  if(chosen&&candidates.some(t=>t.id===chosen))return pick(chosen,'model');
  return pick('clarify','uncertain');
 }
 return pick('clarify','clarify');
}

export function createHybridRouter({read,authorize,agentId,vectors,judge}){
 const local=new AsyncLocalStorage();
 // Only reuse a successful selection confirmed by the last completed turn.
 // No text, data, generated answer or authority is cached.
 const recent=new Map();
 void vectors.warm?.(guideCorpus);
 async function inspect(user,id,requestKey){
  return read(user,async db=>{
   await authorize(user,db);
   const {tenantId,accountId,studyGroupId,researchProjectId}=user;
   const owned={tenantId,accountId,studyGroupId,researchProjectId};
   const session=await db.session.findFirst({where:{...owned,id,agentId,channel:'knowledge',status:'active',deletedAt:null},select:{contextKey:true}});
   if(!isHubConversation(session?.contextKey))deny();
   await assertNoLegacyMaterialQuestion(db,user,id);
   await assertNoResearchDataQuestion(db,user,id);
   const [media]=await db.$queryRawUnsafe('SELECT EXISTS(SELECT 1 FROM rh_ai.session_media_uploads WHERE tenant_id=$1 AND study_group_id=$2 AND research_project_id=$3 AND account_id=$4 AND session_id=$5) AS present',tenantId,studyGroupId,researchProjectId,accountId,id);
   if(media?.present)return {skip:true};
   const where={...owned,sessionId:id};
   const replay=await db.knowledgeChatJob.findFirst({where:{...where,requestKey},select:{id:true}});
   if(replay)return {replay:true};
   const last=await db.knowledgeChatJob.findFirst({where,orderBy:[{createdAt:'desc'},{id:'desc'}],select:{assistantMessageId:true,status:true,requestKey:true}});
   if(last?.status!=='completed'||!last.assistantMessageId)return {};
   const msg=await db.message.findFirst({where:{id:last.assistantMessageId,sessionId:id,tenantId,role:'assistant'},select:{role:true,content:true,meta:true}});
   return {previous:msg?.meta?.requestKey===last.requestKey?readPlatformGuide(msg,user)?.id??'other':undefined};
  });
 }
 return {
  current:()=>local.getStore(),
  async enqueue(user,id,input,scope,limited,send){
   if(!scope||!conversationIntent(input.text))return send();
   const state=await inspect(user,id,input.requestKey);
   if(state.skip){if(limited)deny();return send();}
   if(state.replay)return send();
   const revalidate=async()=>{
    const current=await inspect(user,id,input.requestKey);
    if(current.skip||current.replay||current.previous!==state.previous)deny();
   };
   const canJudge=!limited&&judge&&!input.networkIntent?.enabled&&!Object.hasOwn(input,'maxCostMicroCny');
   let reused=false;
   const guide=await routeGuidance({user,text:input.text,scope,requestKey:input.requestKey,previous:state.previous,vectors,
    judge:canJudge?async options=>{
     const key=createHash('sha256').update(JSON.stringify([user.tenantId,user.accountId,user.authVersion,user.role,
      user.studyGroupId,user.researchProjectId,id,scope,input.text,options.candidates])).digest('hex');
     const hit=recent.get(key);
     if(hit&&hit.until>Date.now()&&hit.topic===state.previous){
      await revalidate();
      reused=true;
      return hit.topic;
     }
     const chosen=await judge({...options,sessionId:id});
     if(chosen&&options.candidates.some(c=>c.id===chosen)){
      if(recent.size>=128)recent.delete(recent.keys().next().value);
      recent.set(key,{topic:chosen,until:Date.now()+180000});
     }
     return chosen;
    }:null,revalidate});
   if(reused&&guide?.route==='model')guide.route='context';
   if(!guide&&limited)return local.run({guide:answer('clarify',user)},send);
   const result=await local.run({guide},send);
   // Start only after an eligible user has received an actual operations guide.
   // No prefetch on login, account status, history, uploads or general research.
   if(canJudge&&result?.status==='completed'&&['stage','rule','semantic'].includes(guide?.route)){
    try{judge.warm?.(user,id);}catch{/* Cold execution remains available. */}
   }
   return result;
  }
 };
}

export async function projectCurrentStage({user,sessionId,raw,jobs,messages,stage}){
 const receipts=new Map(raw.filter(m=>m.meta?.provenance?.studyLookup===platformMarker&&
  Object.hasOwn(dynamicTopics,m.meta.provenance.platformTopic)&&readPlatformGuide(m,user)).map(m=>[m.id,m.meta.provenance.platformTopic]));
 if(!receipts.size)return messages;
 const ids=new Set(jobs.filter(j=>j.status==='completed'&&receipts.has(j.assistantMessageId)).map(j=>j.assistantMessageId));
 let value;
 const latest=raw.at(-1)?.id;
 const verifyRelease=ids.has(latest)&&receipts.get(latest)==='liveStats';
 if(ids.size)try{value=await stage(user,sessionId,undefined,{verifyRelease});}catch{/* show an explicit read-only recovery message */}
 return messages.map(m=>{
  if(!receipts.has(m.id))return m;
  const topic=receipts.get(m.id);
  const guide=dynamicTopics[topic]?value?.[dynamicTopics[topic]]:value;
  const ok=ids.has(m.id)&&guide&&verifiedStageLink(guide.href,value.studyId);
  const detail=ok&&topic==='liveDetail'?['点击下方「'+guide.action+'」，进入本课题的「'+guide.path.split(' → ').at(-1)+'」。']:[];
  const content=ok?['**'+value.title+'**','当前进度 · '+guide.stage,...(value.phaseSummary?[value.phaseSummary]:[]),'**下一步 · '+guide.action+'**',...detail,...(detail.length?[]:[guide.path]),...guide.steps,'来源 · 当前研究概览（已重新核对）'].join('\n\n'):answer('unavailable').text;
  const platformGuide=ok?{stage:{href:guide.href,studyId:value.studyId,label:guide.action},help:options.get(guide.topicId)?.help}:{};
  return {...m,content,meta:{sourceStatus:'current',platformGuide}};
 });
}
