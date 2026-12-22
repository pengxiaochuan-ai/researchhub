import {invalid,requestHash,researchError} from '../research-studies/contract.mjs';
import {validAnalysisDefinition,validAnalysisSnapshot} from '../../src/formal-analysis-session.js';
import {validAnalysisJob} from '../../src/analysis-job-session.js';
import {validDescriptiveOutputs} from '../../src/formal-methods-session.js';

const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(x);
const stale=()=>{throw researchError(409,'AGENT_PAIRED_SOURCE_CHANGED','配对计划、数据来源或任务记录已变化，请回到研究分析核对。');};
const mismatch=()=>{throw researchError(409,'AGENT_PAIRED_RESULT_MISMATCH','分析结果未通过配对复算，请回到研究分析核对。');};
const paired=d=>!!d?.pairedVisitCode&&validAnalysisDefinition(d)&&!d.sourceKind;
const describe=({key,fieldKey,unit})=>({key,fieldKey,unit});
const newest=(a,b)=>b.createdAt.localeCompare(a.createdAt);
const timestamp=value=>{
 if(!value||!Number.isFinite(new Date(value).getTime()))stale();
 return new Date(value).toISOString();
};

// Plan and snapshot histories have independent, authorization-bound cursors.
async function* pages(read,next){
 const seen=new Set();
 let cursor;
 do{
  const page=await read({limit:100,...(cursor?{cursor}:{})});
  yield page;
  cursor=page[next];
  if(cursor&&(typeof cursor!=='string'||seen.has(cursor)))stale();
  seen.add(cursor);
 }while(cursor);
}

async function listPlans(analysis,user,studyId){
 const plans=[];
 for await(const page of pages(q=>analysis.list(user,studyId,q),'nextCursor')){
  if(page.studyId!==studyId)stale();
  for(const row of page.items){
   if(row.decision!=='approved'||!paired(row.definition))continue;
   const {planId,definition}=row;
   const snapshots=[];
   for await(const p of pages(q=>analysis.readPlan(user,studyId,planId,q),'nextSnapshotsCursor')){
    if(p.studyId!==studyId||p.planId!==planId||p.review?.decision!=='approved'||
       p.review.reviewId!==row.reviewId||p.contentHash!==row.contentHash)stale();
    // Historical releases are choices only. Check current authorization, release and
    // source versions again before the selected snapshot may run or show a result.
    for(const s of p.snapshots)snapshots.push({snapshotId:s.snapshotId,createdAt:timestamp(s.createdAt)});
   }
   plans.push({planId,createdAt:timestamp(row.createdAt),pairedVisitCode:definition.pairedVisitCode,
    variables:definition.variables.map(describe),snapshots:snapshots.sort(newest)});
  }
 }
 return {studyId,plans:plans.sort(newest)};
}

// A response may supply several fields, but never more than one visit.
function checkResponseOwners(rows){
 const assignments=new Map(),responses=new Map();
 for(const row of rows){
  for(const c of row.cells){
   if(c.key.endsWith('_change'))continue;
   const visitId=c.key.endsWith('_baseline')?row.visitId:row.followupVisit.visitId;
   const {assignmentId,responseId}=c.source.ref;
   for(const [owners,key] of [[assignments,assignmentId],[responses,responseId]]){
    if(owners.has(key)&&owners.get(key)!==visitId)stale();
    owners.set(key,visitId);
   }
  }
 }
}

// The native worker uses Python statistics. Recompute from the two original
// cells, with compensated summation and a scaled norm of centered residuals.
function mean(values){
 let sum=0,correction=0;
 for(const x of values){
  const next=sum+x;
  correction+=Math.abs(sum)>=Math.abs(x)?(sum-next)+x:(x-next)+sum;
  sum=next;
 }
 return (sum+correction)/values.length;
}
function compatible(a,b){
 return a===b||Number.isFinite(a)&&Number.isFinite(b)&&
  Math.abs(a-b)<=8*Number.EPSILON*Math.max(Math.abs(a),Math.abs(b));
}
function verifiedSummary(values,column){
 const sorted=values.filter(x=>x!==null).sort((a,b)=>a-b);
 const n=sorted.length,mid=Math.floor(n/2);
 const center=sorted[mid];
 const deviations=sorted.map(v=>v-center);
 const offset=n?mean(deviations):0;
 const norm=deviations.reduce((acc,v)=>Math.hypot(acc,v-offset),0);
 const stats={observed:n,missing:values.length-n,min:sorted[0]??null,max:sorted.at(-1)??null,
  mean:n?mean(sorted):null,median:!n?null:n%2?sorted[mid]:mean(sorted.slice(mid-1,mid+1)),
  sampleStdDev:n>1?norm/Math.sqrt(n-1):null};
 if(Object.entries(stats).some(([key,value])=>!compatible(value,column[key])))mismatch();
 const {observed,missing,mean:average,sampleStdDev}=column;
 return {observed,missing,mean:average,sampleStdDev};
}
function recompute(variable,rows,outputs){
 const baseline=[],followup=[],change=[];
 for(const row of rows){
  const read=role=>{
   const cell=row.cells.find(c=>c.key===variable.key+'_'+role);
   return cell.missing===null?cell.value:null;
  };
  const a=read('baseline'),b=read('followup');
  baseline.push(a);
  followup.push(b);
  change.push(a===null||b===null?null:b-a);
 }
 const summary=(role,values)=>verifiedSummary(values,outputs.columns[variable.key+'_'+role]);
 return {...describe(variable),baseline:summary('baseline',baseline),followup:summary('followup',followup),change:summary('change',change)};
}

