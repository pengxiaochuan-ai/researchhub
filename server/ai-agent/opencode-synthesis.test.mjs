import test from 'node:test';import assert from 'node:assert/strict';import {fileURLToPath} from 'node:url';
import * as synthesis from './opencode-synthesis.mjs';
import {isOwnedOpenCodeRequest} from './opencode-runtime.mjs';
test('actual isolated OpenCode consumes one bound provider result, preserving actual usage and runtime evidence',{timeout:60000},async()=>{
 const nativeFetch=globalThis.fetch, observed=[];
 globalThis.fetch=(url,init)=>{
  assert(isOwnedOpenCodeRequest(url,init),'LOCAL_OUTBOUND_HTTP_DENIED');
  const origin=new URL(url).origin;
  for(const [path,method] of [['/arbitrary','GET'],['/path?remote=1','GET'],['/path','DELETE']])assert.equal(isOwnedOpenCodeRequest(origin+path,{method}),false);
  observed.push({url,init});return nativeFetch(url,init);
 };
 try{
 const result=await synthesis.runOpenCodeSynthesis({root:fileURLToPath(new URL('../../',import.meta.url)),tenantId:'synthetic-t06-runtime',instruction:'Only explain the supplied public evidence. Never use tools or make up facts.',text:'PUBLIC_EVIDENCE_TASK: Summarize this public literature record.',authorize:async()=>true,
  providerCall:async messages=>{assert(messages.some(m=>m.content.includes('PUBLIC_EVIDENCE_TASK')));assert.deepEqual(messages.map(m=>m.role),['system','user']);assert(!JSON.stringify(messages).includes('synthetic-t06-runtime'));assert(!JSON.stringify(messages).includes('/Users/'));return{text:'A bounded public evidence explanation.',usedMock:false,usage:{model:'deepseek-v4-pro',promptTokens:10,completionTokens:8,totalTokens:18},route:{model:'deepseek-v4-pro',fallbackIndex:0}};}});
 assert.equal(result.text,'A bounded public evidence explanation.');assert.equal(result.usage.totalTokens,18);assert.equal(result.runtimeEvidence.runtime,'hub-opencode');assert.equal(result.runtimeEvidence.providerCalls,1);
 assert(observed.length>0);for(const r of observed)assert.equal(isOwnedOpenCodeRequest(r.url,r.init),false,'completed child port must be revoked');
 }finally{globalThis.fetch=nativeFetch;}
});
test('cancellation after dispatch preserves the provider unknown-outcome error for normal billing, not a generic harness error',{timeout:60000},async()=>{
 const controller=new AbortController(),unknown=Object.assign(Error('PROVIDER_OUTCOME_UNKNOWN'),{code:'MODEL_OUTCOME_UNKNOWN'});
 await assert.rejects(()=>synthesis.runOpenCodeSynthesis({root:fileURLToPath(new URL('../../',import.meta.url)),tenantId:'synthetic-t06-cancel',instruction:'Only explain public evidence. No tools.',text:'PUBLIC_CANCEL_TASK',authorize:async()=>true,signal:controller.signal,providerCall:async()=>{controller.abort();throw unknown;}}),e=>e===unknown);
});
test('terminal provider failure returns without harness retry backoff and retains its identity',{timeout:30000},async()=>{
 const reason=Object.assign(Error('QA_MODEL_REJECTED'),{code:'QA_MODEL_REJECTED'});let calls=0;
 await assert.rejects(()=>synthesis.runOpenCodeSynthesis({root:fileURLToPath(new URL('../../',import.meta.url)),tenantId:'synthetic-t07-provider-failure',instruction:'Only explain public evidence. No tools.',text:'PUBLIC_FAILURE_TASK',authorize:async()=>true,providerCall:async()=>{calls++;throw reason;}}),e=>e===reason);
 assert.equal(calls,1);
});

test('a prepared review closes without dispatch on empty evidence or lost permission',{timeout:90000},async()=>{
 const instruction='Use only verified evidence.';
 let calls=0,allowed=true;
 const config={tenantId:'synthetic-t06-runtime',instruction,authorize:async()=>allowed};
 const input={instruction,text:'PUBLIC_EVIDENCE_TASK',providerCall:async()=>{calls++;throw Error('unexpected dispatch');}};
 const empty=synthesis.prepareReviewSynthesis(config);
 await empty.close();
 assert.throws(()=>empty.send(input),/INPUT_CHANGED/);
 const revoked=synthesis.prepareReviewSynthesis(config);
 try{
  allowed=false;
  await assert.rejects(revoked.send(input),/ACCESS_DENIED/);
  assert.throws(()=>revoked.send(input),/INPUT_CHANGED/);
 }finally{await revoked.close();}
 assert.equal(calls,0);
});

test('persisted review retains unknown usage without a retry or false completion',{timeout:30000},async()=>{
 const missing=Error('MODEL_USAGE_INVALID:missing_usage');
 let calls=0;
 const instruction='Explain only this evidence.';
 const review=synthesis.prepareReviewSynthesis({tenantId:'synthetic-t06-runtime',instruction,authorize:async()=>true});
 try{
  await assert.rejects(review.send({instruction,text:'PUBLIC_REVIEW_TASK',providerCall:async()=>{calls++;throw missing;}}),e=>e===missing);
  assert.equal(calls,1);
 }finally{await review.close();}
});
