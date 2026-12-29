// Tenant-bound transaction helpers. The platform gateway authenticates, applies
// the permission/scope, owns the idempotency receipt and commits the transaction.
import {digest as hash,fail,mask,validKey} from './policy.mjs';
import {inspectHubUsage,commitHubUsage} from '../billing/service.mjs';
import {PROTECTED_EXPIRY} from '../billing/attempt-protection.mjs';
import {assess,readCase} from './resolution-evidence.mjs';
import {attachProvider,settleStatement} from './provider-review.mjs';
import {recoverAfterResolution} from './hold-advance.mjs';
import {locks,resolveOne,verifyReleased} from './resolution-guards.mjs';

const pending=[{status:'reconciliation_required'},{status:'active',expiresAt:PROTECTED_EXPIRY}];
const invalid=()=>fail(422,'PLATFORM_RESOLUTION_INVALID','请核对记录和操作后重试。');
const denied=()=>fail(403,'PLATFORM_RESOLUTION_FORBIDDEN','当前账号无法处理此记录。');
const missing=()=>fail(404,'PLATFORM_RESOLUTION_MISSING','记录不存在或不可访问。');
const changed=()=>fail(409,'PLATFORM_RESOLUTION_CHANGED','记录或核验依据已变化，请重新核对。');
const checkId=id=>{if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{1,120}$/.test(id))invalid();};

async function operator({tx,tenantId,operatorId}){
 if(!tenantId||!operatorId)denied();
 const account=await tx.account.findFirst({
  where:{tenantId,id:operatorId,role:'platform_admin',isTenantAdmin:false,status:'active',tenant:{status:'active'}},
  select:{id:true,tenantId:true,role:true,isTenantAdmin:true}
 });
 if(!account)denied();
 return {accountId:account.id,tenantId:account.tenantId,role:account.role,isTenantAdmin:account.isTenantAdmin};
}

function linkedStatus({operatorId,excludeAccountIds},ownerId){
 if(!Array.isArray(excludeAccountIds)||!excludeAccountIds.includes(operatorId))return '无法核实操作人与调用人是否独立，请核对人员关联。';
 if(excludeAccountIds.includes(ownerId))return '请由其他平台管理员独立核对。';
 return '';
}

async function reportReceipt(tx,tenantId,id){
 try{
  const evidence=await readCase(tx,tenantId,id);
  return {evidence,receipt:assess(evidence)};
 }catch(error){
  // Only a known evidence mismatch is a business hold. Never translate a
  // failed read into a definitive "no usage" decision.
  if(error.operationCode==='EVIDENCE_MISMATCH')return null;
  if(error.operationCode==='RECORD_NOT_FOUND')missing();
  throw error;
 }
}

async function inspect(ctx,row){
 return attachProvider(ctx,row,await inspectNative(ctx,row));
}

async function inspectNative(ctx,row){
 const {tx,tenantId,operatorId}=ctx;
 const {id,accountId,requestKey,status,createdAt,reservedTokens}=row;
 const report=requestKey.startsWith('report-qa:'),chat=requestKey.startsWith('chat:');
 const item={
  id,account:mask(accountId),
  time:createdAt.toISOString(),business:requestKey.startsWith('guide-intent:')?'平台操作意图识别':report?'报告问答':chat?'科研问答':'AI 调用',
  reserved:String(reservedTokens),canSettle:false,canRelease:false,actual:null,
  message:'缺少完整用量凭据，保留待核实。',fingerprint:null
 };
 const blocked=message=>({item:{...item,message}});
 if(status==='settled'||status==='released'){
  item.actual=row.actualTokens?.toString()??null;
  return blocked(status==='released'?'已释放原预留。':'已按实际用量结算。');
 }
 if(status!=='reconciliation_required'&&!(status==='active'&&row.expiresAt.getTime()===PROTECTED_EXPIRY.getTime()))return blocked('当前记录不属于待对账范围。');
 if(row.usedMock!==false||row.actualTokens!==null||row.settledAt||row.reconciliationUsageRecordId||reservedTokens<=0n)return blocked('计量状态异常，请核对原记录。');
 const scope=['platform-resolution.v1',tenantId,operatorId,ctx.actorId,ctx.excludeAccountIds,id,accountId,requestKey,createdAt,status,item.reserved];
 const independent=linkedStatus(ctx,accountId);
 if(report){
  const proof=await reportReceipt(tx,tenantId,id);
  if(!proof)return blocked('报告问答未满足单笔未计费核验条件，保留待核实。');
  if(independent)return blocked(independent);
  const {evidence,receipt}=proof;
  item.canRelease=true;
  item.message='报告问答首响应 402（'+receipt.model+'，报告第 '+receipt.version+' 版）。请独立核实供应商未计费凭据。';
  item.fingerprint=hash([...scope,'release',receipt.fingerprint]);
  return {item,evidence,receipt};
 }
 if(!chat)return {item};
 const detail=await inspectHubUsage(tx,{tenantId},id,{withName:false});
 if(detail.live)return blocked('任务仍在执行，请稍后核对。');
 if(!detail.canSettle||detail.events.some(e=>e.accountId!==accountId||e.meta?.tenantId!==tenantId))return {item};
 if(independent)return blocked(independent);
 item.canSettle=true;
 item.actual=String(detail.usage.totalTokens);
 item.message='已取得 '+detail.usage.callCount+' 次调用的完整用量，可按实际用量结算。';
 item.fingerprint=hash([...scope,'settle',detail.fingerprint,detail.usage.receiptHash]);
 return {item,detail};
}

