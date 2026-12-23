import {checkRecentHolds,providerReceipt} from '../billing/provider-receipt.mjs';
import {PROTECTED_EXPIRY} from '../billing/attempt-protection.mjs';
import {reportRequestProof,reportReservationKey} from '../research-assets/report-ai-receipt.mjs';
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
  const key=reportReservationKey(b,requestKey);
  const route=await currentModel(user);
  await transact(tx=>checkRecentHolds(tx,user,key));
  const complete=[{role:'system',content:system},{role:'user',content:prompt}];
  const proof=hubModelInputProof(complete,route);
  const reservation=await billing.reserveTokenQuota(user,Math.ceil((proof.promptTokensUpper+route.maxTokens)/8),key).catch(e=>{
   const status=e.getStatus?.()??e.status;
   if(status===429)reject('TOKEN_QUOTA_EXCEEDED');
   if(status===409)reject('REPORT_AI_REQUEST_CONFLICT');
   reject();
  });
  const {accountId,studyGroupId,researchProjectId}=user;
  const audit=(tx,action,extra={})=>tx.auditLog.create({data:{tenantId,accountId,studyGroupId,researchProjectId,target:b.assetId,
   action:'hub.report.interpretation.'+action,meta:{version:b.assetVersion,requestProof:reportRequestProof(b,requestKey),bindingHash:hash(b),inputHash:proof.inputHash,reservationId:reservation.id,model:modelName,...extra}}});
  let started=false,settled=false,finish,observed,receipt,receiptWritten=false;
  // Store a delivery-independent receipt. If persistence fails, the settlement
  // transaction also carries these fields and the reservation stays protected.
  async function recordReceipt(){
   if(receiptWritten)return;
   receipt??=providerReceipt();
   try{
    await transact(tx=>audit(tx,'receipt',{providerReceipt:receipt}));
    receiptWritten=true;
   }catch{/* Settlement or the original hold must still run. */}
  }
  // OpenCode startup and the last consent/source check must not consume the
  // provider's entire response window. The total deadline still bounds a run.
  const signal=AbortSignal.timeout(180000),providerLimit=new AbortController();
  const providerSignal=AbortSignal.any([signal,providerLimit.signal]);
  // A direct balance rejection ends only the OpenCode wait. Still drain the
  // provider promise and check for usage before deciding how to account for it.
  const balanceStop=new AbortController();
  const harnessSignal=AbortSignal.any([signal,balanceStop.signal]);
  const reservedAt=performance.now();
  let providerTimer,sentAt,headerAt,bodyAt,httpStatus,normalized,directResponse;
  function timing(){
   const elapsed=performance.now();
   return {preflightMs:Math.round((sentAt??elapsed)-reservedAt),
    ...(sentAt==null?{}:{providerMs:Math.round((bodyAt??elapsed)-sentAt)}),
    ...(headerAt==null?{}:{firstResponseMs:Math.round(headerAt-sentAt)}),
    ...(Number.isInteger(httpStatus)?{httpStatus,redirected:receipt?.redirected,directResponse}:{}),
    stage:bodyAt!=null?'body':headerAt!=null?'headers':sentAt!=null?'dispatch':'preflight'};
  }
  async function settle(u){
   if(!validUsage(u))reject('REPORT_AI_OUTCOME_UNKNOWN');
   const cost=services.knownUsageSample(u).cost;
   await transact(async tx=>{
    await billing.settleTokenQuotaInTransaction(tx,user,reservation.id,u.totalTokens,false);
    const usage=await tx.usageRecord.create({data:{tenantId,accountId,agentId,model:modelName,provider:'deepseek',usedMock:false,
     runtime:'opencode',mode:'report-qa',callCount:1,promptTokens:u.promptTokens,completionTokens:u.completionTokens,totalTokens:u.totalTokens,
     costEstimate:cost,byModel:{[modelName]:{prompt:u.promptTokens,completion:u.completionTokens,total:u.totalTokens,cost}}}});
    await audit(tx,'settled',{usageId:usage.id,totalTokens:u.totalTokens,providerReceipt:receipt??providerReceipt(),...timing()});
   });
   settled=true;
  }
  try{
   const result=await executeModel({root,tenantId,complete,signal:harnessSignal,timeoutMs:180000,authorize:async()=>{signal.throwIfAborted();return true;},
    modelCall:messages=>modelExecution({
     assertExecution:async()=>signal.throwIfAborted(),
     async validateRequest(url,body){
      if(started||String(url)!=='https://api.deepseek.com/chat/completions'||body?.model!==modelName||body.max_tokens!==route.maxTokens||
         body.tools||body.thinking?.type!=='disabled'||!isDeepStrictEqual(body.messages,complete))reject();
      if(!isDeepStrictEqual(route,await currentModel(user)))reject();
      await revalidate();
      await transact(async tx=>{
       // If the worker dies after dispatch, expiry must not free uncertain usage.
       const locked=await tx.tokenQuotaReservation.updateMany({
        where:{id:reservation.id,tenantId,accountId,requestKey:key,status:'active',expiresAt:{gt:new Date()}},
        data:{expiresAt:PROTECTED_EXPIRY}
       });
       if(locked.count!==1)reject('REPORT_AI_REQUEST_CONFLICT');
       await audit(tx,'started');
      });
      signal.throwIfAborted();started=true;
      sentAt=performance.now();
      providerTimer=setTimeout(()=>providerLimit.abort(),135000);
      providerTimer.unref();
     },
     async observeResponse(response){
      headerAt=performance.now();httpStatus=response.status;
      receipt=providerReceipt(response);
      directResponse=response.redirected===false&&response.url==='https://api.deepseek.com/chat/completions';
      if(response.ok===false){
       // A rejection can still carry an ID or partial counts. Do not wait
       // indefinitely for a broken error body, or infer no usage from it.
       let timeout;
       try{
        const body=await Promise.race([
         response.clone().json(),
         new Promise(resolve=>{timeout=setTimeout(resolve,500);})
        ]);
        receipt=providerReceipt(response,body);
        // A partial/error usage disqualifies the headers-only 402 release.
        if(receipt.partialUsage)bodyAt=performance.now();
       }catch{/* Preserve the original status and request ID. */}
       finally{clearTimeout(timeout);}
       await recordReceipt();
       if(response.status===402&&directResponse)balanceStop.abort();
       return;
      }
      try{
       const data=await response.clone().json();
       receipt=providerReceipt(response,data);
       bodyAt=performance.now();finish=data.choices?.[0]?.finish_reason;
       // Keep a validated receipt even if finalization is interrupted later.
       if(receipt.state==='complete')normalized=load('orchestrator/deepseek.provider','normalizeProviderUsage')(data.usage,modelName);
      }catch{/* The native provider still validates the original response. */}
      await recordReceipt();
     },
    },async()=>{
     const response=await provider.chat(messages,route,{signal:providerSignal,jsonMode:true});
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
    await recordReceipt();
    const usage=[observed,normalized,error.knownUsage,error.knownProviderResult?.usage].find(validUsage);
    if(validUsage(usage))try{await settle(usage);}catch{}
    if(!settled){
     const reason='报告解读用量待核对 '+JSON.stringify(timing());
     const partialUsage=usage?[{model:modelName,promptTokens:usage.promptTokens,completionTokens:usage.completionTokens,totalTokens:usage.totalTokens}]:[];
     await billing.holdTokenQuotaForReconciliation(user,reservation.id,{source:'report-qa',target:b.assetId,reason,requestKey:key,model:modelName,partialUsage});
     if(balanceStop.signal.aborted&&!usage&&!receipt?.partialUsage)reject('REPORT_AI_PROVIDER_BALANCE');
     reject('REPORT_AI_OUTCOME_UNKNOWN');
    }
   }
   throw error;
  }finally{clearTimeout(providerTimer);}
 };
}
