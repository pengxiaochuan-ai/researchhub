import {safePublicQuery} from './smart-search-contract.mjs';
import {createHash} from 'node:crypto';

const registry='https://clinicaltrials.gov/api/v2/studies';
const papers='https://www.ebi.ac.uk/europepmc/webservices/rest/search';
const tool=(name,description,fields)=>({type:'function',function:{name,description,parameters:{
 type:'object',properties:Object.fromEntries(fields.map(f=>[f,{type:'string'}])),required:fields,additionalProperties:false,
}}});
const trials=tool('hub_public_trials','在 ClinicalTrials.gov 查找相关注册记录。仅提取公开疾病和干预的英文检索词，未指定的一项用空串。',['condition','intervention']);
const article=tool('hub_public_papers','在 Europe PMC 查找相关论文。仅传公开的简短英文关键词，不传问题全文。',['keywords']);
export function researchTool(query){
 if(/https?:|官网|官方网站|ChiCTR|中国临床试验注册|WHO ICTRP/i.test(query))return null;
 if(/临床(?:试验|研究)?(?:注册|登记)|注册(?:号|记录|试验)|ClinicalTrials\.gov|trial registr/i.test(query))return trials;
 if(/论文|文献|期刊|Europe PMC/i.test(query))return article;
 return null;
}
const reject=(code='SMART_TOOL_INPUT')=>{throw Object.assign(Error(code),{code});};
function term(s){
 if(typeof s!=='string'||s.length>100||!/^\p{L}[\p{L}\p{N} -]+$/u.test(s)||/\d{6}|(?:Internal|private|secret|patient|subject|account|tenant)\b|被试|住院|病历|患者|内部|课题编号/iu.test(s))reject();
 return safePublicQuery(s);
}
// The model proposes search fields only. OpenCode receives the actual fixed
// HTTPS read as its tool call. No model-authored hosts, paths or filters.
export function researchRequest(name,args){
 if(name==='hub_public_trials'&&Object.keys(args).sort().join(',')==='condition,intervention'){
  const url=new URL(registry);
  if(args.condition!=='')url.searchParams.set('query.cond',term(args.condition));
  if(args.intervention!=='')url.searchParams.set('query.intr',term(args.intervention));
  if(!url.search)reject();
  url.searchParams.set('fields','NCTId,BriefTitle');url.searchParams.set('pageSize','30');return url.href;
 }
 if(name==='hub_public_papers'&&Object.keys(args).join(',')==='keywords'){
  const url=new URL(papers);
  url.searchParams.set('query',term(args.keywords));url.searchParams.set('format','json');
  url.searchParams.set('pageSize','1');url.searchParams.set('resultType','core');return url.href;
 }
 reject();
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
  const {source,id,title:t,abstractText}=r?.resultList?.result?.[0]??{};
  if(!/^[A-Z]{2,6}$/.test(source)||!/^[-a-zA-Z0-9_]{1,90}$/.test(id)||typeof t!=='string'||!t.trim())reject('SMART_NO_RECORD');
  url='https://europepmc.org/article/'+source+'/'+id;title=t;
  const abstract=typeof abstractText==='string'?abstractText.replace(/<[^>]*>/gu,'').slice(0,2200):'';
  text=t+(abstract?'\n'+abstract:'');scope=abstract?'题名与摘要选段':'仅题名';
 }else reject();
 if(title.length>750||/https?:\/\/|[\r\n]/i.test(title))reject('SMART_NO_RECORD');
 return{kind:'public-research-record',url,title,text,scope,coverage:'webpage-excerpt',retrievedAt:new Date().toISOString(),textHash:hash(text),rawHash:hash(body)};
}
