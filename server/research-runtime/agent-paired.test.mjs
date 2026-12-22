import test from 'node:test';
import assert from 'node:assert/strict';
import {pairedVersions} from '../../src/paired-analysis.js';
import {pairedProjection} from '../research-analysis/paired-projection.mjs';
import {createExecutionJobs} from '../research-analysis/execution-jobs.mjs';
import {researchError} from '../research-studies/contract.mjs';
import {createAgentPaired} from './agent-paired.mjs';

const hash='a'.repeat(64),createdAt=new Date('2026-01-01T08:15:00Z');
const user={tenantId:'tenant',accountId:'actor',authVersion:5};
const studyId='study',planId='plan',snapshotId='snapshot';
const variables=['value','optional'].map(key=>({key,formVersionId:'form',fieldKey:key,valueType:'number',unit:'分'}));
const metadata={purposeKey:'synthetic-research-only',protocolVersionId:'protocol',statisticalUnit:'subject',...pairedVersions};
const definition={...metadata,schemaVersion:'t15-synthetic-plan-v1',dataClassification:'synthetic',method:'descriptive',
 visitCode:'BASELINE',pairedVisitCode:'RECHECK',subjectIds:['subject1','subject2','subject3'],variables,reason:'private-plan-reason'};
function visit(n,visitCode,values){
 const subjectId='subject'+n,visitId=subjectId+'-'+visitCode;
 return {subjectId,enrollmentId:'enrollment'+n,visitId,visitCode,protocolVersionId:'protocol',visitVersion:3,
  visitStatus:'completed',completionIntegrity:'current',cells:variables.map(({key,unit,fieldKey,formVersionId},i)=>({
   key,unit,value:values[i],missing:values[i]===null?'not_recorded':null,
   source:{formVersionId,fieldKey,formDefinitionHash:hash,responseVersion:2,
    ref:{assignmentId:'a-'+visitId,responseId:'r-'+visitId,revisionNo:1,contentHash:hash}}
  }))};
}
function source(){
 const common={...metadata,studyId,executionPolicyVersionId:'policy',consentViewHash:hash,blindingViewHash:hash};
 const basis={...common,type:'study-analysis-snapshot',snapshotId,planId,manifestHash:hash,qualityGateId:'gate',
  qualityGateVersion:1,planReviewId:'review'};
 const manifest=pairedProjection({...common,schemaVersion:'t15-formal-projection-v1',hashAlgorithm:'m10-canonical-manifest-sha256',
  analysisPlan:{id:planId,contentHash:hash,reviewId:'review',reviewSequence:1},subjectCount:3,variables,rows:[
   visit(2,'RECHECK',[3,null]),visit(1,'BASELINE',[4,0]),visit(2,'BASELINE',[2,null]),
   visit(3,'RECHECK',[5,null]),visit(3,'BASELINE',[3,4]),visit(1,'RECHECK',[1,2])
  ]},definition);
 return {basis,manifest,qualityGate:{id:'gate',version:1,manifestHash:hash,status:'released',blockingCount:0,blockingFingerprints:[]}};
}
function column(min,max,mean,median,sampleStdDev,observed=3){
 return {type:'number',total:3,observed,missing:3-observed,status:observed===0?'all_missing':observed===1?'single_observation':'available',
  min,max,mean,median,sampleStdDev};
}
function runFor(basis){
 const columns={value_baseline:column(2,4,3,3,1),value_followup:column(1,5,3,3,2),
  value_change:column(-3,2,0,1,Math.sqrt(7)),optional_baseline:column(0,4,2,2,Math.sqrt(8),2),
  optional_followup:column(2,2,2,2,null,1),optional_change:column(2,2,2,2,null,1)};
 return {id:'run',studyId,accountId:user.accountId,status:'needs_review',reviewStatus:'pending_review',
  inputSummary:{studyId,snapshotId},dataSources:{analysisBasis:{...basis}},skillKey:'descriptive-statistics',
  inputHash:hash,skillVersion:1,executorName:'descriptive-summary',executorVersion:'descriptive-v1',
  environment:{llm:false,workerVersion:'t19-1',researchAnalysisJob:{version:1,jobId:'analysis-job-native',targetId:'ordinary',bindingHash:hash}},
  outputs:{manifestHash:hash,rowCount:3,statisticalUnit:'subject',columns}};
}
function evidence(run){
 const record=(name,value)=>({name,value,operator:'descriptive-summary',operatorVersion:'descriptive-v1',assumptions:['manifestHash:'+hash]});
 return [record('rowCount',run.outputs.rowCount),...Object.entries(run.outputs.columns).flatMap(([key,c])=>
  Object.entries(c).filter(([,v])=>typeof v==='number').map(([k,v])=>record('columns.'+key+'.'+k,v)))];
}

