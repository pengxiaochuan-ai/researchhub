import {getFeatureSetup,hasPair} from '../../src/analysis-readiness.js';
import {calibrationVariables,kinds,checkParameters} from '../../src/feature-pairs.js';
import {validFeatureSelection} from '../research-analysis/feature-decode.mjs';
import {personnelIssues} from './feature-personnel.mjs';

const fields=calibrationVariables();
const record=x=>x!=null&&typeof x==='object'&&!Array.isArray(x);
const subset=(o,keys)=>record(o)&&Object.keys(o).every(k=>keys.includes(k));
const exactly=(o,keys)=>subset(o,keys)&&keys.every(k=>Object.hasOwn(o,k));
const accountId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{0,160}$/.test(x);
// Drafts may be incomplete. Never accept extra operator, result or approval
// fields, even when saving an otherwise unfinished draft.
export function validSetupDraft(value){
 if(!exactly(value,['collectorId','reviewerId','variables'])||!accountId(value.collectorId)||
  !accountId(value.reviewerId)||!exactly(value.variables,kinds))return false;
 return kinds.every(k=>{
  const item=value.variables[k];
  return exactly(item,['conditions','selection'])&&['conditions','selection'].every(part=>{
   const schema=fields[k][part],obj=item[part];
   return subset(obj,Object.keys(schema))&&Object.entries(obj).every(([key,v])=>
    ['colorSpace','inputUnit'].includes(key)?v===schema[key]:
    typeof schema[key]==='number'?v===''||Number.isFinite(v):typeof v==='string'&&v.length<=96);
  });
 });
}
export function setupIssues(visits){
 if(!hasPair(visits))return [];
 const value=getFeatureSetup(visits);
 if(!validSetupDraft(value))return ['pair_setup'];
 const {variables}=value;
 const issues=[];
 for(const k of kinds){
  const {conditions,selection}=variables[k];
  if(!validFeatureSelection(k,conditions,selection))issues.push('pair_'+k);
 }
 if(!issues.length&&checkParameters(variables))issues.push('pair_parameters');
 return issues;
}
export async function checkFeatureSetup(tx,s,p){
 const visits=p.visitPlans;
 if(!hasPair(visits))return [];
 const setup=getFeatureSetup(visits);
 if(setup===null&&['executing','superseded','archived'].includes(p.status))return [];
 const issues=setupIssues(visits);
 if(validSetupDraft(setup))issues.push(...await personnelIssues(tx,s,setup));
 return issues;
}
