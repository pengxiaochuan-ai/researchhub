import {matchesPublishedCrf} from './crf-publication.js';

// No inferred primary timepoint: for repeated measures the author decides.
export function crfChoices(config){
 const fields=config.form.schema.fields;
 return config.mappings.flatMap(m=>{
  const outcome=config.outcomes.find(o=>o.key===m.outcomeKey);
  const field=fields.find(f=>f.key===m.fieldKey);
  const visits=config.visits.filter(v=>m.visitKeys.includes(v.key)).sort((a,b)=>a.order-b.order);
  if(!outcome||!field||!visits.length)return [];
  return [{outcome,field,visits,unitMismatch:!!m.unit&&m.unit!==outcome.unit}];
 });
}
export function crfSelection(choice,timepoint){
 if(!choice||choice.unitMismatch||!choice.outcome.definition?.trim()||!choice.outcome.unit?.trim())return null;
 const visitKey=choice.visits.length===1?choice.visits[0].key:timepoint;
 if(!choice.visits.some(v=>v.key===visitKey))return null;
 return {outcomeKey:choice.outcome.key,fieldKey:choice.field.key,visitKey};
}
export function applyPublishedCrf(rows,review,visits,materials){
 if(review?.status!=='published')return {rows,outcomes:[]};
 const {formVersionId,outcomeId}=review.published;
 const {outcome,visits:assigned}=review.snapshot;
 const keys=assigned.map(v=>v.key);
 const primary=materials.outcomes.find(o=>o.id===outcomeId);
 const selected=rows.find(r=>r.formVersionId===formVersionId);
 if(!selected||!selected.modes.includes('researcher')||!keys.every(k=>visits.some(v=>v.key===k))||
   !primary||!matchesPublishedCrf(primary,materials.forms.filter(f=>f.id===formVersionId))||primary.role!=='primary'||primary.timepointCode!==outcome.visitKey.toUpperCase()||
   primary.dataFieldKey!==outcome.fieldKey||!keys.includes(outcome.visitKey))
  throw Error('已发布表单或主要结局已变化，请刷新后核对当前可用版本。');
 return {rows:rows.map(row=>row===selected?{...row,visitKeys:keys,required:true,modes:['researcher']}:row),outcomes:[outcomeId]};
}