async function recoverOrStart(jobs,user,studyId,body,action){
 try{return await jobs.receipt(user,studyId,body.requestKey);}
 catch(error){
  if(error?.status!==404||error.code!=='ANALYSIS_JOB_RECEIPT_NOT_FOUND')throw error;
  if(action==='check')return null;
  return jobs.create(user,studyId,body);
 }
}

// Authentication and exact session/message-to-study binding belong to the caller.
// All data and operations below use the same authorized services as S05 and S06.
export function createAgentPaired({getAgentAnalysis}){
 return async({user,studyId,sessionId,messageId,action,snapshotId})=>{
  if(![studyId,sessionId,messageId,user?.tenantId,user?.accountId].every(id)||
     !Number.isSafeInteger(user.authVersion)||user.authVersion<0||
     !['list','check','start'].includes(action)||(action==='list'?snapshotId!=null:!id(snapshotId)))invalid();
  const {analysis,jobs,runs}=getAgentAnalysis()??{};
  if(!analysis||!jobs||!runs)throw researchError(503,'AGENT_PAIRED_UNAVAILABLE','研究分析暂不可用，请稍后核对原记录。');
  if(action==='list')return listPlans(analysis,user,studyId);

  const source=await analysis.readSnapshot(user,studyId,snapshotId);
  const {basis,manifest}=source;
  if(basis?.studyId!==studyId||basis.snapshotId!==snapshotId||!id(basis.planId)||!manifest?.pairedVisitCode)stale();
  const plan=await analysis.readPlan(user,studyId,basis.planId);
  if(plan.studyId!==studyId||!paired(plan.definition)||!validAnalysisSnapshot(source,plan,snapshotId))stale();
  checkResponseOwners(manifest.rows);
  const context={studyId,snapshotId,planId:plan.planId,pairedVisitCode:manifest.pairedVisitCode};
  // Keep the key stable across auth changes. The receipt service will reject
  // an obsolete actor version instead of quietly admitting a second operation.
  const requestKey='agent-paired-'+requestHash({tenantId:user.tenantId,actor:user.accountId,studyId,sessionId,messageId,snapshotId});
  const body={requestKey,snapshotId};
  const saved=await recoverOrStart(jobs,user,studyId,body,action);
  if(saved===null)return {...context,status:'ready'};
  const {job,receipt}=saved;
  if(saved.studyId!==studyId||receipt?.studyId!==studyId||receipt.requestKey!==requestKey||
     receipt.authVersion!==user.authVersion||receipt.action!=='analysis.job.create'||
     receipt.requestHash!==requestHash({action:receipt.action,studyId,body})||receipt.targetId!==job?.id||
     !validAnalysisJob(job,studyId)||job.branch!=='ordinary'||job.planId!==plan.planId||
     job.snapshotId!==snapshotId||job.manifestHash!==basis.manifestHash)stale();
  const state={...context,status:job.status,jobId:job.id};
  if(job.status!=='completed')return state;

  const {runId}=job.result;
  if(!id(runId)||job.progress.published!==1||job.progress.needsInput)stale();
  const run=await runs.read(user,studyId,runId);
  const marker=run?.environment?.researchAnalysisJob;
  if(run?.id!==runId||run.accountId!==user.accountId||run.analysisState==='blocked'||
     marker?.version!==1||marker.jobId!==job.id||marker.targetId!=='ordinary'||
     !(run.status==='needs_review'&&run.reviewStatus==='pending_review'||run.status==='completed'&&run.reviewStatus==='confirmed'))stale();
  if(!validDescriptiveOutputs(run,source))mismatch();
  const results=plan.definition.variables.map(v=>recompute(v,manifest.rows,run.outputs));
  return {...state,runId,reviewStatus:run.reviewStatus,results};
 };
}
