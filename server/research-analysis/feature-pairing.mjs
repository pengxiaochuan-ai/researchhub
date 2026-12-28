// Server-side verification of a fixed, authorised two-visit snapshot.
// No endpoint, persistence or permission grant. Only the caller's current
// transaction may supply approved definitions, released rows and source data.
import {requestHash,researchError} from '../research-studies/contract.mjs';
import {candidates,validConditions} from './feature-candidates.mjs';

const id=x=>typeof x==='string' && /^[A-Za-z0-9_-]{1,160}$/.test(x);
const hash=x=>typeof x==='string' && /^[0-9a-f]{64}$/.test(x);
const same=(row,expected)=>Object.entries(expected).every(([k,v])=>row?.[k]===v);
const modalities=Object.keys(candidates);
const knownFailures=new Set(['invalid_conditions','invalid_region','invalid_window','non_finite','saturated',
  'constant_signal','out_of_range','unresolved_period','quality_alert','unsupported_format']);
const stop=()=>{throw researchError(409,'FEATURE_SOURCE_CHANGED','原件、访视或特征依据已变化，请重新核对。');};
const deny=()=>{throw researchError(403,'FEATURE_RELEASE_REQUIRED','请先核对研究权限、获批特征版本和数据放行记录。');};
function once(seen,value) {
  if(!value || seen.has(value)) stop();
  seen.add(value);
}

function checkRelease(release,scope) {
  if(!same(release,scope) || release.decision!=='allowed' || release.status!=='released' || release.approvalStatus!=='approved' ||
     ![release.approvalId,release.releaseId,release.protocolVersionId,release.executionPolicyVersionId].every(id) ||
     ![release.consentViewHash,release.blindingViewHash].every(hash)) deny();
  const {plan,roster}=release;
  if(!Array.isArray(plan?.visits) || plan.visits.length!==2 || !id(plan.visits[0]) || !id(plan.visits[1]) ||
     plan.visits[0]===plan.visits[1] || !Array.isArray(roster) || !roster.length || roster.length>1000 ||
     !plan.variables || Object.keys(plan.variables).length!==modalities.length) stop();
  for(const kind of modalities) {
    const v=plan.variables[kind];
    if(!same(v,candidates[kind]) || v.reviewStatus!=='approved' || !id(v.reviewId) || !validConditions(kind,v.conditions)) deny();
  }
  // The reader must return the existing reviewed and released hashes, never
  // manufacture either from the current plan or roster.
  if(release.planHash!==requestHash(plan) || release.rosterHash!==requestHash(roster)) stop();
}

function verifyReceipt(kind,receipt,variable) {
  if(!same(receipt,{...candidates[kind],modality:kind})) stop();
  if(receipt.state==='incomparable'){
    if(receipt.reason!=='acquisition_changed'||!hash(receipt.observedHash)||
       receipt.conditionsHash!==requestHash(variable.conditions)||Object.hasOwn(receipt,'value'))stop();
    return {status:'incomparable',reason:receipt.reason};
  }
  if(receipt.state==='failed') {
    if(!knownFailures.has(receipt.reason) || Object.hasOwn(receipt,'value')) stop();
    return {status:'failed',reason:receipt.reason};
  }
  if(receipt.state!=='measured' || !hash(receipt.conditionsHash) || !hash(receipt.inputHash) ||
     !Number.isFinite(receipt.value) || receipt.value<0) stop();
  if(receipt.conditionsHash!==requestHash(variable.conditions)) return {status:'incomparable'};
  const c=variable.conditions;
  if(kind==='tongue' && (!hash(receipt.maskHash) || !Number.isSafeInteger(receipt.selected) ||
     receipt.selected<=0 || receipt.selected>=c.width*c.height || receipt.value>255)) stop();
  if(kind==='audio' && (receipt.value<c.lowHz || receipt.value>=c.highHz ||
     !Number.isSafeInteger(receipt.lag) || receipt.lag<=0 || receipt.value!==c.sampleRateHz/receipt.lag ||
     !Number.isFinite(receipt.relativeDifference) || receipt.relativeDifference<0 ||
     receipt.relativeDifference>c.maxRelativeDifference)) stop();
  return {status:'measured',value:receipt.value};
}

function pair(baseline, followUp) {
  const both=[baseline.status,followUp.status];
  const reason=['missing_visit','missing_file','failed','incomparable'].find(r=>both.includes(r));
  if(reason) {
    // Do not release one-sided numeric results as a pair. Keep both reasons.
    const state=({status,reason})=>reason?{status,reason}:{status};
    return {status:reason,baseline:state(baseline),followUp:state(followUp)};
  }
  const difference=followUp.value-baseline.value;
  if(!Number.isFinite(difference)) stop();
  return {status:'paired',baseline:baseline.value,followUp:followUp.value,difference};
}

