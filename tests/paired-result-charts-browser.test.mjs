import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import {mkdirSync,writeFileSync} from 'node:fs';
import {pairedFixture} from './fixtures/paired-chart.mjs';

const {chromium}=createRequire(homedir()+'/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json')('playwright');
const base='http://127.0.0.1:19501',out=process.env.RH_PAIR_EVIDENCE||'.tmp/paired-charts';
const detail=base+'/pages/s06/?formalMethods=1&studyId=study&runId=run';
async function intercepted(context){
 const f=pairedFixture(),errors=[],writes=[],gets=[];
 const user={accountId:'owner',tenantId:'tenant',username:'owner@example.org',displayName:'合成科研人员',authVersion:5,studyGroups:[{id:'group',name:'合成组',researchProjects:[{id:'project',name:'合成研究'}]}]};
 let conflict=0;
 await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname;
  if(url.origin!==base)return route.abort();
  if(!path.startsWith('/api/'))return route.continue();
  if(req.method()!=='GET'&&!path.startsWith('/api/auth/')){writes.push(path);return route.abort();}
  gets.push(path);
  let json={items:[]};
  if(path==='/api/auth/renew')json={ok:true,expiresAt:Date.now()+3600000};
  else if(path.startsWith('/api/auth/'))json=user;
  else if(path.endsWith('/configuration'))json=f.configuration;
  else if(path.endsWith('/plans/plan'))json=f.plan;
  else if(path.endsWith('/snapshots/snapshot')){
   if(conflict)return route.fulfill({status:conflict,json:{code:'SOURCE_CHANGED',message:conflict===403?'无权访问本研究':'固定来源已更正'}});
   json=f.snapshot;
  }else if(path.endsWith('/runs/run/capabilities'))json=f.caps;
  else if(path.endsWith('/runs/run'))json=f.run;
  else if(path.endsWith('/runs'))json={studyId:'study',limit:50,items:[]};
  return route.fulfill({json});
 });
 return {f,errors,writes,gets,deny:status=>{conflict=status;}};
}
test('S06 controlled Chrome · change direction, excluded rows, keyboard and stale results',async()=>{
 mkdirSync(out,{recursive:true});
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const context=await browser.newContext({viewport:{width:1440,height:960},recordVideo:{dir:out,size:{width:1440,height:960}}});
 const {f,errors,writes,gets,deny}=await intercepted(context);
 const p=await context.newPage(),video=p.video();p.setDefaultTimeout(10000);
 const chart=p.locator('.fm-paired-charts');
 p.on('pageerror',e=>errors.push(e.message));
 try{
  await p.goto(detail,{waitUntil:'domcontentloaded'});
  const chooser=chart.getByRole('combobox',{name:'查看指标'});
  await chooser.waitFor();
  assert.equal(await chart.getByRole('img').count(),6);
  await p.screenshot({path:out+'/result-page.png',fullPage:true});
  assert.match(await chart.innerText(),/平均差值\s*\+1分/);
  assert.equal(await chart.getByRole('img',{name:'第 2 行，差值 -1（分）'}).count(),1);
  const marks=async()=>chart.locator('.pair-axis i').evaluateAll(nodes=>nodes.map(n=>[n.className,n.style.left]));
  const all=await marks();
  assert.deepEqual(all.filter(([k])=>k==='pair-delta').map(([,x])=>x),['100%','25%','100%']);
  for(const [width,height] of [[1440,1050],[720,1060],[390,1000],[320,1080]]){
   await p.setViewportSize({width,height});
   await p.waitForTimeout(500);
   await chart.scrollIntoViewIfNeeded();
   await chart.screenshot({path:out+'/paired-'+width+'.png'});
   const size=await chart.evaluate(el=>({width:el.clientWidth,content:el.scrollWidth,outer:document.documentElement.scrollWidth,text:parseFloat(getComputedStyle(el).fontSize)}));
   assert(size.text>=14&&size.content<=size.width+1&&size.outer<=width+1,JSON.stringify({width,size}));
  }
  await p.setViewportSize({width:1440,height:1280});await p.waitForTimeout(480);
  await chooser.selectOption('optional');
  assert.equal(await chart.getByRole('img').count(),2);
  assert.match(await chart.innerText(),/行 2 未配对，复查未填写/);
  assert.match(await chart.innerText(),/行 3 未配对，基线空文本/);
  assert.deepEqual((await marks()).map(([,x])=>x),['50%','50%','50%']);
  await chart.locator('summary').focus();await p.keyboard.press('Enter');
  const table=chart.getByRole('table');await table.waitFor();
  assert.deepEqual(await table.locator('tbody tr').nth(1).locator('td').allTextContents(),['8','未填写','未配对']);
  await chart.getByRole('region').scrollIntoViewIfNeeded();await chart.screenshot({path:out+'/missing.png'});
  await chooser.selectOption('empty');
  assert.equal(await chart.getByRole('img').count(),0);
  assert.match(await chart.innerText(),/没有可计算的配对差值/);
  await chooser.selectOption('observation');
  await p.reload({waitUntil:'domcontentloaded'});await chooser.waitFor();
  deny(409);
  await p.getByRole('button',{name:'重新读取运行与来源'}).click();
  await p.getByText(/已停止展示原统计结果/).waitFor();
  assert.equal(await chart.count(),0);
  assert.equal(await p.getByRole('link',{name:'查看报告预览'}).count(),0);
  assert.equal(await p.getByRole('table',{name:'数值变量描述统计'}).count(),0);
  assert.match(await p.locator('.fm-summary').innerText(),/当前结果不可用/);
  assert.doesNotMatch(await p.locator('.fm-summary').innerText(),/已确认/);
  assert.equal(await p.getByRole('link',{name:'查看本次固定数据与来源'}).count(),0);
  await p.screenshot({path:out+'/stale.png'});
  deny(0);await p.getByRole('button',{name:'重新读取运行与来源'}).click();await chooser.waitFor();
  deny(403);await p.getByRole('button',{name:'重新读取运行与来源'}).click();
  await p.getByText('无权访问本研究').waitFor();
  assert.equal(await chart.count(),0);
  assert.equal(await p.getByRole('table').count(),0);
  assert.equal(await p.getByRole('link',{name:'查看报告预览'}).count(),0);
  assert.doesNotMatch(await p.locator('.rh-formal-methods').innerText(),/合成配对核对|可选观察值|private-subject|\+1分/);
  await p.screenshot({path:out+'/denied.png'});
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  writeFileSync(out+'/controlled.json',JSON.stringify({fixture:'three synthetic pairs, real Python worker and intercepted HTTP',manifest:f.snapshot.manifest,
   outputs:f.run.outputs,marks:all,errors,writes,gets},null,2));
 }catch(e){
  await p.screenshot({path:out+'/issue.png'});console.error({errors,writes,gets:gets.slice(0,18)});throw e;
 }finally{
  await context.close();await video.saveAs(out+'/browser.webm');await video.delete();await browser.close();
 }
});

