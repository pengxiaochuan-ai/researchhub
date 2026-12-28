import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
const require=createRequire(import.meta.url);
test('S01 protects results when study or permissions change, keeps partial results and retries safely',
 {skip:!process.env.RH_PLAYWRIGHT},async()=>{
 const dir=process.env.RH_S01_EVIDENCE??'.tmp/s01-outputs';mkdirSync(dir,{recursive:true});
 const {build}=createRequire(require.resolve('vite'))('esbuild');
 const {outputFiles}=await build({bundle:true,write:false,outfile:'test.js',
  define:{'import.meta.env':'{}','process.env.NODE_ENV':'"production"'},
  stdin:{loader:'jsx',resolveDir:process.cwd(),contents:`
  import React from 'react';import {createRoot} from 'react-dom/client';
  import StudyOutputs from './pages/shared/StudyOutputs.jsx';
  import {setPlatformUser} from './src/platform-user.js';
  const root=createRoot(document.getElementById('root'));
  window.show=(id,analysis,reports,user='actor')=>{
   setPlatformUser({id:user,authVersion:1,authenticated:true,mode:'real'});
   root.render(<StudyOutputs studyId={id} scope={{studyGroupId:'g',researchProjectId:id}}
    capabilities={{canReadAnalysis:analysis,canReadReports:reports}}/>);
  };
  window.show('one',true,true);`}});
 const browser=await require(process.env.RH_PLAYWRIGHT).chromium.launch({channel:'chrome',headless:true});
 const page=await browser.newPage({viewport:{width:390,height:844}});
 const errors=[],calls=[];
 let fail=true,delay;
 page.on('pageerror',e=>errors.push(e.message));
 page.setDefaultTimeout(5000);
 await page.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());
  if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:'<main id="root"></main>'});
  const segments=u.pathname.split('/'),type=segments.at(-1),studyId=segments[3];
  calls.push([req.method(),type,studyId]);
  if(type==='stage-outputs'){
   assert.equal(req.headers()['x-researchhub-actor'],'actor');
   assert.equal(req.headers()['x-researchhub-auth-version'],'1');
   assert.equal(req.headers()['x-study-group-id'],'g');
   assert.equal(req.headers()['x-research-project-id'],studyId);
   const viewer={accountId:'actor',authVersion:1},scope={studyGroupId:'g',researchProjectId:studyId};
   return route.fulfill({json:{studyId,viewer,scope,assets:{restricted:true},
    runs:{studyId,limit:5,items:[{id:'run-'+studyId,status:'completed',reviewStatus:'confirmed',analysisState:'current'}]},
    reports:fail?{failed:true}:{studyId,limit:5,items:[{artifactId:'rh-formal-report-1',status:'released',versionNo:1,analysisState:'current'}]}}});
  }
  if(type==='catalog')return route.fulfill({status:403,json:{message:'restricted'}});
  if(u.search!=='?view=overview')return route.abort();
  if(type==='reports'&&fail)return route.fulfill({status:503,json:{message:'service unavailable'}});
  if(studyId==='late')await new Promise(resolve=>{delay=resolve;});
  const row=type==='reports'?{artifactId:'rh-formal-report-1',status:'released',versionNo:1,analysisState:'current'}:
    {id:'run-'+studyId,status:'completed',reviewStatus:'confirmed',analysisState:'current'};
  await route.fulfill({json:{studyId,limit:5,items:[row]}}).catch(()=>{});
 });
 try{
  await page.goto('http://s01.invalid/');
  await page.addScriptTag({content:outputFiles.find(x=>x.path.endsWith('.js')).text});
  const results=page.locator('[aria-busy="false"]');
  await results.waitFor();
  assert.match(await results.innerText(),/已确认/);assert.match(await results.innerText(),/暂时无法核对/);
  assert.match(await results.innerText(),/当前不可查看/);
  assert.deepEqual(calls,[['GET','stage-outputs','one']]);
  fail=false;
  await page.getByRole('button',{name:'重新核对成果'}).click();
  await page.getByRole('link',{name:/已发布/}).waitFor();
  await page.screenshot({path:dir+'/outputs.png'});
  await page.evaluate(()=>window.show('late',true,false));
  await page.waitForFunction(()=>!document.querySelector('a'));
  for(let i=0;i<50&&!delay;i++)await page.waitForTimeout(30);
  assert(delay);
  await page.evaluate(()=>window.show('two',false,false,'other'));
  await results.waitFor();delay();await page.waitForTimeout(150);
  assert.equal(await results.locator('a').count(),0);
  assert.doesNotMatch(await results.innerText(),/已确认|研究报告/);
  assert.equal(calls.filter(([,kind,study])=>kind==='reports'&&study==='late'||study==='two').length,0);
  assert(calls.every(([method])=>method==='GET'));assert.deepEqual(errors,[]);
 }finally{delay?.();await browser.close();}
});
