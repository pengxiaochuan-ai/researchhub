import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createGovernanceAudit} from '../governance-audit/service.mjs';
import {createGovernanceUsers} from './service.mjs';
import {createHubSession} from '../auth/session.mjs';
import {createAdmissionService} from '../admission/service.mjs';
import {deletionMarker,withoutDeletedAccounts} from '../auth/account-deletion.mjs';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';

const root=resolve(process.env.RH_TEST_WORKSPACE_ROOT||fileURLToPath(new URL('../../../',import.meta.url)));
const helper=name=>import(pathToFileURL(resolve(root,'app/server/scripts/wp01',name)).href);
const {loadFixtureInput}=await helper('local-config.mjs');
const {withFixtureTransaction}=await helper('fixture-guard.mjs');
const {env}=loadFixtureInput(resolve(root,'.superpowers/sdd/implementation-plan/wp01-full-baseline-target.json'));
const {ids}=JSON.parse(readFileSync(resolve(root,'.tmp/researchhub-knowledge-local/runtime.json'),'utf8'));
const {load,require}=runtimeDependencies({coreRoot:process.env.HUB_CORE_DIR,digest:process.env.HUB_CORE_MANIFEST_SHA256});
const AccountsService=load('accounts/accounts.service','AccountsService');
const {JwtService}=require('@nestjs/jwt');
const lock=load('common/worker-publication','lockAuthorizationMutation');

