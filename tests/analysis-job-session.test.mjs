import {actualJobPath,actualJobRoutes} from './analysis-job-controller-contract.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createAnalysisStart} from '../src/analysis-start-session.js';
import {analysisUrl,readAnalysisRoute} from '../src/formal-analysis-session.js';
import {fullStudyInputHash} from '../src/full-study-ui-session.js';

// Reuse the actual WF07 canonical plan/snapshot fixture, without registering its tests.
const original=await readFile(new URL('./analysis-start-session.test.mjs',import.meta.url),'utf8');
const prefix=original.slice(0,original.indexOf("test('one ordinary confirmation"))
 .replaceAll("'../src/", "'"+new URL('../src/',import.meta.url).href);
const {fixture}=await import('data:text/javascript;base64,'+Buffer.from(prefix+'\nexport {fixture};').toString('base64'));
const stopPath=actualJobPath('cancellation',{id:'study',jobId:'job'}),stopReceiptPrefix=actualJobPath('cancellationReceipt',{id:'study',jobId:'job',requestKey:''});
async function setup(branch='ordinary',options={}){
 const f=await fixture(branch,options),calls=[],receipts=new Map();let serial=0,loss=options.jobLoss,job,cancelAck;
 const makeJob=()=>({id:'job',status:'queued',branch,studyId:'study',snapshotId:'snap',planId:'plan',manifestHash:f.snapshot.basis.manifestHash,createdAt:'2026-11-17T00:00:00Z',result:{runId:null,runGroupId:null},progress:{total:1,published:0,unfinished:1,failed:0,cancelled:0,needsInput:0},capabilities:{canRequestCancellation:true},serviceAvailable:true,issue:null});
 const request=async(path,init={})=>{const method=init.method??'GET';calls.push({path,method,body:init.body});if(options.beforeJob)await options.beforeJob(path,init);
  if(path.endsWith('/jobs')&&method==='POST'){const body=init.body;job=makeJob();const value={studyId:'study',job,receipt:{requestKey:body.requestKey,action:'analysis.job.create',targetId:'job',studyId:'study',requestHash:await fullStudyInputHash({action:'analysis.job.create',studyId:'study',body}),authVersion:f.current().authVersion}};receipts.set(body.requestKey,value);if(loss){loss=false;throw Object.assign(Error('lost after acceptance'),{unknown:true});}return options.badAck?{...value,receipt:{...value.receipt,requestHash:'0'.repeat(64)}}:value;}
  if(path.includes('/job-receipts/')){const k=path.split('/job-receipts/')[1];if(options.hideReceipt||!receipts.has(k))throw Object.assign(Error('missing'),{status:404});return structuredClone(receipts.get(k));}
  if(path.endsWith('/jobs/job')&&options.readStatus)throw Object.assign(Error('current read unavailable'),{status:options.readStatus});
  if(path.endsWith('/jobs/job'))return{studyId:'study',job:{...structuredClone(job??makeJob()),...(options.readJobStatus?{status:options.readJobStatus}:{})}};
  if(path.startsWith(stopReceiptPrefix)){if(options.hideCancelReceipt||!cancelAck)throw Object.assign(Error('cancel missing'),{status:404});return options.foreignReceipt?{...cancelAck,jobId:'other'}:cancelAck;}
  if(path===stopPath&&method==='POST'){const body=init.body;cancelAck={studyId:'study',jobId:'job',status:'cancelling',receipt:{requestKey:body.requestKey,action:'analysis.job.cancel',targetId:'job',requestHash:await fullStudyInputHash({action:'analysis.job.cancel',studyId:'study',jobId:'job',body}),authVersion:f.current().authVersion}};if(options.cancelLoss){options.cancelLoss=false;throw Object.assign(Error('cancel response lost'),{unknown:true});}return cancelAck;}
  return f.request(path,init);
 };
 const create=()=>createAnalysisStart({transport:'jobs',branch,studyId:'study',request,storage:f.storage,current:()=>({...f.current(),jobId:options.selectedJobId??null}),key:()=>`job-key-${++serial}`,now:()=>options.time??0});
 return {...f,calls,request,receipts,create,core:create()};
}
test('jobId is a separate strict analysis route, never a run/group/snapshot alias',()=>{
 const url=analysisUrl('study',{jobId:'job'});assert.equal(readAnalysisRoute(url.split('?')[1]).jobId,'job');
 for(const extra of [{runGroupId:'group'},{planId:'plan'},{snapshotId:'snap'}])assert.throws(()=>analysisUrl('study',{jobId:'job',...extra}));
 assert.throws(()=>readAnalysisRoute('formalAnalysis=1&studyId=study&jobId=job&jobId=other'));
});
test('compute-only verifies the native fixed snapshot and approved plan, with zero release POST',async()=>{
 const f=await setup();await f.core.restore();await f.core.prepareReleased('snap');await f.core.confirm();
 assert.equal(f.calls.filter(c=>c.method==='POST').length,1);assert(f.calls.find(c=>c.path.endsWith('/snapshots/snap')));assert(f.calls.find(c=>c.path.includes('/plans/plan?')));
 assert.equal(f.calls.find(c=>c.method==='POST').path,'/research-studies/study/analysis/jobs');assert.equal(f.core.state().job.id,'job');assert.equal(f.core.state().dirty,false);assert.equal(f.core.state().releaseConfirmed,false);
});
for(const branch of ['ordinary','full'])test(`${branch} one confirmation releases then accepts a Job; no native run/process loop`,async()=>{
 const f=await setup(branch);await f.core.restore();await f.core.prepare({plan:f.plan,preview:f.preview,reason:'synthetic reason'});await f.core.confirm();
 assert.deepEqual(f.calls.filter(c=>c.method==='POST').map(c=>c.path.split('/').at(-1)),['snapshots','jobs']);assert.equal(f.core.state().job.status,'queued');assert.equal(f.core.state().dirty,false);
 assert.equal(f.core.state().confirming,false);await f.core.poll();assert.equal(f.calls.filter(c=>c.method==='POST').length,2);assert(![...f.store.values()].join('').includes('synthetic reason'));
});
test('lost admission restores only GET; receipt404 keeps original key and body for explicit continuation',async()=>{
 const options={jobLoss:true,hideReceipt:true},f=await setup('ordinary',options);await f.core.restore();await f.core.prepareReleased('snap');await f.core.confirm();const first=f.calls.find(c=>c.path.endsWith('/jobs')&&c.method==='POST');
 const restored=f.create();const n=f.calls.length;await restored.restore();await restored.recover();assert(f.calls.slice(n).every(c=>c.method==='GET'));assert.equal(restored.state().dirty,true);assert.equal(restored.state().retryable,true);
 options.hideReceipt=false;await restored.continue();assert.equal(f.calls.filter(c=>c.method==='POST').length,1);assert.equal(restored.state().job.id,'job');assert.equal(restored.state().checkpoint.createKey,first.body.requestKey);
});
test('cancellation is bound to the current reader/version and selected Job, not the admission author',async()=>{
 const f=await setup('ordinary',{cancelLoss:true});await f.core.restore();await f.core.prepareReleased('snap');await f.core.confirm();f.setActor('reader',0);
 const reader=f.create();await reader.restore();await reader.openJob('job');await reader.requestCancellation();
 const cancel=f.calls.find(c=>c.path===stopPath&&c.method==='POST');assert(cancel);assert.notEqual(cancel.body.requestKey,f.calls.find(c=>c.path.endsWith('/jobs')&&c.method==='POST').body.requestKey);assert.equal(reader.state().cancelCheckpoint.actor,'reader');assert.equal(reader.state().cancelCheckpoint.authVersion,0);
});

