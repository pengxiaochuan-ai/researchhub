import {test} from 'node:test';
import assert from 'node:assert/strict';
import {wordReport,stamp,artifactId} from '../tests/fixtures/formal-word-hook.mjs';
import {DOCX_MIME,reportReceiptPath} from '../src/formal-reports-session.js';
import {FULL_STUDY_SCHEMA} from '../src/full-study-ui-session.js';
import {scanArchiveModes,checkArchivedSource,checkArchivedReceipt} from './s10-archive-preflight.mjs';

const studyId='study',runGroupId='group-run',jobId='original',snapshotId='snapshot';
const scope={studyId,runGroupId,artifactId,jobId,snapshotId};
const config={studyId,schemaVersion:FULL_STUDY_SCHEMA,archiveOnly:true};
const root='/research-studies/study/analysis/';
function fixture(){
 const marker={studyId,action:'export',actor:'operator',authVersion:1,requestKey:'request',targetId:artifactId};
 const me={accountId:marker.actor,authVersion:1,tenantId:'tenant'};
 const runs={studyId,archiveOnly:true,items:[{id:runGroupId}],deliveries:[{runGroupId,artifactId}]};
 const group={studyId,id:runGroupId,runGroupId,stateHash:'a'.repeat(64),remaining:0,snapshotId,
  capabilities:{canReview:false,canCancel:false},status:'completed',reviewStatus:'confirmed',
  slices:[{methodRunId:'run',snapshotId:'slice',status:'completed',reviewStatus:'confirmed'},{snapshotId:null}]};
 const job={studyId,jobId,artifactId,versionNo:1,format:'docx',status:'ready',createdAt:stamp,completedAt:stamp,errorCode:null,
  file:{id:'file',filename:'report.docx',mimeType:DOCX_MIME,sizeBytes:10,sha256:'a'.repeat(64)}};
 const report={...structuredClone(wordReport(true)),archiveOnly:true,archivedWord:{...job,jobId:'different'}};
 const result={studyId,jobId,artifactId,versionNo:1,status:'queued',receipt:{action:'analysis.report.export',requestKey:marker.requestKey,targetId:artifactId}};
 const endpoints={'/auth/me':me,[root+'configuration']:{...config},[root+'runs']:runs,[root+'runs/'+runGroupId]:group,
  [root+'reports/'+artifactId]:report,[reportReceiptPath(marker)]:result,[root+'report-exports/'+jobId]:job};
 const get=async path=>{assert(Object.hasOwn(endpoints,path),path);return structuredClone(endpoints[path]);};
 return {me,marker,group,report,job,result,endpoints,source:()=>checkArchivedSource(get,scope),receipt:()=>checkArchivedReceipt(get,{...scope,marker})};
}
test('inventory distinguishes unverified, ordinary and registered studies, deduplicates linked projects',async()=>{
 const items=['study','old','restricted','study'].map((id,i)=>{
  const url='/pages/s01/?researchStudy=1&studyId='+id;
  return {id:'p'+i,kind:'execution',key:'execution:p'+i,title:'合成',summary:'',status:'active',updatedAt:stamp,
   capabilities:{canOpenStudy:true,canEdit:false},links:{primary:url,overview:url}};
 });
 const scan=code=>scanArchiveModes(async path=>{
  if(path.startsWith('/research-directory?'))return {items,total:items.length,nextCursor:null,capabilities:{canCreateProject:false}};
  if(path===root+'configuration')return config;
  if(path==='/research-studies/old/analysis/configuration')return {studyId:'old',schemaVersion:'t15-synthetic-plan-v1'};
  throw Object.assign(Error('restricted'),{status:code});
 });
 assert.deepEqual(await scan(403),{visible:4,total:4,more:false,ordinary:1,unverified:1,archives:['study'],studies:3});
 await assert.rejects(scan(401),/restricted/);
});
test('separate readers verify original delivery even if the featured Word differs',async()=>{
 const f=fixture();
 assert.deepEqual(await f.source(),{studyId,runGroupId,artifactId,snapshotId,slices:2,confirmed:1});
 assert.deepEqual(await f.receipt(),{action:'export',confirmed:true});
});
test('no substitution of ordinary, disconnected or incomplete batches',async()=>{
 const f=fixture(); f.group.slices[0].reviewStatus='pending';
 await assert.rejects(f.source(),/INCOMPLETE_RESULTS/);
 f.group.remaining=1;await assert.rejects(f.source(),/BATCH_NOT_CONFIRMED/);
 f.endpoints[root+'runs'].deliveries=[];await assert.rejects(f.source(),/NO_MATCHING_DELIVERY/);
 f.endpoints[root+'configuration'].archiveOnly=false;await assert.rejects(f.source(),/NOT_REGISTERED_ARCHIVE/);
});
test('reject stale operator, receipt, scope, altered content and mismatched file',async()=>{
 for(const [change,expected] of [
  [f=>f.me.authVersion++,/WRONG_ACTOR_OR_VERSION/],
  [f=>f.me.accountId='other',/WRONG_ACTOR_OR_VERSION/],
  [f=>f.result.receipt.requestKey='old',/RECEIPT_MISMATCH/],
  [f=>f.report.runId='ordinary',/REPORT_NOT_CURRENT/],
  [f=>f.report.contentMd+='x',/REPORT_NOT_CURRENT/],
  [f=>f.report.capabilities.canExport=false,/NO_EXPORT_ACCESS/],
  [f=>f.result.jobId='different',/EXPORT_MISMATCH/],
  [f=>f.job.artifactId='rh-formal-report-other',/NO_VERIFIED_WORD/]
 ]){const f=fixture();change(f);await assert.rejects(f.receipt(),expected);}
});
