import test from 'node:test';
import assert from 'node:assert/strict';
import {createResearchStudiesService} from './commands.mjs';
const principal={tenantId:'tenant-a',accountId:'account-a',authVersion:0};
function setup(){
 const group={id:'group-a',tenantId:'tenant-a',status:'active',name:'研究组'},project={id:'project-a',tenantId:'tenant-a',studyGroupId:'group-a',status:'active',name:'已授权研究'};
 const membership={tenantId:'tenant-a',studyGroupId:'group-a',status:'active',role:{tenantId:'tenant-a',status:'active',menuPermissions:['knowledge','workbench','artifacts'],buttonPermissions:['chat.use','artifact.read']}};
 const member={tenantId:'tenant-a',studyGroupId:'group-a',researchProjectId:'project-a',status:'active'};
 const row={group_id:group.id,execution_id:project.id,legacy_read:true,project_member:true};
 const counts=[],taskQueries=[];
 const count=async({where})=>{
  assert.deepEqual([where.tenantId,where.studyGroupId,where.researchProjectId],['tenant-a','group-a','project-a']);
  counts.push(where);
  return counts.length;
 };
 const tx={
  $queryRaw:async(strings,...values)=>{
   assert.match(strings.join(''),/FROM projected WHERE .*execution_id=/);
   assert(values.includes(project.id));
   return[{total:1,permissions:membership.role,items:[row]}];
  },
  subject:{count},studyTask:{count,findMany:async input=>{taskQueries.push(input);return [{id:'t1',name:null,taskType:'复核',status:'blocked',dueAt:null}];}},studyProtocolVersion:{count},
  $queryRawUnsafe:async sql=>{
  if(sql.startsWith('SELECT set_config('))return [];
  if(sql.startsWith('SELECT status FROM rh_admission.application'))return [{status:'approved'}];
  throw Error('unexpected query');
 },account:{findFirst:async q=>q.select?{displayName:'本人',tenant:{name:'机构'}}:{id:'account-a',tenantId:'tenant-a',status:'active',authVersion:0,role:'researcher',isTenantAdmin:false,tenant:{status:'active'}}},studyGroup:{findFirst:async()=>group},researchProject:{findFirst:async()=>project},studyGroupMembership:{findFirst:async()=>membership},researchProjectMembership:{findFirst:async()=>member,count},$executeRaw:async()=>1};
 const service=createResearchStudiesService({prisma:{withTenantTransaction:async(_t,_g,_p,fn)=>fn(tx)},scope:{product:'researchhub',allowedTenantIds:['tenant-a']},lockAuthorization:async()=>{},createResearchProject:async()=>{throw Error('not a write test');}});return{service,group,project,membership,member,row,counts,taskQueries};
}
test('read-only legacy permissions do not imply design access',async()=>{
 const{service}=setup();assert.equal((await service.executionDetail(principal,'project-a',{studyGroupId:'group-a'})).project.canOpenDesignWorkspace,false);
});
test('design permissions require every plan permission, group role and actual project membership',async()=>{
 const {service,membership,row}=setup();
 const check=async()=> (await service.executionDetail(principal,'project-a',{studyGroupId:'group-a'})).project.canOpenDesignWorkspace;
 const menus=['workbench','knowledge','artifacts'],buttons=['chat.use','artifact.create','artifact.edit','artifact.read'];
 Object.assign(membership.role,{menuPermissions:menus,buttonPermissions:buttons});
 assert.equal(await check(),true);
 for(const key of menus){
  membership.role.menuPermissions=menus.filter(k=>k!==key);
  assert.equal(await check(),false);
 }
 membership.role.menuPermissions=menus;
 for(const key of buttons){
  membership.role.buttonPermissions=buttons.filter(k=>k!==key);
  assert.equal(await check(),false);
 }
 membership.role.buttonPermissions='*';
 assert.equal(await check(),false);
 membership.role.buttonPermissions=['*'];
 assert.equal(await check(),true);
 row.project_member=false;
 assert.equal(await check(),false);
});
test('legacy execution opens only the authorized matching study and never counts redirected data',async()=>{
 const {service,membership,row,counts,taskQueries}=setup();
 Object.assign(row,{intent_read:true,study_read:true,study_id:'study-a'});
 membership.role.buttonPermissions.push('artifact.create','artifact.edit');
 const read=()=>service.executionDetail(principal,'project-a',{studyGroupId:'group-a'});
 const response=await read();
 assert.equal(response.linkedStudyId,'study-a');
 assert.equal(response.project.canOpenDesignWorkspace,true);
 assert.equal(response.counts,undefined);
 assert.ok(!Object.hasOwn(response,'myTasks'));
 assert.equal(taskQueries.length,0);
 assert.equal(counts.length,0);
 row.execution_id='project-other';
 await assert.rejects(read(),e=>e.status===404);
 row.execution_id='project-a';row.group_id='group-other';
 await assert.rejects(read(),e=>e.status===404);
 row.group_id='group-a';row.legacy_read=false;
 await assert.rejects(read(),e=>e.status===404);
});
test('legacy counts require workbench access and never expose a hidden binding',async()=>{
 const {service,row,membership,member,counts,taskQueries}=setup();
 const read=()=>service.executionDetail(principal,'project-a',{studyGroupId:'group-a'});
 const result=await read();
 assert.deepEqual(result.counts,{subjects:1,members:2,tasks:3,protocols:4});
 assert.deepEqual(result.myTasks,[{id:'t1',title:'复核',status:'blocked',dueAt:null}]);
 assert.equal(taskQueries[0].where.assigneeAccountId,principal.accountId);
 assert.equal(taskQueries[0].where.researchProjectId,'project-a');
 assert.equal(counts[0].deletedAt,null);
 assert.equal(counts[1].status,'active');
 assert.equal(counts[3].acceptanceFixture,false);
 Object.assign(row,{intent_read:true,study_read:false,study_id:'hidden-study'});
 membership.role.menuPermissions=[];
 const restricted=await read();
 assert.equal(restricted.counts,undefined);
 assert.ok(!Object.hasOwn(restricted,'myTasks'));
 assert.equal(taskQueries.length,1);
 assert.equal(counts.length,4);
 assert.equal(restricted.project.canReadTasks,false);
 assert(!JSON.stringify(restricted).includes('hidden-study'));
 member.status='disabled';
 await assert.rejects(read(),e=>e.status===404);
});