test('full fixed ROOT compute-only uses the real root hash and no release',async()=>{const f=await setup('full');f.plan.capabilities.canReleaseSnapshot=false;await f.core.restore();await f.core.prepareReleased('snap');await f.core.confirm();assert.deepEqual(f.calls.filter(c=>c.method==='POST').map(c=>c.path.split('/').at(-1)),['jobs']);assert.equal(f.core.state().job.branch,'full');});
test('a full child cannot be started as a standalone Job',async()=>{const f=await setup();f.snapshot.manifest.rootSnapshotId='root';await f.core.restore();await assert.rejects(()=>f.core.prepareReleased('snap'),/整课题/);assert.equal(f.calls.filter(c=>c.method==='POST').length,0);});
test('bad admission hash preserves the opaque; restore and 404 cannot silently create',async()=>{const o={badAck:true,hideReceipt:true},f=await setup('ordinary',o);await f.core.restore();await f.core.prepareReleased('snap');await f.core.confirm();assert.equal(f.core.state().accepted,false);assert.equal(f.core.state().dirty,true);const before=[...f.store.values()];const n=f.calls.length;await f.create().restore();assert(f.calls.slice(n).every(c=>c.method==='GET'));assert.deepEqual([...f.store.values()],before);});
test('unknown cancellation refresh GET404 never sends; explicit retry uses the exact reader key and body',async()=>{const o={cancelLoss:true,hideCancelReceipt:true},f=await setup('ordinary',o);await f.core.restore();await f.core.openJob('job');await f.core.requestCancellation();const p=f.core.state().cancelCheckpoint,first=f.calls.find(c=>c.method==='POST');const next=f.create(),n=f.calls.length;await next.restore();await next.openJob('job');await next.recoverCancellation();assert(f.calls.slice(n).every(c=>c.method==='GET'));assert.equal(f.calls.filter(c=>c.method==='POST').length,1);await next.continueCancellation();assert.deepEqual(f.calls.filter(c=>c.method==='POST').map(c=>c.body),[first.body,first.body]);assert.equal(p.actor,'actor');});
test('actor/version and URL changes after confirmation or awaited reads prevent new writes',async()=>{for(const change of [f=>f.setActor('reader',0),f=>f.setActor('actor',1),f=>f.setURL('https://qa.invalid/pages/s05/?formalAnalysis=1&studyId=study&planId=other')]){const f=await setup();await f.core.restore();await f.core.prepareReleased('snap');change(f);await f.core.confirm();assert.equal(f.calls.filter(c=>c.method==='POST').length,0);}});
test('storage failure stops before any Job POST and never persists the release reason',async()=>{const f=await setup('ordinary',{storageFail:true});await f.core.restore();await f.core.prepareReleased('snap');await f.core.confirm();assert.equal(f.calls.filter(c=>c.method==='POST').length,0);assert(![...f.store.values()].join('').includes('reason'));});
test('V1 unknown Native intent is restored on its original strategy even when the page defaults to Jobs',async()=>{const f=await fixture('ordinary',{loss:'/runs'});await f.prepare();await f.core.confirm();const next=createAnalysisStart({transport:'jobs',branch:'ordinary',studyId:'study',request:f.request,storage:f.storage,current:f.current});const n=f.calls.length;await next.restore();await next.recover();assert(f.calls.slice(n).every(c=>c.method==='GET'));assert.equal(next.state().transport,undefined);assert.equal(next.state().checkpoint.runId,'run');assert(!f.calls.some(c=>c.path.includes('/jobs')));});

