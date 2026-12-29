import {methodOptions,changeStatistics} from './statistical-grants.mjs';
import {auditChanges} from '../audit-changes.mjs';
import {withoutDeletedAccounts} from '../auth/account-deletion.mjs';
import {randomUUID} from 'node:crypto';
import {only,requestHash,researchError,validateMutation} from '../research-studies/contract.mjs';
import {attachmentAccess,collectionPermissions} from '../research-execution/feature-personnel.mjs';

const prefix='rh-feature-';
const audit='researchhub.feature_access';
const labels={workbench:'工作台',subjects:'受试者',data:'数据',knowledge:'知识资料',
 'study.execute':'执行访视','form.fill':'填写表单','data.upload':'上传原件','data.analyze':'数据分析',
 'knowledge.edit':'编辑知识资料','chat.use':'使用对话'};
function conflict(){
 throw researchError(409,'FEATURE_ACCESS_CHANGED','成员或权限已变化，请重新核对后操作。');
}
const hash=data=>requestHash(JSON.parse(JSON.stringify(data)));
const roleFields={id:true,key:true,status:true,dataScope:true,menuPermissions:true,buttonPermissions:true,updatedAt:true};
function completeRole(role,analysisOnly){
 if(analysisOnly)return {menuPermissions:role.menuPermissions,buttonPermissions:[...role.buttonPermissions,'data.analyze'],dataScope:role.dataScope};
 const merged={};
 for(const [field,keys] of Object.entries(collectionPermissions))
  merged[field]=[...new Set([...role[field],...keys])];
 // A minimal invite may have group scope but no workbench. Never give
 // such a member visibility into unrelated studies by enabling workbench.
 merged.dataScope=role.menuPermissions.includes('workbench')?role.dataScope:'project';
 return merged;
}

async function snapshot(tx,scope,actor,target){
 const {tenantId,studyGroupId}=scope;
 const group={tenantId,studyGroupId};
 const rows=await tx.studyGroupMembership.findMany({
  where:{...group,...(target?{accountId:target}:{}),role:{tenantId},
   account:{tenantId,role:'researcher',isTenantAdmin:false,...withoutDeletedAccounts(tenantId)},
   OR:[{account:{researchProjectMemberships:{some:scope}}},{role:{key:{startsWith:prefix}}},{role:{key:{startsWith:'rh-stat-'}}}]},
  select:{id:true,accountId:true,status:true,updatedAt:true,role:{select:roleFields},
   account:{select:{displayName:true,username:true,status:true,updatedAt:true,
    researchProjectMemberships:{where:scope,select:{id:true,status:true,updatedAt:true}}}}},
  orderBy:{accountId:'asc'}
 });
 const allowed=await attachmentAccess(tx,tenantId,rows.map(m=>m.accountId));
 const enabled=await tx.tenantFeatureEntitlement.findFirst({where:{tenantId,featureKey:'study_operations',enabled:true},select:{featureKey:true}});
 const methods=await methodOptions(tx,scope,actor,rows);
 return rows.map((m,index)=>{
  const method=methods[index];
  const {accountId,role,account}=m;
  const active=account.status==='active'&&m.status==='active'&&role.status==='active'&&
   account.researchProjectMemberships[0]?.status==='active';
  const valid=Object.keys(collectionPermissions).every(k=>Array.isArray(role[k])&&role[k].every(x=>typeof x==='string'));
  const missing=valid?Object.entries(collectionPermissions).flatMap(([field,keys])=>
   keys.filter(k=>!role[field].includes(k)).map(k=>labels[k])):['原有权限格式待核对'];
  const agentReady=allowed.has(accountId);
  const action=role.key.startsWith('rh-stat-')?null:role.key.startsWith(prefix)?'revoke':
   enabled&&active&&agentReady&&valid&&missing.length&&['group','project'].includes(role.dataScope)?'grant':null;
  const methodAction=method.grant||enabled&&active&&valid?method.methodAction:null;
  const version=hash({scope,m,action,agentReady,method});
  return {membership:m,method,item:{accountId,statistics:method.status,methodAction,displayName:account.displayName,email:account.username,active,missing,agentReady,action,version}};
 });
}

async function previous(tx,scope,actor,requestKey){
 if(requestKey===undefined)return;
 validateMutation({requestKey});
 const entries=await tx.auditLog.findMany({where:{...scope,accountId:actor,action:audit,
  meta:{path:['requestKey'],equals:requestKey}},select:{meta:true},take:2});
 if(entries.length>1)conflict();
 return entries[0]?.meta;
}

