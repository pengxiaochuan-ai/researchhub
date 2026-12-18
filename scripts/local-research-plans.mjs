import assert from 'node:assert/strict';
import {coreSourcePath} from '../server/research-runtime/dependencies.mjs';
import {createResearchPlans} from './research-plan-service.mjs';

export async function createLocalResearchPlans(options){
 const {ids,prisma,require}=options;
 const {lockAuthorizationMutation}=require(coreSourcePath('common/worker-publication'));
 // Apply once, to exactly the two already-approved fixture memberships. Never restore revoked grants on restart.
 await prisma.elevated.$transaction(async tx=>{
  await lockAuthorizationMutation(tx,ids.tenant);
  if(await tx.auditLog.findFirst({where:{tenantId:ids.tenant,action:'local_research_plan_authorized',target:ids.role}}))return;
  const members=await tx.studyGroupMembership.findMany({where:{tenantId:ids.tenant,studyGroupId:ids.group,roleId:ids.role},select:{accountId:true}});
  assert.deepEqual(members.map(x=>x.accountId).sort(),[ids.owner,ids.admin].sort());
  const role=await tx.permissionRole.findUnique({where:{id:ids.role}});assert.equal(role.tenantId,ids.tenant);
  await tx.permissionRole.update({where:{id:ids.role},data:{menuPermissions:[...new Set([...role.menuPermissions,'artifacts'])],buttonPermissions:[...new Set([...role.buttonPermissions,'artifact.read','artifact.create','artifact.edit'])]}});
  await tx.auditLog.create({data:{tenantId:ids.tenant,studyGroupId:ids.group,researchProjectId:ids.project,accountId:ids.admin,action:'local_research_plan_authorized',target:ids.role,meta:{accounts:[ids.owner,ids.admin],menus:['artifacts'],buttons:['artifact.read','artifact.create','artifact.edit'],scope:'local-own-current-study-protocol-candidate-only',reviewReleaseExport:false}}});
 });
 return createResearchPlans({...options,extensions:true,scopeAllowed:user=>user.studyGroupId===ids.group&&user.researchProjectId===ids.project&&[ids.owner,ids.admin].includes(user.accountId)});
}
