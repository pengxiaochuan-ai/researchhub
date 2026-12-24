import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import {mkdirSync,writeFileSync} from 'node:fs';
import {buildExecutionCandidates} from '../server/research-studies/execution-candidates.mjs';
import {makePreparationUrl} from '../src/research-execution-preparation-session.js';

const {chromium}=createRequire(homedir()+'/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json')('playwright');
const base='http://127.0.0.1:19501',out=process.env.RH_CANDIDATE_EVIDENCE||'.tmp/p1-eeg';
const route=makePreparationUrl({studyGroupId:'group',researchProjectId:'project'},'draft');
const role={menuPermissions:['knowledge','workbench','artifacts'],buttonPermissions:['chat.use','artifact.read','artifact.create','artifact.edit']};
const user={accountId:'owner',tenantId:'tenant',username:'owner@example.org',displayName:'合成科研人员',authVersion:5,studyGroups:[{id:'group',name:'合成组',role,researchProjects:[{id:'project',name:'合成研究'}]}]};
function preview(text){
 const pico={question:'两组干预后脑电指标有何变化？',p:'合成研究人群',i:'条件甲',c:'条件乙',o:'静息态 EEG 频带功率变化'};
 const contentMd='## 访视计划\nV1 基线（第0周）\nV2 复评（第2周）\nV3 中期（第4周）\nV4 末访（第8周）\n## 采集要求\n'+text+'\n## 评估工具与版本\n脑电采集协议第 2 版\n## 主要时点、方法与参数\n以 V4 减 V1 核对配对差值。';
 const candidate=buildExecutionCandidates({a:{id:'draft',currentVersionNo:5},block:{stage:'protocol_draft',pico,confirmation:{hash:'confirmed'},sources:[]},v:{contentMd}});
 return {candidateMode:true,candidate,id:'draft',version:5,sourceStatus:'current',preparationStatus:'empty',revisionNo:0,config:null,sources:[],versions:[],decisions:[],pico,contentMd};
}

test('controlled S11 uses only the mapped EEG visits, accepts a manual change and leaves conflicts unassigned',async()=>{
 mkdirSync(out,{recursive:true});
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const context=await browser.newContext({viewport:{width:1440,height:1050},recordVideo:{dir:out,size:{width:1440,height:1050}}});
 const results=[],writes=[],errors=[];
 let view;
 await context.route('**/*',route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname;
  if(url.origin!==base)return route.abort();
  if(!path.startsWith('/api/'))return route.continue();
  if(req.method()!=='GET'&&!path.startsWith('/api/auth/')){writes.push(path);return route.abort();}
  if(path==='/api/auth/renew')return route.fulfill({json:{ok:true,expiresAt:Date.now()+3600000}});
  if(path==='/api/auth/me')return route.fulfill({json:user});
  if(path.endsWith('/research-plan-drafts/draft/execution-preparation'))return route.fulfill({json:view});
  return route.fulfill({json:{items:[]}});
 });
 try{
  for(const [name,text,expected] of [
   ['explicit','EEG 仅在 V1、V4 采集。',[true,false,false,true]],
   ['ambiguous','EEG 仅在 V1、V4 采集。\nEEG V1、V3 采集。',[false,false,false,false]]
  ]){
   view=preview(text);
   const p=await context.newPage(),video=p.video();
   p.setDefaultTimeout(8000);
   p.on('pageerror',e=>errors.push(e.message));
   try{
    await p.goto(base+route,{waitUntil:'domcontentloaded'});
    const panel=p.locator('.ep-candidates');
    await panel.waitFor();await panel.screenshot({path:out+'/'+name+'-candidate.png'});
    if(name==='explicit'){
     assert.match(await panel.innerText(),/脑电采集协议第 2 版/);
     assert.match(await panel.innerText(),/以 V4 减 V1 核对配对差值/);
    }else assert.match(await panel.innerText(),/适用访视待核对/);
    await p.locator('.ep-advanced > summary').click();
    const checks=p.locator('.ep-mappings input[type=checkbox]');
    const selected=await checks.evaluateAll(nodes=>nodes.map(n=>n.checked));
    assert.deepEqual(selected,expected);
    await p.locator('.ep-mappings').screenshot({path:out+'/'+name+'-mapping.png'});
    await checks.nth(1).check();assert(await checks.nth(1).isChecked());
    results.push({name,selected,manualEdit:true});
   }catch(e){
    await p.screenshot({path:out+'/issue.png'});console.log({errors,writes});throw e;
   }finally{
    await p.close();await video.saveAs(out+'/'+name+'.webm');await video.delete();
   }
  }
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  writeFileSync(out+'/results.json',JSON.stringify({controlled:true,results,writes,errors},null,2));
 }finally{await context.close();await browser.close();}
});
