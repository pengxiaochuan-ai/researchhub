import {digest,fail} from './policy.mjs';
import {evidenceFor} from './provider-evidence.mjs';
import {verifyReleased} from './resolution-guards.mjs';

export async function attachProvider(ctx,row,result){
 const {item}=result;
 const {summary,bound,verified,conflict}=await evidenceFor(ctx.tx,row);
 const provider=item.provider={...summary,state:'unknown',advice:'按原单和请求编号查找供应商明细。未确认前保留占用。'};
 if(!ctx.permissions?.includes('resolve'))provider.references=[];
 if(item.canRelease){
  provider.state='no_charge_candidate';
  provider.httpStatus=402;
  provider.advice='核实供应商确实未计费后，再凭外部证明处理。';
 }else if(item.canSettle){
  provider.state='complete';provider.advice='已获得完整用量，核对后按实际消费结算。';
 }else if(summary.partialTokens){
  provider.state='partial';provider.advice='已知数量不能代替完整账单，请核对其余调用。';
 }
 const running=item.message==='任务仍在执行，请稍后核对。';
 const blocked=state=>{
  provider.state=state;
  item.canRelease=item.canSettle=false;
  item.fingerprint=null;
  provider.advice=item.message=state==='running'?'任务仍在执行，请稍后核对。':'凭据与当前原单不一致，暂缓处理。';
  return result;
 };
 if(running)return blocked('running');
 if(conflict||item.canRelease&&(summary.partialTokens>0||verified?.disposition==='charged'))return blocked('conflict');
 if(verified){
  if(verified.bound!==bound||row.status!=='reconciliation_required'||row.actualTokens!==null||
    row.usedMock!==false||row.settledAt||row.reconciliationUsageRecordId||!row.reservedTokens||item.canSettle)return blocked('conflict');
  const {operatorId,actorId,excludeAccountIds}=ctx;
  if(!actorId||[actorId,operatorId].includes(verified.reviewer)||!excludeAccountIds?.includes(operatorId)||excludeAccountIds.includes(row.accountId)){
   const unavailable=blocked('conflict');
   provider.advice=item.message='请由原调用人和凭据登记人以外的管理员复核。';
   return unavailable;
  }
  const charge=verified.disposition==='charged';
  if(!charge&&verified.disposition!=='no_charge')return blocked('conflict');
  if(!ctx.permissions||ctx.permissions.includes('resolve'))provider.evidenceRef=verified.reference;
  provider.state=charge?'verified_charge':'verified_no_charge';
  provider.advice=item.message=charge?'供应商已确认完整用量，请按原单核对后结算。':'供应商凭据已登记，请独立确认未计费后释放。';
  item.canSettle=charge;item.canRelease=!charge;item.actual=String(verified.totalTokens);
  item.fingerprint=digest([actorId,operatorId,excludeAccountIds,verified.fingerprint,verified.reviewer,summary.advance]);
  result.statement=verified;
 }else if(item.fingerprint&&summary.advance!=='0'){
  item.fingerprint=digest([item.fingerprint,summary.advance]);
 }
 return result;
}

export async function settleStatement(ctx,actor,statement){
 const {tx,tenantId,id,operatorId,billing,body}=ctx;
 const {reference,sourceDigest,model,totalTokens,promptTokens,completionTokens,callCount,disposition}=statement;
 const charge=disposition==='charged';
 if(body.action!==(charge?'settle':'release')||(!charge&&body.evidence!==reference))
  fail(422,'PROVIDER_DECISION','请按独立核验的凭据处理原单。');
 const reason='DeepSeek 逐笔核对 '+reference+' 证据摘要 '+sourceDigest;
 await billing.resolveTokenQuotaReconciliation(actor,id,charge?
  {action:'settle',promptTokens,completionTokens,model,callCount,reason}:{action:'release',reason});
 if(!charge){
  const r=await verifyReleased(tx,tenantId,id,operatorId);
  return {message:'已按供应商证明释放原预留。',amount:r.amount,evidence:reference};
 }
 const row=await tx.tokenQuotaReservation.findFirst({where:{tenantId,id,status:'settled',actualTokens:BigInt(totalTokens)}});
 const receipt=row?.reconciliationUsageRecordId&&await tx.usageRecord.findFirst({where:{tenantId,id:row.reconciliationUsageRecordId,
  accountId:row.accountId,usedMock:false,provider:'deepseek',model,totalTokens,promptTokens,completionTokens,callCount}});
 if(!receipt)throw Error('PROVIDER_POSTCONDITION');
 return {message:'已按供应商确认用量结算。',amount:String(totalTokens),evidence:reference};
}
