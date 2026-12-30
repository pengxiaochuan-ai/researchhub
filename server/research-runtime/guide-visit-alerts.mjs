import {activeEnrollments,activeProtocols,openVisits} from '../research-execution/visit-summary.mjs';

const unavailable=()=>({overdue:null,missing:null});
const count=n=>Number.isSafeInteger(n)&&n>=0;

// Called in the same locked, scoped transaction as S01's due-visit summary.
// A submission under review is not missing. Stale references are not a reason
// to ask the researcher to collect again. No subject or response data leaves SQL.
export async function readGuideVisitAlerts(db,principal,ctx,{load,summary,now=Date.now}){
 const {tenantId,studyGroupId,executionProjectId:project}=ctx??{};
 if(!principal?.accountId||!tenantId||!studyGroupId||!project||
   principal.tenantId!==tenantId||principal.studyGroupId!==studyGroupId||principal.researchProjectId!==project||
   ctx.capabilities?.canRead!==true||ctx.workflowCapabilities?.canReadVisits!==true||!count(summary?.due))return unavailable();
 if(!summary.due)return {overdue:0,missing:0};
 let actor;
 try{
  const authorize=load('study-operations/formal-response-authority','authorizeFormalResponse');
  actor=await authorize(db,principal,studyGroupId,project,'read');
 }catch(error){
  if([403,404].includes(error?.status??error?.getStatus?.()))return unavailable();
  throw error;
 }
 if(actor?.accountId!==principal.accountId||actor.tenantId!==tenantId||actor.authVersion!==principal.authVersion||
    actor.studyGroupId!==studyGroupId||actor.researchProjectId!==project)return unavailable();
 // Same calendar and open-visit eligibility as visit-summary.mjs. Unlike the
 // queue badge, include a visit still in progress after its window closed.
 const offset=8*3600000,day=86400000;
 const start=Math.floor((Number(now())+offset)/day)*day-offset;
 const [row]=await db.$queryRaw`
  WITH visits AS (
   SELECT v.id,v."tenantId",v."studyGroupId",v."researchProjectId",v."subjectId",v."enrollmentId",
          v."visitPlanId",v."protocolVersionId",v.status,
          (v.status='overdue' OR v."windowEnd" < ${new Date(start).toISOString()}::timestamp) AS expired,
          coalesce(v."windowStart",v."targetDate") < ${new Date(start+day).toISOString()}::timestamp AS opened
   FROM public.subject_visit v
   JOIN public.subject s ON s.id=v."subjectId" AND s."deletedAt" IS NULL AND NOT s."acceptanceFixture"
    AND (s."tenantId",s."studyGroupId",s."researchProjectId")=(v."tenantId",v."studyGroupId",v."researchProjectId")
   JOIN public.study_enrollment e ON e.id=v."enrollmentId" AND e."subjectId"=v."subjectId"
    AND e."protocolVersionId"=v."protocolVersionId" AND NOT e."acceptanceFixture"
    AND (e."tenantId",e."studyGroupId",e."researchProjectId")=(v."tenantId",v."studyGroupId",v."researchProjectId")
   JOIN public.visit_plan p ON p.id=v."visitPlanId" AND p."protocolVersionId"=v."protocolVersionId"
    AND (p."tenantId",p."studyGroupId",p."researchProjectId")=(v."tenantId",v."studyGroupId",v."researchProjectId")
   JOIN public.study_protocol_version q ON q.id=v."protocolVersionId" AND NOT q."acceptanceFixture"
    AND (q."tenantId",q."studyGroupId",q."researchProjectId")=(v."tenantId",v."studyGroupId",v."researchProjectId")
   WHERE v."tenantId"=${tenantId} AND v."studyGroupId"=${studyGroupId} AND v."researchProjectId"=${project}
    AND q.status=ANY(${activeProtocols}::text[]) AND e.status=ANY(${activeEnrollments}::text[])
    AND NOT v."acceptanceFixture" AND v."scheduleState"='scheduled' AND v.status=ANY(${openVisits}::text[])
    AND (v.status='in_progress' OR coalesce(v."windowStart",v."targetDate") < ${new Date(start+day).toISOString()}::timestamp)
  ), forms AS (
   SELECT v.id, req.id AS requirement,
     CASE
      WHEN f.source='human' AND f.status IN ('satisfied','not_applicable') AND f."verifiedAt" IS NULL THEN NULL
      WHEN f.status='not_applicable' THEN 0
      WHEN req.kind='scale' OR fv.id IS NULL THEN NULL
      WHEN coalesce(f.status,'missing') = 'missing' AND
       (a.id IS NULL OR (a.status='open' AND r.status='draft' AND r."currentRevisionId" IS NULL)) THEN 1
      WHEN f.status='satisfied' AND a.status='submitted' AND r.status='submitted' AND rev.id IS NOT NULL
       AND CASE WHEN jsonb_typeof(f."evidenceRefs")='array' THEN jsonb_array_length(f."evidenceRefs")=1 ELSE false END
       AND f."evidenceRefs" @> jsonb_build_array(jsonb_build_object('type','formal_response_revision',
          'assignmentId',a.id,'responseId',r.id,'revisionNo',rev."revisionNo",'contentHash',rev."contentHash")) THEN 0
      ELSE NULL
     END AS missing
   FROM visits v
   JOIN public.visit_requirement req ON req."visitPlanId"=v."visitPlanId"
    AND (req."tenantId",req."studyGroupId",req."researchProjectId")=(v."tenantId",v."studyGroupId",v."researchProjectId")
    AND req.required AND req.kind IN ('form_response','scale')
   LEFT JOIN public.form_version fv ON fv.id=req.config->>'formVersionId' AND fv.status IN ('published','locked')
    AND (fv."tenantId",fv."studyGroupId",fv."researchProjectId")=(v."tenantId",v."studyGroupId",v."researchProjectId")
   LEFT JOIN public.visit_requirement_fulfillment f ON f."subjectVisitId"=v.id AND f."visitRequirementId"=req.id
    AND (f."tenantId",f."studyGroupId",f."researchProjectId")=(v."tenantId",v."studyGroupId",v."researchProjectId")
   LEFT JOIN public.form_assignment a ON a."subjectVisitId"=v.id AND a."formVersionId"=fv.id AND NOT a."acceptanceFixture"
    AND (a."tenantId",a."studyGroupId",a."researchProjectId")=(v."tenantId",v."studyGroupId",v."researchProjectId")
    AND a."enrollmentId"=v."enrollmentId" AND a."subjectId"=v."subjectId"
   LEFT JOIN public.form_response r ON r."assignmentId"=a.id
    AND (r."tenantId",r."studyGroupId",r."researchProjectId")=(v."tenantId",v."studyGroupId",v."researchProjectId")
   LEFT JOIN public.form_response_revision rev ON rev.id=r."currentRevisionId" AND rev."responseId"=r.id
    AND (rev."tenantId",rev."studyGroupId",rev."researchProjectId")=(v."tenantId",v."studyGroupId",v."researchProjectId")
    AND rev."assignmentId"=a.id AND rev."formVersionId"=fv.id AND rev."subjectVisitId"=v.id
    AND rev."enrollmentId"=v."enrollmentId" AND rev."subjectId"=v."subjectId" AND rev."protocolVersionId"=v."protocolVersionId"
   WHERE v.opened
  )
  SELECT count(*)::int AS due, count(*) FILTER(WHERE expired)::int AS overdue,
    count(*) FILTER(WHERE expired AND status='in_progress')::int AS started,
    (SELECT CASE WHEN count(*)=count(missing) AND count(*)=count(DISTINCT (id,requirement))
      THEN coalesce(sum(missing),0)::int END FROM forms) AS missing
  FROM visits`;
 if(row?.due!==summary.due)return unavailable();
 if(count(row.started)&&count(summary.overdue)&&row.started+summary.overdue!==row.overdue)return unavailable();
 return {overdue:count(row.overdue)?row.overdue:null,...row.started>0&&{started:row.started},missing:count(row.missing)?row.missing:null};
}
