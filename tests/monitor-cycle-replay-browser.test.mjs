import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {readFileSync,writeFileSync} from 'node:fs';

const out=process.env.RH_MONITOR_EVIDENCE||'.tmp/monitor-cycle';
const opts={skip:process.env.RH_MONITOR_REPLAY!=='1'&&'requires output from monitor-replay-pg.test.mjs'};

async function bundle(){
 const require=createRequire(import.meta.url);
 const {build}=createRequire(require.resolve('vite'))('esbuild');
 const {outputFiles}=await build({stdin:{resolveDir:process.cwd(),loader:'jsx',contents:`
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {LiteratureMonitor} from './pages/shared/LiteratureMonitor.jsx';
  import './src/design-tokens.css';
  import './pages/shared/SmartSearch.css';
  const client={get:window.readView,post:()=>{throw Error("read only")}};
  createRoot(document.querySelector('#root')).render(<LiteratureMonitor path="/snapshot" client={client}/>);
 `},bundle:true,write:false,outdir:out,define:{'process.env.NODE_ENV':'"production"'}});
 return {script:outputFiles.find(f=>f.path.endsWith('.js')).text,style:outputFiles.find(f=>f.path.endsWith('.css')).text};
}

test('02.4 | Chrome reads PG replay for failed, recovered and unchanged subscription batches',opts,async()=>{
 const {views,rolledBack}=JSON.parse(readFileSync(join(out,'replay.json'),'utf8'));
 assert.equal(rolledBack,true);
 const {script,style}=await bundle();
 const {chromium}=createRequire(homedir()+'/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json')('playwright');
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const proof=[],errors=[];
 try{
  for(const width of [1440,390]){
   const ctx=await browser.newContext({viewport:{width,height:900},recordVideo:{dir:out},serviceWorkers:'block',timezoneId:'Asia/Shanghai'});
   const uri='http://127.0.0.1:19501/monitor-cycle-fixture';
   const body='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><body class="workspace"><main style="max-width:920px;margin:auto;font-family:system-ui" id="root"></main></body></html>';
   await ctx.route('**/*',route=>route.request().url()===uri?route.fulfill({contentType:'text/html',body}):route.abort());
   const page=await ctx.newPage();
   page.setDefaultTimeout(3000);
   page.on('pageerror',e=>errors.push(e.message));
   let view,count=0;
   await page.exposeFunction('readView',path=>{
    assert.equal(path,'/snapshot');
    count++;
    return view;
   });
   await page.goto(uri);
   await page.addStyleTag({content:style});
   await page.addScriptTag({content:script});
   const outer=page.getByText('跟踪本主题的新文献',{exact:true});
   for(const [index,label] of ['baseline','failed','recovery','repeat'].entries()){
    view=views[index];
    const expected=view.updates.slice().reverse().flatMap(b=>b.added.map(x=>x.url));
    for(let round=1;round<=2;round++){
     await outer.click();
     await page.getByText(/仅跟踪 Europe PMC 和 PubMed/).waitFor();
     await page.getByText(/新检出不代表近期发表/).waitFor();
     await page.getByText(/无邮件通知/).waitFor();
     const last=page.locator('summary').filter({hasText:'最近核对'});
     assert.ok((await last.textContent()).includes(index===1?'检索未完成，未更新去重记录':'新检出 '+view.last.added+' 条'));
     await last.click();
     const links=await page.locator('li a').evaluateAll(rows=>rows.map(a=>a.href));
     assert.deepEqual(links,expected);
     assert.equal(new Set(links).size,index<2?13:14);
     const newEntry=page.locator('a[href="https://europepmc.org/article/MED/43225209"]');
     assert.equal(await newEntry.count(),index<2?0:1);
     if(index>=2){
      await page.locator('.review-discovery > details:has(ul) > summary').filter({hasText:/新检出 1 条$/}).click();
      await newEntry.waitFor({state:'visible'});
      assert.equal(await newEntry.getAttribute('rel'),'noopener noreferrer');
     }
     if(round===1){
      await page.getByText('核对订阅检索式',{exact:true}).click();
      for(const item of view.preview.queries)await page.getByText(item.index+' · '+item.query,{exact:true}).waitFor();
      await page.screenshot({path:join(out,width+'-'+label+'.png'),fullPage:true});
     }
     const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
     assert.equal(overflow,false);
     proof.push({width,label,round,count,links:links.length,overflow});
     await outer.click();
     await page.getByText('退订',{exact:true}).waitFor({state:'detached'});
    }
   }
   assert.equal(count,8);
   await ctx.close();
  }
  assert.deepEqual(errors,[]);
  writeFileSync(join(out,'chrome.json'),JSON.stringify({isolatedReplay:true,proof},null,2)+'\n');
 }finally{await browser.close();}
});
