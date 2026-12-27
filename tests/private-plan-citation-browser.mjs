// Uses the existing local Hub, intercepting every API in an isolated synthetic browser.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const {default:{chromium}}=await import(process.env.RH_PLAYWRIGHT?process.env.RH_PLAYWRIGHT+'/index.js':'playwright');
const root='http://127.0.0.1:19501',out='docs/testing/evidence/qiyan-p2-reuse/';
fs.mkdirSync(out,{recursive:true});
const b=await chromium.launch({channel:'chrome',headless:true});
const c=await b.newContext({viewport:{width:1440,height:1100},recordVideo:{dir:out},serviceWorkers:'block'});
const p=await c.newPage(),errors=[],calls=[];
const me={accountId:'author',role:'researcher',isTenantAdmin:false,username:'synthetic',displayName:'合成研究者',authVersion:1,tenantId:'tenant',studyGroups:[{id:'group',name:'课题组',role:{buttonPermissions:['*'],menuPermissions:['*']},researchProjects:[{id:'source',name:'源研究'},{id:'target',name:'目标研究'}]}]};
const plan={id:'plan',title:'合成目标方案',stage:'protocol_draft',version:5,sourceStatus:'current',sources:[],pico:{question:'合成研究',p:'人群',i:'干预',c:'对照',o:'观察'},confirmation:{accountId:'author'},contentMd:'合成研究正文',versions:[],privateReportCount:0};
const fixed={studyGroupId:'group',researchProjectId:'source',assetId:'rhab-0d0b92b8-31de-40aa-9bac-8018101dc318',version:1,title:'合成研究报告',projectName:'源研究',reportVersion:1,expiresAt:new Date(Date.now()+600000).toISOString()};
const part={id:'rf-0001-aaaaaaa',headingPath:['合成'],startLine:2,endLine:2};
const preview={...fixed,...part,quote:'获权的合成片段',purpose:'研究讨论',limitations:'仅作练习',proof:'f'.repeat(64)};
const native={artifactId:'rh-formal-report-synthetic',versionNo:1,status:'released',contentHash:'1'.repeat(64),studyId:'study',studyGroupId:'group',researchProjectId:'source',ownerAccountId:me.accountId,capabilities:{canCreate:true}};
let denied=false,writes=0,registered,approvals=0,withdrawals=0;

