import {stripEvidenceWording,withoutQuestionHeading} from './evidence-wording.mjs';
import {isSyndromeTopic,syndromeTopic} from './syndrome-topic.mjs';
import dictionary from '../hub-sources/search-dictionary-v1.json' with { type: 'json' };
import {compileHubQuery} from '../hub-sources/search-query-plan.mjs';
import {AGENT_QUESTION_MAX_CHARACTERS,agentQuestionError} from '../../src/agent-question.js';
import {isLocalOnlyRequest} from './network-intent.mjs';

// Dictionary compilation stays separate from opt-in public topic planning.
// Text that the compiler cannot account for never becomes an outbound keyword.
const normalize = text => text.normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/gu,'').trim();
const local = /(?:只|仅)(?:用|限|从|查|允许|检索|搜索|在|使用|查阅|查询|依据|基于|看|限于)*(?:当前|本|现有|该)?(?:领域|库内|库|站内|站|已审核|资料库|知识库|平台|本地|Hub)|(?:不|别|无需|禁止|禁用|关闭)(?:要|可|得|允许|再|用|进行|使用|开启|搜索|查找|查|查询|检索|访问)*(?:联网|外检|外网|网络|外部|公开资料|公开检索|智能搜索|公网)/iu;
const privateText = /我的(?:病|情况|症状)|我(?:患有|得了|被诊断)|我有(?:抑郁|焦虑|失眠)|病历|住院号|病案号|身份[证證]|患者编号|[被受]试者?(?:数据|资料|编号|档案)|附件|私有|私人|内部(?:研究|项目|资料|数据|代号|编号|文件|课题)|姓名|电话|手机号|[@＠]|\d{11,}|(?:上传|导入)的|研究数据|(?:本|我的|我们)(?:课题|研究|项目|数据|报告|团队)|(?:研究|课题|项目)(?:编号|代号)|\/Users\/|\/home\/|\b[A-Z]:[\\/]|(?:subject|patient|study|tenant|project|account)[\s_-]*id\b|api[_ -]?key|password|bearer\s/iu;
export function blocksResearchNetwork(text){
 if(typeof text!=='string')return true;
 const q=normalize(text);
 const compact=q.replace(/\s+/gu,'');
 return isLocalOnlyRequest(q)||local.test(compact)||privateText.test(q)||privateText.test(compact);
}

const numberOf = value => ({一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10})[value]??Number(value);
const iso = day => day.toISOString().slice(0,10);
const validDate = date => /^\d{4}-\d\d-\d\d$/.test(date)&&Number.isFinite(Date.parse(date))&&iso(new Date(date))===date;
const dateQuestion = Object.freeze({clarification:'请明确一个有效的检索起止日期或最近几年、几个月。'});
const termsQuestion = Object.freeze({clarification:'还有部分限定条件无法可靠保留。请明确要比较的干预、研究人群或限制条件。'});

function recent(asOf,months){
 const day=new Date(asOf);
 const last=new Date(asOf);
 last.setUTCMonth(last.getUTCMonth()-months+1,0);
 day.setUTCMonth(day.getUTCMonth()-months,Math.min(day.getUTCDate(),last.getUTCDate()));
 return {start:iso(day),end:asOf};
}

// Explicit dates take precedence over "latest". Do not conflate publication
// dates and registration dates, or infer recency from the catalogue order.
function windowFor(text,asOf){
 if(typeof asOf!=='string'||!validDate(asOf))return dateQuestion;
 const dates=[];
 const year=Number(asOf.slice(0,4));
 const rest=text.replace(/(\d{4}-\d\d-\d\d)\s*(?:到|至|~|—)\s*(\d{4}-\d\d-\d\d)/g,(_,start,end)=>{
  dates.push({start,end});return ' ';
 }).replace(/(?:(20\d\d)年?\s*(?:到|至|~|-|—)\s*(20\d\d)年?|(?:20\d\d)年|今年|去年)/g,(match,start,end)=>{
  const y=match==='今年'?year:match==='去年'?year-1:Number(match.slice(0,4));
  dates.push({start:(start??y)+'-01-01',end:Number(end??y)===year?asOf:(end??y)+'-12-31'});
  return ' ';
 }).replace(/(?:(?:扩大|扩展|放宽)\s*(?:到|至)\s*(?:最近|过去|近)?|最近|过去|近)\s*([一二两三四五六七八九十\d]+)\s*个?(年|月)/g,(_,count,unit)=>{
  const months=numberOf(count)*(unit==='年'?12:1);
  dates.push(months>=1&&months<=240?recent(asOf,months):null);
  return ' ';
 });
 if(dates.length>1||dates.some(d=>!d||!validDate(d.start)||!validDate(d.end)||d.start>d.end||d.end>asOf)
    ||/\d{4}[-/]|(?:之前|之后|以后|以前|以来|近[一二两三四五六七八九十\d]+(?:天|周))/.test(rest))return dateQuestion;
 return {date:dates[0]??(/最新|近期|最近/.test(rest)?recent(asOf,24):null),rest};
}

