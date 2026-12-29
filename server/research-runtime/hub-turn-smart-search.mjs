import {reviewPapers} from '../ai-agent/review-papers.mjs';
import {reviewFollowup} from '../ai-agent/research-review-route.mjs';
import {longitudinalDesignRequest} from '../ai-agent/research-design.mjs';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {isHubConversation} from '../../scripts/hub-agent-contract.mjs';
import {normalizeNetworkIntent,effectiveNetworkIntent} from '../ai-agent/network-intent.mjs';
import {createSmartSearchSession} from '../ai-agent/smart-search-session.mjs';
import {routeDigest,routeSkillTask} from '../ai-agent/skill-routing.mjs';
import {routeReceipt} from '../ai-agent/session-skill-routing.mjs';
import {modelTokenBound} from '../ai-agent/smart-search-runtime.mjs';
import {assertHubDispatchUnused,readHubModelBudget} from './hub-model-budget.mjs';

const mode='hub-smart-search';
function fail(code='HUB_WEB_CONTEXT_CHANGED',status=409,publicMessage){
 throw Object.assign(Error(code),{code,status,publicMessage});
}
const owner=u=>({tenantId:u.tenantId,studyGroupId:u.studyGroupId,researchProjectId:u.researchProjectId,accountId:u.accountId});
const isWeb=payload=>payload?.hubSkillRoute?.decision?.mode===mode;
function checkPublicJob(payload){
 if(payload.attachments?.length||payload.kbIds?.length||payload.hubDesignExecution||
    ['Private','Media','ResearchData'].some(kind=>payload['hub'+kind+'Selection']||payload['hub'+kind+'Evidence']))fail();
 if(readHubModelBudget(payload)!==undefined)fail('HUB_SMART_COST_CAP_UNSUPPORTED',422,'智能搜索暂不支持指定单次费用上限，本次未执行。');
}

