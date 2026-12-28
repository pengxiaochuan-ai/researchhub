import {isTenantAdmin} from '../research-studies/contract.mjs';

const validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(value);
const contains=(values,keys)=>Array.isArray(values)&&keys.every(k=>values.includes(k));
const menus=['workbench','subjects','data','knowledge'];
const actions=['study.execute','form.fill','data.upload','data.analyze','knowledge.edit','chat.use'];

export const collectionPermissions=Object.freeze({menuPermissions:Object.freeze(menus),buttonPermissions:Object.freeze(actions)});

export async function attachmentAccess(tx,tenantId,ids){
 const agentId=tenantId+'-kb-research';
 const config=await tx.agentConfig.findFirst({where:{tenantId,agentId,active:true,archivedAt:null,agent:{tenantId,status:'active',type:'research'}},
   orderBy:{version:'desc'},select:{tools:true}});
 if(!ids.length||!contains(config?.tools,['file.read']))return new Set();
 // A disabled account override wins over the tenant wildcard.
 const rows=await tx.agentAccess.findMany({where:{tenantId,agentId,scopeKey:{in:['*',...ids]}},
  select:{scopeKey:true,enabled:true}});
 const grants=new Map(rows.map(r=>[r.scopeKey,r.enabled]));
 return new Set(ids.filter(id=>grants.get(grants.has(id)?id:'*')===true));
}

// Candidate projection, not a permission grant. Caller owns the study context
// and authorization lock. Never switch RLS to another researcher's session.
async function eligible(tx,scope,ids){
 const result={collectors:[],reviewers:[]};
 const {tenantId,studyGroupId,researchProjectId}=scope??{};
 if(![tenantId,studyGroupId,researchProjectId].every(validId)||ids?.length===0)return result;
 const [project,enabled]=await Promise.all([
  tx.researchProject.findFirst({where:{id:researchProjectId,tenantId,studyGroupId,status:'active',
   studyGroup:{tenantId,status:'active'}},select:{id:true}}),
  tx.tenantFeatureEntitlement.findFirst({where:{tenantId,featureKey:'study_operations',enabled:true},select:{featureKey:true}})
 ]);
 if(!project||!enabled)return result;
 const activeGroup={tenantId,studyGroupId,status:'active',role:{tenantId,status:'active'}};
 const activeProject={tenantId,studyGroupId,researchProjectId,status:'active'};
 const people=await tx.account.findMany({
   where:{tenantId,status:'active',tenant:{status:'active'},...(ids?{id:{in:ids}}:{}),
    OR:[{role:'tenant_admin',isTenantAdmin:true},
     {role:'researcher',isTenantAdmin:false,researchProjectMemberships:{some:activeProject},studyGroupMemberships:{some:activeGroup}}]},
   select:{id:true,displayName:true,role:true,isTenantAdmin:true,
    studyGroupMemberships:{where:activeGroup,select:{role:{select:{menuPermissions:true,buttonPermissions:true}}}}},
   orderBy:[{displayName:'asc'},{id:'asc'}]
  });
 const possible=[];
 for(const account of people){
  const person={id:account.id,name:account.displayName};
  if(isTenantAdmin(account)){
   result.reviewers.push(person);
   possible.push(person);
  }else if(account.studyGroupMemberships.some(({role})=>contains(role.menuPermissions,menus)&&contains(role.buttonPermissions,actions))){
   possible.push(person);
  }
 }
 const allowed=await attachmentAccess(tx,tenantId,possible.map(p=>p.id));
 result.collectors=possible.filter(p=>allowed.has(p.id));
 return result;
}

export function featurePersonnel(tx,scope){
 return eligible(tx,scope);
}

export async function personnelIssues(tx,scope,setup){
 const {collectorId,reviewerId}=setup??{};
 const selected=[...new Set([collectorId,reviewerId].filter(validId))];
 const {collectors,reviewers}=await eligible(tx,scope,selected);
 const issues=[];
 if(!collectors.some(p=>p.id===collectorId))issues.push('pair_collector');
 if(!reviewers.some(p=>p.id===reviewerId))issues.push('pair_reviewer');
 if(validId(collectorId)&&collectorId===reviewerId)issues.push('pair_independent');
 return issues;
}
