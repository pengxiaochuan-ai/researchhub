import {installAccountQuota} from '../billing/account-quota.mjs';
// Invoke the pinned native quota reader on the already authorized transaction.
// No pool re-entry, provider, quota policy copy, or accounting write is allowed here.
export function createRuntimeQuotaReader({load, accountPolicy=false}){
 const NativeBilling=load('billing/billing.service','BillingService');
 const onTx=tx=>{const native=new NativeBilling({elevated:tx},undefined);return accountPolicy?installAccountQuota(native):native;};
 return{accountQuotaSnapshot:(tx,tenantId,accountId)=>onTx(tx).quotaSnapshotFrom(tx,tenantId,accountId),myTokenQuota(user,tx){
  if(!tx)throw Error('HUB_QUOTA_TRANSACTION_REQUIRED');
  return onTx(tx).myTokenQuota(user);
 }};
}
