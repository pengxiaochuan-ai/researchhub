import test from 'node:test';import assert from 'node:assert/strict';import {AsyncLocalStorage} from 'node:async_hooks';
const api=await import('./hub-model-execution.mjs').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND')return {};throw e;});
test('ordinary Hub always enters persisted OpenCode outside Provider execution and sends the fixed messages once',async()=>{
 assert(api.executeHubModel,'ordinary Hub OpenCode adapter missing');
 const fence=new AsyncLocalStorage(),complete=[{role:'system',content:'verified evidence'},{role:'user',content:'original question'}];let calls=0;
 const result=await api.executeHubModel({complete,authorize:async()=>true,modelCall:m=>fence.run({provider:true},async()=>{assert(fence.getStore());assert.deepEqual(m,complete);calls++;return{text:'known'};}),runSynthesis:async o=>{assert.equal(fence.getStore(),undefined);assert.equal(o.completionMode,'persisted-final');return o.providerCall([{role:'system',content:o.instruction},{role:'user',content:o.text}]);}});
 assert.equal(result.text,'known');assert.equal(calls,1);
});
test('harness failure cannot fall back to a raw Provider response or dispatch again',async()=>{
 assert(api.executeHubModel);let calls=0;
 const e=Object.assign(Error('FINAL_NOT_PERSISTED'),{knownProviderResult:{usage:{totalTokens:3}}});
 await assert.rejects(()=>api.executeHubModel({complete:[{role:'system',content:'x'},{role:'user',content:'y'}],modelCall:async()=>{calls++;return{};},runSynthesis:async o=>{await o.providerCall([]);throw e;}}),x=>x===e);assert.equal(calls,1);
});
