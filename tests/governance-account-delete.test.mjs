import test from 'node:test';
import assert from 'node:assert/strict';
import {canOfferDeletion, canSubmitDeletion, checkDeletionResult} from '../pages/shared/governance-account-delete.js';

const admin = {role:'tenant_admin',isTenantAdmin:true,accountId:'admin'};
const subject = {id:'target',canDelete:true,version:'v1',status:'disabled',disableBlockers:[]};
test('G03 only current tenant admins with a target-specific grant see deletion',()=>{
  for (const actor of [null, {...admin,isTenantAdmin:false}, {...admin,role:'researcher'}, {...admin,accountId:'target'}]) {
    assert.equal(canOfferDeletion(actor,subject),false);
  }
  for (const candidate of [null,{...subject,canDelete:undefined},{...subject,canDelete:false},{...subject,status:'deleted'}]) {
    assert.equal(canOfferDeletion(admin,candidate),false);
  }
  assert.equal(canOfferDeletion(admin,subject),true);
});
test('G03 requires latest version and explicit blocker check',()=>{
  assert.equal(canSubmitDeletion(admin,subject),true);
  assert.equal(canSubmitDeletion(admin,{...subject,status:'active'}),true);
  for (const invalid of [{version:''},{disableBlockers:undefined},{disableBlockers:['需先交接']},{canDelete:false}]) {
    assert.equal(canSubmitDeletion(admin,{...subject,...invalid}),false);
  }
});
test('G03 deletion success must refer to the submitted account and original receipt',()=>{
  const op={kind:'account',id:'target',input:{status:'deleted',requestKey:'key'}};
  const result={id:'target',status:'deleted'};
  checkDeletionResult(op,result);
  checkDeletionResult(op,{requestKey:'key',result},true);
  for(const bad of [null,{}, {...result,id:'wrong'}, {...result,status:'disabled'}]) {
    assert.throws(()=>checkDeletionResult(op,bad),{unknown:true});
    assert.throws(()=>checkDeletionResult(op,{requestKey:'key',result:bad},true),{unknown:true});
  }
  assert.throws(()=>checkDeletionResult(op,{requestKey:'wrong',result},true),{unknown:true});
});
