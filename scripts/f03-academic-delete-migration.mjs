// Local, guarded synthetic fixture only. The web service never runs DDL.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {requestHash} from '../server/admission/policy.mjs';
import {assertApprovedInTransaction} from '../server/admission/service.mjs';
import {runtimeDependencies} from '../server/research-runtime/dependencies.mjs';
import {academicDefinitionHash,academicStatements,academicDeleteStatements} from './f03-academic-schema.mjs';

export async function checkAcademicVersion(tx,tenantId){
 const receipt=action=>tx.auditLog.findFirst({where:{tenantId,action,target:'rh_academic'},select:{meta:true},orderBy:{createdAt:'desc'}});
 const v1=await receipt('hub.academic.schema.v1'),v2=await receipt('hub.academic.schema.v2');
 assert.equal(v1?.meta?.sourceHash,requestHash(academicStatements()),'CONTENT_SCHEMA_SOURCE_DRIFT');
 if(v2){
  assert.equal(v2.meta.previousDefinitionHash,v1.meta.definitionHash,'CONTENT_SCHEMA_CHAIN_DRIFT');
  assert.equal(v2.meta.sourceHash,requestHash(academicDeleteStatements()),'CONTENT_SCHEMA_SOURCE_DRIFT');
 }
 const definitionHash=await academicDefinitionHash(tx);
 assert.equal(definitionHash,(v2??v1).meta.definitionHash,'CONTENT_SCHEMA_DRIFT');
 return {version:v2?2:1,definitionHash};
}

export async function withAcademicFixture(operation){
 const root=resolve(process.env.RH_TEST_WORKSPACE_ROOT||fileURLToPath(new URL('../../',import.meta.url)));
 const helper=name=>import(pathToFileURL(resolve(root,'app/server/scripts/wp01',name)).href);
 const {loadFixtureInput}=await helper('local-config.mjs');
 const {assertFixtureTarget,withFixtureTransaction,validateFixtureConfig}=await helper('fixture-guard.mjs');
 const {env}=loadFixtureInput(resolve(root,'.superpowers/sdd/implementation-plan/wp01-full-baseline-target.json'));
 const cfg=validateFixtureConfig(env);
 assert(['localhost','127.0.0.1','[::1]'].includes(new URL(cfg.directUrl).hostname));
 assert.equal((await assertFixtureTarget(env)).databaseName,'wp01_test_full_baseline');
 const {ids}=JSON.parse(readFileSync(resolve(root,'.tmp/researchhub-knowledge-local/runtime.json'),'utf8'));
 const {load}=runtimeDependencies({coreRoot:process.env.HUB_CORE_DIR,digest:process.env.HUB_CORE_MANIFEST_SHA256});
 const lock=load('common/worker-publication','lockAuthorizationMutation');
 return withFixtureTransaction(env,'direct',tx=>operation({tx,ids,lock}));
}

export async function migrateAcademicDelete(mode){
 assert(['check','predict','apply'].includes(mode));
 const rollback=new Error('ACADEMIC_DELETE_PREDICT');
 let result;
 try{
  await withAcademicFixture(async({tx,ids,lock})=>{
   await tx.$executeRawUnsafe('SET LOCAL lock_timeout = 3000');
   await lock(tx,ids.tenant);
   const actor=await tx.account.findFirst({where:{id:ids.admin,tenantId:ids.tenant,role:'tenant_admin',isTenantAdmin:true},select:{id:true,authVersion:true}});
   assert(actor,'CONTENT_ADMIN_REQUIRED');
   await assertApprovedInTransaction(tx,{tenantId:ids.tenant,accountId:actor.id,authVersion:actor.authVersion});
   const before=await checkAcademicVersion(tx,ids.tenant);
   if(mode==='check'||before.version===2){result=before;return;}
   const steps=academicDeleteStatements();
   for(const step of steps)await tx.$executeRawUnsafe(step);
   const definitionHash=await academicDefinitionHash(tx);
   await tx.auditLog.create({data:{tenantId:ids.tenant,accountId:actor.id,action:'hub.academic.schema.v2',target:'rh_academic',meta:{
    previousDefinitionHash:before.definitionHash,definitionHash,sourceHash:requestHash(steps),syntheticOnly:true
   }}});
   result=await checkAcademicVersion(tx,ids.tenant);
   assert.equal(result.version,2);
   if(mode==='predict')throw rollback;
  });
 }catch(e){if(e!==rollback)throw e;result={...result,rolledBack:true};}
 return result;
}
if(process.argv[1]===fileURLToPath(import.meta.url))migrateAcademicDelete(process.argv[2]?.replace(/^--/,'')).then(result=>console.log(JSON.stringify(result))).catch(e=>{console.error(e.code??e.message);process.exitCode=1;});
