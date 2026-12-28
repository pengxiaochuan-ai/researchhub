import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';

const require=createRequire(import.meta.url);
const protocol=(id,status,n)=>({
 id,status,versionNumber:n,revision:'revision-'+id,title:'模拟方案 '+id,purpose:'模拟研究',
 primaryOutcomes:[],secondaryOutcomes:[],methodsSummary:'',populationSummary:'',statisticsSummary:'',visitPlans:[]
});

// Controlled responses in an isolated Chrome context. No research is written.
test('S11 opens the executing version, starts a separate draft, recovers interrupted create and keeps dirty edits pinned',
 {skip:process.env.RH_FEATURE_UI_TEST!=='1'},async()=>{
 const {build}=createRequire(require.resolve('vite'))('esbuild');
 const {outputFiles}=await build({
  bundle:true,write:false,outfile:'preview.js',define:{'import.meta.env':'{}','process.env.NODE_ENV':'"production"'},
  stdin:{loader:'jsx',resolveDir:process.cwd(),contents:[
   'import React from "react";import {createRoot} from "react-dom/client";',
   'import {setPlatformUser} from "./src/platform-user.js";',
   'import "./src/design-tokens.css";import "./pages/shared/workflow-pages.css";',
   'import FormalPreparation from "./pages/shared/FormalPreparation.jsx";',
   'setPlatformUser({id:"owner",authenticated:true,authVersion:1});',
   'createRoot(document.getElementById("root")).render(<FormalPreparation pageId="s11"/>);'
  ].join('\n')}
 });
 const {chromium}=process.env.RH_PLAYWRIGHT?require(process.env.RH_PLAYWRIGHT):
  createRequire(homedir()+'/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json')('playwright');
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const p=await browser.newPage(),errors=[],writes=[];
 p.setDefaultTimeout(4500);
 p.on('pageerror',e=>errors.push(e.message));
 const url='https://feature.invalid/pages/s11/?formalPreparation=1&studyId=study';
 const protocols=[protocol('active','executing',1)];
 const button=name=>p.getByRole('button',{name,exact:true});
 const title=p.getByLabel('方案名称',{exact:true});
 const probe=async()=>{
  const response=p.waitForResponse(r=>r.url().endsWith('/configuration'));
  await p.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await response;
  await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 };
 await p.route('**/*',async route=>{
  const req=route.request(),{pathname}=new URL(req.url());
  if(pathname==='/pages/s11/')return route.fulfill({contentType:'text/html',body:
   '<!doctype html><meta charset="UTF-8"><link rel="stylesheet" href="/preview.css"><div id="root"></div><script src="/preview.js"></script>'});
  const file=outputFiles.find(f=>f.path.endsWith(pathname));
  if(file)return route.fulfill({contentType:file.path.endsWith('.js')?'text/javascript':'text/css',body:file.text});
  if(pathname==='/api/research-studies/study/configuration')return route.fulfill({json:{
   viewer:{accountId:'owner',authVersion:1},study:{id:'study',title:'双访视研究'},protocols,forms:[],outcomes:[],scales:[],capabilities:{canConfigure:true}
  }});
  if(req.method()!=='GET'){
   const body=req.postDataJSON();writes.push({pathname,method:req.method(),body});
   if(writes.length===1){
    protocols.push({...protocol('new','draft',2),title:body.title});
    return route.abort();
   }
   return route.fulfill({json:{protocol:protocols[1]}});
  }
  return route.fulfill({status:409,json:{message:'未加载审核区'}});
 });
 try{
  await p.goto(url);
  await title.waitFor();
  assert.equal(await title.inputValue(),'模拟方案 active');
  assert.equal(await title.isDisabled(),true);
  assert.equal(await button('保存方案草稿').count(),0);
  await p.getByText('从已审核方案带入',{exact:true}).waitFor();
  await button('新建方案草稿').click();
  await probe();
  assert.equal(await title.inputValue(),'');
  await button('返回原方案').click();
  await p.waitForURL(url+'&protocolId=active');
  await button('新建方案草稿').click();
  await p.waitForURL(url);
  await title.fill('独立新版本');
  await button('保存方案草稿').click();
  await button('核对上次保存结果').waitFor();
  await p.reload();
  await button('核对上次保存结果').waitFor();
  assert.equal(await title.inputValue(),'独立新版本');
  await button('核对上次保存结果').click();
  await p.waitForURL(url+'&protocolId=new');
  assert.equal(writes.length,2);
  assert.equal(writes[0].method,'POST');
  assert.deepEqual(writes[1],writes[0]);
  await p.goto(url);
  await title.fill('编辑原版');
  protocols.push(protocol('another','draft',3));
  await probe();
  assert.equal(await title.inputValue(),'编辑原版');
  await button('保存方案草稿').click();
  await p.waitForURL(url+'&protocolId=new');
  assert.equal(writes[2].method,'PUT');
  assert.equal(writes[2].pathname,'/api/research-studies/study/protocols/new/configuration');
  assert.equal(writes[2].body.expectedRevision,'revision-new');
  await p.goto(url+'&protocolId=unknown');
  await p.getByRole('alert').filter({hasText:'方案不存在'}).waitFor();
  assert.equal(await title.count(),0);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
