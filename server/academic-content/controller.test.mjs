import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAcademicContentControllers} from './controller.mjs';
function nest(){const routes=[],metadata=[];class HttpException extends Error{constructor(body,status){super(body.message);this.status=status;this.body=body;}}const noop=()=>()=>{};const api={HttpException,Controller:prefix=>Class=>{Class.prefix=prefix;},SetMetadata:(key,value)=>(proto,name)=>metadata.push({proto,name,key,value}),Get:path=>(proto,name)=>routes.push({proto,name,path,verb:'GET'}),Post:path=>(proto,name)=>routes.push({proto,name,path,verb:'POST'}),Patch:path=>(proto,name)=>routes.push({proto,name,path,verb:'PATCH'}),Req:noop,Res:noop,Body:noop,Param:noop,Query:noop,HttpCode:noop};return{require:()=>api,routes,metadata};}
test('only fixed public controller bypasses authentication and never uses a supplied principal',async()=>{
 const n=nest(),seen=[],service={hubKey:'lingshu-xinyu',list:async(p,q)=>{seen.push(p);return{items:[],nextCursor:null};},resource:async(p)=>{seen.push(p);return{url:'https://example.org/source'};}};
 const [Public,Member,Admin]=createAcademicContentControllers({...n,service,origin:'https://hub.example'});
 assert.equal(Public.prefix,'public/hubs/:hubKey/academic-content');assert.equal(Member.prefix,'hubs/:hubKey/academic-content');assert.equal(Admin.prefix,'hubs/:hubKey/content-management');
 const res={setHeader(){},redirect(code,url){this.destination={code,url};}};
 await new Public().list({method:'GET',user:{accountId:'admin'}},res,'lingshu-xinyu',{});assert.deepEqual(seen,[null]);
 await assert.rejects(new Public().list({method:'GET'},res,'other',{}),e=>e.status===404);
 await assert.rejects(new Member().list({method:'GET'},res,'lingshu-xinyu',{}),e=>e.status===401);
 for(const record of n.metadata.filter(x=>x.key==='isPublic'&&x.value))assert.equal(record.proto,Public.prototype);
 await new Public().resource({method:'GET'},res,'lingshu-xinyu','content','key',{});assert.deepEqual(res.destination,{code:302,url:'https://example.org/source'});
});
test('management mutation keeps same-origin JSON and refuses query/body ambiguity',async()=>{
 const n=nest();let calls=0;const service={hubKey:'lingshu-xinyu',create:async()=>{calls++;return{};}};const [,,Admin]=createAcademicContentControllers({...n,service,origin:'https://hub.example'}),res={setHeader(){}};
 const req={method:'POST',headers:{origin:'https://other.example','content-type':'application/json'},query:{},user:{accountId:'admin'}};
 await assert.rejects(new Admin().create(req,res,'lingshu-xinyu',{}),e=>e.status===403);assert.equal(calls,0);
 await assert.rejects(new Admin().create({...req,headers:{origin:'https://hub.example','content-type':'application/json'},query:{draft:'true'}},res,'lingshu-xinyu',{}),e=>e.status===400);assert.equal(calls,0);
});
test('only authenticated same-origin management POST may invoke the administrator deletion service',async()=>{
 const n=nest(),calls=[],service={hubKey:'lingshu-xinyu',remove:async(...args)=>{
  calls.push(args);
  if(args[0].accountId!=='admin')throw Object.assign(Error('没有内容管理权限。'),{status:403,code:'CONTENT_ADMIN_REQUIRED'});
  return {content:{id:args[1],status:'deleted'}};
 }};
 const [,,Admin]=createAcademicContentControllers({...n,service,origin:'https://hub.example'});
 const routes=n.routes.filter(r=>r.path.includes('deletions'));
 assert.equal(routes.length,1);
 assert.deepEqual(routes[0],{proto:Admin.prototype,name:'remove',verb:'POST',path:':id/deletions'});
 assert(!n.metadata.some(r=>r.proto===Admin.prototype&&r.key==='isPublic'));
 const user={accountId:'admin'},headers={origin:'https://hub.example','content-type':'application/json'},req={user,headers,method:'POST'};
 const body={requestKey:'delete-123',baseRevision:2},res={setHeader(){}};
 const call=(patch={},hub=service.hubKey)=>new Admin().remove({...req,...patch},res,hub,'one',body);
 await assert.rejects(call({user:null}),{status:401});
 await assert.rejects(call({},'other'),{status:404});
 await assert.rejects(call({headers:{...headers,origin:'https://other.example'}}),{status:403});
 await assert.rejects(call({query:{baseRevision:1}}),{status:400});
 assert.equal(calls.length,0);
 await assert.rejects(call({user:{accountId:'member'}}),{status:403});
 assert.equal((await call()).content.status,'deleted');
 assert.deepEqual(calls.at(-1),[user,'one',body]);
});
