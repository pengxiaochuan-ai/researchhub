import { createHash, randomBytes } from 'node:crypto';
import { userInfo } from 'node:os';
import { validAccount } from './auth-store.mjs';

export function operatorIdFor(tenantId, account) {
  return 'rh-platop-' + createHash('sha256').update(JSON.stringify([tenantId, account])).digest('hex').slice(0,32);
}

function requireCondition(ok, code) {
  if (!ok) throw Object.assign(new Error(code), { operatorCode: code });
}
const validText = v => typeof v === 'string' && v.trim() && v.length <= 512 && !/[\x00-\x1f\x7f]/.test(v);

// The caller owns the target deployment transaction. No caller-selected record
// ID, credential, role or business identity is accepted.
export async function operateLocalIdentity({ tx, tenantId, lock }, request) {
  const { action, account, actor, reason } = request ?? {};
  requireCondition(typeof tenantId === 'string' && tenantId.length && request?.tenantId === tenantId &&
    Object.keys(request).sort().join(',') === 'account,action,actor,reason,tenantId' &&
    ['status','grant','revoke'].includes(action) && validAccount(account) &&
    validText(actor) && validText(reason), 'PLATFORM_OPERATOR_REQUEST_INVALID');

  const id = operatorIdFor(tenantId,account);
  const target = { tenantId, id, username:'!' + id, role:'platform_admin', isTenantAdmin:false,
    emailNormalized:null, emailVerifiedAt:null };
  if (action !== 'status') {
    await lock(tx,tenantId,{includeOfficial:true});
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'aisci-account-create:'+tenantId},0))`;
  }
  const tenant = await tx.tenant.findFirst({where:{id:tenantId},select:{status:true}});
  requireCondition(tenant && (action !== 'grant' || tenant.status === 'active'), 'PLATFORM_OPERATOR_TENANT_UNAVAILABLE');
  const current = await tx.account.findFirst({ where:{tenantId,id}, select:{
    id:true,username:true,role:true,isTenantAdmin:true,emailNormalized:true,emailVerifiedAt:true,
    status:true,authVersion:true,passwordHash:true,
  }});
  if (current) {
    requireCondition(current.username === target.username && current.role === 'platform_admin' &&
      current.isTenantAdmin === false && current.emailNormalized === null && current.emailVerifiedAt === null &&
      /^!no-login![a-f0-9]{64}$/.test(current.passwordHash), 'PLATFORM_OPERATOR_CONFLICT');
    const proof = await tx.auditLog.findFirst({where:{tenantId,action:'platform.operator.grant',target:id},select:{id:true}});
    requireCondition(proof, 'PLATFORM_OPERATOR_UNVERIFIED');
  }
  const prior = current?.status ?? 'missing';
  const status = action === 'status' ? prior : action === 'grant' ? 'active' : 'disabled';
  const result = { tenantId, operatorId:id, status, changed:status !== prior };
  if (status === prior) return result;
  if (!current) {
    requireCondition(action === 'grant','PLATFORM_OPERATOR_NOT_FOUND');
    await tx.account.create({data:{...target,status,displayName:'平台计量操作人',passwordHash:'!no-login!'+randomBytes(32).toString('hex')},
      select:{id:true}});
  } else {
    const changed = await tx.account.updateMany({where:{...target,status:prior,authVersion:current.authVersion,
      passwordHash:current.passwordHash},data:{status,authVersion:{increment:1}}});
    requireCondition(changed.count === 1, 'PLATFORM_OPERATOR_CONFLICT');
  }
  await tx.auditLog.create({data:{tenantId,action:'platform.operator.'+action,target:id,
    meta:{actor,hostUser:userInfo().username,reason,prior,status}}});
  return result;
}
