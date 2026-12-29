import {digest,fail,validId} from './policy.mjs';
import {locks} from './resolution-guards.mjs';
import {inspectHubUsage} from '../billing/service.mjs';

const action='hub.token.provider_receipt';
const invalid=()=>fail(422,'PROVIDER_INVALID','供应商凭据不完整、重复或与原单不匹配，请核对。');
const needed=condition=>{if(!condition)invalid();};
const integer=v=>Number.isSafeInteger(v)&&v>=0&&v<=2147483647;
const ref=v=>typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._:-]{5,119}$/.test(v)&&!/^sk-/i.test(v);
const model=v=>typeof v==='string'&&/^deepseek-[a-z0-9._-]{1,60}$/i.test(v);
const valid=u=>u&&integer(u.promptTokens)&&integer(u.completionTokens)&&integer(u.totalTokens)&&u.promptTokens+u.completionTokens===u.totalTokens;
const sum=items=>items.reduce((n,u)=>n+u.totalTokens,0);
const canonical=u=>({promptTokens:u.promptTokens,completionTokens:u.completionTokens,totalTokens:u.totalTokens});
const terminal=['token_quota_reconciliation_settled','token_quota_reconciliation_released','hub.token.reconciled','hub.report.interpretation.settled','hub.guide.intent.settled'];
const proofEvents=['hub.guide.intent.started','hub.guide.intent.receipt','hub.report.interpretation.receipt','hub.report.interpretation.started','token_quota_reconciliation_required','hub.token.attempt.started','hub.token.attempt.completed','hub.token.attempt.unknown','hub.token.execution.inconsistent','hub.token.execution.sealed',...terminal];

// Read only trusted, tenant-bound evidence. Do not return raw events to the browser.
export async function evidenceFor(tx,row){
 const {tenantId,id,accountId}=row;
 const events=await tx.auditLog.findMany({where:{tenantId,OR:[{target:id},{meta:{path:['reservationId'],equals:id}}],
   action:{in:[...proofEvents,action,'hub.token.hold_advanced','hub.token.hold_recovered']}},
   select:{id:true,accountId:true,action:true,meta:true,createdAt:true},orderBy:[{createdAt:'asc'},{id:'asc'}]});
 const select=a=>events.filter(e=>e.action===a);
 const base=events.filter(e=>proofEvents.includes(e.action));
 const saved=select(action);
 const holds=select('token_quota_reconciliation_required');
 const h=holds[0]?.meta;
 const receipts=base.filter(e=>e.meta?.providerReceipt?.provider==='deepseek').map(e=>e.meta.providerReceipt);
 const partial=h?.partialUsage??[];
 const usages=receipts.map(r=>r.usage).filter(Boolean);
 const validParts=Array.isArray(partial)&&partial.every(valid)&&usages.every(valid);
 const pieces=receipts.map(r=>r.partialUsage).filter(Boolean);
 const floor=pieces.reduce((n,p)=>n+Math.max(p.totalTokens||0,(p.promptTokens||0)+(p.completionTokens||0)),0);
 const lower=validParts?Math.max(sum(partial),sum(usages)+floor):null;
 const attempts=select('hub.token.attempt.started').length+select('hub.report.interpretation.started').length+select('hub.guide.intent.started').length;
 const references=[...new Set(receipts.flatMap(r=>[r.responseId,r.requestId]).filter(ref))];
 const guide=row.requestKey.startsWith('guide-intent:');
 const dispatch=select('hub.guide.intent.started'),observations=select('hub.guide.intent.receipt');
 // Guide disambiguation happens before chat enqueue. Its own dispatch and
 // receipt are the only eligible evidence, never a chat or report record.
 const guideConflict=guide && holds.length>0 && (h.source!=='guide-intent'||attempts!==1||dispatch.length!==1||
  observations.length!==1||receipts.length!==1||!observations[0].meta?.providerReceipt||
  ![dispatch[0],observations[0]].every(e=>e.meta?.requestKey===row.requestKey&&e.meta?.model===h.model&&
   /^[a-f0-9]{64}$/.test(e.meta?.inputHash)&&e.meta.inputHash===dispatch[0].meta.inputHash));
 const conflict=guideConflict||pieces.some(p=>!Object.values(p).every(integer))||!validParts||saved.length>1||holds.length>1||base.some(e=>terminal.includes(e.action)||e.action==='hub.token.execution.inconsistent'||e.accountId!==accountId||e.meta?.reservationId!==id)||
  !!(h&&(h.requestKey&&h.requestKey!==row.requestKey||h.reservedAmountRetained!==true));
 const bound=digest([tenantId,id,accountId,row.createdAt,row.requestKey,row.status,String(row.reservedTokens),base.map(e=>e.id)]);
 const advance=select('hub.token.hold_advanced')[0]?.meta?.amount;
 const summary={model:[h?.model,...receipts.map(r=>r.model),...base.map(e=>e.meta?.model)].find(model)??null,
   attempts,references,httpStatus:receipts.findLast(r=>Number.isInteger(r.httpStatus))?.httpStatus??null,
   partialTokens:lower||null,advance:select('hub.token.hold_recovered').length?'0':String(advance??'0'),evidenceRef:null};
 return {summary,bound,lower,conflict,receipts,partial,held:holds.length===1,verified:saved[0]?.meta,
   bindingOK:!!(h?.requestKey===row.requestKey&&h?.model===summary.model)};
}