p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(5000);
await c.route('**/*',r=>{
 const req=r.request(),u=new URL(req.url()),q=u.pathname;
 if(u.origin!==root)return r.abort();
 if(!q.startsWith('/api/'))return req.method()==='GET'?r.continue():r.abort();
 calls.push([req.method(),q]);
 const json=(x,status=200)=>r.fulfill({json:x,status});
 if(q.endsWith('/material-ai-status')){
  assert.equal(u.search,'?studyId=study&version=1');
  return json({studyId:'study',material:{state:withdrawals?'revoked':approvals?'approved':'pending',revision:approvals+withdrawals,version:1,reportId:native.artifactId,canApprove:!approvals,canRevoke:approvals===1&&!withdrawals,eventId:approvals?'rhmabe-synthetic':undefined}});
 }
 if(q.endsWith('/material-ai-approvals')){
  assert.equal(req.postDataJSON().expectedRevision,0);
  assert.equal(req.postDataJSON().version,1);
  approvals++;
  return r.abort();
 }
 if(q.endsWith('/rhmabe-synthetic/revocations')){
  assert.equal(req.postDataJSON().expectedRevision,1);
  withdrawals++;
  return json({decision:'revoke'});
 }
 if(q==='/api/auth/me')return json(me);
 if(q==='/api/auth/renew')return json({ok:true,expiresAt:Date.now()+3600000});
 if(q==='/api/research-assets/report-sources/'+native.artifactId){
  return json({reportId:native.artifactId,studyId:'study',contentHash:native.contentHash,reportTitle:fixed.title,reportVersion:1,existing:registered});
 }
 if(q==='/api/research-assets/report-sources/'+native.artifactId+'/registrations'){
  const input=req.postDataJSON();assert.equal(input.privateCitation,true);assert(!input.discoveryRecipients);
  registered={privateCitation:true,assetId:fixed.assetId,version:1,revision:1,workingState:'draft',status:'committed',operation:'created',metadata:input};
  return json(registered);
 }
 if(q==='/api/research-plan-drafts/plan')return json(plan);
 if(q.startsWith('/api/research-plan-drafts/plan/private-report-')){
  assert.equal(req.headers()['x-research-project-id'],'target');
  const input=req.postDataJSON();
  if(denied)return json({message:'许可失效，请核对原报告。'},409);
  if(q.endsWith('/private-report-citations')){
   assert.equal(input.selection.fragmentId,part.id);assert.equal(input.proof,preview.proof);
   assert(!req.postData().includes(preview.quote));assert.equal(++writes,1);
   plan.privateReportCount++;plan.version++;
   return json(plan);
  }
  if(input.savedIndex===0||input.selection.fragmentId)return json(preview);
  if(input.selection.assetId)return json({...fixed,parts:[part]});
  return json({options:[fixed]});
 }
 return json({},404);
});
const click=async name=>p.getByRole('button',{name,exact:true}).click();
try{
 await p.goto(root+'/pages/q01/?researchPlanId=plan&studyGroupId=group&researchProjectId=target');
 await click('引用本人其他研究的报告');
 await p.getByRole('combobox',{name:/已审核报告/}).selectOption(fixed.assetId);
 await p.getByRole('combobox',{name:/引用片段/}).selectOption(part.id);
 await p.getByText(preview.quote).waitFor();
 await click('引用到当前方案');await p.keyboard.press('Escape');
 assert.equal(writes,0);
 await click('引用到当前方案');await click('保存引用');
 await p.getByRole('button',{name:'核对已引用报告片段 1'}).waitFor();
 await p.reload();await click('核对已引用报告片段 1');
 await p.getByText(preview.quote).waitFor();
 assert.equal(await p.locator('#rp-protocol').inputValue(),plan.contentMd);
 await p.screenshot({path:out+'plan.png',fullPage:true});
 denied=true;await p.reload();await click('核对已引用报告片段 1');
 await p.getByText('许可失效，请核对原报告。').waitFor();assert.equal(await p.getByText(preview.quote).count(),0);
 await p.screenshot({path:out+'denied.png',fullPage:true});
 // Check the registration and independent review dialogs in isolation on the
 // same local Vite page, with synthetic owner and reviewer props.
 await p.evaluate(async ({user,report})=>{
  const deps=performance.getEntriesByType('resource').map(e=>e.name);
  const lib=prefix=>import(deps.find(url=>url.includes('/'+prefix+'.js?')));
  const {default:React}=await lib('react'),dom=await lib('react-dom_client');
  const host=document.body.appendChild(document.createElement('div'));
  host.style.cssText='position:fixed;inset:0;background:#fff;z-index:100;';
  const root=(dom.createRoot??dom.default.createRoot)(host);
  window.showSynthetic=async (name,props)=>{
   const {default:Dialog}=await import('/pages/shared/'+name+'.jsx');
   root.render(React.createElement(Dialog,props));
  };
  await window.showSynthetic('ReportAssetRegistration',{user,report,studyId:'study',scopeKey:'synthetic'});
 },{user:me,report:native});
 await click('登记为科研资产');
 const opt=p.getByRole('checkbox',{name:/仅供本人/});await opt.waitFor();assert(!await opt.isChecked());await opt.check();
 await p.getByLabel('使用目的').fill('合成复用');await p.getByLabel('使用限制').fill('仅限核对');await p.getByLabel('材料使用依据').fill('合成来源');
 await p.screenshot({path:out+'registration.png',fullPage:true});
 await click('登记资产');await p.getByRole('link',{name:'查看已保存的资产'}).waitFor();
 await p.evaluate(({user,report})=>window.showSynthetic('ReportMaterialReview',{user,report}),{user:{...me,accountId:'reviewer'},report:{...native,title:fixed.title}});
 await click('核对 AI 材料用途');
 await click('审核材料用途');
 await p.getByLabel('材料使用依据').fill('普通合成报告，授权范围仅本人');
 await p.getByLabel('依据出处').fill('测试方案');
 await p.getByLabel('审核意见').fill('本版材料已核对');
 await click('批准材料用途');
 await p.getByText('已核对到最新状态，无需重复提交。').waitFor();
 await p.screenshot({path:out+'material-recheck.png'});
 await click('撤销材料许可');
 await p.getByLabel('撤销原因').fill('测试已完成');
 await p.getByRole('dialog').getByRole('button',{name:'撤销材料许可',exact:true}).click();
 await p.getByText(/AI 材料用途 · 已撤销/).waitFor();
 assert.equal(approvals,1);assert.equal(withdrawals,1);
 const options={title:fixed.title,summary:'合成摘要',sourceValid:true,privateCitation:registered.privateCitation,...registered.metadata,recipients:[{accountId:'author',displayName:'合成作者'}]};
 const scope={studyGroupId:'group',researchProjectId:'source'};
 for(const action of ['review','release']){
  const model={open:true,phase:'editing',target:{action,assetId:fixed.assetId,version:1},options,draft:{conclusion:'approved',contentChecked:false,rightsChecked:false,discoveryRecipients:[],ttlDays:1,reason:''}};
  await p.evaluate(props=>window.showSynthetic('ResearchAssetGovernanceDialog',props),{model,scope});
  await p.getByText(/仅限资产作者本人/).waitFor();
  await p.getByText(/使用目的.*合成复用/).waitFor();await p.getByText(/使用限制.*仅限核对/).waitFor();
  if(action==='release')await p.getByRole('checkbox',{name:'合成作者'}).waitFor();
  await p.screenshot({path:out+action+'.png',fullPage:true});
 }
 assert.equal(writes,1);assert.deepEqual(errors,[]);
 console.log('PASS synthetic Chrome citation, cancellation, reopen and revocation',writes);
}catch(e){process.exitCode=1;console.error(e.message.slice(0,220),errors,(await p.locator('body').innerText()).slice(-390));}
finally{fs.writeFileSync(out+'result.json',JSON.stringify({syntheticApi:true,passed:!process.exitCode,calls,writes,errors},null,2));await c.close();await b.close();}
