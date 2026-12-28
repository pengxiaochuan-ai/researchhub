import test from 'node:test';
import assert from 'node:assert/strict';
import {createProtocolReviewQueue} from './review-queue.mjs';
const user={accountId:'a',tenantId:'t',authVersion:1};
const row=(id)=>({id,title:'方案'+id,versionNumber:1,status:'pending_review',updatedAt:new Date('2026-11-11T00:00:00Z')});
function fixture({admin=true,denied=[],feature=true,protocols={s1:[row('p1'),row('p2')],s2:[row('p3')]},studies=['s1','s2']}={}){
 const reads=[];
 const service={directory:async(_u,q)=>{const index=q.cursor?Number(q.cursor):0;return {items:studies[index]?[{studyId:studies[index]}]:[],nextCursor:index+1<studies.length?String(index+1):null};},withResearchStudyTransaction:async(_u,id,_op,fn)=>{
  if(denied.includes(id))throw Object.assign(Error('invisible'),{status:404});
  const tx={tenantFeatureEntitlement:{findFirst:async()=>feature?{}:null},account:{findFirst:async()=>({tenantId:'t',role:admin?'tenant_admin':'researcher',isTenantAdmin:admin})},researchProjectMembership:{findFirst:async()=>null},studyGroupMembership:{findFirst:async()=>null},researchProject:{findFirst:async()=>({name:'研究'+id})},studyProtocolVersion:{findMany:async q=>{reads.push({id,q});return (protocols[id]??[]).filter(p=>!q.where.id||p.id>q.where.id.gt).slice(0,q.take);}}};
  return fn(tx,{tenantId:'t',studyGroupId:'g',executionProjectId:'e-'+id,studyId:id});
 }};
 return {queue:createProtocolReviewQueue({studies:service}),reads,service};
}
test('review prefetch reads a batch once while v1 cursors resume within a Study and never skip buffered studies',async()=>{
 const f=fixture(),calls=[];f.service.reviewDirectory=async(_u,q)=>{calls.push(q);const index=q.cursor?Number(q.cursor):0,ids=['s1','s2'].slice(index);return{items:ids.map((studyId,i)=>({studyId,reviewCursor:index+i+1<2?String(index+i+1):null})),nextCursor:null};};
 const a=await f.queue.list(user,{limit:'1'}),b=await f.queue.list(user,{limit:'1',cursor:a.nextCursor}),c=await f.queue.list(user,{limit:'1',cursor:b.nextCursor});assert.deepEqual([a,b,c].flatMap(x=>x.items.map(y=>y.protocol.id)),['p1','p2','p3']);assert.equal(c.nextCursor,null);assert.equal(calls[0].limit,'25');assert.equal(calls.length,2);
});
test('prefetched directory uses one discovery for many empty studies, still bounds scans at25 and rechecks visibility',async()=>{
 const ids=Array.from({length:26},(_,i)=>'s'+i),f=fixture({studies:ids,protocols:{s25:[row('last')]}});let calls=0;f.service.directory=()=>{throw Error('PER_STUDY_DIRECTORY_SCAN');};f.service.reviewDirectory=async(_u,q)=>{calls++;const index=Number(q.cursor??0),selected=ids.slice(index,index+Number(q.limit));return{items:selected.map((studyId,i)=>({studyId,reviewCursor:index+i+1<ids.length?String(index+i+1):null})),nextCursor:index+selected.length<ids.length?String(index+selected.length):null};};
 const a=await f.queue.list(user,{});assert.equal(a.items.length,0);assert(a.nextCursor);assert.equal(calls,1);const b=await f.queue.list(user,{cursor:a.nextCursor});assert.equal(b.items[0].protocol.id,'last');assert.equal(b.nextCursor,null);assert.equal(calls,2);
});
test('pending queue paginates within the same Study without dropping remaining versions',async()=>{const f=fixture();const a=await f.queue.list(user,{limit:'1'}),b=await f.queue.list(user,{limit:'1',cursor:a.nextCursor}),c=await f.queue.list(user,{limit:'1',cursor:b.nextCursor});assert.deepEqual([a,b,c].flatMap(x=>x.items.map(y=>y.protocol.id)),['p1','p2','p3']);assert.equal(c.nextCursor,null);assert.equal(a.items[0].href,'/pages/s07/?formalPreparation=1&studyId=s1&protocolId=p1');});
test('Hub owner visibility alone does not yield an approval queue item',async()=>{const f=fixture({admin:false});const result=await f.queue.list(user,{});assert.deepEqual(result,{items:[],nextCursor:null});assert.equal(f.reads.length,0);});
test('an inaccessible Study is skipped while other current authorized work remains',async()=>{const f=fixture({denied:['s1']});const result=await f.queue.list(user,{});assert.deepEqual(result.items.map(x=>x.protocol.id),['p3']);assert.equal(result.nextCursor,null);});
test('cursor cannot move to another account tenant auth version or query',async()=>{const f=fixture();const a=await f.queue.list(user,{limit:'1'});for(const actor of [{...user,accountId:'b'},{...user,tenantId:'u'},{...user,authVersion:2}])await assert.rejects(f.queue.list(actor,{cursor:a.nextCursor}),e=>e.status===400);await assert.rejects(f.queue.list(user,{status:'approved'}),e=>e.status===400);await assert.rejects(f.queue.list(user,{tenantId:'u'}),e=>e.status===400);});
test('feature outage is explicit and is not an empty successful queue',async()=>{const f=fixture({feature:false});await assert.rejects(f.queue.list(user,{}),e=>e.status===403&&e.code==='FEATURE_NOT_ENABLED');});
test('bounded empty scan retains a continuation rather than declaring no work',async()=>{const studies=Array.from({length:26},(_,i)=>'s'+i);const f=fixture({studies,protocols:{s25:[row('last')]}});const a=await f.queue.list(user,{});assert.equal(a.items.length,0);assert(a.nextCursor);const b=await f.queue.list(user,{cursor:a.nextCursor});assert.equal(b.items[0].protocol.id,'last');assert.equal(b.nextCursor,null);});
test('queued access is rechecked after a prior successful page',async()=>{const denied=[];const f=fixture({denied});const a=await f.queue.list(user,{limit:'1'});denied.push('s1');const b=await f.queue.list(user,{limit:'1',cursor:a.nextCursor});assert.deepEqual(b.items.map(x=>x.protocol.id),['p3']);});