test('a second prepare cannot replace the original fixed-source confirmation while its GET is pending',async()=>{let resolve,hold=false;const wait=new Promise(r=>resolve=r),f=await setup('ordinary',{beforeJob:async(path)=>{if(hold&&path.endsWith('/snapshots/snap'))await wait;}});await f.core.restore();hold=true;const first=f.core.prepareReleased('snap');await new Promise(r=>setImmediate(r));assert.equal(f.core.state().busy,true);await assert.rejects(()=>f.core.prepareReleased('snap'));resolve();await first;await f.core.confirm();assert.equal(f.calls.filter(c=>c.method==='POST').length,1);});

test('normal merged full chain reads the root snapshot once, while an accepted restore uses only its original receipt/Job',async()=>{const f=await setup('full');await f.core.restore();await f.core.prepare({plan:f.plan,preview:f.preview,reason:'synthetic reason'});await f.core.confirm();assert.equal(f.calls.filter(c=>c.path.endsWith('/snapshots/snap')).length,1);assert.equal(f.calls.filter(c=>c.path.includes('/plans/plan?')).length,1);const o={jobLoss:true},g=await setup('full',o);await g.core.restore();await g.core.prepareReleased('snap');await g.core.confirm();const next=g.create(),n=g.calls.length;await next.restore();assert.equal(next.state().job.id,'job');assert.equal(g.calls.slice(n).filter(c=>c.path.includes('/snapshots/')||c.path.includes('/plans/')).length,0);});
test('fixed-source opaque stores the exact admission body hash and refuses a changed snapshot on continuation',async()=>{const o={jobLoss:true,hideReceipt:true},f=await setup('ordinary',o);await f.core.restore();await f.core.prepareReleased('snap');await f.core.confirm();const k=[...f.store.keys()].find(k=>k.startsWith('rh-analysis-job:v2:')),p=JSON.parse(f.store.get(k));assert.equal(p.createHash,await fullStudyInputHash({action:'analysis.job.create',studyId:'study',body:f.calls.find(c=>c.method==='POST').body}));f.store.set(k,JSON.stringify({...p,snapshotId:'different'}));const next=f.create();await next.restore();await assert.rejects(()=>next.continue());assert.equal(f.calls.filter(c=>c.method==='POST').length,1);});
test('current-reader Job deep link is GET-only and a later403 hides restricted metadata without erasing unknown opaque',async()=>{const o={selectedJobId:'job'},f=await setup('ordinary',o);f.setURL('https://qa.invalid'+analysisUrl('study',{jobId:'job'}));f.setActor('reader',0);const current=f.create();await current.restore();assert.equal(current.state().job.id,'job');assert(f.calls.every(c=>c.method==='GET'));o.readStatus=403;await current.poll();assert.equal(current.state().job,null);assert.match(current.state().error,/unavailable/);const g=await setup('ordinary',{jobLoss:true,hideReceipt:true});await g.core.restore();await g.core.prepareReleased('snap');await g.core.confirm();const bytes=[...g.store.values()];g.setActor('actor',1);await g.create().restore();assert.deepEqual([...g.store.values()],bytes);assert.equal(g.calls.filter(c=>c.method==='POST').length,1);});
test('an actual V2 unknown Job intent also blocks the original V1 create path before release',async()=>{const f=await setup('ordinary',{jobLoss:true,hideReceipt:true});await f.core.restore();await f.core.prepareReleased('snap');await f.core.confirm();const legacy=createAnalysisStart({branch:'ordinary',studyId:'study',request:f.request,storage:f.storage,current:f.current});await assert.rejects(()=>legacy.prepare({plan:f.plan,preview:f.preview,reason:'second intent'}));assert.equal(f.calls.filter(c=>c.method==='POST').length,1);});

