import {displayField} from '../src/analysis-form-options.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {transformWithEsbuild} from 'vite';
import {createCaptureClient,sameValue} from '../src/formal-capture-session.js';
import * as methods from '../src/formal-methods-session.js';
import {readMethodsCurrent,createMethodsListReader,isMethodsAccessLoss} from '../src/formal-methods-read.js';
import {analysisUrl} from '../src/formal-analysis-session.js';
import {readAnalysisStartBlocker,readLegacyMethodsBlocker} from '../src/analysis-start-session.js';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const response=(data,status=200)=>({ok:status===200,status,json:async()=>data});
const basis={studyId:'study',planId:'plan',snapshotId:'snap',manifestHash:'a'.repeat(64)};
const snapshot={basis,manifest:{rowCount:1,subjectCount:1,statisticalUnit:'subject',variables:[{key:'value',valueType:'number',formVersionId:'form',fieldKey:'value',unit:null}]}};
const caps={studyId:'study',runId:'run',status:'needs_review',reviewStatus:'pending_review',capabilities:{canReview:true,canCancel:true}};
function run(){const column={type:'number',total:1,observed:1,missing:0,status:'single_observation',min:0,max:0,mean:0,median:0,sampleStdDev:null},assumptions=['manifestHash:'+basis.manifestHash],entry=(name,value)=>({name,value,operator:'descriptive-summary',operatorVersion:'descriptive-v1',assumptions});return {id:'run',studyId:'study',skillKey:'descriptive-statistics',status:caps.status,reviewStatus:caps.reviewStatus,inputHash:basis.manifestHash,inputSummary:{studyId:'study',snapshotId:'snap'},dataSources:{analysisBasis:basis},executorName:'descriptive-summary',executorVersion:'descriptive-v1',skillVersion:1,environment:{llm:false,workerVersion:'t19-1'},outputs:{manifestHash:basis.manifestHash,rowCount:1,statisticalUnit:'subject',columns:{value:column}},numericEvidence:[entry('rowCount',1),...Object.entries(column).filter(([,v])=>typeof v==='number').map(([k,v])=>entry('columns.value.'+k,v))]};}

