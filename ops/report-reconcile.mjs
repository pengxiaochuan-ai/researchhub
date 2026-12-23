import {assess,readCase,ensure} from './report-evidence.mjs';
import {checkAdmin,locks,resolveOne,verifyReleased} from '../server/platform/resolution-guards.mjs';
export * from '../server/platform/resolution-guards.mjs';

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