// Exercise the real request hash, auth-version checks and receipt path with a
// transaction-local repository. No DB, background process or external call.
function fixture(){
 const current=source(),run=runFor(current.basis),records=[],audits=[];
 const summary={studyId,planId,definition,reviewId:'review',decision:'approved',createdAt,contentHash:hash};
 const plan={studyId,planId,definition:structuredClone(definition),review:{decision:'approved',sequence:1,reviewId:'review'},
  contentHash:hash,snapshots:[{snapshotId,createdAt}],nextSnapshotsCursor:null};
 const analysis={list:async()=>({studyId,items:[summary],nextCursor:null}),readPlan:async()=>plan,readSnapshot:async()=>current};
 const runs={read:async()=>({...run,numericEvidence:run.numericEvidence??evidence(run)})};
 const jobs=createExecutionJobs({
  studies:{withResearchStudyTransaction:async(u,s,op,fn)=>fn({$executeRaw:async()=>{}},{
   tenantId:u.tenantId,studyId:s,studyGroupId:'group',executionProjectId:'project'})},
  authority:{resolveFixedBasisInTransaction:async()=>({branch:'ordinary',snapshotId,planId,reviewId:'review',manifestHash:hash}),
   authorizeOperatorInTransaction:async()=>({agentId:'agent',skillId:'skill',skillKey:'descriptive-statistics',skillVersion:1,
    executorVersion:'descriptive-v1',configurationHash:hash})},
  repository:{lockRequest:async()=>{},findByRequest:async(tx,s,u,k)=>records.find(row=>row.actor_id===u.accountId&&row.request_key===k),
   audit:async(tx,record)=>audits.push(record),insert:async(tx,row)=>{records.push(row);return row;}},
  deployment:{deploymentId:'deployment',allowedTenantIds:[user.tenantId]},id:()=> 'native',
  presentInTransaction(tx,actor,scope,row){
   const completed=row.status==='completed';
   return {id:row.id,status:row.status,branch:row.branch,studyId:row.study_id,snapshotId:row.snapshot_id,planId:row.plan_id,
    manifestHash:row.manifest_hash,createdAt:createdAt.toISOString(),result:{runId:completed?'run':null,runGroupId:null},
    progress:{total:1,published:completed?1:0,unfinished:completed?0:1,cancelled:0,failed:0,needsInput:0},
    capabilities:{canRequestCancellation:false},serviceAvailable:true,issue:null};
  }
 });
 const execute=createAgentPaired({getAgentAnalysis:()=>({analysis,runs,jobs})});
 const call=(action,extra)=>execute({user,studyId,sessionId:'session',messageId:'message',action,...(action==='list'?{}:{snapshotId}),...extra});
 return {call,analysis,plan,summary,current,run,records,audits};
}
test('lists only approved paired plans and paginates both cursors without leaking reasons, subjects or raw cells',async()=>{
 const {analysis,summary,plan,call,records}=fixture();
 analysis.list=async(u,s,{cursor})=>({studyId,items:cursor?[summary]:[
  {...summary,decision:'revoked'},{...summary,decision:null},{...summary,definition:{...definition,pairedVisitCode:null}}
 ],nextCursor:cursor?null:'plans-page2'});
 analysis.readPlan=async(u,s,p,{cursor})=>cursor?{...plan,snapshots:[{snapshotId:'second',createdAt:'2026-02-01'}]}:
  {...plan,nextSnapshotsCursor:'releases-page2'};
 const response=await call('list');
 assert.equal(response.plans.length,1);
 assert.deepEqual(response.plans[0].snapshots.map(x=>x.snapshotId),['second',snapshotId]);
 assert.doesNotMatch(JSON.stringify(response),/subject|private-plan|responseId|formVersionId|manifestHash/);
 assert.equal(records.length,0);
});

