// Explicit local fixture only. Everything, including the synthetic tenant, rolls back.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {createT15AnalysisFixture} from '../research-analysis/t15-analysis-fixture.mjs';
import {approveNewAnalysisFixtureAccount} from '../research-analysis/analysis-admission-fixture.mjs';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';
import {createResearchStudiesController} from './controller.mjs';
import {requestHash} from './contract.mjs';
import {setContext} from './repository.mjs';

test('Q02 admin cleanup of empty native studies and drafts is scoped, atomic and recoverable',async()=>{
 const root=process.env.RH_TEST_WORKSPACE_ROOT||fileURLToPath(new URL('../../../',import.meta.url));
 const {loadFixtureInput}=await import(resolve(root,'app/server/scripts/wp01/local-config.mjs'));
 const guard=await import(resolve(root,'app/server/scripts/wp01/fixture-guard.mjs'));
 const {env}=loadFixtureInput(resolve(root,'.superpowers/sdd/implementation-plan/wp01-full-baseline-target.json'));
 const config=guard.validateFixtureConfig(env);
 assert.equal(config.databaseName,'wp01_test_full_baseline');
 assert(['localhost','127.0.0.1','[::1]'].includes(new URL(config.directUrl).hostname));
 await guard.assertFixtureTarget(env);
 const prefix=config.runId+'__cleanup_'+randomUUID().slice(0,8);
 const rollback=new Error('ROLLBACK_CLEANUP');
 const {require,load}=runtimeDependencies();
 await assert.rejects(guard.withFixtureTransaction(env,'direct',async tx=>{
  const fixture=await createT15AnalysisFixture(tx,prefix);
  const {user,id}=fixture;
  await approveNewAnalysisFixtureAccount(tx,fixture);
  const account=await tx.account.create({data:{tenantId:id.tenant,username:'cleanup-research',displayName:'合成研究者',passwordHash:'synthetic-only',role:'researcher'}});
  await approveNewAnalysisFixtureAccount(tx,fixture,account.id);
  // A forged role on the request must not override the current persisted role.
  const owner={...user,accountId:account.id,role:'tenant_admin',isTenantAdmin:true};
  await tx.$executeRaw`UPDATE rh_research.project_intent SET status='study_created' WHERE id=${prefix+'_intent'}`;
  await tx.researchProject.update({where:{id:id.project},data:{createdBy:user.accountId}});
  const old=await tx.researchProject.create({data:{tenantId:id.tenant,studyGroupId:id.group,code:'OLD',name:'Legacy'}});
  await setContext(tx,user,id.group,id.project);
  await tx.$executeRawUnsafe('SET LOCAL ROLE aisci_app');
  guard.checkFixtureIdentity(config,'app',await guard.readFixtureIdentity(tx));
  const origin='http://127.0.0.1:19501';
  const prisma={withTenantTransaction:(_t,_g,_p,fn)=>fn(tx)};
  const Controller=createResearchStudiesController({require,load,prisma,origin,scope:{product:'researchhub',allowedTenantIds:[id.tenant],deploymentId:'hub',enabledWorkerKinds:[]}});
  const ctrl=new Controller();
  const call=async(name,params={},body,query={},actor=user,from=origin)=>{
   let cache;
   const result=await ctrl[name]({user:actor,headers:{origin:from,'content-type':'application/json'}},
    {setHeader:(key,value)=>{if(key==='Cache-Control')cache=value;}},body,params,query);
   assert.equal(cache,'no-store');
   return result;
  };
  const expect=(status,code)=>e=>e.getStatus?.()===status&&(!code||e.getResponse()?.code===code);
  const directory=()=>call('directory');
  const del=(item,body,actor,from)=>call('deleteProject',{id:item.intentId},body,{},actor,from);
  const before=await directory();
  assert.equal(before.total,2);
  assert.equal(before.items.find(i=>i.executionProjectId===old.id).capabilities.canDelete,undefined);
  const formal=before.items.find(i=>i.executionProjectId===id.project);
  await assert.rejects(call('previewDeletion',{id:formal.intentId}),expect(409,'RESEARCH_PROJECT_IN_USE'));
  await assert.rejects(del(formal,{requestKey:randomUUID(),expectedVersion:1}),expect(409,'RESEARCH_PROJECT_IN_USE'));
  const deletionAudits=[];
  for(const bound of [false,true]){
   const createBody={requestKey:randomUUID(),title:'Synthetic cleanup'};
   const created=await call('create',{},createBody,{},owner);
   const intentId=created.item.id;
   const params={id:intentId};
   if(bound)await call('createStudy',params,{requestKey:randomUUID(),expectedVersion:1,studyGroupId:id.group});
   const row=(await directory()).items.find(i=>i.intentId===intentId);
   assert.equal(row.capabilities.canDelete,true);assert.equal(row.version,bound?2:1);
   assert.equal((await call('directory',{},undefined,{},owner)).items.find(i=>i.intentId===intentId).capabilities.canDelete,undefined);
   await assert.rejects(call('previewDeletion',params,undefined,{},owner),expect(403));
   assert.deepEqual(await call('previewDeletion',params),{intentId,version:row.version});
   const body={requestKey:randomUUID(),expectedVersion:row.version};
   await assert.rejects(del(row,body,owner),expect(403));
   await assert.rejects(del(row,body,{...user,authVersion:user.authVersion+1}),expect(401));
   await assert.rejects(del(row,body,{...user,tenantId:'different-tenant'}),expect(401));
   await assert.rejects(del(row,{...body,accountId:user.accountId}),expect(400));
   await assert.rejects(del(row,body,user,'https://invalid.example'),expect(403));
   await assert.rejects(del(row,{...body,expectedVersion:3}),expect(409,'RESEARCH_VERSION_CONFLICT'));
   const result=await del(row,body);
   assert.equal(result.deleted,true);
   assert.deepEqual(await del(row,body),result);
   const lookup=actor=>call('projectReceipt',{requestKey:body.requestKey},undefined,{action:'intent.delete',targetId:intentId,requestHash:requestHash(body)},actor);
   assert.deepEqual(await lookup(user),result);
   await assert.rejects(call('projectReceipt',{requestKey:body.requestKey},undefined,
    {action:'intent.delete',targetId:intentId,requestHash:'0'.repeat(64)}),expect(409));
   await assert.rejects(call('projectReceipt',{requestKey:createBody.requestKey},undefined,
    {action:'intent.create',requestHash:requestHash(createBody)},owner),expect(404));
   await assert.rejects(call('create',{},createBody,{},owner),expect(404));
   await assert.rejects(call('detail',params,undefined,{},owner),expect(404));
   assert(!(await call('directory',{},undefined,{},owner)).items.some(i=>i.intentId===intentId));
   await assert.rejects(lookup(owner),expect(403));
   await assert.rejects(del(row,{...body,expectedVersion:3}),expect(409,'RESEARCH_REQUEST_KEY_CONFLICT'));
   await assert.rejects(call('detail',params),expect(404));
   await assert.rejects(call('update',params,{requestKey:randomUUID(),expectedVersion:row.version+1,title:'edit'}),expect(404));
   if(bound){
    await assert.rejects(call('overview',{id:row.studyId}),expect(404));
    await assert.rejects(call('executionDetail',{id:row.executionProjectId},undefined,{studyGroupId:id.group}),expect(404));
   }
   assert.equal((await directory()).total,2);
   assert(!(await call('list')).items.some(i=>i.id===intentId));
   const [proof]=await tx.$queryRaw`SELECT count(*)::int AS n FROM rh_research.operation WHERE tenant_id=${id.tenant} AND action='intent.delete' AND target_id=${intentId}`;
   assert.equal(proof.n,1);
   const [audit]=await tx.$queryRaw`SELECT audit_id FROM rh_research.operation WHERE tenant_id=${id.tenant} AND action='intent.delete' AND target_id=${intentId}`;
   assert(audit.audit_id);
   deletionAudits.push({auditId:audit.audit_id,bound});
   const retained=await tx.$queryRaw`SELECT version FROM rh_research.project_intent WHERE tenant_id=${id.tenant} AND id=${intentId}`;
   assert.equal(retained[0].version,row.version+1);
  }
  const created=await call('create',{}, {requestKey:randomUUID(),title:'Synthetic version test'}, {}, owner);
  const target=created.item.id;
  const command={requestKey:randomUUID(),expectedVersion:1,title:'Updated synthetic title',question:'Private research content'};
  await call('update',{id:target},command,{},owner);
  await call('update',{id:target},command,{},owner);
  await call('createStudy',{id:target},{requestKey:randomUUID(),expectedVersion:2,studyGroupId:id.group});
  // App-scoped reads cannot see records outside the current project.
  // Inspect the writes only after completing all actions under the app role.
  await tx.$executeRawUnsafe('RESET ROLE');
  for(const {auditId,bound} of deletionAudits){
   const log=await tx.auditLog.findFirstOrThrow({where:{id:auditId,tenantId:id.tenant}});
   assert.deepEqual(log.meta.changes,[{key:'status',before:bound?'study_created':'draft',after:'deleted'}]);
  }
  const rows=await tx.auditLog.findMany({where:{tenantId:id.tenant,target,action:{in:['researchhub.intent.update','researchhub.study.create']}}});
  assert.equal(rows.length,2);
  assert.deepEqual(rows.find(r=>r.action==='researchhub.intent.update').meta.changes,[{key:'version',before:1,after:2}]);
  assert.deepEqual(rows.find(r=>r.action==='researchhub.study.create').meta.changes,[{key:'status',before:'draft',after:'study_created'}]);
  assert(!JSON.stringify(rows).includes(command.question));
  throw rollback;
 }),error=>error===rollback);
 await guard.withFixtureTransaction(env,'direct',async tx=>assert.equal(await tx.tenant.count({where:{id:prefix+'_tenant'}}),0),{readOnly:true});
});
