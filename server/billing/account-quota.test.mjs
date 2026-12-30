import assert from 'node:assert/strict';
import test from 'node:test';
import {applyAccountLimits,installAccountQuota,shanghaiDay} from './account-quota.mjs';
import {createAccountQuotaAdmin} from './account-quota-admin.mjs';

test('daily cap is optional, accounts explicitly reduced to zero cannot inherit tenant quota',()=>{
 const baseline={accountAllocated:0n,accountReserved:20n,effectiveRemaining:500n};
 assert.equal(applyAccountLimits(baseline,{daily_limit:null,explicit_total:false}).effectiveRemaining,500n);
 assert.equal(applyAccountLimits(baseline,{daily_limit:null,explicit_total:true}).effectiveRemaining,0n);
 const funded={...baseline,accountAllocated:1000n};
 assert.equal(applyAccountLimits(funded,{daily_limit:100n},35n).effectiveRemaining,45n);
 assert.equal(applyAccountLimits(funded,{daily_limit:0n},0n).effectiveRemaining,0n);
 assert.equal(applyAccountLimits(funded,{daily_limit:1000n},35n).effectiveRemaining,500n);
});

test('native reserve path sees the same effective limit and Beijing day window',async()=>{
 let observed;
 const native={quotaSnapshotFrom:async()=>({accountAllocated:900n,accountReserved:10n,effectiveRemaining:400n}),
  async reserve(){return (await this.quotaSnapshotFrom(tx,'t','a')).effectiveRemaining;}};
 const clock=()=>new Date('2026-12-02T16:00:00Z');
 const tx={$queryRaw:async()=>[{daily_limit:80n,explicit_total:false}],usageRecord:{aggregate:async query=>{observed=query.where;return {_sum:{totalTokens:35}};}}};
 const billing=installAccountQuota(native,{clock});
 assert.equal(await billing.reserve(),35n);
 assert.deepEqual(observed,{tenantId:'t',accountId:'a',usedMock:false,createdAt:{gte:clock(),lt:new Date('2026-12-03T16:00:00Z')}});
 assert.equal(shanghaiDay(new Date('2026-12-02T15:59:59Z')).lt.toISOString(),clock().toISOString());
});

test('daily write requires an amount when enabled; explicit null disables it',async()=>{
 const who={accountId:'admin',tenantId:'tenant'};
 const input={action:'daily',tokens:null,expectedVersion:0,requestKey:'request-0001',reason:'关闭限制'};
 let version=0;
 const tx={$executeRaw:async(_sql,...args)=>{if(args.length===4){assert.equal(args[2],null);version++;}},
  account:{findFirst:async()=>({id:'target'})},auditLog:{findFirst:async()=>null,create:async()=>{}},
  tokenQuotaGrant:{aggregate:async()=>({_sum:{deltaTokens:25n}})}};
 const billing={accountQuotaSnapshot:async()=>({tenantAllocated:100n,tenantRemaining:100n,accountAllocated:25n,accountUsed:0n,accountReserved:0n,effectiveRemaining:25n,dailyUsed:0n,dailyRemaining:null,policy:{version,daily_limit:null}})};
 const api=createAccountQuotaAdmin({transaction:fn=>fn(tx),actor:async()=>{},billing});
 assert.throws(()=>api.updateAccountQuota(who,'target',{...input,tokens:''}),{status:400});
 assert.equal((await api.updateAccountQuota(who,'target',input)).dailyLimit,null);
 assert.equal(version,1);
});

test('account summary reports the same source as the native reader, including explicit zero',async()=>{
 const tx={account:{findFirst:async()=>({id:'target'})},$executeRaw:async()=>{},tokenQuotaGrant:{aggregate:async()=>({_sum:{deltaTokens:0n}})}};
 const s={tenantAllocated:900000n,tenantRemaining:844049n,accountAllocated:0n,accountUsed:0n,accountReserved:0n,effectiveRemaining:844049n};
 for(const [allocated,explicit,expected] of [[0n,false,true],[0n,true,false],[500n,false,false]]){
  const policy={daily_limit:100n,explicit_total:explicit,version:1};
  const snapshot={...applyAccountLimits({...s,accountAllocated:allocated},policy,10n),policy};
  const api=createAccountQuotaAdmin({transaction:f=>f(tx),actor:async()=>{},billing:{accountQuotaSnapshot:async()=>snapshot}});
  const value=await api.accountQuota({tenantId:'tenant'},'target');
  assert.equal(value.inheritsTenant,expected);
  assert.equal(value.tenantRemaining,'844049');
  assert.equal(value.effective,explicit?'0':'90');
  assert.equal(value.dailyRemaining,'90');
 }
});
