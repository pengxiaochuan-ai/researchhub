import {isDeepStrictEqual} from 'node:util';
import {researchQuestion} from './research-question.mjs';
import {comparableIndexQuery,readComparableIndex} from './research-index.mjs';
import {digest,invalid} from './research-index-http.mjs';

const unsupported=()=>{throw Object.assign(Error('REVIEW_DISCOVERY_UNSUPPORTED'),{code:'REVIEW_DISCOVERY_UNSUPPORTED',status:422});};
const period=year=>year===null?null:{start:year+'-01-01',end:year+'-12-31'};
// This public vocabulary extends the question compiler only for the confirmed
// contrast below. Never translate or interpolate an arbitrary idea into a query.
const antidepressants=['antidepressant','antidepressants','antidepressant drug','antidepressant medication'];
function contrast(topic,hypothesis,sources){
 const {text,ids}=hypothesis??{};
 if(typeof text!=='string'||text.length>350||!Array.isArray(ids)||!ids.length||ids.length>10||
  !Array.isArray(sources)||sources.length>10||!sources.every(s=>typeof s?.id==='string'&&/^W(?:[1-9]|10)$/.test(s.id))||
  new Set(sources.map(s=>s.id)).size!==sources.length||!ids.every(id=>sources.some(s=>s.id===id&&s.coverage==='abstract')))unsupported();
 // Recognize both arm orders, an explicit population and a bounded
 // efficacy question. Any residual age, comorbidity, intervention or other
 // endpoint invalidates the match rather than silently dropping a constraint.
 const q=text.normalize('NFKC').replace(/[\s,]/gu,'');
 const condition=q.match(/(?:针对|对于|治疗|用于|在|对)?抑郁症(?:患者|人群)?(?:中)?的?/u);
 if(!condition)unsupported();
 const remainder=q.replace(condition[0],'');
 const joint=remainder.match(/(针刺|针灸|电针)(?:联合|配合|结合|加用|\+)抗抑郁药物?(?:治疗)?组?/u);
 const control=remainder.match(/(?:(?:单用|仅用|单独使用|仅使用|单独应用)抗抑郁药物?(?:治疗)?|抗抑郁药物?(?:单用|单独使用|单药治疗|单独治疗))组?/u);
 if(!joint||!control||![joint[1]+'干预抑郁症','针灸干预抑郁症'].includes(topic))unsupported();
 const template=remainder.replace(joint[0],'I').replace(control[0],'C');
 const match=template.match(/^(?:I(?:与|和|较|对比|相比于?|vs)C(?:相比|比较)?|(?:与C相比|相比于?C|C(?:与|和|对比|vs))I(?:相比|比较)?)的?(.+)\?$/iu);
 const efficacy=/^(?:(?:临床)?(?:效果|疗效)(?:差异)?(?:如何|怎样|是否具有临床意义|是否有临床意义|是否有差异|有何差异|有何不同)|(?:是否|能否|是否能|是否可以)(?:改善(?:抑郁)?症状|(?:影响|提高|改善)(?:临床)?(?:效果|疗效))|(?:抑郁)?症状改善(?:情况)?如何)$/u;
 if(!match||!efficacy.test(match[1]))unsupported();
 return joint[1]+'联合抗抑郁药与单用抗抑郁药比较';
}

export function previewReviewDiscovery({kind,plan,hypothesis,sources,asOf}){
 if(!['trend','novelty'].includes(kind)||typeof asOf!=='string'||!/^\d{4}-\d\d-\d\d$/.test(asOf)||
  !Number.isFinite(Date.parse(asOf))||new Date(asOf).toISOString().slice(0,10)!==asOf||Number(asOf.slice(0,4))<1002||
  typeof plan?.topic!=='string'||plan.topic.length>128)unsupported();
 const verified=researchQuestion(plan.topic,{asOf});
 if(!verified||verified.topic!==plan.topic||!verified.topic.includes('干预')||
  verified.terms?.length!==2||!isDeepStrictEqual(plan.terms,verified.terms))unsupported();
 const {topic,terms}=verified,indexes=['europepmc','pubmed'];
 const comparison=kind==='novelty'?contrast(topic,hypothesis,sources):null;
 if(comparison)terms.push([...antidepressants]);
 const current=Number(asOf.slice(0,4)),years=comparison?[]:[current-2,current-1];
 const queries=indexes.flatMap(index=>(comparison?[null]:years).map(year=>({
  index,year,query:comparableIndexQuery({index,terms,date:period(year)}),
 })));
 return {kind,topic,terms,indexes,years,comparison,queries};
}

