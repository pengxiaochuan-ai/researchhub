import React from 'react';

const roles=['primaryOutcomes','secondaryOutcomes'];
export function scoreSelection(ref,data){
 if(ref.formVersionId)return ref;
 const row=data.outcomes?.find(o=>o.id===ref.outcomeDefinitionId&&o.versionNumber===ref.versionNumber);
 if(row?.sourceType==='form_score')return {formVersionId:row.scoreFormId,timepointCode:row.timepointCode,scoreKey:row.scoreKey};
 return null;
}
const key=s=>JSON.stringify([s?.formVersionId,s?.timepointCode,s?.scoreKey]);
export function ScoreOutcomes({draft,data,change}){
 const choices=new Map(),selected=new Map();
 for(const v of draft.visitPlans){
  if(!v.code||v.allowRepeat||v.required===false)continue;
  for(const req of v.requirements){
   if(req.kind!=='form_response'||req.required===false)continue;
   const f=data.forms.find(x=>x.id===req.config.formVersionId);
   if(!f?.scoreField)continue;
   const ref={formVersionId:f.id,timepointCode:v.code,scoreKey:f.scoreField.key};
   choices.set(key(ref),{ref,label:(v.name||v.code)+' · '+f.scoreField.label+' v'+f.versionNumber});
  }
 }
 for(const role of roles)for(const ref of draft[role]){
  const selection=scoreSelection(ref,data);
  if(selection)selected.set(key(selection),role);
 }
 function choose(keys,role){
  change(d=>{
   for(const k of roles)d[k]=d[k].filter(x=>!keys.has(key(scoreSelection(x,data))));
   if(role)for(const k of keys)d[role].push(choices.get(k).ref);
  });
 }
 const remaining=[...choices.keys()].filter(k=>!selected.has(k));
 return <fieldset><legend>按访视选择量表总分</legend>
  {!choices.size?<p>先在必访中添加必采的 PHQ-9、表5 或 HAMD-17 逐项版。</p>:<>
   <p>总分按固定版本计分。缺少必答项或待复核时不计分。</p>
   <div className="ep-grid">{[...choices].map(([k,{label}])=><label className="ep-label" key={k}>{label}
    <select aria-label={label} value={selected.get(k)??''} onChange={e=>choose(new Set([k]),e.target.value)}>
     <option value="">不作为结局</option><option value="primaryOutcomes">主要结局</option><option value="secondaryOutcomes">次要结局</option>
    </select></label>)}</div>
   {remaining.length>1&&<button type="button" className="ep-button" onClick={()=>choose(new Set(remaining),'secondaryOutcomes')}>其余 {remaining.length} 项设为次要结局</button>}
  </>}
  {[...selected.keys()].filter(k=>!choices.has(k)).map(k=><p key={k} role="alert">原总分对应的必采量表或访视已变化，请恢复安排或
   <button type="button" onClick={()=>choose(new Set([k]),'')}>移除此结局</button></p>)}
 </fieldset>;
}
export function ScoreMapping({selection,data,visits}){
 const form=data.forms.find(x=>x.id===selection.formVersionId);
 const visit=visits.find(v=>v.code===selection.timepointCode);
 return <p>{visit?.name||selection.timepointCode} · {form?.scoreField?.label??'量表总分待核对'} · {form?.name} v{form?.versionNumber}（分）</p>;
}
