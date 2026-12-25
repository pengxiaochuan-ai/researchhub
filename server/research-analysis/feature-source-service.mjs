// Technical release proves a current acquisition, never scientific approval.
// All readers are server-owned. No raw material or approval supplied by the caller.
import {only,invalid,researchError,requestHash} from '../research-studies/contract.mjs';
import {setContext} from '../research-studies/repository.mjs';
import {validRawSelection,validRawCell} from '../../src/raw-technical-analysis.js';
import {projectFeaturePairs} from './feature-pairing.mjs';
import {candidates,measureFeatureCandidate,validConditions} from './feature-candidates.mjs';

const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(x);
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const deny=()=>{throw researchError(403,'FEATURE_RELEASE_REQUIRED','请先核对研究权限、获批特征版本和数据放行记录。');};
const stale=()=>{throw researchError(409,'FEATURE_SOURCE_CHANGED','原件、访视或特征依据已变化，请重新核对。');};
function validate(input,keys){
  only(input,[...keys,'expectedHash']);
  if(keys.some(k=>!id(input[k]))||input.expectedHash!==undefined&&!digest(input.expectedHash))invalid();
}

function checkBasis({basis,manifest},studyId,{snapshotId,expectedHash}){
  if(!validRawSelection(manifest)||basis.studyId!==studyId||basis.snapshotId!==snapshotId||
     !digest(basis.manifestHash)||!manifest.rows?.length||
     manifest.rows.length!==manifest.subjectCount||!manifest.rows.every(row=>
       row.cells?.length===1&&validRawCell(row.cells[0],manifest.variables[0])))deny();
  if(expectedHash!==undefined&&expectedHash!==basis.manifestHash)stale();
  return manifest.variables[0].modality;
}

function checkSelection(record,binding){
  const {modality}=binding;
  if(record?.decision!=='allowed'||record.approvalStatus!=='approved'||record.status!=='released'||
     !id(record.approvalId)||!id(record.operatorReviewId)||!id(record.releaseId))deny();
  const {operator,unit,conditions,inputHash,maskHash,receiptHash,approvalId,operatorReviewId,releaseId}=record;
  if(!Object.hasOwn(candidates,modality)||operator!==candidates[modality].operator||
     unit!==candidates[modality].unit||!validConditions(modality,conditions)||
     !digest(inputHash)||!digest(receiptHash)||(modality==='tongue'?!digest(maskHash):maskHash!==null))deny();
  const acquisition=binding.source.acquisition;
  if(!acquisition)stale();
  if(modality==='tongue'){
    if(acquisition.width!==conditions.width||acquisition.height!==conditions.height)stale();
  }else if(acquisition.sampleRateHz!==conditions.sampleRateHz||
           modality==='audio'&&acquisition.bitsPerSample!=null&&acquisition.bitsPerSample!==conditions.pcmBits)stale();
  // The reader must supply the original stored hash of the reviewed material.
  // Rebuilding a missing approval hash from today's live inputs is not supported.
  const approvalHash=requestHash({binding,operator,unit,conditions,inputHash,maskHash,receiptHash,
    approvalId,operatorReviewId,releaseId});
  if(record.approvalHash!==approvalHash)stale();
  return {approvalHash,conditions:structuredClone(conditions),inputHash,maskHash,receiptHash};
}

// Consistency check only, never an authorisation source. Called with the
// locked, already authorised study scope and visit roster. Include slots with
// zero registered items, otherwise a later upload can hide a stale denominator.
export async function assertFeatureInventory(tx,user,scope,studyId,protocolVersionId,roster,mediaScopeKey){
  if(!id(mediaScopeKey)||!id(studyId)||!id(protocolVersionId)||user.tenantId!==scope.tenantId)deny();
  const visits=[],expected=new Map();
  for(const {subjectId,enrollmentId,visits:observed} of roster){
    for(const visit of observed){
      visits.push(visit.id);
      for(const ref of visit.sources)expected.set(ref.registrationId,{subjectId,enrollmentId,visitId:visit.id,ref});
    }
  }
  if(!visits.length)return;
  const rows=await tx.$queryRaw`
    SELECT i.id,i.subject_id,i.visit_id,i.enrollment_id,i.protocol_id,i.modality_file_id,
      i.source_sha256, f.modality, f.meta #>> '{hubTechnicalQuality,auditId}' AS quality_audit_id,
      f.meta #>> '{hubTechnicalQuality,state}' AS quality_state
    FROM rh_ai.session_media_ingests i
    JOIN public.modality_file f ON f.id=i.modality_file_id AND f."tenantId"=i.tenant_id
      AND f."createdBy"=i.account_id AND f."subjectId"=i.subject_id AND f."subjectVisitId"=i.visit_id
      AND f."deletedAt" IS NULL AND f.kind='raw' AND f.modality IN ('tongue','audio','eeg')
    WHERE i.tenant_id=${scope.tenantId} AND i.account_id=${user.accountId} AND i.study_id=${studyId}
      AND i.study_group_id=${scope.studyGroupId} AND i.research_project_id=${scope.researchProjectId}
      AND i.scope_key=${mediaScopeKey} AND i.visit_id=ANY(${visits}::text[]) AND i.state='committed'
    ORDER BY i.id LIMIT ${expected.size+1} FOR SHARE OF i,f`;
  if(rows.length!==expected.size)stale();
  for(const row of rows){
    const item=expected.get(row.id);
    if(!item||item.subjectId!==row.subject_id||item.enrollmentId!==row.enrollment_id||
       item.visitId!==row.visit_id||row.protocol_id!==protocolVersionId||
       item.ref.fileId!==row.modality_file_id||item.ref.sha256!==row.source_sha256||
       item.ref.modality!==row.modality||item.ref.auditId!==row.quality_audit_id||
       row.quality_state!=='measured')stale();
    expected.delete(row.id);
  }
}