export async function listReconciliations(ctx){
 const {tx,tenantId,query={}}=ctx;
 const {limit=20,offset=0}=query;
 if(!Number.isSafeInteger(limit)||limit<1||limit>100||!Number.isSafeInteger(offset)||offset<0)invalid();
 await operator(ctx);
 const where={tenantId,OR:pending};
 const {review}=query;
 if(review&&!['aged','advanced','missing'].includes(review))invalid();
 if(review==='aged')where.createdAt={lte:new Date(Date.now()-86400000)};
 const filter=review==='advanced'||review==='missing';
 const items=[];
 let total=0;
 const matches=p=>review==='advanced'?p.advance!=='0':['unknown','partial','conflict','no_charge_candidate'].includes(p.state);
 // Apply the evidence filter before pagination, including pages beyond the first 15.
 for(let start=filter?0:offset;;start+=40){
  const rows=await tx.tokenQuotaReservation.findMany({where,orderBy:[{createdAt:'asc'},{id:'asc'}],skip:start,take:filter?40:limit});
  for(const row of rows){
   const {item}=await inspect(ctx,row);
   if(filter&&!matches(item.provider))continue;
   if(filter&&total++<offset||items.length>=limit)continue;
   const {fingerprint,actual,...summary}=item;
   items.push(summary);
  }
  if(!filter||rows.length<40)break;
 }
 return {items,total:filter?total:await tx.tokenQuotaReservation.count({where})};
}

async function inspectOne(ctx){
 const {tx,tenantId,id}=ctx;
 const row=await tx.tokenQuotaReservation.findFirst({where:{tenantId,id}});
 if(!row)missing();
 return inspect(ctx,row);
}

export async function previewResolution(ctx){
 checkId(ctx.id);
 await operator(ctx);
 return (await inspectOne(ctx)).item;
}

export async function confirmResolution(ctx){
 const result=await execute(ctx);
 const recovery=await recoverAfterResolution(ctx);
 if(recovery)result.message+=recovery.message;
 return result;
}

async function execute(ctx){
 const {tx,tenantId,operatorId,billing,id,body}=ctx;
 checkId(id);
 if(!body||typeof body!=='object'||Array.isArray(body)||
    Object.keys(body).some(k=>!['key','action','fingerprint','evidence'].includes(k))||
    !validKey(body.key)||
    typeof body.fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(body.fingerprint)||
    !['release','settle'].includes(body.action))invalid();
 if(body.action==='settle'&&body.evidence!==undefined&&body.evidence!=='')invalid();
 try{await locks(tx,tenantId,id);}
 catch(error){if(error.operationCode==='RECORD_NOT_FOUND')missing();throw error;}
 const actor=await operator(ctx);
 const {item,detail,evidence,receipt,statement}=await inspectOne(ctx);
 if(item.fingerprint!==body.fingerprint)changed();
 if(statement)return settleStatement(ctx,actor,statement);
 if(body.action==='settle'&&item.canSettle){
  // A separate key namespace avoids collisions with tenant-provided G02 keys.
  const result=await commitHubUsage(tx,operatorId,detail,'platform:'+body.key,hash([body.key,item.fingerprint]));
  return {message:'已按实际用量结算。',amount:String(result.actualTokens)};
 }
 if(body.action==='release'&&item.canRelease){
  try{
   // The sole release action is a human attestation of no charge. The CLI
   // validator rechecks the evidence fingerprint and external reference.
   const decision={fingerprint:receipt.fingerprint,confirm:'NO_CHARGE',evidence:body.evidence};
   await resolveOne(evidence,actor,decision,billing.resolveTokenQuotaReconciliation.bind(billing));
   const result=await verifyReleased(tx,tenantId,id,operatorId);
   return {message:'已释放本笔预留。',amount:result.amount};
  }catch(error){
   if(error.operationCode==='EXTERNAL_RECEIPT_REQUIRED')fail(422,'PLATFORM_RECEIPT_REQUIRED','请核实未计费后填写 12 至 120 位凭据编号。');
   if(error.operationCode==='STALE_PREVIEW')changed();
   throw error;
  }
 }
 invalid();
}
