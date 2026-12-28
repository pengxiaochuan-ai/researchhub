import {matchesCellSource} from '../../src/analysis-score.js';
import {researchError} from '../research-studies/contract.mjs';
import {analysisBaseline,hasForm,pairColumns} from '../../src/paired-analysis.js';
const reject=()=>{throw researchError(409,'ANALYSIS_PAIR_INVALID','请核对基线与复查的访视安排、表单版本和完成状态。');};
export async function verifyPairedVisits(tx,scope,definition){
 const plans=await tx.visitPlan.findMany({where:{...scope,protocolVersionId:definition.protocolVersionId,code:{in:['BASELINE',definition.pairedVisitCode]}},include:{requirements:true}});
 const baseline=analysisBaseline(plans),later=plans.find(v=>v.code===definition.pairedVisitCode);
 if(plans.length!==2||!baseline||!later||later.sequence<=baseline.sequence||
    later.allowRepeat||plans.some(p=>definition.variables.some(v=>!hasForm(p,v.formVersionId))))reject();
}
function cellsFor(v,baseline,later){
 const a=baseline.cells.find(c=>c.key===v.key),b=later.cells.find(c=>c.key===v.key);
 if(!a||!b||!matchesCellSource(v,a.source)||!matchesCellSource(v,b.source)||a.source.formDefinitionHash!==b.source.formDefinitionHash||
    a.source.ref.assignmentId===b.source.ref.assignmentId||a.source.ref.responseId===b.source.ref.responseId)reject();
 const missing=a.missing!==null||b.missing!==null;
 const value=missing?null:b.value-a.value;
 if(!missing&&(!Number.isFinite(a.value)||!Number.isFinite(b.value)||!Number.isFinite(value)||v.valueType==='integer'&&!Number.isSafeInteger(value)))reject();
 return [
  {...a,key:v.key+'_baseline'},
  {...b,key:v.key+'_followup'},
  {key:v.key+'_change',value,missing:missing?'null':null,unit:v.unit,
   source:{...b.source,baselineRef:a.source.ref,derivationVersion:'paired-followup-minus-baseline-v1'}}
 ];
}
// Join by identity and visit plan, never by row order. Original cells keep both source
// references visible to correction-impact queries and immutable snapshot checks.
export function pairedProjection(raw,definition){
 const grouped=new Map(),visits=new Set();
 for(const row of raw.rows){
  if(row.visitStatus!=='completed'||row.completionIntegrity!=='current'||row.protocolVersionId!==definition.protocolVersionId||
     !definition.subjectIds.includes(row.subjectId)||!['BASELINE',definition.pairedVisitCode].includes(row.visitCode))reject();
  const pair=grouped.get(row.subjectId)??new Map();
  if(pair.has(row.visitCode)||visits.has(row.visitId))reject();
  visits.add(row.visitId);
  pair.set(row.visitCode,row);
  grouped.set(row.subjectId,pair);
 }
 const rows=[...definition.subjectIds].sort().map(id=>{
  const pair=grouped.get(id),a=pair?.get('BASELINE'),b=pair?.get(definition.pairedVisitCode);
  if(!a||!b||a.enrollmentId!==b.enrollmentId||a.visitId===b.visitId)reject();
  const {cells,...followupVisit}=b;
  return {...a,followupVisit,cells:raw.variables.flatMap(v=>cellsFor(v,a,b))};
 });
 return {...raw,rows,rowCount:rows.length,statisticalUnit:'subject',pairedVisitCode:definition.pairedVisitCode,variables:pairColumns(raw.variables)};
}
