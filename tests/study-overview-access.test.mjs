import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const esbuild=createRequire(require.resolve('vite/package.json'))('esbuild');
// Exercise the real hook, timer and authenticated client without a page or a live service.
const built=await esbuild.build({
 entryPoints:[new URL('../pages/shared/research-project-hooks.js',import.meta.url).pathname],
 bundle:true,write:false,platform:'node',format:'cjs',packages:'external',
 plugins:[{name:'identity',setup(build){
  build.onResolve({filter:/platform-user\.js$/},()=>({path:'profile',namespace:'mock'}));
  build.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export const getPlatformUser=()=>window.user;'}));
 }}]
});
function mount(t,options={}){
 const win=new EventTarget(),doc=new EventTarget(),slots=[],calls=[];
 win.user={id:'one',authVersion:1,authenticated:true};
 doc.visibilityState='visible';
 t.mock.timers.enable({apis:['setTimeout']});
 let cursor=0,cleanup,resets=0,active=false,send=async()=>new Response('{}');
 const react={
  useRef(initial){return slots[cursor++]??={current:initial};},
  useState(initial){const i=cursor++;slots[i]??=initial;return [slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v;}];},
  useEffect(fn){cleanup??=fn();}
 };
 const module={exports:{}};
 const fetch=(url,opt)=>{calls.push(url);return send(url,opt);};
 const location=new URL('https://local.invalid/pages/s01/?researchStudy=1&studyId=S');
 new Function('module','require','window','document','location','globalThis',built.outputFiles[0].text)(module,
  id=>id==='react'?react:require(id),win,doc,location,{fetch});
 const read=()=>{cursor=0;return module.exports.useResearchProjectAccess(()=>resets++,{pollWithRead:true,shouldRevalidate:()=>!active,...options});};
 read();
 t.after(()=>cleanup());
 return {win,doc,calls,read,resetCount:()=>resets,setFlight:value=>{active=value;},respond:fn=>{send=fn;},
  tick:ms=>t.mock.timers.tick(ms),stop:()=>cleanup(),
  change:delta=>{win.user={...win.user,...delta};win.dispatchEvent(new CustomEvent('qiyan:user-change',{detail:win.user}));}};
}
test('overview refresh uses one revision per visible three-second cycle without a separate probe',t=>{
 const h=mount(t);
 h.tick(2999);assert.equal(h.read().revision,0);
 h.tick(1);assert.equal(h.read().revision,1);assert.deepEqual(h.calls,[]);
 h.setFlight(true);h.tick(3000);assert.equal(h.read().revision,1);
 h.setFlight(false);h.tick(3000);assert.equal(h.read().revision,2);
 h.doc.visibilityState='hidden';h.doc.dispatchEvent(new Event('visibilitychange'));h.tick(9000);
 assert.equal(h.read().revision,2);
 h.doc.visibilityState='visible';h.doc.dispatchEvent(new Event('visibilitychange'));
 h.win.dispatchEvent(new Event('focus'));h.win.dispatchEvent(Object.assign(new Event('pageshow'),{persisted:true}));
 h.tick(100);assert.equal(h.read().revision,3);assert.equal(h.calls.length,0);
 h.stop();h.win.dispatchEvent(new Event('focus'));h.tick(3000);
 assert.equal(h.read().revision,3);
});
test('same-account version changes and logout fence late reads, access loss clears data and retry remains explicit',async t=>{
 const h=mount(t);
 let unblock;
 h.respond(()=>new Promise(resolve=>{unblock=resolve;}));
 const old=h.read().client.request('/research-studies/S');
 h.change({authVersion:2});assert.equal(h.resetCount(),1);
 unblock(new Response('{}'));await assert.rejects(old,{code:'RESEARCH_STALE'});
 h.change({id:'two'});assert.equal(h.resetCount(),2);
 h.respond(async()=>new Response('{}',{status:403}));
 await assert.rejects(h.read().client.request('/research-studies/S'),{status:403});
 assert.equal(h.resetCount(),3);assert.ok(h.read().accessError);
 const before=h.read().revision;
 h.tick(3000);assert.equal(h.read().revision,before);
 h.read().retry();assert.equal(h.read().accessError,'');assert.equal(h.read().revision,before+1);
 h.change({authenticated:false});assert.equal(h.resetCount(),4);
 const signedOut=h.read().revision;
 h.tick(6000);assert.equal(h.read().revision,signedOut);
});
test('focus and a due timer coalesce, and normal identity publications do not refetch',t=>{
 const h=mount(t);
 h.tick(2999);
 h.win.dispatchEvent(new Event('focus'));
 h.change({roleName:'checked'});
 h.tick(40);
 assert.equal(h.read().revision,1);
 h.setFlight(true);
 h.win.dispatchEvent(new Event('focus'));
 h.tick(100);
 assert.equal(h.read().revision,1);
 h.setFlight(false);h.tick(3000);
 assert.equal(h.read().revision,2);
});
test('checking, unavailable and signed-out states repaint even with the same empty identity',t=>{
 const h=mount(t);
 h.change({id:null,authenticated:false,status:'checking'});
 const before=h.read().revision;
 h.change({status:'unavailable'});
 assert.equal(h.read().identityStatus,'unavailable');
 assert.equal(h.read().revision,before+1);
 assert.equal(h.read().accessError,'');
 h.change({status:'anonymous'});
 assert.equal(h.read().identityStatus,'anonymous');
 assert.equal(h.read().revision,before+2);
 h.tick(6000);assert.equal(h.read().revision,before+2);
 assert.deepEqual(h.calls,[]);
});
test('ordinary consumers retain their separate authorization probe',async t=>{
 const h=mount(t,{pollWithRead:false,probePath:'/research-directory?limit=1'});
 h.tick(3000);await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(h.calls,['/api/research-directory?limit=1']);assert.equal(h.read().revision,1);
});
test('S01 coalesces identity publications and keeps three-second authorization after restore',t=>{
 const h=mount(t,{overviewFetch:()=>{throw Error('no separate probe');}});
 h.win.dispatchEvent(new Event('focus'));h.doc.dispatchEvent(new Event('visibilitychange'));
 const overviewTicket={};
 h.change({overviewTicket});h.change({overviewTicket,roleName:'resolved'});
 h.tick(2999);assert.equal(h.read().revision,1);
 h.tick(1);assert.equal(h.read().revision,2);
 h.doc.visibilityState='hidden';h.doc.dispatchEvent(new Event('visibilitychange'));
 h.tick(9000);assert.equal(h.read().revision,2);
 h.doc.visibilityState='visible';h.win.dispatchEvent(new Event('focus'));
 h.change({overviewTicket:{}});h.tick(50);
 assert.equal(h.read().revision,3);
});
