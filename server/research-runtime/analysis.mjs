import {createFullStudySourcePairReader} from '../research-analysis/full-study-source-pair.mjs';
import {registeredAnalysisAdmission,registeredAnalysisServices,routeRegisteredAnalysis} from './registered-analysis.mjs';
import {createFeatureFlow} from '../research-analysis/feature-flow.mjs';
import {createT15AnalysisCore} from '../research-analysis/t15-analysis-core.mjs';
import {createT15AnalysisService} from '../research-analysis/t15-analysis-service.mjs';
import {createRunDetail} from '../research-analysis/result-detail.mjs';
import {createStageOutputs,projectLockedForms} from '../research-analysis/stage-outputs.mjs';
import {createT16Runs} from '../research-analysis/t16-runs.mjs';
import {createT17Reports} from '../research-analysis/t17-reports.mjs';
import {composeAnalysisJobs} from '../research-analysis/compose-jobs.mjs';

// The app role must use the metadata-only discovery function, never an elevated
// client or a tenant-wide read of job data. Tenant discovery runs again on start.
export async function assertJobSchemaReady(prisma,scope){
 for(const tenant of scope.allowedTenantIds){
  const [row]=await prisma.withTenantTransaction(tenant,undefined,undefined,tx=>tx.$queryRaw`
   SELECT c.relrowsecurity AND c.relforcerowsecurity
     AND p.prosecdef AND 'search_path=pg_catalog'=ANY(p.proconfig)
     AND NOT(r.rolcanlogin OR r.rolsuper OR r.rolbypassrls OR r.rolinherit)
     AND NOT pg_has_role(current_user,r.oid,'MEMBER')
     AND NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid)
     -- PG16 createrole_self_grant='set' leaves separate ADMIN and SET
     -- grants to the creator. Never allow inheritance or an app member.
     AND NOT EXISTS(
       SELECT 1 FROM pg_auth_members m JOIN pg_roles a ON a.oid=m.member
       WHERE m.roleid=r.oid AND NOT (
         a.rolcreaterole AND NOT a.rolsuper AND NOT m.inherit_option
         AND (m.admin_option <> m.set_option)
       )
     )
     AND (SELECT count(DISTINCT member) FROM pg_auth_members WHERE roleid=r.oid)<=1
     AND has_function_privilege(current_user,p.oid,'EXECUTE')
     AND has_table_privilege(current_user,c.oid,'SELECT')
     AND has_table_privilege(current_user,c.oid,'INSERT')
     AND has_table_privilege(current_user,c.oid,'UPDATE') AS ready
   FROM pg_class c, pg_proc p JOIN pg_roles r ON r.oid=p.proowner
   WHERE c.oid=to_regclass('rh_analysis.execution_job')
     AND p.oid=to_regprocedure('rh_analysis.discover_execution_jobs(text,text,integer)')`);
  if(row?.ready!==true)throw Error('ANALYSIS_JOB_SCHEMA_NOT_PREPARED');
 }
}

