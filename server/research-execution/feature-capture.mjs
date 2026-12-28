import {captureErrors} from '../../src/feature-capture-messages.js';
import {getFeatureSetup,hasPair,pairIssues} from '../../src/analysis-readiness.js';
import {checkFeatureSetup} from './feature-setup.mjs';
import {researchError,requestHash} from '../research-studies/contract.mjs';

// Load the binding from the enrolled protocol, including when the current
// visit is the follow-up. No authority or protocol labels come from the upload.
async function binding(tx,scope,protocolVersionId,visitPlanId){
 if(!protocolVersionId)return null;
 const visitPlans=await tx.visitPlan.findMany({where:{...scope,protocolVersionId},
  select:{id:true,code:true,sequence:true,required:true,allowRepeat:true,anchor:true,targetDayOffset:true,
   requirements:{where:{...scope,kind:'modality_file'},select:{kind:true,code:true,required:true,config:true}}}});
 const setup=getFeatureSetup(visitPlans);
 if(setup===null)return null;
 const current=visitPlans.find(v=>v.id===visitPlanId);
 const paired=!!current&&hasPair([current]);
 if(!hasPair(visitPlans)||pairIssues(visitPlans).length||visitPlanId&&!current)return {paired,issue:'setup'};
 const [issue]=await checkFeatureSetup(tx,scope,{visitPlans,status:'executing'});
 return {paired,setup,issue:issue?(['pair_collector','pair_reviewer','pair_independent'].includes(issue)?'personnel':'setup'):null};
}

export async function featureCaptureStatus(tx,user,scope,visit){
 const b=await binding(tx,scope,visit.protocolVersionId,visit.visitPlan?.id);
 if(!b)return;
 if(b.issue)return {issue:b.issue};
 if(!b.paired)return;
 if(b.setup.collectorId!==user.accountId)return {assigned:false};
 const {tongue,audio,eeg}=b.setup.variables;
 const device=k=>({deviceId:k.conditions.deviceId,protocolId:k.conditions.protocolId});
 return {assigned:true,
  tongue:{...device(tongue),width:tongue.conditions.width,height:tongue.conditions.height,calibration:tongue.conditions.calibrationId},
  audio:{...device(audio),rate:audio.conditions.sampleRateHz,bits:audio.conditions.pcmBits,task:audio.conditions.taskId,
   minSamples:audio.selection.start+audio.conditions.samples},
  eeg:{...device(eeg),rate:eeg.conditions.sampleRateHz,lead:eeg.conditions.leadId,reference:eeg.conditions.referenceId,
   minSamples:eeg.selection.start+eeg.conditions.samples}};
}

function refuse(reason){
 const code='FEATURE_CAPTURE_'+reason;
 throw researchError(409,code,captureErrors[code]);
}
export function assertFeatureReady(status){
 if(status?.issue)refuse(status.issue==='personnel'?'PERSONNEL':'SETUP');
}

export function checkFeatureMedia(modality,extension,facts,{conditions:c,selection:s}){
 if(modality==='tongue'){
  if(extension!=='png'||facts.width!==c.width||facts.height!==c.height)refuse('TONGUE');
 }else if(modality==='audio'){
  if(extension!=='wav'||facts.sampleRateHz!==c.sampleRateHz||facts.bitDepth!==c.pcmBits||facts.channels!==1||
   !(Math.round(facts.durationSeconds*facts.sampleRateHz)>=s.start+c.samples))refuse('AUDIO');
 }else if(modality==='eeg'){
  if(extension!=='eeglab'||facts.matVersion!=='v5'||facts.sampleRateHz!==c.sampleRateHz||facts.epochCount!==1||
   !(facts.samplesPerEpoch>=s.start+c.samples))refuse('EEG');
 }
}

// Caller has already checked source authority, target enrollment and consent.
// A committed replay must return its receipt before this uniqueness check.
export async function checkPairedIngest(tx,user,ctx,snapshot,extension,commit=false){
 const {target,source:{modality,inspection}}=snapshot;
 if(!['tongue','audio','eeg'].includes(modality)||!target.protocol?.id)return;
 const scope={tenantId:user.tenantId,studyGroupId:ctx.studyGroupId,researchProjectId:ctx.executionProjectId};
 const b=await binding(tx,scope,target.protocol.id,target.visit?.visitPlanId);
 if(!b)return;
 if(!target.visit?.id||!target.visit.visitPlanId)refuse('VISIT');
 assertFeatureReady(b);
 if(!b.paired)return;
 if(b.setup.collectorId!==user.accountId)refuse('ASSIGNEE');
 const where={tenantId:user.tenantId,subjectId:target.subject.id,subjectVisitId:target.visit.id,kind:'raw',modality,deletedAt:null};
 // Different originals have different upload locks, but share this visit slot.
 if(commit)await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${requestHash(where)},0))::text AS locked`;
 if(await tx.modalityFile.findFirst({where,select:{id:true}}))refuse('DUPLICATE');
 checkFeatureMedia(modality,extension,inspection,b.setup.variables[modality]);
}
