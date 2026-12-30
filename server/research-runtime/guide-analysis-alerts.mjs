import {createT15AnalysisCore} from '../research-analysis/t15-analysis-core.mjs';
import {statisticsFor} from '../research-analysis/statistical-access.mjs';

const hint=(state,message)=>({state,message});
const unknown=()=>hint('unknown','暂时无法核实统计条件，请在「分析结果」核对计划和本人权限。');
const valid=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(id);

// A stage hint must not walk every subject of every plan. Only the latest
// release of the latest review of each plan can be considered here.
async function currentPlans(db,s,studyId,protocolVersionId){
 return db.$queryRaw`
  SELECT p.id AS plan, p.definition->>'schemaVersion' AS schema,
    CASE WHEN jsonb_typeof(p.definition->'subjectIds')='array' THEN jsonb_array_length(p.definition->'subjectIds') END AS subjects,
    CASE WHEN jsonb_typeof(p.definition->'variables')='array' THEN jsonb_array_length(p.definition->'variables') END AS variables,
    p.definition->>'pairedVisitCode' IS NOT NULL AS paired,
    r.id AS review,r.decision,snap.id AS snapshot
  FROM rh_analysis.plan p
  LEFT JOIN LATERAL (
   SELECT id,decision FROM rh_analysis.plan_review
    WHERE tenant_id=p.tenant_id AND study_group_id=p.study_group_id AND research_project_id=p.research_project_id
      AND study_id=p.study_id AND plan_id=p.id ORDER BY sequence DESC LIMIT 1
  ) r ON true
  LEFT JOIN LATERAL (
   SELECT id,created_at FROM rh_analysis.snapshot
    WHERE tenant_id=p.tenant_id AND study_group_id=p.study_group_id AND research_project_id=p.research_project_id
      AND study_id=p.study_id AND plan_id=p.id AND review_id=r.id
    ORDER BY created_at DESC,id DESC LIMIT 1
  ) snap ON r.decision='approved'
  WHERE p.tenant_id=${s.tenantId} AND p.study_group_id=${s.studyGroupId}
   AND p.research_project_id=${s.researchProjectId} AND p.study_id=${studyId}
   AND p.protocol_version_id=${protocolVersionId}
  ORDER BY snap.created_at DESC NULLS LAST,p.created_at DESC,p.id DESC LIMIT 101`;
}

function unavailable(error){
 const code=error?.code;
 if(error?.status!==409)return unknown();
 if(code==='ANALYSIS_BASELINE_UNAVAILABLE')
  return hint('blocked','请由负责人在「准备研究」核对基线访视，确保唯一且不可重复。');
 if(['ANALYSIS_FORM_UNAVAILABLE','ANALYSIS_FIELD_MAPPING_INVALID'].includes(code))
  return hint('blocked','请核对执行版量表、计分字段与分析计划的对应关系。');
 if(['ANALYSIS_ENROLLMENT_UNAVAILABLE','ANALYSIS_SUBJECT_UNAVAILABLE'].includes(code))
  return hint('blocked','请由有权限的人员核对入组状态、同意记录与分析范围。');
 if(['ANALYSIS_VISIT_UNAVAILABLE','ANALYSIS_PAIR_INVALID','ANALYSIS_VISIT_CHANGED'].includes(code))
  return hint('blocked','请核对计划指定的访视及配对条件，按实际时间窗完成采集后再核对放行。');
 if(code==='ANALYSIS_SOURCE_NOT_REVIEWED')
  return hint('blocked','分析所需表单尚未通过审阅，请先完成集中审阅与锁定。');
 if(code==='ANALYSIS_RAW_SOURCE_UNAVAILABLE')
  return hint('blocked','请核对原件归档、技术质控和使用授权，再重新核对放行。');
 if(code==='ANALYSIS_USE_POLICY_UNAVAILABLE')
  return hint('blocked','请由研究负责人核对执行方案的数据用途与授权范围。');
 if(['ANALYSIS_BASIS_STALE','ANALYSIS_SOURCE_CHANGED','ANALYSIS_SOURCE_UNAVAILABLE','ANALYSIS_PLAN_NOT_APPROVED','ANALYSIS_PLAN_CHANGED'].includes(code)||
    typeof code==='string'&&code.startsWith('QUALITY_'))
  return hint('blocked','当前放行依据已无法通过核验，请重新核对计划版本、来源与质控，勿沿用旧放行。');
 return unknown();
}