function workbenchFixture({actor={...user,isTenantAdmin:true,role:'tenant_admin'},manager=false,enabled=true,ids,protocols,denied=[]}){
 const f=fixture({studies:ids,protocols,denied}),calls=[],probes=[],contexts=[];
 let scope;
 const tx={
  $executeRaw:async(_s,...values)=>{scope=values.slice(-2);contexts.push(scope);},
  tenantFeatureEntitlement:{findFirst:async()=>enabled?{}:null},
  researchProjectMembership:{findFirst:async()=>({status:'active',roleKey:manager?'project_manager':'member'})},
  studyGroupMembership:{findFirst:async()=>({status:'active',role:{tenantId:'t',status:'active',menuPermissions:['workbench'],buttonPermissions:['study.configure']}})},
  studyProtocolVersion:{findFirst:async({where,select})=>{
   assert.deepEqual(scope,[where.studyGroupId,where.researchProjectId]);
   assert.equal(where.tenantId,actor.tenantId);assert.equal(where.status,'pending_review');
   assert.equal(where.acceptanceFixture,false);assert.deepEqual(select,{id:true});
   const key=where.researchProjectId.slice(2);probes.push(key);
   return protocols[key]?.[0]??null;
  }}
 };
 f.service.reviewDirectory=async(_u,q,prepare)=>{
  const start=Number(q.cursor??0);calls.push(q);
  const items=ids.slice(start,start+Number(q.limit)).map((studyId,i)=>({studyId,studyGroupId:'g'+(i%2),executionProjectId:'e-'+studyId,reviewCursor:start+i+1<ids.length?String(start+i+1):null}));
  await prepare(tx,actor,items);
  return {items,nextCursor:items.at(-1)?.reviewCursor??null};
 };
 return {...f,calls,contexts,probes,list:q=>f.queue.list(actor,{view:'workbench',limit:'5',...q})};
}
test('workbench scans scoped candidates once, still rechecks revocation and resumes across 100 positions',async()=>{
 const ids=Array.from({length:103},(_,i)=>'s'+i),protocols={s46:[row('removed')],s74:[row('visible')],s102:[row('last')]};
 const f=workbenchFixture({ids,protocols,denied:['s46']});
 const a=await f.list();
 assert.deepEqual(a.items.map(i=>i.protocol.id),['visible']);assert(a.nextCursor);
 assert.equal(f.probes.length,100);assert.equal(f.calls.length,1);assert.equal(f.reads.length,1);
 const b=await f.list({cursor:a.nextCursor});
 assert.deepEqual(b.items.map(i=>i.protocol.id),['last']);assert.equal(b.nextCursor,null);
 assert.equal(f.contexts.length,103);assert.equal(f.calls[1].cursor,'100');
 assert(!JSON.stringify([a,b]).includes('reviewEmpty'));
});
test('workbench keeps unconsumed studies and versions when filling a page from one study',async()=>{
 const f=workbenchFixture({ids:['s1','s2','s3'],protocols:{s1:[row('a'),row('b')],s3:[row('c')]}});
 const a=await f.list({limit:'1'});
 assert.deepEqual(f.probes,['s1']);
 const b=await f.list({limit:'1',cursor:a.nextCursor});
 const c=await f.list({limit:'1',cursor:b.nextCursor});
 assert.deepEqual([a,b,c].flatMap(x=>x.items.map(y=>y.protocol.id)),['a','b','c']);
 assert.equal(c.nextCursor,null);
});
test('workbench verifies tenant feature before empty results, rejects invalid views and avoids unauthorized probes',async()=>{
 const data={ids:['s1'],protocols:{s1:[row('p1')]}};
 const denied=workbenchFixture({...data,enabled:false});
 await assert.rejects(denied.list(),e=>e.status===403&&e.code==='FEATURE_NOT_ENABLED');
 await assert.rejects(denied.list({view:'other'}),e=>e.status===400);
 assert.deepEqual(denied.probes,[]);
 const actor={...user,isTenantAdmin:false,role:'researcher'};
 const ordinary=workbenchFixture({...data,actor});
 assert.deepEqual(await ordinary.list(),{items:[],nextCursor:null});assert.deepEqual(ordinary.probes,[]);
 const manager=workbenchFixture({...data,actor,manager:true});
 assert.equal((await manager.list()).items[0].protocol.id,'p1');
});
