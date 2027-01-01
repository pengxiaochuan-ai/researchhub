import {createTrialLibrary} from '../ai-agent/trial-library.mjs';
import {createMaterialAccess,materialNativeOperations} from '../ai-agent/session-materials-controller.mjs';
import {disabledEmbeddings} from './worker-lifecycle.mjs';
import {conversationIntent} from '../../src/guide-conversation.js';
import {createGuideStage} from './guide-stage.mjs';
import {createGuideJudge} from './guide-model.mjs';
import {createGuideVectors} from './guide-vectors.mjs';
import {createHybridRouter,projectCurrentStage} from './guide-router.mjs';
import {answer,platformMarker,findPlatformGuide} from './platform-guide.mjs';
import {asksForIntroduction} from './assistant-introduction.mjs';
import {createTrialAppraisal} from '../ai-agent/trial-fulltext.mjs';
import {createDiscoveryService} from './review-discovery.mjs';
import {createLiteratureMonitor,createDueReader} from './monitor.mjs';
import {createAgentPaired} from './agent-paired.mjs';
import {belowGenerationReserve,isConditionLookupOnly} from '../../src/agent-condition-intent.js';
import {createStudyLookup,projectStudyConditions,stageLocalConditions,asksForConditions,prefersLocalConditions,requestsPaired} from './study-conditions.mjs';
import {reviewOffers} from '../ai-agent/research-review-route.mjs';
import {projectActiveProgress} from './agent-progress.mjs';
import {projectDesignFailures} from './design-failure-feedback.mjs';
import {createSmartSearchAdapter} from './hub-turn-smart-search.mjs';
import {normalizeNetworkIntent} from '../ai-agent/network-intent.mjs';
import {createReportModel} from './report-model.mjs';
import {assertNoResearchDataQuestion} from '../ai-agent/research-data-staging.mjs';
import {assertMediaQuestionReadableInTx} from '../ai-agent/session-media.mjs';
import {provisionDesignDiagnosticKey} from './design-diagnostic-key.mjs';
import {TOKEN_INSUFFICIENT} from '../billing/account-quota.mjs';
import {createRuntimePrivateMaterials} from './private-material-runtime.mjs';
import {isPrivateMaterialSession} from '../ai-agent/private-material-context.mjs';
import {assertNoLegacyMaterialQuestion} from '../ai-agent/session-materials.mjs';
import {ARTICLE_ORIGINAL_MISSING_MESSAGE} from '../hub-sources/article-asset-reader.mjs';
import {createRuntimeArticle} from './article-runtime.mjs';
import {parseArticleContext} from '../hub-sources/article-evidence.mjs';
import {createPmcObjectReader} from './pmc-storage.mjs';
import {withQueueBranches} from './queue-branches.mjs';
import {authorizeKnowledgeEnqueue} from './knowledge-queue.mjs';
import {createRuntimeChatStatus} from './chat-status.mjs';
import {withDeploymentTransaction} from '../database/transactions.mjs';
import {assertApprovedInTransaction} from '../admission/service.mjs';
import {assertHubAgent} from '../hub-sources/visible-repository.mjs';
import {runHubSourceSearch,assertCurrentAiSources,assertHubPublicationSources} from '../hub-sources/agent-retrieval.mjs';
import {ensureHubConversation} from '../../scripts/hub-conversation-session.mjs';
import {isHubConversation,projectHubMessages} from '../../scripts/hub-agent-contract.mjs';
import {searchHubHistory} from '../ai-agent/history-search.mjs';
import {hubHistoryQuery,projectHubHistoryPage} from '../../scripts/hub-conversation-history.mjs';
import {agentQuestionError} from '../../src/agent-question.js';
import {createHubTurnRuntime,fenceHubQueue,bindHubTransactionScope} from './hub-turn.mjs';
import {AsyncLocalStorage} from 'node:async_hooks';
import {createRuntimeKnowledge}from'./knowledge-runtime.mjs';
import {assembleKnowledgeModule}from'./knowledge-module.mjs';
import {knowledgeContextId}from'./knowledge-evidence.mjs';
import {createHistoryActions}from'../ai-agent/history-actions.mjs';
import {normalizeHubCostCap,sealHubModelBudget,readHubModelBudget} from './hub-model-budget.mjs';
import {createDesignSkillAdapter} from './design-skill.mjs';

export const HUB_CHAT=Symbol.for('researchhub.runtime.chat');
const unavailable=()=>{throw Object.assign(Error('科研问答尚未配置，请联系管理员。'),{status:503,code:'HUB_CHAT_NOT_CONFIGURED'});};
const invalid=()=>{throw Object.assign(Error('问答参数或会话范围无效，请重新打开。'),{status:400,code:'HUB_CHAT_INPUT_INVALID'});};
export async function knowledgeEntryAvailability(authorize){
 try{await authorize();return{enabled:true};}
 catch(error){if(error?.code!=='KNOWLEDGE_AI_SCOPE_NOT_ADMITTED')throw error;return{enabled:false,code:'KNOWLEDGE_AI_NOT_CONFIGURED',message:'当前知识库尚未开放资料问答。'};}
}
// The AI01 login profile does not contain role permission arrays. Only a
// checked study-scoped draft capability can enable this shortcut. A transient
// failure checking the optional destination must not hide a verified answer.
export async function withReviewPlanAccess(messages,user,drafts){
 const review=m=>{
  if(m.role!=='assistant'||m.meta?.sourceStatus!=='snapshot')return false;
  const data=m.meta.provenance?.webOutput?.review;
  if(data?.evidenceFocus==='syndrome-measures')return data.rows.some(row=>row.summary&&row.quote&&m.meta.reviewPlanBasisIds?.includes(row.id));
  return !data?.evidenceFocus&&data?.rows?.some(row=>row.summary&&row.quote);
 };
 if(!messages.some(review))return messages;
 let allowed=false;
 if(user.studyGroupId&&user.researchProjectId&&drafts){
  try{allowed=await drafts.enabled(user)===true;}catch{allowed=false;}
 }
 return messages.map(m=>review(m)?{...m,meta:{...m.meta,reviewPlanAllowed:allowed}}:m);
}

