import React,{useState} from 'react';
import {FormPreview} from './CaptureFields.jsx';
import {Button} from './Components.jsx';
import {availableRequirement} from '../../src/formal-preparation-fill.js';
import {instrumentMeta,matchesInstrument,referenceHits,visitVersions} from '../../src/visit-instruments.js';

export function InstrumentSearch({value,onChange}){
 return <label className="ep-label">查找表单或量表
  <input type="search" value={value} maxLength={100} placeholder="输入名称、缩写或测量内容"
   onKeyDown={e=>{if(e.key==='Enter')e.preventDefault();}} onChange={e=>onChange(e.target.value)}/>
 </label>;
}

export function InstrumentPreview({form,summary='查看填写内容'}){
 const [open,setOpen]=useState(false);
 const meta=instrumentMeta(form);
 return <details onToggle={e=>setOpen(e.currentTarget.open)}>
  <summary>{summary}</summary>
  {open&&<>
   <p>{meta&&meta.category+' · '}{form.allowedCaptureModes?.includes('patient_h5')?'现场或受试者自填':'研究人员录入'} · 试填不会保存</p>
   <FormPreview key={form.id} schema={form.schema}/>
  </>}
 </details>;
}

export function AssignedVersions({data,visits,active}){
 const rows=visitVersions(visits,data);
 if(!rows.length)return <p>{active?'请在「访视安排」中添加表单或量表。':'此方案未安排表单或量表。'}</p>;
 return <ul className="ep-version-list" aria-label="本方案使用的表单与量表">{rows.map(({key,kind,name,item,visits})=>{
  const title=item?name+' · '+(item.versionLabel||'v'+item.versionNumber):name+' · 固定版本不可用，请核对访视安排';
  return <li key={key}>
   {kind==='form_response'&&item?.schema?<InstrumentPreview form={item} summary={title+' · 查看表单'}/>:<strong>{title}</strong>}
   <span>{visits.join('、')}</span>
  </li>;
 })}</ul>;
}

export function ReferenceHits({query,data}){
 const hits=referenceHits(query,data.instrumentIndex,data.forms);
 if(!hits.length)return null;
 return <details>
  <summary>另有 {hits.length} 项仅供查阅，暂不能分配</summary>
  <p>以下目录项尚无对应的电子表单。可选择已审核版本或提交个人表单审核。</p>
  <ul>{hits.map(item=><li key={item.id}>{item.abbr} · {item.name} · {item.domain} · {item.method??'客观指标'}</li>)}</ul>
 </details>;
}

export default function VisitInstruments({data,visit,visits,onAdd}){
 const [query,setQuery]=useState('');
 const matches=f=>!f.simulationOnly&&matchesInstrument(f,query,data.instrumentIndex);
 const forms=data.forms.filter(matches);
 const scales=data.scales.filter(matches);
 if(!data.forms.some(f=>!f.simulationOnly)&&!data.scales.some(s=>!s.simulationOnly))
  return <p>暂无可分配的表单或量表。可从已审核方案带入，或先将个人表单提交审核，发布后再分配。</p>;
 const options=new Map();
 for(const f of forms){
  const group=instrumentMeta(f)?.category??'研究已发布表单';
  if(!options.has(group))options.set(group,[]);
  options.get(group).push(f);
 }
 const current=visits.indexOf(visit);
 const label=(v,i)=>v.name?.trim()&&visits.filter(other=>other.name===v.name).length===1
  ?v.name:'访视 '+(i+1)+(v.name?' · '+v.name:'');
 const requirement=(kind,item,v)=>availableRequirement(kind,item,v,data.forms);
 function add(kind,item,targets){
  const items=targets.map(index=>({index,requirement:requirement(kind,item,visits[index])})).filter(x=>x.requirement);
  if(!items.length)return;
  onAdd(items);
 }
 function pick(value){
  const [kind,id]=value.split(':');
  const item=(kind==='form_response'?forms:scales).find(f=>f.id===id);
  add(kind,item,[current]);
 }
 function result(kind,item){
  const targets=visits.flatMap((v,i)=>requirement(kind,item,v)?[i]:[]);
  const assigned=visits.flatMap((v,i)=>v.requirements.some(r=>r.kind===kind&&
   (kind==='scale'?r.config.scaleVersionId:r.config.formVersionId)===item.id)?[label(v,i)]:[]);
  const actions=<div className="ep-actions">
   {targets.length>1&&<Button onClick={()=>add(kind,item,targets)}>加入以下 {targets.length} 次访视</Button>}
   {targets.map(i=><Button key={i} onClick={()=>add(kind,item,[i])}>加入 {label(visits[i],i)}</Button>)}
  </div>;
  return <li key={kind+item.id}>
   <strong>{item.name} · v{item.versionNumber}</strong>
   {!!assigned.length&&<span role="status">已加入 {assigned.join('、')}</span>}
   {!targets.length&&!assigned.length&&<span>已安排其他版本或暂不可分配</span>}
   {targets.length>6?<details><summary>可加入 {targets.length} 次访视</summary>{actions}</details>:targets.length>0&&actions}
  </li>;
 }
 return <>
  <div className="ep-grid">
   <InstrumentSearch value={query} onChange={setQuery}/>
   {!query.trim()&&<label className="ep-label">添加表单或量表
    <select value="" onChange={e=>pick(e.target.value)}>
     <option value="">{forms.length+scales.length?'选择后加入本次访视':'未找到可分配的版本'}</option>
     {[...options].map(([group,items])=><optgroup key={group} label={group}>{items.map(f=>{
      const disabled=!requirement('form_response',f,visit);
      return <option disabled={disabled} key={f.id} value={'form_response:'+f.id}>{f.name} · v{f.versionNumber}{disabled?'（已添加或不可分配）':''}</option>;
     })}</optgroup>)}
     {!!scales.length&&<optgroup label="已发布量表">{scales.map(s=><option key={s.id} value={'scale:'+s.id}
       disabled={!requirement('scale',s,visit)}>{s.name} · v{s.versionNumber}</option>)}</optgroup>}
    </select>
   </label>}
  </div>
  {query.trim()&&<>
   <p role="status">{forms.length+scales.length?'选择访视直接加入。默认必采，表单由研究人员录入，可逐次调整。':'没有可分配的匹配版本'}</p>
   <ul className="ep-findings ep-assign">{forms.map(f=>result('form_response',f))}{scales.map(s=>result('scale',s))}</ul>
  </>}
  <ReferenceHits query={query} data={data}/>
 </>;
}
