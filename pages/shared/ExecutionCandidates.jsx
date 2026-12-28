import React from 'react';
import {Button,Card} from './Components.jsx';

import {preparationSections as sections} from '../../src/research-execution-preparation-session.js';
const types={text:'文本',integer:'整数',number:'数值',boolean:'是/否',select:'单选'};
export function focusPreparationField(id){
 const field=document.getElementById(id);
 const details=field?.closest('details');
 if(details)details.open=true;
 field?.focus();
}

function Requirements({section,title,config,change}){
 const entries=Object.entries(sections[section]);
 const values=config[section];
 return <Card title={title}>
  {entries.filter(([key])=>key!=='objective').map(([key,name])=>
   <p key={key}><strong>{name}</strong>　{values[key]||'待确认'}</p>)}
  <details>
   <summary>编辑{title}</summary>
   {entries.map(([key,name])=><label className="ep-label" key={key}>{name}
    <textarea id={'ep-'+section+'-'+key} rows={3} maxLength={1000} placeholder="待确认" value={values[key]}
     onChange={e=>change(c=>{c[section][key]=e.target.value;})}/>
   </label>)}
  </details>
 </Card>;
}

export default function ExecutionCandidates({config,view,change}){
 const {visits,form,outcomes,mappings}=config;
 const ref=form.schema.fields.find(f=>f.key==='reference'&&f.label==='独立参照判定');
 const refIndex=ref&&mappings.findIndex(m=>m.fieldKey===ref.key);
 const mapping=mappings[refIndex];
 return <div className="ep-grid ep-candidates">
  <Card title="访视计划">
   {view.candidate?.visitOrigin==='verify'&&<p role="alert">未能完整识别方案访视表。下方仅为建议，请对照原文调整。</p>}
   {[...visits].sort((a,b)=>a.order-b.order).map((v,i)=><p key={i}><strong>{v.name}</strong>　{v.targetDayOffset==null?'时点待确认':'相对起始日 '+v.targetDayOffset+' 天'} · {v.windowBeforeDays==null||v.windowAfterDays==null?'窗口待确认':'可提前 '+v.windowBeforeDays+' 天，延后 '+v.windowAfterDays+' 天'}</p>)}
   {mappings.map((m,i)=>{
    const names=visits.filter(v=>m.visitKeys.includes(v.key)).sort((a,b)=>a.order-b.order).map(v=>v.name);
    return <p key={i}>{outcomes.find(o=>o.key===m.outcomeKey)?.label} → {form.schema.fields.find(f=>f.key===m.fieldKey)?.label}{m.unit&&'（'+m.unit+'）'} · {names.length?names.join('、'):'适用访视待确认'}</p>;
   })}
   {outcomes.some(o=>!o.definition||!o.unit)&&<p className="ep-helper">结局定义或单位待确认</p>}
   {mapping&&visits.length>0&&<fieldset><legend>独立判定适用访视</legend>
    {visits.map(v=><label key={v.key} className="ep-checkbox">
     <input type="checkbox" checked={mapping.visitKeys.includes(v.key)} onChange={e=>{
      const checked=e.target.checked;
      change(c=>{const m=c.mappings[refIndex];m.visitKeys=checked?[...m.visitKeys,v.key]:m.visitKeys.filter(k=>k!==v.key);});
     }}/>{v.name}
    </label>)}
   </fieldset>}
   <Button onClick={()=>focusPreparationField(visits.length?'visit-0-name':'ep-label')}>调整访视与结局</Button>
  </Card>
  <Card title="CRF 表单">
   <strong>{form.name}</strong>
   {ref&&<p className="ep-helper">本表登记独立判定。判别与校准表现由统计分析评价。请另行核对量表和各模态的采集访视。</p>}
   {form.schema.fields.map((f,i)=><p key={i}>{f.label} · {types[f.type]}{f.required?' · 必填':''}{f.options&&'（'+f.options.map(o=>o.label??o).join(' / ')+'）'}</p>)}
   <Button onClick={()=>focusPreparationField('ep-form-name')}>核对字段与类型</Button>
  </Card>
  <Requirements section="collection" title="数据采集要求" config={config} change={change}/>
  <Requirements section="statistics" title="统计计划" config={config} change={change}/>
 </div>;
}