export async function createRuntimeChat({getAgentAnalysis,drafts,config,env,transactionEnv,prisma,load,services,chatBudget}){
 const tenantId=config.scope.defaultTenantId,agentId=tenantId+'-kb-research';
 const scope=(db,principal)=>({db,principal,tenantId,hubKey:'lingshu-xinyu'});
 const sessionAdmission=new AsyncLocalStorage();
 const read=(user,fn)=>withDeploymentTransaction(transactionEnv,'app',async tx=>{
  if(user?.tenantId!==tenantId)invalid();
  await tx.$executeRawUnsafe("SELECT set_config('app.account_id',$1,true),set_config('app.auth_version',$2,true)",user.accountId,String(user.authVersion));
  if(user.studyGroupId&&user.researchProjectId)await tx.$executeRawUnsafe("SELECT set_config('app.study_group_id',$1,true),set_config('app.research_project_id',$2,true)",user.studyGroupId,user.researchProjectId);
  return fn(tx);
 },{readOnly:true});
 const privateMaterials=config.executionProfile==='standard'?await createRuntimePrivateMaterials({config,prisma,load,services,agentId}):null;
 const status=createRuntimeChatStatus({read,load,services,tenantId,agentId,env,config,chatBudget,invalid,privateMaterials});
 async function requireReady(user){if(!(await status(user)).enabled)unavailable();}
 async function authorize(user,tx){
  // The native publication already holds official/tenant authorization locks;
  // no nested transaction may weaken its same-transaction source fence.
  if(tx){if(user?.tenantId!==tenantId)invalid();await bindHubTransactionScope(tx,user);return assertHubAgent(scope(tx,user));}
  await requireReady(user);return read(user,db=>assertHubAgent(scope(db,user)));
 }
 const current=(user,sources,tx)=>tx?assertHubPublicationSources({...scope(tx,user),sources}):read(user,db=>assertCurrentAiSources({...scope(db,user),sources}));
 const knowledge=config.executionProfile==='standard'?assembleKnowledgeModule({drafts,prisma,load,services,agentId,config,env,read}):createRuntimeKnowledge({prisma,load,services,agentId,chatBudget,config});
 const article=config.executionProfile==='standard'?createRuntimeArticle({config,prisma,load,services,status,agentId,readPmcAsset:createPmcObjectReader(services.storage,tenantId)}):null;
 const lock=load('common/worker-publication','lockAuthorizationMutation');
 const researchDesign=createDesignSkillAdapter({config,prisma,load,agentId,storage:services.storage,revalidate:current,revalidateRead:(user,sources,tx)=>assertCurrentAiSources({...scope(tx,user),sources}),keyPath:process.env.HUB_DESIGN_DIAGNOSTIC_KEY_FILE??(process.env.NODE_ENV==='production'?provisionDesignDiagnosticKey('/run/researchhub-ai-ledger'):undefined)});await researchDesign.ready;
 const smartSearch=createSmartSearchAdapter({config,prisma,load,researchDesign});
 const generateReport=config.executionProfile==='standard'&&env.HUB_PAID_AI_ENABLED==='true'
  ?createReportModel({services,agentId,prisma,load,read,status,tenantId}):undefined;
 const studyLookup=!chatBudget&&config.executionProfile==='standard'?createStudyLookup({prisma,config,lock,load,authorize,agentId}):null;
 const paired=studyLookup&&getAgentAnalysis?createAgentPaired({getAgentAnalysis}):null;
 const discoveryAccess={
  transaction:(u,fn)=>load('common/worker-publication','withAuthorizationMutation')(prisma,u.tenantId,fn,
   {studyGroupId:u.studyGroupId,researchProjectId:u.researchProjectId,includeOfficial:true}),
  async snapshot(tx,u,ref,needPubmed=true){
   await bindHubTransactionScope(tx,u);
   await authorize(u,tx);
   if(!(await status(u,{tx})).enabled)unavailable();
   const skills=await (await researchDesign.ready).reviewSkills(tx,u);
   if(!skills.search||needPubmed&&!skills.pubmed)throw Object.assign(Error('REVIEW_DISCOVERY_SKILL'),{status:403,code:'REVIEW_DISCOVERY_SKILL'});
   try{
    const saved=await smartSearch.readDiscovery(tx,u,ref);
    return needPubmed?saved:{...saved,ncbiAllowed:!!skills.pubmed};
   }
   catch(e){if(e.message==='HUB_WEB_CONTEXT_CHANGED')throw Object.assign(Error('REVIEW_DISCOVERY_CHANGED'),{status:409,code:'REVIEW_DISCOVERY_CHANGED'});throw e;}
  }
 };
 const stage=studyLookup&&createGuideStage({prisma,config,lock,load,authorize,agentId,getAgentAnalysis});
 const hybrid=studyLookup&&createHybridRouter({
  read:discoveryAccess.transaction,authorize,agentId,
  vectors:createGuideVectors({url:env.HUB_EMBEDDING_MODE==='service'?env.KB_EMBED_URL:null}),
  judge:env.HUB_PAID_AI_ENABLED==='true'&&createGuideJudge({services,agentId,prisma,load,read,status,tenantId})
 });
 const trialAppraisal=studyLookup&&createTrialAppraisal({
  library:createTrialLibrary({
   authorize:(tx,u,id)=>createMaterialAccess({ids:{tenant:tenantId},load}).inTransaction(tx,u,id,(_tx,actor)=>actor),
   privateBase:(tx,user)=>materialNativeOperations({...services,tx,user,scope:config.scope,load}).privateBase(),
   assess:load('knowledge/knowledge-content-boundary','assessKnowledgeContent'),
   // Personal draft indexing must never call a remote embedding provider.
   ingestion:new (load('knowledge/ingestion.service','IngestionService'))(prisma,disabledEmbeddings())
  }),
  transaction:discoveryAccess.transaction,snapshot:(tx,u,ref)=>discoveryAccess.snapshot(tx,u,ref,false)
 });
 const discovery=studyLookup?createDiscoveryService(discoveryAccess):null;
 const monitor=studyLookup&&privateMaterials?.authorizeHubSession&&config.scope.enabledWorkerKinds?.includes('knowledge-chat')?createLiteratureMonitor({
  ...discoveryAccess,tenantId,due:createDueReader(prisma,tenantId),
  async authorize(tx,user,sessionId){
   const actor=await privateMaterials.authorizeHubSession(tx,user,sessionId);
   if(!await (await researchDesign.ready).canMonitor(tx,actor))throw Object.assign(Error('MONITOR_SKILL'),{status:403,code:'MONITOR_SKILL'});
   return actor;
  }
 }):null;
 const queueFence=fenceHubQueue(prisma,async(tx,user,sessionId,input)=>{
  await lock(tx,user.tenantId,{includeOfficial:true});
  const session=await tx.session.findFirst({where:{id:sessionId,tenantId:user.tenantId,studyGroupId:user.studyGroupId,researchProjectId:user.researchProjectId,accountId:user.accountId,agentId,channel:'knowledge',deletedAt:null}});
  if(!session)invalid();
  if(isHubConversation(session.contextKey)){await authorize(user,tx);await assertNoLegacyMaterialQuestion(tx,user,sessionId);await assertNoResearchDataQuestion(tx,user,sessionId);await assertMediaQuestionReadableInTx(tx,user,sessionId,input.text);}
  else if(knowledge)await authorizeKnowledgeEnqueue({tx,user,sessionId,agentId,load,knowledge});
  else invalid();
 },async(tx,user,result,input)=>{
  if(!result?.id)invalid();
  await load('common/worker-authorization','assertWorkerAuthorized')(tx,config.scope,{kind:'knowledge-chat',taskId:result.id,tenantId:user.tenantId});
  await sealHubModelBudget(tx,user,result,input);
  if(studyLookup&&asksForIntroduction(input.text)&&await stageLocalConditions(tx,user,result,input,agentId))return;
  if(paired&&requestsPaired(input.text)&&await stageLocalConditions(tx,user,result,input,agentId))return;
  const prepared=hybrid?.current();
  const guide=studyLookup&&!input.kbIds?.length&&(prepared?.guide??
   (result.idempotent&&result.payload?.studyLookup===platformMarker?answer('clarify',user):findPlatformGuide(input.text,user)));
  if(guide&&await stageLocalConditions(tx,user,result,input,agentId,guide))return;
  const local=studyLookup&&asksForConditions(input.text);
  // Explicitly scoped conditions never generate a new public query.
  if(local&&(input.networkIntent?.enabled||result.payload?.studyLookup||prefersLocalConditions(input.text))&&await stageLocalConditions(tx,user,result,input,agentId))return;
  if(!await smartSearch.stageInTx(tx,user,result,input)){
   if(local&&await stageLocalConditions(tx,user,result,input,agentId))return;
   await researchDesign.stageInTx(tx,user,result,input);
  }
  if(chatBudget){const job=await tx.knowledgeChatJob.findFirst({where:{id:result.id,tenantId:user.tenantId,accountId:user.accountId}});if(!job)invalid();chatBudget.admitJob(user.accountId,job);}
 },drafts?.transaction);
 const runtime=createHubTurnRuntime({smartSearch,prisma,agentId,scope:config.scope,load,researchDesign,NativeSessions:load('sessions/sessions.service','SessionsService'),NativeOrchestrator:load('orchestrator/orchestrator.service','OrchestratorService'),...services,
  readBudget:(user,sessionId,claim)=>read(user,async db=>{
   const [clock]=await db.$queryRawUnsafe('SELECT clock_timestamp() AS now');
   const job=await db.knowledgeChatJob.findFirst({where:{id:claim.taskId,tenantId:user.tenantId,accountId:user.accountId,sessionId,status:'processing',executionToken:claim.executionToken,workerOwner:claim.workerOwner,leaseExpiresAt:{gt:clock.now}},select:{payload:true}});
   if(!job)invalid();return readHubModelBudget(job.payload);
  }),
  mutate:(user,fn)=>load('common/worker-publication','withAuthorizationMutation')(prisma,user.tenantId,fn,{studyGroupId:user.studyGroupId,researchProjectId:user.researchProjectId}),
  adminToolKeys:(kind,configured)=>load('common/tool-catalog','effectiveRuntimeToolKeys')(kind,configured,load('common/hub-knowledge-admin','hubChatAdminToolPermissions')()).filter(key=>key==='knowledge.search'),
  authorize,retrieve:(user,query)=>read(user,db=>runHubSourceSearch({...scope(db,user),query})),revalidate:current,
  onSessionEnsured:chatBudget?async(tx,user,result)=>{
   const admitted=sessionAdmission.getStore();if(!admitted||admitted.accountId!==user.accountId)invalid();
   const session=await tx.session.findFirst({where:{id:result.id,tenantId:user.tenantId,accountId:user.accountId,agentId,channel:'knowledge',deletedAt:null},select:{id:true,accountId:true,tenantId:true,createdAt:true,contextKey:true}});
   if(!session||!isHubConversation(session.contextKey))invalid();chatBudget.bindSession(user.accountId,admitted.key,session);
  }:undefined});
 const withSessionAdmission=async(user,key,fn)=>{
  if(!chatBudget)return fn();
  const slot=chatBudget.reserveSession(user.accountId,key);
  if(slot.sessionId){try{await runtime.sessions.assertKnowledgeSession(user,slot.sessionId);}catch(e){if((e.status??e.getStatus?.())===404)throw Object.assign(Error('HUB_CHAT_COMMIT_PENDING'),{code:'HUB_CHAT_COMMIT_PENDING',status:409});throw e;}return{id:slot.sessionId};}
  return sessionAdmission.run({accountId:user.accountId,key},fn);
 };
 const sessions=new Proxy(runtime.sessions,{get(target,key){
  if(key==='sendMessage')return async(user,id,text,options)=>{const s=await target.assertKnowledgeSession(user,id);if(parseArticleContext(s.contextKey)){if(!article)unavailable();return article.sessions.sendMessage(user,id,text,options);}if(isPrivateMaterialSession(s)){if(!privateMaterials)unavailable();return privateMaterials.sessions.sendMessage(user,id,text,options);}if(isHubConversation(s.contextKey))return target.sendMessage(user,id,text,options);if(!knowledge)unavailable();return knowledge.sessions.sendMessage(user,id,text,options);};
  const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;
 }});
 const entryStatus=async(user,query={})=>{
  if(Object.keys(query).some(k=>k!=='kbId'))invalid();const result=await status(user);
  if(!query.kbId){
   if(!studyLookup||!result.enabled||!belowGenerationReserve(result.quota))return result;
   return {...result,quota:{...result.quota,studyConditionsOnly:true}};
  }
  if(knowledge?.status)return{...await knowledge.status(user,query.kbId),researchPlans:{enabled:await drafts?.enabled(user)??false}};
  if(!knowledge)return{...result,enabled:false,code:'KNOWLEDGE_AI_NOT_CONFIGURED',message:'当前知识库尚未开放资料问答。',quota:{blocked:true}};
  const available=await knowledgeEntryAvailability(()=>knowledge.evidence.authorize(user,query.kbId));
  if(!available.enabled)return{...result,...available,quota:{...result.quota,canStart:false,blocked:true,message:available.message},researchPlans:{enabled:false}};
  const campaign=knowledge.quota(user,query.kbId),canStart=result.enabled&&result.quota.businessReady&&!campaign.blocked;
  return{...result,quota:{...result.quota,...campaign,canStart,blocked:!canStart,message:!result.quota.businessReady?(result.reasons?.length?'当前 AI 额度暂时无法核对。':TOKEN_INSUFFICIENT):campaign.message??'当前可用额度充足。'},researchPlans:{enabled:false}};
 };
 const historyAction=createHistoryActions({agentId,
  transaction:(fn,user)=>load('common/worker-publication','withAuthorizationMutation')(prisma,user.tenantId,fn,{studyGroupId:user.studyGroupId,researchProjectId:user.researchProjectId}),
  authorize:async(tx,user)=>{await lock(tx,user.tenantId,{includeOfficial:true});await bindHubTransactionScope(tx,user);await assertHubAgent(scope(tx,user));},
 });
 const projectHub=async(u,session,messages,jobs=[],includePapers=false)=>{const ordinary=messages.filter(m=>!m.meta?.provenance?.webEvidence&&!m.meta?.provenance?.privateMaterials&&!m.meta?.provenance?.hubResearchDesign),projected=await projectHubMessages(ordinary,s=>current(u,s),u),byId=new Map(projected.map(m=>[m.id,m]));const designed=await researchDesign.project(u,session,messages.map(m=>byId.get(m.id)??m));return reviewActions(u,session,await smartSearch.project(u,session,privateMaterials?await privateMaterials.analysis.project(u,session,designed):designed,includePapers),jobs);};
 const readResearchResult=async(user,ref,tx)=>{
  const verify=async db=>{
   if(!ref?.sessionId||!ref.messageId||!user.studyGroupId||!user.researchProjectId)invalid();
   if(!(await status(user,{tx:db})).enabled)unavailable();
   await assertHubAgent(scope(db,user));
   return smartSearch.readReview(db,user,ref);
  };
  return tx?verify(tx):read(user,verify);
 };
 async function reviewActions(user,session,messages,jobs){
  if(chatBudget||!isHubConversation(session.contextKey))return messages;
  messages=await withReviewPlanAccess(messages,user,drafts);
  const offers=reviewOffers(messages,jobs);
  if(!offers.size)return messages;
  const routing=await researchDesign.ready;
  const keys=await read(user,tx=>routing.reviewSkills(tx,user));
  return messages.map(m=>{
   const plan=offers.get(m.id);
   if(plan?.design)return keys.design?{...m,meta:{...m.meta,reviewOffer:{design:true}}}:m;
   if(!plan||!keys.search||plan.indexes.includes('pubmed')&&!keys.pubmed)return m;
   return {...m,meta:{...m.meta,reviewOffer:{topic:plan.topic,...plan.webTopic&&{webTopic:true},...plan.retry&&{retry:true},...plan.evidenceFocus&&{evidenceFocus:plan.evidenceFocus},terms:plan.terms,scope:plan.indexes,date:plan.date,...plan.expanded&&{expanded:plan.expanded}}}};
  });
 }
 return{...runtime,studyLookup,stage,hybrid,paired,trialAppraisal,discovery,monitor,readResearchResult,draftIngestion:services.ingestion,draftStatus:status,draftSearch:(u,i)=>services.knowledge.search(u,i),generateReport,sessions,knowledge,article,privateMaterials,projectHub,projectPapers:smartSearch.projectPapers,status:entryStatus,requireReady,agentId,current,read,queueFence:{prisma:withQueueBranches(queueFence.prisma,[article?.queueFence,privateMaterials?.queueFence]),bind:queue=>{queueFence.bind(queue);drafts?.bind(queue);privateMaterials?.bindQueue(queue);return queue;}},chatBudget,withSessionAdmission,historyAction,researchDesign};
}

