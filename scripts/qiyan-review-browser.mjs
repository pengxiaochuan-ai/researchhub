// Exercise the compiled AI01 page against synthetic API fixtures. Never contacts a model or patient service.
import {mkdirSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {projectProof,projectAudit} from '../server/governance-audit/contract.mjs';
import {researchQuestion} from '../server/ai-agent/research-question.mjs';
import {runResearchReview} from '../server/ai-agent/research-review.mjs';
const pw=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const measures=process.argv.includes('--measures');
const root='http://127.0.0.1:19501',out=measures?'.tmp/research-review/measures':'.tmp/research-review/browser';
mkdirSync(out,{recursive:true});
const question=measures?'国内外关于肝郁气滞证的客观化研究发展到什么程度了？':'最新的针灸 领域 关于治疗抑郁症有那些方案';
const plan=researchQuestion(question);
const excerpt=measures?'Blood metabolomics was assessed in patients with liver qi stagnation syndrome.':'Participants were assigned to electroacupuncture or sham acupuncture. Electroacupuncture was delivered at 5 Hz twice weekly.';
const source={id:'MED-synthetic',date:plan.asOf,title:measures?'Metabolomics study of liver qi stagnation syndrome (synthetic example)':'Electroacupuncture for depression: randomized controlled trial (synthetic example)',coverage:'abstract',text:excerpt,url:'https://example.org/research',index:'europepmc'};
const result=await runResearchReview({taskPlan:{plan,frozen:false},networkEnabled:true,query:question,tokenBudget:24576,
 authorize:async()=>true,authorizeNetwork:async()=>true,recordUsage:()=>{},
 search:async()=>({sources:[source],receipts:[{index:'europepmc',status:'complete',returned:1,total:1,queries:['synthetic query'],retrievedAt:new Date().toISOString()}]}),
 synthesize:async()=>({text:JSON.stringify({items:[{id:'W1',summary:'本合成示例比较电针与假针。',quote:measures?excerpt:excerpt.split('. ')[0]+'.'}]}),runtimeEvidence:{}})});
const user={accountId:'researcher',tenantId:'t',username:'synthetic',displayName:'合成验收',studyGroups:[{id:'g',name:'合成研究组',researchProjects:[{id:'p',name:'合成研究'}]}]};
const local={id:'u',role:'user',content:question,meta:{reviewOffer:{evidenceFocus:plan.evidenceFocus,topic:plan.topic,scope:plan.indexes,terms:plan.terms,date:plan.date}}};
const message={id:'a',role:'assistant',content:result.text,meta:{sourceStatus:'snapshot',provenance:{webOutput:{...result.validation,version:'a'.repeat(64)},webEvidence:{sources:result.sources,tools:[]}}}};
const browser=await (pw.chromium??pw.default.chromium).launch({headless:true,channel:'chrome'});
const metrics=[];
try{
for(const width of [1440,390]){
 const ctx=await browser.newContext({viewport:{width,height:900},recordVideo:{dir:out, size:{width,height:900}}});
 const page=await ctx.newPage(),requests=[],posts=[],errors=[];
 page.setDefaultTimeout(5000);
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());
  if(u.origin!==root)return route.abort();
  if(!u.pathname.startsWith('/api/'))return route.continue();
  const path=u.pathname.slice(4);
  requests.push(req.method()+' '+path);
  const json=value=>route.fulfill({json:value});
  if(path==='/auth/me')return json(user);
  if(path==='/auth/renew')return json({ok:true,expiresAt:Date.now()+43200000});
  if(path==='/agents')return json([{id:'agent',type:'research'}]);
  if(path==='/knowledge/ai-status')return json({enabled:true});
  if(path==='/sessions/s/knowledge-state')return json({hubContext:{sessionId:'s',kind:'hub'},
   messages:posts.length===2?[{...local,meta:{}},{id:'q',role:'user',content:question,meta:{hubCommand:{networkIntent:{enabled:true}}}},{...message,meta:{...message.meta,reviewPlanAllowed:width===1440}}]:posts.length?[local]:[],
   jobs:posts.length?[{id:'failed',userMessageId:'u',status:'failed',errorCode:'KNOWLEDGE_CHAT_FAILED',errorMessage:'HUB_TOPIC_EMPTY'}]:[]});
  if(path==='/sessions/s/commands'){
   if(req.method()==='POST'){
    posts.push(req.postDataJSON());return json({id:'cmd-'+posts.length,status:'queued',requestKey:posts.at(-1).requestKey});
   }
   return json({items:posts.map((post,i)=>({id:'cmd-'+(i+1),status:'completed',version:1,requestKey:post.requestKey}))});
  }
  if(req.method()!=='GET')errors.push('unexpected '+path);
  return json({items:[],sessions:[],recent:[]});
 });
 try{
  await page.goto(root+'/pages/ai01/?sessionId=s');
  const input=page.getByLabel('研究问题',{exact:true});
  await input.fill(question);
  await page.getByRole('button',{name:'发送',exact:true}).click();
  const btn=page.getByRole('button',{name:'仅本次检索公开资料'});
  await btn.waitFor();
  assert.equal(posts.length,1);assert.equal(posts[0].text,question);assert.equal(posts[0].networkIntent.enabled,false);
  assert(await btn.evaluate(el=>{
   const b=el.getBoundingClientRect(),panel=el.closest('.thread').getBoundingClientRect();
   return b.top>=panel.top&&b.bottom<=panel.bottom&&el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
  }),'first action visible without scrolling inside the answer');
  await page.screenshot({path:out+'/offer-'+width+'.png'});
  await btn.click();
  const panel=page.getByRole('region',{name:'文献比较与来源'});
  await panel.waitFor();
  assert.equal(posts.length,2);assert.equal(posts[1].text,question);assert.equal(posts[1].networkIntent.enabled,true);
  assert.notEqual(posts[0].requestKey,posts[1].requestKey);
  assert.equal(await page.getByRole('button',{name:'智能搜索'}).getAttribute('aria-pressed'),'false');
  assert.equal(await panel.locator('a').getAttribute('href'),source.url);
  await panel.getByText('核对原文与研究条件').click();
  const original=panel.getByText(measures?/Blood metabolomics/:/5 Hz/).first();
  await original.waitFor();
  if(measures){
   await panel.getByText(/摘要提及代谢组学/).waitFor();
   assert.equal(await panel.getByText('形成课题草稿').count(),0);
   assert(!(await panel.innerText()).includes('比较干预'));
  }else await panel.getByText('形成课题草稿').waitFor();
  assert.equal(await panel.getByText('核对方案依据').count(),!measures&&width===1440?1:0);
  await panel.locator('a').evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
  await panel.locator('a').click({trial:true});
  await page.screenshot({path:out+'/result-'+width+'.png'});
  await original.click({trial:true});
  await page.screenshot({path:out+'/quote-'+width+'.png'});
  if(!measures)await panel.getByText('形成课题草稿').click({trial:true});
  const sizes=await panel.evaluate(el=>({panel:el.offsetWidth,overflow:el.scrollWidth-el.clientWidth,page:document.documentElement.scrollWidth}));
  assert(sizes.panel>100&&sizes.overflow<=2&&sizes.page<=width+1);
  await page.reload();await panel.waitFor();
  assert.equal(await btn.count(),0);assert.equal(posts.length,2);
  assert.deepEqual(errors,[]);
  metrics.push({width,...sizes,posts:posts.length,publicCommands:posts.filter(p=>p.networkIntent.enabled).length});
 }catch(e){console.error(requests.slice(-14),errors,(await page.locator('body').innerText()).slice(-450));throw e;}
 finally{await ctx.close();await page.video().saveAs(out+'/capture-'+width+'.webm');}
}
const admin=await browser.newContext({viewport:{width:1440,height:900},recordVideo:{dir:out}});
const auditPage=await admin.newPage(),auditErrors=[];
auditPage.setDefaultTimeout(5000);
try{
 const log={id:'receipt',action:'hub.review.retrieval',createdAt:Date.now(),target:'synthetic-job'};
 const entry=projectAudit(log,'合成研究者');
 const evidence=projectProof(log,{kind:'review',row:{records:2,abstracts:1,status:'partial'}});
 auditPage.on('pageerror',e=>auditErrors.push(e.message));
 await auditPage.route('**/*',route=>{
  const url=new URL(route.request().url()),path=url.pathname;
  if(url.origin!==root)return route.abort();
  if(!path.startsWith('/api/'))return route.continue();
  const json=value=>route.fulfill({json:value});
  if(path==='/api/auth/me')return json({...user,role:'tenant_admin',isTenantAdmin:true});
  if(path==='/api/auth/renew')return json({ok:true,expiresAt:Date.now()+43200000});
  if(path==='/api/governance-audit')return json({items:[entry],total:1,skip:0,take:20,actionOptions:[{label:entry.actionLabel,value:log.action}]});
  if(path==='/api/governance-audit/receipt')return json({...entry,evidence,navigation:null});
  return json({items:[]});
 });
 await auditPage.goto(root+'/pages/g04/');
 await auditPage.getByRole('button',{name:'查看详情'}).click();
 await auditPage.getByText('可供综合的摘要').waitFor();
 assert(!(await auditPage.locator('body').innerText()).includes(question));
 assert.deepEqual(auditErrors,[]);
 await auditPage.screenshot({path:out+'/audit.png'});
 metrics.push({admin:true,stageOnly:true});
}finally{await admin.close();await auditPage.video().saveAs(out+'/admin.webm');}
}finally{await browser.close();}
writeFileSync(out+'/metrics.json',JSON.stringify({synthetic:true,metrics},null,2));
console.log(metrics);
