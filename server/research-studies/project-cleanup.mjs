import {isTenantAdmin,only,researchError,requestHash,validateMutation} from './contract.mjs';
import {setContext} from './repository.mjs';

const inUse=()=>{throw researchError(409,'RESEARCH_PROJECT_IN_USE','课题已关联成员、研究资料或审核记录，不能删除。');};
const denied=()=>{throw researchError(403,'RESEARCH_FORBIDDEN','仅本租户管理员可删除课题。');};
export const deletion='intent.delete';

export function deletedReceipt(user,saved,id){
 if(!isTenantAdmin(user))denied();
 if(saved?.deleted!==true||saved.intentId!==id||saved.receipt?.action!==deletion||
    saved.receipt.targetId!==id||saved.receipt.authVersion!==user.authVersion)
  throw researchError(409,'RESEARCH_RECEIPT_UNCONFIRMED','当前身份已变化，请重新核对课题。');
 return saved;
}

// Never cascade. These checks protect even soft-deleted subjects and stored
// material. Only the initial creator membership and unsent plans can remain.
async function checkEmptyStudy(tx,user,binding,commit){
 const {study_group_id:studyGroupId,execution_project_id:id}=binding;
 const tenantId=user.tenantId,scope={tenantId,studyGroupId,researchProjectId:id};
 await setContext(tx,user,studyGroupId,id);
 const [p]=commit?await tx.$queryRaw`SELECT id,code,"createdBy" FROM public.research_project
  WHERE id=${id} AND "tenantId"=${tenantId} AND "studyGroupId"=${studyGroupId} AND status='active' FOR UPDATE`
  :await tx.$queryRaw`SELECT id,code,"createdBy" FROM public.research_project
  WHERE id=${id} AND "tenantId"=${tenantId} AND "studyGroupId"=${studyGroupId} AND status='active'`;
 if(!p||p.code==='DEFAULT'||!p.createdBy)inUse();
 const empty=await tx.researchProject.findFirst({
  where:{id,tenantId,studyGroupId,status:'active',studyGroup:{tenantId,status:'active'},
   memberships:{none:{accountId:{not:p.createdBy}}},memberInvitations:{none:{}},
   studyProtocolVersions:{none:{OR:[{status:{not:'draft'}},{lockedAt:{not:null}}]}},
   executionPolicyVersions:{none:{status:{not:'draft'}}},protocolReleaseChecks:{none:{}},
   subjects:{none:{}},studyEnrollments:{none:{}},subjectVisits:{none:{}},studyTasks:{none:{}},
   enrollmentTargets:{none:{}},sessions:{none:{}},sessionProjects:{none:{}},processingTasks:{none:{}},
   knowledgeBases:{none:{}},researchArtifacts:{none:{}},researchMethodRuns:{none:{}},structuredInteractions:{none:{}},
   dataQueries:{none:{}},dataAnalysisQueries:{none:{}}
  },select:{id:true}
 });
 if(!empty||await tx.formTemplate.findFirst({where:scope,select:{id:true}})||
   await tx.outcomeDefinition.findFirst({where:scope,select:{id:true}}))inUse();
 if(!commit)return;
 const result=await tx.researchProject.updateMany({where:{id,tenantId,studyGroupId,status:'active'},data:{status:'archived'}});
 if(result.count!==1)inUse();
}

async function checkProject(tx,user,row,commit){
 const id=row.id;
 const links=await tx.$queryRaw`SELECT * FROM rh_research.study_binding
  WHERE tenant_id=${user.tenantId} AND project_intent_id=${id} LIMIT 2`;
 if(links.length>1||links.length&&!links[0].is_default||
   (links.length===1)!==(row.status==='study_created'))inUse();
 const study=links[0];
 if(study)await checkEmptyStudy(tx,user,study,commit);
 return study;
}

export function previewDeletion({transact,repo,missing}){
 return (principal,id)=>transact(principal,async(tx,user)=>{
  if(!isTenantAdmin(user))denied();
  const row=await repo.findIntent(tx,user,id);
  if(!row)missing();
  await checkProject(tx,user,row,false);
  return {intentId:id,version:row.version};
 });
}

export function deleteProject({transact,replay,receipt,repo,missing,conflict}){
 return (principal,id,body)=>{
  only(body,['requestKey','expectedVersion']);validateMutation(body,true);
  if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,160}$/.test(id))missing();
  return transact(principal,async(tx,user)=>{
   if(!isTenantAdmin(user))denied();
   // Recheck the receipt after waiting for a concurrent command to finish.
   const row=await repo.findIntent(tx,user,id,{lock:true});
   const prior=await replay(tx,user,body.requestKey,requestHash(body),deletion,id);
   if(prior)return deletedReceipt(user,prior,id);
   if(!row)missing();
   if(row.version!==body.expectedVersion)conflict();
   const study=await checkProject(tx,user,row,true);
   const changed=await tx.$executeRaw`UPDATE rh_research.project_intent SET version=version+1,updated_at=now()
    WHERE tenant_id=${user.tenantId} AND id=${id} AND version=${row.version}`;
   if(changed!==1)conflict();
   return receipt(tx,user,body,deletion,id,{deleted:true,intentId:id},study?.study_group_id,{projectId:study?.execution_project_id,before:row});
  });
 };
}
