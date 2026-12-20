// Run explicitly with node --test. All synthetic rows are rolled back together.
import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {approveNewAnalysisFixtureAccount} from '../research-analysis/analysis-admission-fixture.mjs';
import {createT15AnalysisFixture} from '../research-analysis/t15-analysis-fixture.mjs';
import {createResearchStudiesService} from './commands.mjs';
import {createFormalTaskService} from '../study-tasks/formal-tasks.mjs';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';
import {loadFixtureInput} from '../../../app/server/scripts/wp01/local-config.mjs';
import {assertFixtureTarget,withFixtureTransaction,validateFixtureConfig} from '../../../app/server/scripts/wp01/fixture-guard.mjs';

test('unified directory uses exact current project authority for legacy links, counts and formal study navigation',async()=>{
 const {env}=loadFixtureInput('../.superpowers/sdd/implementation-plan/wp01-full-baseline-target.json');
 assert.equal((await assertFixtureTarget(env)).databaseName,'wp01_test_full_baseline');
 const prefix=validateFixtureConfig(env).runId+'__directory_'+randomUUID().slice(0,8);
 const {load}=runtimeDependencies();
 const rollback=new Error('ROLLBACK_DIRECTORY_TEST');
 await assert.rejects(withFixtureTransaction(env,'direct',async tx=>{
  const f=await createT15AnalysisFixture(tx,prefix),{user,id,studyId}=f;
  await approveNewAnalysisFixtureAccount(tx,f);
  const prisma={withTenantTransaction:async(_t,_g,_p,fn)=>fn(tx)};
  const studies=createResearchStudiesService({prisma,scope:{product:'researchhub',allowedTenantIds:[id.tenant]},lockAuthorization:load('common/worker-publication','lockAuthorizationMutation'),createResearchProject:()=>{throw Error('unexpected write');}});
  const group={tenantId:id.tenant,studyGroupId:id.group};
  const legacy=await tx.researchProject.create({data:{...group,code:'LEGACY',name:'Synthetic analysis fixture',updatedAt:new Date(Date.now()+100000)}});
  const read=(actor,project=id.project,groupId=id.group)=>studies.executionDetail(actor,project,{studyGroupId:groupId});
  const first=await studies.directory(user,{limit:'1'});
  assert.equal(first.total,2);
  assert.equal(first.items[0].executionProjectId,legacy.id);
  assert.equal(first.items[0].links.design,undefined);
  const linked=await read(user);
  assert.equal(linked.linkedStudyId,studyId);
  assert.equal(linked.counts,undefined);
  assert.ok(!Object.hasOwn(linked,'myTasks'));
  assert.equal(linked.project.canOpenDesignWorkspace,false);
  const overview=await studies.overview(user,studyId);
  assert.ok(first.items[0].studyGroupName);
  assert.equal(overview.item.study.groupName,first.items[0].studyGroupName);
  const old=await read(user,legacy.id);
  assert.equal(old.linkedStudyId,undefined);
  assert.deepEqual(old.myTasks,[]);
  assert.deepEqual(old.counts,{members:0,subjects:0,tasks:0,protocols:0});
  const next=await studies.directory(user,{limit:'1',cursor:first.nextCursor});
  assert.equal(next.items[0].studyId,studyId);
  assert.equal(next.items[0].links.overview,'/pages/s01/?researchStudy=1&studyId='+studyId);
  assert.equal(next.items[0].links.design,undefined);
  const adminCapabilities=(await studies.overview(user,studyId)).item.capabilities;
  assert.equal(adminCapabilities.canOpenDesignWorkspace,false);
  assert.equal(adminCapabilities.canOpenMembers,true);
  const other=await tx.studyGroup.create({data:{tenantId:id.tenant,slug:'other',name:'Other'}});
  await assert.rejects(read(user,id.project,other.id),e=>e.status===404);

  const account=await tx.account.create({data:{tenantId:id.tenant,username:'member',displayName:'Member',passwordHash:'synthetic-test-only',role:'researcher'}});
  await approveNewAnalysisFixtureAccount(tx,f,account.id);
  const member={...user,accountId:account.id,role:'researcher',isTenantAdmin:false};
  const menus=['workbench','knowledge','artifacts'];
  const buttons=['chat.use','artifact.read','artifact.create','artifact.edit'];
  const role=await tx.permissionRole.create({data:{tenantId:id.tenant,key:'member',name:'Member',menuPermissions:menus,buttonPermissions:buttons,dataScope:'group'}});
  await tx.studyGroupMembership.create({data:{...group,accountId:account.id,roleId:role.id}});
  const capabilities=async()=>(await studies.overview(member,studyId)).item.capabilities;
  const list=async()=>(await studies.directory(member,{limit:'10'})).items;
  assert.ok(!Object.hasOwn((await studies.overview(member,studyId)).item,'myTasks'));
  assert.equal((await capabilities()).canOpenMembers,false);
  assert.equal((await capabilities()).canOpenDesignWorkspace,false);
  assert.equal((await list())[0].links.design,undefined);
  await assert.rejects(read(member),e=>e.status===404);
  for(const researchProjectId of [id.project,legacy.id]){
   await tx.researchProjectMembership.create({data:{...group,accountId:account.id,researchProjectId}});
  }
  const task=(name,dueAt,overrides={})=>tx.studyTask.create({data:{
   ...group,researchProjectId:id.project,assigneeAccountId:account.id,source:'manual',taskType:'data_capture',
   name,dueAt:dueAt?new Date(dueAt):null,...overrides
  }});
  const mine=await task('Mine','2026-12-01');
  const ongoing=await task('Ongoing','2026-12-02',{status:'in_progress'});
  const blocked=await task('Blocked','2026-12-03',{status:'blocked',blockedReason:'synthetic'});
  await task('Fourth',null);
  await task('Fixture','2026-11-01',{acceptanceFixture:true});
  await task('Closed','2026-11-01',{status:'completed',completionNote:'synthetic'});
  await task('Cancelled','2026-11-01',{status:'cancelled'});
  const otherTask=await task('Admin','2026-11-01',{assigneeAccountId:id.account});
  const oldTask=await task('Legacy',null,{researchProjectId:legacy.id});
  const preview=(await studies.overview(member,studyId)).item.myTasks;
  assert.deepEqual(preview,[mine,ongoing,blocked].map(({id,name,status,dueAt})=>({id,title:name,status,dueAt:dueAt.toISOString()})));
  assert.deepEqual((await studies.overview(user,studyId)).item.myTasks.map(t=>t.id),[otherTask.id]);
  assert.deepEqual((await read(member,legacy.id)).myTasks,[{id:oldTask.id,title:'Legacy',status:'open',dueAt:null}]);
  assert.deepEqual((await read(user,legacy.id)).myTasks,[]);
  const tasks=createFormalTaskService({studies,cursorSecret:'synthetic-directory-test-cursor-secret',core:{
   authorize:load('study-operations/study-task-authority','assertStudyTaskAuthority')
  }});
  const detail=await tasks.detail(member,studyId,preview[0].id);
  assert.equal(detail.item.id,mine.id);
  assert.equal(detail.item.name,preview[0].title);
  await assert.rejects(tasks.detail(member,studyId,oldTask.id),e=>e.status===403);
  await assert.rejects(tasks.detail(member,studyId,otherTask.id),e=>e.status===403);
  assert.equal((await read(member)).linkedStudyId,studyId);
  assert.equal((await read(member,legacy.id)).counts.members,1);
  assert.equal((await capabilities()).canOpenDesignWorkspace,true);
  assert.equal((await capabilities()).canOpenMembers,true);
  const granted=await list();
  assert.equal(granted.length,2);
  for(const r of granted)assert.equal(r.links.design,'/pages/q02/?designWorkspace=1&studyGroupId='+id.group+'&researchProjectId='+r.executionProjectId);
  assert.equal((await read(member,legacy.id)).project.canOpenDesignWorkspace,true);
  await tx.studyGroupMembership.create({data:{...group,accountId:id.account,roleId:role.id}});
  assert.equal((await read(user)).project.canOpenDesignWorkspace,false);
  await tx.researchProjectMembership.create({data:{...group,accountId:id.account,researchProjectId:id.project}});
  assert.equal((await read(user)).project.canOpenDesignWorkspace,true);
  assert.equal((await studies.overview(user,studyId)).item.capabilities.canOpenDesignWorkspace,true);
  assert.equal((await read(user,legacy.id)).project.canOpenDesignWorkspace,false);
  await tx.permissionRole.update({where:{id:role.id},data:{buttonPermissions:['artifact.read']}});
  assert.equal((await capabilities()).canOpenDesignWorkspace,false);
  assert.equal((await capabilities()).canOpenMembers,true);
  assert((await list()).every(r=>!r.links.design));
  assert.equal((await read(member)).project.canOpenDesignWorkspace,false);
  await tx.permissionRole.update({where:{id:role.id},data:{menuPermissions:[]}});
  const metadata=await read(member);
  assert.equal(metadata.linkedStudyId,undefined);
  assert.equal(metadata.counts,undefined);
  assert.ok(!Object.hasOwn(metadata,'myTasks'));
  assert(!JSON.stringify(await list()).includes(studyId));
  await assert.rejects(studies.overview(member,studyId),e=>e.status===404);
  await tx.permissionRole.update({where:{id:role.id},data:{status:'disabled'}});
  assert.deepEqual(await list(),[]);
  await assert.rejects(read(member),e=>e.status===404);
  throw rollback;
 }),e=>e===rollback);
});