// The native queue owns message creation and replay. Bind web intent in the
// same transaction; a replay may never upgrade an offline job to a web search.
export function createSmartSearchAdapter({config,prisma,load,researchDesign,run,runReview}){
 const tenantId=config.scope.defaultTenantId;
 const transaction=(fn,u)=>prisma.withTenantTransaction(u.tenantId,u.studyGroupId,u.researchProjectId,fn);
 const service=createSmartSearchSession({
  root:fileURLToPath(new URL('../../',import.meta.url)),tenantId,transaction,run,runReview,
  routing:{
   validateInTx:async(...args)=>(await researchDesign.ready).validateInTx(...args),
   checkReviewRead:async(tx,user,sid,job)=>{
    checkPublicJob(job.payload);
    return (await researchDesign.ready).checkReviewRead(tx,user,sid,job);
   },
   assertNetwork:async(...args)=>(await researchDesign.ready).assertNetwork(...args),
  },
  executionCurrent:(turn,tx)=>tx?load('common/worker-claim','assertLiveClaim')(tx,config.scope,turn.execution.claim):turn.assertExecution(),
 });
 return{
  async stageInTx(tx,user,result,input){
   const intent=normalizeNetworkIntent(input.networkIntent);
   const enabled=effectiveNetworkIntent(intent,input.text).enabled;
   // The search toggle permits network use, it does not require a search.
   // Preserve the requested setting on the design job for duplicate checks.
   if(!result.idempotent&&longitudinalDesignRequest(input.text))return false;
   if(result.idempotent){
    if(result.payload?.hubDesignExecution&&typeof result.payload.requestedNetworkEnabled==='boolean'){
     if(isWeb(result.payload)||result.payload.requestedNetworkEnabled!==intent.enabled||normalizeNetworkIntent(result.payload.networkIntent).enabled)fail('KNOWLEDGE_REQUEST_KEY_CONFLICT');
     return false;
    }
    if(normalizeNetworkIntent(result.payload?.networkIntent).enabled!==(isWeb(result.payload)?intent.enabled:enabled))fail('KNOWLEDGE_REQUEST_KEY_CONFLICT');
    return isWeb(result.payload);
   }
   const where={...owner(user),sessionId:result.sessionId};
   if(!enabled){
    // Only follow-ups to a previously delivered web answer can use a frozen snapshot.
    if(!reviewFollowup(input.text)&&!/^(?:继续|再详细|展开|接着说)|上述|上轮|这些|第.{0,3}篇|第.{0,3}(?:条|个).{0,5}(?:来源|资料|网页|文献)/.test(input.text.trim()))return false;
    const last=await tx.knowledgeChatJob.findFirst({where:{...where,status:'completed'},orderBy:[{createdAt:'desc'},{id:'desc'}],select:{id:true,payload:true}});
    if(!isWeb(last?.payload)||routeSkillTask({context:{kind:'hub'},text:input.text,networkIntent:intent,smartSearchEnabled:true,researchReviewEnabled:true,researchDesignEnabled:true,previous:{...last.payload.hubSkillRoute.decision,jobId:last.id}}).mode!==mode)return false;
   }
   const session=await tx.session.findFirst({where:{...owner(user),id:result.sessionId,status:'active',deletedAt:null}});
   if(!session||!isHubConversation(session.contextKey)||user.tenantId!==tenantId)fail();
   const pending={...where,id:result.id,status:'queued',attempts:0};
   const job=await tx.knowledgeChatJob.findFirst({where:pending});
   if(!job||job.text!==input.text.trim()||job.requestKey!==input.requestKey)fail();
   checkPublicJob(job.payload);
   const routing=await researchDesign.ready;
   const payload=await routing.stagePendingInTx(tx,user,{...job,payload:{...job.payload,networkIntent:intent}});
   if(!isWeb(payload))fail('HUB_SKILL_CLARIFICATION',422,'请明确要搜索的公开主题或需要读取的公开网页。');
   const changed=await tx.knowledgeChatJob.updateMany({where:{...pending,payload:{equals:job.payload}},data:{payload}});
   if(changed.count!==1)fail();
   return true;
  },
  async prepare(turn){
   const job=await transaction(tx=>tx.knowledgeChatJob.findFirst({where:{...owner(turn.user),sessionId:turn.sessionId,id:turn.jobId,status:'processing'}}),turn.user);
   if(!job)fail();
   if(!isWeb(job.payload)){
    if(job.payload?.networkIntent?.enabled||job.payload?.hubWebContext||job.payload?.hubWebEvidence)fail();
    return;
   }
   checkPublicJob(job.payload);
   if(job.payload.hubWebEvidence||job.text!==turn.text||job.requestKey!==turn.options.requestKey||job.userMessageId!==turn.options.existingUserMessageId)fail();
   turn.query=job.text;
   turn.skillRoute=job.payload.hubSkillRoute;
   turn.web=await service.prepare(turn);
   if(turn.web.networkEnabled&&!effectiveNetworkIntent(job.payload.networkIntent,job.text).enabled)fail();
  },
  verify:(turn,tx)=>tx?service.validateInTx(tx,turn):service.validate(turn),
  projectPapers:service.projectPapers,
  readReview:service.readReview,
  readDiscovery:service.readDiscovery,
  execute:service.execute,
  provenance:service.provenance,
  async project(user,session,messages,includePapers=false){
   if(!messages.some(m=>m.meta?.provenance?.webEvidence))return messages;
   const ids=messages.filter(m=>m.role==='user').map(m=>m.id);
   if(ids.length){
    const jobs=await transaction(tx=>tx.knowledgeChatJob.findMany({where:{...owner(user),sessionId:session.id,userMessageId:{in:ids},payload:{path:['networkIntent','enabled'],equals:true}},select:{userMessageId:true}}),user);
    const marked=new Set(jobs.map(j=>j.userMessageId));
    messages=messages.map(m=>marked.has(m.id)?{...m,meta:{...m.meta,hubCommand:{...m.meta?.hubCommand,networkIntent:{enabled:true}}}}:m);
   }
   // Never fan an entire page out into simultaneous DB transactions.
   const routing=await researchDesign.ready,checked=[];
   for(let i=0;i<messages.length;i+=4){
    const routed=await routing.project(user,session,messages.slice(i,i+4));
    checked.push(...await service.project(user,session,routed));
   }
   // Withheld proposals, runtime paths, raw traces and page bodies stay server-side.
   return checked.map(m=>{
    const p=m.meta?.provenance;
    if(!p?.webEvidence)return m;
    const sources=p.webEvidence.sources.map(({id,url,title,coverage,retrievedAt,scope,doi,pmid,date,sourceName})=>({id,url,title,coverage,retrievedAt,...scope&&{scope},...sourceName&&{sourceName,doi,pmid,date}}));
    const tools=p.webEvidence.tools.map(({tool,status,requestedUrl,at,query,provider})=>({tool,status,requestedUrl,at,...provider==='web_fetch_exa'&&{provider},...tool==='hub_public_websearch'&&{query}}));
    const items=includePapers&&m.meta.sourceStatus==='snapshot'&&p.webOutput.review&&!p.webOutput.review.frozen
     ?reviewPapers(p.webEvidence.sources):[];
    return{...m,meta:{...m.meta,...items.length&&{literature:{items,partial:p.webOutput.review.counts?.some(r=>r.status!=='complete')===true}},sourceStatus:'snapshot',provenance:{mode,answerScope:p.answerScope,webOutput:{status:p.webOutput.status,...p.webEvidence.runtime?.reviewHash&&{review:p.webOutput.review,version:p.webEvidence.hash}},webEvidence:{sources,tools}}}};
   });
  },
 };
}

