import{createHash}from'node:crypto';
import{fileURLToPath}from'node:url';import{readFile}from'node:fs/promises';import{join}from'node:path';
import{createHubDefaultSkills}from'../ai-agent/default-skills.mjs';import{loadSkillCatalog,verifySkillSnapshot}from'../ai-agent/skill-catalog.mjs';import{createSessionSkillRouting,routeReceipt}from'../ai-agent/session-skill-routing.mjs';import{routeDigest}from'../ai-agent/skill-routing.mjs';
export const ARTICLE_SKILL_EXECUTION='hub-article-skill.v1';
import {isTranslationPolicy} from '../../src/article-translation-policy.js';
import {TRANSLATION_MODE,translationInstruction} from '../../scripts/article-translation.mjs';
import {excerptVersion,tableVersion} from '../hub-sources/article-excerpts.mjs';
const modern=['rh-article-response.v6','rh-article-response.v7','rh-article-response.v8','rh-article-response.v9','rh-article-response.v10','rh-article-response.v11','rh-article-response.v12'];
export function assertArticleExecutionJob(job){
 const payload=job?.payload??{},pack=payload.articleEvidence,marker=payload.hubArticleExecution;
 const version=pack?.policyVersion,policy=payload.articleResponsePolicy,route=payload.hubSkillRoute;
 if(!marker&&!['rh-article-evidence-v3','rh-article-evidence-v4',excerptVersion,tableVersion].includes(version)&&
    !isTranslationPolicy(policy)&&!['rh-article-response.v5',...modern].includes(policy))return;
 const selection=pack?.coverage?.selection,text=job?.text?.trim();
 const translation=selection?.intent==='translation';
 const compatible=version==='rh-article-evidence-v3'&&policy==='rh-article-response.v5'||
  version==='rh-article-evidence-v4'&&modern.includes(policy)||
  [excerptVersion,tableVersion].includes(version)&&(translation?version===excerptVersion&&isTranslationPolicy(policy)&&route?.decision?.mode===TRANSLATION_MODE:
   policy==='rh-article-response.v12'&&route?.decision?.mode==='existing-fixed-article');
 if(!marker||marker.schema!==ARTICLE_SKILL_EXECUTION||!/^[a-f0-9]{64}$/.test(marker.instructionHash??'')||!route||!compatible||
    !text||selection?.question!==text||selection?.questionHash!==createHash('sha256').update(text).digest('hex'))throw Error('HUB_SKILL_ROUTE_CHANGED');
}
export function assertArticleSkillReceipt(receipt,expected,pack){
 if(!expected){if(receipt)throw Error('HUB_SKILL_ROUTE_CHANGED');return;}
 const runtime=receipt?.runtimeEvidence;
 if(receipt?.schema!==ARTICLE_SKILL_EXECUTION||routeDigest(receipt.skill)!==routeDigest(expected.receipt)||receipt.instructionHash!==expected.instructionHash||receipt.tool!=='hub_article_evidence'||receipt.packHash!==pack.packHash||routeDigest(receipt.selection)!==routeDigest(pack.coverage.selection)||runtime?.runtime!=='hub-opencode'||runtime.providerCalls!==1||!/^[-A-Za-z0-9_]{1,160}$/.test(runtime.sessionId??'')||!['promptHash','responseHash'].every(k=>/^[a-f0-9]{64}$/.test(runtime[k]??'')))throw Error('HUB_SKILL_ROUTE_CHANGED');
}
export function createArticleSkillAdapter({config,prisma,load,agentId,root=fileURLToPath(new URL('../../',import.meta.url))}){
 // Callers hold native current-read/publication authorization locks. Native
 // current-read uses the same authorization-mutation transaction; re-entering
 // official locking during publication would invert lock order.
 const ready=(async()=>{const catalog=await loadSkillCatalog(root);const defaults=createHubDefaultSkills({scope:config.scope,tenantId:config.scope.defaultTenantId,agentId,catalog,transaction:fn=>prisma.elevated.$transaction(fn),lockAuthorization:async()=>{},resolveEffectiveSkillCatalog:load('agents/effective-skills-policy','resolveEffectiveSkillCatalog')});
 return createSessionSkillRouting({tenantId:config.scope.defaultTenantId,agentId,catalog,contextOf:()=>({kind:'article'}),transaction:(fn,u)=>prisma.withTenantTransaction(u.tenantId,u.studyGroupId,u.researchProjectId,fn),effectiveInTx:defaults.listInTransaction,verifySource:source=>verifySkillSnapshot(root,source)});})();
 // Keep assembly synchronous for existing callers; failures surface at admission.
 ready.catch(()=>{});
 const instructionHash=(mode,instruction)=>routeDigest(mode===TRANSLATION_MODE?[instruction,translationInstruction]:instruction);
 async function method(mode){
  if(mode===TRANSLATION_MODE)return '只处理已授权论文的本次选段，不调用其他工具，不使用其他材料。';
  const source=await readFile(join(root,'skill/doubao-medical-literature-interpretation/SKILL.md'),'utf8'),start=source.indexOf('## 5.'),end=source.indexOf('## 6.',start);if(start<0||end<=start)throw Error('HUB_SKILL_SOURCE_CHANGED');return source.slice(start,end)+'\n【Hub单篇执行适配】仅使用本轮固定原文证据；本任务不创建外部文档、白板、共享或发布。不执行原文件中的平台工具。按问题选取的方法、结果、表格与局限分别核对；只解释所选证据，不能推断未选原文不存在。比较对象、结局方向、来源数值与解释分开。排名不等于效应量或证据确定性；不可把间接比较解释为确定临床优效。系统综述与原试验层级分开，综述不自行给出原文未报告的推荐强度。数值只通过numericFactIds绑定的原文事实展示，text不复述样本量、评分或效应量，不新计算。对结果问题：结论先直接回答比较对象/主要结局及证据强度；依据说明直接/间接比较和出处；局限保留作者报告和无法核对项；参考价值给研究设计建议。禁止用整段英文代替中文解释。返回规定JSON，不要调用其他工具。';}
 return{ready,root,assertReceipt:assertArticleSkillReceipt,async bindInTx(tx,u,job){const routing=await ready,payload=await routing.stagePendingInTx(tx,u,job);const mode=payload.hubSkillRoute?.decision?.mode;
 if(mode!==(isTranslationPolicy(job.payload.articleResponsePolicy)?TRANSLATION_MODE:'existing-fixed-article'))throw Error('HUB_SKILL_RUNTIME_UNAVAILABLE');
 const instruction=await method(mode);return{...payload,hubArticleExecution:{schema:ARTICLE_SKILL_EXECUTION,instructionHash:instructionHash(mode,instruction)}};},
 async prepareInTx(tx,u,job,read=false){assertArticleExecutionJob(job);if(!job.payload?.hubArticleExecution)return null;if(job.payload.hubArticleExecution.schema!==ARTICLE_SKILL_EXECUTION)throw Error('HUB_SKILL_ROUTE_CHANGED');const routing=await ready,route=await routing.validateInTx(tx,u,job.sessionId,job.id,undefined,read),instruction=await method(route.decision.mode);if(instructionHash(route.decision.mode,instruction)!==job.payload.hubArticleExecution.instructionHash)throw Error('HUB_SKILL_SOURCE_CHANGED');return{route,instruction,instructionHash:instructionHash(route.decision.mode,instruction),receipt:routeReceipt(route)};}};
}
