import test from 'node:test';import assert from 'node:assert/strict';
import * as reports from '../src/formal-reports-session.js';import {mountWord,wordReport,artifactId,caps} from './fixtures/formal-word-hook.mjs';
const posts=h=>h.requests.filter(r=>r.method==='POST'),files=h=>h.requests.filter(r=>r.method==='FILE_GET'),tick=()=>new Promise(r=>setTimeout(r,1));
test('WF10 download intent is gated by current released source, export permission and service, including existing pending jobs',()=>{assert.equal(typeof reports.canDownloadReportWord,'function');const view={report:wordReport(),sourceCurrent:true,capabilities:caps,docxExportStatus:'available'};assert(reports.canDownloadReportWord(view));assert(reports.canDownloadReportWord({...view,job:{status:'rendering'}}));for(const change of [{sourceCurrent:false},{capabilities:{...caps,canExport:false}},{docxExportStatus:'unavailable'},{report:{...view.report,status:'approved'}},{jobError:'mismatch'}])assert.equal(reports.canDownloadReportWord({...view,...change}),false);});
for(const fullStudy of [false,true])test('WF10 one '+(fullStudy?'full':'ordinary')+' click prepares once, avoids unrelated recent-list/receipt reads and delivers verified bytes',async()=>{const h=await mountWord({fullStudy});assert.equal(typeof h.session.downloadWord,'function');const lists=h.requests.filter(r=>r.path.endsWith('/reports')).length;assert.equal(await h.session.downloadWord(),true);h.render();assert.equal(posts(h).length,1);assert.equal(posts(h)[0].body.format,'docx');assert.equal(posts(h)[0].body.versionNo,1);assert.equal(h.downloads.length,1);assert.equal(files(h).length,1);assert.equal(h.requests.filter(r=>r.path.includes('/report-receipts/')).length,0,'known native result does not need a duplicate receipt read');assert.equal(h.requests.filter(r=>r.path.endsWith('/reports')).length,lists,'Word preparation does not reread unrelated report list');assert.equal(h.stored.size,0);h.flushTimers();assert(h.revoked.includes('blob:synthetic'));});
test('WF10 known ready Word reuses the exact job without export POST',async()=>{const h=await mountWord({jobStatus:'ready'});assert.equal(typeof h.session.downloadWord,'function');assert.equal(await h.session.downloadWord(),true);assert.equal(posts(h).length,0);assert.equal(h.downloads.length,1);});
test('WF10 committed-but-lost prepare response is recovered by original GET only before current intent downloads',async()=>{const h=await mountWord({post:'after'});assert.equal(typeof h.session.downloadWord,'function');assert.equal(await h.session.downloadWord(),true);assert.equal(posts(h).length,1);const key=posts(h)[0].body.requestKey,recovered=h.requests.filter(r=>r.path.includes('/report-receipts/'));assert.equal(recovered.length,1);assert(recovered[0].path.includes(key));assert.equal(h.downloads.length,1);assert.equal(h.stored.size,0);});
test('WF10 unproven 404 preserves original marker and never silently makes a second job',async()=>{const h=await mountWord({post:'before'});assert.equal(typeof h.session.downloadWord,'function');assert.equal(await h.session.downloadWord(),false);h.render();assert.equal(posts(h).length,1);assert.equal(h.downloads.length,0);assert.equal(h.session.pending.action,'export');const key=h.session.pending.requestKey;await h.session.downloadWord();await h.session.recover();h.render();assert.equal(posts(h).length,1);assert.equal(h.session.pending.requestKey,key);assert(h.session.error.includes('核对'));});
test('WF10 queued known task is only read and failed native preparation is never auto-retried',async()=>{for(const options of [{jobStatus:'rendering'},{post:'failed'}]){const h=await mountWord(options);assert.equal(typeof h.session.downloadWord,'function');assert.equal(await h.session.downloadWord(),false);assert.equal(h.downloads.length,0);assert.equal(posts(h).length,options.post?1:0);assert(!h.requests.some(r=>r.path.endsWith('/resume')));}});
test('WF10 concurrent clicks share one intent and identity loss during binary read never saves late bytes',async()=>{const h=await mountWord();assert.equal(typeof h.session.downloadWord,'function');let release;h.setHeldFile(new Promise(r=>release=r));const first=h.session.downloadWord();for(let i=0;i<100&&!h.fetchStarted();i++){await tick();h.render();}assert(h.fetchStarted());assert.equal(await h.session.downloadWord(),false);assert.equal(posts(h).length,1);h.window.dispatchEvent(new CustomEvent('qiyan:user-change',{detail:{authenticated:false}}));release();assert.equal(await first,false);assert.equal(h.downloads.length,0);assert(h.lastSignal().aborted);});
test('WF10 byte hash failure and report change after bytes both stop delivery',async()=>{for(const change of ['bytes','report']){const h=await mountWord({jobStatus:'ready'});assert.equal(typeof h.session.downloadWord,'function');if(change==='bytes')h.setTamper(true);else h.setAfterFile(()=>h.setReport(r=>({...r,contentHash:'b'.repeat(64)})));assert.equal(await h.session.downloadWord(),false);assert.equal(h.downloads.length,0);assert.equal(posts(h).length,0);}});
test('WF10 refreshing a ready job restores state without an automatic binary download',async()=>{const h=await mountWord({jobStatus:'ready'});assert.equal(typeof h.session.downloadWord,'function');assert.equal(files(h).length,0);await h.session.load();assert.equal(files(h).length,0);assert.equal(posts(h).length,0);});
test('WF10 legacy full-prefix export marker is visible on an artifact route and only GET recovery runs',async()=>{const marker={actor:'actor',authVersion:0,studyId:'study',action:'export',targetId:artifactId,requestKey:'original-export-key'},h=await mountWord({fullStudy:false,storedEntries:[['rh-full-reports-pending:actor:study',JSON.stringify(marker)]]});assert.equal(h.session.pending?.requestKey,marker.requestKey);assert.equal(h.downloads.length,0);await h.session.recover();assert.equal(posts(h).length,0);h.render();assert.equal(h.session.pending.requestKey,marker.requestKey);});
test('WF10 leaving during preparation never starts new recovery or saves bytes from the late native response',async()=>{const h=await mountWord();let release;h.setHeldPost(new Promise(r=>release=r));const work=h.session.downloadWord();for(let i=0;i<100&&!h.postStarted();i++)await tick();assert(h.postStarted());h.cleanup();release();assert.equal(await work,false);assert.equal(files(h).length,0);assert.equal(h.downloads.length,0);assert.equal(h.requests.filter(r=>r.path.includes('/report-receipts/')).length,0);});
test('WF10 a full hook stores the same opaque export marker that artifact refresh can restore',async()=>{const first=await mountWord({fullStudy:true,post:'before'});await first.session.downloadWord();first.render();assert(first.stored.has('rh-reports-pending:actor:study'));assert.equal(first.stored.has('rh-full-reports-pending:actor:study'),false);const refreshed=await mountWord({storedEntries:[...first.stored]});assert.equal(refreshed.session.pending.requestKey,first.session.pending.requestKey);assert.equal(files(refreshed).length,0);assert.equal(posts(refreshed).length,0);});
test('WF10 settling one of two stored unknown operations preserves the other and blocks a new export',async()=>{const common={actor:'actor',authVersion:0,studyId:'study',action:'export',targetId:artifactId,requestKey:'common-key'},legacy={...common,requestKey:'legacy-key'},h=await mountWord({jobStatus:'ready',storedEntries:[['rh-reports-pending:actor:study',JSON.stringify(common)],['rh-full-reports-pending:actor:study',JSON.stringify(legacy)]]});h.seedReceipt({studyId:'study',artifactId,jobId:'job',versionNo:1,status:'queued',receipt:{action:'analysis.report.export',requestKey:'common-key',targetId:artifactId}});await h.session.recover();h.render();assert.equal(h.stored.has('rh-reports-pending:actor:study'),false);assert(h.stored.has('rh-full-reports-pending:actor:study'));assert.equal(await h.session.downloadWord(),false);h.render();assert.equal(h.session.pending.requestKey,'legacy-key');assert.equal(posts(h).length,0);assert.equal(h.downloads.length,0);});
test('WF10 old full creation marker can be checked from an artifact route without recreating or confusing the source contract',async()=>{const marker={actor:'actor',authVersion:0,studyId:'study',action:'create',targetId:'group-run',requestKey:'old-full-create'},h=await mountWord({fullStudy:false,reportGroup:true,storedEntries:[['rh-full-reports-pending:actor:study',JSON.stringify(marker)]]});h.seedReceipt({studyId:'study',artifactId,runGroupId:'group-run',snapshotId:'snapshot',versionNo:1,status:'in_review',receipt:{action:'analysis.report.create',targetId:'group-run',requestKey:marker.requestKey}});assert(await h.session.recover());h.render();assert.equal(h.stored.size,0);assert.equal(h.session.view.report.runGroupId,'group-run');assert.equal(posts(h).length,0);assert.equal(files(h).length,0);});
test('WF10 legacy full recovery still rejects mixed source fields, different group and different Study',async()=>{for(const change of [{runId:'run'},{runGroupId:'other-group'},{studyId:'other-study'}]){const marker={actor:'actor',authVersion:0,studyId:'study',action:'create',targetId:'group-run',requestKey:'old-full-create'},h=await mountWord({reportGroup:true,storedEntries:[['rh-full-reports-pending:actor:study',JSON.stringify(marker)]]});h.seedReceipt({studyId:'study',artifactId,runGroupId:'group-run',snapshotId:'snapshot',versionNo:1,status:'in_review',receipt:{action:'analysis.report.create',targetId:'group-run',requestKey:marker.requestKey},...change});assert.equal(await h.session.recover(),false);h.render();assert.equal(h.session.pending.requestKey,marker.requestKey);assert.equal(posts(h).length,0);assert.equal(files(h).length,0);}});

