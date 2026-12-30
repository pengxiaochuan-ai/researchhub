import test from 'node:test';
import assert from 'node:assert/strict';
import {quotaDescription,quotaInputError} from '../src/account-quota-form.js';
const q={allocated:'0',inheritsTenant:true,tenantRemaining:'844049',dailyLimit:null,distributable:'500',reclaimable:'40'};
test('quota copy distinguishes shared pool from zero explicit account and daily cap',()=>{
 assert.match(quotaDescription(q),/未单独分配/);
 assert.match(quotaDescription({...q,inheritsTenant:false}),/不再使用租户共享/);
 assert.match(quotaDescription({...q,inheritsTenant:false,allocated:'300',dailyLimit:'120'}),/每日剩余/);
 assert.doesNotMatch(quotaDescription({...q,inheritsTenant:undefined}),/共享/);
});
test('daily zero and disabled daily are distinct from positive grant and reclaim',()=>{
 for(const v of [null,'0','1000000000'])assert.equal(quotaInputError('daily',v,q),'');
 for(const key of ['grant','reclaim','daily']){
  for(const v of ['-1','',' 1','abc','1.1','1e3','01','1000000001'])assert.ok(quotaInputError(key,v,q));
  if(key!=='daily')assert.ok(quotaInputError(key,'0',q));
 }
 assert.equal(quotaInputError('grant','500',q),'');
 assert.match(quotaInputError('grant','501',q),/500/);
 assert.match(quotaInputError('reclaim','41',q),/40/);
});
