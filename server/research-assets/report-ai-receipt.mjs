import {createHash} from 'node:crypto';
import {assetDigest} from '../../scripts/research-assets-registration-contract.mjs';

// Retain neither the prompt nor the provider answer in billing audit records.
export const reportRequestProof=(binding,requestKey)=>assetDigest(['report-qa-attempt.v1',binding,requestKey]);

export const reportReservationKey=({tenantId,accountId},requestKey)=>
 'report-qa:'+createHash('sha256').update(JSON.stringify([tenantId,accountId,requestKey])).digest('hex');

export async function reportChargeReceipt(tx,binding,requestKey){
 const {tenantId,studyGroupId,researchProjectId,accountId,assetId:target}=binding;
 const proof=reportRequestProof(binding,requestKey);
 const events=await tx.auditLog.findMany({
  where:{tenantId,studyGroupId,researchProjectId,accountId,target,
   action:{in:['hub.report.interpretation.started','hub.report.interpretation.settled']},
   meta:{path:['requestProof'],equals:proof}},
  select:{action:true,meta:true},take:3
 });
 const settled=events.find(e=>e.action==='hub.report.interpretation.settled');
 if(settled&&Number.isSafeInteger(settled.meta.totalTokens)&&settled.meta.totalTokens>=0)
  return {state:'settled',totalTokens:settled.meta.totalTokens};
 // A dispatch audit outlives execution. Only the matching live reservation
 // distinguishes an in-flight call from a provider outcome awaiting reconciliation.
 const id=events[0]?.meta?.reservationId;
 if(events.length!==1||events[0].action!=='hub.report.interpretation.started'||typeof id!=='string'||!id)
  return {state:'unknown'};
 const row=await tx.tokenQuotaReservation.findFirst({
  where:{id,tenantId,accountId,requestKey:reportReservationKey(binding,requestKey)},
  select:{status:true,reservedTokens:true}
 });
 if(row?.status==='reconciliation_required'&&typeof row.reservedTokens==='bigint'&&row.reservedTokens>0n)
  return {state:row.status,reservedTokens:row.reservedTokens.toString()};
 return {state:row?.status==='active'?'started':'unknown'};
}