const normalize=r=>({pmid:String(r.pmid??'').trim(),doi:String(r.doi??'').trim().toLowerCase().replace(/^https?:\/\/(?:dx\.)?doi\.org\//,''),url:r.url,id:r.id});
const same=(a,b)=>Boolean(a.pmid&&a.pmid===b.pmid||a.doi&&a.doi===b.doi||a.url&&a.url===b.url);
const conflict=(a,b)=>Boolean(a.pmid&&b.pmid&&a.pmid!==b.pmid||a.doi&&b.doi&&a.doi!==b.doi);
function deduplicate(batches,prior){
 const groups=[];
 for(const {receipt,sources} of batches){
  receipt.crossDuplicates=0;receipt.sameIndexDuplicates=0;receipt.identifierConflicts=0;
  for(const row of sources){
   const ref=normalize(row),previous=prior.filter(p=>same(ref,p));
   const found=groups.filter(g=>g.year===receipt.year&&g.refs.some(r=>same(ref,r)));
   if(found.length>1||found[0]?.refs.some(r=>conflict(ref,r))||previous.some(p=>conflict(ref,p))){
    receipt.identifierConflicts++;
    receipt.status='partial';receipt.reason??='RESEARCH_INDEX_IDENTITY_CONFLICT';continue;
   }
   const group=found[0]??{year:receipt.year,indexes:new Set(),previousIds:new Set(),refs:[],rows:[]};
   if(!found.length)groups.push(group);
   else if(group.indexes.has(receipt.index))receipt.sameIndexDuplicates++;
   else receipt.crossDuplicates++;
   group.indexes.add(receipt.index);group.refs.push(ref);group.rows.push(row);
   for(const p of previous)group.previousIds.add(p.id);
  }
 }
 return groups;
}

// Two explicit arms in one contiguous methods sentence. A mention of a drug,
// a review of other trials, or an unspecified "control" is insufficient.
const combination=/(?:\b(?:electro[- ]?)?acupuncture\b|电针|针刺|针灸)\s*(?:combined with|in combination with|plus|added to|as an adjunct to|联合|配合|加用|\+)\s*(?:an?\s+)?(?:antidepressants?\b|抗抑郁药)|(?:\bantidepressants?(?:\s+(?:drugs?|medications?|treatment|therapy))?|抗抑郁药物?)\s*(?:combined with|plus|联合|配合|加用|\+)\s*(?:\b(?:electro[- ]?)?acupuncture\b|电针|针刺|针灸)/iu;
const single=/(?:\bantidepressants?(?:\s+(?:drugs?|medications?|treatment|therapy))?\s+(?:alone|only|monotherapy)\b|\bonly\s+antidepressants?\b|(?:单用|单独使用|仅用)抗抑郁药|抗抑郁药物?(?:单用|单独治疗|单药治疗))/iu;
const different=/\b(?:placebo|sham acupuncture|waiting list|waitlist|no treatment)\b|安慰剂|等待组|假针|不治疗/iu;
const arms=/\s+(?:versus|vs\.?|or|whereas|while|compared (?:with|to))\s+|(?:与|相比于|对比|而|[，,](?=对照组|控制组))/iu;
// Match only explicit two-arm assignments. A general mention of a drug, or
// two loosely related phrases in one abstract, cannot establish monotherapy.
const namedDrug=/^(venlafaxine|fluoxetine|sertraline)\b/iu;
const dosage=/^(?: hydrochloride)?(?: (?:extended|sustained)[ -]release)?(?: (?:capsules?|tablets?))?(?: (?:alone|only|monotherapy))?(?:,? \d+(?:\.\d+)? (?:mg|mcg)(?: (?:once |twice )?daily)?)?(?: for \d+ (?:days?|weeks?|months?))?$/iu;
const addedNeedling=/^ (?:plus|combined with|and|\+) (?:(?:[a-z]+-regulating|traditional|manual|scalp|body|conventional) )?(?:electro[- ]?)?acupuncture(?:, \d+ sessions? per week(?: for \d+ weeks?)?)?$/iu;
function namedComparison(joint,control,needle){
 const both=[joint,control].map(part=>part.match(/\b(?:group|arm) \(([^()]+)\)[.]?$/iu)?.[1]);
 if(both.some(body=>!body))return false;
 const [combined,alone]=both;
 if(!needle.test(combined)||/\b(?:sham|placebo|psychotherapy|acupuncture|counseling|CBT|plus)\b|\+/iu.test(control))return false;
 const drug=combined.match(namedDrug)?.[1];
 if(!drug||drug.toLowerCase()!==alone.match(namedDrug)?.[1]?.toLowerCase())return false;
 return dosage.test(alone.slice(drug.length))&&addedNeedling.test(combined.slice(drug.length));
}
function comparisonEvidence(row,comparison){
 if(row.coverage!=='abstract'||!/(?:\bdepression\b|\bdepressive disorder\b|\bMDD\b|抑郁症)/iu.test(row.title+' '+row.text)||
  /\b(?:protocol|review|meta[- ]analysis|mice|rats?|animal)\b|综述|方案|动物/iu.test([row.title,...row.types].join(' ')))return null;
 const needle=comparison.startsWith('电针')?/electro[- ]?acupuncture|电针/iu:/\bacupuncture\b|针刺|针灸/iu;
 let alternative;
 for(const raw of row.text.split(/(?<!\bvs\.)(?<=[.!?])\s+|(?<=[。！？])\s*/iu)){
  const quote=raw.trim();
  if(quote.length>500||!/[.!?。！？]$/u.test(quote)||/\b(?:not|without|may|could|will|hypothesis|neither)\b|未|并非|拟|没有/iu.test(quote))continue;
  if(!/\b(?:assigned|allocated|randomi[zs]ed|received|compared|treated|divided|enrolled)\b|随机分|分配|接受|对照组/iu.test(quote))continue;
  const parts=quote.split(arms);
  if(parts.length!==2)continue;
  for(const [joint,control] of [parts,[...parts].reverse()]){
   if(!needle.test(joint)||different.test(joint))continue;
   if(/\b(?:assigned|allocated|randomi[zs]ed)\b/iu.test(quote)&&!different.test(control)&&
      (quote.match(/\b(?:group|arm) \(/giu)??[]).length===2&&namedComparison(joint,control,needle))
    return {match:'candidate',quote};
   if(!combination.test(joint))continue;
   if(single.test(control)&&!different.test(control)&&!/\b(?:plus|combined|(?:electro[- ]?)?acupuncture|and|alone with)\b|联合|配合|针刺|电针|针灸|\+/iu.test(control))
    return {match:'candidate',quote};
   if(different.test(control)&&!single.test(control))alternative={match:'different',quote};
  }
 }
 return alternative;
}
function presentPaper(group,comparison){
 const choices=group.rows.map(row=>({row,evidence:comparisonEvidence(row,comparison)}));
 const {row,evidence}=choices.find(r=>r.evidence?.match==='candidate')??choices.find(r=>r.evidence)??choices.find(r=>r.row.coverage==='abstract')??choices[0];
 const {title,url,index,pmid,doi,date,coverage,truncated,retrievedAt:checkedAt}=row;
 const previousIds=[...group.previousIds],match=evidence?.match??'unclear',quote=evidence?.quote??null;
 return {title,url,index,indexes:[...group.indexes],pmid,doi,date,coverage,truncated,checkedAt,
  overlap:previousIds.length>0,previousIds,match,candidate:match==='candidate',quote,quoteHash:quote?digest(quote):null};
}

export async function runReviewDiscovery(input,{authorize,signal,fetchImpl}={}){
 const proposal=previewReviewDiscovery(input);
 if(typeof authorize!=='function')invalid('HUB_NETWORK_DISABLED');
 const {kind,indexes,queries,terms,comparison}=proposal;
 const prior=comparison?input.sources.map(normalize):[];
 // Separate bounded lanes keep both PubMed requests behind the native shared
 // rate limiter. Revoke either lane immediately when an authorization fails.
 const controller=new AbortController();
 const deadline=signal?AbortSignal.any([controller.signal,signal]):controller.signal;
 const tasks=indexes.map(async index=>{
  const lane=[];
  for(const task of queries.filter(q=>q.index===index)){
   const page=await readComparableIndex({index,terms,date:period(task.year)},{authorize,signal:deadline,fetchImpl});
   lane.push({...page,receipt:{...page.receipt,year:task.year}});
  }
  return lane;
 });
 let batches;
 try{batches=(await Promise.all(tasks)).flat();}
 catch(error){controller.abort();throw error;}
 const groups=deduplicate(batches,prior);
 const receipts=batches.map(b=>b.receipt);
 const status=receipts.every(r=>r.status==='complete')?'complete':receipts.every(r=>r.status==='failed')?'failed':'partial';
 const trends=kind==='trend'?indexes.map(index=>{
  const [previous,current]=receipts.filter(r=>r.index===index).map(r=>r.status==='failed'?null:r.total);
  return {index,previous,current,change:previous===null||current===null?null:current-previous};
 }):[];
 const papers=comparison?groups.map(group=>presentPaper(group,comparison)):[];
 const limitations=[
  '各库按题名和摘要独立检索，每次只读取首批最多 10 条。命中数按索引回执列出，未将不同数据库相加。',
  '重复题录依据 PMID、DOI 或同一来源链接识别，题名相似不足以认定重复。',
  ...(comparison?[
   '本次查新不限定发表年份。新增仅指本次题录未出现在原选篇中，未检出或检索中断不能证明首创。',
   '候选只说明摘要提及相关分组。请逐篇核对原文中的诊断、针刺方式、药物单用对照和临床结局，不能由题录推断疗效。',
  ]:[
   '变化为后一完整年度的命中量减去前一年度。各库收录范围和日期口径不同，不能据此推断疗效或研究质量。',
  ]),
  ...(status==='complete'?[]:['部分资料未能核实，请查看各库回执。检索失败不计作零命中。']),
 ];
 return {...proposal,status,receipts,trends,papers,limitations};
}