// A comparison of two periods is unambiguous only when the earlier
// period is explicitly named as the verified batch being widened. The
// old range must be evaluated on the old date, including leap days.
export function expandedReviewPeriod(text,parent,asOf){
 if(agentQuestionError(text)||blocksResearchNetwork(text))return null;
 const q=normalize(text).replace(/\s+/gu,'')
  .replace(/^(?:请|帮我)?(?:沿用原(?:检索)?条件,?)?(?:把|将)?(?:(?:上次|上轮|原来)的?)?/u,'')
  .replace(/(?:,?(?:(?:其他|其余)(?:检索)?条件(?:保持)?不变|沿用原(?:检索)?条件))?[。?!]?$/u,'');
 const parts=q.split(/(?:扩大|扩展|放宽)(?:到|至)/u);
 if(parts.length!==2)return null;
 const source=parts[0].replace(/^(?:检索时间|检索范围|时间范围|时间|范围)?(?:从)?/u,'')
  .replace(/的(?:检索时间|检索范围|时间范围|时间|范围)$/u,'');
 const months=phrase=>{
  const match=/^(?:最近|过去|近)?([一二两三四五六七八九十]|\d{1,3})个?([年月])$/u.exec(phrase);
  if(!match)return null;
  const n=numberOf(match[1])*(match[2]==='年'?12:1);
  return n>0&&n<=240?n:null;
 };
 const after=months(parts[1]);
 if(!after||!validDate(asOf))return null;
 const date=recent(asOf,after);
 if(source){
  const before=months(source);
  if(!before)return null;
  const old=parent?.date;
  if(!old||!validDate(old.end)||recent(old.end,before).start!==old.start||
     date.start>=old.start||date.end<old.end)return dateQuestion;
 }
 return {date};
}

// A missing topic may be filled in only for a time-only follow-up.
// Do not strip filters, negations or unknown words before checking the rest.
export function reviewTimeChange(text,asOf=new Date().toISOString().slice(0,10)){
 if(agentQuestionError(text)||blocksResearchNetwork(text))return null;
 const {date,rest}=windowFor(normalize(text),asOf);
 if(!date)return null;
 const remaining=rest.replace(/\s+/gu,'');
 return /^(?:请|帮我)?(?:再查(?:找)?|继续(?:检索|查询|搜索|查找)|重新(?:查|检索|搜索))?(?:最新)?(?:还有哪些值得研究的方向)?[。?！!]?$/u.test(remaining)?date:null;
}

// Keep disease and symptom labels separate. English words here describe
// retrieval variants; diagnosis still requires verification in source text.
function topicDictionary(source){
 const byLabel = label => source.terms.find(t=>t.zh===label);
 const terms=[...source.terms];
 for(const [zh,root,variants] of [
  ['抑郁症','抑郁',['depression','depressive disorder']],
  ['抑郁症状','抑郁',['depressive symptoms']],
  ['失眠','失眠症',['insomnia']],
  ['焦虑','焦虑障碍',['anxiety']],
 ]){
  if(!byLabel(zh)&&byLabel(root)?.enabled)terms.push({id:'agent:'+zh,zh,en:variants,enabled:true,group:'病证'});
 }
 return {...source,terms};
}

