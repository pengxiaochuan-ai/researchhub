import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {agentQuestionError} from '../src/agent-question.js';
import {createKnowledgeClient} from '../src/knowledge-session.js';

test('short deadline is opt-in for command and latest-state GETs only',async t=>{
 const deadlines=[];
 const timeout=AbortSignal.timeout.bind(AbortSignal);
 t.mock.method(AbortSignal,'timeout',ms=>{deadlines.push(ms);return timeout(ms);});
 const client=createKnowledgeClient({scope:()=>({studyGroupId:'g',researchProjectId:'p'}),fetchImpl:async()=>Response.json({})});
 const status='/sessions/s/knowledge-state?limit=60',commands='/sessions/s/commands';
 await client.get(commands,{poll:true});await client.get(status,{poll:true});
 await client.get(status);await client.get(status+'&before=cursor',{poll:true});
 await client.get('/agents',{poll:true});await client.post(commands,{text:'合成问题'});
 assert.deepEqual(deadlines,[12000,12000,120000,120000,120000,120000]);
});

const flush=()=>new Promise(resolve=>setImmediate(resolve));
const item={id:'m',version:2,status:'processing',requestKey:'original'};
const active={items:[item],recent:[item]};
const done={items:[],recent:[{...item,status:'completed'}]};
// Run the production hook with deterministic effects and timer ticks.
function mount({get,post,onRefresh}){
 const source=readFileSync(new URL('../pages/shared/useAgentCommands.js',import.meta.url),'utf8')
  .replace(/^import .*;$/gm,'').replace('export default function','return function');
 const slots=[],effects=[],timers=new Set();let cursor=0,first=true;
 const useState=v=>{const slot=slots[cursor++]??={value:v};return [slot.value,x=>{slot.value=x;}];};
 const useRef=v=>slots[cursor++]??={current:v};
 const useEffect=fn=>{if(first)effects.push(fn);};
 const hook=Function('useRef','useState','useEffect','setTimeout','clearTimeout','agentQuestionError',source)(
  useRef,useState,useEffect,fn=>{timers.add(fn);return fn;},fn=>timers.delete(fn),agentQuestionError);
 const client={get,post};
 const render=(props={})=>{cursor=0;return hook({client,sessionId:'s',paused:false,onRefresh,...props});};
 render();first=false;
 const cleanups=effects.map(fn=>fn());
 const restart=props=>{cleanups.forEach(fn=>fn?.());effects.length=0;first=true;render(props);first=false;cleanups.splice(0,cleanups.length,...effects.map(fn=>fn()));};
 return {render,restart,tick:async()=>{await flush();const [fn]=timers;assert(fn);timers.delete(fn);await fn();await flush();},dispose:()=>cleanups.forEach(fn=>fn?.())};
}

test('lost terminal state is reread on an unchanged queue, then polling settles',async()=>{
 let state=active,refreshes=0;
 const h=mount({get:async()=>state,onRefresh:async()=>{if(++refreshes===2)throw Error('network');}});
 await flush();state=done;await h.tick();
 assert.match(h.render().error,/自动核对/);
 await h.tick();assert.equal(refreshes,3);assert.equal(h.render().error,'');
 await h.tick();assert.equal(refreshes,3);h.dispose();
});

test('201 frees the composer while an older GET is pending, and an instant completion still gets read',async()=>{
 let release,reads=0,writes=0,refreshes=0,accepted=0;
 const h=mount({get:async()=>++reads===1?new Promise(resolve=>{release=resolve;}):done,
  post:async()=>{writes++;return item;},onRefresh:async()=>{refreshes++;}});
 const sent=h.render().submit('合成问题',null,()=>{accepted++;});
 await flush();assert.equal(h.render().sending,false);assert.equal(reads,1);
 release({items:[],recent:[]});await sent;await flush();
 assert.equal(accepted,1);assert.equal(writes,1);assert.equal(refreshes,1);
 assert.equal(h.render().uncertain,false);h.dispose();
});

