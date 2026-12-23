// Shared by the operator CLI and the restricted platform service. No HTTP routes, service credentials or persistent grants.
import {createHash} from 'node:crypto';
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const hex=/^[a-f0-9]{64}$/;
const required='token_quota_reconciliation_required';
export const released='token_quota_reconciliation_released';
const started='hub.report.interpretation.started';
export function ensure(ok,code='EVIDENCE_MISMATCH'){
 if(!ok)throw Object.assign(Error(code),{operationCode:code});
}
// The old audit has headers, not final URL or a provider invoice. The preview
// is evidence for a human decision and cannot authorize a release by itself.
export function assess({row,events,usage,duplicates}){
 ensure(row?.status==='reconciliation_required'&&row.actualTokens===null&&!row.settledAt&&
   row.usedMock===false&&row.reconciliationUsageRecordId===null&&row.reservedTokens>0n&&
   /^report-qa:[a-f0-9]{64}$/.test(row.requestKey));
 ensure(duplicates===1&&usage.length===0&&events.length===2);
 const start=events.find(e=>e.action===started),hold=events.find(e=>e.action===required);
 ensure(start&&hold&&start.createdAt>=row.createdAt&&hold.createdAt>=start.createdAt);
 for(const e of events){
  ensure(e.tenantId===row.tenantId&&e.accountId===row.accountId&&e.meta?.reservationId===row.id&&
    e.meta?.model==='deepseek-v4-pro');
  for(const key of ['target','studyGroupId','researchProjectId'])ensure(!!e[key]&&e[key]===start[key]);
 }
 const s=start.meta,h=hold.meta;
 ensure(Number.isSafeInteger(s.version)&&s.version>0&&[s.requestProof,s.bindingHash,s.inputHash].every(v=>typeof v==='string'&&hex.test(v)));
 ensure(h.source==='report-qa'&&h.requestKey===row.requestKey&&h.reservedAmountRetained===true&&
   Array.isArray(h.partialUsage)&&!h.partialUsage.length&&!h.usageId);
 const prefix='报告解读用量待核对 ';
 ensure(typeof h.reason==='string'&&h.reason.startsWith(prefix)&&h.reason.length<=500);
 let timing;
 try{timing=JSON.parse(h.reason.slice(prefix.length))}catch{ensure(false)}
 ensure(timing?.stage==='headers'&&timing.httpStatus===402&&
   ['preflightMs','firstResponseMs','providerMs'].every(k=>Number.isSafeInteger(timing[k])&&timing[k]>=0)&&
   timing.firstResponseMs<=timing.providerMs&&timing.redirected!==true&&timing.directResponse!==false);
 const binding=digest([row.tenantId,row.accountId,row.id,start.studyGroupId,start.researchProjectId,start.target,s.version]);
 const amount=String(row.reservedTokens);
 return {at:row.createdAt.toISOString(),amount,binding,model:s.model,version:s.version,
   firstResponseMs:timing.firstResponseMs,http:402,
   fingerprint:digest(['report-402/v1',binding,amount,row.createdAt,row.requestKey,start.id,start.createdAt,s,hold.id,hold.createdAt,h])};
}

export async function readCase(tx,tenantId,id){
 const row=await tx.tokenQuotaReservation.findFirst({where:{id,tenantId}});
 ensure(row,'RECORD_NOT_FOUND');
 const events=await tx.auditLog.findMany({where:{tenantId,meta:{path:['reservationId'],equals:id},
  action:{in:[started,required,'hub.report.interpretation.settled',released,'token_quota_reconciliation_settled','hub.token.reconciled']}},
  take:4,orderBy:{createdAt:'asc'}});
 const start=events.find(e=>e.action===started),hold=events.find(e=>e.action===required);
 ensure(start?.meta?.requestProof&&hold);
 const duplicates=await tx.auditLog.count({where:{tenantId,action:started,meta:{path:['requestProof'],equals:start.meta.requestProof}}});
 const usage=await tx.usageRecord.findMany({where:{tenantId,accountId:row.accountId,mode:'report-qa',
  createdAt:{gte:row.createdAt,lte:hold.createdAt}},select:{id:true},take:1});
 return {row,events,duplicates,usage};
}