test('V2 release reason expires across awaited preflight and is never renewed or persisted',async()=>{const o={time:0},f=await setup('ordinary',o);await f.core.restore();await f.core.prepare({plan:f.plan,preview:f.preview,reason:'private release reason'});o.beforeJob=async path=>{if(path.endsWith('/preview'))o.time=900001;};await f.core.confirm();assert.equal(f.calls.filter(c=>c.method==='POST').length,0);assert(![...f.store.values()].join('').includes('private release reason'));assert.match(f.core.state().error,/超时/);});
test('Job403 keeps its exact original marker and does not log out, clear, or silently rekey',async()=>{const o={hideReceipt:true,beforeJob:async(path,init)=>{if(path.endsWith('/jobs')&&init.method==='POST')throw Object.assign(Error('operator no longer authorized'),{status:403,unknown:false});}},f=await setup('ordinary',o);await f.core.restore();await f.core.prepareReleased('snap');await f.core.confirm();const original=[...f.store.values()];assert.equal(f.core.state().dirty,true);await f.create().restore();assert.deepEqual([...f.store.values()],original);assert.equal(f.calls.filter(c=>c.method==='POST').length,1);});

test('a real V1 unknown appearing after Job restore blocks fixed-source preparation before its source GET',async()=>{const f=await setup();await f.core.restore();const legacy=await fixture('ordinary',{store:f.store,loss:'/runs'});await legacy.prepare();await legacy.core.confirm();const n=f.calls.length;await assert.rejects(()=>f.core.prepareReleased('snap'));assert(f.calls.slice(n).every(c=>c.path==='/auth/me'&&c.method==='GET'));assert.equal(f.calls.filter(c=>c.method==='POST').length,0);});

