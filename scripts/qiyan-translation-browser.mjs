// Browser-only, with a synthetic fixed source and no model or production writes.
import {mkdirSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {buildArticleEvidencePack} from '../server/hub-sources/article-evidence.mjs';
import {articleSelectionOptions} from '../server/hub-sources/article-excerpts.mjs';
import {TRANSLATION_POLICY} from './article-translation.mjs';
import {parseArticleResponse} from './article-response-policy.mjs';
const pw=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const root='http://127.0.0.1:19501',out=process.env.RH_TRANSLATION_EVIDENCE||'.tmp/p1-translation';
mkdirSync(out,{recursive:true});
const user={accountId:'researcher',tenantId:'t',username:'synthetic',displayName:'合成验收',authVersion:1,
 studyGroups:[{id:'g',name:'合成研究组',researchProjects:[{id:'p',name:'合成研究'}]}]};
const question='逐段翻译结果与表 2 脚注';
const body='There was no significant difference (95% CI −2.1 to 3.3 mm).';
const item={id:'pmc-PMC99001001',articleVersion:'PMC99001001.1',rawSha256:'a'.repeat(64),reviewVersion:'1',title:'Synthetic experiment',
 abstract:'Synthetic result.',abstractDisplayVersion:'1',abstractAiReviewVersion:'1',bodyDisplayVersion:'1',bodyAiReviewVersion:'1',
 tableDisplayVersion:'1',tableAiReviewVersion:'1',body,tables:[{id:'t2',label:'Table 2',rows:[['Arm','Value'],['A','2']],footnote:'The threshold was 2 mg.'}]};
const reading={blocks:[{type:'section',title:'Results',children:[{type:'p',id:'p1',text:body}]}]};
const pack=buildArticleEvidencePack(item,reading,articleSelectionOptions(question));
const {text,validation}=parseArticleResponse(JSON.stringify({translations:[
 {id:'s1',text:'差异无统计学意义（⟦A⟧置信区间 ⟦B⟧ 至 ⟦C⟧ ⟦D⟧）。'},{id:'s2',text:'阈值为 ⟦E⟧ ⟦F⟧。'}
]}),pack,{policy:TRANSLATION_POLICY});
const article={title:item.title,binding:pack.binding,execution:{canStart:true},evidence:pack,packHash:pack.packHash,
 coverage:pack.coverage,omissions:pack.omissions,existingSessionId:'conversation'};
const messages=[{id:'ask',role:'user',content:question},{id:'reply',role:'assistant',content:text,
 meta:{sourceStatus:'current',provenance:{articleResponseValidation:validation,articleEvidence:pack}}}];
const browser=await (pw.chromium??pw.default.chromium).launch({headless:true,channel:'chrome'});
const report=[];
try{
 for(const width of [1440,390,720]){
  const height=width===720?510:900;
  const ctx=await browser.newContext({viewport:{width,height},recordVideo:{dir:out,size:{width,height}}});
  const page=await ctx.newPage(),errors=[],writes=[];let restricted=false;
  page.setDefaultTimeout(7500);
  page.on('pageerror',e=>errors.push(e.message));
  await ctx.route('**/*',route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin!==root)return route.abort();
   if(!url.pathname.startsWith('/api/'))return route.continue();
   const path=url.pathname.slice(4),send=json=>route.fulfill({json});
   if(path==='/auth/me')return send(user);
   if(path==='/auth/renew')return send({ok:true,expiresAt:Date.now()+43200000});
   if(path.endsWith('/history/search'))return send({items:[],hasMore:false,page:1});
   if(req.method()!=='GET'){writes.push(path);return route.abort();}
   if(path==='/agents')return send([{id:'agent',type:'research'}]);
   if(path==='/knowledge/ai-status')return send({enabled:true,quota:{blocked:false}});
   if(path.endsWith('/article-context/'+item.id))return restricted?route.fulfill({status:403,json:{message:'原文授权已变更。'}}):send(article);
   if(path==='/sessions/conversation/knowledge-state')return send({messages,jobs:[],articleContext:article});
   return send({items:[],recent:[]});
  });
  try{
   await page.goto(root+'/pages/ai01/?articleId='+item.id+'&articleSessionId=conversation&studyGroupId=g&researchProjectId=p');
   const answer=page.locator('.thread .hub-agent-answer').last();
   for(let attempt=0;attempt<2;attempt++){
    await answer.waitFor();
    const text=await answer.innerText();
    for(const s of [body,'差异无统计学意义','−2.1 至 3.3 mm','Table 2','阈值为 2 mg'])assert(text.includes(s),s);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    if(!attempt)await page.reload();
   }
   await page.screenshot({path:out+'/'+width+'-read.png'});
   await page.getByRole('button',{name:'查看引用依据'}).click();
   const fragments=page.locator('[data-referenced=true]');
   await fragments.first().waitFor({state:'attached'});assert.equal(await fragments.count(),2);
   assert((await fragments.last().textContent()).includes('表格脚注'));
   await page.screenshot({path:out+'/'+width+'-origin.png'});
   restricted=true;await page.reload();
   await page.locator('.thread [role=alert]').first().waitFor();
   assert.equal(await answer.count(),0);assert(!(await page.locator('body').innerText()).includes('2 mg'));
   assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
   report.push({width,height,paired:2,afterRevocation:0,writes,errors});
  }catch(e){
   await page.screenshot({path:out+'/'+width+'-failure.png'});throw e;
  }finally{await ctx.close()}
 }
}finally{await browser.close();writeFileSync(out+'/results.json',JSON.stringify(report,null,2));console.log(report)}
