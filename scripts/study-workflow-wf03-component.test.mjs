// Actual ExecutionRelease hooks and event closures; no DOM, browser, HTTP or PG.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {requestHash} from '../server/research-studies/contract.mjs';
const require=createRequire(import.meta.url),esbuild=createRequire(require.resolve('vite/package.json'))('esbuild');
const built=await esbuild.build({entryPoints:[new URL('../pages/shared/ExecutionRelease.jsx',import.meta.url).pathname],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',loader:{'.css':'empty'},plugins:[{name:'offline-release-boundaries',setup(b){b.onResolve({filter:/(platform-user\.js|Components\.jsx|ConfirmDialog\.jsx|ExecutionPolicyPanel\.jsx|ExecutionMigration\.jsx)$/},a=>({path:a.path,namespace:'offline'}));b.onLoad({filter:/.*/,namespace:'offline'},({path})=>({contents:path.endsWith('platform-user.js')?'export const getPlatformUser=()=>globalThis.__wf03User;':path.endsWith('Components.jsx')?"export const Button='button',Card='card';":path.endsWith('ConfirmDialog.jsx')?"export default 'dialog';":path.endsWith('ExecutionPolicyPanel.jsx')?"export default 'policy-panel';":"export default 'migration-panel';"}));}}]});
const revision='a'.repeat(64),policyHash='b'.repeat(64);
const makeView=(status='pending_review',ready=true)=>({protocol:{id:'protocol',versionNumber:1,status,revision},policy:{id:'policy',contentHash:policyHash,versionNumber:1,status:['approved','executing'].includes(status)?'approved':'draft',sections:{}},approvedPolicy:['approved','executing'].includes(status)?{id:'policy',contentHash:policyHash}:null,release:{gate:{ready},currentFindings:[]},fixedReferences:{ready:true,issues:[]},policyIssues:[],submissionPolicyIssues:[],capabilities:{canManageRelease:true,canCheck:['draft','pending_review'].includes(status),canSubmitWithCheck:status==='draft',canSubmit:status==='draft'&&ready,canApprove:status==='pending_review'&&ready,canApproveAndActivate:status==='pending_review'&&ready,canActivate:status==='approved'&&ready,canReturn:status==='pending_review'}});
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
function harness(initial=makeView()){
 let slots=[],cursor=0,effects=[],tree=null,changed=true,current=initial,protocolRevision,blocked=false,url=new URL('http://offline/pages/s07/?formalPreparation=1&studyId=study&protocolId=protocol');const calls=[],proofs=new Map(),stored=new Map(),hooks={},dirtySignals=[],storageControl={writes:0,failAt:null},listeners={window:new Map(),document:new Map()};
 const React={createElement:(type,props,...children)=>({type,props:{...props,children}}),useRef(v){const i=cursor++;return slots[i]??(slots[i]={current:v});},useState(v){const i=cursor++;if(!(i in slots))slots[i]=typeof v==='function'?v():v;return [slots[i],next=>{slots[i]=typeof next==='function'?next(slots[i]):next;changed=true;}];},useEffect(setup,deps){const i=cursor++,old=slots[i];if(!old||JSON.stringify(old.deps)!==JSON.stringify(deps))effects.push(()=>{old?.cleanup?.();slots[i]={deps,cleanup:setup()};});}};
 const module={exports:{}};new Function('require','module','exports',built.outputFiles[0].text)(n=>n==='react'?React:require(n),module,module.exports);const Component=module.exports.default;
 const saved=new Map();for(const k of ['window','document','location','sessionStorage','fetch','setInterval','clearInterval','CustomEvent','__wf03User'])saved.set(k,globalThis[k]);
 let resuming=false;
 const surface=kind=>({addEventListener(t,f){const set=listeners[kind].get(t)??new Set();set.add(f);listeners[kind].set(t,set);},removeEventListener(t,f){listeners[kind].get(t)?.delete(f);},dispatchEvent(e){if(e.type==='focus'||e.type==='online')resuming=true;for(const f of listeners[kind].get(e.type)??[])f(e);return true;}});
 globalThis.__wf03User={id:'actor',authVersion:0,authenticated:true};globalThis.window=surface('window');globalThis.document={...surface('document'),visibilityState:'visible',activeElement:{id:'trigger'}};globalThis.location={get pathname(){return url.pathname;},get search(){return url.search;},get href(){return url.href;}};globalThis.sessionStorage={getItem:k=>stored.get(k)??null,setItem:(k,v)=>{if(++storageControl.writes===storageControl.failAt)throw Error('storage blocked');stored.set(k,v);},removeItem:k=>stored.delete(k)};globalThis.setInterval=()=>0;globalThis.clearInterval=()=>{};globalThis.CustomEvent=class{constructor(type,{detail}={}){this.type=type;this.detail=detail;}};
 const proof=(action,body)=>{const status=({approve:'approved',activate:'executing',check:'draft',submit:'pending_review'})[action],result={...makeView(status),...(action==='check'?{check:{gate:{ready:true}}}:{}),receipt:{proofVersion:1,requestKey:body.requestKey,requestHash:requestHash(body),authVersion:globalThis.__wf03User.authVersion,actorId:globalThis.__wf03User.id,studyId:'study',action:'protocol.'+action,targetId:'protocol'}};proofs.set(body.requestKey,result);return result;};
 globalThis.fetch=async(path,opts)=>{const body=opts.body?JSON.parse(opts.body):null;calls.push({path,method:opts.method,body});let data;if(path==='/api/auth/me')data={accountId:globalThis.__wf03User.id,authVersion:globalThis.__wf03User.authVersion};else if(path.includes('/release-receipts/')){const key=path.split('/release-receipts/')[1].split('?')[0];data=hooks.receipt?await hooks.receipt(key,path):proofs.has(key)?{found:true,result:proofs.get(key)}:{found:false};}else if(opts.method==='POST'){const action=path.split('/').at(-1);if(hooks.write)data=await hooks.write(action,body);else{data=proof(action,body);current=makeView(data.protocol.status);}}else if(path.endsWith('/release')){
  const viewer={accountId:globalThis.__wf03User.id,authVersion:globalThis.__wf03User.authVersion};
  data={viewer,...(hooks.release?await hooks.release():current)};
 }else throw Error('Unexpected offline release request '+path);if(data?.$http)return{ok:false,status:data.$http.status,json:async()=>({code:data.$http.code,message:data.$http.message})};return{ok:true,status:200,json:async()=>data};};
 const onDirtyChange=v=>dirtySignals.push(v);function render(){cursor=0;effects=[];changed=false;tree=Component({studyId:'study',protocolId:'protocol',protocolRevision,onDirtyChange,blocked});for(const effect of effects)effect();}
 const walk=n=>n==null?[]:Array.isArray(n)?n.flatMap(walk):typeof n==='object'?[n,...walk(n.props?.children)]:[];
 const text=n=>n==null?'':Array.isArray(n)?n.map(text).join(''):typeof n==='object'?text(n.props?.children):String(n);
 const nodes=()=>walk(tree),button=label=>nodes().find(n=>n.type==='button'&&text(n)===label),dialog=()=>nodes().find(n=>n.type==='dialog'),panel=()=>nodes().find(n=>n.type==='policy-panel');
 async function flush(){
  // watchPreparation coalesces focus and reconnect with an 80 ms timeout.
  if(resuming){resuming=false;await new Promise(resolve=>setTimeout(resolve,90));}
  for(let i=0;i<15;i++){if(changed)render();await new Promise(r=>setImmediate(r));}if(changed)render();}
 const api={calls,proofs,stored,hooks,dirtySignals,storageControl,proof,flush,button,dialog,panel,text,nodes,get view(){return current;},set view(v){current=v;},mount(){slots=[];changed=true;render();},unmount(){for(const s of slots)s?.cleanup?.();slots=[];tree=null;},async click(label){const b=button(label);assert.ok(b,'missing '+label);assert.notEqual(b.props.disabled,true,'disabled '+label);b.props.onClick({currentTarget:{}});await flush();},async confirm(){assert.ok(dialog());dialog().props.onConfirm();await flush();},unload(){const e={type:'beforeunload',prevented:false,preventDefault(){this.prevented=true;}};window.dispatchEvent(e);return e;},identity(value){globalThis.__wf03User={...globalThis.__wf03User,...value};window.dispatchEvent(new CustomEvent('qiyan:user-change',{detail:globalThis.__wf03User}));},focus(){window.dispatchEvent({type:'focus'});},setRevision(value){protocolRevision=value;changed=true;},setBlocked(value){blocked=value;changed=true;},setUrl(value){url=new URL(value,url);},cleanup(){api.unmount();for(const[k,v]of saved)if(v===undefined)delete globalThis[k];else globalThis[k]=v;}};api.mount();return api;
}
test('one component confirmation chains approval and activation; cancel does not persist or dispatch',async()=>{const h=harness();try{await h.flush();await h.click('批准并启用');assert.equal(h.calls.filter(c=>c.method==='POST').length,0);assert.equal(h.stored.size,0);h.dialog().props.onCancel();await h.flush();await h.click('批准并启用');await h.confirm();assert.deepEqual(h.calls.filter(c=>c.method==='POST').map(c=>c.path.split('/').at(-1)),['approve','activate']);assert.equal(h.dialog(),undefined);assert.equal(h.stored.size,0);}finally{h.cleanup();}});
test('only approve remains separate and never activates',async()=>{const h=harness();try{await h.flush();await h.click('仅批准');await h.confirm();assert.deepEqual(h.calls.filter(c=>c.method==='POST').map(c=>c.path.split('/').at(-1)),['approve']);assert.ok(h.button('启用方案'));}finally{h.cleanup();}});
test('confirmation snapshot never follows a later policy from a quiet GET',async()=>{const h=harness();try{await h.flush();await h.click('批准并启用');h.view={...makeView(),policy:{...makeView().policy,id:'later-policy'}};h.focus();await h.flush();h.hooks.write=(action,body)=>{assert.equal(action,'approve');assert.equal(body.policyVersionId,'policy');return{$http:{status:409,code:'EXECUTION_POLICY_CONFLICT',message:'policy changed'}};};await h.confirm();assert.equal(h.calls.filter(c=>c.method==='POST').length,1);assert.ok(h.text(h.nodes()).includes('policy changed'));}finally{h.cleanup();}});
test('new input after dialog opens blocks confirmation and remains in the component',async()=>{const h=harness();try{await h.flush();await h.click('批准并启用');const textarea=h.nodes().find(n=>n.type==='textarea');textarea.props.onChange({target:{value:'Later reason'}});await h.flush();await h.confirm();assert.equal(h.calls.filter(c=>c.method==='POST').length,0);assert.equal(h.nodes().find(n=>n.type==='textarea').props.value,'Later reason');}finally{h.cleanup();}});
test('approval unknown survives remount; GET recovery pauses approved and known checkpoint alone permits leaving',async()=>{const h=harness();try{await h.flush();h.hooks.write=async(action,body)=>{assert.equal(action,'approve');h.proof(action,body);h.view=makeView('approved');throw Error('lost response');};const first=deferred();h.hooks.receipt=()=>first.promise;await h.click('批准并启用');await h.confirm();assert.equal(h.unload().prevented,true);assert.equal(h.stored.size,1);h.unmount();delete h.hooks.receipt;first.resolve({found:false});h.mount();await h.flush();assert.ok(h.button('继续启用'));assert.equal(h.calls.filter(c=>c.method==='POST').length,1);assert.equal(h.unload().prevented,false);assert.equal(h.dirtySignals.at(-1),false);delete h.hooks.write;await h.click('继续启用');assert.equal(h.calls.filter(c=>c.path.endsWith('/approve')).length,1);assert.equal(h.calls.filter(c=>c.path.endsWith('/activate')).length,1);}finally{h.cleanup();}});
test('submit automatically checks a missing gate and blocks on unsuccessful fresh conditions',async()=>{for(const blocked of [false,true]){const h=harness(makeView('draft',false));try{await h.flush();h.hooks.write=(action,body)=>{const result=h.proof(action,body);h.view=makeView(result.protocol.status,action==='check'?!blocked:true);return result;};await h.click('提交审核');assert.deepEqual(h.calls.filter(c=>c.method==='POST').map(c=>c.path.split('/').at(-1)),blocked?['check']:['check','submit']);assert.equal(h.dialog(),undefined);}finally{h.cleanup();}}});
test('same actor authVersion change discards late private callbacks without clearing a newer write busy state',async()=>{const h=harness();try{await h.flush();const old=deferred();h.hooks.write=(action,body)=>old.promise.then(()=>h.proof(action,body));await h.click('批准并启用');h.dialog().props.onConfirm();await h.flush();h.identity({authVersion:1});delete h.hooks.write;await h.flush();const current=deferred();h.hooks.write=(action,body)=>current.promise.then(()=>{h.view=makeView(action==='approve'?'approved':'executing');return h.proof(action,body);});await h.click('批准并启用');h.dialog().props.onConfirm();await h.flush();assert.equal(h.unload().prevented,true);old.resolve();await h.flush();assert.equal(h.unload().prevented,true);assert.equal(h.button('核对上次批准结果'),undefined);assert.match(h.text(h.nodes()),/正在批准方案/);current.resolve();await h.flush();assert.equal(h.view.protocol.status,'executing');}finally{h.cleanup();}});

test('parent scientific edits during check preserve the known check and prevent the later submit',async()=>{const h=harness(makeView('draft',false));try{await h.flush();const waiting=deferred();h.hooks.write=async(action,body)=>{assert.equal(action,'check');const result=h.proof(action,body);h.view=makeView('draft',true);await waiting.promise;return result;};await h.click('提交审核');h.setBlocked(true);await h.flush();waiting.resolve();await h.flush();assert.deepEqual(h.calls.filter(c=>c.method==='POST').map(c=>c.path.split('/').at(-1)),['check']);assert.equal(h.button('继续提交审核').props.disabled,true);const marker=JSON.parse([...h.stored.values()][0]);assert.equal(marker.phase,'checked');assert.equal(marker.pending,null);assert.equal(marker.completed.action,'check');}finally{h.cleanup();}});
test('unknown check receipt can be read under parent dirty without automatically submitting',async()=>{const h=harness(makeView('draft',false));try{await h.flush();h.hooks.write=(action,body)=>{h.proof(action,body);h.view=makeView('draft',true);throw Error('lost');};await h.click('提交审核');h.setBlocked(true);await h.flush();await h.click('核对上次检查结果');assert.equal(h.calls.filter(c=>c.method==='POST').length,1);assert.equal(h.button('继续提交审核').props.disabled,true);assert.equal(h.unload().prevented,false);}finally{h.cleanup();}});
test('activation lost response recovers only its own receipt without replaying approval or activation',async()=>{const h=harness();try{await h.flush();h.hooks.write=(action,body)=>{const result=h.proof(action,body);h.view=makeView(result.protocol.status);if(action==='activate')throw Error('activation lost');return result;};await h.click('批准并启用');await h.confirm();assert.equal(h.button('核对上次启用结果'),undefined);assert.equal(h.calls.filter(c=>c.path.includes('action=activate&requestHash=')).length,1);assert.ok(h.text(h.nodes()).includes('方案状态：执行中'));assert.equal(h.calls.filter(c=>c.path.endsWith('/approve')).length,1);assert.equal(h.calls.filter(c=>c.path.endsWith('/activate')).length,1);assert.equal(h.stored.size,0);}finally{h.cleanup();}});
test('quiet release GET never overwrites a later editable policy input',async()=>{const h=harness(makeView('draft'));try{await h.flush();const waiting=deferred();h.hooks.release=()=>waiting.promise;h.focus();await h.flush();const sections=structuredClone(h.panel().props.sections);sections.ethics.reason='LATER POLICY INPUT';h.panel().props.onChange(sections);await h.flush();waiting.resolve({...makeView('draft'),policy:{...makeView('draft').policy,id:'later-policy'}});await h.flush();assert.equal(h.panel().props.sections.ethics.reason,'LATER POLICY INPUT');assert.equal(h.panel().props.dirty,true);}finally{h.cleanup();}});

test('known approved checkpoint recognizes another completed activation only after original proof and fresh read',async()=>{const h=harness();try{await h.flush();h.hooks.write=(action,body)=>{const result=h.proof(action,body);h.view=makeView('approved');return result;};h.hooks.release=async()=>{if(h.calls.some(c=>c.method==='POST'))throw Error('after approval read failed');return h.view;};await h.click('批准并启用');await h.confirm();assert.ok(h.button('继续启用'));h.unmount();delete h.hooks.release;h.view=makeView('executing');h.mount();await h.flush();const count=h.calls.filter(c=>c.method==='POST').length;await h.click('核对当前完成状态');assert.equal(h.calls.filter(c=>c.method==='POST').length,count);assert.equal(h.stored.size,0);assert.ok(h.text(h.nodes()).includes('本次没有再次提交或启用'));}finally{h.cleanup();}});

test('component storage failure blocks dispatch and rapid repeated confirmation cannot duplicate a native action',async()=>{const h=harness();try{await h.flush();h.storageControl.failAt=1;await h.click('批准并启用');await h.confirm();assert.equal(h.calls.filter(c=>c.method==='POST').length,0);assert.ok(h.text(h.nodes()).includes('无法保留'));h.storageControl.failAt=null;await h.click('批准并启用');const confirm=h.dialog().props.onConfirm;confirm();confirm();await h.flush();assert.deepEqual(h.calls.filter(c=>c.method==='POST').map(c=>c.path.split('/').at(-1)),['approve','activate']);}finally{h.cleanup();}});
test('independent review blockers keep approval and combined approval unavailable to the author',async()=>{const initial=makeView();initial.capabilities.canApprove=false;initial.capabilities.canApproveAndActivate=false;initial.policyIssues=['independent_review_required'];const h=harness(initial);try{await h.flush();assert.equal(h.button('批准并启用'),undefined);assert.equal(h.button('仅批准'),undefined);assert.ok(h.text(h.nodes()).includes('另一位有权人员'));assert.equal(h.calls.filter(c=>c.method==='POST').length,0);}finally{h.cleanup();}});

test('every single-action write confirmation rejects captured callbacks after actor version or URL changes',async()=>{for(const action of ['仅批准','启用方案'])for(const change of ['actor','version','url']){const h=harness(makeView(action==='仅批准'?'pending_review':'approved'));try{await h.flush();await h.click(action);const old=h.dialog().props.onConfirm;if(change==='actor')h.identity({id:'other'});else if(change==='version')h.identity({authVersion:1});else{h.setUrl('/pages/s07/?formalPreparation=1&studyId=study&protocolId=protocol&governanceModule=all&governancePage=2');h.focus();}await h.flush();old();await h.flush();assert.equal(h.calls.filter(c=>c.method==='POST').length,0,action+' '+change);assert.equal(h.dialog(),undefined);}finally{h.cleanup();}}});
test('an obsolete confirmation callback cannot close or execute a newer identity confirmation',async()=>{const h=harness();try{await h.flush();await h.click('仅批准');const old=h.dialog().props.onConfirm;h.identity({authVersion:1});await h.flush();await h.click('仅批准');const current=h.dialog();old();await h.flush();assert.equal(h.dialog(),current);assert.equal(h.calls.filter(c=>c.method==='POST').length,0);await h.confirm();assert.equal(h.calls.filter(c=>c.method==='POST').length,1);}finally{h.cleanup();}});
test('combined confirmation displays the frozen protocol and policy version numbers',async()=>{const h=harness();try{await h.flush();await h.click('批准并启用');assert.ok(h.text(h.dialog()).includes('方案 v1'));assert.ok(h.text(h.dialog()).includes('政策 v1'));h.view={...makeView(),policy:{...makeView().policy,versionNumber:2}};h.focus();await h.flush();assert.ok(h.text(h.dialog()).includes('政策 v1'));assert.equal(h.text(h.dialog()).includes('政策 v2'),false);}finally{h.cleanup();}});

test('single enable recovers its receipt automatically and shows progress while waiting',async()=>{
 const h=harness(makeView('approved')),response=deferred();
 try{
  await h.flush();
  h.hooks.write=(action,body)=>{h.proof(action,body);h.view=makeView('executing');throw Error('response lost');};
  h.hooks.receipt=()=>response.promise;
  await h.click('启用方案');await h.confirm();
  assert.match(h.text(h.nodes()),/正在核对上次操作结果/);
  assert.equal(h.unload().prevented,true);
  assert.equal(h.button('按原请求重试'),undefined);
  const write=h.calls.find(c=>c.method==='POST');
  assert.ok(h.calls.some(c=>c.path.includes('/release-receipts/'+write.body.requestKey+'?action=activate&requestHash=')));
  response.resolve({found:true,result:h.proofs.get(write.body.requestKey)});
  await h.flush();
  assert.match(h.text(h.nodes()),/方案状态：执行中/);
  assert.equal(h.calls.filter(c=>c.method==='POST').length,1);
  assert.equal(h.unload().prevented,false);
  assert.equal(h.stored.size,0);
 }finally{h.cleanup();}
});
test('activation before dispatch lost, bounded reads then explicit same request retry without approval replay',async()=>{
 const h=harness();
 try{
  await h.flush();
  h.hooks.write=(action,body)=>{
   if(action==='activate')throw Error('connection lost');
   h.view=makeView('approved');return h.proof(action,body);
  };
  await h.click('批准并启用');await h.confirm();
  assert.equal(h.button('按原请求重试'),undefined);
  await new Promise(resolve=>setTimeout(resolve,2300));await h.flush();
  assert.ok(h.button('按原请求重试'));
  assert.equal(h.calls.filter(c=>c.path.includes('action=activate&requestHash=')).length,3);
  assert.equal(h.calls.filter(c=>c.method==='POST').length,2);
  assert.match(h.text(h.nodes()),/方案状态：已批准/);
  delete h.hooks.write;
  await h.click('按原请求重试');
  const writes=h.calls.filter(c=>c.method==='POST');
  assert.deepEqual(writes.map(c=>c.path.split('/').at(-1)),['approve','activate','activate']);
  assert.deepEqual(writes[2].body,writes[1].body);
  assert.match(h.text(h.nodes()),/方案状态：执行中/);
  assert.equal(h.stored.size,0);
 }finally{h.cleanup();}
});
test('a later activation clears the stale submission notice on background refresh',async()=>{
 const h=harness(makeView('draft'));
 try{
  await h.flush();await h.click('提交审核');
  assert.match(h.text(h.nodes()),/方案已提交审核/);
  h.view=makeView('executing');h.focus();await h.flush();
  assert.match(h.text(h.nodes()),/方案状态：执行中/);
  assert.doesNotMatch(h.text(h.nodes()),/方案已提交审核/);
 }finally{h.cleanup();}
});
test('a confirmed activation with a failed display read disables writes until the next status read',async()=>{
 const h=harness(makeView('approved'));
 try{
  await h.flush();h.hooks.release=()=>{throw Error('unavailable');};
  await h.click('启用方案');await h.confirm();
  assert.match(h.text(h.nodes()),/操作已完成，但当前状态无法核对/);
  assert.equal(h.button('启用方案').props.disabled,true);
  assert.equal(h.stored.size,0);
  delete h.hooks.release;h.focus();await h.flush();
  assert.match(h.text(h.nodes()),/方案状态：执行中/);
  assert.equal(h.calls.filter(c=>c.method==='POST').length,1);
 }finally{h.cleanup();}
});
test('a definitive rejected activation does not probe or offer a retry',async()=>{
 const h=harness(makeView('approved'));
 try{
  await h.flush();
  h.hooks.write=()=>({$http:{status:409,code:'EXECUTION_POLICY_CONFLICT',message:'政策已改变'}});
  await h.click('启用方案');await h.confirm();
  assert.match(h.text(h.nodes()),/政策已改变/);
  assert.equal(h.calls.filter(c=>c.path.includes('/release-receipts/')).length,0);
  assert.equal(h.button('按原请求重试'),undefined);
  assert.equal(h.stored.size,0);
 }finally{h.cleanup();}
});
test('response for another account cannot finish or retry an unconfirmed enable',async()=>{
 const h=harness(makeView('approved'));
 try{
  await h.flush();
  h.hooks.write=(action,body)=>{h.proof(action,body);throw Error('interrupted');};
  h.hooks.receipt=key=>{const result=structuredClone(h.proofs.get(key));result.receipt.actorId='other';return{found:true,result};};
  await h.click('启用方案');await h.confirm();
  assert.ok(h.button('核对上次启用结果'));
  assert.equal(h.button('按原请求重试'),undefined);
  assert.equal(h.stored.size,1);
  assert.doesNotMatch(h.text(h.nodes()),/方案已批准并启用/);
 }finally{h.cleanup();}
});

test('reconnect reads the pending proof again, without another activation post',async()=>{
 const h=harness(makeView('approved'));
 try{
  await h.flush();
  h.hooks.write=(action,body)=>{h.proof(action,body);h.view=makeView('executing');throw Error('lost');};
  h.hooks.receipt=()=>({found:true,result:null});
  await h.click('启用方案');await h.confirm();
  assert.equal(h.stored.size,1);
  delete h.hooks.receipt;
  window.dispatchEvent({type:'online'});await h.flush();
  // The receipt digest runs asynchronously after the focus debounce. Wait for
  // the original marker to clear, including when the test runner is busy.
  for(let i=0;h.stored.size&&i<100;i++){
   await new Promise(resolve=>setTimeout(resolve,10));await h.flush();
  }
  assert.equal(h.calls.filter(c=>c.method==='POST').length,1);
  assert.equal(h.calls.filter(c=>c.path.includes('action=activate&requestHash=')).length,2);
  assert.equal(h.stored.size,0);
  assert.match(h.text(h.nodes()),/方案状态：执行中/);
 }finally{h.cleanup();}
});
test('late automatic receipt cannot open a study or display success under another login',async()=>{
 const h=harness(makeView('approved')),response=deferred();
 try{
  await h.flush();let result;
  h.hooks.write=(action,body)=>{result=h.proof(action,body);throw Error('interrupted');};
  h.hooks.receipt=()=>response.promise;
  await h.click('启用方案');await h.confirm();
  assert.match(h.text(h.nodes()),/正在核对上次操作结果/);
  h.view=makeView('draft');h.identity({id:'other'});await h.flush();
  response.resolve({found:true,result});await h.flush();
  assert.equal(h.calls.filter(c=>c.method==='POST').length,1);
  assert.equal(h.stored.size,1);
  assert.match(h.text(h.nodes()),/方案状态：草稿/);
  assert.doesNotMatch(h.text(h.nodes()),/已启用|执行中|核对上次启用结果/);
 }finally{h.cleanup();}
});

test('draft without a policy directs the operator to the first policy field without a write or pending receipt',async()=>{
 const initial=makeView('draft',false);
 initial.policy=null;
 initial.policyIssues=initial.submissionPolicyIssues=['policy_missing'];
 initial.capabilities.canSubmitWithCheck=false;
 const h=harness(initial);
 try{
  await h.flush();
  let focused=0;
  const item={open:false,querySelector:selector=>selector==='select'?{focus:()=>focused++}:null};
  h.nodes()[0].props.ref.current={querySelector:selector=>selector==='.ep-policy form details'?item:null};
  await h.click('检查启动条件');
  await h.click('检查启动条件');
  assert.equal(h.calls.filter(c=>c.method==='POST'||c.method==='PUT').length,0);
  assert.equal(h.stored.size,0);
  assert.equal(item.open,true);
  assert.equal(focused,2);
  assert.match(h.text(h.nodes()[0]),/请先填写并保存研究政策，再检查启动条件/);
  assert.equal(h.button('提交审核'),undefined);
 }finally{h.cleanup();}
});
test('saved policy still dispatches a check and reports actual conflicts',async()=>{
 const h=harness(makeView('draft'));
 try{
  await h.flush();
  h.hooks.write=async()=>({$http:{status:409,code:'RESEARCH_VERSION_CONFLICT'}});
  await h.click('检查启动条件');
  assert.equal(h.calls.filter(c=>c.path.endsWith('/check')&&c.method==='POST').length,1);
  assert.match(h.text(h.nodes()[0]),/方案或政策已变化/);
 }finally{h.cleanup();}
});
test('a reader does not get an editable policy or a startup check for an empty draft',async()=>{
 const initial=makeView('draft',false);
 initial.policy=null;
 initial.policyIssues=initial.submissionPolicyIssues=['policy_missing'];
 initial.capabilities={canManageRelease:false,canCheck:false};
 const h=harness(initial);
 try{
  await h.flush();
  assert.equal(h.button('检查启动条件'),undefined);
  assert.equal(h.button('提交审核'),undefined);
  assert.equal(h.panel().props.canEdit,false);
  assert.equal(h.calls.filter(c=>c.method==='POST'||c.method==='PUT').length,0);
 }finally{h.cleanup();}
});
test('editor save refreshes approval view before enabling a startup check on the new revision',async()=>{
 const h=harness(makeView('draft'));
 const wait=deferred();
 try{
  await h.flush();
  const next=makeView('draft');
  next.protocol.revision='c'.repeat(64);
  const start=h.calls.length;
  h.hooks.release=()=>wait.promise;
  h.setRevision(next.protocol.revision);
  await h.flush();
  assert.equal(h.button('检查启动条件').props.disabled,true);
  wait.resolve(next);
  await h.flush();
  assert.equal(h.button('检查启动条件').props.disabled,false);
  assert.deepEqual(h.calls.slice(start).map(x=>x.path.split('/').at(-1)),['release']);
 }finally{h.cleanup();}
});
