import {withoutPlatformOperators} from '../platform/operator-scope.mjs';
import {safeId} from './contract.mjs';

const directAccounts=new Set([
 'hub.acceptance.g03.disabled_fixture','hub.token.account_quota_changed','researchhub.feature_access',
 'wp02_public_registration_confirmed','wp02_self_password_reset','wp02_profile_display_name_updated',
 'pi_project_member_change','research_identity_establish','research_identity_save','grant_capability','revoke_capability',
 'assign_study_group_member','remove_study_group_member'
]);
const ownAccount=new Set(['login','logout','researchhub.session.logout']);
const sessionAction=action=>/^(knowledge_session_|knowledge_message_|session_|hub_session_|hub_command_|hub_media_|hub\.review\.)/.test(action);
const projectActions=new Set(['create_research_project','update_research_project']);
const groupActions=new Set(['create_study_group','update_study_group']);
const projectMember=({action,target})=>['assign_research_project_member','remove_research_project_member'].includes(action)&&typeof target==='string'?target.match(/^([a-zA-Z0-9_-]{1,160}):([a-zA-Z0-9_-]{1,160})$/):null;
const projectId=r=>r.researchProjectId||(projectActions.has(r.action)?r.target:projectMember(r)?.[1]);
const legacyUsername=r=>(r.action==='create_account'||r.action==='reset_password'||r.action==='update_account'&&!r.meta?.schemaVersion)&&typeof r.target==='string'&&r.target.length>0&&r.target.length<=254?r.target:null;
const tokenAction=action=>/^(hub\.token\.(attempt|execution)\.|token_quota_reservation_|token_quota_reconciliation_required$)/.test(action);
const reservationAction=action=>/^(hub\.guide\.intent\.(started|receipt|settled)|hub\.token\.(hold_advanced|hold_recovered|hold_recovery_pending|provider_receipt|reconciled)|token_quota_reconciliation_(released|settled))$/.test(action);
const unique=values=>[...new Set(values.filter(safeId))];
function display(value,id){
 if(typeof value!=='string')return null;
 const name=value.trim();
 if(!name||name===id||name.length>300||/[@\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(name))return null;
 if(/^(?:[a-f\d]{32,}|[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}|c[a-z\d]{24})$/i.test(name))return null;
 return name;
}
function accountTarget({action,target,accountId,meta}){
 if(ownAccount.has(action))return accountId;
 if(directAccounts.has(action))return target;
 if(action==='update_account'&&meta?.schemaVersion==='researchhub.account-status.receipt.v1'&&meta.targetAccountId===meta.result?.id)return meta.targetAccountId;
 if(projectMember({action,target}))return projectMember({action,target})[2];
 if(sessionAction(action)||tokenAction(action))return accountId;
 return null;
}

// The directory title can change after the execution project was created.
// Do not substitute a different group, a removed project or a private session title.
async function projectNames(tx,tenantId,rows){
 const projects=unique(rows.map(projectId));
 const intents=unique(rows.filter(r=>/^researchhub\.(intent\.|study\.create$)/.test(r.action)).map(r=>r.target));
 if(!projects.length&&!intents.length)return new Map();
 const records=await tx.$queryRaw`
   SELECT p.id,p."studyGroupId" AS gid,COALESCE(i.title,p.name) AS title,'project' AS kind
   FROM public.research_project p
   JOIN public.study_group g ON g.id=p."studyGroupId" AND g."tenantId"=p."tenantId" AND g.status='active'
   LEFT JOIN rh_research.study_binding b ON b.execution_project_id=p.id AND b.tenant_id=p."tenantId" AND b.study_group_id=g.id AND b.is_default
   LEFT JOIN rh_research.project_intent i ON i.id=b.project_intent_id AND i.tenant_id=b.tenant_id
   WHERE p."tenantId"=${tenantId} AND p.status='active' AND p.id=ANY(${projects}::text[])
     AND NOT EXISTS(SELECT 1 FROM rh_research.operation o WHERE o.tenant_id=p."tenantId" AND o.action='intent.delete' AND o.target_id=i.id)
   UNION ALL
   SELECT i.id,b.study_group_id AS gid,i.title,'intent' AS kind FROM rh_research.project_intent i
   LEFT JOIN rh_research.study_binding b ON b.tenant_id=i.tenant_id AND b.project_intent_id=i.id AND b.is_default
   LEFT JOIN public.research_project p ON p."tenantId"=i.tenant_id AND p.id=b.execution_project_id AND p."studyGroupId"=b.study_group_id
   LEFT JOIN public.study_group g ON g."tenantId"=i.tenant_id AND g.id=b.study_group_id
   WHERE i.tenant_id=${tenantId} AND i.id=ANY(${intents}::text[])
     AND NOT EXISTS(SELECT 1 FROM rh_research.operation o WHERE o.tenant_id=i.tenant_id AND o.action='intent.delete' AND o.target_id=i.id)
     AND (b.id IS NULL OR (p.status='active' AND g.status='active'))`;
 return new Map(records.map(r=>[r.kind+':'+r.id,r]));
}

export async function resolveAuditLabels(tx,tenantId,rows){
 const admissionIds=unique(rows.filter(r=>r.action.startsWith('hub.admission.')).map(r=>r.target));
 const academicIds=unique(rows.filter(r=>r.action.startsWith('hub.academic.')).map(r=>r.target));
 const applications=admissionIds.length?await tx.$queryRaw`SELECT id,account_id FROM rh_admission.application
   WHERE tenant_id=${tenantId} AND hub_key='lingshu-xinyu' AND id=ANY(${admissionIds}::text[])`:[];
 const contents=academicIds.length?await tx.$queryRaw`SELECT id,draft->>'title' AS title FROM rh_academic.content
   WHERE tenant_id=${tenantId} AND hub_key='lingshu-xinyu' AND status<>'deleted' AND id=ANY(${academicIds}::text[])`:[];
 const reservationIds=unique(rows.filter(r=>reservationAction(r.action)).map(r=>r.target));
 const quota=reservationIds.length?await tx.tokenQuotaReservation.findMany({where:{tenantId,id:{in:reservationIds}},select:{id:true,accountId:true}}):[];
 const usageAccounts=new Map(quota.map(q=>[q.id,q.accountId]));
 const groupIds=unique(rows.filter(r=>groupActions.has(r.action)).map(r=>r.studyGroupId));
 const groups=groupIds.length?await tx.studyGroup.findMany({where:{tenantId,id:{in:groupIds},status:'active'},select:{id:true,name:true}}):[];
 const groupNames=new Map(groups.map(g=>[g.id,display(g.name,g.id)]));
 const admissions=new Map(applications.map(a=>[a.id,a.account_id]));
 const articles=new Map(contents.map(c=>[c.id,display(c.title,c.id)]));
 const target=r=>r.action.startsWith('hub.admission.')?admissions.get(r.target):reservationAction(r.action)?usageAccounts.get(r.target):accountTarget(r);
 const ids=unique(rows.flatMap(r=>[r.accountId,target(r)]));
 // Legacy account mutations stored only the username as the target.
 const handles=[...new Set(rows.map(legacyUsername).filter(Boolean))];
 const match=handles.length?{OR:[{id:{in:ids}},{username:{in:handles}}]}:{id:{in:ids}};
 const records=ids.length||handles.length?await tx.account.findMany({where:{tenantId,...match,...withoutPlatformOperators},select:{id:true,displayName:true,...(handles.length?{username:true}:{})}}):[];
 const names=new Map(records.map(a=>[a.id,display(a.displayName,a.id)]));
 const legacyNames=new Map(records.filter(a=>a.username).map(a=>[a.username,names.get(a.id)]));
 const projects=await projectNames(tx,tenantId,rows);

 function objectLabel(r){
  const a=r.action;
  const account=legacyNames.get(legacyUsername(r))||names.get(target(r));
  const p=projects.get('project:'+projectId(r));
  const project=p&&p.gid===r.studyGroupId?display(p.title,p.id):null;
  if(groupActions.has(a))return groupNames.get(r.studyGroupId)||'课题组（名称不可用）';
  if(a.startsWith('hub.academic.'))return articles.get(r.target)||'资讯与活动（标题不可用）';
  if(a.startsWith('hub.admission.'))return account?'加入申请 · '+account:'加入申请（账号名称不可用）';
  if(sessionAction(a))return '岐研 AI 对话'+(project||account?' · '+(project||account):'');
  if(tokenAction(a)||reservationAction(a))return account?'Token 用量 · '+account:'Token 用量';
  if(ownAccount.has(a)||directAccounts.has(a)||a==='update_account'||legacyUsername(r)||projectMember(r)){
   const label=account?'账号 · '+account:'账号（名称不可用）';
   return project&&(a==='pi_project_member_change'||projectMember(r))?project+' · '+label:label;
  }
  if(/^researchhub\.(intent\.|study\.create$)/.test(a)){
   const intent=projects.get('intent:'+r.target);
   const name=!r.researchProjectId&&(!r.studyGroupId||r.studyGroupId===intent?.gid)?display(intent?.title,intent?.id):null;
   return project||name||'课题（名称不可用）';
  }
  if(project)return /^(?:researchhub\.subject\.|create_subject$|subject_|update_subject$)/.test(a)?project+' · 受试者记录':project;
  if(a.startsWith('directory_'))return '团队与人员资料';
  if(a==='researchhub.source_review.receipt')return '来源资料';
  if(projectId(r))return '课题（名称不可用）';
  return '对象名称未记录';
 }
 return rows.map(r=>({actorLabel:names.get(r.accountId),objectLabel:objectLabel(r)}));
}
