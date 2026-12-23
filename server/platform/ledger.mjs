import {badRequest, digest, fail, exact} from './policy.mjs';
import {PROTECTED_EXPIRY} from '../billing/attempt-protection.mjs';

const floor = n => n < 0n ? 0n : n;
export function balances(row, delta=0n) {
  const allocated = BigInt(row.allocated)+delta;
  const remaining = floor(allocated-row.used-row.active-row.pending);
  const distributable = floor(allocated-row.assigned);
  const free = floor(remaining-row.protected);
  const reclaimable = row.invalid ? 0n : free < distributable ? free : distributable;
  return {
    allocated:String(allocated), assigned:String(row.assigned), used:String(row.used),
    active:String(row.active), pending:String(row.pending), pendingCount:Number(row.count),
    reserved:String(row.active+row.pending), remaining:String(remaining),
    distributable:String(distributable), reclaimable:String(reclaimable),
    overused:String(floor(row.used+row.active+row.pending-allocated))
  };
}

// One statement for all amounts. Deduct inherited-account usage from free funds
// while protecting the unspent portion of every individually allocated quota.
export async function ledger(tx,tenantId) {
  const [row] = await tx.$queryRaw`
    WITH grants AS (
      SELECT "accountId", sum("deltaTokens")::bigint AS assigned
      FROM public.token_quota_grant WHERE "tenantId"=${tenantId} GROUP BY "accountId"
    ), usages AS (
      SELECT "accountId", sum("totalTokens")::bigint AS used
      FROM public.usage_record WHERE "tenantId"=${tenantId} AND NOT "usedMock" GROUP BY "accountId"
    ), holds AS (
      SELECT "accountId","reservedTokens" AS qty,
        (status='reconciliation_required' OR "expiresAt"=${PROTECTED_EXPIRY}) AS review
      FROM public.token_quota_reservation
      WHERE "tenantId"=${tenantId} AND
        (status='reconciliation_required' OR (status='active' AND "expiresAt">statement_timestamp()))
    ), occupied AS (
      SELECT "accountId", sum(qty)::bigint AS held FROM holds GROUP BY "accountId"
    )
    SELECT
      coalesce((SELECT assigned FROM grants WHERE "accountId" IS NULL),0)::bigint AS allocated,
      coalesce(sum(g.assigned),0)::bigint AS assigned,
      coalesce((SELECT sum(used) FROM usages),0)::bigint AS used,
      coalesce((SELECT sum(qty) FROM holds WHERE NOT review),0)::bigint AS active,
      coalesce((SELECT sum(qty) FROM holds WHERE review),0)::bigint AS pending,
      (SELECT count(*) FROM holds WHERE review) AS count,
      coalesce(sum(greatest(g.assigned-coalesce(u.used,0)-coalesce(h.held,0),0)),0)::bigint AS protected,
      (EXISTS (SELECT 1 FROM grants WHERE assigned<0) OR EXISTS (SELECT 1 FROM usages WHERE used<0)
        OR EXISTS (SELECT 1 FROM holds WHERE qty<0)) AS invalid
    FROM grants g LEFT JOIN usages u USING ("accountId") LEFT JOIN occupied h USING ("accountId")
    WHERE g."accountId" IS NOT NULL`;
  return row;
}

export async function adjustment(ctx, confirm=false) {
  const {tx,tenantId,operatorId,actorId,tenant,body} = ctx;
  exact(body,confirm ? ['action','amount','reason','fingerprint','key'] : ['action','amount','reason']);
  if(!['grant','reclaim'].includes(body.action) || typeof body.amount!=='string' ||
    !/^[1-9][0-9]{0,9}$/.test(body.amount) || BigInt(body.amount)>1000000000n ||
    typeof body.reason!=='string' || !body.reason.trim() || body.reason.length>200 ||
    /[\u0000-\u001f]/.test(body.reason)) badRequest();
  const row = await ledger(tx,tenantId);
  const before = {...tenant,...balances(row)};
  const delta = BigInt(body.amount)*(body.action==='grant'?1n:-1n);
  if(row.invalid) fail(409,'PLATFORM_ABNORMAL','额度记录存在异常，请核对记录后再调整。');
  const fingerprint = digest([actorId,operatorId,tenantId,body.action,body.amount,body.reason.trim(),before]);
  if(confirm && fingerprint!==body.fingerprint) fail(409,'PLATFORM_CHANGED','额度已变化，请刷新后重新预览。');
  if(-delta>BigInt(before.reclaimable)) fail(422,'PLATFORM_LIMIT',
    '最多可回收 '+before.reclaimable+' Token。'+(before.reclaimable===before.distributable?
      '其余额度已分给账号。':'其余额度需保留给账号、已用量或在途预留。'));
  const after={...tenant,...balances(row,delta)};
  if(!confirm) return {before,after,fingerprint};
  const created=await tx.tokenQuotaGrant.create({data:{
    tenantId,accountId:null,scopeKey:'*',deltaTokens:delta,createdBy:operatorId,
    idempotencyKey:'platform:'+body.key,reason:body.reason.trim()
  }});
  return {id:created.id,before:before.allocated,after:after.allocated,
    amount:body.amount,message:delta>0n?'已增加租户额度。':'已回收租户闲置额度。'};
}
