import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {nativeCommand} from './report-reconcile.mjs';
import {runtimeDependencies} from '../server/research-runtime/dependencies.mjs';
import {createHubSession} from '../server/auth/session.mjs';

test('local PG rollback: session, real service, audit, status, replay, isolation', {skip:!process.env.HUB_FIXTURE_WORKSPACE},async()=>{
 const root=resolve(process.env.HUB_FIXTURE_WORKSPACE);
 const fixture=name=>import(pathToFileURL(resolve(root,'app/server/scripts/wp01',name+'.mjs')));
 const {loadFixtureInput}=await fixture('local-config');
 const {withFixtureTransaction}=await fixture('fixture-guard');
 const {env}=loadFixtureInput(resolve(root,'.superpowers/sdd/implementation-plan/wp01-full-baseline-target.json'));
 const {load,require}=runtimeDependencies();
 const {JwtService}=require('@nestjs/jwt');
 const tenantId='rh-synthetic-'+randomUUID(),scope={allowedTenantIds:[tenantId],deploymentId:'fixture',product:'researchhub'};
 const config={identity:{tenantId},scope,jwtSecret:randomUUID()+randomUUID()};
 const rollback=new Error('rollback only');
 await assert.rejects(withFixtureTransaction(env,'direct',async tx=>{
  await tx.tenant.create({data:{id:tenantId,slug:tenantId,name:'synthetic reconciliation'}});
  const transaction=fn=>fn(tx);
  const auth=createHubSession({jwt:new JwtService({secret:config.jwtSecret}),scope,transaction});
  const ids={},tokens={};
  for(const role of ['researcher','tenant_admin','platform_admin']){
   const a=await tx.account.create({data:{tenantId,username:role+'@synthetic.invalid',displayName:role,passwordHash:'disabled',role,isTenantAdmin:role==='tenant_admin'}});
   ids[role]=a.id;
   tokens[role]=(await auth.issue({tenantId,accountId:a.id,authVersion:a.authVersion})).token;
  }
  const run=request=>nativeCommand({db:{},config,load,require,createHubSession,withDeploymentTransaction:(_db,kind,fn)=>transaction(fn)},request);
  const accountId=ids.researcher;
  const row={tenantId,accountId,reservedTokens:8480n,status:'reconciliation_required',expiresAt:new Date(Date.now()+99999)};
  const kept=await tx.tokenQuotaReservation.create({data:{...row,requestKey:'report-qa:'+'1'.repeat(64)}});
  const r=await tx.tokenQuotaReservation.create({data:{...row,requestKey:'report-qa:'+'2'.repeat(64)}});
  const event={tenantId,accountId,target:'a',studyGroupId:'g',researchProjectId:'p'};
  const common={model:'deepseek-v4-pro',reservationId:r.id};
  await tx.auditLog.create({data:{...event,action:'hub.report.interpretation.started',meta:{...common,version:1,requestProof:'1'.repeat(64),bindingHash:'2'.repeat(64),inputHash:'3'.repeat(64)}}});
  await tx.auditLog.create({data:{...event,action:'token_quota_reconciliation_required',meta:{...common,requestKey:r.requestKey,reservedAmountRetained:true,partialUsage:[],source:'report-qa',reason:'报告解读用量待核对 '+JSON.stringify({stage:'headers',httpStatus:402,firstResponseMs:50,preflightMs:50,providerMs:200})}}});
  const read={session:tokens.platform_admin,mode:'preview',reservationId:r.id};
  for(const session of [tokens.researcher,tokens.tenant_admin,'bad-session'])await assert.rejects(run({...read,session}));
  const v=await run(read);
  const action={...read,mode:'release',confirm:'NO_CHARGE',evidence:'synthetic-no-billing-fixture',fingerprint:v.fingerprint};
  await assert.rejects(run({...action,fingerprint:'x'.repeat(64)}));
  const result=await run(action);
  assert.equal(result.state,'released');assert.equal(result.actual,'0');
  await assert.rejects(run(action));
  assert.deepEqual(await run({...read,mode:'status'}),result);
  assert.equal(await tx.usageRecord.count({where:{tenantId}}),0);
  assert.deepEqual(await tx.tokenQuotaReservation.findUnique({where:{id:kept.id}}),kept);
  await auth.logout(read.session);await assert.rejects(run(read));
  throw rollback;
 }),e=>e===rollback);
 await withFixtureTransaction(env,'direct',async tx=>assert.equal(await tx.tenant.count({where:{id:tenantId}}),0),{readOnly:true});
});
