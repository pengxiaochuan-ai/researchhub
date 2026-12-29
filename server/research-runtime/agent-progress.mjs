// A progress indicator is not evidence. Expose counts only for this user's
// live public review, never the stored query, sources or context hash.
export async function projectActiveProgress(chat,user,sessionId,jobs){
 const ids=jobs.filter(j=>j.status==='processing').map(j=>j.id);
 if(!ids.length)return jobs;
 const rows=await chat.read(user,tx=>tx.$queryRaw`
  SELECT j.id,j."userMessageId",j.payload#>>'{hubWebContext,hash}' AS hash,
         j.payload->'hubReviewStage' AS stage
  FROM public.knowledge_chat_job j
  WHERE j."tenantId"=${user.tenantId} AND j."accountId"=${user.accountId}
   AND j."studyGroupId"=${user.studyGroupId} AND j."researchProjectId"=${user.researchProjectId}
   AND j."sessionId"=${sessionId} AND j.id=ANY(${ids}::text[]) AND j.status='processing'
   AND j.payload#>>'{hubSkillRoute,decision,taskPlan,schema}'='hub-evidence-review.v1'
   AND j.payload#>>'{hubWebContext,schema}'='hub-web-context.v1'
   AND j.payload#>'{hubWebContext,networkEnabled}'='true'::jsonb`);
 const byId=new Map(rows.map(row=>[row.id,row]));
 return jobs.map(job=>{
  const row=byId.get(job.id);
  if(!row?.hash||job.status!=='processing'||row.userMessageId!==job.userMessageId)return job;
  if(!row.stage)return {...job,progress:{stage:'searching'}};
  const {schema,status,contextHash,records,abstracts}=row.stage;
  if(schema!=='hub-review-stage.v1'||contextHash!==row.hash||!['complete','partial'].includes(status)
    ||!Number.isSafeInteger(records)||records<1||records>40||!Number.isSafeInteger(abstracts)||abstracts<0||abstracts>records)return job;
  return {...job,progress:{stage:'reviewing',records,abstracts}};
 });
}
