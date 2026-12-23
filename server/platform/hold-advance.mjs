// Administrative compensation is a pair of native quota entries. It never
// changes the reservation, provider accounting or daily policy. The caller owns
// the authenticated tenant transaction and must roll back any thrown error.
import {randomUUID} from 'node:crypto';
import {readAccountPolicy} from '../billing/account-quota.mjs';
import {inspectHubUsage} from '../billing/service.mjs';
import {ledger} from './ledger.mjs';
import {operatorIdFor} from './operator.mjs';
import {locks} from './resolution-guards.mjs';
import {badRequest,conflict,digest,exact,fail,forbidden,notFound,validId,validKey} from './policy.mjs';

const ADVANCED='hub.token.hold_advanced';
const RECOVERED='hub.token.hold_recovered';
const DEFERRED='hub.token.hold_recovery_pending';
const pendingMessage='原单已处理，当前可安全回收的额度不足，临时补足待收回。';
const required=ok=>{if(!ok)conflict();};
const entryKey=(action,id,account)=>'hold-'+action+':'+id+':'+(account?'account':'tenant');

async function history(tx,tenantId,id){
 const events=await tx.auditLog.findMany({where:{tenantId,target:id,action:{in:[ADVANCED,RECOVERED,DEFERRED]}},
  select:{id:true,action:true,accountId:true,meta:true},take:4});
 const get=kind=>events.find(e=>e.action===kind);
 const original=get(ADVANCED),recovered=get(RECOVERED),deferred=get(DEFERRED);
 if(!events.length)return null;
 required(original&&new Set(events.map(e=>e.action)).size===events.length);
 const {amount,accountLimited}=original.meta;
 required(/^[1-9][0-9]*$/.test(amount)&&typeof accountLimited==='boolean');
 return {original,recovered,deferred,amount,accountLimited};
}

export async function holdAdvanceState(tx,tenantId,id){
 const h=await history(tx,tenantId,id);
 if(!h)return null;
 return {status:h.recovered?'recovered':h.deferred?'recovery_pending':'advanced',
  amount:h.amount,accountLimited:h.accountLimited};
}

async function immutableSource(ctx){
 const {tx,tenantId,id}=ctx;
 const row=await tx.tokenQuotaReservation.findFirst({where:{tenantId,id}});
 if(!row)notFound();
 required(row.usedMock===false&&row.reservedTokens>0n);
 return row;
}

async function authorize(ctx,confirm){
 const {tx,tenantId,id,actorId,operatorId,excludeAccountIds,permissions,body}=ctx;
 if(!validId(tenantId)||!validId(id))badRequest();
 if(typeof actorId!=='string'||!actorId.trim()||!validId(operatorId)||
    !Array.isArray(permissions)||!['read','adjust','resolve'].every(p=>permissions.includes(p))||
    !Array.isArray(excludeAccountIds)||!excludeAccountIds.includes(operatorId)||
    (operatorId.startsWith('rh-platop-')&&operatorId!==operatorIdFor(tenantId,actorId)))forbidden();
 exact(body,confirm?['action','reason','key','fingerprint']:['action','reason']);
 if(!['advance','recover'].includes(body.action)||typeof body.reason!=='string'||!body.reason.trim()||
    body.reason.length>160||/[\x00-\x1f\x7f]/.test(body.reason)||
    (confirm&&(!validKey(body.key)||typeof body.fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(body.fingerprint))))badRequest();
 if(confirm){
  try{await locks(tx,tenantId,id);}
  catch(e){if(e.operationCode==='RECORD_NOT_FOUND')notFound();throw e;}
 }
 const operator=await tx.account.findFirst({where:{tenantId,id:operatorId,status:'active',role:'platform_admin',
  isTenantAdmin:false,tenant:{status:'active',slug:{not:'platform'}}},select:{id:true}});
 if(!operator)forbidden();
 const row=await immutableSource(ctx);
 if(excludeAccountIds.includes(row.accountId))forbidden();
 return row;
}

