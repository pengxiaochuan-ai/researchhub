import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {join} from 'node:path';

const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('vite'))('esbuild');
const dir=process.env.RH_QUESTION_EVIDENCE;
test('workbench drafts are local until first send or upload and retry the same key',{skip:!process.env.RH_PLAYWRIGHT},async t=>{
 const {chromium}=require(process.env.RH_PLAYWRIGHT);
 const bundle=await build({bundle:true,jsx:'automatic',write:false,outfile:'app.js',platform:'browser',define:{'import.meta.env':'{"VITE_AUTH_TENANT_SLUG":"trial"}'},stdin:{
  resolveDir:process.cwd(),loader:'jsx',contents:`
   import React from 'react';
   import {createRoot} from 'react-dom/client';
   import './src/design-tokens.css';
   import './pages/ai01/src/style.css';
   import RealAiWorkspace from './pages/shared/RealAiWorkspace.jsx';
   createRoot(document.querySelector('#root')).render(<RealAiWorkspace/>);
  `}});
 const browser=await chromium.launch({channel:'chrome',headless:true});
 t.after(()=>browser.close());
 const context=await browser.newContext({viewport:{width:1280,height:840},...dir&&{recordVideo:{dir}}});
 const page=await context.newPage();
 const errors=[],created=[],commands=[],uploaded=[],history=[],requests=[];
 const scope={studyGroupId:'group',researchProjectId:'project'};
 const user={accountId:'owner',tenantId:'tenant',username:'owner@example.org',displayName:'合成科研人员',authVersion:5,
  studyGroups:[{id:'group',name:'合成组',researchProjects:[{id:'project',name:'合成研究'}]}]};
 const add=id=>history.unshift({id,kind:'hub',title:'领域资料',updatedAt:new Date().toISOString(),hasPrompt:true,...scope});
 add('old');
 let fail=false;
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const req=route.request(),path=new URL(req.url()).pathname.slice(4);
  if(req.isNavigationRequest())return route.fulfill({contentType:'text/html',body:'<!doctype html><div id="root"></div>'});
  const json=(json,status=200)=>route.fulfill({status,json});
  requests.push(req.method()+' '+path);
  if(path==='/auth/me')return json(user);
  if(path==='/agents')return json([{id:'research',type:'research'}]);
  if(path==='/knowledge/ai-status')return json({enabled:true,quota:{blocked:false},materialUpload:{enabled:true,analysisReady:true}});
  if(path==='/hub-billing/me')return json({accountId:user.accountId,tenantId:user.tenantId,authVersion:user.authVersion,effectiveRemainingTokens:'25000',reservedTokens:'0',dailyLimitTokens:null,dailyRemainingTokens:null});
  if(path==='/sessions/hub-source/history/search')return json({items:history,page:1,hasMore:false});
  if(path==='/sessions/hub-source'){
   created.push(req.postDataJSON().conversationKey);
   if(fail){fail=false;return json({message:'服务暂时不可用'},503);}
   const id='draft'+history.length;add(id);return json({id},201);
  }
  const id=path.split('/')[2];
  if(path.endsWith('/knowledge-state'))return json({hubContext:{kind:'hub',sessionId:id},messages:id==='old'?[{id:'message',role:'assistant',content:'授权资料',meta:{sourceStatus:'current',provenance:{hubSources:[{index:1,title:'仅为线索',sourceRecordId:'record',trialMatch:'indirect'}]}}}]:[],jobs:[],nextCursor:null});
  if(path.endsWith('/commands')){
   if(req.method()==='POST'){
    const cmd=req.postDataJSON();commands.push({id,...cmd});
    return json({id:'cmd'+id,requestKey:cmd.requestKey,status:'completed',createdAt:new Date().toISOString()},201);
   }
   return json({items:[],recent:[],paused:false});
  }
  if(path==='/knowledge/bases')return json([]);
  if(path.endsWith('/materials')&&req.method()==='POST'){
   uploaded.push(id);
   return json({id:'file',version:1,state:'ready',name:'资料.txt',available:true},201);
  }
  return json({items:[],nextCursor:null});
 });
 page.setDefaultTimeout(3000);
 const open=async url=>{
  await page.goto(url);
  await page.addStyleTag({content:bundle.outputFiles.find(x=>x.path.endsWith('.css')).text});
  await page.addScriptTag({content:bundle.outputFiles.find(x=>x.path.endsWith('.js')).text});
 };
 const shot=async name=>dir&&page.screenshot({path:join(dir,'draft-'+name+'.png')});
 const button=name=>page.getByRole('button',{name,exact:true});
 const box=page.locator('#hub-agent-question');
 const start=async()=>{
  await page.locator('button.newChat').click();
  await page.locator('#hub-agent-question:enabled').waitFor();
 };
 const send=async text=>{await box.fill(text);await button('发送').click();};
 try{
  await open('https://test.invalid/pages/ai01/?sessionId=old&studyGroupId=group&researchProjectId=project');
  await page.getByText(/本批资料不足以确认/).waitFor();
  await shot('limited');
  await start();
  assert.equal(new URL(page.url()).search,'?studyGroupId=group&researchProjectId=project');
  await start();
  assert.equal(await page.getByTitle(/深度分析/).count(),0);
  await box.fill('草稿未发送');
  await page.locator('button.newChat').click();
  await button('放弃并新建').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await box.inputValue(),'草稿未发送');
  await page.locator('button.newChat').click();
  await button('放弃并新建').click();
  await page.locator('#hub-agent-question:enabled').waitFor();
  assert.equal(await box.inputValue(),'');
  await open('https://test.invalid/pages/ai01/');
  await start();
  await send('针刺治疗失眠的随机对照试验证据如何？');
  await button('只查领域资料').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(created.length,0);
  await shot('local');
  await button('发送').click();
  await button('只查领域资料').click();
  await page.waitForURL(/sessionId=draft1/);
  await page.locator('#hub-agent-question:enabled').waitFor();
  assert.equal(commands.length,1);
  assert.equal(commands[0].networkIntent.enabled,false);
  assert.equal(commands[0].id,'draft1');
  assert.equal(created.length,1);
  await start();
  fail=true;
  await send('介绍下你自己');
  await button('用原编号重试').waitFor();
  await shot('retry');
  assert.equal(created.length,2);
  assert.equal(commands.length,1);
  await button('用原编号重试').click();
  await page.waitForURL(/sessionId=draft2/);
  await page.locator('#hub-agent-question:enabled').waitFor();
  assert.equal(created[2],created[1]);
  assert.ok(created[2]&&created[2]!==created[0]);
  assert.deepEqual(commands.map(c=>c.id),['draft1','draft2']);
  await start();
  await page.locator('input[type=file]').first().setInputFiles({name:'资料.txt',mimeType:'text/plain',buffer:Buffer.from('合成文献')});
  await button('上传资料').waitFor();
  assert.equal(created.length,3);
  await button('上传资料').click();
  await page.waitForURL(/sessionId=draft3/);
  await page.getByText(/资料.txt/).first().waitFor();
  assert.deepEqual(uploaded,['draft3']);
  assert.equal(created.length,4);
  assert.equal(commands.length,2);
  await shot('uploaded');
  assert.deepEqual(errors,[]);
 }catch(e){
  console.log(errors,requests.slice(-12),(await page.locator('body').innerText()).slice(-400));throw e;
 }finally{
  await context.close();
  if(dir)await page.video().saveAs(join(dir,'draft-flow.webm'));
 }
});