export async function projectFeaturePairs({tx,user,scope,studyId,planId,readRelease,readCurrentSource,expectedHash}) {
  const context={tenantId:scope?.tenantId,studyGroupId:scope?.studyGroupId,
    researchProjectId:scope?.researchProjectId,studyId,planId,accountId:user?.accountId};
  if(!tx || !Object.values(context).every(id) || user.tenantId!==context.tenantId ||
     typeof readRelease!=='function' || typeof readCurrentSource!=='function') deny();
  const release=await readRelease(tx,user,context);
  checkRelease(release,context);
  const {protocolVersionId,plan,roster}=release;
  const seen={subject:new Set(),enrollment:new Set(),visit:new Set(),registration:new Set(),
    file:new Set(),audit:new Set(),digest:new Set()};
  const results=[],counts=Object.fromEntries(modalities.map(k=>[k,{
    total:roster.length,paired:0,missing_visit:0,missing_file:0,failed:0,incomparable:0,
  }]));
  let complete=0;
  for(const person of roster) {
    const {subjectId,enrollmentId,visits}=person??{};
    if(!id(subjectId) || !id(enrollmentId) || !Array.isArray(visits) || visits.length>2) stop();
    once(seen.subject,subjectId);
    once(seen.enrollment,enrollmentId);
    const observed=new Map();
    for(const visit of visits) {
      if(!id(visit?.id) || !plan.visits.includes(visit.code) || observed.has(visit.code) ||
         !Number.isSafeInteger(visit.version) || visit.version<1 ||
         visit.status!=='completed' || visit.completionIntegrity!=='current' ||
         !Array.isArray(visit.sources) || visit.sources.length>modalities.length) stop();
      once(seen.visit,visit.id);
      const measures=new Map();
      observed.set(visit.code,measures);
      for(const ref of visit.sources) {
        const {modality,registrationId,fileId,auditId,sha256,receiptHash}=ref??{};
        if(!modalities.includes(modality) || measures.has(modality) ||
           ![registrationId,fileId,auditId].every(id) || !hash(sha256) || !hash(receiptHash)) stop();
        once(seen.registration,registrationId);
        once(seen.file,fileId);
        once(seen.audit,auditId);
        once(seen.digest,sha256);
        const binding={...context,protocolVersionId,subjectId,enrollmentId,visitId:visit.id,
          visitVersion:visit.version,visitCode:visit.code,modality};
        const source=await readCurrentSource(tx,user,binding);
        if(source?.decision!=='allowed' || source.reviewStatus!=='approved') deny();
        if(!same(source,{...binding,registrationId,fileId,auditId,sha256,reviewId:plan.variables[modality].reviewId}) ||
           source.state!=='committed' || source.integrity!=='current' ||
           !source.receipt || source.receipt.state==='measured' && source.qualityStatus!=='passed' ||
           requestHash(source.receipt)!==receiptHash) stop();
        measures.set(modality,verifyReceipt(modality,source.receipt,plan.variables[modality]));
      }
    }
    const row={row:results.length+1};
    for(const kind of modalities) {
      const observations=plan.visits.map(code=>observed.has(code)?
        observed.get(code).get(kind)??{status:'missing_file'}:{status:'missing_visit'});
      row[kind]=pair(...observations);
      counts[kind][row[kind].status]++;
    }
    if(modalities.every(kind=>row[kind].status==='paired')) complete++;
    results.push(row);
  }
  const {approvalId,releaseId,executionPolicyVersionId,consentViewHash,blindingViewHash,planHash,rosterHash}=release;
  const projection={schema:'feature-pair-check-v1',visits:plan.visits,variables:candidates,counts,complete,results};
  const sourceHash=requestHash({context,protocolVersionId,approvalId,releaseId,executionPolicyVersionId,
    consentViewHash,blindingViewHash,planHash,rosterHash,projection});
  if(expectedHash!==undefined && expectedHash!==sourceHash) stop();
  return {...projection,sourceHash,statistics:pairedSummary(results,sourceHash)};
}

// Recompute only after revalidating the original release. Keep the historical
// fingerprint stable so an older release can still be checked and reproduced.
function describe(values) {
  let n=0, mean=0, m2=0;
  for(const x of values){
    const delta=x-mean;
    mean+=delta/++n;
    m2+=delta*(x-mean);
  }
  if(!Number.isFinite(mean)||!Number.isFinite(m2)||m2<0)stop();
  return {mean:n?mean:null,sd:n>1?Math.sqrt(m2/(n-1)):null};
}
export function pairedSummary(rows,sourceHash) {
  const byModality={};
  for(const kind of modalities){
    const valid=rows.map(row=>row[kind]).filter(cell=>cell.status==='paired');
    const stats={n:valid.length};
    for(const field of ['baseline','followUp','difference'])stats[field]=describe(valid.map(cell=>cell[field]));
    byModality[kind]=stats;
  }
  return {method:'paired-descriptive-v1',sourceHash,byModality};
}
