import test from 'node:test';
import assert from 'node:assert/strict';
import {analysisOutput,reportOutput,assetOutput,planOutput} from '../src/study-outputs.js';
import {readMethodsRoute} from '../src/formal-methods-session.js';
import {readReportsRoute} from '../src/formal-reports-session.js';
const study='study-A', page=(...items)=>({studyId:study,limit:5,items});
const run={id:'run',analysisState:'current',status:'completed',reviewStatus:'confirmed'};
const report={artifactId:'rh-formal-report-one',versionNo:1,status:'released',analysisState:'current'};
const search=href=>new URL(href,'https://local.invalid').search;
test('S01 confirmed runs point to the exact S06 run, not the plan',()=>{
 const r=analysisOutput(page(run),study);assert.match(r.text,/1 项已确认/);
 const route=readMethodsRoute(search(r.href));assert.equal(route.runId,run.id);assert.equal(route.studyId,study);
 assert.equal(analysisOutput(page(),study),null);
 assert.match(planOutput({studyId:study,items:[{planId:'p',decision:'approved'}],nextCursor:null},study).text,/计划已批准/);
 assert.doesNotMatch(analysisOutput(page({...run,reviewStatus:'returned'}),study).text,/已确认/);
 assert.doesNotMatch(analysisOutput(page({runGroupId:'set'}),study).text,/已确认/);
});
test('S01 only current fixed reports can claim publication or target a release',()=>{
 const r=reportOutput(page(report),study);assert.match(r.text,/1 份已发布/);
 const route=readReportsRoute(search(r.href));assert.equal(route.artifactId,report.artifactId);assert.equal(route.studyId,study);
 assert.doesNotMatch(reportOutput(page({...report,status:'approved'}),study).text,/已发布/);
 assert.match(reportOutput(page(),study).text,/暂无/);
});
test('blocked sources do not link to obsolete results; malformed or cross-study lists never look empty',()=>{
 for(const [fn,item] of [[analysisOutput,run],[reportOutput,report]]){
  const r=fn(page({...item,analysisState:'blocked'}),study);
  assert.match(r.text,/核对/);assert.doesNotMatch(r.text,/已确认|已发布/);
  assert.doesNotMatch(r.href??'',/runId|artifactId/);
  for(const bad of [page(item,item),page({}),{...page(),studyId:'other'},page({...item,analysisState:'invalid'}),{...page(item),limit:50}])assert.throws(()=>fn(bad,study));
 }
});
test('recent summaries use bounded counts, visible blocked warnings, and do not treat partial lists as totals',()=>{
 const r=analysisOutput(page(...Array.from({length:5},(_,i)=>({...run,id:'run'+i,analysisState:i?'current':'blocked'}))),study);
 assert.match(r.text,/最近 5 项/);assert.match(r.text,/核对/);assert.match(r.text,/4 项已确认/);
 assert.doesNotMatch(r.href,/runId=/);
});
test('asset list is for the current execution scope, never the whole account',()=>{
 const scope={studyGroupId:'group',researchProjectId:'project'};
 assert.throws(()=>assetOutput({scope:{...scope,researchProjectId:'other'},items:[]},scope));
});