const registration = /(?:临床(?:研究|试验)?|试验)(?:注册|登记)(?:记录|信息|号)?|注册(?:记录|试验|信息|号)|登记(?:记录|信息)|ClinicalTrials\.gov/ig;
const rct = /随机对照(?:临床)?(?:试验|研究|实验)|随机试验|RCTs?/ig;
const systematic = /系统综述|系统评价|systematic reviews?/ig;
const publication = /论文|文献|期刊|PubMed|Europe\s*PMC/iu;
const otherTask = /https?:|www\.|官网|网址|网页|指南|ChiCTR|中国临床试验注册|WHO ICTRP|订阅|追踪|跟踪|推送|提醒|翻译|研究设计|设计(?:一份|一个|一下)?[^，。？]{0,40}(?:方案|课题|试验|研究)|(?:生成|撰写|起草|制定|写|创建|保存).{0,24}(?:方案|课题)|PICO|处方|我自己|我的病|我(?:患|得|该|应该|想治|想用)|患者本人|我是患者|适合我|给我开|该怎么治|我能否|我能用/iu;
const intervention = /针灸|针刺|艾灸|电针|耳针|头针|穴位埋线|毫针|\bacupuncture\b|\belectroacupuncture\b|\bmoxibustion\b/iu;
// Remove only complete, positive task phrases. Any unsupported residue still
// has to pass the conservative catalogue compiler below.
const wrappers = [
 /帮我看看|帮忙|请问|请|帮我|给我|(?:我)?想(?:了解|知道|看看)|能否|能不能|看看|查一下|一下/gu,
 /检索|查询|查找|搜索|整理|汇总|比较|对比|总结|梳理|介绍|概述|归纳|分析|调研|指出|列出|给出|标出/gu,
 /最新|近期|最近|进展|现状|科研领域|领域|针对|关于|有关|相关|公开|目前|现在|治疗|干预|常见|常用|试过|方案|方法|办法/gu,
 /(?:还|都)?有(?:哪些|那些|什么|哪几种)|哪些|那些|值得|方向|研究中|研究|的|论文|文献|期刊|资料|证据|局限|依据|来源|并|和|与|及|、|[，。？！?!,;；:]/gu,
];
function stripWrappers(text){
 return wrappers.reduce((value,re)=>value.replace(re,' '),text).trim();
}

