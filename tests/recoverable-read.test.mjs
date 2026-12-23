import test from 'node:test';
import assert from 'node:assert/strict';
import {createAuthClient} from '../src/auth-session.js';
import {createAdmissionClient} from '../src/admission-session.js';
import {createResearchProjectsClient} from '../src/research-projects-session.js';
import {safeAuthenticatedReturnTo} from '../src/route-context.js';
import {safeSessionReturn} from '../src/session-lifecycle.js';
import {recoverableRead} from '../src/recoverable-read.js';

const profile={accountId:'one',tenantId:'test',username:'owner',displayName:'合成研究人员',studyGroups:[]};
const config='/research-studies/s/configuration';
const release='/research-studies/s/protocols/p/release';

test('configuration return is strict and remains intact through both login checks',()=>{
 const path='/pages/s11/?formalPreparation=1&studyId=study&protocolId=p';
 for(const safe of [safeSessionReturn,safeAuthenticatedReturnTo]){
  assert.equal(safe(path),path);
  for(const extra of ['#fragment','&studyId=two','&members=1','&returnTo=elsewhere','&invitationId=other'])
   assert.equal(safe(path+extra),'/pages/p01/');
 }
});
test('session profile retries a dropped connection once, within the read budget',async()=>{
 let attempts=0;
 const auth=createAuthClient({tenantSlug:'test',fetchImpl:async (_,options)=>{
  assert.equal(options.method,'GET');
  if(++attempts===1)throw new TypeError('socket');
  return Response.json(profile);
 }});
 assert.deepEqual(await auth.me(),profile);
 assert.equal(attempts,2);
});
test('no retry for a denied, rate limited or explicitly deferred read',async()=>{
 for(const status of [401,403,404,409,429,503]){
  let attempts=0;
  const response=await recoverableRead(async()=>{attempts++;return Response.json({},{status,headers:status===503?{'Retry-After':'1'}:{}});},'/api/auth/me',{method:'GET'},15000);
  assert.equal(response.status,status);assert.equal(attempts,1);
 }
});
test('only the two research reads recover, not a receipt or a save',async()=>{
 for(const path of [config,release,'/research-studies/s/protocols/receipts/a']){
  let attempts=0;
  const client=createResearchProjectsClient({fetchImpl:async()=>{
   attempts++;return Response.json({},{status:503});
  }});
  await assert.rejects(client.request(path),{status:503});
  assert.equal(attempts,path.includes('receipts')?1:2);
  attempts=0;
  await assert.rejects(client.request(path,{method:'POST',body:{requestKey:'a'}}),{status:503,unknown:true});
  assert.equal(attempts,1);
 }
});
test('truncated response during admission check can recover without retrying login',async()=>{
 let calls=0;
 const client=createAdmissionClient({fetchImpl:async()=>{
  if(++calls===1)return {ok:true,status:200,json:async()=>{throw new TypeError('terminated');}};
  return Response.json({status:'unregistered',accountId:'a'});
 }});
 assert.equal((await client.self()).accountId,'a');assert.equal(calls,2);
});
test('invalidating a study aborts in-flight reads and discards late responses',async()=>{
 let calls=0,cancelled;
 const client=createResearchProjectsClient({fetchImpl:(_,options)=>{
  calls++;cancelled=options.signal;
  return new Promise((_,reject)=>options.signal.addEventListener('abort',()=>reject(options.signal.reason)));
 }});
 const reading=client.request(config);
 client.invalidate();
 await assert.rejects(reading,{code:'RESEARCH_STALE'});
 assert(cancelled.aborted);assert.equal(calls,1);
});
test('an initial session check displaced by typing cannot send another request',async()=>{
 const controller=new AbortController();let calls=0;
 const auth=createAuthClient({tenantSlug:'test',fetchImpl:async()=>{
  calls++;controller.abort();throw new TypeError('closed');
 }});
 await assert.rejects(auth.me({signal:controller.signal}));
 assert.equal(calls,1);
});
test('an auth read can time out once but the total deadline cannot be extended',async t=>{
 const deadlines=[];
 t.mock.method(AbortSignal,'timeout',ms=>{
  const ctl=new AbortController();deadlines.push([ms,ctl]);return ctl.signal;
 });
 let calls=0;
 const pending=recoverableRead((_,options)=>{
  calls++;
  return new Promise((_,reject)=>options.signal.addEventListener('abort',()=>reject(options.signal.reason)));
 },'/api/auth/me',{method:'GET'},15000);
 assert.deepEqual(deadlines.map(d=>d[0]),[15000,9000]);
 deadlines[1][1].abort(new DOMException('slow','TimeoutError'));
 await new Promise(resolve=>setTimeout(resolve,420));
 deadlines[0][1].abort(new DOMException('expired','TimeoutError'));
 await assert.rejects(pending,{name:'TimeoutError'});
 assert.equal(calls,2);
});
