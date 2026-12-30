import assert from 'node:assert/strict';
import test from 'node:test';
import {auditLoginTarget} from '../src/governance-audit-session.js';
import {safeAuthenticatedReturnTo} from '../src/route-context.js';
import {governanceNavTarget,governanceModules} from '../src/governance-overview.js';
import {systemConfigTarget} from '../src/governance-system-session.js';
import {reconciliationFollowUp} from '../server/billing/reconciliation-follow-up.mjs';
import {createHubBilling} from '../server/billing/service.mjs';

test('audit returns only to validated filters, dropping actor-bound cursors',()=>{
 const page='/pages/g04/';
 for(const path of [page,page+'?take=20&skip=0',page+'?cursor=abc.def&skip=40&take=20']){
  assert.equal(safeAuthenticatedReturnTo(path),page);assert.equal(auditLoginTarget(path),page);
 }
 assert.equal(safeAuthenticatedReturnTo(page+'?action=hub.guide.intent.receipt&target=x&take=20&skip=0'),page+'?action=hub.guide.intent.receipt&target=x');
 for(const path of ['https://other.test/pages/g04/','//other.test/pages/g04/',...['?take=1','?skip=2','?skip=0&skip=0','?cursor=bad','?action=a&action=b','?user=x','?target=%2Fx','#sensitive'].map(q=>page+q)]){
  assert.equal(safeAuthenticatedReturnTo(path),'/pages/p01/');
 }
});
test('old billing links and new name both resolve to one governance destination',()=>{
 const target='/pages/g02/?view=token-reconciliation';
 assert.equal(governanceModules.system.name,'AI 用量与对账');
 assert.equal(governanceNavTarget('AI 用量与对账'),target);
 assert.equal(governanceNavTarget('系统配置'),target);
 assert.equal(systemConfigTarget('g05','?record=x',{configured:true}),target+'&record=x');
});
test('overdue means strictly beyond seven days, no changing deadline, no ended or executing reminders',()=>{
 const start=Date.UTC(2026,0,1),day=86400000;
 const info={row:{status:'reconciliation_required',createdAt:new Date(start),accountId:'a'}};
 const due=reconciliationFollowUp(info,'a',start+7*day);
 assert.equal(due.overdue,false);assert.equal(due.own,true);
 const late=reconciliationFollowUp(info,'b',start+7*day+1);
 assert.equal(late.overdue,true);assert.equal(late.owner,'platform_admin');assert.equal(Date.parse(late.nextCheckAt),start+8*day);
 assert.equal(reconciliationFollowUp({...info,canSettle:true},'b',start+10*day).owner,'independent_admin');
 assert.equal(reconciliationFollowUp({...info,live:true},'b',start+10*day),null);
 for(const status of ['settled','released'])assert.equal(reconciliationFollowUp({row:{...info.row,status}},'b',start+10*day),null);
});
test('tenant detail exposes evidence counts and advance, never platform identifiers, and denies self resolution',async()=>{
 const actor={accountId:'me',tenantId:'t',authVersion:1};
 const row={id:'held',...actor,account:{displayName:'合成用户'},createdAt:new Date(0),reservedTokens:23n,status:'reconciliation_required',requestKey:'chat:secret'};
 const db={$executeRaw:async()=>{},$queryRaw:async()=>[{now:new Date()}],account:{findFirst:async()=>({...actor,id:'me',isTenantAdmin:true,role:'tenant_admin'})},
  tokenQuotaReservation:{findFirst:async()=>row,findMany:async()=>[row],count:async()=>1},
  auditLog:{findFirst:async()=>null,findMany:async({where})=>where.OR?[{action:'hub.token.hold_advanced',meta:{amount:'23'}}]:[]},
  knowledgeChatJob:{findFirst:async()=>null}};
 const api=createHubBilling({billing:{},scope:{allowedTenantIds:['t']},transaction:f=>f(db)});
 const detail=await api.detail(actor,'held');
 assert.equal(detail.canSettle,false);assert.equal(detail.followUp.overdue,true);
 assert.equal(detail.evidence.advance,'23');assert(!JSON.stringify(detail).includes('secret'));
 assert.equal((await api.list(actor)).items[0].followUp.overdue,true);
 await assert.rejects(api.resolve(actor,'held',{requestKey:'rk-12345678',fingerprint:detail.fingerprint,action:'settle'}),{code:'HUB_TOKEN_INDEPENDENT_REQUIRED'});
});
