import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {createRequire} from 'node:module';
import {features,kinds,actionLabels} from '../src/feature-pairs.js';

// Controlled, offline Chrome test for interruptions, roles and screen states.
// Live service acceptance uses the normal S05 route and real archived files.
const btn=(node,name)=>node.getByRole('button',{name,exact:true});
const require=createRequire(import.meta.url);
async function bundle(){
 const {build}=createRequire(require.resolve('vite'))('esbuild');
 const {outputFiles}=await build({
  bundle:true,write:false,outfile:'preview.js',define:{'import.meta.env':'{}','process.env.NODE_ENV':'"production"'},
  stdin:{loader:'jsx',resolveDir:process.cwd(),contents:[
   'import React from "react";import {createRoot} from "react-dom/client";',
   'import {setPlatformUser} from "./src/platform-user.js";',
   'import "./src/design-tokens.css";import "./pages/shared/workflow-pages.css";',
   'import "./pages/shared/research-execution-preparation.css";import "./pages/shared/formal-capture.css";import "./pages/shared/formal-analysis.css";',
   'import FeaturePairs from "./pages/shared/FeaturePairs.jsx";',
   'const id=location.search.slice(1);setPlatformUser({id,authenticated:true});',
   'createRoot(document.getElementById("root")).render(<FeaturePairs accountId={id} studyId="study" enabled onDirty={()=>{}}/>);'
  ].join('\n')}
 });
 return outputFiles;
}

