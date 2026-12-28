import {scoreField,matchesScoreOutcome} from '../research-execution/outcome-score.mjs';
import {isStaffRating} from './visit-rating-sheets.mjs';
import {FANG_TABLE5_ALGORITHM} from './fang-table5-policy.mjs';
import {HAMD17_SIMULATION_ALGORITHM} from './hamd17-simulation-policy.mjs';
export const allowedModes=(scoring,schema)=>schema?.visitInstrument?.staffOnly===true||isStaffRating(scoring?.algorithm)||[FANG_TABLE5_ALGORITHM,HAMD17_SIMULATION_ALGORITHM].includes(scoring?.algorithm)?['researcher']:['researcher','patient_h5'];
export async function listCaptureCandidates(tx,ctx){
 const scope={tenantId:ctx.tenantId,studyGroupId:ctx.studyGroupId,researchProjectId:ctx.executionProjectId};
 const [forms,scales,outcomes]=await Promise.all([
  tx.formVersion.findMany({where:{...scope,status:{in:['published','locked']}},include:{template:true},orderBy:{createdAt:'asc'}}),
  tx.scaleVersion.findMany({where:{status:'published'},include:{definition:true},orderBy:{versionNumber:'asc'}}),
  tx.outcomeDefinition.findMany({where:{...scope,status:'published'},orderBy:{versionNumber:'asc'}})
 ]);
 return {forms:forms.map(x=>({id:x.id,templateId:x.templateId,templateKey:x.template.key,name:x.template.name,versionNumber:x.versionNumber,status:x.status,schema:x.schema,scoring:x.scoring,simulationOnly:x.scoring?.algorithm===HAMD17_SIMULATION_ALGORITHM,allowedCaptureModes:allowedModes(x.scoring,x.schema)})),scales:scales.map(x=>({id:x.id,definitionId:x.scaleDefinitionId,code:x.definition.code,name:x.definition.name,versionNumber:x.versionNumber,versionLabel:x.versionLabel,status:x.status})),outcomes:outcomes.map(({id,key,versionNumber,name,role,sourceType,scaleVersionId,scoreKey,dataFieldKey,unit,direction,timepointCode,status})=>({id,key,versionNumber,name,role,sourceType,scaleVersionId,scoreKey,dataFieldKey,unit,direction,timepointCode,status}))};
}

export function withScores(candidates){
 const forms=candidates.forms.map(f=>{
  const field=scoreField(f);
  return field?{...f,scoreField:field}:f;
 });
 const outcomes=candidates.outcomes.map(row=>{
  if(row.sourceType!=='form_score')return row;
  const form=forms.find(f=>f.scoreField&&matchesScoreOutcome(row,f));
  return {...row,scoreFormId:form?.id??null};
 });
 return {...candidates,forms,outcomes};
}
