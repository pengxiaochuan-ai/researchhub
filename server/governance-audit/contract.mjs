import {describeAudit,guideUsage} from './read-changes.mjs';
import {actionLabels} from './action-labels.mjs';
export {actionLabels};
export const safeId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(v);
const code=v=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{1,128}$/.test(v);
export const auditError=(status,code,message)=>Object.assign(Error(message),{status,code});
export function parseAuditQuery(q={}){
 if(!q||typeof q!=='object'||Array.isArray(q)||Object.keys(q).some(k=>!['take','skip','action','target','cursor'].includes(k)))throw auditError(400,'HUB_AUDIT_QUERY_INVALID','查询条件无效。');
 const integer=(v,d,min,max)=>{if(v===undefined)return d;if(!/^(0|[1-9]\d*)$/.test(String(v))||!Number.isSafeInteger(Number(v))||Number(v)<min||Number(v)>max)throw auditError(400,'HUB_AUDIT_QUERY_INVALID','分页条件无效。');return Number(v);};
 if(q.action!==undefined&&!code(q.action)||q.target!==undefined&&!safeId(q.target))throw auditError(400,'HUB_AUDIT_QUERY_INVALID','请选择操作类型或输入有效对象标识。');
 if(q.cursor!==undefined&&(typeof q.cursor!=='string'||q.cursor.length>4096))throw auditError(400,'HUB_AUDIT_QUERY_INVALID','翻页位置无效，请重新查询。');
 return {take:integer(q.take,20,1,100),skip:integer(q.skip,0,0,100000),...(q.cursor?{cursor:q.cursor}:{}),...(q.action?{action:q.action}:{}),...(q.target?{target:q.target}:{})};
}
export function projectAudit(row,actorLabel,evidence){
 const known=typeof row.action==='string'&&Object.hasOwn(actionLabels,row.action),info=known?describeAudit(row):{};
 const verified=evidence?.status==='verified'||evidence?.status==='receipt';
 const verifiedResult=verified?evidence.fields.find(f=>['该次提交后的状态','该次提交后的账号状态','审核决定','该次成员状态','检索状态'].includes(f.label))?.value:null;
 const result=evidence?.status==='unavailable'?'结果待核对':verifiedResult??info.result??(verified?'已核对原记录':'未记录结果');
 return {id:row.id,createdAt:new Date(row.createdAt).toISOString(),actionCode:code(row.action)?row.action:null,
  actionLabel:known?info.name??actionLabels[row.action]:'其他操作',actorLabel:actorLabel||'操作者未记录',
  objectId:safeId(row.target)?row.target:null,result};
}
const unavailable=()=>({status:'unavailable',label:'该记录的依据尚不能核验，不能据此判定操作结果',fields:[]});
const states={draft:'草稿',pending_review:'待审核',approved:'已批准',executing:'执行中',released:'已放行',active:'有效',disabled:'已停用',deleted:'已删除'};
function proofDetails(log,proof){
 if(!proof){if(!Object.hasOwn(actionLabels,log.action))return{status:'unrecognized',label:'历史操作类型尚未识别，仅展示基本记录',fields:[]};if(!log.meta||!Object.keys(log.meta).length)return{status:'missing',label:'原记录未保存决定或版本依据',fields:[]};return unavailable();}const r=proof.row,fields=[];
 if(proof.kind==='review'&&log.action==='hub.review.retrieval'){
  const state={snapshot:'沿用已核对文献',complete:'索引查询完成',partial:'部分索引或记录未读取',failed:'索引读取失败'};
  if(!r||!Object.hasOwn(state,r.status)||![r.records,r.abstracts].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=10)||r.abstracts>r.records)return unavailable();
  return{status:'receipt',label:'仅核对检索范围，模型用量请查用量与对账',fields:[
   {label:'检索状态',value:state[r.status]},{label:'本批记录',value:String(r.records)},{label:'可供综合的摘要',value:String(r.abstracts)}]};
 }
 if(proof.kind==='operation'){
  if(r?.audit_id!==log.id||r.actor_id!==log.accountId||r.action!==(log.action??'').replace(/^researchhub\./,'')||r.target_id!==log.target)return unavailable();
  const p=r.result?.protocol;if(!p||p.id!==log.target||!Number.isSafeInteger(p.versionNumber)||!Object.hasOwn(states,p.status))return unavailable();
  fields.push({label:'方案版本',value:String(p.versionNumber)},{label:'该次提交后的状态',value:states[p.status]});
 }else if(proof.kind==='decision'){
  if(!r||!['approve','revoke','reject'].includes(r.decision)||!Number.isSafeInteger(r.decision_version))return unavailable();
  fields.push({label:'审核决定',value:({approve:'批准',revoke:'撤回',reject:'不批准'})[r.decision]},{label:'决定版本',value:String(r.decision_version)});
 }else if(proof.kind==='team'){
  if(!r||!Number.isSafeInteger(r.version))return unavailable();fields.push({label:'该次团队草稿版本',value:String(r.version)});
 }else if(proof.kind==='account'){
  if(!r||!safeId(r.id)||!Object.hasOwn(states,r.status))return unavailable();fields.push({label:'该次提交后的账号状态',value:states[r.status]});
 }else if(proof.kind==='member'){
  if(!r||!['active','disabled'].includes(r.status)||!['project_manager','researcher','data_manager'].includes(r.roleKey))return unavailable();fields.push({label:'该次成员状态',value:states[r.status]},{label:'研究角色',value:({project_manager:'研究负责人',researcher:'科研人员',data_manager:'数据管理员'})[r.roleKey]});
 }else if(proof.kind==='source'){
  if(!r||!['pmc','external','workbook'].includes(r.kind))return unavailable();fields.push({label:'资料类型',value:({pmc:'开放全文',external:'外部资料',workbook:'书目表格'})[r.kind]});
  return{status:'receipt',label:'原提交回执已保留，展示与AI用途仍以当前审核状态为准',fields};
 }else if(proof.kind==='billing'){
  if(!r||!Number.isSafeInteger(r.actualTokens)||r.actualTokens<0)return unavailable();fields.push({label:'该次已结算Token',value:String(r.actualTokens)});
 }else if(proof.kind==='sensitive'){
  fields.push({label:'记录类型',value:'标准化敏感操作审计'});
 }else return unavailable();
 return{status:'verified',label:'已核对原版本或提交记录',fields};
}

