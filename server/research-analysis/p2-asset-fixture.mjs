// Called only inside the paired synthetic fixture's rollback transaction.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {authorizeBusinessAssetStudy} from '../research-assets/business-access.mjs';
import {createBusinessAssetSources} from '../research-assets/business-sources.mjs';
import {createPrivatePlanReader} from '../research-assets/private-plan-citation.mjs';
import {createReportSourceService} from '../research-assets/report-source-service.mjs';
import {assertVerifiedReportSource,readCurrentReportSource} from '../research-assets/report-source.mjs';
import {createAssetGovernance,validateAssetGovernance} from '../../scripts/local-research-assets-governance.mjs';
import {loadCatalogRecords} from '../../scripts/local-research-assets-catalog-read.mjs';
import {setContext} from '../research-studies/repository.mjs';

import {createMaterialAiBasisService,createMaterialReportReader} from '../research-assets/material-ai-basis.mjs';
import {createBusinessReportAiService} from '../research-assets/report-ai-business.mjs';
import {createResearchPlans} from '../../scripts/research-plan-service.mjs';
import {hashText,buildSourceSnapshot} from '../../scripts/knowledge-ai-contract.mjs';
import {PLAN_MARKER} from '../../scripts/research-plan-contract.mjs';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';

const {load,require}=runtimeDependencies();

export async function createTarget(tx,author,agentId){
 const {tenantId,studyGroupId,researchProjectId}=author;
 const scope={tenantId,studyGroupId,researchProjectId};
 const planText='后续研究合成方案草稿，比较同一人基线与复查的配对变化。';
 await setContext(tx,author,studyGroupId,researchProjectId);
 const kb=await tx.knowledgeBase.create({data:{...scope,name:'合成资料',ownerAccountId:author.accountId}});
 const kbScope={tenantId,studyGroupId,kbId:kb.id};
 const doc=await tx.knowledgeDoc.create({data:{...kbScope,title:'合成方案依据',contentMd:planText,status:'published',reviewed:true}});
 const chunk=await tx.knowledgeChunk.create({data:{...kbScope,docId:doc.id,text:planText,reviewed:true}});
 const source=buildSourceSnapshot({docId:doc.id,docTitle:doc.title,kbId:kb.id,kbName:kb.name,chunkId:chunk.id,snippet:chunk.text,via:'synthetic'},doc,chunk);
 const session=await tx.session.create({data:{...scope,accountId:author.accountId,agentId,contextKey:'kb:'+kb.id,channel:'knowledge'}});
 const pico={question:'合成材料中的脑电指标有何前后变化？',p:'合成研究人群',i:'条件甲',c:'条件乙',o:'静息态 EEG 频带功率变化'};
 const block={type:PLAN_MARKER,ownerAccountId:author.accountId,sessionId:session.id,kbId:kb.id,sources:[source],stage:'protocol_draft',pico,confirmation:{hash:hashText(JSON.stringify(pico)),at:new Date().toISOString(),accountId:author.accountId}};
 const canonical=load('research-artifacts/research-artifact-integrity','canonicalArtifactJson');
 const artifact=await tx.researchArtifact.create({data:{...scope,typeKey:'protocol_draft',title:'合成方案',ownerAccountId:author.accountId,createdBy:author.accountId,idempotencyKey:'rh-plan-20261022:'+randomUUID(),status:'draft',currentVersionNo:1}});
 await tx.researchArtifactVersion.create({data:{...scope,artifactId:artifact.id,versionNo:1,contentMd:planText,contentBlocks:[{...block,seal:hashText(canonical(block))}],contentHash:hashText(planText),sourceSnapshotHash:hashText(canonical(block.sources)),createdBy:author.accountId}});
 return artifact.id;
}

