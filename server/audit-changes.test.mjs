import test from 'node:test';
import assert from 'node:assert/strict';
import {auditChanges} from './audit-changes.mjs';

test('only supported, changed scalar audit pairs are written',()=>{
 assert.deepEqual(auditChanges(
  ['title','SECRET','draft'],['reason','pending','approved'],['status',null,'approved'],
  ['status','pending','SECRET'],['status','pending','pending'],['status',{value:'active'},'disabled'],
  ['version',1,Infinity],['revision',0,1],['featureAccess',false,1]
 ),{});
 assert.deepEqual(auditChanges(['featureAccess',false,true],['version',1,2]),{changes:[
  {key:'featureAccess',before:false,after:true},{key:'version',before:1,after:2}
 ]});
});
