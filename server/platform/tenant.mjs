import {requireScope, forbidden, notFound, badRequest, conflict, digest, validKey, exact} from './policy.mjs';
import {balances, ledger, adjustment} from './ledger.mjs';
import {operatorIdFor} from './operator.mjs';
import {records, receiptAction} from './records.mjs';
import {confirmResolution,previewResolution,listReconciliations} from './resolution.mjs';

const permissions = {
  adjustment:'adjust', resolve:'resolve', previewAdjustment:'adjust',
  summary:'read', records:'read', pending:'read', receipt:'read', previewResolution:'read'
};

function hideActions(item,grant) {
  if(grant.permissions.includes('resolve')) return item;
  const {fingerprint,...rest}=item;
  return {...rest,canSettle:false,canRelease:false,message:'仅可查看，请由有核销权限的独立管理员处理。'};
}

async function receipt(ctx, key) {
  if(!validKey(key)) badRequest();
  const {tenantId,operatorId,actorId,tx}=ctx;
  const prior=await tx.auditLog.findFirst({where:{tenantId,action:receiptAction,target:key},
    select:{accountId:true,meta:true}});
  if(!prior) return null;
  if(prior.accountId!==operatorId || prior.meta?.actorId!==actorId) forbidden();
  return prior.meta;
}

async function commit(ctx,op) {
  const {tx,body,tenantId,operatorId,actorId,id}=ctx;
  if(!validKey(body?.key) || typeof body.fingerprint!=='string' || !/^[a-f0-9]{64}$/.test(body.fingerprint)) badRequest();
  const inputHash=digest([op,id,actorId,operatorId,tenantId,Object.entries(body).sort(([a],[b])=>a.localeCompare(b))]);
  const previous=await receipt(ctx,body.key);
  if(previous) {
    if(previous.inputHash!==inputHash) conflict();
    return previous.receipt;
  }
  const before=op==='resolve'?balances(await ledger(tx,tenantId)).remaining:null;
  const result=op==='adjustment'?await adjustment(ctx,true):await confirmResolution(ctx);
  if(op==='resolve') {
    result.before=before;
    result.after=balances(await ledger(tx,tenantId)).remaining;
  }
  const saved={...result,key:body.key,status:'completed'};
  await tx.auditLog.create({data:{tenantId,accountId:operatorId,action:receiptAction,target:body.key,
    meta:{actorId,inputHash,action:body.action,objectId:id??result.id,reason:body.reason?.trim()??result.message,
      evidence:result.evidence??body.evidence??'',fingerprint:body.fingerprint,receipt:saved}}});
  return saved;
}

// Only this endpoint's own deployment can open the ledger transaction.
// Caller-supplied tenant IDs never select a connection or an operator.
export function tenantService({tenantId,transaction,Billing}) {
  return async function run(actor, command, recheck) {
    const {op,id,body,query}=command;
    if(command.tenantId!==tenantId || !Object.hasOwn(permissions,op)) forbidden();
    const grant=requireScope(actor,tenantId,permissions[op]);
    const write=op==='adjustment'||op==='resolve';
    return transaction(async tx=>{
      if(write) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'wp01:tenant:'+tenantId},0))`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'aisci-token-quota:'+tenantId},0))`;
      }
      const fresh=await recheck();
      if(fresh.id!==actor.id||digest(grant)!==digest(requireScope(fresh,tenantId,permissions[op]))) forbidden();
      const operatorId=grant.operatorId;
      if(operatorId.startsWith('rh-platop-') && operatorId!==operatorIdFor(tenantId,actor.id)) forbidden();
      const operator=await tx.account.findFirst({where:{tenantId,id:operatorId,role:'platform_admin',
        isTenantAdmin:false,status:'active'},select:{tenant:{select:{id:true,name:true,status:true,slug:true}}}});
      if(!operator||operator.tenant.slug==='platform') forbidden();
      const {name,status}=operator.tenant;
      const tenant={id:tenantId,name,status,permissions:grant.permissions};
      if(status!=='active' && !['summary','records','receipt'].includes(op)) forbidden();
      const ctx={tx,tenantId,tenant,permissions:grant.permissions,operatorId,actorId:actor.id,excludeAccountIds:grant.excludeAccountIds,
        billing:new Billing({elevated:{$transaction:fn=>fn(tx)}},{}),query,body,id};
      switch(op) {
        case 'summary': return {...tenant,...balances(await ledger(tx,tenantId)),updatedAt:new Date().toISOString()};
        case 'records': return {...await records(ctx),tenantName:name};
        case 'pending': {
          const list=await listReconciliations(ctx);
          return {total:list.total,items:list.items.map(r=>hideActions(r,grant)),tenantName:name};
        }
        case 'receipt': {
          const result=await receipt(ctx,id);
          if(!result) notFound();
          return result.receipt;
        }
        case 'previewAdjustment': return adjustment(ctx);
        case 'previewResolution': exact(body,[]);return hideActions(await previewResolution(ctx),grant);
        case 'adjustment':
        case 'resolve': return commit(ctx,op);
      }
    }, {readOnly:!write});
  };
}
