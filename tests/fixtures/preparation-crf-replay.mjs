// Explicit offline replay of one guarded PostgreSQL run, each actor in a separate browser context.
// First run the preparation-crf-pg test with RH_P1_CRF_REPLAY=1. Never forward any API traffic.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import {makePreparationUrl} from '../../src/research-execution-preparation-session.js';
const {chromium}=createRequire(homedir()+'/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json')('playwright');
const x=JSON.parse(readFileSync('.tmp/p1-forms25/replay.json'));
const out=process.env.RH_P1_FORM_EVIDENCE||'.tmp/p1-forms25/browser';
mkdirSync(out,{recursive:true});
const base='http://127.0.0.1:19501';
const sequence=['initial','submitted','returned','revised','resubmitted','published','saved'];
let state=0;
const errors=[],writes=[];
const width=Number(process.env.RH_P1_FORM_WIDTH??1440);
const role={menuPermissions:['knowledge','workbench','artifacts','study_operations'],buttonPermissions:['study.execute','form.fill','chat.use','artifact.read','artifact.create','artifact.edit','study.configure']};
const browser=await chromium.launch({channel:'chrome',headless:true});
const contexts=[];
async function actor(id){
 const context=await browser.newContext({viewport:{width,height:1000},recordVideo:{dir:out,size:{width,height:1000}},serviceWorkers:'block'});
 contexts.push(context);
 const data=x[id],user={...data,username:id+'@example.org',displayName:id==='author'?'合成研究者':'合成审核人',
  studyGroups:[{id:data.studyGroupId,name:'合成课题组',role,researchProjects:[{id:data.researchProjectId,name:'合成研究'}]}]};
 await context.route('**/*',async r=>{
  const req=r.request(),url=new URL(req.url()),path=url.pathname;
  if(url.origin!==base)return r.abort();
  if(!path.startsWith('/api/'))return req.method()==='GET'?r.continue():r.abort();
  const reply=json=>r.fulfill({json});
  if(path==='/api/auth/me')return reply(user);
  if(path==='/api/auth/renew')return reply({ok:true,expiresAt:Date.now()+3600000});
  if(req.method()==='GET'){
   if(path.endsWith('/execution-preparation'))return reply(state<3?x.before.view:x.revised.view);
   if(path.endsWith('/formal-targets'))return reply([x.before.targets,x.afterSubmit,x.afterReturn,x.revised.targets,x.afterReopen,x.published.targets,x.result][state]);
   if(path.endsWith('/configuration'))return reply(state<5?x.before.configuration:x.published.configuration);
   if(path.endsWith('/research-crf-reviews'))return reply(url.searchParams.get('status')==='processed'?x.processed:{items:state===1?[x.forReviewer.item]:state===4?[x.forApproval.item]:[],nextCursor:null});
   if(path.endsWith('/crf-reviews/'+x.first.id))return reply(state>=2?{item:x.returned}:x.forReviewer);
   if(path.endsWith('/crf-reviews/'+x.second.id))return reply(state>=5?{item:x.done}:x.forApproval);
   return reply({items:[],nextCursor:null});
  }
  try{
   assert.equal(req.method(),'POST');
   const body=req.postDataJSON();
   if([0,3].includes(state)){
    assert.equal(id,'author');assert(path.endsWith('/crf-reviews'));
    assert.equal(body.version,state?3:2);assert.deepEqual(body.selection,x.selection);assert.equal(body.planId,x.planId);
   }else if([1,4].includes(state)){
    const target=state===1?x.first:x.second;
    assert.equal(id,'reviewer');assert(path.endsWith('/crf-reviews/'+target.id+'/decision'));
    assert.equal(body.fingerprint,target.fingerprint);assert.equal(body.action,state===1?'return':'publish');
    if(state===1)assert.equal(body.reason,x.ret.reason);
   }else if(state===2){
    assert.equal(id,'author');assert(path.endsWith('/execution-preparation/versions'));
    assert.equal(body.baseVersionNo,2);assert.deepEqual(body.config,x.revised.view.config);
   }else if(state===5){
    assert.equal(id,'author');assert(path.endsWith('/preparation-imports'));
    const normalized=b=>({...b,forms:[...b.forms].sort((a,b)=>a.formVersionId.localeCompare(b.formVersionId))});
    assert.deepEqual(normalized(body),normalized(x.configure));
   }else assert.fail('unexpected extra request');
   state++;writes.push([id,sequence[state]]);
   if(state===1||state===5)return r.abort('connectionreset');
   return reply([null,null,{item:x.returned},x.revised.view,{item:x.second},null,x.result][state]);
  }catch(e){errors.push(String(e).slice(0,500));return r.fulfill({status:400,json:{message:'回放与原操作不一致'}});}
 });
 const p=await context.newPage();
 p.setDefaultTimeout(4500);p.on('pageerror',e=>errors.push(e.message));
 return p;
}
const btn=(p,name)=>p.getByRole('button',{name,exact:true});
const shot=(p,name)=>p.screenshot({path:out+'/'+name+'.png'});
const route=base+makePreparationUrl(x.author,x.planId);
let a,r;
try{
 a=await actor('author');r=await actor('reviewer');
 for(const repeat of [false,true]){
  await a.goto(route,{waitUntil:'domcontentloaded'});
  await btn(a,'准备正式研究配置').click();
  const section=a.locator('.ep-personal-crf');
  if(await section.locator('summary').count())await section.locator('summary').click();
  const selection=section.getByRole('combobox',{name:/主要结局评估访视/});
  await selection.waitFor();assert.equal(await btn(a,'送审个人 CRF').isDisabled(),true);
  assert.deepEqual(await selection.locator('option').evaluateAll(opts=>opts.map(o=>o.value).filter(Boolean)),['v1','v4']);
  await selection.selectOption('v4');await btn(a,'送审个人 CRF').click();
  await a.getByRole('dialog').waitFor();await shot(a,repeat?'05-resubmit':'01-submit');
  await btn(a,'确认送审').click();
  if(!repeat){await btn(a,'核对送审结果').click();}
  await btn(a,'查看审核结果').waitFor();
  await r.goto(base+'/pages/g01/?reviewTab=pending',{waitUntil:'domcontentloaded'});
  const area=r.locator('.crf-review'),line=area.locator('li').filter({hasText:x.before.view.config.form.name}).first();
  await btn(line,'核对表单').click();await line.locator('.crf-snapshot').scrollIntoViewIfNeeded();
  await shot(r,repeat?'06-review-again':'02-review');
  await btn(line,repeat?'批准并发布':'退回修改').click();
  if(!repeat)await r.getByLabel('退回原因').fill(x.ret.reason);
  await btn(r,repeat?'确认发布':'确认退回').click();
  if(repeat)await btn(r,'核对审核结果').click();
  await area.getByText(repeat?/已发布/:/已退回/).first().waitFor();
  await btn(a,'查看审核结果').click();
  if(!repeat){
   await a.locator('.ep-handoff').getByText(/已退回/).first().waitFor();
   await shot(a,'03-author-reason');
   await btn(a,'修改执行准备').click();
   await a.locator('#outcome-0-definition').fill(x.revised.view.config.outcomes[0].definition);
   await btn(a,'保存执行准备草稿').click();
   await btn(a,'准备正式研究配置').waitFor();
   assert.equal(state,3);await shot(a,'04-revision');
  }
 }
 await a.getByText(/已发布到当前研究/).first().waitFor();
 const fixed=a.locator('.ep-handoff fieldset').filter({has:a.locator('legend').filter({hasText:x.before.view.config.form.name})}).last();
 await fixed.locator('.ep-actions input[type=checkbox]').first().waitFor();
 const tasks=await fixed.locator('.ep-actions input[type=checkbox]').evaluateAll(rows=>rows.map(row=>row.checked));
 assert.deepEqual(tasks.slice(1,5),[true,false,false,true]);
 const other=a.locator('.ep-handoff fieldset').filter({hasText:'合成通用观察表'}).last();
 for(const name of ['复评','中期'])await other.getByLabel(name,{exact:true}).check();
 await fixed.evaluate(elt=>elt.scrollIntoView({block:'center',behavior:'instant'}));await shot(a,'07-assignments');
 await btn(a,'保存为正式方案草稿').click();await btn(a,'确认保存').click();
 await a.getByRole('link',{name:'核对配置并提交审核'}).waitFor();
 await a.reload();await btn(a,'准备正式研究配置').click();
 await a.getByRole('link',{name:'核对配置并提交审核'}).waitFor();await shot(a,'08-reopened');
 await r.goto(base+'/pages/g01/?reviewTab=processed');
 const history=r.locator('.crf-review');
 for(const re of [/已发布/,/已退回/])await history.getByText(re).first().waitFor();
 await history.scrollIntoViewIfNeeded();await shot(r,'09-audit');
 assert.equal(state,6);assert.deepEqual(errors,[]);
 const videos=await Promise.all([a,r].map(async p=>(await p.video().path()).split('/').pop()));
 const result={width,videos,mode:'controlled-postgresql-replay',tasks:tasks.slice(1,5),lost:['submit','publish'],writes,errors};
 writeFileSync(out+'/replay.json',JSON.stringify(result,null,2));
 console.log(result);
}catch(e){
 console.log('state',sequence[state],errors);
 for(const [p,n] of [[a,'author'],[r,'reviewer']])if(p){console.log((await p.locator('body').innerText()).slice(-385));await shot(p,n+'-debug');}
 throw e;
}finally{
 for(const c of contexts)await c.close();
 await browser.close();
}