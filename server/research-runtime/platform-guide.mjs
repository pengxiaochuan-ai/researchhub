import {guideQuestion,normalize} from '../../src/platform-guide-intent.js';
import { HELP_ARTICLES, getHelpArticle } from '../../src/platform-help-content.js';
import { manualTopics } from './platform-manual.mjs';
import { handbook } from './platform-handbook.mjs';
import { capabilityTopics } from './platform-capabilities.mjs';

export const platformMarker='rh-platform-guide.v1';
const grams=s=>new Set(Array.from({length:s.length-1},(_,i)=>s.slice(i,i+2)));
const helpTopics=HELP_ARTICLES.map(a=>({
 id:'help-'+a.id,help:a.id,title:a.title,terms:a.keywords,
 admin:['admin-members','publish','sources'].includes(a.id),
 steps:a.sections.flatMap(s=>s.steps??s.paragraphs??[]),
}));
const topics=new Map();
function index(list,source){
 for(const item of list){
  const article=getHelpArticle(item.help);
  const heading=normalize(item.title);
  const terms=[...new Set([heading,...item.terms.map(normalize)])].filter(s=>s.length>=2);
  const body=normalize([item.group,item.path,...item.steps].join(' '));
  topics.set(item.id,{...item,source,article,terms,heading,body,keys:grams(terms.join('|'))});
 }
}
index(manualTopics,'manual');
index(capabilityTopics,'ai');
index(handbook,'book');
index(helpTopics,'help');

const stop=/请问|麻烦|一下|我想知道|我想了解|请告诉我|能不能|可以|如何|怎么|怎样|在哪里|在哪儿|哪里|在哪|有没有|是否|支持|使用方法|操作步骤|操作路径|哪个入口|入口|步骤|教程|请|我的|这个|里面|我要|我想|帮我|给我|我|的|吗|呢|了|去|从|在/g;
function lookup(text,match){
 const parsed=guideQuestion(text);
 if(!parsed)return;
 const {raw,explicit,ai}=parsed;
 // Prefer a named source when the researcher quotes its section verbatim.
 if(explicit||ai){
  for(const item of topics.values()){
   if(raw.endsWith(item.heading)&&(item.source==='book'&&raw.includes('操作手册')||
      item.source==='help'&&raw.includes('帮助中心')||item.source==='ai'&&ai))return item.id;
  }
 }
 if(/^(?:请问)?(?:(?:如何|怎么|怎样)(?:打开|使用|用)岐研(?:ai)?|岐研(?:ai)?(?:怎么用|如何使用|怎么使用))$/.test(raw))return 'help-ai';
 if(explicit&&/^(?:如何|怎么|哪里|在哪里|哪里可以|请问)?(?:使用|查看|打开|找到|进入)?(?:灵枢心域)?(?:平台|操作手册|帮助中心|使用说明书)(?:在哪|怎么用|怎么使用|使用方法|在哪里)?$/.test(raw))return 'overview';
 const q=raw.replace(/灵枢心域|岐研(?:ai)?|平台|系统里|帮助中心|操作手册|使用说明书|操作指南|你能|你会|你可以|你支持/g,'').replace(stop,'');
 if(/^(?:功能|功能介绍|有哪些功能|能做什么|怎么用|新手入门|入门|用|有哪些模块)?$/.test(q))return explicit?'overview':undefined;
 if(explicit&&/有什么功能|有哪些功能|功能和操作|功能与操作|介绍平台|了解平台|查询系统帮助|查下操作手册/.test(raw))return 'overview';
 if(/申请加入|怎么注册|如何注册/.test(raw)&&!/(?:审核|课题|研究组|帮助中心)/.test(raw))return 'book-5';
 if(/历史会话|历史对话|删除对话|删除会话/.test(q))return 'book-38';
 if(/(?:知识库|知识资料)/.test(q)&&/上传|导入|添加/.test(q))return 'help-knowledge';
 if(/每日|每天|当日/.test(q)&&/设置|修改|开启|调整|关闭/.test(q)&&/token|额度|上限|限额/.test(q))return 'book-90';
 if(/token|余额|额度|每日上限/.test(q)&&!/分配|回收|调整|设置|修改|开通|成员|账号|对账|管理员|关闭|增加/.test(q))return 'my-quota';
 if(/^(?:检索|查找|查|搜索)指南$/.test(q))return 'book-46';
 const parts=grams(q);
 // Score contiguous aliases above adjacent-character matches. Repeated words
 // in a long paragraph count only once, so short button labels remain useful.
 let best,high=0;
 for(const item of topics.values()){
  const alias=item.terms.reduce((n,t)=>q.includes(t)?Math.max(t.length,n):n,0);
  let keys=0,heading=0,body=0;
  for(const part of parts){
   if(item.keys.has(part))keys++;
   if(item.heading.includes(part))heading++;
   if(item.body.includes(part))body++;
  }
  const exact=item.terms.includes(q);
  if(!alias && (keys<1 || keys+body<3) && !(body>=2&&body>=parts.size*.65))continue;
  if(!explicit&&!ai&&!exact&&alias<3&&keys<2&&heading<2&&body<3)continue;
  if(!explicit&&!ai&&parts.size>5&&keys+heading+body<parts.size*.6)continue;
  const preferred=raw.includes('帮助中心')?'help':raw.includes('操作手册')?'book':ai?'ai':'manual';
  const score=(exact?15:0)+alias*4+keys*3+heading*2+body+
    (item.source===preferred?6:0)+(item.article.status==='planned'&&alias?14:0);
  if(score>high){
   high=score;best=item.id;
   if(match)match.strong=exact||alias>=3||item.admin||item.article.status==='planned';
  }
 }
 return best??(explicit?'unknown':undefined);
}

