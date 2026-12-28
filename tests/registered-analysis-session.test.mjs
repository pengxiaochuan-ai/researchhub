import test from 'node:test';
import assert from 'node:assert/strict';
import {archivedDeliveries,selectFullStudySources} from '../src/full-study-ui-session.js';
import {archivedReportJob,canDownloadReportWord,DOCX_MIME} from '../src/formal-reports-session.js';
const studyId='study',artifactId='rh-formal-report-1',runGroupId='verified';
test('archive follows verified report by default, preserving recovery and explicit selections',()=>{
 const route={studyId},runs={studyId,archiveOnly:true,items:[{id:'other',createdAt:'2026-12-03'},{id:runGroupId,createdAt:'2026-12-01'}],deliveries:[{artifactId,runGroupId}]};
 assert.equal(selectFullStudySources({route,runs}).runGroupId,runGroupId);
 assert.equal(selectFullStudySources({route:{...route,runGroupId:'other'},runs}).runGroupId,'other');
 for(const selection of [{planId:'plan'},{snapshotId:'snapshot'},{jobId:'job'},{runGroupId:null}])assert.equal(selectFullStudySources({route,runs,selection}).runGroupId,null);
 for(const invalid of [{studyId:'another'},{archiveOnly:false},{items:{}},{items:[]},{deliveries:[{artifactId:'../other',runGroupId}]}])assert.deepEqual(archivedDeliveries({...runs,...invalid},studyId),[]);
});
test('a ready Word is scoped to this published version and cannot replace an explicit file',()=>{
 const archivedWord={artifactId,versionNo:1,jobId:'job',createdAt:'2026-12-01',completedAt:'2026-12-01',format:'docx',status:'ready',errorCode:null,file:{id:'f',filename:'report.docx',sizeBytes:22000,mimeType:DOCX_MIME,sha256:'a'.repeat(64)}};
 const capabilities={canExport:true,canRelease:false,canCreate:false,canReview:false};
 const report={artifactId,studyId,archiveOnly:true,runGroupId,status:'released',capabilities,archivedWord};
 assert.equal(archivedReportJob(report,studyId),archivedWord);
 assert.equal(archivedReportJob(report,studyId,'other'),null);
 for(const invalid of [{studyId:'other'},{archiveOnly:false},{capabilities:{}},{status:'in_review'},{archivedWord:{...archivedWord,artifactId:'rh-formal-report-other'}},{archivedWord:{...archivedWord,file:{...archivedWord.file,sha256:'invalid'}}}])assert.equal(archivedReportJob({...report,...invalid},studyId),null);
 const view={sourceCurrent:true,capabilities,report,docxExportStatus:'available'};
 assert.equal(canDownloadReportWord(view),false);
 assert.equal(canDownloadReportWord({...view,job:archivedWord}),true);
 assert.equal(canDownloadReportWord({...view,job:archivedWord,sourceCurrent:false}),false);
});