export async function featureAccessList(tx,scope,actor,query){
 only(query,['studyGroupId','requestKey']);
 const receipt=(await previous(tx,scope,actor,query.requestKey))?.receipt??null;
 return {items:(await snapshot(tx,scope,actor)).map(r=>r.item),receipt};
}

async function restore(tx,scope,m){
 const {tenantId,studyGroupId}=scope;
 const [record,duplicate]=await tx.auditLog.findMany({where:{tenantId,studyGroupId,action:audit,target:m.accountId,
  meta:{path:['grantedRoleId'],equals:m.role.id}},select:{meta:true},take:2});
 const meta=record?.meta;
 if(!meta||duplicate||meta.membershipId!==m.id||meta.grantedDigest!==hash(m.role))conflict();
 const original=await tx.permissionRole.findFirst({where:{id:meta.originalRoleId,tenantId,status:'active'},select:roleFields});
 if(!original||meta.originalDigest!==hash(original))conflict();
 return original;
}

// Invoked inside the same tenant authorization lock as G02 member changes.
// No browser-supplied role keys, permission arrays or account flags.
export async function changeFeatureAccess(tx,scope,actor,body){
 only(body,['studyGroupId','action','version','accountId','requestKey','reason']);
 validateMutation(body);
 const {accountId,requestKey,action,reason,version}=body;
 if(typeof accountId!=='string'||!/^[-\w]{1,160}$/.test(accountId)||accountId===actor||
    !['grant','revoke','grantStatistics','revokeStatistics','grantAnalysis','revokeAnalysis'].includes(action)||typeof reason!=='string'||!reason.trim()||reason.length>500||
    typeof version!=='string'||!/^[a-f0-9]{64}$/.test(version))
  throw researchError(400,'FEATURE_ACCESS_INVALID','请核对成员和授权说明。');
 const digest=hash({scope,body});
 const prior=await previous(tx,scope,actor,requestKey);
 if(prior){
  if(prior.digest!==digest)conflict();
  return prior.receipt;
 }
 const [row]=await snapshot(tx,scope,actor,accountId);
 if(!row||row.item.version!==version)conflict();
 const analysisOnly=action==='grantAnalysis'||action==='revokeAnalysis';
 if(![row.item.action,row.item.methodAction].includes(action))conflict();
 if(action==='grantStatistics'||action==='revokeStatistics')return changeStatistics(tx,scope,actor,row,body,digest);
 if(action==='revokeAnalysis'&&row.method.grant?.meta.grantedRoleId!==row.membership.role.id)conflict();
 const {membership:m}=row;
 const {tenantId,studyGroupId}=scope;
 const grant=action==='grant'||action==='grantAnalysis';
 const replacement=grant?await tx.permissionRole.create({data:{tenantId,key:(analysisOnly?'rh-stat-':prefix)+randomUUID(),
  name:analysisOnly?'研究统计分析':'多模态采集与分析',...completeRole(m.role,analysisOnly)},select:roleFields}):await restore(tx,scope,m);
 const changed=await tx.studyGroupMembership.updateMany({where:{tenantId,studyGroupId,id:m.id,accountId,
  status:m.status,roleId:m.role.id,updatedAt:m.updatedAt},data:{roleId:replacement.id}});
 if(changed.count!==1)conflict();
 if(!grant){
  const retired=await tx.permissionRole.updateMany({where:{tenantId,id:m.role.id,builtin:false,key:m.role.key,
   updatedAt:m.role.updatedAt,memberships:{none:{}}},data:{status:'disabled'}});
  if(retired.count!==1)conflict();
 }
 const roleChange={membershipId:m.id,fromRoleId:m.role.id,toRoleId:replacement.id,
  ...(grant?{originalRoleId:m.role.id,originalDigest:hash(m.role),grantedRoleId:replacement.id,
   grantedDigest:hash(replacement),added:analysisOnly?['数据分析']:row.item.missing}:{})};
 if(analysisOnly)return changeStatistics(tx,scope,actor,row,body,digest,roleChange);
 const receipt={accountId,action,requestKey};
 await tx.auditLog.create({data:{...scope,accountId:actor,action:audit,target:accountId,
  meta:{...auditChanges(['featureAccess',!grant,grant]),requestKey,digest,receipt,reason:reason.trim(),...roleChange}}});
 return receipt;
}
