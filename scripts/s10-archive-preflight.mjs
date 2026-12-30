// Read-only acceptance helpers. get is an authenticated GET scoped to one Hub.
// Never use file availability or an ordinary run to infer a batch receipt.
import {readResearchDirectoryRange} from '../src/research-directory-session.js';
import {FULL_STUDY_SCHEMA,archivedDeliveries} from '../src/full-study-ui-session.js';
import {validConfirmedFullStudyGroup,verifiedFullReportDetail,validFullReportResult} from '../src/full-study-reports-session.js';
import {validReportJob,reportReceiptPath,validReportMarker} from '../src/formal-reports-session.js';

function check(value,code){if(!value)throw Error(code);}
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(x);
const base=s=>'/research-studies/'+s+'/analysis/';

export async function scanArchiveModes(get){
 const directory=await readResearchDirectoryRange(get,{count:1000});
 const ids=new Set(),archives=[];
 for(const item of directory.items){
  if(!item.links?.overview)continue;
  const url=new URL(item.links.overview,'http://directory.local');
  if(url.searchParams.get('researchStudy')==='1')ids.add(url.searchParams.get('studyId'));
 }
 let ordinary=0,unverified=0;
 for(const studyId of ids){
  check(id(studyId),'INVALID_STUDY');
  let config;
  try{config=await get(base(studyId)+'configuration');}
  catch(e){if(e.status===401)throw e;unverified++;continue;}
  if(config.studyId!==studyId){unverified++;continue;}
  if(config.schemaVersion===FULL_STUDY_SCHEMA&&config.archiveOnly===true)archives.push(studyId);
  else if(config.schemaVersion==='t15-synthetic-plan-v1'&&!config.archiveOnly)ordinary++;
  else unverified++;
 }
 return {visible:directory.items.length,total:directory.total,more:!!directory.nextCursor,
  studies:ids.size,ordinary,unverified,archives};
}

// Source validation runs as an existing analysis reader. Report-only operators
// must not need analysis access. This evidence is never used to grant access.
export async function checkArchivedSource(get,{studyId,runGroupId,artifactId}){
 check([studyId,runGroupId,artifactId].every(id)&&artifactId.startsWith('rh-formal-report-'),'INVALID_SCOPE');
 const root=base(studyId);
 const config=await get(root+'configuration');
 check(config.studyId===studyId&&config.schemaVersion===FULL_STUDY_SCHEMA&&config.archiveOnly===true,'NOT_REGISTERED_ARCHIVE');
 const runs=await get(root+'runs');
 check(archivedDeliveries(runs,studyId).some(v=>v.runGroupId===runGroupId&&v.artifactId===artifactId),'NO_MATCHING_DELIVERY');
 const group=await get(root+'runs/'+runGroupId);
 check(validConfirmedFullStudyGroup(group,studyId,runGroupId)&&group.slices.length>0&&id(group.snapshotId),'BATCH_NOT_CONFIRMED');
 const active=group.slices.filter(x=>x.snapshotId);
 check(active.length>0&&active.every(x=>id(x.methodRunId)&&x.status==='completed'&&x.reviewStatus==='confirmed'),'INCOMPLETE_RESULTS');
 return {studyId,runGroupId,artifactId,snapshotId:group.snapshotId,slices:group.slices.length,confirmed:active.length};
}

// Require an explicit original group, report and file. Do not select another
// delivery automatically. Each action must run as the original operator.
export async function checkArchivedReceipt(get,{studyId,runGroupId,artifactId,jobId,marker,snapshotId}){
 check([studyId,runGroupId,artifactId,jobId,snapshotId].every(id)&&artifactId.startsWith('rh-formal-report-'),'INVALID_SCOPE');
 const root=base(studyId),me=await get('/auth/me');
 check(validReportMarker(marker,{studyId,actor:me.accountId,authVersion:me.authVersion}),'WRONG_ACTOR_OR_VERSION');
 check(marker.targetId===(marker.action==='create'?runGroupId:artifactId),'WRONG_TARGET');
 const detail=await get(root+'reports/'+artifactId);
 check(await verifiedFullReportDetail(detail,{studyId,artifactId,runId:runGroupId})&&detail.snapshotId===snapshotId&&detail.archiveOnly===true,'REPORT_NOT_CURRENT');
 check(detail.reviews.at(-1)?.decision==='approved'&&detail.status==='released','NOT_RELEASED');
 const result=await get(reportReceiptPath(marker));
 check(validFullReportResult(result,marker)&&result.artifactId===artifactId,'RECEIPT_MISMATCH');
 if(marker.action==='create')check(result.snapshotId===snapshotId&&detail.ownerAccountId===me.accountId,'CREATE_MISMATCH');
 if(marker.action==='review')check(detail.reviews.some(v=>v.id===result.reviewId&&v.reviewerId===me.accountId&&v.decision===result.status),'REVIEW_MISMATCH');
 if(marker.action==='export'){
  check(result.jobId===jobId,'EXPORT_MISMATCH');
  check(detail.docxExportStatus==='available'&&detail.capabilities.canExport,'NO_EXPORT_ACCESS');
  // The featured file may be newer than the original task.
  const job=await get(root+'report-exports/'+jobId);
  check(validReportJob(job,{studyId,artifactId,jobId})&&job.status==='ready','NO_VERIFIED_WORD');
 }
 const current=await get('/auth/me');
 check(current.tenantId===me.tenantId&&current.accountId===me.accountId&&current.authVersion===me.authVersion,'SESSION_CHANGED');
 return {action:marker.action,confirmed:true};
}
