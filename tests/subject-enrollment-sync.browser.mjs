// Manual browser regression against the existing Hub entry, with synthetic API
// responses so lost writes and out-of-order reads can be reproduced safely.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {requestHash} from '../server/research-studies/contract.mjs';
import {captureUrl} from '../src/formal-capture-session.js';
import {subjectUrl} from '../src/research-subjects-session.js';

const {chromium}=createRequire(import.meta.url)(process.env.RH_PLAYWRIGHT||'playwright');
const root='http://127.0.0.1:19501',output='.tmp/enroll-sync';
const user={accountId:'actor',username:'researcher',authVersion:1,displayName:'合成研究者',tenantId:'tenant',isTenantAdmin:true,role:'tenant_admin',studyGroups:[]};
const subject={id:'subject',subjectId:'SYN-001'},studyId='study';
const policyHash='b'.repeat(64),view={subject,protocol:{id:'protocol',status:'executing',title:'合成研究',versionNumber:1},
 policy:{id:'policy',contentHash:policyHash,sections:{
  screening:{status:'configured',rules:{decisionMethod:'manual'}},
  researchConsent:{status:'configured',rules:{textVersion:'v1'}},
  dataUse:{status:'configured',rules:{scope:'合成研究'}}}},
 events:[],enrollment:null,eligibility:{ready:false,issues:['screening_missing']},
 capabilities:{canRecordScreening:true,canRecordResearchConsent:true,canRecordDataUseConsent:true,canEnroll:false}};
