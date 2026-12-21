import {researchQuestion,blocksResearchNetwork} from './research-question.mjs';
import {effectiveNetworkIntent,isLocalOnlyRequest} from './network-intent.mjs';

export const REVIEW='hub-evidence-review.v1';
const sensitive=/住院号|病历号|病案号|患者编号|受试者编号|身份证|私有|附件|私人资料|内部资料|我的数据|我的报告|姓名|手机号|@|\/Users\/|\b\d{11,18}\b|被试数据|课题编号|研究编号|上传的|我的病历/i;
const follow=/其中|这(?:些|几篇|批)|上(?:述|轮)|只(?:看|保留)|同一批|原清单|全部文献|第.{1,3}篇|^继续|穴位|疗程|频率|电针.{0,12}(?:普通针|手针)|(?:脑电|EEG).{0,10}(?:设备|研究)|(?:我们|现有).{0,10}设备|形成.{0,8}(?:选题|课题)/i;
const fresh=/再查|扩大到|最新|重新(?:查|搜|检索)|近[一二三四五六七八九十两\d]+个?(?:年|月)/;
export function reviewFollowup(text){
 return follow.test(text)&&!fresh.test(text)&&!isLocalOnlyRequest(text)&&!sensitive.test(text);
}

export function reviewRoute({text,previous,asOf,networkIntent,skillKey}) {
 const net=effectiveNetworkIntent(networkIntent,text).enabled;
 const parent=previous?.taskPlan?.schema===REVIEW?previous.taskPlan:null;
 const frozen=!!parent&&reviewFollowup(text);
 if(!net&&!frozen)return null;
 const clarify=question=>({status:'clarify',question});
 if(!frozen&&(sensitive.test(text)||blocksResearchNetwork(text)))return clarify('请将私人资料留在原会话。另用可公开的疾病和干预主题检索。');
 let plan=frozen?parent.plan:researchQuestion(text,{asOf});
 let expand=false;
 if(!frozen&&parent&&fresh.test(text)&&/方向|扩大到|其中|上轮|继续|这些|再查/.test(text)&&!plan){
  const inherited=researchQuestion(parent.plan.topic+'，检索'+text,{asOf});
  if(inherited&&!inherited.clarification){
   plan={...parent.plan,date:inherited.date,asOf:inherited.asOf??asOf};
   expand=true;
  }
 }
 if(!plan)return null;
 if(plan.indexes?.length===1&&plan.indexes[0]==='trials')return null;
 if(plan.clarification)return clarify(plan.clarification);
 const requiredTools=frozen?['hub_web_snapshot']:['websearch','hub_public_webfetch'];
 if(plan.indexes.includes('pubmed'))requiredTools.push('pubmed_search_articles','pubmed_fetch_articles');
 return {status:'selected',mode:'hub-smart-search',skillKey,scope:frozen?'fixed-web-snapshot':'public-web',
  requiredTools,anchorQuestion:frozen?previous.anchorQuestion:text.trim(),
  ...(frozen||expand?{previousJobId:previous.jobId}:{}),
  taskPlan:{schema:REVIEW,asOf,plan,expand,frozen}};
}


// Offer only a new, explicit public command. A completed/failed local job
// is immutable. Context for an expansion must come from a verified answer.
export function reviewOffers(messages,jobs){
 const eligible=new Set(jobs.filter(j=>j.status==='completed'||j.status==='failed'&&['HUB_AGENT_NO_EVIDENCE','HUB_TOPIC_EMPTY'].includes(j.errorMessage)).map(j=>j.userMessageId));
 const offers=new Map();
 let topic;
 for(const m of messages){
  if(m.role==='assistant'){
   topic=m.meta?.sourceStatus==='snapshot'?m.meta.provenance?.webOutput?.review?.topic:null;
   continue;
  }
  if(m.role!=='user')continue;
  if(m.meta?.hubCommand?.networkIntent?.enabled){
   for(const [id,plan] of offers)if(plan.command===m.content)offers.delete(id);
   continue;
  }
  if(!eligible.has(m.id)||blocksResearchNetwork(m.content))continue;
  let plan=researchQuestion(m.content);
  if(!plan&&topic&&fresh.test(m.content)&&/方向|扩大到|其中|上轮|继续|这些|再查/.test(m.content)){
   const expanded=topic+'，检索'+m.content;
   const candidate=researchQuestion(expanded);
   if(candidate?.topic===topic)plan={...candidate,expanded};
  }
  if(plan?.terms)offers.set(m.id,{...plan,command:plan.expanded||m.content});
 }
 return offers;
}
