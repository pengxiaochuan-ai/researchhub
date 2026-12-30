import test from 'node:test';
import assert from 'node:assert/strict';
import {createSimulationAdmission} from './admission.mjs';
import {fullStudyHash,ARMS} from '../research-analysis/full-study-projection.mjs';
const scope={tenantId:'tenant',studyGroupId:'group',researchProjectId:'project'};
function fixture(){
 const manifest={schemaVersion:'full-study-simulation-case-v1',caseId:'case',studyId:'study',scope:{...scope},protocolVersionId:'protocol',protocolHash:'a'.repeat(64),policyId:'policy',policyHash:'b'.repeat(64),baseDate:'2026-11-13T00:00:00.000Z',subjects:ARMS.flatMap((armCode,i)=>[0,1].map(n=>({id:`subject-${i}-${n}`,armCode}))),visitPlans:['V1_PATIENT','V1_HEALTHY','V2','V3','V4'].map(code=>({id:'plan-'+code,code,logicalVisit:code.startsWith('V1')?'V1':code,armCodes:code==='V1_HEALTHY'?ARMS.slice(2):ARMS.slice(0,2)})),forms:[{id:'form',schemaHash:'c'.repeat(64),scoringHash:'d'.repeat(64)}],variables:[{key:'phq_total',label:'PHQ总分',formVersionId:'form',fieldKey:'total',valueType:'number',source:'score_total',logicalVisits:['V1','V2','V3','V4'],armCodes:ARMS,unit:'分'}],generator:{version:'full-sim-generator-v1',seed:'coverage-v1',manifestHash:'e'.repeat(64)},assumptions:['synthetic data only']};
 const target={caseId:'case',studyId:'study',scope,registrationAuditId:'registration',registrationActorId:'actor'},row={id:'registration',...scope,accountId:'actor',action:'researchhub.simulation.register',target:'study',meta:{caseId:'case',caseHash:fullStudyHash(manifest),case:manifest}};
 const queries=[],tx={auditLog:{findFirst:async query=>{queries.push(query);return row;}}};return{manifest,target,row,tx,queries};
}
test('trusted admission reads the exact scoped registration and returns an isolated case',async()=>{const f=fixture(),a=createSimulationAdmission({targets:[f.target]});const value=await a.resolveCase(f.tx,scope);assert.deepEqual(value,f.manifest);value.subjects[0].armCode='other';assert.notEqual((await a.resolveCase(f.tx,scope)).subjects[0].armCode,'other');assert.deepEqual(f.queries[0].where,{...scope,id:'registration',accountId:'actor',action:'researchhub.simulation.register',target:'study'});});
test('ordinary/foreign scope never probes registration; registration pending is explicit target with no case yet',async()=>{const f=fixture(),a=createSimulationAdmission({targets:[f.target]});assert.equal(await a.resolveCase(f.tx,{...scope,tenantId:'foreign'}),null);assert.equal(f.queries.length,0);assert.equal(a.isTarget('study'),true);assert.equal(a.isTarget('foreign'),false);assert.equal(await a.resolveCase({auditLog:{findFirst:async()=>null}},scope),null);});
test('changed hash or mismatched declared parent never becomes an admitted case',async()=>{for(const kind of ['hash','parent','subject']){const f=fixture();if(kind==='hash')f.row.meta.caseHash='f'.repeat(64);if(kind==='parent')f.row.meta.case.scope.researchProjectId='other';if(kind==='subject')f.row.meta.case.subjects[0].id='duplicate';const a=createSimulationAdmission({targets:[f.target]});await assert.rejects(a.resolveCase(f.tx,scope),e=>e.code==='SIMULATION_REGISTRATION_CHANGED');}});
test('duplicate scope targets fail construction rather than letting the last record replace authority',()=>{const f=fixture();assert.throws(()=>createSimulationAdmission({targets:[f.target,{...f.target,caseId:'second'}]}),/SIMULATION_ADMISSION_INVALID/);});

import {resolveArchiveIndex} from '../research-runtime/archive-reference.mjs';
const deployment={defaultTenantId:'tenant',allowedTenantIds:['tenant']};
const stamp='2026-11-13T10:59:37.525Z';
const env={RH_ARCHIVE_REGISTRATION_REF:'tenant|study|registration|'+stamp};
test('resolve the pinned archive from the deployment audit, never a request or a foreign record',async()=>{
 const f=fixture();f.row.createdAt=new Date(stamp);
 const raw=await resolveArchiveIndex(env,deployment,op=>op(f.tx));
 assert.deepEqual(JSON.parse(raw),[f.target]);
 assert.deepEqual(f.queries[0].where,{id:'registration',target:'study',action:'researchhub.simulation.register',tenantId:'tenant'});
 assert.equal(f.queries[1].where.accountId,'actor');
 for(const field of ['tenantId','id','action','target','createdAt','researchProjectId','studyGroupId']){
  const g=fixture();g.row.createdAt=stamp;g.row[field]='other';
  await assert.rejects(resolveArchiveIndex(env,deployment,op=>op(g.tx)),undefined,field);
 }
 f.row.meta.caseHash='0'.repeat(64);
 await assert.rejects(resolveArchiveIndex(env,deployment,op=>op(f.tx)),/模拟配置登记/);
});
test('archive pin does not expand scope or fall back on conflicting/missing evidence',async()=>{
 const never=()=>assert.fail('unexpected read');
 assert.equal(await resolveArchiveIndex({},deployment,never),undefined);
 assert.equal(await resolveArchiveIndex(env,{defaultTenantId:'another',allowedTenantIds:['another']},never),undefined);
 assert.equal(await resolveArchiveIndex({RH_FULL_STUDY_TARGETS_JSON:'configured'},deployment,never),'configured');
 await assert.rejects(resolveArchiveIndex({...env,RH_FULL_STUDY_TARGETS_JSON:'[]'},deployment,never),/UNVERIFIED/);
 await assert.rejects(resolveArchiveIndex(env,{...deployment,allowedTenantIds:['other']},never),/UNVERIFIED/);
 await assert.rejects(resolveArchiveIndex(env,deployment,op=>op({auditLog:{findFirst:async()=>null}})),/UNVERIFIED/);
});
