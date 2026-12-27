// Operator-only WP01 alignment. Never import from an API, worker, or startup path.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {catalogFingerprintSql} from './migration-plan.mjs';
import {restoreMaterialBasis,basisStatements} from '../scripts/restore-material-basis.mjs';

const before='0d7f538dce53243ee8c12041a2865c69';
const intermediate='7b40504388f91480d336deb114d6eac5';
const after='e3c787105b81f412ef45010ab2a6c116';
const bundle='p2-wp01-local-20261228';
const database='wp01_test_full_baseline';
const digest=text=>createHash('sha256').update(text).digest('hex');
const ensure=(ok,tag)=>{if(!ok)throw Error('P2_LOCAL_'+tag);};
const read=name=>readFileSync(new URL('migrations/researchhub-production-equivalence-v1/'+name,import.meta.url),'utf8');
const schemas=JSON.parse(read('manifest.json')).managedSchemas;
const fingerprint=catalogFingerprintSql(schemas);

export function assertLocal(cfg){
 ensure(cfg.databaseName===database,'DATABASE');
 const app=new URL(cfg.databaseUrl),direct=new URL(cfg.directUrl);
 for(const [url,role] of [[app,'aisci_app'],[direct,'aisci_owner']]){
  ensure(['localhost','127.0.0.1','[::1]'].includes(url.hostname)&&url.username===role&&
    url.pathname==='/'+database&&['postgres:','postgresql:'].includes(url.protocol),'ENDPOINT');
 }
 ensure(app.host===direct.host,'HOST');
}
export function checkedInputs(assets=read('001-assets-business.sql'),material=read('003-material-ai.sql')){
 ensure(digest(assets)==='cdcae4f48daf272122767b8fdcb1b59f9b8a1260e4017fb817089dfa62f18309','ASSET_DRIFT');
 // Only the tenant CHECK from 001 is applicable, not the other tables or policies.
 const tenant=assets.split('\n').slice(1,3);
 const statements=basisStatements(material);
 return {tenant,statements,entries:[
  {id:'001-material-basis',sha256:digest(material)},
  {id:'002-registry-tenant',sha256:digest(tenant.join('\n'))}
 ]};
}
export function args(argv){
 const [mode,confirmation]=argv;
 ensure(['check','rehearse','apply','verify'].includes(mode),'MODE');
 ensure(mode==='apply'?argv.length===2&&/^[a-f0-9]{64}$/.test(confirmation):argv.length===1,'ARGUMENTS');
 return {mode,confirmation};
}
async function inspect(tx,entries){
 const [row]=await tx.$queryRawUnsafe(`SELECT (${fingerprint}) AS fp,
  current_user='aisci_owner' AND session_user='aisci_owner' AND current_database()='wp01_test_full_baseline' AS local,
  to_regclass('rh_asset.material_ai_basis_event') IS NOT NULL AS material,
  to_regnamespace('rh_deploy') IS NOT NULL AS deployment,
  to_regclass('rh_deploy.migration') IS NOT NULL AS ledger,
  (SELECT count(*)::int FROM rh_asset.asset_registry) AS assets,
  (SELECT count(*)::int FROM rh_asset.ai_use_consent_event) AS consents,
  pg_get_constraintdef(k.oid) AS rule FROM pg_constraint k
  WHERE k.conrelid='rh_asset.asset_registry'::regclass AND k.conname='asset_registry_tenant_id_check'
  AND k.contype='c' AND k.convalidated`);
 ensure(row?.local,'IDENTITY');
 const {fp,material,deployment,ledger,assets,consents,rule}=row;
 if(fp===before){
  ensure(!material&&!deployment&&!ledger&&rule==="CHECK ((tenant_id = 'rh-kb-local-b0e2af9d-tenant'::text))",'BASELINE');
 }else{
  ensure(fp===after&&material&&deployment&&ledger&&rule.includes('rh_asset.business_parent_matches('),'DRIFT');
  const rows=await tx.$queryRawUnsafe('SELECT id,sha256 FROM rh_deploy.migration WHERE bundle=$1 ORDER BY id',bundle);
  ensure(rows.length===entries.length&&rows.every(({id,sha256},i)=>id===entries[i].id&&sha256===entries[i].sha256),'LEDGER');
  const [basis]=await tx.$queryRawUnsafe(`SELECT relrowsecurity AND relforcerowsecurity AND
   has_table_privilege('aisci_app',oid,'SELECT') AND has_table_privilege('aisci_app',oid,'INSERT') AND
   NOT has_table_privilege('aisci_app',oid,'UPDATE,DELETE,TRUNCATE') AND
   EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid=c.oid AND tgname='material_ai_basis_guard' AND tgenabled='O')
   AND (SELECT count(*) FROM pg_policy WHERE polrelid=c.oid)=2 AS ready
   FROM pg_class c WHERE oid='rh_asset.material_ai_basis_event'::regclass`);
  ensure(basis?.ready,'BASIS');
 }
 return {fp,material,assets,consents,ledger};
}
async function transition(tx,initial,inputs){
 const run=sql=>tx.$executeRawUnsafe(sql);
 const material=await restoreMaterialBasis(tx,{mode:'apply',appRole:'aisci_app',statements:inputs.statements,
  schemas,expected:before,target:intermediate,catalogFingerprintSql});
 ensure(material.checks&&material.before===before&&material.afterFingerprint===intermediate,'INTERMEDIATE');
 for(const statement of inputs.tenant)await run(statement);
 await run('CREATE SCHEMA rh_deploy');
 await run('REVOKE ALL ON SCHEMA rh_deploy FROM PUBLIC');
 await run('CREATE TABLE rh_deploy.migration (bundle text NOT NULL,id text NOT NULL,sha256 text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(bundle,id))');
 await run('REVOKE ALL ON rh_deploy.migration FROM PUBLIC');
 for(const {id,sha256} of inputs.entries)
  await tx.$executeRawUnsafe('INSERT INTO rh_deploy.migration(bundle,id,sha256) VALUES ($1,$2,$3)',bundle,id,sha256);
 const final=await inspect(tx,inputs.entries);
 ensure(final.assets===initial.assets&&final.consents===initial.consents&&final.material&&final.ledger,'COUNTS');
 return final;
}
async function align(tx,cfg,{mode,confirmation},inputs){
 await tx.$executeRawUnsafe("SET LOCAL search_path=pg_catalog");
 const writing=mode==='rehearse'||mode==='apply';
 if(writing){
  await tx.$executeRawUnsafe("SET LOCAL lock_timeout='2s'");
  await tx.$executeRawUnsafe("SELECT pg_advisory_xact_lock(hashtextextended('researchhub-deployment-migrations',0))");
  await tx.$executeRawUnsafe('LOCK TABLE rh_asset.asset_registry, rh_asset.ai_use_consent_event IN ACCESS EXCLUSIVE MODE');
 }
 const initial=await inspect(tx,inputs.entries);
 if(mode==='verify')ensure(initial.fp===after,'NOT_APPLIED');
 if(!writing||initial.fp===after)return {mode,state:initial};
 ensure(initial.fp===before,'BEFORE');
 await tx.$executeRawUnsafe('SAVEPOINT p2_trial');
 const trial=await transition(tx,initial,inputs);
 await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT p2_trial');
 ensure(JSON.stringify(await inspect(tx,inputs.entries))===JSON.stringify(initial),'ROLLBACK');
 const plan=digest(JSON.stringify([bundle,cfg.databaseName,cfg.runId,initial,trial,inputs.entries]));
 if(mode==='rehearse')return {mode,initial,trial,plan,rolledBack:true};
 ensure(trial.fp===after&&confirmation===plan,'CONFIRMATION');
 const state=await transition(tx,initial,inputs);
 ensure(JSON.stringify(state)===JSON.stringify(trial),'POSTCHECK');
 return {mode,initial,state,plan};
}

async function main(){
 const request=args(process.argv.slice(2)),inputs=checkedInputs();
 const root=process.env.RH_TEST_WORKSPACE_ROOT;
 ensure(root&&root.startsWith('/'),'WORKSPACE');
 const {loadFixtureInput}=await import(resolve(root,'app/server/scripts/wp01/local-config.mjs'));
 const {assertFixtureTarget,validateFixtureConfig,withFixtureTransaction}=await import(resolve(root,'app/server/scripts/wp01/fixture-guard.mjs'));
 const {env}=loadFixtureInput(resolve(root,'.superpowers/sdd/implementation-plan/wp01-full-baseline-target.json'));
 assertLocal(validateFixtureConfig(env));
 await assertFixtureTarget(env);
 const result=await withFixtureTransaction(env,'direct',(tx,cfg)=>align(tx,cfg,request,inputs),{readOnly:['check','verify'].includes(request.mode)});
 console.log(JSON.stringify(result));
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
 main().catch(e=>{console.error(/^(P2_LOCAL_|BASIS_|WP01_)[A-Z_]+$/.test(e.message)?e.message:'P2_LOCAL_OPERATION_FAILED');process.exitCode=1;});
