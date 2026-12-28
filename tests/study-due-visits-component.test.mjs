// Real card hooks/events compiled from JSX; no browser, target HTTP, PG or credentials.
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),esbuild=createRequire(require.resolve('vite/package.json'))('esbuild');
const entry=new URL('../pages/shared/StudyDueVisits.jsx',import.meta.url).pathname;
const built=existsSync(entry)?await esbuild.build({entryPoints:[entry],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',loader:{'.css':'empty'},plugins:[{name:'offline-due-card',setup(b){b.onResolve({filter:/(platform-user\.js|Components\.jsx)$/},a=>({path:a.path,namespace:'offline'}));b.onLoad({filter:/.*/,namespace:'offline'},({path})=>({contents:path.endsWith('platform-user.js')?'export const getPlatformUser=()=>globalThis.__dueUser;':"export const Button='button';"}));}}]}):null;
const row=id=>({visitId:id,subject:{id:'subject',subjectId:'SYNTHETIC-'+id},enrollmentId:'enrollment',protocolVersionId:'protocol',visitPlan:{id:'plan',name:'固定访视',code:'BASELINE'},status:'planned',scheduleState:'scheduled',targetDate:'2026-11-16T16:00:00.000Z',windowStart:null,windowEnd:null,attention:'due'});
const page=(ids=['v1'],nextCursor=null,day='2026-11-17')=>({studyId:'study',day,timeZone:'Asia/Shanghai',items:ids.map(row),nextCursor});
function assertVisitLinks(h,count){
 const all='/pages/s09/?formalCapture=1&studyId=study';
 const expected=Array.from({length:count},(_,i)=>all+'&visitId=v'+(i+1));
 assert.deepEqual(h.nodes.filter(n=>n.type==='a').map(n=>n.props.href),[...expected,all]);
}
function harness(compact=false){
 assert(built,'WF05 actual StudyDueVisits card must exist');let slots=[],cursor=0,effects=[],changed=true,tree,props={studyId:'study',enabled:true,compact};const calls=[],listeners=new Map(),hooks={};
 const React={createElement:(type,props,...children)=>({type,props:{...props,children}}),useRef(v){const i=cursor++;return slots[i]??(slots[i]={current:v});},useState(v){const i=cursor++;if(!(i in slots))slots[i]=typeof v==='function'?v():v;return[slots[i],value=>{slots[i]=typeof value==='function'?value(slots[i]):value;changed=true;}];},useEffect(setup,deps){const i=cursor++,old=slots[i];if(!old||JSON.stringify(old.deps)!==JSON.stringify(deps))effects.push(()=>{old?.cleanup?.();slots[i]={deps,cleanup:setup()};});}};
 const saved=new Map(['window','document','location','fetch','sessionStorage','localStorage','__dueUser'].map(k=>[k,globalThis[k]]));globalThis.__dueUser={id:'actor',authVersion:0,authenticated:true};globalThis.location={pathname:'/pages/s01/',search:'?researchStudy=1&studyId=study'};
 const surface={addEventListener:(name,fn)=>{const set=listeners.get(name)??new Set();set.add(fn);listeners.set(name,set);},removeEventListener:(name,fn)=>listeners.get(name)?.delete(fn)};globalThis.window=surface;globalThis.document={...surface,visibilityState:'visible'};
 const forbidden=new Proxy({},{get(){throw Error('READ_ONLY_CARD_MUST_NOT_USE_STORAGE');}});globalThis.sessionStorage=forbidden;globalThis.localStorage=forbidden;
 globalThis.fetch=async(path,options={})=>{calls.push({path,options});const result=hooks.request?await hooks.request(path,options):page(['v1','v2','v3','v4','v5'],'next-page');if(result?.$http)return{ok:false,status:result.$http.status,json:async()=>({code:result.$http.code,message:result.$http.message??'暂不可用'})};return{ok:true,status:200,json:async()=>result};};
 const module={exports:{}};new Function('require','module','exports',built.outputFiles[0].text)(n=>n==='react'?React:require(n),module,module.exports);const Component=module.exports.default;
 function render(){changed=false;cursor=0;effects=[];tree=Component(props);for(const setup of effects)setup();}
 const text=n=>n==null?'':Array.isArray(n)?n.map(text).join(''):typeof n==='object'?text(n.props?.children):String(n),walk=n=>n==null?[]:Array.isArray(n)?n.flatMap(walk):typeof n==='object'?[n,...walk(n.props?.children)]:[];
 const api={calls,hooks,listeners,async flush(){for(let i=0;i<20;i++){if(changed)render();await new Promise(r=>setImmediate(r));}if(changed)render();},get text(){return text(tree);},get nodes(){return walk(tree);},button:label=>walk(tree).find(n=>text(n)===label&&n.props?.onClick),fire(name){for(const fn of listeners.get(name)??[])fn({type:name});},identity(change){globalThis.__dueUser={...__dueUser,...change};api.fire('qiyan:user-change');},route(search,studyId=props.studyId){location.search=search;props={...props,studyId};changed=true;api.fire('popstate');},async click(label){const n=api.button(label);assert(n,'missing '+label);assert.notEqual(n.props.disabled,true,'disabled '+label);n.props.onClick();await api.flush();},dispose(){for(const s of slots)s?.cleanup?.();for(const[k,v]of saved)if(v===undefined)delete globalThis[k];else globalThis[k]=v;}};render();return api;
}
test('actual card shows five pseudonyms and Beijing day, canonical S09 links and real explicit more without any storage/POST/loss guard',async()=>{const h=harness();try{await h.flush();assert(h.text.includes('2026-11-17'));assert(h.text.includes('北京时间'));assert(h.text.includes('2026-11-17'));assertVisitLinks(h,5);assert.equal(h.nodes.find(n=>n.type==='a').props.href,'/pages/s09/?formalCapture=1&studyId=study&visitId=v1');h.hooks.request=()=>page(['v6']);await h.click('查看更多待访视');assertVisitLinks(h,6);assert.equal(h.button('查看更多待访视'),undefined);assert(h.calls.every(c=>c.options.method==='GET'&&!c.options.body));assert.equal(h.listeners.has('beforeunload'),false);assert(!h.text.includes('已开始'));}finally{h.dispose();}});
test('actual focus refresh is isolated; denied/error clears old pseudonyms and is not an empty-list success',async()=>{const h=harness();try{await h.flush();h.hooks.request=()=>({$http:{status:403,code:'RESEARCH_FORBIDDEN'}});h.fire('focus');await h.flush();assert(!h.text.includes('SYNTHETIC'));assert(h.nodes.some(n=>n.props?.role==='alert'));assert(!h.text.includes('今日暂无待访视'));}finally{h.dispose();}});
test('same actor new authVersion/actor/URL/Study and unmount reject delayed old rows',async()=>{for(const kind of ['version','actor','url','study','unmount']){const h=harness();try{await h.flush();let release;h.hooks.request=()=>new Promise(r=>release=r);h.fire('focus');await h.flush();const oldRelease=release;if(kind==='version')h.identity({authVersion:1});else if(kind==='actor')h.identity({id:'other'});else if(kind==='url')h.route('?researchStudy=1&studyId=other');else if(kind==='study')h.route('?researchStudy=1&studyId=other','other');else{h.dispose();oldRelease(page(['old']));await new Promise(r=>setImmediate(r));continue;}await h.flush();oldRelease(page(['old']));await h.flush();assert(!h.text.includes('SYNTHETIC-old'));}finally{if(kind!=='unmount')h.dispose();}}});
test('busy card ignores overlapping focus/more/refresh and day-change more performs only first-page GET',async()=>{const h=harness();try{await h.flush();let release;h.hooks.request=()=>new Promise(r=>release=r);h.fire('focus');await h.flush();const count=h.calls.length;h.fire('focus');await h.flush();assert.equal(h.calls.length,count);release(page(['v1'],'next-page'));await h.flush();let n=0;h.hooks.request=()=>++n===1?{$http:{status:409,code:'DUE_VISIT_DAY_CHANGED'}}:page(['today'],null,'2026-11-18');await h.click('查看更多待访视');assert(h.text.includes('2026-11-18'));assert(h.text.includes('SYNTHETIC-today'));assert(!h.calls.at(-1).path.includes('cursor='));assert(h.calls.every(c=>c.options.method==='GET'));}finally{h.dispose();}});

test('an existing windowStart remains the displayed Beijing arrangement date when windowEnd is absent',async()=>{const h=harness();try{await h.flush();h.hooks.request=()=>({...page(['edge']),items:[{...row('edge'),windowStart:'2026-11-16T16:00:00.000Z',windowEnd:null,targetDate:'2026-11-19T16:00:00.000Z'}]});h.fire('focus');await h.flush();assert(h.text.includes('安排日期：2026-11-17'),h.text);assert(!h.text.includes('安排日期：2026-11-20'));assert(h.calls.every(c=>c.options.method==='GET'&&!c.options.body));}finally{h.dispose();}});
test('actual 22-row card expands remaining seventeen with one explicit more and only two GETs',async()=>{const h=harness();try{await h.flush();assertVisitLinks(h,5);h.hooks.request=()=>page(Array.from({length:17},(_,i)=>'v'+(i+6)));await h.click('查看更多待访视');assertVisitLinks(h,22);assert.equal(h.button('查看更多待访视'),undefined);assert.equal(h.calls.length,2);assert.equal(new URL(h.calls[1].path,'https://offline').searchParams.get('limit'),'20');assert(h.calls.every(c=>c.options.method==='GET'&&!c.options.body));assert.equal(h.listeners.has('beforeunload'),false);}finally{h.dispose();}});
test('compact S01 shows next batch even on empty days, no duplicate all-visits link or stale progress',async()=>{
 const h=harness(true);
 try{
  await h.flush();
  h.hooks.request=()=>({...page([]),summary:{total:12,completed:3,pendingAnchor:0,due:0,overdue:0,next:{day:'2027-01-11',subjects:3,visits:3,planName:'V2 第2周复评'}}});
  await h.click('刷新待访视');
  assert.match(h.text,/已完成 3 \/ 12 次/);assert.match(h.text,/下一批 · V2 第2周复评/);
  assert.match(h.text,/2027-01-11 · 3 人/);assert.match(h.text,/今日暂无/);
  assert.doesNotMatch(h.text,/查看全部访视/);
  h.hooks.request=()=>({$http:{status:403,code:'RESEARCH_FORBIDDEN'}});
  h.fire('focus');await h.flush();
  assert.doesNotMatch(h.text,/下一批|3 \/ 12|今日暂无/);
 }finally{h.dispose();}
});
test('role label updates alone do not reload an already visible visit list',async()=>{
 const h=harness(true);
 try{
  await h.flush();const count=h.calls.length;
  h.fire('qiyan:user-change');await h.flush();
  assert.equal(h.calls.length,count);
 }finally{h.dispose();}
});
