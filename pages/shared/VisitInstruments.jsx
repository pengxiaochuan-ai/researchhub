import React,{useState} from 'react';
import {FormPreview} from './CaptureFields.jsx';
import {assignedAt,instrumentMeta,matchesInstrument,referenceHits,visitRequirement} from '../../src/visit-instruments.js';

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

export function ReferenceHits({query,data}){
 const hits=referenceHits(query,data.instrumentIndex,data.forms);
 if(!hits.length)return null;
 return <details>
  <summary>另有 {hits.length} 项仅供查阅，暂不能分配</summary>
  <p>以下目录项尚无对应的电子表单。可选择已审核版本或提交个人表单审核。</p>
  <ul>{hits.map(item=><li key={item.id}>{item.abbr} · {item.name} · {item.domain} · {item.method??'客观指标'}</li>)}</ul>
 </details>;
}

export default function VisitInstruments({data,visit,onAdd}){
 const [query,setQuery]=useState('');
 const matches=f=>!f.simulationOnly&&matchesInstrument(f,query,data.instrumentIndex);
 const forms=data.forms.filter(matches);
 const scales=data.scales.filter(matches);
 const options=new Map();
 for(const f of forms){
  const group=instrumentMeta(f)?.category??'研究已发布表单';
  if(!options.has(group))options.set(group,[]);
  options.get(group).push(f);
 }
 function add(value){
  const [kind,id]=value.split(':');
  const item=(kind==='form_response'?forms:scales).find(f=>f.id===id);
  const req=visitRequirement(kind,item);
  if(req){onAdd(req);setQuery('');}
 }
 return <>
  <div className="ep-grid">
   <InstrumentSearch value={query} onChange={setQuery}/>
   <label className="ep-label">添加表单或量表
    <select value="" onChange={e=>add(e.target.value)}>
     <option value="">{forms.length+scales.length?'选择后加入本次访视':'未找到可分配的版本'}</option>
     {[...options].map(([group,items])=><optgroup key={group} label={group}>{items.map(f=>{
      const assigned=assignedAt(f,visit.requirements,data.forms);
      return <option disabled={assigned} key={f.id} value={'form_response:'+f.id}>{f.name} · v{f.versionNumber}{assigned?'（已添加）':''}</option>;
     })}</optgroup>)}
     {!!scales.length&&<optgroup label="已发布量表">{scales.map(s=><option key={s.id} value={'scale:'+s.id}
       disabled={visit.requirements.some(q=>q.kind==='scale'&&q.code===s.code)}>{s.name} · v{s.versionNumber}</option>)}</optgroup>}
    </select>
   </label>
  </div>
  {query.trim()&&<div role="status">{forms.length+scales.length?'匹配 '+(forms.length+scales.length)+' 个版本':'没有可分配的匹配版本'}</div>}
  <ReferenceHits query={query} data={data}/>
 </>;
}