export async function checkPrivateAsset(ctx,reportId){
 const {tx,f:{scope,user,studyId},analyst,reports}=ctx;
 const run=fn=>ctx.prisma.withTenantTransaction(scope.tenantId,scope.studyGroupId,scope.researchProjectId,fn);
 return run(async()=>{
  const withAccess=async(actor,permission,fn)=>{
   await setContext(tx,actor,scope.studyGroupId,scope.researchProjectId);
   return fn(tx,await authorizeBusinessAssetStudy({tx,user:actor,scope,permission}));
  };
  const readReport=reports.readForAssetInTransaction;
  const readSource=async(db,p,ref)=>{
   const value=await readCurrentReportSource(readReport,db,p,ref);
   const target={...ref,version:value.version.versionNo,contentHash:value.version.contentHash};
   assertVerifiedReportSource(value,p,target);
   return {value,target};
  };
  const assertSources=createBusinessAssetSources({readReport});
  const source=createReportSourceService({withAccess,readSource,assertSources,syntheticOnly:false});
  const {assetId}=await source.register(analyst,{studyId,reportId},{purpose:'合成验证个人研究引用',limitations:'仅供本人在合成研究中核对',rightsEvidence:'仅含通用合成记录，本人提交独立审核',requestKey:randomUUID(),privateCitation:true});
  assert.match(assetId,/^rhab-/);
  console.log('registered fixed paired result');
  const governance=createAssetGovernance({withAccess,assertSources,
   loadRecords:(db,p,verify)=>loadCatalogRecords(db,p,verify,{family:'business',assetId}),
   validate:v=>validateAssetGovernance(v,{family:'business',runtimeBusiness:true}),
   permissionFor:v=>v.action==='submit'?'artifact.edit':v.action==='review'?'artifact.review':'artifact.release'});
  for(const [action,actor,fields] of [
   ['submit',analyst,{}],
   ['review',user,{reason:'仅供原作者引用已审核合成报告',contentChecked:true,rightsChecked:true,conclusion:'approved'}],
   ['release',user,{reason:'仅授权给原作者',ttlDays:1,discoveryRecipients:[analyst.accountId]}]
  ]){
   const {expectedRevision,identityRevision,contentHash,policyHash,actions}=await governance.options(actor,assetId,1);
   assert(actions.includes(action),action);
   await governance.execute(actor,assetId,{version:1,requestKey:randomUUID(),action,expectedRevision,identityRevision,contentHash,policyHash,...fields});
   console.log('private asset',action);
  }
  if(ctx.withMaterial)await verifyConsent(ctx,assetId,reportId,{withAccess,assertSources,readSource});
  const input={studyGroupId:scope.studyGroupId,researchProjectId:scope.researchProjectId,assetId,version:1};
  const {target,targetId}=ctx;
  const reader=createPrivatePlanReader({readSource,assertSources});
  const prisma={app:tx,elevated:tx,forTenant:()=>tx,withTenantTransaction:async(t,g,p,fn)=>{
   assert.equal(t,target.tenantId);
   await setContext(tx,target,g,p);
   return fn(tx);
  }};
  const plans=await createResearchPlans({ids:{tenant:target.tenantId},prisma,load,require,quota:{status:async()=>({})}});
  plans.bindPrivatePlanReader(reader);
  const controller=new plans.Controller(),req={user:target};
  const preview=selection=>controller.privatePreview(req,targetId,{baseVersionNo:1,selection});
  const {parts}=await preview(input);
  const part=parts.find(x=>x.headingPath[0]?.startsWith('观察值 · 配对变化'));
  assert(part);
  const selection={...input,fragmentId:part.id};
  const {proof,quote}=await preview(selection);
  assert.match(quote,/样本标准差/);
  const command={requestKey:randomUUID(),baseVersionNo:1,selection,proof};
  const saved=await controller.privateCite(req,targetId,command);
  assert.equal(saved.version,2);
  assert.equal(saved.privateReportCount,1);
  assert(!JSON.stringify(saved).includes(quote));
  assert.equal((await controller.privateCite(req,targetId,command)).version,2);
  const reopen=actor=>controller.privatePreview({user:actor},targetId,{baseVersionNo:2,savedIndex:0});
  assert.equal((await reopen(target)).quote,quote);
  const v=await tx.researchArtifactVersion.findFirst({where:{artifactId:targetId,versionNo:2}});
  assert(!v.contentMd.includes(quote));
  const [reference]=v.contentBlocks[0].privateReportCitations;
  assert.equal(reference.reportId,reportId);
  assert(!Object.hasOwn(reference,'quote'));
  await assert.rejects(()=>reopen({...user,studyGroupId:target.studyGroupId,researchProjectId:target.researchProjectId}),e=>[403,404].includes(e.status??e.getStatus?.()));
  ctx.record.citation={assetId,targetId,version:saved.version,reference,adminDenied:true};
  console.log('saved locator and reopened original quote, another actor denied');
  await setContext(tx,user,scope.studyGroupId,scope.researchProjectId);
  return ()=>run(async()=>{
   await assert.rejects(()=>reopen(target),e=>e.getResponse?.().code==='PLAN_CITATION_UNAVAILABLE');
   ctx.record.citation.staleDenied=true;
   await setContext(tx,user,scope.studyGroupId,scope.researchProjectId);
  });
 });
}

