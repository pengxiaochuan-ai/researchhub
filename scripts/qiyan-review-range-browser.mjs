// Controlled browser regression on the existing Hub. No external requests or chargeable calls.
import {mkdirSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {reviewRoute} from '../server/ai-agent/research-review-route.mjs';
import {reviewRange} from '../server/ai-agent/review-range.mjs';
import {runResearchReview} from '../server/ai-agent/research-review.mjs';
const pw=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const root='http://127.0.0.1:19501',out=process.env.RH_RANGE_EVIDENCE||'.tmp/range-review';
mkdirSync(out,{recursive:true});
const q='只查 PubMed 中近一年针灸治疗抑郁症的5篇随机对照试验',f='把检索范围从近一年扩大到近三年，其他条件不变';
const select=(text,previous)=>reviewRoute({text,previous,networkIntent:{schema:'hub-network-intent.v1',enabled:true},asOf:'2026-12-24',skillKey:'search'});
const previous={...select(q),jobId:'parent'},now=select(f,previous);
const quote='Participants were assigned to acupuncture or usual care.';
const source=id=>({id,pmid:id,url:'https://example.org/'+id,text:quote+(id==='1'?' The group improved more than the comparison group.':' The primary outcome showed no significant difference between groups.'),title:'Acupuncture for depression: randomized controlled trial (synthetic '+id+')',date:id==='1'?'2026-01-01':'2024-01-01',coverage:'abstract',index:'pubmed'});
const messages=[];
let prior;
for(const [id,query,taskPlan,sources] of [['old',q,previous.taskPlan,[source('1')]],['new',f,now.taskPlan,[source('1'),source('2')]]]){
 const result=await runResearchReview({taskPlan,networkEnabled:true,query,tokenBudget:24576,authorize:async()=>true,authorizeNetwork:async()=>true,recordUsage:()=>{},search:async()=>({sources,receipts:[{index:'pubmed',status:'complete',returned:sources.length,total:sources.length,design:'rct',queries:['synthetic query'],retrievedAt:'2026-12-24T12:00:00Z'}]}),synthesize:async()=>({text:JSON.stringify({items:[{id:'W1',summary:'合成示例比较针刺与常规照护。',quote}],hypothesis:{ids:['W1'],text:id==='old'?'针刺与常规照护相比效果如何？':'针刺与常规照护的效果能否持续？'}}),runtimeEvidence:{}})});
 const current={plan:taskPlan.plan,sources:result.sources,review:result.validation.review};
 messages.push({id:'u'+id,role:'user',content:query,meta:{hubCommand:{networkIntent:{enabled:true}}}},{id:'a'+id,role:'assistant',content:result.text,meta:{sourceStatus:'snapshot',reviewRange:reviewRange(current,prior),provenance:{webOutput:{...result.validation,version:(id==='new'?'a':'b').repeat(64)},webEvidence:{sources:result.sources,tools:[]}}}});
 prior=current;
}
const query='基于原集合生成小型叙述性综述，保留方向不一致的研究';
const {taskPlan}=select(query,{...now,jobId:'expanded'});
assert(taskPlan.frozen);
const proposal={items:[{id:'W2',key:'W2.2',summary:'主要结局未见显著组间差异。'},{id:'W1',key:'W1.2',summary:'研究组比对照组改善更多。'}],comparison:'报告结果不一致，需核对评估时点和主要结局是否可比。'};
const narrative=await runResearchReview({taskPlan,networkEnabled:false,query,tokenBudget:24576,sources:prior.sources,
 previous:{selectedIds:['W1','W2']},authorize:async()=>true,authorizeNetwork:async()=>assert.fail('unexpected network'),recordUsage:()=>{},
 search:async()=>assert.fail('unexpected search'),synthesize:async()=>({text:JSON.stringify(proposal),runtimeEvidence:{}})});
messages.push({id:'u3',role:'user',content:query},{id:'a3',role:'assistant',content:narrative.text,meta:{sourceStatus:'snapshot',
 provenance:{webOutput:{...narrative.validation,version:'c'.repeat(64)},webEvidence:{sources:prior.sources,tools:[]}}}});
const user={accountId:'researcher',tenantId:'t',username:'synthetic',displayName:'合成验收',authVersion:1,studyGroups:[{id:'g',name:'合成研究组',researchProjects:[{id:'p',name:'合成研究'}]}]};
const browser=await (pw.chromium??pw.default.chromium).launch({headless:true,channel:'chrome'}),metrics=[];
try{
for(const width of [1440,390,720]){
 const height=width===720?470:900;
 const ctx=await browser.newContext({viewport:{width,height},recordVideo:{dir:out,size:{width,height}}});
 const page=await ctx.newPage(),writes=[],errors=[];
 page.setDefaultTimeout(6000);
 page.on('pageerror',e=>errors.push(e.message));
 await ctx.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());
  if(u.origin!==root)return route.abort();
  if(!u.pathname.startsWith('/api/'))return route.continue();
  const path=u.pathname.slice(4),json=value=>route.fulfill({json:value});
  if(path==='/auth/me')return json(user);
  if(path==='/auth/renew')return json({ok:true,expiresAt:Date.now()+43200000});
  if(path.endsWith('/history/search'))return json({items:[{id:'s',kind:'hub',title:q,updatedAt:new Date().toISOString(),studyGroupId:'g',researchProjectId:'p'}],hasMore:false,page:1});
  if(req.method()!=='GET'){writes.push(path);return route.abort();}
  if(path==='/agents')return json([{id:'agent',type:'research'}]);
  if(path==='/knowledge/ai-status')return json({enabled:true,quota:{blocked:false}});
  if(path==='/sessions/s/knowledge-state')return json({hubContext:{sessionId:'s',kind:'hub'},messages,jobs:[]});
  return json({items:[],sessions:[],recent:[]});
 });
 try{
  await page.goto(root+'/pages/ai01/?sessionId=s');
  for(let i=0;i<2;i++){
   const panel=page.getByRole('region',{name:'文献比较与来源'});
   await panel.last().waitFor();
   assert.equal(await panel.count(),3);
   const synthesis=panel.last(),expanded=panel.nth(1);
   await synthesis.getByText('本批观察与原文',{exact:true}).waitFor();
   assert((await synthesis.innerText()).includes('主要结局未见显著组间差异。'));
   assert.equal(await synthesis.getByText('形成课题草稿').count(),0);
   await synthesis.getByText('核对原文与研究条件').last().click();
   const original=synthesis.getByText('The primary outcome showed no significant difference between groups.',{exact:true});
   await original.waitFor();
   if(!i){
    await original.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await page.screenshot({path:out+'/narrative-'+width+'.png'});
   }
   const details=expanded.getByText('检索范围与未读记录');
   if(!await details.evaluate(el=>el.closest('details').open))await details.click();
   const matched=expanded.getByText(/本批新见 1 条/);
   await matched.waitFor();
   await matched.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
   const t=await expanded.innerText();
   assert(t.includes('上次 2025-12-24 至 2026-12-24 · PubMed · 随机对照试验 · 至多 5 条'));
   assert(t.includes('本次 2023-12-24 至 2026-12-24 · PubMed · 随机对照试验 · 至多 5 条'));
   assert(t.includes('本批新见 1 条（W2），与上批重复 1 条（W1）'));
   assert((await page.evaluate(()=>document.documentElement.scrollWidth))<=width+1);
   const target=expanded.getByText('对照两次待验证的研究设想与依据',{exact:true});
   await target.click();
   const ideas=target.locator('..');
   await ideas.getByText('上次',{exact:true}).waitFor();
   assert((await ideas.innerText()).includes('针刺与常规照护相比效果如何？'));
   assert((await ideas.innerText()).includes('针刺与常规照护的效果能否持续？'));
   assert.deepEqual(await ideas.locator('a').evaluateAll(nodes=>nodes.map(a=>a.href)),['https://example.org/1','https://example.org/1']);
   assert((await page.evaluate(()=>document.documentElement.scrollWidth))<=width+1);
   for(const link of await ideas.locator('a').all()){
    await link.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await link.click({trial:true});
   }
   await target.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
   if(!i){await page.screenshot({path:out+'/range-'+width+'.png'});await page.reload();}
  }
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  metrics.push({width,revisionCount:2,narrativeQuote:true,reloaded:true,writes,errors});console.log(metrics.at(-1));
 }catch(e){console.log(errors,(await page.locator('body').innerText()).slice(-460));throw e;}
 finally{const v=page.video();await ctx.close();await v.saveAs(out+'/range-'+width+'.webm');await v.delete();}
}
}finally{await browser.close();writeFileSync(out+'/range.json',JSON.stringify(metrics,null,2));}