export function validateStatement(row,proof,input){
 const {reference,model:target,createdAt,disposition,entries,provider,coverage,sourceDigest}=input;
 needed(provider==='deepseek'&&coverage==='ALL_ATTEMPTS'&&ref(reference)&&reference.length>=12&&
  /^[a-f0-9]{64}$/.test(sourceDigest)&&createdAt===row.createdAt.toISOString()&&model(target)&&target===proof.summary.model&&
  proof.held&&proof.bindingOK&&!proof.conflict&&['charged','no_charge'].includes(disposition));
 needed(row.status==='reconciliation_required'&&!row.usedMock&&row.reservedTokens>0n&&row.actualTokens===null&&!row.settledAt&&!row.reconciliationUsageRecordId);
 needed(Array.isArray(entries)&&entries.length>0&&entries.length<=128&&entries.length>=proof.summary.attempts);
 let promptTokens=0,completionTokens=0;
 const ids=new Set();
 for(const e of entries){
  needed(e&&valid(e)&&ref(e.requestId)&&!ids.has(e.requestId)&&e.model===target);
  ids.add(e.requestId);
  promptTokens+=e.promptTokens;completionTokens+=e.completionTokens;
 }
 for(const receipt of proof.receipts){
  const refs=[receipt.responseId,receipt.requestId].filter(ref);
  const match=entries.filter(e=>refs.includes(e.requestId));
  if(refs.length)needed(match.length===1);
  if(receipt.partialUsage){
   needed(match.length===1&&Object.entries(receipt.partialUsage).every(([k,v])=>match[0][k]===v));
  }
  if(receipt.usage)needed(match.length===1&&digest(canonical(match[0]))===digest(canonical(receipt.usage)));
 }
 const totalTokens=promptTokens+completionTokens;
 needed(integer(totalTokens)&&totalTokens>=proof.lower&&((disposition==='no_charge')===(totalTokens===0)));
 if(disposition==='no_charge')needed(!proof.partial.length&&!proof.receipts.some(r=>r.usage||r.partialUsage||r.httpStatus===200));
 const available=entries.slice();
 for(const part of proof.partial){
  const i=available.findIndex(e=>part.model===target&&digest(canonical(e))===digest(canonical(part)));
  needed(i>=0);available.splice(i,1);
 }
 return {reference,model:target,disposition,sourceDigest,totalTokens,promptTokens,completionTokens,callCount:entries.length,
  requestDigests:[...ids].map(digest).sort(),bound:proof.bound};
}

// Controlled operations only, after a named reviewer checks the original statement.
// The platform approver is independent. This step cannot change a balance.
export async function registerStatement(tx,tenantId,input){
 needed(input&&input.tenantId===tenantId&&validId(input.id)&&typeof input.reviewer==='string'&&/^[a-z0-9][a-z0-9._-]{1,159}$/.test(input.reviewer)&&input.attestation==='CHECKED_PROVIDER_ORIGINAL');
 const {id,reviewer}=input;
 await locks(tx,tenantId,id);
 const row=await tx.tokenQuotaReservation.findFirst({where:{tenantId,id}});
 needed(row&&row.accountId!==reviewer);
 const proof=await evidenceFor(tx,row);
 const verified=validateStatement(row,proof,input);
 if(row.requestKey.startsWith('chat:')){
  const detail=await inspectHubUsage(tx,{tenantId},id,{withName:false});
  needed(!detail.live&&!detail.usage);
  const job=await tx.knowledgeChatJob.findFirst({where:{tenantId,accountId:row.accountId,requestKey:row.requestKey.split(':').at(-1)},select:{status:true,assistantMessageId:true}});
  needed(job&&!job.assistantMessageId&&['failed','cancelled'].includes(job.status));
 }else needed(/^(?:report-qa|guide-intent):[a-f0-9]{64}$/.test(row.requestKey));
 const fingerprint=digest(verified);
 if(proof.verified){needed(proof.verified.fingerprint===fingerprint&&proof.verified.reviewer===reviewer);return {id,fingerprint,replay:true};}
 const clashes=await tx.auditLog.count({where:{tenantId,action,OR:[
  {meta:{path:['reference'],equals:verified.reference}},{meta:{path:['sourceDigest'],equals:verified.sourceDigest}},
  ...verified.requestDigests.map(value=>({meta:{path:['requestDigests'],array_contains:[value]}}))
 ]}});
 needed(!clashes);
 await tx.auditLog.create({data:{tenantId,target:id,action,meta:{...verified,reviewer,fingerprint}}});
 return {id,fingerprint,replay:false};
}
