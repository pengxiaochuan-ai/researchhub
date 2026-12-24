import {candidateBasis,comparisonRequested,methodSearchRequested,nearestPlan,proximityRequest} from './syndrome-evidence.mjs';
import {isNarrativeReview} from './interpretation-plan.mjs';
import {syndromeFocus} from './syndrome-topic.mjs';
import {longitudinalDesignRequest} from './research-design.mjs';
import {researchQuestion,openResearchTopic,blocksResearchNetwork,reviewTimeChange,expandedReviewPeriod} from './research-question.mjs';
import {effectiveNetworkIntent,isLocalOnlyRequest} from './network-intent.mjs';

export const REVIEW='hub-evidence-review.v1';
const sensitive=/住院号|病历号|病案号|患者编号|受试者编号|身份证|私有|附件|私人资料|内部资料|我的数据|我的报告|姓名|手机号|@|\/Users\/|\b\d{11,18}\b|被试数据|课题编号|研究编号|上传的|我的病历/i;
const follow=/其中|这(?:些|几篇|批)|上(?:述|轮)|只(?:看|保留)|同一批|原清单|全部文献|第.{1,3}篇|^继续|穴位|疗程|频率|电针.{0,12}(?:普通针|手针)|(?:脑电|EEG).{0,10}(?:设备|研究)|(?:我们|现有).{0,10}设备|形成.{0,8}(?:选题|课题)/i;
const progressFollow=/^(?:请|再|进一步|展开|分析|梳理|说明|总结|有哪些|是什么|和|及|与|[ 、，。？！?,]|研究现状|证据不足|研究空白|创新(?:研究)?方向|创新点|证据缺口)+$/u;
const fresh=/再查|(?:扩大|扩展|放宽)\s*(?:到|至)|最新|重新(?:查|搜|检索)|(?:近|过去)\s*[一二三四五六七八九十两\d]+\s*个?(?:年|月)/;
export function reviewFollowup(text,includeMatrix=true){
 return (isNarrativeReview(text)||follow.test(text)||includeMatrix&&comparisonRequested(text)||progressFollow.test(text)&&/研究现状|证据不足|研究空白|创新方向|创新研究方向|创新点|证据缺口/.test(text))&&!fresh.test(text)&&!isLocalOnlyRequest(text)&&!sensitive.test(text);
}

// Reuse the checked plan, never a new topic-only search reconstructed from it.
function requestedReview(text,parent,asOf=new Date().toISOString().slice(0,10)){
 const expansion=expandedReviewPeriod(text,parent,asOf);
 const dated=!!expansion||fresh.test(text);
 const invalid={plan:{clarification:'请明确检索主题和时间范围，保留需要的人群及研究限制。'}};
 if(expansion&&!expansion.date)return invalid;
 const previous=dated&&/扩大|扩展|放宽|继续|再查|重新/.test(text)?parent:null;
 const plan=expansion?null:researchQuestion(text,{asOf,previous});
 if(plan&&(!plan.date||plan.topic!==previous?.topic))return {plan};
 if(!expansion&&(!dated||!/方向|扩大|扩展|放宽|其中|上轮|继续|这些|再查|重新/.test(text)))return {plan};
 const date=expansion?.date??plan?.date??reviewTimeChange(text,asOf);
 if(!date||!parent?.terms)return invalid;
 const old=parent.date;
 const expand=!!old&&date.start<=old.start&&date.end>=old.end&&(date.start<old.start||date.end>old.end);
 return {plan:plan??{...parent,date,asOf},inherited:true,expand};
}

export function reviewRoute({text,previous,asOf,networkIntent,skillKey}) {
 const net=effectiveNetworkIntent(networkIntent,text).enabled;
 const parent=previous?.taskPlan?.schema===REVIEW?previous.taskPlan:null;
 const clarify=question=>({status:'clarify',question});
 const measures=!!previous?.jobId&&parent?.plan?.evidenceFocus===syndromeFocus;
 const methodSearch=measures&&methodSearchRequested(text);
 const nearest=measures&&(methodSearch||proximityRequest(text))&&!blocksResearchNetwork(text)&&!sensitive.test(text);
 if(nearest&&!net)return clarify('如需对上轮方向另查相近文献，请开启智能搜索再发送。原回答与来源已保留。');
 const matrix=measures&&comparisonRequested(text)&&!fresh.test(text)&&!blocksResearchNetwork(text)&&!sensitive.test(text)&&
  !/检索|查找|搜|扩大|其他疾病|改为|新主题/.test(text);
 const frozen=!nearest&&(matrix||!!parent&&reviewFollowup(text,false));
 if(!net&&!frozen)return null;
 if(!frozen&&(sensitive.test(text)||blocksResearchNetwork(text)))return clarify('请将私人资料留在原会话。另用可公开的疾病和干预主题检索。');
 const {plan,inherited,expand=false}=frozen||nearest?{plan:parent.plan}:requestedReview(text,previous?.jobId&&parent?.plan,asOf);
 if(!plan)return null;
 if(plan.indexes?.length===1&&plan.indexes[0]==='trials')return null;
 if(plan.clarification)return clarify(plan.clarification);
 const requiredTools=frozen?['hub_web_snapshot']:['websearch','hub_public_webfetch'];
 if(plan.indexes.includes('pubmed'))requiredTools.push('pubmed_search_articles','pubmed_fetch_articles');
 return {status:'selected',mode:'hub-smart-search',skillKey,scope:frozen?'fixed-web-snapshot':'public-web',
  requiredTools,anchorQuestion:frozen||nearest?previous.anchorQuestion:text.trim(),
  ...(frozen||nearest||inherited?{previousJobId:previous.jobId}:{}),
  taskPlan:{schema:REVIEW,asOf,plan,expand,frozen,...nearest&&{nearest:true,...methodSearch&&{methodSearch:true}}}};
}


