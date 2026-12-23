// Temporary. Imported solely by the single, reviewed workflow. No web or CLI input for target, release amount or actor.
import {released,ensure} from './report-evidence.mjs';
import {locks,verifyReleased} from './report-reconcile.mjs';
import {inspectPaired} from './report-scope.mjs';
const expected='21c38e6e0cf05246eb7ed3d8af7f9fe39a4b00946df5d1b008924473e323f511';
const operatorId='github:6166281';
const createdAt=new Date('2026-12-22T15:35:59.030Z');
const total=8480n;
const old=[['10:54:10.342',8480n],['10:57:06.575',8480n],['11:04:14.059',8440n]];
export function authority(info){
 ensure(info.repo==='pengxiaochuan-ai/researchhub'&&info.repositoryId==='1395786209'&&info.ref==='refs/heads/main'&&
  info.actor==='jerryshichina'&&info.trigger===info.actor&&info.actorId==='6166281'&&info.permission==='admin'&&
  info.event==='workflow_dispatch'&&info.confirm===expected&&info.attempt==='1'&&
  /^[0-9]{10,14}$/.test(info.run)&&/^[a-f0-9]{40}$/.test(info.sha),'DELEGATION_DENIED');
}
async function compareHistory(tx,tenantId,accountId){
 const rows=await tx.tokenQuotaReservation.findMany({where:{tenantId,accountId,requestKey:{startsWith:'report-qa:'},
   createdAt:{in:old.map(([t])=>new Date('2026-12-22T'+t+'Z'))}},orderBy:{createdAt:'asc'}});
 ensure(rows.length===3&&rows.every((r,i)=>r.createdAt.toISOString()==='2026-12-22T'+old[i][0]+'Z'&&
    r.reservedTokens===old[i][1]&&r.status==='reconciliation_required'&&r.actualTokens===null&&!r.settledAt&&!r.reconciliationUsageRecordId),'HISTORY_CHANGED');
 return rows.map(r=>[r.id,r.requestKey]);
}
async function compareUsage(tx,tenantId){
 const sums=await tx.usageRecord.aggregate({where:{tenantId,model:'deepseek-v4-pro',provider:'deepseek',usedMock:false,
   createdAt:{gte:new Date('2026-12-21T16:00:00Z'),lt:new Date('2026-12-22T16:00:00Z')}},_sum:{callCount:true,totalTokens:true}});
 ensure(Number(sums._sum.callCount)===16&&Number(sums._sum.totalTokens)===30892,'BILLING_CHANGED');
}
export async function applyOnce(tx,tenantId,info){
 authority(info);
 const before=await inspectPaired(tx,tenantId);
 ensure(before.preview.fingerprint===expected,'PREVIEW_CHANGED');
 const id=before.item.row.id;
 await locks(tx,tenantId,id);
 const {item,preview}=await inspectPaired(tx,tenantId);
 const {accountId,requestKey}=item.row;
 ensure(preview.fingerprint===expected&&id===item.row.id&&preview.amount==='8480'&&preview.http===402&&preview.version===1,'TARGET_CHANGED');
 const history=await compareHistory(tx,tenantId,accountId);
 await compareUsage(tx,tenantId);
 ensure(!await tx.auditLog.findFirst({where:{tenantId,target:id,action:released},select:{id:true}}),'RECEIPT_EXISTS');
 ensure(!await tx.account.findUnique({where:{id:operatorId},select:{id:true}}),'AMBIGUOUS_IDENTITY');
 const [clock]=await tx.$queryRaw`SELECT clock_timestamp() AS now`;
 ensure(clock.now>=new Date('2026-12-23T05:30:00Z')&&clock.now<new Date('2026-12-23T09:30:00Z'),'WINDOW_CLOSED');
 const changed=await tx.tokenQuotaReservation.updateMany({
   where:{id,tenantId,accountId,requestKey,createdAt,reservedTokens:total,actualTokens:null,status:'reconciliation_required',
    usedMock:false,settledAt:null,reconciliationUsageRecordId:null},data:{status:'released',settledAt:clock.now,actualTokens:0n}});
 ensure(changed.count===1,'STALE');
 await tx.auditLog.create({data:{tenantId,accountId:operatorId,action:released,target:id,meta:{
   reservationId:id,requestKey,affectedAccountId:accountId,actualTokens:0,model:null,expectedModel:preview.model,
   usageRecordId:null,callCount:null,modelOverrideReason:null,source:'report-qa',amount:preview.amount,
   reason:'合成配对报告单笔专项授权。402，未记录用量，供应商日汇总与原账本一致。同日三笔超时均独立保留。',
   delegation:{...info,providerEvidence:'DeepSeek-20261222-GMT8-16-calls-30892-tokens',previewRun:'51254757232',scope:'single-report-402'}
 }}});
 const check=await verifyReleased(tx,tenantId,id,operatorId);
 const proof=await tx.auditLog.findFirst({where:{tenantId,accountId:operatorId,target:id,action:released},select:{meta:true}});
 const verified=proof?.meta?.delegation;
 ensure(verified?.run===info.run&&verified.actorId===info.actorId&&verified.confirm===expected&&verified.sha===info.sha,'AUDIT_CHANGED');
 ensure(JSON.stringify(await compareHistory(tx,tenantId,accountId))===JSON.stringify(history),'HISTORY_CHANGED');
 await compareUsage(tx,tenantId);
 return {...check,historicalPending:3,run:info.run};
}
