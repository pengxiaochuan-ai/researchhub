import React from 'react';
import './crf-review.css';

const fieldTypes={number:'数值',integer:'整数',boolean:'是或否',text:'文本',select:'单选'};
const optionLabel=option=>typeof option==='string'?option:option.label;

// Render only the reviewed form and outcome. Private plan content is not part of this view.
export default function CrfSnapshot({snapshot}){
 const {form,visits,outcome}=snapshot;
 const fields=form.schema.fields;
 const primary=fields.find(f=>f.key===outcome.fieldKey);
 const timepoint=visits.find(v=>v.key===outcome.visitKey);
 return <div className="crf-snapshot">
  <p><strong>适用访视</strong>　{visits.map(v=>v.name).join('、')}</p>
  <p><strong>主要结局</strong>　{outcome.label}</p>
  <p><strong>操作定义</strong>　{outcome.definition}</p>
  <p><strong>观测字段</strong>　{primary?.label} · {timepoint?.name} · {outcome.unit}</p>
  <p><strong>采集字段（{fields.length}）</strong></p>
  <ol>{fields.map(field=><li key={field.key}>
   {field===primary?<strong>{field.label}（主要结局）</strong>:field.label}
   {' · '}{fieldTypes[field.type]} · {field.required?'必填':'选填'}
   {field.min!=null&&' · 最小值 '+field.min}{field.max!=null&&' · 最大值 '+field.max}
   {field.type==='select'&&<div>选项　{field.options.map(optionLabel).join('、')}</div>}
  </li>)}</ol>
 </div>;
}
