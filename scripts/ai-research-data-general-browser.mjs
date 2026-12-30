// Actual target HTTP/Chrome: only new named synthetic sessions/uploads/previews.
// Never confirm an import or send an AI question; preserve all prior sessions.
import assert from 'node:assert/strict';import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';import {createRequire} from 'node:module';
assert.deepEqual(process.argv.slice(2),['--run-synthetic-general']);
const root='/Users/mac/aisciencesys/',base='http://127.0.0.1:19501',runtime=JSON.parse(readFileSync(root+'.tmp/researchhub-knowledge-local/runtime.json','utf8')),{ids}=runtime,out='.tmp/ai-file-data-2026-11-12/p06-general-browser-'+Date.now();mkdirSync(out+'/video',{recursive:true,mode:0o700});
const require=createRequire(root+'app/server/package.json'),XLSX=require('xlsx'),headers={'X-Study-Group-Id':ids.group,'X-Research-Project-Id':ids.project,Origin:base},state={passed:false,actors:{},requests:[],errors:[],blocked:[],providerCalls:0,formalImports:0},save=()=>writeFileSync(out+'/result.json',JSON.stringify(state,null,2),{mode:0o600});save();
const pw=await import(root+'app/node_modules/.pnpm/playwright@1.63.0/node_modules/playwright/index.js'),browser=await(pw.chromium??pw.default.chromium).launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});let context,page;
try{
 for(const actor of ['owner','admin']){
  const a=state.actors[actor]={},grid=[['受试者编码','访视编码','体重(g)','已完成','备注'],['GENERAL-'+actor+'-A','BASELINE',0,false,'NA'],['GENERAL-'+actor+'-B','BASELINE',2500,true,4],['GENERAL-'+actor+'-C','BASELINE',null,true,'待核对']];
  const filename=actor+'-GENERAL-SYNTHETIC.'+(actor==='owner'?'csv':'xlsx'),path=out+'/'+filename;
  if(actor==='owner')writeFileSync(path,grid.map(r=>r.map(v=>String(v??'')).join(',')).join('\n'),{mode:0o600});else{const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(grid),'合成');writeFileSync(path,XLSX.write(wb,{type:'buffer',bookType:'xlsx'}),{mode:0o600});}
  context=await browser.newContext({viewport:{width:1440,height:1000},recordVideo:{dir:out+'/video'}});
  assert.equal((await context.request.post(base+'/api/auth/login',{headers:{Origin:base},data:{tenantSlug:ids.tenant,username:actor+'@example.org',password:runtime.password}})).status(),201);
  await context.route('**/*',async r=>{const q=r.request(),u=new URL(q.url()),safe=u.origin===base&&(q.method()==='GET'||q.method()==='HEAD'||q.method()==='OPTIONS'||u.pathname==='/api/auth/renew'||u.pathname==='/api/sessions/hub-source'||u.pathname==='/api/sessions/hub-source/history/search'||a.sessionId&&new RegExp('^/api/sessions/'+a.sessionId+'/(research-data|data-preflights)$').test(u.pathname));if(!safe){state.blocked.push({actor,method:q.method(),path:u.pathname});save();return r.abort();}
   if(q.method()==='POST'&&u.pathname==='/api/sessions/hub-source'){
    const created=await r.fetch();assert.equal(created.status(),201);
    a.sessionId=(await created.json()).id;save();return r.fulfill({response:created});
   }
   return r.continue();});
  page=await context.newPage();page.on('pageerror',e=>{state.errors.push({actor,message:e.message});save();});page.on('response',r=>{const u=new URL(r.url());if(/research-data|data-preflight/.test(u.pathname)){state.requests.push({actor,method:r.request().method(),path:u.pathname,status:r.status()});save();}});
  await page.goto(base+'/pages/ai01/');await page.locator('.newChat').waitFor();await page.locator('.newChat').click();
  await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='上传文件'&&!b.disabled));
  const planned=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/sessions/'+a.sessionId+'/data-preflights');await page.locator('input[data-agent-materials]').setInputFiles(path);assert.equal((await planned).status(),201);await page.waitForURL('**sessionId='+a.sessionId);
  const response=await context.request.get(base+'/api/sessions/'+a.sessionId+'/data-preflights',{headers});assert.equal(response.status(),200);a.plan=(await response.json()).item;assert.equal(a.plan.result.rulesVersion,'general-tabular.v1');const f=a.plan.result.files[0],weight=f.fields.find(c=>c.name==='体重(g)'),completed=f.fields.find(c=>c.name==='已完成');assert.equal(f.rowsRead,3);assert.equal(f.rejectedRows,0);assert.equal(weight.unit,'g');assert.equal(weight.profile.type,'number');assert.equal(weight.profile.missing,1);assert.equal(weight.profile.zeroCount,1);assert.equal(completed.profile.falseCount,1);assert.equal(f.fields.find(c=>c.name==='备注').profile.type,'mixed');
  await page.getByRole('heading',{name:'研究数据预检',exact:true}).waitFor();await page.locator('.research-data-preview details>summary').click();await page.getByText('单位：g；数值；已记录2项，空值1项',{exact:true}).waitFor();assert.match(await page.locator('.research-data-preview tbody').innerText(),/2500/);assert.match(await page.locator('.research-data-preview tbody').innerText(),/false/);
  for(const width of [1440,390,320]){await page.setViewportSize({width,height:1000});await page.locator('.research-data-preview').scrollIntoViewIfNeeded();await page.screenshot({path:out+'/'+actor+'-'+width+'.png'});}
  const posts=state.requests.filter(r=>r.actor===actor&&r.method==='POST').length;await page.reload();await page.getByRole('heading',{name:'研究数据预检',exact:true}).waitFor();assert.equal(state.requests.filter(r=>r.actor===actor&&r.method==='POST').length,posts);a.refreshed=true;
  assert.deepEqual((await(await context.request.get(base+'/api/sessions/'+a.sessionId+'/research-data-import-targets',{headers})).json()).items,[],'New private sessions must not silently inherit the old limited import grant');
  if(actor==='admin'){const denied=await context.request.get(base+'/api/sessions/'+state.actors.owner.sessionId+'/data-preflights',{headers});assert([403,404].includes(denied.status()));a.crossAccountDenied=denied.status();}
  a.passed=true;save();await context.request.post(base+'/api/auth/logout',{headers:{Origin:base},data:{}});await context.close();context=null;
 }
 assert.deepEqual(state.errors,[]);assert.deepEqual(state.blocked,[]);state.passed=true;
}catch(e){state.failure={code:e.code??e.name,message:e.message.slice(0,1200),stack:e.stack?.split('\n').slice(0,4)};if(page)await page.screenshot({path:out+'/failure.png'});process.exitCode=1;}
finally{await context?.close();await browser.close();save();console.log(JSON.stringify({passed:state.passed,evidence:out,actors:Object.keys(state.actors),errors:state.errors,blocked:state.blocked,providerCalls:0,failure:state.failure}));}
