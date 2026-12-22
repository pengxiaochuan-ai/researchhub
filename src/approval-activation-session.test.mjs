import test from 'node:test';
import assert from 'node:assert/strict';
import {requestHash} from '../server/research-studies/contract.mjs';
import {createReleaseWorkflowSession as createApprovalActivationSession} from './release-workflow-session.js';
const context={accountId:'actor',authVersion:0,studyId:'study',protocolId:'protocol',url:'/pages/s07/?formalPreparation=1&studyId=study&protocolId=protocol'};
const revision='a'.repeat(64),policyHash='b'.repeat(64);
const view=status=>({protocol:{id:'protocol',status,revision},policy:{id:'policy',versionNumber:1,contentHash:policyHash,status:['approved','executing'].includes(status)?'approved':'draft'},approvedPolicy:['approved','executing'].includes(status)?{id:'policy',contentHash:policyHash}:null,release:{gate:{ready:true}},fixedReferences:{ready:true},capabilities:{canManageRelease:true,canCheck:status==='draft',canSubmitWithCheck:status==='draft',canSubmit:false,canApprove:status==='pending_review',canApproveAndActivate:status==='pending_review',canActivate:status==='approved'}});
function harness({mayWrite}={}){
 const stored=new Map(),proofs=new Map(),calls=[],hooks={},storageControl={writes:0,failAt:null};let key=0,current=view('pending_review');
 const hash=async body=>requestHash(body);
 const receipt=async(action,body)=>{const result={...view(({approve:'approved',activate:'executing',check:'draft',submit:'pending_review'})[action]),...(action==='check'?{check:{gate:{ready:true}}}:{}),receipt:{proofVersion:1,requestKey:body.requestKey,requestHash:await hash(body),authVersion:0,actorId:'actor',studyId:'study',action:'protocol.'+action,targetId:'protocol'}};proofs.set(body.requestKey,result);return result;};
 const session=createApprovalActivationSession({mayWrite,storage:{getItem:k=>stored.get(k)??null,setItem:(k,v)=>{if(++storageControl.writes===storageControl.failAt)throw Error('storage blocked');stored.set(k,v);},removeItem:k=>stored.delete(k)},key:()=> 'native-key-'+(++key),hash,request:async(path,opts)=>{calls.push([path,opts]);if(hooks.request)return hooks.request(path,opts);if(path.includes('/release-receipts/')){const result=proofs.get(path.split('/release-receipts/')[1].split('?')[0]);return result?{found:true,result}:{found:false};}if(opts?.method==='POST'){const action=path.split('/').at(-1);current=view(({approve:'approved',activate:'executing',check:'draft',submit:'pending_review'})[action]);if(action==='check')current.capabilities.canSubmit=true;return receipt(action,opts.body);}return current;}});session.setContext(context);return {session,stored,proofs,calls,hooks,receipt,storageControl,view:()=>current,setView:v=>current=v};}

test('one explicit start performs native approve fresh GET activate with separate keys and unchanged content revision',async()=>{const h=harness();await h.session.start(view('pending_review'));assert.deepEqual(h.calls.map(c=>[c[0].split('/').at(-1),c[1]?.method??'GET']),[['approve','POST'],['release','GET'],['activate','POST']]);assert.notEqual(h.calls[0][1].body.requestKey,h.calls[2][1].body.requestKey);assert.equal(h.calls[2][1].body.expectedRevision,revision);assert.equal(h.calls[2][1].body.migrateExisting,false);assert.equal(h.session.checkpoint(),null);});
test('approval unknown is recovered only by GET and then waits for explicit activation',async()=>{const h=harness();let body;h.hooks.request=async(path,opts)=>{if(opts){body=opts.body;throw Object.assign(Error('lost'),{unknown:true});}return {found:true,result:await h.receipt('approve',body)};};await assert.rejects(()=>h.session.start(view('pending_review')));assert.ok(h.session.pending());await h.session.recover();assert.equal(h.calls.filter(c=>c[1]?.method==='POST').length,1);assert.equal(h.session.checkpoint().phase,'approved');assert.equal(h.session.pending(),null);});
test('definite activation failure retains approval checkpoint and never repeats approval',async()=>{const h=harness();h.hooks.request=async(path,opts)=>{if(!opts)return view('approved');if(path.endsWith('/approve'))return h.receipt('approve',opts.body);throw Object.assign(Error('conditions changed'),{status:409,unknown:false});};await assert.rejects(()=>h.session.start(view('pending_review')));assert.equal(h.session.checkpoint().phase,'approved');assert.equal(h.session.pending(),null);await assert.rejects(()=>h.session.continueActivation());assert.equal(h.calls.filter(c=>c[0].endsWith('/approve')).length,1);});
test('storage failure dispatches nothing',async()=>{const calls=[];const s=createApprovalActivationSession({request:async(...a)=>calls.push(a),storage:{getItem:()=>null,setItem:()=>{throw Error('blocked');},removeItem(){}},hash:async()=> 'c'.repeat(64)});s.setContext(context);await assert.rejects(()=>s.start(view('pending_review')));assert.equal(calls.length,0);});

