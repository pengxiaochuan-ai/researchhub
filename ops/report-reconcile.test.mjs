import test from 'node:test';
import assert from 'node:assert/strict';
import {assess,checkAdmin,resolveOne} from './report-reconcile.mjs';
const time='2026-12-22T15:35:59.030Z';
function fixture(){
 const link={tenantId:'t',accountId:'u',studyGroupId:'g',researchProjectId:'p',target:'a'};
 const row={id:'r',tenantId:'t',accountId:'u',createdAt:new Date(time),reservedTokens:8480n,actualTokens:null,usedMock:false,
  status:'reconciliation_required',requestKey:'report-qa:'+'a'.repeat(64),reconciliationUsageRecordId:null,settledAt:null};
 const meta={model:'deepseek-v4-pro',reservationId:'r'};
 const started={...link,id:'s',action:'hub.report.interpretation.started',createdAt:new Date(Date.parse(time)+10973),
  meta:{...meta,version:1,requestProof:'1'.repeat(64),bindingHash:'2'.repeat(64),inputHash:'3'.repeat(64)}};
 const hold={...link,id:'h',action:'token_quota_reconciliation_required',createdAt:new Date(Date.parse(time)+96793),
  meta:{...meta,requestKey:row.requestKey,source:'report-qa',reservedAmountRetained:true,partialUsage:[],
   reason:'报告解读用量待核对 '+JSON.stringify({stage:'headers',httpStatus:402,firstResponseMs:483,providerMs:85815,preflightMs:10972})}};
 return {row,events:[started,hold],usage:[],duplicates:1};
}
test('one matching start and rejection offers preview, never a write',()=>{
 const a=assess(fixture());assert.equal(a.amount,'8480');assert.match(a.fingerprint,/^[a-f0-9]{64}$/);
 assert.doesNotMatch(JSON.stringify(a),/requestKey|requestProof|report-qa:|accountId/);
});
for(const [name,change] of Object.entries({
 'pending without proof':b=>b.events.pop(), 'extra call':b=>b.events.push(b.events[0]),
 'cross actor':b=>b.events[1].accountId='v', 'cross tenant':b=>b.events[0].tenantId='other',
 'another study':b=>b.events[0].researchProjectId='z','another asset':b=>b.events[1].target='z',
 'replaced model':b=>b.events[1].meta.model='other','different request':b=>b.events[1].meta.requestKey='other',
 'different reservation':b=>b.events[0].meta.reservationId='other',
 'partial usage':b=>b.events[1].meta.partialUsage.push({totalTokens:1}),
 'ambiguous usage':b=>delete b.events[1].meta.partialUsage,
 'missing headers':b=>b.events[1].meta.reason='HTTP 402',
 '503':b=>b.events[1].meta.reason=b.events[1].meta.reason.replace('402','503'),
 'successful body':b=>b.events[1].meta.reason=b.events[1].meta.reason.replace('headers','body'),
 'duplicate proof':b=>b.duplicates=2, 'usage':b=>b.usage.push({}), 'settled':b=>b.row.status='settled',
 'existing quantity':b=>b.row.actualTokens=0n,'mock':b=>b.row.usedMock=true,
 'charge id':b=>b.row.reconciliationUsageRecordId='u','negative':b=>b.row.reservedTokens=-1n,
 'not report':b=>b.row.requestKey='chat:foo', 'settled audit':b=>b.events.push({action:'token_quota_reconciliation_settled'})
}))test('refuses '+name,()=>{const b=fixture();change(b);assert.throws(()=>assess(b))});
test('no tenant or researcher substitutes for the platform identity',()=>{
 for(const role of ['tenant_admin','researcher',undefined])assert.throws(()=>checkAdmin({role,tenantId:'t',accountId:'admin'},'t'));
 const a={tenantId:'t',accountId:'admin',role:'platform_admin',isTenantAdmin:false};
 assert.throws(()=>checkAdmin(a,'other'));assert.doesNotThrow(()=>checkAdmin(a,'t'));
});
test('missing decision / stale receipt / self release never calls original service',async()=>{
 const b=fixture(),a=assess(b),user={tenantId:'t',accountId:'admin',role:'platform_admin',isTenantAdmin:false};
 let n=0;const submit=async()=>{n++};
 for(const input of [{},{fingerprint:a.fingerprint},{fingerprint:'0'.repeat(64),evidence:'x'.repeat(20)}]){
  await assert.rejects(resolveOne(b,user,input,submit))
 }
 await assert.rejects(resolveOne(b,{...user,accountId:'u'},{fingerprint:a.fingerprint,evidence:'x'.repeat(30)},submit));
 assert.equal(n,0);
});
test('one authorized release with a matching receipt and external evidence',async()=>{
 const b=fixture(),u={tenantId:'t',accountId:'admin',role:'platform_admin',isTenantAdmin:false},before=assess(b);
 const calls=[];
 await resolveOne(b,u,{fingerprint:before.fingerprint,evidence:'supplier-billing-verified-2026-12-22',confirm:'NO_CHARGE'},async(...args)=>{calls.push(args)});
 assert.equal(calls.length,1);assert.equal(calls[0][0],u);assert.equal(calls[0][1],b.row.id);assert.equal(calls[0][2].action,'release');
});
