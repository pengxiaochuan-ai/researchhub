import test from 'node:test';
import assert from 'node:assert/strict';
import {readMethodsCurrent} from '../src/formal-methods-read.js';
import {pairedFixture} from './fixtures/paired-chart.mjs';

const fixture=pairedFixture();
function read({studyId,runId,plan,snapshot,configuration,run,caps},options={}){
 return readMethodsCurrent({studyId,ids:{runId},request:async path=>path.endsWith('/capabilities')?caps:run,
  readSource:async()=>({...snapshot,configuration,plan}),...options});
}
test('S06 plots and Python summaries use the very same locked pairs, field keys, zero and incomplete values',async()=>{
 const f=structuredClone(fixture);
 f.snapshot.manifest.rows[1].cells.reverse();
 const {pairedPlots:plots,resultValid}=await read(f);
 assert.equal(resultValid,true);
 assert.deepEqual(plots.map(x=>x.snapshotId),['snapshot','snapshot','snapshot']);
 assert.deepEqual(plots[0].rows.map(r=>[r.row,r.baseline.value,r.followup.value,r.change]),[[1,0,2,2],[2,4,3,-1],[3,5,7,2]]);
 assert.deepEqual(plots[0].change,{observed:3,missing:0,mean:1,sampleStdDev:Math.sqrt(3)});
 assert.deepEqual(plots[1].rows.map(r=>[r.row,r.baseline.value,r.followup.value,r.change]),[[1,0,0,0],[2,8,null,null],[3,null,9,null]]);
 assert.deepEqual(plots[1].change,{observed:1,missing:2,mean:0,sampleStdDev:null});
 assert.equal(plots[1].rows[2].baseline.missing,'blank');
 assert.equal(plots[1].rows[1].followup.missing,'not_recorded');
 assert.deepEqual(plots[2].change,{observed:0,missing:3,mean:null,sampleStdDev:null});
 assert.equal(plots[2].variable.unit,null);
 assert.doesNotMatch(JSON.stringify(plots),/private-subject|enrollment|assignment|contentHash|responseId/);
});
test('S06 rejects tampered rows, switched subjects, duplicate ownership, stale releases and unsupported numbers',async()=>{
 for(const mutate of [
  f=>f.snapshot.manifest.rows[0].cells[0].unit='m',
  f=>f.snapshot.manifest.rows[0].cells[2].value=-2,
  f=>f.snapshot.manifest.rows[0].followupVisit.subjectId='private-subject-2',
  f=>f.snapshot.manifest.rows[0].cells[0].source.ref.responseId=f.snapshot.manifest.rows[1].cells[0].source.ref.responseId,
  f=>f.plan.review.decision='revoked',
  f=>f.snapshot.qualityGate.status='blocked',
  f=>f.run.analysisState='blocked',
  f=>f.run.outputs.manifestHash='b'.repeat(64),
  f=>f.run.numericEvidence.pop(),
  f=>{f.run.outputs.columns.observation_change.mean=2;f.run.numericEvidence.find(e=>e.name==='columns.observation_change.mean').value=2;}
 ]){
  const f=structuredClone(fixture);mutate(f);
  const view=await read(f);
  assert.equal(view.resultValid,false,String(mutate));
  assert.equal(view.pairedPlots,undefined);assert.equal(view.run.outputs,undefined);assert.equal(view.source,undefined);
 }
});
test('07.4 reload cannot preserve an obsolete plot or start another run, access loss propagates',async()=>{
 const current=await read(fixture);
 const requests=[];
 const response=await read(fixture,{current,quiet:true,request:async path=>{requests.push(path);return path.endsWith('/capabilities')?fixture.caps:fixture.run;},
  readSource:async()=>{throw Object.assign(Error('来源已变化'),{status:409});}});
 assert.equal(response.sourceCurrent,false);assert.equal(response.resultValid,false);assert.equal(response.pairedPlots,undefined);
 assert.deepEqual(requests,['/research-studies/study/analysis/runs/run/capabilities','/research-studies/study/analysis/runs/run']);
 await assert.rejects(read(fixture,{current,quiet:true,readSource:async()=>{throw Object.assign(Error('禁止读取'),{status:403});}}),{status:403});
});
test('only a pending independent check or a confirmed result has active charts',async()=>{
 for(const [status,reviewStatus,show] of [['needs_review','pending_review',true],['needs_input','returned',false],['cancelled','returned',false],['completed','confirmed',true]]){
  const f=structuredClone(fixture);
  for(const target of [f.run,f.caps])Object.assign(target,{status,reviewStatus});
  assert.equal(!!(await read(f)).pairedPlots,show);
 }
});

test('07.4 correction binds a new run to its new released source and does not patch the prior rows',async()=>{
 const original=await read(fixture);
 const next=pairedFixture({corrected:true}),updated=await read(next);
 assert.notEqual(updated.run.id,original.run.id);
 assert.notEqual(updated.run.outputs.manifestHash,original.run.outputs.manifestHash);
 assert.equal(updated.pairedPlots[0].snapshotId,'reissued');
 assert.deepEqual(original.pairedPlots[0].rows.map(r=>r.change),[2,-1,2]);
 assert.deepEqual(updated.pairedPlots[0].rows.map(r=>r.change),[0,-1,2]);
 assert.equal(updated.pairedPlots[0].change.mean,1/3);
 const crossed=await read(fixture,{readSource:async()=>({...next.snapshot,plan:next.plan})});
 assert.equal(crossed.resultValid,false);assert.equal(crossed.pairedPlots,undefined);
});
