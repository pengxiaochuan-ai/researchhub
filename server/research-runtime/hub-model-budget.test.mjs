import test from 'node:test';
import assert from 'node:assert/strict';
const api=await import('./hub-model-budget.mjs').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND')return {};throw e;});
const messages=[{role:'system',content:'固定依据'},{role:'user',content:'请梳理研究设计，来源[1]'}],model={provider:'deepseek',model:'deepseek-v4-pro',maxTokens:2048};
const now=new Date('2026-12-03T14:00:00Z');
test('cap is optional, integral and cannot exceed the approved maximum',()=>{
 assert(api.normalizeHubCostCap,'budget boundary missing');assert.equal(api.normalizeHubCostCap(undefined),undefined);assert.equal(api.normalizeHubCostCap(500000),500000);
 for(const bad of [null,0,-1,500001,0.5,'500000',NaN])assert.throws(()=>api.normalizeHubCostCap(bad));
});
test('one fixed request uses exact UTF8 input and conservative peak price; no cap leaves native quota unchanged',()=>{
 assert(api.hubModelInputProof);const p=api.hubModelInputProof(messages,model,500000,now);assert.equal(p.inputBytes,Buffer.byteLength(JSON.stringify(messages)));assert.equal(p.costUpperMicroCny,p.promptTokensUpper*9+2048*27);assert(p.costUpperMicroCny<=500000);assert.match(p.inputHash,/^[a-f0-9]{64}$/);
 assert.throws(()=>api.hubModelInputProof(messages,model,p.costUpperMicroCny-1,now),/COST_LIMIT/);assert.equal(api.hubModelInputProof(messages,model,undefined,new Date('2030-01-01')).maxCostMicroCny,null);
});
test('expired price, unexpected identity and malformed input never reach Provider',()=>{
 assert(api.hubModelInputProof);assert.throws(()=>api.hubModelInputProof(messages,model,500000,new Date('2030-01-01')),/PRICE_EXPIRED/);
 for(const m of [{...model,provider:'other'},{...model,model:'other'},{...model,maxTokens:0},{...model,maxTokens:1.1}])assert.throws(()=>api.hubModelInputProof(messages,m,500000,now));
 for(const m of [[],[...messages,{role:'tool',content:'other'}],[{...messages[0],content:[]},messages[1]]])assert.throws(()=>api.hubModelInputProof(m,model,500000,now));
});
test('native enqueue seals the optional cap in the same job transaction and replay cannot change it',async()=>{
 assert(api.sealHubModelBudget);const user={tenantId:'t',accountId:'a'},job={id:'j',tenantId:'t',accountId:'a',sessionId:'s',status:'queued',attempts:0,idempotent:false,payload:{kbIds:[]}};let saved;
 const tx={knowledgeChatJob:{updateMany:async args=>{saved=args;return{count:1};}}};
 await api.sealHubModelBudget(tx,user,job,{maxCostMicroCny:500000});assert.equal(saved.where.id,'j');assert.equal(saved.where.accountId,'a');assert.equal(saved.where.attempts,0);assert.equal(saved.data.payload.hubModelBudget.maxCostMicroCny,500000);
 const replay={...job,idempotent:true,payload:saved.data.payload};await api.sealHubModelBudget(tx,user,replay,{maxCostMicroCny:500000});
 for(const cap of [undefined,400000])await assert.rejects(()=>api.sealHubModelBudget(tx,user,replay,{maxCostMicroCny:cap}),/BUDGET_CONFLICT/);
 await assert.rejects(()=>api.sealHubModelBudget(tx,user,{...job,idempotent:true},{maxCostMicroCny:500000}),/BUDGET_CONFLICT/);
});
test('unbudgeted native calls stay unchanged; stale writes and malformed stored budgets fail closed',async()=>{
 assert(api.readHubModelBudget);assert.equal(api.readHubModelBudget({kbIds:[]}),undefined);
 for(const value of [null,{}, {schema:'other',maxCostMicroCny:500000},{schema:'hub-model-budget.v1',maxCostMicroCny:500001},{schema:'hub-model-budget.v1',maxCostMicroCny:1,extra:true}])assert.throws(()=>api.readHubModelBudget({hubModelBudget:value}));
 let writes=0;await api.sealHubModelBudget({knowledgeChatJob:{updateMany:async()=>{writes++;return{count:0};}}},{tenantId:'t',accountId:'a'},{id:'j',tenantId:'t',accountId:'a',sessionId:'s',idempotent:false,payload:{}},{});assert.equal(writes,0);
 await assert.rejects(()=>api.sealHubModelBudget({knowledgeChatJob:{updateMany:async()=>({count:0})}},{tenantId:'t',accountId:'a'},{id:'j',tenantId:'t',accountId:'a',sessionId:'s',idempotent:false,payload:{}},{maxCostMicroCny:500000}),/BUDGET_CONFLICT/);
});
test('an existing durable Provider start prevents a second dispatch after a reclaim',async()=>{
 assert(api.assertHubDispatchUnused);const turn={user:{tenantId:'t',accountId:'a'},jobId:'j'};let where;
 await api.assertHubDispatchUnused({auditLog:{findFirst:async a=>{where=a.where;return null;}}},turn);assert.equal(where.meta.equals,'j');assert.equal(where.tenantId,'t');assert.equal(where.accountId,'a');
 await assert.rejects(()=>api.assertHubDispatchUnused({auditLog:{findFirst:async()=>({id:'prior'})}},turn),/ALREADY_DISPATCHED/);
});

test('freshly rechecked Dec16 price admits only its bounded window',()=>{
 const p=api.hubModelInputProof(messages,model,500000,new Date('2026-12-16T14:57:33Z'));assert.equal(p.pricePolicy,'deepseek-v4-pro-cny-20261216');assert.equal(p.priceValidUntil,'2026-12-16T17:00:00.000Z');assert.throws(()=>api.hubModelInputProof(messages,model,500000,new Date('2026-12-16T17:00:00.001Z')),/PRICE_EXPIRED/);
});
