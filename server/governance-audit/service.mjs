import {logicalAccountResult} from '../auth/account-deletion.mjs';
import {auditError,parseAuditQuery,projectAudit,projectProof,safeId,actionLabels,reviewActions} from './contract.mjs';
import {resolveAuditLabels} from './object-labels.mjs';
import {cursorCodec} from '../research-capture/capture-cursor.mjs';
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export function createGovernanceAudit({transact,normalize,cursorSecret}){
 const cursors=cursorCodec(cursorSecret);
 const options=Object.entries(actionLabels).map(([value,label])=>({value,label})).sort((a,b)=>a.label.localeCompare(b.label,'zh-CN'));
 async function current(tx,p){
  if(!p||!safeId(p.tenantId)||!safeId(p.accountId)||!Number.isInteger(p.authVersion))throw auditError(403,'HUB_AUDIT_FORBIDDEN','当前账号无权查看租户审计日志。');
  const a=await tx.account.findFirst({where:{id:p.accountId,tenantId:p.tenantId,status:'active',tenant:{status:'active'}},select:{id:true,role:true,status:true,isTenantAdmin:true,authVersion:true,tenant:{select:{status:true}}}});
  if(!a||a.role!=='tenant_admin'||!a.isTenantAdmin||a.authVersion!==p.authVersion||p.role!==a.role||a.status!=='active'||a.tenant?.status!=='active')throw auditError(403,'HUB_AUDIT_FORBIDDEN','当前账号无权查看租户审计日志。');
 }
 // Fetch the decision only, not report content, plan definitions or review text.
 async function reviewEvidence(tx,p,rows){
  const reviews=rows.filter(r=>reviewActions.has(r.action)&&r.tenantId===p.tenantId&&safeId(r.meta?.requestKey));
  const evidence=new Map();
  if(!reviews.length)return evidence;
  const receipts=await tx.$queryRaw`SELECT o.tenant_id,o.actor_id,o.action,o.audit_id,o.target_id,o.request_key,
   b.id AS study_id,b.study_group_id,b.execution_project_id,
   o.result#>>'{receipt,action}' AS receipt_action,o.result#>>'{receipt,targetId}' AS receipt_target,o.result#>>'{receipt,requestKey}' AS receipt_key,
   CASE WHEN o.action='analysis.report.review' THEN o.result->>'artifactId' ELSE o.result->>'planId' END AS result_target,
   CASE WHEN o.action='analysis.report.review' THEN o.result->>'status' ELSE o.result->>'decision' END AS decision
   FROM rh_research.operation o JOIN rh_research.study_binding b ON b.tenant_id=o.tenant_id AND b.id=o.result->>'studyId'
   WHERE o.tenant_id=${p.tenantId} AND o.audit_id=ANY(${reviews.map(r=>r.id)}::text[])
     AND o.actor_id=ANY(${reviews.map(r=>r.accountId)}::text[]) AND o.request_key=ANY(${reviews.map(r=>r.meta.requestKey)}::text[])`;
  for(const r of reviews){
   const found=receipts.filter(v=>v.audit_id===r.id);
   if(found.length)evidence.set(r.id,projectProof(r,{kind:'analysisDecision',row:found.length===1?found[0]:null}));
  }
  return evidence;
 }
 async function proof(tx,p,r){
  const m=r.meta??{};
  if(r.action==='hub.review.retrieval'&&m.schema==='hub-review-stage.v1'&&hash(m.contextHash)&&safeId(r.target)){
   const job=await tx.knowledgeChatJob.findFirst({where:{id:r.target,tenantId:p.tenantId,accountId:r.accountId,
    studyGroupId:r.studyGroupId,researchProjectId:r.researchProjectId,payload:{path:['hubReviewStage'],equals:m}},select:{id:true}});
   return job?{kind:'review',row:m}:null;
  }
  if(r.action.startsWith('researchhub.protocol.')){const rows=await tx.$queryRaw`SELECT audit_id,actor_id,action,target_id,result FROM rh_research.operation WHERE tenant_id=${p.tenantId} AND audit_id=${r.id} AND actor_id=${r.accountId} LIMIT 2`;return rows.length===1?{kind:'operation',row:rows[0]}:null;}
  if(r.action.startsWith('directory_decision_')&&hash(m.contentHash)){
   const rows=await tx.$queryRaw`SELECT decision_version,decision,audience FROM rh_directory.decision WHERE tenant_id=${p.tenantId} AND assertion_id=${r.target} AND reviewer_account_id=${r.accountId} AND request_hash=${m.contentHash} LIMIT 2`;return rows.length===1?{kind:'decision',row:rows[0]}:null;
  }
  if(r.action.startsWith('directory_team_')&&hash(m.contentHash)){
   const [e]=await tx.$queryRaw`SELECT team_draft FROM rh_directory.entity WHERE tenant_id=${p.tenantId} AND id=${r.target}`;
   const o=e?.team_draft?.operations?.filter(x=>x.actor===r.accountId&&x.hash===m.contentHash&&'directory_team_'+x.operation===r.action);return o?.length===1?{kind:'team',row:o[0].result}:null;
  }
  if(r.action==='update_account'&&m.schemaVersion==='researchhub.account-status.receipt.v1'&&m.result?.id===m.targetAccountId){
   const a=await tx.account.findFirst({where:{id:m.targetAccountId,tenantId:p.tenantId},select:{id:true}});if(a){
    const row=await logicalAccountResult(tx,{tenantId:p.tenantId,accountId:r.accountId},m.requestKey,m.result);
    if((m.operation==='delete_account')!==(row.status==='deleted'))return null;
    return {kind:'account',row};
   }
  }
  if(r.action==='pi_project_member_change'&&m.hubResult?.accountId===r.target){
   const parent=await tx.researchProject.findFirst({where:{tenantId:p.tenantId,id:r.researchProjectId,studyGroupId:r.studyGroupId},select:{id:true}});if(parent)return{kind:'member',row:m.hubResult};
  }
  if(r.action==='researchhub.source_review.receipt'&&m.schemaVersion==='hub-source-review-receipt.v1'&&hash(m.requestHash)&&m.review&&m.input){
   const target=m.kind==='pmc'?m.input.versionId:m.kind==='external'?m.input.documentId:m.input.sourceRecordId??m.input.batchId;
   if(target===r.target)return{kind:'source',row:{kind:m.kind}};
  }
  if(r.action==='hub.token.reconciled'&&m.schema==='rh-token-reconciliation.v1'&&m.result?.id===r.target&&m.result?.status==='settled'&&Number.isSafeInteger(m.actualTokens)&&m.actualTokens>=0&&m.result.actualTokens===m.actualTokens){
   const v=await tx.tokenQuotaReservation.findFirst({where:{tenantId:p.tenantId,id:r.target,status:'settled',accountId:m.affectedAccountId,reconciliationUsageRecordId:m.result.usageRecordId},select:{actualTokens:true}});
   const u=await tx.usageRecord.findFirst({where:{tenantId:p.tenantId,id:m.result.usageRecordId,accountId:m.affectedAccountId},select:{totalTokens:true}});
   if(v?.actualTokens?.toString()===String(m.actualTokens)&&u?.totalTokens===m.actualTokens)return{kind:'billing',row:{actualTokens:m.actualTokens}};
  }
  const n=normalize({action:r.action,meta:r.meta});
  if(n?.schemaVersion==='sensitive-audit.v1'&&n.scope?.tenantId===p.tenantId&&n.scope.studyGroupId===r.studyGroupId&&n.scope.researchProjectId===r.researchProjectId&&n.actor?.accountId===r.accountId)return{kind:'sensitive',row:n};
  return null;
 }
 async function link(tx,p,r,pr){
  if(pr?.kind==='operation'&&r.researchProjectId){
   const project=await tx.researchProject.findFirst({where:{id:r.researchProjectId,tenantId:p.tenantId,status:'active',studyGroupId:r.studyGroupId},select:{id:true}});
   const protocol=project&&await tx.studyProtocolVersion.findFirst({where:{id:r.target,tenantId:p.tenantId,studyGroupId:r.studyGroupId,researchProjectId:project.id,acceptanceFixture:false},select:{id:true}});
   const group=project&&await tx.studyGroup.findFirst({where:{id:r.studyGroupId,tenantId:p.tenantId,status:'active'},select:{id:true}});
   if(protocol&&group){const b=await tx.$queryRaw`SELECT id FROM rh_research.study_binding WHERE tenant_id=${p.tenantId} AND execution_project_id=${project.id} AND study_group_id=${r.studyGroupId} LIMIT 2`;if(b.length===1&&safeId(b[0].id)&&safeId(r.target))return{label:'查看研究方案',href:'/pages/s07/?'+new URLSearchParams({formalPreparation:'1',studyId:b[0].id,protocolId:r.target})};}
  }
  if(pr?.kind==='team'){const rows=await tx.$queryRaw`SELECT id FROM rh_directory.entity WHERE tenant_id=${p.tenantId} AND id=${r.target} AND kind='team' AND archived_at IS NULL AND creation_hub_key='lingshu-xinyu'`;if(rows.length===1)return{label:'查看团队审核记录',href:'/pages/g02/?'+new URLSearchParams({view:'directory-review',team:r.target})};}
  if(pr?.kind==='account'||pr?.kind==='member')return{label:'查看用户与权限',href:'/pages/g03/'};
  if(pr?.kind==='source')return{label:'查看资料审核',href:'/pages/g02/?view=source-review'};
  if(pr?.kind==='billing')return{label:'查看Token对账记录',href:'/pages/g02/?'+new URLSearchParams({view:'token-reconciliation',record:r.target})};
  return null;
 }
 return{
  list:async(p,q={})=>{const f=parseAuditQuery(q);return transact(p,async tx=>{await current(tx,p);const where={tenantId:p.tenantId,...(f.action?{action:f.action}:{}),...(f.target?{target:f.target}:{})};
   const binding={tenant:p.tenantId,actor:p.accountId,version:p.authVersion,take:f.take,action:f.action??null,target:f.target??null};
   const last=f.cursor?cursors.decode(f.cursor,binding,x=>safeId(x?.id)&&typeof x.createdAt==='string'&&Number.isFinite(Date.parse(x.createdAt))&&x.skip===f.skip):null;
   if(f.skip&&!last)throw auditError(400,'HUB_AUDIT_QUERY_INVALID','翻页位置已失效，请重新查询。');
   const seek=last?{...where,OR:[{createdAt:{lt:new Date(last.createdAt)}},{createdAt:new Date(last.createdAt),id:{lt:last.id}}]}:where;
   const [found,total]=await Promise.all([tx.auditLog.findMany({where:seek,select:{id:true,tenantId:true,studyGroupId:true,researchProjectId:true,accountId:true,action:true,target:true,createdAt:true,meta:true},orderBy:[{createdAt:'desc'},{id:'desc'}],take:f.take+1}),tx.auditLog.count({where})]),rows=found.slice(0,f.take);
   const labels=await resolveAuditLabels(tx,p.tenantId,rows),verified=await reviewEvidence(tx,p,rows);
   await current(tx,p);const end=rows.at(-1);return{items:rows.map((r,i)=>({...projectAudit(r,labels[i].actorLabel,verified.get(r.id)),objectLabel:labels[i].objectLabel})),total,...f,nextCursor:found.length>f.take?cursors.encode(binding,{id:end.id,createdAt:new Date(end.createdAt).toISOString(),skip:f.skip+rows.length}):null,actionOptions:options};
  });},
  detail:async(p,id)=>{if(!safeId(id))throw auditError(404,'HUB_AUDIT_NOT_FOUND','该记录不存在或当前不可读取。');return transact(p,async tx=>{await current(tx,p);const r=await tx.auditLog.findFirst({where:{tenantId:p.tenantId,id},select:{id:true,tenantId:true,studyGroupId:true,researchProjectId:true,accountId:true,action:true,target:true,createdAt:true,meta:true}});if(!r)throw auditError(404,'HUB_AUDIT_NOT_FOUND','该记录不存在或当前不可读取。');
   const [{actorLabel,objectLabel}]=await resolveAuditLabels(tx,p.tenantId,[r]);
   const review=(await reviewEvidence(tx,p,[r])).get(r.id);
   const pr=review?null:await proof(tx,p,r),evidence=review??projectProof(r,pr),view={...projectAudit(r,actorLabel,evidence),objectLabel,evidence,navigation:['verified','receipt'].includes(evidence.status)?await link(tx,p,r,pr):null};await current(tx,p);return view;
  });}
 };
}