test('recovering is a real Job state: queued admission can poll its exact metadata and current cancellation capability',async()=>{const o={},f=await setup('ordinary',o);await f.core.restore();await f.core.prepareReleased('snap');await f.core.confirm();const before=f.core.state().job;o.readJobStatus='recovering';await f.core.poll();const after=f.core.state().job;assert.equal(after.status,'recovering');assert.deepEqual(after.progress,before.progress);assert.deepEqual(after.capabilities,before.capabilities);assert.equal(f.core.state().error,'');assert.equal(f.core.state().dirty,false);assert.equal(f.calls.filter(c=>c.method==='POST').length,1);});

test('only the original Job receipt404 permits explicit retry; a later source404 stops with zero POST',async()=>{const o={jobLoss:true,hideReceipt:true},f=await setup('ordinary',o);await f.core.restore();await f.core.prepareReleased('snap');await f.core.confirm();const next=f.create();await next.restore();assert.equal(next.state().retryable,true);const before=f.calls.filter(c=>c.method==='POST').length;o.beforeJob=async path=>{if(path.endsWith('/snapshots/snap'))throw Object.assign(Error('source missing'),{status:404});};await next.continue();assert.equal(f.calls.filter(c=>c.method==='POST').length,before);assert.equal(next.state().accepted,false);assert.equal(next.state().dirty,true);});
test('a found cancellation receipt followed by Job-read404 cannot resend an already accepted cancellation',async()=>{const o={cancelLoss:true},f=await setup('ordinary',o);await f.core.restore();await f.core.openJob('job');await f.core.requestCancellation();assert(f.core.state().cancelCheckpoint);o.beforeJob=async path=>{if(path.startsWith(stopReceiptPrefix))o.readStatus=404;};await f.core.continueCancellation();assert.equal(f.calls.filter(c=>c.method==='POST').length,1);});

