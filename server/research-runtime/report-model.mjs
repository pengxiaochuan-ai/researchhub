import {reportRequestProof} from '../research-assets/report-ai-receipt.mjs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {executeHubModel} from './hub-model-execution.mjs';
import {hubModelInputProof} from './hub-model-budget.mjs';

const reject=(code='REPORT_AI_UNAVAILABLE')=>{throw Object.assign(Error(code),{code});};
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const modelName='deepseek-v4-pro';
const root=fileURLToPath(new URL('../../',import.meta.url));
function validUsage(u){
 return u?.model===modelName&&[u.promptTokens,u.completionTokens,u.totalTokens].every(v=>Number.isSafeInteger(v)&&v>=0)
  &&u.totalTokens>0&&u.promptTokens+u.completionTokens===u.totalTokens;
}

// No free-form question, raw row, actual measurement or report text is passed
// into the model. The approved reader constructs the concept-only prompt.
export function createReportModel({services,agentId,prisma,load,read,status,tenantId,executeModel=executeHubModel}){
 const {billing,provider,modelExecution}=services;
 const transact=fn=>prisma.elevated.$transaction(fn,{maxWait:8000,timeout:10000});
 async function currentModel(user){
  return read(user,async tx=>{
   const state=await status(user,{tx});
   if(!state.enabled)reject();
   const config=await tx.agentConfig.findFirst({where:{tenantId,agentId,active:true,archivedAt:null},orderBy:{version:'desc'},select:{model:true}});
   if(!config)reject();
   const route=await load('common/model-route-resolver','resolveConfiguredDeepSeekModelRoute')(tx,tenantId,config.model);
   if(route?.provider!=='deepseek'||route.model!==modelName)reject();
   return {...route,maxTokens:Math.min(route.maxTokens??4096,1536),fallbacks:undefined};
  });
 }
 return async function generateReport({user,binding:b,requestKey,system,prompt,revalidate}){
  if(typeof modelExecution!=='function'||!b?.syntheticReport||!b.canUseChat||b.providerScope!=='deepseek'||b.purpose!=='research_report_qa'||
     b.tenantId!==tenantId||!['tenantId','accountId','authVersion','studyGroupId','researchProjectId'].every(k=>b[k]!=null&&b[k]===user[k]))reject();
  const route=await currentModel(user);
  const complete=[{role:'system',content:system},{role:'user',content:prompt}];
  const proof=hubModelInputProof(complete,route);
  const key='report-qa:'+hash([tenantId,user.accountId,requestKey]);
  const reservation=await billing.reserveTokenQuota(user,Math.ceil((proof.promptTokensUpper+route.maxTokens)/8),key).catch(e=>{
   const status=e.getStatus?.()??e.status;
   if(status===429)reject('TOKEN_QUOTA_EXCEEDED');
   if(status===409)reject('REPORT_AI_REQUEST_CONFLICT');
   reject();
  });
  const {accountId,studyGroupId,researchProjectId}=user;
  const audit=(tx,action,extra={})=>tx.auditLog.create({data:{tenantId,accountId,studyGroupId,researchProjectId,target:b.assetId,
   action:'hub.report.interpretation.'+action,meta:{version:b.assetVersion,requestProof:reportRequestProof(b,requestKey),bindingHash:hash(b),inputHash:proof.inputHash,reservationId:reservation.id,model:modelName,...extra}}});
  let started=false,settled=false,finish,observed;
  const signal=AbortSignal.timeout(95000);
  async function settle(u){
   if(!validUsage(u))reject('REPORT_AI_OUTCOME_UNKNOWN');
   const cost=services.knownUsageSample(u).cost;
   await transact(async tx=>{
    await billing.settleTokenQuotaInTransaction(tx,user,reservation.id,u.totalTokens,false);
    const usage=await tx.usageRecord.create({data:{tenantId,accountId,agentId,model:modelName,provider:'deepseek',usedMock:false,
     runtime:'opencode',mode:'report-qa',callCount:1,promptTokens:u.promptTokens,completionTokens:u.completionTokens,totalTokens:u.totalTokens,
     costEstimate:cost,byModel:{[modelName]:{prompt:u.promptTokens,completion:u.completionTokens,total:u.totalTokens,cost}}}});
    await audit(tx,'settled',{usageId:usage.id,totalTokens:u.totalTokens});
   });
   settled=true;
  }
  try{
   const result=await executeModel({root,tenantId,complete,signal,authorize:async()=>{signal.throwIfAborted();return true;},
    modelCall:messages=>modelExecution({
     assertExecution:async()=>signal.throwIfAborted(),
     async validateRequest(url,body){
      if(started||String(url)!=='https://api.deepseek.com/chat/completions'||body?.model!==modelName||body.max_tokens!==route.maxTokens||
         body.tools||body.thinking?.type!=='disabled'||!isDeepStrictEqual(body.messages,complete))reject();
      if(!isDeepStrictEqual(route,await currentModel(user)))reject();
      await revalidate();
      await transact(tx=>audit(tx,'started'));
      signal.throwIfAborted();started=true;
     },
     async observeResponse(response){try{finish=(await response.clone().json()).choices?.[0]?.finish_reason;}catch{}},
    },async()=>{
     const response=await provider.chat(messages,route,{signal,jsonMode:true});
     if(!started||response.usedMock!==false)reject();
     observed=response.usage;
     return response;
    })});
   const evidence=result?.runtimeEvidence;
   if(!started||result.usedMock!==false||evidence?.runtime!=='hub-opencode'||evidence.completionMode!=='persisted-final'||evidence.providerCalls!==1)reject();
   await settle(observed);
   if(finish!=='stop')reject();
   return {text:result.text};
  }catch(error){
   if(!started){await billing.releaseTokenQuota(user,reservation.id);throw error;}
   if(!settled){
    const usage=observed??error.knownUsage;
    if(validUsage(usage))try{await settle(usage);}catch{}
    if(!settled){
     await billing.holdTokenQuotaForReconciliation(user,reservation.id,{source:'report-qa',target:b.assetId,reason:'报告解读用量待核对',requestKey:key,model:modelName});
     reject('REPORT_AI_OUTCOME_UNKNOWN');
    }
   }
   throw error;
  }
 };
}
