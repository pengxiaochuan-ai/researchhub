// Shared by on-site validation and the revision writer. Partial drafts stay editable.
export function visitResultIssues(fields,answers){
 const result=fields?.find(field=>field.visitResult);
 if(!result)return checkRecord(fields,answers);
 const {key,visitResult:code}=result;
 const value=answers[key],reason=code+'_missing';
 const present=value=>typeof value==='string'?Boolean(value.trim()):value!=null;
 if(code==='pgic'&&present(answers.pgic_option)!==present(value))
  return [{key:present(value)?'pgic_option':key,message:'请同时登记原表等级与选项原文。'}];
 if(code==='eq5d5l'&&present(answers.eq5d5l_set)!==present(value))
  return [{key:present(value)?'eq5d5l_set':key,message:'请同时登记健康效用指数和价值集版本。'}];
 if(!present(value))return present(answers[reason])?[]:[{key:reason,message:'请登记原表结果或填写缺失原因。'}];
 if(present(answers[reason]))return [{key:reason,message:'已登记原表结果，请核对并清空缺失原因。'}];
 if(code==='hamd17'||code==='hamd24'){
  const items=fields.filter(f=>f.key.startsWith(code+'_item_'));
  const missing=items.find(f=>!present(answers[f.key]));
  if(missing)return [{key:missing.key,message:'条目不全时请留空总分并填写缺失原因。'}];
  if(items.length!==(code==='hamd17'?17:24)||items.reduce((sum,f)=>sum+answers[f.key],0)!==value)
   return [{key,message:'原表总分与逐项分值合计不一致，请核对原记录。'}];
 }
 return [];
}

function checkRecord(fields,answers){
 const issues=[];
 const present=k=>typeof answers[k]==='string'?Boolean(answers[k].trim()):answers[k]!=null;
 function need(key,message){if(!present(key))issues.push({key,message});}
 for(const f of fields??[]){
  const state=answers[f.key];
  if(!f.visitCheck||!state)continue;
  const prefix=f.key.split('_')[0]+'_';
  if(f.visitCheck==='ear-vitals-v1'){
   const measurements=['ear_l','ear_r','sbp','dbp','pulse'].map(k=>prefix+k);
   if(state==='done')for(const k of measurements)need(k,'已检查，请补充结果或选择部分检查。');
   if(state==='partial'||state==='not_assessed')need(prefix+'reason','请记录未检查或部分检查的原因。');
   if(['not_assessed','not_applicable'].includes(state)&&measurements.some(present))
    issues.push({key:f.key,message:'已有检查结果，请核对检查情况。'});
  }
  if(f.visitCheck==='sample-collection-v1'){
   const amount=prefix==='blood_'?'blood_ml':'stool_g';
   if(state==='collected')need(amount,'已采集，请登记实采量。');
   else{
    if(present(amount))issues.push({key:amount,message:'已有实采量，请核对采集情况。'});
    if(!issues.some(i=>i.key==='sample_reason'))need('sample_reason','请填写样本未采集或未记录的原因。');
   }
  }
  if(f.visitCheck.startsWith('tcm-')){
   const main=f.key.endsWith('main_state');
   const name=prefix+(main?'main':'secondary');
   if(state===(main?'assessed':'present'))need(name,main?'请填写主证名称。':'请填写兼证名称。');
   else if(present(name))issues.push({key:name,message:'已填写名称，请核对辨证结论。'});
  }
 }
 return issues;
}
