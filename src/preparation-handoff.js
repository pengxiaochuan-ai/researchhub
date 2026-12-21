import {matchesPublishedCrf} from './crf-publication.js';
export function fixedSchedule(forms,visits,template){
 return forms.filter(f=>!f.simulationOnly).map(f=>{
  const matches=visits.map(v=>{
   const plan=template?.visitPlans.find(p=>p.code===v.key.toUpperCase());
   const requirement=plan?.requirements.find(q=>q.kind==='form_response'&&q.config?.formVersionId===f.id);
   return requirement?{key:v.key,requirement}:null;
  }).filter(Boolean);
  const modes=matches[0]?.requirement.config.allowedCaptureModes??['researcher'];
  const consistent=matches.every(({requirement:r})=>r.required===matches[0].requirement.required&&JSON.stringify(r.config.allowedCaptureModes??['researcher'])===JSON.stringify(modes));
  const applicable=consistent&&modes.length>0&&modes.every(m=>f.allowedCaptureModes.includes(m));
  return {formVersionId:f.id,visitKeys:applicable?matches.map(x=>x.key):[],required:matches[0]?.requirement.required!==false,
   modes:applicable?modes:f.allowedCaptureModes};
 });
}
export function availableOutcomes(rows,visits,materials){
 return materials.outcomes.filter(o=>{
  if(o.sourceType!=='data_field')return false;
  const v=visits.find(v=>v.key.toUpperCase()===o.timepointCode);
  if(!v)return false;
  const selected=rows.filter(row=>row.visitKeys.includes(v.key)).map(row=>materials.forms.find(f=>f.id===row.formVersionId));
  return matchesPublishedCrf(o,selected)&&selected.filter(f=>f?.schema?.fields?.some(field=>field.key===o.dataFieldKey)).length===1;
 });
}
export function templateReference(t){
 if(!t)return null;
 const {source:{sourceStudyId,sourceProtocolId},sourceFingerprint,targetFingerprint}=t;
 return {sourceStudyId,sourceProtocolId,sourceFingerprint,targetFingerprint};
}