test('lost POST waits for the original request key, never retries a write or hides revocation',async()=>{
 let writes=0,accepted=0,request,state={items:[],recent:[]};
 const h=mount({get:async()=>{if(!state)throw Object.assign(Error('拒绝'),{status:403});return state;},
  post:async(_,body)=>{writes++;request=body;throw Error('lost');},onRefresh:async()=>{}});
 await flush();await h.render().submit('合成问题',null,()=>{accepted++;});
 assert(h.render().uncertain);await h.tick();assert(h.render().uncertain);
 state={items:[],recent:[{...done.recent[0],requestKey:request.requestKey}]};
 await h.tick();assert.equal(accepted,1);assert.equal(h.render().uncertain,false);
 state=null;await h.tick();assert.equal(h.render().restricted,true);assert.equal(h.render().error,'拒绝');
 assert.equal(writes,1);h.dispose();
});

for(const nextSession of ['s','other']){
 test('initial clarification after rechecking attachments stays with its session: '+nextSession,async()=>{
  let reject,writes=0;
  const h=mount({get:async()=>({items:[],recent:[]}),post:()=>{writes++;return new Promise((_,r)=>{reject=r;});}});
  const send=h.render().submit('请用附件检索',null,()=>assert.fail('rejected'));
  h.restart({paused:true});
  h.restart({sessionId:nextSession});
  reject(Object.assign(Error('请只使用公开主题。'),{status:422,code:'HUB_SKILL_CLARIFICATION'}));
  assert.equal(await send,false);await flush();
  const after=h.render({sessionId:nextSession});
  assert.equal(after.clarification,nextSession==='s'?'请只使用公开主题。':'');
  if(nextSession==='s'){
   assert.equal(after.uncertain,false);assert.equal(after.sending,false);
   assert.equal(await after.retryOriginal(),false);
  }
  assert.equal(writes,1);h.dispose();
 });
}

for(const status of [201,422,0]){
 test('no retry while a command is in flight through a material refresh, response '+status,async()=>{
  let reply,writes=0,receipts=0;
  const h=mount({get:async()=>({items:[],recent:[]}),post:()=>{writes++;return new Promise((resolve,reject)=>{
   reply=()=>status===201?resolve(item):reject(Object.assign(Error('response'),{status,code:'HUB_SKILL_CLARIFICATION'}));
  });}});
  const sent=h.render().submit('合成待核对问题',null,()=>receipts++);
  h.restart({paused:true});h.restart({paused:false});
  assert.equal(h.render().sending,true);assert.equal(h.render().uncertain,false);
  reply();assert.equal(await sent,status===201);await flush();
  assert.equal(h.render().uncertain,status===0);assert.equal(h.render().sending,false);
  assert.equal(h.render().clarification,status===422?'response':'');
  assert.equal(writes,1);assert.equal(receipts,status===201?1:0);h.dispose();
 });
}

test('active literature progress updates on stage changes and retries a lost final read without replay',async()=>{
 let progress={stage:'searching'},finished=false,reads=0;
 const mounted=mount({get:async()=>finished?done:{items:[{...item,progress}]},onRefresh:async()=>{
  reads++;if(reads===3)throw Error('lost');
 }});
 try{
  await mounted.tick();assert.equal(reads,1);
  progress={stage:'reviewing',records:5,abstracts:4};
  await mounted.tick();await mounted.tick();assert.equal(reads,2);
  finished=true;await mounted.tick();await mounted.tick();await mounted.tick();assert.equal(reads,4);
 }finally{mounted.dispose();}
});

test('unchanged public review periodically revalidates the conversation',async t=>{
 let now=100,reads=0;
 t.mock.method(Date,'now',()=>now);
 const mounted=mount({get:async()=>({items:[{...item,progress:{stage:'searching'}}]}),onRefresh:async()=>{reads++;}});
 try{
  await flush();now+=9999;await mounted.tick();assert.equal(reads,1);
  now++;await mounted.tick();assert.equal(reads,2);
 }finally{mounted.dispose();}
});
