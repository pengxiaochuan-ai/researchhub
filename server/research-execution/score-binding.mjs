import {randomUUID} from 'node:crypto';
import {researchError} from '../research-studies/contract.mjs';
import {matchesScoreOutcome,scoreOutcome} from './outcome-score.mjs';

function stale(){
 throw researchError(409,'SCORE_OUTCOME_CHANGED','请核对量表总分的主次、访视和版本。每个总分须对应一次必访中的一张必采量表。');
}

// Called inside the protocol transaction under the execution project's lock.
// Existing references and new selections must pass the same binding checks.
export async function bindScores(tx,ctx,data,forms,outcomes,write){
 const seen=new Set();
 for(const [role,refs] of [['primary',data.primaryOutcomes],['secondary',data.secondaryOutcomes]]){
  for(const [index,ref] of refs.entries()){
   const row=outcomes.get(ref.outcomeDefinitionId);
   if(!ref.formVersionId&&row?.sourceType!=='form_score')continue;
   const timepointCode=row?.timepointCode??ref.timepointCode;
   const visits=data.visitPlans.filter(p=>p.code===timepointCode&&p.required&&!p.allowRepeat);
   if(visits.length!==1)stale();
   const matches=visits[0].requirements.filter(r=>r.kind==='form_response'&&r.required)
    .map(r=>forms.get(r.config.formVersionId))
    .filter(f=>f&&(row?matchesScoreOutcome(row,f):f.id===ref.formVersionId));
   if(matches.length!==1)stale();
   const form=matches[0],expected=scoreOutcome(form,role,timepointCode);
   if(!expected||row&&row.role!==role||!row&&ref.scoreKey!==expected.scoreKey)stale();
   const identity=JSON.stringify([timepointCode,expected.scoreKey]);
   if(seen.has(identity))stale();
   seen.add(identity);
   if(row)continue;
   if(!write)stale();
   let fixed=[...outcomes.values()].find(o=>o.key===expected.key);
   if(fixed&&!matchesScoreOutcome(fixed,form))stale();
   if(!fixed){
    const scope={tenantId:ctx.tenantId,studyGroupId:ctx.studyGroupId,researchProjectId:ctx.executionProjectId};
    const {accountId,requestKey}=write;
    fixed=await tx.outcomeDefinition.create({data:{...scope,...expected,status:'published',createdBy:accountId,publishedBy:accountId,publishedAt:new Date()}});
    await tx.auditLog.createMany({data:{...scope,id:'rh-audit-'+randomUUID(),accountId,
     action:'researchhub.protocol.score.bind',target:fixed.id,meta:{requestKey,formVersionId:form.id,scoreKey:expected.scoreKey,role,timepointCode}}});
    outcomes.set(fixed.id,fixed);
   }
   refs[index]={outcomeDefinitionId:fixed.id,versionNumber:fixed.versionNumber};
  }
 }
}
