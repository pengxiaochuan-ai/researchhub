import test from 'node:test';
import assert from 'node:assert/strict';
import {registeredAnalysisAdmission,routeRegisteredAnalysis} from './registered-analysis.mjs';
const scope={tenantId:'tenant',studyGroupId:'group',researchProjectId:'project'};
const target={caseId:'case',studyId:'study',registrationAuditId:'audit',registrationActorId:'actor',scope};
const config={allowedTenantIds:['tenant']},user={tenantId:'tenant',accountId:'me'};
const registration=()=>registeredAnalysisAdmission(JSON.stringify([target]),config);
test('deployment targets use the existing scope and registration verifier',async()=>{
 assert.equal(registeredAnalysisAdmission(undefined,config),null);
 for(const bad of ['','{}','[]',JSON.stringify([target,target]),JSON.stringify([{...target,studyId:'../id'}]),JSON.stringify([{...target,scope:{...scope,tenantId:'other'}}])]){
  assert.throws(()=>registeredAnalysisAdmission(bad,config),/SIMULATION_ADMISSION_INVALID/);
 }
 const admission=registration();
 assert.equal(admission.matches(user,'study'),true);
 assert.equal(admission.matches({tenantId:'other'},'study'),false);
 assert.equal(admission.matches(user,'unknown'),false);
 assert.equal(await admission.resolveCase({}, {...scope,researchProjectId:'other'}),null);
 const tx={auditLog:{findFirst:async()=>null}};
 assert.equal(await admission.resolveCase(tx,scope),null);
 tx.auditLog.findFirst=async({where})=>({...where,accountId:'changed'});
 await assert.rejects(admission.resolveCase(tx,scope),{code:'SIMULATION_REGISTRATION_CHANGED'});
});
function setup(){
 const normal=()=> 'ordinary',read=()=>({capabilities:{canExport:true,canReview:true,canCreate:true}});
 const ordinary={analysis:{list:normal,release:normal,featureFlow:{command:normal}},runs:{list:normal,create:normal},jobs:{create:normal},reports:{receipt:normal,create:normal,release:normal,export:normal,review:normal,readForAssetInTransaction:normal,read:normal}};
 const archive={analysis:{configuration:read,list:read},runs:{list:()=>({items:[]})},reports:{read,receipt:(actor,id,key,q)=>({actor,id,key,q}),readForAssetInTransaction:()=> 'archive',list:()=>({deliveries:[{runGroupId:'run',artifactId:'report'}]})}};
 return {archive,services:routeRegisteredAnalysis({admission:registration(),ordinary,archive,studies:{}})};
}
test('explicit archive rejects writes, keeps existing export permissions and routes by study',async()=>{
 const {services:s}=setup();
 for(const mutate of [s.analysis.release,s.analysis.featureFlow.command,s.runs.create,s.jobs.create,s.reports.create,s.reports.review,s.reports.release,s.reports.export]){
  assert.throws(()=>mutate(user,'study'),{code:'FULL_STUDY_ARCHIVE_ONLY'});
  assert.equal(mutate(user,'different'),'ordinary');
 }
 const q={action:'analysis.report.create',targetId:'group-run'};
 assert.deepEqual(await s.reports.receipt(user,'study','original',q),{actor:user,id:'study',key:'original',q});
 assert.equal(s.reports.receipt(user,'different','original',q),'ordinary');
 assert.deepEqual(await s.reports.read(user,'study'),{archiveOnly:true,capabilities:{canCreate:false,canReview:false,canExport:true}});
 assert.equal(s.reports.readForAssetInTransaction({},user,scope,'study'),'archive');
 assert.equal(s.reports.readForAssetInTransaction({},user,scope,'different'),'ordinary');
 assert.deepEqual((await s.runs.list(user,'study')).deliveries,[{runGroupId:'run',artifactId:'report'}]);
});
test('no report data for analysis-only staff, no ordinary fallback under changed registration',async()=>{
 const {services:s,archive}=setup();
 const deny=code=>()=>{throw Object.assign(Error(),{code});};
 archive.reports.list=deny('REPORT_FORBIDDEN');
 assert.deepEqual((await s.runs.list(user,'study')).deliveries,[]);
 archive.reports.list=deny('REPORT_AUTHORIZATION_REVOKED');
 await assert.rejects(s.runs.list(user,'study'),{code:'REPORT_AUTHORIZATION_REVOKED'});
 archive.analysis.configuration=deny('SIMULATION_REGISTRATION_CHANGED');
 await assert.rejects(s.runs.list(user,'study'),{code:'SIMULATION_REGISTRATION_CHANGED'});
});
