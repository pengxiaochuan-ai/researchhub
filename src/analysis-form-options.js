import {schemaFields} from './formal-capture-session.js';
import {analysisField} from './analysis-score.js';
import {hasForm,numericField} from './paired-analysis.js';

export const displayField=(form,v)=>analysisField(v,schemaFields(form?.schema),form?.scoreField);

function outcomeRoles(protocol,outcomes,variable,visits){
 const roles=[];
 for(const visit of visits){
  for(const [list,type,role] of [['primaryOutcomes','primary','主要结局'],['secondaryOutcomes','secondary','次要结局']]){
   const match=protocol?.[list]?.some(ref=>outcomes?.some(o=>
    o.id===ref.outcomeDefinitionId&&o.versionNumber===ref.versionNumber&&o.role===type&&o.sourceType==='form_score'&&
    o.scoreFormId===variable.formVersionId&&o.timepointCode===visit.code&&o.scoreKey===variable.fieldKey));
   if(match)roles.push(visit.name+' · '+role);
  }
 }
 return roles;
}

export function analysisOptions({forms,outcomes,protocol,baseline,later}){
 const totals=[],items=[];
 for(const form of forms){
  if(!hasForm(baseline,form.id)||later&&!hasForm(later,form.id))continue;
  const fields=schemaFields(form.schema);
  if(!fields)continue;
  const option=(field,source)=>({
   form,field,key:JSON.stringify([form.id,source,field.key]),
   variable:{...(source?{source}:{}),formVersionId:form.id,fieldKey:field.key,valueType:field.type,
    unit:typeof field.unit==='string'&&field.unit.trim()?field.unit:null}
  });
  if(form.scoreField){
   const choice=option(form.scoreField,'score_total');
   if(analysisField(choice.variable,fields,form.scoreField)){
    choice.roles=outcomeRoles(protocol,outcomes,choice.variable,later?[baseline,later]:[baseline]);
    totals.push(choice);
   }
  }
  // The descriptive worker accepts numeric and boolean values, paired changes only numeric values.
  for(const field of fields)if(numericField(field)||(!later&&field.type==='boolean'))items.push(option(field));
 }
 const defaults=totals.length?totals.filter(t=>t.roles.length):items;
 return {totals,items,all:[...totals,...items],defaults};
}
