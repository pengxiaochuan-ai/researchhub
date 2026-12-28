// Shared with the paged queue. Only the aggregate retains completed history.
export const activeProtocols=['executing','superseded'];
export const activeEnrollments=['enrolled','grouped','in_progress'];
export const openVisits=['planned','due_soon','overdue','in_progress','deviation'];

export async function visitSummary(tx,scope,start,end){
 // Prisma DateTime is a UTC timestamp without time zone. Reuse the queue's
 // Beijing boundaries even when the connection has a different time zone.
 const [counts]=await tx.$queryRaw`
  WITH scoped AS (
   SELECT v."subjectId", p.id AS plan, p.name, v.status, v."scheduleState",
          v."windowEnd" < ${start.toISOString()}::timestamp AS expired,
          v."targetDate" AS target,
          (v."scheduleState"='scheduled' AND v.status <> 'completed'
           AND (v.status='in_progress' OR coalesce(v."windowStart",v."targetDate") < ${end.toISOString()}::timestamp)) AS due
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
   WHERE v."tenantId"=${scope.tenantId} AND v."studyGroupId"=${scope.studyGroupId}
    AND v."researchProjectId"=${scope.researchProjectId} AND NOT v."acceptanceFixture"
    AND q.status=ANY(${activeProtocols}::text[])
    AND (e.status=ANY(${activeEnrollments}::text[]) OR (e.status='completed' AND v.status='completed'))
    AND ((v.status='completed' AND v."scheduleState"='scheduled')
         OR (v.status=ANY(${openVisits}::text[]) AND v."scheduleState" IN ('scheduled','pending_anchor')))
  ), batches AS (
   SELECT *, CASE WHEN "scheduleState"='scheduled' AND NOT due AND status NOT IN ('completed','overdue')
                  AND target >= ${end.toISOString()}::timestamp
                  THEN (target + interval '8 hours')::date END AS future_day
   FROM scoped
  ), upcoming AS (
   SELECT future_day, count(*)::int AS visits, count(DISTINCT "subjectId")::int AS subjects,
          CASE WHEN min(plan)=max(plan) THEN min(name) END AS plan_name
   FROM batches WHERE future_day=(SELECT min(future_day) FROM batches)
   GROUP BY future_day
  ), totals AS (
   SELECT count(*) FILTER (WHERE "scheduleState"='scheduled')::int AS total,
          count(*) FILTER (WHERE status='completed')::int AS completed,
          count(*) FILTER (WHERE "scheduleState"='pending_anchor')::int AS "pendingAnchor",
          count(*) FILTER (WHERE due)::int AS due,
          count(*) FILTER (WHERE due AND status <> 'in_progress' AND (status='overdue' OR expired))::int AS overdue
   FROM batches
  )
  SELECT totals.*, to_char(future_day,'YYYY-MM-DD') AS day, visits, subjects, plan_name AS "planName"
  FROM totals LEFT JOIN upcoming ON true`;
 const {total,completed,pendingAnchor,due,overdue,day,visits,subjects,planName}=counts;
 return {total,completed,pendingAnchor,due,overdue,next:day?{day,visits,subjects,planName}:null};
}
