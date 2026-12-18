import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

// Operator-only. Use the pinned, reviewed migration and the authenticated
// deployment roles instead of the development database role names.
export function basisStatements(sql=readFileSync(new URL('../deploy/migrations/researchhub-production-equivalence-v1/003-material-ai.sql',import.meta.url),'utf8')){
 if(createHash('sha256').update(sql).digest('hex')!=='304ac3bbf9525acc1cb30b522e3258f62283be3f675a7a462ee5ecb37d4b6f83')throw Error('BASIS_MIGRATION_DRIFT');
 // Split only top-level DDL. The trigger bodies contain nested semicolons.
 return sql.replace(/^SET ROLE aisci_owner;\n/,'').replace(/RESET ROLE;\s*$/,'').replace(/^-- .*\n/,'').trim().split(/\n(?=(?:CREATE |ALTER TABLE |GRANT |REVOKE ))/);
}

export async function restoreMaterialBasis(tx,{mode,appRole,statements,schemas,expected,target,catalogFingerprintSql}){
 const ensure=(ok,reason)=>{if(!ok)throw Error('BASIS_'+reason);};
 const fingerprint=value=>/^[0-9a-f]{32}$/.test(value);
 ensure(mode==='rehearse'||mode==='apply'&&fingerprint(target)&&target!==expected,'MODE');
 ensure(/^[a-z_][a-z0-9_]{0,62}$/.test(appRole)&&fingerprint(expected)&&schemas.includes('rh_asset'),'INPUT');
 const run=sql=>tx.$executeRawUnsafe(sql);
 const one=async(sql,...params)=>(await tx.$queryRawUnsafe(sql,...params))[0];
 const catalog=async()=> (await one('SELECT ('+catalogFingerprintSql(schemas)+') AS fp')).fp;
 await run("SET LOCAL lock_timeout='2s'");
 await run('SET LOCAL search_path=pg_catalog');
 await run("SELECT pg_advisory_xact_lock(hashtextextended('researchhub-deployment-migrations',0))");
 await run('SAVEPOINT basis_upgrade');
 await run('LOCK TABLE rh_asset.ai_use_consent_event IN ACCESS EXCLUSIVE MODE');
 const before=await catalog(), prior=await one(`SELECT
  (SELECT count(*)::int FROM rh_asset.ai_use_consent_event) AS n,
  to_regclass('rh_asset.material_ai_basis_event') IS NULL AS missing,
  pg_get_userbyid(p.proowner)=current_user AND pg_get_userbyid(c.relowner)=current_user
   AND pg_get_userbyid(n.nspowner)=current_user AND current_user<>$1::text AS owns,
  encode(sha256(convert_to(trim(pg_get_functiondef(p.oid)),'UTF8')),'hex') AS fn,
  encode(sha256(convert_to(pg_get_constraintdef(k.oid),'UTF8')),'hex') AS ck
  FROM pg_proc p JOIN pg_namespace n ON p.pronamespace=n.oid JOIN pg_class c ON c.relnamespace=n.oid
  JOIN pg_constraint k ON k.conrelid=c.oid JOIN pg_trigger t ON t.tgrelid=c.oid AND t.tgfoid=p.oid AND t.tgenabled='O'
  WHERE p.oid='rh_asset.check_ai_consent_event()'::regprocedure AND c.relname='ai_use_consent_event' AND k.conname='report_ai_local_admission' AND k.convalidated`,appRole);
 ensure(prior?.owns,'OWNER');
 if(before===expected){
  ensure(prior.missing&&prior.fn==='5de89863fc062ea55b6b5937d5722ee23be6a1acedd042dbd2fd9d7978531df3'&&prior.ck==='00224bad957971b838ddfae351f15fafe32b4cd5241bcc457d4a6cb92fba8523','BASELINE');
  for(const sql of statements)await run(sql.replace(/\baisci_app\b/g,'"'+appRole+'"'));
 }else ensure(mode==='apply'&&before===target&&!prior.missing,'FINGERPRINT');
 const afterFingerprint=await catalog();
 const state=await one(`SELECT relrowsecurity AND relforcerowsecurity AND
  has_table_privilege($1::text,c.oid,'SELECT') AND has_table_privilege($1::text,c.oid,'INSERT')
  AND NOT has_table_privilege($1::text,c.oid,'UPDATE,DELETE,TRUNCATE')
  AND has_function_privilege($1::text,'rh_asset.material_basis_matches(text,text,text,text,text,integer,text,text,text)','EXECUTE')
  AND EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid=c.oid AND tgname='material_ai_basis_guard' AND tgenabled='O')
  AND (SELECT count(*) FROM pg_policy WHERE polrelid=c.oid)=2
  AND EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='rh_asset.ai_use_consent_event'::regclass AND conname='report_ai_local_admission' AND convalidated)
  AND (SELECT count(*) FROM rh_asset.ai_use_consent_event)=$2 AS ready FROM pg_class c WHERE c.oid='rh_asset.material_ai_basis_event'::regclass`,appRole,prior.n);
 ensure(state?.ready&&fingerprint(afterFingerprint)&&afterFingerprint!==expected&&(mode==='rehearse'||afterFingerprint===target),'POSTCHECK');
 if(mode==='rehearse'){
  await run('ROLLBACK TO SAVEPOINT basis_upgrade');
  ensure(await catalog()===before&&(await one("SELECT to_regclass('rh_asset.material_ai_basis_event') IS NULL AS absent")).absent,'ROLLBACK');
 }
 return {mode,before,afterFingerprint,checks:true,priorEvents:prior.n};
}
