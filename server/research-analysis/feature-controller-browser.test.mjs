import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import fs from 'node:fs';
import {createOriginalVisitCheck} from '../research-execution/visit-originals-fixture.mjs';
import {withFeatureFlowFixture,featureController} from './feature-flow-fixture.mjs';

// Opt-in only. S05 runs on the daily Hub. Only the fixture transaction
// can see these rows. Route the browser to that same Nest controller,
// without issuing live identities or forwarding any writes to other APIs.
const base='http://127.0.0.1:19501';
const btn=(root,name)=>root.getByRole('button',{name,exact:true});
async function open(p,studyId){
 await p.goto('http://127.0.0.1:19501/pages/s05/?formalAnalysis=1&studyId='+encodeURIComponent(studyId),{waitUntil:'domcontentloaded'});
 const area=p.locator('.fp-workspace');await area.waitFor({timeout:14000});
 if(!await area.evaluate(e=>e.open))await area.locator(':scope>summary').click();
 await area.getByRole('button',{name:/刷新特征计划|核对上次操作结果/}).waitFor();
 return area;
}
async function proposal(p,reason='合成校准，核对受试者两次访视原件'){
 const area=p.locator('.fp-workspace');
 await btn(area,'新建特征计划').click();
 const items=area.locator('.fp-subjects input');await items.first().waitFor();
 for(const item of await items.all())await item.check();
 if(process.env.RH_FEATURE_FAULTS==='1')await btn(area,'填入合成校准参数').click();
 else{
 await area.getByText(/已沿用方案固定的设备与提取参数/).waitFor();
 assert.equal(await btn(area,'填入合成校准参数').count(),0);
 assert.equal(await area.locator('[data-field="audio-conditions-sampleRateHz"]').count(),0);
 }
 await area.getByLabel('申请理由').fill(reason);return area;
}
async function select(p,{index=0,refresh=false}={}){
 const area=p.locator('.fp-workspace');
 if(!await area.evaluate(e=>e.open))await area.locator(':scope>summary').click();
 else if(refresh){
  const response=p.waitForResponse(x=>x.request().method()==='GET'&&x.url().includes('/analysis/feature-pairs'));
  await btn(area,'刷新特征计划').click();assert.equal((await response).status(),200);
  await p.waitForTimeout(100);
 }
 const plan=area.locator('.fp-plan').nth(index);await plan.waitFor();
 if(!await plan.evaluate(e=>e.open))await plan.locator(':scope>summary').click();
 return plan;
}
async function perform(p,action,reason='',check=true){
 const area=p.locator('.fp-workspace');
 if(reason)await area.getByLabel('审核理由').fill(reason);
 await btn(area,action).click();
 const dialog=p.getByRole('dialog');
 const expectation=check?p.waitForResponse(x=>x.request().method()==='POST'&&x.url().includes('/analysis/feature-pairs'),{timeout:96000}):null;
 await btn(dialog,action).click();
 if(expectation){
  const response=await expectation;await p.waitForTimeout(240);
  assert.equal(response.status(),200,action);
  assert.equal(await area.getByRole('alert').count(),0,'error '+action+' '+(await area.getByRole('alert').allTextContents()).join(' '));
 }
 return area;
}

