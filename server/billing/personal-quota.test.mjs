import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHubBilling} from './service.mjs';
import {installAccountQuota} from './account-quota.mjs';
import {createHubBillingClient} from '../../src/hub-billing-session.js';
import {personalQuota,quotaWarning} from '../../src/personal-token-quota.js';

const user={accountId:'member',tenantId:'tenant',authVersion:7};
const base={...user,effectiveRemainingTokens:'7000',reservedTokens:'2000',dailyLimitTokens:'12000',dailyRemainingTokens:'7000'};
function setup(limit,available=9000n){
 const tx={$executeRaw:async()=>{},account:{findFirst:async({where})=>where.id===user.accountId&&where.tenantId===user.tenantId&&where.authVersion===user.authVersion&&where.status==='active'?{id:user.accountId,role:'researcher'}:null},
  $queryRaw:async()=>[{daily_limit:limit,explicit_total:true,version:9}],
  usageRecord:{aggregate:async({where})=>{
   assert.equal(where.accountId,user.accountId);assert.equal(where.tenantId,user.tenantId);assert.equal(where.usedMock,false);
   return {_sum:{totalTokens:3000}};
  }}};
 const native=installAccountQuota({quotaSnapshotFrom:async(db,tenantId,id)=>{
  assert.equal(db,tx);assert.equal(id,user.accountId);assert.equal(tenantId,user.tenantId);
  return {tenantAllocated:987654n,effectiveRemaining:available,accountAllocated:50000n,accountReserved:2000n};
 }});
 return createHubBilling({scope:{allowedTenantIds:[user.tenantId]},transaction:f=>f(tx),billing:{accountQuotaSnapshot:native.quotaSnapshotFrom,myTokenQuota:()=>({legacy:true})}});
}
test('ordinary actor sees only net personal allowance, including daily usage and open holds once',async()=>{
 const service=setup(12000n);
 assert.deepEqual(await service.me(user,{view:'personal'}),base);
 assert.deepEqual(await service.me(user),{legacy:true});
 assert.equal((await setup(12000n,41n).me(user,{view:'personal'})).effectiveRemainingTokens,'41');
 assert.equal((await setup(0n).me(user,{view:'personal'})).dailyLimitTokens,'0');
 assert.deepEqual(await setup(null).me(user,{view:'personal'}),{...base,effectiveRemainingTokens:'9000',dailyLimitTokens:null,dailyRemainingTokens:null});
});
test('personal reads cannot target another identity, tenant or stale session',async()=>{
 const service=setup(1000n);
 for(const data of [{accountId:'other'},{authVersion:1},{tenantId:'other'}])await assert.rejects(service.me({...user,...data},{view:'personal'}),{status:401});
 for(const data of [{tenantId:'other'},{accountId:'other'},{view:['personal','personal']},{view:'admin'}])await assert.rejects(service.me(user,{view:'personal',...data}),{status:400});
});
test('UI rejects mismatched identity, incomplete and inconsistent allowance, keeps large decimal values precise',()=>{
 for(const data of [{accountId:'other'},{authVersion:1},{tenantId:'other'},{dailyLimitTokens:null},{dailyRemainingTokens:'6999'},{dailyRemainingTokens:'12001'},{reservedTokens:undefined},{effectiveRemainingTokens:-1}])assert.equal(personalQuota({...base,...data},user),null);
 const key='9007199254740993';
 assert.equal(personalQuota({...base,dailyLimitTokens:null,dailyRemainingTokens:null,effectiveRemainingTokens:key},user).available,key);
});
test('UI differentiates minimum reserve, daily reset, zero cap and absent daily policy',()=>{
 const data=personalQuota(base,user);
 assert.equal(quotaWarning(data,'7000'),'');
 assert.match(quotaWarning(data,'8000'),/8,000.+北京时间/);
 assert.match(quotaWarning(data,'12288'),/12,288.+调整日限/);
 assert.match(quotaWarning({...data,limit:'0',available:'0',today:'0',reserved:'0'},null),/管理员/);
 assert.match(quotaWarning({...data,limit:null,today:null},'8000'),/预留结算/);
});
test('client uses only the personal no-store route and drops late responses on logout',async()=>{
 let send;
 const client=createHubBillingClient({fetchImpl:async(path,config)=>{
  assert.equal(path,'/api/hub-billing/me?view=personal');assert.equal(config.cache,'no-store');assert.equal(config.credentials,'same-origin');
  return {ok:true,json:()=>new Promise(resolve=>send=resolve)};
 }});
 const read=client.personal();await Promise.resolve();client.invalidate();send(base);
 await assert.rejects(read,{name:'AbortError'});
});
