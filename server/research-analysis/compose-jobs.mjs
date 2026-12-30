import {createReviewAssignments} from './review-assignments.mjs';
import {createExecutionJobConsumer} from './execution-job-consumer.mjs';
import {createOrdinaryJobBridge} from './ordinary-job-bridge.mjs';
import {createExecutionJobAuthority,guardJobAdmission} from './job-authority.mjs';
import {createExecutionJobPresenter} from './execution-job-view.mjs';
import {createExecutionJobs} from './execution-jobs.mjs';
import {setContext} from '../research-studies/repository.mjs';
import {researchError} from '../research-studies/contract.mjs';

const unavailable=()=>researchError(503,'ANALYSIS_JOB_CONSUMER_UNAVAILABLE','后台分析暂不可用，原任务记录仍保留。');
const changed=()=>researchError(409,'ANALYSIS_JOB_BINDING_CHANGED','当前研究与原分析范围不一致，请保留任务记录。');

// Server-owned assembly. Import and construction never query or start work.
export function composeAnalysisJobs({studies,prisma,deploymentScope,createServices,load,assertSchemaReady,timers,ordinaryOnly=false}={}){
 if(typeof studies?.resolveResearchStudyInTransaction!=='function'||typeof createServices!=='function'||typeof load!=='function'||typeof assertSchemaReady!=='function')throw unavailable();
 const hash=load('research-methods/data-quality-release-policy','canonicalManifestHash');
 const issue=load('research-methods/descriptive-job-contract','createDescriptiveJobCapabilityIssuer');
 const withAuthorizationMutation=load('common/worker-publication','withAuthorizationMutation');
 if(![hash,issue,withAuthorizationMutation].every(v=>typeof v==='function'))throw unavailable();
 const issuer=issue();let services,support;
 const consumer=createExecutionJobConsumer({prisma,withAuthorizationMutation,issuer,canonicalHash:hash,deployment:deploymentScope,ordinaryOnly,...(timers?{timers}:{}),
  createBranches({adapter}){
   if(services)throw unavailable();
   const guarded=guardJobAdmission(adapter);
   services=createServices(studies,{jobAdapter:guarded});
   const descriptor=Object.getOwnPropertyDescriptor(services??{},'jobSupport');
   if(!descriptor||descriptor.enumerable||!descriptor.value?.ordinary||(!ordinaryOnly&&!descriptor.value?.full))throw unavailable();
   support=descriptor.value;
   const ordinary=createOrdinaryJobBridge({methods:support.ordinary.methods,hash,
    transaction:(ctx,fn)=>withAuthorizationMutation(prisma,ctx.scope.tenantId,fn,{studyGroupId:ctx.scope.studyGroupId,researchProjectId:ctx.scope.researchProjectId,includeOfficial:true}),
    async assertCurrent(tx,ctx){
     // Durable jobs persist identity and auth version, never a role snapshot.
     // Resolve the current role before testing project membership or admin scope.
     const account=await tx.account.findUnique({where:{id:ctx.actor.accountId},select:{tenantId:true,status:true,authVersion:true,role:true,isTenantAdmin:true}});
     if(!account||account.tenantId!==ctx.scope.tenantId||account.authVersion!==ctx.actor.authVersion||account.status!=='active'||!['tenant_admin','researcher'].includes(account.role)||account.isTenantAdmin!==(account.role==='tenant_admin'))throw changed();
     const actor={...ctx.actor,role:account.role,isTenantAdmin:account.isTenantAdmin};
     const current=await studies.resolveResearchStudyInTransaction(tx,actor,ctx.job.studyId,'read');
     if(current?.studyId!==ctx.job.studyId||current.tenantId!==ctx.scope.tenantId||current.studyGroupId!==ctx.scope.studyGroupId||current.executionProjectId!==ctx.scope.researchProjectId)throw changed();
     await setContext(tx,ctx.actor,ctx.scope.studyGroupId,ctx.scope.researchProjectId);
     return support.ordinary.analysis.assertCurrent(tx,ctx.actor,ctx.scope,ctx.job.studyId,ctx.job.snapshotId,'snapshot');
    },
   });
   return ordinaryOnly?{ordinary}:{ordinary,full:support.full.jobBranch};
  },
 });
 // Share only locked source reads inside the admission transaction. The
 // consumer above still validates independently before it runs any work.
 const ordinary={...support.ordinary,analysis:support.ordinary.admissionAnalysis??support.ordinary.analysis};
 const authority=createExecutionJobAuthority({ordinary,full:support.full,ordinaryOnly,hash});
 const presentInTransaction=createExecutionJobPresenter({hash,availability:()=>consumer.availability().available,authorizeCancellationInTransaction:authority.authorizeCancellationInTransaction});
 const jobs=createExecutionJobs({studies,authority,deployment:deploymentScope,presentInTransaction,assertAdmissionReady(){if(!consumer.availability().available)throw unavailable();}});
 let starting=null,stopping=null;
 const jobLifecycle=Object.freeze({
  start(){
   if(stopping)return Promise.reject(researchError(503,'ANALYSIS_JOB_CONSUMER_STOPPING','后台分析正在停止，请稍后重新核对。'));
   if(starting)return starting;
   starting=(async()=>{await assertSchemaReady();if(stopping)return{status:'stopped'};return consumer.start();})().finally(()=>{starting=null;});
   return starting;
  },
  stop(){
   if(stopping)return stopping;
   // Attach both awaits before yielding, including a schema check still in flight.
   stopping=(async()=>{const results=await Promise.allSettled([consumer.stop(),starting]);const failed=results.find(v=>v.status==='rejected');if(failed)throw failed.reason;return results[0].value;})().finally(()=>{stopping=null;});
   return stopping;
  },
 });
 if(services.reports?.verifyAssignedReport)services.analysis.reviewAssignment=createReviewAssignments({studies,analysis:support.ordinary.analysis,reports:services.reports,load});
 return{analysis:services.analysis,runs:services.runs,reports:services.reports,jobs,jobLifecycle};
}
