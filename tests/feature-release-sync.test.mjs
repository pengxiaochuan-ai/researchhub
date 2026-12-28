import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import * as feature from '../src/feature-pairs.js';

// Execute the real hook with deterministic hook slots, synthetic HTTP and storage.
// UI scheduling and multi-tab locks are exercised separately in Chrome.
const scope={studyId:'study',accountId:'reviewer'};
const command={action:'release',planId:'plan',version:3,reason:'逐件核对'};
function snapshot(state='released'){
 const trail=['submit','approve','extract'];
 if(state!=='extracted')trail.push(state==='rejected'?'reject':'release');
 if(state==='paired'||state==='revoked')trail.push(state==='paired'?'pair':'revoke');
 const definition={subjectIds:['one'],visits:['before','after'],variables:feature.calibrationVariables()};
 return {...scope,protocolVersionId:'protocol',canSubmit:false,visits:[],subjects:[],receipt:null,
  plans:[{id:'plan',own:false,reason:'合成',version:trail.length,inventory:[],definition,status:state,
   decisions:trail.map(action=>({action,reason:''})),actions:state==='extracted'?['release']:[]}]};
}
function mount(initial,withMarker=true,marker={}){
 const prior={...scope,action:'release',requestKey:'original',planId:'plan',version:3,...marker};
 let store=withMarker?JSON.stringify(prior):null,cursor=0,view=initial;
 const slots=[],requests=[],messages=[];
 const deps={...feature,
  getPlatformUser:()=>({authenticated:true,id:scope.accountId}),
  window:{addEventListener:()=>{}},
  BroadcastChannel:class {postMessage(value){messages.push(value);}},
  useEffect:effect=>{effect();},
  useState:init=>{const i=cursor++;if(!(i in slots))slots[i]=typeof init==='function'?init():init;
   return [slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v;}];},
  useRef:value=>{const i=cursor++;return slots[i]??(slots[i]={current:value});},
  sessionStorage:{getItem:()=>store,setItem:(_,s)=>{store=s;},removeItem:()=>{store=null;}},
  createCaptureClient:()=>({request:async(path,{method='GET',body}={})=>{
   requests.push({path,method,body});
   if(method==='POST')throw Object.assign(Error('interrupted'),{unknown:true});
   return structuredClone(view);
  }})
 };
 const code=readFileSync(new URL('../pages/shared/useFeaturePairs.js',import.meta.url),'utf8')
  .replace(/^import .*;\n/gm,'').replace('export default function useFeaturePairs','return function useFeaturePairs');
 const hook=new Function(...Object.keys(deps),code)(...Object.values(deps));
 return {get:()=>{cursor=0;return hook(scope,true);},saved:()=>store,requests,messages,set:value=>{view=value;}};
}
for(const state of ['released','paired','revoked','rejected','stale']){
 test('release interrupted, independent decision '+state+' stops retry without claiming own receipt',async()=>{
  const h=mount(snapshot(state));await h.get().read();
  assert.equal(h.saved(),null);assert.equal(h.get().completed,null);
  assert.match(h.get().notice,/未查到回执/);assert.equal(h.get().retry,null);
  assert.equal(h.requests.length,1);assert.equal(h.requests[0].method,'GET');assert.match(h.requests[0].path,/requestKey=original/);
 });
}
for(const issue of ['other actor','other study','other plan','incomplete trail','other receipt','wrong previous action']){
 test('release proof remains pending on '+issue,async()=>{
  const v=snapshot(),p=v.plans[0];
  if(issue==='other actor')v.accountId='someone';
  if(issue==='other study')v.studyId='elsewhere';
  if(issue==='other plan')p.id='other';
  if(issue==='incomplete trail')p.decisions.pop();
  if(issue==='other receipt')v.receipt={action:'release',planId:'plan',version:4,requestKey:'different'};
  if(issue==='wrong previous action')p.decisions[2].action='submit';
  const h=mount(v);await h.get().read();
  assert(h.saved());assert.equal(h.get().completed,null);assert.deepEqual(h.messages,[]);assert.equal(h.get().retry,null);
  assert(!h.requests.some(r=>r.method==='POST'));
 });
}
test('preflight reconciles a release already confirmed by a peer',async()=>{
 const h=mount(snapshot(),false);await h.get().send(command);
 assert.equal(h.saved(),null);assert.equal(h.requests.length,1);assert.equal(h.requests[0].method,'GET');
 assert.match(h.get().notice,/没有重复放行/);
});
test('late receipt before explicit retry prevents another write',async()=>{
 const h=mount(snapshot('extracted'),false);
 await h.get().send(command);await new Promise(resolve=>setImmediate(resolve));
 assert.equal(h.get().retry,command);
 const saved=JSON.parse(h.saved());assert(!('reason' in saved));
 const done=snapshot();done.receipt={requestKey:saved.requestKey,action:'release',version:4,planId:'plan'};
 h.set(done);await h.get().send(command);
 assert.deepEqual(h.get().completed,done.receipt);assert(!h.saved());
 assert.deepEqual(h.requests.map(r=>r.method),['GET','POST','GET','GET']);
});

for(const [action,state,version] of [
 ['submit','submitted',1],['approve','approved',2],['reject','rejected',2],['extract','extracted',3],
 ['release','released',4],['pair','paired',5],['revoke','revoked',6]
]){
 test('confirmed '+action+' receipt notifies peer tabs exactly once, without disclosing the plan',async()=>{
  const v=snapshot(state),p=v.plans[0];
  p.version=version;
  p.decisions=['submit','approve','extract','release','pair','revoke'].slice(0,version-1)
   .concat(action).map(action=>({action,reason:''}));
  v.receipt={requestKey:'original',action,planId:'plan',version};
  const h=mount(v,true,{action,planId:version===1?null:'plan',version:version===1?null:version-1});
  await h.get().read();
  assert.deepEqual(h.get().completed,v.receipt);
  await h.get().read();
  assert.deepEqual(h.messages,['refresh']);
  assert.deepEqual(h.requests.map(r=>r.method),['GET','GET']);
 });
}