test('S06 native Chrome 200% · no page scroll in the horizontal direction',async()=>{
 mkdirSync(out,{recursive:true});
 const context=await chromium.launchPersistentContext('',{channel:'chrome',headless:true,viewport:null,args:['--window-size=1440,1080']});
 const settings=context.pages()[0];
 try{
  await settings.goto('chrome://settings/appearance');
  await settings.locator('#zoomLevel').selectOption('2');
  const {writes}=await intercepted(context);
  const p=await context.newPage();await p.bringToFront();
  await p.goto(detail,{waitUntil:'domcontentloaded'});
  const chart=p.locator('.fm-paired-charts');await chart.waitFor();
  await chart.getByText('差值图（分）').scrollIntoViewIfNeeded();
  await p.waitForTimeout(450);
  const metrics=await chart.evaluate(el=>({width:innerWidth,zoom:devicePixelRatio,scale:visualViewport.scale,full:document.documentElement.scrollWidth,
   card:el.clientWidth,content:el.scrollWidth}));
  assert.equal(metrics.zoom,2);assert.equal(metrics.scale,1);
  assert(metrics.full<=metrics.width+1&&metrics.content<=metrics.card+1,JSON.stringify(metrics));
  assert.deepEqual(writes,[]);
  writeFileSync(out+'/zoom.json',JSON.stringify(metrics));
  await p.screenshot({path:out+'/zoom.png'});
 }finally{await context.close();}
});
