import {badRequest} from './policy.mjs';
import {PROTECTED_EXPIRY} from '../billing/attempt-protection.mjs';

export const receiptAction = 'hub.platform.token.operation';

function date(value, end=false) {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().slice(0,10)!==value) badRequest();
  return new Date(Date.parse(value)+(end?16:-8)*3600000);
}

// Select only the metering fields. Never pass native audit JSON, message text,
// account usernames, request prompts or model receipts through to the browser.
export async function records({tx,tenantId,query}) {
  const {kind='',from,to,status='',actor='',q='',limit,offset}=query;
  if (!['','quota','usage','audit'].includes(kind)) badRequest();
  const start=date(from), end=date(to,true);
  if(start && end && start>=end) badRequest();
  const rows=await tx.$queryRaw`
    WITH chat_links AS (
      SELECT r.id AS reservation, u.id AS usage,
        count(*) OVER (PARTITION BY r.id) AS uses,
        count(*) OVER (PARTITION BY u.id) AS reservations
      FROM public.knowledge_chat_job j
      JOIN public.usage_record u ON u."tenantId"=j."tenantId" AND u."accountId"=j."accountId"
        AND u."sessionId"=j."sessionId" AND u."messageId"=j."assistantMessageId"
      JOIN public.token_quota_reservation r ON r."tenantId"=j."tenantId" AND r."accountId"=j."accountId"
        AND r."requestKey"=('chat:' || j."sessionId" || ':' || j."requestKey")
      WHERE j."tenantId"=${tenantId} AND j.status='completed' AND r.status='settled'
        AND r."reconciliationUsageRecordId" IS NULL AND r."actualTokens"=u."totalTokens"
        AND NOT r."usedMock" AND NOT u."usedMock"
    ), links AS (
      SELECT reservation,usage FROM chat_links WHERE uses=1 AND reservations=1
    ), entries AS (
      SELECT g.id, g."createdAt" AS time, 'quota' AS kind,
        (CASE WHEN g."accountId" IS NULL THEN '租户' ELSE '账号' END) ||
        (CASE WHEN g."idempotencyKey" LIKE 'hold-advance:%' THEN '垫付'
              WHEN g."idempotencyKey" LIKE 'hold-recover:%' THEN '垫付冲回'
              WHEN g."deltaTokens">0 THEN '增额' ELSE '回收' END) AS label,
        g."accountId" AS owner, g."deltaTokens"::text AS amount, '已完成' AS status,
        g."createdBy" AS operator, a.meta->>'actorId' AS person,
        coalesce(a.meta->>'reason','') AS reason, a.meta#>>'{receipt,before}' AS before, a.meta#>>'{receipt,after}' AS after,
        '' AS evidence, CASE WHEN g."idempotencyKey" LIKE 'platform:%' THEN substr(g."idempotencyKey",10) ELSE '' END AS key
      FROM public.token_quota_grant g LEFT JOIN public.audit_log a
        ON a."tenantId"=g."tenantId" AND a.action=${receiptAction}
        AND a.target=substr(g."idempotencyKey",10) AND a.meta->>'objectId'=g.id
      WHERE g."tenantId"=${tenantId}
      UNION ALL
      SELECT u.id,u."createdAt",'usage','实际消费',u."accountId",u."totalTokens"::text,
        '已结算',NULL,'','','','','',coalesce(r.id,l.reservation,'')
      FROM public.usage_record u LEFT JOIN public.token_quota_reservation r
        ON r."tenantId"=u."tenantId" AND r."reconciliationUsageRecordId"=u.id
      LEFT JOIN links l ON l.usage=u.id
      WHERE u."tenantId"=${tenantId} AND NOT u."usedMock"
      UNION ALL
      SELECT r.id,"createdAt",'usage','预留',"accountId","reservedTokens"::text,
        CASE WHEN status='settled' THEN '已结算' WHEN status='released' THEN '已释放'
          WHEN status='reconciliation_required' OR "expiresAt"=${PROTECTED_EXPIRY} THEN '待核实'
          WHEN "expiresAt"<=statement_timestamp() THEN '已过期' ELSE '执行中' END,
        NULL,'','','',coalesce("actualTokens"::text,''),'',coalesce("reconciliationUsageRecordId",l.usage,'')
      FROM public.token_quota_reservation r LEFT JOIN links l ON l.reservation=r.id
      WHERE "tenantId"=${tenantId} AND NOT "usedMock"
      UNION ALL
      SELECT coalesce(a.meta->>'objectId',a.id),a."createdAt",'audit',
        CASE a.meta->>'action' WHEN 'grant' THEN '租户增额' WHEN 'reclaim' THEN '租户回收'
          WHEN 'settle' THEN '按实结算' WHEN 'release' THEN '释放预留' END,
        NULL,a.meta#>>'{receipt,amount}','已完成',a."accountId",a.meta->>'actorId',
        a.meta->>'reason',a.meta#>>'{receipt,before}',a.meta#>>'{receipt,after}',a.meta->>'evidence',a.target
      FROM public.audit_log a WHERE a."tenantId"=${tenantId} AND a.action=${receiptAction}
      UNION ALL
      SELECT a.id,a."createdAt",'audit',
        CASE a.action WHEN 'hub.token.hold_advanced' THEN '原单垫付'
          WHEN 'hub.token.hold_recovered' THEN '垫付冲回' ELSE '垫付待收回' END,
        a.meta->>'affectedAccountId', a.meta->>'amount',
        CASE WHEN a.action='hub.token.hold_recovery_pending' THEN '待收回' ELSE '已完成' END,
        a."accountId",a.meta->>'actorId',a.meta->>'reason',a.meta->>'before',a.meta->>'after','',a.target
      FROM public.audit_log a WHERE a."tenantId"=${tenantId} AND a.action IN
        ('hub.token.hold_advanced','hub.token.hold_recovered','hub.token.hold_recovery_pending')
      UNION ALL
      SELECT a.id,a."createdAt",'audit',
        CASE WHEN a.action='hub.token.reconciled' THEN '用量结算'
          WHEN a.meta#>>'{input,action}'='daily' THEN '账号每日上限' ELSE '账号调额' END,
        CASE WHEN a.action='hub.token.reconciled' THEN a.meta->>'affectedAccountId' ELSE a.target END,
        coalesce(a.meta->>'actualTokens',a.meta#>>'{input,tokens}',a.meta#>>'{input,dailyLimit}'),
        '已完成',a."accountId",'','',
        CASE WHEN a.meta#>>'{input,action}'='daily' THEN a.meta#>>'{before,dailyLimit}' ELSE a.meta#>>'{before,allocated}' END,
        CASE WHEN a.meta#>>'{input,action}'='daily' THEN a.meta#>>'{after,dailyLimit}' ELSE a.meta#>>'{after,allocated}' END,
        '',CASE WHEN a.action='hub.token.reconciled' THEN a.target ELSE '' END
      FROM public.audit_log a WHERE a."tenantId"=${tenantId} AND a.action IN ('hub.token.account_quota_changed','hub.token.reconciled')
        AND coalesce(a.meta->>'requestKey','') NOT LIKE 'platform:%'
    ), shown AS (
      SELECT id,time,kind,label,amount,status,reason,before,after,evidence,key,
        coalesce('账号 · '||left(encode(sha256(convert_to(owner,'UTF8')),'hex'),10),'') AS account,
        coalesce(nullif(person,''),'账号 · '||left(encode(sha256(convert_to(operator,'UTF8')),'hex'),10),'') AS actor
      FROM entries WHERE (${kind}='' OR kind=${kind}) AND (${status}='' OR status=${status})
        AND (${start}::timestamp IS NULL OR time>=${start}::timestamp)
        AND (${end}::timestamp IS NULL OR time<${end}::timestamp)
    ), matched AS (
      SELECT * FROM shown WHERE strpos(lower(actor),lower(${actor}))>0
        AND strpos(lower(concat_ws(' ',id,label,key,account,reason,evidence)),lower(${q}))>0
    )
    SELECT p.*, c.total FROM (SELECT count(*)::int AS total FROM matched) c
    LEFT JOIN LATERAL (SELECT * FROM matched ORDER BY time DESC,id DESC,kind LIMIT ${limit} OFFSET ${offset}) p ON true`;
  return {total:rows[0].total,items:rows.filter(r=>r.id).map(({total,time,...row})=>({...row,time:time.toISOString()}))};
}