// Verify both original entry scopes, source binding and the actual native
// resolution; a caller-supplied "settled" flag is never sufficient.
async function verifyRecovery(ctx,row,h,automatic){
 const {tenantId,tx,id,operatorId}=ctx;
 const {accountLimited,amount,original}=h;
 const m=original.meta;
 required(!h.recovered&&amount===String(row.reservedTokens)&&m.reservationId===id&&
  m.affectedAccountId===row.accountId&&m.sourceHash===sourceHash(row)&&row.settledAt&&
  ((row.status==='released'&&row.actualTokens===0n&&row.reconciliationUsageRecordId===null)||
   (row.status==='settled'&&row.actualTokens!==null&&row.actualTokens>=0n&&row.reconciliationUsageRecordId)));
 const entries=await tx.tokenQuotaGrant.findMany({where:{tenantId,
  idempotencyKey:{in:[entryKey('advance',id,false),entryKey('advance',id,true)]}}});
 const matches=(entryId,accountId)=>entries.some(e=>e.id===entryId&&e.accountId===accountId&&
  e.createdBy===original.accountId&&e.deltaTokens===row.reservedTokens&&e.scopeKey===(accountId??'*')&&
  e.idempotencyKey===entryKey('advance',id,!!accountId));
 required(entries.length===(accountLimited?2:1)&&matches(m.tenantEntryId,null)&&
  (accountLimited?matches(m.accountEntryId,row.accountId):m.accountEntryId===null));
 const resolution=await tx.auditLog.findMany({where:{tenantId,target:id,
  action:{in:row.status==='released'?['token_quota_reconciliation_released']:
   ['hub.token.reconciled','token_quota_reconciliation_settled']}},take:2});
 const a=resolution[0];
 required(resolution.length===1&&(!automatic||a.accountId===operatorId)&&
  a.meta?.affectedAccountId===row.accountId&&String(a.meta?.actualTokens)===String(row.actualTokens));
 if(row.status==='settled'){
  required((a.meta.usageRecordId??a.meta.result?.usageRecordId)===row.reconciliationUsageRecordId);
  const usage=await tx.usageRecord.findFirst({where:{tenantId,accountId:row.accountId,
   id:row.reconciliationUsageRecordId,usedMock:false},select:{totalTokens:true}});
  required(usage&&BigInt(usage.totalTokens)===row.actualTokens);
 }
}

function sourceHash(row){
 return digest([row.tenantId,row.id,row.accountId,row.requestKey,row.createdAt,String(row.reservedTokens)]);
}

async function accounts(tx,tenantId,accountId){
 const policy=await readAccountPolicy(tx,tenantId,accountId);
 const [snapshot]=await tx.$queryRaw`
  SELECT coalesce((SELECT sum("deltaTokens") FROM public.token_quota_grant
           WHERE "tenantId"=${tenantId} AND "accountId"=${accountId}),0)::bigint AS assigned,
         coalesce((SELECT sum("totalTokens") FROM public.usage_record WHERE
           "tenantId"=${tenantId} AND "accountId"=${accountId} AND NOT "usedMock"),0)::bigint AS used,
         coalesce((SELECT sum("reservedTokens") FROM public.token_quota_reservation WHERE
           "tenantId"=${tenantId} AND "accountId"=${accountId} AND (status='reconciliation_required'
           OR (status='active' AND "expiresAt">statement_timestamp()))),0)::bigint AS held`;
 return {...snapshot,...policy};
}

async function plan(ctx,row,{automatic=false,historyRow}={}){
 const {tx,tenantId,id,operatorId,actorId,excludeAccountIds,body}=ctx;
 const {action,reason}=body;
 const h=historyRow??await history(tx,tenantId,id);
 let ownerStatus;
 const advance=action==='advance';
 if(advance){
  required(!h&&row.status==='reconciliation_required'&&row.actualTokens===null&&
   !row.settledAt&&!row.reconciliationUsageRecordId&&row.reservedTokens<=1000000000n);
  const owner=await tx.account.findFirst({where:{tenantId,id:row.accountId},select:{status:true}});
  ownerStatus=owner?.status;
  required(ownerStatus==='active');
  if(row.requestKey.startsWith('chat:')){
   const check=await inspectHubUsage(tx,{tenantId},id,{withName:false});
   required(!check.live&&!check.canSettle);
  }
 }else{
  required(h);
  await verifyRecovery(ctx,row,h,automatic);
 }
 const total=await ledger(tx,tenantId);
 const account=await accounts(tx,tenantId,row.accountId);
 const accountLimited=advance?account.explicit_total||account.assigned>0n:h.accountLimited;
 const n=row.reservedTokens,accountDebit=accountLimited?n:0n;
 const valid=!total.invalid&&account.assigned>=0n&&account.used>=0n&&account.held>=0n;
 if(advance)required(valid);
 // A paired recovery removes precisely the same protected, unspent amount from
 // the account. An inherited account must not spend any other account's cover.
 const safe=valid&&total.allocated-n>=total.assigned-accountDebit&&
  total.allocated-n>=total.used+total.active+total.pending+total.protected-accountDebit&&
  (!accountLimited||(account.assigned-n>=account.used+account.held&&
   (account.assigned>n||account.explicit_total)));
 const before=String(total.allocated),after=String(total.allocated+(advance?n:-n)),amount=String(n);
 const fingerprint=digest(['hold-advance.v1',actorId,operatorId,excludeAccountIds,action,reason.trim(),
  sourceHash(row),row.status,row.settledAt,row.reconciliationUsageRecordId,h?.original.id,
  ownerStatus,accountLimited,before,after,account.version,String(account.assigned),String(account.daily_limit)]);
 return {id,amount,before,after,accountLimited,fingerprint,safe,
  message:advance?'已按原单临时补足额度，原预留保留待核实。':'已收回原单临时补足额度。'};
}

