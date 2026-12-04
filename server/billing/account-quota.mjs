export const TOKEN_INSUFFICIENT = '当前账户 Token 不足，请联系管理员增加额度。';

export function shanghaiDay(now) {
 const offset = 8 * 60 * 60 * 1000;
 const local = new Date(now.getTime() + offset);
 const start = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - offset;
 return {gte:new Date(start),lt:new Date(start+86400000)};
}

export async function readAccountPolicy(tx, tenantId, accountId) {
 const [policy] = await tx.$queryRaw`
  SELECT daily_limit, explicit_total, version FROM public.rh_account_token_policy
  WHERE tenant_id=${tenantId} AND account_id=${accountId}`;
 return policy ?? {daily_limit:null,explicit_total:false,version:0};
}

export function applyAccountLimits(snapshot, policy, dailyUsed = 0n) {
 const left = policy.daily_limit === null ? null : policy.daily_limit - dailyUsed - (snapshot.accountReserved ?? 0n);
 const dailyRemaining = left === null || left >= 0n ? left : 0n;
 let effectiveRemaining = policy.explicit_total && snapshot.accountAllocated === 0n ? 0n : snapshot.effectiveRemaining;
 if(dailyRemaining !== null && dailyRemaining < effectiveRemaining) effectiveRemaining = dailyRemaining;
 return {...snapshot,effectiveRemaining,dailyRemaining,dailyUsed};
}

export function installAccountQuota(native, {clock=()=>new Date()}={}) {
 if(typeof native.quotaSnapshotFrom!=='function')throw Error('HUB_NATIVE_QUOTA_ADAPTER_REQUIRED');
 const original=native.quotaSnapshotFrom.bind(native);
 native.quotaSnapshotFrom=async(tx,tenantId,accountId)=>{
  const snapshot=await original(tx,tenantId,accountId);
  if(!accountId)return snapshot;
  const policy=await readAccountPolicy(tx,tenantId,accountId);
  const daily=policy.daily_limit===null?null:await tx.usageRecord.aggregate({
   where:{tenantId,accountId,usedMock:false,createdAt:shanghaiDay(clock())},_sum:{totalTokens:true},
  });
  return {...applyAccountLimits(snapshot,policy,BigInt(daily?._sum.totalTokens??0)),policy};
 };
 if(typeof native.serializeQuota==='function'){
  const serialize=native.serializeQuota.bind(native);
  native.serializeQuota=snapshot=>{
   const quota=serialize(snapshot);
   if(quota.account&&snapshot.policy?.explicit_total)quota.account.inheritsTenant=false;
   return quota;
  };
 }
 return native;
}
