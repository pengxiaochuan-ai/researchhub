import {withoutPlatformOperators} from '../platform/operator-scope.mjs';
import {randomUUID} from 'node:crypto';

const actionName = 'hub.token.account_quota_changed';
const fail = (status, code, message) => { throw Object.assign(Error(message),{status,code}); };

function validate(input) {
 const validInteger = value => typeof value==='string' && /^(0|[1-9][0-9]{0,9})$/.test(value) && BigInt(value)<=1000000000n;
 if(!input || !['grant','reclaim','daily'].includes(input.action) ||
  Object.keys(input).some(key=>!['action','tokens','expectedVersion','requestKey','reason'].includes(key)) ||
  !Number.isSafeInteger(input.expectedVersion) || input.expectedVersion<0 ||
  typeof input.requestKey!=='string' || !/^[A-Za-z0-9_-]{8,100}$/.test(input.requestKey) ||
  typeof input.reason!=='string' || !input.reason.trim() || input.reason.length>160 ||
  !(input.action==='daily' ? input.tokens===null || validInteger(input.tokens) : validInteger(input.tokens) && input.tokens!=='0'))
  fail(400,'HUB_ACCOUNT_QUOTA_INVALID','请核对额度和调整原因。');
 return {action:input.action,tokens:input.tokens,expectedVersion:input.expectedVersion,requestKey:input.requestKey,reason:input.reason.trim()};
}

function present(snapshot, distributable) {
 const {policy}=snapshot;
 const unspent=snapshot.accountAllocated-snapshot.accountUsed-snapshot.accountReserved;
 return {inheritsTenant:snapshot.accountAllocated===0n&&!policy.explicit_total,
  tenantRemaining:snapshot.tenantRemaining.toString(),version:policy.version,dailyLimit:policy.daily_limit?.toString()??null,dailyUsed:snapshot.dailyUsed.toString(),
  dailyRemaining:snapshot.dailyRemaining?.toString()??null,allocated:snapshot.accountAllocated.toString(),
  used:snapshot.accountUsed.toString(),reserved:snapshot.accountReserved.toString(),effective:snapshot.effectiveRemaining.toString(),
  reclaimable:(unspent>0n?unspent:0n).toString(),distributable:distributable.toString()};
}

export function createAccountQuotaAdmin({transaction,actor,billing}) {
 async function target(tx,user,id) {
  await actor(tx,user,true);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'aisci-token-quota:'+user.tenantId},0))`;
  const account=await tx.account.findFirst({where:{tenantId:user.tenantId,id,status:'active',...withoutPlatformOperators},select:{id:true}});
  if(!account)fail(404,'HUB_ACCOUNT_QUOTA_NOT_FOUND','当前账号不存在或不可管理。');
 }

 async function read(tx,user,id) {
  const snapshot=await billing.accountQuotaSnapshot(tx,user.tenantId,id);
  const allocated=await tx.tokenQuotaGrant.aggregate({where:{tenantId:user.tenantId,accountId:{not:null}},_sum:{deltaTokens:true}});
  const remaining=snapshot.tenantAllocated-(allocated._sum.deltaTokens??0n);
  return present(snapshot,remaining>0n?remaining:0n);
 }

 return {
  accountQuota(user,id){return transaction(async tx=>{await target(tx,user,id);return read(tx,user,id);});},
  updateAccountQuota(user,id,input){
   const change=validate(input);
   return transaction(async tx=>{
    await target(tx,user,id);
    const prior=await tx.auditLog.findFirst({where:{tenantId:user.tenantId,action:actionName,meta:{path:['requestKey'],equals:change.requestKey}}});
    if(prior){
     if(prior.accountId!==user.accountId||prior.target!==id||JSON.stringify(change)!==JSON.stringify(validate(prior.meta.input)))
      fail(409,'HUB_ACCOUNT_QUOTA_CONFLICT','该提交标识已用于其他操作。');
     return read(tx,user,id);
    }
    const current=await read(tx,user,id);
    if(change.expectedVersion!==current.version)fail(409,'HUB_ACCOUNT_QUOTA_CONFLICT','额度已变化，请重新读取后再提交。');
    const isDaily=change.action==='daily',tokens=BigInt(change.tokens??0);
    if(change.action==='grant'&&tokens>BigInt(current.distributable))fail(422,'HUB_ACCOUNT_QUOTA_GRANT_LIMIT','超过当前租户的可分配额度。');
    if(change.action==='reclaim'&&tokens>BigInt(current.reclaimable))fail(422,'HUB_ACCOUNT_QUOTA_RECLAIM_LIMIT','超过账号未用且未占用的额度。');
    if(!isDaily)await tx.tokenQuotaGrant.create({data:{id:randomUUID(),tenantId:user.tenantId,accountId:id,scopeKey:id,deltaTokens:change.action==='grant'?tokens:-tokens,
     createdBy:user.accountId,reason:change.reason,idempotencyKey:'hub-account-quota:'+change.requestKey}});
    const daily=isDaily?change.tokens:current.dailyLimit;
    await tx.$executeRaw`INSERT INTO public.rh_account_token_policy (tenant_id,account_id,daily_limit,explicit_total)
      VALUES (${user.tenantId},${id},${daily===null?null:BigInt(daily)},${!isDaily})
      ON CONFLICT (tenant_id,account_id) DO UPDATE SET daily_limit=EXCLUDED.daily_limit,
      explicit_total=rh_account_token_policy.explicit_total OR EXCLUDED.explicit_total, version=rh_account_token_policy.version+1`;
    const result=await read(tx,user,id);
    await tx.auditLog.create({data:{tenantId:user.tenantId,accountId:user.accountId,action:actionName,target:id,
     meta:{requestKey:change.requestKey,input:change,before:current,after:result}}});
    return result;
   });
  },
 };
}