test('G03 real PG rollback: revocation, seat, admission, replay, stale sessions and refused restore',async()=>{
 const rollback=Error('G03_DELETE_ROLLBACK');
 await assert.rejects(withFixtureTransaction(env,'direct',async tx=>{
  const tenantId=ids.tenant;
  await tx.$executeRaw`SELECT set_config('app.tenant_id',${tenantId},true)`;
  const actor=await tx.account.findFirstOrThrow({where:{tenantId,id:ids.admin}});
  const p={tenantId,accountId:actor.id,authVersion:actor.authVersion};
  const service=createGovernanceUsers({
   transact:async(user,fn)=>{assert.equal(user.tenantId,tenantId);await lock(tx,tenantId,{includeOfficial:true});return fn(tx);},
   legacyUpdate:(bound,...args)=>new AccountsService({withTenantTransaction:(_t,_g,_p,fn)=>fn(bound)}).update(...args)
  });
  const admissions=createAdmissionService({tenantId,transact:fn=>fn(tx),lockAuthorization:lock});
  const sessions=createHubSession({jwt:new JwtService({secret:'temporary-g03-fixture-only-signature-2026'}),scope:{product:'researchhub',deploymentId:'test',allowedTenantIds:[tenantId]},transaction:fn=>fn(tx)});
  const countSeats=()=>tx.account.count({where:{tenantId,...withoutDeletedAccounts(tenantId)}});
  const baseline=await countSeats();
  const create=async()=>{
   const id='g03-'+randomUUID(),username=id+'@example.test';
   return tx.account.create({data:{id,tenantId,username,emailNormalized:username,emailVerifiedAt:new Date(),displayName:id,passwordHash:'not-a-credential'}});
  };
  const a=await create();
  const user={tenantId,accountId:a.id,authVersion:a.authVersion};
  await admissions.registerInTransaction(tx,a,randomUUID());
  const application=(await admissions.list(p,{q:a.id})).items[0];
  assert.equal(application.accountId,a.id);
  const {token}=await sessions.issue(user);
  await tx.$executeRawUnsafe('SET LOCAL ROLE aisci_app');
  const input={requestKey:randomUUID(),targetAccountId:a.id,expectedVersion:a.updatedAt.toISOString(),status:'deleted'};
  assert.equal((await service.detail(p,a.id)).canDelete,true);
  assert.equal((await service.detail(p,p.accountId)).canDelete,false);
  await tx.$executeRawUnsafe('SAVEPOINT deny');
  await assert.rejects(service.status(user,input),{status:403});
  await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT deny');
  await assert.rejects(service.status(p,{...input,expectedVersion:new Date(0).toISOString()}),{status:409});
  await assert.rejects(service.status(p,{...input,targetAccountId:actor.id,expectedVersion:actor.updatedAt.toISOString()}),{code:'HUB_ACCOUNT_SELF_PROTECTED'});
  assert.equal(await countSeats(),baseline+1);
  // Interrupt the transaction after the marker and audit have been written.
  // A failed commit must not charge the seat or change a credential.
  await tx.$executeRawUnsafe('SAVEPOINT g03_uncommitted');
  const uncommitted=await service.status(p,input);
  assert.equal(uncommitted.status,'deleted');
  assert.equal(await countSeats(),baseline);
  await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT g03_uncommitted');
  assert.equal(await countSeats(),baseline+1);
  await assert.rejects(service.receipt(p,input.requestKey),{status:404});
  assert.equal((await sessions.authenticate(token)).accountId,a.id);
  const removed=await service.status(p,input);
  assert.equal(removed.status,'deleted');
  assert.equal(removed.authVersion,a.authVersion+1);
  assert.deepEqual(await service.status(p,input),removed);
  assert.deepEqual((await service.receipt(p,input.requestKey)).result,removed);
  assert.equal(await tx.accountCapability.count({where:deletionMarker(p,a.id,input.requestKey)}),1);
  await assert.rejects(service.status(p,{...input,status:'disabled'}),{code:'HUB_ACCOUNT_REQUEST_CONFLICT'});
  await assert.rejects(service.status(p,{...input,expectedVersion:removed.version,status:'active',requestKey:randomUUID()}),{status:404});
  await assert.rejects(service.status(p,{...input,requestKey:randomUUID()}),{status:404});
  await assert.rejects(service.detail(p,a.id),{status:404});
  assert.equal((await service.accounts(p,{q:a.id})).total,0);
  assert.equal((await admissions.list(p,{q:a.id})).total,0);
  await assert.rejects(admissions.detail(p,application.id),{status:404});
  const stored=await tx.account.findFirstOrThrow({where:{tenantId,id:a.id}});
  assert.equal(stored.username,a.username);
  assert.equal(stored.status,'disabled');
  assert.equal(await countSeats(),baseline);
  await assert.rejects(sessions.authenticate(token),{status:401});
  await assert.rejects(sessions.renew(token),{status:401});
  // Even hypothetical reactivation from an older client cannot issue a session.
  await tx.$executeRawUnsafe('SAVEPOINT g03_legacy');
  await tx.account.update({where:{id:a.id},data:{status:'active'}});
  await assert.rejects(sessions.issue({...user,authVersion:removed.authVersion}),{status:401});
  await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT g03_legacy');

  const b=await create();
  const stop={status:'disabled',targetAccountId:b.id,expectedVersion:b.updatedAt.toISOString(),requestKey:randomUUID()};
  const disabled=await service.status(p,stop);
  assert.equal(await countSeats(),baseline+1);
  const next={...stop,status:'deleted',expectedVersion:disabled.version,requestKey:randomUUID()};
  const deleted=await service.status(p,next);
  assert.equal(deleted.status,'deleted');
  assert.equal(deleted.refundedTokens,'0');
  assert.equal(await countSeats(),baseline);
  assert.deepEqual((await service.receipt(p,stop.requestKey)).result,disabled);
  assert.deepEqual((await service.receipt(p,next.requestKey)).result,deleted);
  await tx.$executeRawUnsafe('RESET ROLE');
  const logs=await tx.auditLog.findMany({where:{tenantId,action:'update_account',target:a.username}});
  assert.equal(logs.length,1);
  const [audit]=logs;
  assert.equal(audit.accountId,p.accountId);
  assert.equal(audit.meta.operation,'delete_account');
  assert.deepEqual(audit.meta.changes,[{key:'status',before:'active',after:'deleted'}]);
  const history=await tx.auditLog.findMany({where:{tenantId,action:'update_account',target:b.username}});
  assert.equal(history.length,2);
  assert.deepEqual(history.find(x=>x.meta.requestKey===stop.requestKey).meta.changes,[{key:'status',before:'active',after:'disabled'}]);
  assert.deepEqual(history.find(x=>x.meta.requestKey===next.requestKey).meta.changes,[{key:'status',before:'disabled',after:'deleted'}]);
  assert.equal(audit.meta.restoreRevocationId,deletionMarker(p,a.id,input.requestKey).id);
  const auditApi=createGovernanceAudit({transact:(_,fn)=>fn(tx),cursorSecret:'g03-isolated-only-account-test-secret'});
  const detail=await auditApi.detail({...p,role:actor.role},audit.id);
  assert.equal(detail.evidence.fields.at(-1).value,'已删除');
  throw rollback;
 }),err=>err===rollback);
});
