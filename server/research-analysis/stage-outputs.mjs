import {memoizeFullStudyAuthorizationReads} from './full-study-authorization-reads.mjs';
import {memoizeFullStudyIdLocks} from './full-study-id-locks.mjs';
import {assertAnalysisListLive} from '../http/analysis-list-lifetime.mjs';
import {presentOverviewResults} from '../research-studies/overview-results.mjs';
import {researchError} from '../research-studies/contract.mjs';
import {createT15AnalysisService} from './t15-analysis-service.mjs';
import {createT16Runs} from './t16-runs.mjs';
import {createT17Reports} from './t17-reports.mjs';
import {isRawPlan} from '../../src/raw-technical-analysis.js';

// A fresh read scope for each locked projection. Nothing is retained by the service.
export function projectLockedForms(core,readPair,tx,user,scope,studyId,plan,review,phase){
 if(isRawPlan(plan.definition))return core.project(tx,user,scope,studyId,plan,review,phase);
 const locked=memoizeFullStudyAuthorizationReads(memoizeFullStudyIdLocks(tx,scope));
 return core.project(locked,user,scope,studyId,plan,review,phase,{readPair});
}

function deny(){throw researchError(403,'STAGE_OUTPUT_SCOPE_CHANGED','研究或登录身份已变化，请重新核对。');}
function sameActor(a,b){return !!a&&a.tenantId===b.tenantId&&a.accountId===b.accountId&&a.authVersion===b.authVersion;}

// A single request owns the connection and both (official, tenant) locks. Only
// native reads for this actor and this binding may join that transaction.
export function stageReaders({studies,tx,ctx,user,studyId,core,signal,readPair}){
 const {tenantId,studyGroupId,executionProjectId:researchProjectId}=ctx;
 function check(t,g,r){
  assertAnalysisListLive(signal);
  if(t!==tenantId||g!==studyGroupId||r!==researchProjectId)deny();
  return tx;
 }
 function bound(u,id,mode){
  if(!sameActor(u,user)||id!==studyId||mode!=='read')deny();
  assertAnalysisListLive(signal);
 }
 const local={
  withResearchStudyTransaction:async(u,id,mode,fn)=>{bound(u,id,mode);return fn(tx,ctx);},
  resolveResearchStudyInTransaction:async(connection,u,id,mode)=>{
   if(connection!==tx)deny();
   bound(u,id,mode);
   return studies.resolveResearchStudyInTransaction(tx,u,id,mode);
  }
 };
 const prisma={forTenant:check,withTenantTransaction:(t,g,r,fn)=>fn(check(t,g,r))};
 // Cache only the locked ordinary form projection, never an authorization,
 // status, quality decision or an asset. Recheck snapshot and gate every time.
 // Both snapshot and export run the same ordinary form projection. Its
 // authorization and use policy do not depend on phase. No writes join here.
 const projections=new Map();
 const scopedCore={...core,async project(connection,u,s,id,plan,review,phase){
  if(connection!==tx||!sameActor(u,user)||id!==studyId||!['snapshot','export'].includes(phase))deny();
  check(s.tenantId,s.studyGroupId,s.researchProjectId);
  if(isRawPlan(plan.definition))return core.project(tx,u,s,id,plan,review,phase);
  const key=JSON.stringify([plan.id,plan.content_hash,review.id,review.sequence]);
  if(!projections.has(key)){
   const value=await projectLockedForms(core,readPair,tx,u,s,id,plan,review,phase);
   projections.set(key,value);
  }
  return projections.get(key);
 }};
 return {prisma,local,scopedCore};
}

async function section(signal,read){
 assertAnalysisListLive(signal);
 try{return await read();}
 catch(e){
  const status=e?.status??e?.getStatus?.();
  if(status===403||status===404)return {restricted:true};
  if(status===409||status===503)return {failed:true};
  throw e;
 }
}

export function createStageOutputs({studies,core,createMethods,load,storage,deploymentScope,admission,readAssets,readPair}){
 return async function outputs(req,studyId,signal){
  const {user,headers:h}=req;
  if(h['x-researchhub-actor']!==user.accountId||h['x-researchhub-auth-version']!==String(user.authVersion))deny();
  return studies.withResearchStudyTransaction(user,studyId,'read',async(tx,ctx)=>{
   if(ctx.tenantId!==user.tenantId||ctx.studyId!==studyId||ctx.studyGroupId!==h['x-study-group-id']||
      ctx.executionProjectId!==h['x-research-project-id'])deny();
   // Verify scope before disclosing even the archive routing decision.
   if(admission?.matches(user,studyId))return {separate:true};
   const {local,prisma,scopedCore}=stageReaders({studies,tx,ctx,user,studyId,core,signal,readPair});
   const analysis=createT15AnalysisService({studies:local,core:scopedCore});
   const runs=createT16Runs({studies:local,methods:createMethods(prisma,analysis)});
   const reports=createT17Reports({studies:local,analysis,load,storage,deploymentScope});
   const scope={studyGroupId:ctx.studyGroupId,researchProjectId:ctx.executionProjectId};
   const options={overview:true,signal};
   const result={studyId,scope,viewer:{accountId:user.accountId,authVersion:user.authVersion}};
   if(ctx.workflowCapabilities?.canReadAnalysis===true)
    result.runs=await section(signal,async()=>presentOverviewResults(await runs.list(user,studyId,options),studyId,'runs'));
   if(ctx.workflowCapabilities?.canReadReports===true)
    result.reports=await section(signal,async()=>presentOverviewResults(await reports.list(user,studyId,options),studyId,'reports'));
   result.assets=await section(signal,()=>readAssets(req,tx,scope,reports.readForAssetInTransaction));
   assertAnalysisListLive(signal);
   return result;
  },{includeOfficial:true});
 };
}