// Called inside the existing authorized execution-project transaction. No
// subject record, clinical value or account identifier is returned to chat.
export async function readGuideAnalysisAlerts(db,principal,ctx,{load,protocolVersionId,getAgentAnalysis,summary}={}){
 const {studyId,tenantId,studyGroupId,executionProjectId:researchProjectId}=ctx??{};
 const scope={tenantId,studyGroupId,researchProjectId};
 if(![studyId,protocolVersionId,...Object.values(scope),principal?.accountId].every(valid)||
    !Number.isSafeInteger(principal.authVersion)||ctx.capabilities?.canRead!==true||
    ctx.workflowCapabilities?.canReadAnalysis!==true||Object.entries(scope).some(([k,v])=>principal[k]!==v))return unknown();
 try{
  const core=createT15AnalysisCore({load,requireApprovedSyntheticScope:true});
  const current=await core.authorize(db,principal,scope,studyId);
  if(current.accountId!==principal.accountId||current.authVersion!==principal.authVersion||
     Object.entries(scope).some(([k,v])=>current[k]!==v))return unknown();
  const plans=await currentPlans(db,scope,studyId,protocolVersionId);
  if(!plans.length){
   if(summary?.completed===0)return hint('check','当前执行版尚未查到分析计划，请按访视时间完成采集并核对统计安排。');
   return hint('blocked','当前执行版尚未查到正式分析计划，请负责人核对统计安排并提交计划审核。');
  }
  if(plans.length>100||plans.some(p=>p.schema!=='t15-synthetic-plan-v1'))
   return hint('check','请在「分析结果」按计划核对整研究或批次的审批、放行和运行状态。');
  const approved=plans.filter(p=>p.decision==='approved');
  if(!approved.length){
   if(plans.some(p=>p.decision===null))return hint('review','当前执行版有分析计划待审核，请先由有权限的人员核对，避免重复提交。');
   return hint('blocked','当前执行版没有仍获批准的分析计划，请核对计划状态与版本。');
  }
  const released=approved.filter(p=>p.snapshot);
  if(!released.length)return hint('blocked','当前执行版已批准的分析计划尚无对应放行，请有放行权限的人员先核对来源和质控。');
  const admin=current.role==='tenant_admin'&&current.isTenantAdmin===true;
  const tools=await statisticsFor(db,tenantId,[{id:current.accountId,review:admin}]);
  if(tools.get(current.accountId)?.status!=='ready')
   return hint('blocked','本人统计工具暂不可用，请联系管理员核对统计分析权限及工具授权。');

  // Probe at most one small current release with S05's own immutable basis,
  // consent, source and quality checks. Larger and additional plans stay in S05.
  const p=released[0];
  const mixed=plans.length>1;
  const pending=approved.length>released.length?'另有已批准计划待放行。':plans.some(x=>x.decision===null)?'另有计划待审核。':'';
  const check=()=>hint('check','当前执行版有放行记录。'+pending+'请按目标计划核对来源、质控与已有运行，避免重复计算。');
  if(!Number.isInteger(p.subjects)||!Number.isInteger(p.variables)||p.subjects<1||p.variables<1||
     p.subjects*p.variables*(p.paired?2:1)>12||p.subjects>3)return check();
  const analysis=getAgentAnalysis?.()?.analysis;
  if(typeof analysis?.assertCurrent!=='function')return check();
  let result;
  try{result=await analysis.assertCurrent(db,principal,scope,studyId,p.snapshot,'snapshot');}
  catch(error){
   const reason=unavailable(error);
   if(!mixed||reason.state==='unknown')return reason;
   return hint('check','最近一份放行数据未通过核验，其他计划请分别核对。'+pending+reason.message);
  }
  const b=result?.basis,m=result?.manifest;
  if(b?.type!=='study-analysis-snapshot'||b.planId!==p.plan||b.planReviewId!==p.review||b.snapshotId!==p.snapshot||
     b.studyId!==studyId||b.protocolVersionId!==protocolVersionId||m?.schemaVersion!=='t15-formal-projection-v1'||
     m.studyId!==studyId||m.protocolVersionId!==protocolVersionId||!Number.isSafeInteger(m.rowCount)||m.rowCount<1||
     Object.entries(scope).some(([k,v])=>m.scope?.[k]!==v))return unknown();
  if(mixed)return hint('check','当前执行版最近一份放行数据通过来源核验。'+pending+'请按目标计划核对其他放行与已有结果。');
  return hint('ready','当前计划的放行来源和统计工具已核对。先查看已有运行，确需新计算时再确认开始分析。');
 }catch{return unknown();}
}
