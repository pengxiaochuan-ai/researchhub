// Classify only what has an explicit, selected source counterpart. A match is
// lexical/relational evidence, never proof that a whole scientific claim is true.
import {hasArticleQuantity,stripSourcedCaseCount,stripSourcedFollowupDuration} from './article-numeric-evidence.mjs';
const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const types=[['RCT','(?:randomized controlled (?:study|trial)|RCT)'],['随机对照研究','randomized controlled (?:study|trial)'],['随机对照试验','randomized controlled (?:study|trial)'],['meta分析','meta-analysis'],['荟萃分析','meta-analysis'],['系统综述','systematic review'],['队列研究','cohort study']];
const numberWords=['','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve'];
const chinese=['','一','二','三','四','五','六','七','八','九','十','十一','十二'];
export function classifyArticleNumbers(text,pack,{policy='legacy'}={}){
 let remainder=text.normalize('NFKC'),unmatchedCount=false;const checks=[],fragments=pack.fragments??[];
 if(['qualitative-v4','qualitative-v5'].includes(policy))remainder=remainder.replace(/(本研究|本文)(?:是|为)(?:一项|一篇|一份)(?=系统综述|贝叶斯网络荟萃分析|随机对照试验|队列研究)/gu,'$1为');
 if(policy==='qualitative-v5')remainder=remainder.replace(/这是一项(?=(?:前瞻性[、，, ]*)?(?:多中心[、，, ]*)?(?:随机[、，, ]*)?(?:假针对照[、，, ]*)?(?:试验|临床试验|研究|系统综述|队列研究))/gu,'这是');
 if(['qualitative-v2','qualitative-v3','qualitative-v4','qualitative-v5'].includes(policy)){
  remainder=remainder.replace(/一定(?=(?:的)?(?:局限|主观|偏倚|异质|不确定|风险|参考价值))/gu,'某种');
  remainder=remainder.replace(/(?<![A-Za-z0-9\p{Script=Greek}./+−-])RoB\s*2(?:\.0)?(?![A-Za-z0-9\p{Script=Greek}/+−-]|\.[0-9A-Za-z\p{Script=Greek}])/giu,term=>{const f=fragments.find(f=>/(?<![A-Za-z0-9\p{Script=Greek}./+−-])RoB\s*2(?:\.0)?(?![A-Za-z0-9\p{Script=Greek}/+−-]|\.[0-9A-Za-z\p{Script=Greek}])/iu.test(f.text));if(!f)return term;checks.push({kind:'source-method',value:term,fragmentId:f.id});return'偏倚风险工具';});
 }
 remainder=remainder.replace(/[A-Za-z][A-Za-z0-9\p{Script=Greek}/+−-]*/gu,token=>{
  if(!/\d/.test(token))return token;
  const f=fragments.find(f=>new RegExp('(?<![A-Za-z0-9\\p{Script=Greek}/+−-])'+escape(token)+'(?![A-Za-z0-9\\p{Script=Greek}/+−-])','u').test(f.text.normalize('NFKC')));
  if(!f)return token;checks.push({kind:'term',value:token,fragmentId:f.id});return'';
 });
 remainder=remainder.replace(/(?:([一二两三四五六七八九十\d]+)(?:项|篇))?\b((?:18|19|20|21)\d{2})年(?:的)?(?:([一二两三四五六七八九十\d]+)(?:项|篇))?(meta分析|荟萃分析|系统综述|RCT|随机对照研究|随机对照试验|队列研究)/giu,(all,before,year,after,type)=>{
  if(before&&after){unmatchedCount=true;return all;}const count=before??after;
  const sourceType=types.find(([name])=>name.toLowerCase()===type.toLowerCase())?.[1];
  const f=sourceType&&fragments.find(f=>{const m=new RegExp('\\b'+year+'[ -]+(?:'+sourceType+')\\b','i').exec(f.text);return m&&!/\b(?:no|not|without|neither|planned|proposed|hypothetical)\b/i.test(f.text.slice(Math.max(0,m.index-48),m.index));});
  if(!f)return all;
  if(count){const at=f.text.indexOf(year),prefix=f.text.slice(Math.max(0,at-24),at);if(!['一','1'].includes(count)||!/\b(?:a|one|1)\s*$/i.test(prefix)){unmatchedCount=true;return all;}checks.push({kind:'study-count',value:'1',object:type,fragmentId:f.id});}
  checks.push({kind:'citation-year',value:year,object:type,fragmentId:f.id});return'';
 });
 remainder=remainder.replace(/([一二两三四五六七八九十\d]+)(?:项|篇)(RCT|随机对照研究|随机对照试验|meta分析|荟萃分析|系统综述|队列研究)/giu,(all,count,type)=>{
  const n=/^\d+$/.test(count)?Number(count):count==='两'?2:chinese.indexOf(count),sourceType=types.find(([name])=>name.toLowerCase()===type.toLowerCase())?.[1];
  if(n<1||n>12||!sourceType){unmatchedCount=true;return all;}
  const expression=new RegExp('(?<![A-Za-z0-9-])(?:'+n+'|'+numberWords[n]+') '+sourceType+' (?:found|showed|reported|demonstrated)\\b','i');
  const f=fragments.find(f=>{const match=expression.exec(f.text);if(!match)return false;const prefix=f.text.slice(Math.max(0,match.index-48),match.index);return !/\b(?:no|not|neither|planned|proposed)\b|\b(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)(?:[- ]and)?[- ]*$/i.test(prefix);});
  if(!f){unmatchedCount=true;return all;}checks.push({kind:'study-count',value:String(n),object:type,fragmentId:f.id});return type;
 });

 if(['qualitative-v3','qualitative-v4','qualitative-v5'].includes(policy)){
  remainder=remainder.replace(/仅一篇(?:为|是)英文/gu,term=>{const f=fragments.find(f=>f.text.split(/(?<=[.!?。])\s+/u).some(sentence=>/(?:articles|studies|trials)[^.!?。]{0,140}only one was in English\b/i.test(sentence)&&!/\b(?:not|no|hypothetical|planned|previous)\b/i.test(sentence)));if(!f)return term;checks.push({kind:'source-language-count',value:'1',object:'English article',fragmentId:f.id});return'';});
  if(/[零〇一二两三四五六七八九十百千万亿]+(?:余|多)?(?:篇|种|项|名|例|人)(?![A-Za-z])/u.test(remainder))unmatchedCount=true;
 }
 const caseFree=stripSourcedCaseCount(remainder,pack);if(caseFree!==remainder)checks.push({kind:'case-count',value:'1'});
 const followup=stripSourcedFollowupDuration(caseFree,pack);if(followup.text!==caseFree)checks.push({kind:'followup-duration',fragmentId:followup.numericEvidence[0]?.fragmentId});
 return{unverified:unmatchedCount||hasArticleQuantity(followup.text),checks,numericEvidence:followup.numericEvidence};
}
