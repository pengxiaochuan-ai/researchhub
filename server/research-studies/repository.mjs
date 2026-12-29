export async function setContext(tx,user,group='',project=''){
 await tx.$executeRaw`SELECT set_config('TimeZone','UTC',true),set_config('app.tenant_id',${user.tenantId},true),set_config('app.account_id',${user.accountId},true),set_config('app.auth_version',${String(user.authVersion)},true),set_config('app.study_group_id',${group},true),set_config('app.research_project_id',${project},true)`;
}
export async function findIntent(tx,user,id,{lock=false}={}){
 const rows=lock?await tx.$queryRaw`SELECT * FROM rh_research.project_intent i WHERE tenant_id=${user.tenantId} AND id=${id} FOR UPDATE`:await tx.$queryRaw`SELECT * FROM rh_research.project_intent i WHERE tenant_id=${user.tenantId} AND id=${id} AND NOT EXISTS(SELECT 1 FROM rh_research.operation o WHERE o.tenant_id=i.tenant_id AND o.action='intent.delete' AND o.target_id=i.id)`;
 if(lock&&rows.length){
  const [deleted]=await tx.$queryRaw`SELECT id FROM rh_research.operation WHERE tenant_id=${user.tenantId} AND target_id=${id} AND action='intent.delete' LIMIT 1`;
  if(deleted)return null;
 }
 return rows[0]??null;
}
export async function binding(tx,user,id){return(await tx.$queryRaw`SELECT * FROM rh_research.study_binding WHERE tenant_id=${user.tenantId} AND project_intent_id=${id} AND is_default=true`)[0]??null;}
export async function roles(tx,user){return tx.$queryRaw`SELECT r.*,g.name AS group_name FROM rh_research.hub_role r JOIN public.study_group g ON g.id=r.study_group_id AND g."tenantId"=r.tenant_id JOIN rh_hub.hub h ON h.tenant_id=r.tenant_id AND h.hub_key=r.hub_key WHERE r.tenant_id=${user.tenantId} AND r.account_id=${user.accountId} AND r.status='active' AND r.role='owner' AND g.status='active' AND h.status='active'`;}
export async function getReceipt(tx,user,key){
 const row=(await tx.$queryRaw`SELECT * FROM rh_research.operation WHERE tenant_id=${user.tenantId} AND actor_id=${user.accountId} AND request_key=${key}`)[0];
 // The saved locator stays server-side, including during recovery and replay.
 if(row?.result?.privateLocator){const {privateLocator,...result}=row.result;return {...row,result};}
 return row??null;
}
export async function saveReceipt(tx,user,{id,key,hash,action,target,result,auditId,privateLocator}){await tx.$executeRaw`INSERT INTO rh_research.operation (id,tenant_id,actor_id,request_key,request_hash,action,target_id,result,audit_id) VALUES (${id},${user.tenantId},${user.accountId},${key},${hash},${action},${target},${JSON.stringify(privateLocator?{...result,privateLocator}:result)}::jsonb,${auditId})`;}
export async function insertIntent(tx,user,id,input){if(input.opportunityOrigin){await tx.$executeRaw`INSERT INTO rh_research.project_intent (id,tenant_id,owner_id,title,question,pico,research_type,hub_key,opportunity_origin) VALUES (${id},${user.tenantId},${user.accountId},${input.title},${input.question},${JSON.stringify(input.pico)}::jsonb,${input.researchType},${input.hubKey},${JSON.stringify(input.opportunityOrigin)}::jsonb)`;return;}await tx.$executeRaw`INSERT INTO rh_research.project_intent (id,tenant_id,owner_id,title,question,pico,research_type,hub_key) VALUES (${id},${user.tenantId},${user.accountId},${input.title},${input.question},${JSON.stringify(input.pico)}::jsonb,${input.researchType},${input.hubKey})`;}
export async function updateIntent(tx,user,id,version,input,status){return tx.$executeRaw`UPDATE rh_research.project_intent SET title=${input.title},question=${input.question},pico=${JSON.stringify(input.pico)}::jsonb,research_type=${input.researchType},hub_key=${input.hubKey},status=${status},version=version+1,updated_at=now() WHERE tenant_id=${user.tenantId} AND id=${id} AND version=${version}`;}
export async function insertBinding(tx,user,{id,intentId,projectId,groupId,hubKey}){await tx.$executeRaw`INSERT INTO rh_research.study_binding (id,tenant_id,project_intent_id,execution_project_id,study_group_id,hub_key,is_default) VALUES (${id},${user.tenantId},${intentId},${projectId},${groupId},${hubKey},true)`;}
export function present(row,study){return{id:row.id,opportunityOrigin:row.opportunity_origin??null,title:row.title,question:row.question,pico:row.pico,researchType:row.research_type,hubKey:row.hub_key,ownerId:row.owner_id,version:row.version,status:row.status,createdAt:new Date(row.created_at).toISOString(),updatedAt:new Date(row.updated_at).toISOString(),study:study?{id:study.id,executionProjectId:study.execution_project_id,studyGroupId:study.study_group_id}:null};}
export async function agentProof(tx,user,id){
 const [row]=await tx.$queryRaw`SELECT result->'sourceAgentResult' AS proof, result->>'privateLocator' AS locator FROM rh_research.operation
  WHERE tenant_id=${user.tenantId} AND actor_id=${user.accountId}
    AND action='intent.create' AND target_id=${id} LIMIT 1`;
 return row?.proof?row:null;
}