// Allow the next step only after every prior request from this exact live
// execution has a committed success receipt. A fresh/reclaimed job starts at 0.
export async function beforeSmartDispatch(tx,turn){
 const previous=turn.webCompletedCalls??0;
 if(!previous)return assertHubDispatchUnused(tx,turn);
 const {binding}=turn.tokenExecution;
 const rows=await tx.auditLog.findMany({where:{tenantId:turn.user.tenantId,accountId:turn.user.accountId,action:{in:['hub.token.attempt.started','hub.token.attempt.completed','hub.token.attempt.unknown']},meta:{path:['jobId'],equals:turn.jobId}},select:{action:true,meta:true},take:11});
 const ids=action=>new Set(rows.filter(r=>r.action===action).map(r=>r.meta.attemptId));
 const starts=ids('hub.token.attempt.started'),ends=ids('hub.token.attempt.completed');
 if(previous>=5||rows.length!==previous*2||starts.size!==previous||ends.size!==previous||[...starts].some(id=>!id||!ends.has(id))||
   rows.some(({meta,action})=>Object.entries(binding).some(([k,v])=>meta[k]!==v)||meta.model!=='deepseek-v4-pro'||action==='hub.token.attempt.completed'&&meta.httpStatus!==200))fail('HUB_MODEL_ALREADY_DISPATCHED');
}

export async function runSmartTurn({turn,ctx,context,load,smartSearch,provider,modelExecution,accounted,verify,readBudget}){
 if(!accounted||!turn.tokenExecution||typeof modelExecution!=='function'||await readBudget(turn.user,turn.sessionId,turn.execution.claim)!==undefined)fail();
 const model={...ctx.model,maxTokens:Math.min(ctx.model.maxTokens??4096,2048),fallbacks:undefined};
 if(model.provider!=='deepseek'||model.model!=='deepseek-v4-pro'||!Number.isSafeInteger(model.maxTokens)||model.maxTokens<1)fail('HUB_MODEL_ROUTE_INVALID');
 const tokenBudget=Math.min(Number(turn.tokenExecution.reservedTokens),32768);
 const usage=new(load('orchestrator/usage-accumulator','UsageAccumulator'))(ctx.onProviderUsage);
 const dataBoundary=load('orchestrator/model-data-boundary','enforceModelDataBoundary');
 const numericBoundary=load('orchestrator/model-numeric-boundary','enforceModelNumericBoundary');
 turn.signal=ctx.abortSignal??turn.options.signal;
 ctx.onKnowledgeToolUse?.(['knowledge.search']);
 let used=0;
 const response=await smartSearch.execute(turn,{
  tokenBudget,recordUsage:r=>usage.addDeepseek(r.usage,r.route),
  filterText:(text,sources)=>numericBoundary(dataBoundary(text).text,sources.map(s=>s.text)).text,
  // The loopback OpenCode callback runs in its own async context. Re-bind
  // this turn before opening the guarded provider and billing transaction.
  providerCall:(messages,tools)=>context.run(turn,async()=>{
   if(!Number.isSafeInteger(tokenBudget)||used+modelTokenBound(messages,tools)>tokenBudget)fail('SMART_RESERVATION_LIMIT');
   const hash=routeDigest({messages,tools});
   let sent=false,finish;
   const result=await modelExecution({...turn.user,sessionId:turn.sessionId,jobId:turn.jobId,requestKey:turn.options.requestKey,assertExecution:turn.assertExecution,dispatch:accounted.dispatch,
    validateRequest(url,body){
     if(sent||String(url)!=='https://api.deepseek.com/chat/completions'||body?.model!==model.model||body.max_tokens!==model.maxTokens||body.thinking?.type!=='disabled'||
       routeDigest({messages:body.messages,tools:body.tools??[]})!==hash||
       (tools.length?body.tool_choice!=='auto'||body.response_format!==undefined:body.tools!==undefined||body.response_format?.type!=='json_object'))fail('HUB_MODEL_INPUT_CHANGED');
     sent=true;
    },
    async observeResponse(r){try{finish=(await r.clone().json()).choices?.[0]?.finish_reason;}catch{}},
   },()=>tools.length?provider.chatWithTools(messages,model,tools,{signal:turn.signal}):provider.chat(messages,model,{signal:turn.signal,jsonMode:true}));
   if(!sent||result.usedMock!==false||!result.usage||!['stop','tool_calls'].includes(finish))fail(finish==='length'?'HUB_MODEL_TRUNCATED':'SMART_PROVIDER_UNKNOWN');
   used+=result.usage.totalTokens;
   if(!Number.isSafeInteger(used)||used>tokenBudget||result.usage.completionTokens>model.maxTokens)fail('SMART_RESERVATION_LIMIT');
   turn.webCompletedCalls=(turn.webCompletedCalls??0)+1;
   return tools.length?result:{...result,content:result.text,toolCalls:[]};
  }),
 });
 await verify(turn);
 const evidence=turn.webEvidence;
 if(!evidence||evidence.runtime.runtime!=='hub-opencode'||!turn.webCompletedCalls||evidence.runtime.providerCalls!==turn.webCompletedCalls||
    !isDeepStrictEqual(evidence.tools,response.tools)||turn.web.networkEnabled!==Boolean(evidence.tools.length))fail();
 const provenance={runtime:'hub-opencode',mode,hubSkillRoute:routeReceipt(turn.skillRoute),...smartSearch.provenance(turn,response.text)};
 return{finalText:response.text,events:[{phase:'final',role:'assistant',content:response.text}],usedMock:false,providerOutcome:'known',usage:usage.toRunUsage(),uiBlocks:[],provenance};
}