test('a missing release receipt after a Job receipt404 is not authority to skip the release/source proof',async()=>{const o={jobLoss:true,hideReceipt:true},f=await setup('ordinary',o);await f.core.restore();await f.core.prepare({plan:f.plan,preview:f.preview,reason:'synthetic reason'});await f.core.confirm();const next=f.create();await next.restore();const count=f.calls.filter(c=>c.method==='POST').length;o.beforeJob=async path=>{if(path.includes('/receipts/'))throw Object.assign(Error('original release not visible'),{status:404});};await next.continue();assert.equal(f.calls.filter(c=>c.method==='POST').length,count);assert.equal(next.state().accepted,false);});
for(const oldTransport of ['V1','V2'])test(oldTransport+' old-version unknown stays opaque while the current-reader Job deep link can GET and stop',async()=>{let f,oldKey,oldBytes;if(oldTransport==='V1'){const legacy=await fixture('ordinary',{loss:'/runs'});await legacy.prepare();await legacy.core.confirm();oldKey=[...legacy.store.keys()].find(k=>k.startsWith('rh-analysis-start:v1:'));oldBytes=legacy.store.get(oldKey);f=await setup('ordinary',{store:legacy.store,selectedJobId:'job'});}else{const o={jobLoss:true,hideReceipt:true};f=await setup('ordinary',o);await f.core.restore();await f.core.prepareReleased('snap');await f.core.confirm();oldKey=[...f.store.keys()].find(k=>k.startsWith('rh-analysis-job:v2:'));oldBytes=f.store.get(oldKey);o.selectedJobId='job';}f.setActor('actor',1);f.setURL('https://qa.invalid'+analysisUrl('study',{jobId:'job'}));const current=f.create(),n=f.calls.length;await current.restore();assert.equal(current.state().transport,'jobs');assert.equal(current.state().job.id,'job');assert.equal(current.state().dirty,false);assert(f.calls.slice(n).some(c=>c.path.endsWith('/jobs/job')&&c.method==='GET'));assert(!f.calls.slice(n).some(c=>c.path.includes('receipts/')));assert.equal(f.store.get(oldKey),oldBytes);await assert.rejects(()=>current.prepareReleased('snap'));await current.requestCancellation();const stop=f.calls.slice(n).find(c=>c.method==='POST');assert(stop.path===stopPath);assert.equal(f.store.get(oldKey),oldBytes);assert.equal(current.state().checkpoint,null);});

test('client cancellation and unknown recovery match the actual canonical Controller paths and status',async()=>{assert.equal(actualJobRoutes.cancellation.method,1);assert.equal(actualJobRoutes.cancellation.status,200);const o={cancelLoss:true},f=await setup('ordinary',o);await f.core.restore();await f.core.openJob('job');await f.core.requestCancellation();assert(f.core.state().cancelCheckpoint);const original=f.core.state().cancelCheckpoint;assert.equal(f.calls.find(c=>c.method==='POST').path,stopPath);await f.core.recoverCancellation();assert(f.calls.some(c=>c.method==='GET'&&c.path===actualJobPath('cancellationReceipt',{id:'study',jobId:'job',requestKey:original.requestKey})));assert.equal(f.calls.filter(c=>c.method==='POST').length,1);});

