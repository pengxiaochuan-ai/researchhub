import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {createHubDefaultSkills} from '../ai-agent/default-skills.mjs';
import {loadSkillCatalog,verifySkillSnapshot} from '../ai-agent/skill-catalog.mjs';
import {createSessionSkillRouting,routeReceipt} from '../ai-agent/session-skill-routing.mjs';
import {routeDigest} from '../ai-agent/skill-routing.mjs';
import {DESIGN_MODE,DESIGN_SKILL,DESIGN_POLICY,DESIGN_INSTRUCTION,designMethodHash,designMethods,designFamilies,designRequest,designExamples,acceptDesignOutput} from '../ai-agent/research-design.mjs';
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
export function createDesignSkillAdapter({config,prisma,load,agentId,routing:providedRouting,revalidate,root=fileURLToPath(new URL('../../',import.meta.url))}){
 root=root instanceof URL?fileURLToPath(root):root;
 const tenantId=config.scope.defaultTenantId;
 const ready=(async()=>{
  if(providedRouting)return providedRouting;
  const catalog=await loadSkillCatalog(root),defaults=createHubDefaultSkills({scope:config.scope,tenantId,agentId,catalog,transaction:fn=>prisma.elevated.$transaction(fn),lockAuthorization:async()=>{},resolveEffectiveSkillCatalog:load('agents/effective-skills-policy','resolveEffectiveSkillCatalog')});
  return createSessionSkillRouting({tenantId,agentId,catalog,contextOf:()=>({kind:'hub'}),researchDesignEnabled:true,smartSearchEnabled:true,transaction:(fn,u)=>prisma.withTenantTransaction(u.tenantId,u.studyGroupId,u.researchProjectId,fn),effectiveInTx:defaults.listInTransaction,verifySource:source=>verifySkillSnapshot(root,source)});
 })();ready.catch(()=>{});
 async function method(){
  // Reuse only these reviewed method sections; platform/document tool instructions
  // in the upstream package are intentionally outside this read-only adapter.
  const parts=await Promise.all(resources.map(async name=>({path:'references/protocols/'+name,text:await readFile(join(root,'skill',DESIGN_SKILL,'references/protocols',name),'utf8')})));
  const excerpts=[section(parts[0].text,'## 1.','## 2.'),section(parts[1].text,'## 一、','## 三、')+section(parts[1].text,'## 四、','## 五、'),section(parts[2].text,'## 一、','## 五、')];
  const instruction=DESIGN_INSTRUCTION+'\n装配Skill的方法资源（仅参考设计适配，不执行平台工具）：\n'+parts.map((p,i)=>p.path+'\n'+excerpts[i]).join('\n')+'\n以本适配器只读范围、固定来源及JSON输出契约为准。';
  return{instruction,instructionHash:routeDigest(instruction),resources:parts.map(p=>({path:p.path,hash:routeDigest(p.text)}))};
 }
 async function mark(payload){const m=await method();return{...payload,hubDesignExecution:{schema:DESIGN_POLICY,methodHash:designMethodHash,instructionHash:m.instructionHash,resources:m.resources}};}
 const own=(u,sid)=>({tenantId,accountId:u.accountId,studyGroupId:u.studyGroupId,researchProjectId:u.researchProjectId,sessionId:sid});
 async function prepareInTx(tx,u,sid,jid,read=false){
  if(u.tenantId!==tenantId)fail();
  const job=await tx.knowledgeChatJob.findFirst({where:{...own(u,sid),id:jid,status:read?'completed':'processing'}});
  if(!job)fail();
  if(!job.payload?.hubDesignExecution){if(job.payload?.hubSkillRoute?.decision?.mode===DESIGN_MODE)fail();return null;}
  const routing=await ready,route=await routing.validateInTx(tx,u,sid,jid,undefined,read),m=await method(),marker={schema:DESIGN_POLICY,methodHash:designMethodHash,instructionHash:m.instructionHash,resources:m.resources};
  if(route.decision.mode!==DESIGN_MODE||route.skill.key!==DESIGN_SKILL||routeDigest(marker)!==routeDigest(job.payload.hubDesignExecution))fail();
  return{...m,marker,route,receipt:routeReceipt(route)};
 }
 const transaction=(u,fn)=>load('knowledge/retrieval.service','withCurrentKnowledgeRead')(prisma,u,fn);
 return{ready,prepareInTx,
  async bindPending(job){if(job.payload?.hubSkillRoute?.decision?.mode!==DESIGN_MODE)return job;return{...job,payload:await mark(job.payload)};},
  async stageInTx(tx,u,result){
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
   const routing=await ready,payload=await mark(await routing.stagePendingInTx(tx,u,job));
   if(payload.hubSkillRoute.decision.mode!==DESIGN_MODE)fail();
   const changed=await tx.knowledgeChatJob.updateMany({where:{id:job.id,...own(u,job.sessionId),status:'queued',attempts:0,payload:{equals:job.payload}},data:{payload}});if(changed.count!==1)fail();
  },
  prepare:(u,sid,jid,tx,read=false)=>tx?prepareInTx(tx,u,sid,jid,read):transaction(u,db=>prepareInTx(db,u,sid,jid,read)),
  input(prepared,question,retrieval){
   if(prepared?.marker?.methodHash!==designMethodHash)fail();
   const examples=designExamples(retrieval.meta.sources,retrieval.meta.sourceTexts);
   return{examples,messages:[{role:'system',content:prepared.instruction},{role:'user',content:JSON.stringify({question,mode:'design_fit',methodHash:designMethodHash,designFamilies,methods:designMethods,examples,scope:'固定方法规则与当前获准选段；未匹配资料不代表领域缺乏研究；不执行联网或数值计算'})}]};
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
     if(p.hubSources?.length){if(typeof revalidate!=='function')fail();await revalidate(u,p.hubSources,tx);}return prepared;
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
