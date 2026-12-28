import {researchError} from '../research-studies/contract.mjs';
import {assertAnalysisListLive} from '../http/analysis-list-lifetime.mjs';
import {stageReaders} from './stage-outputs.mjs';
import {createT15AnalysisService} from './t15-analysis-service.mjs';
import {createT16Runs} from './t16-runs.mjs';

function mismatch(){
 throw researchError(409,'ANALYSIS_BASIS_STALE','分析与放行来源不一致，请重新核对。');
}

// The native method revalidates the signed-off snapshot before it returns a run.
// Keep that exact result local to this request. Neither a list row nor a caller
// supplied snapshot ID can authorize access to the corresponding manifest.
export function bindRunSource({tx,user,ctx,studyId,assertCurrent}){
 let verified;
 async function capture(connection,actor,scope,id,snapshotId,phase){
  if(connection!==tx||id!==studyId||phase!=='snapshot'||!snapshotId||
     actor?.tenantId!==user.tenantId||actor.accountId!==user.accountId||actor.authVersion!==user.authVersion||
     scope?.tenantId!==ctx.tenantId||scope.studyGroupId!==ctx.studyGroupId||scope.researchProjectId!==ctx.executionProjectId)mismatch();
  const current=await assertCurrent(connection,actor,scope,id,snapshotId,phase);
  if(current?.basis?.snapshotId!==snapshotId||current.basis.studyId!==studyId)mismatch();
  verified=current;
  return current;
 }
 function detail(run,runId){
  const basis=run?.dataSources?.analysisBasis;
  if(!verified||run?.id!==runId||run.studyId!==studyId||run.inputSummary?.studyId!==studyId||
     run.inputSummary.snapshotId!==verified.basis.snapshotId||!basis||
     Object.entries(verified.basis).some(([key,value])=>basis[key]!==value))mismatch();
  return {...run,verifiedSnapshot:verified};
 }
 return {capture,detail};
}

export function createRunDetail({studies,core,readPair,createMethods}){
 return (user,studyId,runId,signal)=>studies.withResearchStudyTransaction(user,studyId,'read',async(tx,ctx)=>{
  assertAnalysisListLive(signal);
  if(ctx.studyId!==studyId||ctx.tenantId!==user.tenantId)mismatch();
  const {local,prisma,scopedCore}=stageReaders({studies,tx,ctx,user,studyId,core,readPair,signal});
  const analysis=createT15AnalysisService({studies:local,core:scopedCore});
  const bound=bindRunSource({tx,user,ctx,studyId,assertCurrent:analysis.assertCurrent});
  const methods=createMethods(prisma,{assertCurrent:bound.capture});
  const run=await createT16Runs({studies:local,methods}).read(user,studyId,runId);
  assertAnalysisListLive(signal);
  return bound.detail(run,runId);
 },{includeOfficial:true});
}
