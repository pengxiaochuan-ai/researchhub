import test from 'node:test';
import assert from 'node:assert/strict';
import {readingDeadline,watchHubAssetReading} from '../src/hub-asset-reading.js';

const readerId='reader',grant={actorId:readerId,actions:['read'],status:'approved',expiresAt:null};
const entry={id:'entry',assetId:'asset',version:2,revision:5,owner:{id:'owner'},sourceStatus:'current',status:'approved',capabilities:{canRead:true},usageRequests:[grant]};

test('read expiry is scoped to this reader, read permission and fixed entry',()=>{
 const end='2026-12-19T05:00:00Z',later='2026-12-25T10:00:00Z';
 const grants=[{...grant,expiresAt:end},{...grant,status:'revoked'},{...grant,actorId:'other'},{...grant,actions:['cite']}];
 assert.equal(readingDeadline({...entry,usageRequests:grants},readerId),Date.parse(end));
 assert.equal(readingDeadline({...entry,expiresAt:end,usageRequests:[...grants,{...grant,expiresAt:later}]},readerId),Date.parse(end));
 assert.equal(readingDeadline({...entry,usageRequests:[]},entry.owner.id),Infinity);
 assert.equal(readingDeadline({...entry,status:'pending',usageRequests:[]},'reviewer'),Infinity);
 assert.ok(!(readingDeadline({...entry,sourceStatus:'unavailable'},readerId)>0));
 assert.ok(!(readingDeadline({...entry,capabilities:{canRead:false}},readerId)>0));
 assert.ok(!(readingDeadline({...entry,usageRequests:[{...grant,actorId:'other'}]},readerId)>0));
});

function reading(t,initial=entry){
 t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.parse('2026-12-19T02:00:00Z')});
 globalThis.document=Object.assign(new EventTarget(),{visibilityState:'visible'});
 globalThis.window=new EventTarget();
 const calls=[],masks=[],closed=[];
 const stop=watchHubAssetReading({entry:initial,readerId,
  detail:(id,{signal})=>new Promise((resolve,reject)=>calls.push({id,signal,resolve,reject})),
  mask:value=>masks.push(value),close:(...args)=>closed.push(args)});
 t.after(()=>{stop();delete globalThis.window;delete globalThis.document;});
 return {calls,masks,closed,stop,advance:ms=>t.mock.timers.tick(ms),
  focus:()=>window.dispatchEvent(new Event('focus')),
  visibility:state=>{document.visibilityState=state;document.dispatchEvent(new Event('visibilitychange'));}};
}
test('only one detail request runs, hidden page masks and cancels, late grants cannot reopen content',async t=>{
 const {calls,masks,closed,advance,focus,visibility}=reading(t);
 advance(10000);focus();focus();
 assert.equal(calls.length,1);assert.equal(calls[0].id,entry.id);
 visibility('hidden');advance(60000);
 assert.equal(calls.length,1);assert.ok(calls[0].signal.aborted);assert.equal(masks.at(-1),true);
 visibility('visible');assert.equal(calls.length,2);
 calls[0].resolve(entry);await Promise.resolve();assert.ok(!masks.includes(false));
 calls[1].resolve({...entry,capabilities:{canRead:false}});await Promise.resolve();
 assert.equal(closed.length,1);
 focus();advance(60000);assert.equal(calls.length,2);
});
test('unchanged permission restores only on successful same-entry metadata, no activity after unmount',async t=>{
 const {calls,masks,advance,focus,stop}=reading(t);
 focus();assert.deepEqual(masks,[true]);calls[0].resolve(entry);await Promise.resolve();assert.deepEqual(masks,[true,false]);
 advance(10000);assert.equal(calls.length,2);stop();assert.ok(calls[1].signal.aborted);
 focus();advance(60000);assert.equal(calls.length,2);
});
test('known expiry closes before the next poll without fetching',t=>{
 const {advance,calls,closed}=reading(t,{...entry,usageRequests:[{...grant,expiresAt:'2026-12-19T02:00:01Z'}]});
 advance(1000);assert.equal(closed.length,1);assert.equal(calls.length,0);
});
test('no response masks content and stops further checks',t=>{
 const {advance,calls,closed}=reading(t);
 advance(10000);advance(6000);assert.equal(closed.length,1);assert.ok(calls[0].signal.aborted);
 advance(30000);assert.equal(calls.length,1);
});
for(const [reason,change] of Object.entries({revision:{revision:6},version:{version:3},asset:{assetId:'another'},source:{sourceStatus:'unavailable'},status:{status:'withdrawn'},revoked:{usageRequests:[{...grant,status:'revoked'}]},network:null})){
 test('reading ends on '+reason,async t=>{
  const {calls,masks,closed,advance}=reading(t);
  advance(10000);
  if(change)calls[0].resolve({...entry,...change});else calls[0].reject(Error('offline'));
  await Promise.resolve();
  assert.equal(closed.length,1);assert.ok(!masks.includes(false));
  advance(10000);assert.equal(calls.length,1);
 });
}
test('browser freeze masks the old reading and resume requires a new metadata check',async t=>{
 const {calls,masks,advance}=reading(t);
 document.dispatchEvent(new Event('freeze'));advance(20000);
 assert.equal(calls.length,0);assert.deepEqual(masks,[true]);
 document.dispatchEvent(new Event('resume'));
 assert.equal(calls.length,1);assert.equal(masks.at(-1),true);
 calls[0].resolve(entry);await Promise.resolve();assert.equal(masks.at(-1),false);
});
