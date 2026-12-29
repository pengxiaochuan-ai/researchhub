import {subjectPermissionsInTx} from '../research-execution/subjects.mjs';

// Navigation metadata only. A released analysis never grants access to subject files.
export async function analysisSubjectAccess(tx,user,scope){
 try{
  const {canRead,canReadSafety,canExecute,canAnalyze}=await subjectPermissionsInTx(tx,user,{
   tenantId:scope.tenantId,studyGroupId:scope.studyGroupId,executionProjectId:scope.researchProjectId
  });
  return canRead?{canRead,canReadSafety,canExecute,canAnalyze}:{canRead:false};
 }catch(error){
  if(error.code==='FEATURE_NOT_ENABLED')return {canRead:false};
  throw error;
 }
}