test('S10 rendering becomes ready without another click, export, or recent-list request',async()=>{
 let reads=0;
 const h=await mountWord({post:'queued',jobRead:(job,make)=>++reads>=3?make('ready'):job});
 assert.equal(await h.session.downloadWord(),true);
 assert.equal(posts(h).length,1);
 assert.equal(h.downloads.length,1);
 assert.equal(files(h).length,1);
 assert.equal(h.requests.filter(r=>r.path.endsWith('/reports')).length,0);
});
test('S10 revoking identity during the wait stops polling and delivery',async()=>{
 const h=await mountWord({post:'queued',onPause:()=>h.window.dispatchEvent(new CustomEvent('qiyan:user-change',{detail:{authenticated:false}}))});
 assert.equal(await h.session.downloadWord(),false);
 assert.equal(h.requests.filter(r=>r.path.endsWith('/report-exports/job')).length,1);
 assert.equal(files(h).length,0);
});
test('S10 the matching release resumes on reload without a second write or implicit file transfer',async()=>{
 const p={actor:'actor',authVersion:0,studyId:'study',action:'release',targetId:artifactId,requestKey:'original-release'};
 for(const reportGroup of [true,false]){
  const h=await mountWord({reportGroup,storedEntries:[['rh-reports-pending:actor:study',JSON.stringify(p)]],
   initialReceipt:{studyId:'study',artifactId,versionNo:1,status:'released',receipt:{action:'analysis.report.release',requestKey:p.requestKey,targetId:artifactId}}});
  assert.equal(h.session.view.report.status,'released');
  assert.equal(h.session.pending,null);
  assert.equal(h.stored.size,0);
  assert.equal(posts(h).length+files(h).length,0);
  assert.equal(h.requests.filter(r=>r.path.includes('/report-receipts/')).length,1);
 }
});
test('S10 a failed delivery, substituted job, or another selected artifact never causes an implicit new job',async()=>{
 const h=await mountWord({post:'queued',jobRead:(_job,make)=>({...make('ready'),artifactId:'rh-formal-report-other'})});
 assert.equal(await h.session.downloadWord(),false);
 assert.equal(files(h).length,0);assert.equal(posts(h).length,1);
 const p={actor:'actor',authVersion:0,studyId:'study',action:'release',targetId:'rh-formal-report-other',requestKey:'other-report'};
 const other=await mountWord({storedEntries:[['rh-reports-pending:actor:study',JSON.stringify(p)]]});
 assert.equal(other.session.view.report.artifactId,artifactId);
 assert.equal(other.requests.filter(r=>r.path.includes('/report-receipts/')).length,0);
 assert.equal(other.session.pending.requestKey,p.requestKey);
});

test('S10 coming back online reconciles an unconfirmed release via GET only',async()=>{
 const marker={actor:'actor',authVersion:0,studyId:'study',action:'release',targetId:artifactId,requestKey:'interrupted-release'};
 const h=await mountWord({storedEntries:[['rh-reports-pending:actor:study',JSON.stringify(marker)]]});
 assert.equal(h.session.pending.requestKey,marker.requestKey);
 h.seedReceipt({studyId:'study',artifactId,versionNo:1,status:'released',receipt:{action:'analysis.report.release',requestKey:marker.requestKey,targetId:artifactId}});
 h.window.dispatchEvent(new Event('online'));
 for(let i=0;i<50&&h.session.pending;i++){await tick();h.render();}
 assert.equal(h.session.pending,null);assert.equal(h.session.view.report.status,'released');
 assert.equal(posts(h).length+files(h).length,0);
});