const cancellationCalls=f=>f.calls.filter(c=>c.method==='POST'&&c.path===stopPath);
const refusedStop=()=>Object.assign(Error('已结束'),{status:409,code:'ANALYSIS_JOB_NOT_CANCELLABLE'});
test('P12: a completed job wins the stop race, original 404 is checked with the exact job and a reload never revives the stop',async()=>{
 const o={selectedJobId:'job',beforeJob:async path=>{if(path===stopPath){o.readJobStatus='completed';throw refusedStop();}}};
 const f=await setup('ordinary',o);await f.core.restore();await f.core.requestCancellation();
 const state=f.core.state();assert.equal(state.job.status,'completed');assert.equal(state.cancelCheckpoint,null);assert.equal(state.error,'');assert.equal(state.dirty,false);
 assert.ok(f.calls.some(c=>c.method==='GET'&&c.path.startsWith(stopReceiptPrefix)));
 const n=f.calls.length;await f.core.requestCancellation();const again=f.create();await again.restore();
 assert.equal(again.state().cancelCheckpoint,null);assert.ok(f.calls.slice(n).every(c=>c.method==='GET'));assert.equal(cancellationCalls(f).length,1);
});
test('P12: cancellation receipt missing and a stale marker are resolved by polling or reopening the same terminal job',async()=>{
 for(const status of ['completed','failed','blocked','cancelled','cancelling']){
  const o={selectedJobId:'job',cancelLoss:true,hideCancelReceipt:true},f=await setup('ordinary',o);
  await f.core.restore();await f.core.requestCancellation();assert.ok(f.core.state().cancelCheckpoint);
  o.readJobStatus=status;
  const session=status==='completed'?f.core:f.create();if(session===f.core)await session.poll();else await session.restore();
  assert.equal(session.state().job.status,status);assert.equal(session.state().cancelCheckpoint,null);assert.equal(session.state().dirty,false);
  await session.requestCancellation();assert.equal(cancellationCalls(f).length,1);
 }
});
test('P12: the task may finish between receipt check and explicit retry, so continuing must first reread the job',async()=>{
 const o={selectedJobId:'job',cancelLoss:true,hideCancelReceipt:true},f=await setup('full',o);
 await f.core.restore();await f.core.requestCancellation();await f.core.recoverCancellation();
 assert.equal(f.core.state().cancelRetryable,true);o.readJobStatus='completed';await f.core.continueCancellation();
 assert.equal(f.core.state().job.status,'completed');assert.equal(f.core.state().cancelCheckpoint,null);assert.equal(cancellationCalls(f).length,1);
});
test('P12: no cancellation retry on inaccessible or unverified job, preserve the original receipt recovery',async()=>{
 for(const status of [403,404,503]){
  const o={selectedJobId:'job',cancelLoss:true,hideCancelReceipt:true},f=await setup('ordinary',o);
  await f.core.restore();await f.core.requestCancellation();const original=f.core.state().cancelCheckpoint;
  o.readStatus=status;await f.core.continueCancellation();
  assert.deepEqual(f.core.state().cancelCheckpoint,original);assert.equal(f.core.state().cancelRetryable,false);
  delete o.readStatus;o.hideCancelReceipt=false;o.readJobStatus='cancelled';await f.core.recoverCancellation();
  assert.equal(f.core.state().job.status,'cancelled');assert.equal(f.core.state().cancelCheckpoint,null);assert.equal(cancellationCalls(f).length,1);
 }
});
test('P12: a different conflict code is not proof that a task ended',async()=>{
 const o={selectedJobId:'job',beforeJob:async path=>{if(path===stopPath)throw Object.assign(Error('conflict'),{status:409,code:'RESEARCH_REQUEST_KEY_CONFLICT'});}};
 const f=await setup('ordinary',o);await f.core.restore();await f.core.requestCancellation();
 assert.equal(f.core.state().job.status,'queued');assert.ok(f.core.state().cancelCheckpoint);assert.equal(f.core.state().cancelRetryable,false);
 assert.equal(f.calls.at(-1).path,stopPath);
});
test('P12: foreign cancellation proof never clears the current marker or retries the write',async()=>{
 const o={selectedJobId:'job',cancelLoss:true,foreignReceipt:true},f=await setup('ordinary',o);
 await f.core.restore();await f.core.requestCancellation();const marker=f.core.state().cancelCheckpoint;
 await f.core.continueCancellation();assert.deepEqual(f.core.state().cancelCheckpoint,marker);assert.equal(f.core.state().cancelRetryable,false);
 o.foreignReceipt=false;o.readJobStatus='cancelled';await f.core.recoverCancellation();
 assert.equal(f.core.state().cancelCheckpoint,null);assert.equal(cancellationCalls(f).length,1);
});
test('P12: a stop race with a failed status read stays recoverable by GET only',async()=>{
 const o={selectedJobId:'job',beforeJob:async path=>{if(path===stopPath){o.readStatus=503;throw refusedStop();}}};
 const f=await setup('ordinary',o);await f.core.restore();await f.core.requestCancellation();assert.ok(f.core.state().cancelCheckpoint);assert.equal(f.core.state().cancelRetryable,false);
 delete o.readStatus;o.readJobStatus='completed';await f.core.poll();assert.equal(f.core.state().job.status,'completed');assert.equal(f.core.state().cancelCheckpoint,null);
 assert.equal(cancellationCalls(f).length,1);
});

