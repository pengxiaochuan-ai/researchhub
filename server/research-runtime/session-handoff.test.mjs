import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import {createEntry} from '../../scripts/hub-entry.mjs';
import {sessionListener} from './session-handoff.mjs';

async function listen(t,server){
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 t.after(()=>{server.closeAllConnections();server.close();});
 return server.address().port;
}
async function fixture(t){
 const business=[],authorized=new Set(['synthetic']);
 const port=await listen(t,http.createServer(async(req,res)=>{
  let body='';
  for await(const chunk of req)body+=chunk;
  business.push([req.method,req.url,body]);
  res.end('primary');
 }));
 const gate=sessionListener({
  createEntry:options=>createEntry({...options,request:opts=>{
   assert.equal(opts.hostname,'researchhub');
   return http.request({...opts,hostname:'127.0.0.1',port});
  }}),
  handle:(req,res)=>{
   const valid=authorized.has(req.headers.cookie);
   res.writeHead(valid?200:401,{'cache-control':'no-store'}).end();
  }
 });
 const host='http://127.0.0.1:'+await listen(t,gate.server);
 return {business,authorized,command:gate.command,call:(path,options)=>fetch(host+path,options)};
}
async function waiting(command,count){
 for(let i=0;i<100;i++){
  if(command('status').waiting===count)return;
  await wait(10);
 }
 assert.equal(command('status').waiting,count);
}
test('during handoff each identity check and renewal reaches auth including after revocation',async t=>{
 const {call,command,business,authorized}=await fixture(t);
 const headers={cookie:'synthetic'};
 const pending=call('/api/submit',{method:'POST',body:'once'}).then(r=>r.text());
 await waiting(command,1);
 assert.equal((await call('/api/auth/me')).status,401);
 assert.equal((await call('/api/auth/me?check=1',{headers})).status,200);
 assert.equal((await call('/api/auth/renew',{method:'POST',headers,body:'{}'})).status,200);
 authorized.clear();
 assert.equal((await call('/api/auth/me',{headers})).status,401);
 assert.deepEqual(business,[]);
 assert.deepEqual(command('status'),{mode:'drain',waiting:1,primary:0,standby:0,reads:3,renewals:1});
 command('live');command('live');
 assert.equal(await pending,'primary');
 assert.deepEqual(business,[['POST','/api/submit','once']]);
});
test('lookalikes, login and wrong verbs cannot enter the session handler, cancelled requests are discarded',async t=>{
 const {call,command,business}=await fixture(t);
 const controller=new AbortController();
 const requests=['/api/auth/renew','/api/auth/me/','/api/auth/me/more','/api/auth/login','/api/auth/me'];
 const tasks=requests.map((route,i)=>call(route,{method:i<3?'GET':'POST',signal:controller.signal}).catch(e=>e.name));
 await waiting(command,tasks.length);
 controller.abort();
 await waiting(command,0);
 assert.ok((await Promise.all(tasks)).every(x=>x==='AbortError'));
 command('live');
 assert.deepEqual(business,[]);
 assert.equal(command('status').reads+command('status').renewals,0);
});
