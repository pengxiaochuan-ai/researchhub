import {overviewLimit} from '../research-studies/overview-results.mjs';
import {invalid,only,researchError,validateMutation} from '../research-studies/contract.mjs';
import {assertAnalysisListLive} from '../http/analysis-list-lifetime.mjs';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(x);
const missing=()=>{throw researchError(404,'METHOD_RUN_NOT_FOUND','暂未找到可访问的分析运行，请保留核对记录。');};
// Compare immutable account identities, not roles or session versions. A missing
// owner cannot establish independence. Reading an earlier receipt is not a review.
export function independentReviewer(accountId,ownerId,runs=[]){
 return id(accountId)&&id(ownerId)&&accountId!==ownerId&&runs.every(row=>id(row.accountId)&&row.accountId!==accountId);
}
export function requireIndependentReviewer(accountId,ownerId,runs=[]){
 if(!independentReviewer(accountId,ownerId,runs))throw researchError(403,'METHOD_INDEPENDENT_REVIEW_REQUIRED','请由未发起本次分析的其他审核人核对结果。');
}
/** Resolve one real Study first, then call MethodsService after the wrapper commits. */
export function createT16Runs({studies,methods}){
 if(typeof studies?.withResearchStudyTransaction!=='function'||!methods)throw Error('T16_REAL_SERVICES_REQUIRED');
 const scoped=(user,ctx)=>({...user,tenantId:ctx.tenantId,studyGroupId:ctx.studyGroupId,researchProjectId:ctx.executionProjectId});
 const resolve=(user,studyId,query)=>studies.withResearchStudyTransaction(user,studyId,'read',async(tx,ctx)=>({user:scoped(user,ctx),...(query?await query(tx,ctx):{})}));
 const where=(ctx,studyId)=>({tenantId:ctx.tenantId,studyGroupId:ctx.studyGroupId,researchProjectId:ctx.executionProjectId,skillKey:'descriptive-statistics',inputSummary:{path:['studyId'],equals:studyId}});
 const find=async(user,studyId,runId)=>{if(!id(runId))invalid();return resolve(user,studyId,async(tx,ctx)=>{const run=await tx.researchMethodRun.findFirst({where:{...where(ctx,studyId),id:runId},select:{id:true,accountId:true}});if(!run)missing();return {runId:run.id,ownerId:run.accountId};});};
 const presented=(studyId,result,requestKey)=>({studyId,...result,receipt:{requestKey,action:'analysis.run.create',targetId:studyId,runId:result.id}});
 return {
  async create(user,studyId,body){only(body,['requestKey','snapshotId']);validateMutation(body);if(!id(body.snapshotId))invalid();const ctx=await resolve(user,studyId);return presented(studyId,await methods.createFromWorkbench(ctx.user,{skillKey:'descriptive-statistics',idempotencyKey:body.requestKey,input:{studyId,snapshotId:body.snapshotId}}),body.requestKey);},
  async list(user,studyId,{signal,overview=false,snapshotId,latest=false}={}){
   if(typeof latest!=='boolean'||(latest&&!snapshotId))invalid();
   if(snapshotId!==undefined&&(overview||!id(snapshotId)))invalid();
   assertAnalysisListLive(signal);
   const limit=overview?overviewLimit:latest?1:50;
   const ctx=await resolve(user,studyId,async(tx,s)=>{
    if(overview&&s.workflowCapabilities?.canReadAnalysis!==true)throw researchError(403,'ANALYSIS_FORBIDDEN','当前账号无权查看此研究的分析。');
    const scope=where(s,studyId);
    if(snapshotId)scope.AND=[{inputSummary:{path:['snapshotId'],equals:snapshotId}}];
    return {ids:await tx.researchMethodRun.findMany({where:scope,select:{id:true},orderBy:[{createdAt:'desc'},{id:'desc'}],take:limit})};
   });
   assertAnalysisListLive(signal);
   const items=[];
   for(const row of ctx.ids){
    assertAnalysisListLive(signal);
    const item=await methods.getDescriptiveListItem(ctx.user,row.id);
    if((overview||snapshotId)&&item?.id!==row.id)missing();
    items.push(item);
   }
   assertAnalysisListLive(signal);
   return {studyId,items,limit,...(snapshotId?{snapshotId}:{})};
  },
  async read(user,studyId,runId){const ctx=await find(user,studyId,runId);return {studyId,...await methods.get(ctx.user,ctx.runId)};},
  async capabilities(user,studyId,runId){const ctx=await find(user,studyId,runId),value=await methods.getDescriptiveCapabilities(ctx.user,ctx.runId);if(value?.runId!==ctx.runId||typeof value.status!=='string'||typeof value.reviewStatus!=='string'||typeof value.capabilities?.canReview!=='boolean'||typeof value.capabilities?.canCancel!=='boolean')throw researchError(503,'METHOD_CAPABILITIES_UNAVAILABLE','当前分析操作权限暂不可核对，请重新读取。');return {studyId,runId:ctx.runId,status:value.status,reviewStatus:value.reviewStatus,capabilities:{canReview:value.capabilities.canReview&&independentReviewer(user.accountId,ctx.ownerId),canCancel:value.capabilities.canCancel}};},
  async receipt(user,studyId,requestKey){validateMutation({requestKey});const ctx=await resolve(user,studyId,async(tx,s)=>{const row=await tx.researchMethodRun.findFirst({where:{...where(s,studyId),accountId:user.accountId,idempotencyKey:requestKey},select:{id:true}});if(!row)missing();return {runId:row.id};});const result=await methods.getDescriptiveReceipt(ctx.user,requestKey);if(result.id!==ctx.runId)missing();return presented(studyId,result,requestKey);},
  async review(user,studyId,runId,body){only(body,['requestKey','conclusion','comment']);validateMutation(body);if(!['confirmed','returned','needs_input'].includes(body.conclusion)||typeof body.comment!=='string'||!body.comment.trim()||body.comment.length>5000)invalid();const ctx=await find(user,studyId,runId);requireIndependentReviewer(user.accountId,ctx.ownerId);const result=await methods.review(ctx.user,runId,body),receipt=await methods.getDescriptiveReviewReceipt(ctx.user,runId,body.requestKey);return {studyId,...result,receipt:receipt.receipt};},
  async reviewReceipt(user,studyId,runId,requestKey){validateMutation({requestKey});const ctx=await find(user,studyId,runId);return {studyId,...await methods.getDescriptiveReviewReceipt(ctx.user,runId,requestKey)};},
  async cancel(user,studyId,runId){const ctx=await find(user,studyId,runId);return {studyId,...await methods.cancel(ctx.user,runId)};},
 };
}
