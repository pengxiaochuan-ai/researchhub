import {registeredAnalysisAdmission} from './registered-analysis.mjs';

// A deployment can reference one original audit event without copying the
// original manifest or operator from another database. Never accept client IDs.
export async function resolveArchiveIndex(env,scope,read){
 const ref=env.RH_ARCHIVE_REGISTRATION_REF;
 if(ref===undefined)return env.RH_FULL_STUDY_TARGETS_JSON;
 const fail=()=>{throw Error('ARCHIVE_REGISTRATION_UNVERIFIED');};
 const tenantId=scope.defaultTenantId;
 if(env.RH_FULL_STUDY_TARGETS_JSON!==undefined||!scope.allowedTenantIds.includes(tenantId)||typeof ref!=='string')fail();
 const parts=ref.split('|'),[pinnedTenant,studyId,id,stamp]=parts;
 if(parts.length!==4||![pinnedTenant,id,studyId].every(v=>/^[a-zA-Z0-9_-]{1,160}$/.test(v))||!Number.isFinite(Date.parse(stamp)))fail();
 if(tenantId!==pinnedTenant)return undefined;
 const where={id,tenantId,action:'researchhub.simulation.register',target:studyId};
 return read(async tx=>{
  const row=await tx.auditLog.findFirst({where,select:{id:true,tenantId:true,action:true,target:true,createdAt:true,accountId:true,studyGroupId:true,researchProjectId:true,meta:true}});
  if(!row||Object.entries(where).some(([k,v])=>row[k]!==v)||new Date(row.createdAt).toISOString()!==stamp)fail();
  const targetScope={tenantId,studyGroupId:row.studyGroupId,researchProjectId:row.researchProjectId};
  const raw=JSON.stringify([{scope:targetScope,registrationAuditId:id,registrationActorId:row.accountId,caseId:row.meta?.caseId,studyId}]);
  const registered=registeredAnalysisAdmission(raw,scope);
  // Reuse the same validator as subsequent study-scoped user requests.
  if(!await registered.resolveCase(tx,targetScope))fail();
  return raw;
 });
}
