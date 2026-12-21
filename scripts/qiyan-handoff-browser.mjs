// Compiled Q01/K01, isolated synthetic API responses. No backend writes or model traffic.
import {mkdirSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const pw=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const root='http://127.0.0.1:19501',out='.tmp/research-review/handoff';
mkdirSync(out,{recursive:true});
const user={accountId:'actor',username:'synthetic',displayName:'合成核对',authVersion:1,tenantId:'t',role:'researcher',
 studyGroups:[{id:'g',name:'合成课题组',role:{menuPermissions:['knowledge','artifacts','workbench'],buttonPermissions:['chat.use','knowledge.edit','artifact.read','artifact.create','artifact.edit']},researchProjects:[{id:'p',name:'合成研究'}]}]};
const values={title:'合成研究起点',question:'合成问题',pico:{p:'模拟人群',i:'模拟干预',c:'',o:''},hubKey:'lingshu-xinyu',researchType:''};
const context={capabilities:{canCreateProject:true,canEdit:true,canCreateStudy:false},creationGroups:[],hubs:[{hubKey:values.hubKey,name:'灵枢心域'}]};
const token='r'.repeat(100),previewHash='c'.repeat(64),quote='合成审核片段，已按题名及 DOI 核对。';
const source={docTitle:'合成文献 A',kbName:'合成库',quote,docId:'doc',chunkId:'chunk',version:1,kbId:'kb',contentHash:'a'.repeat(64),chunkHash:'b'.repeat(64)};
const quota={canStart:true,message:'合成核对'};
const responses={
 '/api/auth/me':user,'/api/auth/renew':user,
 '/api/research-projects/context':context,
 '/api/research-projects/agent-preview':{values,titles:[source.docTitle]},
 '/api/knowledge/bases':[{id:'kb',name:source.kbName,type:'study',studyGroupId:'g',researchProjectId:'p'}],
 '/api/knowledge/bases/kb/tree':[], '/api/knowledge/ai-status':{enabled:true,researchPlans:{enabled:true},quota},
 '/api/agents':[{id:'agent',type:'research'}],'/api/sessions/knowledge':{id:'kbsession'},
 '/api/sessions/kbsession/knowledge-state':{messages:[],jobs:[]},
 '/api/research-plan-drafts/plan':{id:'plan',version:1,title:'合成研究方案候选',stage:'awaiting_pico',sourceStatus:'current',sources:[source],versions:[],quota,sessionId:'kbsession',contentMd:''}
};
const browser=await (pw.chromium??pw.default.chromium).launch({headless:true,channel:'chrome'});
const ctx=await browser.newContext({viewport:{width:1500,height:1030},recordVideo:{dir:out,size:{width:1500,height:1030}},serviceWorkers:'block'});
const page=await ctx.newPage(),errors=[],projects=[],plans=[],submissions=[];
let state='available';
page.setDefaultTimeout(7500);
page.on('pageerror',e=>errors.push(e.message));
await ctx.route('**/*',route=>{
 const request=route.request(),url=new URL(request.url()),path=url.pathname;
 if(url.origin!==root)return route.abort();
 if(!path.startsWith('/api/'))return request.method()==='GET'?route.continue():route.abort();
 let json=responses[path];
 if(path==='/api/research-projects'&&request.method()==='POST'){
  const body=request.postDataJSON();
  projects.push(body);
  json=responses['/api/research-projects/intent']={...context,item:{...values,title:body.title,id:'intent',version:1,study:null},sourceAgentResult:{count:1,titles:[source.docTitle]}};
 }else if(path==='/api/research-plan-drafts/agent-evidence'){
  const body=request.postDataJSON();
  if(body.sessionId!=='kbsession'||body.sourceAgentResult!==token)errors.push('bad selection');
  const intake={state,title:source.docTitle,identifier:'12345678',quote,url:'https://pubmed.ncbi.nlm.nih.gov/12345678/',kbName:source.kbName};
  json=Object.hasOwn(body,'sourceIndex')?(state==='approved'?{previewHash,quotes:[quote]}:{intake}):{papers:[{index:0,title:source.docTitle,available:true}]};
 }else if(path==='/api/research-plan-drafts/agent-literature'&&request.method()==='POST'){
  submissions.push(request.postDataJSON());state='pending';json={state};
 }else if(path==='/api/research-plan-drafts'&&request.method()==='POST'){
  plans.push(request.postDataJSON());json={id:'plan'};
 }
 if(json===undefined){errors.push(request.method()+' '+path);return route.fulfill({status:404,json:{}});}
 return route.fulfill({json});
});
try{
 await page.goto(root+'/pages/q01/?researchCreation=1&sourceAgentResult='+token);
 await page.getByText('已从岐研 AI 带入候选内容，请核对后保存').waitFor();
 const title=page.locator('#research-project-title');
 await page.waitForFunction(()=>document.querySelector('#research-project-title')?.disabled===false);
 assert.equal(await title.inputValue(),values.title);
 assert.equal(await page.locator('#research-project-i').inputValue(),values.pico.i);
 assert.equal(projects.length,0);
 await page.screenshot({path:out+'/q01.png',fullPage:true});
 await title.fill('核对后修订题名');
 await page.getByRole('button',{name:'保存草稿',exact:true}).click();
 await page.waitForURL('**/q01/?researchCreation=1&projectIntentId=intent');
 await page.getByText(/保存时关联 1 条来源/).click();
 await page.getByText(source.docTitle,{exact:true}).waitFor();
 assert.equal(projects.length,1);
 assert.equal(projects[0].title,'核对后修订题名');
 assert.equal(projects[0].sourceAgentResult,token);
 await page.screenshot({path:out+'/q01-saved.png',fullPage:true});
 await page.goto(root+'/pages/k01/?studyGroupId=g&researchProjectId=p&sourceAgentResult='+token);
 const frame=page.frameLocator('iframe[title="知识资料操作区"]');
 const tab=frame.getByText('科研 Agent',{exact:true}).first();
 if(await tab.isVisible())await tab.click();
 await frame.getByText(quote).waitFor();assert.equal(plans.length,0);
 const create=frame.getByRole('button',{name:'核对无误，建立方案草稿'});
 assert(await create.isDisabled());
 await frame.getByRole('button',{name:'提交收录审核'}).click();
 await frame.getByRole('button',{name:'核对审核结果'}).waitFor();
 assert(await create.isDisabled());assert.deepEqual(submissions,[{sessionId:'kbsession',sourceAgentResult:token,sourceIndex:0}]);
 state='approved';
 await frame.getByRole('button',{name:'核对审核结果'}).click();
 await frame.getByText(/已核对当前库的审核片段/).waitFor();
 await page.screenshot({path:out+'/k01.png',fullPage:true});
 await frame.getByRole('button',{name:'核对无误，建立方案草稿'}).click();
 await page.waitForURL('**/q01/?researchPlanId=plan&studyGroupId=g&researchProjectId=p');
 assert.equal(plans.length,1);
 assert.equal(plans[0].sessionId,'kbsession');assert.equal(plans[0].sourceAgentResult,token);
 assert.equal(plans[0].previewHash,previewHash);assert.equal(plans[0].sourceIndex,0);
 assert.deepEqual(errors,[]);
 const metrics={syntheticApis:true,projects:projects.length,plans:plans.length,errors};
 writeFileSync(out+'/checks.json',JSON.stringify(metrics,null,2));console.log(metrics);
} catch(e){console.error(errors,(await page.locator('body').innerText()).slice(-340));throw e;}
finally{await ctx.close();await browser.close();}