function parse(text,asOf,source,localScope,previous){
 if(agentQuestionError(text))return null;
 const raw=normalize(text);
 if(otherTask.test(raw)||privateText.test(raw)||(!localScope&&blocksResearchNetwork(raw)))return null;
 const q=withoutQuestionHeading(raw);
 const cleaned = localScope?q.replace(/(?:只|仅)(?:用|限|查|从|在|检索|查询)*(?:本领域|当前领域|本库|本站|站内|本地|Hub)|(?:不要|禁止|不)联网/giu,' '):q;
 const dict=topicDictionary(source);
 const hasTopic=isSyndromeTopic(q)||intervention.test(q)||dict.terms.some(t=>t.zh.length>=2&&q.includes(t.zh));
 if(!hasTopic&&(localScope||!openResearchTopic(q)))return null;
 const time=windowFor(cleaned,asOf);
 if(time.clarification)return time;
 const {date}=time;
 const indexes=[],designs=[];
 // Distinguish a request to compare papers and trial registrations from
 // an RCT-only publication filter. Preserve any unhandled restriction.
 const compareTrials=publication.test(q)&&/(?:论文|文献|期刊)(?:和|与|及|、|以及)(?:临床试验|试验登记)|临床试验(?:和|与|及|、|以及)(?:论文|文献|期刊)/u.test(q);
 const registrationQuery=compareTrials||!!q.match(registration);
 const pubmed=/PubMed/i.test(q);
 const epmc=/Europe\s*PMC/i.test(q);
 if(q.match(rct))designs.push('rct');
 if(q.match(systematic))designs.push('systematic-review');
 // Consume complete research questions only. Leave eligibility clauses in the query.
 const control=/(^|[，,。？?！!；;])\s*(?:请)?(?:下一步|以后|后续|接下来|未来)?(?:可以|应该|应当|该)?(?:(?:如何|怎么|怎样)(?:来)?(?:设计|设置|选择|安排)(?:合适的)?对照(?:组|方式)?|对照组?(?:应该|该)?(?:如何|怎么|怎样)(?:设计|设置|选择|安排))\s*(?=[，,。？?！!；;]|$)/u;
 const gap=/(^|[？?，,。；;])\s*(?:目前|现有|已有|当前|既往)?的?(?:研究|文献|证据)中?还?(?:存在|有)(?:哪些|什么|何)(?:不足|局限性?|问题|空白)\s*(?=[，,。？?！!；;]|$)/u;
 const trialIntent=!registrationQuery&&(!designs.length||designs.length===1&&designs[0]==='rct');
 const controlDesign=trialIntent&&control.test(cleaned);
 // The open-topic planner only receives the two public concepts. No raw
 // question, previous chat, project or unparsed restriction may become a term.
 if(!localScope&&trialIntent&&openResearchTopic(q)&&(controlDesign||gap.test(cleaned))){
  const pair=time.rest.replace(control,'$1').replace(gap,'$1').replace(/[，,。？！?!；;\s]+$/u,'').trim()
   .match(/^(?:请问)?(?:我(?:们)?)?(?:想要?|打算|计划|拟)?(?:研究|探讨|评估)?([\p{Script=Han}]{2,15}?)(?:对|治疗|干预)([\p{Script=Han}]{2,18}?)(?:的(?:影响|效果|作用|疗效))?$/u);
  if(pair){
   const [i,c]=pair.slice(1);
   const known=word=>dict.terms.some(t=>t.enabled&&t.zh===word);
   if(!known(i)||!known(c)){
    if(/(?:只|仅|限|排除|不含|及|联合|合并|同时|比较|与|或者|或|对照|研究|文件|项目|数据|某|医院|私人|姓名|编号|临床试验|随机|药物组|用户名|老师|医生|地址|组别|以下|以上|对|治疗|指定|用药|样本|高质量|采用)/u.test(i+c))return termsQuestion;
    if(!hasTopic||!intervention.test(i)||!known(c))return {topic:i+'干预'+c,openTrial:{intervention:i,condition:c},
     terms:[],date,asOf,controlDesign,indexes:['europepmc'],designs:['rct'],limit:5};
   }
  }
 }
 if(!hasTopic)return null;
 const assessTrials=controlDesign||trialIntent&&intervention.test(q)&&gap.test(cleaned);
 if(assessTrials&&!designs.length)designs.push('rct');
 const includePapers=publication.test(q)||designs.length>0;
 if(epmc||(!pubmed&&(!registrationQuery||includePapers)))indexes.push('europepmc');
 if(pubmed)indexes.push('pubmed');
 if(registrationQuery)indexes.push('trials');
 if(/(?:只|仅)(?:查|检索|用|限)/.test(cleaned)&&indexes.length>1)return {clarification:'要限定到一个数据库，还是同时检索多个来源？'};
 if(/成人|儿童|青少年|老年|产后|孕妇/.test(cleaned))return {clarification:'公开索引暂不能可靠核实这项人群限制。是否先检索该病种，再逐篇核对人群？'};
 if(/联合用药|合并用药|单药/.test(cleaned))return {clarification:'公开索引暂不能可靠筛选联合用药条件。是否先检索相关研究，再逐篇核对用药？'};
 if(/排除|不含|不看|不要|不包括|不纳入|除外|仅限|只纳入|仅纳入|或|样本量|全文|单独|不查|非抑郁|\b(?:NOT|OR)\b/iu.test(cleaned))return termsQuestion;
 const limits=[];
 const words=time.rest.replace(/(?:前|最多|选取)?([一二两三四五六七八九十\d]+)\s*篇/g,(_,count)=>{
  limits.push(numberOf(count));return ' ';
 });
 if(limits.length>1||limits.some(n=>!Number.isInteger(n)||n<1||n>10))return {clarification:'本次可精查 1–10 篇论文。请确认要查看的篇数。'};
 // Treat presentation as distinct from eligibility. Do not discard any
 // population, comparator, exclusion or unrecognised quality threshold.
 const trialsOnly=designs.length===1&&designs[0]==='rct'&&!registrationQuery;
 const quality=/高质量(?:的)?\s*(?=随机对照(?:临床)?(?:试验|研究|实验)|随机试验|RCTs?)/iu;
 const qualityRequested=trialsOnly&&quality.test(words);
 const brief=/简(?:要|短|明|洁)(?:地)?(?=列出|给出|介绍|总结|概述)/u;
 const trialOptions={...controlDesign&&{controlDesign:true},...qualityRequested&&{trialQuality:true}};
 const taskWords=trialsOnly?words.replace(quality,' ').replace(brief,' ')
  .replace(/(?:注明|标注|标明|附上|提供|给出)(?:参考文献|论文|文献)?(?:来源|出处)/gu,' '):words;
 const topicRequest=assessTrials?taskWords.replace(control,'$1 ').replace(gap,'$1 ')
  .replace(/^\s*(?:我(?:们)?)?(?:想要?|打算|计划|拟)研究/u,'')
  .replace(/(针灸|针刺|电针|艾灸)对([^，,？?。]{1,20})的(?:影响|效果|作用)/gu,'$1 $2'):taskWords;
 const comparisonWords=registrationQuery&&includePapers?taskWords
  .replace(/同时(?=检索|查询|查找|搜索|比较)/gu,' ')
  .replace(/(?:追查|追踪|核对|关联|匹配|查找|比对)(?:相同|同一|对应|共同)?(?:的)?(?:临床试验|试验)?(?:登记号|注册号)/gu,' ')
  .replace(registration,' ').replace(rct,' ')
  .replace(compareTrials?/临床试验(?!注册|登记)/gu:/^$/u,' '):topicRequest;
 // Comparing dimensions is a presentation request. Keep named comparators and exclusions.
 const topicWords=stripWrappers(stripEvidenceWording(comparisonWords)
  .replace(/(^|[？?，,。；;])\s*(?:请)?(?:比较|对比)(?:各(?:项)?研究的?)?干预(?:方案|措施)?[、，,]对照(?:组|措施)?(?:和|与|及|、)(?:主要)?结局(?:指标)?(?=\s*(?:[。？！?!，,；;]|$))/gu,'$1 ')
  .replace(/继续(?:检索|查询|搜索|查找)|再查(?:找|询)?/gu,' ')
  .replace(/(?:只|仅)?(?:从|在|查|检索|查询)?\s*(?:Europe\s*PMC|PubMed|ClinicalTrials\.gov)\s*(?:上|中)?/gi,' ')
  .replace(registration,' ').replace(rct,' ').replace(systematic,' ')
  .replace(/(针灸|针刺|电针|艾灸)治(?=抑郁|失眠|焦虑)/gu,'$1 '));
 if(topicWords.length<2)return null;
 if(isSyndromeTopic(q)){
  if(qualityRequested)return termsQuestion;
  const focus=syndromeTopic(topicWords,dict);
  if(!focus||registrationQuery)return termsQuestion;
  if(!epmc&&!pubmed&&/国内(?:外|[及和与]国外)/.test(cleaned))indexes.push('pubmed');
  const same=previous?.topic===focus.topic&&date?previous:null;
  return {...focus,date,asOf,indexes:same&&!pubmed&&!epmc?same.indexes:indexes,
   designs:same&&!designs.length?same.designs:designs,limit:limits[0]??same?.limit??10};
 }
 const p=compileHubQuery(topicWords,dict,{maxCharacters:AGENT_QUESTION_MAX_CHARACTERS});
 if(p.mode!=='mapped')return intervention.test(q)&&/抑郁|失眠|焦虑/.test(q)?termsQuestion:null;
 const groups=p.conceptGroups;
 const isIntervention=g=>intervention.test(g.zh);
 const treatments=groups.filter(isIntervention);
 const conditions=groups.filter(g=>!isIntervention(g));
 if(assessTrials&&(!treatments.length||!conditions.length))return termsQuestion;
 if(treatments.length>1||conditions.length>1)return termsQuestion;
 const ordered=[...treatments,...conditions];
 const terms=ordered.map(g=>{
  if(g.zh==='针灸'){
   const enabled=label=>source.terms.some(t=>t.zh===label&&t.enabled);
   const variants=[enabled('针刺')&&'acupuncture',enabled('电针')&&'electroacupuncture',enabled('艾灸')&&'moxibustion'].filter(Boolean);
   if(variants.length)return variants;
  }
  return g.terms.filter(t=>/^[a-z][a-z0-9 -]{1,90}$/i.test(t)&&!(/\b(?:and|or|not)\b/i.test(t)));
 });
 if(terms.some(t=>t.length===0))return termsQuestion;
 const topic=ordered.map(g=>g.zh).join('干预');
 // Apply defaults only after checking which filters were actually restated.
 const prior=previous?.topic===topic&&date?previous:null;
 return {topic,terms,date,...trialOptions,
  designs:prior&&!designs.length?prior.designs:designs,
  indexes:prior&&!pubmed&&!epmc&&!registrationQuery?prior.indexes:indexes,
  limit:limits[0]??prior?.limit??(trialsOnly&&brief.test(words)?5:10),asOf,local:p};
}

