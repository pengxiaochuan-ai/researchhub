import {requestHash,researchError} from '../research-studies/contract.mjs';
import {candidates,measureFeatureCandidate} from './feature-candidates.mjs';
import {decodeFeatureArchive} from './feature-decode.mjs';
import {projectFeaturePairs} from './feature-pairing.mjs';
import {approvedPlan,guard,stale} from './feature-flow-contract.mjs';

export function approval(plan,approvalId){
 const approved=approvedPlan(plan.definition,approvalId);
 return {approvalId,approved,planHash:requestHash(approved),inventoryHash:requestHash(plan.inventory)};
}

function validateApproval(plan){
 guard(plan.inventoryHash===requestHash(plan.inventory)&&plan.planHash===requestHash(plan.approved)&&
   requestHash(approvedPlan(plan.definition,plan.approvalId))===plan.planHash);
}

function incompatible(modality,c,observed){
 if(modality==='tongue')return observed.width!==c.width||observed.height!==c.height;
 return observed.sampleRateHz!==c.sampleRateHz||modality==='audio'&&
  (observed.channels!==1||observed.bitsPerSample!=null&&observed.bitsPerSample!==c.pcmBits);
}

// No per-visit file path, sample value, or result originates from the command.
export async function measureOriginals(plan,keys,storage,python){
 validateApproval(plan);
 const measurements={};
 for(const item of plan.inventory){
  const {modality,registrationId,byteSize,extension,sha256,acquisition}=item;
  const {conditions,selection}=plan.approved.variables[modality];
  const base={modality,...candidates[modality],conditionsHash:requestHash(conditions)};
  const incomparable=()=>({...base,state:'incomparable',observedHash:requestHash(acquisition),reason:'acquisition_changed'});
  const failed=reason=>({...base,state:'failed',reason});
  if(item.qualityStatus!=='passed'){measurements[registrationId]=failed('quality_alert');continue;}
  if(incompatible(modality,conditions,acquisition)){measurements[registrationId]=incomparable();continue;}
  const key=keys.get(registrationId);
  if(!key)stale();
  try{
   const stream=await storage.getStream(key);
   const {data,mask}=await decodeFeatureArchive({stream,modality,conditions,selection,extension,byteSize,sha256},{python});
   measurements[registrationId]=measureFeatureCandidate(modality,conditions,data,mask);
  }catch(error){
   if(error.code==='FEATURE_ORIGINAL_INVALID'){
    if(error.reason==='invalid_conditions'){measurements[registrationId]=incomparable();continue;}
    if(['invalid_region','invalid_window','unsupported_format'].includes(error.reason)){
     measurements[registrationId]=failed(error.reason);continue;
    }
    if(error.reason==='invalid_source')stale();
   }
   throw researchError(503,'FEATURE_DECODE_UNAVAILABLE','暂时无法核对原件，本次未保存计算结果，请稍后重试。');
  }
 }
 return {measurements,measurementHash:requestHash(measurements)};
}

export function releaseFeatures(plan,releaseId){
 validateApproval(plan);
 guard(plan.measurementHash===requestHash(plan.measurements)&&Object.keys(plan.measurements).length===plan.inventory.length);
 const releasedRoster=plan.roster.map((person,i)=>({...person,visits:person.visits.map(visit=>({
  ...visit,sources:plan.inventory.filter(item=>item.row===i+1&&item.code===visit.code).map(item=>{
   const {registrationId,fileId,auditId,sha256,modality}=item;
   const receipt=plan.measurements[registrationId];
   guard(receipt?.modality===modality&&receipt.operator===plan.approved.variables[modality].operator&&
    (receipt.state!=='measured'||item.qualityStatus==='passed'));
   return {registrationId,fileId,auditId,sha256,modality,receiptHash:requestHash(receipt)};
  })
 }))}));
 return {releaseId,releasedRoster,rosterHash:requestHash(releasedRoster)};
}

// Called only after the current subject roster, upload rights, files, consent
// and technical audit entries match the approved snapshot in this transaction.
export async function projectReleased(ctx,plan){
 const {tx,user,scope,studyId}=ctx;
 const {id:planId,protocolVersionId,approvalId,releaseId,planHash,rosterHash}=plan;
 const check=releaseFeatures(plan,releaseId);
 guard(check.rosterHash===rosterHash&&plan.ownerId===user.accountId);
 const context={...scope,accountId:plan.ownerId,studyId,planId};
 return projectFeaturePairs({tx,user,scope,studyId,planId,expectedHash:plan.sourceHash,
  readRelease:async()=>({...context,...plan.use,protocolVersionId,approvalId,releaseId,planHash,rosterHash,
   status:'released',approvalStatus:'approved',plan:plan.approved,roster:plan.releasedRoster}),
  readCurrentSource:async(_tx,_user,binding)=>{
   const index=plan.roster.findIndex(p=>p.subjectId===binding.subjectId&&p.enrollmentId===binding.enrollmentId);
   const item=plan.inventory.find(r=>r.row===index+1&&r.code===binding.visitCode&&r.modality===binding.modality);
   if(!item)stale();
   return {...binding,...item,reviewId:approvalId,decision:'allowed',reviewStatus:'approved',
    state:'committed',integrity:'current',receipt:plan.measurements[item.registrationId]};
  }
 });
}
