import {createHash} from 'node:crypto';
import {articleSourceSentences} from './article-source-comparison.mjs';
import {hasArticleQuantity} from './article-numeric-evidence.mjs';

const sha=v=>createHash('sha256').update(v).digest('hex');
const escape=v=>v.replace(/([\\`*_{}\[\]()#+!|<>])/g,'\\$1');
const foreign=/\b(?:previous|prior|hypothetical|quoted|another study|earlier study|literature)\b/i;
const stop=new Set('the a an and or for to of with on in by from at as was were is are had have has than best outcomes results treatment treatments therapies studies compared significant significantly improve improved improving improvement prolonged shortened'.split(' '));
const combinations=quote=>quote.split(/[,;()]|\b(?:and|or|with|compared|improve|improved|improving|prolonged|shortened|had|have|has|were|was|showed|achieved)\b/i).flatMap(part=>[...part.matchAll(/\b[A-Za-z][A-Za-z-]*(?:[ \t]+[A-Za-z][A-Za-z-]*)*(?:\s*\+\s*[A-Za-z][A-Za-z-]*(?:[ \t]+[A-Za-z][A-Za-z-]*)*)+\b/g)]).map(m=>m[0].toLowerCase().replace(/\s+/g,' ').split(/\s*\+\s*/).sort().join(' + ')).sort();
function phrases(quote){
 const words=[...quote.matchAll(/\b[A-Za-z][A-Za-z-]*\b/g)];
 return words.flatMap((m,i)=>{const n=words[i+1];return n&&/^\s+$/.test(quote.slice(m.index+m[0].length,n.index))&&[m[0],n[0]].every(w=>w.length>=3&&!stop.has(w.toLowerCase()))?[m[0]+' '+n[0]]:[];});
}
function source(f,s){
 return{fragmentId:f.id,field:f.field,quote:s.quote,fragmentOffset:s.fragmentOffset,fieldOffset:Number.isSafeInteger(f.offset)?f.offset+s.fragmentOffset:null,textHash:sha(s.quote),locator:f.locator??null};
}

// These are narrow, source-backed facts and unresolved lexical checks. They do
// not translate arbitrary prose, infer aliases, calculate, or certify conflicts.
export function buildArticleSourceReview(pack){
 const items=[],sentences=(pack.fragments??[]).filter(f=>f.complete===true&&['abstract','body'].includes(f.field)).flatMap(f=>articleSourceSentences(f).map(s=>({f,s,source:source(f,s)})));
 const add=(kind,text,sources,detail={})=>{const data={kind,text,sources,...detail};items.push({id:'review-'+sha(JSON.stringify({packHash:pack.packHash,...data})).slice(0,24),...data});};
 let alignmentCount=0;const alignedFragments=new Set();
 for(const a of sentences.filter(x=>x.f.field==='abstract'&&combinations(x.s.quote).length)){
  for(const b of sentences.filter(x=>x.f.field==='body'&&x.f.role==='results'&&combinations(x.s.quote).length)){
   if(foreign.test(a.s.quote)||foreign.test(b.s.quote))continue;
   if(!/\b(?:improved|prolonged|shortened|better|lower|higher|superior|inferior|outcomes)\b/i.test(b.s.quote))continue;
   const common=phrases(a.s.quote).find(p=>!hasArticleQuantity(p)&&phrases(b.s.quote).some(q=>q.toLowerCase()===p.toLowerCase()));
   if(!common||JSON.stringify(combinations(a.s.quote))===JSON.stringify(combinations(b.s.quote)))continue;
   const pair=a.f.id+'|'+b.f.id+'|'+common.toLowerCase();if(alignedFragments.has(pair))continue;alignedFragments.add(pair);
   alignmentCount++;
   if(items.filter(x=>x.kind==='composition-alignment').length>=2)continue;
   add('composition-alignment','摘要与正文出现不同的联合写法，组成／缩写尚未对齐。共同原词为“'+common+'”；这仅是字面定位，不证明结局、人群、时点或比较条件相同，不能据此判定科学矛盾。',[a.source,b.source],{anchor:common,state:'unresolved'});
  }
 }
 let negativeCount=0;
 for(const x of sentences.filter(x=>x.f.field==='body'&&x.f.role==='results'&&!foreign.test(x.f.text))){
  const m=/^The (interventions|treatments|groups) did not (?:show|demonstrate|exhibit) any (?:statistically )?significant differences in (?:improving )?([A-Za-z][A-Za-z -]{3,80}?)(?: \(Fig\. [^()]+\))?\.$/i.exec(x.s.quote);
  if(m&&!hasArticleQuantity(m[2])){
   negativeCount++;if(items.filter(x=>x.kind==='negative-finding').length>=4)continue;
   add('negative-finding','原文报告：'+(m[1].toLowerCase()==='groups'?'各组':'各干预')+'在 '+m[2]+' 方面未见显著差异；这不代表等效，也不能只凭排名判断获益。',[x.source],{outcome:m[2],state:'source-fact'});
  }
 }
 // Planned methods need a protocol identity plus a complete affirmative relation
 // in this study's methods/abstract; mentions in prior work never populate them.
 const protocol=/\b(?:study protocol|trial protocol|protocol for)\b/i.test(pack.source?.title??'')&&sentences.some(x=>/^This protocol details\b/i.test(x.s.quote));
 if(protocol)for(const x of sentences.filter(x=>['methods','abstract'].includes(x.f.role)&&!foreign.test(x.f.text)&&! /\b(?:not|never|no|without|neither|failed)\b/i.test(x.s.quote))){
  const primary=/^The primary outcome is (?:the )?([A-Za-z][A-Za-z -]+(?: \([A-Z]+\))?) at Week \d+, verified via ([A-Za-z][A-Za-z -]+)\.$/.exec(x.s.quote);
  if(primary&&![primary[1],primary[2]].some(hasArticleQuantity))add('planned-primary-outcome','计划的主要结局为 '+primary[1]+'，通过 '+primary[2]+' 确认；时点与完整定义请核对原文。',[x.source],{state:'source-fact'});
  const mixed=/^To assess the [A-Za-z -]+, the [A-Za-z]+ at Week \d+ and Week \d+ will be analyzed together using a linear mixed-effects model for repeated measures, including group, time point \(Week \d+, Week \d+\), and group-by-time interaction as fixed effects, with study center and participant as random effects(?: \(\s*\d+\s*\))?\.$/.test(x.s.quote);
  if(mixed)add('planned-mixed-model','计划采用重复测量线性混合效应模型：组别、时间点及其交互作用为固定效应，研究中心和受试者为随机效应。具体时点与完整定义请核对原文；这是计划的分析方法，不代表疗效已得到验证。',[x.source],{state:'source-fact'});
 }
 return{schema:'rh-article-source-review.v1',packHash:pack.packHash,scope:'selected-complete-source-sentences',items,truncated:alignmentCount>2||negativeCount>4};
}

export function renderArticleSourceReview(review,section){
 const kinds=section==='limitations'?['composition-alignment']:section==='observations'?['negative-finding','planned-primary-outcome','planned-mixed-model']:[];
 const items=review.items.filter(i=>kinds.includes(i.kind));
 if(!items.length)return'';
 return'### '+(items.some(i=>i.kind.startsWith('planned-'))?'原文方法要点':'原文核对要点')+'\n\n'+items.map(i=>escape(i.text)+'\n\n来源片段：'+i.sources.map(s=>s.fragmentId).join('、')+' [1]').join('\n\n')+(review.truncated?'\n\n另有未展示的核对项，本次核对未完成。':'');
}