// Only fixed routing guidance can cross the controller boundary. Never expose
// arbitrary service messages, user text or provider errors through this path.
const clarificationMessages=new Set([
 '请将私人资料留在原会话。另用可公开的疾病和干预主题检索。',
 '请明确检索主题和时间范围，保留需要的人群及研究限制。',
 '请明确一个有效的检索起止日期或最近几年、几个月。',
 '还有部分限定条件无法可靠保留。请明确要比较的干预、研究人群或限制条件。',
 '要限定到一个数据库，还是同时检索多个来源？',
 '公开索引暂不能可靠核实这项人群限制。是否先检索该病种，再逐篇核对人群？',
 '公开索引暂不能可靠筛选联合用药条件。是否先检索相关研究，再逐篇核对用药？',
 '本次可精查 1–10 篇论文。请确认要查看的篇数。',
 '请关闭“智能搜索”后再分析本会话视频；私有视频内容不会用于联网搜索。',
 '请关闭“智能搜索”后再解释本批研究数据；研究数据不会用于联网搜索。',
 '请关闭“智能搜索”后再分析本会话资料；本次不会把私有材料交给联网搜索。',
 '请先开启“智能搜索”，再发送联网检索问题。',
 '你希望继续哪一项具体任务？',
 '你希望整理哪份研究结果，产出什么类型的科研报告？',
 '你希望解读医学检查报告，还是整理科研结果报告？',
 '你希望针对这篇文章核对什么问题？',
]);
function clarificationMessage(error){
 return clarificationMessages.has(error.publicMessage)
  ?error.publicMessage
  :'请明确研究问题和要使用的资料后再发送。公开检索只填写公开主题。';
}