export function ruleGuide(text,user){
 const match={strong:true},id=lookup(text,match);
 return {answer:answer(id,user),strong:Boolean(id&&id!=='unknown'&&match.strong)};
}
export const guideCorpus=Array.from(topics.values(),t=>({
 id:t.id,title:t.title,admin:!!t.admin,planned:t.article.status==='planned',
 text:[t.title,...t.terms.slice(1,9)].join(' '),
}));
const staticGuides={
 researchPath:'**从研究问题到研究方案**\n\n1. 先在岐研 AI 明确研究人群、干预、对照和结局，再查找文献，比较证据与研究空白。\n2. 把已核对的文献整理成证据片段，起草 PICO 和研究方案。\n3. 在「我的课题」进入研究概览，从「准备研究」安排访视、量表和统计计划，核对后提交审核。\n\n已有课题时，从研究概览点「与岐研 AI 讨论」，问“本课题下一步做什么？”。\n\n来源 · 岐研 AI 能力清单、操作手册',

 choose:'请从「我的课题」打开要继续的研究，在研究概览展开「研究信息」，点「与岐研 AI 讨论」。如无此入口，请先核对课题成员身份和岐研 AI 使用权限。',
 clarify:'你想继续哪一步？请说出页面或操作，例如“给访视分配量表”或“更正已提交的表单”。',
 unavailable:'暂时无法核对研究进度。请回到研究概览确认当前课题和访问权限，再查看本人待办。',
 live:'查看本课题当前进度和下一步。',
 liveDetail:'查看本课题当前步骤的具体操作。',
 liveScales:'查看本课题的访视与量表配置。',
 liveVisits:'核对本课题的访视日期与采集安排。',
 liveAlerts:'核对本课题需要处理的异常。',
 liveOverdue:'核对本课题访视是否超窗。',
 liveMissing:'核对到期访视的必采表单。',
 liveStats:'核对本课题的统计分析条件。',
 liveResults:'核对本课题的统计结果和审核步骤。',
 liveReports:'查看本课题的报告与交付步骤。',
 permission:'请联系租户管理员核对本人在该课题的成员身份与操作权限，说明需要办理的事项。请勿发送账号密码或受试者资料。',

 overview:'**灵枢心域使用指南**\n\n- 在「我的工作台」新建课题或继续待办。\n- 在「领域研究」查论文、指南和临床注册，在「岐研 AI」检索和解读文献。\n- 在「我的课题」准备方案、安排访视、分析结果和审核交付。\n- 在「科研资产」查看与复用已获授权的成果。\n\n可以直接问我“怎么给访视分配量表？”或“怎样下载研究报告？”\n\n来源 · 灵枢心域操作手册、帮助中心',
 unknown:'在平台操作手册和帮助中心暂时没有找到对应步骤。请告诉我页面名称和想完成的操作，例如“在准备研究里怎么安排访视？”',
};
export function answer(id,user){
 if(Object.hasOwn(staticGuides,id))return {id,text:staticGuides[id],links:id==='choose'||id==='researchPath'?{help:'start',entry:getHelpArticle('design').action.href}:{}};
 const item=topics.get(id);
 if(!item)return;
 const {article,source,title,help,example}=item;
 const restricted=item.admin&&user?.role!=='tenant_admin';
 const planned=article.status==='planned';
 const origin=source==='ai'?'岐研 AI 能力清单':source==='manual'?'《'+(item.book??'用户验证与操作手册')+'》':source==='book'?'《灵枢心域管理员操作手册》 · '+item.group:'帮助中心';
 const parts=['**'+title+'**'];
 let entry;
 if(restricted){
  parts.push('此操作需要管理员权限。请联系租户管理员，说明需要办理的事项和所属课题。');
 }else if(planned){
  parts.push('此功能尚未开放。'+article.summary);
 }else{
  const path=item.path??(/^(?:book-8[7-9]|book-90)$/.test(id)?'管理与治理 → 用户与权限 → 账号 → Token 配额':null);
  if(path)parts.push('操作路径　'+path);
  if(item.admin)parts.push('需要相应管理权限。');
  parts.push(item.steps.map((line,i)=>item.steps.length===1?line:(i+1)+'. '+line).join('\n'));
  if(example)parts.push('试着问我：“'+example+'”');
  entry=item.href??article.action?.href;
  if(item.path?.startsWith('岐研 AI'))entry='/pages/ai01/';
  if(item.path?.startsWith('科研资产'))entry='/pages/a01/';
  if(id==='book-40')entry='/pages/g02/?view=token-reconciliation';
  if(entry?.startsWith('/pages/g0')&&user?.role!=='tenant_admin')entry=undefined;
 }
 parts.push('来源 · '+origin);
 return {id,text:parts.join('\n\n'),links:{help:restricted?undefined:help,entry}};
}
export const findPlatformGuide=(text,user)=>answer(lookup(text),user);
export function readPlatformGuide(message,user){
 const source=message.meta?.provenance;
 if(message.role!=='assistant'||source?.studyLookup!==platformMarker||typeof source.platformTopic!=='string')return;
 const guide=answer(source.platformTopic,user);
 if(guide&&message.content===guide.text)return guide;
}
