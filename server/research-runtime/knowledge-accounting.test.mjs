import test from 'node:test';import assert from 'node:assert/strict';
import {createKnowledgeAccounting} from './knowledge-accounting.mjs';
test('ordinary Hub dispatch check shares the authorization/claim transaction and fails before HTTP',async()=>{
 const calls=[],tx={},turn={user:{tenantId:'t',accountId:'a'},execution:{claim:{}},jobId:'j',sessionId:'s'};
 const native={reserveTokenQuota:async()=>({id:'r'}),releaseTokenQuota:async()=>calls.push('release')};
 const runtime=createKnowledgeAccounting({prisma:{elevated:{$transaction:async fn=>fn(tx)}},context:{getStore:()=>turn},billing:native,scope:{},load:(_path,key)=>async actual=>{assert.equal(actual,tx);calls.push(key);},verify:async(_turn,actual)=>{assert.equal(actual,tx);calls.push('source');},beforeDispatch:async actual=>{assert.equal(actual,tx);calls.push('prior-attempt');throw Error('ALREADY_DISPATCHED');}});
 await runtime.billing.reserveTokenQuota(turn.user,2048,'key');await assert.rejects(runtime.dispatch(async()=>{calls.push('HTTP');}),/ALREADY_DISPATCHED/);
 assert.deepEqual(calls,['lockAuthorizationMutation','assertLiveClaim','assertWorkerAuthorized','source','prior-attempt']);
 await runtime.billing.releaseTokenQuota(turn.user,'r');assert.equal(calls.at(-1),'release');
});
