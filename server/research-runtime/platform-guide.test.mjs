import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {HUB_CONTEXT_KEY,projectHubMessages} from '../../scripts/hub-agent-contract.mjs';
import {HELP_ARTICLES,getHelpArticle,guideLinks} from '../../src/platform-help-content.js';
import {stageLocalConditions} from './study-conditions.mjs';
import {manualTopics} from './platform-manual.mjs';
import {capabilityTopics} from './platform-capabilities.mjs';
import {handbook} from './platform-handbook.mjs';
import {findPlatformGuide as guide,platformMarker} from './platform-guide.mjs';

const admin={role:'tenant_admin',tenantId:'t',accountId:'a',studyGroupId:'g',researchProjectId:'p'};
const ordinary={...admin,role:'researcher'};
const doc=name=>readFileSync(new URL('../../docs/'+name+'.md',import.meta.url),'utf8');

test('source headings, capabilities, published help links and limitations stay aligned',()=>{
 const ledger=doc('testing/qiyan-agent-capabilities-A01-A24');
 assert.equal(capabilityTopics.length,24);
 assert.equal(handbook.length,92);
 const seen=new Set();
 for(const [prefix,rows] of [['平台如何',manualTopics],['操作手册中如何',handbook],['岐研 AI 如何使用',capabilityTopics]]){
  for(const item of rows){
   assert(!seen.has(item.id));seen.add(item.id);
   if(item.section)assert(doc('product/'+(item.book??'用户验证与操作手册')).includes(item.section),item.id);
   if(item.id.startsWith('A'))assert(ledger.includes('| '+item.id+' | '+item.title+' |'),item.id);
   assert(getHelpArticle(item.help),item.id);
   const a=guide(prefix+item.title+'？',admin);
   assert.equal(a?.id,item.id,item.title);
   assert(!/演练|截图|本机|合成账号|@|https?:|\bDEMO-/i.test(a.text),item.id);
   if(a.links.entry)assert(guideLinks(a.links).some(x=>x.href===a.links.entry),item.id);
   if(item.example)assert.equal(guide(item.example),undefined,item.example);
  }
 }
 for(const article of HELP_ARTICLES){
  const a=guide('帮助中心'+article.title,admin);
  assert.equal(a.id,'help-'+article.id);
  if(article.status==='planned'){assert.match(a.text,/尚未开放/);assert(!a.links.entry);}
 }
});

test('natural questions select the relevant operation and no untrusted destinations',()=>{
 const pairs={'如何创建课题':'create-project','如何给访视分配量表':'visit-scales','研究方案怎么保存':'prepare-study',
 '怎么找回密码':'book-9','如何申请纳入Hub':'book-14','怎么上传舌图':'archive-originals','怎样查看历史会话':'book-38',
 '怎么使用智能搜索':'A04','岐研AI能翻译文献吗':'A09','岐研AI能帮我生成PICO吗':'A14','岐研AI能解读研究报告吗':'A18',
 '怎么订阅文献':'A23','数据放行在哪里':'release-data','怎么下载研究报告':'export-word','如何开通统计分析权限':'grant-analysis',
 '如何在平台查数字分身':'unknown','平台有哪些功能':'overview','如何使用岐研 AI':'help-ai',
 '怎么查看我还有多少Token':'my-quota','如何设置每天的token上限':'book-90','日历提醒怎么设置':'help-planned-resources'};
 for(const [q,id] of Object.entries(pairs))assert.equal(guide(q)?.id,id,q);
 for(const entry of ['javascript:alert(1)','//outside.com','/pages/g03/?account=foo'])
  assert.deepEqual(guideLinks({help:'ai',entry}).map(x=>x.href),['/pages/p009/?article=ai']);
});
test('research, scoped inventory and action requests remain on their original routes',()=>{
 for(const q of ['针刺治疗失眠的随机对照试验证据如何？','电针治疗抑郁症有哪些高质量随机对照试验？请简要列出并注明来源。',
  '结合我们课题组已有脑电设备能做什么研究？','仅限本领域，已有文献如何定义主要结局？','如何分析针刺干预前后的变化？',
  '本课题有哪些已经批准的量表？','我的课题中已有多少受试者可以用于分析','对照组怎么设计','请帮我生成PICO',
  '请翻译这篇论文','可以根据这份报告分析吗','请介绍你自己，然后帮我写研究方案','请用智能搜索查找最新研究'])
  assert.equal(guide(q),undefined,q);
});
test('local receipt binds authorized session, content and current role even on history replay',async()=>{
 const input={text:'管理员怎么给成员分配Token',kbIds:[],networkIntent:{enabled:true},requestKey:'guide-request-01'};
 const answer=guide(input.text,admin),publicView=guide(input.text,ordinary);
 assert.match(publicView.text,/联系租户管理员/);assert(!publicView.links.entry);
 assert.equal(answer.links.entry,'/pages/g03/');
 let saved,job;
 const tx={session:{findFirst:async({where})=>{assert.equal(where.accountId,admin.accountId);return {contextKey:HUB_CONTEXT_KEY}}},
  knowledgeChatJob:{findFirst:async()=>({...input,payload:{}}),updateMany:async({data})=>{job=data;return {count:1}}},
  message:{create:async({data})=>{saved=data;return {id:'m'}}}};
 const res={sessionId:'sid',id:'job'};
 assert.equal(await stageLocalConditions(tx,admin,res,{...input,kbIds:['kb']},'agent',answer),false);
 assert(await stageLocalConditions(tx,admin,res,input,'agent',answer));
 assert.equal(job.status,'completed');assert.equal(job.payload.networkIntent.enabled,false);
 assert.equal(job.payload.studyLookup,platformMarker);
 const replay={...res,payload:job.payload,idempotent:true};
 assert(await stageLocalConditions({},admin,replay,input,'agent',answer));
 await assert.rejects(stageLocalConditions({},admin,replay,{...input,networkIntent:{enabled:false}},'agent',answer),{status:409});
 const [ok,forged]=await projectHubMessages([saved,{...saved,content:'x'}],()=>assert.fail(),admin);
 assert.equal(ok.meta.platformGuide.entry,'/pages/g03/');assert.equal(forged.meta.sourceStatus,'restricted');
 const [revoked]=await projectHubMessages([saved],()=>assert.fail(),ordinary);
 assert.equal(revoked.meta.sourceStatus,'restricted');assert(!revoked.meta.platformGuide);
});
