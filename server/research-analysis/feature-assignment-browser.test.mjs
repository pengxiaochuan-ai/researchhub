import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import fs from 'node:fs';
import {randomUUID} from 'node:crypto';
import {getFeatureSetup} from '../../src/analysis-readiness.js';
import {createGovernanceUsers} from '../governance-users/service.mjs';
import {featureController,withFeatureFlowFixture} from './feature-flow-fixture.mjs';

// Serve the real S11 bundle. All API requests are confined to the rollback transaction.
test('S11 checks a pair, recovers a lost grant receipt and saves the chosen team once',{
 skip:process.env.RH_FEATURE_PG_BROWSER_TEST!=='1'
},async()=>{
 const {chromium}=createRequire(import.meta.url)(process.env.RH_PLAYWRIGHT||'playwright');
 const dir=process.env.RH_FEATURE_UI_EVIDENCE||'.tmp/assignment';
 fs.mkdirSync(dir,{recursive:true});
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const context=await browser.newContext({viewport:{width:1440,height:940},recordVideo:{dir}});
 const p=await context.newPage();
 const errors=[],writes=[],btn=name=>p.getByRole('button',{name,exact:true});
 p.setDefaultTimeout(7000);
 p.on('pageerror',e=>errors.push(e.message));
 const shot=async name=>{await p.waitForTimeout(220);await p.screenshot({path:dir+'/'+name+'.png'});};
 try{
  await withFeatureFlowFixture(async f=>{
   const {tx,scope,admin,owner}=f;
   const {tenantId,studyGroupId,researchProjectId}=scope;
   // The page and the assertions share one rollback transaction. Each request
   // resets its transaction-local study context, so they must not interleave.
   const {setupDescriptiveTool}=await import('./statistical-access-fixture.mjs');
   await setupDescriptiveTool(tx,tenantId,admin.accountId);
   const controller=await featureController(f);
   let tail=Promise.resolve();
   function inFixture(fn){
    const result=tail.then(fn);
    tail=result.catch(()=>{});
    return result;
   }
   const call=(...args)=>inFixture(()=>controller(...args));
   const api=createGovernanceUsers({transact:(_actor,fn)=>inFixture(()=>fn(tx))});
   const member=await tx.studyGroupMembership.findFirstOrThrow({where:{tenantId,studyGroupId,accountId:owner.accountId}});
   const role=await tx.permissionRole.create({data:{tenantId,name:'合成权限回归',key:randomUUID(),
    dataScope:'group',menuPermissions:['knowledge'],buttonPermissions:['artifact.read']}});
   await tx.studyGroupMembership.update({where:{id:member.id},data:{roleId:role.id}});
   // Reproduce the observed four-visit study's personnel gap, without editing its records.
   await tx.agentAccess.create({data:{tenantId,agentId:tenantId+'-kb-research',scopeKey:admin.accountId,accountId:admin.accountId}});
   const membership=status=>inFixture(()=>tx.researchProjectMembership.updateMany({where:{...scope,accountId:owner.accountId},data:{status}}));
   await membership('disabled');
   const initial=await call(admin,'featurePeople');
   assert.equal(initial.collectors.length,1);
   assert.deepEqual(initial.collectors,initial.reviewers);
   let receipts=0,failed=false;
   const prefix='/api/research-studies/'+f.studyId+'/';
   await context.route('**/api/**',async r=>{
    const req=r.request(),url=new URL(req.url()),q=Object.fromEntries(url.searchParams);
    const path=url.pathname.slice(prefix.length);
    if(url.pathname==='/api/auth/me')return r.fulfill({json:{...admin,displayName:'合成负责人',username:'admin',tenantName:'合成核对',
     studyGroups:[{id:studyGroupId,name:'验证组',researchProjects:[{id:researchProjectId,name:'三模态研究'}]}]}});
    if(url.pathname==='/api/auth/renew')return r.fulfill({json:{ok:true,expiresAt:Date.now()+120000}});
    const write=req.method()==='POST';
    if(write)writes.push(url.pathname.split('/').pop());
    try{
     if(url.pathname==='/api/governance-users/studies'&&!write)return r.fulfill({json:await api.studies(admin)});
     if(url.pathname==='/api/governance-users/studies/'+researchProjectId+'/members'&&!write)
      return r.fulfill({json:await api.members(admin,q.studyGroupId,researchProjectId)});
     if(url.pathname==='/api/governance-users/studies/'+researchProjectId+'/feature-access'){
      const result=await api.featureAccess(admin,researchProjectId,write?req.postDataJSON():q,write);
      if(write)return r.abort('failed');
      if(q.requestKey&&result.receipt)receipts++;
      return r.fulfill({json:result});
     }
     const release=path.match(/^protocols\/([^/]+)\/release$/);
     const method=release?'protocolRelease':({'configuration':'configuration','feature-personnel':'featurePeople',protocols:'createProtocol'})[path];
     if(url.pathname.startsWith(prefix)&&method){
      if(failed&&method==='featurePeople')return r.fulfill({status:503,json:{}});
      const json=await call(admin,method,req.postDataJSON()??undefined,q,req.headers().origin,release?.[1]);
      return r.fulfill({json});
     }
     return r.fulfill({status:403,json:{}});
    }catch(e){errors.push(e.message);return r.fulfill({status:500,json:{}});}
   });
   await p.goto('http://127.0.0.1:19501/pages/s11/?formalPreparation=1&studyId='+encodeURIComponent(f.studyId));
   await btn('采集分工').click();
   const panel=p.locator('#prep-personnel');
   await panel.getByText(/不在有效成员名单/).waitFor();
   assert.equal(await btn('补齐权限').count(),0);
   assert.equal(await btn('采用分工').count(),0);
   assert.doesNotMatch(await panel.innerText(),/合成采集研究者/);
   const hash=new URL(await panel.getByRole('link').getAttribute('href'),'http://127.0.0.1:19501').hash;
   assert.equal(new URLSearchParams(hash.slice(1)).get('researchProjectId'),researchProjectId);
   await shot('00-inactive');
   const popup=context.waitForEvent('page');
   await panel.getByRole('link').click();
   const members=await popup;
   const selection=members.getByLabel('研究',{exact:true}).first();
   await selection.waitFor({timeout:8000});
   assert.equal(await selection.inputValue(),studyGroupId+'|'+researchProjectId);
   await members.getByText('多模态采集授权',{exact:true}).waitFor();
   await members.screenshot({path:dir+'/00-members.png'});
   await members.close();
   await membership('active');
   await p.evaluate(()=>window.dispatchEvent(new Event('focus')));
   await btn('补齐权限').waitFor();
   assert.equal(await panel.locator('select').count(),0);
   await shot('01-gap');
   await btn('新建方案草稿').click();
   await p.getByLabel('方案名称',{exact:true}).fill('合成研究人员配置复测');
   await btn('安排访视与量表').click();
   await btn('添加访视').click();
   const box=p.locator('.ep-analysis');
   await box.locator('summary').first().click();
   await box.getByLabel('指定统计基线').selectOption('V1');
   await btn('添加访视').click();
   await box.getByLabel('合成研究 · 三模态配对复测').selectOption('V2');
   await btn('安排采集与审批').click();
   await btn('填入合成校准参数').click();
   await btn('补齐权限').click();
   const dialog=p.getByRole('dialog');
   assert.match(await dialog.innerText(),/当前及以后/);
   await dialog.getByLabel('变更原因').fill('合成课题采集、提取与分析验收');
   await btn('确认补齐权限').click();
   await btn('采用分工').waitFor();
   assert.equal(receipts,1);
   assert.match(await panel.innerText(),/已补齐课题组权限/);
   await btn('开通统计工具').click();
   assert.match(await dialog.innerText(),/本租户内所有已获分析权限/);
   await dialog.getByLabel('变更原因').fill('合成研究统计使用授权');
   await btn('确认开通统计工具').click();
   await panel.getByText('已开通描述统计工具。',{exact:true}).waitFor();
   assert.equal(receipts,2);
   assert.equal(await panel.getByText(/审批权限已核对/).count(),0);
   await shot('02-recovered');
   await p.setViewportSize({width:320,height:875});
   await btn('采集分工').click();
   await shot('02-mobile');
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await p.setViewportSize({width:1440,height:940});
   await btn('采用分工').click();
   await panel.getByText(/审批权限已核对/).waitFor();
   failed=true;
   await btn('重新核对人员').click();
   await panel.getByText('人员核对失败').waitFor();
   assert.equal(await panel.getByText(/审批权限已核对/).count(),0);
   failed=false;
   await btn('重新核对人员').click();
   await panel.getByText(/审批权限已核对/).waitFor();
   await shot('03-assigned');
   const saved=p.waitForResponse(r=>r.url().endsWith('/protocols')&&r.request().method()==='POST');
   await btn('保存方案草稿').click();
   const result=await saved;
   assert.equal(result.status(),200);
   await panel.getByText(/审批权限已核对/).waitFor();
   const cfg=await call(admin,'configuration');
   const setup=getFeatureSetup(cfg.protocols.find(x=>x.status==='draft').visitPlans);
   assert.equal(setup.collectorId,owner.accountId);
   assert.equal(setup.reviewerId,admin.accountId);
   assert(setup.variables.tongue.conditions.deviceId);
   assert.equal(await inFixture(()=>tx.auditLog.count({where:{...scope,action:'researchhub.feature_access',target:owner.accountId}})),2);
   assert.deepEqual(writes,['feature-access','feature-access','protocols']);
   assert.deepEqual(errors,[]);
   await shot('04-saved');
   await membership('disabled');
   await btn('重新核对人员').click();
   await panel.getByText(/不在有效成员名单/).waitFor();
   assert.equal(await panel.getByText(/审批权限已核对/).count(),0);
   assert.equal(await btn('补齐权限').count(),0);
   assert.equal(await btn('采用分工').count(),0);
   assert.deepEqual(writes,['feature-access','feature-access','protocols']);
   assert.deepEqual(errors,[]);
   await context.close();
  },{fixedPair:true,preflight:true});
 }catch(e){
  console.log(errors,writes);
  if(!p.isClosed()){await shot('failed');console.log((await p.locator('body').innerText()).slice(0,440));}
  throw e;
 }finally{await browser.close();}
});
