import {createHash} from 'node:crypto';

// The shared account enum remains active/disabled. This Hub-owned revocation
// distinguishes permanent logical deletion from an ordinary reversible stop.
export const restoreKey='researchhub.account.restore';
export function withoutDeletedAccounts(tenantId){
 return {capabilities:{none:{tenantId,key:restoreKey,effect:'revoke'}}};
}

export function deletionMarker(principal,accountId,requestKey){
 const {tenantId}=principal;
 const binding=[tenantId,principal.accountId,accountId,requestKey];
 const id='rh-g03-delete-'+createHash('sha256').update(JSON.stringify(binding)).digest('hex');
 return {id,tenantId,accountId,key:restoreKey,effect:'revoke'};
}

export async function logicalAccountResult(tx,principal,requestKey,result){
 // Check this exact operation, never infer deletion from today's account
 // state. Historical disable receipts must stay disabled after deletion.
 if(result.status!=='disabled')return result;
 const where=deletionMarker(principal,result.id,requestKey);
 const deleted=await tx.accountCapability.findFirst({where,select:{id:true}});
 return deleted?{...result,status:'deleted'}:result;
}