test('confirmation checks identity and current plan and binds server-side source verification to the POST',async()=>{
 const f=await setup();await f.core.restore();f.calls.length=0;
 const match={identity:{accountId:'actor',tenantId:'tenant',authVersion:0},plan:f.plan,snapshot:f.snapshot};
 await f.core.prepareReleased('snap',match);
 assert.equal(f.calls.length,0);assert.ok(f.core.state().confirming);
 await f.core.confirm();
 assert.deepEqual(f.calls.slice(0,3).map(c=>c.path),['/auth/me','/research-studies/study/analysis/plans/plan?limit=20','/research-studies/study/analysis/jobs']);
 const expected=await fullStudyInputHash({tenantId:'tenant',actor:'actor',authVersion:0,studyId:'study',planId:'plan',reviewId:'review',snapshotId:'snap',manifestHash:f.snapshot.basis.manifestHash});
 assert.equal(f.calls[2].body.expectedBasisHash,expected);
 assert.equal(f.calls.filter(c=>c.method==='POST').length,1);
});
test('a changed identity, preview, plan or gate fails closed, including after the dialog opens',async()=>{
 for(const mode of ['actor','version','tenant','approval','snapshot','preview','gate','revoked','forbidden']){
  const options={},f=await setup('ordinary',options);await f.core.restore();f.calls.length=0;
  const match=structuredClone({identity:{accountId:'actor',tenantId:'tenant',authVersion:0},plan:f.plan,snapshot:f.snapshot});
  if(mode==='actor')match.identity.accountId='other';
  if(mode==='version')match.identity.authVersion++;
  if(mode==='tenant')match.identity.tenantId='other';
  if(mode==='approval')match.plan.review.sequence++;
  if(mode==='snapshot')match.snapshot.basis.snapshotId='other';
  if(mode==='preview')f.preview.manifestHash='c'.repeat(64);
  if(mode==='gate')match.snapshot.qualityGate.status='blocked';
  if(['revoked','forbidden','tenant'].includes(mode)){
   await f.core.prepareReleased('snap',match);
   if(mode==='revoked')f.plan.review.decision='revoked';
   if(mode==='forbidden')options.beforeJob=async path=>{if(path.includes('/plans/'))throw Object.assign(Error('denied'),{status:403});};
   await f.core.confirm();
  }else await assert.rejects(f.core.prepareReleased('snap',match));
  assert.equal(f.calls.filter(c=>c.method==='POST').length,0,mode);
 }
});
test('legacy fixed job receipt survives upgrade and an explicit retry uses its original body',async()=>{
 const options={jobLoss:true,hideReceipt:true},f=await setup('ordinary',options);
 await f.core.restore();await f.core.prepareReleased('snap');await f.core.confirm();
 const k=[...f.store.keys()].find(k=>k.startsWith('rh-analysis-job:v2:')),c=JSON.parse(f.store.get(k));
 const body={requestKey:c.createKey,snapshotId:'snap'};
 c.createHash=await fullStudyInputHash({action:'analysis.job.create',studyId:'study',body});
 f.store.set(k,JSON.stringify(c));f.receipts.clear();f.calls.length=0;
 const upgraded=f.create();await upgraded.restore();
 assert.equal(upgraded.state().retryable,true);assert(f.calls.every(x=>x.method==='GET'));
 await upgraded.continue();
 assert.deepEqual(f.calls.filter(x=>x.method==='POST').map(x=>x.body),[body]);
 assert(f.calls.some(x=>x.path.endsWith('/snapshots/snap')));
 assert.equal(upgraded.state().accepted,true);
});
test('stale server basis keeps the original operation without automatic resubmission',async()=>{
 const f=await setup('ordinary',{beforeJob:async(path,init)=>{
  if(init.method==='POST')throw Object.assign(Error('stale'),{status:409,code:'ANALYSIS_JOB_BASIS_CHANGED'});
 }});
 await f.core.restore();await f.core.prepareReleased('snap');
 await Promise.all([f.core.confirm(),f.core.confirm()]);
 assert.equal(f.core.state().accepted,false);assert.equal(f.core.state().requiresProof,true);
 assert.equal(f.core.state().checkpoint.createKey,f.calls.find(x=>x.method==='POST').body.requestKey);
 assert.equal(f.calls.filter(x=>x.method==='POST').length,1);
});
