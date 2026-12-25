import {randomUUID} from 'node:crypto';
import {requestHash,researchError} from '../research-studies/contract.mjs';
import {getReceipt,saveReceipt} from '../research-studies/repository.mjs';
import {actions,eventHash,guard,transitions} from './feature-flow-contract.mjs';

export async function operation(ctx,key,command){
 if(!key)return null;
 const {tx,scope:s,user,studyId}=ctx;
 if(command){
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${s.tenantId+':'+user.accountId+':'+key},0))::text AS locked`;
 }
 const prior=await getReceipt(tx,user,key);
 if(!prior)return null;
 if(prior.result?.studyId!==studyId||prior.action!=='feature.'+prior.result?.receipt?.action||
  prior.result?.receipt?.requestKey!==key||command&&prior.request_hash!==requestHash({studyId,command}))
  throw researchError(409,'RESEARCH_REQUEST_KEY_CONFLICT','该操作编号已使用，请重新核对。');
 return prior.result.receipt;
}

// The lock serializes approvals and release. No object storage IO or
// signal processing is done under this lock.
export async function records(ctx,planId,lock=false){
 const {tx,scope:s,user,admin,studyId}=ctx;
 if(lock)await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${s.tenantId+':features:'+studyId},0))::text AS locked`;
 const rows=await tx.$queryRaw`SELECT * FROM rh_analysis.feature_event
  WHERE tenant_id=${s.tenantId} AND study_group_id=${s.studyGroupId} AND research_project_id=${s.researchProjectId}
  AND study_id=${studyId} AND (owner_id=${user.accountId} OR ${admin})
  AND (${planId??''}='' OR plan_id=${planId??''})
  ORDER BY plan_id,version`;
 const plans=new Map();
 for(const row of rows){
  const previous=plans.get(row.plan_id);
  guard(row.record_hash===eventHash(row)&&row.previous_hash===(previous?.hash??null)&&
    row.version===(previous?.version??0)+1&&row.owner_id===(previous?.ownerId??row.owner_id));
  guard(previous?actions(previous.status,row.owner_id===row.actor_id,true).includes(row.action):row.action==='submit');
  const {reason,...value}=row.payload;
  const decisions=[...previous?.decisions??[],{action:row.action,reason,at:row.created_at.toISOString()}];
  plans.set(row.plan_id,{...previous,...value,id:row.plan_id,ownerId:row.owner_id,hash:row.record_hash,
    version:row.version,status:transitions[row.action],decisions});
 }
 return [...plans.values()].sort((a,b)=>b.decisions.at(-1).at.localeCompare(a.decisions.at(-1).at));
}
export async function append(ctx,command,previous,update,auditId=randomUUID()){
 const {tx,user,scope:s,studyId}=ctx;
 const {requestKey,action}=command;
 const planId=previous?.id??randomUUID(),version=(previous?.version??0)+1,ownerId=previous?.ownerId??user.accountId;
 const payload={...update,reason:command.reason?.trim()??''};
 const previousHash=previous?.hash??null;
 const hash=eventHash({tenant_id:s.tenantId,study_group_id:s.studyGroupId,research_project_id:s.researchProjectId,
  study_id:studyId,plan_id:planId,owner_id:ownerId,actor_id:user.accountId,version,action,audit_id:auditId,previous_hash:previousHash,payload});
 await tx.$executeRaw`INSERT INTO rh_analysis.feature_event
  (tenant_id,study_group_id,research_project_id,study_id,plan_id,owner_id,actor_id,version,action,audit_id,previous_hash,record_hash,payload)
  VALUES(${s.tenantId},${s.studyGroupId},${s.researchProjectId},${studyId},${planId},${ownerId},${user.accountId},
  ${version},${action},${auditId},${previousHash},${hash},${JSON.stringify(payload)}::jsonb)`;
 const receipt={requestKey,action,planId,version};
 const auditAction='feature.'+action;
 const audit=[{id:auditId,...s,accountId:user.accountId,action:'researchhub.'+auditAction,target:planId,
  meta:{studyId,version,hash,previousHash,requestKey,reason:payload.reason}}];
 if(['approve','extract','release'].includes(action)){
  for(const item of previous.inventory){
   const result=update.measurements?.[item.registrationId]??previous.measurements?.[item.registrationId];
   audit.push({id:randomUUID(),...s,accountId:user.accountId,action:'researchhub.'+auditAction+'.source',target:item.registrationId,
    meta:{studyId,planId,version,auditId,hash,refHash:requestHash(item),receiptHash:result?requestHash(result):null}});
  }
 }
 await tx.auditLog.createMany({data:audit});
 await saveReceipt(tx,user,{id:randomUUID(),key:requestKey,hash:requestHash({studyId,command}),action:auditAction,
  target:planId,result:{studyId,receipt},auditId});
 return receipt;
}
