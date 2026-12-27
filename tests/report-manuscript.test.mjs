import test from 'node:test';
import assert from 'node:assert/strict';
import {reportManuscript,manuscriptLines,manuscriptDifferences} from '../src/report-manuscript.js';
import {basis,run,presentation} from '../server/research-analysis/t17-presentation-fixture.mjs';
import {buildT17Report,reportDigest,rawReportVariable} from '../server/research-analysis/t17-report-content.mjs';
import {reportBundle} from '../server/research-reports/full-study-fixture.mjs';
import {buildFullStudyReport} from '../server/research-reports/full-study-content.mjs';
import {rawVersions,rawMetrics} from '../src/raw-technical-analysis.js';
import {pairedLabel,pairedVersions} from '../src/paired-analysis.js';
import {wordReport} from './fixtures/formal-word-hook.mjs';
const {studyId,artifactId}=wordReport();
const scope={studyId,artifactId};
const fixed=(content,extra)=>({...wordReport(),contentMd:content.contentMd,contentHash:content.contentHash,...extra});
const sample=()=>fixed(buildT17Report(run(),basis,'报告',presentation));
test('approved report uses exact numeric and boolean values with accessible original source lines',async()=>{
 for(const status of ['approved','released']){
  const report={...sample(),status};
  const draft=await reportManuscript(report,scope);
  const text=manuscriptLines(draft).join('\n');
  assert.equal(draft.results.length,3);
  assert.match(text,/受试者数为 3 例/);
  assert.match(text,/均值为2/);
  assert.match(text,/“是”2，“否”1/);
  assert.match(text,/不可估计/);
  assert.match(text,/缺失 2 例/);
  assert.doesNotMatch(text,/伦理|资助|作者|显著|疗效|合成审核者/);
  for(const p of draft.methods.concat(draft.results)){
   assert.equal(p.quote,report.contentMd.split('\n').slice(p.startLine-1,p.endLine).join('\n'));
  }
 }
});
test('unapproved, different scope, different source, unverified digest and unsupported layout are not writable drafts',async()=>{
 const report=sample();
 for(const patch of [{status:'in_review'},{status:'archived'},{status:'changes_requested'},{reviews:[]},{reviews:[{...report.reviews[0],decision:'changes_requested'}]},{studyId:'other'},{artifactId:artifactId+'2'},{runId:'different'},{snapshotId:'changed'},{contentHash:'0'.repeat(64)},{contentMd:report.contentMd+' altered'},{contentMd:'unverifiable',contentHash:reportDigest('unverifiable')}]){
  assert.equal(await reportManuscript({...report,...patch},scope),null);
 }
});
test('legacy result paths never become statistics; simplified metric names escape once',async()=>{
 const draft=await reportManuscript(fixed(buildT17Report(run(),basis,'报告')),scope);
 assert.doesNotMatch(manuscriptLines(draft).join('\n'),/columns\.|rowCount/);
 const p=structuredClone(presentation);
 p.variables[0].label='值<阈值|原样>&';
 assert.match((await reportManuscript(fixed(buildT17Report(run(),basis,'报告',p)),scope)).results[0].text,/值<阈值\|原样>&/);
});
test('paired and technical forms retain labels, change direction and measurement restrictions',async()=>{
 for(const technical of [true,false]){
  const calc=run(),spec=structuredClone(presentation);
  const fixedBasis={...basis,...(technical?rawVersions:pairedVersions)};
  calc.dataSources.analysisBasis=fixedBasis;
  const numeric=calc.artifactRefs.outputs.columns.v1;
  if(technical){
   spec.variables=[rawReportVariable(rawMetrics[0].variable.key)];
   Object.assign(spec,{sourceKind:'raw_technical',samples:20,subjectCount:3});
  }else{
   spec.variables=['baseline','followup','change'].map(role=>{
    const v={...presentation.variables[0],key:'v_'+role};
    return {...v,label:pairedLabel('RECHECK',v,'观察值')};
   });
  }
  calc.artifactRefs.outputs.columns=Object.fromEntries(spec.variables.map(v=>[v.key,v.key==='v_change'?{...numeric,min:0,max:0,mean:0,median:0,sampleStdDev:0}:numeric]));
  calc.numericEvidence=[calc.numericEvidence[0],...spec.variables.flatMap(v=>calc.numericEvidence.filter(e=>e.name.startsWith('columns.v1.')).map(e=>({...e,name:e.name.replace('.v1.','.'+v.key+'.'),value:calc.artifactRefs.outputs.columns[v.key][e.name.split('.')[2]]})))];
  const draft=await reportManuscript(fixed(buildT17Report(calc,fixedBasis,'报告',spec)),scope);
  assert.match(manuscriptLines(draft).join('\n'),technical?/仅描述采集条件可比的技术指标/:/复查减基线/);
 }
});
test('full-study tables preserve decimal precision, structural absences, not estimable and not observed',async()=>{
 const bundle=reportBundle(),report={...wordReport(true),runGroupId:bundle.runGroupId,snapshotId:bundle.snapshotId};
 const {contentMd,contentHash}=buildFullStudyReport(bundle,bundle.basis,'报告');
 const draft=await reportManuscript({...report,contentMd,contentHash},scope);
 const text=manuscriptLines(draft).join('\n');
 assert(text.includes(String(1/3)));
 for(const phrase of ['合成','不适用','无有效值','不可估计','后续值 − 基线值','模态仅呈现'])assert(text.includes(phrase));
 assert.equal(draft.results.length,7);
});
test('numeric, citation, unsupported insertion and deletion differences leave original draft unchanged',async()=>{
 const draft=await reportManuscript(sample(),scope);
 const original=manuscriptLines(draft).join('\n');
 const revised=original.replace('均值为2','均值为5').replace('原文第','其他第')+'\n显著有效';
 const diff=manuscriptDifferences(draft,revised);
 assert.equal(diff.length,3);
 assert.equal(diff.at(-1).original,undefined);
 assert.equal(manuscriptDifferences(draft,original.split('\n').slice(0,-1).join('\n'))[0].edited,undefined);
 assert.deepEqual(manuscriptDifferences(draft,original),[]);
});
test('even a rehashed, unrecognized result table never becomes a new efficacy claim',async()=>{
 const report=sample();
 for(const contentMd of [report.contentMd.replace('| 均值 | 2 |','| 均值 | 显著改善 |'),report.contentMd.replace('受试者数：3','受试者数：未知')]){
  assert.equal(await reportManuscript({...report,contentMd,contentHash:reportDigest(contentMd)},scope),null);
 }
 const bundle=reportBundle();
 const {contentMd}=buildFullStudyReport(bundle,bundle.basis,'合成报告');
 const changed=contentMd.replace('| 抑郁目标证候组 / V1 | 2/2 |','| 抑郁目标证候组 / V1 | 2/2 | 显著改善 ');
 assert.notEqual(changed,contentMd);
 assert.equal(await reportManuscript({...wordReport(true),runGroupId:bundle.runGroupId,snapshotId:bundle.snapshotId,contentMd:changed,contentHash:reportDigest(changed)},scope),null);
});
