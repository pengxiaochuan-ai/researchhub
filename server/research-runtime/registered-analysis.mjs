import {createSimulationAdmission} from '../research-simulation/admission.mjs';
import {createFullStudyAnalysis} from '../research-analysis/full-study-analysis.mjs';
import {createFullStudySourcePairReader} from '../research-analysis/full-study-source-pair.mjs';
import {createFullStudyRuns} from '../research-analysis/full-study-runs.mjs';
import {createFullStudyReports} from '../research-reports/full-study-adapter.mjs';
import {researchError} from '../research-studies/contract.mjs';
import {readAnalysisMode} from '../research-studies/analysis-mode.mjs';

export function registeredAnalysisAdmission(raw,scope){
 if(raw===undefined)return null;
 let targets;
 try{targets=JSON.parse(raw);}catch{throw Error('SIMULATION_ADMISSION_INVALID');}
 if(!Array.isArray(targets)||!targets.length||targets.some(t=>!scope.allowedTenantIds.includes(t?.scope?.tenantId)))throw Error('SIMULATION_ADMISSION_INVALID');
 const admission=createSimulationAdmission({targets});
 const tenants=new Map(targets.map(t=>[t.studyId,t.scope.tenantId]));
 return {...admission,matches:(user,studyId)=>!!user?.tenantId&&tenants.get(studyId)===user.tenantId};
}

// Keep ordinary dispatch untouched. Only registered studies enter the original
// source verifier. Missing registration, changed evidence or role loss must
// never fall back to a per-slice run or a cached copy of the report.
export function routeRegisteredAnalysis({admission,ordinary,archive,studies}){
 const blocked=()=>{throw researchError(409,'FULL_STUDY_ARCHIVE_ONLY','此课题仅可核对已归档的分析和报告。');};
 const select=(normal,reads)=>{
  const result={...normal};
  for(const key of new Set([...Object.keys(normal),...Object.keys(reads)])){
   if(typeof normal[key]!=='function'&&typeof reads[key]!=='function')continue;
   result[key]=(...args)=>{
    const match=key==='readForAssetInTransaction'?admission.matches(args[1],args[3]):admission.matches(args[0],args[1]);
    if(match)return (reads[key]??blocked)(...args);
    if(key==='configuration')return readAnalysisMode({analysis:normal,studies,user:args[0],studyId:args[1]});
    return normal[key](...args);
   };
  }
  return result;
 };
 const readonly=fn=>async(...args)=>{
  const value=await fn(...args);
  if(!value.capabilities)return value;
  const capabilities=Object.fromEntries(Object.keys(value.capabilities).map(k=>[k,k==='canExport'&&value.capabilities[k]===true]));
  return {...value,archiveOnly:true,capabilities};
 };
 const {analysis,runs,reports}=archive;
 const a=select(ordinary.analysis,{
  configuration:readonly(analysis.configuration),list:readonly(analysis.list),readPlan:readonly(analysis.readPlan),
  readSnapshot:analysis.readSnapshot,preview:analysis.preview
 });
 if(ordinary.analysis.featureFlow)a.featureFlow=select(ordinary.analysis.featureFlow,{});
 const r=select(ordinary.runs,{
  async list(user,studyId,...args){
   await analysis.configuration(user,studyId);
   const groups=await runs.list(user,studyId,...args);
   if(args[0]?.overview===true)return groups; // S01 reads only group IDs and verifies reports independently.
   let deliveries=[];
   try{deliveries=(await reports.list(user,studyId)).deliveries;}
   catch(error){if(error.code!=='REPORT_FORBIDDEN')throw error;}
   return {...groups,archiveOnly:true,deliveries};
  },
  read:readonly(runs.read),capabilities:readonly(runs.capabilities)
 });
 const out=select(ordinary.reports,{
  // Historical receipts still verify actor, action, target, permissions and
  // the full bundle in the original transaction. Never route a write here.
  receipt:reports.receipt,
  list:readonly(reports.list),read:readonly(reports.read),readExport:reports.readExport,
  readForAssetInTransaction:reports.readForAssetInTransaction,download:reports.download
 });
 return {...ordinary,analysis:a,runs:r,reports:out,jobs:select(ordinary.jobs,{})};
}

export function registeredAnalysisServices({admission,studies,load,require,methods,storage,deploymentScope}){
 const responsePairs=createFullStudySourcePairReader({require,load});
 const analysis=createFullStudyAnalysis({studies,load,resolveCase:admission.resolveCase,responsePairs});
 const runs=createFullStudyRuns({studies,analysis,methods});
 const reports=createFullStudyReports({studies,analysis,runs,storage,load,require,deploymentScope,archiveOnly:true});
 return {analysis,runs,reports};
}
