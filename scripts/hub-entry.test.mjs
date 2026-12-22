import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import {createEntry} from './hub-entry.mjs';

async function fixture(t, options={}) {
  const seen=[];
  const backend=http.createServer(async (req,res)=>{
    let body='';
    for await(const data of req)body+=data;
    seen.push({path:req.url,body,method:req.method});
    if(req.url==='/api/lost'){res.destroy();return;}
    if(req.url==='/api/slow')await wait(100);
    res.writeHead(req.url==='/api/me'?401:200,{'set-cookie':['a=1','b=2']});
    res.end(req.url);
  });
  const destinations=[];
  const {server,command}=createEntry({...options,request(opts){
    destinations.push(opts.hostname);
    return http.request({...opts,hostname:'127.0.0.1',port:backend.address().port});
  }});
  for(const srv of [backend,server]){
    srv.listen(0,'127.0.0.1');await once(srv,'listening');
    t.after(()=>{srv.closeAllConnections();srv.close()});
  }
  const base='http://127.0.0.1:'+server.address().port;
  async function until(predicate){
    for(let i=0;i<150;i++){if(predicate(command('status')))return;await wait(10)}
    assert.fail('expected handoff state was never reached');
  }
  const read=(path,opts)=>fetch(base+path,opts);
  return {seen,destinations,command,read,until};
}
test('active operation drains, static reads remain available, a queued mutation is forwarded once',async t=>{
  const {read,command,until,seen,destinations}=await fixture(t);
  const started=read('/api/slow',{method:'POST',body:'first'});
  await until(s=>s.primary===1);
  command('drain');
  const held=read('/api/next?x=1',{method:'POST',body:'second'});
  await until(s=>s.waiting===1);
  assert.equal((await read('/')).status,200);
  assert.equal((await started).status,200);
  await until(s=>!s.primary);
  assert(!seen.some(r=>r.body==='second'));
  command('live');command('live');
  assert.equal((await held).status,200);
  assert.deepEqual(seen.filter(r=>r.method==='POST'),[{path:'/api/slow',body:'first',method:'POST'},{path:'/api/next?x=1',body:'second',method:'POST'}]);
  assert.deepEqual(destinations,['researchhub','researchhub-handoff','researchhub']);
});
test('cancelled and timed out writes are discarded, queue is bounded, control is not public',async t=>{
  const {command,read,until,seen}=await fixture(t,{initialMode:'drain',deadline:600,queueLimit:1});
  const controller=new AbortController();
  const abandoned=read('/api/submit',{method:'POST',body:'x',signal:controller.signal}).catch(e=>e.name);
  await until(s=>s.waiting===1);
  assert.equal((await read('/live',{method:'POST'})).status,503);
  assert.equal(command('status').mode,'drain');
  controller.abort();assert.equal(await abandoned,'AbortError');
  await until(s=>s.waiting===0);
  assert.equal((await read('/api/timeout',{method:'POST',body:'y'})).status,503);
  command('live');
  await wait(10);
  assert.deepEqual(seen,[]);
});
test('unchanged backend retains auth status and cookies, no replay on lost upstream response',async t=>{
  const {read,command,seen,destinations}=await fixture(t);
  command('bridge');
  const res=await read('/api/me');
  assert.equal(res.status,401);
  assert.deepEqual(res.headers.getSetCookie(),['a=1','b=2']);
  assert.equal((await read('/api/lost',{method:'POST',body:'only'})).status,503);
  assert.deepEqual(destinations,['researchhub-handoff','researchhub-handoff']);
  assert.equal(seen.filter(r=>r.body==='only').length,1);
});