function projection(visits){
 const variables={},counts={},row={row:1},other={row:2};
 for(const k of kinds){
  variables[k]={operator:features[k].operator,unit:features[k].unit};
  const status={tongue:'missing_visit',audio:'failed',eeg:'incomparable'}[k];
  counts[k]={total:2,paired:1,failed:0,missing_visit:0,missing_file:0,incomparable:0,[status]:1};
  row[k]={status:'paired',baseline:2,followUp:1,difference:-1};
  other[k]={status,baseline:{status:'measured'},followUp:{status,reason:k==='audio'?'constant_signal':undefined}};
 }
 return {schema:'feature-pair-check-v1',visits,variables,counts,complete:1,results:[row,other]};
}
test('S05 features, controlled Chrome: two roles, lost response, same-key retry, reload and revocation',
 {skip:process.env.RH_FEATURE_UI_TEST!=='1'},async()=>{
 const out=process.env.RH_FEATURE_UI_EVIDENCE??'.tmp/feature-pairs-ui';
 mkdirSync(out,{recursive:true});
 const files=await bundle();
 const {chromium}=process.env.RH_PLAYWRIGHT?require(process.env.RH_PLAYWRIGHT):
  createRequire(homedir()+'/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json')('playwright');
 const b=await chromium.launch({channel:'chrome',headless:true});
 const ctx=await b.newContext({viewport:{width:1440,height:940},recordVideo:{dir:out}});
 const p=await ctx.newPage(),errors=[],calls=[],receipts=new Map(),video=p.video();
 p.setDefaultTimeout(3800);
 p.on('pageerror',e=>errors.push(e.message));
 const panel=p.locator('.fp-workspace'),dialog=p.getByRole('dialog'),card=panel.locator('.fp-plan');
 const states={submit:'submitted',approve:'approved',extract:'extracted',release:'released',pair:'paired',revoke:'revoked'};
 let plan=null,accountId='',legacy=false,deny=false,interrupted=false,unavailable=false;
 const serve=async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.pathname==='/test')return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="UTF-8"><link rel="stylesheet" href="/preview.css"><style>*{box-sizing:border-box}body{font:16px/1.6 sans-serif;color:#102344}main{max-width:1150px;margin:auto}</style><main class="platform-main execution-preparation rh-formal-capture rh-formal-analysis"><div class="wf-content ep-content"><div class="ui-card" id="root"></div></div></main><script src="/preview.js"></script>'});
  const file=files.find(f=>f.path.endsWith(url.pathname));
  if(file)return route.fulfill({contentType:file.path.endsWith('.js')?'text/javascript':'text/css',body:file.text});
  if(url.pathname!=='/api/research-studies/study/analysis/feature-pairs')return route.abort();
  if(deny)return route.fulfill({status:403,json:{code:'FEATURE_AUTHORITY_REQUIRED'}});
  const own=accountId==='owner';
  let key=url.searchParams.get('requestKey');
  if(req.method()==='POST'){
   const body=req.postDataJSON(),{action,requestKey}=body;
   calls.push(body);key=requestKey;
   if(action==='extract'&&!interrupted){interrupted=true;return route.abort();}
   const version=(plan?.version??0)+1;
   if(action==='submit')plan={id:'plan',definition:body.definition,reason:body.reason,inventory:kinds.map((modality,i)=>({
    row:1,code:'BASELINE',modality,registrationId:'original-'+i,sha256:'a'.repeat(64),acquisition:modality==='eeg'?{epochCount:1,samplesPerEpoch:512,channels:2,sampleRateHz:256}:{}
   }))};
   if(action==='extract')for(const item of plan.inventory)item.receipt={state:'measured',unit:features[item.modality].unit,value:2};
   Object.assign(plan,{status:states[action],version});
   receipts.set(key,{action,requestKey,version,planId:plan.id});
   if(action==='release'){unavailable=true;return route.abort();}
   if(action==='submit')return route.abort();
  }
  if(unavailable)return route.abort();
  const actions={submitted:own?[]:['approve','reject'],approved:own?['extract']:['revoke'],extracted:own?[]:['release','reject'],
   released:own?['pair']:['revoke'],paired:own?[]:['revoke'],revoked:[]};
  const plans=plan?[{...plan,own,actions:actions[plan.status],
   ...legacy||plan.status==='revoked'?{}:{subjectCodes:['SYN-001','SYN-002']},projection:own&&plan.status==='paired'?projection(plan.definition.visits):null}]:[];
  return route.fulfill({json:{studyId:'study',accountId,protocolVersionId:'proto',canSubmit:own,receipt:receipts.get(key)??null,plans,
   visits:[{code:'BASELINE',name:'基线'},{code:'RECHECK',name:'复查'}],subjects:own?[{id:'s1',code:'SYN-001'},{id:'s2',code:'SYN-002'}]:[]}});
 };
 await ctx.route('**/*',serve);
 const shot=async name=>{
  const paired=name.endsWith('-paired');
  if(paired)await p.locator('.fp-counts').evaluate(e=>e.scrollIntoView({block:'start'}));
  await p.screenshot({path:out+'/controlled-'+name+'.png',fullPage:!paired});
  if(paired){
   await p.locator('.fp-comparison table').nth(1).scrollIntoViewIfNeeded();
   await p.screenshot({path:out+'/controlled-'+name+'-detail.png'});
  }
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow '+name);
 };
 const open=async actor=>{
  accountId=actor;
  await p.goto('https://feature.test/test?'+actor);
  await panel.waitFor();
  if(!await panel.evaluate(e=>e.open))await panel.locator(':scope>summary').click();
  if(plan){
   await card.waitFor();
   if(!await card.evaluate(e=>e.open))await card.locator(':scope>summary').click();
  }
 };
 const command=async(action,reason)=>{
  if(reason)await panel.getByLabel('审核理由').fill(reason);
  const name=actionLabels[action];
  await btn(panel,name).click();
  await btn(dialog,name).click();
 };
 try{
  await open('owner');
  await btn(panel,'新建特征计划').click();
  await btn(panel,'提交特征计划').click();
  await p.getByText(/请选择 1 至 24/).waitFor();
  for(const s of await panel.getByRole('checkbox').all())await s.check();
  await btn(panel,'填入合成校准参数').click();
  await panel.getByLabel('申请理由').fill('仅核对本次两次合成访视');
  await btn(panel,'提交特征计划').click();
  await dialog.waitFor();await p.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
  assert(await btn(panel,'提交特征计划').evaluate(e=>e===document.activeElement));
  assert.equal(calls.length,0);
  await shot('proposal');
  await command('submit');await panel.getByText(/特征计划已提交/).waitFor();
  assert.equal(await btn(panel,'批准计划').count(),0);
  legacy=true;
  await open('reviewer');
  const firstRecord=panel.locator('.fp-inventory tbody tr').first();
  await firstRecord.getByText('名册第 1 人 · 基线').waitFor();
  assert.equal(await card.getByText(/SYN-001/).count(),0);
  legacy=false;
  await btn(panel,'刷新特征计划').click();
  await firstRecord.getByText('SYN-001 · 基线').waitFor();
  await card.getByText(/受试者.*SYN-001、SYN-002/).waitFor();
  assert.equal(await card.getByText(/名册第 1 人/).count(),0);
  await btn(panel,'批准计划').click();
  await panel.getByText(/请先填写本次审核/).waitFor();
  await panel.getByText(/请对照采集记录核实设备、任务与预处理信息/).waitFor();
  await panel.getByText(/1 段 · 每段 512 个采样点/).waitFor();
  await shot('review');
  await command('approve','核对原件和参数');await panel.getByText(/已批准，请由/).waitFor();
  await open('owner');
  await command('extract');
  await panel.getByText(/尚未查到/).waitFor();
  await p.reload();await panel.getByText(/尚未查到/).waitFor();
  assert.equal(calls.length,3);
  assert.equal(await btn(panel,'新建特征计划').count(),0);
  await shot('retry');
  await btn(panel,'按原操作重试').click();await btn(dialog,'确认按原操作重试').click();
  await panel.getByText(/提取结束/).waitFor();
  assert.deepEqual(calls[2],calls[3]);
  await open('reviewer');await command('release','核对提取结果');
  await panel.getByText(/连接中断/).waitFor();
  const stored=await p.evaluate(()=>Object.values(sessionStorage));
  assert.equal(stored.length,1);
  assert.doesNotMatch(stored[0],/核对提取结果|selection|receipt|SYN-001/);
  unavailable=false;await p.reload();await panel.getByText(/已放行，请由/).waitFor();
  await open('owner');await command('pair');
  await panel.getByText(/三项均完整 1 人/).waitFor();
  await panel.locator('.fp-comparison summary').nth(1).click();
  await panel.getByText(/信号恒定/).waitFor();
  for(const [width,height] of [[1440,900],[1366,768],[1920,1200],[720,450],[390,844]]){
   await p.setViewportSize({width,height});
   await shot(width+'-paired');
  }
  const region=p.getByRole('region',{name:'语音逐人明细'});
  await region.focus();
  const clipped=await region.evaluate(e=>e.scrollWidth>e.clientWidth);
  if(clipped){
   await p.keyboard.press('ArrowRight');
   await p.waitForFunction(()=>document.activeElement.scrollLeft>0);
  }
  await open('owner');await panel.getByText(/三项均完整 1 人/).waitFor();
  assert.equal(calls.length,6);
  // Isolated temporary profile, real Chrome zoom rather than CSS scaling.
  const zoom=await chromium.launchPersistentContext('',{channel:'chrome',headless:true,viewport:null,args:['--window-size=1440,900']});
  try{
   const settings=zoom.pages()[0];await settings.goto('chrome://settings/appearance');
   await settings.locator('#zoomLevel').selectOption('2');
   const enlarged=await zoom.newPage();
   await enlarged.route('**/*',serve);await enlarged.goto('https://feature.test/test?owner');
   await enlarged.locator('.fp-workspace>summary').click();
   await enlarged.locator('.fp-plan>summary').click();
   await enlarged.locator('.fp-comparison summary').first().click();
   const metrics=await enlarged.evaluate(()=>({width:innerWidth,dpr:devicePixelRatio,zoom:visualViewport.scale,scroll:document.documentElement.scrollWidth}));
   assert.equal(metrics.dpr,2);assert.equal(metrics.zoom,1);assert(metrics.width<=725&&metrics.scroll<=metrics.width+1);
   await enlarged.locator('.fp-counts').evaluate(e=>e.scrollIntoView({block:'start'}));
   const cdp=await zoom.newCDPSession(enlarged);
   const capture=async suffix=>{
    const {data}=await cdp.send('Page.captureScreenshot',{format:'png',fromSurface:false,captureBeyondViewport:false});
    const png=Buffer.from(data,'base64');assert.ok(png.length>5000);
    writeFileSync(out+'/controlled-native200'+suffix+'.png',png);
   };
   await capture('');
   await enlarged.locator('.fp-comparison table').first().scrollIntoViewIfNeeded();
   await capture('-detail');await cdp.detach();
   console.log('Chrome 200%',metrics);
  }finally{await zoom.close();}
  await open('reviewer');await command('revoke','原件已失效');
  await panel.getByText(/已撤销，旧依据/).waitFor();
  await open('owner');await panel.getByText(/这份计划已停止使用/).waitFor();
  assert.equal(await panel.locator('.fp-comparison').count(),0);
  deny=true;await btn(panel,'刷新特征计划').click();
  await panel.getByText(/请核对研究权限/).waitFor();
  assert.equal(await card.count(),0);
  assert.deepEqual(calls.map(c=>c.action),['submit','approve','extract','extract','release','pair','revoke']);
  assert.deepEqual(errors,[]);
 }catch(e){
  await p.screenshot({path:out+'/controlled-error.png',fullPage:true});
  console.error(errors,(await p.locator('body').innerText()).slice(0,360));
  throw e;
 }finally{
  await ctx.close();if(video){await video.saveAs(out+'/controlled.webm');await video.delete();}
  await b.close();
 }
});
