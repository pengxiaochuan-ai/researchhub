import {assess,readCase,ensure,released} from './report-evidence.mjs';
export {assess} from './report-evidence.mjs';
export function checkAdmin(actor,tenant){
 ensure(actor?.role==='platform_admin'&&actor.isTenantAdmin===false&&actor.tenantId===tenant&&
   typeof actor.accountId==='string'&&actor.accountId.length>0,'PLATFORM_ADMIN_REQUIRED');
}

export function confirmRelease(b,input){
 const v=assess(b);
 ensure(input?.fingerprint===v.fingerprint,'STALE_PREVIEW');
 ensure(input.confirm==='NO_CHARGE'&&typeof input.evidence==='string'&&
  /^[A-Za-z0-9][A-Za-z0-9.:/_-]{11,119}$/.test(input.evidence),'EXTERNAL_RECEIPT_REQUIRED');
 return {action:'release',reason:'报告问答 402，已核实未计费。凭据 '+input.evidence+'，核对摘要 '+v.fingerprint};
}
export async function resolveOne(b,actor,input,submit){
 checkAdmin(actor,b.row.tenantId);
 ensure(actor.accountId!==b.row.accountId,'INDEPENDENT_OPERATOR_REQUIRED');
 return submit(actor,b.row.id,confirmRelease(b,input));
}

export async function locks(tx,tenant,id){
 for(const lock of ['wp01:tenant:'+tenant,'aisci-token-quota:'+tenant,id]){
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock},0))`;
 }
 const rows=await tx.$queryRaw`SELECT id FROM public.token_quota_reservation WHERE id=${id} AND "tenantId"=${tenant} FOR UPDATE`;
 ensure(rows.length===1,'RECORD_NOT_FOUND');
}
export async function verifyReleased(tx,tenantId,id,operatorId){
 const row=await tx.tokenQuotaReservation.findFirst({where:{tenantId,id}});
 const audit=await tx.auditLog.findMany({where:{tenantId,target:id,action:released},take:2});
 ensure(row?.status==='released'&&row.actualTokens===0n&&row.settledAt&&row.reconciliationUsageRecordId===null&&
  audit.length===1&&audit[0].accountId===operatorId&&audit[0].meta?.reservationId===id&&
  audit[0].meta?.affectedAccountId===row.accountId&&audit[0].meta?.actualTokens===0,'POSTCONDITION_FAILED');
 return {state:'released',amount:String(row.reservedTokens),actual:'0',audits:1,settledAt:row.settledAt.toISOString()};
}

// Reauthenticate *after* acquiring locks. The original BillingService shares the
// transaction, including postcondition checks, instead of opening a second pool.
export async function nativeCommand({db,config,load,require,withDeploymentTransaction,createHubSession},request){
 const {reservationId:id,mode,session}=request,tenant=config.identity.tenantId;
 ensure(['preview','release','status'].includes(mode)&&/^[a-zA-Z0-9_-]{1,120}$/.test(id)&&typeof id==='string','BAD_REQUEST');
 const {JwtService}=require('@nestjs/jwt'),jwt=new JwtService({secret:config.jwtSecret});
 const auth=transaction=>createHubSession({jwt,scope:config.scope,transaction}).authenticate(session);
 const transaction=(fn,readOnly)=>withDeploymentTransaction(db,'direct',fn,{readOnly});
 checkAdmin(await auth(fn=>transaction(fn,true)),tenant);
 return transaction(async tx=>{
  if(mode==='release')await locks(tx,tenant,id);
  const actor=await auth(fn=>fn(tx));
  checkAdmin(actor,tenant);
  if(mode==='status')return verifyReleased(tx,tenant,id,actor.accountId);
  const b=await readCase(tx,tenant,id);
  if(mode==='preview')return assess(b);
  const BillingService=load('billing/billing.service','BillingService');
  const service=new BillingService({elevated:{$transaction:fn=>fn(tx)}},{});
  await resolveOne(b,actor,request,service.resolveTokenQuotaReconciliation.bind(service));
  return verifyReleased(tx,tenant,id,actor.accountId);
 },mode!=='release');
}
