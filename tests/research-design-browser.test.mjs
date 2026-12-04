import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import pw from '/Users/mac/aisciencesys/app/node_modules/.pnpm/playwright@1.63.0/node_modules/playwright/index.js';
import {acceptDesignOutput} from '../server/ai-agent/research-design.mjs';
const base='http://127.0.0.1:19501',out='.tmp/research-design-skill-20261204/browser';mkdirSync(out,{recursive:true});
test('existing Agent answer preserves layout and exposes only verified fixed method links',async()=>{
 const browser=await pw.chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'}),errors=[],checks=[];
 try{for(const width of [1440,390]){
  const context=await browser.newContext({viewport:{width,height:1000},recordVideo:{dir:out}}),page=await context.newPage();let restricted=false,writes=0;
  const accepted=acceptDesignOutput(JSON.stringify({summary:'合成研究设计咨询：可随机分配时考虑随机干预比较，否则需明确观察性设计的混杂限制。',options:[{designId:'randomized',fit:'主动分配干预可行，且有符合伦理的对照。',bias:'随机序列、隐藏与盲法需分别核对。',controls:'预设结局，核对失访和结局测量。',limits:'不能仅凭随机标签认定低偏倚。',methodIds:['M1','M3']},{designId:'cohort',fit:'观察基线暴露后的结局或预后。',bias:'治疗指征混杂与失访可能影响解释。',controls:'对齐入组、暴露与随访起点。',limits:'调整不能保证消除未测混杂。',methodIds:['M6']}],examples:[],missing:['明确目标人群、对照和主要结局。']}),[]);
  page.on('pageerror',e=>errors.push(e.message));
  await context.route('**/*',async r=>{
   const request=r.request(),u=new URL(request.url());if(u.origin!==base)return r.abort();if(!u.pathname.startsWith('/api/'))return r.continue();
   if(request.method()!=='GET'){writes++;return r.abort();}
   let value={items:[],nextCursor:null};
   if(u.pathname==='/api/auth/me')value={accountId:'admin',tenantId:'synthetic',username:'admin@example.org',displayName:'合成管理员',authVersion:1,studyGroups:[{id:'g',name:'合成组',researchProjects:[{id:'p',name:'合成研究'}]}]};
   else if(u.pathname==='/api/agents')value=[{id:'research',type:'research'}];
   else if(u.pathname==='/api/knowledge/ai-status')value={quota:{blocked:false}};
   else if(u.pathname.endsWith('/history'))value={items:[{id:'design-free',title:'合成研究设计咨询',kind:'hub',hasPrompt:true,updatedAt:new Date().toISOString()}],page:1,hasMore:false};
   else if(u.pathname.endsWith('/knowledge-state'))value={hubContext:{kind:'hub',sessionId:'design-free'},jobs:[],messages:[{id:'user',role:'user',content:'比较随机与队列设计的适用条件和偏倚'},{id:'answer',role:'assistant',content:restricted?'方法版本或授权已变化，当前无法交付。':accepted.text,meta:restricted?{sourceStatus:'restricted'}:{sourceStatus:'current',provenance:{hubResearchDesign:{schema:'hub-design-fit.v1',methodology:accepted.methodology},hubSources:[]}}}],quota:{blocked:false},nextCursor:null};
   return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(value)});
  });
  try{
   await page.goto(base+'/scripts/fixtures/upload-focus-harness.html?sessionId=design-free');await page.getByRole('heading',{name:'方法学依据',exact:true}).waitFor();
   const links=page.locator('.hub-agent-answer a[href^="https://"]');assert.equal(await links.count(),3);assert.equal(await links.first().getAttribute('target'),'_blank');
   await links.first().focus();assert(await links.first().evaluate(e=>document.activeElement===e));
   const metrics=await page.locator('.hub-agent-answer').evaluate(e=>({width:e.getBoundingClientRect().width,scroll:e.scrollWidth,client:e.clientWidth,font:getComputedStyle(e.querySelector('p')).fontSize}));assert(metrics.scroll<=metrics.client+2);assert.equal(metrics.font,'16px');
   await page.getByRole('heading',{name:'设计建议',exact:true}).scrollIntoViewIfNeeded();await page.waitForTimeout(100);await page.screenshot({path:out+'/answer-'+width+'.png',fullPage:true});checks.push('original-answer-'+width+'-method-links-keyboard-component-no-overflow');
   restricted=true;await page.reload();await page.getByText('方法版本或授权已变化，当前无法交付。',{exact:true}).waitFor();assert.equal(await page.locator('.hub-agent-answer a').count(),0);await page.screenshot({path:out+'/restricted-'+width+'.png'});assert.equal(writes,0);
  }finally{await context.close();}
 }
 assert.deepEqual(errors,[]);writeFileSync(out+'/result.json',JSON.stringify({passed:true,checks,errors,browserApi:'free synthetic read-response injection',paidCalls:0,databaseWrites:0},null,2));
 }finally{await browser.close();}
});
