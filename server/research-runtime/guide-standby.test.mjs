import test from 'node:test';
import assert from 'node:assert/strict';
import {guideStandby} from './guide-standby.mjs';

const user={tenantId:'tenant',accountId:'user',role:'researcher',studyGroupId:'group',researchProjectId:'project',authVersion:1};
function fixture(extra={}){
 const events=[];
 let current=10;
 const service=guideStandby({tenantId:user.tenantId,instruction:'fixed',memory:()=>3*1024**3,now:()=>current,prepare:config=>{
  assert.equal('text' in config,false);assert.equal('providerCall' in config,false);
  events.push('start');
  return {settled:new Promise(()=>{}),close:async()=>{events.push('close')},send:async input=>{
   assert.equal(await config.authorize(),true);
   events.push('send');return input.providerCall();
  }};
 },...extra});
 return {...service,events,tick:ms=>{current+=ms}};
}
test('no empty child on memory pressure, bad identity or another tenant',()=>{
 const f=fixture();f.warm({...user,tenantId:'other'},'s');f.warm({...user,authVersion:null},'s');
 assert.deepEqual(f.events,[]);
 const low=fixture({memory:()=>100});low.warm(user,'s');assert.deepEqual(low.events,[]);
});
test('empty child is single-use and cannot cross sessions, actors, roles, auth versions or study scope',async()=>{
 const f=fixture();
 f.warm(user,'s');f.warm(user,'s2');
 for(const key of Object.keys(user))assert.equal(f.take({...user,[key]:'other'},'s'),undefined);
 assert.equal(f.take(user,'s2'),undefined);assert.deepEqual(f.events,['start']);
 const run=f.take(user,'s');assert.equal(f.take(user,'s'),undefined);
 assert.equal(await run({signal:new AbortController().signal,authorize:async()=>true,providerCall:()=>123}),123);
 f.warm(user,'s');assert.deepEqual(f.events,['start','send','close']);
});
test('aborted and expired requests cannot dispatch, startup failures fall back before selection',async()=>{
 const f=fixture();
 f.warm(user,'s');f.tick(90001);assert.equal(f.take(user,'s'),undefined);assert.deepEqual(f.events,['start','close']);
 const b=fixture();b.warm(user,'s');
 await assert.rejects(b.take(user,'s')({signal:AbortSignal.abort()}),{name:'AbortError'});
 assert.deepEqual(b.events,['start','close']);
 const c=fixture({prepare:()=>({settled:Promise.resolve(),close:async()=>{}})});
 c.warm(user,'s');await new Promise(r=>setImmediate(r));assert.equal(c.take(user,'s'),undefined);
});
