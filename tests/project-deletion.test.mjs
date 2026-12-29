import test from 'node:test';
import assert from 'node:assert/strict';
import {deletable,deletionOperation,deletionProof,readDeletion} from '../src/project-deletion.js';
import {requestHash} from '../server/research-studies/contract.mjs';

const row={intentId:'intent-1',version:2,capabilities:{canDelete:true}};
test('admin deletion requires an explicit ability and a versioned native entry',async()=>{
 assert.equal(deletable(row),true);
 for(const change of [{capabilities:{}},{intentId:null},{intentId:'../x'},{version:0},{version:2.5}]){
  await assert.rejects(deletionOperation({...row,...change},'key'));
 }
});
test('deletion receipt checks actor version, operation, target and exact body',async()=>{
 const op=await deletionOperation(row,'request-one');
 assert.equal(op.requestHash,requestHash({requestKey:'request-one',expectedVersion:2}));
 const receipt={action:'intent.delete',requestKey:op.requestKey,requestHash:op.requestHash,targetId:row.intentId,authVersion:3};
 const result={deleted:true,intentId:op.intentId,receipt};
 assert.equal(deletionProof(result,op,3),true);
 for(const field of Object.keys(receipt)){
  assert.equal(deletionProof({...result,receipt:{...receipt,[field]:'other'}},op,3),false);
 }
 assert.equal(deletionProof({...result,deleted:false},op,3),false);
});
test('lost response recovery only reads the exact receipt, never posts or trusts changed input',async()=>{
 const op=await deletionOperation(row,'request-one'),calls=[];
 const request=(...args)=>calls.push(args);
 await readDeletion(request,op);
 for(const change of [{intentId:'../'},{expectedVersion:1},{requestHash:'other'},{requestKey:'other'}]){
  await assert.rejects(readDeletion(request,{...op,...change}));
 }
 assert.deepEqual(calls,[['/research-projects/receipts/request-one?action=intent.delete&targetId=intent-1&requestHash='+op.requestHash]]);
});