export function runtimeAnalysisFactory({require,env,readTechnicalSource,readFeatureSource,mediaScopeKey,load,prisma,storage,scope,readStageAssets,reportExportEnabled=false}){
 const url=env.RESEARCH_METHODS_WORKER_URL,token=env.RESEARCH_METHODS_WORKER_TOKEN;
 if(typeof url!=='string'||!url||typeof token!=='string'||token.trim().length<32)throw Error('RESEARCH_RUNTIME_METHOD_WORKER_CONFIGURATION_REQUIRED');
 const features=new(load('tenants/tenant-features.service','TenantFeaturesService'))(prisma);
 const worker=new(load('research-methods/research-method-worker.client','ResearchMethodWorkerClient'))({url,token});
 const remediation=new(load('remediation/remediation.service','RemediationCasesService'))(prisma);
 const quality=new(load('research-methods/data-quality-release.service','DataQualityReleaseService'))(prisma,remediation);
 // Only the explicit per-report processExport command owns this claim. No
 // generic worker subscription and no expansion of deployment tenant scope.
 const reportScope=reportExportEnabled===true
  ?{...scope,enabledWorkerKinds:[...new Set([...scope.enabledWorkerKinds,'research-artifact-export'])]}
  :scope;
 const admission=registeredAnalysisAdmission(env.RH_FULL_STUDY_TARGETS_JSON,scope);
 let reports,agentAnalysis,archive,stageOutputs,readRunDetail,readAnalysis;
 function createServices(studies,{jobAdapter}){
  const core=createT15AnalysisCore({load,readTechnicalSource,requireApprovedSyntheticScope:true});
  const analysis=createT15AnalysisService({studies,core});
  analysis.featureFlow=createFeatureFlow({studies,core,storage,readFeatureSource,mediaScopeKey,python:env.RH_EEGLAB_PYTHON});
  const methods=new(load('research-methods/research-methods.service','ResearchMethodsService'))(prisma,features,worker,quality,{assertCurrent:analysis.assertCurrent},jobAdapter);
  const reportDeps={studies,analysis,storage,load,deploymentScope:reportScope};
  reports=createT17Reports(reportDeps);
  if(readStageAssets){
   const {readPair}=createFullStudySourcePairReader({require,load});
   const createMethods=(connection,current)=>new(load('research-methods/research-methods.service','ResearchMethodsService'))(
    connection,features,worker,quality,{assertCurrent:current.assertCurrent},jobAdapter);
   const deps={studies,core,readPair,createMethods};
   stageOutputs=createStageOutputs({...deps,load,storage,admission,deploymentScope:reportScope,readAssets:readStageAssets});
   readRunDetail=createRunDetail(deps);
   // No memoized service state. Mutations and exports retain the original verifier.
   const readCore={...core,project:(...args)=>projectLockedForms(core,readPair,...args)};
   readAnalysis=createT15AnalysisService({studies,core:readCore});
   const reader=createT17Reports({...reportDeps,analysis:readAnalysis});
   const {read,list,preview,readForAssetInTransaction}=reader;
   reports={...reports,read,list,preview,readForAssetInTransaction};
  }
  if(admission)archive=registeredAnalysisServices({admission,studies,load,require,methods,storage,deploymentScope:reportScope});
  const services={analysis,runs:createT16Runs({studies,methods}),reports};
  Object.defineProperty(services,'jobSupport',{value:{ordinary:{analysis,core,methods,admissionAnalysis:readAnalysis}}});
  return services;
 }
 return {
  create(studies){
   if(reports)throw Error('ANALYSIS_JOB_CONSUMER_ALREADY_CREATED');
   const ordinary=composeAnalysisJobs({studies,prisma,deploymentScope:scope,createServices,load,
    ordinaryOnly:true,assertSchemaReady:()=>assertJobSchemaReady(prisma,scope)});
   agentAnalysis=archive?routeRegisteredAnalysis({admission,ordinary,archive,studies}):ordinary;
   reports=agentAnalysis.reports;
   if(!stageOutputs)return agentAnalysis;
   const runDetail=(user,studyId,runId,signal)=>admission?.matches(user,studyId)
    ?agentAnalysis.runs.read(user,studyId,runId)
    :readRunDetail(user,studyId,runId,signal);
   // HTTP snapshot reads only. Keep archive routing, job, agent and export verification intact.
   const analysis={...agentAnalysis.analysis,readSnapshot(user,studyId,snapshotId,phase='snapshot'){
    const reader=phase==='snapshot'&&!admission?.matches(user,studyId)?readAnalysis:agentAnalysis.analysis;
    return reader.readSnapshot(user,studyId,snapshotId,phase);
   }};
   return {...agentAnalysis,analysis,stageOutputs,runDetail};
  },
  getAgentAnalysis(){
   if(!agentAnalysis)throw Error('RESEARCH_RUNTIME_ANALYSIS_NOT_READY');
   const {analysis,runs,jobs}=agentAnalysis;
   return {analysis,runs,jobs};
  },
  readReport(...args){
   if(!reports)throw Error('RESEARCH_RUNTIME_REPORTS_NOT_READY');
   return reports.readForAssetInTransaction(...args);
  }
 };
}