async function checkRoster(tx,user,scope,release,readVisit){
  const {protocolVersionId,roster,plan}=release;
  const expected=new Map();
  for(const person of roster){
    for(const visit of person.visits)expected.set(visit.id,{person,visit});
  }
  // Include people without a source or an entire visit. Newly completed visits
  // invalidate the old denominator even when no new receipt has arrived yet.
  const current=await tx.subjectVisit.findMany({
    where:{...scope,protocolVersionId,acceptanceFixture:false,status:'completed',
      subjectId:{in:roster.map(p=>p.subjectId)},
      visitPlan:{is:{...scope,protocolVersionId,code:{in:plan.visits}}}},
    select:{id:true},orderBy:{id:'asc'},take:expected.size+1,
  });
  if(current.length!==expected.size)stale();
  for(const {id} of current){
    const entry=expected.get(id);
    if(!entry)stale();
    const {person,visit}=entry;
    const v=await readVisit(tx,user,scope,id);
    if(v?.id!==id||v.subject?.id!==person.subjectId||v.enrollmentId!==person.enrollmentId||
       v.protocolVersionId!==protocolVersionId||v.visitPlan?.code!==visit.code||v.version!==visit.version||
       v.scheduleState!=='scheduled'||v.status!=='completed'||v.completionIntegrity!=='current')stale();
    expected.delete(id);
  }
}

export function createFeatureSourceService({studies,core,analysis,reviewed,readVisit,mediaScopeKey}){
  const run=(user,studyId,fn)=>studies.withResearchStudyTransaction(user,studyId,'read',async(tx,c)=>{
    const scope={tenantId:c.tenantId,studyGroupId:c.studyGroupId,researchProjectId:c.executionProjectId};
    await setContext(tx,user,scope.studyGroupId,scope.researchProjectId);
    return fn(tx,scope);
  });
  function selection(user,studyId,input,phase){
    return run(user,studyId,async(tx,scope)=>{
      const snapshot=await analysis.assertCurrent(tx,user,scope,studyId,input.snapshotId,phase);
      const modality=checkBasis(snapshot,studyId,input);
      if(!reviewed?.readSelection||!reviewed.decodeSelection||!Object.hasOwn(candidates,modality))deny();
      const matches=snapshot.manifest.rows.filter(r=>r.cells[0].source.registrationId===input.registrationId);
      if(matches.length!==1)deny();
      const {subjectId,enrollmentId,visitId,visitVersion,cells}=matches[0];
      const binding={...scope,accountId:user.accountId,selectionId:input.selectionId,modality,
        basis:snapshot.basis,subjectId,enrollmentId,visitId,visitVersion,source:cells[0].source};
      const record=await reviewed.readSelection(tx,user,structuredClone(binding));
      return {binding,...checkSelection(record,binding)};
    });
  }
  return {
    inspect(user,studyId,input,phase='snapshot'){
      validate(input,['snapshotId']);
      const {snapshotId,expectedHash}=input;
      return run(user,studyId,async(tx,scope)=>{
        const snapshot=await analysis.assertCurrent(tx,user,scope,studyId,snapshotId,phase);
        const modality=checkBasis(snapshot,studyId,{snapshotId,expectedHash});
        return {state:'technical_only',featureReady:false,snapshotId,manifestHash:snapshot.basis.manifestHash,
          modality,subjects:snapshot.manifest.subjectCount};
      });
    },
    async recompute(user,studyId,input){
      validate(input,['snapshotId','registrationId','selectionId']);
      const query={...input};
      const fixed=await selection(user,studyId,query,'dispatch');
      // Never hold the study transaction across file decoding or computation.
      const decoded=await reviewed.decodeSelection(user,structuredClone(fixed.binding),fixed.approvalHash);
      if(decoded?.sourceSha256!==fixed.binding.source.sha256||
         fixed.binding.modality==='audio'&&decoded.pcmBits!==fixed.conditions.pcmBits)stale();
      const receipt=measureFeatureCandidate(fixed.binding.modality,fixed.conditions,decoded.samples,decoded.mask);
      if(receipt.state!=='measured'||receipt.inputHash!==fixed.inputHash||
         (receipt.maskHash??null)!==fixed.maskHash||requestHash(receipt)!==fixed.receiptHash)stale();
      const latest=await selection(user,studyId,query,'publish');
      if(latest.approvalHash!==fixed.approvalHash)stale();
      return {state:'recomputed',featureReady:false,receipt,receiptHash:fixed.receiptHash};
    },
    project(user,studyId,input){
      validate(input,['planId','releaseId']);
      const {planId,releaseId,expectedHash}=input;
      return run(user,studyId,async(tx,scope)=>{
        await core.authorize(tx,user,scope,studyId);
        if(!reviewed?.readRelease||!reviewed.readCurrentSource||!readVisit||!id(mediaScopeKey))deny();
        // A separate approved two-visit source is required. The existing T15
        // technical source reader is deliberately restricted to BASELINE.
        const release=await reviewed.readRelease(tx,user,{...scope,accountId:user.accountId,studyId,planId},releaseId);
        if(release?.releaseId!==releaseId)deny();
        const projection=await projectFeaturePairs({tx,user,scope,studyId,planId,expectedHash,
          readRelease:async()=>release,
          readCurrentSource:(client,actor,binding)=>reviewed.readCurrentSource(client,actor,binding,releaseId)});
        await checkRoster(tx,user,scope,release,readVisit);
        await assertFeatureInventory(tx,user,scope,studyId,release.protocolVersionId,release.roster,mediaScopeKey);
        return projection;
      });
    },
  };
}