test('S05 dual role feature approval in Chrome with transaction-bound study routes',{
 skip:process.env.RH_FEATURE_PG_BROWSER_TEST!=='1'
},async()=>{
 const {chromium}=process.env.RH_PLAYWRIGHT?createRequire(import.meta.url)(process.env.RH_PLAYWRIGHT):
  createRequire(homedir()+'/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json')('playwright');
 const b=await chromium.launch({channel:'chrome',headless:true});
 const faults=process.env.RH_FEATURE_FAULTS==='1';
 const out=(process.env.RH_FEATURE_UI_EVIDENCE||'.tmp/feature-pair-chrome')+(faults?'/faults/':'/');
 fs.mkdirSync(out,{recursive:true});
 const local=process.env.RH_FEATURE_LOCAL_STORAGE==='1'?
  await (await import('./feature-local-storage-fixture.mjs')).localFeatureStorage(process.env):null;
 const roles=['owner','admin'],contexts=[],errors=[],trace=[];
try{
 for(const who of roles){const viewport={width:1440,height:960};
 const c=await b.newContext({viewport,recordVideo:{dir:out,size:viewport}});const p=await c.newPage();p.setDefaultTimeout(15500);
 p.on('pageerror',e=>errors.push(e.name));contexts.push({who,c,p,v:p.video()});}
 await withFeatureFlowFixture(async f=>{
 const call=await featureController(f);
 const originalChecks=await f.tx.subjectVisit.count({where:{...f.scope,status:'completed'}});
 assert.equal(originalChecks,5);
 if(!faults){
  const override=structuredClone(f.definition);
  override.variables.tongue.selection.x++;
  await assert.rejects(call(f.owner,'analysisFeatureWrite',{action:'submit',reason:'选区与方案不一致',requestKey:'changed-selection',
   definition:override,protocolVersionId:f.id.protocol}),e=>e.getStatus?.()===409);
  trace.push({...f.preflightProof,overrideDenied:true});
 }
 trace.push({completedVisits:originalChecks,originals:f.registrations.length,visits:f.visits,source:faults?'fixture':'S09'});
 await assert.rejects(call(f.owner,'analysisFeatureWrite',{action:'submit',reason:'尝试使用中间访视',requestKey:'bad-middle-visit',
  definition:{...f.definition,visits:['BASELINE','V3']},protocolVersionId:f.id.protocol}),e=>e.getStatus?.()===409);
 let tail=Promise.resolve();
 const ctrl=(...args)=>{const task=tail.then(()=>call(...args));tail=task.catch(()=>{});return task};
 for(const {c,who} of contexts){
  const actor=f[who];
  await c.route('**/api/**',r=>r.fulfill({status:403,json:{code:'NO_FIXTURE_ROUTE'}}));
  // Keep the isolated fixture identity active during real user gestures.
  // This does not mint cookies or exercise the login/renewal endpoints.
  await c.route('**/api/auth/renew',r=>r.fulfill({json:{ok:true,expiresAt:Date.now()+120000}}));
  await c.route('**/api/auth/me',r=>r.fulfill({json:{...actor,displayName:who==='admin'?'独立审核人':'采集研究员',tenantName:'原件配对核验',username:who,studyGroups:[{id:f.id.group,name:'双访视研究组',researchProjects:[{id:f.id.project,name:'三模态配对'}]}]}}));
  const prefix='/api/research-studies/'+f.studyId+'/';
  await c.route('**'+prefix+'**',async r=>{
   const req=r.request(),url=new URL(req.url()),path=url.pathname.slice(prefix.length),start=Date.now();
   const method=({'configuration':'configuration','analysis/configuration':'analysisConfiguration','analysis/plans':'analysisPlans',
    'analysis/feature-pairs':req.method()==='GET'?'analysisFeatureList':'analysisFeatureWrite'})[path];
   if(!method){console.log('unknown',path);return r.abort()}
   let status=200,json;
   const body=req.postDataJSON()??undefined;
   try{json=await ctrl(actor,method,body,Object.fromEntries(url.searchParams),req.headers().origin||'')}
   catch(e){status=e.getStatus?.()||500;json=e.getResponse?.()||{code:'error'};console.log('error',method,status,json.code,e.message?.slice(0,80))}
   const event={who,method,action:body?.action,status,state:json.plans?.[0]?.status,ms:Date.now()-start};
   if(body?.action==='pair'&&status===200){
    const projection=json.plans[0].projection;
    event.paired=Object.fromEntries(Object.entries(projection.counts).map(([k,c])=>[k,c.paired]));
    event.complete=projection.complete;
    event.differences=projection.results.map(r=>['tongue','audio','eeg'].map(k=>r[k].difference??r[k].status));
   }
   if(faults&&body?.action==='extract'&&status===200)event.responseDropped=true;
   if(url.searchParams.has('requestKey'))event.recovered=json.receipt?.action;
   console.log(JSON.stringify(event));trace.push(event);
   if(event.responseDropped)return r.abort('failed');
   return r.fulfill({status,json});
  })
 }
 const [p,a]=contexts.map(x=>x.p);
 const shot=async(page,name)=>{
  const focus=['05-results','05-details','06-mobile'].includes(name)?'.fp-comparison':'.fp-workspace';
  await page.locator(focus).evaluate(e=>e.scrollIntoView({block:'start'}));await page.waitForTimeout(160);
  await page.screenshot({path:out+name+'.png',fullPage:true});
 };
 try{
 await open(p,f.studyId);await proposal(p);
 const form=p.locator('.fp-proposal');
 assert.match(await form.innerText(),/按方案配对.*合成基线访视 → 合成复查/);
 assert.equal(await form.locator('[data-field=visits], [data-field=followUp]').count(),0);
 assert.equal(f.registrations.length,15);
 await shot(p,'01-proposal');await perform(p,'提交特征计划');
 await open(a,f.studyId);await select(a);
 assert.match(await a.locator('.fp-inventory').innerText(),/SYNTHETIC-1/);
 await shot(a,'02-review');await perform(a,'批准计划','核对版本、原件和采集参数');
 await select(p,{refresh:true});await perform(p,'提取特征','',!faults);
 if(faults){
  await p.getByText(/提取结束，请核对/).waitFor({timeout:30000});
  assert.equal(trace.filter(t=>t.responseDropped).length,1);
  assert.equal(trace.filter(t=>t.recovered==='extract').length,1);
 }
 await shot(p,'03-receipts');
 await select(a,{refresh:true});await shot(a,'04-release');await perform(a,'放行结果','独立复核测量结果与访视');
 await select(p,{refresh:true});await perform(p,'计算配对');await select(p);await shot(p,'05-results');
 const area=p.locator('.fp-workspace');
 assert.match(await area.innerText(),faults?/三项均完整 1 人/:/三项均完整 2 人/);
 assert.match(await area.innerText(),faults?/舌图 · 有效 1 人/:/舌图 · 有效 2 人/);
 for(const s of await area.locator('.fp-comparison details summary').all())await s.click();
 const detail=await area.locator('.fp-comparison').innerText();
 assert.match(await area.innerText(),/脑电 · 有效 2 人/);
 const stats=area.getByRole('table',{name:'各模态有效配对描述统计'});
 const cells=await stats.locator('tbody tr').evaluateAll(rows=>rows.map(row=>[...row.cells].map(td=>td.textContent)));
 assert.equal(cells[0][1],faults?'1':'2');
 assert.equal(cells[0][4],faults?'22':'7 ± 21.21320344');
 assert.equal(cells[1][4],faults?'50':'45 ± 7.071067812');
 assert.ok(Math.abs(parseFloat(cells[2][4])-25)<1e-5);
 trace.push({pairedStatistics:cells});
 assert.match(detail,/缺访/);
 if(faults){assert.match(detail,/条件不可比/);assert.match(detail,/提取失败/);}
 else {assert.match(detail,/\b22\b/);assert.match(detail,/-8/);}
 await shot(p,'05-details');
 await p.setViewportSize({width:390,height:850});await p.waitForTimeout(200);
 await shot(p,'06-mobile');assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await p.setViewportSize({width:1440,height:960});await select(a,{refresh:true});
 // The same reviewer also has a second tab open. Do not focus or manually refresh it.
 const peer=await a.context().newPage();
 peer.on('pageerror',e=>errors.push(e.name));
 await open(peer,f.studyId);
 const peerPlan=await select(peer);
 await btn(peerPlan,'撤销批准').waitFor();
 await perform(a,'撤销批准','本机合成复核结束');
 await peerPlan.getByText(/已撤销/).first().waitFor({timeout:5000});
 assert.equal(await btn(peerPlan,'撤销批准').count(),0);
 await shot(peer,'07-reviewer-peer');
 trace.push({reviewerPeer:'revoked'});
 await peer.close();
 await select(p,{refresh:true});await shot(p,'07-revoked');assert.match(await area.innerText(),/已撤销/);
 for(const page of [p,a])assert.doesNotMatch(await page.locator('body').innerText(),/连接暂不可用/);
 const results=trace.find(e=>e.action==='pair');
 assert.deepEqual(results.paired,{tongue:faults?1:2,audio:faults?1:2,eeg:2});
 assert.deepEqual(results.differences[0].slice(0,2),[22,50]);
 assert.ok(Math.abs(results.differences[0][2]-10)<1e-5);
 assert.deepEqual(results.differences[1].slice(0,2),faults?['incomparable','failed']:[-8,40]);
 assert.ok(Math.abs(results.differences[1][2]-40)<1e-5);
 assert.equal(trace.filter(e=>e.action).length,6);assert.deepEqual(errors,[]);
 }catch(e){for(const {p,who} of contexts){
 console.log(who,(await p.locator('main').first().textContent({timeout:800}).catch(()=>null))?.slice(-280));
 await p.screenshot({path:out+'error-'+who+'.png',fullPage:true});}throw e}
 await tail;
 },{faults,fixedPair:true,preflight:!faults,objectStore:local?.storage,beforeComplete:faults?undefined:createOriginalVisitCheck()});
 fs.writeFileSync(out+'steps.json',JSON.stringify({trace,errors,rolledBack:true},null,2));console.log('Browser rollback passed');
}finally{
 for(const {c,who,v} of contexts){await c.close();if(v){await v.saveAs(out+who+'.webm');await v.delete()}}
 await b.close()
 if(local){
  const receipt=await local.close();
  fs.writeFileSync(out+'storage.json',JSON.stringify(receipt,null,2));
  assert.equal(receipt.uploads,15);assert(receipt.reads>=15);assert.equal(receipt.removed,15);
 }
}
});
