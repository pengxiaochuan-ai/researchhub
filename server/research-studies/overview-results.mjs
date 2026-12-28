import {invalid,only,researchError} from './contract.mjs';

export const overviewLimit=5;
export function overviewRequested(query){
 only(query,['view']);
 if(!Object.hasOwn(query,'view'))return false;
 if(query.view!=='overview')invalid();
 return true;
}

const id=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(value);
const changed=()=>{throw researchError(409,'STUDY_RESULTS_CHANGED','研究成果暂时无法核对，请重新读取。');};
const runs=['queued','validating','running','needs_review','completed','needs_input','failed','cancelled'];
const reviews=['pending_review','confirmed','returned','needs_input'];
const reports=['in_review','approved','changes_requested','released','archived'];

// Project only after the native list has checked the actor and each source.
// A run group identifies a batch, never evidence that its members succeeded.
export function presentOverviewResults(value,studyId,kind){
 if(!id(studyId)||value?.studyId!==studyId||!Array.isArray(value.items)||!['runs','reports'].includes(kind))changed();
 const seen=new Set();
 const items=value.items.slice(0,overviewLimit).map(row=>{
  const key=kind==='reports'?row?.artifactId:row?.runGroupId??row?.id;
  if(!id(key)||seen.has(key))changed();
  seen.add(key);
  if(kind==='runs'&&Object.hasOwn(row,'runGroupId')){
   if(row.runGroupId!==key||row.id!==undefined&&row.id!==key)changed();
   return {runGroupId:key};
  }
  const {status,analysisState}=row;
  if(kind==='reports'){
   if(!key.startsWith('rh-formal-report-')||!reports.includes(status)||row.versionNo!==1||!['current','blocked'].includes(analysisState))changed();
   return {artifactId:key,versionNo:row.versionNo,status,analysisState};
  }
  if(!runs.includes(status)||!reviews.includes(row.reviewStatus)||analysisState!==undefined&&!['current','blocked'].includes(analysisState))changed();
  return {id:key,status,reviewStatus:row.reviewStatus,analysisState:analysisState??'current'};
 });
 return {studyId,limit:overviewLimit,items};
}
