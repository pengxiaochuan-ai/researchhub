// Only project known validation codes. No access to the encrypted provider output
// or its diagnostic permission is required for this account's billing receipt.
const failure=/^HUB_DESIGN_OUTPUT_INVALID:(json|schema|field|format|quantity|assertion|method|source):(root|summary|options\.[0-4](?:\.(?:fit|bias|controls|limits|methodIds))?|examples\.\d{1,3}|missing\.[0-7]):[a-f0-9]{64}(?::evidence-(?:saved|unavailable))?$/;

function feedback(job){
 if(job.status!=='failed'||job.errorCode!=='KNOWLEDGE_CHAT_FAILED'||typeof job.errorMessage!=='string')return null;
 if(/^(?:SMART_OUTPUT_INVALID|HUB_MODEL_TRUNCATED|SMART_PROVIDER_UNKNOWN)$/.test(job.errorMessage))return {kind:'synthesis',actualTokens:null};
 const match=failure.exec(job.errorMessage);
 if(!match)return null;
 const [field,index,detail]=match[2].split('.');
 return {reason:match[1],field:detail??field,...field==='options'&&{optionNumber:Number(index)+1},actualTokens:null};
}

export async function projectDesignFailures(chat,user,sessionId,jobs){
 const failures=new Map();
 for(const job of jobs){
  const item=feedback(job);
  if(item)failures.set(job.id,item);
 }
 if(!failures.size)return jobs;
 // Read the same unique request binding as protectAttempt. The reservation
 // ceiling, session total and quota delta never identify this job's actual use.
 const ids=[...failures.keys()];
 const usage=await chat.read(user,tx=>tx.$queryRaw`
  SELECT j.id,u."totalTokens"
  FROM public.knowledge_chat_job j
  JOIN public.token_quota_reservation r ON r."tenantId"=j."tenantId" AND r."accountId"=j."accountId"
   AND r."requestKey"=('chat:' || j."sessionId" || ':' || j."requestKey")
  JOIN public.usage_record u ON r."reconciliationUsageRecordId"=u.id
   AND u."tenantId"=j."tenantId" AND u."accountId"=j."accountId" AND u."sessionId"=j."sessionId"
  WHERE j."tenantId"=${user.tenantId} AND j."accountId"=${user.accountId}
   AND j."studyGroupId"=${user.studyGroupId} AND j."researchProjectId"=${user.researchProjectId}
   AND j."sessionId"=${sessionId} AND j.id=ANY(${ids}::text[])
   AND j.status='failed' AND j."assistantMessageId" IS NULL
   AND r.status='settled' AND r."usedMock"=false AND u."usedMock"=false
   AND u.runtime='hub-provider-reconciliation' AND u.mode='verified-receipts'
   AND r."actualTokens"=u."totalTokens"`);
 for(const {id,totalTokens} of usage){
  if(failures.has(id)&&Number.isSafeInteger(totalTokens)&&totalTokens>=0)failures.get(id).actualTokens=totalTokens;
 }
 return jobs.map(job=>{
  const item=failures.get(job.id);
  if(item?.kind==='synthesis')return {...job,synthesisFailure:{actualTokens:item.actualTokens}};
  return item?{...job,designFailure:item}:job;
 });
}