export function createRuntimeChatController({require,load,getChat,getQueue}){
 const {Controller,Get,Post,Patch,Req,Body,Param,Query,HttpException,HttpCode}=require('@nestjs/common');
 const body=(v,keys)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))invalid();return v;};
 async function own(chat,user,id){const s=await chat.sessions.assertKnowledgeSession(user,id);if(s.agentId!==chat.agentId)invalid();if(parseArticleContext(s.contextKey)){if(!chat.article)unavailable();return chat.article.authorizeSession(user,id);}if(!isHubConversation(s.contextKey)&&!isPrivateMaterialSession(s)){if(!chat.knowledge)unavailable();await chat.knowledge.evidence.authorize(user,knowledgeContextId(s.contextKey));}return s;}
 const validSnapshot=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(v);
 async function accessPaired(req,id,messageId,action,snapshotId){
  const chat=getChat();
  if(!chat.paired||!chat.studyLookup)unavailable();
  if(!validSnapshot(messageId))invalid();
  req.res?.setHeader('Cache-Control','no-store');
  await chat.requireReady(req.user);
  if(!isHubConversation((await own(chat,req.user,id)).contextKey))invalid();
  const binding=await chat.studyLookup(req.user,id,messageId);
  return chat.paired({...binding,sessionId:id,messageId,action,snapshotId});
 }
 class HubChatController{
  async agents(req){const chat=getChat();return(await chat.status(req.user)).enabled?[{id:chat.agentId,type:'research',name:'岐研科研 Agent'}]:[];}
  async status(req,q){
   // This status route also serves the global Hub, so its global request stays
   // unscoped. KB readiness uses explicit headers and the native current-read
   // fence still verifies the real account, membership, parents and visibility.
   const user=q?.kbId?{...req.user,
    studyGroupId:load('common/study-group-context','requireStudyGroupHeader')(req.headers?.['x-study-group-id']),
    researchProjectId:load('common/research-project-context','requireResearchProjectHeader')(req.headers?.['x-research-project-id']),
   }:req.user;
   return getChat().status(user,q);
  }
  async ensureKnowledge(req,input){const chat=getChat();body(input,['agentId','kbId','kbName']);await chat.requireReady(req.user);if(input.agentId!==chat.agentId||typeof input.kbId!=='string')invalid();if(!chat.knowledge)unavailable();return chat.knowledge.ensure(req.user,input.kbId);}
   async ensureHub(req,input){const chat=getChat();body(input,['agentId','hubKey','conversationKey','articleBinding']);await chat.requireReady(req.user);if(input.agentId!==chat.agentId||input.hubKey!=='lingshu-xinyu')invalid();if(Object.hasOwn(input,'articleBinding')){if(Object.hasOwn(input,'conversationKey'))invalid();if(!chat.article)unavailable();return chat.article.ensure(req.user,input.articleBinding);}return chat.withSessionAdmission(req.user,input.conversationKey,()=>ensureHubConversation({sessions:chat.sessions,authorize:chat.requireReady,user:req.user,agentId:chat.agentId,conversationKey:input.conversationKey}));}
  async searchHistory(req,input){
   req.res?.setHeader('Cache-Control','no-store');
   const chat=getChat();await chat.requireReady(req.user);
   return searchHubHistory({user:req.user,agentId:chat.agentId,input,read:chat.read,
    permissions:load('common/permission-catalog','hasRequiredPermissions'),
    projectAnswers:async(user,session,messages)=>{
     if(parseArticleContext(session.contextKey)){
      if(!chat.article)return [];
      return (await chat.article.state(user,session,{messages,jobs:[]})).messages;
     }
     return chat.projectHub(user,session,messages);
    }});
  }
  async history(req,q){const chat=getChat();await chat.requireReady(req.user);const args=hubHistoryQuery(req.user,chat.agentId,q);return chat.read(req.user,async db=>{const rows=await db.session.findMany(args);return{items:await projectHubHistoryPage(rows,req.user,db,Number(q.limit??20)),hasMore:rows.length>Number(q.limit??20),page:Number(q.page??1)};});}
  async reviewFulltext(req,id,messageId,version,q,input){
   if(Object.keys(q??{}).length)invalid();
   const chat=getChat();if(!chat.trialAppraisal)unavailable();
   req.res?.setHeader('Cache-Control','no-store');
   return chat.trialAppraisal(req.user,{sessionId:id,messageId,version},input);
  }
  async inspectDiscovery(req,id,messageId,version,kind,q={}){
   if(Object.keys(q).length)invalid();
   const chat=getChat();if(!chat.discovery)unavailable();
   req.res?.setHeader('Cache-Control','no-store');
   return chat.discovery.inspect(req.user,{sessionId:id,messageId,version,kind});
  }
  async runDiscovery(req,id,messageId,version,kind,q,input){
   if(Object.keys(q??{}).length)invalid();
   const chat=getChat();if(!chat.discovery)unavailable();
   req.res?.setHeader('Cache-Control','no-store');
   return chat.discovery.execute(req.user,{sessionId:id,messageId,version,kind},input);
  }
  async inspectMonitor(req,id,messageId,version,q={}){
   if(Object.keys(q).length)invalid();
   const chat=getChat();if(!chat.monitor)unavailable();
   req.res?.setHeader('Cache-Control','no-store');
   return chat.monitor.inspect(req.user,{sessionId:id,messageId,version});
  }
  async changeMonitor(req,id,messageId,version,q,input){
   if(Object.keys(q??{}).length)invalid();
   const chat=getChat();if(!chat.monitor)unavailable();
   req.res?.setHeader('Cache-Control','no-store');
   return chat.monitor.set(req.user,{sessionId:id,messageId,version},input);
  }
  async inspectPaired(req,id,messageId,q={}){
   body(q,['snapshotId']);
   if('snapshotId' in q&&!validSnapshot(q.snapshotId))invalid();
   return accessPaired(req,id,messageId,q.snapshotId?'check':'list',q.snapshotId);
  }
  async startPaired(req,id,messageId,q,input){
   if(Object.keys(q??{}).length)invalid();
   body(input,['snapshotId','confirmed']);
   if(input.confirmed!==true||!validSnapshot(input.snapshotId))invalid();
   return accessPaired(req,id,messageId,'start',input.snapshotId);
  }
  async studyConditions(req,id,q={}){
   const chat=getChat();if(!chat.studyLookup)unavailable();if(Object.keys(q).length)invalid();
   await chat.requireReady(req.user);await own(chat,req.user,id);
   req.res?.setHeader('Cache-Control','no-store');
   return chat.studyLookup(req.user,id);
  }
  async state(req,id,q,commandsOnly=false){const chat=getChat();await chat.requireReady(req.user);const session=await own(chat,req.user,id);if(Object.keys(q).some(k=>!['limit','before'].includes(k)))invalid();const limit=Number(q.limit??60);if(!Number.isSafeInteger(limit)||limit<1||limit>100)invalid();const result=await getQueue().state(req.user,id,{limit,...(q.before?{before:q.before}:{})});if(parseArticleContext(session.contextKey))return chat.article.state(req.user,session,result);const hub=isHubConversation(session.contextKey)||isPrivateMaterialSession(session),kbId=hub?null:knowledgeContextId(session.contextKey);
   let jobs=result.jobs;
   if(isHubConversation(session.contextKey)){
    jobs=await projectDesignFailures(chat,req.user,id,jobs);
    req.res?.setHeader('Cache-Control','no-store');
    jobs=await projectActiveProgress(chat,req.user,id,jobs);
    if(!commandsOnly&&chat.projectPapers)jobs=await chat.projectPapers(req.user,session,jobs);
   }
   let messages=hub?await chat.projectHub(req.user,session,result.messages,jobs,!commandsOnly):await chat.knowledge.evidence.project(req.user,kbId,result.messages);
   if(!commandsOnly&&chat.studyLookup&&isHubConversation(session.contextKey)){
    req.res?.setHeader('Cache-Control','no-store');
    messages=await projectStudyConditions({user:req.user,session,raw:result.messages,messages,jobs,lookup:chat.studyLookup});
    if(chat.stage)messages=await projectCurrentStage({user:req.user,sessionId:id,raw:result.messages,jobs,messages,stage:chat.stage});
   }
   return{...result,jobs,...chat.chatBudget&&{quota:chat.chatBudget.isAdmittedSession(req.user.accountId,id)?chat.chatBudget.quota(req.user.accountId,session.contextKey):{blocked:true,message:'此历史会话仅供查看，请使用新对话提问。'}},messages,hubContext:{kind:hub?'hub':'knowledge',sessionId:id,...kbId&&{kbId}}};}
  async send(req,id,input,conditionsOnly=false,guideScope){const chat=getChat();body(input,['text','requestKey','kbIds','networkIntent','maxCostMicroCny']);normalizeHubCostCap(input.maxCostMicroCny);await chat.requireReady(req.user);const session=await own(chat,req.user,id);if(conditionsOnly&&!isHubConversation(session.contextKey))invalid();if(Object.hasOwn(input,'maxCostMicroCny')&&!isHubConversation(session.contextKey))invalid();if(parseArticleContext(session.contextKey)){if(input.networkIntent&&(input.networkIntent.enabled!==false||Object.keys(input.networkIntent).some(k=>k!=='enabled')))invalid();return chat.article.enqueue(req.user,id,input,getQueue());}if(isPrivateMaterialSession(session))throw Object.assign(Error('请使用当前会话的发送入口。'),{code:'HUB_PRIVATE_COMMAND_REQUIRED',status:409});const hub=isHubConversation(session.contextKey),kbId=hub?null:knowledgeContextId(session.contextKey);
    if(chat.chatBudget){chat.chatBudget.assertAdmittedSession(req.user.accountId,id);chat.chatBudget.assertCanEnqueue(req.user.accountId,{sessionId:id,requestKey:input.requestKey});}
   if(agentQuestionError(input.text)||!/^[A-Za-z0-9_-]{8,160}$/.test(input.requestKey??'')||!Array.isArray(input.kbIds)||(hub?input.kbIds.length:input.kbIds.length!==1||input.kbIds[0]!==kbId))invalid();
   const intent=input.networkIntent?.enabled===false&&Object.keys(input.networkIntent).length===1
    ?normalizeNetworkIntent():normalizeNetworkIntent(input.networkIntent);
   if(intent.enabled&&(!hub||chat.chatBudget))unavailable();
   if(intent.enabled&&input.maxCostMicroCny!==undefined)throw Object.assign(Error('智能搜索暂不支持指定单次费用上限，本次未执行。'),{status:422,code:'HUB_SMART_COST_CAP_UNSUPPORTED'});
   const enqueue=()=>getQueue().enqueue(req.user,id,{text:input.text,requestKey:input.requestKey,kbIds:hub?[]:[kbId],...hub&&{networkIntent:intent},...input.maxCostMicroCny!==undefined&&{maxCostMicroCny:input.maxCostMicroCny}});
   return hub&&chat.hybrid&&guideScope?chat.hybrid.enqueue(req.user,id,input,guideScope,conditionsOnly,enqueue):enqueue();
  }
  async commands(req,id){
   const chat=getChat();if(chat.privateMaterials&&await chat.privateMaterials.belongs(req.user,id))return chat.privateMaterials.commands.list(req.user,id);
   const state=await this.state(req,id,{},true),messages=new Map(state.messages.map(m=>[m.id,m]));
   const items=state.jobs.map(j=>({id:j.id,sessionId:id,status:j.status,version:1,requestKey:messages.get(j.userMessageId)?.meta?.requestKey,text:messages.get(j.userMessageId)?.content??'',createdAt:j.createdAt,...j.progress&&{progress:j.progress},...j.designFailure&&{designFailure:j.designFailure}}));
   return{items,recent:items.filter(j=>['completed','failed'].includes(j.status)),paused:false};
  }
  async command(req,id,bodyInput){
   const {studyConditionsOnly,platformGuideOnly,guideScope,...input}=body(bodyInput,['guideScope','text','requestKey','kbIds','networkIntent','maxCostMicroCny','studyConditionsOnly','platformGuideOnly']);
   normalizeHubCostCap(input.maxCostMicroCny);
   const chat=getChat();
   // This marker can only narrow admission. Recheck readiness and scope on
   // the server; never route a restricted submission to private or paid work.
   if(guideScope!==undefined&&!['study','general'].includes(guideScope))invalid();
   const localOnly=studyConditionsOnly!==undefined||platformGuideOnly!==undefined;
   if(localOnly){
    if(!chat.studyLookup||chat.chatBudget||input.networkIntent?.enabled!==false||
     !Array.isArray(input.kbIds)||input.kbIds.length||Object.hasOwn(input,'maxCostMicroCny'))invalid();
    if(platformGuideOnly!==undefined){
     if(platformGuideOnly!==true||studyConditionsOnly!==undefined||requestsPaired(input.text)||
        (!asksForIntroduction(input.text)&&!findPlatformGuide(input.text,req.user)&&!(guideScope&&chat.hybrid&&conversationIntent(input.text))))invalid();
    }else if(studyConditionsOnly!==true||!req.user.studyGroupId||!req.user.researchProjectId||!isConditionLookupOnly(input.text))invalid();
    const status=await chat.status(req.user);
    if(!status.enabled||!status.quota?.studyConditionsOnly||!belowGenerationReserve(status.quota))unavailable();
   }else await chat.requireReady(req.user);
   if(chat.privateMaterials&&await chat.privateMaterials.belongs(req.user,id)){
    if(localOnly||Object.hasOwn(input,'maxCostMicroCny'))invalid();
    return chat.privateMaterials.submit(req.user,id,input);
   }
   const intent=normalizeNetworkIntent(input.networkIntent);
   const result=await this.send(req,id,{...input,networkIntent:intent.enabled?intent:{enabled:false}},localOnly,guideScope);
   return{id:result.id,sessionId:id,status:result.status,version:1,requestKey:input.requestKey};
  }
  async source(req,id,messageId,index){const chat=getChat();await chat.requireReady(req.user);const session=await own(chat,req.user,id);const n=Number(index);const privateMessage=await chat.read(req.user,db=>db.message.findFirst({where:{id:messageId,sessionId:id,tenantId:req.user.tenantId,role:'assistant'}}));if(privateMessage?.meta?.provenance?.privateMaterials){if(!chat.privateMaterials)unavailable();return chat.privateMaterials.analysis.source(req.user,session,privateMessage,n);}if(parseArticleContext(session.contextKey)){if(n!==1)invalid();const message=await chat.read(req.user,db=>db.message.findFirst({where:{id:messageId,sessionId:id,tenantId:req.user.tenantId,role:'assistant'}}));if(!message)invalid();return chat.article.source(req.user,session,message);}const hub=isHubConversation(session.contextKey);if(!Number.isSafeInteger(n)||n<1)invalid();const source=await chat.read(req.user,async db=>{const message=await db.message.findFirst({where:{id:messageId,sessionId:id,tenantId:req.user.tenantId,role:'assistant'}}),sources=message?.meta?.provenance?.[hub?'hubSources':'knowledgeSources'];if(!Array.isArray(sources)||!sources[n-1])invalid();if(hub)await assertCurrentAiSources({db,principal:req.user,tenantId:req.user.tenantId,hubKey:'lingshu-xinyu',sources:[sources[n-1]]});return sources[n-1];});const status=hub?'current':await chat.knowledge.evidence.status(req.user,knowledgeContextId(session.contextKey),source);if(status==='restricted')throw Object.assign(Error('当前来源不可查看，请刷新核对。'),{status:403,code:'KNOWLEDGE_SOURCE_RESTRICTED'});return{...source,index:n,status};}
  async articleContext(req,recordId,q){const chat=getChat();await chat.requireReady(req.user);if(Object.keys(q).some(k=>k!=='requestKey'))invalid();if(!chat.article)unavailable();req.res?.setHeader('Cache-Control','no-store');return chat.article.context(req.user,recordId,q.requestKey);}
  async notConfigured(req){await getChat().requireReady(req.user);unavailable();}
  async privateCommandEdit(req,id,cid,input){body(input,['text','version']);return getChat().privateMaterials.commands.edit(req.user,id,cid,input);}
  async privateCommandCancel(req,id,cid,input){body(input,['version']);return getChat().privateMaterials.commands.cancel(req.user,id,cid,input);}
  async privateCommandResume(req,id,input){body(input,[]);return getChat().privateMaterials.commands.resume(req.user,id);}
  async designDiagnostic(req,id,jid,input){body(input,['includeField','purgeExpired']);const chat=getChat();await own(chat,req.user,id);return chat.researchDesign.diagnose(req.user,id,jid,input);}
  async historyAction(req,id,input){const chat=getChat();await chat.requireReady(req.user);return chat.historyAction(req.user,id,input);}
 }
 Controller()(HubChatController);
 const routes=[['agents',Get,'agents',[]],['status',Get,'knowledge/ai-status',[Query()]],['ensureHub',Post,'sessions/hub-source',[Body()]],['ensureKnowledge',Post,'sessions/knowledge',[Body()]],['history',Get,'sessions/hub-source/history',[Query()]],['state',Get,'sessions/:id/knowledge-state',[Param('id'),Query()]],['send',Post,'sessions/:id/knowledge-messages',[Param('id'),Body()]],['commands',Get,'sessions/:id/commands',[Param('id')]],['command',Post,'sessions/:id/commands',[Param('id'),Body()]],['source',Get,'sessions/:id/knowledge-sources/:messageId/:index',[Param('id'),Param('messageId'),Param('index')]]];
 for(const [method,verb]of [['inspectDiscovery',Get],['runDiscovery',Post]]){
  routes.push([method,verb,'sessions/:id/review-discovery/:messageId/:version/:kind',
   [Param('id'),Param('messageId'),Param('version'),Param('kind'),Query(),...verb===Post?[Body()]:[]]]);
 }
 for(const [method,verb]of [['inspectMonitor',Get],['changeMonitor',Post]]){
  routes.push([method,verb,'sessions/:id/literature-monitor/:messageId/:version',
   [Param('id'),Param('messageId'),Param('version'),Query(),...verb===Post?[Body()]:[]]]);
 }
 for(const [method,verb]of [['inspectPaired',Get],['startPaired',Post]]){
  routes.push([method,verb,'sessions/:id/paired-analysis/:messageId',
   [Param('id'),Param('messageId'),Query(),...verb===Post?[Body()]:[]]]);
 }
 routes.push(['reviewFulltext',Post,'sessions/:id/trial-fulltext/:messageId/:version',
  [Param('id'),Param('messageId'),Param('version'),Query(),Body()]]);
 routes.push(['studyConditions',Get,'sessions/:id/study-conditions',[Param('id'),Query()]]);
 routes.push(['privateCommandEdit',Patch,'sessions/:id/commands/:commandId',[Param('id'),Param('commandId'),Body()]],['privateCommandCancel',Post,'sessions/:id/commands/:commandId/cancellation',[Param('id'),Param('commandId'),Body()]],['privateCommandResume',Post,'sessions/:id/commands/resumption',[Param('id'),Body()]]);
 // Separate contexts must never silently execute as a different evidence scope.
 routes.push(['designDiagnostic',Post,'sessions/:id/research-design-diagnostics/:jobId',[Param('id'),Param('jobId'),Body()]]);
 routes.push(['searchHistory',Post,'sessions/hub-source/history/search',[Body()]]);
 routes.push(['historyAction',Patch,'sessions/:id/history-action',[Param('id'),Body()]]);
 routes.push(['articleContext',Get,'hub-sources/article-context/:recordId',[Param('recordId'),Query()]]);
 for(const [method,verb,path,params]of routes){
  const original=HubChatController.prototype[method];HubChatController.prototype[method]=async function(...args){try{return await original.apply(this,args);}catch(e){if(e.getStatus)throw e;
   if(e.status===422&&e.code==='ARTICLE_EXCERPT_UNAVAILABLE'&&e.publicMessage)throw new HttpException({code:e.code,message:e.publicMessage},422);
   if(e.status===422&&e.code==='HUB_SKILL_CLARIFICATION'){
    throw new HttpException({code:e.code,message:clarificationMessage(e)},422);
   }
   throw new HttpException({code:e.code??'HUB_CHAT_UNAVAILABLE',message:e.code==='ARTICLE_ORIGINAL_MISSING'?ARTICLE_ORIGINAL_MISSING_MESSAGE:e.status===400?e.message:e.code==='HUB_CHAT_NOT_CONFIGURED'?'科研问答尚未配置，请联系管理员。':e.code==='HUB_CHAT_COMMIT_PENDING'?'前次请求状态待核对，请联系管理员，暂勿重复提交。':e.code==='HUB_CHAT_SESSION_NOT_ADMITTED'?'此历史会话仅供查看，请使用新对话提问。':/^HUB_CHAT_(BUDGET_|SESSION_LIMIT)/.test(e.code??'')?'当前AI使用额度不可用，请联系管理员。':'当前会话或来源暂不可用，请重新核对后重试。'},e.status??503);}};
  const p=HubChatController.prototype;verb(path)(p,method,Object.getOwnPropertyDescriptor(p,method));Req()(p,method,0);params.forEach((d,i)=>d(p,method,i+1));
  if(method==='searchHistory')HttpCode(200)(p,method,Object.getOwnPropertyDescriptor(p,method));
  if(!['status','agents'].includes(method))for(const decorate of [load('common/decorators','RequireStudyGroup')(),load('common/decorators','RequireResearchProject')(),load('common/decorators','RequireStudyGroupMenu')('workbench'),load('common/decorators','RequireStudyGroupPermission')('chat.use')])decorate(p,method,Object.getOwnPropertyDescriptor(p,method));
 }
 return HubChatController;
}
