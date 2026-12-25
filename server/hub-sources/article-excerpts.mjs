import {createHash} from 'node:crypto';
import {paragraphs} from './article-selection-v2.mjs';
import {selectArticleEvidenceV3} from './article-selection-v3.mjs';

export const excerptVersion='rh-article-evidence-v5';
export const tableVersion='rh-article-evidence-v6';
const hash=s=>createHash('sha256').update(s).digest('hex');
const norm=s=>String(s??'').replace(/\s+/g,' ').trim();
const tableRef=/(?:表格?|table)\s*([sS]?\d+[a-z]?)\b/ig;
const key=s=>s.toUpperCase();
export const translationRequested=q=>/翻译|双语|translate\b|译成中文|译为中文/i.test(q.replace(/(?:不要|无需|不需要|不做)(?:再)?(?:进行)?翻译/g,''));
export function articleSelectionOptions(text){
 return {question:text,policyVersion:translationRequested(text)?excerptVersion:new RegExp(tableRef).test(text)?tableVersion:'rh-article-evidence-v4'};
}
const stop=message=>{throw Object.assign(Error(message),{code:'ARTICLE_EXCERPT_UNAVAILABLE',status:422,publicMessage:message});};
const tableMissing=()=>stop('无法在本篇已授权材料中唯一定位指定表格或脚注。请核对原表编号和可读范围。');
const segmentMissing=()=>stop('找不到对应的完整选段。请核对原文，指定摘要、方法或结果中的一段。');
const tooLong=()=>stop('一次只翻译短选段。请指定摘要、结果第 1 段或带编号的表格脚注。');
function resolveTable(item,q){
 const ids=[...new Set(Array.from(q.matchAll(tableRef),m=>key(m[1])))];
 if(!ids.length&&!/脚注|表注|footnote/i.test(q))return null;
 if(!item.tableDisplayVersion||!item.tableAiReviewVersion||ids.length>1)tableMissing();
 const list=item.tables??[];
 const matches=list.filter(t=>{
  if(!ids.length)return true;
  const label=norm(t.label)||norm(t.caption)||norm(t.title);
  const name=label.match(/^(?:table|表格?)\s*([sS]?\d+[a-z]?)\b/i)?.[1];
  const id=String(t.id??'').match(/^(?:table|tbl|t)[-_]?([sS]?\d+[a-z]?)$/i)?.[1];
  return key(name||id||'')===ids[0];
 });
 if(matches.length!==1)tableMissing();
 return matches[0];
}
function translationFragments(item,reading,q,target){
 if(/全文|整篇|全篇|所有表|全部章节|full[- ]text|entire article|译成英文|译为英文|中译英/i.test(q))tooLong();
 const parts=[];
 function add(field,role,text,offset,locator){
  if(!text||offset<0||!/[\p{L}]/u.test(text))segmentMissing();
  if(text.length>1200||parts.length>=6||parts.reduce((n,p)=>n+p.length,0)+text.length>2400)tooLong();
  parts.push({id:'fragment-'+(parts.length+1),field,role,text,textHash:hash(text),offset,length:text.length,complete:true,locator});
 }
 if(/摘要|abstract/i.test(q)){
  if(!item.abstractDisplayVersion||!item.abstractAiReviewVersion)segmentMissing();
  add('abstract','abstract',norm(item.abstract),0,{kind:'field-offset'});
 }
 const body=norm(item.body);
 const {found}=paragraphs(reading,body);
 const roles=[['methods',/方法|methods?/i,/方法|methods?/i],['results',/结果|results?/i,/结果|results?|findings/i],['discussion',/讨论|discussion/i,/讨论|discussion/i]];
 const wanted=roles.filter(([,r])=>r.test(q));
 const ordinals=Array.from(q.matchAll(/第\s*([一二三四五六七八九十\d]+)\s*段/g),m=>Number(m[1])||'一二三四五六七八九十'.indexOf(m[1])+1);
 if(ordinals.length>1||ordinals.length&&(ordinals[0]<1||wanted.length!==1||parts.length))segmentMissing();
 for(const [role,,section] of wanted){
  const matches=found.filter(p=>p.path.some(title=>section.test(title)));
  if(!matches.length)segmentMissing();
  const selected=ordinals.length?[matches[ordinals[0]-1]]:matches;
  for(const p of selected){
   if(!p)segmentMissing();
   if(parts.some(f=>f.field==='body'&&f.offset===p.offset))continue;
   add('body',role,p.text,p.offset,p.locator);
  }
 }
 if(target){
  if(!/脚注|表注|footnote/i.test(q))stop('请指定要翻译的表格脚注。核对表格数据请直接询问表号和结果。');
  const text=norm(target.footnote);
  if(!text||typeof target.footnote!=='string')tableMissing();
  const tables=norm(JSON.stringify(item.tables)),encoded=norm(JSON.stringify(target));
  const pos=tables.indexOf(encoded),field=encoded.lastIndexOf('"footnote":'+JSON.stringify(text));
  if(pos<0||field<0)tableMissing();
  const offset=pos+field+'"footnote":"'.length;
  if(tables.slice(offset,offset+text.length)!==text)tableMissing();
  add('table','footnote',text,offset,{
   kind:'table-footnote',tableId:target.id??null,label:norm(target.label??target.id),caption:norm(target.caption??target.title),field:'footnote'
  });
 }
 if(!parts.length)segmentMissing();
 return parts;
}
export function selectArticleExcerpts(item,reading,legacy,question,version=excerptVersion){
 const q=question.trim(),target=resolveTable(item,q),translate=translationRequested(q);
 if(!translate){
  if(!target)tableMissing();
  // Use the original full table array so offsets still address the sealed field.
  const pack=selectArticleEvidenceV3(item,reading,legacy,q,{selectionVersion:4,targetTable:target,prioritizeRows:version===tableVersion});
  if(!pack.fragments.some(f=>f.field==='table'))tableMissing();
  pack.policyVersion=version;
  delete pack.packHash;
  return {...pack,packHash:hash(JSON.stringify(pack))};
 }
 if(version!==excerptVersion)segmentMissing();
 const fragments=translationFragments(item,reading,q,target);
 const pack={binding:legacy.binding,source:legacy.source,policyVersion:excerptVersion,fragments,
  coverage:{notice:'仅翻译本次指定的原文选段',selection:{question:q,questionHash:hash(q),intent:'translation'},
   characters:fragments.reduce((n,f)=>n+f.length,0),fields:[...new Set(fragments.map(f=>f.field))]},
  omissions:['unselected-text','image-pixels','supplement-content']};
 return {...pack,packHash:hash(JSON.stringify(pack))};
}
