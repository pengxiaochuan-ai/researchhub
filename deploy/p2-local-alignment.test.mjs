import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {args,assertLocal,checkedInputs} from './p2-local-alignment.mjs';

const target='wp01_test_full_baseline';
const cfg={databaseName:target,databaseUrl:'postgresql://aisci_app@127.0.0.1/'+target,directUrl:'postgresql://aisci_owner@127.0.0.1/'+target};
test('local P2 requires loopback, canonical database, distinct pinned roles, and same endpoint',()=>{
 assert.doesNotThrow(()=>assertLocal(cfg));
 for(const patch of [
  {databaseName:'researchhub'}, {databaseName:'wp01_test_other'},
  {directUrl:cfg.directUrl.replace('127.0.0.1','hub.invalid')},
  {databaseUrl:cfg.databaseUrl.replace('127.0.0.1','127.0.0.1:5433')},
  {directUrl:cfg.databaseUrl},{databaseUrl:cfg.directUrl},
  {directUrl:cfg.directUrl.replace(target,'researchhub')},
  {databaseUrl:cfg.databaseUrl.replace('postgresql:','https:')}
 ])assert.throws(()=>assertLocal({...cfg,...patch}),/P2_LOCAL_/);
});
test('local P2 never accepts a CLI connection, implicit operation or empty authorization',()=>{
 for(const input of [[],['apply'],['apply',''],['apply','A'.repeat(64)],['apply','1'.repeat(63)],['apply','a'.repeat(64),'extra'],['reset'],['check','postgresql://example']])
  assert.throws(()=>args(input),/P2_LOCAL_/);
 for(const mode of ['check','verify','rehearse'])assert.equal(args([mode]).mode,mode);
 assert.equal(args(['apply','a'.repeat(64)]).mode,'apply');
});
test('only 001 tenant scope and pinned 003 material basis are selected',()=>{
 const {tenant,entries,statements}=checkedInputs();
 assert.deepEqual(entries.map(x=>x.id),['001-material-basis','002-registry-tenant']);
 assert.equal(tenant.length,2);
 for(const sql of tenant)assert.match(sql,/^ALTER TABLE rh_asset\.asset_registry (DROP|ADD) CONSTRAINT asset_registry_tenant_id_check/);
 assert.match(tenant[1],/rh_asset\.business_parent_matches\(asset_id,tenant_id,study_group_id,research_project_id,owner_account_id\)/);
 assert.match(tenant[1],/ELSE .*tenant_id = 'rh-kb-local-b0e2af9d-tenant'/);
 assert(statements.some(sql=>sql.includes('FORCE ROW LEVEL SECURITY')));
 assert(statements.some(sql=>sql.includes('material_ai_basis_guard')));
});
test('even whitespace drift in either source is rejected before all connections',()=>{
 const read=name=>readFileSync(new URL('./migrations/researchhub-production-equivalence-v1/'+name,import.meta.url),'utf8');
 assert.throws(()=>checkedInputs(read('001-assets-business.sql')+' '),/ASSET_DRIFT/);
 assert.throws(()=>checkedInputs(undefined,read('003-material-ai.sql')+' '),/BASIS_MIGRATION_DRIFT/);
});
test('operator invocation needs explicit workspace and returns no configuration on failure',()=>{
 const cmd=fileURLToPath(new URL('./p2-local-alignment.mjs',import.meta.url));
 const result=spawnSync(process.execPath,[cmd,'rehearse'],{env:{},encoding:'utf8'});
 assert.equal(result.status,1);
 assert.equal(result.stdout,'');
 assert.equal(result.stderr.trim(),'P2_LOCAL_WORKSPACE');
});
