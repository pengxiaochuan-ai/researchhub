import test from 'node:test';
import assert from 'node:assert/strict';
import {readOverview} from '../server/research-studies/overview-refresh.mjs';
import {createPlatformAuth} from '../src/platform-auth.js';
import {resolveStudyIdentityScope} from '../src/study-identity-scope.js';
import {beginOverviewRead,overviewFetch,verifyOverview} from '../src/study-overview-read.js';

const user={accountId:'one',tenantId:'tenant',authVersion:2,username:'user',studyGroups:[]};
const route='/pages/s01/?researchStudy=1&studyId=S',scope={studyId:'S',routeKey:route};
const url='/api/research-studies/S',actor={id:'one',authVersion:2};
const item={study:{id:'S',status:'active',studyGroupId:'G',executionProjectId:'P'},capabilities:{canRead:true},myTasks:[]};
const service={overview:async()=>({item})};
const read=(tag,who=user,svc=service)=>readOverview(svc,who,'S',tag);

test('unchanged response follows fresh authorization, changes to sources or viewer force a full result',async()=>{
 assert.deepEqual(await read(undefined),{item});
 const data=await read('full'),prior=verifyOverview(data,actor,route,'S');
 const same=await read(data.revision);
 assert.deepEqual(Object.keys(same).sort(),['revision','unchanged','viewer']);
 assert.equal(verifyOverview(same,actor,route,'S',prior),prior);
 for(const changes of [{tenantId:'other'},{authVersion:3},{accountId:'other'}]){
  const newer=await read(data.revision,{...user,...changes});
  assert.equal(newer.item,item);assert.notEqual(newer.revision,data.revision);
 }
 const change=await read(data.revision,user,{overview:async()=>({item:{...item,myTasks:[{id:'T'}]}})});
 assert.notEqual(change.revision,data.revision);
 for(const status of [401,403,404,503]){
  const denied=Object.assign(Error('denied'),{status});
  await assert.rejects(read(data.revision,user,{overview:async()=>{throw denied;}}),{status});
 }
});
test('a version confirmation cannot seed another study, URL, account or stale session',async()=>{
 const data=await read('full'),prior=verifyOverview(data,actor,route,'S'),same=await read(data.revision);
 for(const previous of [null,{...prior,url:'/other'},{...prior,route:route+'x'},{...prior,revision:'a'.repeat(64)}]){
  assert.throws(()=>verifyOverview(same,actor,route,'S',previous));
 }
 for(const next of [{...actor,id:'other'},{...actor,authVersion:3}]){
  assert.throws(()=>verifyOverview(same,next,route,'S',prior));
  assert.throws(()=>verifyOverview(data,next,route,'S'));
 }
 for(const bad of [{capabilities:{}},{study:{...item.study,id:'A'}},{study:{...item.study,status:'closed'}}]){
  assert.throws(()=>verifyOverview({...data,item:{...item,...bad}},actor,route,'S'));
 }
});
test('identity and S01 consume one response, independent bodies, no data in identity events',async t=>{
 const data=await read('full'),events=[],calls=[];
 t.mock.method(globalThis,'fetch',async(path,init)=>{
  calls.push([path,init.headers['X-Study-Overview']]);return Response.json(data);
 });
 let body;
 const auth=createPlatformAuth({client:{me:async()=>user},beginScopeRead:beginOverviewRead,readScope:()=>scope,
  resolveScope:resolveStudyIdentityScope,setUser:next=>{
   events.push(next);
   if(next.overviewTicket&&!body)body=overviewFetch(next,route,null,url,{method:'GET'}).then(r=>r.json());
  }});
 await auth.refresh();
 assert.equal(events.at(-1).roleName,'已登录 · 当前研究访问已核对');
 assert.doesNotMatch(JSON.stringify(events),/myTasks|executionProjectId|capabilities/);
 assert.deepEqual(await body,data);
 assert.deepEqual(calls,[[url,'full']]);
 const previous=verifyOverview(await body,actor,route,'S');
 await overviewFetch(events.at(-1),route,previous,url,{method:'GET'});
 assert.deepEqual(calls[1],[url,data.revision]);auth.dispose();
});
test('active tickets are single use and bound to viewer version, actor, URL and endpoint',async t=>{
 assert.equal(beginOverviewRead(user,{...scope,routeKey:'/pages/s03/?studyId=S'}),null);
 let n=0;
 t.mock.method(globalThis,'fetch',async()=>Response.json({n:++n}));
 for(const [who,key,path] of [[actor,route+'x',url],[actor,route,url+'x'],[{...actor,id:'two'},route,url],[{...actor,authVersion:3},route,url]]){
  const {ticket,fetchImpl}=beginOverviewRead(user,scope);
  const base=fetchImpl(url,{});
  const other=overviewFetch({...who,overviewTicket:ticket},key,null,path,{});
  const first=overviewFetch({...actor,overviewTicket:ticket},route,null,url,{});
  const second=overviewFetch({...actor,overviewTicket:ticket},route,null,url,{});
  const row=await (await first).json();
  assert.deepEqual(await (await base).json(),row);
  assert.notDeepEqual(await (await other).json(),row);
  assert.notDeepEqual(await (await second).json(),row);
 }
});
