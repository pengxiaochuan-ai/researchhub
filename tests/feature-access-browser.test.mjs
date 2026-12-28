import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import {mkdirSync} from 'node:fs';

const require=createRequire(import.meta.url);
const button=(box,name)=>box.getByRole('button',{name,exact:true});

// Local, intercepted component test. No permission, endpoint or account changes.
test('feature access: cancel, confirmation, interrupted grant, same-key retry and lost revocation response',
 {skip:process.env.RH_FEATURE_UI_TEST!=='1'},async()=>{
 const out=process.env.RH_FEATURE_ACCESS_EVIDENCE??'.tmp/feature-access-ui';
 mkdirSync(out,{recursive:true});
 const {build}=createRequire(require.resolve('vite'))('esbuild');
 const {outputFiles}=await build({
  bundle:true,write:false,outfile:'preview.js',define:{'import.meta.env':'{}','process.env.NODE_ENV':'"production"'},
  stdin:{loader:'jsx',resolveDir:process.cwd(),contents:[
   'import React from "react";import {createRoot} from "react-dom/client";',
   'import "./src/design-tokens.css";import "./pages/shared/workflow-pages.css";import "./pages/shared/research-execution-preparation.css";',
   'import {setPlatformUser} from "./src/platform-user.js";',
   'window.identity=(id="admin",authVersion=8)=>setPlatformUser({id,authVersion,authenticated:true});window.identity();',
   'import FeatureAccess from "./pages/shared/FeatureAccess.jsx";',
   'createRoot(document.getElementById("root")).render(<FeatureAccess studyGroupId="group" researchProjectId="study" onChanged={()=>window.changes++}/>);'
  ].join('\n')}
 });
 const {chromium}=process.env.RH_PLAYWRIGHT?require(process.env.RH_PLAYWRIGHT):
  createRequire(homedir()+'/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json')('playwright');
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const ctx=await browser.newContext({viewport:{width:1440,height:940},recordVideo:{dir:out}});
 const p=await ctx.newPage(),errors=[],writes=[],receipts=new Map(),reads=[];
 p.setDefaultTimeout(4000);
 p.on('pageerror',e=>errors.push(e.message));
 const dialog=p.getByRole('dialog'),accountId='collector';
 let interrupted=false;
 const row={accountId,displayName:'合成研究人员',email:'synthetic-long-address-to-test-wrapping-only@example.org',missing:['文件上传','数据分析'],active:true,agentReady:true,action:'grant',version:'v1'};
 await p.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.pathname==='/test')return route.fulfill({contentType:'text/html',body:
   '<!doctype html><meta charset="UTF-8"><link rel="stylesheet" href="/preview.css"><main class="execution-preparation"><div class="wf-content ep-content"><fieldset id="root"></fieldset></div></main><script>window.changes=0</script><script src="/preview.js"></script>'});
  const file=outputFiles.find(f=>f.path.endsWith(url.pathname));
  if(file)return route.fulfill({contentType:file.path.endsWith('.js')?'text/javascript':'text/css',body:file.text});
  if(url.pathname!=='/api/governance-users/studies/study/feature-access')return route.abort();
  const key=url.searchParams.get('requestKey');
  if(req.method()==='POST'){
   const body=req.postDataJSON(),{action,requestKey}=body;
   writes.push(body);
   if(writes.length===1)return route.abort();
   Object.assign(row,action==='grant'?{action:'revoke',missing:[],version:'v2'}:{action:'grant',missing:['文件上传','数据分析'],version:'v3'});
   const receipt={action,requestKey,accountId};receipts.set(requestKey,receipt);
   return action==='grant'?route.fulfill({json:receipt}):route.abort();
  }
  reads.push([url.searchParams.get('studyGroupId'),key]);
  if(key&&writes.length===3&&!interrupted){interrupted=true;return route.abort();}
  return route.fulfill({json:{group:{id:'group',name:'合成组'},project:{id:'study',name:'合成课题'},items:[row],receipt:receipts.get(key)??null}});
 });
 try{
  await p.goto('https://feature.invalid/test');
  await p.locator('summary').waitFor();
  assert.equal(reads.length,0);
  await p.locator('summary').click();
  const grant=button(p,'补齐权限');
  await grant.waitFor();
  await p.evaluate(()=>window.identity());
  await button(p,'刷新名单').click();
  await p.waitForFunction(()=>!document.querySelector('button[aria-busy=true]'));
  assert.equal(reads.length,2);
  await grant.click();
  assert.equal(await button(dialog,'确认补齐权限').isDisabled(),true);
  assert.match(await dialog.innerText(),/当前及以后/);
  await p.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  assert.equal(await grant.evaluate(el=>el===document.activeElement),true);
  assert.equal(writes.length,0);
  await grant.click();
  await dialog.getByLabel('变更原因').fill('合成采集授权核对');
  await p.evaluate(()=>window.identity());
  assert.equal(await dialog.getByLabel('变更原因').inputValue(),'合成采集授权核对');
  await button(dialog,'确认补齐权限').click();
  await button(dialog,'重试原操作').waitFor();
  assert.deepEqual(reads.at(-1),['group',writes[0].requestKey]);
  assert.equal(writes.length,1);
  await p.screenshot({path:out+'/retry.png'});
  await p.evaluate(()=>window.identity());
  await button(dialog,'重试原操作').waitFor();
  await p.keyboard.press('Escape');
  await button(p,'查看原操作').click();
  await p.reload();
  await button(p,'查看原操作').click();
  assert.equal(writes.length,1);
  assert.equal(await dialog.getByLabel('变更原因').inputValue(),'');
  await dialog.getByLabel('变更原因').fill('不同的授权原因');
  await button(dialog,'重试原操作').click();
  await dialog.getByText('请填写原变更原因后再重试。').waitFor();
  assert.equal(writes.length,1);
  await dialog.getByLabel('变更原因').fill('合成采集授权核对');
  await button(dialog,'重试原操作').click();
  const revoke=button(p,'撤回授权');
  await revoke.waitFor();
  assert.deepEqual(writes[1],writes[0]);
  assert.equal(await p.evaluate(()=>window.changes),1);
  await p.setViewportSize({width:390,height:810});
  await revoke.click();
  assert.match(await dialog.innerText(),/可能中断/);
  await dialog.getByLabel('变更原因').fill('合成采集完成');
  await p.screenshot({path:out+'/narrow.png'});
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await button(dialog,'确认撤回授权').click();
  await button(dialog,'核对上次操作').waitFor();
  assert.equal(await button(dialog,'重试原操作').count(),0);
  await p.evaluate(()=>window.identity());
  await button(dialog,'核对上次操作').waitFor();
  await p.reload();
  await grant.waitFor();
  assert.equal(writes.length,3);
  assert.deepEqual(reads.at(-1),['group',writes[2].requestKey]);
  assert.equal(await p.evaluate(()=>window.changes),1);
  await p.evaluate(()=>window.identity('admin',9));
  await grant.waitFor({state:'hidden'});
  await p.locator('summary').click();
  await grant.waitFor();
  await p.evaluate(()=>window.identity('different',9));
  await grant.waitFor({state:'hidden'});
  assert.equal(writes.length,3);
  await p.evaluate(()=>window.dispatchEvent(new Event('qiyan:user-change')));
  await grant.waitFor({state:'hidden'});
  assert.deepEqual(errors,[]);
 }finally{await ctx.close();await browser.close();}
});
