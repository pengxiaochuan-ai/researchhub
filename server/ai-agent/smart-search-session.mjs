import {reviewPapers} from './review-papers.mjs';
import {eligibleSyndromeBasis} from './syndrome-measures.mjs';
import {syndromeFocus} from './syndrome-topic.mjs';
import {excerptOf} from '../research-studies/plan-literature.mjs';
import {isHubConversation} from '../../scripts/hub-agent-contract.mjs';
import {candidateBasis,comparisonRequested,comparisonIdentifiers} from './syndrome-evidence.mjs';
import {reviewRange} from './review-range.mjs';
import {REVIEW} from './research-review-route.mjs';
import {runResearchReview,assertReviewOutput,supportedComparison} from './research-review.mjs';
import {routeDigest} from './skill-routing.mjs';
import {SMART_POLICY_HASH,LEGACY_SMART_POLICY_HASH,webCandidateAnswer} from './smart-search-contract.mjs';
import {assertGroundingReceipt} from './smart-search-grounding.mjs';
import {runSmartSearch} from './smart-search-runtime.mjs';
const fail=()=>{throw Error('HUB_WEB_CONTEXT_CHANGED');},signed=body=>({...body,hash:routeDigest(body)});
function checked(value,schema){if(!value||value.schema!==schema)fail();const {hash,...body}=value;if(hash!==routeDigest(body)||![SMART_POLICY_HASH,LEGACY_SMART_POLICY_HASH].includes(value.policyHash))fail();return value;}
export function assertWebEvidence(value){
 checked(value,'hub-web-evidence.v1');
 if(!Array.isArray(value.sources)||!value.sources.length||new Set(value.sources.map(s=>s.id)).size!==value.sources.length||value.sources.some(s=>!/^W\d+$/.test(s.id)||!s.url?.startsWith('https://')||typeof s.text!=='string'))fail();return value;
}
// Call only after validating the signed review and full sources. Keep a single
// verbatim passage so the reviewer sees the study population with the method.
function syndromePapers(review,evidence){
 if(review?.evidenceFocus!==syndromeFocus||evidence.policyHash!==SMART_POLICY_HASH)return [];
 return evidence.sources.flatMap(source=>{
  const row=review.rows.find(r=>r.id===source.id);
  if(!row||source.coverage!=='abstract'||source.comparisonOnly||row.methodComparison||row.preprint||
     !row.quote||!row.summary||!eligibleSyndromeBasis(row,source))return [];
  const {quote:population,offset:a}=row.fields.find(field=>field.field==='证候分组');
  const b=source.text.indexOf(row.quote);
  if(a<0||b<0)return [];
  const quote=source.text.slice(Math.min(a,b),Math.max(a+population.length,b+row.quote.length));
  const {id,title,url,doi,pmid}=source;
  const paper={id,title,url,doi,pmid,quote,requireExactExcerpt:true};
  return excerptOf('eligibility',paper)?[paper]:[];
 });
}
export function createSmartSearchSession({root,tenantId,transaction,routing,executionCurrent=async()=>{},run=runSmartSearch,runReview=runResearchReview}){
 const owned=(user,sid)=>({tenantId,accountId:user.accountId,studyGroupId:user.studyGroupId,researchProjectId:user.researchProjectId,sessionId:sid});
 async function jobInTx(tx,turn){
  if(turn.user.tenantId!==tenantId||turn.skillRoute.decision.mode!=='hub-smart-search')fail();
  await routing.validateInTx(tx,turn.user,turn.sessionId,turn.jobId,turn.skillRoute);await executionCurrent(turn,tx);
  const job=await tx.knowledgeChatJob.findFirst({where:{...owned(turn.user,turn.sessionId),id:turn.jobId,status:'processing'}});if(!job)fail();return job;
 }
 async function parentInTx(tx,turn,id){
  const parent=await tx.knowledgeChatJob.findFirst({where:{...owned(turn.user,turn.sessionId),id,status:'completed'}});
  if(!parent?.payload?.hubWebEvidence)fail();await routing.validateInTx(tx,turn.user,turn.sessionId,id,parent.payload.hubSkillRoute,true);
  return assertWebEvidence(parent.payload.hubWebEvidence);
 }
 // For comparison and re-search, bind the chosen direction to a completed,
 // actor-owned message and re-derive all methods from its verified source set.
 async function previousBasis(tx,turn,parent){
  const where={...owned(turn.user,turn.sessionId),id:turn.skillRoute.decision.previousJobId,status:'completed'};
  const job=await tx.knowledgeChatJob.findFirst({where});
  if(!job?.assistantMessageId||!parent?.runtime?.reviewHash)fail();
  const message=await tx.message.findFirst({where:{id:job.assistantMessageId,sessionId:turn.sessionId,tenantId,role:'assistant'}});
  const p=message?.meta?.provenance;
  if(p?.webEvidence?.hash!==parent.hash||p.webOutput?.textHash!==routeDigest(message.content))fail();
  const review=assertReviewOutput(p.webOutput,parent);
  if(review.topic!==turn.skillRoute.decision.taskPlan.plan.topic)fail();
  const basis=candidateBasis(review);
  if(!basis)throw Object.assign(Error('RESEARCH_FILTER_EMPTY'),{code:'RESEARCH_FILTER_EMPTY'});
  return basis;
 }
 async function validateInTx(tx,turn){
  const job=await jobInTx(tx,turn),context=checked(job.payload.hubWebContext,'hub-web-context.v1');
  if(context.policyHash!==SMART_POLICY_HASH||context.hash!==turn.web.hash||context.routeHash!==turn.skillRoute.snapshotHash||context.queryHash!==routeDigest(turn.query))fail();
  if(context.parentJobId){const parent=await parentInTx(tx,turn,context.parentJobId);if(context.previous?.seen&&routeDigest(context.previous.seen)!==routeDigest(parent.runtime.proximity?.identifiers??null))fail();if(parent.hash!==context.parentHash||routeDigest(parent.sources)!==routeDigest(context.sources)||routeDigest(parent.runtime.reviewHash?parent.runtime.selectedIds:null)!==routeDigest(context.previous?.selectedIds??null)||routeDigest(parent.runtime.searchScope??null)!==routeDigest(context.previous?.searchScope??null))fail();}
  if(turn.webEvidence&&assertWebEvidence(job.payload.hubWebEvidence).hash!==turn.webEvidence.hash)fail();return job;
 }
 // Candidate papers are independent of model delivery. The receipt stays
 // on this job only and is never accepted as a finished evidence snapshot.
 async function projectPapers(user,session,jobs){
  const pending=jobs.filter(j=>j.status==='failed'||j.status==='processing'&&j.progress?.stage==='reviewing');
  if(!pending.length||user.tenantId!==tenantId||!isHubConversation(session.contextKey))return jobs;
  const visible=new Map();
  await transaction(async tx=>{
   const rows=await tx.knowledgeChatJob.findMany({where:{...owned(user,session.id),id:{in:pending.map(j=>j.id)},
    status:{in:['processing','failed']},payload:{path:['hubReviewPapers','schema'],equals:'hub-papers.v1'}}});
   for(const job of rows){
    const target=pending.find(j=>j.id===job.id&&j.status===job.status&&j.userMessageId===job.userMessageId);
    const {hubReviewPapers:stored,hubReviewStage:stage,hubWebContext,hubSkillRoute:route}=job.payload??{};
    if(!target||!stored||route?.decision?.mode!=='hub-smart-search')continue;
    try{
     const ctx=checked(hubWebContext,'hub-web-context.v1'),batch=checked(stored,'hub-papers.v1');
     if(!ctx.networkEnabled||ctx.policyHash!==SMART_POLICY_HASH||batch.policyHash!==SMART_POLICY_HASH||
        ctx.routeHash!==route.snapshotHash||ctx.queryHash!==routeDigest(job.text)||
        batch.contextHash!==ctx.hash||batch.jobId!==job.id||batch.userMessageId!==job.userMessageId||
        stage?.contextHash!==ctx.hash||stage.batchHash!==batch.hash||stage.records!==batch.items.length||
        !['complete','partial'].includes(stage.status)||!await routing.checkReviewRead(tx,user,session.id,job))continue;
     if(ctx.parentJobId&&ctx.parentHash!==(await parentInTx(tx,{user,sessionId:session.id},ctx.parentJobId)).hash)continue;
     visible.set(job.id,{items:batch.items,partial:stage.status==='partial'});
    }catch{ /* An invalid or revoked snapshot cannot expose the cached abstract. */ }
   }
  },user);
  return jobs.map(job=>visible.has(job.id)?{...job,literature:visible.get(job.id)}:job);
 }
 const validate=turn=>transaction(tx=>validateInTx(tx,turn),turn.user);
 // The previous batch can be outside the visible message page. Revalidate
 // its owner, route, answer and evidence, independently of the new answer.
 async function projectedRange(tx,user,session,decision,e,review){
  const task=decision?.taskPlan;
  if(task?.schema!==REVIEW||!e.runtime.reviewHash||e.policyHash!==SMART_POLICY_HASH||!task.plan||task.nearest)return;
  const current={plan:task.plan,sources:e.sources,review};
  if(!decision.previousJobId||task.frozen)return reviewRange(current);
  try{
   const job=await tx.knowledgeChatJob.findFirst({where:{...owned(user,session.id),id:decision.previousJobId,status:'completed'},select:{assistantMessageId:true}});
   if(!job?.assistantMessageId)fail();
   const message=await tx.message.findFirst({where:{id:job.assistantMessageId,sessionId:session.id,tenantId,role:'assistant'}});
   const previous=await verifyMessage(tx,user,session,message,'plan');
   return reviewRange(current,previous);
  }catch{
   // Never fall back to unaudited historic text when the old batch is gone.
   return {...reviewRange(current),unavailable:true};
  }
 }
 async function verifyMessage(tx,user,session,message,projection){
    const p=message.meta?.provenance;
    const job=await tx.knowledgeChatJob.findFirst({where:{...owned(user,session.id),assistantMessageId:message.id,status:'completed'}});if(!job)fail();
    await routing.validateInTx(tx,user,session.id,job.id,job.payload.hubSkillRoute,true);
    const e=assertWebEvidence(job.payload.hubWebEvidence),context=checked(job.payload.hubWebContext,'hub-web-context.v1');
    if(e.hash!==assertWebEvidence(p.webEvidence).hash||e.contextHash!==context.hash||e.runtime.runtime!=='hub-opencode'||e.policyHash!==context.policyHash||p.webOutput?.policyHash!==e.policyHash||p.webOutput.sourcesHash!==routeDigest(e.sources)||p.webOutput.textHash!==routeDigest(message.content))fail();
    if(context.policyHash===SMART_POLICY_HASH){
     if(e.runtime.reviewHash){
      const methodSearch=job.payload.hubSkillRoute?.decision?.taskPlan?.methodSearch===true;
      const prior=e.runtime.proximity;
      if(methodSearch!==!!prior?.methodSearch)fail();
      if(methodSearch&&(!context.networkEnabled||!context.previous?.basis||
        routeDigest(prior.basis)!==routeDigest(context.previous.basis)||
        routeDigest(prior.identifiers)!==routeDigest(comparisonIdentifiers(context.sources,context.previous.seen))))fail();
      assertReviewOutput(p.webOutput,e);
     }
     else if(p.webOutput.status==='candidate-only'){if(p.webOutput.textHash!==webCandidateAnswer(e.sources).validation.textHash)fail();}
     else assertGroundingReceipt(p.webOutput,e.sources);
    }
    if(context.parentJobId){const parent=await parentInTx(tx,{user,sessionId:session.id},context.parentJobId);if(parent.hash!==context.parentHash)fail();}
    if(projection==='range')return projectedRange(tx,user,session,job.payload.hubSkillRoute.decision,e,p.webOutput.review);
    if(projection==='plan'){
     const task=job.payload.hubSkillRoute?.decision?.taskPlan;
     if(task?.schema!==REVIEW||!e.runtime.reviewHash||context.policyHash!==SMART_POLICY_HASH||!task.plan)fail();
     return {plan:task.plan,sources:e.sources,review:p.webOutput.review,version:e.hash};
    }
    return e;
 }
 return{
  async readDiscovery(tx,user,{sessionId,messageId,version}){
   if(user.tenantId!==tenantId)fail();
   const {sessionId:id,...owner}=owned(user,sessionId);
   const session=await tx.session.findFirst({where:{...owner,id,status:'active',deletedAt:null}});
   if(!isHubConversation(session?.contextKey))fail();
   const message=await tx.message.findFirst({where:{id:messageId,sessionId,tenantId,role:'assistant'}});
   if(!message||message.meta?.provenance?.webEvidence?.hash!==version)fail();
   return verifyMessage(tx,user,session,message,'plan');
  },
  async readReview(tx,user,{sessionId,messageId,purpose}){
   if(user.tenantId!==tenantId)fail();
   const {sessionId:_,...owner}=owned(user,sessionId);
   const session=await tx.session.findFirst({where:{...owner,id:sessionId,status:'active',deletedAt:null}});
   if(!isHubConversation(session?.contextKey))fail();
   const message=await tx.message.findFirst({where:{id:messageId,sessionId,tenantId,role:'assistant'}});
   if(!message?.meta?.provenance?.webEvidence?.runtime?.reviewHash)fail();
   const evidence=await verifyMessage(tx,user,{id:sessionId},message);
   const review=message.meta.provenance.webOutput.review;
   if(review.evidenceFocus){
    if(purpose!=='plan')fail();
    const sources=syndromePapers(review,evidence);
    if(!sources.length)fail();
    return {version:evidence.hash,sources};
   }
   // Keep history readable but recheck comparisons before using an older answer for a new draft.
   const included=new Map(review.rows.filter(r=>supportedComparison(evidence.sources.find(s=>s.id===r.id),r.quote,r.summary)).map(r=>[r.id,r.quote]));
   if(!included.size)fail();
   const [intervention,condition]=review.topic.split('干预');
   const hypothesis=review.hypothesis;
   const idea=hypothesis?.ids?.every(id=>included.has(id))&&/[？?]$/.test(hypothesis.text)?hypothesis.text:null;
   return {topic:review.topic,version:evidence.hash,
    question:idea?review.topic+'：'+idea:review.topic+'的研究方案与比较条件有哪些？',
    pico:{p:condition??'',i:condition?intervention:'',c:'',o:''},
    sources:evidence.sources.filter(s=>included.has(s.id)).map(({id,title,url,doi,pmid})=>({id,title,url,doi,pmid,quote:included.get(id)}))};
  },
  async prepare(turn){return transaction(async tx=>{
   const job=await jobInTx(tx,turn);if(job.payload.hubWebContext){const saved=checked(job.payload.hubWebContext,'hub-web-context.v1');await validateInTx(tx,{...turn,web:saved});return saved;}
   const frozen=turn.skillRoute.decision.scope==='fixed-web-snapshot',nearest=turn.skillRoute.decision.taskPlan?.nearest===true;
   const parent=frozen||nearest?await parentInTx(tx,turn,turn.skillRoute.decision.previousJobId):null;
   const matrix=frozen&&parent?.runtime?.measureDirection&&comparisonRequested(turn.query);
   const basis=nearest||matrix?await previousBasis(tx,turn,parent):null;
   const seen=nearest&&parent?.runtime?.proximity?.identifiers;
   const context=signed({schema:'hub-web-context.v1',policyHash:SMART_POLICY_HASH,routeHash:turn.skillRoute.snapshotHash,queryHash:routeDigest(turn.query),networkEnabled:!frozen,sources:parent?.sources??[],...(parent?{parentJobId:turn.skillRoute.decision.previousJobId,parentHash:parent.hash,...parent.runtime.reviewHash&&{previous:{selectedIds:parent.runtime.selectedIds,searchScope:parent.runtime.searchScope??null,...basis&&{basis},...seen&&{seen}}}}:{})});
   const changed=await tx.knowledgeChatJob.updateMany({where:{...owned(turn.user,turn.sessionId),id:turn.jobId,status:'processing',payload:{equals:job.payload}},data:{payload:{...job.payload,hubWebContext:context}}});if(changed.count!==1)fail();return context;
  },turn.user);},validate,validateInTx,projectPapers,
  async execute(turn,options){
   await validate(turn);
   const taskPlan=turn.skillRoute.decision.taskPlan;
   const execute=taskPlan?.schema===REVIEW?runReview:run;
   // Commit the selected papers with the counts, before model dispatch.
   // The audit contains only counts and a digest, never article content.
   const recordStage=(stage,selected)=>transaction(async tx=>{
    const job=await validateInTx(tx,turn),{user}=turn;
    const items=reviewPapers(selected);
    const batch=items.length&&turn.web.networkEnabled&&['complete','partial'].includes(stage.status)
     ?signed({schema:'hub-papers.v1',policyHash:SMART_POLICY_HASH,contextHash:turn.web.hash,
      jobId:job.id,userMessageId:job.userMessageId,items}):null;
    const saved={...stage,contextHash:turn.web.hash,...batch&&{batchHash:batch.hash}};
    const changed=await tx.knowledgeChatJob.updateMany({
     where:{...owned(user,turn.sessionId),id:turn.jobId,status:'processing',payload:{equals:job.payload}},
     data:{payload:{...job.payload,hubReviewStage:saved,hubReviewPapers:batch}},
    });
    if(changed.count!==1)fail();
    await tx.auditLog.create({data:{tenantId,accountId:user.accountId,studyGroupId:user.studyGroupId,
     researchProjectId:user.researchProjectId,action:'hub.review.retrieval',target:turn.jobId,meta:saved}});
   },turn.user);
   const result=await execute({taskPlan,recordStage,previous:turn.web.previous,root,tenantId,query:turn.query,sources:turn.web.sources,networkEnabled:turn.web.networkEnabled,...options,signal:turn.signal,authorize:async()=>{await validate(turn);await executionCurrent(turn);return true;},authorizeNetwork:()=>routing.assertNetwork(turn.user,turn.sessionId,turn.jobId)});
   const evidence=signed({schema:'hub-web-evidence.v1',policyHash:SMART_POLICY_HASH,contextHash:turn.web.hash,routeHash:turn.skillRoute.snapshotHash,sources:result.sources,tools:result.tools,runtime:result.runtimeEvidence,createdAt:new Date().toISOString()});assertWebEvidence(evidence);
   await transaction(async tx=>{const job=await validateInTx(tx,turn);if(job.payload.hubWebEvidence)fail();const changed=await tx.knowledgeChatJob.updateMany({where:{...owned(turn.user,turn.sessionId),id:turn.jobId,status:'processing',payload:{equals:job.payload}},data:{payload:{...job.payload,hubWebEvidence:evidence}}});if(changed.count!==1)fail();},turn.user);
   turn.webEvidence=evidence;turn.webOutput=result.validation;return result;
  },
  provenance(turn,text){return{answerScope:'public-web-snapshot',hubSources:[],hubTools:turn.webEvidence.tools,webEvidence:turn.webEvidence,webOutput:{...turn.webOutput,textHash:routeDigest(text)}};},
  async project(user,session,messages){return Promise.all(messages.map(async message=>{
   const p=message.meta?.provenance;if(!p?.webEvidence)return message;
   try{
    const range=await transaction(tx=>verifyMessage(tx,user,session,message,'range'),user);
    const {reviewRange:ignored,reviewPlanAllowed:priorAccess,reviewPlanBasisIds:priorIds,...meta}=message.meta;
    const ids=syndromePapers(p.webOutput.review,p.webEvidence).map(s=>s.id);
    return{...message,meta:{...meta,sourceStatus:'snapshot',...ids.length&&{reviewPlanBasisIds:ids},...range&&{reviewRange:range}}};
   }catch{return{...message,content:'此回答的访问授权或网页证据快照已变化，当前无法交付。',meta:{sourceStatus:'restricted'}};}
  }));},
 };
}
