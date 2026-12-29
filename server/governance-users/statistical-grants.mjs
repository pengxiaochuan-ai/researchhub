import {auditChanges} from '../audit-changes.mjs';
import {researchError} from '../research-studies/contract.mjs';
import {statisticsFor} from '../research-analysis/statistical-access.mjs';

const action='researchhub.feature_access';
const conflict=()=>{throw researchError(409,'FEATURE_ACCESS_CHANGED','统计授权已有变化，请刷新名单后再操作。');};

// The access tables are account scoped. Keep the original grant and the exact
// row identifiers in the study audit, never delete an inherited or reissued row.
export async function methodOptions(tx,scope,actor,rows){
 const people=rows.map(m=>({id:m.accountId}));
 const states=await statisticsFor(tx,scope.tenantId,people,actor);
 const prior=await tx.auditLog.findMany({where:{...scope,action,target:{in:people.map(p=>p.id)},
  meta:{path:['tool'],equals:'descriptive-statistics'}},select:{id:true,meta:true,target:true}});
 const removed=new Set(prior.map(x=>x.meta.undoId).filter(Boolean));
 const active=new Map();
 for(const row of prior){
  if((row.meta.addedRows||row.meta.grantedRoleId)&&!removed.has(row.id))active.set(row.target,row);
 }
 return rows.map(({accountId,role})=>{
  const state=states.get(accountId),grant=active.get(accountId);
  const analysis=role.menuPermissions?.includes('workbench')&&role.buttonPermissions?.includes('data.analyze')&&role.buttonPermissions?.includes('chat.use');
  const status=!analysis?'role':state?.status??'unavailable';
  const canExtend=role.menuPermissions?.includes('workbench')&&role.buttonPermissions?.includes('chat.use')&&
   ['group','project'].includes(role.dataScope)&&!['pi','methodologist'].includes(role.key);
  const methodAction=grant?(grant.meta.grantedRoleId?'revokeAnalysis':'revokeStatistics'):
   status==='available'?'grantStatistics':
   status==='role'&&canExtend&&['ready','available'].includes(state?.status)?'grantAnalysis':null;
  return {status,methodAction,state,grant};
 });
}

export async function changeStatistics(tx,scope,actor,row,body,digest,roleChange){
 const {accountId,requestKey,action:operation,reason}=body;
 const {method:{state,grant}}=row;
 const base={tenantId:scope.tenantId,accountId,scopeKey:accountId};
 const receipt={accountId,requestKey,action:operation};
 const isGrant=operation==='grantStatistics'||operation==='grantAnalysis';
 const meta={...auditChanges(['featureAccess',!isGrant,isGrant]),tool:'descriptive-statistics',
  requestKey,receipt,digest,reason:reason.trim(),...roleChange};
 if(isGrant){
  if(grant)conflict();
  if(state?.status!=='available'&&!(roleChange&&state?.status==='ready'))conflict();
  const {agentId,skillId,addAgent,addSkill}=state;
  const addedRows={agentId,skillId};
  if(addAgent){
   const entry=await tx.agentAccess.create({data:{...base,agentId,enabled:true}});
   addedRows.access=entry.id;
   addedRows.updatedAt=entry.updatedAt.toISOString();
  }
  if(addSkill)addedRows.assignment=(await tx.skillAssignment.create({data:{...base,agentId,skillId,enabled:true}})).id;
  const actual=(await statisticsFor(tx,scope.tenantId,[{id:accountId}])).get(accountId);
  if(actual?.status!=='ready'||actual.agentId!==agentId||actual.skillId!==skillId)conflict();
  if(addAgent||addSkill)meta.addedRows=addedRows;
 }else{
  if(!grant||grant.target!==accountId)conflict();
  if(grant.meta.addedRows)await removeAdded(tx,base,grant.meta.addedRows);
  meta.undoId=grant.id;
 }
 await tx.auditLog.create({data:{...scope,accountId:actor,action,target:accountId,meta}});
 return receipt;
}

async function removeAdded(tx,base,{agentId,skillId,assignment,access,updatedAt}){
  if(!agentId||!skillId||(!assignment&&!access))conflict();
  if(assignment&&(await tx.skillAssignment.deleteMany({where:{...base,agentId,skillId,id:assignment,enabled:true}})).count!==1)conflict();
  if(access&&(!updatedAt||(await tx.agentAccess.deleteMany({where:{...base,agentId,id:access,updatedAt:new Date(updatedAt),enabled:true}})).count!==1))conflict();
}
