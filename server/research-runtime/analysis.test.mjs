import test from 'node:test';
import assert from 'node:assert/strict';
import {runtimeDependencies} from './dependencies.mjs';
import {runtimeAnalysisFactory} from './analysis.mjs';
import {createT15AnalysisCore} from '../research-analysis/t15-analysis-core.mjs';

const {load,require:coreRequire}=runtimeDependencies();
const env={RESEARCH_METHODS_WORKER_URL:'http://127.0.0.1:19505',RESEARCH_METHODS_WORKER_TOKEN:'x'.repeat(32)};
const scope={deploymentId:'hub',allowedTenantIds:['tenant'],enabledWorkerKinds:[]};
const admin={tenantId:'tenant',accountId:'a',role:'tenant_admin',isTenantAdmin:true,authVersion:1};
function assembly({ready=true,available=true,reportExportEnabled=true,readStageAssets}={}){
 const log=[];
 const active={findFirst:async()=>({id:'active'})};
 const tx={
  account:{findFirst:async()=>({...admin,status:'active',tenant:{status:'active'}})},
  tenantFeatureEntitlement:active,studyGroup:active,researchProject:active,
  researchProjectMembership:active,studyGroupMembership:active,
  researchArtifact:{findMany:async()=>[]},
  $executeRaw:async()=>1,
  $queryRaw:async parts=>{
   const sql=parts.join('?');log.push(sql);
   if(sql.includes('pg_class'))return [{ready}];
   if(sql.includes('FROM rh_analysis.snapshot '))return [];
   if(sql.includes('FROM rh_analysis.discover_execution_jobs')||sql.includes('FROM rh_analysis.plan '))return [];
   assert.fail(sql);
  }
 };
 const prisma={withTenantTransaction:async(tenant,g,p,fn)=>{assert.equal(tenant,'tenant');return fn(tx);}};
 const studies={resolveResearchStudyInTransaction(){},withResearchStudyTransaction(user,studyId,permission,fn){
  assert.equal(studyId,'study');assert.equal(permission,'read');
  return fn(tx,{tenantId:'tenant',studyGroupId:'group',executionProjectId:'project'});
 }};
 const factory=runtimeAnalysisFactory({env,load,require:coreRequire,readStageAssets,scope,prisma,storage:{available},reportExportEnabled});
 return {services:factory.create(studies),log,tx,factory,studies};
}
test('native job lifecycle is attached once, verifies schema before discovery and can stop',async()=>{
 const {factory,services,studies,log}=assembly();
 assert.equal(log.length,0);
 assert.throws(()=>factory.create(studies),/ALREADY_CREATED/);
 for(const api of ['create','receipt','read','cancel'])assert.equal(typeof services.jobs[api],'function');
 try{
  await services.jobLifecycle.start();
  assert.match(log[0],/relforcerowsecurity/);
  assert.match(log[1],/discover_execution_jobs/);
 }finally{await services.jobLifecycle.stop();}
 const invalid=assembly({ready:false});
 await assert.rejects(invalid.services.jobLifecycle.start(),/SCHEMA_NOT_PREPARED/);
 assert.equal(invalid.log.length,1);
});
test('scoped lists need no synthetic id list; report claims do not enable any global workers',async()=>{
 const {services,tx}=assembly();
 assert.deepEqual((await services.analysis.list(admin,'study')).items,[]);
 assert.equal((await services.reports.list(admin,'study')).docxExportStatus,'available');
 for(const option of [{available:false},{reportExportEnabled:false}]){
  assert.equal((await assembly(option).services.reports.list(admin,'study')).docxExportStatus,'unavailable');
 }
 assert.deepEqual(scope.enabledWorkerKinds,[]);
 tx.account.findFirst=async()=>null;
 await assert.rejects(services.analysis.list(admin,'study'));
 await assert.rejects(services.reports.list(admin,'study'),e=>e.code==='REPORT_AUTHORIZATION_REVOKED');
});
test('configured .env IDs can never turn a missing compute service into an enabled service',()=>{
 assert.throws(()=>runtimeAnalysisFactory({load,scope,env:{HUB_SYNTHETIC_STUDY_IDS:'study'}}),/METHOD_WORKER_CONFIGURATION_REQUIRED/);
});
const definition={schemaVersion:'t15-synthetic-plan-v1',dataClassification:'synthetic',purposeKey:'synthetic-research-only',method:'descriptive',statisticalUnit:'subject',protocolVersionId:'p',visitCode:'BASELINE',subjectIds:['1','2','3'],variables:[{key:'v',formVersionId:'f',fieldKey:'v',valueType:'number',unit:null}],sapVersion:'s',variableMapVersion:'m',reason:'test'};
test('before reading subjects require a bound approved policy, exact scope and verified review evidence',async()=>{
 const hash=load('study-operations/execution-policy-gate','policyContentHash');
 const core=createT15AnalysisCore({requireApprovedSyntheticScope:true,load:(path,name)=>{
  if(name==='authorizeFormalResponse')return async()=>admin;
  if(name==='lockCaptureScope'||name==='lockAuthorizationMutation')return async()=>{};
  return load(path,name);
 }});
 const section={status:'not_applicable',source:'test',reason:'test',decidedBy:'author',decidedAt:new Date().toISOString()};
 const sections=Object.fromEntries(['screening','researchConsent','ethics','blinding','withdrawal','safety','site','captureReview','dataUse'].map(k=>[k,{...section}]));
 Object.assign(sections.site,{mode:'study_wide',status:'configured'});
 sections.captureReview.rules={reviewIndependence:'required'};
 const s={tenantId:'tenant',studyGroupId:'group',researchProjectId:'project'};
 let scopeName='synthetic-research-only',reviewedBy='reviewer',corrupt=false;
 const tx={
  studyProtocolVersion:{findFirst:async({where})=>{
   assert.equal(where.id,'p');assert.equal(where.researchProjectId,'project');
   return {id:'p',approvedPolicyVersionId:'pol',approvedPolicyHash:corrupt?'other':hash(sections)};
  }},
  studyExecutionPolicyVersion:{findFirst:async({where})=>{
   assert.deepEqual(where,{...s,id:'pol',protocolVersionId:'p',status:'approved'});
   return {sections,status:'approved',contentHash:hash(sections),createdBy:'author',reviewedBy,reviewedAt:new Date()};
  }},
  $queryRaw:async parts=>{assert.match(parts.join('?'),/public.subject /);return [];}
 };
 const verify=(name,code='ANALYSIS_USE_POLICY_UNAVAILABLE')=>{
  sections.dataUse={...section,status:name?'configured':'not_applicable',rules:{scope:name,purposes:'test'}};
  return assert.rejects(core.validateSources(tx,admin,s,'study',definition),e=>e.code===code);
 };
 for(const value of [null,'clinical','synthetic-research-only-and-real','本次合成研究及其固定报告授权测试和临床研究'])await verify(value);
 for(const value of [scopeName,'本次合成研究及其固定报告授权测试'])await verify(value,'ANALYSIS_SUBJECT_UNAVAILABLE');
 corrupt=true;await verify(scopeName);
 corrupt=false;reviewedBy='author';await verify(scopeName);
});
test('HTTP form snapshot optimization preserves actor checks and leaves job/agent verification separate',async()=>{
 const {factory,services,tx,log}=assembly({readStageAssets:async()=>[]});
 const original=factory.getAgentAnalysis().analysis;
 assert.notEqual(services.analysis.readSnapshot,original.readSnapshot);
 assert.equal(services.analysis.assertCurrent,original.assertCurrent);
 assert.equal(services.analysis.release,original.release);
 assert.equal(services.analysis.preview,original.preview);
 const read=()=>services.analysis.readSnapshot(admin,'study','snapshot');
 await assert.rejects(read(),e=>e.code==='ANALYSIS_SNAPSHOT_NOT_FOUND');
 tx.account.findFirst=async()=>null;
 await assert.rejects(read(),e=>e.code!=='ANALYSIS_SNAPSHOT_NOT_FOUND');
 assert.equal(log.filter(s=>s.includes('FROM rh_analysis.snapshot ')).length,1);
});
