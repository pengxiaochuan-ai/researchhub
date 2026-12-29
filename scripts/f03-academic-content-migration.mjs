// Explicit synthetic-only migration. Imports never connect or mutate.
import assert from 'node:assert/strict';import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';import {fileURLToPath} from 'node:url';import {createRequire} from 'node:module';
import {target} from './f01-admission-migration.mjs';import {assertFixtureTarget,withFixtureTransaction} from '../../app/server/scripts/wp01/fixture-guard.mjs';import {requestHash} from '../server/admission/policy.mjs';import {assertApprovedInTransaction} from '../server/admission/service.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url)),dir=root+'researchhub/.tmp/f03/';
import {checkAcademicVersion} from './f03-academic-delete-migration.mjs';
import {academicDefinitionHash,academicStatements} from './f03-academic-schema.mjs';
export {academicDefinitionHash,academicStatements};
const quote=x=>'"'+x.replaceAll('"','""')+'"';
export async function protectedAcademicSnapshot(tx,{contentIds=[],allowedAuditIds=[]}={}){
 const tables=await tx.$queryRawUnsafe("SELECT schemaname,tablename FROM pg_tables WHERE schemaname='public' OR schemaname LIKE 'rh\\_%' ESCAPE '\\' ORDER BY schemaname,tablename"),result=[];
 for(const t of tables){if(t.schemaname==='rh_academic')continue;const audit=t.schemaname==='public'&&t.tablename==='audit_log',where=audit?" WHERE action<>'hub.academic.schema.v1' AND NOT (action IN ('hub.academic.create','hub.academic.save','hub.academic.publish','hub.academic.withdraw') AND target=ANY($1::text[])) AND NOT id=ANY($2::text[])":'';const [r]=await tx.$queryRawUnsafe('SELECT count(*)::text AS count,md5(coalesce(string_agg(md5(row_to_json(x)::text),\'\' ORDER BY md5(row_to_json(x)::text)),\'\')) AS hash FROM '+quote(t.schemaname)+'.'+quote(t.tablename)+' x'+where,...(audit?[contentIds,allowedAuditIds]:[]));result.push({...t,...r});}return result;
}
export async function academicMigration(mode){
 assert(['prepare','predict','apply','check'].includes(mode));const {env,ids}=target();assert.equal((await assertFixtureTarget(env)).databaseName,'wp01_test_full_baseline');mkdirSync(dir,{recursive:true,mode:0o700});
 const require=createRequire(root+'app/server/package.json');require('ts-node').register({project:root+'app/server/tsconfig.json',transpileOnly:true});const {lockAuthorizationMutation}=require(root+'app/server/src/common/worker-publication.ts');
 let result;const rollback=new Error('F03_PREDICT_ROLLBACK');
 try{await withFixtureTransaction(env,'direct',async tx=>{
  await lockAuthorizationMutation(tx,ids.tenant);
  const account=await tx.account.findUnique({where:{id:ids.admin},select:{id:true,role:true,isTenantAdmin:true,authVersion:true}});assert(account?.role==='tenant_admin'&&account.isTenantAdmin===true);await assertApprovedInTransaction(tx,{tenantId:ids.tenant,accountId:account.id,authVersion:account.authVersion});
  const exists=(await tx.$queryRawUnsafe("SELECT to_regnamespace('rh_academic')::text AS name"))[0].name,sourceHash=requestHash(academicStatements());
  if(exists){result={verified:true,...await checkAcademicVersion(tx,ids.tenant)};return;}
  if(mode==='check'){result={configured:false};return;}
  const before=await protectedAcademicSnapshot(tx);
  if(mode==='prepare'){const manifest={tenantId:ids.tenant,hubKey:'lingshu-xinyu',sourceHash,protected:before,at:new Date().toISOString(),approval:'F03 V0.2 serial implementation approved 2026-11-18'};writeFileSync(dir+'migration-manifest.json',JSON.stringify(manifest,null,2),{mode:0o600});result={prepared:true,protectedTables:before.length,sourceHash};return;}
  const manifest=JSON.parse(readFileSync(dir+'migration-manifest.json','utf8'));assert.equal(manifest.tenantId,ids.tenant);assert.equal(manifest.sourceHash,sourceHash);assert.deepEqual(before,manifest.protected,'CONTENT_PROTECTED_STATE_CHANGED');
  for(const sql of academicStatements())await tx.$executeRawUnsafe(sql);await tx.$executeRawUnsafe('SET CONSTRAINTS ALL IMMEDIATE');assert.deepEqual(await protectedAcademicSnapshot(tx),before,'CONTENT_MIGRATION_CHANGED_OLD_ROWS');
  const definitionHash=await academicDefinitionHash(tx);await tx.auditLog.create({data:{tenantId:ids.tenant,accountId:account.id,action:'hub.academic.schema.v1',target:'rh_academic',meta:{sourceHash,definitionHash,manifestHash:requestHash(manifest),syntheticOnly:true,approval:manifest.approval}}});result={configured:mode==='apply',predicted:mode==='predict',definitionHash,protectedTables:before.length,protectedUnchanged:true};if(mode==='predict')throw rollback;
 });}catch(e){if(e!==rollback)throw e;}
 writeFileSync(dir+'migration-'+mode+'.json',JSON.stringify(result,null,2),{mode:0o600});return result;
}
if(process.argv[1]===fileURLToPath(import.meta.url))academicMigration(process.argv[2]?.replace(/^--/,'')).then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error(e.code??e.message);process.exitCode=1;});
