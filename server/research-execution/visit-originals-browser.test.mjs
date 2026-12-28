import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import {mkdir} from 'node:fs/promises';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';
import {createResearchStudiesController} from '../research-studies/controller.mjs';
import {withFeatureFlowFixture} from '../research-analysis/feature-flow-fixture.mjs';
import {createOriginalVisitCheck} from './visit-originals-fixture.mjs';

test('S09 checks verified originals and prevents completion when storage cannot be verified',{
 skip:process.env.RH_ORIGINALS_PG_BROWSER_TEST!=='1'
},async()=>{
 const {chromium}=process.env.RH_PLAYWRIGHT?createRequire(import.meta.url)(process.env.RH_PLAYWRIGHT):
  createRequire(homedir()+'/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json')('playwright');
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const dir=process.env.RH_ORIGINALS_UI_EVIDENCE||'.tmp/required-originals-1228';
 await mkdir(dir,{recursive:true});
 const viewport={width:1440,height:960},origin='http://127.0.0.1:19501';
 const complete=createOriginalVisitCheck();
 let checked=false;
 try{
  await withFeatureFlowFixture(async()=>assert.equal(checked,true),{fixedPair:true,preflight:true,beforeComplete:async(f,visitId)=>{
   if(!checked){
    const {require,load}=runtimeDependencies();
    const scope={product:'researchhub',allowedTenantIds:[f.id.tenant],deploymentId:'hub',enabledWorkerKinds:[]};
    let unavailable=true;
    const storage={statObject:key=>{if(unavailable)throw Error('storage interruption');return f.storage.statObject(key);}};
    const Controller=createResearchStudiesController({require,load,prisma:f.prisma,scope,origin,storage});
    const controller=new Controller();let user=f.owner;
    const context=await browser.newContext({viewport,recordVideo:{dir,size:viewport}});
    const p=await context.newPage(),errors=[];
    p.setDefaultTimeout(12000);p.on('pageerror',e=>errors.push(e.name));
    try{
     // Same Hub entry and transaction-bound visit controllers. Never forward
     // any of these synthetic API calls to the daily environment.
     await p.route('**/api/**',r=>r.fulfill({status:403,json:{code:'NO_FIXTURE_ROUTE'}}));
     await p.route('**/api/auth/renew',r=>r.fulfill({json:{ok:true,expiresAt:Date.now()+120000}}));
     await p.route('**/api/auth/me',r=>r.fulfill({json:{...user,displayName:user===f.owner?'归档人':'独立审核人',tenantName:'合成原件核验',username:user===f.owner?'owner':'reviewer',
      studyGroups:[{id:f.id.group,name:'双访视研究组',researchProjects:[{id:f.id.project,name:'三模态配对'}]}]}}));
     const path='/api/research-studies/'+f.studyId+'/visits/'+visitId;
     await p.route('**/api/research-studies/**',async r=>{
      const request=r.request(),url=new URL(request.url());
      const root='/api/research-studies/'+f.studyId;
      if(url.pathname===root+'/subjects/'+f.subjects[0].subjectId+'/session-media-ingests'&&request.method()==='GET')
       return r.fulfill({json:await f.ingests.subjectList(user,f.studyId,f.subjects[0].subjectId,Object.fromEntries(url.searchParams))});
      const action=({[root]:'overview',[root+'/simulation/context']:'simulationContext',[path]:'visitRead',
       [path+'/files']:'visitFiles',[path+'/workflow']:'visitWorkflow'})[url.pathname];
      if(!action||request.method()!=='GET')return r.fallback();
      const json=await controller[action]({user,headers:{origin}}, {setHeader(){}},undefined,
       {id:f.studyId,visitId},Object.fromEntries(url.searchParams));
      return r.fulfill({json});
     });
     await p.goto(origin+'/pages/s09/?formalCapture=1&studyId='+f.studyId+'&visitId='+visitId,{waitUntil:'domcontentloaded'});
     const list=p.locator('.fc-requirements'),button=p.locator('[data-visit-complete]');
     await list.getByText('采集前核对设备和文件要求').click();
     const note=await list.locator('details').first().innerText();
     for(const field of ['128 × 128','16000 Hz','MAT v5','Cz','M1'])assert.ok(note.includes(field),field);
     await list.screenshot({path:dir+'/collector.png'});
     user=f.admin;
     await p.reload({waitUntil:'domcontentloaded'});
     await list.getByText(/请由方案指定的归档人/).waitFor();
     assert.equal(await list.getByText('采集前核对设备和文件要求').count(),0);
     await list.getByText(/暂时无法核实原件/).first().waitFor();
     assert.equal(await button.count(),0);
     await list.screenshot({path:dir+'/blocked.png'});
     unavailable=false;await p.reload({waitUntil:'domcontentloaded'});
     await button.waitFor();
     assert.equal(await list.getByText(/原件已核验/).count(),3);
     await list.screenshot({path:dir+'/verified.png'});
     await p.locator('.fc-review-toggle').click();
     const review=p.locator('#visit-review');
     await review.getByText(/原件已核验/).first().waitFor();
     assert.equal(await review.getByText(/原件已核验/).count(),3);
     await review.locator('.fc-review-progress').filter({hasText:'其他采集要求'}).screenshot({path:dir+'/review.png'});
     await p.locator('.fc-review-toggle').click();
     await button.click();await p.getByText('确认完成本次访视？',{exact:true}).first().waitFor();
     await p.keyboard.press('Escape');
     assert.deepEqual(errors,[]);
     checked=true;
    }finally{await context.close();}
   }
   await complete(f,visitId);
  }});
 }finally{await browser.close();}
});
