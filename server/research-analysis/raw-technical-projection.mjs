import {researchError} from '../research-studies/contract.mjs';
import {qualityValues,qualityVersion} from '../ai-agent/session-raw-quality.mjs';
import {validRawCell,validRawSelection} from '../../src/raw-technical-analysis.js';

function stop(message='请核对基线原件、采集质量及使用权限后重试。'){
 throw researchError(409,'ANALYSIS_RAW_SOURCE_UNAVAILABLE',message);
}
function acquisition(kind,inspection,samples){
 const keys={
  audio:['channels','sampleRateHz','bitsPerSample'],
  eeg:['channels','sampleRateHz','epochCount','samplesPerEpoch'],
  tongue:['width','height'],
  video:['width','height','frameRate']
 }[kind];
 // The same metric is only pooled within a common recorded acquisition format.
 // Never copy metadata such as filenames, labels or session identifiers.
 const summary={samples};
 for(const k of keys)if(Number.isFinite(inspection[k]))summary[k]=inspection[k];
 return summary;
}
async function measure(read,tx,user,ctx,binding,variable,hash){
 if(!read)stop('原件分析服务暂不可用。请保留计划，稍后重试。');
 let result;
 try{result=await read(tx,user,ctx,{...binding,modality:variable.modality});}
 catch(e){
  if(e.code?.startsWith('MEDIA_INGEST_')&&e.status!==403&&e.status!==401)stop('每人须有一份本人登记并完成测量的同类基线原件。请核对原件和授权。');
  throw e;
 }
 const {item,row,auditId,media}=result;
 const kind=variable.modality,q=item.quality,i=media.inspection;
 if(item.state!=='committed'||item.study.id!==ctx.studyId||item.subject.id!==binding.subjectId||
    item.visit?.id!==binding.visitId||row.protocol_id!==binding.protocolVersionId||row.enrollment_id!==binding.enrollmentId||
    row.account_id!==user.accountId||item.id!==row.id||item.source.sha256!==row.source_sha256||
    (item.source.modality??'video')!==kind||q?.version!==qualityVersion||q.state!=='measured')stop();
 const values=qualityValues(kind,q.values,i);
 if(!values||values.nonFinite||values.constantChannels||values.uniform||values.fullScale||values.peak===0||
    kind==='video'&&(values.samples===1||values.duplicates===values.samples-1))
  stop('存在采集质量告警。请先回到访视核对原件，不可直接用于本次统计。');
 const source={registrationId:item.id,fileId:row.modality_file_id,sha256:item.source.sha256,auditId,
  version:q.version,at:q.at,acquisition:acquisition(kind,i,values.samples),
  measurementHash:hash({values,registrationVersion:item.version,inspection:item.source.inspection})};
 const cell={key:variable.key,unit:variable.unit,value:values[variable.fieldKey],missing:null,source};
 if(!validRawCell(cell,variable))stop();
 return cell;
}

// All reads use the existing study transaction, including during dispatch, publication and export.
export async function projectTechnical({tx,user,scope,studyId,definition,observations,use,readVisit,readTechnicalSource,hash}){
 if(!validRawSelection(definition)||use.decision!=='allowed'||user.tenantId!==scope.tenantId||
    !observations.length||observations.length!==definition.subjectIds.length)stop();
 const ctx={studyId,studyGroupId:scope.studyGroupId,executionProjectId:scope.researchProjectId};
 const rows=[],digests=new Set(),variable=definition.variables[0];
 let common;
 for(const o of observations){
  const visit=await readVisit(tx,user,scope,o.visitId);
  if(visit.id!==o.visitId||visit.subject?.id!==o.subjectId||visit.enrollmentId!==o.enrollmentId||
     visit.protocolVersionId!==definition.protocolVersionId||visit.visitPlan?.code!=='BASELINE'||
     visit.scheduleState!=='scheduled'||visit.status!=='completed'||visit.completionIntegrity!=='current')
   stop('基线访视须已完成，且完成时核对的内容仍然有效。');
  const binding={subjectId:o.subjectId,enrollmentId:o.enrollmentId,visitId:o.visitId,protocolVersionId:definition.protocolVersionId};
  const cell=await measure(readTechnicalSource,tx,user,ctx,binding,variable,hash);
  if(digests.has(cell.source.sha256))stop('不同受试者关联了相同的原件，请先核对归属。');
  digests.add(cell.source.sha256);
  const acquisitionHash=hash(cell.source.acquisition);
  if(common&&acquisitionHash!==common)stop('所选原件的采集参数或测量范围不一致，请核对后分开分析。');
  common=acquisitionHash;
  rows.push({...binding,visitStatus:visit.status,visitVersion:visit.version,completionIntegrity:visit.completionIntegrity,cells:[cell]});
 }
 const {sourceKind,visitCode,protocolVersionId,sapVersion,variableMapVersion,purposeKey,statisticalUnit,variables}=definition;
 const {executionPolicyVersionId,consentViewHash,blindingViewHash}=use;
 const dataset={schemaVersion:'t15-formal-projection-v1',hashAlgorithm:'m10-canonical-manifest-sha256',
  sourceKind,visitCode,studyId,scope:{tenantId:scope.tenantId,studyGroupId:scope.studyGroupId,researchProjectId:scope.researchProjectId},protocolVersionId,sapVersion,variableMapVersion,purposeKey,
  statisticalUnit,variables,executionPolicyVersionId,consentViewHash,blindingViewHash,
  rowCount:rows.length,subjectCount:rows.length,rows};
 const rawSourceHash=hash(dataset);
 if(definition.rawSourceHash!==undefined&&definition.rawSourceHash!==rawSourceHash)
  stop('原件、测量或授权已变化。请重新核对来源并提交新计划。');
 return {...dataset,rawSourceHash};
}
