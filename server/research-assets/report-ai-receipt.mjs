import {assetDigest} from '../../scripts/research-assets-registration-contract.mjs';

// Retain neither the prompt nor the provider answer in billing audit records.
export const reportRequestProof=(binding,requestKey)=>assetDigest(['report-qa-attempt.v1',binding,requestKey]);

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
 return {state:events.length?'started':'unknown'};
}
