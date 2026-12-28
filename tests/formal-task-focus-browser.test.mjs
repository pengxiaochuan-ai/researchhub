import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import {mkdirSync} from 'node:fs';

const require=createRequire(import.meta.url);
test('S08 opens the exact task once without stealing focus from work or pending recovery',
 {skip:process.env.RH_S08_UI_TEST!=='1'},async()=>{
 const dir=process.env.RH_S08_EVIDENCE??'.tmp/s08-focus';
 mkdirSync(dir,{recursive:true});
 const {build}=createRequire(require.resolve('vite'))('esbuild');
 const {outputFiles}=await build({
  bundle:true,write:false,outfile:'preview.js',define:{'import.meta.env':'{}','process.env.NODE_ENV':'"production"'},
  stdin:{loader:'jsx',resolveDir:process.cwd(),contents:[
   'import React from "react";import {createRoot} from "react-dom/client";',
   'import "./src/design-tokens.css";import StudyTasks from "./pages/shared/StudyTasks.jsx";',
   'createRoot(document.getElementById("root")).render(<StudyTasks/>);'
  ].join('\n')}
 });
 const {chromium}=process.env.RH_PLAYWRIGHT?require(process.env.RH_PLAYWRIGHT):
  createRequire(homedir()+'/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json')('playwright');
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const ctx=await browser.newContext({viewport:{width:1440,height:900},recordVideo:{dir}});
 const p=await ctx.newPage(),errors=[],writes=[];
 p.setDefaultTimeout(4500);
 p.on('pageerror',e=>errors.push(e.message));
 const base='/api/research-studies/study/tasks';
 const visit={kind:'formal_visit',status:'current',origin:'enrollment',visitStatus:'completed',subjectCode:'SYN-002',visitName:'第 2 周',context:{kind:'formal_visit',sourceId:'visit'},navigation:{href:'/pages/s09/?formalCapture=1&studyId=study&visitId=visit'}};
 const items=Array.from({length:14},(_,i)=>({id:'id'+i,name:'数据采集',version:1,status:'open',reviewStatus:'not_submitted',capabilities:{transitions:[],canLink:true},history:[]}));
 let restricted=false;
 await p.route('**/*',async route=>{
  const req=route.request(),{pathname}=new URL(req.url());
  if(req.method()!=='GET'){writes.push(pathname);return route.abort();}
  if(pathname==='/pages/s08/')return route.fulfill({contentType:'text/html',body:
   '<!doctype html><meta charset="UTF-8"><link rel="stylesheet" href="/preview.css"><div id="root"></div><script src="/preview.js"></script>'});
  const file=outputFiles.find(f=>f.path.endsWith(pathname));
  if(file)return route.fulfill({contentType:file.path.endsWith('.js')?'text/javascript':'text/css',body:file.text});
  const json=data=>route.fulfill({json:data});
  if(pathname==='/api/auth/me')return json({accountId:'actor',authVersion:2});
  if(pathname===base+'/context')return json({studyId:'study',actor:{id:'actor'},capabilities:{canCreate:true}});
  if(pathname===base+'/participants')return json({items:[]});
  if(pathname===base)return json({items,nextCursor:null});
  const task=items.find(t=>pathname===base+'/'+t.id);
  if(task)return json({studyId:'study',item:{...task,context:restricted?{...visit,status:'restricted'}:visit}});
  return route.abort();
 });
 try{
  await p.goto('https://test.invalid/pages/s08/?formalTasks=1&studyId=study&taskId=id12');
  const heading=p.getByRole('heading',{name:'任务详情'}),filter=p.getByLabel('搜索任务');
  await p.waitForSelector('.s08-task-detail h3:focus');
  const box=await heading.boundingBox();
  assert(box.y>0&&box.y<900);
  assert.equal(await p.locator('.s08-task-item').nth(12).getByRole('heading',{name:'任务详情'}).count(),1);
  await p.screenshot({path:dir+'/detail.png'});
  const title=p.getByLabel('任务标题',{exact:true});
  await title.fill('尚未提交的合成草稿');
  await filter.fill('保留检索条件');
  restricted=true;
  await p.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await p.getByText('关联来源当前受限',{exact:false}).waitFor();
  assert.equal(await title.inputValue(),'尚未提交的合成草稿');
  assert.equal(await filter.inputValue(),'保留检索条件');
  assert(await filter.evaluate(el=>el===document.activeElement));
  assert.equal(await p.getByText('SYN-002',{exact:false}).count(),0);
  await title.clear();
  await p.locator('.s08-task-item').nth(2).getByRole('button',{name:'查看详情'}).click();
  await p.waitForURL('**&taskId=id2');
  assert(!(await heading.evaluate(el=>el===document.activeElement)));
  await p.evaluate(()=>sessionStorage.setItem('rh-task-pending:actor:study',JSON.stringify({actor:'actor',authVersion:2,studyId:'study',requestKey:'original-key',taskId:'id2',action:'edit'})));
  await p.goto('https://test.invalid/pages/s08/?formalTasks=1&studyId=study&taskId=id13');
  await heading.waitFor();
  await p.getByRole('button',{name:'核对原提交回执'}).waitFor();
  assert(!(await heading.evaluate(el=>el===document.activeElement)));
  assert.equal(await p.evaluate(()=>scrollY),0);
  await p.screenshot({path:dir+'/pending.png'});
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
 }finally{
  await ctx.close();await browser.close();
 }
});