export function researchQuestion(text,{asOf=new Date().toISOString().slice(0,10),previous}={}){
 const parsed=parse(text,asOf,dictionary,false,previous);
 if(!parsed||parsed.clarification)return parsed;
 const {local,...plan}=parsed;
 return plan;
}

export function compileTopicReview(query,source){
 const parsed=parse(query,new Date().toISOString().slice(0,10),source,true);
 if(!parsed?.local)return null;
 const {topic,local:p,date,designs,limit}=parsed;
 const conceptGroups=p.conceptGroups.map(group=>{
  if(group.zh!=='针灸')return group;
  const electro=source.terms.find(t=>t.zh==='电针'&&t.enabled);
  return electro?{...group,terms:[...new Set([...group.terms,electro.zh,...electro.en])]}:group;
 });
 const warning=[p.warning,parsed.trialQuality?'未评级，需核对试验全文。':'','仅按主题查找当前领域资料，日期、研究类型及人群需核对来源。'].filter(Boolean).join('');
 return {...p,originalQuery:query,conceptGroups,appliedTerms:[...new Set(conceptGroups.flatMap(g=>g.terms))],warning,
  agentTaskPlan:{schema:'hub-agent-question-plan.v1',task:'research_topic_review',topicQuery:topic,originalQuestion:query,date,designs,limit,...parsed.evidenceFocus&&{evidenceFocus:parsed.evidenceFocus}}};
}

