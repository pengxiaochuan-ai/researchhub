// Invoke the pinned native quota reader on the already authorized transaction.
// No pool re-entry, provider, quota policy copy, or accounting write is allowed here.
export function createRuntimeQuotaReader({load}){
 const NativeBilling=load('billing/billing.service','BillingService');
 return{myTokenQuota(user,tx){
  if(!tx)throw Error('HUB_QUOTA_TRANSACTION_REQUIRED');
  return new NativeBilling({elevated:tx},undefined).myTokenQuota(user);
 }};
}
