import test from 'node:test';
import assert from 'node:assert/strict';
import {historySearchInput,searchHubHistory} from './history-search.mjs';

const user={tenantId:'t',accountId:'a',authVersion:2,role:'researcher',studyGroupId:'g1',researchProjectId:'p1'};
const agentId='t-kb-research',contextKey='hub:lingshu-xinyu';
const row=(id,t,pinned=false)=>({id,title:id,updatedAt:new Date(t),pinned,contextKey,channel:'knowledge',messages:[{content:'问题 '+id}]});
const permissions=(role,keys)=>keys.every(k=>role.includes(k));
function fixture({admin=false}={}){
 const groups=['g1','g2','g3'],projects={g1:['p1','p4'],g2:['p2'],g3:['p3']};
 const rows={p1:[row('a',42),row('b',21)],p4:[],p2:[row('c',70),row('d',12,true)],p3:[row('other',999)]};
 const actor=admin?{...user,role:'tenant_admin'}:user;
 let current;
 const calls=[],db={
  $queryRaw:async()=>[{tenant:'t'}],$queryRawUnsafe:async sql=>sql.startsWith('SELECT status FROM rh_admission')?[{status:'approved'}]:[],
  $executeRawUnsafe:async(sql,...args)=>{assert.match(sql,/set_config/);current=args},
  account:{findFirst:async({where})=>{assert.equal(where.id,'a');assert.equal(where.tenantId,'t');assert.equal(where.authVersion,2);return{id:'a',role:actor.role,isTenantAdmin:admin}}},
  agentAccess:{findFirst:async({where})=>{assert.equal(where.agentId,agentId);return{id:'agent'}}},
  studyGroup:{findMany:async({where})=>{assert(admin);assert.equal(where.status,'active');return groups.map(id=>({id}))}},
  studyGroupMembership:{findMany:async({where})=>{assert.equal(where.status,'active');assert.equal(where.accountId,'a');assert.equal(where.role.status,'active');return groups.map(g=>({studyGroupId:g,role:{key:g,menuPermissions:['workbench'],buttonPermissions:g==='g3'?[]:['chat.use']}}))}},
  researchProject:{findMany:async({where})=>{assert(current.includes(where.studyGroupId));assert.equal(where.tenantId,'t');assert.equal(where.status,'active');if(!admin)assert.equal(where.memberships.some.accountId,'a');return projects[where.studyGroupId].map(id=>({id,memberships:[{roleKey:'member'}]}))}},
  session:{findMany:async args=>{
   const {where,select}=args;assert.equal(where.tenantId,'t');assert.equal(where.accountId,'a');assert.equal(where.channel,'knowledge');assert.equal(where.agentId,agentId);assert.equal(where.deletedAt,null);assert(current.includes(where.studyGroupId)&&current.includes(where.researchProjectId));
   calls.push(args);
   const scope=rows[where.researchProjectId].filter(r=>!where.id||where.id.in.includes(r.id));
   if(select.contextKey)return scope;
   return scope.map(({messages,...r})=>({...r,...select.messages&&{messages:[]}}));
  }},
  message:{findMany:async({where})=>[{role:'assistant',sessionId:where.sessionId,content:'研究资料',id:'m'}]},
  auditLog:{findMany:async({where})=>{assert.equal(where.accountId,'a');assert(current.includes(where.researchProjectId));return[]}}
 };
 const find=input=>searchHubHistory({user:actor,agentId,permissions,read:(_user,f)=>f(db),input,
   projectAnswers:async(actor,session,messages)=>{
    assert(rows[actor.researchProjectId].some(s=>s.id===session.id));return messages.map(m=>({...m,meta:{sourceStatus:session.id==='c'?'current':'restricted'}}))
   }});
 return{db,calls,find,rows,actor};
}
test('accept only paired scopes and bounded literal searches, never actor overrides',()=>{
 for(const input of [null,[],{keyword:'ab\0c'},{keyword:'z'.repeat(101)},{keyword:0},{tenantId:'x'},{accountId:'x'},{limit:51},{page:-1},{page:1.5},{limit:'10'},{studyGroupId:'g'},{researchProjectId:'p'},{studyGroupId:'',researchProjectId:'p'}])assert.throws(()=>historySearchInput(input),{status:400});
 assert.equal(historySearchInput({keyword:'  中医  '}).keyword,'中医');
});
test('global pagination, original scope projection and group permission checks',async()=>{
 const {find,calls}=fixture();
 const first=await find({limit:2});
 assert.deepEqual(first.items.map(x=>[x.id,x.studyGroupId,x.researchProjectId]),[['d','g2','p2'],['c','g2','p2']]);
 assert(first.hasMore);const next=await find({limit:2,page:2});
 assert.deepEqual(next.items.map(x=>x.id),['a','b']);assert.equal(next.hasMore,false);
 assert(!calls.some(c=>c.where.studyGroupId==='g3'));
 assert(!JSON.stringify(next).includes('contextKey'));
});
test('tenant admin still only reads own records and a stale or mismatched project filter cannot widen scope',async()=>{
 const {find}=fixture({admin:true});
 assert.deepEqual((await find({studyGroupId:'g3',researchProjectId:'p3'})).items.map(x=>x.id),['other']);
 for(const arg of [{studyGroupId:'g1',researchProjectId:'p2'},{studyGroupId:'g3',researchProjectId:'p3'}])await assert.rejects(()=>fixture().find(arg),{status:403});
});
test('literal search only counts visible answers in result and pagination sentinel',async()=>{
 const {find,calls}=fixture();
 const r=await find({keyword:'研究资料',limit:1});
 assert.deepEqual(r.items.map(i=>i.id),['c']);assert(!r.hasMore);
 await find({keyword:'%_\\'});
 const pattern=calls.findLast(c=>c.where.AND);
 assert(JSON.stringify(pattern.where).includes(JSON.stringify('\\%\\_\\\\')));
});
test('revocation or forged actor denies history',async()=>{
 const {find,db}=fixture();
 db.agentAccess.findFirst=async()=>null;
 await assert.rejects(()=>find({}));
});
test('keyword delivery rechecks permission before disclosing a match',async()=>{
 const {db,actor}=fixture();
 await assert.rejects(searchHubHistory({user:actor,agentId,input:{keyword:'研究资料'},permissions,
  read:(_user,f)=>f(db),projectAnswers:async(_user,_session,answers)=>{
   db.researchProject.findMany=async()=>[];
   return answers.map(m=>({...m,meta:{sourceStatus:'current'}}));
  }}),{status:403});
});
test('route metadata requires current study and workbench chat, with no-store and no writes',async()=>{
 const {runtimeDependencies}=await import('../research-runtime/dependencies.mjs');
 const {createRuntimeChatController}=await import('../research-runtime/chat.mjs');
 const {require,load}=runtimeDependencies();
 const {db,actor}=fixture();
 let ready=0,answerCalls=0;
 const chat={agentId,requireReady:async u=>{assert.equal(u,actor);ready++},read:(_user,f)=>f(db),
  projectHub:async(u,s,messages)=>{
   assert.equal(u.researchProjectId,['c','d'].includes(s.id)?'p2':'p1');
   answerCalls++;
   return messages.map(m=>({...m,meta:{sourceStatus:s.id==='a'?'snapshot':'restricted'}}));
  }};
 const C=createRuntimeChatController({require,load,getChat:()=>chat,getQueue:()=>assert.fail('a read must not enqueue')});
 const method=C.prototype.searchHistory;
 assert.equal(Reflect.getMetadata('path',method),'sessions/hub-source/history/search');
 assert.equal(Reflect.getMetadata('method',method),require('@nestjs/common').RequestMethod.POST);
 assert.equal(Reflect.getMetadata('__httpCode__',method),200);
 for(const key of ['requireStudyGroup','requireResearchProject'])assert.equal(Reflect.getMetadata(key,method),true);
 assert.deepEqual(Reflect.getMetadata('studyGroupPermissions',method),['chat.use']);
 assert.deepEqual(Reflect.getMetadata('studyGroupMenuPermissions',method),['workbench']);
 const headers=new Map(),req={user:actor,res:{setHeader:(k,v)=>headers.set(k,v)}};
 const controller=new C();
 const result=await controller.searchHistory(req,{keyword:'研究资料'});
 assert.equal(headers.get('Cache-Control'),'no-store');
 assert.deepEqual(result.items.map(x=>x.id),['a']);assert.equal(ready,1);assert.equal(answerCalls,4);
 assert.deepEqual(Object.keys(result.items[0]).sort(),'id title manuallyNamed pinned updatedAt hasPrompt kind studyGroupId researchProjectId'.split(' ').sort());
 await assert.rejects(()=>controller.searchHistory(req,{keyword:'abc',accountId:'other'}),e=>e.getStatus()===400);
 await assert.rejects(()=>controller.searchHistory(req,{studyGroupId:'g1',researchProjectId:'p2'}),e=>e.getStatus()===403);
});

test('invalid private history does not hide other scoped sessions or mismatch answer ownership',async()=>{
 const {rows,find}=fixture();
 rows.p2.unshift({...row('broken',122),contextKey:'hub-private:v1:another:legacy',title:'forbidden'});
 const result=await find({limit:3});
 assert.deepEqual(result.items.map(item=>item.id),['d','c']);
 assert.equal(result.unavailable,true);assert.equal(result.hasMore,true);
 assert(!JSON.stringify(result).includes('forbidden'));
 assert.deepEqual((await find({limit:3,page:2})).items.map(item=>item.id),['a','b']);
 assert.deepEqual((await find({keyword:'研究资料'})).items.map(item=>item.id),['c']);
});
