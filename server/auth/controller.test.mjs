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
