import {safePublicQuery} from './smart-search-contract.mjs';
import {openResearchTopic} from './research-question.mjs';
import {createHash} from 'node:crypto';

const registry='https://clinicaltrials.gov/api/v2/studies';
const papers='https://www.ebi.ac.uk/europepmc/webservices/rest/search';
const tool=(name,description,fields)=>({type:'function',function:{name,description,parameters:{
 type:'object',properties:Object.fromEntries(fields.map(f=>[f,{type:'string'}])),required:fields,additionalProperties:false,
}}});
const trials=tool('hub_public_trials','在 ClinicalTrials.gov 查找相关注册记录。仅提取公开疾病和干预的英文检索词，未指定的一项用空串。',['condition','intervention']);
const article=tool('hub_public_papers','在 Europe PMC 查找相关论文。仅传公开的简短英文关键词，不传问题全文。',['keywords']);
// This selects an index, never network permission. The caller checks consent.
export function prefersPaperSynthesis(query){
 if(!openResearchTopic(query))return false;
 const q=query.normalize('NFKC').replace(/\s+/gu,'');
 if(/指南|共识|官网|官方网站|网站|网页|全网|注册|登记|单篇|[一1]篇|仅|只[查看读检需]|限于|近[一二三四五六七八九十\d]+年|(?:19|20)\d{2}年|知网|万方|维普|数据库|Cochrane|CNKI|ChiCTR|Embase|WebofScience|Scopus|MEDLINE|ICTRP|WHO|NICE|全文|指定|仅限|只要|中文|期刊名|最新|实时/iu.test(q))return false;
 return /现状|进展|发展到|做到哪|研究到|没说清|不足|局限|还缺|证据缺口|研究空白/u.test(q)&&
  /新意|创新|新思路|选题|研究机会|研究方向|新方向|值得.{0,8}验证|下一步.{0,10}(?:验证|研究|设计)|可(?:验证|检验|证伪)/u.test(q);
}
export function researchTool(query){
 if(/https?:|官网|官方网站|ChiCTR|中国临床试验注册|WHO ICTRP/i.test(query))return null;
 if(/临床(?:试验|研究)?(?:注册|登记)|注册(?:号|记录|试验)|ClinicalTrials\.gov|trial registr/i.test(query))return trials;
 if(/论文|文献|期刊|Europe PMC/i.test(query)||prefersPaperSynthesis(query))return article;
 return null;
}
const reject=(code='SMART_TOOL_INPUT')=>{throw Object.assign(Error(code),{code});};
function term(s){
 if(typeof s!=='string'||s.length>100||!/^\p{L}[\p{L}\p{N} -]+$/u.test(s)||/\d{6}|(?:Internal|private|secret|patient|subject|account|tenant)\b|被试|住院|病历|患者|内部|课题编号/iu.test(s))reject();
 return safePublicQuery(s);
}
// The model proposes search fields only. OpenCode receives the actual fixed
// HTTPS read as its tool call. No model-authored hosts, paths or filters.
const synthesisLimit=20;
export function paperKeywords(raw){
 if(typeof raw!=='string'||raw.length>100)reject();
 // Validate the complete input before compacting optional publication
 // descriptors. Do not truncate a population, intervention or outcome.
 const input=term(raw.replace(/ +/g,' ').replace(/^ | $/g,'').replace(/\b([a-z]{2,})['’]s(?= |$)/gi,'$1'));
 const words=input.split(' ');
 if(words.length<=9)return input;
 const suffix=/ (systematic review|randomi[sz]ed controlled trial|randomi[sz]ed trial)$/i.exec(input);
 if(!suffix)return input;
 const core=input.slice(0,suffix.index);
 if(core.split(' ').length>=9)return core;
 return core+' '+(/review$/i.test(suffix[1])?'review':suffix[1].split(' ')[0]);
}
function topicClause(keywords,forReview){
 const words=keywords.toLowerCase().split(/ +/u);
 if(words.length<2||words.length>9||
    words.some(w=>!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(w)||/^(?:and|or|not|near|next)$/.test(w)))reject();
 // The review filter is supplied by the service. Only drop trailing
 // publication descriptors, never an arbitrary part of the clinical topic.
 const core=keywords.toLowerCase().replace(/ (?:(?:systematic |literature )?review|meta-analysis|randomi[sz]ed(?: controlled)?(?: trial)?|controlled trial|rct)$/u,'').split(/ +/u);
 const terms=forReview&&core.length>=2?core:words;
 return terms.map(w=>'TITLE_ABS:'+(w.includes('-')?'"'+w+'"':w.length<4?w:w.replace(/(?<=[a-z]{3}[a-rt-z])s$/u,'')+'*')).join(' AND ');
}
function paperQuery(keywords,slot,primaryKeywords){
 if(![0,1].includes(slot))reject();
 const main=topicClause(keywords,slot===1);
 const scope=' AND SRC:MED AND HAS_ABSTRACT:Y';
 if(slot===0)return main+scope+' NOT PUB_TYPE:"Review" sort_cited:y';
 const alternative=primaryKeywords===undefined?main:topicClause(paperKeywords(primaryKeywords),true);
 const topic=main===alternative?main:'(('+main+') OR ('+alternative+'))';
 return topic+scope+' AND PUB_TYPE:"Review"';
}
export function researchRequest(name,args,{synthesis=false,slot,primaryKeywords}={}){
 if(name==='hub_public_trials'&&Object.keys(args).sort().join(',')==='condition,intervention'){
  const url=new URL(registry);
  if(args.condition!=='')url.searchParams.set('query.cond',term(args.condition));
  if(args.intervention!=='')url.searchParams.set('query.intr',term(args.intervention));
  if(!url.search)reject();
  url.searchParams.set('fields','NCTId,BriefTitle');url.searchParams.set('pageSize','30');return url.href;
 }
 if(name==='hub_public_papers'&&Object.keys(args).join(',')==='keywords'){
  const url=new URL(papers);
  const keywords=synthesis?paperKeywords(args.keywords):term(args.keywords);
  url.searchParams.set('query',synthesis?paperQuery(keywords,slot,primaryKeywords):keywords);url.searchParams.set('format','json');
  url.searchParams.set('pageSize',synthesis?String(synthesisLimit):'1');url.searchParams.set('resultType','core');return url.href;
 }
 reject();
}
// Preserve comparisons such as "p < 0.05" when removing inline markup.
const plain=s=>typeof s==='string'?s.replace(/&lt;(\/?[a-z][^&<>]{0,60})&gt;/gi,'<$1>')
 .replace(/<\/?[a-z][\w:-]*(?:\s[^<>]{0,500})?\/?>/gi,' ').replace(/\s+/gu,' ').trim():'';
function plannedOnly(abstract){
 // A trial may have a registration, prospective design or an extension
 // planned even when primary outcomes have already been reported.
 const methods=abstract.split(/\bmethods\b/i).at(-1);
 const planned=/\b(?:study|trial|participants?|patients?|subjects?|interventions?|outcomes?)\b[^.!?]{0,66}\bwill be (?:conducted|recruited|enrolled|randomi[sz]ed|allocated|assessed|measured|evaluated)\b|\bwe (?:plan to|will) (?:conduct|enroll|recruit|randomi[sz]e|allocate)\b/iu;
 const observed=/\b(?:results|findings)\b[^.!?]{0,150}\b(?:was|were|found|showed|did not|observed|reduced|improved|increased|decreased|no (?:significant )?difference)\b|\b(?:we (?:observed|found)|did not differ|(?:was|were) (?:significantly )?(?:lower|higher|reduced|reported|improved))\b/iu;
 return planned.test(methods)&&!observed.test(methods);
}
function paperSelection(rows,query){
 if(!Array.isArray(rows))reject('SMART_NO_RECORD');
 const primary=query.endsWith(' sort_cited:y');
 const groups=query.split(') OR (').map(group=>[...group.matchAll(/TITLE_ABS:"?([a-z0-9-]+)/g)].map(m=>m[1]));
 if(groups.some(terms=>!terms.length))reject('SMART_NO_RECORD');
 let best,top=-1;
 for(const r of rows.slice(0,synthesisLimit)){
  const title=plain(r?.title),abstract=plain(r?.abstractText);
  if(r?.source!=='MED'||!/^[1-9]\d{0,9}$/.test(r.id)||!abstract||!title||title.length>750||/https?:\/\//i.test(title))continue;
  const types=Array.isArray(r.pubTypeList?.pubType)?r.pubTypeList.pubType.join(' '):'';
  if(r.isRetracted==='Y'||/retract|withdrawn|protocol|correction|erratum|expression of concern/i.test(title+' '+types))continue;
  const has=(text,word)=>new RegExp('\\b'+word.replaceAll('-','[ -]'),'i').test(text);
  if(plannedOnly(abstract))continue;
  const matches=groups.filter(terms=>terms.every(t=>has(title+' '+abstract,t)));
  if(!matches.length)continue;
  const relevance=Math.max(...matches.map(terms=>terms.filter(t=>has(title,t)).length/terms.length));
  const review=/review|meta.analysis/i.test(types+' '+title);
  const controlled=!review&&/randomi[zs]ed|controlled trial|comparative study/i.test(types+' '+title);
  const comparison=/with (?:and|or) without|(?:vs\.?|versus) |(?:as an )?add[ -]on|effect of adding|compared with/i.test(title);
  const ancillary=/cost.effectiveness|economic evaluation|secondary analysis|post.hoc|subgroup analysis|trial design|rationale and design/i.test(title);
  const score=relevance*10+(primary?controlled?5:review?0:2:review?5:controlled?2:0)+
   (primary&&comparison?2:0)-(ancillary?5:0);
  if(score>top){best={...r,title,abstractText:abstract};top=score;}
 }
 if(!best)reject('SMART_NO_RECORD');
 return best;
}
function excerpt(text){
 if(text.length<=2200)return text;
 // Keep separate, verbatim stretches. Do not join across omitted material.
 const methods=text.search(/\b(?:Methods|METHODS|Design|DESIGN|Participants|PARTICIPANTS)\b/);
 const results=text.search(/\b(?:Main results|Results|Findings|RESULTS|FINDINGS)\b/);
 const start=methods>=0&&(methods<text.length/2||results>methods)?methods:0;
 if(text.length-start<=2200)return text.slice(start);
 const tail=results>start?results:text.length-1400;
 if(tail-start<=700)return text.slice(start,start+2200);
 return text.slice(start,start+700)+'\n[…]\n'+text.slice(tail,tail+1400);
}
export function researchRecord(name,body,requestUrl){
 const r=JSON.parse(body.toString('utf8'));
 const hash=value=>createHash('sha256').update(value).digest('hex');
 let url,title,text,scope;
 if(name==='hub_public_trials'){
  const search=new URL(requestUrl).searchParams;
  const terms=['query.cond','query.intr'].map(k=>search.get(k)).filter(Boolean).map(term);
  if(!terms.length||!Array.isArray(r.studies))reject('SMART_NO_RECORD');
  // Registry ranking can match secondary outcomes alone. Require all
  // requested topics in the title before offering a record for reuse.
  const {nctId,briefTitle}=r.studies.slice(0,30).map(s=>s?.protocolSection?.identificationModule)
   .find(m=>typeof m?.briefTitle==='string'&&terms.every(t=>new RegExp('(?:^|[^a-z0-9])'+t.replaceAll(' ','[ -]+')+'(?=$|[^a-z0-9])','iu').test(m.briefTitle)))??{};
  if(!/^NCT\d{8}$/.test(nctId)||typeof briefTitle!=='string'||!briefTitle.trim())reject('SMART_NO_RECORD');
  url='https://clinicaltrials.gov/study/'+nctId;title=nctId+' · '+briefTitle;
  text='ClinicalTrials.gov registration: '+nctId+'\nBrief title: '+briefTitle;scope='注册记录，非研究结果';
 }else if(name==='hub_public_papers'){
  const params=requestUrl?new URL(requestUrl).searchParams:null;
  const synthesis=params?.get('pageSize')===String(synthesisLimit);
  const rows=r?.resultList?.result;
  const {source,id,title:t,abstractText}=synthesis?paperSelection(rows,params.get('query')??''):rows?.[0]??{};
  if(!/^[A-Z]{2,6}$/.test(source)||!/^[-a-zA-Z0-9_]{1,90}$/.test(id)||typeof t!=='string'||!t.trim())reject('SMART_NO_RECORD');
  url='https://europepmc.org/article/'+source+'/'+id;title=t;
  const abstract=synthesis?excerpt(abstractText):plain(abstractText).slice(0,2200);
  text=t+(abstract?'\n'+abstract:'');scope=synthesis?'Europe PMC 题名与摘要选段，未读全文':abstract?'题名与摘要选段':'仅题名';
 }else reject();
 if(title.length>750||/https?:\/\/|[\r\n]/i.test(title))reject('SMART_NO_RECORD');
 return{kind:'public-research-record',url,title,text,scope,coverage:'webpage-excerpt',retrievedAt:new Date().toISOString(),textHash:hash(text),rawHash:hash(body)};
}
