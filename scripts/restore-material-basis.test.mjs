import test from 'node:test';
import assert from 'node:assert/strict';
import {basisStatements,restoreMaterialBasis} from './restore-material-basis.mjs';

test('only the reviewed evidence migration can be executed in the verified role',()=>{
 const stmts=basisStatements();
 assert.equal(stmts.length,16);
 assert.ok(stmts.every(sql=>/^(CREATE|ALTER|REVOKE|GRANT) /.test(sql)&&sql.endsWith(';')));
 assert.equal(stmts.filter(sql=>sql.startsWith('CREATE POLICY ')).length,2);
 assert.ok(stmts.some(sql=>sql.includes('FORCE ROW LEVEL SECURITY')));
 assert.ok(stmts.at(-1).includes('REPORT_AI_MATERIAL_BASIS_REQUIRED'));
 assert.throws(()=>basisStatements('SELECT 1;'),/DRIFT/);
});
test('no implicit application, stale target or arbitrary role',async()=>{
 const settings={mode:'apply',appRole:'test_app',schemas:['rh_asset'],expected:'a'.repeat(32),target:'b'.repeat(32)};
 for(const patch of [{mode:'auto'},{target:settings.expected},{target:''},{appRole:'invalid"role'}])
  await assert.rejects(restoreMaterialBasis({}, {...settings,...patch}),/BASIS_(MODE|INPUT)/);
});
