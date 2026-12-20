import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {rawMetrics,rawVersions,rawQualityVersion} from '../../src/raw-technical-analysis.js';
import {splitReportMarkdown,verifiedReportPreview} from '../../src/formal-reports-session.js';
import {buildT17Report,reportDigest} from './t17-report-content.mjs';
import {readT17Presentation,deriveT17Presentation} from './t17-report-presentation.mjs';
import {basis,run} from './t17-presentation-fixture.mjs';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';

function fixture(metric=rawMetrics[0]){
 const {variable:v}=metric;
 const rows=[0.25,0.5,0.75].map((value,i)=>({
  subjectId:'private-subject-'+i,visitId:'private-visit-'+i,visitStatus:'completed',completionIntegrity:'current',
  cells:[{key:v.key,value,missing:null,unit:v.unit,source:{
   version:rawQualityVersion,acquisition:{samples:20},registrationId:'private-ingest-'+i,fileId:'private-file-'+i,
   sha256:reportDigest(String(i)),auditId:'private-audit-'+i,at:'2026-12-20T00:00:00.000Z'
  }}]
 }));
 const manifest={sourceKind:'raw_technical',visitCode:'BASELINE',...rawVersions,variables:[{...v}],rows,
  rowCount:3,subjectCount:3,statisticalUnit:'subject'};
 const sample=run(),fixed={...basis,...rawVersions};
 sample.dataSources.analysisBasis=fixed;
 const column={...sample.artifactRefs.outputs.columns.v1,min:0.25,max:0.75,mean:0.5,median:0.5,sampleStdDev:0.25};
 sample.artifactRefs.outputs.columns={[v.key]:column};
 sample.numericEvidence=sample.numericEvidence.filter(e=>e.name==='rowCount'||e.name.startsWith('columns.v1.')).map(e=>
  e.name==='rowCount'?e:{...e,name:e.name.replace('.v1.','.'+v.key+'.'),value:column[e.name.split('.')[2]]});
 return {manifest,sample,fixed};
}
const derive=m=>deriveT17Presentation(m,[]);
const invalid=e=>e.code==='REPORT_SOURCE_INVALID';

test('baseline metrics render from the reviewed manifest without form queries, individual identifiers or raw files',async()=>{
 for(const metric of rawMetrics){
  const {manifest,sample,fixed}=fixture(metric);
  const projection=await readT17Presentation({}, {},manifest,{});
  const result=buildT17Report(sample,fixed,'合成报告',projection);
  const md=splitReportMarkdown(result.contentMd);
  assert.equal(md.legacy,false);
  assert.ok(md.body.includes(metric.label)&&md.body.includes(metric.scope));
  assert.match(md.body,/基线/);assert.match(md.body,/不用于临床/);
  assert.ok(md.appendix.includes('每份原件测量 20 '));
  assert.ok(md.appendix.includes(rawQualityVersion)&&md.appendix.includes(metric.scope));
  assert.ok(md.appendix.includes('columns.'+metric.variable.key+'.mean'));
  assert.match(md.body,/\| 均值 \| 0\.5 \|/);
  assert.doesNotMatch(JSON.stringify(result),/private-|formDefinitionHash|formVersionId|固定表单|表单字段|registrationId|subjectId|auditId|sha256/);
  assert.deepEqual(result.sources[1].snapshot.presentation,projection);
  const {title,contentHash,sourceSnapshotHash,contentMd}=result;
  const {snapshotId,studyId}=fixed,runId=sample.id;
  const previewHash=reportDigest([studyId,'runId',runId,contentHash,sourceSnapshotHash].join('\n'));
  assert.equal(await verifiedReportPreview({studyId,status:'preview',runId,snapshotId,contentMd,title,contentHash,sourceSnapshotHash,previewHash,
   docxExportStatus:'available',capabilities:{canCreate:true,canReview:true,canRelease:true,canExport:true}},{studyId,runId}),true);
 }
});

