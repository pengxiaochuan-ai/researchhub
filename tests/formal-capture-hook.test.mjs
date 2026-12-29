import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as capture from '../src/formal-capture-session.js';
import {sameFileResult,fileVerified} from '../src/capture-file-session.js';
import {resolveImportLabels} from '../src/capture-import-session.js';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return{promise,resolve,reject};};
const response=(value,status=200)=>({ok:status>=200&&status<300,status,json:async()=>structuredClone(value)});
const originalAnswers={value:0,completed:false};
const route={page:'s09',studyId:'study',visitId:'visit',assignmentId:'assignment'};
const command={expectedVersion:0,answers:originalAnswers};

// Execute the production hook itself; deterministic slots supply only React's
// lifecycle and transport boundaries. No alternate command implementation is used.
function mount({store=new Map(),visit=sampleVisit(),useRoute=route,visitsFetch}={}){
 const slots=[],queued=[],calls=[],timers=new Map(),listeners=new Map(),documentListeners=new Map();
 let cursor=0,timerId=0,currentRoute=useRoute,me={accountId:'actor',authVersion:2},user={id:'actor',authenticated:true,authVersion:2};
 let authFetch=null,assignmentFetch=null,postFetch=null,receiptFetch=null,disposed=false;
 let currentCapture={studyId:'study',assignment:{id:'assignment',subjectVisitId:'visit',subjectId:'subject',formVersion:{id:'form',schema:{schemaVersion:'form-schema.v1',fields:[{key:'value',label:'观察值',type:'number'},{key:'completed',label:'已完成',type:'boolean'}]}}},response:{status:'draft',version:0,answers:{...originalAnswers},locked:false,ref:null}};
 let receipt=null;
 const useRef=value=>{const i=cursor++;return slots[i]??(slots[i]={kind:'ref',current:value});};
 const useState=value=>{const i=cursor++;if(!(i in slots))slots[i]={kind:'state',value:typeof value==='function'?value():value};return[slots[i].value,next=>{slots[i].value=typeof next==='function'?next(slots[i].value):next;}];};
 const equalDeps=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((value,index)=>Object.is(value,b[index]));
 const useMemo=(factory,deps)=>{const i=cursor++;if(!(i in slots)||!equalDeps(slots[i].deps,deps))slots[i]={kind:'memo',deps,value:factory()};return slots[i].value;};
 const useCallback=(fn,deps)=>useMemo(()=>fn,deps);
 const useEffect=(fn,deps)=>{const i=cursor++,old=slots[i];if(!old||!equalDeps(old.deps,deps)){slots[i]={kind:'effect',deps,cleanup:old?.cleanup};queued.push(()=>{slots[i].cleanup?.();slots[i].cleanup=fn();});}};
 const subscribe=(target,name,fn)=>{if(!target.has(name))target.set(name,new Set());target.get(name).add(fn);};
 const unsubscribe=(target,name,fn)=>target.get(name)?.delete(fn);
 const emit=(target,name,detail)=>{for(const fn of [...target.get(name)??[]])fn({type:name,detail});};
 const window={addEventListener:(name,fn)=>subscribe(listeners,name,fn),removeEventListener:(name,fn)=>unsubscribe(listeners,name,fn),dispatchEvent:event=>emit(listeners,event.type,event.detail)};
 const document={visibilityState:'visible',addEventListener:(name,fn)=>subscribe(documentListeners,name,fn),removeEventListener:(name,fn)=>unsubscribe(documentListeners,name,fn)};
 function save(body){
  currentCapture={...currentCapture,response:{...currentCapture.response,status:'submitted',version:1,answers:structuredClone(body.answers),ref:{assignmentId:'assignment',responseId:'response',revisionNo:1,contentHash:'a'.repeat(64)}}};
  receipt={studyId:'study',result:{id:'assignment'},receipt:{requestKey:body.requestKey,action:'form.submit',targetId:'assignment'}};
  return response(receipt);
 }
 const fetchImpl=async(path,init)=>{
  const call={path,method:init.method,...(init.body?{body:JSON.parse(init.body)}:{})};calls.push(call);
  if(init.method!=='GET'){assert.equal(init.method,'POST');return postFetch?postFetch(call):save(call.body);}
  if(path==='/api/auth/me')return authFetch?authFetch(call):response(me);
  if(path.includes('/receipts/')||path.includes('/assignment-receipts/'))return receiptFetch?receiptFetch(call):receipt?response(receipt):response({code:'FORM_RECEIPT_NOT_FOUND',message:'未找到回执'},404);
  if(path.endsWith('/assignments/assignment'))return assignmentFetch?assignmentFetch(call):response(currentCapture);
  if(visitsFetch&&path.includes('/visits?'))return visitsFetch(call);
  if(path.includes('/data-queries?'))return response({studyId:'study',items:[],nextCursor:null});
  if(path.includes('/files?'))return response({studyId:'study',visitId:'visit',capabilities:{canUploadPreprocessed:false},preprocessedUploadStatus:'available',items:[]});
  if(path.endsWith('/visits/visit'))return response({studyId:'study',visit});
  throw Error('Unexpected in-process request '+path);
 };
 const deps={...capture,setTimeout:fn=>queueMicrotask(fn),useState,useRef,useEffect,useCallback,useMemo,getPlatformUser:()=>user,createCaptureClient:options=>capture.createCaptureClient({...options,fetchImpl}),sameFileResult,fileVerified,resolveImportLabels,window,document,sessionStorage:{getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value),removeItem:key=>store.delete(key)},CustomEvent:class{constructor(type,options={}){this.type=type;this.detail=options.detail;}},setInterval:(fn,ms)=>{const id=++timerId;timers.set(id,{fn,ms});return id;},clearInterval:id=>timers.delete(id)};
 const source=readFileSync(new URL('../pages/shared/useFormalCapture.js',import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replace('export default function useFormalCapture','return function useFormalCapture');
 const hook=new Function(...Object.keys(deps),source)(...Object.values(deps));
 const render=()=>{assert(!disposed);cursor=0;const value=hook(currentRoute);while(queued.length)queued.shift()();return value;};
 render();
 return{render,calls,store,save,visit,online:()=>emit(listeners,'online'),me:()=>structuredClone(me),capture:()=>structuredClone(currentCapture),
  posts:()=>calls.filter(call=>call.method==='POST'),
  auth:value=>{authFetch=value;},assignment:value=>{assignmentFetch=value;},post:value=>{postFetch=value;},receipt:value=>{receiptFetch=value;},
  focus:()=>emit(listeners,'focus'),visibility:()=>emit(documentListeners,'visibilitychange'),poll:()=>{for(const timer of [...timers.values()])if(timer.ms===10000)timer.fn();},
  identity:(id,version)=>{me={accountId:id,authVersion:version};user={id,authenticated:true,authVersion:version};emit(listeners,'qiyan:user-change',user);},
  cleanup:()=>{if(disposed)return;for(const slot of slots)if(slot?.kind==='effect')slot.cleanup?.();disposed=true;},
 };
}
async function until(predicate){for(let i=0;i<100;i++){if(predicate())return;await tick();}assert.fail('bounded actual-hook state wait exceeded');}
async function ready(h){await until(()=>h.render().verified);}

test('quiet in-flight reads expose checking without losing verified inputs, then clear it on success',async()=>{
 const h=mount(),hold=deferred();let reading;
 try{await ready(h);h.auth(()=>hold.promise);reading=h.render().load({quiet:true});await tick();const state=h.render();assert.equal(state.checking,true);assert.equal(state.busy,false);assert.equal(state.verified,true);assert.deepEqual(state.view.capture.response.answers,originalAnswers);hold.resolve(response(h.me()));await reading;assert.equal(h.render().checking,false);assert.equal(h.render().verified,true);assert.equal(h.posts().length,0);}
 finally{hold.resolve(response(h.me()));await reading;h.cleanup();}
});

test('quiet read failure clears checking but preserves answers and forbids a new write',async()=>{
 const h=mount(),hold=deferred();let reading;
 try{await ready(h);h.auth(()=>hold.promise);reading=h.render().load({quiet:true});await tick();assert.equal(h.render().checking,true);hold.reject(Error('synthetic read disconnect'));await reading;const failed=h.render();assert.equal(failed.checking,false);assert.equal(failed.verified,false);assert.deepEqual(failed.view.capture.response.answers,originalAnswers);assert.equal(await failed.send('assignment','submit',command),false);assert.equal(h.posts().length,0);assert.equal(h.store.size,0);assert.match(h.render().notice,/^本次尚未执行/);}
 finally{hold.resolve(response(h.me()));await reading;h.cleanup();}
});

test('confirmation hold is stable, suppresses quiet focus/timer reads, allows explicit checks and releases once',async()=>{
 const h=mount();
 try{await ready(h);const state=h.render();assert.equal(typeof state.holdConfirmation,'function');assert.strictEqual(state.holdConfirmation,h.render().holdConfirmation);const release=state.holdConfirmation(),before=h.calls.length;assert.equal(await h.render().load({quiet:true}),false);h.focus();h.visibility();h.poll();await tick();assert.equal(h.calls.length,before);assert.equal(await h.render().load(),true);assert(h.calls.length>before);const afterExplicit=h.calls.length;h.poll();await tick();assert.equal(h.calls.length,afterExplicit);release();release();h.focus();await until(()=>h.calls.length>afterExplicit&&!h.render().checking);assert.equal(h.render().verified,true);assert.equal(h.posts().length,0);}
 finally{h.cleanup();}
});

test('opening confirmation keeps an already-running read, while its hold prevents a replacement quiet read',async()=>{
 const h=mount(),hold=deferred();let reading,release;
 try{await ready(h);assert.equal(typeof h.render().holdConfirmation,'function');h.auth(()=>hold.promise);reading=h.render().load({quiet:true});await tick();release=h.render().holdConfirmation();assert.equal(h.render().checking,true);const count=h.calls.length;h.focus();h.poll();assert.equal(h.calls.length,count);hold.resolve(response(h.me()));await reading;assert.equal(h.render().checking,false);const afterRead=h.calls.length;assert(afterRead>count);h.focus();await tick();assert.equal(h.calls.length,afterRead);release();release=null;h.auth(null);h.poll();await until(()=>h.calls.length>afterRead&&!h.render().checking);}
 finally{hold.resolve(response(h.me()));await reading;release?.();h.cleanup();}
});

test('not-sent notice survives a successful quiet read and a real execute clears it',async()=>{
 const h=mount(),hold=deferred();let reading,writeHold=deferred(),writing;
 try{await ready(h);h.auth(()=>hold.promise);reading=h.render().load({quiet:true});await tick();assert.equal(await h.render().send('assignment','submit',command),false);const message=h.render().notice;assert.match(message,/^本次尚未执行/);assert.equal(h.render().pending,null);assert.equal(h.posts().length,0);hold.resolve(response(h.me()));await reading;assert.equal(h.render().notice,message);h.auth(null);h.post(()=>writeHold.promise);writing=h.render().send('assignment','submit',command);await until(()=>h.posts().length===1);assert.equal(h.render().notice,'');writeHold.resolve(h.save(h.posts()[0].body));assert(await writing);assert.equal(h.render().pending,null);}
 finally{hold.resolve(response(h.me()));await reading;if(writing){writeHold.resolve(h.save(h.posts()[0].body));await writing;}h.cleanup();}
});

test('unverified rejection explains no execution and explicit recovery cannot erase that fact',async()=>{
 const h=mount();
 try{await ready(h);h.auth(async()=>{throw Error('synthetic auth GET disconnect');});assert.equal(await h.render().load({quiet:true}),false);assert.equal(await h.render().send('assignment','submit',command),false);const message=h.render().notice;assert.match(message,/^本次尚未执行/);assert.equal(h.posts().length,0);assert.equal(h.store.size,0);h.auth(null);assert.equal(await h.render().load(),true);assert.equal(h.render().notice,message);assert.deepEqual(h.render().view.capture.response.answers,originalAnswers);}
 finally{h.cleanup();}
});

for(const [label,nextId,nextVersion] of [['another account','next-actor',3],['a new authorization version','actor',3]])test('late pre-confirmation read cannot replay a write or overwrite '+label,async()=>{
 const h=mount(),hold=deferred();let reading;
 try{await ready(h);const old=h.me();let first=true;h.auth(()=>{if(first){first=false;return hold.promise;}return response(h.me());});reading=h.render().load({quiet:true});await tick();assert.equal(await h.render().send('assignment','submit',command),false);h.identity(nextId,nextVersion);await until(()=>h.render().verified&&h.render().actor===nextId);hold.resolve(response(old));await reading;assert.equal(h.render().actor,nextId);assert.equal(h.render().verified,true);assert.equal(h.render().checking,false);assert.equal(h.render().pending,null);assert.equal(h.store.size,0);assert.equal(h.posts().length,0);assert.deepEqual(h.render().view.capture.response.answers,originalAnswers);}
 finally{hold.resolve(response(h.me()));await reading;h.cleanup();}
});

test('double confirmation sends only one POST and preserves the original command values',async()=>{
 const h=mount(),hold=deferred();let first;
 try{await ready(h);h.post(()=>hold.promise);const state=h.render();first=state.send('assignment','submit',command);assert.equal(await state.send('assignment','submit',command),false);assert.equal(h.posts().length,1);assert.deepEqual(h.posts()[0].body.answers,originalAnswers);assert.equal(h.posts()[0].body.expectedVersion,0);assert.equal(h.render().pending.requestKey,h.posts()[0].body.requestKey);hold.resolve(h.save(h.posts()[0].body));assert(await first);assert.equal(h.posts().length,1);assert.equal(h.render().pending,null);assert.equal(h.store.size,0);}
 finally{if(first){hold.resolve(h.save(h.posts()[0].body));await first;}h.cleanup();}
});

test('a lost POST response retains its marker and original-key GET recovery never replays the POST',async()=>{
 const h=mount();
 try{await ready(h);h.post(call=>{h.save(call.body);throw Error('synthetic response lost after save');});assert.equal(await h.render().send('assignment','submit',command),false);const marker=structuredClone(h.render().pending),stored=[...h.store.values()][0];assert.equal(marker.requestKey,h.posts()[0].body.requestKey);assert.match(h.render().error,/尚未确认/);assert(!h.render().notice.startsWith('本次尚未执行'));assert.equal(await h.render().load(),true);assert.equal([...h.store.values()][0],stored);const callCount=h.calls.length;assert(await h.render().recover());assert(h.calls.slice(callCount).every(call=>call.method==='GET'));assert(h.calls.some(call=>call.path.includes('/receipts/'+marker.requestKey)));assert.equal(h.posts().length,1);assert.equal(h.render().pending,null);assert.equal(h.store.size,0);assert.equal(h.render().view.capture.response.status,'submitted');assert.deepEqual(h.render().view.capture.response.answers,originalAnswers);}
 finally{h.cleanup();}
});

test('an acknowledged POST with failed read-back is reported as saved and recovers without a new POST',async()=>{
 const h=mount();
 try{await ready(h);h.post(call=>{const result=h.save(call.body);h.assignment(()=>response({message:'synthetic read-back unavailable'},503));return result;});assert.equal(await h.render().send('assignment','submit',command),false);assert.match(h.render().error,/操作已保存/);assert(!h.render().notice.startsWith('本次尚未执行'));assert.equal(h.render().canRetry,false);const key=h.render().pending.requestKey;h.assignment(null);assert.equal(await h.render().load(),true);assert.equal(h.render().pending.requestKey,key);assert(await h.render().recover());assert.equal(h.posts().length,1);assert.equal(h.render().pending,null);assert.equal(h.render().view.capture.response.status,'submitted');}
 finally{h.cleanup();}
});

test('known version rejection keeps the original answers and does not automatically submit a replacement',async()=>{
 const h=mount();
 try{await ready(h);h.post(()=>response({code:'FORM_VERSION_CONFLICT',message:'对象已有变化，输入已保留，请核对当前状态。'},409));assert.equal(await h.render().send('assignment','submit',command),false);assert.equal(h.posts().length,1);assert.equal(h.posts()[0].body.expectedVersion,0);assert.equal(h.render().pending,null);assert.equal(h.store.size,0);assert.deepEqual(h.render().view.capture.response.answers,originalAnswers);assert.equal(await h.render().load({quiet:true}),true);assert.equal(h.posts().length,1);assert.equal(h.render().view.capture.response.status,'draft');}
 finally{h.cleanup();}
});

test('missing original receipt remains unknown instead of claiming no execution or creating a new command',async()=>{
 const h=mount();
 try{await ready(h);h.post(()=>{throw Error('synthetic disconnected before response');});assert.equal(await h.render().send('assignment','submit',command),false);const key=h.render().pending.requestKey;assert.equal(await h.render().load(),true);assert.equal(await h.render().recover(),false);assert.equal(h.render().pending.requestKey,key);assert.match(h.render().error,/暂未查到上次结果/);assert(!h.render().notice.startsWith('本次尚未执行'));assert.equal(h.posts().length,1);assert.equal(h.store.size,1);}
 finally{h.cleanup();}
});

const visitRoute={page:'s09',studyId:'study',visitId:'visit'};
function sampleVisit(planned=false){
 return {id:'visit',version:planned?0:1,status:planned?'planned':'in_progress',subject:{id:'subject'},enrollmentId:'enrolled',protocolVersionId:'protocol',
  visitPlan:{id:'baseline',requirements:[{kind:'form_response',required:true,config:{formVersionId:'form'}}]},capabilities:{canStart:planned,canAssign:true},assignments:[]};
}
function advance(h,body){
 Object.assign(h.visit,sampleVisit());
 return {studyId:'study',visit:structuredClone(h.visit),receipt:{action:'visit.start',targetId:'visit',requestKey:body.requestKey}};
}
function assign(h,body){
 const row={id:'assignment',formVersionId:'form',mode:'researcher'};
 h.visit.assignments.push(row);
 return {studyId:'study',visitId:'visit',receipt:{action:'form.assign',targetId:'visit',requestKey:body.requestKey},result:row};
}
const setup=action=>mount({useRoute:visitRoute,visit:sampleVisit(action==='start')});
const sendSetup=(h,action)=>h.render().send('visit',action,action==='start'?{expectedVersion:0}:{formVersionId:'form'},{visitId:'visit',assignmentId:null});
const absent=action=>response({code:action==='start'?'VISIT_RECEIPT_NOT_FOUND':'FORM_RECEIPT_NOT_FOUND'},404);
for(const [action,save] of [['start',advance],['assign',assign]]){
 test(action+' lost response auto-checks the original identity, receipt and current visit without another write',async()=>{
  const h=setup(action);
  try{
   await ready(h);let proof;
   h.post(call=>{proof=save(h,call.body);throw Error('lost acknowledgement');});
   h.receipt(()=>response(proof));
   const value=await sendSetup(h,action);
   assert.equal(value.checkedVisit.id,'visit');
   assert.equal(h.render().pending,null);
   const first=h.calls.findIndex(c=>c.method==='POST');
   assert.equal(h.calls[first+1].path,'/api/auth/me');
   assert(h.calls[first+2].path.includes(proof.receipt.requestKey));
   assert.equal(h.posts().length,1);assert.equal(h.store.size,0);
  }finally{h.cleanup();}
 });
 test(action+' not received retains original intent; only explicit retry reuses the exact key after another lookup',async()=>{
  const h=setup(action);
  try{
   await ready(h);h.post(()=>response({},502));h.receipt(()=>absent(action));
   assert.equal(await sendSetup(h,action),false);
   assert.equal(h.posts().length,1);
   assert.equal(h.render().canRetry,true);
   assert.match(h.render().error,/暂未查到原操作结果/);
   assert.equal(h.calls.filter(c=>c.path.includes(h.render().pending.requestKey)).length,3);
   h.post(call=>response(save(h,call.body)));
   const before=h.calls.length;
   assert(await h.render().recover(true));
   assert.equal(h.posts().length,2);
   assert(h.calls[before+1].path.includes(h.posts()[0].body.requestKey));
   assert.deepEqual(h.posts()[0].body,h.posts()[1].body);assert.equal(h.render().pending,null);
  }finally{h.cleanup();}
 });
 test(action+' checks a late receipt before retry and never duplicates the command',async()=>{
  const h=setup(action);
  try{
   await ready(h);h.post(()=>response({},502));h.receipt(()=>absent(action));
   await sendSetup(h,action);const proof=save(h,h.posts()[0].body);
   h.receipt(()=>response(proof));
   assert(await h.render().recover(true));
   assert.equal(h.posts().length,1);assert.equal(h.store.size,0);
  }finally{h.cleanup();}
 });
 test(action+' marker survives refresh and only a read is issued for a pending action',async()=>{
  const h=setup(action);let next;
  try{
   await ready(h);h.post(()=>response({},503));h.receipt(()=>absent(action));
   await sendSetup(h,action);
   const marker=JSON.parse([...h.store.values()][0]);
   assert(capture.validCaptureMarker(marker,{actor:'actor',authVersion:2,studyId:'study'}));
   assert(!capture.validCaptureMarker({...marker,setup:{...marker.setup,answers:{private:'text'}}},{actor:'actor',authVersion:2,studyId:'study'}));
   assert(!Object.hasOwn(marker.setup,'subjectId'));
   const proof=save(h,h.posts()[0].body);
   h.cleanup();
   next=mount({useRoute:visitRoute,visit:h.visit,store:h.store});
   next.receipt(()=>response(proof));
   await until(()=>{const v=next.render();return v.verified&&!v.pending&&!v.busy;});
   assert.equal(next.store.size,0);assert.equal(next.posts().length,0);
   assert(next.calls.some(c=>c.path.includes(proof.receipt.requestKey)));
  }finally{h.cleanup();next?.cleanup();}
 });
}
test('assignment recovery stops before receipt or retry when identity cannot be confirmed',async()=>{
 const h=setup('assign');
 try{
  await ready(h);
  h.post(()=>{throw Error('disconnected');});
  h.auth(()=>response({},503));
  const count=h.calls.length;
  await sendSetup(h,'assign');
  assert.equal(await h.render().recover(true),false);
  assert.equal(await h.render().recover(),false);
  assert(h.calls.slice(count+1).every(c=>c.path==='/api/auth/me'));
  assert.equal(h.render().pending.action,'assign');
  assert.equal(h.posts().length,1);
 }finally{h.cleanup();}
});
test('reconnect recovers only the saved receipt and never continues another visit',async()=>{
 const h=setup('start');
 try{
  await ready(h);let proof;
  h.post(c=>{proof=advance(h,c.body);throw Error('lost response');});
  h.receipt(()=>response({},503));await sendSetup(h,'start');
  assert.equal(h.render().canRetry,false);
  h.receipt(()=>response(proof));h.online();
  await until(()=>!h.render().pending);
  assert.equal(h.posts().length,1);assert.equal(h.render().view.visit.status,'in_progress');
 }finally{h.cleanup();}
});
test('a different protocol or assignment version cannot clear the pending marker or enable retry',async()=>{
 for(const change of [(v,r)=>{v.protocolVersionId='other';},(v,r)=>{r.result.formVersionId='other';},(v,r)=>{r.receipt.requestKey='different';}]){
  const h=setup('assign');
  try{
   await ready(h);let proof;
   h.post(c=>{proof=assign(h,c.body);change(h.visit,proof);throw Error('disconnected');});
   h.receipt(()=>response(proof));
   assert.equal(await sendSetup(h,'assign'),false);
   assert.equal(h.posts().length,1);assert(h.render().pending);assert.equal(h.render().canRetry,false);assert.equal(h.store.size,1);
  }finally{h.cleanup();}
 }
});
test('known visit refusal never triggers a success lookup or duplicate post',async()=>{
 const h=setup('start');
 try{
  await ready(h);h.post(()=>response({code:'VISIT_CHANGE',message:'访视状态已变化'},409));
  assert.equal(await sendSetup(h,'start'),false);assert.equal(h.render().pending,null);
  assert.match(h.render().error,/状态已变化/);assert.equal(h.calls.filter(c=>c.path.includes('receipts')).length,0);assert.equal(h.posts().length,1);
 }finally{h.cleanup();}
});
test('a successful response with an interrupted assignment readback checks the same assigned form again',async()=>{
 const h=setup('assign');
 try{
  await ready(h);let count=0;
  h.post(c=>response(assign(h,c.body)));h.assignment(()=>count++?response(h.capture()):response({},502));
  assert(await sendSetup(h,'assign'));assert.equal(count,2);assert.equal(h.posts().length,1);assert.equal(h.render().pending,null);
 }finally{h.cleanup();}
});

test('an in-flight quiet check finishes before capture and a changed visit cancels the old click',async()=>{
 for(const changed of [false,true]){
  const h=setup('start'),hold=deferred();
  try{
   await ready(h);
   const before=h.render();
   h.auth(()=>hold.promise);
   const read=before.load({quiet:true});
   const readyToStart=before.waitForCheck();
   if(changed)h.visit.version++;
   hold.resolve(response(h.me()));
   assert(await read);assert.equal(await readyToStart,!changed);
   if(changed)assert.match(h.render().error,/尚未执行/);
   assert.equal(h.posts().length,0);
  }finally{h.cleanup();}
 }
});
test('a retry loses eligibility if another operation assigned the same requirement',async()=>{
 const h=setup('assign');
 try{
  await ready(h);h.post(()=>response({},408));h.receipt(()=>absent('assign'));
  await sendSetup(h,'assign');assert(h.render().canRetry);
  h.visit.assignments.push({id:'other',mode:'researcher',formVersionId:'form'});
  assert.equal(await h.render().recover(true),false);
  assert.equal(h.posts().length,1);assert.equal(h.render().canRetry,false);assert(h.render().pending);
 }finally{h.cleanup();}
});
test('after connectivity returns the ordinary background check reads the pending result just once',async()=>{
 const h=setup('start');
 try{
  await ready(h);let proof;
  h.post(c=>{proof=advance(h,c.body);throw Error('lost response');});h.receipt(()=>response({},502));
  assert.equal(await sendSetup(h,'start'),false);assert(h.render().pending);
  const before=h.calls.length;
  h.receipt(()=>response(proof));h.poll();
  await until(()=>!h.render().pending);
  assert.equal(h.posts().length,1);
  assert.equal(h.calls.slice(before).filter(c=>c.path.includes(proof.receipt.requestKey)).length,1);
 }finally{h.cleanup();}
});
test('a changed identity stops automatic verification before accessing the previous receipt',async()=>{
 const h=setup('start'),hold=deferred();
 try{
  await ready(h);h.post(()=>response({},502));h.auth(()=>hold.promise);
  const original=sendSetup(h,'start');
  await until(()=>h.calls.at(-1)?.path==='/api/auth/me'&&h.posts().length===1);
  h.auth(null);h.identity('other',3);hold.resolve(response({accountId:'actor',authVersion:2}));
  assert.equal(await original,false);await ready(h);
  assert.equal(h.render().actor,'other');assert.equal(h.render().pending,null);
  assert(!h.calls.some(c=>c.path.includes('/receipts/')));assert.equal(h.posts().length,1);
 }finally{h.cleanup();}
});
test('a transient first assignment read rechecks the current session and form without a POST',async()=>{
 const h=mount();let attempts=0;
 try{
  h.assignment(()=>++attempts===1?response({},502):response(h.capture()));
  await ready(h);
  assert.equal(attempts,2);assert.equal(h.posts().length,0);
  assert.equal(h.calls.filter(c=>c.path==='/api/auth/me').length,2);assert.equal(h.render().notice,'');
 }finally{h.cleanup();}
});

test('a timed-out visit receipt read does not stop verification or repeat the start',async()=>{
 const h=setup('start');
 try{
  await ready(h);let proof,reads=0;
  h.post(c=>{proof=advance(h,c.body);return response({},499);});
  h.receipt(()=>++reads===1?response({},408):response(proof));
  await sendSetup(h,'start');
  assert.equal(h.render().pending,null);assert.equal(reads,2);
  assert.equal(h.posts().length,1);assert.equal(h.render().view.visit.status,'in_progress');
 }finally{h.cleanup();}
});

async function interruptSubmit(h){
 await ready(h);
 h.post(()=>{throw Error('synthetic disconnect');});
 await h.render().send('assignment','submit',command);
 assert(h.render().pending);
}
const missingSubmit=()=>response({code:'FORM_RECEIPT_NOT_FOUND'},404);
test('another tab submits while confirmation is held: reconnect reads the revision but never attributes it to the lost key',async()=>{
 const h=mount();
 try{
  const release=h.render().holdConfirmation();
  await interruptSubmit(h);
  h.save({requestKey:'different',answers:{value:3,completed:true}});
  h.receipt(missingSubmit);
  h.online();await until(()=>!h.render().pending);
  assert.equal(h.store.size,0);assert.equal(h.posts().length,1);
  assert.match(h.render().notice,/未查到回执/);
  assert.equal(h.render().view.capture.response.answers.value,3);release();
 }finally{h.cleanup();}
});
test('refresh on visit-only route verifies the original assignment, no POST or saved answers',async()=>{
 const h=mount();
 await interruptSubmit(h);
 const store=h.store;h.cleanup();
 assert(![...store.values()][0].includes('answers'));
 const next=mount({store,useRoute:{...route,assignmentId:null}});
 try{
  next.save({requestKey:'other',answers:originalAnswers});next.receipt(missingSubmit);
  await until(()=>next.render().verified&&!next.render().checking);
  assert.equal(next.render().pending,null);assert.equal(store.size,0);
  assert(next.calls.some(c=>c.path.endsWith('/assignments/assignment')));
  assert.equal(next.posts().length,0);
 }finally{next.cleanup();}
});
for(const variant of ['wrong key','wrong ref','unknown 404','unavailable','legacy','different visit']){
 test('unsafe submission proof remains pending: '+variant,async()=>{
  const h=mount();
  try{
   await interruptSubmit(h);
   h.save({requestKey:'other',answers:originalAnswers});
   const c=h.capture();
   if(variant==='wrong ref')c.response.ref.assignmentId='wrong';
   if(variant==='legacy')c.response.legacyUnversioned=true;
   if(variant==='different visit')c.assignment.subjectVisitId='elsewhere';
   h.assignment(()=>response(c));
   if(variant!=='wrong key')h.receipt(variant==='unknown 404'?()=>response({},404):variant==='unavailable'?()=>response({},503):missingSubmit);
   await h.render().load({quiet:true});
   assert(h.render().pending);assert(!h.render().canRetry);assert.equal(h.posts().length,1);
  }finally{h.cleanup();}
 });
}
for(const mode of ['same draft','late receipt','lost permission','newer draft','session changed']){
 test('explicit retry rechecks original key and assignment: '+mode,async()=>{
  const h=mount();
  try{
   await interruptSubmit(h);
   const c=h.capture();c.capabilities={canSubmit:true};h.assignment(()=>response(c));
   assert.equal(h.render().canRetry,false);
   await h.render().load({quiet:true});await until(()=>!h.render().checking&&h.render().canRetry);
   if(mode==='late receipt'){h.save(h.posts()[0].body);h.assignment(null);}
   if(mode==='newer draft')c.response.version++;
   if(mode==='lost permission')c.capabilities.canSubmit=false;
   if(mode==='session changed')h.auth(()=>response({...h.me(),authVersion:3}));
   h.post(call=>{h.assignment(null);return h.save(call.body);});
   await h.render().recover(true);
   assert.equal(h.posts().length,mode==='same draft'?2:1);
   if(mode==='same draft')assert.deepEqual(h.posts()[1].body,h.posts()[0].body);
   if(['same draft','late receipt'].includes(mode))assert.equal(h.render().pending,null);
   assert(!h.render().canRetry);
  }finally{h.cleanup();}
 });
}

function completedVisit(h,integrity='current'){
 Object.assign(h.visit,{status:'completed',version:2,actualCompletedAt:'2026-12-26T00:35:00Z',completionIntegrity:integrity});
 h.visit.capabilities.canComplete=false;
}
const completeOnce=h=>h.render().send('visit','complete',{expectedVersion:1},{visitId:'visit',assignmentId:null});
const completionReceipt=(h,key)=>({studyId:'study',visit:structuredClone(h.visit),receipt:{requestKey:key,action:'visit.complete',targetId:'visit'}});
const noCompletion=()=>response({code:'VISIT_RECEIPT_NOT_FOUND'},404);
for(const mode of ['lost','other tab','requires_review','mismatched receipt','unknown 404','incomplete proof']){
 test('lost visit completion with '+mode+' only reconciles proven state',async()=>{
  const h=setup('assign');
  try{
   await ready(h);h.visit.capabilities.canComplete=true;
   h.post(call=>{
    completedVisit(h,mode==='requires_review'?mode:'current');
    if(mode==='incomplete proof')delete h.visit.actualCompletedAt;
    const value=completionReceipt(h,call.body.requestKey);
    if(mode==='mismatched receipt')value.visit.id='other';
    h.receipt(['lost','mismatched receipt'].includes(mode)?()=>response(value):mode==='unknown 404'?()=>response({},404):noCompletion);
    throw Error('lost');
   });
   const release=h.render().holdConfirmation({domain:'visit',action:'complete'});
   await completeOnce(h);h.render();h.online();await tick();
   await until(()=>!h.render().checking);
   const s=h.render();
   assert.equal(h.posts().length,1);assert(!s.canRetry);
   if(['lost','other tab','requires_review'].includes(mode)){
    assert(!s.pending);assert.equal(h.store.size,0);
    assert.match(s.notice,mode==='lost'?/原操作回执/:mode==='requires_review'?/重新核对依据/:/无需重复完成/);
   }else {assert(s.pending);assert.equal(h.store.size,1);}
   release();
  }finally{h.cleanup();}
 });
}
for(const mode of ['late completion','permission lost','same version','changed version']){
 test('visit completion retry verifies original marker: '+mode,async()=>{
  const h=setup('assign');
  try{
   await ready(h);h.visit.capabilities.canComplete=true;
   h.post(()=>{throw Error('offline');});h.receipt(noCompletion);
   await completeOnce(h);await until(()=>!h.render().checking&&h.render().canRetry);
   if(mode==='late completion')completedVisit(h);
   if(mode==='permission lost')h.visit.capabilities.canComplete=false;
   if(mode==='changed version')h.visit.version++;
   h.post(call=>{completedVisit(h);return response(completionReceipt(h,call.body.requestKey));});
   await h.render().recover(true);
   assert.equal(h.posts().length,mode==='same version'?2:1);
   if(mode==='same version')assert.deepEqual(h.posts()[1],h.posts()[0]);
   assert.equal(!!h.render().pending,['permission lost','changed version'].includes(mode));
  }finally{h.cleanup();}
 });
}
test('visit pagination failure is local, keeps prior rows and clears only its own alert after retry',async()=>{
 let attempts=0,localError='';
 const h=mount({useRoute:{page:'s09',studyId:'study'},visitsFetch:({path})=>{
  if(!path.includes('cursor=next'))return response({items:[{id:'v1'}],nextCursor:'next'});
  return ++attempts===1?response({message:'第二页暂不可用。'},503):response({items:[{id:'v2'}],nextCursor:null});
 }});
 const request=()=>h.render().more('visits',message=>{localError=message;});
 try{
  await ready(h);
  h.render().setError('先前操作的提醒');
  await request();
  assert.equal(localError,'第二页暂不可用。');
  assert.equal(h.render().view.visits.items.length,1);
  await request();
  assert.equal(localError,'');
  assert.equal(h.render().error,'先前操作的提醒');
  assert.deepEqual(h.render().view.visits.items.map(item=>item.id),['v1','v2']);
  assert.equal(h.posts().length,0);
 }finally{h.cleanup();}
});

test('quality links verify the visit once, keep the study query scope and never read full files',async()=>{
 const h=mount({useRoute:{page:'s05',studyId:'study',visitId:'visit'}});
 try{
  await ready(h);
  assert.equal(h.render().view.visit.id,'visit');
  assert.equal(h.calls.filter(x=>x.path.endsWith('/visits/visit')).length,1);
  assert.deepEqual(h.calls.filter(x=>x.path.includes('/data-queries')).map(x=>x.path),['/api/research-studies/study/data-queries?limit=20']);
  assert(!h.calls.some(x=>x.path.includes('/files')||x.path.includes('/assignments/')));
  assert.equal(h.posts().length,0);
 }finally{h.cleanup();}
});
test('quality links never display assignment data from a different subject or visit',async()=>{
 for(const change of [{subjectVisitId:'another'},{subjectId:'other'},{}]){
  const h=mount({useRoute:{...route,page:'s05'}});
  try{
   const c=h.capture();
   h.assignment(()=>response({...c,assignment:{...c.assignment,...change}}));
   await until(()=>!h.render().busy);
   const session=h.render();
   assert.equal(session.verified,Object.keys(change).length===0);
   if(!session.verified){assert.equal(session.view,null);assert.match(session.error,/不匹配/);}
   assert.equal(h.posts().length,0);
  }finally{h.cleanup();}
 }
});
