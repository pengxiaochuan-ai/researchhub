// Call after the formal reader has authorized access to this exact assignment.
// Recheck the live revision so a correction cannot inherit a previous review.
export async function currentReturnReason(tx,scope,assignmentId,response){
 if(response?.review!=='review_returned')return response;
 const ref=response.ref;
 if(!ref||ref.assignmentId!==assignmentId||ref.responseId!==response.id)return response;
 const [review]=await tx.$queryRaw`SELECT e.action,e.reason
   FROM public.form_response r
   JOIN public.form_response_revision rev ON rev.id=r."currentRevisionId" AND rev."responseId"=r.id
   JOIN public.form_response_review_event e ON e."revisionId"=rev.id AND e."responseId"=r.id
     AND e."tenantId"=r."tenantId" AND e."studyGroupId"=r."studyGroupId" AND e."researchProjectId"=r."researchProjectId"
   WHERE r."tenantId"=${scope.tenantId} AND r."studyGroupId"=${scope.studyGroupId} AND r."researchProjectId"=${scope.researchProjectId}
     AND r.id=${ref.responseId} AND r."assignmentId"=${assignmentId} AND r.version=${response.version}
     AND rev."revisionNo"=${ref.revisionNo} AND rev."contentHash"=${ref.contentHash}
     AND e.action IN ('review_approved','review_returned') ORDER BY e.id DESC LIMIT 1`;
 return review?.action==='review_returned'&&typeof review.reason==='string'&&review.reason.trim()
  ?{...response,returnReason:review.reason.trim()}:response;
}