// Offer only a new, explicit public command. A completed/failed local job
// is immutable. Context for an expansion must come from a verified answer.
export function reviewOffers(messages,jobs){
 const eligible=new Set(jobs.filter(j=>j.status==='completed'||j.status==='failed'&&['HUB_AGENT_NO_EVIDENCE','HUB_TOPIC_EMPTY'].includes(j.errorMessage)).map(j=>j.userMessageId));
 const failedLocal=new Set(jobs.filter(j=>j.status==='failed'&&j.errorMessage==='HUB_TOPIC_EMPTY').map(j=>j.userMessageId));
 const retryable=new Set(jobs.filter(j=>j.status==='failed'&&j.errorMessage==='RESEARCH_INDEX_UNAVAILABLE').map(j=>j.userMessageId));
 const offers=new Map(),designs=new Map();
 let parent,pending,basis,checkedParent;
 for(const m of messages){
  if(m.role==='assistant'){
   const review=m.meta?.sourceStatus==='snapshot'?m.meta.provenance?.webOutput?.review:null;
   // A snapshot may follow a fixed-set question. Keep the original filters
   // only while the same topic is still verified in this conversation.
   const checked=review&&m.meta.reviewRange?.current;
   const verified=checked&&checked.topic===review.topic;
   const prior=review?.frozen?parent:pending?.plan;
   const source=prior??((verified||!pending&&!review?.frozen)&&review?.topic&&researchQuestion(review.topic));
   parent=source?.terms&&source.topic===review?.topic?{...source,...verified&&checked,date:review.date??source.date}:null;
   checkedParent=!!parent&&!!verified;
   basis=parent?.evidenceFocus===syndromeFocus&&review?.direction&&Array.isArray(review.rows)?candidateBasis(review):null;
   pending=null;
   for(const [id,offer] of offers)if(offer.inherited)offers.delete(id);
   continue;
  }
  if(m.role!=='user')continue;
  if(longitudinalDesignRequest(m.content)){
   // Only legacy empty answers may be retried. A newer turn replaces the offer.
   offers.delete(designs.get(m.content));
   if(failedLocal.has(m.id)){
    designs.set(m.content,m.id);
    offers.set(m.id,{design:true,command:m.content});
   }
   continue;
  }
  // A failed local turn may offer the *same* reviewed terms that a new,
  // explicit search command will compile. Never treat this as consent.
  if(basis&&proximityRequest(m.content)&&!blocksResearchNetwork(m.content)&&!sensitive.test(m.content)){
   for(const [id,offer] of offers)if(offer.command===m.content)offers.delete(id);
   const plan=nearestPlan(parent,basis);
   if(plan&&failedLocal.has(m.id)&&!m.meta?.hubCommand?.networkIntent?.enabled)
    offers.set(m.id,{...plan,command:m.content,inherited:true});
   pending={plan:parent};
   continue;
  }
  const {plan,inherited,expand}=requestedReview(m.content,parent);
  pending={plan};
  // A failed read leaves no snapshot, so projection can omit the intent.
  // The server job identifies the failed turn, never authorizes another one.
  if(retryable.has(m.id)||m.meta?.hubCommand?.networkIntent?.enabled){
   for(const [id,offer] of offers)if(offer.command===m.content)offers.delete(id);
   // A date-only retry needs the verified parent conditions. It is withdrawn
   // as soon as another answer arrives and never authorizes network I/O.
   if(retryable.has(m.id)&&plan?.terms&&(!inherited||checkedParent)&&!blocksResearchNetwork(m.content)&&!sensitive.test(m.content))
    offers.set(m.id,{...plan,command:m.content,retry:true,...inherited&&{inherited:true},...expand&&{expanded:m.content}});
   continue;
  }
  if(!eligible.has(m.id)||blocksResearchNetwork(m.content))continue;
  if(!plan&&openResearchTopic(m.content)&&!sensitive.test(m.content))
   offers.set(m.id,{command:m.content,topic:m.content,webTopic:true,terms:[],indexes:['web'],date:null});
  if(plan?.terms)offers.set(m.id,{...plan,command:m.content,...inherited&&{inherited:true},...expand&&{expanded:m.content}});
 }
 return offers;
}
