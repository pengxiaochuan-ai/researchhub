// A completed job cannot be cancelled. A correction makes its old run
// permanently unreviewable. Only a confirmed replacement for that exact
// plan, actor and revised response can retire the pending work item.
export async function allPendingMethodsReplaced(tx, scope, accountId, terminal) {
 const [proof] = await tx.$queryRaw`
   SELECT count(*) > 0 AND bool_and(EXISTS (
     SELECT 1 FROM rh_analysis.execution_job job
     JOIN rh_analysis.snapshot prev ON prev.id=job.snapshot_id AND prev.tenant_id=job.tenant_id
       AND prev.study_group_id=job.study_group_id AND prev.research_project_id=job.research_project_id
       AND prev.study_id=job.study_id AND prev.plan_id=job.plan_id AND prev.manifest_hash=job.manifest_hash
     JOIN rh_analysis.snapshot curr ON curr.tenant_id=prev.tenant_id AND curr.study_id=prev.study_id
       AND curr.study_group_id=prev.study_group_id AND curr.research_project_id=prev.research_project_id
       AND curr.plan_id=prev.plan_id AND curr.created_at>prev.created_at AND curr.manifest_hash<>prev.manifest_hash
     JOIN rh_analysis.execution_job done ON done.tenant_id=curr.tenant_id AND done.snapshot_id=curr.id
       AND done.study_group_id=curr.study_group_id AND done.research_project_id=curr.research_project_id
       AND done.study_id=curr.study_id AND done.actor_id=job.actor_id AND done.plan_id=curr.plan_id
       AND done.manifest_hash=curr.manifest_hash AND done.status='completed' AND done.branch='ordinary'
     JOIN public.research_method_run replacement ON replacement.id=done.checkpoint #>> '{targets,0,runId}'
       AND replacement."tenantId"=m."tenantId" AND replacement."studyGroupId"=m."studyGroupId"
       AND replacement."researchProjectId"=m."researchProjectId" AND replacement."accountId"=m."accountId"
       AND replacement.environment #>> '{researchAnalysisJob,jobId}'=done.id
       AND replacement."inputSummary"->>'snapshotId'=curr.id AND replacement."inputSummary"->>'studyId'=curr.study_id
       AND replacement."skillKey"=m."skillKey" AND replacement.status='completed' AND replacement."reviewStatus"='confirmed'
     CROSS JOIN LATERAL jsonb_path_query(prev.manifest,'$.rows[*].cells[*].source.ref') oldref
     JOIN public.form_response r ON r.id=oldref->>'responseId' AND r."assignmentId"=oldref->>'assignmentId'
       AND r."tenantId"=m."tenantId" AND r."studyGroupId"=m."studyGroupId" AND r."researchProjectId"=m."researchProjectId"
     JOIN public.form_response_revision past ON past."responseId"=r.id
       AND past."revisionNo"::text=oldref->>'revisionNo' AND past."contentHash"=oldref->>'contentHash'
     JOIN public.form_response_revision live ON live.id=r."currentRevisionId" AND live."responseId"=r.id
       AND live."revisionNo">past."revisionNo"
     WHERE m.status='needs_review'
       AND job.id=(m.environment #>> '{researchAnalysisJob,jobId}')
       AND job.tenant_id=m."tenantId" AND job.study_group_id=m."studyGroupId"
       AND job.research_project_id=m."researchProjectId" AND job.actor_id=m."accountId"
       AND job.study_id=m."inputSummary"->>'studyId' AND job.snapshot_id=m."inputSummary"->>'snapshotId'
       AND job.branch='ordinary' AND job.status='completed' AND job.checkpoint #>> '{targets,0,runId}'=m.id
       AND m."skillKey"='descriptive-statistics' AND m."reviewStatus"='pending_review'
       AND jsonb_path_exists(curr.manifest,
         '$.rows[*].cells[*].source.ref ? (@.responseId == $rid && @.assignmentId == $aid && @.revisionNo == $rev && @.contentHash == $digest)',
         jsonb_build_object('rid',r.id,'aid',r."assignmentId",'rev',live."revisionNo",'digest',live."contentHash"))
   )) AS replaced
   FROM public.research_method_run m
     WHERE m."tenantId"=${scope.tenantId} AND m."studyGroupId"=${scope.studyGroupId}
       AND m."researchProjectId"=${scope.researchProjectId} AND m."accountId"=${accountId} AND m.status NOT IN (SELECT unnest(${terminal}::text[]))`;
 return proof?.replaced === true;
}