// Run the actual hook with deterministic hook slots and in-process GET transports.
function mount({route={studyId:'study',runId:'run'},listFetch,sourceError,postFetch,recentAuthFetch,storedMarker,receiptFetch,sharedStore,initialVersion=2,createTransport='native'}={}){
 const slots=[],effects=[],listeners=new Map(),calls=[],store=sharedStore??new Map();let cursor=0,me={accountId:'actor',authVersion:initialVersion},user={id:'actor',authenticated:true,authVersion:initialVersion},sourceFailure=sourceError,liveCaps=caps,liveRun=run();
 if(storedMarker)store.set('rh-methods-pending:actor:study',JSON.stringify(storedMarker));
 const useRef=value=>{const i=cursor++;return slots[i]??(slots[i]={current:value});};
 const useState=value=>{const i=cursor++;if(!(i in slots))slots[i]=value;return [slots[i],next=>{slots[i]=typeof next==='function'?next(slots[i]):next;}];};
 const window={addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:()=>{},dispatchEvent:()=>{}};
 const document={visibilityState:'visible',addEventListener:()=>{},removeEventListener:()=>{}};
 const fetchImpl=async(path,init)=>{calls.push(path);if(init.method!=='GET'){assert.equal(init.method,'POST');assert(postFetch,'unexpected mutation');return postFetch(path,init);}if(path==='/api/auth/me')return response(me);if(path.includes('/review-receipts/'))return receiptFetch(path,init);if(path.endsWith('/capabilities'))return response(liveCaps);if(path.endsWith('/runs/run?view=detail'))return response(liveRun);if(path.includes('/plans/'))return response({studyId:'study',id:'plan'});if(path.endsWith('/snapshots/snap'))return sourceFailure?response(sourceFailure,sourceFailure.status):response(snapshot);if(path.endsWith('/configuration'))return response({study:{id:'study',title:'Synthetic Study'},forms:[{id:'form',name:'Synthetic form',versionNumber:1,schema:{fields:[{key:'value',label:'Synthetic field',type:'number'}]}}]});throw Error('Unexpected request '+path);};
 const deps={useState,useRef,useEffect:fn=>effects.push(fn),getPlatformUser:()=>user,readAnalysisStartBlocker,readLegacyMethodsBlocker,createCaptureClient:options=>createCaptureClient({...options,fetchImpl}),sameValue,validAnalysisPlan:()=>true,validAnalysisSnapshot:()=>true,...methods,readMethodsCurrent,createMethodsListReader:()=>createMethodsListReader({fetchImpl:(path,init)=>path==='/api/auth/me'?(recentAuthFetch?recentAuthFetch(path,init):fetchImpl(path,init)):listFetch(path,init)}),sensitive:isMethodsAccessLoss,window,document,history:{replaceState:()=>{}},sessionStorage:{get length(){return store.size;},key:i=>[...store.keys()][i]??null,getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value),removeItem:key=>store.delete(key)},CustomEvent:class{},setInterval:()=>1,clearInterval:()=>{}};
 const text=readFileSync(new URL('../pages/shared/useFormalMethods.js',import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replace('export default function useFormalMethods','return function useFormalMethods');
 const hook=new Function(...Object.keys(deps),text)(...Object.values(deps));
 const render=()=>{cursor=0;effects.length=0;return hook(route,{createTransport});};render();const cleanup=effects[0]();
 return {render,calls,store,cleanup,complete:()=>{liveCaps={...caps,status:'completed',reviewStatus:'confirmed'};liveRun={...run(),status:'completed',reviewStatus:'confirmed'};},setSourceError:value=>{sourceFailure=value;},identity:(id,version)=>{me={accountId:id,authVersion:version};user={id,authenticated:true,authVersion:version};listeners.get('qiyan:user-change')({detail:user});}};
}
async function until(predicate){for(let i=0;i<100;i++){if(predicate())return;await tick();}assert.fail('bounded hook state wait exceeded');}

const emptyList=async()=>response({studyId:'study',limit:50,items:[]});
async function foreignCreate(h){await until(()=>h.render().verified&&!h.render().busy);await h.render().send('create');const bytes=h.store.get('rh-methods-pending:actor:study');assert.equal(JSON.parse(bytes).action,'create');h.identity('actor',3);await until(()=>h.render().verified&&!h.render().busy);assert.equal(h.store.get('rh-methods-pending:actor:study'),bytes);return bytes;}
test('V3 actual create503 then version change and later GET403 cannot erase the stored create when RAM is empty',async()=>{let posts=0;const h=mount({listFetch:emptyList,postFetch:async()=>{posts++;return response({message:'unknown'},503);}});try{const bytes=await foreignCreate(h);assert.equal(h.render().pending,null);h.setSourceError({status:403,message:'source denied'});await h.render().load({quiet:true});assert.equal(h.store.get('rh-methods-pending:actor:study'),bytes);h.setSourceError(null);await h.render().load();await until(()=>h.render().verified&&!h.render().busy);assert(h.render().createBlocker);await h.render().send('create');assert.equal(posts,1);}finally{h.cleanup();}});
test('V3 same-version create503 remains a blocker even for a stale send while reset has detached RAM',async()=>{let posts=0;const h=mount({listFetch:emptyList,postFetch:async()=>{posts++;return response({message:'unknown'},503);}});try{await until(()=>h.render().verified&&!h.render().busy);const stale=h.render();await stale.send('create');const bytes=h.store.get('rh-methods-pending:actor:study');h.setSourceError({status:403,message:'source denied'});await h.render().load({quiet:true});assert.equal(h.store.get('rh-methods-pending:actor:study'),bytes);await stale.send('create');assert.equal(posts,1);assert.equal(h.store.get('rh-methods-pending:actor:study'),bytes);h.setSourceError(null);await h.render().load();await until(()=>h.render().verified&&!h.render().busy);assert.equal(h.render().pending.action,'create');await stale.send('create');assert.equal(posts,1);assert.equal(h.store.get('rh-methods-pending:actor:study'),bytes);}finally{h.cleanup();}});
for(const direct of [false,true])test('V3 original run review '+(direct?'200':'503 then fresh-mount original-key GET')+' preserves the actual foreign create bytes',async()=>{
 let createPosts=0,reviewPosts=0,reviewReceipt,reviewKey;let h=mount({listFetch:emptyList,receiptFetch:async()=>response(reviewReceipt),postFetch:async(path,init)=>{if(path.endsWith('/runs')){createPosts++;return response({message:'create unknown'},503);}reviewPosts++;reviewKey=JSON.parse(init.body).requestKey;reviewReceipt={studyId:'study',id:'run',runId:'run',reviewId:'review',reviewVersion:1,conclusion:'confirmed',receipt:{requestKey:reviewKey,action:'analysis.run.review',targetId:'run'}};if(direct){h.complete();return response(reviewReceipt);}return response({message:'review response lost'},503);}});
 try{const bytes=await foreignCreate(h);assert.equal(h.render().view.capabilities.capabilities.canReview,true);await h.render().send('review',{conclusion:'confirmed',comment:'synthetic review'});assert.equal(reviewPosts,1);assert.equal(h.store.get('rh-methods-pending:actor:study'),bytes);
  if(!direct){const shared=h.store;assert.equal(shared.size,2);assert.equal(h.render().pending.requestKey,reviewKey);h.setSourceError({status:403,message:'review source temporarily denied'});await h.render().load({quiet:true});assert.equal(shared.size,2);assert.equal(shared.get('rh-methods-pending:actor:study'),bytes);h.cleanup();let replayPosts=0;h=mount({sharedStore:shared,initialVersion:3,listFetch:emptyList,receiptFetch:async path=>{assert(path.includes(reviewKey));return response(reviewReceipt);},postFetch:async()=>{replayPosts++;return response({},503);}});h.complete();await until(()=>h.render().verified&&!h.render().busy);assert.equal(h.render().pending.action,'review');assert.equal(h.render().pending.requestKey,reviewKey);await h.render().recover();assert.equal(replayPosts,0);}
  assert.equal(h.store.size,1);assert.equal(h.store.get('rh-methods-pending:actor:study'),bytes);assert(h.render().createBlocker);h.setSourceError({status:403,message:'later source denied'});await h.render().load({quiet:true});assert.equal(h.store.get('rh-methods-pending:actor:study'),bytes);h.setSourceError(null);await h.render().load();await until(()=>h.render().verified&&!h.render().busy);assert(h.render().createBlocker);await h.render().send('create');assert.equal(createPosts,1);
 }finally{h.cleanup();}
});
test('V3 legacy base-key review recovery remains compatible and only clears its original matching location',async()=>{const p={actor:'actor',authVersion:2,studyId:'study',action:'review',runId:'run',snapshotId:null,requestKey:'legacy-review-original'},receipt={studyId:'study',runId:'run',reviewId:'review',reviewVersion:1,conclusion:'confirmed',receipt:{requestKey:p.requestKey,action:'analysis.run.review',targetId:'run'}};let posts=0;const h=mount({storedMarker:p,listFetch:emptyList,receiptFetch:async path=>{assert(path.includes(p.requestKey));return response(receipt);},postFetch:async()=>{posts++;return response({},503);}});try{h.complete();await until(()=>h.render().verified&&!h.render().busy);assert.equal(h.render().pending.requestKey,p.requestKey);await h.render().recover();assert.equal(h.store.size,0);assert.equal(h.render().pending,null);assert.equal(posts,0);}finally{h.cleanup();}});

test('V2 actual legacy hook cannot create with a new-flow active marker inserted after its render, including old authVersion',async()=>{for(const version of [2,0]){let posts=0;const h=mount({listFetch:async()=>response({studyId:'study',limit:50,items:[]}),postFetch:async()=>{posts++;return response({message:'must not forward'},503);}});try{await until(()=>h.render().verified&&!h.render().busy);const stale=h.render();h.store.set('rh-analysis-start:v1:actor:'+version+':study',JSON.stringify({actor:'actor',authVersion:version,studyId:'study',stage:'prepared',pending:'create'}));assert(h.render().createBlocker);await stale.send('create');assert.equal(posts,0);assert.equal(h.render().view.run.id,'run');assert.equal(h.render().view.capabilities.capabilities.canReview,true);}finally{h.cleanup();}}});
test('V2 old-version legacy pending-create remains opaque and blocks a fresh legacy command instead of being forgotten',async()=>{const p={actor:'actor',authVersion:0,studyId:'study',action:'create',runId:null,snapshotId:'snap',requestKey:'old-version-key'};let posts=0;const h=mount({storedMarker:p,listFetch:async()=>response({studyId:'study',limit:50,items:[]}),postFetch:async()=>{posts++;return response({},503);}});try{await until(()=>h.render().verified&&!h.render().busy);assert.equal(h.store.get('rh-methods-pending:actor:study'),JSON.stringify(p));assert(h.render().createBlocker);await h.render().send('create');assert.equal(posts,0);}finally{h.cleanup();}});
test('actual Methods Workspace uses the Job control, preserves the active-intent blocker and original review',async()=>{
 let posts=0;const h=mount({listFetch:async()=>response({studyId:'study',limit:50,items:[]}),postFetch:async()=>{posts++;return response({},503);}});
 try{await until(()=>h.render().verified&&!h.render().busy);const text=readFileSync(new URL('../pages/shared/FormalMethodsWorkspace.jsx',import.meta.url),'utf8').replace(/^import .*;\n/gm,''),{code}=await transformWithEsbuild(text,'FormalMethodsWorkspace.jsx',{loader:'jsx',jsx:'transform'});
  const slots=[];let cursor=0;const Button=()=>{},Card=()=>{},ConfirmDialog=()=>{},AnalysisStartControl=()=>{},useState=v=>{const i=cursor++;if(!(i in slots))slots[i]=v;return[slots[i],v=>slots[i]=v];},useRef=v=>{const i=cursor++;return slots[i]??(slots[i]={current:v});};
  const FullStudyModeGate=()=>{},FullStudyAnalysisWorkspace=()=>{};
  const deps={FullStudyModeGate,FullStudyAnalysisWorkspace,React,useState,useRef,useEffect:()=>{},Button,Card,ConfirmDialog,AnalysisStartControl,useAnalysisStart:()=>({scope:'actor:0:study',dirty:false}),useFormalMethods:()=>h.render(),...methods,analysisUrl,displayField,reportsUrl:()=>'',location:{search:'?formalMethods=1&studyId=study&planId=plan&snapshotId=snap'},document:{activeElement:{}},window:{}};
  const Workspace=new Function(...Object.keys(deps),code.replace('export default function','return function'))(...Object.values(deps)),render=()=>{cursor=0;const child=Workspace();assert.notEqual(child.type,FullStudyModeGate);return child.type(child.props);},all=(tree,predicate)=>!tree||typeof tree!=='object'?[]:[...(predicate(tree)?[tree]:[]),...React.Children.toArray(tree.props?.children).flatMap(c=>all(c,predicate))];
  const explicit=deps.location.search;
  deps.location.search='?formalMethods=1&studyId=study';
  const root=Workspace();assert.equal(root.type,FullStudyModeGate);assert.equal(root.props.full,FullStudyAnalysisWorkspace);assert.deepEqual(root.props.route,{studyId:'study'});
  deps.location.search=explicit;
  const tree=render();assert.equal(all(tree,n=>n.type===AnalysisStartControl).length,1);assert.equal(all(tree,n=>n.type===Button&&n.props.children==='运行描述统计').length,0);
  h.store.set('rh-analysis-start:v1:actor:0:study',JSON.stringify({actor:'actor',authVersion:0,studyId:'study',pending:'create'}));assert(all(render(),n=>n.type==='a'&&n.props.children==='返回原分析意图核对').length);await h.render().send('create');assert.equal(posts,0);assert.equal(h.render().view.capabilities.capabilities.canReview,true);
 }finally{h.cleanup();}
});

test('actual hook shows exact numbers while list is pending; quiet does not repeat it and list503 preserves verified detail',async()=>{
 const hold=deferred();let count=0;const h=mount({listFetch:async()=>{count++;return hold.promise;}});
 try{await until(()=>h.render().verified);let s=h.render();assert.equal(s.busy,false);assert.equal(s.recent.status,'loading');assert.equal(s.view.run.outputs.columns.value.mean,0);assert.equal(count,1);
  await s.load({quiet:true});await h.render().load({quiet:true});assert.equal(count,1);
  hold.resolve(response({message:'暂不可用'},503));await until(()=>h.render().recent.status==='error');s=h.render();assert.equal(s.verified,true);assert.equal(s.view.resultValid,true);assert.equal(s.view.run.outputs.columns.value.sampleStdDev,null);
 }finally{h.cleanup();}
});
test('actual hook list403 clears restricted current numbers instead of keeping the valid-looking detail',async()=>{
 const hold=deferred(),h=mount({listFetch:async()=>hold.promise});try{await until(()=>h.render().verified);hold.resolve(response({message:'已无权限',code:'RESEARCH_FORBIDDEN'},403));await until(()=>h.render().view===null);assert.equal(h.render().verified,false);assert.equal(h.render().error,'已无权限');}finally{h.cleanup();}
});
test('actual hook current-source409 clears numbers even when the independent list later succeeds',async()=>{
 const hold=deferred(),h=mount({listFetch:async()=>hold.promise});try{await until(()=>h.render().verified);h.setSourceError({status:409,message:'访视来源已变化',code:'ANALYSIS_VISIT_CHANGED'});await h.render().load({quiet:true});assert.equal(h.render().view.resultValid,false);assert.equal(h.render().view.run.outputs,undefined);hold.resolve(response({studyId:'study',limit:50,items:[]}));await until(()=>h.render().recent.status==='ready');assert.equal(h.render().view.run.outputs,undefined);}finally{h.cleanup();}
});
test('actual hook invalidates late former-identity list and retains only new actor list metadata',async()=>{
 const old=deferred();let count=0;const h=mount({listFetch:async()=>++count===1?old.promise:response({studyId:'study',limit:50,items:[]})});try{await until(()=>h.render().verified);h.identity('next-actor',3);await until(()=>h.render().actor==='next-actor'&&h.render().recent.status==='ready');old.resolve(response({message:'old actor forbidden'},403));await tick();await tick();assert.equal(h.render().verified,true);assert.equal(h.render().actor,'next-actor');assert.equal(h.render().error,'');assert.equal(count,2);}finally{h.cleanup();}
});
test('actual hook without precise selection waits for real list and distinguishes loading/error/true empty',async()=>{
 const hold=deferred();let count=0;const h=mount({route:{studyId:'study'},listFetch:async()=>++count===1?hold.promise:response({studyId:'study',limit:50,items:[]})});try{await tick();await tick();assert.equal(h.render().verified,false);assert.equal(h.render().recent.status,'loading');hold.resolve(response({message:'暂不可用'},503));await until(()=>h.render().recent.status==='error');assert.equal(h.render().verified,false);await h.render().load();assert.equal(h.render().verified,true);assert.equal(h.render().recent.status,'ready');assert.deepEqual(h.render().recent.items,[]);}finally{h.cleanup();}
});

test('actual hook a late list403 during pending POST cannot forget the original unknown key',async()=>{
 const holdList=deferred(),holdPost=deferred(),h=mount({listFetch:async()=>holdList.promise,postFetch:async()=>holdPost.promise});let writing;
 try{await until(()=>h.render().verified);writing=h.render().send('review',{conclusion:'confirmed',comment:'合成测试'});await until(()=>h.render().pending);const original=[...h.store.values()][0];assert(original);holdList.resolve(response({message:'旧列表无权限'},403));await tick();await tick();assert.equal([...h.store.values()][0],original);assert.equal(h.render().pending.requestKey,JSON.parse(original).requestKey);}
 finally{holdPost.resolve(response({message:'结果未知'},503));await writing;h.cleanup();}
});

test('actual hook a late recent-auth401 cannot cancel pending POST or erase its original key',async()=>{
 const holdAuth=deferred(),holdPost=deferred();let authReads=0;const h=mount({listFetch:async()=>response({studyId:'study',limit:50,items:[]}),recentAuthFetch:async()=>{authReads++;return holdAuth.promise;},postFetch:async()=>holdPost.promise});let writing;
 try{await until(()=>h.render().verified&&authReads===1);writing=h.render().send('review',{conclusion:'confirmed',comment:'合成测试'});await until(()=>h.render().pending);const original=[...h.store.values()][0];holdAuth.resolve(response({message:'旧认证失效'},401));await tick();await tick();assert.equal([...h.store.values()][0],original);assert.equal(h.render().pending.requestKey,JSON.parse(original).requestKey);}
 finally{holdPost.resolve(response({message:'结果未知'},503));await writing;h.cleanup();}
});
test('actual hook restored unknown marker suppresses recent reads throughout recovery-ready state',async()=>{
 const original={actor:'actor',authVersion:2,studyId:'study',action:'review',runId:'run',snapshotId:null,requestKey:'original-key'};let reads=0;const h=mount({storedMarker:original,listFetch:async()=>{reads++;return response({message:'旧列表无权限'},403);}});
 try{await until(()=>h.render().pending&&h.render().verified);assert.equal(reads,0);assert.equal(h.render().recent.status,'paused');await h.render().load({quiet:true});assert.equal(reads,0);assert.equal(h.render().pending.requestKey,'original-key');assert.equal(h.store.size,1);}
 finally{h.cleanup();}
});

test('actual hook successful original-key acknowledgement refreshes recent status and rejects its pre-write late list',async()=>{
 const old=deferred();let lists=0,posts=0,receipt;const item=status=>({id:'run',skillKey:'descriptive-statistics',status,reviewStatus:status==='completed'?'confirmed':'pending_review',createdAt:'2026-11-13T00:00:00Z'});
 const h=mount({listFetch:async()=>++lists===1?old.promise:response({studyId:'study',limit:50,items:[item('completed')]}),postFetch:async(path,init)=>{posts++;const key=JSON.parse(init.body).requestKey;h.complete();receipt={id:'run',studyId:'study',runId:'run',reviewId:'review',reviewVersion:1,conclusion:'confirmed',receipt:{requestKey:key,action:'analysis.run.review',targetId:'run'}};return response(receipt);},receiptFetch:async()=>response(receipt)});
 try{await until(()=>h.render().verified);const saved=await h.render().send('review',{conclusion:'confirmed',comment:'合成核对'});assert(saved);await until(()=>h.render().recent.status==='ready');assert.equal(lists,2);assert.equal(h.render().view.run.status,'completed');assert.equal(h.render().recent.items[0].status,'completed');assert.equal(h.store.size,0);old.resolve(response({studyId:'study',limit:50,items:[item('needs_review')]}));await tick();await tick();assert.equal(h.render().recent.items[0].status,'completed');assert.equal(posts,1);}
 finally{h.cleanup();}
});

test('actual Jobs transport prevents any legacy new-create POST while preserving original review',async()=>{let posted=[],reviewReceipt,h;h=mount({createTransport:'jobs',listFetch:emptyList,receiptFetch:async()=>response(reviewReceipt),postFetch:async(path,init)=>{posted.push(path);const requestKey=JSON.parse(init.body).requestKey;reviewReceipt={studyId:'study',id:'run',runId:'run',reviewId:'review',reviewVersion:1,conclusion:'confirmed',receipt:{requestKey,action:'analysis.run.review',targetId:'run'}};h.complete();return response(reviewReceipt);}});try{await until(()=>h.render().verified&&!h.render().busy);await h.render().send('create');assert.equal(posted.length,0);await h.render().send('review',{conclusion:'confirmed',comment:'synthetic review'});assert.equal(posted.length,1);assert(posted[0].endsWith('/reviews'));assert.equal(h.render().pending,null);}finally{h.cleanup();}});

test('fixed snapshot requests only the latest item until the researcher asks for the history',async()=>{
 const paths=[];
 const h=mount({route:{studyId:'study',snapshotId:'snap',planId:'plan'},listFetch:async path=>{
  paths.push(path);
  return response({studyId:'study',snapshotId:'snap',limit:path.includes('view=latest')?1:50,items:[]});
 }});
 try{
  await until(()=>h.render().recent.status==='ready');
  assert.equal(h.render().recent.latest,true);
  assert.deepEqual(paths,['/api/research-studies/study/analysis/runs?snapshotId=snap&view=latest']);
  await h.render().showAllRecent();
  assert.equal(h.render().recent.latest,false);
  assert.equal(paths[1],'/api/research-studies/study/analysis/runs?snapshotId=snap');
 }finally{h.cleanup();}
});
