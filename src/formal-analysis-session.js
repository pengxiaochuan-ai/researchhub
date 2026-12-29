import {validVariableSource,isScoreVariable,matchesCellSource} from './analysis-score.js';
import {rawMetrics,rawVersions,isRawPlan,validRawSelection,validRawCell} from './raw-technical-analysis.js';
export {analysisBaseline,hasForm,numericField,pairedCode,pairedLabel,pairedVersions} from './paired-analysis.js';
import {pairColumns,validPairSelection} from './paired-analysis.js';
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(v);
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const positive=v=>Number.isSafeInteger(v)&&v>0;
const count=v=>Number.isSafeInteger(v)&&v>=0;
const actions={submit:'analysis.plan.submit',review:'analysis.plan.review',release:'analysis.release'};
export const syntheticPlanVersions=Object.freeze({sapVersion:'synthetic-sap-v1',variableMapVersion:'synthetic-map-v1'});
export const isAnalysisRoute=(page,search='')=>page==='s05'&&new URLSearchParams(search).has('formalAnalysis');
export function readAnalysisRoute(search=''){
 const prefill=['rawModality','rawSubjectId','rawProtocolVersionId'];
 const p=new URLSearchParams(search),allowed=[...prefill,'formalAnalysis','studyId','planId','snapshotId','runGroupId','jobId'];
 if(p.get('formalAnalysis')!=='1'||[...p.keys()].some(k=>!allowed.includes(k)||p.getAll(k).length!==1)||!id(p.get('studyId'))||['planId','snapshotId','runGroupId','jobId'].some(k=>p.has(k)&&!id(p.get(k)))||p.has('snapshotId')&&!p.has('planId')||p.has('jobId')&&['planId','snapshotId','runGroupId'].some(k=>p.has(k)))throw Error('分析数据链接无效，请从研究重新进入。');
 const hasPrefill=prefill.some(k=>p.has(k));
 if(hasPrefill&&(!prefill.every(k=>id(p.get(k)))||!rawMetrics.some(m=>m.variable.modality===p.get('rawModality'))||
  ['planId','snapshotId','runGroupId','jobId'].some(k=>p.has(k))))throw Error('原件分析链接无效，请从本次访视重新进入。');
 return {...(hasPrefill?Object.fromEntries(prefill.map(k=>[k,p.get(k)])):{}),studyId:p.get('studyId'),planId:p.get('planId'),snapshotId:p.get('snapshotId'),...(p.has('runGroupId')?{runGroupId:p.get('runGroupId')}:{}),...(p.has('jobId')?{jobId:p.get('jobId')}:{})};
}
export function analysisUrl(studyId,context={}){const p=new URLSearchParams({formalAnalysis:'1',studyId,...Object.fromEntries(Object.entries(context).filter(([,v])=>v!=null))});readAnalysisRoute(p.toString());return '/pages/s05/?'+p;}
export function analysisHeader(config,page,search){if(!isAnalysisRoute(page,search))return config;let route;try{route=readAnalysisRoute(search);}catch{}return {...config,title:'统计分析',description:'',meta:'',actions:[],nav:undefined,crumbs:[['我的工作台','p01'],...(route?[['研究概览','s01',{researchStudy:'1',studyId:route.studyId}]]:[]),['统计分析']]};}
export function validAnalysisMarker(p,scope){const keys=['actor','authVersion','studyId','action','planId','requestKey'];return !!p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).length===keys.length&&Object.keys(p).every(k=>keys.includes(k))&&p.actor===scope.actor&&p.authVersion===scope.authVersion&&p.studyId===scope.studyId&&id(p.actor)&&count(p.authVersion)&&id(p.studyId)&&id(p.requestKey)&&Object.hasOwn(actions,p.action)&&(p.action==='submit'?p.planId===null:id(p.planId));}
export const analysisBase=studyId=>'/research-studies/'+studyId+'/analysis';
export const analysisCommandPath=p=>analysisBase(p.studyId)+'/plans'+(p.action==='submit'?'':'/'+p.planId+(p.action==='review'?'/reviews':'/snapshots'));
export const analysisReceiptPath=p=>analysisBase(p.studyId)+'/receipts/'+p.requestKey+'?'+new URLSearchParams({action:actions[p.action],targetId:p.action==='submit'?p.studyId:p.planId});
export function validAnalysisDefinition(d,{draft=false}={}){
 if(!d||d.schemaVersion!=='t15-synthetic-plan-v1'||d.dataClassification!=='synthetic'||d.purposeKey!=='synthetic-research-only'||
   d.method!=='descriptive'||d.statisticalUnit!=='subject'||d.visitCode!=='BASELINE'||
   !['protocolVersionId','sapVersion','variableMapVersion'].every(k=>id(d[k]))||
   !Array.isArray(d.subjectIds)||!d.subjectIds.every(id)||new Set(d.subjectIds).size!==d.subjectIds.length||
   typeof d.reason!=='string'||!d.reason.trim()||d.reason.length>5000||
   !Array.isArray(d.variables)||!d.variables.length||d.variables.length>30)return false;
 if(isRawPlan(d))return validRawSelection(d)&&d.subjectIds.length>=1&&d.subjectIds.length<=3&&
   (draft?!Object.hasOwn(d,'rawSourceHash'):hash(d.rawSourceHash));
 return d.subjectIds.length===3&&!Object.hasOwn(d,'sourceKind')&&!Object.hasOwn(d,'rawSourceHash')&&
   d.sapVersion!==rawVersions.sapVersion&&d.variableMapVersion!==rawVersions.variableMapVersion&&
   d.variables.every(v=>validVariableSource(v)&&id(v?.key)&&v.key!=='__proto__'&&id(v.formVersionId)&&typeof v.fieldKey==='string'&&!!v.fieldKey&&
    ['number','integer','boolean','text','select'].includes(v.valueType)&&(v.unit===null||typeof v.unit==='string'&&!!v.unit.trim()))&&
   validPairSelection(d)&&new Set(d.variables.map(v=>v.key)).size===d.variables.length;
}
export function validAnalysisResult(v,p){if(v?.studyId!==p.studyId||!id(v.planId)||p.action!=='submit'&&v.planId!==p.planId||v.receipt?.requestKey!==p.requestKey||v.receipt.action!==actions[p.action]||v.receipt.targetId!==(p.action==='submit'?p.studyId:p.planId))return false;return p.action==='submit'?hash(v.contentHash)&&validAnalysisDefinition(v.definition):p.action==='review'?id(v.reviewId)&&positive(v.sequence)&&['approved','revoked'].includes(v.decision):id(v.snapshotId)&&hash(v.manifestHash)&&id(v.qualityGateId)&&v.qualityGateVersion===1;}
export const validAnalysisCapabilities=c=>!!c&&['canSubmitPlan','canReviewPlan','canReleaseSnapshot'].every(k=>typeof c[k]==='boolean');
const review=r=>r===null||!!r&&id(r.reviewId)&&positive(r.sequence)&&['approved','revoked'].includes(r.decision)&&typeof r.reason==='string';
const snapshotMeta=s=>id(s?.snapshotId)&&hash(s.manifestHash)&&id(s.qualityGateId)&&typeof s.createdAt==='string'&&Number.isFinite(Date.parse(s.createdAt));
export function validAnalysisPage(v,studyId){return v?.studyId===studyId&&validAnalysisCapabilities(v.capabilities)&&Array.isArray(v.items)&&new Set(v.items.map(p=>p.planId)).size===v.items.length&&v.items.every(p=>id(p.planId)&&validAnalysisDefinition(p.definition)&&hash(p.contentHash)&&(p.decision===null&&p.reviewId===null&&p.reviewSequence===null||['approved','revoked'].includes(p.decision)&&id(p.reviewId)&&positive(p.reviewSequence)))&&(v.nextCursor===null||typeof v.nextCursor==='string'&&v.nextCursor.length>0);}
export function validAnalysisPlan(v,studyId,planId){return v?.studyId===studyId&&v.planId===planId&&validAnalysisDefinition(v.definition)&&hash(v.contentHash)&&validAnalysisCapabilities(v.capabilities)&&review(v.review)&&Array.isArray(v.snapshots)&&new Set(v.snapshots.map(s=>s.snapshotId)).size===v.snapshots.length&&v.snapshots.every(snapshotMeta)&&(v.nextSnapshotsCursor===null||typeof v.nextSnapshotsCursor==='string'&&v.nextSnapshotsCursor.length>0);}
const sameVariable=(a,b)=>a&&b&&['key','formVersionId','fieldKey','valueType','unit','source'].every(k=>a[k]===b[k]);
function validPairedRows(rows,definition){
 const visits=new Set();
 for(const row of rows){
  const followup=row.followupVisit;
  if(row.visitCode!=='BASELINE'||followup?.visitCode!==definition.pairedVisitCode||
   ['subjectId','enrollmentId','protocolVersionId'].some(k=>row[k]!==followup[k]))return false;
  for(const visit of [row,followup]){
   if(!id(visit.visitId)||visits.has(visit.visitId)||!count(visit.visitVersion)||visit.visitStatus!=='completed'||visit.completionIntegrity!=='current')return false;
   visits.add(visit.visitId);
  }
  if(!Array.isArray(row.cells)||row.cells.some(c=>!c))return false;
  for(const {key} of definition.variables){
   const byRole=role=>row.cells.find(c=>c.key===key+'_'+role);
   const a=byRole('baseline'),b=byRole('followup'),c=byRole('change');
   if(!a?.source?.ref||!b?.source?.ref||!c?.source?.ref||a.source.formDefinitionHash!==b.source.formDefinitionHash||
    b.source.formDefinitionHash!==c.source.formDefinitionHash||a.source.ref.assignmentId===b.source.ref.assignmentId||
    a.source.ref.responseId===b.source.ref.responseId||c.source.derivationVersion!=='paired-followup-minus-baseline-v1'||
    ['assignmentId','responseId','revisionNo','contentHash'].some(k=>a.source.ref[k]!==c.source.baselineRef?.[k]||b.source.ref[k]!==c.source.ref[k]))return false;
   if(a.missing!==null||b.missing!==null){if(c.missing!=='null'||c.value!==null)return false;}
   else if(c.missing!==null||c.value!==b.value-a.value)return false;
  }
 }
 return true;
}
export function validAnalysisManifest(m,plan){
 const d=plan?.definition,r=plan?.review;
 if(!validAnalysisDefinition(d)||m?.pairedVisitCode!==d.pairedVisitCode||m?.sourceKind!==d.sourceKind)return false;
 const n=d.subjectIds.length;
 const variables=d.pairedVisitCode?pairColumns(d.variables):d.variables;
 if(r?.decision!=='approved'||m?.schemaVersion!=='t15-formal-projection-v1'||m.hashAlgorithm!=='m10-canonical-manifest-sha256'||m.studyId!==plan.studyId||['purposeKey','protocolVersionId','sapVersion','variableMapVersion','statisticalUnit'].some(k=>m[k]!==d[k])||!id(m.executionPolicyVersionId)||!hash(m.consentViewHash)||!hash(m.blindingViewHash)||m.analysisPlan?.id!==plan.planId||m.analysisPlan.contentHash!==plan.contentHash||m.analysisPlan.reviewId!==r.reviewId||m.analysisPlan.reviewSequence!==r.sequence||m.rowCount!==n||m.subjectCount!==n||!Array.isArray(m.rows)||m.rows.length!==n||new Set(m.rows.map(x=>x?.subjectId)).size!==n||new Set(m.rows.map(x=>x?.visitId)).size!==n||!Array.isArray(m.variables)||m.variables.length!==variables.length||new Set(m.variables.map(x=>x?.key)).size!==m.variables.length||!m.variables.every(v=>variables.some(w=>sameVariable(v,w))))return false;
 if(isRawPlan(d)){
  if(!validRawSelection(m)||m.rawSourceHash!==d.rawSourceHash||m.variables[0].modality!==d.variables[0].modality)return false;
  const seenFiles=new Set(),seenRegistrations=new Set(),digests=new Set();
  let capture;
  for(const row of m.rows){
   if(!row||row.visitStatus!=='completed'||row.completionIntegrity!=='current'||row.followupVisit||
    !Array.isArray(row.cells)||row.cells.length!==1||!validRawCell(row.cells[0],d.variables[0]))return false;
   const {fileId,registrationId,sha256,measurementHash,acquisition}=row.cells[0].source;
   if(!hash(measurementHash)||!positive(acquisition?.samples)||Object.values(acquisition).some(v=>!Number.isFinite(v)))return false;
   if(capture&&(Object.keys(capture).length!==Object.keys(acquisition).length||Object.keys(capture).some(k=>capture[k]!==acquisition[k])))return false;
   capture=acquisition;
   seenFiles.add(fileId);seenRegistrations.add(registrationId);digests.add(sha256);
  }
  if(seenFiles.size!==n||seenRegistrations.size!==n||digests.size!==n)return false;
 }
 if(d.pairedVisitCode&&!validPairedRows(m.rows,d))return false;
 return m.rows.every(row=>row&&d.subjectIds.includes(row.subjectId)&&id(row.enrollmentId)&&id(row.visitId)&&row.protocolVersionId===d.protocolVersionId&&['planned','due_soon','overdue','in_progress','deviation','completed'].includes(row.visitStatus)&&count(row.visitVersion)&&['not_completed','current','requires_review','legacy_unversioned'].includes(row.completionIntegrity)&&(row.visitStatus!=='completed'||row.completionIntegrity==='current')&&Array.isArray(row.cells)&&row.cells.length===variables.length&&new Set(row.cells.map(c=>c.key)).size===row.cells.length&&(isRawPlan(d)||row.cells.every(c=>{
  const variable=variables.find(v=>v.key===c.key),s=c.source,f=s?.ref;if(!variable||c.unit!==variable.unit||!matchesCellSource(variable,s)||!hash(s.formDefinitionHash)||!positive(s.responseVersion)||!id(f?.assignmentId)||!id(f.responseId)||!positive(f.revisionNo)||!hash(f.contentHash))return false;
  if(isScoreVariable(variable)&&c.missing!==null&&c.missing!=='null')return false;
  if(c.missing==='not_recorded'||c.missing==='null')return c.value===null;
  if(c.missing==='blank')return c.value==='';if(c.missing!==null)return false;
  return ['number','integer'].includes(variable.valueType)?typeof c.value==='number'&&Number.isFinite(c.value)&&(variable.valueType!=='integer'||Number.isSafeInteger(c.value)):variable.valueType==='boolean'?typeof c.value==='boolean':typeof c.value==='string'&&c.value!=='';
 })));
}
export const validAnalysisEvaluation=e=>!!e&&['review_required','blocked','not_evaluable'].includes(e.status)&&count(e.blockingCount)&&count(e.warningCount)&&Array.isArray(e.blockingFingerprints)&&e.blockingFingerprints.every(x=>typeof x==='string')&&new Set(e.blockingFingerprints).size===e.blockingFingerprints.length&&e.blockingCount===e.blockingFingerprints.length&&(e.status==='blocked'?e.blockingCount>0:e.status==='review_required'?e.blockingCount===0:true);
export const validAnalysisPreview=(v,p)=>v?.studyId===p?.studyId&&v.planId===p.planId&&hash(v.manifestHash)&&validAnalysisManifest(v.manifest,p)&&validAnalysisEvaluation(v.evaluation);
export const canReleaseAnalysis=(p,v)=>p?.capabilities?.canReleaseSnapshot===true&&p.review?.decision==='approved'&&validAnalysisPreview(v,p)&&v.evaluation.status==='review_required'&&v.evaluation.blockingCount===0&&v.evaluation.blockingFingerprints.length===0;
export function validAnalysisSnapshot(v,p,snapshotId){const b=v?.basis,g=v?.qualityGate,m=v?.manifest;return b?.type==='study-analysis-snapshot'&&b.studyId===p.studyId&&b.planId===p.planId&&b.planReviewId===p.review?.reviewId&&b.snapshotId===snapshotId&&hash(b.manifestHash)&&id(b.qualityGateId)&&b.qualityGateVersion===1&&g?.id===b.qualityGateId&&g.version===1&&g.manifestHash===b.manifestHash&&g.status==='released'&&g.blockingCount===0&&Array.isArray(g.blockingFingerprints)&&g.blockingFingerprints.length===0&&validAnalysisManifest(m,p)&&['purposeKey','protocolVersionId','sapVersion','variableMapVersion','executionPolicyVersionId','consentViewHash','blindingViewHash'].every(k=>b[k]===m[k]);}
export const displayAnalysisCell=c=>c.missing==='not_recorded'?'未填写':c.missing==='null'?(c.source?.kind==='score_total'?'缺失（计分不完整）':'缺失（原值为空）'):c.missing==='blank'?'空文本':c.value===false?'否':c.value===true?'是':String(c.value);

// Plan-local display order must survive reordering of the projection rows.
// Never derive a label from a database identifier or an unreleased preview.
export function releasedSubjectLabels(plan,snapshot){
 const id=snapshot?.basis?.snapshotId;
 if(!plan||!id||!validAnalysisSnapshot(snapshot,plan,id))return null;
 return plan.definition.subjectIds.map((key,index)=>({id:key,subjectId:'受试者 '+(index+1)}));
}

// A statistics-only reader may open an unambiguous release, never a live preview.
export function analysisReleaseChoice(plan){
 if(plan?.subjectAccess?.canRead!==false||plan.capabilities?.canReleaseSnapshot!==false)return null;
 if(plan.review?.decision!=='approved'||!plan.snapshots?.length)return {message:'尚无已放行数据。'};
 if(plan.snapshots.length!==1||plan.nextSnapshotsCursor)return {message:'请选择下方要核对的放行数据。'};
 return {snapshotId:plan.snapshots[0].snapshotId};
}