function available(p,action){
 const {safe,...result}=p;
 if(action==='recover'&&!safe)fail(422,'PLATFORM_ADVANCE_LIMIT','当前可安全收回的额度不足，请核对账号与租户可用额度。');
 return result;
}

async function post(ctx,row,preview){
 const {tx,tenantId,id,actorId,operatorId,body:{action,reason,key}}=ctx;
 const deltaTokens=action==='advance'?row.reservedTokens:-row.reservedTokens;
 const entry=accountId=>tx.tokenQuotaGrant.create({data:{
  tenantId,accountId,scopeKey:accountId??'*',createdBy:operatorId,deltaTokens,
  idempotencyKey:entryKey(action,id,!!accountId),reason:reason.trim()
 }});
 let tenantEntry=action==='advance'?await entry(null):null;
 let accountEntryId=null;
 if(preview.accountLimited){
  accountEntryId=(await entry(row.accountId)).id;
  // Invalidate open G02 previews. Leave both existing daily and total flags alone.
  await tx.$executeRaw`INSERT INTO public.rh_account_token_policy (tenant_id,account_id)
   VALUES (${tenantId},${row.accountId}) ON CONFLICT (tenant_id,account_id)
   DO UPDATE SET version=rh_account_token_policy.version+1`;
 }
 if(action==='recover')tenantEntry=await entry(null);
 const response={...preview,key,status:'completed'};
 await tx.auditLog.create({data:{tenantId,accountId:operatorId,target:id,
  action:action==='advance'?ADVANCED:RECOVERED,meta:{
   ...response,actorId,reservationId:id,affectedAccountId:row.accountId,
   sourceHash:sourceHash(row),reason:reason.trim(),tenantEntryId:tenantEntry.id,accountEntryId
  }}});
 return response;
}

export async function previewHoldAdvance(ctx){
 const row=await authorize(ctx,false);
 return available(await plan(ctx,row),ctx.body.action);
}

export async function applyHoldAdvance(ctx){
 const row=await authorize(ctx,true);
 const {tx,tenantId,id,actorId,operatorId,body}=ctx;
 const prior=await tx.auditLog.findFirst({where:{tenantId,action:{in:[ADVANCED,RECOVERED]},
  meta:{path:['key'],equals:body.key}}});
 if(prior){
  const m=prior.meta;
  required(prior.target===id&&prior.accountId===operatorId&&m.actorId===actorId&&
   prior.action===(body.action==='advance'?ADVANCED:RECOVERED)&&m.sourceHash===sourceHash(row)&&
   m.reason===body.reason.trim()&&m.fingerprint===body.fingerprint);
  const {amount,before,after,accountLimited,fingerprint,message,status,key}=m;
  return {id,amount,before,after,accountLimited,fingerprint,message,status,key};
 }
 const preview=available(await plan(ctx,row),body.action);
 required(preview.fingerprint===body.fingerprint);
 return post(ctx,row,preview);
}

// Internal post-resolution hook only. The encompassing resolution transaction
// owns the original authorization, quota locks and audit, checked again below.
// Neither settlement nor release should fail for insufficient recoverable quota.
export async function recoverAfterResolution({tx,tenantId,id,operatorId}){
 const h=await history(tx,tenantId,id);
 if(!h||h.recovered)return null;
 const ctx={tx,tenantId,id,operatorId,actorId:'system:hold-recovery',
  body:{action:'recover',key:randomUUID(),reason:'原单核销后收回对应临时补足额度'}};
 const row=await immutableSource(ctx);
 const p=await plan(ctx,row,{automatic:true,historyRow:h});
 const {amount,accountLimited}=p;
 if(!p.safe){
  if(!h.deferred)await tx.auditLog.create({data:{
   tenantId,accountId:operatorId,action:DEFERRED,target:id,meta:{
    reservationId:id,affectedAccountId:row.accountId,actorId:ctx.actorId,
    amount,accountLimited,reason:pendingMessage,advanceId:h.original.id
   }
  }});
  return {status:'recovery_pending',amount,accountLimited,message:pendingMessage};
 }
 const result=await post(ctx,row,available(p,'recover'));
 return {status:'recovered',amount,accountLimited,message:result.message};
}
