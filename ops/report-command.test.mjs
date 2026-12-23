import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {program} from './report-command.mjs';
import {inspectPaired} from './report-scope.mjs';
test('operator preview is separate from the native release command',()=>{
 for(const mode of ['preview','platform']){
  const input=program(mode);
  execFileSync(process.execPath,['--check','--input-type=module'],{input});
  assert.doesNotMatch(input,/from '.\/report-/);
  if(mode==='preview'){
   assert.match(input,/function inspectPaired/);
   assert.doesNotMatch(input,/resolveTokenQuotaReconciliation|\.(?:update|create|delete)Many\(|\$executeRaw|session\.authenticate/);
  }else{
   assert.match(input,/resolveTokenQuotaReconciliation/);
   assert.match(input,/createHubSession/);
   assert.match(input,/process\.stdin\.isTTY/);
  }
 }
 assert.throws(()=>program('release'));
});
test('preview does not choose an approximate or ambiguous reservation',async()=>{
 for(const rows of [[],[{id:'1'},{id:'2'}]]){
  await assert.rejects(inspectPaired({tokenQuotaReservation:{findMany:async ({where})=>{
   assert.equal(where.createdAt.toISOString(),'2026-12-22T15:35:59.030Z');assert.equal(where.reservedTokens,8480n);return rows;
  }}},'t'),/AMBIGUOUS_TARGET/);
 }
});
