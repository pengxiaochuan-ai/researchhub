import {matchesScoreOutcome} from '../research-execution/outcome-score.mjs';
import {requestHash} from '../research-studies/contract.mjs';
import {presentProtocol} from '../research-execution/protocols.mjs';
const sameScope=(row,s)=>['tenantId','studyGroupId','researchProjectId'].every(k=>row?.[k]===s[k]);
const issue=()=>({code:'FORM_SCORE_OUTCOME_UNREGISTERED',message:'模拟核对指标的总分来源未绑定到固定表单，请重新核对。'});

// The core obtains FOR SHARE locks on each scoped outcome, form and template.
// Its unsupported-source issue is deduplicated, so account for *every* source
// before replacing it. A mixed or unknown source must never be hidden.
async function checkFormalScores(tx,s,protocol,base){
 if(!base.issues.some(x=>x.code==='OUTCOME_SOURCE_UNSUPPORTED'))return base;
 if(protocol.secondaryOutcomes!=null&&!Array.isArray(protocol.secondaryOutcomes))return base;
 const refs=[...protocol.primaryOutcomes.map(r=>({...r,role:'primary'})),
  ...(protocol.secondaryOutcomes??[]).map(r=>({...r,role:'secondary'}))];
 const ids=refs.map(r=>r.outcomeDefinitionId);
 if(ids.some(id=>typeof id!=='string'||!id)||new Set(ids).size!==ids.length)return base;
 const rows=await tx.outcomeDefinition.findMany({where:{...s,id:{in:ids}}});
 const scores=[];
 for(const ref of refs){
  const row=rows.find(x=>x.id===ref.outcomeDefinitionId);
  if(!row||!sameScope(row,s)||row.status!=='published'||!row.publishedAt||row.versionNumber!==ref.versionNumber)return base;
  if(row.sourceType==='data_field'||row.sourceType==='scale')continue;
  if(row.sourceType!=='form_score')return base;
  const visits=protocol.visitPlans.filter(v=>v?.code===row.timepointCode);
  const requirements=visits.length===1?visits[0].requirements:null;
  if(!Array.isArray(requirements)||visits[0].required!==true||visits[0].allowRepeat!==false||row.role!==ref.role)return base;
  scores.push({row,requirements:requirements.filter(q=>q?.kind==='form_response'&&typeof q.config?.formVersionId==='string')});
 }
 if(!scores.length)return base;
 const formIds=[...new Set(scores.flatMap(x=>x.requirements.map(q=>q.config.formVersionId)))];
 const forms=formIds.length?await tx.formVersion.findMany({where:{...s,id:{in:formIds}}}):[];
 const fixed=new Map(forms.filter(f=>sameScope(f,s)&&['published','locked'].includes(f.status)&&f.lockedAt).map(f=>[f.id,f]));
 const issues=base.issues.filter(x=>x.code!=='OUTCOME_SOURCE_UNSUPPORTED');
 for(const {row,requirements} of scores){
  const matched=requirements.filter(q=>{
   const form=fixed.get(q.config.formVersionId);
   return form&&matchesScoreOutcome(row,form);
  });
  if(matched.length!==1||matched[0].required!==true){
   issues.push({code:'FORM_SCORE_OUTCOME_UNBOUND',message:'请在指定访视中将结局对应的量表固定为唯一必采版本，并核对计分规则。'});
   break;
  }
 }
 return{ready:issues.length===0,issues};
}

export function createFormalProtocolReferences({legacy}){
 return{...legacy,async checkProtocolFixedReferences(tx,s,protocol){
  const base=await legacy.checkProtocolFixedReferences(tx,s,protocol);
  return checkFormalScores(tx,s,protocol,base);
 }};
}

/** Registered simulation cases must satisfy their own frozen manifest. */
export function createSimulationProtocolReferences({legacy,resolveCase,protocolHash=p=>presentProtocol(p).revision}){
 async function checkProtocolFixedReferences(tx,s,protocol){
  const base=await legacy.checkProtocolFixedReferences(tx,s,protocol),c=await resolveCase(tx,s);
  if(!c)return checkFormalScores(tx,s,protocol,base);
  const refs=[...(protocol.primaryOutcomes??[]).map(r=>({...r,role:'primary'})),...(protocol.secondaryOutcomes??[]).map(r=>({...r,role:'secondary'}))];
  let valid=protocol.id===c.protocolVersionId&&protocolHash(protocol)===c.protocolHash&&Array.isArray(c.outcomes)&&refs.length===c.outcomes.length&&refs.length>0;
  if(valid){
   const rows=await tx.outcomeDefinition.findMany({where:{...s,id:{in:refs.map(r=>r.outcomeDefinitionId)}}}),forms=await tx.formVersion.findMany({where:{...s,id:{in:c.forms.map(f=>f.id)}}});
   valid=refs.every(ref=>{
    const registered=c.outcomes.find(x=>x.id===ref.outcomeDefinitionId&&x.versionNumber===ref.versionNumber&&x.role===ref.role),row=rows.find(x=>x.id===ref.outcomeDefinitionId),v=registered&&c.variables.find(x=>x.key===registered.variableKey&&x.source==='score_total'),form=v&&forms.find(x=>x.id===v.formVersionId),fixed=form&&c.forms.find(x=>x.id===form.id),plan=protocol.visitPlans?.find(x=>x.code===row?.timepointCode);
    return registered&&row&&v&&form&&fixed&&sameScope(row,s)&&sameScope(form,s)&&row.status==='published'&&row.publishedAt&&row.versionNumber===ref.versionNumber&&row.role===ref.role&&row.sourceType==='form_score'&&row.scoreKey===v.key&&row.unit===v.unit&&requestHash(form.schema)===fixed.schemaHash&&requestHash(form.scoring??null)===fixed.scoringHash&&plan?.requirements?.filter(r=>r.kind==='form_response'&&r.config?.formVersionId===v.formVersionId).length===1;
   });
  }
  if(!valid)return{ready:false,issues:[...base.issues,issue()]};
  // Every actual unsupported source above is now checked as the explicit new type.
  // All other legacy material/version failures remain blocking.
  const issues=base.issues.filter(x=>x.code!=='OUTCOME_SOURCE_UNSUPPORTED');return{ready:issues.length===0,issues};
 }
 return{...legacy,checkProtocolFixedReferences};
}
