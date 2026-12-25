import{createHash}from'node:crypto';import{paragraphs,completeTextWindow}from'./article-selection-v2.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex'),norm=s=>String(s??'').replace(/\s+/g,' ').trim();
export const ARTICLE_SELECTION_POLICY='rh-article-evidence-v3';
export function articleQuestionIntent(question){if(/结果|疗效|效果|发现|结局|result|effect|outcome/i.test(question))return'results';if(/局限|偏倚|质量|风险|limitation|bias/i.test(question))return'limitations';if(/方法|设计|随机|统计|method|design/i.test(question))return'methods';return'overview';}
export function selectArticleEvidenceV3(item,reading,legacy,question,{selectionVersion=3,targetTable,prioritizeRows=false}={}){
 if(typeof question!=='string'||!question.trim()||question.length>4000)throw Error('ARTICLE_SELECTION_QUESTION_REQUIRED');
 const body=norm(item.body),abstract=item.abstractAiReviewVersion&&item.abstractDisplayVersion?norm(item.abstract):'',table=item.tableAiReviewVersion&&item.tableDisplayVersion?norm(JSON.stringify(item.tables??[])):'';
 const{found,mapping}=paragraphs(reading,body),intent=articleQuestionIntent(question),candidates=[],seen=new Set();
 const caseRole=p=>{
  if(!prioritizeRows)return null;
  for(const title of p.path.slice().reverse()){
   if(/^(?:clinical course(?: and outcomes)?|(?:summary of )?(?:clinical )?outcomes?|findings|results)\b/i.test(title))return 'results';
   if(/^(?:clinical assessment|intervention protocol|assessment and recording|materials and methods|methods)\b/i.test(title))return 'methods';
  }
  return null;
 };
 const role=p=>caseRole(p)??(/limit|局限/i.test(p.path.join(' '))?'limitations':/result|finding|结果/i.test(p.path.join(' '))?'results':/method|方法/i.test(p.path.join(' '))?'methods':/discuss|conclu|讨论|结论/i.test(p.path.join(' '))?'discussion':'body');
 const score=p=>(role(p)===intent?10:0)+(/primary outcome|secondary outcome|effect size|confidence|credible|interval|SMD|mean difference|risk ratio|主要结局|次要结局|效应|可信区间/i.test(p.text)?4:0)+(/limitation|caution|heterogeneity|quality of evidence|not possible|局限|异质性/i.test(p.text)&&intent==='limitations'?8:0);
 const add=p=>{if(!p||seen.has(p.offset))return;seen.add(p.offset);candidates.push({...p,field:'body',role:role(p)});};
 if(abstract)candidates.push({field:'abstract',offset:0,text:abstract,locator:{kind:'field-offset'},role:'abstract',tail:true});
 const sorted=found.slice().sort((a,b)=>score(b)-score(a)||a.offset-b.offset);
 for(const p of sorted.filter(p=>role(p)===intent).slice(0,4))add(p);
 if(selectionVersion===4){
  const methodScore=p=>(prioritizeRows&&/assessment and recording|intervention protocol/i.test(p.path.join(' '))?8:0)+(/statistical|analysis|统计/i.test(p.path.join(' '))?10:0)+(/Bayesian|statistical analysis|random.effects|Markov|Monte Carlo|SUCRA|credible interval|consistency model/i.test(p.text)?5:0)-(/exclusion|inclusion criteria|eligibility|排除|纳入标准/i.test(p.path.join(' '))?20:0);
  add(found.filter(p=>role(p)==='methods'&&methodScore(p)>0).sort((a,b)=>methodScore(b)-methodScore(a)||a.offset-b.offset)[0]);
 }else{
 add(found.filter(p=>role(p)==='methods').sort((a,b)=>(/Bayesian|statistical|analysis|统计/i.test(b.text)?1:0)-(/Bayesian|statistical|analysis|统计/i.test(a.text)?1:0))[0]);
 }

 add(sorted.find(p=>/limitation|caution|quality of evidence|limitations|局限|异质性/i.test(p.text)&&['limitations','discussion'].includes(role(p))));
 if(table){let cursor=0;for(const t of item.tables??[]){const text=norm(JSON.stringify(t)),at=table.indexOf(text,cursor);if(at<0)continue;cursor=at+text.length;if(targetTable&&t!==targetTable)continue;if(!Array.isArray(t.rows)||t.rows.length<2)continue;
  const rows=norm(JSON.stringify(t.rows)),base=text.indexOf(rows);if(base<0)continue;let from=at+base+1;
  const picks=[];
  const mentioned=new Set(prioritizeRows?question.toUpperCase().match(/[A-Z][A-Z0-9-]{1,31}/g)??[]:[]);
  for(let row=1;row<t.rows.length;row++){const value=norm(JSON.stringify(t.rows[row])),offset=table.indexOf(value,from);if(offset<0||offset>=at+text.length)continue;from=offset+value.length;if(value.length>1200)continue;
   const label=t.rows[row]?.[0],priority=prioritizeRows&&typeof label==='string'&&(label.toUpperCase().match(/[A-Z][A-Z0-9-]{1,31}/g)??[]).some(word=>mentioned.has(word));
   picks.push({priority,fragment:{field:'table',offset,text:value,complete:true,role:'table',locator:{kind:'table',...(prioritizeRows?{label:norm(t.label)}:{}),tableId:t.id??null,caption:norm(t.caption??t.title??t.label??''),columns:t.rows.filter((r,index)=>index===0&&r.every(cell=>typeof cell==='string')||r.length>0&&r.every(cell=>cell?.kind==='th'&&cell?.scope==='col')),rowIndex:row,rowsTotal:t.rows.length,footnote:norm(t.footnote).slice(0,1200)}}});if(!prioritizeRows&&row>=2)break;
  }
  picks.sort((a,b)=>Number(b.priority)-Number(a.priority));
  candidates.push(...picks.slice(0,2).map(x=>x.fragment));
 }}

 for(const p of sorted)add(p);if(!found.length)candidates.push({field:'body',offset:0,text:body,role:'body',locator:{kind:'field-offset'}});
 if(targetTable){
  // Reserve an excerpt for each requested section before filling the rest
  // with high-scoring paragraphs from a single long section.
  const requested=[['methods',/方法|methods?/i],['results',/结果|结局|results?|findings/i],
   ['discussion',/讨论|discussion/i],['limitations',/局限|limitations?/i]];
  const first=new Set(requested.filter(([,pattern])=>pattern.test(question))
   .map(([name])=>candidates.find(c=>c.role===name)).filter(Boolean));
  const rank=c=>c.field==='table'?0:first.has(c)?1:2;
  candidates.sort((a,b)=>rank(a)-rank(b));
 }
 const fragments=[];let remaining=10000;
 for(const c of candidates){if(fragments.length>=10||!remaining)break;const w=c.field==='table'?{text:c.text,offset:0,complete:true}:completeTextWindow(c.text,Math.min(1200,remaining),c.tail);if(!w.text||!w.complete||w.text.length>remaining)continue;const offset=c.offset+w.offset;if(fragments.some(f=>f.field===c.field&&offset<f.offset+f.length&&f.offset<offset+w.text.length))continue;fragments.push({id:'fragment-'+(fragments.length+1),field:c.field,offset,length:w.text.length,text:w.text,textHash:hash(w.text),locator:c.locator,complete:true,role:c.role});remaining-=w.text.length;}
 const sections=Object.fromEntries(['methods','results','discussion'].map(r=>[r,fragments.find(f=>f.role===r)?.locator.section??null]));
 const omissions=['image-pixels','supplement-content','unselected-text'];for(const r of ['methods','results','limitations'])if(!fragments.some(f=>f.role===r))omissions.push(r+'-not-selected');if(table&&!fragments.some(f=>f.field==='table'))omissions.push('table-rows-not-selected');if(mapping.failedAnchors.length)omissions.push('body-mapping-incomplete');
 const pack={binding:legacy.binding,policyVersion:selectionVersion===4?'rh-article-evidence-v4':ARTICLE_SELECTION_POLICY,source:legacy.source,coverage:{notice:'基于针对本次问题选取的原文证据，非全文逐字审阅',fields:[...new Set(fragments.map(f=>f.field))],characters:10000-remaining,sections,mapping,selection:{question:question.trim(),questionHash:hash(question.trim()),intent},locator:found.length?'jats-and-field-offset':'field-offset'},omissions,fragments};return{...pack,packHash:hash(JSON.stringify(pack))};
}
