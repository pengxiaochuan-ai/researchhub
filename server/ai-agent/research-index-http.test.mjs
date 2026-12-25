import assert from 'node:assert/strict';
import test from 'node:test';
import {resolveIndexAddress} from './research-index-http.mjs';

test('fixed public index pins the selected family, including v6-only destinations',async()=>{
 const v4={family:4,address:'8.8.8.8'},v6={family:6,address:'2606:4700:4700::1111'};
 const calls=[];
 assert.deepEqual(await resolveIndexAddress('index',async(h,o)=>{
  calls.push(o.family);assert(o.all);return o.family===4?[v4]:[{family:6,address:'2001:2::1'}];
 }),v4);
 assert.deepEqual(calls,[4]);
 assert.deepEqual(await resolveIndexAddress('index',async(h,o)=>o.family===4?[]:[v6]),v6);
 for(const bad of [{family:4,address:'127.0.0.1'},{family:4,address:'10.1.1.1'},v6,{family:4,address:'::1'}]){
  await assert.rejects(resolveIndexAddress('index',async(h,o)=>{assert.equal(o.family,4);return [v4,bad]}),{code:'RESEARCH_INDEX_DESTINATION'});
 }
 await assert.rejects(resolveIndexAddress('index',async(h,o)=>o.family===4?[]:[v6,{family:6,address:'2001:2::1'}]),{code:'RESEARCH_INDEX_DESTINATION'});
 await assert.rejects(resolveIndexAddress('index',async()=>{throw Object.assign(Error(),{code:'EAI_AGAIN'})}),{code:'EAI_AGAIN'});
});