test('check is read only and the same message recovers the original job after a lost reply, including after completion',async()=>{
 const {call,records,audits,run}=fixture();
 assert.equal((await call('check')).status,'ready');
 assert.equal(records.length,0);
 await call('start');
 const queued=await call('check');
 assert.equal(queued.status,'queued');
 assert.deepEqual(await call('start'),queued);
 assert.equal((await call('check',{messageId:'other'})).status,'ready');
 assert.equal((await call('check',{sessionId:'other'})).status,'ready');
 await assert.rejects(call('start',{user:{...user,authVersion:6}}),{code:'ANALYSIS_JOB_ACTOR_CHANGED'});
 records[0].status='completed';
 const response=await call('check');
 assert.equal(response.status,'completed');
 assert.equal(response.reviewStatus,'pending_review');
 assert.deepEqual(response.results[0].change,{observed:3,missing:0,mean:0,sampleStdDev:Math.sqrt(7)});
 assert.deepEqual(response.results[1].change,{observed:1,missing:2,mean:2,sampleStdDev:null});
 assert.equal(response.results[1].baseline.observed,2);
 assert.doesNotMatch(JSON.stringify(response),/subject|private-plan|responseId|cells|manifestHash|requestKey|numericEvidence/);
 Object.assign(run,{status:'completed',reviewStatus:'confirmed'});
 assert.equal((await call('start')).reviewStatus,'confirmed');
 assert.equal(records.length,1);
 assert.equal(audits.length,1);
});

test('denies non-paired, revoked, shifted or stale sources before admission and never retries a permission failure',async()=>{
 for(const mutate of [
  h=>h.plan.review.decision='revoked',h=>h.plan.review.reviewId='reapproved',
  h=>h.plan.definition.pairedVisitCode='BASELINE',h=>h.current.basis.studyId='elsewhere',
  h=>h.current.qualityGate.status='blocked',h=>h.current.manifest.rows[0].followupVisit.subjectId='subject2',
  h=>h.current.manifest.rows[0].cells[2].value=2,
  h=>h.current.manifest.rows[0].cells[0].source.ref.responseId='r-subject2-BASELINE'
 ]){
  const h=fixture();mutate(h);
  await assert.rejects(h.call('start'),{code:'AGENT_PAIRED_SOURCE_CHANGED'});
  assert.equal(h.records.length,0);
 }
 const h=fixture();
 await h.call('start');
 h.analysis.readSnapshot=async()=>{throw researchError(403,'ANALYSIS_FORBIDDEN','denied');};
 await assert.rejects(h.call('check'),{status:403});
 await assert.rejects(h.call('start'),{status:403});
 assert.equal(h.records.length,1);
});

test('rejects a different job, plan or run and a returned review even with numerically valid outputs',async()=>{
 for(const mutate of [
  h=>h.records[0].plan_id='elsewhere',h=>h.run.environment.researchAnalysisJob.jobId='job-elsewhere',
  h=>h.run.reviewStatus='returned',h=>h.run.id='other',h=>h.run.accountId='other'
 ]){
  const h=fixture();await h.call('start');h.records[0].status='completed';mutate(h);
  await assert.rejects(h.call('check'),{code:'AGENT_PAIRED_SOURCE_CHANGED'});
 }
});

test('independently checks baseline, follow-up and change even if worker evidence matches fabricated statistics',async()=>{
 for(const mutate of [
  run=>run.outputs.columns.value_baseline.mean=4,
  run=>run.outputs.columns.value_followup.median=1,
  run=>run.outputs.columns.value_change.sampleStdDev=Math.sqrt(14/3),
  run=>run.outputs.columns.value_change.mean=1,
  run=>run.outputs.columns.optional_change=column(1,2,1.5,1.5,Math.SQRT1_2,2),
  run=>run.numericEvidence=[],run=>run.environment.llm=true,run=>run.dataSources.analysisBasis.snapshotId='other'
 ]){
  const h=fixture();await h.call('start');h.records[0].status='completed';mutate(h.run);
  await assert.rejects(h.call('check'),{code:'AGENT_PAIRED_RESULT_MISMATCH'});
 }
});

test('an entirely missing follow-up yields no change estimates and no imputed values',async()=>{
 const h=fixture();
 const [, , , , b,change]=h.current.manifest.rows[0].cells;
 b.value=change.value=null;b.missing=change.missing='null';
 h.run.outputs.columns.optional_followup=h.run.outputs.columns.optional_change=column(null,null,null,null,null,0);
 await h.call('start');h.records[0].status='completed';
 assert.deepEqual((await h.call('check')).results[1].change,{observed:0,missing:3,mean:null,sampleStdDev:null});
});