test('submission reuses a valid current check or performs only native check fresh GET submit',async()=>{const h=harness();await h.session.startSubmission({...view('pending_review'),protocol:{id:'protocol',status:'draft',revision},capabilities:{canManageRelease:true,canCheck:true,canSubmitWithCheck:true,canSubmit:false}});assert.deepEqual(h.calls.map(c=>c[0].split('/').at(-1)),['check','release','submit']);});

test('a valid current check submits directly without another check',async()=>{const h=harness();await h.session.startSubmission({...view('draft'),capabilities:{...view('draft').capabilities,canSubmit:true}});assert.deepEqual(h.calls.map(c=>c[0].split('/').at(-1)),['submit']);assert.equal(h.calls[0][1].body.policyVersionId,'policy');});
test('a successful HTTP check with blocked current gate never submits and releases the known intent',async()=>{const h=harness();h.hooks.request=async(path,opts)=>opts?h.receipt('check',opts.body):{...view('draft'),release:{gate:{ready:false}}};const result=await h.session.startSubmission(view('draft'));assert.equal(result.phase,'blocked');assert.equal(h.calls.filter(c=>c[1]?.method==='POST').length,1);assert.equal(h.session.checkpoint(),null);});
test('lost check response recovers read-only and explicit continuation rechecks its proof before submitting',async()=>{const h=harness();let original;h.hooks.request=async(path,opts)=>{if(opts){original=opts.body;await h.receipt('check',opts.body);throw Object.assign(Error('lost'),{unknown:true});}return {found:true,result:h.proofs.get(original.requestKey)};};await assert.rejects(()=>h.session.startSubmission(view('draft')));await h.session.recover();assert.equal(h.session.checkpoint().phase,'checked');assert.equal(h.calls.filter(c=>c[1]?.method==='POST').length,1);delete h.hooks.request;h.setView({...view('draft'),capabilities:{...view('draft').capabilities,canSubmit:true}});await h.session.continueSubmission();assert.equal(h.calls.filter(c=>c[0].endsWith('/check')).length,1);assert.equal(h.calls.filter(c=>c[0].endsWith('/submit')).length,1);assert.equal(h.session.checkpoint(),null);});
test('activation unknown with current executing state still requires its original receipt, never canonical guessing',async()=>{const h=harness();h.hooks.request=async(path,opts)=>{if(path.includes('/release-receipts/'))return {found:false};if(!opts)return view('approved');if(path.endsWith('/approve'))return h.receipt('approve',opts.body);await h.receipt('activate',opts.body);throw Object.assign(Error('lost'),{unknown:true});};await assert.rejects(()=>h.session.start(view('pending_review')));const marker=h.session.checkpoint();assert.equal(marker.pending.action,'activate');assert.deepEqual(await h.session.recover(),{found:false});assert.deepEqual(h.session.checkpoint(),marker);h.hooks.request=async path=>({found:true,result:h.proofs.get(marker.pending.requestKey)});await h.session.recover();assert.equal(h.calls.filter(c=>c[1]?.method==='POST').length,2);assert.equal(h.session.checkpoint(),null);});
test('prior unknown retry 4xx preserves the original proof marker and disallows another write before GET',async()=>{const h=harness();let writes=0;h.hooks.request=async(path,opts)=>{if(opts){writes++;throw writes===1?Object.assign(Error('lost'),{unknown:true}):Object.assign(Error('revoked'),{status:404,unknown:false});}return path.endsWith('/release')?view('pending_review'):{found:false};};await assert.rejects(()=>h.session.start(view('pending_review')));const marker=h.session.checkpoint();await h.session.recover();await assert.rejects(()=>h.session.retryOriginal(),e=>e.unknown&&e.status===404);assert.deepEqual(h.session.checkpoint(),marker);assert.equal(h.stored.size,1);await assert.rejects(()=>h.session.retryOriginal());assert.equal(writes,2);});
test('completed storage checkpoint is a clue: missing strict receipt never permits activation or removes it',async()=>{const h=harness();h.hooks.request=async(path,opts)=>{if(!opts)return view('approved');if(path.endsWith('/approve'))return h.receipt('approve',opts.body);throw Object.assign(Error('blocked'),{status:409});};await assert.rejects(()=>h.session.start(view('pending_review')));h.session.setContext(null);h.session.setContext(context);const marker=h.session.checkpoint();h.hooks.request=async()=>({found:false});const count=h.calls.length;assert.deepEqual(await h.session.continueActivation(),{found:false});assert.equal(h.calls.length,count+1);assert.ok(h.calls.at(-1)[0].includes('/release-receipts/'));assert.deepEqual(h.session.checkpoint(),marker);});
test('known checked proof with changed policy ends the stale intent without silently rebinding or rechecking',async()=>{const h=harness();h.hooks.request=async(path,opts)=>{if(opts)return h.receipt('check',opts.body);throw Error('fresh GET lost');};await assert.rejects(()=>h.session.startSubmission(view('draft')));const marker=h.session.checkpoint();h.hooks.request=async path=>path.includes('/release-receipts/')?{found:true,result:h.proofs.get(marker.completed.requestKey)}:{...view('draft'),policy:{...view('draft').policy,id:'new-policy'}};await assert.rejects(()=>h.session.continueSubmission(),{code:'RELEASE_WORKFLOW_CHANGED'});assert.equal(h.session.checkpoint(),null);assert.equal(h.calls.filter(c=>c[1]?.method==='POST').length,1);});
test('known approved checkpoint can recognize same fixed-policy executing state without claiming its own activation',async()=>{const h=harness();h.hooks.request=async(path,opts)=>{if(opts)return h.receipt('approve',opts.body);throw Error('fresh GET lost');};await assert.rejects(()=>h.session.start(view('pending_review')));const marker=h.session.checkpoint();h.hooks.request=async path=>path.includes('/release-receipts/')?{found:true,result:h.proofs.get(marker.completed.requestKey)}:view('executing');const result=await h.session.continueActivation();assert.equal(result.phase,'currentComplete');assert.equal(result.performedByThisIntent,false);assert.equal(h.session.checkpoint(),null);assert.equal(h.calls.filter(c=>c[1]?.method==='POST').length,1);});
test('checkpoint persistence failure after positive approval never resets or repeats approval',async()=>{for(const failAt of [2,3]){const h=harness();h.storageControl.failAt=failAt;await assert.rejects(()=>h.session.start(view('pending_review')));assert.equal(h.session.checkpoint().phase,'approved');assert.equal(h.session.pending(),null);assert.equal(h.calls.filter(c=>c[0].endsWith('/activate')).length,0);h.storageControl.failAt=null;await h.session.continueActivation();assert.equal(h.calls.filter(c=>c[0].endsWith('/approve')).length,1);assert.equal(h.calls.filter(c=>c[0].endsWith('/activate')).length,1);}});
test('temporary context changes preserve opaque unknown marker and reject late native results',async()=>{const h=harness();let resolve,body;h.hooks.request=(path,opts)=>{body=opts.body;return new Promise(r=>resolve=r);};const pending=h.session.start(view('pending_review'));await new Promise(r=>setImmediate(r));const marker=h.session.checkpoint();h.session.setContext({...context,authVersion:1});resolve(await h.receipt('approve',body));await assert.rejects(()=>pending,{code:'RELEASE_WORKFLOW_STALE'});assert.equal(h.session.checkpoint(),null);assert.equal(h.stored.size,1);h.session.setContext(context);assert.deepEqual(h.session.checkpoint(),marker);assert.equal(JSON.stringify([...h.stored.values()]).includes('sections'),false);});

