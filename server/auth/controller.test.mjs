import test from 'node:test';
import assert from 'node:assert/strict';
import {createHubAuth} from './controller.mjs';

const decorator=()=>()=>{};
const require=()=>({Controller:decorator,Get:decorator,Post:decorator,Req:decorator,Res:decorator,Body:decorator,HttpCode:decorator,SetMetadata:decorator});
test('session reads wait for the elevated connection and still check revocation after acquisition',async()=>{
 const scope={product:'researchhub',deploymentId:'test',allowedTenantIds:['t']};
 const claims={hubDeployment:'test',hubSessionId:'rh-session-'+crypto.randomUUID(),accountId:'a',tenantId:'t',authVersion:1,exp:Math.floor(Date.now()/1000)+60};
 let revoked=false,calls=0;
 const tx={
  account:{findFirst:async()=>({id:'a',tenantId:'t',authVersion:1,status:'active',tenant:{status:'active'}})},
  auditLog:{findFirst:async()=>revoked?{id:'logout'}:null}
 };
 const elevated={$transaction:async(fn,options)=>{
  calls++;assert.deepEqual(options,{maxWait:8000});
  if(calls===2)revoked=true;
  if(calls===3)throw new Error('connection unavailable');
  return fn(tx);
 }};
 const {session}=createHubAuth({require,load:(_path,name)=>name==='AuthService'?class{}:async()=>{},jwt:{verifyAsync:async()=>claims},prisma:{elevated},scope,origin:'https://example.test'});
 assert.equal((await session.authenticate('test')).accountId,'a');
 await assert.rejects(session.authenticate('test'),{status:401});
 await assert.rejects(session.authenticate('test'),{status:503});
 assert.equal(calls,3);
});

test('public reader skips authentication only without credentials and still checks revocation',async()=>{
 const scope={product:'researchhub',deploymentId:'test',allowedTenantIds:['t']};
 const claims={hubDeployment:'test',hubSessionId:'rh-session-'+crypto.randomUUID(),accountId:'a',tenantId:'t',authVersion:1,exp:Math.floor(Date.now()/1000)+60};
 const response={setHeader:(key,value)=>assert.deepEqual([key,value],['Cache-Control','no-store'])};
 let verified=0,revoked=false;
 const tx={account:{findFirst:async()=>({id:'a',tenantId:'t',authVersion:1,status:'active',tenant:{status:'active'}})},auditLog:{findFirst:async()=>revoked?{id:'logout'}:null}};
 const {Controller}=createHubAuth({require:()=>({...require(),HttpException:class extends Error{constructor(d,status){super(d.code);this.status=status;}}}),
  load:(_p,name)=>name==='AuthService'?class{async me(p){return {accountId:p.accountId}}}:async()=>{},
  jwt:{verifyAsync:async()=>{verified++;return claims;}},prisma:{elevated:{$transaction:fn=>fn(tx)}},scope,cookieName:'session',origin:'https://example.test'});
 const controller=new Controller(),member={headers:{cookie:'session=test'}};
 assert.deepEqual(await controller.reader({headers:{}},response),{user:null});assert.equal(verified,0);
 assert.deepEqual(await controller.reader(member,response),{user:{accountId:'a',authVersion:1}});
 revoked=true;await assert.rejects(controller.reader(member,response),{status:401});assert.equal(verified,2);
});