export const reviewActions=new Set(['researchhub.analysis.plan.review','researchhub.full.analysis.plan.review','researchhub.analysis.report.review']);
function analysisDecision(log,r){
 const report=log.action==='researchhub.analysis.report.review',m=log.meta;
 if(!r||!reviewActions.has(log.action)||!safeId(log.target)||!safeId(log.accountId)||!safeId(r.study_id)||
    !safeId(log.studyGroupId)||!safeId(log.researchProjectId)||!safeId(log.tenantId)||!safeId(m?.requestKey)||
    r.tenant_id!==log.tenantId||r.actor_id!==log.accountId||r.audit_id!==log.id||r.target_id!==log.target||
    r.action!==log.action.slice('researchhub.'.length)||r.request_key!==m.requestKey||
    r.study_group_id!==log.studyGroupId||r.execution_project_id!==log.researchProjectId||
    r.receipt_action!==r.action||r.receipt_target!==r.target_id||r.receipt_key!==r.request_key||
    r.result_target!==r.target_id||(report?m.artifactId!==r.target_id||m.studyId!==r.study_id:m.planId!==r.target_id))return unavailable();
 const decisions=report?{approved:'已批准',changes_requested:'待修改'}:{approved:'已批准',revoked:'已撤销'};
 if(typeof r.decision!=='string'||!Object.hasOwn(decisions,r.decision))return unavailable();
 const after=decisions[r.decision],existing=describeAudit(log).changes[0];
 if(existing&&existing.after!==after)return unavailable();
 return {status:'verified',label:'已核对本次审核回执',fields:[{label:'审核决定',value:after}],
  changes:[existing??{label:report?'报告状态':'统计计划状态',before:null,after}]};
}
export function projectProof(log,proof){
 if(log.action?.startsWith('hub.guide.intent.')){
  const record=guideUsage(log);
  return record?{status:'recorded',label:'按原操作记录核对，回执与结算分开记录',fields:record.fields,changes:[]}:unavailable();
 }
 if(proof?.kind==='analysisDecision')return analysisDecision(log,proof.row);
 const evidence=proofDetails(log,proof);
 if(typeof log.action!=='string'||!Object.hasOwn(actionLabels,log.action))return evidence;
 const info=describeAudit(log);
 if(proof){
  if(evidence.status==='unavailable')return evidence;
  if(proof.kind==='account'&&(!log.meta?.result||proof.row.id!==log.meta.result.id||!info.result||
     (proof.row.status==='deleted')!==(log.meta.operation==='delete_account')))return unavailable();
  if(proof.kind==='operation'&&info.changes.length&&info.changes[0].after!==states[proof.row.result.protocol.status])return unavailable();
  if(proof.kind==='operation'&&!info.changes.length&&['researchhub.protocol.submit','researchhub.protocol.return','researchhub.protocol.approve','researchhub.protocol.activate'].includes(log.action)){
   info.changes.push({label:'方案状态',before:null,after:states[proof.row.result.protocol.status]});
  }
  return {...evidence,changes:info.changes};
 }
 // Failed receipt verification must not silently fall back to the snapshot.
 if((log.action==='update_account'&&log.meta?.schemaVersion==='researchhub.account-status.receipt.v1')||
    (log.action==='pi_project_member_change'&&log.meta?.hubResult))return evidence;
 if(info.result||info.changes.length)return {status:'recorded',
  label:info.changes.length?'按操作时保存的记录展示':'本次操作未记录字段变更',
  changes:info.changes,fields:[]};
 return evidence;
}