const visits=[1,2].map(n=>({id:'visit-'+n,visitPlan:{name:n===1?'基线访视':'复查',sequence:n},targetDate:'2026-12-'+(20+n),status:'planned'}));
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
await mkdir(output,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
 for(const scenario of ['immediate','lost','interrupted','overlapping','fast','inconsistent']){
  const context=await browser.newContext({viewport:{width:1440,height:1010},recordVideo:{dir:output}});
  const page=await context.newPage(),current=structuredClone(view),posts=[],proofs=new Map(),errors=[];
  let mismatch=scenario==='inconsistent',interrupt=scenario==='interrupted',holdPreWrite=false,pauseRead,releaseRead;
  const paused=new Promise(resolve=>{pauseRead=resolve;}),resume=new Promise(resolve=>{releaseRead=resolve;});
  page.setDefaultTimeout(5500);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/**',async route=>{
   const req=route.request(),path=new URL(req.url()).pathname;
   const send=json=>route.fulfill({json});
   if(path==='/api/auth/me')return send(user);
   if(path==='/api/research-studies/study')return send({item:{study:{id:studyId,status:'active',studyGroupId:'group',executionProjectId:'project'}}});
   if(path.endsWith('/subjects/subject')){
    const response=structuredClone({subject,studyTitle:'合成研究',enrollment:current.enrollment,visits:current.enrollment?visits:[],capabilities:{canRead:true,canExecute:true}});
    if(holdPreWrite){holdPreWrite=false;pauseRead();await resume;}
    if(current.enrollment&&mismatch){mismatch=false;response.enrollment=null;response.visits=[];}
    if(current.enrollment&&interrupt){interrupt=false;return route.abort('failed');}
    return send(response);
   }
   if(path.endsWith('/participation'))return send(current);
   if(path.includes('/participation/receipts/'))return send(proofs.get(path.split('/').at(-1)));
   if(req.method()==='POST'&&/\/participation\/(events|enroll)$/.test(path)){
    const body=req.postDataJSON(),action=body.event?'record':'enroll';posts.push(body.event?.kind??'enroll');
    let event;
    if(action==='record'){
     const sequence=current.events.length+1;
     event={...body.event,id:'event-'+sequence,sequence,protocolVersionId:'protocol',policyVersionId:'policy',policyHash,recordedBy:user.accountId};
     current.events.push(event);
     if(sequence===3){current.eligibility={ready:true,issues:[]};current.capabilities.canEnroll=true;}
    }else{
     current.enrollment={id:'enrollment',subjectId:subject.id,protocolVersionId:'protocol',status:'enrolled',enrolledAt:'2026-12-21'};
     current.capabilities.canEnroll=false;
    }
    const proof=structuredClone({...current,studyId,...(event?{event}:{}),receipt:{proofVersion:1,id:'receipt-'+body.requestKey,requestKey:body.requestKey,
     requestHash:requestHash(body),actorId:user.accountId,authVersion:user.authVersion,studyId,subjectId:subject.id,targetId:subject.id,
     action:'participation.'+action,protocolId:'protocol',policyVersionId:'policy',policyHash,
     ...(event?{eventId:event.id,eventSequence:event.sequence,eventKind:event.kind}:{})}});
    proofs.set(body.requestKey,proof);
    if(scenario!=='fast')await delay(180);
    if(action==='enroll'&&scenario==='lost')return route.abort('failed');
    return send(proof);
   }
   if(path.includes('admission'))return send({status:'approved'});
   if(path.endsWith('/simulation/context'))return send({studyId,simulation:{enabled:false}});
   return send({});
  });
  try{
   await page.goto(root+subjectUrl('s04',studyId,subject.id)+'#enrollment');
   await page.getByLabel('共同决定日期').fill('2026-01-01');
   await page.getByLabel('共同签署主体').fill('合成样例');
   for(const label of ['筛选','研究参与同意','数据使用同意']){
    await page.getByLabel(label+'决定',{exact:true}).selectOption(label==='筛选'?'passed':'granted');
    await page.getByLabel(label+'依据',{exact:true}).fill('仅合成核验');
   }
   await page.evaluate(()=>{
    window.phantom=[];
    new MutationObserver(()=>{const text=document.querySelector('.enrollment-check')?.innerText||'';
     if(/上次.+结果待核对/.test(text))window.phantom.push(text.slice(0,60));}).observe(document.body,{subtree:true,childList:true,characterData:true});
   });
   await page.getByRole('button',{name:'保存核对记录'}).click();
   if(scenario!=='fast')await page.getByText('正在保存核对记录…').waitFor();
   const enroll=page.getByRole('button',{name:'确认入组'});
   await enroll.waitFor();
   assert.deepEqual(posts,['screening','research_consent','data_use_consent']);
   if(scenario==='overlapping'){
    holdPreWrite=true;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await Promise.race([paused,delay(1500).then(()=>{throw Error('missing pre-write read');})]);
   }
   await enroll.click();
   if(scenario!=='fast')await page.getByText('正在办理入组…').waitFor();
   if(scenario==='lost'){
    const recover=page.getByRole('button',{name:'核对上次入组结果'});
    await recover.waitFor();
    assert.equal(await page.getByRole('link',{name:'查看访视 · 基线访视'}).count(),0);
    await recover.click();
   }
   if(['interrupted','inconsistent'].includes(scenario)){
    await page.getByText(/入组已确认，访视安排暂未同步/).waitFor();
    await page.getByRole('button',{name:'重新核对'}).click();
   }
   const first=page.getByRole('link',{name:'查看访视 · 基线访视'});
   await first.waitFor();
   assert.equal(await first.getAttribute('href'),captureUrl('s09',studyId,{visitId:'visit-1'}));
   releaseRead();await delay(200);
   assert.match(await page.locator('.sw-summary').innerText(),/已入组/);
   if(scenario!=='lost')assert.deepEqual(await page.evaluate(()=>window.phantom),[]);
   await page.screenshot({path:output+'/'+scenario+'.png'});
   await page.getByRole('link',{name:'访视与量表',exact:true}).click();
   await page.getByText('基线访视',{exact:true}).waitFor();
   assert.equal(await page.locator('.subject-row').count(),2);
   assert.deepEqual(posts,['screening','research_consent','data_use_consent','enroll']);
   assert.deepEqual(errors,[]);
   console.log('PASS',scenario);
  }catch(e){
   console.log((await page.locator('body').innerText()).slice(0,630),errors.slice(0,3));
   throw e;
  }finally{releaseRead();await context.close();}
 }
}finally{await browser.close();}