test('changed measurements, ambiguous origins and forged labels cannot fall back to form presentation',()=>{
 for(const change of [
  m=>m.sapVersion='bad',m=>m.visitCode='RECHECK',m=>m.pairedVisitCode='RECHECK',m=>m.variables[0].unit='分',
  m=>m.rows[0].cells[0].source.acquisition.samples++,m=>m.rows[0].cells[0].source.version='old',m=>m.rows[0].cells[0].source.sha256='bad',
  m=>m.rows[0].visitStatus='in_progress',m=>m.rows[0].completionIntegrity='requires_review',
  m=>m.rows[0].cells[0].source.ref={},m=>m.rows[0].cells[0].value=NaN,
  m=>m.rows[0].cells.push(m.rows[0].cells[0]),m=>m.rows[1].subjectId=m.rows[0].subjectId,
  m=>m.rows[1].cells[0].source.fileId=m.rows[0].cells[0].source.fileId,
  m=>m.rows[1].cells[0].source.registrationId=m.rows[0].cells[0].source.registrationId
 ]){
  const {manifest}=fixture();change(manifest);assert.throws(()=>derive(manifest),invalid);
 }
 for(const change of [p=>p.variables[0].label='临床疗效',p=>p.variables[0].scope='任意范围',
  p=>p.variables[0].formVersionId='form',p=>p.variables[0].version='old',p=>p.subjectCount=1,p=>p.sourceKind='other']){
  const {manifest,sample,fixed}=fixture(),presentation=structuredClone(derive(manifest));
  change(presentation);assert.throws(()=>buildT17Report(sample,fixed,'合成报告',presentation),invalid);
 }
});

test('raw metric report exports two native Word tables and scope with no private source references',async()=>{
 const {load,require}=runtimeDependencies();
 const render=load('research-artifacts/research-artifact-export','renderResearchArtifact');
 const {unzipSync,strFromU8}=createRequire(require.resolve('docx'))('fflate');
 const metric=rawMetrics.find(m=>m.variable.modality==='eeg');
 const {manifest,sample,fixed}=fixture(metric);
 const report=buildT17Report(sample,fixed,'合成报告',derive(manifest));
 const rendered=await render('docx',{id:'rh-formal-report-test',title:report.title,typeKey:'analysis_report',
  status:'released',versionNo:1,generatedAt:new Date(),contentMd:report.contentMd,contentBlocks:report.contentBlocks});
 const xml=strFromU8(unzipSync(rendered.buffer)['word/document.xml']);
 assert.equal(xml.match(/<w:tbl>/g)?.length,2);
 assert.ok(xml.includes(metric.label)&&xml.includes(metric.scope)&&xml.includes(rawQualityVersion));
 assert.doesNotMatch(xml,/private-|表单字段/);
});

test('one eligible baseline retains the exact confirmed value and an unavailable sample deviation',()=>{
 const {manifest,sample,fixed}=fixture();
 const key=manifest.variables[0].key;
 manifest.rows=manifest.rows.slice(1,2);
 manifest.rowCount=manifest.subjectCount=1;
 const outputs=sample.artifactRefs.outputs;
 outputs.rowCount=1;
 const column=outputs.columns[key];
 Object.assign(column,{total:1,observed:1,min:0.5,max:0.5,sampleStdDev:null,status:'single_observation'});
 sample.numericEvidence=sample.numericEvidence.filter(e=>!e.name.endsWith('.sampleStdDev'))
  .map(e=>({...e,value:e.name==='rowCount'?1:column[e.name.split('.')[2]]}));
 const projection=derive(manifest);
 const {contentMd}=buildT17Report(sample,fixed,'单人报告',projection);
 assert.match(contentMd,/受试者数：1/);
 assert.ok(contentMd.includes('| 均值 | 0.5 |'));
 assert.ok(contentMd.includes('| 样本标准差 | 不可估计 |'));
 assert.doesNotMatch(contentMd,/private-/);
});
