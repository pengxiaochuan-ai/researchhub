// Real ResearchSubjects and EnrollmentCheck hook/event closures, with no DOM/browser/HTTP/PG.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {requestHash} from '../server/research-studies/contract.mjs';
const require=createRequire(import.meta.url),esbuild=createRequire(require.resolve('vite/package.json'))('esbuild');
const built=await esbuild.build({entryPoints:[new URL('../pages/shared/ResearchSubjects.jsx',import.meta.url).pathname],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',loader:{'.css':'empty'},plugins:[{name:'offline-subject-boundaries',setup(b){b.onResolve({filter:/(platform-user\.js|Components\.jsx|ConfirmDialog\.jsx|AgentMediaIngest\.jsx|StudySimulationNotice\.jsx)$/},a=>({path:a.path,namespace:'offline'}));b.onLoad({filter:/.*/,namespace:'offline'},({path})=>({contents:path.endsWith('platform-user.js')?'export const getPlatformUser=()=>globalThis.__wf04User;':path.endsWith('Components.jsx')?"export const Button='button',Card='card';":path.endsWith('ConfirmDialog.jsx')?"export default 'dialog';":path.endsWith('AgentMediaIngest.jsx')?"export const RegisteredMediaList='media-list';":"export default 'simulation-notice';"}));}}]});
const kinds=['screening','research_consent','data_use_consent'],names={screening:'筛选',research_consent:'研究参与同意',data_use_consent:'数据使用同意'},policyHash='b'.repeat(64);
function initial(){return {studyId:'study',subject:{id:'subject',subjectId:'SYNTHETIC'},protocol:{id:'protocol',status:'executing',versionNumber:1,title:'合成方案'},policy:{id:'policy',contentHash:policyHash,sections:{screening:{status:'configured',rules:{decisionMethod:'manual'}},researchConsent:{status:'configured',rules:{textVersion:'consent-v1'}},dataUse:{status:'configured',rules:{scope:'scope-v1'}}}},enrollment:null,events:[],eligibility:{ready:false,issues:['screening_missing','research_consent_missing','data_use_consent_missing']},capabilities:{canRecordScreening:true,canRecordResearchConsent:true,canRecordDataUseConsent:true,canEnroll:false,canWithdrawResearchConsent:false,canWithdrawDataUseConsent:false,canExit:false}};}
function harness(seed=initial(),pageId='s04'){
 let mounted=true,tree=null,changed=true,slots=null,cursor=0,effects=[],current=structuredClone(seed),url=new URL(pageId==='s03'?'http://offline/pages/s03/?formalSubjects=1&studyId=study':'http://offline/pages/s04/?formalSubjects=1&studyId=study&subjectId=subject'),time=Date.parse('2026-11-17T10:00:00.000Z'),sequence=current.events.length;const components=new Map(),listeners={window:new Map(),document:new Map()},stored=new Map(),calls=[],proofs=new Map(),hooks={},timers=new Map();let timerId=0;
 const React={createElement:(type,props,...children)=>({type,props:{...props,children}}),useRef(v){const i=cursor++;return slots[i]??(slots[i]={current:v});},useState(v){const s=slots,i=cursor++;if(!(i in s))s[i]=typeof v==='function'?v():v;return [s[i],next=>{s[i]=typeof next==='function'?next(s[i]):next;changed=true;}];},useEffect(setup,deps){const s=slots,i=cursor++,old=s[i];if(!old||JSON.stringify(old.deps)!==JSON.stringify(deps))effects.push(()=>{old?.cleanup?.();s[i]={deps,cleanup:setup()};});}};
 const module={exports:{}};new Function('require','module','exports',built.outputFiles[0].text)(n=>n==='react'?React:require(n),module,module.exports);const Component=module.exports.default;
 const saved=new Map();for(const key of ['window','document','location','sessionStorage','fetch','setInterval','clearInterval','setTimeout','clearTimeout','CustomEvent','__wf04User'])saved.set(key,globalThis[key]);const oldNow=Date.now;Date.now=()=>time;
 const surface=kind=>({addEventListener(t,f){const set=listeners[kind].get(t)??new Set();set.add(f);listeners[kind].set(t,set);},removeEventListener(t,f){listeners[kind].get(t)?.delete(f);},dispatchEvent(e){for(const f of listeners[kind].get(e.type)??[])f(e);return true;}});
 globalThis.__wf04User={id:'actor',authVersion:0,authenticated:true};globalThis.window=surface('window');globalThis.document={...surface('document'),visibilityState:'visible',activeElement:{id:'trigger'}};globalThis.location={get hash(){return url.hash;},get pathname(){return url.pathname;},get search(){return url.search;},get href(){return url.href;},get origin(){return url.origin;},assign:v=>calls.push({navigation:v})};globalThis.sessionStorage={getItem:k=>stored.get(k)??null,setItem:(k,v)=>{if(hooks.storage)hooks.storage();stored.set(k,v);},removeItem:k=>stored.delete(k)};globalThis.setInterval=()=>0;globalThis.clearInterval=()=>{};globalThis.setTimeout=(f,ms)=>{const id=++timerId;timers.set(id,{f,at:time+ms});return id;};globalThis.clearTimeout=id=>timers.delete(id);globalThis.CustomEvent=class{constructor(type,{detail}={}){this.type=type;this.detail=detail;}};
 function proof(action,body){let event;if(action==='record'){event={id:'event-'+(++sequence),sequence,protocolVersionId:'protocol',policyVersionId:'policy',policyHash,recordedBy:__wf04User.id,...body.event};current={...current,events:[...current.events,event]};if(kinds.every(k=>current.events.some(e=>e.kind===k&&['passed','granted','not_applicable'].includes(e.decision)))){current.eligibility={ready:true,issues:[]};current.capabilities.canEnroll=true;}}else current={...current,enrollment:{id:'enrollment',subjectId:'subject',protocolVersionId:'protocol',status:'enrolled'},capabilities:{...current.capabilities,canEnroll:false,canWithdrawResearchConsent:true,canWithdrawDataUseConsent:true,canExit:true}};
  const result={...structuredClone(current),...(event?{event}:{}),receipt:{proofVersion:1,id:'receipt-'+body.requestKey,requestKey:body.requestKey,requestHash:requestHash(body),actorId:__wf04User.id,authVersion:__wf04User.authVersion,studyId:'study',subjectId:'subject',protocolId:'protocol',policyVersionId:'policy',policyHash,action:'participation.'+action,targetId:'subject',...(event?{eventId:event.id,eventSequence:event.sequence,eventKind:event.kind}:{})}};proofs.set(body.requestKey,result);return result;
 }
 globalThis.fetch=async(path,opts={})=>{const body=opts.body?JSON.parse(opts.body):null;calls.push({path,method:opts.method??'GET',body});let data;if(path==='/api/auth/me')data=hooks.identity?await hooks.identity():{accountId:__wf04User.id,authVersion:__wf04User.authVersion};
  else if(path.startsWith('/api/research-studies/study/subjects?'))data=hooks.list?await hooks.list():{items:[],capabilities:{canCreate:true}};
  else if(path.includes('/subjects/receipts/')||path.includes('/participation/receipts/')){const key=new URL(path,'http://offline').pathname.split('/').at(-1);data=hooks.receipt?await hooks.receipt(key,path):proofs.get(key)??{$http:{status:404,code:'RESEARCH_RECEIPT_NOT_FOUND'}};}else if(opts.method==='POST'){const action=path.endsWith('/enroll')?'enroll':'record';data=hooks.write?await hooks.write(action,body):proof(action,body);}else if(path.endsWith('/participation'))data=hooks.participation?await hooks.participation():current;else if(path.endsWith('/subjects/subject'))data=hooks.subject?await hooks.subject():{subject:current.subject,enrollment:current.enrollment,visits:[],capabilities:{canExecute:true}};else throw Error('Unexpected offline subject request '+path);if(data?.$http)return {ok:false,status:data.$http.status,json:async()=>({message:data.$http.message||'not found',code:data.$http.code})};return {ok:true,status:200,json:async()=>data};};
 function expand(node,path='root'){if(node==null||typeof node!=='object')return node;if(Array.isArray(node))return node.map((n,i)=>expand(n,path+'/'+(n?.props?.key??i)));if(typeof node.type==='function'){const key=path+'/'+node.type.name;const own=components.get(key)??[];components.set(key,own);slots=own;cursor=0;return expand(node.type(node.props),key);}return {...node,props:{...node.props,children:expand(node.props?.children,path+'/children')}};}
 function render(){if(!mounted)return;changed=false;effects=[];tree=expand({type:Component,props:{pageId}});for(const effect of effects)effect();}
 const walk=n=>n==null?[]:Array.isArray(n)?n.flatMap(walk):typeof n==='object'?[n,...walk(n.props?.children)]:[],text=n=>n==null?'':Array.isArray(n)?n.map(text).join(''):typeof n==='object'?text(n.props?.children):String(n);
 // Fake HTTP responses settle in microtasks, but real WebCrypto may finish
 // many event turns later. Track actual completion without changing the result
 // or waiting on intentionally held network requests and the fake clock.
 const nativeDigest=crypto.subtle.digest;
 let hashing=0;
 crypto.subtle.digest=async function(...args){
  hashing++;
  try{return await nativeDigest.apply(this,args);}finally{hashing--;}
 };
 async function flush(){
  const deadline=performance.now()+5000;
  do{
   if(changed&&mounted)render();
   await new Promise(resolve=>setImmediate(resolve));
   if(performance.now()>deadline)assert.fail(pageId+' did not settle: hashes='+hashing+', render='+changed);
  }while(hashing||(changed&&mounted));
 }
 async function until(ready,description){
  const deadline=performance.now()+5000;
  do{
   await flush();
   if(ready())return;
  }while(performance.now()<deadline);
  assert.fail(pageId+' did not reach '+description);
 }
 const nodes=()=>walk(tree),button=label=>nodes().find(n=>n.type==='button'&&text(n)===label),field=label=>nodes().find(n=>n.props?.['aria-label']===label),dialog=()=>nodes().find(n=>n.type==='dialog');
 const api={calls,stored,hooks,proof,proofs,flush,until,button,field,dialog,text,nodes,get view(){return current;},set view(value){current=value;},async click(label){const b=button(label);assert.ok(b,'missing '+label);assert.notEqual(b.props.disabled,true,'disabled '+label);b.props.onClick({currentTarget:{}});await flush();},async fill(label,value){const n=field(label);assert.ok(n,'missing field '+label);n.props.onChange({target:{value}});await flush();},identity(value){globalThis.__wf04User={...__wf04User,...value};window.dispatchEvent(new CustomEvent('qiyan:user-change',{detail:__wf04User}));},focus(){window.dispatchEvent({type:'focus'});},setUrl(value){url=new URL(value,url);changed=true;},tick(ms){time+=ms;},async advance(ms){time+=ms;for(const[id,t]of [...timers])if(t.at<=time){timers.delete(id);t.f();}await flush();},unload(){const e={type:'beforeunload',prevented:false,preventDefault(){this.prevented=true;}};window.dispatchEvent(e);return e;},unmount(){mounted=false;for(const own of components.values())for(const s of own)s?.cleanup?.();components.clear();tree=null;},mount(){mounted=true;changed=true;render();},cleanup(){api.unmount();crypto.subtle.digest=nativeDigest;Date.now=oldNow;for(const[k,v]of saved)if(v===undefined)delete globalThis[k];else globalThis[k]=v;}};api.mount();return api;
}
async function fillRows(h,rows=kinds){await h.fill('共同决定日期','2026-11-16');await h.fill('共同签署主体','PRIVATE-COMMON');for(const kind of rows){await h.fill(names[kind]+'决定',kind==='screening'?'passed':'granted');await h.fill(names[kind]+'依据','PRIVATE-'+kind);}}
test('real card starts with three empty decisions and saves three records before separate explicit enrollment',async()=>{const h=harness();try{await h.flush();for(const kind of kinds)assert.equal(h.field(names[kind]+'决定').props.value,'');await fillRows(h);await h.fill('数据使用同意单独日期','2026-11-15');await h.fill('数据使用同意单独签署主体','Different');await h.click('保存核对记录');assert.equal(h.calls.filter(c=>c.method==='POST').length,3);assert.equal(h.view.enrollment,null);const consent=h.calls.find(c=>c.body?.event?.kind==='data_use_consent');assert.equal(consent.body.event.signer,'Different');assert.ok(h.button('确认入组'));await h.click('确认入组');assert.equal(h.calls.filter(c=>c.method==='POST').length,4);assert.equal(h.view.enrollment.status,'enrolled');assert.ok(h.button('退出研究'));}finally{h.cleanup();}});
test('typed evidence without a selected decision blocks the whole save without silently omitting that row',async()=>{const h=harness();try{await h.flush();await h.fill('筛选依据','PRIVATE');await h.click('保存核对记录');assert.equal(h.calls.filter(c=>c.method==='POST').length,0);assert.ok(h.text(h.nodes()).includes('决定'));assert.equal(h.field('筛选依据').props.value,'PRIVATE');}finally{h.cleanup();}});
test('lost enrollment response stays recoverable after parent quiet GET already shows enrolled',async()=>{const v=initial();v.events=kinds.map((kind,i)=>({id:'old-'+i,kind,decision:kind==='screening'?'passed':'granted'}));v.eligibility={ready:true,issues:[]};v.capabilities.canEnroll=true;const h=harness(v);try{await h.flush();h.hooks.write=(action,body)=>{h.proof(action,body);throw Error('lost response');};await h.click('确认入组');h.focus();await h.flush();assert.equal(h.view.enrollment.status,'enrolled');assert.ok(h.button('核对上次入组结果'));const count=h.calls.filter(c=>c.method==='POST').length;await h.click('核对上次入组结果');assert.equal(h.calls.filter(c=>c.method==='POST').length,count);assert.equal(h.stored.size,0);assert.ok(h.text(h.nodes()).includes('入组'));}finally{h.cleanup();}});
test('consent unknown remount uses strict GET then waits for explicit remaining-save continuation',async()=>{const v=initial();v.events=[{id:'existing-screening',kind:'screening',decision:'passed'}];const h=harness(v);try{await h.flush();await fillRows(h,kinds.slice(1));h.hooks.write=(action,body)=>{h.proof(action,body);throw Error('lost consent');};await h.click('保存核对记录');h.unmount();h.mount();await h.flush();delete h.hooks.write;await h.click('核对上次记录结果');assert.equal(h.calls.filter(c=>c.method==='POST').length,1);assert.ok(h.button('继续保存剩余记录'));await h.click('继续保存剩余记录');assert.equal(h.calls.filter(c=>c.method==='POST').length,2);assert.deepEqual(h.calls.filter(c=>c.method==='POST').map(c=>c.body.event.kind),kinds.slice(1));assert.equal(h.view.enrollment,null);}finally{h.cleanup();}});
test('original withdrawal and exit captured confirmations cannot write after actor/version/URL context changes',async()=>{for(const action of ['撤回研究参与同意','退出研究'])for(const change of ['actor','version','url']){const v=initial();v.enrollment={id:'en',status:'enrolled',subjectId:'subject',protocolVersionId:'protocol'};v.capabilities.canWithdrawResearchConsent=true;v.capabilities.canExit=true;const h=harness(v);try{await h.flush();await h.click(action);await h.fill('决定日期','2026-11-16');await h.fill('依据','PRIVATE');await h.fill('原因','reason');await h.click('保存记录');const old=h.dialog().props.onConfirm;if(change==='actor')h.identity({id:'other'});else if(change==='version')h.identity({authVersion:1});else{h.setUrl('/pages/s04/?formalSubjects=1&studyId=study&subjectId=other');h.focus();}await h.flush();old();await h.flush();assert.equal(h.calls.filter(c=>c.method==='POST').length,0,action+' '+change);}finally{h.cleanup();}}});
test('original unknown operation checks by GET within privacy window; explicit retry 4xx keeps pending',async()=>{const h=harness();try{await h.flush();await h.click('记录筛选');await h.fill('决定','passed');await h.fill('决定日期','2026-11-16');await h.fill('依据','PRIVATE');h.hooks.write=()=>{throw Error('lost');};await h.click('保存记录');h.focus();await h.flush();h.hooks.receipt=()=>({$http:{status:404,code:'RESEARCH_RECEIPT_NOT_FOUND'}});await h.click('核对上次操作结果');assert.equal(h.calls.filter(c=>c.method==='POST').length,1);assert.ok(h.button('按原请求重试'));h.hooks.write=()=>({$http:{status:409,code:'PARTICIPATION_CHANGED',message:'changed'}});await h.click('按原请求重试');assert.ok(h.stored.size>0);assert.ok(h.button('核对上次操作结果'));}finally{h.cleanup();}});
test('intent TTL clears submitted private fields and every stored future body while keeping read-only recovery',async()=>{const h=harness();try{await h.flush();await fillRows(h);h.hooks.write=()=>{throw Error('lost');};await h.click('保存核对记录');await h.advance(900001);assert.equal([...h.stored.values()].join('').includes('PRIVATE'),false);assert.equal(h.nodes().filter(n=>['input','textarea'].includes(n.type)).some(n=>String(n.props.value).includes('PRIVATE')),false);assert.ok(h.button('核对上次记录结果'));assert.equal(h.button('按原请求重试'),undefined);}finally{h.cleanup();}});
test('quiet parent read preserves newer common and individual inputs and pure GET does not guard leaving',async()=>{const h=harness();try{await h.flush();assert.equal(h.unload().prevented,false);let release;h.hooks.participation=()=>new Promise(r=>release=r);h.focus();await h.flush();await h.fill('共同签署主体','NEW INPUT');await h.fill('研究参与同意依据','NEW EVIDENCE');release(h.view);await h.flush();assert.equal(h.field('共同签署主体').props.value,'NEW INPUT');assert.equal(h.field('研究参与同意依据').props.value,'NEW EVIDENCE');assert.equal(h.unload().prevented,true);}finally{h.cleanup();}});
test('original pending TTL removes private input and preserves a strict opaque GET marker',async()=>{const h=harness();try{await h.flush();await h.click('记录筛选');await h.fill('决定','passed');await h.fill('决定日期','2026-11-16');await h.fill('依据','PRIVATE-OLD');h.hooks.write=()=>{throw Error('lost');};await h.click('保存记录');await h.advance(900001);assert.equal([...h.stored.values()].join('').includes('PRIVATE'),false);assert.equal(h.nodes().filter(n=>['input','textarea'].includes(n.type)).some(n=>String(n.props.value).includes('PRIVATE')),false);assert.ok(h.button('核对上次操作结果'));h.hooks.receipt=()=>({$http:{status:404,code:'RESEARCH_RECEIPT_NOT_FOUND'}});await h.click('核对上次操作结果');const get=h.calls.filter(c=>c.path?.includes('/participation/receipts/')).at(-1);assert.match(get.path,/requestHash=[a-f0-9]{64}/);assert.equal(h.calls.filter(c=>c.method==='POST').length,1);}finally{h.cleanup();}});
test('unsupported screening stays visibly unavailable and cannot be guessed from policy prose',async()=>{const v=initial();v.policy.sections.screening.rules.decisionMethod='由研究者人工核对';v.capabilities.canRecordScreening=false;const h=harness(v);try{await h.flush();assert.ok(h.text(h.nodes()).includes('当前筛选方式暂不支持人工记录'));assert.equal(h.button('记录筛选'),undefined);await fillRows(h,['screening']);await h.click('保存核对记录');assert.equal(h.calls.filter(c=>c.method==='POST').length,0);}finally{h.cleanup();}});
test('CAS conflict preserves later inputs and lets user explicitly clear a row already recorded by another action',async()=>{const h=harness();try{await h.flush();await fillRows(h);h.hooks.write=()=>{h.view={...h.view,events:[{id:'other',kind:'screening',decision:'passed'}]};return {$http:{status:409,code:'PARTICIPATION_CHANGED',message:'record changed'}};};await h.click('保存核对记录');h.focus();await h.flush();assert.ok(h.button('清除筛选的待保存输入'));assert.equal(h.field('研究参与同意依据').props.value,'PRIVATE-research_consent');await h.click('清除筛选的待保存输入');delete h.hooks.write;await h.click('保存核对记录');assert.deepEqual(h.calls.filter(c=>c.method==='POST').map(c=>c.body.event.kind),['screening','research_consent','data_use_consent']);}finally{h.cleanup();}});
test('own positive enrollment proof hides the enrollment action while parent refresh is still pending',async()=>{const v=initial();v.events=kinds.map((kind,i)=>({id:'old-'+i,kind,decision:kind==='screening'?'passed':'granted'}));v.eligibility={ready:true,issues:[]};v.capabilities.canEnroll=true;const h=harness(v);try{await h.flush();let release;h.hooks.participation=()=>new Promise(r=>release=r);await h.click('确认入组');assert.equal(h.button('确认入组'),undefined);assert.equal(h.calls.filter(c=>c.method==='POST').length,1);release?.(h.view);await h.flush();}finally{h.cleanup();}});
test('unmounted intent still expires its stored plaintext and returns with only original proof recovery',async()=>{const h=harness();try{await h.flush();await fillRows(h);h.hooks.write=()=>{throw Error('lost');};await h.click('保存核对记录');h.unmount();await h.advance(900001);assert.equal([...h.stored.values()].join('').includes('PRIVATE'),false);h.mount();await h.flush();assert.ok(h.button('核对上次记录结果'));assert.equal(h.calls.filter(c=>c.method==='POST').length,1);}finally{h.cleanup();}});
test('old single-action pending also expires after unmount without retaining evidence',async()=>{const h=harness();try{await h.flush();await h.click('记录筛选');await h.fill('决定','passed');await h.fill('决定日期','2026-11-16');await h.fill('依据','PRIVATE-OLD');h.hooks.write=()=>{throw Error('lost');};await h.click('保存记录');h.unmount();await h.advance(900001);assert.equal([...h.stored.values()].join('').includes('PRIVATE'),false);}finally{h.cleanup();}});
test('GET-confirmed old success clears only its unchanged submitted inputs and preserves later input',async()=>{for(const changed of [false,true]){const h=harness();try{await h.flush();await h.click('记录筛选');await h.fill('决定','passed');await h.fill('决定日期','2026-11-16');await h.fill('依据','PRIVATE-OLD');h.hooks.write=(action,body)=>{h.proof(action,body);throw Error('lost');};await h.click('保存记录');if(changed)await h.fill('依据','NEW INPUT');await h.click('核对上次操作结果');if(changed)assert.equal(h.field('依据').props.value,'NEW INPUT');else assert.equal(h.field('依据'),undefined);assert.equal(h.calls.filter(c=>c.method==='POST').length,1);}finally{h.cleanup();}}});
test('obsolete withdrawal confirmation cannot close the new identity confirmation',async()=>{const v=initial();v.enrollment={id:'en',subjectId:'subject',protocolVersionId:'protocol',status:'enrolled'};v.capabilities.canExit=true;const h=harness(v);try{await h.flush();async function open(){await h.click('退出研究');await h.fill('决定日期','2026-11-16');await h.fill('依据','basis');await h.fill('原因','reason');await h.click('保存记录');}await open();const old=h.dialog().props.onConfirm;h.identity({authVersion:1});await h.flush();await open();const current=h.dialog();old();await h.flush();assert.equal(h.dialog(),current);assert.equal(h.calls.filter(c=>c.method==='POST').length,0);}finally{h.cleanup();}});
test('old flow finally cannot clear a newer identity write busy state',async()=>{const h=harness();try{await h.flush();await fillRows(h,['screening']);let oldResolve,newResolve;const oldWait=new Promise(r=>oldResolve=r),newWait=new Promise(r=>newResolve=r);h.hooks.write=async(action,body)=>{await oldWait;return h.proof(action,body);};await h.click('保存核对记录');await h.until(()=>submissions(h).length===1,'first identity POST');h.identity({authVersion:1});await h.flush();await fillRows(h,['screening']);h.hooks.write=async(action,body)=>{await newWait;return h.proof(action,body);};await h.click('保存核对记录');await h.until(()=>submissions(h).length===2&&h.button('核对上次记录结果'),'second identity POST and pending control');oldResolve();await h.flush();assert.equal(h.button('核对上次记录结果').props.disabled,true);assert.equal(h.unload().prevented,true);newResolve();await h.flush();assert.equal(h.calls.filter(c=>c.method==='POST').length,2);}finally{h.cleanup();}});
test('component storage failure blocks writes and double click dispatches each selected record only once',async()=>{const h=harness();try{await h.flush();await fillRows(h,['screening']);h.hooks.storage=()=>{throw Error('storage failure');};await h.click('保存核对记录');assert.equal(h.calls.filter(c=>c.method==='POST').length,0);assert.equal(h.field('筛选依据').props.value,'PRIVATE-screening');delete h.hooks.storage;const save=h.button('保存核对记录').props.onClick;save();save();await h.flush();assert.equal(h.calls.filter(c=>c.method==='POST').length,1);}finally{h.cleanup();}});
test('single-action null baseline is preserved when a quiet GET sees another fact during editing',async()=>{const h=harness();try{await h.flush();await h.click('记录筛选');await h.fill('决定','passed');await h.fill('决定日期','2026-11-16');await h.fill('依据','basis');h.view={...h.view,events:[{id:'other',kind:'research_consent',decision:'granted'}]};h.focus();await h.flush();h.hooks.write=()=>({$http:{status:409,code:'PARTICIPATION_CHANGED',message:'changed'}});await h.click('保存记录');assert.equal(h.calls.find(c=>c.method==='POST').body.expectedLastEventId,null);}finally{h.cleanup();}});
test('temporary quiet GET 500 and recovery keep common date signer and consent evidence without any POST',async()=>{const h=harness();try{await h.flush();await h.fill('共同决定日期','2026-11-16');await h.fill('共同签署主体','PRIVATE-DRAFT');await h.fill('研究参与同意依据','PRIVATE-EVIDENCE');h.hooks.participation=()=>({$http:{status:500,code:'READ_FAILED',message:'read failed'}});h.focus();await h.flush();assert.equal(h.field('共同决定日期'),undefined);delete h.hooks.participation;h.focus();await h.flush();assert.equal(h.field('共同决定日期').props.value,'2026-11-16');assert.equal(h.field('共同签署主体').props.value,'PRIVATE-DRAFT');assert.equal(h.field('研究参与同意依据').props.value,'PRIVATE-EVIDENCE');assert.equal(h.calls.filter(c=>c.method==='POST').length,0);assert.equal(h.unload().prevented,true);}finally{h.cleanup();}});
test('original single-action expiry during awaited SHA keeps its opaque marker and never sends empty POST',async()=>{
 for(const runTimer of [true,false]){
  const h=harness(),originalDigest=crypto.subtle.digest;let hashes=0,expired=false;
  try{
   await h.flush();await h.click('记录筛选');await h.fill('决定','passed');await h.fill('决定日期','2026-11-16');await h.fill('依据','PRIVATE-AWAITED-SHA');
   crypto.subtle.digest=async function(...args){const value=await originalDigest.apply(this,args);if(++hashes===2){await h.flush();if(runTimer)await h.advance(900001);else h.tick(900001);expired=true;}return value;};
   await h.click('保存记录');await h.until(()=>expired,'marker expiry during the second digest');await h.flush();assert.equal(h.calls.filter(c=>c.method==='POST').length,0,'expiry inside SHA must stop the original parent write');assert.ok(h.button('核对上次操作结果'));
   const raw=[...h.stored.values()].join('');assert.equal(raw.includes('PRIVATE'),false);const marker=JSON.parse([...h.stored.values()][0]);assert.equal(marker.kind,'events');assert.match(marker.requestHash,/^[a-f0-9]{64}$/);
   await h.click('核对上次操作结果');assert.equal(h.calls.filter(c=>c.method==='POST').length,0);assert.ok(h.calls.some(c=>c.path?.includes('/participation/receipts/')));
  }finally{crypto.subtle.digest=originalDigest;h.cleanup();}
 }
});
test('explicit canExecute loss clears common draft while temporary unavailable reads only pause it',async()=>{const h=harness();try{await h.flush();await h.fill('共同决定日期','2026-11-16');await h.fill('共同签署主体','PRIVATE-DRAFT');await h.fill('研究参与同意依据','PRIVATE-EVIDENCE');h.hooks.subject=()=>({subject:h.view.subject,enrollment:null,visits:[],capabilities:{canExecute:false}});h.focus();await h.flush();assert.equal(h.field('共同决定日期'),undefined);assert.equal(h.nodes().some(n=>String(n.props?.value??'').includes('PRIVATE')),false);delete h.hooks.subject;h.focus();await h.flush();assert.equal(h.field('共同决定日期').props.value,'');assert.equal(h.field('共同签署主体').props.value,'');assert.equal(h.field('研究参与同意依据').props.value,'');assert.equal(h.calls.filter(c=>c.method==='POST').length,0);}finally{h.cleanup();}});
test('temporary availability pause does not extend an unknown intent deadline or automatically continue writes',async()=>{const h=harness();try{await h.flush();await fillRows(h);h.hooks.write=()=>{throw Error('lost');};await h.click('保存核对记录');const created=JSON.parse([...h.stored.values()][0]).createdAt;h.hooks.participation=()=>({$http:{status:500,code:'READ_FAILED'}});h.focus();await h.flush();await h.advance(600000);delete h.hooks.participation;h.focus();await h.flush();assert.ok(h.button('核对上次记录结果'));assert.equal(JSON.parse([...h.stored.values()][0]).createdAt,created);assert.equal(h.calls.filter(c=>c.method==='POST').length,1);await h.advance(300001);assert.equal([...h.stored.values()].join('').includes('PRIVATE'),false);assert.equal(JSON.parse([...h.stored.values()][0]).createdAt,created);assert.equal(h.calls.filter(c=>c.method==='POST').length,1);}finally{h.cleanup();}});
test('S04 uses the same Beijing calendar day for the visit timeline and participation decisions',async()=>{
 const v=initial();
 v.events=[{id:'first',kind:'screening',decision:'passed',evidence:'basis',effectiveAt:'2026-11-15T16:00:00.000Z'}];
 v.enrollment={id:'en',subjectId:'subject',protocolVersionId:'protocol',status:'enrolled'};
 const h=harness(v);
 try{
  h.hooks.subject=()=>({subject:v.subject,enrollment:v.enrollment,visits:[{id:'first',status:'planned',visitPlan:{name:'基线'},targetDate:'2026-11-15T16:00:00.000Z'},{id:'second',status:'planned',visitPlan:{name:'复核'},targetDate:null}],capabilities:{canExecute:true}});
  await h.flush();
  const labels=h.nodes().filter(x=>x.type==='li').map(h.text);
  assert.ok(labels.some(t=>/基线\s*计划中\s*2026-11-16/.test(t)));
  assert.ok(labels.some(t=>/复核\s*计划中\s*等待安排/.test(t)));
  assert.ok(labels.some(t=>t.includes('筛选：合格 · 2026-11-16')));
 }finally{h.cleanup();}
});
test('S04 single record sends midnight in Beijing independent of browser timezone',async()=>{
 const h=harness();
 try{
  await h.flush();await h.click('记录筛选');await h.fill('决定','passed');await h.fill('决定日期','2026-11-16');
  await h.fill('依据','basis');await h.click('保存记录');
  assert.equal(h.calls.find(c=>c.method==='POST').body.event.effectiveAt,'2026-11-15T16:00:00.000Z');
 }finally{h.cleanup();}
});

const createReceipt=body=>({studyId:'study',subject:{id:'created',subjectId:body.subjectId},receipt:{id:'receipt',requestKey:body.requestKey,action:'subject.create',targetId:'study'}});
const submissions=h=>h.calls.filter(c=>c.method==='POST');
const subjectReceipts=h=>h.calls.filter(c=>c.path?.includes('/subjects/receipts/'));
const opened=h=>h.calls.filter(c=>c.navigation).map(c=>c.navigation);
const s04='/pages/s04/?formalSubjects=1&studyId=study&subjectId=created';
async function startSubject(){
 const h=harness(initial(),'s03');
 h.waitOpen=()=>h.until(()=>opened(h).length,'subject details');
 h.waitReceipt=()=>h.until(()=>subjectReceipts(h).length,'first receipt GET');
 await h.flush();
 await h.fill('新受试者编号','SYN-1222');
 h.submit=()=>h.nodes().find(n=>n.type==='form'&&h.text(n).includes('新受试者编号')).props.onSubmit({preventDefault(){}});
 h.hooks.write=(_,body)=>createReceipt(body);
 return h;
}
test('S03 takes priority over a slow list refresh, handles two clicks as one and navigates without an unsaved warning',async()=>{
 const h=await startSubject();
 try{
  let complete;h.hooks.list=()=>new Promise(resolve=>complete=resolve);
  h.focus();await h.flush();assert.ok(complete);
  h.submit();h.submit();await h.waitOpen();
  assert.equal(submissions(h).length,1);
  assert.deepEqual(opened(h),[s04]);assert.equal(h.unload().prevented,false);
  complete({items:[],capabilities:{canCreate:true}});await h.flush();
  assert.equal(h.stored.size,0);assert.equal(h.field('新受试者编号').props.value,'');
 }finally{h.cleanup();}
});
test('S03 never writes when an overlapping identity check finds a different login',async()=>{
 const h=await startSubject();
 try{
  let complete;h.hooks.identity=()=>new Promise(resolve=>complete=resolve);
  h.focus();await h.flush();h.submit();await h.flush();
  assert.match(h.text(h.nodes()),/正在建档/);
  complete({accountId:'other',authVersion:0});await h.flush();
  assert.equal(submissions(h).length,0);assert.equal(h.stored.size,0);
 }finally{h.cleanup();}
});
test('S03 recovers a lost response by exact GET and opens the subject directly',async()=>{
 const h=await startSubject();
 try{
  h.hooks.write=(_,body)=>{h.proofs.set(body.requestKey,createReceipt(body));throw Error('lost');};
  h.submit();await h.waitOpen();
  assert.equal(submissions(h).length,1);assert.deepEqual(opened(h),[s04]);
  assert.deepEqual(subjectReceipts(h),[{method:'GET',path:'/api/research-studies/study/subjects/receipts/'+submissions(h)[0].body.requestKey,body:null}]);
  assert.equal(h.stored.size,0);assert.equal(h.unload().prevented,false);
 }finally{h.cleanup();}
});
test('S03 restores a pending marker on refresh and never submits again, including a late first response',async()=>{
 const h=await startSubject();
 try{
  let late;h.hooks.write=(_,body)=>{h.proofs.set(body.requestKey,createReceipt(body));return new Promise(resolve=>late=resolve);};
  h.submit();await h.until(()=>late,'original request');assert.equal(h.stored.size,1);
  h.unmount();h.mount();await h.waitOpen();assert.deepEqual(opened(h),[s04]);
  late(createReceipt(submissions(h)[0].body));await h.flush();
  assert.equal(submissions(h).length,1);assert.equal(h.stored.size,0);assert.deepEqual(opened(h),[s04]);
 }finally{h.cleanup();}
});
test('S03 explicit retry only after bounded missing checks, same key and code even if the list contains this number',async()=>{
 const h=await startSubject();
 try{
  h.hooks.list=()=>({items:[{id:'unrelated',subjectId:'SYN-1222'}],capabilities:{canCreate:true}});
  h.hooks.write=()=>({$http:{status:502}});h.submit();await h.waitReceipt();
  assert.equal(submissions(h).length,1);assert.match(h.text(h.nodes()),/核对建档结果/);
  assert.equal(h.button('按原请求重试'),undefined);
  await h.advance(750);await h.advance(1750);h.focus();await h.flush();
  assert.equal(subjectReceipts(h).length,3);assert.deepEqual(opened(h),[]);
  assert.equal(h.field('新受试者编号').props.value,'SYN-1222');assert.ok(h.field('新受试者编号').props.readOnly);
  assert.equal(submissions(h).length,1);assert.match(h.text(h.nodes()),/暂未查到建档结果/);
  h.hooks.write=(_,body)=>createReceipt(body);await h.click('按原请求重试');await h.waitOpen();
  assert.equal(submissions(h).length,2);assert.deepEqual(submissions(h)[0],submissions(h)[1]);assert.deepEqual(opened(h),[s04]);
 }finally{h.cleanup();}
});
test('S03 refuses mismatched subject proof, stale identity, unrelated 404 and missing read permission',async()=>{
 for(const mode of ['code','key','study','version','404','403']){
  const h=await startSubject();
  try{
   h.hooks.write=()=>{throw Error('lost');};
   let respond;h.hooks.receipt=()=>new Promise(resolve=>respond=resolve);
   h.submit();await h.until(()=>respond,'held receipt GET for '+mode);
   assert.equal(submissions(h).length,1,mode);assert.equal(subjectReceipts(h).length,1,mode);
   const receipt=createReceipt(submissions(h)[0].body);
   if(mode==='version'){h.identity({authVersion:2});await h.flush();}
   if(mode==='code')receipt.subject.subjectId='DIFFERENT';
   if(mode==='key')receipt.receipt.requestKey='other';
   if(mode==='study')receipt.studyId='other';
   respond(mode==='403'||mode==='404'?{$http:{status:Number(mode),code:'RESEARCH_NOT_FOUND'}}:receipt);
   if(mode==='version')await h.flush();
   else await h.until(()=>h.text(h.nodes()).includes(mode==='403'?'当前账号无权核对建档结果':mode==='404'?'暂时无法确认建档结果':'建档结果与原请求不一致'),'rejected receipt for '+mode);
   assert.deepEqual(opened(h),[],mode);assert.equal(submissions(h).length,1);
   assert.equal(h.button('按原请求重试'),undefined);assert.equal(h.stored.size,1);
  }finally{h.cleanup();}
 }
});
test('S03 displays a definite duplicate rejection without any polling or navigation',async()=>{
 const h=await startSubject();
 try{
  h.hooks.write=()=>({$http:{status:409,code:'DUPLICATE',message:'编号已经使用'}});
  h.submit();await h.until(()=>h.text(h.nodes()).includes('编号已经使用'),'duplicate rejection');h.focus();await h.flush();assert.match(h.text(h.nodes()),/编号已经使用/);
  assert.equal(h.field('新受试者编号').props.value,'SYN-1222');assert.equal(h.stored.size,0);
  assert.equal(subjectReceipts(h).length,0);assert.deepEqual(opened(h),[]);
 }finally{h.cleanup();}
});
test('S03 offline reads recover when connection and authorization return, without a second POST',async()=>{
 const h=await startSubject();
 try{
  h.hooks.write=(_,body)=>{h.proofs.set(body.requestKey,createReceipt(body));throw Error('offline');};
  h.hooks.receipt=()=>{throw Error('offline');};
  h.submit();await h.waitReceipt();await h.advance(750);await h.advance(1750);
  assert.equal(subjectReceipts(h).length,3);
  assert.equal(h.button('按原请求重试'),undefined);
  h.hooks.list=()=>({$http:{status:502}});h.focus();await h.flush();
  delete h.hooks.list;delete h.hooks.receipt;
  window.dispatchEvent({type:'online'});h.focus();await h.waitOpen();
  assert.equal(submissions(h).length,1);assert.equal(subjectReceipts(h).length,4);
  assert.deepEqual(opened(h),[s04]);assert.equal(h.stored.size,0);
 }finally{h.cleanup();}
});
test('S03 expiry removes the code and retry option but still verifies a later result using the sealed body hash',async()=>{
 const h=await startSubject();
 try{
  h.hooks.write=()=>{throw Error('offline');};h.submit();await h.waitReceipt();await h.advance(750);await h.advance(1750);
  assert.ok(h.button('按原请求重试'));
  await h.advance(900001);assert.equal(h.button('按原请求重试'),undefined);
  assert.equal(h.field('新受试者编号').props.value,'');assert.doesNotMatch([...h.stored.values()].join(''),/SYN-1222/);
  const body=submissions(h)[0].body;
  h.proofs.set(body.requestKey,createReceipt({...body,subjectId:'wrong'}));await h.click('核对上次操作结果');
  await h.until(()=>h.button('核对上次操作结果'),'expired marker check to settle');
  assert.deepEqual(opened(h),[]);assert.equal(submissions(h).length,1);
  h.proofs.set(body.requestKey,createReceipt(body));await h.click('核对上次操作结果');await h.waitOpen();
  assert.deepEqual(opened(h),[s04]);assert.equal(submissions(h).length,1);assert.equal(h.stored.size,0);
 }finally{h.cleanup();}
});

test('S03 keeps the creation key when HTTP 499 also interrupts the first read',async()=>{
 const h=await startSubject();
 try{
  let proof,count=0;
  h.hooks.write=(_,body)=>{proof=createReceipt(body);return {$http:{status:499}};};
  h.hooks.receipt=()=>++count===1?{$http:{status:499}}:proof;
  h.submit();await h.waitReceipt();await h.advance(750);await h.waitOpen();
  assert.equal(submissions(h).length,1);assert.equal(count,2);
  assert.deepEqual(opened(h),[s04]);assert.equal(h.stored.size,0);
 }finally{h.cleanup();}
});