test('new edits during check allow its proof to commit but stop the later submit write',async()=>{let writable=true;const h=harness({mayWrite:()=>writable});h.hooks.request=async(path,opts)=>{if(opts){const result=await h.receipt('check',opts.body);writable=false;return result;}return {...view('draft'),capabilities:{...view('draft').capabilities,canSubmit:true}};};const result=await h.session.startSubmission(view('draft'));assert.equal(result.blockedByEdits,true);assert.equal(h.session.checkpoint().phase,'checked');assert.equal(h.session.pending(),null);assert.equal(h.calls.filter(c=>c[1]?.method==='POST').length,1);});
test('new edits while retry is blocked never discard the earlier unknown operation',async()=>{let writable=true;const h=harness({mayWrite:()=>writable});h.hooks.request=async(path,opts)=>{if(opts)throw Object.assign(Error('lost'),{unknown:true});return {found:false};};await assert.rejects(()=>h.session.start(view('pending_review')));const marker=h.session.checkpoint();await h.session.recover();writable=false;await assert.rejects(()=>h.session.retryOriginal(),e=>e.unknown===true&&e.blockedByEdits===true);assert.deepEqual(h.session.checkpoint(),marker);assert.equal(h.stored.size,1);assert.equal(h.calls.filter(c=>c[1]?.method==='POST').length,1);});
test('double start is serialized before either native request can be repeated',async()=>{const h=harness();let resolve,approveBody;h.hooks.request=async(path,opts)=>{if(!opts)return view('approved');if(path.endsWith('/approve')){approveBody=opts.body;return new Promise(r=>resolve=r);}return h.receipt('activate',opts.body);};const first=h.session.start(view('pending_review'));await new Promise(r=>setImmediate(r));await assert.rejects(()=>h.session.start(view('pending_review')),/正在进行/);resolve(await h.receipt('approve',approveBody));await first;assert.equal(h.calls.filter(c=>c[0].endsWith('/approve')).length,1);assert.equal(h.calls.filter(c=>c[0].endsWith('/activate')).length,1);});

