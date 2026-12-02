import {createHash} from 'node:crypto';
import {classifyArticleNumbers} from './article-response-numbers.mjs';
import {hasArticleQuantity} from './article-numeric-evidence.mjs';
const fail=()=>{throw Object.assign(Error('ARTICLE_SOURCE_COMPARISON_UNVERIFIED'),{code:'ARTICLE_SOURCE_COMPARISON_UNVERIFIED',status:422});};
const keys=(v,expected)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...expected].sort().join(',');
function sentenceBounds(text){
 const starts=new Set([0]),ends=new Set(),stack=[];
 for(let i=0;i<text.length;i++){
  const ch=text[i];if('([（【'.includes(ch))stack.push(ch);
  else if(')]）】'.includes(ch)){if(stack.length)stack.pop();}
  else if(!stack.length&&/[.!?。！？]/u.test(ch)){
   if(ch==='.'&&(/\d/.test(text[i-1]??'')&&/\d/.test(text[i+1]??'')||/\b(?:Fig|Figs|Dr|No|vs|et al|e\.g|i\.e)\.$/i.test(text.slice(0,i+1))))continue;
   if(i+1<text.length&&!/\s/.test(text[i+1]))continue;
   ends.add(i+1);let next=i+1;while(/\s/.test(text[next]??'')&&next<text.length)next++;starts.add(next);
  }
 }
 return{starts,ends};
}
// Shared only by new source-review receipts; legacy comparison rendering stays
// unchanged. Incomplete trailing text is deliberately not a sentence.
export function articleSourceSentences(fragment){
 const bounds=sentenceBounds(fragment.text);
 return [...bounds.starts].flatMap(start=>{const end=[...bounds.ends].find(i=>i>start);return end===undefined?[]:[{quote:fragment.text.slice(start,end),fragmentOffset:start}];});
}
function source(side,field,fragments,expand=false){
 if(!keys(side,['fragmentId','quote'])||typeof side.quote!=='string'||!side.quote.trim()||side.quote.length>600)fail();
 const f=fragments.find(f=>f.id===side.fragmentId&&f.field===field),at=f?.text.indexOf(side.quote)??-1;
 if(at<0||f.text.indexOf(side.quote,at+1)>=0)fail();
 const bounds=sentenceBounds(f.text);let start=at,end=at+side.quote.length;
 if(side.quote!==side.quote.trim())fail();
 if(expand){
  if(side.quote.length<12)fail();
  start=[...bounds.starts].filter(i=>i<=at).at(-1);end=[...bounds.ends].find(i=>i>=at+side.quote.length);
  if(start===undefined||end===undefined||[...bounds.ends].some(i=>i>start&&i<at+side.quote.length))fail();
 }else if(!bounds.starts.has(start)||!bounds.ends.has(end))fail();
 const quote=f.text.slice(start,end);
 return{fragmentId:f.id,field,quote,textHash:createHash('sha256').update(quote).digest('hex'),fragmentOffset:start,fieldOffset:Number.isSafeInteger(f.offset)?f.offset+start:null,locator:f.locator??null};
}
// This proves exact source membership, not the truth of the model's semantic
// interpretation. Scientific disagreement remains for the researcher to assess.
export function verifySourceComparison(value,pack,{aligned=false,expand=false}={}){
 if(!keys(value,['status','checkedFragmentIds','pairs'])||!['differences','not_identified','insufficient'].includes(value.status)||!Array.isArray(value.checkedFragmentIds)||!value.checkedFragmentIds.length||value.checkedFragmentIds.length>10||new Set(value.checkedFragmentIds).size!==value.checkedFragmentIds.length||!Array.isArray(value.pairs)||value.pairs.length>2)fail();
 const checked=pack.fragments.filter(f=>value.checkedFragmentIds.includes(f.id));
 if(checked.length!==value.checkedFragmentIds.length)fail();
 const paired=checked.some(f=>f.field==='abstract')&&checked.some(f=>f.field==='body');
 if(value.status==='differences'&&(!paired||!value.pairs.length)||value.status==='not_identified'&&!paired||value.status!=='differences'&&value.pairs.length)fail();
 const pairs=value.pairs.map(p=>{
  if(!keys(p,['dimension','summary','abstract','body',...(aligned?['outcome']:[])])||!['intervention','comparator'].includes(p.dimension)||typeof p.summary!=='string'||!p.summary.trim()||p.summary.length>300||/https?:|<[^>]*>|\[[^\]]*\]|fragment-|摘要(?:错误|有误)|正文正确|全文一致|已证实|已核实.*矛盾/u.test(p.summary)||classifyArticleNumbers(p.summary,{fragments:checked},{policy:'qualitative-v4'}).unverified)fail();
  // Legacy prose may allow sourced counts/years; this new warning does not.
  // Only source-checked scientific identifiers retain their original numbers.
  let qualitative=p.summary.normalize('NFKC');
  for(const c of classifyArticleNumbers(p.summary,{fragments:checked},{policy:'qualitative-v4'}).checks)if(['term','source-method'].includes(c.kind))qualitative=qualitative.split(c.value.normalize('NFKC')).join('');
  if(hasArticleQuantity(qualitative))fail();
  const abstract=source(p.abstract,'abstract',checked,expand),body=source(p.body,'body',checked,expand);
  if(aligned){
   if(typeof p.outcome!=='string'||p.outcome.length<4||p.outcome.length>80||!/^\p{L}[\p{L} -]+$/u.test(p.outcome)||!(/[\p{Script=Han}]{4}/u.test(p.outcome)||p.outcome.trim().split(/\s+/).length>=2))fail();
   for(const side of [abstract,body]){const at=side.quote.indexOf(p.outcome);if(at<0||side.quote.indexOf(p.outcome,at+1)>=0||sentenceBounds(side.quote).ends.size!==1)fail();}
   const quotes=(abstract.quote+'\n'+body.quote).replace(/\s+/g,' ');
   for(const [composition] of p.summary.matchAll(/\b[A-Za-z][A-Za-z-]*(?:[ \t]+[A-Za-z][A-Za-z-]*)*(?:\s*\+\s*[A-Za-z][A-Za-z-]*(?:[ \t]+[A-Za-z][A-Za-z-]*)*)+\b/g))if(!quotes.includes(composition.replace(/\s+/g,' ')))fail();
  }
  return{dimension:p.dimension,summary:p.summary,...(aligned?{outcome:p.outcome}:{}),abstract,body};
 });
 const receipt={status:value.status,scope:'selected-interventions-and-comparators',semanticVerification:'researcher-review-required',checkedFragmentIds:value.checkedFragmentIds,pairs};
 const text=pairs.length?'### 原文描述待核对\n\n'+pairs.map(p=>'AI提示：'+p.summary+'\n\n摘要依据：'+p.abstract.fragmentId+'；正文依据：'+p.body.fragmentId+' [1]').join('\n\n')+'\n\n原句已绑定本篇固定选段；描述不同不等于已证实矛盾，不自动裁定哪处正确。请在右侧核对原句、缩写定义及比较条件。':value.status==='insufficient'?'### 原文表述核对\n\n本次选段不足以进行摘要与正文的对应比较；不能据此判断全文一致。':'### 原文表述核对\n\n本次选段未检出可确认的干预组成或比较对象差异；这不代表全文一致。';
 return{receipt,text,partial:value.status!=='not_identified'};
}
