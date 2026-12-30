import {createDesignFailureEvidence,replayDesignFailure} from './design-failure-evidence.mjs';
import {assertHubAgent} from '../hub-sources/visible-repository.mjs';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {createHubDefaultSkills} from '../ai-agent/default-skills.mjs';
import {loadSkillCatalog,verifySkillSnapshot} from '../ai-agent/skill-catalog.mjs';
import {createSessionSkillRouting,routeReceipt} from '../ai-agent/session-skill-routing.mjs';
import {routeDigest} from '../ai-agent/skill-routing.mjs';
import {DESIGN_MODE,DESIGN_SKILL,DESIGN_POLICY,DESIGN_INSTRUCTION,designMethodHash,designMethods,designFamilies,designRequest,pairedObservation,longitudinalDesignRequest,designFocus,designExamples,acceptDesignOutput} from '../ai-agent/research-design.mjs';
import {normalizeNetworkIntent} from '../ai-agent/network-intent.mjs';
import {isHubConversation} from '../../scripts/hub-agent-contract.mjs';
import {normalizeHubCostCap,readHubModelBudget} from './hub-model-budget.mjs';

const fail=()=>{throw Object.assign(Error('HUB_DESIGN_CONTEXT_CHANGED'),{code:'HUB_DESIGN_CONTEXT_CHANGED',status:409});};
const resources=['protocol-design-workflow.md','clinical-interventional-design.md','observational-and-rwd-design.md'];
export function bindDesignModelBudget(job,request){
 if(!request)return job;
 const cap=normalizeHubCostCap(request.cap);
 if(cap===undefined||job.accountId!==request.user?.accountId||job.tenantId!==request.user?.tenantId||job.sessionId!==request.sid||job.payload?.hubSkillRoute?.decision?.mode!==DESIGN_MODE||!job.payload?.hubDesignExecution)fail();
 return{...job,payload:{...job.payload,hubModelBudget:{schema:'hub-model-budget.v1',maxCostMicroCny:cap}}};
}
export function assertDesignModelBudgetResult(job,cap){
 normalizeHubCostCap(cap);
 if((cap!==undefined||job?.payload?.hubDesignExecution)&&readHubModelBudget(job?.payload)!==cap)throw Object.assign(Error('HUB_MODEL_BUDGET_CONFLICT'),{code:'HUB_MODEL_BUDGET_CONFLICT',status:409});
 return job;
}
function section(text,start,end){const from=text.indexOf(start),to=text.indexOf(end,from+start.length);if(from<0||to<=from)fail();return text.slice(from,to);}
export function createDesignSkillAdapter({config,prisma,load,agentId,routing:providedRouting,revalidate,revalidateRead,storage,keyPath=process.env.HUB_DESIGN_DIAGNOSTIC_KEY_FILE,root=fileURLToPath(new URL('../../',import.meta.url))}){
 root=root instanceof URL?fileURLToPath(root):root;
 const tenantId=config.scope.defaultTenantId;
 const diagnostic=createDesignFailureEvidence({storage,transaction:fn=>prisma.elevated.$transaction(fn),keyPath:keyPath??join(root,'.private/diagnostics/design-failure.key')});
 const ready=(async()=>{
  if(providedRouting)return providedRouting;
  const catalog=await loadSkillCatalog(root),defaults=createHubDefaultSkills({scope:config.scope,tenantId,agentId,catalog,transaction:fn=>prisma.elevated.$transaction(fn),lockAuthorization:async()=>{},resolveEffectiveSkillCatalog:load('agents/effective-skills-policy','resolveEffectiveSkillCatalog')});
  return createSessionSkillRouting({tenantId,agentId,catalog,contextOf:()=>({kind:'hub'}),researchDesignEnabled:true,researchReviewEnabled:true,smartSearchEnabled:true,transaction:(fn,u)=>prisma.withTenantTransaction(u.tenantId,u.studyGroupId,u.researchProjectId,fn),effectiveInTx:defaults.listInTransaction,verifySource:source=>verifySkillSnapshot(root,source)});
 })();ready.catch(()=>{});
 async function method(focused=false){
  if(![false,true,'paired-v2','paired-observation-v1','paired-association-v1'].includes(focused))fail();
  // Reuse only these reviewed method sections; platform/document tool instructions
  // in the upstream package are intentionally outside this read-only adapter.
  const parts=await Promise.all(resources.map(async name=>({path:'references/protocols/'+name,text:await readFile(join(root,'skill',DESIGN_SKILL,'references/protocols',name),'utf8')})));
  const excerpts=[section(parts[0].text,'## 1.','## 2.'),section(parts[1].text,'## 一、','## 三、')+section(parts[1].text,'## 四、','## 五、'),section(parts[2].text,'## 一、','## 五、')];
  // For longitudinal consultations use only the relevant approved sections.
  // The full source files remain hash-bound, including for historical replay.
  if(focused){
   excerpts[1]=section(parts[1].text,'## 四、','## 五、');
   excerpts[2]=section(parts[2].text,'## 二、','## 三、').replace(/\btime zero\b/gi,'时间起点');
  }
  const observation=['paired-observation-v1','paired-association-v1'].includes(focused);
  const concise=focused==='paired-v2'||observation;
  // Keep the schema and source restrictions. Do not prime the model with a
  // catalogue of unrelated classification axes for a single methods question.
  const policy=concise?DESIGN_INSTRUCTION.split('\n').filter((_,i)=>i!==1).join('\n')
   +'\n直接回应提问的配对和比较目标。首选最贴切的设计，options 只列该设计。若只观察前后变化，先解释按人配对的纵向观察如何做，再说明若要归因还缺什么。不要假定随机分配或已有结果。':DESIGN_INSTRUCTION;
  const instruction=policy+'\n装配Skill的方法资源（仅参考设计适配，不执行平台工具）：\n'+parts.map((p,i)=>observation&&i!==2?'':p.path+'\n'+excerpts[i]).filter(Boolean).join('\n')+'\n以本适配器只读范围、固定来源及JSON输出契约为准。';
  return{instruction,instructionHash:routeDigest(instruction),resources:parts.map(p=>({path:p.path,hash:routeDigest(p.text)}))};
 }
 async function mark(payload,focused=payload?.hubDesignExecution?.focused??false){
  const m=await method(focused);return{...payload,hubDesignExecution:{schema:DESIGN_POLICY,...focused&&{focused},methodHash:designMethodHash,instructionHash:m.instructionHash,resources:m.resources}};}
 const own=(u,sid)=>({tenantId,accountId:u.accountId,studyGroupId:u.studyGroupId,researchProjectId:u.researchProjectId,sessionId:sid});
 async function prepareInTx(tx,u,sid,jid,read=false){
  if(u.tenantId!==tenantId)fail();
  const job=await tx.knowledgeChatJob.findFirst({where:{...own(u,sid),id:jid,status:read?'completed':'processing'}});
  if(!job)fail();
  if(!job.payload?.hubDesignExecution){if(job.payload?.hubSkillRoute?.decision?.mode===DESIGN_MODE)fail();return null;}
  const routing=await ready,route=await routing.validateInTx(tx,u,sid,jid,undefined,read),focused=job.payload.hubDesignExecution.focused??false,m=await method(focused),marker={schema:DESIGN_POLICY,...focused&&{focused},methodHash:designMethodHash,instructionHash:m.instructionHash,resources:m.resources};
  if(route.decision.mode!==DESIGN_MODE||route.skill.key!==DESIGN_SKILL||routeDigest(marker)!==routeDigest(job.payload.hubDesignExecution))fail();
  return{...m,marker,route,receipt:routeReceipt(route)};
 }
 async function failedContext(tx,u,sid,jid,meta,data){
  await load('common/worker-publication','lockAuthorizationMutation')(tx,u.tenantId,{includeOfficial:true});
  if(u.tenantId!==tenantId)fail();
  await tx.$executeRawUnsafe("SELECT set_config('app.tenant_id',$1,true),set_config('app.study_group_id',$2,true),set_config('app.research_project_id',$3,true),set_config('app.account_id',$4,true),set_config('app.auth_version',$5,true)",u.tenantId,u.studyGroupId,u.researchProjectId,u.accountId,String(u.authVersion));
  await assertHubAgent({db:tx,tenantId,hubKey:'lingshu-xinyu',principal:u});
  const admin=await tx.account.findFirst({where:{id:u.accountId,tenantId,status:'active',role:'tenant_admin',isTenantAdmin:true,authVersion:u.authVersion}});if(!admin)throw Object.assign(Error('HUB_DIAGNOSTIC_ACCESS_DENIED'),{code:'HUB_DIAGNOSTIC_ACCESS_DENIED',status:403});
  const {sessionId:_sessionId,...owner}=own(u,sid);const session=await tx.session.findFirst({where:{...owner,id:sid,agentId,status:'active',deletedAt:null}});if(!session||!isHubConversation(session.contextKey))fail();
  const job=await tx.knowledgeChatJob.findFirst({where:{...own(u,sid),id:jid,status:'failed'}});if(!job?.payload?.hubDesignExecution||job.assistantMessageId)fail();
  const routing=await ready;await routing.validateFailedInTx(tx,u,sid,jid);const marker=(await mark(job.payload)).hubDesignExecution;if(routeDigest(marker)!==routeDigest(job.payload.hubDesignExecution))fail();
  if(data){if(routeDigest(data.marker)!==routeDigest(marker)||routeDigest(data.sources)!==meta.sourceHash)fail();if(data.sources.length)await revalidate(u,data.sources,tx);designExamples(data.sources,data.examples.map(e=>e.text));return job.text;}
 }
 const transaction=(u,fn)=>load('knowledge/retrieval.service','withCurrentKnowledgeRead')(prisma,u,fn);
 return{ready,prepareInTx,
  async captureFailure(turn,response,error,verify){
   const {user,sessionId,jobId}=turn;
   return diagnostic.capture({user,sessionId,jobId,attemptId:routeDigest(turn.execution.claim),data:{raw:response.text,error:error.message,examples:turn.designInput.examples,sources:turn.sources,marker:turn.design.marker,input:turn.modelInput,openCode:turn.openCodeEvidence,usage:response.usage},check:async tx=>{
    await load('common/worker-publication','lockAuthorizationMutation')(tx,user.tenantId,{includeOfficial:true});
    await load('common/worker-claim','assertLiveClaim')(tx,config.scope,turn.execution.claim);
    await load('common/worker-authorization','assertWorkerAuthorized')(tx,config.scope,turn.execution.claim,{toolKeys:['knowledge.search']});await verify(tx);
   }});
  },
  async diagnose(u,sid,jid,body){
   try{
   if(!body||Object.keys(body).some(k=>!['includeField','purgeExpired'].includes(k))||body.includeField!==undefined&&typeof body.includeField!=='boolean'||body.purgeExpired!==undefined&&typeof body.purgeExpired!=='boolean')fail();
   const args={user:u,sessionId:sid,jobId:jid,check:(tx,m,d)=>failedContext(tx,u,sid,jid,m,d)};
   if(body.purgeExpired){if(body.includeField)fail();return diagnostic.purge(args);}
   const {data,meta,question}=await diagnostic.read(args);return{...replayDesignFailure(data,acceptDesignOutput,{question,includeField:body.includeField===true}),expiresAt:meta.expiresAt};
   }catch(e){if(e.code?.startsWith('HUB_DIAGNOSTIC_'))throw e;const status=e.status??e.getStatus?.();throw Object.assign(Error(status===403?'HUB_DIAGNOSTIC_ACCESS_DENIED':'HUB_DIAGNOSTIC_CONTEXT_CHANGED'),{code:status===403?'HUB_DIAGNOSTIC_ACCESS_DENIED':'HUB_DIAGNOSTIC_CONTEXT_CHANGED',status:status===403?403:409});}
  },
  async bindPending(job){if(job.payload?.hubSkillRoute?.decision?.mode!==DESIGN_MODE)return job;return{...job,payload:await mark(job.payload)};},
  async stageInTx(tx,u,result,input){
   const job=await tx.knowledgeChatJob.findFirst({where:{id:result.id,tenantId,accountId:u.accountId}});
   if(!job)fail();
   const session=await tx.session.findFirst({where:{id:job.sessionId,tenantId,accountId:u.accountId,studyGroupId:u.studyGroupId,researchProjectId:u.researchProjectId,agentId,status:'active',deletedAt:null}});
   if(!session)fail();
   if(!isHubConversation(session.contextKey)||!designRequest(job.text)||job.payload?.hubPrivateSelection||job.payload?.hubMediaSelection||job.payload?.hubResearchDataSelection)return;
   if(result.idempotent){
    // Native duplicate recovery must continue to return historical jobs unchanged.
    if(!job.payload?.hubDesignExecution)return;
    const expected=(await mark(job.payload)).hubDesignExecution;
    if(job.payload.hubSkillRoute?.decision?.mode!==DESIGN_MODE||job.payload.hubSkillRoute?.inputHash!==routeDigest(job.text.trim())||routeDigest(expected)!==routeDigest(job.payload.hubDesignExecution))fail();return;
   }
   if(job.status!=='queued'||job.attempts!==0)fail();
   let pending=job;
   if(longitudinalDesignRequest(job.text)){
    if(job.payload?.kbIds?.length||job.payload?.attachments?.length||input?.kbIds?.length||job.payload?.hubSkillRoute)fail();
    pending={...job,payload:{...job.payload,requestedNetworkEnabled:normalizeNetworkIntent(input?.networkIntent).enabled,networkIntent:normalizeNetworkIntent()}};
   }
   const routing=await ready,payload=await mark(await routing.stagePendingInTx(tx,u,pending),pairedObservation(job.text)?'paired-observation-v1':longitudinalDesignRequest(job.text)?'paired-v2':false);
   if(payload.hubSkillRoute.decision.mode!==DESIGN_MODE)fail();
   const changed=await tx.knowledgeChatJob.updateMany({where:{id:job.id,...own(u,job.sessionId),status:'queued',attempts:0,payload:{equals:job.payload}},data:{payload}});if(changed.count!==1)fail();
  },
  prepare:(u,sid,jid,tx,read=false)=>tx?prepareInTx(tx,u,sid,jid,read):transaction(u,db=>prepareInTx(db,u,sid,jid,read)),
  input(prepared,question,retrieval){
   if(prepared?.marker?.methodHash!==designMethodHash||typeof question!=='string'||prepared.route?.inputHash!==routeDigest(question.trim()))fail();
   const examples=designExamples(retrieval.meta.sources,retrieval.meta.sourceTexts);
   const decision=prepared.route.decision;
   const originalQuestion=decision?.previousJobId?decision.anchorQuestion:undefined;
   const focus=designFocus(question,originalQuestion);
   const observation=['paired-observation-v1','paired-association-v1'].includes(prepared.marker.focused);
   const concise=prepared.marker.focused==='paired-v2'||observation;
   if(concise&&!focus)fail();
   const families=concise?Object.fromEntries((observation?['cohort']:['cohort','nonrandomized','randomized']).map(k=>[k,{label:designFamilies[k].label,methods:designFamilies[k].methods}])):designFamilies;
   return{examples,messages:[{role:'system',content:prepared.instruction},{role:'user',content:JSON.stringify({question,originalQuestion,mode:'design_fit',methodHash:designMethodHash,designFamilies:families,methods:prepared.marker.focused?designMethods.filter(m=>observation?m.id==='M6':!concise||['M1','M2','M5','M6'].includes(m.id)).map(({id,note})=>({id,note})):designMethods,examples,focus,scope:observation?'固定资料只支持方法建议，不联网、不计算。仅讨论按人配对的观察变化，先回答测量与质控。不预设分组或疗效，不增加人数与数值。方法编号仅放入 methodIds。':'固定方法规则与当前获准选段；未匹配资料不代表领域缺乏研究；不执行联网或数值计算。比较设计沿用题设的对象和指标，所有字段均称“组间”或“各组”，避免复述组数。用“相同”“共同”“核对可比性”等定性措辞，随访起始点写作“时间起点”，不写英文数词。题设未提供分组时请列为待确认。只说明方法、混杂与局限，不新增分组、人数、次数、比例或结果，不写数词、序号或文献代号。方法编号仅放入 methodIds。'})}]};
  },
  accept:acceptDesignOutput,
  provenance(prepared,input,accepted){return{schema:DESIGN_POLICY,skill:prepared.receipt,marker:prepared.marker,examples:input.examples,methodology:accepted.methodology,validation:accepted.validation};},
  async project(u,session,messages){return Promise.all(messages.map(async m=>{
   const receipt=m.meta?.provenance?.hubResearchDesign;if(m.role!=='assistant'||!receipt)return m;
   try{
    const p=m.meta.provenance;
    const prepared=await transaction(u,async tx=>{
     const job=await tx.knowledgeChatJob.findFirst({where:{...own(u,session.id),assistantMessageId:m.id,status:'completed'}});if(!job)fail();
     const prepared=await prepareInTx(tx,u,session.id,job.id,true);
     // Readback runs as the application role; publication-only row locks
     // require write grants that must never be added for a history read.
     if(p.hubSources?.length){if(typeof revalidateRead!=='function')fail();await revalidateRead(u,p.hubSources,tx);}return prepared;
    });
    if(!prepared||routeDigest(receipt.skill)!==routeDigest(prepared.receipt)||routeDigest(receipt.marker)!==routeDigest(prepared.marker)||receipt.validation?.outputHash!==hashText(m.content)||receipt.validation?.methodHash!==designMethodHash||!Array.isArray(receipt.methodology)||routeDigest(receipt.methodology)!==routeDigest(designMethods.filter(ref=>receipt.validation.methodIds.includes(ref.id)))||p.hubOpenCode?.runtime!=='hub-opencode'||p.hubOpenCode?.completionMode!=='persisted-final'||p.hubOpenCode?.providerCalls!==1)fail();
    designExamples(p.hubSources,receipt.examples.map(e=>e.text));
    return{...m,meta:{...m.meta,sourceStatus:'current'}};
   }catch{return{...m,content:'此回答的资料、方法版本或访问授权已变化，当前无法交付。请重新核对后提问。',meta:{sourceStatus:'restricted'}};}
  }));},
 };
}
// Output hashes use the same JSON-string hash as the method/output contract.
const hashText=routeDigest;
