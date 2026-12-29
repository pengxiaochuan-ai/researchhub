import {PROTECTED_EXPIRY} from './attempt-protection.mjs';

const tokenCount = value => Number.isSafeInteger(value) && value >= 0 && value <= 2147483647;
const identifier = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,159}$/.test(value) &&
  !/^sk[-_]/i.test(value) ? value : null;

// Never copy arbitrary headers, error bodies, choices, tools, or provider metadata.
export function providerReceipt(response, body) {
 const read = header => identifier(response?.headers?.get?.(header));
 const raw = body?.usage;
 const fields = {promptTokens:raw?.prompt_tokens, completionTokens:raw?.completion_tokens, totalTokens:raw?.total_tokens};
 const valid = Object.entries(fields).filter(([,v])=>tokenCount(v));
 const httpStatus = Number.isInteger(response?.status) && response.status >= 100 && response.status <= 599 ? response.status : null;
 const complete = httpStatus===200 && response?.redirected!==true && valid.length===3 &&
   fields.promptTokens + fields.completionTokens === fields.totalTokens && fields.totalTokens>0 &&
   (raw.prompt_cache_hit_tokens===undefined || (tokenCount(raw.prompt_cache_hit_tokens) && raw.prompt_cache_hit_tokens<=fields.promptTokens));
 return {
  provider:'deepseek', httpStatus,
  requestId:read('x-request-id') ?? read('x-ds-request-id') ?? read('request-id'),
  responseId:identifier(body?.id), model:identifier(body?.model),
  usage:complete ? fields : null,
  partialUsage:!complete && valid.length ? Object.fromEntries(valid) : null,
  state:complete?'complete':valid.length?'partial':'unknown',
  redirected:typeof response?.redirected==='boolean'?response.redirected:null
 };
}

// Gate only new calls in this tenant, account and request family. Settled
// calls reset the streak. Old holds still count in quota but not admission.
export async function checkRecentHolds(tx,{tenantId,accountId},requestKey,now=Date.now()) {
 const prefix=['report-qa:','chat:','guide-intent:'].find(p=>requestKey?.startsWith(p));
 if(!prefix)return;
 if(!tenantId||!accountId)throw Error('HUB_TOKEN_CONTEXT_REQUIRED');
 const recent=await tx.tokenQuotaReservation.findMany({
  where:{tenantId,accountId,requestKey:{startsWith:prefix},createdAt:{gt:new Date(now-600000)},usedMock:false,
   OR:[
    {status:{in:['settled','reconciliation_required']}},
    {status:'active',expiresAt:PROTECTED_EXPIRY,createdAt:{lt:new Date(now-180000)}}
   ]},
  select:{status:true,requestKey:true},orderBy:[{createdAt:'desc'},{id:'desc'}],take:2
 });
 if(recent.length===2 && recent.every(r=>r.requestKey!==requestKey && r.status!=='settled')) {
  const message='近期连续两次调用的用量待核实，本次未发起模型请求。请稍后再试或联系管理员。';
  const code='HUB_TOKEN_RECONCILIATION_PENDING';
  throw Object.assign(Error(message),{code,status:429,getStatus:()=>429,getResponse:()=>({code,statusCode:429,message})});
 }
}