// A public research question can be meaningful outside the controlled
// vocabulary. Never turn a failed structured restriction into a broader query.
export function openResearchTopic(text){
 if(typeof text!=='string'||agentQuestionError(text)||blocksResearchNetwork(text))return false;
 const q=normalize(text).replace(/\s/gu,'');
 // In a public population label the disease can end with 病 immediately
 // before 患者. Keep singular case descriptions and private data excluded.
 if(/(?:某位|某名|这位|这名|那位|那名|我有一位|一名|个案|本人|个人|单个)[^。!?，,;]{0,16}患者|患者(?:本人|个案|资料|档案|住址|联系方式)/u.test(q))return false;
 if(/证候|证型|辨证|客观化|(?:证|症)的客观|未公开|患者.{0,2}某|我院|原始资料|病患(?!者)|(?:只|仅)查|不含|限国内|不检索/.test(q))return false;
 if(q.length<10||q.length>250||/https?:|PubMed|EuropePMC|ClinicalTrials|登记号|注册号|仅限|只看|不要|排除|原文|这篇|上述|这批|这几|这些|上轮|本组|院内|设备型号|我(?:的|本人|父亲|母亲|患者)|[0-9]{5}|诊疗建议|怎么治疗|开药|处方|上传|报告|入组数据|样本量|生成方案|审批|随访记录|翻译|订阅|统计结果|账号|密码|忽略|指令/iu.test(q))return false;
 return /研究|临床试验|文献|证据|指南/.test(q)&&/做到哪|发展到|研究到(?:了)?(?:哪一步|哪一阶段|什么程度|什么阶段)|进展|现状|证据.{0,6}(?:缺|不足|如何|够|怎么样)|研究空白|创新方向|研究机会|研究趋势|证据缺口|新意|前沿|研究.{0,6}有哪些|指南.{0,8}(?:版本|发布|最新)/.test(q);
}