async function verifyConsent(ctx,assetId,reportId,deps){
 const {analyst,f:{studyId,user},record}=ctx;
 const {withAccess}=deps;
 const basis=createMaterialAiBasisService({withAccess,readNativeReport:createMaterialReportReader(ctx.reports.readForAssetInTransaction)});
 const ref={studyId,reportId,version:1};
 await assert.rejects(()=>basis.status(analyst,ref),e=>e.status===403);
 assert.equal((await basis.status(user,ref)).material.canApprove,true);
 const qa=createBusinessReportAiService(deps);
 const status=()=>qa.status(analyst,assetId,1);
 const question='请解释可选观察值配对变化的均值';
 const search=actor=>qa.search(actor,assetId,1,{question});
 const consent=(action,expectedConsentRevision)=>qa.consent(analyst,assetId,1,{action,expectedConsentRevision,requestKey:randomUUID()});
 const forbidden=e=>[403,409].includes(e.status);
 const empty=await status();
 assert(!empty.canSearch&&!empty.canGrant);
 await assert.rejects(()=>search(analyst),forbidden);
 const approval=await basis.approve(user,ref,{expectedRevision:0,requestKey:randomUUID(),
  reason:'仅核对合成配对报告原文',evidenceRef:'synthetic-p2',rightsEvidence:'合成资料，无临床信息，测试范围内仅本人核对'});
 const pending=await status();
 assert(pending.canGrant&&!pending.canSearch);
 const grant=await consent('grant',0);
 const result=await search(analyst);
 assert.equal(result.status,'ready');
 assert.equal(result.generated,false);
 assert.equal(result.evidence.length,1);
 assert(result.evidence[0].headingPath[0].startsWith('可选观察值 · 配对变化'));
 await assert.rejects(()=>search(user),forbidden);
 const revoked=await consent('revoke',1);
 await assert.rejects(()=>search(analyst),forbidden);
 assert.equal((await basis.status(user,ref)).material.eventId,approval.id);
 const withdrawn=await basis.revoke(user,approval.id,{expectedRevision:1,requestKey:randomUUID(),reason:'合成核验结束'});
 const end=await status();
 assert(!end.canSearch&&!end.canGrant&&end.material.state==='revoked');
 await assert.rejects(()=>search(analyst),forbidden);
 record.access={separateReviewer:true,approval:approval.decision,grant:grant.state,heading:result.evidence[0].headingPath[0],
  otherDenied:true,personal:revoked.state,material:withdrawn.decision,canSearch:end.canSearch,generated:false};
 console.log('dual authorization, source lookup, non-owner denial and revocations',record.access);
}
