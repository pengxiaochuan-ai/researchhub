const fold=value=>String(value??'').normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu,'');
export const instrumentMeta=form=>form?.schema?.visitInstrument??form?.visitInstrument;

export function matchesInstrument(form,query,index=[]){
 const term=fold(query);
 if(!term)return true;
 const meta=instrumentMeta(form);
 const ref=meta?.indexId&&index.find(r=>r.id===meta.indexId);
 return [form.name,form.code,meta?.keywords,meta?.category,ref?.id,ref?.domain,ref?.abbr,ref?.name,ref?.measure,ref?.topic]
  .some(value=>fold(value).includes(term));
}
export function referenceHits(query,index=[],forms=[]){
 const term=fold(query);
 if(!term)return [];
 const used=new Set(forms.map(f=>instrumentMeta(f)?.indexId));
 return index.filter(row=>!used.has(row.id)&&[row.id,row.abbr,row.name,row.domain,row.topic,row.measure]
  .some(value=>fold(value).includes(term)));
}
const identity=f=>instrumentMeta(f)?.indexId??instrumentMeta(f)?.key;
export function occupiedVisits(form,rows,forms){
 const key=identity(form);
 if(!key)return new Set();
 const alternatives=new Set(forms.filter(f=>f.id!==form.id&&identity(f)===key).map(f=>f.id));
 return new Set(rows.filter(row=>alternatives.has(row.formVersionId)).flatMap(row=>row.visitKeys));
}
export function assignedAt(form,requirements,forms){
 const key=identity(form);
 return requirements.some(r=>r.kind==='form_response'&&(r.config.formVersionId===form.id||
  key&&identity(forms.find(f=>f.id===r.config.formVersionId))===key));
}
export function visitRequirement(kind,item){
 if(!item||item.simulationOnly)return null;
 const isForm=kind==='form_response';
 return {kind,code:isForm?item.templateKey:item.code,name:item.name,required:true,
  config:isForm?{formVersionId:item.id,allowedCaptureModes:['researcher']}:{scaleVersionId:item.id}};
}

// Only exact visit references belong in the version summary. Keep unavailable
// references visible without substituting a similar title or a newer version.
export function visitVersions(visits,{forms=[],scales=[]}){
 const rows=new Map();
 visits.forEach((visit,i)=>{
  const name=visit.name?.trim();
  const label=name&&visits.filter(v=>v.name?.trim()===name).length===1?name:
   '访视 '+(i+1)+(name?' · '+name:'');
  for(const [j,r] of visit.requirements.entries()){
   if(r.kind!=='form_response'&&r.kind!=='scale')continue;
   const isForm=r.kind==='form_response';
   const id=isForm?r.config?.formVersionId:r.config?.scaleVersionId;
   const key=id?r.kind+':'+id:'missing:'+i+':'+j;
   if(!rows.has(key)){
    const item=id&&(isForm?forms:scales).find(x=>x.id===id&&!x.simulationOnly);
    rows.set(key,{key,kind:r.kind,name:item?.name||r.name||'未命名表单或量表',item,visits:[]});
   }
   const assigned=rows.get(key).visits;
   if(!assigned.includes(label))assigned.push(label);
  }
 });
 return [...rows.values()];
}
