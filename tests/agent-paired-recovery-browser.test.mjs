import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';

const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('vite'))('esbuild');
const {chromium}=createRequire(homedir()+'/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json')('playwright');
const out=process.env.RH_PAIR_EVIDENCE||'.tmp/paired-recovery';
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
 <body class="workspace"><main style="max-width:920px;margin:auto;font-family:system-ui" id="root" class="formal-methods"></main></body></html>`;
async function bundle(){
 const {outputFiles}=await build({stdin:{resolveDir:process.cwd(),loader:'jsx',contents:`
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {AgentPaired} from './pages/shared/AgentPaired.jsx';
  import PairedResultCharts from './pages/shared/PairedResultCharts.jsx';
  import './src/design-tokens.css';
  import './pages/shared/formal-methods.css';
  import './pages/shared/SmartSearch.css';
  const send=async(path,body)=>{
   const result=await window.exchange({path,body});
   if(result.error)throw Object.assign(Error('API'),{status:result.error});
   return result;
  };
  const client={get:send,post:send};
  const root=createRoot(document.querySelector('#root'));
  window.chart=plots=>root.render(<PairedResultCharts plots={plots} label={v=>v.key==='value'?'观察值':'可选观察值'}/>);
  root.render(<AgentPaired context={{sessionId:'session',client}} messageId="message"/>);
 `},bundle:true,write:false,outdir:out,define:{'process.env.NODE_ENV':'"production"'}});
 return {script:outputFiles.find(f=>f.path.endsWith('.js')).text,style:outputFiles.find(f=>f.path.endsWith('.css')).text};
}

async function withCard(exchange,verify){
 mkdirSync(out,{recursive:true});
 const {script,style}=await bundle();
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const context=await browser.newContext({viewport:{width:1440,height:850},recordVideo:{dir:out}});
 const page=await context.newPage(),errors=[];
 try{
  await context.route('**/*',route=>route.request().isNavigationRequest()?route.fulfill({contentType:'text/html',body:html}):route.abort());
  page.on('pageerror',e=>errors.push(e.message));
  await page.exposeFunction('exchange',({path,body})=>{
   const url=new URL(path,'http://localhost');
   assert.equal(url.pathname,'/sessions/session/paired-analysis/message');
   const snapshotId=body?.snapshotId??url.searchParams.get('snapshotId');
   return exchange(snapshotId,body);
  });
  const open=async()=>{
   await page.goto('http://127.0.0.1:19501/paired-recovery-fixture');
   await page.addStyleTag({content:style});
   await page.addScriptTag({content:script});
  };
  page.setDefaultTimeout(9300);
  const start=page.getByRole('button',{name:'确认按此快照计算'});
  const chooser=page.getByRole('combobox'),result=page.getByRole('link',{name:'查看正式结果'});
  await verify({page,open,start,chooser,result});
  assert.deepEqual(errors,[]);
 }finally{await context.close();await browser.close();}
}

test('AI01 reopens the previous answer after correction and requires a new explicit confirmation',async()=>{
 const writes=[];
 let scenario='original';
 await withCard((snapshotId,body)=>{
   if(body)writes.push(body);
   if(!snapshotId){
    const choices=scenario==='original'?['old']:scenario==='retired'?['new']:['new','old'];
    return {plans:[{variables:[{fieldKey:'观察值'}],pairedVisitCode:'RECHECK',
     snapshots:choices.map(id=>({snapshotId:id,createdAt:id==='old'?'2026-11-01T00:00:00Z':'2026-11-02T00:00:00Z'}))}]};
   }
   if(scenario==='denied')return {error:403};
   if(scenario==='corrected'&&snapshotId==='old')return {error:409};
   if(body)return {status:'completed',snapshotId,studyId:'study',runId:'run-'+snapshotId,reviewStatus:'pending_review',results:[]};
   return {status:'ready',snapshotId};
 },async({page,open,start,chooser,result})=>{
  await open();await start.click();await result.waitFor();
  assert.deepEqual(writes,[{snapshotId:'old',confirmed:true}]);
  scenario='retired';await open();await page.getByRole('alert').waitFor();
  assert.equal(await chooser.inputValue(),'');
  assert.equal(await result.count(),0);assert.equal(await start.count(),0);
  assert.equal(writes.length,1);
  scenario='corrected';await open();await page.getByRole('alert').waitFor();
  assert.equal(await result.count(),0);assert.equal(await start.count(),0);
  await page.screenshot({path:out+'/stale.png'});
  assert.equal(await chooser.count(),1,'a stale remembered snapshot must not hide other released data');
  assert.equal(await chooser.inputValue(),'');
  await page.setViewportSize({width:390,height:850});
  await chooser.focus();await chooser.press('1');
  await start.waitFor();
  assert.equal(writes.length,1);
  assert.equal(await page.evaluate(()=>document.body.scrollWidth<=window.innerWidth),true);
  await page.screenshot({path:out+'/reselect.png'});
  await start.click();await result.waitFor();
  assert.equal(writes.length,2);assert.equal(writes[1].snapshotId,'new');
  scenario='denied';await open();await page.getByRole('alert').waitFor();
  assert.equal(await result.count(),0);assert.equal(await start.count(),0);assert.equal(await chooser.count(),0);
  assert.equal(writes.length,2);
 });
});

// Optional replay reads only the separately guarded synthetic PG run. Never
// use a live endpoint or manufacture a result if the transcript is absent.
if(process.env.RH_PAIR_REPLAY==='1')test('Chrome renders both exact PG releases and original stale response',async()=>{
 const {rounds,rejected}=JSON.parse(readFileSync(out+'/paired-synthetic.json'));
 const usage=[],marks=[];
 let r=0,sent=false;
 assert.equal(rounds.length,2);
 await withCard((snapshotId,body)=>{
  usage.push([r+1,body?'POST':'GET',snapshotId]);
  const current=rounds[r];
  if(!snapshotId)return current.choices;
  if(snapshotId!==current.ready.snapshotId){
   assert.equal(r,1);assert.equal(snapshotId,rounds[0].ready.snapshotId);
   return {error:rejected[0].status};
  }
  if(body){assert.equal(body.confirmed,true);sent=true;return current.submitted;}
  return sent?current.confirmed:current.ready;
 },async({page,open,start,chooser,result})=>{
  for(;r<2;r++){
   sent=false;
   const name=out+(r?'/new':'/old');
   await open();
   if(r===1){
    await page.getByRole('alert').waitFor();
    await page.screenshot({path:out+'/recall.png'});
    await chooser.selectOption(rounds[r].ready.snapshotId);
   }
   assert.equal(usage.filter(([,m])=>m==='POST').length,r);
   await start.click();await result.waitFor();
   const runId=new URL(await result.getAttribute('href'),'http://localhost').searchParams.get('runId');
   assert.equal(runId,rounds[r].confirmed.runId);
   await page.screenshot({path:name+'-chat.png'});
   await page.evaluate(plots=>window.chart(plots),rounds[r].plots);
   const chart=page.locator('.fm-paired-charts');
   await chart.waitFor();
   assert.equal(await chart.getByRole('img').count(),6);
   const coords=await chart.locator('.pair-axis .pair-delta').evaluateAll(nodes=>nodes.map(el=>el.style.left));
   assert.deepEqual(coords,[r?'50%':'100%','25%','100%']);
   await chart.locator('summary').click();
   const values=await chart.locator('tbody tr').evaluateAll(rows=>rows.map(row=>[...row.cells].map(c=>c.textContent)));
   assert.deepEqual(values,[r?['1','2','2','0']:['1','0','2','+2'],['2','4','3','-1'],['3','2','4','+2']]);
   marks.push({coords,values,runId});
   await page.screenshot({path:name+'-plots.png',fullPage:true});
   await chart.getByRole('combobox').selectOption('optional_value');
   assert.equal(await chart.getByRole('img').count(),2);
   await chart.locator('summary').click();
   assert.equal(await chart.getByText('未配对',{exact:true}).count(),2);
   await page.screenshot({path:name+'-excluded.png',fullPage:true});
  }
  assert.equal(usage.filter(([,m])=>m==='POST').length,2);
 });
 writeFileSync(out+'/browser-replay.json',JSON.stringify({mode:'Chrome replay of paired-synthetic.json',marks,usage},null,2));
});