test('known checked checkpoint recognizes a concurrent submission but never calls its own submit',async()=>{const h=harness();h.hooks.request=async(path,opts)=>{if(opts)return h.receipt('check',opts.body);throw Error('after check GET failed');};await assert.rejects(()=>h.session.startSubmission(view('draft')));const marker=h.session.checkpoint();h.hooks.request=async path=>path.includes('/release-receipts/')?{found:true,result:h.proofs.get(marker.completed.requestKey)}:view('pending_review');const result=await h.session.continueSubmission();assert.equal(result.phase,'currentComplete');assert.equal(result.performedByThisIntent,false);assert.equal(h.calls.filter(c=>c[1]?.method==='POST').length,1);assert.equal(h.session.checkpoint(),null);});

test('standalone activation uses the same version-bound recovery as combined approval',async()=>{
 const h=harness();
 h.hooks.request=async(path,opts)=>{await h.receipt('activate',opts.body);throw Object.assign(Error('lost'),{unknown:true});};
 await assert.rejects(()=>h.session.activate(view('approved')));
 const pending=h.session.pending();
 assert.equal(pending.action,'activate');
 h.session.setContext(null);
 h.session.setContext(context);
 assert.deepEqual(h.session.pending(),pending);
 delete h.hooks.request;
 const result=await h.session.recover({automatic:true});
 assert.equal(result.phase,'complete');
 assert.equal(h.session.pending(),null);
 assert.deepEqual(h.calls.map(([,opts])=>opts?.method??'GET'),['POST','GET']);
 assert(h.calls.at(-1)[0].endsWith('action=activate&requestHash='+pending.requestHash));
});
test('standalone activation rejects changed policy, role, status or gate before a write',async()=>{
 for(const patch of [{approvedPolicy:null},{capabilities:{canManageRelease:true}},{fixedReferences:{ready:false}},{release:{gate:{ready:false}}},{...view('pending_review')}]){
  const h=harness();
  await assert.rejects(()=>h.session.activate({...view('approved'),...patch}),{code:'RELEASE_WORKFLOW_CHANGED'});
  assert.equal(h.calls.length,0);
  assert.equal(h.session.pending(),null);
 }
});
test('automatic checks survive a missing receipt and transient read outage without issuing a write',async()=>{
 const h=harness();let result,attempt=0;
 h.hooks.request=async(path,opts)=>{
  if(opts?.method==='POST'){result=await h.receipt('activate',opts.body);throw Object.assign(Error('lost'),{unknown:true});}
  assert(opts.signal instanceof AbortSignal);
  if(++attempt===1) return {found:false};
  if(attempt===2) throw Object.assign(Error('unavailable'),{status:502});
  return {found:true,result};
 };
 await assert.rejects(()=>h.session.activate(view('approved')));
 assert.equal((await h.session.recover({automatic:true})).phase,'complete');
 assert.equal(attempt,3);
 assert.equal(h.calls.filter(c=>c[1]?.method==='POST').length,1);
 assert.equal(h.stored.size,0);
});
test('a late original receipt prevents even a same-key retry after a negative probe',async()=>{
 const h=harness();let body,late=false;
 h.hooks.request=async(path,opts)=>{
  if(opts){body=opts.body;throw Object.assign(Error('lost'),{unknown:true});}
  if(!path.includes('/release-receipts/'))return view('approved');
  return late?{found:true,result:await h.receipt('activate',body)}:{found:false};
 };
 await assert.rejects(()=>h.session.activate(view('approved')));
 assert.equal((await h.session.recover()).found,false);
 late=true;
 assert.equal((await h.session.retryOriginal()).phase,'complete');
 assert.equal(h.calls.filter(c=>c[1]?.method==='POST').length,1);
});
test('absent receipt permits only an explicit retry of original activation for unchanged approved content',async()=>{
 for(const ready of [true,false]){
  const h=harness();let body;
  h.hooks.request=async(path,opts)=>{
   if(path.includes('/release-receipts/'))return {found:false};
   if(!opts)return ready?view('approved'):view('executing');
   if(!body){body=opts.body;throw Object.assign(Error('lost'),{unknown:true});}
   assert.deepEqual(opts.body,body);
   return h.receipt('activate',body);
  };
  await assert.rejects(()=>h.session.activate(view('approved')));
  await assert.rejects(()=>h.session.retryOriginal());
  assert.equal((await h.session.recover()).found,false);
  if(ready)assert.equal((await h.session.retryOriginal()).phase,'complete');
  else await assert.rejects(()=>h.session.retryOriginal(),{code:'RELEASE_WORKFLOW_CHANGED'});
  assert.equal(h.calls.filter(c=>c[1]?.method==='POST').length,ready?2:1);
 }
});

for(const status of [408,499])test('activation and receipt read survive HTTP '+status+' without replay',async t=>{
 const h=harness();let result,gets=0;
 const timeout=AbortSignal.timeout.bind(AbortSignal),budgets=[];
 t.mock.method(AbortSignal,'timeout',ms=>{budgets.push(ms);return timeout(ms);});
 h.hooks.request=async(path,opts)=>{
  if(opts?.method==='POST')result=await h.receipt('activate',opts.body);
  else if(++gets===2)return {found:true,result};
  throw Object.assign(Error('interrupted'),{status});
 };
 await assert.rejects(()=>h.session.activate(view('approved')),{unknown:true});
 assert.equal((await h.session.recover({automatic:true})).phase,'complete');
 assert(budgets.some(ms=>ms>40000&&ms<=50000));
 assert.equal(h.calls.filter(c=>c[1]?.method==='POST').length,1);
 assert.equal(h.stored.size,0);
});
