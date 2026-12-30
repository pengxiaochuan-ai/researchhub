// Offline S10 browser contract. Use an auth-enabled production build as argv[2].
// node scripts/s10-report-recovery-browser.mjs dist .tmp/s10-browser
// Set HUB_PLAYWRIGHT_MODULE to Playwright's entry file when not installed here.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
import {DOCX_MIME,reportsBase,reportsUrl} from '../src/formal-reports-session.js';

const build=resolve(process.argv[2]||'dist'),evidence=resolve(process.argv[3]||'.tmp/s10-browser');
assert(existsSync(join(build,'pages/s10/index.html')),'Build the authenticated Hub first.');
mkdirSync(evidence,{recursive:true});
const pw=await import(process.env.HUB_PLAYWRIGHT_MODULE||'playwright');
const origin='http://127.0.0.1:19501', studyId='rh-study-browser',runGroupId='full-run-browser',artifactId='rh-formal-report-browser',jobId='report-job-browser';
const base='/api'+reportsBase(studyId),createdAt='2026-12-30T03:00:00Z',title='合成研究整批报告';
const sha=b=>createHash('sha256').update(b).digest('hex');
const contentMd='## 合成研究\n\n整批结果\n\n## 可复核来源\n\n合成快照',contentHash=sha(contentMd),sourceSnapshotHash=sha('immutable synthetic snapshot');
const previewHash=sha([studyId,'runGroupId',runGroupId,contentHash,sourceSnapshotHash].join('\n'));
const scope={studyId,studyTitle:'浏览器合成测试',capabilities:{canCreate:true,canRelease:true,canReview:false,canExport:true},docxExportStatus:'available'};
const source={...scope,runGroupId,snapshotId:'synthetic-snapshot',title,contentMd,contentHash};
// Synthetic bytes verify download integrity only. No DOCX rendering or backend claims.
const bytes=Buffer.from('synthetic S10 download fixture');
const file={id:'fixture',filename:'report.docx',mimeType:DOCX_MIME,sizeBytes:bytes.length,sha256:sha(bytes)};
const browser=await (pw.chromium||pw.default.chromium).launch({headless:true,channel:process.env.HUB_BROWSER_CHANNEL||undefined});
async function run(name){
 const context=await browser.newContext({serviceWorkers:'block',acceptDownloads:true,recordVideo:{dir:evidence}});
 const page=await context.newPage(),video=page.video(),errors=[],posts=[],jobs=[],downloads=[];
 const create=name==='create-loss',release=name.startsWith('release-'),exporting=!create&&!release;
 const action=create?'create':release?'release':'export',targetId=create?runGroupId:artifactId;
 const command=base+'/reports'+(create?'':'/'+artifactId+(release?'/releases':'/exports'));
 const user={accountId:'synthetic-author',authVersion:2,tenantId:'tenant-demo',username:'test',displayName:'合成报告作者',studyGroups:[],isTenantAdmin:true};
 let status=release?'approved':'released',receipt,reads=0,files=0;
 const gate=Promise.withResolvers(),started=Promise.withResolvers();
 page.on('pageerror',e=>errors.push(String(e)));
 page.on('download',d=>downloads.push(d));
 page.on('dialog',d=>d.accept());
 page.setDefaultTimeout(14000);
 const button=name=>page.getByRole('button',{name,exact:true});
 const capture=()=>page.screenshot({path:join(evidence,name+'.png'),fullPage:true});
 const handle=async route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname;
  if(url.origin!==origin)return route.abort();
  if(!path.startsWith('/api/')){
   const rel=path==='/pages/s10/'?'pages/s10/index.html':path.slice(1);
   if(!/^[\w./-]+$/.test(rel)||rel.includes('..')||!existsSync(join(build,rel)))return route.fulfill({status:404});
   return route.fulfill({path:join(build,rel)});
  }
  const json=value=>route.fulfill({json:value});
  if(path==='/api/auth/me'||path==='/api/auth/renew')return json(user);
  if(req.method()!=='GET'){
   posts.push(path);
   assert.equal(req.method(),'POST');assert.equal(path,command);assert.equal(posts.length,1);
   const body=req.postDataJSON();assert.ok(body.requestKey);
   if(create){assert.equal(body.runGroupId,runGroupId);assert.equal(body.previewHash,previewHash);assert(!('runId' in body));status='in_review';}
   else{assert.equal(body.versionNo,1);if(release)status='released';else assert.equal(body.format,'docx');}
   receipt={studyId,artifactId,versionNo:1,status:exporting?'queued':status,receipt:{action:'analysis.report.'+action,targetId,requestKey:body.requestKey},...(create?{runGroupId,snapshotId:source.snapshotId}:exporting?{jobId}:{})};
   if(name==='release-refresh'){started.resolve();await gate.promise;return route.abort().catch(()=>{});}
   if(name.endsWith('-loss'))return route.abort('connectionreset');
   return json(receipt);
  }
  if(path===base+'/report-preview'){
   assert.equal(url.searchParams.get('runGroupId'),runGroupId);
   return json({...source,status:'preview',sourceSnapshotHash,previewHash});
  }
  if(path===base+'/reports')return json({...scope,limit:50,items:[]});
  if(path===base+'/reports/'+artifactId)return json({...source,artifactId,versionNo:1,status,createdAt,reviews:[]});
  if(path.startsWith(base+'/report-receipts/')){
   assert(receipt);assert.equal(path,base+'/report-receipts/'+receipt.receipt.requestKey);
   assert.equal(url.searchParams.get('action'),receipt.receipt.action);assert.equal(url.searchParams.get('targetId'),targetId);
   reads++;
   if(name==='create-loss'&&reads===1)return route.fulfill({status:404,json:{code:'REPORT_RECEIPT_NOT_FOUND'}});
   return json(receipt);
  }
  if(path===base+'/report-exports/'+jobId){
   const state=['queued','rendering'][jobs.length]||'ready';
   jobs.push(state);
   return json({studyId,artifactId,jobId,versionNo:1,format:'docx',createdAt,status:state,completedAt:state==='ready'?createdAt:null,errorCode:null,file:state==='ready'?file:null});
  }
  if(path===base+'/report-exports/'+jobId+'/file'){
   files++;
   if(name==='account-change'){started.resolve();await gate.promise;}
   return route.fulfill({body:bytes,contentType:DOCX_MIME,headers:{'X-File-SHA256':file.sha256}}).catch(()=>{});
  }
  return route.fulfill({status:404,json:{code:'NOT_FOUND'}});
 };
 await context.route('**/*',r=>handle(r).catch(e=>{errors.push(e.message);return r.abort().catch(()=>{});}));
 async function waitStarted(){
  const timeout=setTimeout(()=>started.reject(Error('expected request not observed')),12000);
  try{await started.promise;}finally{clearTimeout(timeout);}
 }
 try{
  await page.goto(origin+reportsUrl(studyId,create?{runGroupId}:{artifactId}));
  if(await page.getByText(/演示模式 · 示例与浏览器内草稿/).count())throw Error('Build with VITE_AUTH_TENANT_SLUG set.');
  if(create||release){
   if(release)await page.getByLabel('报告发布理由').fill('核对合成批次与审核记录');
   await button(create?'保存固定报告':'发布固定报告').click();
   await button(create?'确认保存报告':'确认发布报告').click();
   if(name==='release-refresh'){
    await waitStarted();
    await page.reload({waitUntil:'domcontentloaded'});
    gate.resolve();
   }
   await page.waitForFunction(()=>document.querySelector('main.rh-formal-reports[aria-busy="false"]')&&
    !Object.keys(sessionStorage).some(k=>k.includes('reports-pending:'))&&
    document.querySelector('[aria-label="固定报告正文"]')&&location.search.includes('artifactId='));
   assert(reads>=(create?2:1),'missing read-only receipt recovery');
   assert.equal(await button('核对上次操作结果').count(),0);
   if(release)assert(await button('下载Word').isEnabled());
   assert.equal(files,0);
  }else{
   const result=name==='account-change'?null:page.waitForEvent('download').catch(()=>null);
   await button('下载Word').click();
   if(name==='account-change'){
    await waitStarted();
    user.accountId='other';user.authVersion++;
    await page.evaluate(()=>window.dispatchEvent(new CustomEvent('qiyan:user-change',{detail:{authenticated:true,id:'other',authVersion:3}})));
    gate.resolve();await pause(1300);assert.equal(downloads.length,0);
   }else{
    const download=await result;assert(download,'no automatic download');
    assert.equal(download.suggestedFilename(),file.filename);assert.deepEqual(readFileSync(await download.path()),bytes);
    await pause(500);assert.equal(downloads.length,1);assert.equal(files,1);
    if(name==='export-loss')assert(reads>=1);
   }
   assert.deepEqual(jobs.slice(0,3),['queued','rendering','ready']);
  }
  assert.deepEqual(posts,[command]);assert.deepEqual(errors,[]);
  await capture();
  return {name,posts,receiptReads:reads,jobs,files,downloads:downloads.length};
 }catch(e){
  console.error(name,{errors,posts,jobs,reads,files},(await page.locator('body').innerText().catch(()=>'' )).slice(0,480));
  await capture().catch(()=>{});throw e;
 }finally{
  gate.resolve();await context.close();await video.saveAs(join(evidence,name+'.webm'));await video.delete();
 }
}
try{
 const results=[];
 for(const name of ['create-loss','release-loss','release-refresh','export-delay','export-loss','account-change']){
  const result=await run(name);results.push(result);console.log(JSON.stringify(result));
 }
 writeFileSync(join(evidence,'results.json'),JSON.stringify({syntheticOffline:true,results},null,2));
}finally{await browser.close();}
