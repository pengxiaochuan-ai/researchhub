import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {createWp02Repository} from '../wp02/repository.mjs';
import {academicStatements,academicDeleteStatements} from '../../scripts/f03-academic-schema.mjs';
import {withAcademicFixture} from '../../scripts/f03-academic-delete-migration.mjs';
import {createAcademicContentService,mutationHash} from './service.mjs';import {bindAdmissionContext} from '../admission/service.mjs';import {registerTestAdmission} from '../admission/test-support.mjs';
async function withRollback(run){
 const rollback=new Error('ACADEMIC_TEST_ROLLBACK');
 try{
  await withAcademicFixture(async({tx,ids,lock})=>{
   const db=createWp02Repository({tenantId:ids.tenant,lockAuthorization:lock,transact:async fn=>{
    await tx.$executeRawUnsafe('SAVEPOINT academic_test');
    try{const value=await fn(tx);await tx.$executeRawUnsafe('RELEASE SAVEPOINT academic_test');return value;}
    catch(error){await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT academic_test');throw error;}
   }});
   await run({db,direct:fn=>fn(tx),runtime:{ids}});
   throw rollback;
  });
 }catch(error){if(error!==rollback)throw error;}
}
test('real synthetic PG rollback: schema, publications, strict scopes, resources, CAS, receipts, immutable history and raw RLS',async()=>withRollback(async({db,direct,runtime})=>{
 await direct(async tx=>{if(!(await tx.$queryRawUnsafe("SELECT to_regnamespace('rh_academic')::text AS name"))[0].name)for(const sql of academicStatements())await tx.$executeRawUnsafe(sql);});
 const tenantId=runtime.ids.tenant,account=await direct(tx=>tx.account.findUnique({where:{id:runtime.ids.admin},select:{id:true,authVersion:true}})),admin={accountId:account.id,tenantId,authVersion:account.authVersion};
 const ownerAccount=await direct(tx=>tx.account.findUnique({where:{id:runtime.ids.owner},select:{id:true,authVersion:true}})),owner={accountId:ownerAccount.id,tenantId,authVersion:ownerAccount.authVersion};
 const svc=createAcademicContentService({tenantId,transact:db.transaction,lockAuthorization:async()=>{}}),tag=randomUUID(),draft={title:'F03合成验收资讯 '+tag,body:'仅软件验证，不代表真实学术资讯。',source:'合成软件测试自建文本',rights:'仅本轮合成软件验证，非真实转载许可',audience:'public',resources:[{label:'合成仅成员资料',url:'https://example.org/f03-synthetic-member',rights:'仅合成成员软件验证',audience:'members'}]};
 const before=await svc.adminList(admin,{q:tag});
 if(!before.canDelete)await direct(async tx=>{for(const sql of academicDeleteStatements())await tx.$executeRawUnsafe(sql);});
 assert.equal((await svc.adminList(admin,{q:tag})).canDelete,true);
 const created=await svc.create(admin,{requestKey:'create-'+tag,draft}),id=created.content.id;assert.equal(created.content.status,'draft');
 await assert.rejects(svc.detail(null,id),e=>e.status===404);await assert.rejects(svc.adminDetail(owner,id),e=>e.status===403);
 const publish={requestKey:'publish-'+tag,baseRevision:1},proof={action:'publish',baseRevision:'1',requestHash:mutationHash('publish',id,publish)};
 assert.equal((await svc.operation(admin,id,publish.requestKey,proof)).state,'unsubmitted');const published=await svc.publish(admin,id,publish);assert.equal(published.content.status,'published');
 assert.deepEqual(await svc.publish(admin,id,publish),published);assert.equal((await svc.operation(admin,id,publish.requestKey,proof)).state,'committed');await assert.rejects(svc.operation(admin,id,publish.requestKey,{...proof,requestHash:'0'.repeat(64)}),e=>e.status===409);
 const publicItem=await svc.detail(null,id),memberItem=await svc.detail(owner,id);assert.deepEqual(publicItem.resources,[]);assert.equal(memberItem.resources.length,1);const key=memberItem.resources[0].key;
 const listed=await svc.list(null,{q:tag});assert.equal(listed.items.length,1);assert.equal(listed.items[0].id,id);assert.equal('body'in listed.items[0],false);assert.equal('resources'in listed.items[0],false);
 const event=await svc.create(admin,{requestKey:'event-'+tag,draft:{...draft,title:'F03合成回顾 '+tag,type:'event',resources:[],event:{startAt:'2026-11-01T01:00:00Z',endAt:'2026-11-01T02:00:00Z',speaker:'虚构角色，仅软件测试',mode:'offline',place:'虚构地点'}}});await svc.publish(admin,event.content.id,{requestKey:'event-publish-'+tag,baseRevision:1});
 const portal=await svc.list(null,{type:'event',order:'portal',limit:'3',q:tag});assert(portal.items.some(x=>x.id===event.content.id&&x.event.phase==='past'));
 const first=await svc.list(null,{q:tag,limit:'1'});assert(first.nextCursor);const second=await svc.list(null,{q:tag,limit:'1',cursor:first.nextCursor});assert.equal(second.items.length,1);assert.notEqual(first.items[0].id,second.items[0].id);assert.equal(second.nextCursor,null);await assert.rejects(svc.list(owner,{q:tag,limit:'1',cursor:first.nextCursor}),e=>e.code==='CONTENT_CURSOR_INVALID');
 await assert.rejects(svc.resource(null,id,key),e=>e.status===404);assert.equal((await svc.resource(owner,id,key)).url,draft.resources[0].url);
 const saved=await svc.save(admin,id,{requestKey:'save-'+tag,baseRevision:2,draft:{...draft,title:draft.title+' 新草稿'}});assert.equal((await svc.detail(null,id)).title,draft.title);
 await assert.rejects(svc.publish(admin,id,{requestKey:'stale-'+tag,baseRevision:2}),e=>e.status===409);await svc.publish(admin,id,{requestKey:'republish-'+tag,baseRevision:saved.content.revision});
 assert.equal((await svc.detail(null,id)).title,draft.title+' 新草稿');await assert.rejects(svc.resource(owner,id,key),e=>e.status===404);
 const latest=await svc.adminDetail(admin,id);await svc.withdraw(admin,id,{requestKey:'withdraw-'+tag,baseRevision:latest.revision,reason:'合成验收撤下'});await assert.rejects(svc.detail(null,id),e=>e.status===404);await assert.rejects(svc.detail(owner,id),e=>e.status===404);assert.equal((await svc.history(admin,id)).items.length,5);
 const erase={baseRevision:latest.revision+1,requestKey:'delete-'+tag};
 await assert.rejects(svc.remove(owner,id,erase),e=>e.status===403);
 const gone=await svc.remove(admin,id,erase);
 assert.equal(gone.content.status,'deleted');
 assert.equal((await svc.history(admin,id)).items[0].action,'delete');
 assert.deepEqual(await svc.remove(admin,id,erase),gone);
 assert.equal((await svc.operation(admin,id,erase.requestKey)).state,'committed');
 await assert.rejects(svc.adminDetail(admin,id),e=>e.status===404);
 await assert.rejects(svc.history(owner,id),e=>e.status===403);
 const deletedEvent=await svc.remove(admin,event.content.id,{baseRevision:2,requestKey:'delete-live-'+tag});
 assert.equal(deletedEvent.content.publishedVersionId,null);
 assert.equal((await svc.adminList(admin,{q:tag})).total,0);
 assert.equal((await svc.list(null,{q:tag})).items.length,0);
 assert.equal((await svc.list(owner,{q:tag})).items.length,0);
 await assert.rejects(svc.detail(null,event.content.id),e=>e.status===404);
 const empty=await svc.create(admin,{draft:{title:'合成测试 '+tag},requestKey:'empty-'+tag});
 await svc.remove(admin,empty.content.id,{baseRevision:1,requestKey:'delete-empty-'+tag});
 assert.equal((await svc.adminList(admin,{q:tag})).total,0);
 const pending=await direct(tx=>tx.account.create({data:{tenantId,username:'f03-pending-'+tag+'@example.test',passwordHash:'rollback-no-login',displayName:'合成待审反例',emailNormalized:'f03-pending-'+tag+'@example.test',emailVerifiedAt:new Date()}}));await db.transaction(tx=>registerTestAdmission(tx,pending,'f03-register-'+tag));await assert.rejects(svc.list({accountId:pending.id,tenantId,authVersion:pending.authVersion}),e=>e.code==='HUB_ADMISSION_REQUIRED');
 await assert.rejects(svc.list({...owner,tenantId:'other'}),e=>e.status===401);await assert.rejects(svc.adminDetail({...admin,authVersion:admin.authVersion+1},id),e=>e.status===401);
 await direct(async tx=>{await tx.$executeRawUnsafe('SAVEPOINT f03_rls');try{await bindAdmissionContext(tx,owner);await tx.$executeRawUnsafe('SET LOCAL ROLE aisci_app');assert.equal((await tx.$queryRawUnsafe('SELECT id FROM rh_academic.content WHERE id=$1',id)).length,0);}finally{await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT f03_rls');}});
 await direct(async tx=>{await bindAdmissionContext(tx,admin);await tx.$executeRawUnsafe('SAVEPOINT f03_immutable');try{await assert.rejects(tx.$executeRawUnsafe('UPDATE rh_academic.event SET reason=$1 WHERE content_id=$2','tamper',id));}finally{await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT f03_immutable');}});
 await direct(async tx=>{
  await bindAdmissionContext(tx,admin);
  await tx.$executeRawUnsafe('SET CONSTRAINTS ALL IMMEDIATE');
  // A pre-upgrade editor might still submit a version-matched save. Even with
  // a complete event and matching receipt the database must reject the write.
  await tx.$executeRawUnsafe('SAVEPOINT f03_terminal');
  try{
   await tx.$executeRawUnsafe('SET CONSTRAINTS ALL DEFERRED');
   await tx.$executeRawUnsafe('UPDATE rh_academic.content SET revision=revision+1 WHERE id=$1',id);
   await tx.$executeRawUnsafe(`INSERT INTO rh_academic.event
     (id,content_id,tenant_id,hub_key,actor_id,actor_auth_version,action,base_revision,revision,request_key,request_hash,result)
     SELECT $1,c.id,c.tenant_id,c.hub_key,$2,$3,'save',c.revision-1,c.revision,$4,repeat('0',64),
      jsonb_build_object('content',jsonb_build_object('id',c.id,'revision',c.revision,'status',c.status,'draft',c.draft,'publishedVersionId',null),
       'receipt',jsonb_build_object('contentId',c.id,'action','save','baseRevision',c.revision-1,'requestKey',$4::text,'requestHash',repeat('0',64)))
     FROM rh_academic.content c WHERE c.id=$5`,randomUUID(),admin.accountId,admin.authVersion,'legacy-'+tag,id);
   await assert.rejects(tx.$executeRawUnsafe('SET CONSTRAINTS ALL IMMEDIATE'),/academic deletion terminal/);
  }finally{await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT f03_terminal');}
 });
}));
